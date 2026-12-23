// Синтезированные звуки интерфейса на Web Audio API — без внешних файлов.
// Контекст создаётся лениво после первого действия пользователя (требование браузеров).

let ctx = null;
let enabled = true;

function audio() {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!ctx) {
    try { ctx = new Ctor(); } catch { return null; }
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

export function setSoundEnabled(value) {
  enabled = Boolean(value);
}

function tone(freq, start, duration, { type = 'sine', gain = 0.05, slideTo = null } = {}) {
  const ac = audio();
  if (!ac) return;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  const t0 = ac.currentTime + start;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + duration);
  amp.gain.setValueAtTime(0.0001, t0);
  amp.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(amp).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.03);
}

// Готовые звуковые сценарии. Тихие и короткие, чтобы не раздражать при частом использовании.
const sounds = {
  click: () => tone(660, 0, 0.05, { type: 'triangle', gain: 0.035 }),
  tap: () => tone(420, 0, 0.06, { type: 'sine', gain: 0.04 }),
  open: () => { tone(520, 0, 0.08, { gain: 0.03 }); tone(780, 0.05, 0.1, { gain: 0.03 }); },
  close: () => { tone(560, 0, 0.07, { gain: 0.025, slideTo: 380 }); },
  success: () => {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.075, 0.32, { type: 'triangle', gain: 0.055 }));
    tone(261.63, 0.15, 0.5, { gain: 0.035 });
  },
  income: () => {
    [784, 988, 1319].forEach((f, i) => tone(f, i * 0.06, 0.28, { type: 'sine', gain: 0.05 }));
  },
  expense: () => {
    tone(440, 0, 0.11, { type: 'triangle', gain: 0.05, slideTo: 300 });
    tone(220, 0.03, 0.14, { gain: 0.03 });
  },
  save: () => {
    tone(880, 0, 0.1, { gain: 0.04 });
    tone(1174.66, 0.08, 0.22, { gain: 0.04 });
  },
  pay: () => {
    tone(1318.5, 0, 0.12, { gain: 0.045 });
    tone(1760, 0.07, 0.24, { type: 'triangle', gain: 0.035 });
  },
  error: () => {
    tone(196, 0, 0.16, { type: 'square', gain: 0.025 });
    tone(174.6, 0.1, 0.2, { type: 'square', gain: 0.025 });
  },
  levelup: () => {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(f, i * 0.08, 0.4, { type: 'triangle', gain: 0.05 }));
  },
};

export function playSound(name) {
  if (!enabled) return;
  const fn = sounds[name];
  if (!fn) return;
  try { fn(); } catch { /* звук не критичен для работы */ }
}
