// Единая точка доступа к облаку: вход, чтение и запись бюджета.
// window.__STASH_BACKEND__ — шов для автотестов (позволяет подменить облако в памяти).

export async function getBackend() {
  if (typeof window !== 'undefined' && window.__STASH_BACKEND__) return window.__STASH_BACKEND__;

  const fb = await import('./firebase.js');
  return {
    mode: 'firebase',
    ready: () => fb.consumeRedirect(),
    watch: cb => fb.watchAuth(cb),
    signIn: () => fb.signInWithGoogle(),
    signOut: () => fb.signOutUser(),
    load: uid => fb.loadUserState(uid),
    save: (uid, state) => fb.saveUserState(uid, state),
  };
}

// Понятные тексты для типовых ошибок Firebase Auth.
export function authErrorMessage(err) {
  const code = err && err.code ? String(err.code) : '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Вход отменён. Попробуй ещё раз.';
  }
  if (location.protocol === 'file:') {
    return 'Вход через Google работает только на опубликованном сайте (http или https). Локальный файл браузер не пускает в Google — открой адрес сайта.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Этот адрес не разрешён в Firebase. Добавь его в Authentication → Settings → Authorized domains.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Вход через Google не включён в Firebase. Включи провайдер Google в Authentication → Sign-in method.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Нет связи с Firebase. Проверь интернет и попробуй снова.';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'Аккаунт уже привязан к другому способу входа. Войди тем же аккаунтом Google.';
  }
  return 'Не удалось войти. Попробуй ещё раз.';
}