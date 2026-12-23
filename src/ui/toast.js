// Всплывающие уведомления внизу экрана.

import { icon } from './icons.js';
import { playSound } from './sound.js';

let stack = null;

function ensureStack() {
  if (stack) return stack;
  stack = document.createElement('div');
  stack.className = 'toast-stack';
  stack.setAttribute('role', 'status');
  stack.setAttribute('aria-live', 'polite');
  document.body.appendChild(stack);
  return stack;
}

export function toast(text, { type = 'success', sound = true } = {}) {
  const host = ensureStack();
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'error' : ''}`;
  el.innerHTML = `${icon(type === 'error' ? 'circle-alert' : 'circle-check', { size: 16 })}<span></span>`;
  el.querySelector('span').textContent = text;
  host.appendChild(el);
  if (sound) playSound(type === 'error' ? 'error' : 'tap');
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 320);
  }, type === 'error' ? 3200 : 2600);
}
