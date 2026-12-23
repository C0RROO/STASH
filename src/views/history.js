// Экран «История»: месячный график доходов и расходов вместо таблицы,
// разбивка по категориям и список операций по дням.

import { getState } from '../state/store.js';
import { monthStats } from '../core/finance.js';
import { rub, fmt, pct } from '../core/money.js';
import { niceDate, parseDate } from '../core/dates.js';
import { icon } from '../ui/icons.js';
import { esc } from '../ui/html.js';
import { category } from '../ui/catalog.js';
import { txRow } from './home.js';

const MONTHS_NOM = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MONTHS_GEN_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

const ui = {
  year: new Date().getFullYear(),
  month: new Date().getMonth(),
  mode: 'days', // days | weeks
  filter: 'all',
};

function niceMax(v) {
  if (v <= 0) return 1000;
  const pow = 10 ** Math.floor(Math.log10(v));
  const candidates = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  for (const c of candidates) if (c * pow >= v) return c * pow;
  return 10 * pow;
}

function chartSVG(ms) {
  const W = 1000;
  const H = 320;
  const left = 56;
  const right = 14;
  const top = 20;
  const bottom = 36;
  const plotW = W - left - right;
  const plotH = H - top - bottom;
  const baseY = top + plotH;

  const buckets = ui.mode === 'weeks'
    ? ms.weeks.map((w, i) => ({ label: `${w.from}–${w.to}`, sub: `Неделя ${i + 1} · ${w.from}–${w.to} ${MONTHS_GEN_SHORT[ui.month]}`, income: w.income, expense: w.expense }))
    : ms.days.map((d, i) => ({ label: d.day, sub: niceDate(d.date), income: d.income, expense: d.expense }));

  const max = niceMax(Math.max(1, ...buckets.map(b => Math.max(b.income, b.expense))));
  const ticks = 4;
  const grid = Array.from({ length: ticks + 1 }, (_, i) => {
    const value = (max / ticks) * i;
    const y = baseY - (value / max) * plotH;
    const label = value >= 1000 ? `${Math.round(value / 1000)}к` : fmt(value);
    return `<line x1="${left}" y1="${y}" x2="${W - right}" y2="${y}" class="chart-grid${i === 0 ? ' base' : ''}"/>
      <text x="${left - 10}" y="${y + 4}" text-anchor="end" class="chart-axis">${label}</text>`;
  }).join('');

  const gW = plotW / buckets.length;
  const barW = Math.min(ui.mode === 'weeks' ? 28 : 13, Math.max(2.5, gW * 0.32));
  const bars = buckets.map((b, i) => {
    const cx = left + gW * i + gW / 2;
    const xIn = cx - 1.5;
    const xEx = cx + 1.5;
    const hIn = (b.income / max) * plotH;
    const hEx = (b.expense / max) * plotH;
    const showLabel = buckets.length <= 6 || i === 0 || (i + 1) % 5 === 0 || i === buckets.length - 1;
    const label = showLabel ? b.label : '';
    return `<g class="chart-col" data-chart-hit data-i="${i}"
        data-label="${b.sub}" data-income="${b.income}" data-expense="${b.expense}">
      <rect x="${left + gW * i}" y="${top}" width="${gW}" height="${plotH}" class="chart-hover" rx="6"/>
      ${hIn > 0.4 ? `<rect x="${xIn - barW / 2}" y="${baseY - hIn}" width="${barW}" height="${hIn}" rx="${Math.min(3, barW / 2)}" class="bar-income"/>` : ''}
      ${hEx > 0.4 ? `<rect x="${xEx - barW / 2}" y="${baseY - hEx}" width="${barW}" height="${hEx}" rx="${Math.min(3, barW / 2)}" class="bar-expense"/>` : ''}
      ${label !== '' ? `<text x="${cx}" y="${H - 12}" text-anchor="middle" class="chart-axis x">${label}</text>` : ''}
    </g>`;
  }).join('');

  const modeToggle = `<div class="segmented">
      <button type="button" class="${ui.mode === 'days' ? 'active' : ''}" data-action="chart-mode" data-mode="days">По дням</button>
      <button type="button" class="${ui.mode === 'weeks' ? 'active' : ''}" data-action="chart-mode" data-mode="weeks">По неделям</button>
    </div>`;

  return `<div class="chart-wrap" id="chartWrap">
    <div class="chart-top">
      <div class="chart-legend">
        <span class="legend"><i class="dot income"></i>Доходы</span>
        <span class="legend"><i class="dot expense"></i>Расходы</span>
      </div>
      ${modeToggle}
    </div>
    <div class="chart-scroll">
      <svg class="month-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="График доходов и расходов за месяц">
        ${grid}
        ${bars}
      </svg>
      <div class="chart-tip" id="chartTip" hidden></div>
    </div>
    <div class="chart-foot">
      <span>Наведи на столбец, чтобы увидеть суммы за день или неделю</span>
    </div>
  </div>`;
}

function categoryBreakdown(S, ms) {
  const sums = new Map();
  const first = ms.first;
  const last = ms.last;
  for (const t of S.transactions) {
    if (!t.date) continue;
    const d = parseDate(t.date);
    if (d < first || d > last) continue;
    let key = null;
    if (t.type === 'expense') key = t.category || 'other';
    else if (t.type === 'bill_payment') key = 'bills';
    else if (t.type === 'expense_correction') key = t.category || 'other';
    if (!key) continue;
    const sign = t.type === 'expense_correction' ? -1 : 1;
    sums.set(key, (sums.get(key) || 0) + t.amount * sign);
  }
  const rows = [...sums.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const total = rows.reduce((a, [, v]) => a + v, 0);
  if (!rows.length) return '';
  const max = rows[0][1];
  return `<div class="cat-list">${rows.slice(0, 6).map(([id, value]) => {
    const c = id === 'bills' ? { label: 'Платежи', icon: 'receipt', tone: 'bills' } : category(id);
    return `<div class="cat-row">
      <span class="tx-icon ${c.tone || 'expense'}">${icon(c.icon, { size: 15 })}</span>
      <div class="cat-main"><div class="cat-top"><b>${esc(c.label)}</b><span class="num">${rub(value)}</span></div>
      <div class="track thin"><i class="cat-${c.tone || 'expense'}" style="width:${Math.round((value / max) * 100)}%"></i></div></div>
      <span class="cat-pct">${Math.round((value / total) * 100)}%</span>
    </div>`;
  }).join('')}</div>`;
}

function filteredTransactions(S, ms, filter) {
  const first = ms.first;
  const last = ms.last;
  return S.transactions
    .filter(t => {
      if (!t.date) return false;
      const d = parseDate(t.date);
      if (d < first || d > last) return false;
      if (filter === 'income') return t.type === 'income';
      if (filter === 'expense') return t.type === 'expense' || t.type === 'expense_correction';
      if (filter === 'bill') return t.type === 'bill_payment';
      if (filter === 'savings') return t.type === 'allocation' && t.bucket === 'savings';
      return t.type !== 'expense_correction';
    })
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0));
}

function transactionsHTML(list) {
  if (!list.length) return `<div class="empty"><span>За выбранный период операций нет.<br>Добавь расход или внеси доход — они появятся здесь и на графике.</span></div>`;
  const groups = new Map();
  for (const t of list) {
    if (!groups.has(t.date)) groups.set(t.date, []);
    groups.get(t.date).push(t);
  }
  return [...groups.entries()].map(([date, items]) => {
    const d = parseDate(date);
    const dayExpense = items.filter(t => t.type === 'expense' || t.type === 'bill_payment').reduce((a, t) => a + t.amount, 0)
      - items.filter(t => t.type === 'expense_correction').reduce((a, t) => a + t.amount, 0);
    const dayIncome = items.filter(t => t.type === 'income').reduce((a, t) => a + t.amount, 0);
    return `<div class="tx-day-group">
      <div class="tx-day-head">
        <span><b>${d.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' }).replace('.', '')}</b></span>
        <span class="tx-day-total">${dayIncome ? `<b class="pos">+${fmt(dayIncome)} ₽</b>` : ''}${dayExpense ? `<b class="${dayExpense > 0 ? 'neg' : ''}">−${fmt(dayExpense)} ₽</b>` : ''}</span>
      </div>
      <div class="tx-list">${items.map(t => txRow(t, true)).join('')}</div>
    </div>`;
  }).join('');
}

export function renderHistory() {
  const S = getState();
  const ms = monthStats(S, ui.year, ui.month);
  const now = new Date();
  const isCurrent = ui.year === now.getFullYear() && ui.month === now.getMonth();
  const dateLabel = `${MONTHS_NOM[ui.month]} ${ui.year}`;
  const filtered = filteredTransactions(S, ms, ui.filter);
  const filters = [
    ['all', 'Все'], ['income', 'Доходы'], ['expense', 'Расходы'], ['bill', 'Платежи'], ['savings', 'Накопления'],
  ];
  const maxExpenseDay = Math.max(0, ...ms.days.map(d => d.expense));

  return `<div class="page-head">
      <div class="page-title">
        <span class="eyebrow">Доходы и расходы</span>
        <h1>История</h1>
      </div>
      <div class="page-actions">
        <button class="btn" data-action="open-expense">Расход</button>
        <button class="btn primary" data-action="open-income">Доход</button>
      </div>
    </div>

    <div class="history-stack">
      <section class="panel month-panel">
        <div class="month-nav">
          <button class="icon-btn" data-action="month-prev" aria-label="Предыдущий месяц">${icon('chevron-left', { size: 18 })}</button>
          <div class="month-title"><span class="eyebrow">${isCurrent ? 'Текущий месяц' : 'Выбранный месяц'}</span><h2>${dateLabel}</h2></div>
          <button class="icon-btn" data-action="month-next" aria-label="Следующий месяц" ${isCurrent ? 'disabled' : ''}>${icon('chevron-right', { size: 18 })}</button>
        </div>
        <div class="month-stats">
          <div class="stat-card income"><div><small>Доходы</small><b>${rub(ms.income)}</b></div></div>
          <div class="stat-card expense"><div><small>Расходы</small><b>${rub(ms.expense)}</b></div></div>
          <div class="stat-card savings"><div><small>Отложено</small><b>${rub(ms.saved)}</b></div></div>
          <div class="stat-card net"><div><small>Чистый поток</small><b class="${ms.net >= 0 ? 'pos' : 'neg'}">${ms.net >= 0 ? '+' : '−'}${fmt(Math.abs(ms.net))} ₽</b></div></div>
        </div>
        ${ms.income || ms.expense || ms.saved ? chartSVG(ms) : `<div class="empty chart-empty"><span>В ${MONTHS_GEN_SHORT[ui.month]} ${ui.year} ещё нет операций.<br>Внеси зарплату или расход — график появится автоматически.</span><button class="btn sm primary" data-action="open-income">Внести доход</button></div>`}
        ${ms.days.some(d => d.expense > 0) ? `<div class="month-max">Самый затратный день: ${niceDate(ms.days.find(d => d.expense === maxExpenseDay).date)} — ${rub(maxExpenseDay)}</div>` : ''}
      </section>

      <div class="history-grid">
        <section class="panel">
          <div class="panel-head">
            <div class="panel-title"><h3>Операции</h3></div>
            <span class="hint">${filtered.length} ${filtered.length === 1 ? 'запись' : filtered.length < 5 && filtered.length > 0 ? 'записи' : 'записей'}</span>
          </div>
          <div class="filter-row">
            ${filters.map(([id, label]) => `<button class="chip${ui.filter === id ? ' active' : ''}" data-action="history-filter" data-filter="${id}">${label}</button>`).join('')}
          </div>
          <div class="history-list">${transactionsHTML(filtered)}</div>
        </section>
        ${ms.expense > 0 ? `<aside class="col"><section class="panel">
          <div class="panel-head"><div class="panel-title"><h3>Куда ушли деньги</h3></div></div>
          ${categoryBreakdown(S, ms)}
        </section></aside>` : ''}
      </div>
    </div>`;
}

export function shiftMonth(delta) {
  const now = new Date();
  let month = ui.month + delta;
  let year = ui.year;
  if (month < 0) { month = 11; year -= 1; }
  if (month > 11) { month = 0; year += 1; }
  if (year > now.getFullYear() || (year === now.getFullYear() && month > now.getMonth())) return;
  ui.month = month;
  ui.year = year;
}

export function setChartMode(mode) { ui.mode = mode === 'weeks' ? 'weeks' : 'days'; }
export function setHistoryFilter(filter) { ui.filter = filter; }

// Интерактивная подсказка на графике.
export function bindChartTooltip(root) {
  const wrap = root.querySelector('#chartWrap');
  const tip = root.querySelector('#chartTip');
  if (!wrap || !tip) return;
  const show = e => {
    const hit = e.target.closest && e.target.closest('[data-chart-hit]');
    if (!hit) { tip.hidden = true; return; }
    const income = Number(hit.dataset.income) || 0;
    const expense = Number(hit.dataset.expense) || 0;
    tip.innerHTML = `<b>${esc(hit.dataset.label)}</b><span><i class="dot income"></i>Доходы <b>${rub(income)}</b></span><span><i class="dot expense"></i>Расходы <b>${rub(expense)}</b></span>`;
    tip.hidden = false;
    const host = wrap.querySelector('.chart-scroll').getBoundingClientRect();
    const x = e.clientX - host.left;
    const y = e.clientY - host.top;
    const tw = tip.offsetWidth || 190;
    const th = tip.offsetHeight || 88;
    tip.style.left = `${Math.min(Math.max(8, x - tw / 2), host.width - tw - 8)}px`;
    tip.style.top = `${Math.max(4, y - th - 14)}px`;
  };
  wrap.addEventListener('pointermove', show);
  wrap.addEventListener('pointerdown', show);
  wrap.addEventListener('pointerleave', () => { tip.hidden = true; });
}
