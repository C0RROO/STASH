// Финансовое ядро STASH. Модуль не зависит от DOM и localStorage:
// принимает объект состояния и возвращает расчёты либо мутирует переданное состояние.
//
// Главные принципы:
//  • Цикл — период от фактической даты поступления дохода до следующей
//    ожидаемой выплаты по графику из S.schedule: неделя, две недели, месяц,
//    полумесячный период, свой интервал или нерегулярный доход. Пришла зарплата
//    10-го при месячном графике — цикл идёт до 10-го следующего месяца; если
//    дохода всё нет, цикл сдвигается вперёд по тому же графику (остаток не сгорает).
//  • Каждый регулярный платёж копится частями: сумма делится на число выплат до оплаты.
//  • На счёте два «конверта»: накопления и резерв платежей. Всё остальное — свободные
//    деньги. Это единственная сумма, которая делится по дням цикла: трата и перевод
//    в накопления уменьшают её, оплата платежа — нет (он уже был в резерве).
//  • Свободные деньги не хранятся отдельным полем: они всегда пересчитываются из
//    баланса, поэтому «остаток цикла», «свободно» и «на счёт» — это одно и то же.

import {
  dateStr, parseDate, startOfDay, addDays, diffDays, nextDue, daysInMonth,
} from './dates.js';
import { splitByWeights } from './money.js';
import {
  defaultSchedule, nextIncomeDate, paychecksPerMonth,
} from './schedule.js';

export function uid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try { return crypto.randomUUID(); } catch { /* file:// в редких браузерах */ }
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function defaultState() {
  return {
    version: 4,
    initialized: false,
    bank: 0,
    saved: 0,
    goal: { name: 'Главная цель', target: 500000, months: 12, saved: 0 },
    payments: [],
    transactions: [],
    mode: 'auto',
    schedule: defaultSchedule(),
    week: { start: null, income: 0, saved: 0 },
    lastDistribution: null,
    settings: { sound: true, effects: true, theme: 'dark' },
  };
}

function scheduleOf(S) {
  return S.schedule || defaultSchedule();
}

export function activePayments(S) {
  return S.payments.filter(p => p.active !== false);
}

// Ближайшая неоплаченная дата платежа, начиная с from.
export function paymentDue(p, from = new Date()) {
  let start = from;
  if (p.paidThrough) {
    const afterPaid = addDays(parseDate(p.paidThrough), 1);
    if (startOfDay(afterPaid) > startOfDay(start)) start = afterPaid;
  }
  return nextDue(p, start);
}

// Сколько выплат (включая текущую) осталось до даты платежа при текущем ритме
// дохода. Для недельного графика это прежние «недели до оплаты».
export function periodsUntilDue(S, cycleStartDate, due) {
  const schedule = scheduleOf(S);
  let count = 1;
  let cur = cycleStartDate;
  let next = nextIncomeDate(schedule, cur);
  let guard = 0;
  while (next < due && guard < 500) {
    count += 1;
    cur = next;
    next = nextIncomeDate(schedule, cur);
    guard += 1;
  }
  return count;
}

// Совместимость со старым названием для недельного ритма.
export function weeksUntilDue(weekStart, due) {
  return Math.max(1, Math.ceil(diffDays(weekStart, due) / 7));
}

// План регулярных платежей на цикл, начинающийся с cycleStartDate:
// сколько нужно отложить с этой выплаты по каждому платежу.
function planBillsFrom(S, cycleStartDate) {
  const today = startOfDay(new Date());
  const start = startOfDay(parseDate(dateStr(cycleStartDate)));
  const cycleEnd = nextIncomeDate(scheduleOf(S), start);
  const items = activePayments(S).map(p => {
    const due = paymentDue(p, start);
    const periodsLeft = periodsUntilDue(S, start, due);
    const remaining = Math.max(0, Math.round(p.amount) - Math.round(p.reserved || 0));
    const need = remaining > 0 ? Math.ceil(remaining / periodsLeft) : 0;
    const overdue = due < today;
    const dueThisCycle = due < cycleEnd;
    return {
      id: p.id,
      payment: p,
      name: p.name,
      amount: Math.round(p.amount),
      reserved: Math.round(p.reserved || 0),
      remaining,
      due,
      periodsLeft,
      weeksLeft: periodsLeft,
      need: Math.min(need, remaining),
      overdue,
      dueThisCycle,
      dueThisWeek: dueThisCycle,
      priority: p.priority || 'required',
      fullyReserved: remaining === 0,
    };
  }).sort((a, b) => a.due - b.due || a.name.localeCompare(b.name, 'ru'));
  const total = items.reduce((s, x) => s + x.need, 0);
  const requiredTotal = items.filter(x => x.priority === 'required').reduce((s, x) => s + x.need, 0);
  return {
    cycleStart: start,
    cycleEnd,
    weekStart: start,
    weekEnd: cycleEnd,
    items,
    total,
    requiredTotal,
    flexibleTotal: total - requiredTotal,
  };
}

// План платежей на текущий цикл относительно fromDate (с учётом сдвига циклов).
export function planBills(S, fromDate = new Date()) {
  return planBillsFrom(S, cycleStart(S, fromDate));
}

// Сколько потрачено из основного бюджета за конкретный день (с учётом корректировок).
export function spentOn(S, date) {
  let sum = 0;
  for (const t of S.transactions) {
    if (t.date !== date || t.bucket !== 'main') continue;
    if (t.type === 'expense') sum += t.amount;
    else if (t.type === 'expense_correction') sum -= t.amount;
  }
  return Math.max(0, sum);
}

// Потрачено из основного бюджета за период, начинающийся в startIso и
// длящийся до следующей ожидаемой выплаты (один цикл дохода).
export function spentInPeriod(S, startIso) {
  if (!startIso) return 0;
  const a = parseDate(startIso);
  const b = nextIncomeDate(scheduleOf(S), a);
  let sum = 0;
  for (const t of S.transactions) {
    if (t.bucket !== 'main' || !t.date) continue;
    const d = parseDate(t.date);
    if (d < a || d >= b) continue;
    if (t.type === 'expense') sum += t.amount;
    else if (t.type === 'expense_correction') sum -= t.amount;
  }
  return Math.max(0, sum);
}

// Начало текущего цикла: от даты последнего дохода по графику, а если цикл
// уже прошёл — ближайший такой же цикл вперёд. Без дохода цикл начинается сегодня.
export function cycleStart(S, now = new Date()) {
  const today = startOfDay(now);
  const anchorIso = S.week && S.week.start;
  if (!anchorIso) return today;
  const anchor = parseDate(anchorIso);
  if (today <= anchor) return anchor;
  const schedule = scheduleOf(S);
  let start = anchor;
  let guard = 0;
  while (guard < 2000) {
    const end = nextIncomeDate(schedule, start);
    if (end > today) return start;
    start = end;
    guard += 1;
  }
  return start;
}

// Состояние текущего цикла дохода относительно момента now. Длина цикла
// зависит от графика: 7 дней для недельного, месяц для месячного и т. д.
// Бюджет цикла — не отдельный конверт, а свободные деньги (bagTotals): остаток +
// потраченное за цикл = сколько было свободно на его старте.
export function weekInfo(S, now = new Date()) {
  const today = startOfDay(now);
  const anchorIso = S.week && S.week.start ? S.week.start : null;
  const anchor = anchorIso ? parseDate(anchorIso) : null;
  const upcoming = Boolean(anchorIso && anchorIso > dateStr(today));
  const start = cycleStart(S, now);
  const startIso = dateStr(start);
  const end = nextIncomeDate(scheduleOf(S), start);
  const endIso = dateStr(end);
  const cycleDays = Math.max(1, diffDays(start, end));
  const free = bagTotals(S).free;
  const spent = spentInPeriod(S, startIso);
  // Доход «этого цикла» — только тот, что задал старт текущего цикла.
  const incomeWeek = Boolean(anchorIso) && startIso === anchorIso;
  const exists = Boolean(anchorIso) || free > 0 || spent > 0;
  return {
    exists,
    start,
    startIso,
    end,
    endIso,
    cycleDays,
    status: upcoming ? 'upcoming' : exists ? 'active' : 'none',
    active: exists && !upcoming,
    upcoming,
    free,
    spent,
    budget: Math.max(0, free) + spent,
    remaining: Math.max(0, free),
    leftover: Math.max(0, free),
    income: incomeWeek ? Math.round(S.week.income || 0) : 0,
    savedThisWeek: incomeWeek ? Math.round(S.week.saved || 0) : 0,
    hasIncome: incomeWeek,
  };
}

// План трат по дням цикла. Делится всегда одно и то же — свободные деньги
// (в банке минус накопления и резерв платежей). Лимит дня — их равная доля на
// оставшиеся дни: трата, перевод в накопления или пополнение платежа уменьшают
// свободные деньги и пересчитывают лимиты; оплата платежа берёт деньги из резерва
// и лимиты не трогает. Неистраченный остаток сам переходит в следующие дни.
export function computeDailyPlan(S, now = new Date()) {
  const today = startOfDay(now);
  const info = weekInfo(S, now);
  if (!info.exists) {
    return { ...info, todayPlan: 0, todayLeft: 0, spentToday: 0, spentPast: 0, available: 0, daysLeft: 0, days: [], plannedTotal: 0 };
  }
  const free = Math.max(0, info.free);
  const cycleDays = info.cycleDays || 7;
  const days = [];
  for (let i = 0; i < cycleDays; i += 1) {
    const d = addDays(info.start, i);
    const iso = dateStr(d);
    days.push({ date: iso, day: d, spent: spentOn(S, iso), cmp: diffDays(today, d), plan: 0, left: 0 });
  }
  const todayDay = days.find(x => x.cmp === 0) || null;
  const spentToday = todayDay ? todayDay.spent : 0;
  const spentPast = days.filter(x => x.cmp < 0).reduce((sum, x) => sum + x.spent, 0);
  const daysLeft = days.filter(x => x.cmp >= 0).length;
  const available = free;

  // Делит сумму на n дней целыми рублями: остаток от деления уходит в последние дни.
  const split = (total, n) => {
    if (n <= 0) return [];
    const base = Math.floor(total / n);
    const rest = total - base * n;
    return Array.from({ length: n }, (_, i) => base + (i >= n - rest ? 1 : 0));
  };

  let todayPlan = 0;
  let todayLeft = 0;
  let plannedTotal = 0;

  // Прошедшие дни: лимит, который был на тот день. Каждый следующий день получал
  // равную долю остатка, так что видно, уложился ли день в план.
  let pool = available + spentPast;
  const past = days.filter(x => x.cmp < 0);
  for (const day of past) {
    const remaining = days.filter(x => x.cmp >= day.cmp).length;
    day.plan = remaining > 0 ? Math.floor(pool / remaining) : 0;
    day.left = Math.max(0, day.plan - day.spent);
    pool = Math.max(0, pool - day.spent);
    plannedTotal += day.plan;
  }

  if (info.active) {
    const upcomingDays = days.filter(x => x.cmp >= 0);
    const [head] = split(available, upcomingDays.length);
    todayPlan = head;
    todayLeft = Math.max(0, todayPlan - spentToday);
    // Следующие дни — прогноз: если сегодняшний лимит будет израсходован (или уже
    // превышен), оставшееся делится между ними поровну.
    const futureDays = upcomingDays.slice(1);
    const futurePool = Math.max(0, available - Math.max(spentToday, todayPlan));
    const futureShares = split(futurePool, futureDays.length);
    if (todayDay) {
      todayDay.plan = todayPlan;
      todayDay.left = todayLeft;
      plannedTotal += todayPlan;
    }
    futureDays.forEach((day, i) => {
      day.plan = futureShares[i];
      day.left = futureShares[i];
      plannedTotal += day.plan;
    });
  } else {
    // Цикл дохода ещё не начался — делим свободные деньги поровну на весь цикл.
    split(available, cycleDays).forEach((share, i) => {
      days[i].plan = share;
      days[i].left = share;
      plannedTotal += share;
    });
  }

  return {
    ...info,
    todayPlan,
    todayLeft,
    spentToday,
    spentPast,
    available,
    daysLeft,
    days,
    plannedTotal,
  };
}

// Итог по «конвертам»: накопления и резерв платежей — назначено, остальное свободно.
// Свободные деньги = в банке − накопления − резерв платежей. Они же — бюджет недели
// и единственный источник трат и переводов в накопления.
export function bagTotals(S) {
  const bank = Math.round(S.bank || 0);
  const saved = Math.round(S.saved || 0);
  const bills = activePayments(S).reduce((sum, p) => sum + Math.round(p.reserved || 0), 0);
  const free = bank - saved - bills;
  return {
    bank, saved, bills, free,
    envelopes: saved + bills,
  };
}

// Норма накоплений на одну выплату: остаток цели делится на число выплат
// до срока с учётом выбранного графика дохода.
export function goalWeeklyNeed(S) {
  const left = Math.max(0, S.goal.target - S.saved);
  if (left <= 0) return 0;
  if (!(S.goal.months > 0)) return 0;
  const paychecks = S.goal.months * paychecksPerMonth(scheduleOf(S));
  return Math.ceil(left / Math.max(0.0001, paychecks));
}

export function goalPaycheckNeed(S) {
  return goalWeeklyNeed(S);
}

export function goalStats(S, now = new Date()) {
  const g = S.goal;
  const saved = Math.max(0, S.saved);
  const target = Math.max(0, g.target);
  const left = Math.max(0, target - saved);
  const progress = target > 0 ? Math.min(100, (saved / target) * 100) : 0;
  const required = goalWeeklyNeed(S);
  const contributions = S.transactions.filter(t => t.bucket === 'savings' && t.type === 'allocation');
  const totalContributed = contributions.reduce((a, t) => a + t.amount, 0);
  const first = contributions.length ? Math.min(...contributions.map(t => t.createdAt || Date.now())) : null;
  const elapsedWeeks = first ? Math.max(1, (Date.now() - first) / (7 * 86400000)) : 0;
  const actualWeekly = contributions.length ? totalContributed / elapsedWeeks : 0;
  const pace = actualWeekly || required;
  const etaWeeks = left <= 0 ? 0 : pace > 0 ? Math.ceil(left / pace) : null;
  const forecastDate = etaWeeks ? new Date(Date.now() + etaWeeks * 7 * 86400000) : null;
  return { saved, target, left, progress, required, actualWeekly, totalContributed, etaWeeks, forecastDate, done: left <= 0 };
}

// ── Распределение зарплаты ────────────────────────────────────────────────────

// Расчёт распределения дохода. Если savings/bills не переданы — автоматический режим.
export function computeDistribution(S, { amount, date, savings, bills }) {
  const total = Math.max(0, Math.round(Number(amount) || 0));
  const d = startOfDay(parseDate(date));
  const dIso = dateStr(d);
  const today = startOfDay(new Date());
  const schedule = scheduleOf(S);

  // Доход в тот же день, что и старт текущего цикла, дополняет цикл. Любой
  // другой доход открывает новый цикл с даты поступления.
  const curStartIso = dateStr(cycleStart(S, today));
  const sameWeek = Boolean(S.week.start) && S.week.start === dIso && curStartIso === dIso;

  // Цикл дохода: от даты поступления до следующей ожидаемой выплаты по графику.
  // Если доход внесён задним числом и его цикл уже прошёл, сдвигаем цикл вперёд
  // по тому же графику, чтобы распределить деньги на актуальный период.
  let windowStart = d;
  let windowEnd = nextIncomeDate(schedule, d);
  if (d <= today) {
    let guard = 0;
    while (windowEnd <= today && guard < 500) {
      windowStart = windowEnd;
      windowEnd = nextIncomeDate(schedule, windowStart);
      guard += 1;
    }
  }
  const ref = d > today ? d : today;
  const days = Math.max(1, diffDays(ref, windowEnd));
  const cycleDays = Math.max(1, diffDays(windowStart, windowEnd));
  const windowStartIso = dateStr(windowStart);
  const billsPlan = planBillsFrom(S, windowStart);
  const billNeed = billsPlan.total;
  const goalNeed = goalWeeklyNeed(S);
  const alreadySaved = sameWeek ? Math.round(S.week.saved || 0) : 0;
  const autoSavings = Math.max(0, goalNeed - alreadySaved);
  const maxSavings = Math.max(0, S.goal.target - S.saved);

  let b;
  let s;
  if (savings === undefined || savings === null) {
    b = Math.min(total, billNeed);
    s = Math.min(total - b, autoSavings);
  } else {
    s = Math.min(Math.max(0, Math.round(savings)), Math.min(total, Math.max(0, maxSavings)));
    const maxBills = Math.min(billNeed, total - s);
    b = bills === undefined || bills === null ? Math.min(maxBills, Math.max(0, billNeed)) : Math.min(Math.max(0, Math.round(bills)), maxBills);
  }
  const main = Math.max(0, total - b - s);

  // Как деньги распределятся между платежами: сначала обязательные, затем гибкие.
  const billShares = [];
  let left = b;
  for (const priority of ['required', 'flexible']) {
    const group = billsPlan.items.filter(x => x.priority === priority && x.need > 0);
    if (!group.length || left <= 0) continue;
    const groupNeed = group.reduce((sum, x) => sum + x.need, 0);
    const groupMoney = Math.min(left, groupNeed);
    const shares = splitByWeights(groupMoney, group.map(x => x.need));
    group.forEach((x, i) => billShares.push({ id: x.id, name: x.name, due: x.due, put: shares[i], need: x.need }));
    left -= groupMoney;
  }
  const fundedBills = billShares.reduce((sum, x) => sum + x.put, 0);
  const billShortfall = Math.max(0, billNeed - fundedBills);

  // Свободные деньги уже на счёте (сверх накоплений и резерва) остаются в общем
  // котле: после дохода свободно = было свободно + часть дохода «на жизнь».
  const bags = bagTotals(S);
  const freeNow = Math.max(0, bags.free);
  const freeAfter = freeNow + main;
  // Предпросмотр дневного лимита: свободные деньги после дохода делятся на дни,
  // оставшиеся до следующей ожидаемой выплаты. Доход на будущую дату — на весь цикл.
  const dailyPreview = Math.floor(freeAfter / days);

  return {
    amount: total,
    date,
    weekStart: windowStartIso,
    weekEnd: dateStr(windowEnd),
    cycleDays,
    savings: s,
    bills: b,
    main,
    freeNow,
    freeAfter,
    billNeed,
    fundedBills,
    billShortfall,
    billShares,
    billItems: billsPlan.items,
    goalNeed,
    goalLeft: maxSavings,
    savedThisWeek: alreadySaved,
    dailyPreview,
    daysLeft: days,
    sameWeek,
  };
}

// Применяет распределение к состоянию. Возвращает true при успехе.
export function applyDistribution(S, plan) {
  if (!plan || plan.amount <= 0) return false;
  if (plan.savings + plan.bills + plan.main !== plan.amount) return false;

  const now = Date.now();
  S.bank = Math.round(S.bank) + plan.amount;
  S.saved = Math.round(S.saved) + plan.savings;
  S.goal.saved = S.saved;

  for (const share of plan.billShares) {
    const p = S.payments.find(x => x.id === share.id);
    if (p) p.reserved = Math.round(p.reserved || 0) + share.put;
  }

  // Цикл хранит только дату фактического дохода (якорь графика), доход и взносы
  // на цель. Остаток не храним: он всегда равен свободным деньгам, а неистраченное
  // с прошлых дней уже входит в freeAfter.
  if (plan.sameWeek) {
    S.week.income = Math.round(S.week.income || 0) + plan.amount;
    S.week.saved = Math.round(S.week.saved || 0) + plan.savings;
  } else {
    S.week = { start: plan.date, income: plan.amount, saved: plan.savings };
  }

  S.transactions.push({
    id: uid(), type: 'income', amount: plan.amount, note: plan.label || 'Зарплата',
    category: plan.category || 'salary', date: plan.date, createdAt: now, bucket: 'income',
  });
  if (plan.savings > 0) {
    S.transactions.push({
      id: uid(), type: 'allocation', amount: plan.savings, note: 'В накопления из дохода',
      category: 'savings', date: plan.date, createdAt: now + 1, bucket: 'savings',
    });
  }

  const lines = plan.billShares.filter(x => x.put > 0).map(x => ({ name: x.name, put: x.put, need: x.need, due: x.due }));
  S.lastDistribution = {
    income: plan.amount, date: plan.date, savings: plan.savings, bills: plan.bills, main: plan.main,
    freeBefore: plan.freeNow, freeAfter: plan.freeAfter,
    weekStart: plan.weekStart, weekEnd: plan.weekEnd,
    billShortfall: plan.billShortfall, goalNeed: plan.goalNeed, lines,
    daily: plan.dailyPreview,
    at: now,
  };
  return true;
}

// ── Операции ──────────────────────────────────────────────────────────────────

export function addExpense(S, { amount, note, category, date }) {
  const value = Math.round(Number(amount) || 0);
  if (value <= 0) return { ok: false, error: 'Введи сумму больше нуля' };
  if (value > S.bank) return { ok: false, error: 'На счёте недостаточно денег' };
  // Тратить можно только свободные деньги: накопления и резерв платежей неприкосновенны.
  const { free } = bagTotals(S);
  if (value > free) {
    return {
      ok: false,
      error: free > 0
        ? `Свободных денег только ${free} ₽ — остальное в накоплениях и резерве платежей`
        : 'Свободных денег нет — всё на счёте уже в накоплениях и резерве платежей',
    };
  }
  S.bank = Math.round(S.bank) - value;
  S.transactions.push({
    id: uid(), type: 'expense', amount: value, note: note || 'Расход', category: category || 'other',
    date: date || dateStr(new Date()), createdAt: Date.now(), bucket: 'main',
  });
  return { ok: true };
}

export function reconcileDay(S, { total, date }) {
  const target = Math.max(0, Math.round(Number(total) || 0));
  const current = spentOn(S, date);
  const diff = target - current;
  if (diff > 0 && diff > S.bank) return { ok: false, error: 'На счёте недостаточно денег' };
  const { free } = bagTotals(S);
  if (diff > free) return { ok: false, error: `Свободных денег только ${Math.max(0, free)} ₽ — остальное в накоплениях и резерве платежей` };
  if (diff > 0) {
    S.bank = Math.round(S.bank) - diff;
    S.transactions.push({
      id: uid(), type: 'expense', amount: diff, note: 'Дополнение по итогу дня', category: 'other',
      date, createdAt: Date.now(), bucket: 'main',
    });
  } else if (diff < 0) {
    S.bank = Math.round(S.bank) - diff;
    S.transactions.push({
      id: uid(), type: 'expense_correction', amount: -diff, note: 'Корректировка итога дня', category: 'other',
      date, createdAt: Date.now(), bucket: 'main',
    });
  }
  return { ok: true, diff };
}

// Пополнение накоплений.
//  • source = 'transfer' — перевод внутри счёта из свободных денег: они становятся
//    накоплениями, поэтому свободные деньги, остаток недели и дневной лимит
//    уменьшаются, а резерв платежей не трогается.
//  • source = 'cash' — отдельное пополнение наличными: банк и накопления растут
//    одинаково, свободные деньги и дневной лимит не меняются.
export function addSavings(S, amount, source = 'transfer') {
  const value = Math.round(Number(amount) || 0);
  if (value <= 0) return { ok: false, error: 'Введи сумму больше нуля' };
  const date = dateStr(new Date());
  const now = Date.now();
  const reached = () => S.goal.target > 0 && S.saved >= S.goal.target;

  if (source === 'cash') {
    S.bank = Math.round(S.bank) + value;
    S.saved = Math.round(S.saved) + value;
    S.goal.saved = S.saved;
    S.transactions.push({
      id: uid(), type: 'allocation', amount: value, note: 'Пополнение накоплений наличными', category: 'savings',
      date, createdAt: now, bucket: 'savings', source: 'cash',
    });
    return { ok: true, source: 'cash', reached: reached() };
  }

  const { free } = bagTotals(S);
  if (value > free) {
    return {
      ok: false,
      error: free > 0
        ? `Свободно только ${free} ₽ — остальное уже в накоплениях и резерве платежей`
        : 'Свободных денег нет — всё уже в накоплениях и резерве платежей',
    };
  }
  S.saved = Math.round(S.saved) + value;
  S.goal.saved = S.saved;
  S.transactions.push({
    id: uid(), type: 'allocation', amount: value, note: 'Перевод в накопления', category: 'savings',
    date, createdAt: now, bucket: 'savings', source: 'transfer',
  });
  return { ok: true, source: 'transfer', reached: reached() };
}

export function addPayment(S, data) {
  const amount = Math.round(Number(data.amount) || 0);
  if (!data.name || !String(data.name).trim()) return { ok: false, error: 'Укажи название платежа' };
  if (amount <= 0) return { ok: false, error: 'Укажи сумму платежа' };
  const day = Math.min(31, Math.max(1, Math.round(Number(data.day) || 1)));
  const period = ['monthly', 'weekly', 'yearly'].includes(data.period) ? data.period : 'monthly';
  const payment = {
    id: uid(), name: String(data.name).trim(), amount, day: period === 'weekly' ? ((day - 1) % 7) + 1 : day,
    month: Math.min(11, Math.max(0, Math.round(Number(data.month ?? 0)) || 0)),
    period, priority: data.priority === 'flexible' ? 'flexible' : 'required',
    active: true, reserved: 0, paidThrough: null, createdAt: Date.now(),
  };
  S.payments.push(payment);
  return { ok: true, payment };
}

export function removePayment(S, id) {
  const p = S.payments.find(x => x.id === id);
  if (!p) return false;
  // Зарезервированные деньги остаются на счёте и возвращаются в свободные —
  // остаток недели и дневной лимит вырастут.
  S.payments = S.payments.filter(x => x.id !== id);
  return true;
}

// Оплата регулярного платежа: деньги уходят из резерва и со счёта.
export function payBill(S, id, date) {
  const p = S.payments.find(x => x.id === id);
  if (!p) return { ok: false, error: 'Платёж не найден' };
  const due = paymentDue(p, new Date());
  const amount = Math.round(p.amount);
  if (amount > S.bank) return { ok: false, error: 'На счёте недостаточно денег для оплаты' };
  const fromReserve = Math.min(Math.round(p.reserved || 0), amount);
  S.bank = Math.round(S.bank) - amount;
  p.reserved = Math.max(0, Math.round(p.reserved || 0) - fromReserve);
  p.paidThrough = dateStr(due);
  S.transactions.push({
    id: uid(), type: 'bill_payment', amount, note: p.name, category: 'bills', paymentId: p.id,
    date: date || dateStr(new Date()), createdAt: Date.now(), bucket: 'bills',
  });
  return { ok: true, name: p.name, amount, due };
}

// Удаление операции из истории с пересчётом баланса и конвертов.
export function deleteTransaction(S, id) {
  const t = S.transactions.find(x => x.id === id);
  if (!t) return { ok: false, error: 'Операция не найдена' };
  if (t.type === 'income') return { ok: false, error: 'Доход нельзя удалить — измените баланс в настройках' };
  if (t.type === 'allocation') {
    const amount = Math.round(t.amount);
    if (S.saved < amount) return { ok: false, error: 'На накоплениях недостаточно денег для отмены' };
    S.saved -= amount;
    S.goal.saved = S.saved;
    // Пополнение наличными увеличивало и счёт — при отмене забираем и оттуда.
    if (t.source === 'cash') {
      if (S.bank < amount) return { ok: false, error: 'На счёте недостаточно денег для отмены' };
      S.bank = Math.round(S.bank) - amount;
    }
    S.transactions = S.transactions.filter(x => x.id !== id);
    return { ok: true };
  }
  if (t.type === 'bill_payment') return { ok: false, error: 'Оплаченный платёж не удаляется' };
  // Расход или корректировка: возвращаем деньги на счёт.
  if (t.type === 'expense') S.bank = Math.round(S.bank) + Math.round(t.amount);
  if (t.type === 'expense_correction') S.bank = Math.round(S.bank) - Math.round(t.amount);
  S.transactions = S.transactions.filter(x => x.id !== id);
  return { ok: true };
}

// Прогноз взносов по платежам на несколько циклов дохода вперёд.
export function buildForecast(S, fromDate = new Date(), count = 4) {
  const schedule = scheduleOf(S);
  const firstStart = cycleStart(S, fromDate);
  const starts = [firstStart];
  for (let i = 1; i < count; i += 1) starts.push(nextIncomeDate(schedule, starts[i - 1]));
  const ends = starts.map(ws => nextIncomeDate(schedule, ws));
  const rows = activePayments(S).map(p => {
    let reserved = Math.round(p.reserved || 0);
    let paidThrough = p.paidThrough || null;
    const copies = starts.map((ws, k) => {
      const wsIso = dateStr(ws);
      const cycleEnd = ends[k];
      const due = paymentDue({ ...p, paidThrough }, ws);
      const periodsLeft = periodsUntilDue(S, ws, due);
      const remaining = Math.max(0, Math.round(p.amount) - reserved);
      const need = remaining > 0 ? Math.min(remaining, Math.ceil(remaining / periodsLeft)) : 0;
      reserved += need;
      const dueIso = dateStr(due);
      // Если платёж наступает в этом цикле — считаем его оплаченным из резерва.
      const isDueCycle = due < cycleEnd;
      if (isDueCycle) {
        reserved = Math.max(0, reserved - Math.round(p.amount));
        paidThrough = dueIso;
      }
      return {
        cycleStart: wsIso,
        weekStart: wsIso,
        cycleEnd: dateStr(cycleEnd),
        weekEnd: dateStr(cycleEnd),
        due: dueIso,
        need,
        periodsLeft,
        weeksLeft: periodsLeft,
        dueThisCycle: isDueCycle,
        dueThisWeek: isDueCycle,
      };
    });
    return { payment: p, cells: copies };
  });
  const totals = starts.map((_, k) => rows.reduce((sum, r) => sum + r.cells[k].need, 0));
  return { starts, ends, rows, totals };
}

// Статистика по месяцам для графика доходов и расходов.
export function monthStats(S, year, month) {
  const first = new Date(year, month, 1, 12);
  const last = new Date(year, month + 1, 0, 12);
  const count = daysInMonth(first);
  const days = Array.from({ length: count }, (_, i) => ({
    date: new Date(year, month, i + 1, 12), day: i + 1, income: 0, expense: 0,
  }));
  let saved = 0;
  for (const t of S.transactions) {
    if (!t.date) continue;
    const d = parseDate(t.date);
    if (d < first || d > last) continue;
    const bucket = days[d.getDate() - 1];
    if (!bucket) continue;
    if (t.type === 'income') bucket.income += t.amount;
    else if (t.type === 'expense' || t.type === 'bill_payment') bucket.expense += t.amount;
    else if (t.type === 'expense_correction') bucket.expense = Math.max(0, bucket.expense - t.amount);
    else if (t.type === 'allocation' && t.bucket === 'savings') saved += t.amount;
  }
  // Недельные корзины по 7 дней внутри месяца.
  const weeks = [];
  for (let start = 0; start < count; start += 7) {
    const end = Math.min(count, start + 7);
    const slice = days.slice(start, end);
    weeks.push({
      from: start + 1, to: end,
      income: slice.reduce((a, x) => a + x.income, 0),
      expense: slice.reduce((a, x) => a + x.expense, 0),
    });
  }
  const income = days.reduce((a, x) => a + x.income, 0);
  const expense = days.reduce((a, x) => a + x.expense, 0);
  return { year, month, first, last, days, weeks, income, expense, saved, net: income - expense };
}
