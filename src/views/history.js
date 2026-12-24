// Экран «История»: месячный график доходов и расходов вместо таблицы,
// разбивка по категориям и список операций по дням.

import { getState } from '../state/store.js';
import { monthStats } from '../core/finance.js';
import { rub, fmt, pct } from '../core/money.js';
import { niceDate, parseDate, plural } from '../core/dates.js';
import { icon } from '../ui/icons.js';
import { esc } from '../ui/html.js';
import { category } from '../ui/catalog.js';

const MONTHS_NOM = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MONTHS_GEN_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

const ui = {
  year: new Date().getFullYear(),
  month: new Date().getMonth(),
  mode: 'days', // days | weeks
  filter: 'all',
  opsOpen: false,
};

function niceMax(v) {
  if (v <= 0) return 1000;
  const pow = 10 ** Math.floor(Math.log10(v));
  const candidates = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  for (const c of candidates) if (c * pow >= v) return c * pow;
  return 10 * pow;
}

function chartBuckets(ms) {
  if (ui.mode === 'weeks') {
    return ms.weeks.map((w, i) => ({
      label: w.from === w.to ? String(w.from) : `${w.from}–${w.to}`,
      sub: `Неделя ${i + 1} · ${w.from}–${w.to} ${MONTHS_GEN_SHORT[ui.month]}`,
      income: w.income || 0,
      expense: w.expense || 0,
    }));
  }
  return ms.days.map(d => ({
    label: String(d.day),
    sub: niceDate(d.date),
    income: d.income || 0,
    expense: d.expense || 0,
  }));
}

function signedAmount(v) {
  if (!v) return '0 ₽';
  return `${v > 0 ? '+' : '−'}${rub(Math.abs(v))}`;
}

function readoutHTML(b) {
  return `<span class="readout-label">${esc(b.sub)}</span>
    <span class="readout-item income"><i class="swatch income"></i>Доходы <b>${rub(b.income)}</b></span>
    <span class="readout-item expense"><i class="swatch expense"></i>Расходы <b>${rub(b.expense)}</b></span>`;
}

function compactTick(v) {
  if (v >= 1000000) {
    const n = v / 1000000;
    return `${Number.isInteger(n) ? n : n.toFixed(1).replace('.', ',')}м`;
  }
  if (v >= 1000) return `${Math.round(v / 1000)}к`;
  return fmt(v);
}

function chartHTML(ms) {
  const buckets = chartBuckets(ms);
  const max = niceMax(Math.max(1, ...buckets.map(b => Math.max(b.income, b.expense))));
  const ticks = 4;
  const now = new Date();
  const isCurrent = ui.year === now.getFullYear() && ui.month === now.getMonth();
  // По умолчанию — сегодня в текущем месяце, иначе самый активный день/неделя.
  let defaultI = 0;
  if (ui.mode === 'days' && isCurrent) {
    const idx = buckets.findIndex((b, i) => ms.days[i]?.day === now.getDate());
    if (idx >= 0) defaultI = idx;
  } else {
    defaultI = buckets.reduce((best, b, i) => (
      b.income + b.expense > buckets[best].income + buckets[best].expense ? i : best
    ), 0);
  }

  const grid = Array.from({ length: ticks + 1 }, (_, i) => (
    `<i class="${i === 0 ? 'base' : ''}" style="bottom:${(i / ticks) * 100}%"></i>`
  )).join('');
  const yLabels = Array.from({ length: ticks + 1 }, (_, i) => (
    `<span style="bottom:${(i / ticks) * 100}%">${compactTick((max / ticks) * i)}</span>`
  )).join('');

  const peakI = buckets.reduce((best, b, i) => (b.expense > buckets[best].expense ? i : best), 0);
  const hasPeak = buckets[peakI] && buckets[peakI].expense > 0;

  const cols = buckets.map((b, i) => {
    const showLabel = buckets.length <= 7 || i === 0 || i === buckets.length - 1 || i % 5 === 0;
    const hIn = pct(b.income, max);
    const hEx = pct(b.expense, max);
    const isPeak = hasPeak && i === peakI;
    return `<button type="button" class="chart-col${i === defaultI ? ' selected' : ''}${isPeak ? ' peak' : ''}"
        data-chart-hit data-i="${i}" data-label="${esc(b.sub)}" data-income="${b.income}" data-expense="${b.expense}"
        aria-label="${esc(b.sub)}: доходы ${rub(b.income)}, расходы ${rub(b.expense)}${isPeak ? ', самый затратный день' : ''}" aria-pressed="${i === defaultI}">
      <span class="chart-pair" aria-hidden="true">
        <i class="chart-bar income" style="height:${hIn}%${b.income > 0 ? ';min-height:2px' : ''}"></i>
        <i class="chart-bar expense" style="height:${hEx}%${b.expense > 0 ? ';min-height:2px' : ''}"></i>
        ${isPeak ? `<span class="chart-peak" style="bottom:calc(${hEx}% + 6px)">${rub(b.expense)}</span>` : ''}
      </span>
      <span class="chart-x" aria-hidden="true">${showLabel ? b.label : ''}</span>
    </button>`;
  }).join('');

  const modeToggle = `<div class="segmented" role="group" aria-label="Группировка графика">
      <button type="button" class="${ui.mode === 'days' ? 'active' : ''}" data-action="chart-mode" data-mode="days" aria-pressed="${ui.mode === 'days'}">По дням</button>
      <button type="button" class="${ui.mode === 'weeks' ? 'active' : ''}" data-action="chart-mode" data-mode="weeks" aria-pressed="${ui.mode === 'weeks'}">По неделям</button>
    </div>`;

  return `<div class="chart-wrap mode-${ui.mode}" id="chartWrap">
    <div class="chart-top">
      <div class="chart-legend">
        <span class="legend"><i class="swatch income"></i>Доходы</span>
        <span class="legend"><i class="swatch expense"></i>Расходы</span>
      </div>
      ${modeToggle}
    </div>
    <div class="chart-body">
      <div class="chart-y" aria-hidden="true">${yLabels}</div>
      <div class="chart-main">
        <div class="chart-plot" role="group" aria-label="График доходов и расходов">
          <div class="chart-grid-lines" aria-hidden="true">${grid}</div>
          <div class="chart-bars" style="--cols:${buckets.length}">${cols}</div>
        </div>
      </div>
    </div>
    <div class="chart-readout" id="chartReadout" aria-live="polite">${readoutHTML(buckets[defaultI])}</div>
    <div class="chart-tip" id="chartTip" hidden></div>
  </div>`;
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

function historyRow(t) {
  const isIncome = t.type === 'income';
  const isSaving = t.type === 'allocation' && t.bucket === 'savings';
  const isBill = t.type === 'bill_payment';
  const cat = isBill
    ? { icon: 'receipt', label: 'Платёж', tone: 'bills' }
    : isSaving
      ? category('savings')
      : isIncome
        ? category(t.category || 'salary')
        : category(t.category || 'other');
  const tone = isIncome ? 'income' : isSaving ? 'savings' : isBill ? 'bills' : 'expense';
  const plus = isIncome || isSaving;
  const sign = plus ? '+' : '−';
  const title = t.note || cat.label || (isIncome ? 'Доход' : 'Расход');
  const sub = cat.label && cat.label !== title ? cat.label : '';
  const canDelete = !isIncome && !isBill && !(t.category === 'savings' && t.type === 'allocation');
  const del = canDelete
    ? `<button class="icon-btn danger tx-del" data-action="delete-tx" data-id="${t.id}" aria-label="Удалить операцию" title="Удалить операцию">${icon('trash-2', { size: 15 })}</button>`
    : `<span class="tx-del-space"></span>`;
  return `<div class="tx" data-tx-id="${t.id}">
      <span class="tx-glyph ${tone}" aria-hidden="true">${icon(cat.icon, { size: 18 })}</span>
      <div class="tx-main"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>
      <span class="tx-amount${plus ? ' pos' : ''}">${sign}${rub(t.amount)}</span>
      ${del}
    </div>`;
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
        <span class="tx-day-date">${d.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' }).replace('.', '')}</span>
        <span class="tx-day-total">${dayIncome ? `<b class="pos">+${fmt(dayIncome)} ₽</b>` : ''}${dayExpense > 0 ? `<b class="neg">−${fmt(dayExpense)} ₽</b>` : ''}</span>
      </div>
      <div class="tx-list">${items.map(historyRow).join('')}</div>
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

  const hasChart = ms.income || ms.expense || ms.saved;
  return `<div class="history-stack">
      <div class="month-nav">
        <button class="icon-btn" data-action="month-prev" aria-label="Предыдущий месяц" title="Предыдущий месяц">${icon('chevron-left', { size: 20 })}</button>
        <div class="month-title">
          <span class="eyebrow">${isCurrent ? 'Текущий месяц' : 'Выбранный месяц'}</span>
          <h2>${dateLabel}</h2>
          ${isCurrent ? '' : `<button type="button" class="month-reset" data-action="month-current">Вернуться к текущему</button>`}
        </div>
        <button class="icon-btn" data-action="month-next" aria-label="Следующий месяц" title="Следующий месяц" ${isCurrent ? 'disabled' : ''}>${icon('chevron-right', { size: 20 })}</button>
      </div>

      <div class="month-stats" aria-label="Итоги месяца">
        <div class="stat-card income"><span class="stat-label">Доходы</span><b>${signedAmount(ms.income)}</b></div>
        <div class="stat-card expense"><span class="stat-label">Расходы</span><b>${ms.expense ? `−${rub(ms.expense)}` : '0 ₽'}</b></div>
        <div class="stat-card savings"><span class="stat-label">Отложено</span><b>${rub(ms.saved)}</b></div>
        <div class="stat-card net"><span class="stat-label">Чистый поток</span><b class="${ms.net > 0 ? 'pos' : ms.net < 0 ? 'neg' : ''}">${signedAmount(ms.net)}</b></div>
      </div>

      <section class="panel history-chart" aria-label="График за месяц">
        ${hasChart ? chartHTML(ms) : `<div class="empty chart-empty"><span>В ${MONTHS_GEN_SHORT[ui.month]} ${ui.year} ещё нет операций.<br>Внеси зарплату или расход — график появится автоматически.</span><button class="btn sm primary" data-action="open-income">Внести доход</button></div>`}
      </section>

      <details class="ops-details" id="historyOpsDetails"${ui.opsOpen ? ' open' : ''}>
        <summary class="section-head ops-summary">
          <h2>Операции</h2>
          <span class="ops-meta">
            <span class="history-count">${filtered.length} ${plural(filtered.length, 'запись', 'записи', 'записей')}</span>
            <span class="ops-chev" aria-hidden="true">${icon('chevron-right', { size: 16 })}</span>
          </span>
        </summary>
        <div class="ops-body">
          <div class="filter-row" role="group" aria-label="Фильтр операций">
            ${filters.map(([id, label]) => `<button class="chip${ui.filter === id ? ' active' : ''}" data-action="history-filter" data-filter="${id}" aria-pressed="${ui.filter === id}">${label}</button>`).join('')}
          </div>
          <div class="history-list">${transactionsHTML(filtered)}</div>
        </div>
      </details>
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

export function resetMonth() {
  const now = new Date();
  ui.month = now.getMonth();
  ui.year = now.getFullYear();
}

export function setChartMode(mode) { ui.mode = mode === 'weeks' ? 'weeks' : 'days'; }
export function setHistoryFilter(filter) { ui.filter = filter; }

// Интерактивная подсказка и читаемая сводка под графиком.
export function bindChartTooltip(root) {
  const ops = root.querySelector('#historyOpsDetails');
  if (ops) ops.addEventListener('toggle', () => { ui.opsOpen = ops.open; });
  const wrap = root.querySelector('#chartWrap');
  const tip = root.querySelector('#chartTip');
  const readout = root.querySelector('#chartReadout');
  if (!wrap || !tip) return;
  let lastPointer = 'mouse';

  const cols = () => [...wrap.querySelectorAll('[data-chart-hit]')];
  const dataOf = el => ({
    label: el.dataset.label || '',
    income: Number(el.dataset.income) || 0,
    expense: Number(el.dataset.expense) || 0,
  });
  const paintReadout = d => {
    if (!readout) return;
    readout.innerHTML = readoutHTML({ sub: d.label, income: d.income, expense: d.expense });
  };
  const restoreReadout = () => {
    const sel = wrap.querySelector('.chart-col.selected') || cols()[0];
    if (sel) paintReadout(dataOf(sel));
  };
  const select = col => {
    if (!col) return;
    cols().forEach(c => {
      const on = c === col;
      c.classList.toggle('selected', on);
      c.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    paintReadout(dataOf(col));
  };
  const showTip = (col, e) => {
    const d = dataOf(col);
    tip.innerHTML = `<b>${esc(d.label)}</b><span><i class="swatch income"></i>Доходы <b>${rub(d.income)}</b></span><span><i class="swatch expense"></i>Расходы <b>${rub(d.expense)}</b></span>`;
    tip.hidden = false;
    const rect = wrap.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const tw = tip.offsetWidth || 190;
    const th = tip.offsetHeight || 88;
    tip.style.left = `${Math.min(Math.max(8, x - tw / 2), Math.max(8, wrap.clientWidth - tw - 8))}px`;
    tip.style.top = `${Math.max(6, y - th - 14)}px`;
  };

  wrap.addEventListener('pointerdown', e => {
    lastPointer = e.pointerType || 'mouse';
    if (lastPointer === 'mouse') {
      const col = e.target.closest?.('[data-chart-hit]');
      if (col) showTip(col, e);
    }
  });
  wrap.addEventListener('pointermove', e => {
    if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    const col = e.target.closest?.('[data-chart-hit]');
    if (!col) { tip.hidden = true; return; }
    showTip(col, e);
    paintReadout(dataOf(col));
  });
  wrap.addEventListener('pointerleave', () => {
    tip.hidden = true;
    restoreReadout();
  });
  wrap.addEventListener('click', e => {
    const col = e.target.closest?.('[data-chart-hit]');
    if (!col) return;
    select(col);
    if (lastPointer === 'mouse') showTip(col, e);
    else tip.hidden = true;
  });
  wrap.addEventListener('focusin', e => {
    const col = e.target.closest?.('[data-chart-hit]');
    if (col) select(col);
  });
  wrap.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const col = e.target.closest?.('[data-chart-hit]');
    if (!col) return;
    const list = cols();
    const i = list.indexOf(col);
    const next = list[i + (e.key === 'ArrowRight' ? 1 : -1)];
    if (next) {
      e.preventDefault();
      next.focus();
      select(next);
    }
  });
}
