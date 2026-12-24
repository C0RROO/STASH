// Firebase: вход через Google и хранение состояния в Firestore.
// Бюджет хранится в документе users/{uid}, а сессия входа — на устройстве (IndexedDB),
// чтобы после перезапуска сайта не входить через Google заново.

import { initializeApp } from 'firebase/app';
import {
  getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signInWithRedirect,
  getRedirectResult, signOut, setPersistence, browserLocalPersistence,
} from 'firebase/auth';
import { getFirestore, doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { firebaseConfig } from './firebase-config.js';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

// Вход запоминается на устройстве (browserLocalPersistence), поэтому после перезапуска
// браузера или PWA пользователь остаётся в своём аккаунте. Бюджет всё равно лежит в Firestore.
let persistence = null;
function withPersistence() {
  if (!persistence) persistence = setPersistence(auth, browserLocalPersistence).catch(() => {});
  return persistence;
}

function userDoc(uid) {
  return doc(db, 'users', uid);
}

export function watchAuth(callback) {
  return onAuthStateChanged(auth, callback);
}

// Возврат после редиректа (Safari и браузеры, где попап заблокирован).
// true — пользователь только что вернулся после входа через Google.
export async function consumeRedirect() {
  await withPersistence();
  try {
    const result = await getRedirectResult(auth);
    return Boolean(result && result.user);
  } catch {
    /* ошибку покажет экран входа при следующей попытке */
    return false;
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