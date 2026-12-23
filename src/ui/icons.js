import { ICONS } from './icon-set.js';

const cache = new Map();

function pascal(name) {
  return String(name)
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

// Возвращает SVG-разметку иконки Lucide (штриховая, 24×24).
// Имя задаётся в kebab-case: icon('arrow-down-left', { size: 18 }).
export function icon(name, { size = 20, className = '', strokeWidth = 1.7 } = {}) {
  const key = pascal(name);
  const body = ICONS[key];
  if (!body) return '';
  const cacheKey = `${key}:${size}:${strokeWidth}:${className}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;
  const svg = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${className ? ` class="${className}"` : ''} aria-hidden="true" focusable="false">${body}</svg>`;
  cache.set(cacheKey, svg);
  return svg;
}
