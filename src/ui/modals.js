// Сценарии модальных окон: доход с распределением, расход, итог дня,
// регулярный платёж, цель, пополнение накоплений, настройки и подтверждения.

import { getState, update, exportJson, importJson, reset } from '../state/store.js';
import {
  computeDistribution, applyDistribution, computeDailyPlan, addExpense, reconcileDay,
  addPayment, addSavings, payBill, removePayment, deleteTransaction,
  bagTotals, goalStats, paymentDue, cycleStart,
} from '../core/finance.js';
import { rub, fmt, toNumber, pct } from '../core/money.js';
import { dateStr, niceDate, addDays, plural } from '../core/dates.js';
import {
  normalizeSchedule, validateSchedule, scheduleSummary, schedulePreview,
  paychecksPerMonth, cyclePeriodIn, cycleBalanceNote,
} from '../core/schedule.js';
import { open, close, body as modalBody, setTitle, setVariant } from './modal.js';
import { mountScheduleEditor } from './schedule-form.js';
import { icon } from './icons.js';
import { esc } from './html.js';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, category } from './catalog.js';
import { toast } from './toast.js';
import { playSound } from './sound.js';
import { confetti, floatText, prefersReducedMotion } from './effects.js';

let pendingIncome = null;
let confirmAction = null;

// ── Подтверждение действия ──────────────────────────────────────────────────

export function confirmDialog({ title, text, confirmLabel = 'Подтвердить', danger = false, onConfirm }) {
  confirmAction = onConfirm;
  open({
    title,
    eyebrow: danger ? 'Требует подтверждения' : 'Подтверждение',
    body: `<p class="modal-text">${esc(text)}</p>
      <div class="form-actions">
        <button class="btn" type="button" data-modal-close>Отмена</button>
        <button class="btn ${danger ? 'danger' : 'primary'}" type="button" id="confirmYes">${esc(confirmLabel)}</button>
      </div>`,
    onClose: () => { confirmAction = null; },
  });
  const yes = document.getElementById('confirmYes');
  if (yes) yes.addEventListener('click', () => {
    const fn = confirmAction;
    close();
    if (typeof fn === 'function') fn();
  });
  const cancel = modalBody()?.querySelector('[data-modal-close]');
  if (cancel) cancel.addEventListener('click', () => close());
}

// ── Доход и распределение ───────────────────────────────────────────────────

function incomeFormHTML(S) {
  const today = dateStr(new Date());
  return `<form id="incomeForm" novalidate>
    <div class="field">
      <label for="inAmount">Сумма поступления, ₽</label>
      <div class="input-money big"><input id="inAmount" type="number" inputmode="decimal" min="1" step="1" placeholder="60 000" autocomplete="off"><span>₽</span></div>
    </div>
    <div class="form-grid">
      <div class="field">
        <label for="inType">Тип дохода</label>
        <select id="inType">${INCOME_CATEGORIES.map(c => `<option value="${c.id}">${c.label}</option>`).join('')}</select>
      </div>
      <div class="field">
        <label for="inDate">Дата поступления</label>
        <input id="inDate" type="date" value="${today}">
      </div>
    </div>
    <div class="field">
      <label>Режим распределения</label>
      <div class="segmented block" id="inModeSeg" role="group">
        <button type="button" data-mode="auto" class="${S.mode === 'auto' ? 'active' : ''}">${icon('sparkles', { size: 13 })} Автоматически</button>
        <button type="button" data-mode="manual" class="${S.mode === 'manual' ? 'active' : ''}">${icon('sliders-horizontal', { size: 13 })} Настроить вручную</button>
      </div>
    </div>
    <p class="modal-text small">Сначала STASH отложит части на ближайшие регулярные платежи, затем — часть на цель с учётом графика «${esc(scheduleSummary(S.schedule))}». Остаток станет свободными деньгами: их можно тратить, и они делятся по дням до следующей выплаты.</p>
    <p class="field-error" id="incomeError"></p>
    <button class="btn primary lg block" type="submit">Показать распределение</button>
  </form>`;
}

export function openIncome(prefill = {}) {
  pendingIncome = null;
  open({ title: 'Внести доход', eyebrow: 'Поступление', body: incomeFormHTML(getState()) });
  const form = document.getElementById('incomeForm');
  const seg = document.getElementById('inModeSeg');
  let mode = getState().mode === 'manual' ? 'manual' : 'auto';
  seg.addEventListener('click', e => {
    const btn = e.target.closest('[data-mode]');
    if (!btn) return;
    mode = btn.dataset.mode;
    seg.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === btn));
    playSound('tap');
  });
  const amount = document.getElementById('inAmount');
  if (prefill.amount) amount.value = prefill.amount;
  const err = document.getElementById('incomeError');
  form.addEventListener('submit', e => {
    e.preventDefault();
    const value = toNumber(amount.value);
    if (!(value > 0)) {
      err.textContent = 'Введи сумму больше нуля';
      amount.classList.add('invalid');
      amount.focus();
      playSound('error');
      return;
    }
    err.textContent = '';
    amount.classList.remove('invalid');
    pendingIncome = {
      amount: Math.round(value),
      category: document.getElementById('inType').value,
      label: document.getElementById('inType').selectedOptions[0]?.textContent || 'Доход',
      date: document.getElementById('inDate').value || dateStr(new Date()),
      manual: mode === 'manual',
      savings: undefined,
      bills: undefined,
    };
    if (pendingIncome.manual) {
      const auto = computeDistribution(getState(), { amount: pendingIncome.amount, date: pendingIncome.date });
      pendingIncome.savings = auto.savings;
      pendingIncome.bills = auto.bills;
    }
    playSound('tap');
    renderDistribution();
  });
  setTimeout(() => amount.focus({ preventScroll: true }), 60);
}

// Три конверта распределения: цвет и подпись используются и в карточках, и в объяснении.
const ENVELOPES = {
  savings: { label: 'Накопления', icon: 'piggy-bank' },
  bills: { label: 'Платежи', icon: 'receipt-text' },
  life: { label: 'На жизнь', icon: 'wallet' },
};

function flowSVG(plan) {
  const days = plan.daysLeft;
  const daysWord = plural(days, 'ДЕНЬ', 'ДНЯ', 'ДНЕЙ');
  const pSav = Math.round(pct(plan.savings, plan.amount));
  const pBills = Math.round(pct(plan.bills, plan.amount));
  const pMain = Math.max(0, 100 - pSav - pBills);
  const mainShare = pMain === 0 && plan.freeNow > 0 ? 'перенос' : `${pMain}%`;
  const node = (y, tone, label, amount, share) => `<g class="flow-target">
      <rect x="300" y="${y}" width="286" height="66" rx="14" class="flow-node"/>
      <rect x="300" y="${y}" width="5" height="66" rx="2.5" fill="var(--${tone})"/>
      <text x="320" y="${y + 25}" class="flow-small">${label}</text>
      <text x="320" y="${y + 49}" class="flow-value">${fmt(amount)} ₽</text>
      <text x="570" y="${y + 49}" text-anchor="end" class="flow-share" fill="var(--${tone})">${share}</text>
    </g>`;
  const curve = y => `M170 125 C 238 125, 232 ${y + 33}, 300 ${y + 33}`;
  const path = (y, tone, dur) => `<path d="${curve(y)}" class="flow-path" stroke="var(--${tone})"/>
    <circle r="3.2" fill="var(--${tone})" class="flow-dot" opacity="0"><animate attributeName="opacity" from="0" to="1" dur="0.2s" fill="freeze"/><animateMotion dur="${dur}s" repeatCount="indefinite" path="${curve(y)}"/></circle>`;
  const activeSavings = plan.savings > 0;
  const activeBills = plan.bills > 0;
  return `<svg class="flow-svg" viewBox="0 0 600 256" role="img" aria-label="Схема распределения дохода: накопления ${fmt(plan.savings)} ₽, платежи ${fmt(plan.bills)} ₽, свободные деньги на жизнь ${fmt(plan.main)} ₽">
    <defs>
      <linearGradient id="flowSrc" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--flow-from)"/><stop offset="1" style="stop-color:var(--flow-to)"/></linearGradient>
      <filter id="flowGlow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    </defs>
    <rect x="20" y="92" width="150" height="66" rx="16" class="flow-src"/>
    <text x="38" y="118" class="flow-src-label">ПОСТУПЛЕНИЕ</text>
    <text x="38" y="142" class="flow-src-value">${fmt(plan.amount)} ₽</text>
    <circle class="flow-hub" cx="170" cy="125" r="5" filter="url(#flowGlow)"/>
    ${activeSavings ? path(12, 'savings', 2.6) : ''}
    ${activeBills ? path(94, 'bills', 2.2) : ''}
    ${path(176, 'accent', 2.0)}
    ${node(12, 'savings', 'НАКОПЛЕНИЯ', plan.savings, `${pSav}%`)}
    ${node(94, 'bills', 'РЕГУЛЯРНЫЕ ПЛАТЕЖИ', plan.bills, `${pBills}%`)}
    ${node(176, 'accent', `НА ЖИЗНЬ · ${days} ${daysWord}`, plan.main, mainShare)}
  </svg>`;
}

// «Анализ STASH»: короткие пояснения по каждому конверту и строкам платежей.
function analysisCards(S, plan) {
  const items = [];

  const leftAfterGoal = Math.max(0, S.goal.target - (S.saved + plan.savings));
  let savText;
  if (plan.savings > 0) {
    savText = `На цель «${S.goal.name}» — +${rub(plan.savings)} (норма на выплату). Останется собрать ${rub(leftAfterGoal)} из ${rub(S.goal.target)}.`;
  } else if (S.goal.target > 0) {
    const savedThisCycle = Boolean(S.week.start) && S.week.start === dateStr(cycleStart(S, new Date()))
      ? Math.round(S.week.saved || 0) : 0;
    savText = S.saved >= S.goal.target
      ? 'Цель уже достигнута — можно поставить новую в разделе «План».'
      : `Норма по цели ${cyclePeriodIn(S.schedule)} уже выполнена${savedThisCycle ? ` (${rub(savedThisCycle)})` : ''}.`;
  } else {
    savText = 'Цель не задана — накопления пока не откладываются.';
  }
  items.push({ tone: 'savings', text: savText });

  const shares = plan.billShares.filter(x => x.put > 0);
  const billRows = shares.map(x => {
    const p = S.payments.find(y => y.id === x.id);
    const after = Math.round(p?.reserved || 0) + x.put;
    const total = x.amount ?? p?.amount ?? 0;
    return `<li><span class="why-name">${esc(x.name)}</span><span class="why-put">+${fmt(x.put)} ₽</span><span class="why-sub">отложено ${fmt(after)} из ${fmt(total)} ₽ · оплата ${niceDate(x.due)}</span></li>`;
  }).join('');
  let billText;
  let billTone = 'bills';
  if (plan.billShortfall > 0) {
    billTone = 'expense';
    billText = `Не хватает ${rub(plan.billShortfall)} на обязательные платежи. Уменьши накопления или внеси большую сумму — иначе платёж останется неполным.`;
  } else if (shares.length && plan.bills > 0) {
    billText = `${rub(plan.bills)} разложены по ${shares.length} ${plural(shares.length, 'платежу', 'платежам', 'платежам')} — по частям до даты оплаты.`;
  } else if (plan.billItems.length) {
    billText = 'Все регулярные платежи на ближайшие выплаты уже отложены — новые взносы не нужны.';
  } else {
    billText = 'Регулярных платежей пока нет. Добавь их в разделе «План», чтобы STASH откладывал на них заранее.';
  }
  items.push({ tone: billTone, text: billText, list: billRows, icon: billTone === 'expense' ? 'triangle-alert' : 'receipt-text' });

  if (plan.freeAfter > 0) {
    const days = plan.daysLeft;
    const rest = plan.freeNow > 0 ? `${rub(plan.freeNow)} уже были свободны на счёте, ` : '';
    items.push({ tone: 'life', text: `${rest}поступление добавит ${rub(plan.main)}. Итого свободно ${rub(plan.freeAfter)} — это ${rub(plan.dailyPreview)} в день на ${days} ${plural(days, 'день', 'дня', 'дней')}. Платежи и накопления в эту сумму не входят.` });
  } else {
    items.push({ tone: 'life', text: `Свободных денег ${cyclePeriodIn(S.schedule)} нет: всё ушло на платежи и накопления. Попробуй уменьшить накопления или платежи вручную.` });
  }

  return `<div class="analysis">
    <b class="analysis-title">${icon('sparkles', { size: 13 })} Анализ STASH</b>
    <ul class="analysis-list">${items.map(c => `<li class="analysis-item ${c.tone}">${icon(c.icon || ENVELOPES[c.tone].icon, { size: 13 })}<div><p>${esc(c.text)}</p>${c.list ? `<ul class="why-list">${c.list}</ul>` : ''}</div></li>`).join('')}</ul>
  </div>`;
}

function distParts(S, plan) {
  const sShare = Math.round(pct(plan.savings, plan.amount));
  const bShare = Math.round(pct(plan.bills, plan.amount));
  const mShare = Math.max(0, 100 - sShare - bShare);
  const mLabel = mShare === 0 && plan.freeNow > 0 ? 'перенос' : `${mShare}%`;
  const card = (tone, amount, share) => `<div class="alloc-card ${tone}">
      <small>${ENVELOPES[tone].label}</small>
      <div class="alloc-bottom"><b>${fmt(amount)} ₽</b><em class="num">${share}</em></div>
    </div>`;
  const days = plan.daysLeft;
  const carry = plan.freeNow > 0 ? `включая ${rub(plan.freeNow)}, которые уже были на счёте` : 'эти деньги можно тратить';
  return {
    chart: flowSVG(plan),
    envelopeCards: card('savings', plan.savings, `${sShare}%`) + card('bills', plan.bills, `${bShare}%`) + card('life', plan.main, mLabel),
    allocationBar: `<div class="split-bar" aria-hidden="true">
      <i class="savings" style="width:${pct(plan.savings, plan.amount)}%"></i>
      <i class="bills" style="width:${pct(plan.bills, plan.amount)}%"></i>
      <i class="life" style="width:${plan.main > 0 ? Math.max(0, 100 - pct(plan.savings, plan.amount) - pct(plan.bills, plan.amount)) : 0}%"></i>
    </div>`,
    analysis: analysisCards(S, plan),
    daily: `<div class="balance-row total"><span>Свободно после дохода</span><b>${rub(plan.freeAfter)}</b></div>
      <p class="dist-note">${carry}${plan.freeNow > 0 ? `. Свободные деньги — это и есть ${cycleBalanceNote(S.schedule)}: в банке минус накопления и резерв платежей` : ' — делятся по дням, платежи и цель неприкосновенны'}.</p>
      <div class="dist-daily"><span>Дневной лимит на ${days} ${plural(days, 'день', 'дня', 'дней')}</span><b class="num">${rub(plan.dailyPreview)}</b></div>`,
    confirmDisabled: plan.main < 0,
  };
}

function distributionHTML(plan) {
  const S = getState();
  const p = pendingIncome;
  const parts = distParts(S, plan);
  return `
    <div class="dist-source">
      <div><span class="eyebrow">${esc(p.label)} · ${niceDate(new Date(`${p.date}T12:00:00`))}</span><b class="num">${rub(plan.amount)}</b></div>
      <span class="pill income">${plan.sameWeek
        ? 'добавим к текущему циклу'
        : plan.daysLeft >= plan.cycleDays
          ? `${plan.cycleDays} ${plural(plan.cycleDays, 'день', 'дня', 'дней')} с ${niceDate(new Date(`${p.date}T12:00:00`))}`
          : `${plan.daysLeft} ${plural(plan.daysLeft, 'день', 'дня', 'дней')} до ${niceDate(addDays(new Date(`${plan.weekEnd}T12:00:00`), -1))}`}</span>
    </div>
    ${p.manual ? `<div class="manual-box">
      <div class="form-grid">
        <div class="field"><label for="mSave">В накопления, ₽</label><input id="mSave" type="number" min="0" step="1" value="${plan.savings}"></div>
        <div class="field"><label for="mBills">На регулярные платежи, ₽</label><input id="mBills" type="number" min="0" step="1" value="${plan.bills}"></div>
      </div>
      <div class="manual-hint" id="manualHint"></div>
    </div>` : ''}
    <div class="flow-card"><div id="distChart">${parts.chart}</div></div>
    <div class="alloc-cards" id="distCards">${parts.envelopeCards}</div>
    <div id="distBar">${parts.allocationBar}</div>
    <div id="distDaily">${parts.daily}</div>
    <div id="distAnalysis">${parts.analysis}</div>
    <div class="form-actions sticky-actions">
      <button class="btn" type="button" id="distBack">${icon('arrow-left', { size: 15 })} Изменить</button>
      <button class="btn primary" type="button" id="distConfirm">${icon('check', { size: 16 })} Подтвердить</button>
    </div>`;
}

function renderDistribution() {
  const S = getState();
  const p = pendingIncome;
  const opts = { amount: p.amount, date: p.date };
  if (p.manual) { opts.savings = p.savings; opts.bills = p.bills; }
  const plan = computeDistribution(S, opts);
  p.plan = plan;
  setTitle('Куда пойдут деньги', 'План распределения');
  setVariant('dist');
  const body = modalBody();
  body.innerHTML = distributionHTML(plan);
  if (p.manual) bindManual();
  document.getElementById('distBack')?.addEventListener('click', () => {
    // Возвращаемся к форме дохода, сохраняя введённую сумму.
    openIncome({ amount: p.amount });
  });
  document.getElementById('distConfirm')?.addEventListener('click', confirmDistribution);
  body.scrollTop = 0;
  const root = document.querySelector('.modal');
  if (root) root.scrollTop = 0;
}

function bindManual() {
  const S = getState();
  const p = pendingIncome;
  const saveEl = document.getElementById('mSave');
  const billsEl = document.getElementById('mBills');
  const hint = document.getElementById('manualHint');
  const refresh = () => {
    let s = Math.max(0, Math.round(toNumber(saveEl.value)));
    let b = Math.max(0, Math.round(toNumber(billsEl.value)));
    const maxSave = Math.max(0, Math.min(p.amount, S.goal.target - S.saved));
    if (s > maxSave) { s = maxSave; saveEl.value = String(s); }
    if (s > p.amount) { s = p.amount; saveEl.value = String(s); }
    if (b > p.amount - s) { b = Math.max(0, p.amount - s); billsEl.value = String(b); }
    p.savings = s;
    p.bills = b;
    const plan = computeDistribution(S, { amount: p.amount, date: p.date, savings: s, bills: b });
    p.plan = plan;
    const parts = distParts(S, plan);
    for (const [id, html] of [['distChart', parts.chart], ['distCards', parts.envelopeCards], ['distBar', parts.allocationBar], ['distAnalysis', parts.analysis], ['distDaily', parts.daily]]) {
      const el = document.getElementById(id);
      if (el) el.innerHTML = html;
    }
    if (hint) hint.innerHTML = `Свободно станет <b>${fmt(plan.freeAfter)} ₽</b> · в день примерно <b>${fmt(plan.dailyPreview)} ₽</b>${b > plan.bills ? `<br><span class="muted">${icon('info', { size: 12 })} Платежам сейчас нужно ${fmt(plan.bills)} ₽ — остальное из этой суммы уйдёт на жизнь.</span>` : ''}`;
    const btn = document.getElementById('distConfirm');
    if (btn) btn.disabled = plan.main < 0;
  };
  saveEl.addEventListener('input', refresh);
  billsEl.addEventListener('input', refresh);
  refresh();
}

function confirmDistribution() {
  const p = pendingIncome;
  if (!p || !p.plan) return;
  const plan = p.plan;
  const before = goalStats(getState());
  const ok = update(S => applyDistribution(S, { ...plan, label: p.label, category: p.category }));
  if (!ok) { toast('Не удалось применить распределение', { type: 'error' }); return; }
  pendingIncome = null;
  close();
  playSound('income');
  const after = goalStats(getState());
  if (!prefersReducedMotion()) confetti({ count: 90, power: 1 });
  if (!before.done && after.done) {
    setTimeout(() => {
      playSound('levelup');
      confetti({ count: 160, power: 1.3 });
      toast('Цель накоплений достигнута! 🎉');
    }, 350);
  } else {
    toast(`Доход распределён · на день ${rub(plan.dailyPreview)}`);
  }
}

// ── Расход ──────────────────────────────────────────────────────────────────

function expenseHintHTML(S, date, amount) {
  const dp = computeDailyPlan(S);
  const today = dateStr(new Date());
  if (!dp.active) {
    return dp.upcoming
      ? `<span class="muted">Следующий цикл дохода начнётся ${niceDate(dp.start)} — до этого дня лимит не ограничен.</span>`
      : `<span class="muted">Лимит появится после ввода дохода.</span>`;
  }
  if (date !== today) {
    const day = dp.days.find(d => d.date === date);
    if (!day) return `<span class="muted">Дата вне текущего цикла — расход всё равно уменьшит свободные деньги и лимиты на оставшиеся дни.</span>`;
    const v = Math.round(amount);
    if (day.cmp < 0) {
      const after = Math.max(0, Math.floor(Math.max(0, dp.free - v) / dp.daysLeft));
      return v > 0
        ? `<span class="hint-warn">Расход задним числом: лимит на сегодня станет ${rub(after)} вместо ${rub(dp.todayPlan)}.</span>`
        : `<span class="muted">Расход задним числом пересчитает лимиты на оставшиеся дни цикла.</span>`;
    }
    return `<span class="muted">Расход на будущую дату не изменит сегодняшний лимит.</span>`;
  }
  const left = dp.todayLeft - amount;
  if (amount <= 0) return `<span class="muted">Сегодня можно потратить ещё ${rub(dp.todayLeft)} из ${rub(dp.todayPlan)}.</span>`;
  if (left >= 0) return `<span class="hint-ok">В лимите: останется ${rub(left)} на сегодня.</span>`;
  return `<span class="hint-warn">Лимит дня будет превышен на ${rub(-left)} — остаток цикла пересчитается.</span>`;
}

export function openExpense() {
  const S = getState();
  const today = dateStr(new Date());
  open({
    title: 'Записать расход', eyebrow: 'Новая операция',
    body: `<form id="expenseForm" novalidate>
      <div class="field">
        <label for="exAmount">Сумма, ₽</label>
        <div class="input-money big"><input id="exAmount" type="number" inputmode="decimal" min="1" step="1" placeholder="650" autocomplete="off"><span>₽</span></div>
      </div>
      <div class="field">
        <label>Категория</label>
        <div class="chip-grid" id="exCats">${EXPENSE_CATEGORIES.map(c => `<button type="button" class="chip${c.id === 'food' ? ' active' : ''}" data-cat="${c.id}">${icon(c.icon, { size: 14 })}<span>${c.label}</span></button>`).join('')}</div>
        <input type="hidden" id="exCategory" value="food">
      </div>
      <div class="form-grid">
        <div class="field"><label for="exNote">Комментарий</label><input id="exNote" type="text" maxlength="60" placeholder="Продукты, кофе, такси…"></div>
        <div class="field"><label for="exDate">Дата</label><input id="exDate" type="date" value="${today}" max="${today}"></div>
      </div>
      <div class="inline-hint" id="exHint">${expenseHintHTML(S, today, 0)}</div>
      <p class="field-error" id="expenseError"></p>
      <button class="btn primary lg block" type="submit">Сохранить расход</button>
    </form>`,
  });
  const form = document.getElementById('expenseForm');
  const amountEl = document.getElementById('exAmount');
  const dateEl = document.getElementById('exDate');
  const cats = document.getElementById('exCats');
  const hint = document.getElementById('exHint');
  const err = document.getElementById('expenseError');
  cats.addEventListener('click', e => {
    const btn = e.target.closest('[data-cat]');
    if (!btn) return;
    cats.querySelectorAll('.chip').forEach(c => c.classList.toggle('active', c === btn));
    document.getElementById('exCategory').value = btn.dataset.cat;
    playSound('tap');
  });
  const refresh = () => { hint.innerHTML = expenseHintHTML(getState(), dateEl.value, Math.max(0, toNumber(amountEl.value))); };
  amountEl.addEventListener('input', refresh);
  dateEl.addEventListener('change', refresh);
  form.addEventListener('submit', e => {
    e.preventDefault();
    const value = Math.round(toNumber(amountEl.value));
    if (!(value > 0)) { err.textContent = 'Введи сумму больше нуля'; amountEl.classList.add('invalid'); amountEl.focus(); playSound('error'); return; }
    const cat = document.getElementById('exCategory').value;
    const note = document.getElementById('exNote').value.trim() || category(cat).label;
    const res = update(S => addExpense(S, { amount: value, note, category: cat, date: dateEl.value || today }));
    if (!res.ok) { err.textContent = res.error; amountEl.classList.add('invalid'); playSound('error'); return; }
    close();
    playSound('expense');
    floatText(`− ${fmt(value)} ₽`, amountEl, 'expense');
    const dp = computeDailyPlan(getState());
    if (dp.active && dateEl.value === today) {
      toast(dp.spentToday > dp.todayPlan ? `Расход записан · лимит дня превышен на ${rub(dp.spentToday - dp.todayPlan)}` : `Расход записан · на сегодня осталось ${rub(dp.todayLeft)}`);
    } else if (dp.active && dp.days.some(d => d.date === dateEl.value && d.cmp < 0)) {
      toast(`Расход записан · лимит на сегодня теперь ${rub(dp.todayPlan)}`);
    } else {
      toast('Расход записан');
    }
  });
  setTimeout(() => amountEl.focus({ preventScroll: true }), 60);
}

// ── Итог дня ────────────────────────────────────────────────────────────────

export function openDaily() {
  const S = getState();
  const dp = computeDailyPlan(S);
  const today = dateStr(new Date());
  if (dp.upcoming) {
    toast(`Лимит начнёт действовать ${niceDate(dp.start)}`);
    return;
  }
  if (!dp.exists) {
    toast('Сначала внеси зарплату — STASH рассчитает лимит на день');
    return openIncome();
  }
  const spentToday = dp.spentToday;
  open({
    title: 'Итог дня', eyebrow: 'Сверка трат',
    body: `<form id="dailyForm" novalidate>
      <div class="daily-summary">
        <div><span class="eyebrow">Лимит на сегодня</span><b>${rub(dp.todayPlan)}</b></div>
        <div><span class="eyebrow">Уже записано</span><b>${rub(spentToday)}</b></div>
        <div><span class="eyebrow">Осталось</span><b class="pos">${rub(Math.max(0, dp.todayLeft))}</b></div>
      </div>
      <div class="field">
        <label for="dayTotal">Сколько всего потратил за день, ₽</label>
        <div class="input-money big"><input id="dayTotal" type="number" inputmode="decimal" min="0" step="1" value="${spentToday}" autocomplete="off"><span>₽</span></div>
      </div>
      <div class="field"><label for="dayDate">Дата</label><input id="dayDate" type="date" value="${today}" max="${today}"></div>
      <div class="inline-hint" id="dayHint"></div>
      <p class="field-error" id="dayError"></p>
      <button class="btn primary lg block" type="submit">Пересчитать лимит</button>
    </form>`,
  });
  const form = document.getElementById('dailyForm');
  const totalEl = document.getElementById('dayTotal');
  const dateEl = document.getElementById('dayDate');
  const hint = document.getElementById('dayHint');
  const err = document.getElementById('dayError');
  const refresh = () => {
    const total = Math.max(0, toNumber(totalEl.value));
    const selected = dateEl.value;
    const cur = S.transactions.filter(t => t.bucket === 'main' && t.date === selected).reduce((a, t) => a + (t.type === 'expense' ? t.amount : t.type === 'expense_correction' ? -t.amount : 0), 0);
    const diff = Math.round(total) - cur;
    hint.innerHTML = diff === 0
      ? `<span class="muted">Итог совпадает с записями</span>`
      : diff > 0
        ? `<span class="hint-warn">Добавим расход ${rub(diff)} и спишем его со счёта</span>`
        : `<span class="hint-ok">Скорректируем записи на ${rub(-diff)} в сторону уменьшения</span>`;
  };
  totalEl.addEventListener('input', refresh);
  dateEl.addEventListener('change', refresh);
  refresh();
  form.addEventListener('submit', e => {
    e.preventDefault();
    const total = Math.max(0, Math.round(toNumber(totalEl.value)));
    const res = update(st => reconcileDay(st, { total, date: dateEl.value || today }));
    if (!res.ok) { err.textContent = res.error; playSound('error'); return; }
    close();
    playSound(res.diff === 0 ? 'tap' : 'expense');
    toast(res.diff === 0 ? 'Итог дня совпадает с записями' : 'Свободные деньги и лимит пересчитаны');
  });
  setTimeout(() => { totalEl.focus({ preventScroll: true }); totalEl.select(); }, 60);
}

// ── Регулярный платёж ───────────────────────────────────────────────────────

const MONTH_NAMES = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

function payDayLabel(period) {
  return period === 'weekly' ? 'День недели (1 — пн … 7 — вс)' : 'День месяца (1–31)';
}

export function openPayment() {
  open({
    title: 'Регулярный платёж', eyebrow: 'Обязательство',
    body: `<form id="paymentForm" novalidate>
      <div class="field"><label for="pName">Название платежа</label><input id="pName" type="text" maxlength="40" placeholder="Кредит, аренда, интернет…" autocomplete="off"></div>
      <div class="form-grid">
        <div class="field"><label for="pAmount">Сумма, ₽</label><div class="input-money"><input id="pAmount" type="number" inputmode="numeric" min="1" step="1" placeholder="24 000"><span>₽</span></div></div>
        <div class="field"><label for="pPeriod">Периодичность</label><select id="pPeriod"><option value="monthly">Каждый месяц</option><option value="weekly">Каждую неделю</option><option value="yearly">Каждый год</option></select></div>
      </div>
      <div class="form-grid">
        <div class="field"><label for="pDay" id="pDayLabel">${payDayLabel('monthly')}</label><input id="pDay" type="number" inputmode="numeric" min="1" max="31" value="${Math.min(28, new Date().getDate())}"></div>
        <div class="field" id="pMonthField" hidden><label for="pMonth">Месяц оплаты</label><select id="pMonth">${MONTH_NAMES.map((m, i) => `<option value="${i}">${m}</option>`).join('')}</select></div>
      </div>
      <div class="field">
        <label>Важность</label>
        <div class="segmented block" id="pPriority" role="group">
          <button type="button" data-priority="required" class="active">Обязательный</button>
          <button type="button" data-priority="flexible">Можно перенести</button>
        </div>
      </div>
      <p class="modal-text small">STASH поделит сумму на число выплат до оплаты и будет откладывать её частями с каждой выплаты по твоему графику дохода. Например, 24 000 ₽ за 4 выплаты — это 6 000 ₽ с каждой.</p>
      <p class="field-error" id="paymentError"></p>
      <button class="btn primary lg block" type="submit">Добавить платёж</button>
    </form>`,
  });
  const form = document.getElementById('paymentForm');
  const periodEl = document.getElementById('pPeriod');
  const dayEl = document.getElementById('pDay');
  const dayLabel = document.getElementById('pDayLabel');
  const monthField = document.getElementById('pMonthField');
  const priorityEl = document.getElementById('pPriority');
  const err = document.getElementById('paymentError');
  let priority = 'required';
  const syncPeriod = () => {
    const period = periodEl.value;
    dayLabel.textContent = payDayLabel(period);
    monthField.hidden = period !== 'yearly';
    if (period === 'weekly') { dayEl.min = '1'; dayEl.max = '7'; if (Number(dayEl.value) > 7) dayEl.value = '1'; }
    else { dayEl.min = '1'; dayEl.max = '31'; if (Number(dayEl.value) < 1) dayEl.value = '10'; }
  };
  periodEl.addEventListener('change', syncPeriod);
  priorityEl.addEventListener('click', e => {
    const btn = e.target.closest('[data-priority]');
    if (!btn) return;
    priority = btn.dataset.priority;
    priorityEl.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === btn));
    playSound('tap');
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    const name = document.getElementById('pName').value.trim();
    const amount = Math.round(toNumber(document.getElementById('pAmount').value));
    const day = Math.round(toNumber(dayEl.value));
    if (!name) { err.textContent = 'Укажи название платежа'; document.getElementById('pName').focus(); playSound('error'); return; }
    if (!(amount > 0)) { err.textContent = 'Укажи сумму больше нуля'; document.getElementById('pAmount').focus(); playSound('error'); return; }
    if (!(day >= 1)) { err.textContent = 'Укажи день оплаты'; dayEl.focus(); playSound('error'); return; }
    const res = update(S => addPayment(S, {
      name, amount, day, period: periodEl.value, priority,
      month: Number(document.getElementById('pMonth').value) || 0,
    }));
    if (!res.ok) { err.textContent = res.error; playSound('error'); return; }
    close();
    playSound('save');
    const due = paymentDue(res.payment, new Date());
    toast(`Платёж добавлен · следующая оплата ${niceDate(due)}`);
  });
  setTimeout(() => document.getElementById('pName').focus({ preventScroll: true }), 60);
}

export function confirmRemovePayment(id) {
  const p = getState().payments.find(x => x.id === id);
  if (!p) return;
  confirmDialog({
    title: 'Удалить платёж?',
    text: `«${p.name}» больше не будет учитываться в распределении. Зарезервированные ${rub(p.reserved || 0)} останутся на счёте и вернутся в свободные деньги — ${cycleBalanceNote(getState().schedule)} и дневной лимит вырастут.`,
    confirmLabel: 'Удалить',
    danger: true,
    onConfirm: () => {
      update(S => removePayment(S, id));
      playSound('close');
      toast('Платёж удалён');
    },
  });
}

export function payPayment(id) {
  const S = getState();
  const p = S.payments.find(x => x.id === id);
  if (!p) return;
  const due = paymentDue(p, new Date());
  confirmDialog({
    title: 'Оплатить платёж?',
    text: `«${p.name}» — ${rub(p.amount)}. Спишем сумму со счёта и закроем резерв. Следующая оплата — ${niceDate(paymentDue({ ...p, reserved: 0, paidThrough: dateStr(due) }, new Date()))}.`,
    confirmLabel: `Оплатить ${rub(p.amount)}`,
    onConfirm: () => {
      const res = update(st => payBill(st, id));
      if (!res.ok) { toast(res.error, { type: 'error' }); playSound('error'); return; }
      playSound('pay');
      if (!prefersReducedMotion()) confetti({ count: 46, power: 0.8 });
      toast(`«${res.name}» оплачен · ${rub(res.amount)}`);
    },
  });
}

// ── Цель ────────────────────────────────────────────────────────────────────

export function openGoal() {
  const S = getState();
  open({
    title: 'Накопительная цель', eyebrow: 'План',
    body: `<form id="goalForm" novalidate>
      <div class="field"><label for="gName">Название цели</label><input id="gName" type="text" maxlength="40" value="${esc(S.goal.name)}"></div>
      <div class="form-grid">
        <div class="field"><label for="gTarget">Сумма цели, ₽</label><div class="input-money"><input id="gTarget" type="number" inputmode="numeric" min="1" step="1" value="${S.goal.target}"><span>₽</span></div></div>
        <div class="field"><label for="gMonths">Срок, месяцев</label><input id="gMonths" type="number" inputmode="numeric" min="1" max="600" step="1" value="${S.goal.months}"></div>
      </div>
      <div class="inline-hint" id="goalHint"></div>
      <p class="field-error" id="goalError"></p>
      <div class="form-actions">
        <button class="btn" type="button" data-modal-close>Отмена</button>
        <button class="btn primary" type="submit">Сохранить цель</button>
      </div>
    </form>`,
  });
  const form = document.getElementById('goalForm');
  const targetEl = document.getElementById('gTarget');
  const monthsEl = document.getElementById('gMonths');
  const hint = document.getElementById('goalHint');
  const err = document.getElementById('goalError');
  const refresh = () => {
    const target = Math.max(0, Math.round(toNumber(targetEl.value)));
    const months = Math.max(1, Math.round(toNumber(monthsEl.value)));
    const left = Math.max(0, target - S.saved);
    const need = Math.ceil(left / (months * paychecksPerMonth(S.schedule)));
    hint.innerHTML = left <= 0
      ? `<span class="hint-ok">Цель уже покрыта накоплениями</span>`
      : `<span class="muted">Осталось ${rub(left)} → примерно <b>${rub(need)}</b> с каждой выплаты</span>`;
  };
  targetEl.addEventListener('input', refresh);
  monthsEl.addEventListener('input', refresh);
  refresh();
  form.querySelector('[data-modal-close]')?.addEventListener('click', () => close());
  form.addEventListener('submit', e => {
    e.preventDefault();
    const name = document.getElementById('gName').value.trim();
    const target = Math.round(toNumber(targetEl.value));
    const months = Math.round(toNumber(monthsEl.value));
    if (!name) { err.textContent = 'Укажи название цели'; playSound('error'); return; }
    if (!(target > 0)) { err.textContent = 'Сумма цели должна быть больше нуля'; playSound('error'); return; }
    if (!(months >= 1)) { err.textContent = 'Срок — минимум 1 месяц'; playSound('error'); return; }
    update(st => { st.goal.name = name; st.goal.target = target; st.goal.months = months; });
    close();
    playSound('save');
    toast('Цель обновлена');
  });
}

// ── Пополнение накоплений ───────────────────────────────────────────────────

export function openSave() {
  const S = getState();
  const bags = bagTotals(S);
  const gs = goalStats(S);
  if (gs.done) {
    toast('Цель уже достигнута — измени её в разделе «План»');
  }
  let source = 'transfer';
  open({
    title: 'Пополнить накопления', eyebrow: 'Пополнение цели',
    body: `<form id="saveForm" novalidate>
      <div class="goal-mini">
        <span class="eyebrow">${esc(S.goal.name)}</span>
        <b>${rub(S.saved)} <small>из ${rub(S.goal.target)}</small></b>
        <div class="track thin"><i class="savings" style="width:${gs.progress}%"></i></div>
      </div>
      <div class="field">
        <label>Откуда деньги</label>
        <div class="source-pick" id="saveSource" role="radiogroup" aria-label="Источник пополнения">
          <button type="button" class="source-opt active" data-source="transfer" role="radio" aria-checked="true">
            <span class="source-ico">${icon('arrow-left-right', { size: 17 })}</span>
            <span class="source-text"><b>Перевести со счёта</b><small>Из свободных денег — тех, что делятся по дням цикла</small></span>
          </button>
          <button type="button" class="source-opt" data-source="cash" role="radio" aria-checked="false">
            <span class="source-ico">${icon('banknote', { size: 17 })}</span>
            <span class="source-text"><b>Добавить наличные</b><small>Отдельное пополнение: деньги появятся и на счёте, и в накоплениях</small></span>
          </button>
        </div>
      </div>
      <div class="field">
        <label for="sAmount">Сумма пополнения, ₽</label>
        <div class="input-money big"><input id="sAmount" type="number" inputmode="numeric" min="1" step="1" placeholder="5 000" autocomplete="off"><span>₽</span></div>
      </div>
      <div class="preset-row">${[500, 1000, 3000, 5000].map(v => `<button type="button" class="chip" data-preset="${v}">+${fmt(v)} ₽</button>`).join('')}<button type="button" class="chip" data-preset="free" id="saveFreePreset">Всё свободное</button></div>
      <div class="source-note" id="saveNote"></div>
      <div class="inline-hint" id="saveHint"></div>
      <p class="field-error" id="saveError"></p>
      <button class="btn primary lg block" type="submit" id="saveSubmit">Перевести в накопления</button>
    </form>`,
  });
  const form = document.getElementById('saveForm');
  const amountEl = document.getElementById('sAmount');
  const hint = document.getElementById('saveHint');
  const note = document.getElementById('saveNote');
  const err = document.getElementById('saveError');
  const srcBox = document.getElementById('saveSource');
  const freePreset = document.getElementById('saveFreePreset');
  const submit = document.getElementById('saveSubmit');
  const free = Math.max(0, bags.free);
  const freeLabel = bags.free < 0 ? `−${fmt(-bags.free)} ₽` : `${fmt(free)} ₽`;
  const dp = computeDailyPlan(S);
  const daysLeft = dp.daysLeft || 0;
  // Свободные деньги — это и есть остаток цикла: банк минус накопления и резерв
  // платежей. Из них делятся лимиты по дням, поэтому перевод уменьшает и их.
  const breakdown = `в банке ${rub(bags.bank)} минус накопления ${rub(bags.saved)} и резерв платежей ${rub(bags.bills)}`;
  const freeNote = cycleBalanceNote(S.schedule);
  const refresh = () => {
    const v = Math.max(0, Math.round(toNumber(amountEl.value)));
    const leftToGoal = Math.max(0, S.goal.target - S.saved - v);
    const afterFree = Math.max(0, free - v);
    srcBox.querySelectorAll('.source-opt').forEach(b => {
      const on = b.dataset.source === source;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', String(on));
    });
    freePreset.style.display = source === 'transfer' ? '' : 'none';
    note.innerHTML = source === 'transfer'
      ? `Свободно: <b>${freeLabel}</b> — это ${breakdown}.${bags.free < 0 ? ' Назначено больше, чем есть на счёте.' : ''} Это те деньги, что делятся по дням цикла и которые можно тратить. Перевод в накопления уменьшит свободные деньги и дневной лимит, а платежи не тронет.`
      : `Наличные не входят в свободные деньги: банк и накопления вырастут одинаково, а ${freeNote} и дневной лимит останутся прежними.`;
    submit.innerHTML = source === 'transfer' ? 'Перевести в накопления' : 'Добавить наличные';
    if (source === 'cash') {
      hint.innerHTML = v > 0
        ? `<span class="hint-ok">Банк: ${rub(bags.bank)} → ${rub(bags.bank + v)} · до цели ${rub(leftToGoal)}</span>`
        : `<span class="muted">Введи сумму — деньги добавятся и на счёт, и в накопления.</span>`;
      return;
    }
    const perDay = daysLeft > 0 ? Math.floor(afterFree / daysLeft) : 0;
    if (v <= 0) hint.innerHTML = `<span class="muted">Доступно для перевода: ${rub(free)}${daysLeft > 0 ? ` · это ${rub(dp.todayPlan)} в день до конца цикла` : ''}</span>`;
    else if (v > free) hint.innerHTML = `<span class="hint-warn">${bags.free < 0 ? 'Свободных денег на счёте нет — пополни наличными' : `Доступно только ${rub(free)} — уменьши сумму или выбери «Добавить наличные»`}.</span>`;
    else hint.innerHTML = `<span class="hint-ok">Останется свободно ${rub(afterFree)}${daysLeft > 0 ? ` · ${rub(perDay)} в день на ${daysLeft} ${plural(daysLeft, 'день', 'дня', 'дней')}` : ''} · до цели ${rub(leftToGoal)}</span>`;
  };
  srcBox.addEventListener('click', e => {
    const btn = e.target.closest('[data-source]');
    if (!btn) return;
    source = btn.dataset.source === 'cash' ? 'cash' : 'transfer';
    err.textContent = '';
    amountEl.classList.remove('invalid');
    refresh();
    playSound('tap');
  });
  amountEl.addEventListener('input', () => { err.textContent = ''; amountEl.classList.remove('invalid'); refresh(); });
  form.querySelectorAll('[data-preset]').forEach(btn => btn.addEventListener('click', () => {
    amountEl.value = btn.dataset.preset === 'free' ? String(free) : btn.dataset.preset;
    err.textContent = '';
    amountEl.classList.remove('invalid');
    refresh();
    playSound('tap');
  }));
  refresh();
  form.addEventListener('submit', e => {
    e.preventDefault();
    const value = Math.round(toNumber(amountEl.value));
    const before = goalStats(getState());
    const res = update(st => addSavings(st, value, source));
    if (!res.ok) { err.textContent = res.error; amountEl.classList.add('invalid'); playSound('error'); return; }
    close();
    playSound('save');
    if (!prefersReducedMotion()) confetti({ count: 50, power: 0.85 });
    if (!before.done && goalStats(getState()).done) {
      setTimeout(() => { playSound('levelup'); confetti({ count: 160, power: 1.3 }); toast('Цель накоплений достигнута! 🎉'); }, 300);
    } else {
      toast(source === 'cash'
        ? `Наличные ${rub(value)} добавлены в накопления`
        : `Переведено ${rub(value)} в накопления · свободно осталось ${rub(Math.max(0, free - value))}`);
    }
  });
  setTimeout(() => amountEl.focus({ preventScroll: true }), 60);
}

// ── Настройки ───────────────────────────────────────────────────────────────

function switchHTML(id, label, on) {
  return `<div class="setting-row">
    <div class="setting-text"><b>${label}</b></div>
    <button type="button" class="switch${on ? ' on' : ''}" id="${id}" role="switch" aria-checked="${on}" aria-label="${label}"><i></i></button>
  </div>`;
}

function helpHTML(label, text, { up = false } = {}) {
  return `<details class="settings-help${up ? ' up' : ''}">
    <summary aria-label="Подсказка: ${label}" title="Подсказка">?</summary>
    <div class="settings-help-text">${text}</div>
  </details>`;
}

export function openSchedule() {
  const S = getState();
  open({
    title: 'График дохода', eyebrow: 'Настройки',
    body: `<form id="scheduleForm" novalidate>
      <p class="modal-text small">${icon('info', { size: 14 })} <span>STASH подстроит длину цикла, дневной лимит и взносы на платежи под выбранный ритм. Введённые операции, баланс и резервы сохранятся.</span></p>
      <div id="scheduleEditorHost"></div>
      <p class="field-error" id="scheduleError"></p>
      <div class="form-actions">
        <button class="btn" type="button" data-modal-close>Отмена</button>
        <button class="btn primary" type="submit">${icon('check', { size: 15 })} Сохранить график</button>
      </div>
    </form>`,
  });
  const form = document.getElementById('scheduleForm');
  const host = document.getElementById('scheduleEditorHost');
  const err = document.getElementById('scheduleError');
  if (!form || !host) return;
  const editor = mountScheduleEditor(host, S.schedule, {
    onChange: () => { err.textContent = ''; },
  });
  form.querySelector('[data-modal-close]')?.addEventListener('click', () => close());
  form.addEventListener('submit', e => {
    e.preventDefault();
    const res = editor.validate();
    if (!res.ok) {
      err.textContent = res.error;
      playSound('error');
      return;
    }
    const next = normalizeSchedule(editor.get());
    update(st => { st.schedule = next; });
    close();
    playSound('save');
    toast(`График дохода обновлён · ${scheduleSummary(next)}`);
  });
}

export function openSettings() {
  const S = getState();
  open({
    title: 'Настройки', eyebrow: 'STASH', variant: 'settings',
    body: `
      <div class="settings-stack">
        <section class="settings-group">
          <div class="settings-head">
            <h3 class="settings-title">Интерфейс</h3>
            ${helpHTML('Интерфейс', 'Тема — тёмная или светлая. Звуки — мягкие отклики на действия. Эффекты — конфетти, свечение и анимации.')}
          </div>
          <div class="setting-row">
            <div class="setting-text"><b>Тема</b></div>
            <div class="segmented" id="setTheme" role="group" aria-label="Тема">
              <button type="button" data-theme="dark" class="${S.settings.theme !== 'light' ? 'active' : ''}">Тёмная</button>
              <button type="button" data-theme="light" class="${S.settings.theme === 'light' ? 'active' : ''}">Светлая</button>
            </div>
          </div>
          ${switchHTML('setSound', 'Звуки', S.settings.sound !== false)}
          ${switchHTML('setEffects', 'Эффекты', S.settings.effects !== false)}
        </section>

        <section class="settings-group">
          <div class="settings-head">
            <h3 class="settings-title">График дохода</h3>
            ${helpHTML('График дохода', 'От ритма поступлений зависит длина цикла: свободные деньги делятся по дням до следующей выплаты, а платежи и цель копятся частями с каждой выплаты. График можно поменять в любой момент — данные и резервы останутся на месте.')}
          </div>
          <div class="schedule-row">
            <div class="schedule-summary">
              <b>${esc(scheduleSummary(S.schedule))}</b>
              <small>${esc(schedulePreview(S.schedule))}</small>
            </div>
            <button class="btn sm" type="button" id="editScheduleBtn">Изменить</button>
          </div>
        </section>

        <section class="settings-group">
          <div class="settings-head">
            <h3 class="settings-title">Баланс</h3>
            ${helpHTML('Баланс', 'Меняй, если сверился с банком. Накопления и резерв платежей при этом не сбрасываются.')}
          </div>
          <div class="field"><label for="editBal">Сколько денег сейчас на счёте, ₽</label>
            <div class="input-money"><input id="editBal" type="number" inputmode="numeric" min="0" step="1" value="${S.bank}"><span>₽</span></div>
          </div>
          <button class="btn block" type="button" id="saveBalanceBtn">Сохранить баланс</button>
        </section>

        <section class="settings-group">
          <div class="settings-head">
            <h3 class="settings-title">Данные</h3>
            ${helpHTML('Данные', 'Резервная копия — на случай, если захочешь сохранить историю отдельным файлом. Бюджет хранится в облаке и привязан к аккаунту Google: на другом устройстве просто войди тем же аккаунтом.', { up: true })}
          </div>
          <div class="btn-row">
            <button class="btn" type="button" id="exportBtn">Скачать копию</button>
            <button class="btn" type="button" id="importBtn">Загрузить копию</button>
            <input type="file" id="importFile" accept="application/json,.json" hidden>
          </div>
          <button class="btn danger block" type="button" id="resetBtn">Сбросить все данные</button>
        </section>
      </div>
      <button class="settings-signout" type="button" id="signOutBtn">Выйти из аккаунта</button>`,
  });

  // Открыта подсказка одного раздела — остальные закрываем.
  const helps = [...document.querySelectorAll('.settings-help')];
  helps.forEach(d => d.addEventListener('toggle', () => {
    if (d.open) helps.forEach(other => { if (other !== d) other.open = false; });
  }));


  const toggle = (id, key) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('click', () => {
      const next = !(getState().settings[key] !== false);
      update(st => { st.settings[key] = next; });
      el.classList.toggle('on', next);
      el.setAttribute('aria-checked', String(next));
      playSound(next ? 'tap' : 'tap');
      if (key === 'sound') import('./sound.js').then(m => m.setSoundEnabled(next));
      if (key === 'effects') import('./effects.js').then(m => m.setEffectsEnabled(next));
    });
  };
  toggle('setSound', 'sound');
  toggle('setEffects', 'effects');

  document.getElementById('editScheduleBtn')?.addEventListener('click', () => {
    playSound('open');
    openSchedule();
  });

  const themeEl = document.getElementById('setTheme');
  themeEl?.addEventListener('click', e => {
    const btn = e.target.closest('[data-theme]');
    if (!btn) return;
    const theme = btn.dataset.theme === 'light' ? 'light' : 'dark';
    update(st => { st.settings.theme = theme; });
    document.documentElement.dataset.theme = theme;
    themeEl.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === btn));
    playSound('tap');
  });

  document.getElementById('saveBalanceBtn')?.addEventListener('click', () => {
    const input = document.getElementById('editBal');
    const value = Math.round(toNumber(input.value));
    if (!Number.isFinite(value) || value < 0) { input.classList.add('invalid'); toast('Введи корректный баланс', { type: 'error' }); return; }
    update(st => { st.bank = value; });
    playSound('save');
    toast('Баланс обновлён');
  });

  document.getElementById('exportBtn')?.addEventListener('click', () => {
    try {
      const blob = new Blob([exportJson()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `stash-backup-${dateStr(new Date())}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      playSound('save');
      toast('Копия сохранена в загрузки');
    } catch {
      toast('Не удалось скачать файл', { type: 'error' });
    }
  });

  const fileInput = document.getElementById('importFile');
  document.getElementById('importBtn')?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = importJson(String(reader.result || ''));
      if (!res.ok) { toast(res.error, { type: 'error' }); return; }
      playSound('income');
      toast('Данные загружены');
    };
    reader.onerror = () => toast('Не удалось прочитать файл', { type: 'error' });
    reader.readAsText(file);
    fileInput.value = '';
  });

  document.getElementById('signOutBtn')?.addEventListener('click', () => {
    close();
    // Выход обрабатывает app.js: он же гасит сессию и возвращает экран входа.
    document.dispatchEvent(new CustomEvent('stash:signout'));
  });

  document.getElementById('resetBtn')?.addEventListener('click', () => {
    confirmDialog({
      title: 'Сбросить все данные?', text: 'Операции, платежи, накопления и настройки будут удалены и в облаке, и здесь. Отменить это действие нельзя.',
      confirmLabel: 'Удалить всё', danger: true,
      onConfirm: async () => {
        close();
        const ok = await reset();
        if (!ok) {
          playSound('error');
          toast('Не удалось сбросить данные в облаке — проверь связь и попробуй ещё раз', { type: 'error' });
          return;
        }
        toast('Данные сброшены');
        // После перезагрузки облако вернёт пустое состояние и откроется знакомство.
        setTimeout(() => window.location.reload(), 250);
      },
    });
  });
}

// ── Удаление операции ───────────────────────────────────────────────────────

export function confirmDeleteTx(id) {
  confirmDialog({
    title: 'Удалить операцию?', text: 'Сумма вернётся на счёт, свободные деньги и лимиты по дням пересчитаются.',
    confirmLabel: 'Удалить', danger: true,
    onConfirm: () => {
      const res = update(S => deleteTransaction(S, id));
      if (!res.ok) { toast(res.error, { type: 'error' }); playSound('error'); return; }
      playSound('close');
      toast('Операция удалена');
    },
  });
}
