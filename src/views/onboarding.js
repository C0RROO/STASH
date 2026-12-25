// Первый запуск после входа: три коротких шага (баланс → график дохода → цель).

import { getState, update } from '../state/store.js';
import { normalizeSchedule, paychecksPerMonth } from '../core/schedule.js';
import { rub } from '../core/money.js';
import { icon } from '../ui/icons.js';
import { esc } from '../ui/html.js';
import { playSound } from '../ui/sound.js';
import { confetti, prefersReducedMotion } from '../ui/effects.js';
import { mountScheduleEditor } from '../ui/schedule-form.js';

const TOTAL = 3;

let step = 1;
let open = false;
let draft = null;
let scheduleEditor = null;

function root() {
  return document.getElementById('onboarding');
}

function copySchedule(schedule) {
  const s = normalizeSchedule(schedule);
  return { ...s, days: [...s.days], range: s.range ? { ...s.range } : null };
}

function readStep1() {
  const bal = document.getElementById('obBalance');
  if (!bal) return false;
  const value = bal.value.trim();
  if (value === '' || !Number.isFinite(Number(value)) || Number(value) < 0) {
    bal.classList.add('invalid');
    bal.focus();
    return false;
  }
  draft.bank = Math.round(Number(value));
  return true;
}

function readStep2() {
  const err = document.getElementById('obScheduleError');
  if (!scheduleEditor) return false;
  const res = scheduleEditor.validate();
  if (!res.ok) {
    if (err) {
      err.textContent = res.error;
      err.style.display = 'block';
    }
    scheduleEditor.focus();
    playSound('error');
    return false;
  }
  if (err) {
    err.textContent = '';
    err.style.display = '';
  }
  draft.schedule = normalizeSchedule(scheduleEditor.get());
  return true;
}

function readStep3() {
  const name = document.getElementById('obGoalName');
  const target = document.getElementById('obGoalTarget');
  const months = document.getElementById('obGoalMonths');
  if (!name || !target || !months) return false;
  if (!name.value.trim()) { name.classList.add('invalid'); name.focus(); return false; }
  if (!(Number(target.value) > 0)) { target.classList.add('invalid'); target.focus(); return false; }
  if (!(Number(months.value) >= 1)) { months.classList.add('invalid'); months.focus(); return false; }
  draft.goal = {
    name: name.value.trim(),
    target: Math.round(Number(target.value)),
    months: Math.round(Number(months.value)),
  };
  return true;
}

export function onboardingStep() {
  return open ? step : -1;
}

export function openOnboarding() {
  const S = getState();
  draft = {
    bank: S.bank || 0,
    goal: { ...S.goal },
    schedule: copySchedule(S.schedule),
  };
  step = 1;
  open = true;
  scheduleEditor = null;
  const el = root();
  if (!el) return;
  el.classList.add('open');
  el.setAttribute('aria-hidden', 'false');
  renderStep();
}

export function closeOnboarding() {
  open = false;
  scheduleEditor = null;
  const el = root();
  if (el) {
    el.classList.remove('open');
    el.setAttribute('aria-hidden', 'true');
  }
}

function dotsHTML() {
  return `<div class="ob-dots" aria-hidden="true">${Array.from({ length: TOTAL }, (_, i) => i + 1)
    .map(i => `<i class="${i === step ? 'on' : i < step ? 'done' : ''}"></i>`).join('')}</div>`;
}

function renderStep() {
  const el = root();
  if (!el) return;
  const wrap = el.querySelector('.onboard');
  if (!wrap) return;
  scheduleEditor = null;

  if (step === 1) {
    wrap.innerHTML = `${dotsHTML()}
      <div class="ob-badge">${icon('landmark', { size: 22 })}</div>
      <h2 class="ob-title">Сколько денег сейчас на счёте?</h2>
      <p class="onboard-lead small">Это стартовая точка, а не доход. Дальше настроим, как приходят деньги, — и STASH разложит каждое поступление на платежи, цель и жизнь.</p>
      <div class="field ob-field">
        <label for="obBalance">Текущий баланс, ₽</label>
        <div class="input-money"><input id="obBalance" type="number" inputmode="numeric" min="0" placeholder="15 000" value="${draft.bank || ''}"><span>₽</span></div>
      </div>
      <div class="ob-actions">
        <button class="btn" data-action="onboard-skip">Пропустить</button>
        <button class="btn primary" data-action="onboard-next">Далее ${icon('arrow-right', { size: 15 })}</button>
      </div>`;
    return;
  }

  if (step === 2) {
    wrap.innerHTML = `${dotsHTML()}
      <button class="ob-back" data-action="onboard-back" aria-label="Назад">${icon('arrow-left', { size: 16 })}</button>
      <div class="ob-badge income">${icon('repeat', { size: 22 })}</div>
      <h2 class="ob-title">Как приходит доход?</h2>
      <p class="onboard-lead small">Выбери свой ритм. STASH подстроит длину цикла, дневной лимит и взносы на платежи под него — без предположений о том, как именно у тебя платят.</p>
      <div class="ob-schedule" id="obSchedule"></div>
      <p class="field-error ob-error" id="obScheduleError"></p>
      <div class="ob-actions">
        <button class="btn" data-action="onboard-skip">Пропустить</button>
        <button class="btn primary" data-action="onboard-next">Далее ${icon('arrow-right', { size: 15 })}</button>
      </div>`;
    const host = document.getElementById('obSchedule');
    if (host) {
      scheduleEditor = mountScheduleEditor(host, draft.schedule, {
        onChange: () => {
          const err = document.getElementById('obScheduleError');
          if (err) { err.textContent = ''; err.style.display = ''; }
        },
      });
    }
    return;
  }

  const S = getState();
  const previewNeed = () => {
    const target = Math.max(0, Math.round(Number(document.getElementById('obGoalTarget')?.value) || 0));
    const months = Math.max(1, Math.round(Number(document.getElementById('obGoalMonths')?.value) || 1));
    const left = Math.max(0, target - Math.max(0, S.saved || 0));
    const per = Math.ceil(left / Math.max(0.0001, months * paychecksPerMonth(draft.schedule)));
    const hint = document.getElementById('obGoalHint');
    if (hint) hint.innerHTML = left > 0
      ? `≈ <b>${rub(per)}</b> с каждой выплаты при выбранном графике`
      : 'Цель уже покрыта накоплениями';
  };

  wrap.innerHTML = `${dotsHTML()}
    <button class="ob-back" data-action="onboard-back" aria-label="Назад">${icon('arrow-left', { size: 16 })}</button>
    <div class="ob-badge savings">${icon('target', { size: 22 })}</div>
    <h2 class="ob-title">Поставь цель накоплений</h2>
    <p class="onboard-lead small">STASH будет откладывать часть каждой выплаты. Цель и срок можно изменить в любой момент.</p>
    <div class="field ob-field">
      <label for="obGoalName">Название цели</label>
      <input id="obGoalName" type="text" maxlength="40" value="${esc(draft.goal.name || 'Моя главная цель')}">
    </div>
    <div class="form-grid">
      <div class="field ob-field"><label for="obGoalTarget">Сумма, ₽</label><input id="obGoalTarget" type="number" inputmode="numeric" min="1" value="${draft.goal.target || 500000}"></div>
      <div class="field ob-field"><label for="obGoalMonths">Срок, месяцев</label><input id="obGoalMonths" type="number" inputmode="numeric" min="1" max="600" value="${draft.goal.months || 12}"></div>
    </div>
    <div class="ob-goal-hint" id="obGoalHint"></div>
    <button class="btn primary lg block" data-action="onboard-finish">${icon('rocket', { size: 17 })} Готово — открыть STASH</button>
    <p class="onboard-note">${icon('shield-check', { size: 13 })} Всё можно изменить позже в настройках и разделе «План»</p>`;
  const targetEl = document.getElementById('obGoalTarget');
  const monthsEl = document.getElementById('obGoalMonths');
  targetEl?.addEventListener('input', previewNeed);
  monthsEl?.addEventListener('input', previewNeed);
  previewNeed();
}

export function onboardingNext() {
  if (step === 1 && !readStep1()) return;
  if (step === 2 && !readStep2()) return;
  if (step === 3) { onboardingFinish(); return; }
  playSound('tap');
  step = Math.min(TOTAL, step + 1);
  renderStep();
}

export function onboardingBack() {
  if (step === 2) readStep2();
  if (step === 3) readStep3();
  playSound('tap');
  step = Math.max(1, step - 1);
  renderStep();
}

function commit() {
  update(S => {
    S.initialized = true;
    S.bank = draft.bank || 0;
    S.schedule = normalizeSchedule(draft.schedule || S.schedule);
    S.goal = { ...S.goal, ...draft.goal };
  });
}

export function onboardingSkip() {
  // Пропуск шагов с сохранением уже введённого.
  if (step === 1) draft.bank = draft.bank || 0;
  if (step === 2) {
    const res = scheduleEditor ? scheduleEditor.validate() : { ok: false };
    if (res.ok) draft.schedule = normalizeSchedule(scheduleEditor.get());
  }
  commit();
  closeOnboarding();
  playSound('open');
}

export function onboardingFinish() {
  if (!readStep3()) return;
  commit();
  closeOnboarding();
  playSound('success');
  if (!prefersReducedMotion()) setTimeout(() => confetti({ count: 110 }), 120);
}
