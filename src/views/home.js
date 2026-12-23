// Экран «Обзор»: дневной лимит, текущая неделя по дням, быстрые действия
// и два блока-конверта в сайдбаре (цель и деньги).

import { getState } from '../state/store.js';
import {
  computeDailyPlan, bagTotals, goalStats, planBills,
} from '../core/finance.js';
import { rub, fmt, pct } from '../core/money.js';
import {
  niceDate, daysWord, addDays,
} from '../core/dates.js';
import { icon } from '../ui/icons.js';
import { esc } from '../ui/html.js';
import { category } from '../ui/catalog.js';

const WEEKDAYS_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

export function greeting(now = new Date()) {
  const h = now.getHours();
  if (h < 5) return 'Доброй ночи';
  if (h < 12) return 'Доброе утро';
  if (h < 18) return 'Добрый день';
  return 'Добрый вечер';
}

function ringSVG(usedPct, hasPlan) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const value = hasPlan ? Math.min(1, Math.max(0, usedPct / 100)) : 0;
  const dash = c * value;
  const tone = usedPct >= 100 ? 'over' : usedPct >= 75 ? 'warn' : '';
  return `<svg class="ring ${tone}" viewBox="0 0 128 128" role="img" aria-label="Потрачено ${Math.round(usedPct)}% дневного лимита">
    <circle class="ring-bg" cx="64" cy="64" r="${r}" />
    ${value > 0.002 ? `<circle class="ring-val" cx="64" cy="64" r="${r}" stroke-dasharray="${dash} ${c}" transform="rotate(-90 64 64)" />` : ''}
    <text x="64" y="54" text-anchor="middle" dominant-baseline="central" class="ring-num">${Math.round(usedPct)}%</text>
    <text x="64" y="74" text-anchor="middle" dominant-baseline="central" class="ring-cap">дня</text>
  </svg>`;
}

function heroHTML(S, dp) {
  const today = new Date();
  if (!dp.active) {
    const upcoming = dp.upcoming;
    const free = Math.max(0, dp.free);
    const bagsIdle = bagTotals(S);
    return `<section class="hero hero-idle">
      <div class="hero-top">
        <div class="hero-copy">
          <div class="hero-head-row">
            <span class="eyebrow">${upcoming ? 'Неделя ещё не началась' : 'Свободных денег пока нет'}</span>
          </div>
          <div class="hero-amount"><span>${upcoming ? fmt(free) : '0'}</span><small>₽</small></div>
          <p class="hero-sub">${upcoming
            ? `Доход на ${niceDate(dp.start)} откроет окно из 7 дней: свободные деньги поделятся по дням, начиная с этой даты.`
            : bagsIdle.free > 0
              ? `Свободных денег нет: всё на счёте уже в накоплениях и резерве платежей. Внеси доход или уменьши резерв — и деньги снова можно будет тратить.`
              : 'Внеси зарплату — STASH отложит на платежи и цель, а остаток станет свободными деньгами и разделится на 7 дней с даты поступления.'}</p>
        </div>
        <div class="hero-actions">
          <button class="btn primary lg" data-action="open-income">Внести зарплату</button>
          ${upcoming ? `<span class="pill accent">старт ${niceDate(dp.start)}</span>` : ''}
        </div>
      </div>
    </section>`;
  }

  const hasPlan = dp.todayPlan > 0 || dp.spentToday > 0;
  const usedPct = dp.todayPlan > 0 ? (dp.spentToday / dp.todayPlan) * 100 : dp.spentToday > 0 ? 100 : 0;
  const over = dp.spentToday > dp.todayPlan;
  const left = Math.max(0, dp.todayPlan - dp.spentToday);
  const sub = over
    ? `Лимит ${rub(dp.todayPlan)} превышен на ${rub(dp.spentToday - dp.todayPlan)} — остаток свободных денег пересчитан.`
    : dp.todayLeft > 0
      ? `Лимит на сегодня — ${rub(dp.todayPlan)}. Потрачено ${rub(dp.spentToday)} из свободных ${rub(Math.max(0, dp.free))}.`
      : `Лимит ${rub(dp.todayPlan)} на сегодня израсходован. Завтра — ${rub(dp.days.find(d => d.cmp === 1)?.plan || 0)}.`;
  return `<section class="hero">
    <div class="hero-top">
      <div class="hero-copy">
        <div class="hero-head-row">
          <span class="eyebrow">Доступно сегодня</span>
          <span class="hero-date">${today.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
        </div>
        <div class="hero-amount"><span>${fmt(left)}</span><small>₽</small></div>
        <p class="hero-sub">${sub}</p>
      </div>
      <div class="hero-side">
        ${ringSVG(usedPct, hasPlan)}
        <div class="hero-today">
          <span>Потрачено сегодня</span>
          <b class="${over ? 'neg' : ''}">${rub(dp.spentToday)}</b>
          <small>из ${rub(dp.todayPlan)}</small>
        </div>
      </div>
    </div>
    <div class="hero-progress"><i style="width:${Math.min(100, usedPct)}%" class="${over ? 'over' : usedPct >= 75 ? 'warn' : ''}"></i></div>
    <div class="hero-foot">
      <div class="hero-pills">
        <span class="pill">${dp.daysLeft} ${daysWord(dp.daysLeft)} до конца недели</span>
        <span class="pill">${niceDate(dp.start)} — ${niceDate(addDays(dp.end, -1))}</span>
      </div>
      <div class="hero-btns">
        <button class="btn primary" data-action="open-daily">Внести итог дня</button>
        <button class="btn" data-action="open-income">Доход</button>
      </div>
    </div>
  </section>`;
}

function dayStripHTML(dp) {
  if (!dp.exists) {
    return `<div class="empty compact"><span>После ввода зарплаты здесь появится план трат на 7 дней с даты поступления.</span></div>`;
  }
  const cells = dp.days.map(d => {
    const isToday = d.cmp === 0;
    const isPast = d.cmp < 0;
    const isFuture = d.cmp > 0;
    // В ячейке — лимит этого дня. У прошедших дней это лимит, который был на тот
    // момент: неистраченное переносилось дальше и поднимало лимит следующих дней,
    // а перерасход — урезал. Потраченное показываем в подписи.
    const over = (isPast || isToday) && d.spent > d.plan;
    const used = isPast || isToday ? d.spent : 0;
    const share = d.plan > 0 ? Math.min(100, (used / d.plan) * 100) : used > 0 ? 100 : 0;
    const cls = ['day-cell', isToday ? 'today' : '', isPast ? 'past' : '', isFuture ? 'future' : '', over ? 'over' : ''].filter(Boolean).join(' ');
    let caption;
    if (isFuture) caption = 'план';
    else if (over) caption = `перерасход ${fmt(d.spent - d.plan)} ₽`;
    else if (isToday) caption = d.spent > 0 ? `потрачено ${fmt(d.spent)} ₽` : 'на сегодня';
    else caption = d.spent > 0 ? `траты ${fmt(d.spent)} ₽` : 'без трат';
    return `<div class="${cls}" title="${WEEKDAYS_SHORT[d.day.getDay()]}, ${niceDate(d.day)} · лимит ${fmt(d.plan)} ₽${isPast || isToday ? ` · потрачено ${fmt(d.spent)} ₽` : ''}">
      <div class="day-top"><span class="day-name">${WEEKDAYS_SHORT[d.day.getDay()]}</span><span class="day-num">${d.day.getDate()}</span></div>
      <span class="day-plan ${over ? 'neg' : ''}">${fmt(d.plan)} ₽</span>
      <span class="day-track"><i style="width:${share}%" class="${over ? 'over' : ''}"></i></span>
      <span class="day-cap">${caption}</span>
      ${isToday ? '<span class="day-badge">сегодня</span>' : ''}
    </div>`;
  }).join('');
  return `<div class="day-strip">${cells}</div>`;
}

function weekHTML(S, dp) {
  const w = dp;
  const has = w.exists;
  const free = has ? Math.max(0, w.free) : 0;
  const spent = has ? w.spent : 0;
  const pool = free + spent;
  const perDay = has ? (w.active ? w.todayPlan : (w.days[0]?.plan || 0)) : 0;
  return `<section class="sec">
    <div class="section-head">
      <h2>Текущая неделя</h2>
      <span class="hint">${has ? `${niceDate(w.start)} — ${niceDate(addDays(w.end, -1))}` : 'не начата'}</span>
    </div>
    <div class="panel week-panel">
      <div class="week-metrics">
        <div class="metric-box accent"><span>Свободно</span><b>${rub(free)}</b></div>
        <div class="metric-box"><span>Потрачено</span><b>${rub(spent)}</b></div>
        <div class="metric-box"><span>На день</span><b>${rub(perDay)}</b></div>
      </div>
      <div class="track"><i class="${spent > pool && pool > 0 ? 'over' : ''}" style="width:${has && pool ? pct(spent, pool) : 0}%"></i></div>
      <div class="track-foot">
        <span>${has && pool ? `${Math.round(pct(spent, pool))}% свободных денег недели потрачено` : has ? 'свободных денег на этой неделе нет' : 'ожидает доход'}</span>
        <span>${has ? `До конца недели — ${niceDate(addDays(w.end, -1))}` : ''}</span>
      </div>
      <div class="day-strip-wrap">
        <div class="strip-head"><span class="eyebrow">План по дням</span><span class="hint">${w.active ? `сегодня ${rub(w.todayPlan)} · осталось ${rub(w.todayLeft)}` : 'план на неделю'}</span></div>
        ${dayStripHTML(w)}
      </div>
    </div>
  </section>`;
}

function quickDockHTML() {
  const items = [
    { action: 'open-expense', icon: 'arrow-down-left', tone: 'expense', title: 'Записать расход', hint: 'Покупка или трата' },
    { action: 'open-income', icon: 'wallet', tone: 'income', title: 'Внести доход', hint: 'Зарплата и поступления' },
    { action: 'open-payment', icon: 'repeat', tone: 'bills', title: 'Регулярный платёж', hint: 'Добавить обязательство' },
    { action: 'open-save', icon: 'piggy-bank', tone: 'savings', title: 'В накопления', hint: 'Пополнить цель' },
  ];
  return `<section class="sec">
    <div class="section-head">
      <h2>Быстрые действия</h2>
      <span class="hint">один клик — и операция записана</span>
    </div>
    <div class="quick-dock">
      <div class="quick-grid">
        ${items.map(it => `<button class="quick-tile tone-${it.tone}" data-action="${it.action}">
          <span class="quick-icon">${icon(it.icon, { size: 18 })}</span>
          <span class="quick-text"><strong>${it.title}</strong><small>${it.hint}</small></span>
        </button>`).join('')}
      </div>
    </div>
  </section>`;
}

function dueNoticeHTML(S) {
  const plan = planBills(S, new Date());
  const due = plan.items.filter(x => x.dueThisWeek);
  if (!due.length) return '';
  const ready = due.filter(x => x.remaining === 0);
  const first = ready[0] || due[0];
  return `<div class="due-note">
    <span class="due-note-text"><b>${esc(first.name)}</b> · ${first.remaining === 0 ? `можно оплатить ${rub(first.amount)}` : `оплата ${niceDate(first.due)}, не хватает ${rub(first.remaining)}`}${due.length > 1 ? ` · ещё ${due.length - 1}` : ''}</span>
    ${first.remaining === 0
      ? `<button class="btn sm primary" data-action="pay-bill" data-id="${first.id}">Оплатить</button>`
      : ''}
    <button class="btn sm ghost" data-action="nav" data-view="plan">Платежи</button>
  </div>`;
}

export function txRow(t, withDelete = true) {
  const isIncome = t.type === 'income';
  const isSaving = t.type === 'allocation' && t.bucket === 'savings';
  const isExpense = t.type === 'expense' || t.type === 'expense_correction';
  const isBill = t.type === 'bill_payment';
  const cat = isBill ? { icon: 'receipt', label: 'Платёж', tone: 'bills' } : isSaving ? category('savings') : t.type === 'income' ? category(t.category || 'salary') : category(t.category || 'other');
  const tone = isIncome ? 'income' : isSaving ? 'savings' : isBill ? 'bills' : 'expense';
  const sign = isIncome || isSaving ? '+' : '−';
  const amountCls = isIncome || isSaving ? 'pos' : '';
  const title = t.note || cat.label || (isIncome ? 'Доход' : 'Расход');
  const date = t.date ? new Date(`${t.date}T12:00:00`) : new Date();
  const sub = `${niceDate(date)} · ${cat.label}`;
  const canDelete = withDelete && !(isIncome) && t.type !== 'bill_payment' && !(t.category === 'savings' && t.type === 'allocation');
  return `<div class="tx" data-tx-id="${t.id}">
    <div class="tx-icon ${tone}">${icon(cat.icon, { size: 17 })}</div>
    <div class="tx-main"><b>${esc(title)}</b><small>${sub}</small></div>
    <span class="tx-amount ${amountCls}">${sign}${rub(t.amount)}</span>
    ${canDelete ? `<button class="icon-btn danger tx-del" data-action="delete-tx" data-id="${t.id}" aria-label="Удалить операцию" title="Удалить операцию">${icon('trash-2', { size: 15 })}</button>` : `<span class="tx-del-space"></span>`}
  </div>`;
}

function etaLabel(weeks) {
  if (weeks < 9) return `${weeks} нед.`;
  const months = Math.max(2, Math.round(weeks / 4.345));
  if (months < 24) return `${months} мес.`;
  const years = Math.floor(months / 12);
  const rem = months % 12;
  return rem ? `${years} г. ${rem} мес.` : `${years} г.`;
}

function sideHTML(S, dp) {
  const gs = goalStats(S);
  const bags = bagTotals(S);
  const overBag = bags.free < 0;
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
        <div class="panel-title"><h3>Твои деньги</h3></div>
      </div>
      <div class="balance-row"><span>В банке</span><b>${rub(S.bank)}</b></div>
      <div class="balance-row"><span>Накопления</span><b class="savings-c">${rub(S.saved)}</b></div>
      <div class="balance-row"><span>Резерв платежей</span><b class="bill-c">${rub(bags.bills)}</b></div>
      <div class="balance-row total"><span>Свободно · остаток недели</span><b class="${overBag ? 'neg' : 'pos'}">${bags.free < 0 ? `−${rub(-bags.free)}` : rub(bags.free)}</b></div>
      ${overBag ? `<p class="warn-note">${icon('triangle-alert', { size: 14 })}<span>Назначено больше, чем есть на счёте. Пополни баланс в настройках или уменьши цель.</span></p>` : `<p class="muted">Свободные деньги — это и есть остаток недели: в банке минус накопления и резерв платежей. Они делятся по дням, и их можно тратить, не задевая платежи и цель.${dp.free > 0 ? ` Сейчас это ${rub(dp.todayPlan > 0 ? dp.todayPlan : Math.floor(dp.free / 7))} в день.` : ''}</p>`}
    </section>
  </aside>`;
}

export function renderHome() {
  const S = getState();
  const now = new Date();
  const dp = computeDailyPlan(S, now);
  return `<div class="page-head">
      <div class="page-title">
        <span class="eyebrow">${greeting(now)} · ${now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
        <h1>Обзор</h1>
      </div>
    </div>
    <div class="layout">
      <main class="col">
        ${heroHTML(S, dp)}
        ${dueNoticeHTML(S)}
        ${weekHTML(S, dp)}
        ${quickDockHTML()}
      </main>
      ${sideHTML(S, dp)}
    </div>`;
}

