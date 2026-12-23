export function toNumber(value) {
  const n = Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

export function fmt(n) {
  return Math.round(Number(n) || 0).toLocaleString('ru-RU');
}

export function rub(n) {
  return `${fmt(n)} ₽`;
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

export function pct(part, total) {
  if (!total) return 0;
  return clamp((part / total) * 100, 0, 100);
}

// Раскладывает сумму по весам целыми рублями так, чтобы сумма частей точно совпала с целым.
export function splitByWeights(total, weights) {
  const amount = Math.max(0, Math.round(total));
  const sumWeights = weights.reduce((s, w) => s + Math.max(0, w), 0);
  if (sumWeights <= 0 || amount === 0) return weights.map(() => 0);
  const exact = weights.map(w => (amount * Math.max(0, w)) / sumWeights);
  const parts = exact.map(Math.floor);
  let rest = amount - parts.reduce((s, p) => s + p, 0);
  const order = exact
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; rest > 0 && order.length; k = (k + 1) % order.length, rest -= 1) {
    parts[order[k].i] += 1;
  }
  return parts;
}
