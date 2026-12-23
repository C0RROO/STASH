// Визуальные эффекты: конфетти и всплывающие суммы.

let effectsEnabled = true;
let canvas = null;
let ctx = null;
let particles = [];
let rafId = 0;

export function setEffectsEnabled(value) {
  effectsEnabled = Boolean(value);
  document.documentElement.classList.toggle('no-fx', !effectsEnabled);
}

export function prefersReducedMotion() {
  return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function ensureCanvas() {
  if (canvas) return;
  canvas = document.createElement('canvas');
  canvas.className = 'fx-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  ctx = canvas.getContext('2d');
  resize();
  window.addEventListener('resize', resize);
}

function resize() {
  if (!canvas) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  canvas.style.width = `${window.innerWidth}px`;
  canvas.style.height = `${window.innerHeight}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

const PALETTE = ['#9eb8a6', '#c9ae78', '#9aa9c9', '#d18181', '#e4e6e9', '#ffffff'];

// Залп конфетти из точки (по умолчанию — центр экрана или элемент).
export function confetti({ x = window.innerWidth / 2, y = window.innerHeight / 2, count = 70, power = 1 } = {}) {
  if (!effectsEnabled || prefersReducedMotion()) return;
  ensureCanvas();
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = (3 + Math.random() * 7) * power;
    particles.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 3.5 * power,
      size: 4 + Math.random() * 6,
      color: PALETTE[Math.floor(Math.random() * PALETTE.length)],
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
      life: 1,
      decay: 0.012 + Math.random() * 0.012,
      shape: Math.random() > 0.45 ? 'rect' : 'circle',
    });
  }
  if (!rafId) rafId = requestAnimationFrame(tick);
}

function tick() {
  rafId = 0;
  if (!ctx || !canvas) return;
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  particles = particles.filter(p => p.life > 0);
  for (const p of particles) {
    p.vy += 0.16;
    p.vx *= 0.992;
    p.x += p.vx;
    p.y += p.vy;
    p.rot += p.vr;
    p.life -= p.decay;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    if (p.shape === 'rect') {
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.62);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, p.size / 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  if (particles.length) rafId = requestAnimationFrame(tick);
  else ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
}

// Всплывающая подпись рядом с элементом, например «− 650 ₽».
export function floatText(text, anchor, tone = 'expense') {
  if (!effectsEnabled || prefersReducedMotion()) return;
  const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: window.innerWidth / 2 - 50, top: window.innerHeight / 2, width: 100, height: 20 };
  const el = document.createElement('div');
  el.className = `float-text ${tone}`;
  el.textContent = text;
  el.style.left = `${r.left + r.width / 2}px`;
  el.style.top = `${r.top}px`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1200);
}
