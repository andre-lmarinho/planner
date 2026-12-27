import { ECOSYSTEMS } from '../catalog/ecosystems.js';
import { ICONS } from '../catalog/icons.js';
import { T } from '../catalog/tech.ts';
import { isCustom, nameOf } from '../form/answers.js';
import { esc } from '../shared/text.ts';

const GREY = '#9aa1ac';

/** A brand color light enough to read on the dark page. */
function legible(hex) {
  const n = parseInt(hex, 16),
    r = (n >> 16) & 255,
    g = (n >> 8) & 255,
    b = n & 255;
  const L = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  if (L >= 0.32) return '#' + hex;
  const k = L < 0.1 ? 0.82 : 0.5,
    mix = (v) => Math.round(v + (235 - v) * k);
  return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
}
function initials(name) {
  const w = name
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!w.length) return '?';
  return (w.length > 1 ? w[0][0] + w[1][0] : w[0].slice(0, 2)).toUpperCase();
}
/** The icon of an answer: a technology or a language of the catalog, or a solution the user named. Null for what is neither. */
function iconOf(answer) {
  if (isCustom(answer)) return { mono: initials(nameOf(answer)), custom: true };
  const entry = ECOSYSTEMS[answer] || T(answer),
    icon = ICONS[entry.icon];
  return icon ? { path: icon[1], color: legible(icon[0]) } : entry.label ? { mono: initials(entry.label) } : null;
}
const monoHTML = (text, custom) => `<i class="ico mono${custom ? ' custom' : ''}" aria-hidden="true">${esc(text)}</i>`;

export function iconHTML(answer) {
  const i = iconOf(answer);
  return !i
    ? ''
    : i.path
      ? `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="${i.color}" d="${i.path}"/></svg>`
      : monoHTML(i.mono, i.custom);
}
/** The mark of what is not in the catalog, before it has a name. */
export const otherIcon = () => monoHTML('+', true);
export const ecoIcon = (eco) => (eco === 'other' ? otherIcon() : iconHTML(eco));

export function iconSVG(answer, x, y, s) {
  const i = iconOf(answer);
  if (!i) return '';
  if (i.path) return `<g transform="translate(${x} ${y}) scale(${s / 24})"><path fill="${i.color}" d="${i.path}"/></g>`;
  return `<g transform="translate(${x} ${y})"><rect width="${s}" height="${s}" rx="${s * 0.28}" fill="none" stroke="${GREY}" stroke-opacity=".7" ${i.custom ? 'stroke-dasharray="2 2"' : ''}/><text x="${s / 2}" y="${s * 0.68}" text-anchor="middle" font-size="${s * 0.46}" font-family="IBM Plex Mono, monospace" font-weight="600" fill="${GREY}">${esc(i.mono)}</text></g>`;
}
