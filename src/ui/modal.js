// Менеджер модальных окон: одна точка монтирования, стек, закрытие по Esc/фону.

import { icon } from './icons.js';

let wrap = null;
let onClose = null;
let lastFocus = null;

function ensure() {
  if (wrap) return wrap;
  wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = '<div class="modal" role="dialog" aria-modal="true" tabindex="-1"><div class="modal-head"><div><div class="eyebrow" id="modalEyebrow"></div><h2 id="modalTitle"></h2></div><button class="close" type="button" data-close aria-label="Закрыть">' + icon('x', { size: 18 }) + '</button></div><div id="modalBody"></div></div>';
  document.body.appendChild(wrap);
  wrap.addEventListener('mousedown', e => { if (e.target === wrap) close(); });
  wrap.querySelector('[data-close]').addEventListener('click', () => close());
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && wrap.classList.contains('open')) close();
  });
  return wrap;
}

// Вариант окна: '' — обычное, 'dist' — распределение дохода, 'settings' — настройки.
const VARIANTS = ['dist', 'settings'];
export function setVariant(name = '') {
  if (!wrap) return;
  const modal = wrap.querySelector('.modal');
  for (const v of VARIANTS) modal.classList.toggle(v, name === v);
}

export function open({ title, eyebrow = '', body = '', variant = '', onClose: cb = null }) {
  ensure();
  lastFocus = document.activeElement;
  onClose = cb;
  const modal = wrap.querySelector('.modal');
  setVariant(variant);
  wrap.querySelector('#modalTitle').textContent = title;
  const eb = wrap.querySelector('#modalEyebrow');
  eb.textContent = eyebrow;
  eb.style.display = eyebrow ? '' : 'none';
  wrap.querySelector('#modalBody').innerHTML = body;
  wrap.classList.add('open');
  document.body.classList.add('modal-open');
  wrap.querySelector('#modalBody').scrollTop = 0;
  modal.scrollTop = 0;
  requestAnimationFrame(() => modal.focus({ preventScroll: true }));
}

export function body() {
  return wrap ? wrap.querySelector('#modalBody') : null;
}

export function setTitle(title, eyebrow) {
  if (!wrap) return;
  wrap.querySelector('#modalTitle').textContent = title;
  if (eyebrow !== undefined) {
    const eb = wrap.querySelector('#modalEyebrow');
    eb.textContent = eyebrow;
    eb.style.display = eyebrow ? '' : 'none';
  }
}

export function close() {
  if (!wrap || !wrap.classList.contains('open')) return;
  wrap.classList.remove('open');
  document.body.classList.remove('modal-open');
  const cb = onClose;
  onClose = null;
  document.dispatchEvent(new CustomEvent('stash:modal-close'));
  if (typeof cb === 'function') cb();
  if (lastFocus && typeof lastFocus.focus === 'function') {
    try { lastFocus.focus({ preventScroll: true }); } catch { /* ignore */ }
  }
}
