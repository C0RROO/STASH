// Экран «План»: цель, регулярные платежи с недельными взносами и
// график взносов на 4 недели.

import { getState } from '../state/store.js';
import { planBills, goalStats, buildForecast, bagTotals } from '../core/finance.js';
import { rub, fmt, pct } from '../core/money.js';
import { niceDate, addDays } from '../core/dates.js';
import { icon } from '../ui/icons.js';
import { esc } from '../ui/html.js';

function goalSection(S) {
  const gs = goalStats(S);
  const deadline = S.goal.months ? `Срок по плану: ${S.goal.months} мес.` : 'Без срока';
  const progress = Math.min(100, Math.max(0, gs.progress));
  return `<section class="panel plan-goal">
    <div class="plan-goal-top">
      <div class="plan-goal-title">
        <span class="eyebrow">Накопительная цель</span>
        <h2>${esc(S.goal.name)}</h2>
      </div>
      <div class="head-actions">
        <button class="btn sm ghost" data-action="open-goal">Изменить</button>
        <button class="btn sm primary" data-action="open-save">Пополнить</button>
      </div>
    </div>
    <div class="goal-hero">
      <div class="goal-big"><span>${fmt(S.saved)}</span><small>₽ из ${rub(S.goal.target)}</small></div>
      <div class="goal-rate"><b>${Math.round(gs.progress)}%</b><span>накоплено</span></div>
    </div>
    <div class="track thick goal-track" role="progressbar" aria-label="Прогресс цели" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(gs.progress)}"><i class="savings" style="width:${progress}%"></i></div>
    <div class="open-stats cols-4">
      <div class="open-stat"><span class="eyebrow">Осталось</span><b>${gs.done ? '0 ₽' : rub(gs.left)}</b><small>${deadline}</small></div>
      <div class="open-stat"><span class="eyebrow">Нужно в неделю</span><b>${gs.done ? '—' : rub(gs.required)}</b><small>чтобы успеть к сроку</small></div>
      <div class="open-stat"><span class="eyebrow">Фактически в неделю</span><b>${gs.actualWeekly ? rub(gs.actualWeekly) : '—'}</b><small>по истории пополнений</small></div>
      <div class="open-stat"><span class="eyebrow">Прогноз достижения</span><b>${gs.done ? 'Цель достигнута' : gs.forecastDate ? niceDate(gs.forecastDate) : 'Мало данных'}</b><small>${gs.done ? 'можно ставить новую цель' : gs.etaWeeks ? `через ${gs.etaWeeks} нед.` : 'пополни цель для прогноза'}</small></div>
    </div>
  </section>`;
}

function paymentRow(item) {
  const p = Math.round(pct(item.reserved, item.amount));
  const fully = item.remaining === 0;
  const short = item.dueThisWeek && !fully;
  return `<div class="pay-row">
    <span class="pay-glyph" aria-hidden="true">${icon('repeat', { size: 18 })}</span>
    <div class="pay-main">
      <div class="pay-title">
        <b>${esc(item.name)}</b>
        <span class="pay-tag">${item.priority === 'required' ? 'обязательный' : 'гибкий'}</span>
        ${short ? '<span class="pay-tag expense">нужно оплатить</span>' : ''}
      </div>
      <span class="pay-sub">Оплата ${niceDate(item.due)} · ${item.overdue ? 'срок прошёл' : `через ${item.weeksLeft} нед.`}</span>
      <div class="track thin"><i class="bills" style="width:${Math.min(100, Math.max(0, p))}%"></i></div>
      <div class="pay-meta">
        <span>Отложено ${fmt(item.reserved)} из ${fmt(item.amount)} ₽</span>
        <span>${item.need > 0 ? `Взнос на этой неделе: ${rub(item.need)}` : fully ? 'Полностью отложено' : ''}</span>
      </div>
    </div>
    <div class="pay-side">
      <b class="num pay-amount">${rub(item.amount)}</b>
      <div class="pay-btns">
        ${item.dueThisWeek ? `<button class="btn sm ${fully ? 'primary' : ''}" data-action="pay-bill" data-id="${item.id}" ${fully ? '' : 'disabled'} title="${fully ? 'Списать платёж со счёта' : `Не хватает ${rub(item.remaining)}`}">${fully ? 'Оплатить' : `Не хватает ${rub(item.remaining)}`}</button>` : ''}
        <button class="icon-btn danger pay-del" data-action="remove-payment" data-id="${item.id}" aria-label="Удалить платёж ${esc(item.name)}" title="Удалить платёж">${icon('trash-2', { size: 15 })}</button>
      </div>
    </div>
  </div>`;
}

function forecastHTML(S) {
  const fc = buildForecast(S, new Date(), 4);
  if (!fc.rows.length) return '';
  const header = fc.starts.map((d, i) => {
    const end = addDays(d, 6);
    return `<div class="fc-cell head${i === 0 ? ' current' : ''}"><span>${i === 0 ? 'Эта неделя' : `Через ${i} нед.`}</span><b>${niceDate(d)} — ${niceDate(end)}</b></div>`;
  }).join('');
  const rows = fc.rows.map(r => `<div class="fc-row">
      <div class="fc-name"><b>${esc(r.payment.name)}</b><small>${fmt(r.payment.amount)} ₽ · ${r.payment.period === 'weekly' ? 'еженедельно' : r.payment.period === 'yearly' ? 'ежегодно' : 'ежемесячно'}</small></div>
      ${r.cells.map((c, i) => `<div class="fc-cell${i === 0 ? ' current' : ''}${c.dueThisWeek ? ' due' : ''}">
        ${c.dueThisWeek && c.need === 0 ? '<span class="fc-paid">оплата</span>' : c.need > 0 ? `<b class="num">${fmt(c.need)} ₽</b>` : '<span class="fc-zero">—</span>'}
      </div>`).join('')}
    </div>`).join('');
  const totals = `<div class="fc-row total">
      <div class="fc-name"><b>Всего отложить</b><small>взносы на все платежи</small></div>
      ${fc.totals.map((v, i) => `<div class="fc-cell${i === 0 ? ' current' : ''}"><b class="num">${fmt(v)} ₽</b></div>`).join('')}
    </div>`;
  return `<section class="panel sec plan-forecast">
    <div class="section-head">
      <h2>График взносов на 4 недели</h2>
      <span class="plan-hint">каждую неделю — часть суммы</span>
    </div>
    <p class="muted forecast-note">STASH делит каждый платёж на равные части до даты оплаты. Откладывай эти суммы вместе с зарплатой — и к сроку накопится ровно столько, сколько нужно.</p>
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

  const paymentsList = plan.items.length
    ? plan.items.map(paymentRow).join('')
    : `<div class="empty plan-empty"><span>Регулярных платежей пока нет.<br>Добавь аренду, кредит, интернет или подписки — STASH разложит их на недельные взносы.</span><button class="btn sm primary" data-action="open-payment">Добавить платёж</button></div>`;

  const summary = plan.items.length ? `<div class="open-stats cols-3 pay-summary">
    <div class="open-stat"><span class="eyebrow">На этой неделе</span><b>${plan.total > 0 ? rub(plan.total) : '0 ₽'}</b><small>${plan.total > 0 ? 'отложить ещё' : 'взносы сделаны'}</small></div>
    <div class="open-stat"><span class="eyebrow">В резерве</span><b class="bill-c">${rub(bags.bills)}</b><small>на платежи</small></div>
    <div class="open-stat"><span class="eyebrow">Платежей</span><b>${plan.items.length}</b><small>активных</small></div>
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
