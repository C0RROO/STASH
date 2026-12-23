// Экран «План»: цель, регулярные платежи с недельными взносами,
// график взносов на 4 недели и правила распределения.

import { getState } from '../state/store.js';
import { planBills, goalStats, buildForecast, bagTotals, weekInfo } from '../core/finance.js';
import { rub, fmt, pct } from '../core/money.js';
import { niceDate, addDays } from '../core/dates.js';
import { icon } from '../ui/icons.js';
import { esc } from '../ui/html.js';

function goalPanel(S) {
  const gs = goalStats(S);
  const deadline = S.goal.months ? `Срок по плану: ${S.goal.months} мес.` : 'Без срока';
  return `<section class="panel goal-plan">
    <div class="panel-head">
      <div class="panel-title"><h3>${esc(S.goal.name)}</h3></div>
      <div class="head-actions"><button class="btn sm" data-action="open-goal">Изменить</button><button class="btn sm primary" data-action="open-save">Пополнить</button></div>
    </div>
    <div class="goal-hero">
      <div class="goal-big"><span>${fmt(S.saved)}</span><small>₽ из ${rub(S.goal.target)}</small></div>
      <span class="pill savings">${Math.round(gs.progress)}% накоплено</span>
    </div>
    <div class="track thick"><i class="savings" style="width:${gs.progress}%"></i></div>
    <div class="goal-grid">
      <div class="goal-cell"><span class="eyebrow">Осталось</span><b>${gs.done ? '0 ₽' : rub(gs.left)}</b><small>${deadline}</small></div>
      <div class="goal-cell"><span class="eyebrow">Нужно в неделю</span><b>${gs.done ? '—' : rub(gs.required)}</b><small>чтобы успеть к сроку</small></div>
      <div class="goal-cell"><span class="eyebrow">Фактически в неделю</span><b>${gs.actualWeekly ? rub(gs.actualWeekly) : '—'}</b><small>по истории пополнений</small></div>
      <div class="goal-cell"><span class="eyebrow">Прогноз достижения</span><b>${gs.done ? 'Цель достигнута' : gs.forecastDate ? niceDate(gs.forecastDate) : 'Мало данных'}</b><small>${gs.done ? 'можно ставить новую цель' : gs.etaWeeks ? `через ${gs.etaWeeks} нед.` : 'пополни цель для прогноза'}</small></div>
    </div>
  </section>`;
}

function paymentRow(item) {
  const p = Math.round(pct(item.reserved, item.amount));
  const fully = item.remaining === 0;
  const short = item.dueThisWeek && !fully;
  return `<div class="pay-row">
    <div class="pay-main">
      <div class="pay-title"><b>${esc(item.name)}</b>
        <span class="pill ${item.priority === 'required' ? 'subtle' : 'bills'}">${item.priority === 'required' ? 'обязательный' : 'гибкий'}</span>
        ${short ? '<span class="pill expense">нужно оплатить</span>' : ''}
      </div>
      <small class="pay-sub">Оплата ${niceDate(item.due)} · ${item.overdue ? 'срок прошёл' : `через ${item.weeksLeft} нед.`}</small>
      <div class="track thin"><i class="${fully ? 'savings' : 'warn'}" style="width:${p}%"></i></div>
      <div class="pay-meta">
        <span>Отложено ${fmt(item.reserved)} из ${fmt(item.amount)} ₽</span>
        <span>${item.need > 0 ? `Взнос на этой неделе: ${rub(item.need)}` : fully ? 'Полностью отложено' : ''}</span>
      </div>
    </div>
    <div class="pay-side">
      <b class="num pay-amount">${rub(item.amount)}</b>
      <div class="pay-btns">
        ${item.dueThisWeek ? `<button class="btn sm ${fully ? 'primary' : ''}" data-action="pay-bill" data-id="${item.id}" ${fully ? '' : 'disabled'} title="${fully ? 'Списать платёж со счёта' : `Не хватает ${rub(item.remaining)}`}">${fully ? 'Оплатить' : `Не хватает ${rub(item.remaining)}`}</button>` : ''}
        <button class="icon-btn danger" data-action="remove-payment" data-id="${item.id}" aria-label="Удалить платёж ${esc(item.name)}" title="Удалить платёж">${icon('trash-2', { size: 15 })}</button>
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
  return `<section class="panel forecast-panel">
    <div class="panel-head">
      <div class="panel-title"><h3>График взносов на 4 недели</h3></div>
      <span class="hint">каждую неделю — часть суммы</span>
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
  const week = weekInfo(S, now);
  const last = S.lastDistribution;

  const paymentsList = plan.items.length
    ? plan.items.map(paymentRow).join('')
    : `<div class="empty"><span>Регулярных платежей пока нет.<br>Добавь аренду, кредит, интернет или подписки — STASH разложит их на недельные взносы.</span><button class="btn sm primary" data-action="open-payment">Добавить платёж</button></div>`;

  const lastHTML = last ? `
    <div class="balance-row"><span>Поступление</span><b>${rub(last.income)}</b></div>
    <div class="balance-row"><span>В накопления</span><b class="savings-c">${rub(last.savings)}</b></div>
    <div class="balance-row"><span>На платежи</span><b class="bill-c">${rub(last.bills)}</b></div>
    <div class="balance-row"><span>На жизнь</span><b>${rub(last.main)}</b></div>
    ${last.freeBefore > 0 ? `<div class="balance-row"><span>Было свободно на счёте</span><b>+${rub(last.freeBefore)}</b></div>` : ''}
    <div class="balance-row total"><span>Свободно после дохода</span><b>${rub(last.freeAfter ?? last.main)}</b></div>
    <div class="balance-row"><span>Лимит на день</span><b>${rub(last.daily || 0)}</b></div>
    ${last.lines && last.lines.length ? `<div class="last-lines"><span class="eyebrow">Взносы по платежам</span>${last.lines.map(l => `<div class="last-line"><span>${esc(l.name)}</span><b>+${fmt(l.put)} ₽</b></div>`).join('')}</div>` : ''}
    ${last.billShortfall ? `<p class="warn-note">${icon('triangle-alert', { size: 14 })}<span>Не хватило ${rub(last.billShortfall)} на обязательные платежи — пополни взнос вручную или уменьши накопления.</span></p>` : ''}
    <p class="muted">Распределение от ${niceDate(new Date(last.at || last.date))}</p>` : '<p class="muted">Пока нет распределений. Внеси доход — здесь появится расшифровка, куда ушёл каждый рубль.</p>';

  return `<div class="page-head">
      <div class="page-title">
        <span class="eyebrow">Цели · платежи · правила</span>
        <h1>План</h1>
      </div>
      <div class="page-actions">
        <button class="btn" data-action="open-goal">Изменить цель</button>
        <button class="btn primary" data-action="open-payment">Платёж</button>
      </div>
    </div>
    <div class="layout">
      <main class="col">
        ${goalPanel(S)}
        <section class="panel">
          <div class="panel-head">
            <div class="panel-title"><h3>Регулярные платежи</h3></div>
            <button class="btn sm" data-action="open-payment">Добавить</button>
          </div>
          ${plan.items.length ? `<div class="plan-summary">
            <span class="pill bills">${plan.total > 0 ? `на этой неделе отложить ещё ${rub(plan.total)}` : 'взносы на эту неделю сделаны'}</span>
            <span class="pill">${plan.items.length} ${plan.items.length === 1 ? 'платёж' : plan.items.length < 5 ? 'платежа' : 'платежей'}</span>
            <span class="pill">в резерве ${rub(bags.bills)}</span>
          </div>` : ''}
          <div class="pay-list">${paymentsList}</div>
        </section>
        ${forecastHTML(S)}
      </main>
      <aside class="col side-col">
        <section class="panel">
          <div class="panel-head"><div class="panel-title"><h3>Правила распределения</h3></div></div>
          <div class="week-rule">
            <span class="eyebrow">Неделя</span>
            <b>${week.exists ? `${niceDate(week.start)} — ${niceDate(addDays(week.end, -1))}` : 'начнётся с даты дохода'}</b>
            <small>7 дней с даты поступления: зарплата во вторник — расчёт со вторника, в среду — со среды. Неистраченное переходит в следующие дни.</small>
          </div>
          <div class="field" style="margin-top:12px">
            <label>Режим распределения</label>
            <div class="segmented block" role="group" aria-label="Режим распределения">
              <button type="button" data-action="set-mode" data-mode="auto" class="${S.mode === 'auto' ? 'active' : ''}">Авто</button>
              <button type="button" data-action="set-mode" data-mode="manual" class="${S.mode === 'manual' ? 'active' : ''}">Вручную</button>
            </div>
          </div>
          <p class="muted" style="margin-top:12px">${S.mode === 'auto'
            ? 'Авто: сначала ближайшие платежи, затем цель, остаток — свободные деньги, которые делятся на 7 дней.'
            : 'Вручную: перед подтверждением дохода ты сам выбираешь суммы на накопления и платежи.'}</p>
        </section>

        <section class="panel">
          <div class="panel-head"><div class="panel-title"><h3>Последнее распределение</h3></div></div>
          ${lastHTML}
        </section>

        <section class="tip-card">
          <div><span class="eyebrow">Как это работает</span><p>Каждый платёж делится на число недель до оплаты. Например, ${plan.items[0] ? `«${esc(plan.items[0].name)}» — ${rub(Math.ceil(plan.items[0].amount / plan.items[0].weeksLeft))} в неделю` : 'кредит 24 000 ₽ на 4 недели — это 6 000 ₽ в неделю'}. Деньги остаются на счёте, но помечаются как зарезервированные.</p></div>
        </section>
      </aside>
    </div>`;
}
