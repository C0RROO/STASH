// Модель графика дохода. Модуль не зависит от DOM: хранит настройки расписания,
// считает следующие даты выплат и длину цикла для распределения денег.
//
// Поддерживаются разные ритмы: раз в месяц, дважды в месяц, раз в неделю
// (в том числе с окном дней вроде вт–чт), раз в две недели, каждые N дней и
// нерегулярный доход. Цикл всегда начинается с фактической даты поступления:
// деньги делятся по дням до следующей ожидаемой выплаты.

import { parseDate, addDays, diffDays, daysInMonth, daysWord } from './dates.js';

export const SCHEDULE_TYPES = [
  { id: 'monthly', label: 'Раз в месяц', hint: 'Одна выплата в месяц' },
  { id: 'semimonthly', label: 'Дважды в месяц', hint: 'Например, 5 и 20 числа' },
  { id: 'weekly', label: 'Раз в неделю', hint: 'Один день или окно дней' },
  { id: 'biweekly', label: 'Раз в 2 недели', hint: 'Каждые 14 дней' },
  { id: 'interval', label: 'Каждые N дней', hint: 'Свой интервал' },
  { id: 'irregular', label: 'Нерегулярно', hint: 'Дата прихода плавает' },
];

export const WEEKDAYS = [
  { value: 1, short: 'пн', label: 'Понедельник' },
  { value: 2, short: 'вт', label: 'Вторник' },
  { value: 3, short: 'ср', label: 'Среда' },
  { value: 4, short: 'чт', label: 'Четверг' },
  { value: 5, short: 'пт', label: 'Пятница' },
  { value: 6, short: 'сб', label: 'Суббота' },
  { value: 7, short: 'вс', label: 'Воскресенье' },
];

const TYPE_SET = new Set(SCHEDULE_TYPES.map(t => t.id));

function clampInt(value, fallback, min, max) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

export function defaultSchedule() {
  return {
    type: 'weekly',
    day: 10,
    days: [5, 20],
    weekday: 1,
    intervalDays: 14,
    range: null,
  };
}

export function normalizeSchedule(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const type = TYPE_SET.has(src.type) ? src.type : 'weekly';
  const day = clampInt(src.day, 10, 1, 31);
  let d1 = clampInt(Array.isArray(src.days) ? src.days[0] : src.days?.first, 5, 1, 31);
  let d2 = clampInt(Array.isArray(src.days) ? src.days[1] : src.days?.second, 20, 1, 31);
  if (d1 === d2) d2 = d1 === 31 ? 1 : d1 + 1;
  const days = [d1, d2].sort((a, b) => a - b);
  const weekday = clampInt(src.weekday, 1, 1, 7);
  const intervalDays = clampInt(src.intervalDays, 14, 1, 60);
  let range = null;
  if (src.range && typeof src.range === 'object') {
    const start = clampInt(src.range.start, 2, 1, 7);
    const end = clampInt(src.range.end, 4, 1, 7);
    if (start !== end) range = { start, end };
  }
  return { type, day, days, weekday, intervalDays, range };
}

// Проверка сырых значений из формы до нормализации (чтобы не подменять
// опечатку молча, а показать понятную ошибку).
export function validateSchedule(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const inRange = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  if (s.type === 'monthly') {
    if (!inRange(Number(s.day), 1, 31)) return { ok: false, error: 'Укажи день месяца от 1 до 31' };
  } else if (s.type === 'semimonthly') {
    const d1 = Number(Array.isArray(s.days) ? s.days[0] : NaN);
    const d2 = Number(Array.isArray(s.days) ? s.days[1] : NaN);
    if (!inRange(d1, 1, 31) || !inRange(d2, 1, 31)) return { ok: false, error: 'Укажи оба дня месяца от 1 до 31' };
    if (d1 === d2) return { ok: false, error: 'Две выплаты должны быть в разные дни' };
  } else if (s.type === 'weekly' || s.type === 'biweekly') {
    if (s.range) {
      if (!inRange(Number(s.range.start), 1, 7) || !inRange(Number(s.range.end), 1, 7)) {
        return { ok: false, error: 'Выбери начало и конец окна выплат' };
      }
      if (Number(s.range.start) === Number(s.range.end)) return { ok: false, error: 'Окно выплат должно занимать хотя бы два дня недели' };
    } else if (!inRange(Number(s.weekday), 1, 7)) {
      return { ok: false, error: 'Выбери день недели выплаты' };
    }
  } else if (s.type === 'interval' || s.type === 'irregular') {
    if (!inRange(Number(s.intervalDays), 1, 60)) return { ok: false, error: 'Укажи интервал от 1 до 60 дней' };
  } else {
    return { ok: false, error: 'Выбери график дохода' };
  }
  return { ok: true };
}

export function weekdayLabel(value, short = true) {
  const found = WEEKDAYS.find(d => d.value === clampInt(value, 1, 1, 7));
  return found ? (short ? found.short : found.label) : '';
}

function asNoon(value) {
  const d = typeof value === 'string' ? parseDate(value) : value;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
}

function monthDate(year, month, day) {
  const first = new Date(year, month, 1, 12);
  const dim = daysInMonth(first);
  return new Date(year, month, Math.min(day, dim), 12);
}

// Ближайшие запланированные даты для месячного/полумесячного графика.
function monthlySlotsAround(schedule, date) {
  const days = schedule.type === 'semimonthly' ? schedule.days : [schedule.day];
  const slots = [];
  for (let off = -1; off <= 2; off += 1) {
    const base = new Date(date.getFullYear(), date.getMonth() + off, 1, 12);
    for (const day of days) slots.push(monthDate(base.getFullYear(), base.getMonth(), day));
  }
  const seen = new Set();
  return slots
    .filter(d => {
      const key = d.getTime();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a - b);
}

// Следующая ожидаемая дата дохода после date (строго позже).
export function nextIncomeDate(schedule, value) {
  const s = schedule || defaultSchedule();
  const date = asNoon(value);
  if (s.type === 'monthly' || s.type === 'semimonthly') {
    const slots = monthlySlotsAround(s, date);
    let nearest = slots[0];
    let best = Infinity;
    for (const slot of slots) {
      const gap = diffDays(date, slot);
      const dist = Math.abs(gap);
      // При равной удалённости выбираем будущую выплату: доход мог прийти заранее.
      if (dist < best || (dist === best && gap >= 0 && diffDays(date, nearest) < 0)) {
        best = dist;
        nearest = slot;
      }
    }
    const next = slots.find(slot => slot > nearest);
    return next || addDays(nearest, 30);
  }
  if (s.type === 'weekly') return addDays(date, 7);
  if (s.type === 'biweekly') return addDays(date, 14);
  const interval = Math.max(1, clampInt(s.intervalDays, 14, 1, 60));
  return addDays(date, interval);
}

export function cycleLengthDays(schedule, startDate) {
  const start = asNoon(startDate);
  return Math.max(1, diffDays(start, nextIncomeDate(schedule || defaultSchedule(), start)));
}

// Сколько выплат в среднем приходит за месяц — для расчёта нормы накоплений.
export function paychecksPerMonth(schedule) {
  const s = schedule || defaultSchedule();
  if (s.type === 'monthly') return 1;
  if (s.type === 'semimonthly') return 2;
  if (s.type === 'weekly') return 4.345;
  if (s.type === 'biweekly') return 2.1725;
  const interval = Math.max(1, Number(s.intervalDays) || 14);
  return 30.4375 / interval;
}

export function scheduleSummary(schedule) {
  const s = normalizeSchedule(schedule);
  if (s.type === 'monthly') return `Раз в месяц, ${s.day} числа`;
  if (s.type === 'semimonthly') return `Дважды в месяц, ${s.days[0]} и ${s.days[1]} числа`;
  if (s.type === 'weekly') {
    return s.range
      ? `Раз в неделю, ${weekdayLabel(s.range.start)}–${weekdayLabel(s.range.end)}`
      : `Раз в неделю, ${weekdayLabel(s.weekday)}`;
  }
  if (s.type === 'biweekly') {
    return s.range
      ? `Раз в 2 недели, ${weekdayLabel(s.range.start)}–${weekdayLabel(s.range.end)}`
      : `Раз в 2 недели, ${weekdayLabel(s.weekday)}`;
  }
  if (s.type === 'interval') return `Раз в ${s.intervalDays} ${daysWord(s.intervalDays)}`;
  return `Нерегулярно, примерно раз в ${s.intervalDays} ${daysWord(s.intervalDays)}`;
}

export function schedulePreview(schedule) {
  const s = normalizeSchedule(schedule);
  if (s.type === 'monthly') {
    return `Деньги делятся на дни до следующей выплаты — обычно около месяца. Если в месяце меньше дней, выплата в последний день месяца.`;
  }
  if (s.type === 'semimonthly') {
    return `Цикл идёт от фактической выплаты до следующей по графику — обычно 13–16 дней.`;
  }
  if (s.type === 'weekly') {
    return s.range
      ? `Доход приходит в окно ${weekdayLabel(s.range.start)}–${weekdayLabel(s.range.end)}. Цикл — 7 дней с фактической даты поступления.`
      : `Цикл — 7 дней с даты поступления. Если доход задержится, свободные деньги просто растянутся до следующей выплаты.`;
  }
  if (s.type === 'biweekly') {
    return s.range
      ? `Доход приходит в окно ${weekdayLabel(s.range.start)}–${weekdayLabel(s.range.end)}. Цикл — 14 дней с фактической даты поступления.`
      : `Цикл — 14 дней с даты поступления.`;
  }
  if (s.type === 'interval') {
    return `Цикл — ${s.intervalDays} ${daysWord(s.intervalDays)} с даты поступления.`;
  }
  return `Ориентир — ${s.intervalDays} ${daysWord(s.intervalDays)} на одну выплату. Цикл каждый раз начинается заново с фактической даты дохода.`;
}

export function cycleTitle(schedule) {
  const type = normalizeSchedule(schedule).type;
  if (type === 'monthly') return 'Текущий месяц';
  if (type === 'semimonthly') return 'Текущий период';
  if (type === 'weekly') return 'Текущая неделя';
  if (type === 'biweekly') return 'Текущие две недели';
  return 'Текущий цикл';
}

export function cycleEndLabel(schedule) {
  const type = normalizeSchedule(schedule).type;
  if (type === 'monthly') return 'До конца месяца';
  if (type === 'semimonthly') return 'До конца периода';
  if (type === 'weekly') return 'До конца недели';
  if (type === 'biweekly') return 'До конца двух недель';
  return 'До конца цикла';
}

export function cycleBalanceNote(schedule) {
  const type = normalizeSchedule(schedule).type;
  if (type === 'monthly') return 'остаток месяца';
  if (type === 'semimonthly') return 'остаток периода';
  if (type === 'weekly') return 'остаток недели';
  if (type === 'biweekly') return 'остаток двух недель';
  return 'остаток цикла';
}

export function cyclePill(schedule) {
  const type = normalizeSchedule(schedule).type;
  if (type === 'monthly') return 'месяц';
  if (type === 'semimonthly') return 'период';
  if (type === 'weekly') return 'неделя';
  if (type === 'biweekly') return '2 недели';
  return 'цикл';
}

export function cyclePeriodIn(schedule) {
  const type = normalizeSchedule(schedule).type;
  if (type === 'monthly') return 'в этом месяце';
  if (type === 'semimonthly') return 'в этом периоде';
  if (type === 'weekly') return 'на этой неделе';
  if (type === 'biweekly') return 'в этих двух неделях';
  return 'в этом цикле';
}

export function cycleFreeTitle(schedule) {
  const type = normalizeSchedule(schedule).type;
  if (type === 'monthly') return 'Свободно до конца месяца';
  if (type === 'semimonthly') return 'Свободно до конца периода';
  if (type === 'weekly') return 'Свободно на неделю';
  if (type === 'biweekly') return 'Свободно на две недели';
  return 'Свободно до конца цикла';
}
