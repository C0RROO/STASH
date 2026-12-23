// Работа с датами. Все даты «дня» хранятся как YYYY-MM-DD и разбираются в полдень,
// чтобы часовой пояс и переход на летнее время не сдвигали календарный день.

export const DAY_MS = 86400000;

export function dateStr(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function parseDate(s) {
  return new Date(`${s}T12:00:00`);
}

export function startOfDay(d = new Date()) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

// Целое число дней между календарными датами (b − a).
export function diffDays(a, b) {
  const x = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const y = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((y - x) / DAY_MS);
}

// Ближайшая дата платежа, начиная с from (включительно).
export function nextDue(payment, from = new Date()) {
  const base = startOfDay(from);
  if (payment.period === 'weekly') {
    const day = ((Number(payment.day) || 1) - 1 + 7) % 7;
    const d = new Date(base);
    d.setDate(d.getDate() + ((day - d.getDay() + 7) % 7));
    return parseDate(dateStr(d));
  }
  const y = base.getFullYear();
  const m = base.getMonth();
  if (payment.period === 'yearly') {
    const month = Math.min(Math.max(0, Number(payment.month ?? 0)), 11);
    const day = Math.min(Number(payment.day) || 1, new Date(y, month + 1, 0).getDate());
    let d = parseDate(dateStr(new Date(y, month, day)));
    if (d < base) {
      const ny = y + 1;
      d = parseDate(dateStr(new Date(ny, month, Math.min(Number(payment.day) || 1, new Date(ny, month + 1, 0).getDate()))));
    }
    return d;
  }
  let d = parseDate(dateStr(new Date(y, m, Math.min(Number(payment.day) || 1, new Date(y, m + 1, 0).getDate()))));
  if (d < base) {
    d = parseDate(dateStr(new Date(y, m + 1, Math.min(Number(payment.day) || 1, new Date(y, m + 2, 0).getDate()))));
  }
  return d;
}

export function daysInMonth(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

export function niceDate(d) {
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '');
}

export function plural(n, one, few, many) {
  const a = Math.abs(Math.trunc(n)) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

export function daysWord(n) {
  return plural(n, 'день', 'дня', 'дней');
}
