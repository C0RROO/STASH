// Состояние приложения: нормализация, подписки и сохранение в облако (Firestore).
// В браузере ничего не хранится: в памяти только то, что относится к текущей вкладке.

import { defaultState, uid } from '../core/finance.js';
import { normalizeSchedule } from '../core/schedule.js';
import { dateStr, parseDate } from '../core/dates.js';

export function normalize(raw) {
  const base = defaultState();
  const state = {
    ...base,
    ...raw,
    goal: { ...base.goal, ...(raw.goal || {}) },
    week: { ...base.week, ...(raw.week || {}) },
    settings: { ...base.settings, ...(raw.settings || {}) },
    payments: Array.isArray(raw.payments) ? raw.payments : [],
    transactions: Array.isArray(raw.transactions) ? raw.transactions : [],
  };
  state.schedule = normalizeSchedule(raw.schedule || base.schedule);
  // Старые данные без графика жили 7-дневными окнами от даты дохода —
  // сохраняем этот ритм и подставляем день недели из последнего дохода.
  if (!raw.schedule && raw.week && typeof raw.week.start === 'string' && raw.week.start) {
    const jsDay = parseDate(raw.week.start).getDay();
    if (jsDay >= 0 && jsDay <= 6) state.schedule.weekday = jsDay === 0 ? 7 : jsDay;
  }
  state.bank = Math.round(Number(state.bank) || 0);
  state.saved = Math.max(0, Math.round(Number(state.saved) || 0));
  state.goal.target = Math.max(0, Math.round(Number(state.goal.target) || 0));
  state.goal.months = Math.max(1, Math.round(Number(state.goal.months) || 12));
  state.goal.saved = state.saved;
  // Неделя хранит только дату дохода (от неё идут 7 дней), сумму и взносы на цель:
  // остаток свободных денег не хранится, а всегда считается из банка, накоплений и резерва.
  state.week = {
    start: typeof state.week.start === 'string' && state.week.start ? state.week.start : null,
    income: Math.max(0, Math.round(Number(state.week.income) || 0)),
    saved: Math.max(0, Math.round(Number(state.week.saved) || 0)),
  };
  state.payments = state.payments.map(p => ({
    id: p.id || uid(),
    name: String(p.name || 'Платёж'),
    amount: Math.max(0, Math.round(Number(p.amount) || 0)),
    day: Math.min(31, Math.max(1, Math.round(Number(p.day) || 1))),
    month: Math.min(11, Math.max(0, Math.round(Number(p.month ?? 0)) || 0)),
    period: ['monthly', 'weekly', 'yearly'].includes(p.period) ? p.period : 'monthly',
    priority: p.priority === 'flexible' ? 'flexible' : 'required',
    active: p.active !== false,
    reserved: Math.max(0, Math.round(Number(p.reserved) || 0)),
    paidThrough: p.paidThrough || null,
    createdAt: p.createdAt || Date.now(),
  }));
  state.transactions = state.transactions
    .filter(t => t && Number.isFinite(Number(t.amount)))
    .map(t => ({
      id: t.id || uid(),
      type: t.type || 'expense',
      amount: Math.max(0, Math.round(Number(t.amount) || 0)),
      note: t.note || '',
      category: t.category || (t.bucket === 'savings' ? 'savings' : 'other'),
      date: t.date || dateStr(new Date()),
      createdAt: t.createdAt || Date.now(),
      bucket: t.bucket || 'main',
      paymentId: t.paymentId || null,
      ...(t.source ? { source: t.source } : {}),
    }));
  return state;
}

let state = defaultState();
const listeners = new Set();

// Облачный писатель подставляется из app.js после входа (uid + backend.save).
let cloud = null;
let saveTimer = 0;
let chain = Promise.resolve();
let status = 'idle';
const statusListeners = new Set();

function setStatus(next) {
  if (status === next) return;
  status = next;
  for (const fn of statusListeners) {
    try { fn(status); } catch (err) { console.error(err); }
  }
}

export function onCloudStatus(fn) {
  statusListeners.add(fn);
  return () => statusListeners.delete(fn);
}

// Подключить облако: { write(next) -> Promise, onError(err) }. write(null) — пользователь вышел.
export function bindCloud(writer, onError = null) {
  cloud = writer ? { write: writer, onError } : null;
  if (!cloud) {
    clearTimeout(saveTimer);
    saveTimer = 0;
    setStatus('idle');
  }
}

// Запись идёт очередью, чтобы быстрые изменения не обгоняли друг друга.
// Возвращает промис с результатом записи: true — облако приняло снимок.
function persist(snapshotOverride = null) {
  if (!cloud) return Promise.resolve(true);
  setStatus('syncing');
  const snapshot = snapshotOverride || JSON.parse(JSON.stringify(state));
  const writer = cloud;
  const job = chain
    .then(() => writer.write(snapshot))
    .then(() => {
      if (cloud === writer && saveTimer === 0) setStatus('saved');
      return true;
    })
    .catch(err => {
      if (cloud === writer) {
        setStatus('error');
        if (typeof writer.onError === 'function') writer.onError(err);
      }
      return false;
    });
  chain = job;
  return job;
}

export function getState() {
  return state;
}

// Сохранить текущее состояние в облако (с небольшой задержкой при серии правок).
export function save({ immediate = false } = {}) {
  if (!cloud) return Promise.resolve(true);
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (immediate) return persist();
  return new Promise(resolve => {
    saveTimer = setTimeout(() => {
      saveTimer = 0;
      persist().then(resolve);
    }, 350);
  });
}

export function update(mutator) {
  const result = mutator(state);
  save();
  emit();
  return result;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emit() {
  for (const fn of listeners) fn(state);
}

// Данные нового владельца (после входа) — из облака или пустые для первого запуска.
export function adopt(next) {
  clearTimeout(saveTimer);
  saveTimer = 0;
  state = next ? normalize(next) : defaultState();
  emit();
}

// Сброс: пустое состояние с нуля, в облако уходит сразу.
// Ждём подтверждения записи, чтобы перезагрузка не оборвала сохранение.
// Если облако недоступно — возвращаем прежние данные и сообщаем об ошибке.
export async function reset() {
  const prev = state;
  const fresh = defaultState();
  clearTimeout(saveTimer);
  saveTimer = 0;
  state = fresh;
  emit();
  const ok = await persist(JSON.parse(JSON.stringify(fresh)));
  if (!ok) {
    state = prev;
    emit();
  }
  return ok;
}

export function exportJson() {
  return JSON.stringify({ app: 'STASH', version: 4, exportedAt: new Date().toISOString(), state }, null, 2);
}

export function importJson(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'Файл не является корректным JSON' };
  }
  const data = parsed && parsed.state ? parsed.state : parsed;
  if (!data || typeof data !== 'object' || !('transactions' in data || 'bank' in data)) {
    return { ok: false, error: 'Это не резервная копия STASH' };
  }
  state = normalize({ ...data, initialized: true });
  save();
  emit();
  return { ok: true };
}
