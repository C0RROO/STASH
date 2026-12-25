// Стартовые экраны: загрузка, вход через Google и приветствие после входа.
// Пока пользователь не вошёл, приложение не показывает и не хранит никаких данных.

import { icon } from '../ui/icons.js';
import { prefersReducedMotion } from '../ui/effects.js';
import logoUrl from '../assets/logo.png';

const GOOGLE_G = `<svg class="g-ico" viewBox="0 0 48 48" width="18" height="18" aria-hidden="true" focusable="false">
  <path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z"/>
  <path fill="#FF3D00" d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z"/>
  <path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238A11.91 11.91 0 0 1 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z"/>
  <path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z"/>
</svg>`;

const WEEK_BARS = [0.38, 0.62, 0.48, 0.86, 0.56, 0.72, 0.44];

export function gateHTML() {
  return `<div class="gate" id="gate" data-stage="loading">
    <div class="gate-bg" aria-hidden="true">
      <i class="gate-aurora a1"></i>
      <i class="gate-aurora a2"></i>
      <i class="gate-aurora a3"></i>
      <i class="gate-grid"></i>
      <i class="gate-beam"></i>
    </div>

    <section class="gate-stage gate-loading" aria-label="Загрузка">
      <div class="gate-logo-wrap load-logo">
        <span class="gate-logo-ring" aria-hidden="true"></span>
        <img class="gate-logo" src="${logoUrl}" alt="" width="118" height="118">
      </div>
      <div class="gate-brand">ST<span>A</span>SH</div>
      <div class="gate-loader"><i></i><i></i><i></i></div>
    </section>

    <section class="gate-stage gate-login" aria-label="Вход">
      <div class="gate-shell">
        <div class="gate-hero">
          <div class="gate-logo-wrap hero-logo">
            <span class="gate-logo-ring" aria-hidden="true"></span>
            <img class="gate-logo" src="${logoUrl}" alt="" width="110" height="110">
          </div>
          <div class="gate-brand">ST<span>A</span>SH</div>
          <h1 class="gate-title">Твои деньги.<br><em>Твои правила.</em></h1>
          <p class="gate-lead">STASH отложит на платежи и цель, а остальное сделает свободными деньгами и разделит по дням — чтобы было видно, сколько можно тратить.</p>
        </div>

        <div class="gate-week" aria-hidden="true">
          <span class="gate-week-label">до следующей выплаты · свободные деньги</span>
          <span class="gate-week-bars">
            ${WEEK_BARS.map((h, i) => `<i style="--h:${h};--i:${i}"></i>`).join('')}
          </span>
        </div>

        <ul class="gate-feats">
          <li>${icon('repeat', { size: 17 })}<span><b>Подстраивается под график дохода</b><small>раз в месяц, неделю, две или нерегулярно</small></span></li>
          <li>${icon('repeat', { size: 17 })}<span><b>Делит платежи на части</b><small>откладывает с каждой выплаты до оплаты</small></span></li>
          <li>${icon('sparkles', { size: 17 })}<span><b>Делит свободные деньги по дням</b><small>их можно тратить, не задевая платежи</small></span></li>
        </ul>

        <div class="gate-cta">
          <button type="button" class="btn-google" data-action="google-signin" id="googleSignIn">
            ${GOOGLE_G}<span>Войти через Google</span>
          </button>
          <p class="gate-error" id="gateError" role="alert"></p>
          <p class="gate-note">${icon('shield-check', { size: 13 })}<span>Бюджет хранится в твоём аккаунте Google и синхронизируется между устройствами. Вход запоминается на этом устройстве.</span></p>
        </div>
      </div>
    </section>

    <section class="gate-stage gate-error" aria-label="Ошибка">
      <div class="gate-logo-wrap small"><img class="gate-logo" src="${logoUrl}" alt="" width="84" height="84"></div>
      <div class="gate-brand sm">ST<span>A</span>SH</div>
      <p class="gate-error big" id="gateFatal"></p>
      <div class="gate-actions">
        <button type="button" class="btn primary" data-action="gate-retry">Попробовать снова</button>
        <button type="button" class="btn" data-action="gate-signout">Выйти из аккаунта</button>
      </div>
    </section>
  </div>`;
}

// Приветствие после входа: имя из профиля Google, короткая пауза и плавный уход.
let splashTimer = 0;

export function showSplash(profile) {
  const el = document.getElementById('splash');
  if (!el) return;
  const first = (profile && profile.name ? String(profile.name).trim().split(/\s+/)[0] : '');
  el.querySelector('.splash-hi').textContent = first ? `Привет, ${first}!` : 'Привет!';
  el.querySelector('.splash-sub').textContent = profile && profile.email ? profile.email : 'Твой бюджет загружается';
  el.classList.remove('hide');
  el.classList.add('open');
  clearTimeout(splashTimer);
  const wait = prefersReducedMotion() ? 450 : 1500;
  splashTimer = setTimeout(() => {
    el.classList.add('hide');
    setTimeout(() => {
      el.classList.remove('open', 'hide');
    }, 480);
  }, wait);
}

export function splashHTML() {
  return `<div class="splash" id="splash" aria-live="polite">
    <div class="splash-inner">
      <div class="gate-logo-wrap"><img class="gate-logo" src="${logoUrl}" alt="" width="116" height="116"></div>
      <div class="splash-hi">Привет!</div>
      <div class="splash-sub"></div>
    </div>
  </div>`;
}

export function setGateStage(stage) {
  const el = document.getElementById('gate');
  if (el) el.dataset.stage = stage;
}

export function setGateError(message) {
  const el = document.getElementById('gateError');
  if (el) el.textContent = message || '';
  const shell = document.querySelector('.gate-shell');
  if (shell) shell.classList.toggle('has-error', Boolean(message));
}

export function setGateFatal(message) {
  const el = document.getElementById('gateFatal');
  if (el) el.textContent = message || '';
  setGateStage('fatal');
}

export function setGateBusy(busy) {
  const btn = document.getElementById('googleSignIn');
  if (!btn) return;
  btn.disabled = busy;
  btn.classList.toggle('busy', busy);
  btn.querySelector('span').textContent = busy ? 'Входим…' : 'Войти через Google';
}

export function hideGate() {
  const el = document.getElementById('gate');
  if (!el) return;
  el.classList.add('leave');
  setTimeout(() => {
    el.dataset.stage = 'done';
    el.classList.add('gone');
  }, 520);
}

// Скрыть приложение до входа (чтобы не мелькали пустые экраны).
export function lockApp(locked) {
  document.documentElement.classList.toggle('app-locked', locked);
}

