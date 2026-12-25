// Экран «Обзор»: баланс на счёте, витрина конвертов, быстрые действия,
// план по дням цикла, сводка цикла и сайдбар (цель и деньги).

import { getState } from '../state/store.js';
import {
  computeDailyPlan, bagTotals, goalStats, planBills,
} from '../core/finance.js';
import {
  cycleTitle, cycleEndLabel, cycleBalanceNote, cycleFreeTitle, cyclePill,
} from '../core/schedule.js';
import { rub, fmt, pct } from '../core/money.js';
import {
  niceDate, addDays, parseDate,
} from '../core/dates.js';
import { icon } from '../ui/icons.js';
import { esc } from '../ui/html.js';
import { category } from '../ui/catalog.js';

const WEEKDAYS_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const CARD_TINTS = ['red', 'ink', 'green', 'gold'];
const DECK_MQ = '(max-width: 760px)';

function deckMode() {
  return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(DECK_MQ).matches;
}

// ── Баланс на счёте и веер карточек-конвертов ────────────────────────────────

function balanceHTML(S, dp) {
  const bags = bagTotals(S);
  const active = dp.active ? 'active' : dp.upcoming ? 'upcoming' : 'idle';
  const items = [
    {
      tint: 'gold', action: 'open-daily', icon: 'sun', label: 'На сегодня', value: dp.active ? Math.max(0, dp.todayLeft) : 0,
      note: !dp.active ? (dp.upcoming ? `старт ${niceDate(dp.start)}` : 'с даты дохода') : dp.spentToday > 0 ? `потрачено ${rub(dp.spentToday)}` : 'дневной лимит', pill: 'лимит',
    },
    {
      tint: 'green', action: 'open-daily', icon: 'wallet', label: 'Свободно', value: Math.max(0, bags.free),
      note: bags.free > 0 ? cycleBalanceNote(S.schedule) : 'свободного нет', pill: cyclePill(S.schedule),
    },
    {
      tint: 'red', action: 'open-save', icon: 'piggy-bank', label: 'Копилка', value: Math.max(0, S.saved),
      note: S.goal.target > 0 ? `цель ${fmt(S.goal.target)} ₽` : 'накопления', pill: `${Math.round(pct(S.saved, S.goal.target))}%`,
    },
    {
      tint: 'ink', action: 'nav', view: 'plan', icon: 'repeat', label: 'Платежи', value: Math.max(0, bags.bills),
      note: bags.bills > 0 ? 'резерв на платежи' : 'платежей нет', pill: 'резерв',
    },
  ];
  const cards = items.map((it, i) => {
    const pos = i === 0 ? ' is-active' : i === 1 ? ' is-next' : i === items.length - 1 ? ' is-prev' : '';
    return `<button type="button" class="cc tint-${it.tint}${pos}" data-action="${it.action}"${it.view ? ` data-view="${it.view}"` : ''} data-deck-index="${i}" data-deck-label="${esc(it.label)}" data-deck-value="${esc(fmt(it.value))}" aria-label="${esc(it.label)}: ${rub(it.value)}">
      <span class="cc-top"><span class="cc-brand">${icon(it.icon, { size: 14 })}<span>${esc(it.label)}</span></span><span class="cc-pill">${esc(it.pill)}</span></span>
      <span class="cc-chip" aria-hidden="true"></span>
      <span class="cc-nfc" aria-hidden="true">${icon('wifi', { size: 22 })}</span>
      <span class="cc-foot"><b>${rub(it.value)}</b><small>${esc(it.note)}</small></span>
    </button>`;
  }).join('');
  const mobile = deckMode();
  const heroLabel = mobile ? items[0].label : 'Всего денег в банке';
  const heroValue = mobile ? items[0].value : Math.max(0, S.bank);
  return `<section class="acct" data-state="${active}" aria-label="Счёт">
    <div class="acct-hero">
      <span class="eyebrow acct-cap" id="acctCap">${esc(heroLabel)}</span>
      <div class="acct-amount"><b id="acctAmount">${fmt(heroValue)}</b><small>₽</small></div>
    </div>
    <div class="acct-deck" id="acctDeck">
      <div class="cc-row front" role="group" aria-roledescription="карусель" aria-label="Конверты счёта — листай свайпом">${cards}</div>
    </div>
  </section>`;
}

// Свайп-колода на телефоне: карточки лежат стопкой, активная сверху,
// остальные выглядывают из-под неё. Свайп перекладывает карточку в конец стопки.
export function bindDeck(rootEl) {
  const stage = rootEl?.querySelector('.acct-deck .cc-row.front');
  if (!stage) return;
  const cards = [...stage.querySelectorAll('.cc')];
  if (cards.length < 2) return;

  const hero = rootEl.querySelector('.acct-hero');
  const cap = rootEl.querySelector('#acctCap');
  const amount = rootEl.querySelector('#acctAmount');
  const mq = window.matchMedia(DECK_MQ);
  const total = cards.length;
  let active = 0;
  let drag = null;
  let suppressClick = false;
  let clickTimer = 0;

  const isDeck = () => mq.matches;
  // Геометрия стопки: на сколько карточка поднята и уменьшена в зависимости от глубины.
  const stackY = [0, -14, -26, -37];
  const stackS = [1, 0.94, 0.88, 0.82];

  function paintHero(animate) {
    const card = cards[active];
    if (!card || !cap || !amount) return;
    cap.textContent = card.dataset.deckLabel || '';
    amount.textContent = card.dataset.deckValue || '';
    if (animate && hero) {
      hero.classList.remove('hero-swap');
      void hero.offsetWidth;
      hero.classList.add('hero-swap');
    }
  }

  function clearInline(card) {
    card.style.transform = '';
    card.style.zIndex = '';
    card.style.filter = '';
  }

  function applyDeck(animateHero) {
    const deck = isDeck();
    cards.forEach((card, i) => {
      const rel = ((i - active) % total + total) % total;
      clearInline(card);
      card.dataset.depth = String(rel);
      card.classList.toggle('is-active', rel === 0);
      card.classList.toggle('is-next', rel === 1);
      card.classList.toggle('is-prev', rel === total - 1);
      if (deck && rel !== 0) {
        card.setAttribute('aria-hidden', 'true');
        card.setAttribute('tabindex', '-1');
      } else {
        card.removeAttribute('aria-hidden');
        card.removeAttribute('tabindex');
      }
    });
    if (deck) paintHero(animateHero);
  }

  function setActive(next) {
    active = ((next % total) + total) % total;
    applyDeck(true);
  }

  function focusActive() {
    const card = cards[active];
    if (card && document.activeElement !== card) card.focus({ preventScroll: true });
  }

  applyDeck(false);

  stage.addEventListener('pointerdown', e => {
    if (!isDeck() || drag) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    clearTimeout(clickTimer);
    suppressClick = false;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, locked: false, captured: false };
  });

  stage.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.locked) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      if (Math.abs(dy) >= Math.abs(dx)) {
        drag = null;
        return;
      }
      drag.locked = true;
      stage.classList.add('is-dragging');
      try {
        stage.setPointerCapture(drag.id);
        drag.captured = true;
      } catch { /* старые браузеры без pointer capture */ }
    }
    e.preventDefault();
    const width = stage.clientWidth || 320;
    const max = width * 1.02;
    const clamped = Math.max(-max, Math.min(max, dx));
    drag.dx = clamped;
    const frac = Math.min(1, Math.abs(clamped) / width);
    const cur = cards[active];
    const rels = cards.map((_, i) => ((i - active) % total + total) % total);
    cards.forEach((card, i) => {
      const rel = rels[i];
      if (rel === 0) {
        card.style.zIndex = '10';
        card.style.transform = `translate3d(${clamped}px, ${Math.abs(clamped) * 0.04}px, 0) rotate(${(clamped / width) * 5}deg) scale(${1 - frac * 0.03})`;
        return;
      }
      const shade = [1, 0.88, 0.78, 0.7];
      if (clamped < 0) {
        // Тянем влево: следующая карточка всплывает на место активной.
        const d = Math.min(Math.max(1, rel), 3);
        card.style.zIndex = String(9 - rel);
        card.style.transform = `translate3d(0, ${stackY[d] + (stackY[d - 1] - stackY[d]) * frac}px, 0) scale(${stackS[d] + (stackS[d - 1] - stackS[d]) * frac})`;
        card.style.filter = `brightness(${shade[d] + (shade[d - 1] - shade[d]) * frac}) saturate(${0.9 + 0.1 * frac})`;
      } else {
        // Тянем вправо: предыдущая карточка (самая дальняя) поднимается из стопки.
        if (rel === total - 1) {
          card.style.zIndex = '8';
          card.style.transform = `translate3d(0, ${stackY[3] * (1 - frac)}px, 0) scale(${stackS[3] + (stackS[0] - stackS[3]) * frac})`;
          card.style.filter = `brightness(${shade[3] + (shade[0] - shade[3]) * frac}) saturate(${0.86 + 0.14 * frac})`;
        } else {
          const d = Math.min(rel, 2);
          card.style.zIndex = String(6 - rel);
          card.style.transform = `translate3d(0, ${stackY[d] + (stackY[d + 1] - stackY[d]) * frac}px, 0) scale(${stackS[d] + (stackS[d + 1] - stackS[d]) * frac})`;
          card.style.filter = `brightness(${shade[d] + (shade[d + 1] - shade[d]) * frac}) saturate(${0.95 - 0.05 * frac})`;
        }
      }
    });
  });

  function endDrag(cancelled) {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.captured) {
      try { stage.releasePointerCapture(d.id); } catch { /* уже отпущен */ }
    }
    if (!d.locked) return;
    stage.classList.remove('is-dragging');
    if (cancelled) {
      cards.forEach(clearInline);
      return;
    }
    suppressClick = true;
    clearTimeout(clickTimer);
    clickTimer = setTimeout(() => { suppressClick = false; }, 500);
    const width = stage.clientWidth || 320;
    const threshold = Math.min(86, width * 0.2);
    if (d.dx <= -threshold) setActive(active + 1);
    else if (d.dx >= threshold) setActive(active - 1);
    else cards.forEach(clearInline);
  }

  stage.addEventListener('pointerup', e => { if (drag && e.pointerId === drag.id) endDrag(false); });
  stage.addEventListener('pointercancel', e => { if (drag && e.pointerId === drag.id) endDrag(true); });

  stage.addEventListener('click', e => {
    if (!suppressClick) return;
    e.preventDefault();
    e.stopPropagation();
  }, true);

  stage.addEventListener('keydown', e => {
    if (!isDeck()) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setActive(active + (e.key === 'ArrowRight' ? 1 : -1));
      focusActive();
    }
  });
}

// ── План по дням ────────────────────────────────────────────────────────────

function dayHTML(d, idx) {
  const isToday = d.cmp === 0;
  const isPast = d.cmp < 0;
  const over = (isPast || isToday) && d.spent > d.plan;
  const used = isPast || isToday ? d.spent : 0;
  const share = d.plan > 0 ? Math.min(100, (used / d.plan) * 100) : used > 0 ? 100 : 0;
  const cls = ['dayc', `tint-${CARD_TINTS[idx % CARD_TINTS.length]}`, isToday ? 'today' : '', isPast ? 'past' : '', d.cmp > 0 ? 'future' : '', over ? 'over' : ''].filter(Boolean).join(' ');
  let caption = 'план';
  if (over) caption = `перерасход ${fmt(d.spent - d.plan)} ₽`;
  else if (isToday) caption = d.spent > 0 ? `потрачено ${fmt(d.spent)} ₽` : 'на сегодня';
  else if (isPast) caption = d.spent > 0 ? `траты ${fmt(d.spent)} ₽` : 'без трат';
  const tip = `${WEEKDAYS_SHORT[d.day.getDay()]}, ${niceDate(d.day)} · лимит ${fmt(d.plan)} ₽${isPast || isToday ? ` · потрачено ${fmt(d.spent)} ₽` : ''}`;
  return `<div class="${cls}"${isToday ? ' aria-current="date"' : ''} title="${tip}">
    <div class="dayc-top"><span class="dayc-day">${isToday ? 'сегодня' : WEEKDAYS_SHORT[d.day.getDay()]}</span><span class="dayc-num">${d.day.getDate()}</span></div>
    <span class="dayc-plan${over ? ' neg' : ''}">${rub(d.plan)}</span>
    <span class="dayc-track" aria-hidden="true"><i style="width:${share}%"></i></span>
    <span class="dayc-cap">${caption}</span>
  </div>`;
}

function dayPlanHTML(dp, S) {
  const head = `<div class="section-head">
      <h2>План по дням</h2>
      ${dp.exists ? `<span class="plan-hint">${niceDate(dp.start)} — ${niceDate(addDays(dp.end, -1))}</span>` : ''}
    </div>`;
  if (!dp.exists) {
    return `<section class="sec">
      ${head}
      <div class="empty compact day-empty"><span>После ввода дохода здесь появится план трат по дням — до следующей выплаты по твоему графику.</span><button class="btn sm primary" data-action="open-income">Внести доход</button></div>
    </section>`;
  }
  const long = dp.days.length > 7 ? ' long' : '';
  return `<section class="sec">
    ${head}
    <div class="day-deck${long}">${dp.days.map(dayHTML).join('')}</div>
  </section>`;
}

// ── Сводка цикла ────────────────────────────────────────────────────────────

function weekHTML(S, dp) {
  const has = dp.exists;
  const free = has ? Math.max(0, dp.free) : 0;
  const spent = has ? dp.spent : 0;
  const pool = free + spent;
  const share = has ? pct(spent, pool) : 0;
  const over = spent > pool && pool > 0;
  const end = has ? niceDate(addDays(dp.end, -1)) : '';
  const note = !has ? 'свободных денег пока нет'
    : !pool ? `свободных денег ${cycleBalanceNote(S.schedule)} нет`
      : over ? `Потрачено на ${rub(spent - pool)} больше доступного` : `${Math.round(share)}% доступных потрачено`;
  return `<section class="sec">
    <div class="section-head">
      <h2>${cycleTitle(S.schedule)}</h2>
      ${has ? `<span class="plan-hint">${niceDate(dp.start)} — ${end}</span>` : ''}
    </div>
    <div class="wk">
      <div class="wk-lead">
        <span class="eyebrow">Остаток из доступных</span>
        <div class="wk-free"><b>${rub(free)}</b>${pool > 0 ? `<small>из ${rub(pool)}</small>` : ''}</div>
      </div>
      <div class="wk-stats">
        <div class="wk-stat"><span class="eyebrow">Потрачено</span><b>${rub(spent)}</b></div>
      </div>
      <div class="wk-track" role="progressbar" aria-label="Потрачено из доступных" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(share)}"><i class="${over ? 'over' : ''}" style="width:${share}%"></i></div>
      <div class="wk-foot"><span>${note}</span><span>${has ? `${cycleEndLabel(S.schedule)} — ${end}` : ''}</span></div>
    </div>
  </section>`;
}

// ── Панель быстрых действий ─────────────────────────────────────────────────

function quickBarHTML() {
  const items = [
    { action: 'open-expense', icon: 'arrow-down-left', title: 'Расход', hint: 'Покупка или трата' },
    { action: 'open-income', icon: 'wallet', title: 'Доход', hint: 'Зарплата и поступления' },
    { action: 'open-payment', icon: 'repeat', title: 'Платёж', hint: 'Регулярное обязательство' },
    { action: 'open-save', icon: 'piggy-bank', title: 'Копилка', hint: 'Пополнить цель' },
  ];
  return `<div class="qa" role="group" aria-label="Быстрые действия">
    ${items.map(it => `<button type="button" class="qa-btn" data-action="${it.action}" title="${it.hint}" aria-label="${it.title}: ${it.hint}">
      <span class="qa-ico">${icon(it.icon, { size: 19 })}</span>
      <span class="qa-label">${it.title}</span>
    </button>`).join('')}
  </div>`;
}

function dueLabel(S) {
  const plan = planBills(S, new Date());
  const due = plan.items.filter(x => x.dueThisCycle);
  if (!due.length) return '';
  const ready = due.filter(x => x.remaining === 0);
  const first = ready[0] || due[0];
  return first.remaining === 0
    ? `${first.name}: можно оплатить ${rub(first.amount)}`
    : `${first.name}: ${niceDate(first.due)}${due.length > 1 ? ` · ещё ${due.length - 1}` : ''}`;
}

// ── Строка операции (главная и история) ─────────────────────────────────────

export function txRow(t, withDelete = true, { showDate = true } = {}) {
  const isIncome = t.type === 'income';
  const isSaving = t.type === 'allocation' && t.bucket === 'savings';
  const isBill = t.type === 'bill_payment';
  const cat = isBill ? { icon: 'receipt', label: 'Платёж', tone: 'bills' } : isSaving ? category('savings') : t.type === 'income' ? category(t.category || 'salary') : category(t.category || 'other');
  const tone = isIncome ? 'income' : isSaving ? 'savings' : isBill ? 'bills' : 'expense';
  const plus = isIncome || isSaving;
  const sign = plus ? '+' : '−';
  const title = t.note || cat.label || (isIncome ? 'Доход' : 'Расход');
  const date = t.date ? parseDate(t.date) : new Date();
  const meta = [];
  if (showDate) meta.push(niceDate(date));
  if (cat.label && cat.label !== title) meta.push(cat.label);
  const sub = meta.join(' · ');
  const canDelete = withDelete && !isIncome && t.type !== 'bill_payment' && !(t.category === 'savings' && t.type === 'allocation');
  return `<div class="tx" data-tx-id="${t.id}">
    <div class="tx-avatar ${tone}">
      <span class="tx-ava-main">${icon(cat.icon, { size: 19 })}</span>
      <span class="tx-ava-badge${plus ? '' : ' out'}" aria-hidden="true">${icon('arrow-down-left', { size: 10, strokeWidth: 2.6 })}</span>
    </div>
    <div class="tx-main"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>
    <span class="tx-amount${plus ? ' pos' : ''}">${sign}${rub(t.amount)}</span>
    ${canDelete ? `<button class="icon-btn danger tx-del" data-action="delete-tx" data-id="${t.id}" aria-label="Удалить операцию" title="Удалить операцию">${icon('trash-2', { size: 15 })}</button>` : `<span class="tx-del-space"></span>`}
  </div>`;
}

// ── Вторая колонка ──────────────────────────────────────────────────────────

function etaLabel(weeks) {
  if (weeks < 9) return `${weeks} нед.`;
  const months = Math.max(2, Math.round(weeks / 4.345));
  if (months < 24) return `${months} мес.`;
  const years = Math.floor(months / 12);
  const rem = months % 12;
  return rem ? `${years} г. ${rem} мес.` : `${years} г.`;
}

function sideHTML(S) {
  const gs = goalStats(S);
  const bags = bagTotals(S);
  const overBag = bags.free < 0;
  const freePart = Math.max(0, bags.free);
  const savedPart = Math.max(0, bags.saved);
  const billsPart = Math.max(0, bags.bills);
  const partsTotal = freePart + savedPart + billsPart;
  // Целые доли, которые в сумме дают ровно 100%: остаток от округления уходит
  // частям с самой большой дробной частью.
  const [freePct, savedPct, billsPct] = (() => {
    if (partsTotal <= 0) return [0, 0, 0];
    const raw = [freePart, savedPart, billsPart].map(v => (v / partsTotal) * 100);
    const out = raw.map(Math.floor);
    let left = 100 - out.reduce((a, b) => a + b, 0);
    raw.map((v, i) => ({ i, frac: v - out[i] }))
      .sort((a, b) => b.frac - a.frac)
      .forEach(({ i }) => { if (left > 0) { out[i] += 1; left -= 1; } });
    return out;
  })();
  const forecast = gs.done
    ? 'Цель уже достигнута'
    : gs.forecastDate
      ? `${niceDate(gs.forecastDate)} · через ${etaLabel(gs.etaWeeks)}`
      : 'Добавь пополнение для прогноза';
  return `<aside class="col side-col">
    <section class="panel goal-card">
      <div class="panel-head">
        <div class="panel-title"><h3>Накопительная цель</h3></div>
        <button class="icon-btn" data-action="open-goal" aria-label="Изменить цель" title="Изменить цель">${icon('pencil', { size: 15 })}</button>
      </div>
      <div class="goal-name">${esc(S.goal.name)}</div>
      <div class="goal-amount"><span>${fmt(S.saved)}</span><small>₽ из ${rub(S.goal.target)}</small></div>
      <div class="track"><i class="savings" style="width:${gs.progress}%"></i></div>
      <div class="goal-foot"><span>${Math.round(gs.progress)}% накоплено</span><span>${gs.done ? 'Цель достигнута!' : `Осталось ${rub(gs.left)}`}</span></div>
      <div class="goal-forecast">
        <span class="eyebrow">Прогноз</span>
        <b>${forecast}</b>
      </div>
      <button class="btn block primary" data-action="open-save">Пополнить накопления</button>
    </section>

    <section class="panel money-card">
      <div class="panel-head">
        <div class="panel-title money-title">
          <h3>Твои деньги</h3>
          <small>Из чего складывается сумма в банке</small>
        </div>
      </div>
      ${partsTotal > 0 ? `<div class="money-bar" role="img" aria-label="Свободно ${freePct}%, накопления ${savedPct}%, резерв платежей ${billsPct}%">
        ${freePart > 0 ? `<i class="money-seg free" style="flex:${freePart} 1 0"></i>` : ''}
        ${savedPart > 0 ? `<i class="money-seg savings" style="flex:${savedPart} 1 0"></i>` : ''}
        ${billsPart > 0 ? `<i class="money-seg bills" style="flex:${billsPart} 1 0"></i>` : ''}
      </div>` : `<div class="money-bar empty" aria-hidden="true"></div>`}
      <div class="money-rows">
        <div class="money-row${overBag ? ' neg' : ''}">
          <span class="money-key"><i class="money-dot free"></i>${cycleFreeTitle(S.schedule)}</span>
          <b>${overBag ? `−${rub(-bags.free)}` : rub(bags.free)}</b>
          <em>${overBag ? '—' : `${freePct}%`}</em>
        </div>
        <div class="money-row">
          <span class="money-key"><i class="money-dot savings"></i>Накопления</span>
          <b class="savings-c">${rub(bags.saved)}</b>
          <em>${savedPct}%</em>
        </div>
        <div class="money-row">
          <span class="money-key"><i class="money-dot bills"></i>Резерв платежей</span>
          <b class="bill-c">${rub(bags.bills)}</b>
          <em>${billsPct}%</em>
        </div>
      </div>
      ${overBag ? `<p class="warn-note">${icon('triangle-alert', { size: 14 })}<span>Назначено больше, чем есть на счёте. Пополни баланс в настройках или уменьши цель.</span></p>` : `<p class="money-note">Свободные деньги — ${cycleBalanceNote(S.schedule)}: их можно тратить, не задевая накопления и платежи.</p>`}
    </section>
  </aside>`;
}

export function renderHome() {
  const S = getState();
  const now = new Date();
  const dp = computeDailyPlan(S, now);
  const dueText = dueLabel(S);
  return `<div class="layout">
      <main class="col">
        ${balanceHTML(S, dp)}
        ${quickBarHTML()}
        ${dayPlanHTML(dp, S)}
        ${dueText ? `<p class="due-line">${icon('receipt', { size: 13 })}<span>${esc(dueText)}</span><button type="button" class="link-btn" data-action="nav" data-view="plan">Платежи</button></p>` : ''}
        ${dp.exists ? weekHTML(S, dp) : ''}
      </main>
      ${sideHTML(S)}
    </div>`;
}
