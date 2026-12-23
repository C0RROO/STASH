// Установка на рабочий экран телефона: перехват beforeinstallprompt (Android/Chrome),
// подсказка для iOS Safari (там системного окна установки нет) и регистрация service worker.

let deferredPrompt = null;
const listeners = new Set();

function emit() {
  for (const fn of listeners) {
    try { fn(); } catch (err) { console.error(err); }
  }
}

export function initPWA() {
  window.addEventListener('beforeinstallprompt', event => {
    // Своё окно установки показываем из настроек, системное мини-окно не даём.
    event.preventDefault();
    deferredPrompt = event;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    emit();
  });

  if ('serviceWorker' in navigator && /^https?:$/.test(window.location.protocol)) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(err => console.warn('SW не зарегистрирован', err));
    });
  }
}

export function isStandalone() {
  if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
  if (window.matchMedia && window.matchMedia('(display-mode: minimal-ui)').matches) return true;
  return window.navigator.standalone === true;
}

export function isIOS() {
  const ua = navigator.userAgent || '';
  const iOS = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
  return iOS;
}

export function canPromptInstall() {
  return Boolean(deferredPrompt);
}

export async function promptInstall() {
  if (!deferredPrompt) return 'unavailable';
  const event = deferredPrompt;
  deferredPrompt = null;
  try {
    event.prompt();
    const choice = await event.userChoice;
    emit();
    return choice && choice.outcome === 'accepted' ? 'accepted' : 'dismissed';
  } catch {
    emit();
    return 'unavailable';
  }
}

export function installHint() {
  if (isStandalone()) return 'Приложение уже открыто с рабочего экрана.';
  if (canPromptInstall()) return 'Нажми кнопку — браузер предложит добавить STASH на рабочий экран.';
  if (isIOS()) return 'В Safari нажми «Поделиться» (квадрат со стрелкой вверх) → «На экран „Домой“» → «Добавить».';
  return 'Открой меню браузера → «Установить приложение» или «Добавить на главный экран».';
}

export function onInstallChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
