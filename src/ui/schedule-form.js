// Редактор графика дохода: используется на онбординге и в настройках.
// Возвращает разметку и монтирует обработчики, чтобы оба места выглядели
// и работали одинаково, но не дублировали логику.

import {
  SCHEDULE_TYPES, WEEKDAYS, normalizeSchedule, validateSchedule,
  scheduleSummary, schedulePreview, weekdayLabel,
} from '../core/schedule.js';
import { icon } from './icons.js';
import { esc } from './html.js';
import { playSound } from './sound.js';

const TYPE_ICONS = {
  monthly: 'layers',
  semimonthly: 'arrow-left-right',
  weekly: 'refresh-cw',
  biweekly: 'repeat',
  interval: 'sliders-horizontal',
  irregular: 'sparkles',
};

const INTERVAL_PRESETS = [7, 10, 14, 30];

function numberField(label, key, value, { min, max, suffix, hint = '' } = {}) {
  return `<div class="field sch-field">
    <label>${esc(label)}</label>
    <div class="sch-num">
      <input type="number" inputmode="numeric" min="${min}" max="${max}" step="1" value="${esc(value)}" data-sch="${key}">
      <span>${esc(suffix)}</span>
    </div>
    ${hint ? `<small class="sch-hint">${esc(hint)}</small>` : ''}
  </div>`;
}

function weekdaySelect(key, value, label) {
  return `<div class="field sch-field">
    <label>${esc(label)}</label>
    <select data-sch="${key}">
      ${WEEKDAYS.map(d => `<option value="${d.value}"${Number(value) === d.value ? ' selected' : ''}>${esc(d.label)}</option>`).join('')}
    </select>
  </div>`;
}

function fieldsHTML(schedule) {
  const s = schedule;
  if (s.type === 'monthly') {
    return numberField('День выплаты в месяце', 'day', s.day, {
      min: 1, max: 31, suffix: 'число',
      hint: 'Если в месяце меньше дней, выплата переносится на последний день.',
    });
  }
  if (s.type === 'semimonthly') {
    return `<div class="form-grid sch-two">
      ${numberField('Первая выплата', 'days0', s.days?.[0], { min: 1, max: 31, suffix: 'число' })}
      ${numberField('Вторая выплата', 'days1', s.days?.[1], { min: 1, max: 31, suffix: 'число' })}
    </div>`;
  }
  if (s.type === 'weekly' || s.type === 'biweekly') {
    const range = s.range;
    const dayPart = range
      ? `<div class="form-grid sch-two">
          ${weekdaySelect('rangeStart', range.start, 'Окно с')}
          ${weekdaySelect('rangeEnd', range.end, 'Окно по')}
        </div>`
      : weekdaySelect('weekday', s.weekday, 'День недели выплаты');
    return `${dayPart}
      <label class="sch-check">
        <input type="checkbox" data-sch="rangeOn"${range ? ' checked' : ''}>
        <span class="sch-check-box" aria-hidden="true">${icon('check', { size: 11, strokeWidth: 2.6 })}</span>
        <span><b>Доход приходит в окно дней</b><small>Например, вт–чт: точный день плавает</small></span>
      </label>`;
  }
  const intervalValue = s.intervalDays ?? 14;
  const label = s.type === 'interval'
    ? 'Раз в сколько дней приходит доход'
    : 'Обычно до следующего дохода';
  return `${numberField(label, 'intervalDays', intervalValue, {
      min: 1, max: 60, suffix: 'дней',
      hint: s.type === 'irregular'
        ? 'Цикл каждый раз начинается заново с фактической даты поступления.'
        : 'Отсчёт идёт от фактической даты поступления.',
    })}
    <div class="sch-presets" role="group" aria-label="Быстрый выбор интервала">
      ${INTERVAL_PRESETS.map(v => `<button type="button" class="chip${Number(intervalValue) === v ? ' active' : ''}" data-sch-preset="${v}">${v} дн.</button>`).join('')}
    </div>`;
}

function previewHTML(schedule) {
  const s = normalizeSchedule(schedule);
  return `<span class="sch-preview-ico" aria-hidden="true">${icon('repeat', { size: 15 })}</span>
    <div><b>${esc(scheduleSummary(s))}</b><small>${esc(schedulePreview(s))}</small></div>`;
}

export function scheduleEditorHTML(schedule) {
  const s = normalizeSchedule(schedule);
  return `<div class="sch-editor">
    <div class="sch-types" role="radiogroup" aria-label="Как приходит доход">
      ${SCHEDULE_TYPES.map(t => {
        const active = t.id === s.type;
        return `<button type="button" class="sch-type${active ? ' active' : ''}" role="radio" aria-checked="${active}" data-sch-type="${t.id}">
          <span class="sch-type-ico" aria-hidden="true">${icon(TYPE_ICONS[t.id] || 'repeat', { size: 15 })}</span>
          <span class="sch-type-text"><b>${esc(t.label)}</b><small>${esc(t.hint)}</small></span>
        </button>`;
      }).join('')}
    </div>
    <div class="sch-fields">${fieldsHTML(s)}</div>
    <div class="sch-preview" data-sch-preview>${previewHTML(s)}</div>
  </div>`;
}

function rawNumber(root, key) {
  const el = root.querySelector(`[data-sch="${key}"]`);
  if (!el) return NaN;
  const value = el.value.trim();
  return value === '' ? NaN : Number(value);
}

function readRaw(root, schedule) {
  const s = {
    ...schedule,
    days: Array.isArray(schedule.days) ? [...schedule.days] : [5, 20],
    range: schedule.range ? { ...schedule.range } : null,
  };
  const q = key => root.querySelector(`[data-sch="${key}"]`);
  if (s.type === 'monthly') {
    s.day = rawNumber(root, 'day');
  } else if (s.type === 'semimonthly') {
    s.days = [rawNumber(root, 'days0'), rawNumber(root, 'days1')];
  } else if (s.type === 'weekly' || s.type === 'biweekly') {
    const rangeOn = q('rangeOn');
    const weekdayEl = q('weekday');
    if (rangeOn && rangeOn.checked) {
      s.range = {
        start: rawNumber(root, 'rangeStart'),
        end: rawNumber(root, 'rangeEnd'),
      };
      if (Number.isFinite(s.range.start)) s.weekday = s.range.start;
    } else {
      s.range = null;
      if (weekdayEl) s.weekday = rawNumber(root, 'weekday');
      else if (Number.isFinite(schedule.range?.start)) s.weekday = schedule.range.start;
    }
  } else {
    s.intervalDays = rawNumber(root, 'intervalDays');
  }
  return s;
}

export function mountScheduleEditor(container, initial, { onChange } = {}) {
  const schedule = normalizeSchedule(initial);
  let raw = { ...schedule, days: [...schedule.days], range: schedule.range ? { ...schedule.range } : null };

  function emit() {
    if (typeof onChange === 'function') onChange(get());
  }

  function render() {
    container.innerHTML = scheduleEditorHTML(raw);
  }

  function updatePreview() {
    const preview = container.querySelector('[data-sch-preview]');
    if (preview) preview.innerHTML = previewHTML(raw);
  }

  function get() {
    return {
      ...raw,
      days: Array.isArray(raw.days) ? [...raw.days] : raw.days,
      range: raw.range ? { ...raw.range } : null,
    };
  }

  container.addEventListener('click', event => {
    const preset = event.target.closest?.('[data-sch-preset]');
    if (preset && container.contains(preset)) {
      raw = readRaw(container, raw);
      raw.intervalDays = Number(preset.dataset.schPreset);
      render();
      emit();
      playSound('tap');
      return;
    }
    const btn = event.target.closest?.('[data-sch-type]');
    if (btn && container.contains(btn)) {
      const nextType = btn.dataset.schType;
      if (nextType === raw.type) return;
      raw = readRaw(container, raw);
      raw.type = nextType;
      render();
      emit();
      playSound('tap');
    }
  });

  container.addEventListener('change', event => {
    const target = event.target;
    if (!target || !target.matches?.('[data-sch]')) return;
    raw = readRaw(container, raw);
    if (target.dataset.sch === 'rangeOn') {
      if (target.checked) {
        const start = Number.isInteger(raw.weekday) && raw.weekday >= 1 && raw.weekday <= 7 ? raw.weekday : 2;
        raw.range = { start, end: Math.min(7, start + 2) };
      } else {
        raw.range = null;
      }
      render();
    } else {
      updatePreview();
      // активность пресетов интервала
      if (raw.type === 'interval' || raw.type === 'irregular') {
        const val = Number(raw.intervalDays);
        container.querySelectorAll('[data-sch-preset]').forEach(btn => {
          btn.classList.toggle('active', Number(btn.dataset.schPreset) === val);
        });
      }
    }
    emit();
  });

  container.addEventListener('input', event => {
    const target = event.target;
    if (!target || !target.matches?.('[data-sch]') || target.dataset.sch === 'rangeOn') return;
    raw = readRaw(container, raw);
    updatePreview();
    if (raw.type === 'interval' || raw.type === 'irregular') {
      const val = Number(raw.intervalDays);
      container.querySelectorAll('[data-sch-preset]').forEach(btn => {
        btn.classList.toggle('active', Number(btn.dataset.schPreset) === val);
      });
    }
    emit();
  });

  render();

  return {
    get,
    validate: () => validateSchedule(raw),
    set(next) {
      raw = normalizeSchedule(next);
      render();
    },
    focus() {
      const first = container.querySelector('[data-sch-type].active, [data-sch]');
      first?.focus?.({ preventScroll: true });
    },
  };
}
