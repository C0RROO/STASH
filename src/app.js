// Точка сборки интерфейса: каркас, навигация, вход через Google и отрисовка экранов.

import { getState, subscribe, update, adopt, bindCloud, onCloudStatus } from './state/store.js';
import { icon } from './ui/icons.js';
import { toast } from './ui/toast.js';
import { playSound, setSoundEnabled } from './ui/sound.js';
import { setEffectsEnabled, prefersReducedMotion } from './ui/effects.js';
import { renderHome, bindDeck } from './views/home.js';
import { renderHistory, shiftMonth, resetMonth, setChartMode, setHistoryFilter, bindChartTooltip } from './views/history.js';
import { renderPlan } from './views/plan.js';
import {
  openOnboarding, onboardingNext, onboardingBack, onboardingSkip, onboardingFinish, onboardingStep, closeOnboarding,
} from './views/onboarding.js';
import {
  openIncome, openExpense, openDaily, openPayment, openGoal, openSave, openSettings,
  confirmRemovePayment, payPayment, confirmDeleteTx,
} from './ui/modals.js';
import {
  gateHTML, splashHTML, setGateStage, setGateError, setGateFatal, setGateBusy, hideGate, lockApp, showSplash,
} from './views/gate.js';
import { getBackend, authErrorMessage } from './cloud/backend.js';

const VIEWS = ['home', 'history', 'plan'];

const NAV = [
  { view: 'home', label: 'Обзор', icon: 'layout-dashboard' },
  { view: 'history', label: 'История', icon: 'chart-column' },
  { view: 'plan', label: 'План', icon: 'target' },
];

const MOBILE_SIDE = '(max-width: 760px)';

let currentView = 'home';
let root = null;
let backend = null;
let account = null;
let authGeneration = 0;
let activeUid = null;   // какой uid уже загружается/загружен — защита от двойного onAuth
let freshSignIn = false; // показать приветствие только после явного входа, не при перезагрузке
const dirty = new Set(VIEWS);

function currentHashView() {
  const h = (window.location.hash || '').replace('#', '');
  return VIEWS.includes(h) ? h : 'home';
}

function navHTML() {
  const item = n => `<button type="button" class="nav-item" data-action="nav" data-view="${n.view}" aria-label="${n.label}" title="${n.label}">${icon(n.icon, { size: 20 })}</button>`;
  return `<nav class="nav" aria-label="Навигация">
    ${NAV.map(item).join('')}
    <button type="button" class="nav-item nav-profile" data-action="open-settings" aria-label="Профиль" title="Профиль">${icon('circle-user', { size: 20 })}</button>
  </nav>`;
}

function syncLabel(state) {
  if (state === 'syncing') return 'Сохраняем в облако';
  if (state === 'saved') return 'Сохранено в облаке';
  if (state === 'error') return 'Не удалось сохранить — проверь связь';
  return 'Облако';
}

function syncIcon(state) {
  if (state === 'syncing') return icon('refresh-cw', { size: 16 });
  if (state === 'error') return icon('triangle-alert', { size: 16 });
  return icon('check', { size: 16 });
}

const MENU_ICON = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/></svg>`;

function profileName() {
  return (account && (account.name || account.displayName || account.email)) || 'Аккаунт';
}

function profileLabel() {
  const raw = String(profileName()).trim();
  return raw.includes('@') ? raw.split('@')[0] : raw;
}

function profileInitials() {
  const parts = profileLabel().split(/[\s._-]+/).filter(Boolean);
  if (!parts.length) return 'ST';
  return (parts[0][0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
}

function paintProfile() {
  const ava = document.getElementById('topAva');
  const name = document.getElementById('topName');
  if (name) name.textContent = profileLabel();
  if (!ava) return;
  const photo = account && account.photoURL;
  if (photo) {
    ava.classList.add('has-photo');
    ava.innerHTML = `<img src="${photo}" alt="" referrerpolicy="no-referrer" />`;
  } else {
    ava.classList.remove('has-photo');
    ava.textContent = profileInitials();
  }
}

function topbarHTML() {
  return `<header class="topbar">
    <div class="topbar-left">
      <button type="button" class="topbar-brand" data-action="nav" data-view="home" aria-label="STASH — на главную">ST<span>A</span>SH</button>
      <button type="button" class="tool-btn sheet-btn" data-action="open-sheet" id="sheetBtn" aria-label="Дополнительно" title="Дополнительно">${MENU_ICON}</button>
    </div>
    <div class="topbar-id">
      <span class="topbar-ava" id="topAva" aria-hidden="true">ST</span>
      <span class="topbar-name" id="topName">Аккаунт</span>
    </div>
    <div class="topbar-tools">
      <button type="button" class="tool-btn sync-btn" data-action="sync-now" id="syncBtn" aria-label="Облако" title="Облако">${icon('check', { size: 16 })}</button>
      <button type="button" class="tool-btn" data-action="toggle-sound" id="topSound" aria-label="Звуки" title="Звуки вкл/выкл">${icon('volume-2', { size: 17 })}</button>
      <button type="button" class="tool-btn" data-action="toggle-theme" id="topTheme" aria-label="Сменить тему" title="Светлая / тёмная тема">${icon('sun', { size: 17 })}</button>
      <button type="button" class="tool-btn gear-btn" data-action="open-settings" aria-label="Настройки" title="Настройки">${icon('settings', { size: 17 })}</button>
    </div>
  </header>`;
}

function sheetHTML() {
  return `<div class="sheet-wrap" id="sideSheet" aria-hidden="true">
    <div class="sheet-scrim" data-action="close-sheet"></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-label="Дополнительно">
      <div class="sheet-grip" aria-hidden="true"></div>
      <div class="sheet-head">
        <b id="sheetTitle">Дополнительно</b>
        <button type="button" class="icon-btn" data-action="close-sheet" aria-label="Закрыть">${icon('x', { size: 18 })}</button>
      </div>
      <div class="sheet-body" id="sheetBody"></div>
    </div>
  </div>`;
}

function quickSheetHTML() {
  const items = [
    { action: 'open-expense', icon: 'arrow-down-left', tone: 'expense', title: 'Расход', hint: 'Покупка или трата' },
    { action: 'open-income', icon: 'wallet', tone: 'income', title: 'Доход', hint: 'Зарплата и поступления' },
    { action: 'open-payment', icon: 'repeat', tone: 'bills', title: 'Платёж', hint: 'Регулярный платёж' },
    { action: 'open-save', icon: 'piggy-bank', tone: 'savings', title: 'В накопления', hint: 'Пополнить цель' },
  ];
  return `<div class="sheet-wrap" id="quickSheet" aria-hidden="true">
    <div class="sheet-scrim" data-action="close-quick"></div>
    <div class="sheet quick-sheet" role="dialog" aria-modal="true" aria-label="Добавить операцию" tabindex="-1">
      <div class="sheet-grip" aria-hidden="true"></div>
      <div class="sheet-head">
        <b>Добавить</b>
        <button type="button" class="icon-btn" data-action="close-quick" aria-label="Закрыть">${icon('x', { size: 18 })}</button>
      </div>
      <div class="sheet-body">
        <div class="quick-actions">
          ${items.map(it => `<button type="button" class="quick-action tone-${it.tone}" data-action="${it.action}">
            <span class="quick-icon">${icon(it.icon, { size: 17 })}</span>
            <span class="quick-action-text"><b>${it.title}</b><small>${it.hint}</small></span>
          </button>`).join('')}
        </div>
      </div>
    </div>
  </div>`;
}

function mount() {
  const app = document.getElementById('app');
  if (!app) return;
  app.className = 'app-shell';
  app.innerHTML = `<div class="main">
      ${topbarHTML()}
      <section id="home" class="view" aria-label="Обзор"></section>
      <section id="history" class="view" aria-label="История"></section>
      <section id="plan" class="view" aria-label="План"></section>
    </div>
    ${navHTML()}
    ${sheetHTML()}
    ${quickSheetHTML()}
    ${splashHTML()}
    <div class="onboarding" id="onboarding" aria-hidden="true"><div class="onboard" role="dialog" aria-modal="true"></div></div>
    ${gateHTML()}`;
  root = app;
}

function applySettings(S) {
  const st = S.settings || {};
  setSoundEnabled(st.sound !== false);
  setEffectsEnabled(st.effects !== false);
  const theme = st.theme === 'light' ? 'light' : 'dark';
  if (document.documentElement.dataset.theme !== theme) document.documentElement.dataset.theme = theme;
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) themeMeta.setAttribute('content', theme === 'light' ? '#f4f4f5' : '#0b0c0e');
  const soundBtn = document.getElementById('topSound');
  if (soundBtn) {
    soundBtn.innerHTML = icon(st.sound !== false ? 'volume-2' : 'volume-x', { size: 17 });
    soundBtn.classList.toggle('muted', st.sound === false);
  }
  const themeBtn = document.getElementById('topTheme');
  if (themeBtn) {
    themeBtn.innerHTML = icon(theme === 'light' ? 'moon' : 'sun', { size: 17 });
    themeBtn.title = theme === 'light' ? 'Включить тёмную тему' : 'Включить светлую тему';
  }
}

// ── Вторая колонка на телефоне: выезжающая нижняя панель ─────────────────────

const lastHTML = {};
let movedView = null;

function isMobileSide() {
  return window.matchMedia(MOBILE_SIDE).matches;
}

function sidePanels(view) {
  const el = document.getElementById(view);
  return el ? [...el.querySelectorAll('.side-col > *')] : [];
}

// На телефоне правая колонка не тянет страницу вниз: её блоки переезжают в панель.
function syncSheet() {
  const body = document.getElementById('sheetBody');
  const btn = document.getElementById('sheetBtn');
  if (!body || !btn) return;
  const mobile = isMobileSide();

  if (movedView && (!mobile || movedView !== currentView)) {
    // Блоки второй колонки живут в панели, поэтому экран при возврате перерисуем.
    lastHTML[movedView] = null;
    movedView = null;
  }
  if (!mobile) {
    body.innerHTML = '';
    btn.hidden = true;
    closeSheet();
    return;
  }
  const panels = sidePanels(currentView);
  if (!panels.length) {
    // Экран не перерисовывался: блоки уже в панели, ничего не трогаем.
    if (movedView === currentView && body.childElementCount) {
      btn.hidden = false;
      return;
    }
    body.innerHTML = '';
    btn.hidden = true;
    closeSheet();
    return;
  }
  const keepScroll = body.scrollTop;
  body.innerHTML = '';
  panels.forEach(p => body.appendChild(p));
  body.scrollTop = keepScroll;
  btn.hidden = false;
  movedView = currentView;
}

function openSheet() {
  const wrap = document.getElementById('sideSheet');
  if (!wrap || !document.getElementById('sheetBody')?.childElementCount) return;
  closeQuick();
  wrap.classList.add('open');
  wrap.setAttribute('aria-hidden', 'false');
  document.body.classList.add('sheet-open');
  playSound('open');
  wrap.querySelector('.sheet')?.focus?.();
}

function closeSheet() {
  const wrap = document.getElementById('sideSheet');
  if (!wrap || !wrap.classList.contains('open')) return;
  wrap.classList.remove('open');
  wrap.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('sheet-open');
}

// «+» в нижней навигации открывает короткую шторку выбора действия.
function openQuick() {
  const wrap = document.getElementById('quickSheet');
  if (!wrap) return;
  if (document.getElementById('sideSheet')?.classList.contains('open')) closeSheet();
  wrap.classList.add('open');
  wrap.setAttribute('aria-hidden', 'false');
  document.body.classList.add('sheet-open');
  playSound('open');
  wrap.querySelector('.sheet')?.focus?.();
}

function closeQuick() {
  const wrap = document.getElementById('quickSheet');
  if (!wrap || !wrap.classList.contains('open')) return;
  wrap.classList.remove('open');
  wrap.setAttribute('aria-hidden', 'true');
  if (!document.getElementById('sideSheet')?.classList.contains('open')) {
    document.body.classList.remove('sheet-open');
  }
}

function renderView(view) {
  const el = document.getElementById(view);
  if (!el) return;
  let html;
  if (view === 'home') html = renderHome();
  else if (view === 'history') html = renderHistory();
  else if (view === 'plan') html = renderPlan();
  dirty.delete(view);
  // Если разметка не изменилась, не трогаем DOM — ничего не мигает и не теряет фокус.
  if (lastHTML[view] === html) {
    syncSheet();
    return;
  }
  lastHTML[view] = html;
  el.innerHTML = html;
  if (view === 'history') bindChartTooltip(el);
  syncSheet();
  if (view === 'home') {
    centerTodayStrip(el);
    bindDeck(el);
  }
}

// На телефоне карусель дней стартует с сегодняшнего дня, а не с начала недели.
function centerTodayStrip(el) {
  if (!isMobileSide()) return;
  const strip = el.querySelector('.day-deck');
  const today = strip?.querySelector('.dayc.today');
  if (!strip || !today) return;
  const sr = strip.getBoundingClientRect();
  const cr = today.getBoundingClientRect();
  const target = strip.scrollLeft + (cr.left - sr.left) - (strip.clientWidth - cr.width) / 2;
  strip.scrollLeft = Math.max(0, target);
}

function showView(view, { scroll = true, updateHash = true } = {}) {
  const next = VIEWS.includes(view) ? view : 'home';
  const changed = next !== currentView;
  currentView = next;
  if (root) {
    root.querySelectorAll('.view').forEach(v => {
      const on = v.id === currentView;
      v.classList.toggle('active', on);
      if (!on) v.classList.remove('enter');
      if (on && (changed || dirty.has(v.id))) {
        // Анимация входа — только у экрана, на который перешли, и один раз.
        if (changed) {
          v.classList.remove('enter');
          void v.offsetWidth;
          v.classList.add('enter');
        }
        renderView(v.id);
      }
    });
    root.querySelectorAll('.nav-item[data-view]').forEach(b => {
      const active = b.dataset.view === currentView;
      b.classList.toggle('active', active);
      if (active) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  }
  if (updateHash && window.location.hash !== `#${currentView}`) {
    try { history.replaceState(null, '', `#${currentView}`); } catch { window.location.hash = currentView; }
  }
  if (scroll) window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

// Обновление после изменения состояния: перерисовываем только активный экран,
// остальные помечаем «грязными» и обновим при переходе. Так нет мигания и скачков.
function refresh() {
  applySettings(getState());
  for (const v of VIEWS) {
    if (v === currentView) renderView(v);
    else dirty.add(v);
  }
}

function paintSync(state) {
  const btn = document.getElementById('syncBtn');
  if (!btn) return;
  btn.dataset.state = state;
  btn.innerHTML = syncIcon(state);
  btn.title = syncLabel(state);
  btn.setAttribute('aria-label', syncLabel(state));
}

function afterAction(fn) {
  try {
    const res = fn();
    if (res && typeof res.catch === 'function') res.catch(err => console.error(err));
  } catch (err) {
    console.error(err);
    toast('Что-то пошло не так — попробуй ещё раз', { type: 'error' });
  }
}

const actions = {
  nav: el => { playSound('click'); showView(el.dataset.view); },
  'open-quick': () => openQuick(),
  'close-quick': () => closeQuick(),
  'open-settings': () => { closeQuick(); playSound('open'); openSettings(); },
  'sign-out': () => signOut(),
  'open-income': () => { closeQuick(); playSound('open'); openIncome(); },
  'open-expense': () => { closeQuick(); playSound('open'); openExpense(); },
  'open-daily': () => { closeQuick(); playSound('open'); openDaily(); },
  'open-payment': () => { closeQuick(); playSound('open'); openPayment(); },
  'open-goal': () => { closeQuick(); playSound('open'); openGoal(); },
  'open-save': () => { closeQuick(); playSound('open'); openSave(); },
  'toggle-deck': el => {
    const acct = el.closest('.acct');
    if (!acct) return;
    const closed = acct.classList.toggle('deck-closed');
    el.setAttribute('aria-expanded', String(!closed));
    playSound('tap');
  },
  'open-sheet': () => openSheet(),
  'close-sheet': () => closeSheet(),
  'sync-now': () => {
    if (!backend || !account) return;
    // Ручная синхронизация: подтягиваем свежую копию из облака.
    backend.load(account.uid).then(data => {
      if (!data) { toast('В облаке пока пусто'); return; }
      adopt(data);
      toast('Данные обновлены из облака');
    }).catch(() => toast('Не удалось связаться с облаком', { type: 'error' }));
  },
  'google-signin': () => signIn(),
  'gate-retry': () => {
    setGateError('');
    setGateStage('login');
    signIn();
  },
  'gate-signout': () => signOut(),
  'pay-bill': el => payPayment(el.dataset.id),
  'remove-payment': el => confirmRemovePayment(el.dataset.id),
  'delete-tx': el => confirmDeleteTx(el.dataset.id),
  'month-prev': () => { playSound('tap'); shiftMonth(-1); renderView('history'); },
  'month-next': () => { playSound('tap'); shiftMonth(1); renderView('history'); },
  'month-current': () => { playSound('tap'); resetMonth(); renderView('history'); },
  'chart-mode': el => { playSound('tap'); setChartMode(el.dataset.mode); renderView('history'); },
  'history-filter': el => { playSound('tap'); setHistoryFilter(el.dataset.filter); renderView('history'); },
  'set-mode': el => {
    const mode = el.dataset.mode === 'manual' ? 'manual' : 'auto';
    update(S => { S.mode = mode; });
    playSound('tap');
    toast(mode === 'auto' ? 'Автоматический режим распределения' : 'Ручной режим: подтверждай суммы сам');
  },
  'toggle-sound': () => {
    const next = !(getState().settings.sound !== false);
    update(S => { S.settings.sound = next; });
    if (next) playSound('tap');
    toast(next ? 'Звуки включены' : 'Звуки выключены');
  },
  'toggle-theme': () => {
    const cur = getState().settings.theme === 'light' ? 'light' : 'dark';
    const next = cur === 'light' ? 'dark' : 'light';
    update(S => { S.settings.theme = next; });
    playSound('tap');
  },
  'onboard-next': () => onboardingNext(),
  'onboard-back': () => onboardingBack(),
  'onboard-skip': () => onboardingSkip(),
  'onboard-finish': () => onboardingFinish(),
};

function bindEvents() {
  document.addEventListener('click', e => {
    const target = e.target.closest ? e.target.closest('[data-action]') : null;
    if (!target) return;
    const action = actions[target.dataset.action];
    if (!action) return;
    if (target.disabled) return;
    afterAction(() => action(target, e));
  });

  window.addEventListener('hashchange', () => {
    const view = currentHashView();
    if (view !== currentView) showView(view, { updateHash: false });
  });

  // Снимаем класс enter после анимации, чтобы он не копился на экране.
  document.addEventListener('animationend', e => {
    if (e.animationName === 'view-enter' && e.target.classList) e.target.classList.remove('enter');
  });

  document.addEventListener('stash:signout', () => signOut());

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      const quick = document.getElementById('quickSheet');
      if (quick && quick.classList.contains('open')) { closeQuick(); return; }
      const sheet = document.getElementById('sideSheet');
      if (sheet && sheet.classList.contains('open')) { closeSheet(); return; }
    }
    if (e.key === 'Escape' && onboardingStep() >= 0) {
      const el = document.getElementById('onboarding');
      if (el && el.classList.contains('open') && onboardingStep() === 0) closeOnboarding();
    }
  });

  // При переходе между телефоном и десктопом правая колонка возвращается на место.
  const mq = window.matchMedia(MOBILE_SIDE);
  const onChange = () => {
    if (!mq.matches) closeSheet();
    lastHTML[currentView] = null;
    renderView(currentView);
  };
  if (mq.addEventListener) mq.addEventListener('change', onChange);
  else if (mq.addListener) mq.addListener(onChange);
}

// ── Вход и облако ────────────────────────────────────────────────────────────

async function signIn() {
  if (!backend) return;
  freshSignIn = true;
  setGateBusy(true);
  setGateError('');
  playSound('open');
  try {
    const user = await backend.signIn();
    // После редиректа пользователь придёт через watch, без него — сразу сюда.
    if (user) await onAuth(user);
    // В режиме редиректа вкладка уходит на страницу Google — снимаем «занято» через паузу.
    else setTimeout(() => setGateBusy(false), 4000);
  } catch (err) {
    freshSignIn = false;
    setGateError(authErrorMessage(err));
    setGateBusy(false);
    playSound('error');
  }
}

async function signOut() {
  closeSheet();
  try {
    await backend.signOut();
  } catch (err) {
    console.error(err);
  }
  stopSession();
  lockApp(true);
  setGateStage('login');
  setGateBusy(false);
  setGateError('');
  toast('Вы вышли из аккаунта');
}

function stopSession() {
  authGeneration += 1;
  account = null;
  activeUid = null;
  freshSignIn = false;
  bindCloud(null);
  adopt(null);
  paintSync('idle');
  paintProfile();
}

async function onAuth(user) {
  if (!user) {
    stopSession();
    lockApp(true);
    setGateStage('login');
    setGateBusy(false);
    return;
  }
  // Firebase может сообщить об одном входе дважды (watch + результат signInWithPopup).
  // Второй вызов ничего не делает, чтобы не было двойной загрузки и мигания.
  if (activeUid === user.uid) return;
  activeUid = user.uid;
  const greet = freshSignIn;
  freshSignIn = false;
  const gen = ++authGeneration;
  account = user;
  paintProfile();
  setGateBusy(false);
  setGateError('');
  setGateStage('loading');
  lockApp(true);
  paintSync('syncing');

  let data = null;
  try {
    data = await backend.load(user.uid);
  } catch (err) {
    if (gen !== authGeneration) return;
    console.error(err);
    activeUid = null;
    setGateFatal('Не удалось прочитать бюджет из облака. Проверь интернет и правило доступа к Firestore.');
    return;
  }
  if (gen !== authGeneration) return;

  adopt(data);
  bindCloud(snapshot => backend.save(user.uid, snapshot), err => {
    console.error(err);
    toast('Не удалось сохранить в облако — данные остались только на этом экране', { type: 'error' });
  });

  const S = getState();
  applySettings(S);
  refresh();
  lockApp(false);
  hideGate();
  paintSync('idle');
  if (greet) showSplash(user);

  if (!S.initialized) {
    setTimeout(() => { if (authGeneration === gen) openOnboarding(); }, 900);
  }
}

export async function startApp() {
  mount();
  bindEvents();
  currentView = currentHashView();
  applySettings(getState());
  showView(currentView, { scroll: false, updateHash: false });
  subscribe(() => refresh());
  onCloudStatus(paintSync);
  paintSync('idle');
  lockApp(true);
  setGateStage('loading');

  try {
    backend = await getBackend();
  } catch (err) {
    console.error(err);
    setGateFatal('Не удалось подключиться к Firebase. Проверь конфигурацию в src/cloud/firebase-config.js.');
    return;
  }

  try {
    if (await backend.ready()) freshSignIn = true;
  } catch (err) {
    console.error(err);
  }

  backend.watch(user => {
    onAuth(user).catch(err => {
      console.error(err);
      setGateFatal('Не удалось загрузить бюджет. Попробуй ещё раз.');
    });
  });
}