// Firebase: вход через Google и хранение состояния в Firestore.
// В браузере данные приложения не сохраняются — источник правды это документ users/{uid}.

import { initializeApp } from 'firebase/app';
import {
  getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signInWithRedirect,
  getRedirectResult, signOut, setPersistence, browserSessionPersistence,
} from 'firebase/auth';
import { getFirestore, doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { firebaseConfig } from './firebase-config.js';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

// Сессию входа держим только до закрытия вкладки: после него в браузере не остаётся ничего,
// а бюджет всё равно лежит в Firestore и подтянется при следующем входе.
let persistence = null;
function withPersistence() {
  if (!persistence) persistence = setPersistence(auth, browserSessionPersistence).catch(() => {});
  return persistence;
}

function userDoc(uid) {
  return doc(db, 'users', uid);
}

export function watchAuth(callback) {
  return onAuthStateChanged(auth, callback);
}

// Возврат после редиректа (Safari и браузеры, где попап заблокирован).
export async function consumeRedirect() {
  await withPersistence();
  try {
    await getRedirectResult(auth);
  } catch {
    /* ошибку покажет экран входа при следующей попытке */
  }
}

export async function signInWithGoogle() {
  await withPersistence();
  try {
    const cred = await signInWithPopup(auth, provider);
    return cred.user;
  } catch (err) {
    const code = err && err.code;
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw err;
  }
}

export async function signOutUser() {
  await signOut(auth);
}

export async function loadUserState(uid) {
  const snap = await getDoc(userDoc(uid));
  if (!snap.exists()) return null;
  const data = snap.data() || {};
  if (typeof data.json === 'string') {
    try {
      return JSON.parse(data.json);
    } catch {
      return null;
    }
  }
  return data.state || null;
}

export async function saveUserState(uid, state) {
  await setDoc(userDoc(uid), {
    json: JSON.stringify(state),
    version: 3,
    updatedAt: serverTimestamp(),
  }, { merge: true });
}