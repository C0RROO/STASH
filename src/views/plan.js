// Экран «План»: цель, регулярные платежи с взносами с каждой выплаты и
// график взносов на 4 цикла дохода.

import { getState } from '../state/store.js';
import { planBills, goalStats, buildForecast, bagTotals } from '../core/finance.js';
import { cyclePeriodIn } from '../core/schedule.js';
import { rub, fmt, pct } from '../core/money.js';
import { niceDate, addDays, plural } from '../core/dates.js';
import { icon } from '../ui/icons.js';
import { esc } from '../ui/html.js';

function goalSection(S) {
  const gs = goalStats(S);
  const deadline = S.goal.months ? `Срок по плану: ${S.goal.months} мес.` : 'Без срока';
  const progress = Math.min(100, Math.max(0, gs.progress));
  const percent = Math.round(gs.progress);
  const needValue = gs.done || !gs.required ? '—' : rub(gs.required);
  const needSub = gs.done ? 'цель уже достигнута' : gs.required > 0 ? 'чтобы успеть к сроку' : 'срок не задан';
  const forecastSub = gs.done
    ? 'можно ставить новую цель'
    : gs.etaWeeks
      ? `через ${gs.etaWeeks} нед.${gs.actualWeekly ? ` · темп ${rub(gs.actualWeekly)}/нед.` : ''}`
      : 'пополни цель для прогноза';
  return `<section class="panel plan-goal">
    <div class="plan-goal-top">
      <div class="plan-goal-title">
        <span class="eyebrow">Накопительная цель</span>
        <h2>${esc(S.goal.name)}</h2>
      </div>
      <div class="head-actions">
        <button class="btn sm ghost" data-action="open-goal">Изменить</button>
        <button class="btn sm primary" data-action="open-save">${icon('plus', { size: 14 })}Пополнить</button>
      </div>
    </div>
    <div class="goal-hero">
      <div class="goal-sum">
        <div class="goal-big"><span>${fmt(S.saved)}</span><small>₽</small></div>
        <span class="goal-target">из ${rub(S.goal.target)}</span>
      </div>
      <div class="goal-rate"><b>${percent}%</b><span>накоплено</span></div>
    </div>
    <div class="goal-progress" role="progressbar" aria-label="Прогресс цели" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><i style="width:${progress}%"></i></div>
    <div class="goal-metrics">
      <div class="goal-metric"><span class="eyebrow">Осталось</span><b>${gs.done ? '0 ₽' : rub(gs.left)}</b><small>${deadline}</small></div>
      <div class="goal-metric"><span class="eyebrow">Нужно с выплаты</span><b>${needValue}</b><small>${needSub}</small></div>
      <div class="goal-metric"><span class="eyebrow">Прогноз достижения</span><b>${gs.done ? 'Цель достигнута' : gs.forecastDate ? niceDate(gs.forecastDate) : 'Мало данных'}</b><small>${forecastSub}</small></div>
    </div>
  </section>`;
}

function payoutsWord(n) {
  return `${n} ${plural(n, 'выплату', 'выплаты', 'выплат')}`;
}

function paymentRow(item, S) {
  const p = Math.round(pct(item.reserved, item.amount));
  const fully = item.remaining === 0;
  const short = item.dueThisCycle && !fully;
  const payouts = item.periodsLeft <= 1
    ? 'в этом цикле'
    : `через ${payoutsWord(item.periodsLeft)}`;
  return `<div class="pay-row${short ? ' is-due' : ''}">
    <div class="pay-top">
      <span class="pay-glyph" aria-hidden="true">${icon('repeat', { size: 16 })}</span>
      <div class="pay-main">
        <div class="pay-title">
          <b>${esc(item.name)}</b>
          <span class="pay-tag">${item.priority === 'required' ? 'обязательный' : 'гибкий'}</span>
          ${short ? '<span class="pay-tag expense">нужно оплатить</span>' : ''}
        </div>
        <span class="pay-sub">${item.overdue ? `Срок прошёл ${niceDate(item.due)}` : `Оплата ${niceDate(item.due)} · ${payouts}`}</span>
      </div>
      <b class="num pay-amount">${rub(item.amount)}</b>
    </div>
    <div class="pay-progress">
      <div class="track thin"><i class="bills" style="width:${Math.min(100, Math.max(0, p))}%"></i></div>
      <span class="pay-pct">${p}%</span>
    </div>
    <div class="pay-foot">
      <div class="pay-meta">
        <span>Отложено <b>${fmt(item.reserved)}</b> из <b>${fmt(item.amount)} ₽</b></span>
        ${item.need > 0 ? `<span>Взнос ${cyclePeriodIn(S.schedule)} <b>${rub(item.need)}</b></span>` : fully ? '<span>Полностью отложено</span>' : ''}
      </div>
      <div class="pay-btns">
        ${short ? `<span class="pay-short">Не хватает ${rub(item.remaining)}</span>` : ''}
        ${item.dueThisCycle && fully ? `<button class="btn sm primary" data-action="pay-bill" data-id="${item.id}" title="Списать платёж со счёта">Оплатить</button>` : ''}
        <button class="icon-btn danger pay-del" data-action="remove-payment" data-id="${item.id}" aria-label="Удалить платёж ${esc(item.name)}" title="Удалить платёж">${icon('trash-2', { size: 15 })}</button>
      </div>
    </div>
  </div>`;
}

function forecastHTML(S) {
  const fc = buildForecast(S, new Date(), 4);
  if (!fc.rows.length) return '';
  const header = fc.starts.map((d, i) => {
    const end = addDays(fc.ends[i], -1);
    const step = i === 0 ? 'Эта выплата' : `Через ${payoutsWord(i)}`;
    return `<div class="fc-cell head${i === 0 ? ' current' : ''}"><span>${step}</span><b>${niceDate(d)} — ${niceDate(end)}</b></div>`;
  }).join('');
  const rows = fc.rows.map(r => `<div class="fc-row">
      <div class="fc-name"><b>${esc(r.payment.name)}</b><small>${fmt(r.payment.amount)} ₽ · ${r.payment.period === 'weekly' ? 'еженедельно' : r.payment.period === 'yearly' ? 'ежегодно' : 'ежемесячно'}</small></div>
      ${r.cells.map((c, i) => `<div class="fc-cell${i === 0 ? ' current' : ''}${c.dueThisCycle ? ' due' : ''}">
        ${c.dueThisCycle && c.need === 0 ? '<span class="fc-paid">оплата</span>' : c.need > 0 ? `<b class="num">${fmt(c.need)} ₽</b>` : '<span class="fc-zero">—</span>'}
      </div>`).join('')}
    </div>`).join('');
  const totals = `<div class="fc-row total">
      <div class="fc-name"><b>Всего отложить</b><small>взносы на все платежи</small></div>
      ${fc.totals.map((v, i) => `<div class="fc-cell${i === 0 ? ' current' : ''}"><b class="num">${fmt(v)} ₽</b></div>`).join('')}
    </div>`;
  return `<section class="panel sec plan-forecast">
    <div class="section-head">
      <h2>График взносов на 4 выплаты</h2>
      <span class="plan-hint">с каждой выплаты — часть суммы</span>
    </div>
    <p class="muted forecast-note">STASH делит каждый платёж на равные части до даты оплаты — откладывай эту сумму с каждой выплаты по своему графику дохода.</p>
    <div class="fc-scroll"><div class="fc-grid">
      <div class="fc-row head"><div class="fc-name head"><span class="eyebrow">Платёж</span></div>${header}</div>
      ${rows}
      ${totals}
    </div></div>
  </section>`;
}

export function renderPlan() {
  const S = getState();
  const now = new Date();
  const plan = planBills(S, now);
  const bags = bagTotals(S);
  const periodIn = cyclePeriodIn(S.schedule);

  const paymentsList = plan.items.length
    ? plan.items.map(item => paymentRow(item, S)).join('')
    : `<div class="empty plan-empty"><span>Регулярных платежей пока нет.<br>Добавь аренду, кредит, интернет или подписки — STASH разложит их на взносы с каждой выплаты.</span><button class="btn sm primary" data-action="open-payment">Добавить платёж</button></div>`;

  const summary = plan.items.length ? `<div class="plan-brief">
    ${plan.total > 0
      ? `<span>Отложить ${periodIn} <b>${rub(plan.total)}</b></span>`
      : `<span>Взносы ${periodIn} <b>сделаны</b></span>`}
    <span>В резерве <b class="bill-c">${rub(bags.bills)}</b></span>
    <span><b>${plan.items.length}</b> ${plural(plan.items.length, 'платёж', 'платежа', 'платежей')}</span>
  </div>` : '';

  return `<div class="plan-stack">
    ${goalSection(S)}
    <section class="panel sec plan-payments">
      <div class="section-head">
        <h2>Регулярные платежи</h2>
        <button class="btn sm" data-action="open-payment">${icon('plus', { size: 14 })}Добавить</button>
      </div>
      ${summary}
      <div class="pay-list">${paymentsList}</div>
    </section>
    ${forecastHTML(S)}
  </div>`;
}
