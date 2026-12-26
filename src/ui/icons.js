import { techSpec } from '../model/catalog.ts';
import { ICONS } from '../catalog/icons.js';
import { ECOSYSTEMS } from '../catalog/ecosystems.js';
import { TECH, T, isCustom, tl } from '../catalog/tech.js';
import { esc } from '../shared/util.js';
/* =========================================================================
   icons
   ========================================================================= */
function legible(hex){
  const n = parseInt(hex, 16), r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255;
  const L = (0.2126*r + 0.7152*g + 0.0722*b) / 255;
  if (L >= 0.32) return '#' + hex;
  const k = L < 0.1 ? 0.82 : 0.5, mix = v => Math.round(v + (235 - v) * k);
  return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
}
const initials = s => { const w = String(s).replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter(Boolean); if (!w.length) return '?'; return (w.length > 1 ? w[0][0] + w[1][0] : w[0].slice(0, 2)).toUpperCase(); };
function iconInfo(id){
  if (!id) return null;
  if (isCustom(id)) return {mono: initials(tl(id)), color:'#9aa1ac', custom:true};
  if (!TECH[id] && !ECOSYSTEMS[id]){
    const spec = techSpec(id); if (!spec) return null;
    const ic = spec.icon && ICONS[spec.icon];
    return ic ? {path:ic[1], color:legible(ic[0])} : {mono: initials(spec.label), color:'#9aa1ac'};
  }
  if (T(id).abstract) return null;
  const slug = T(id).icon || (ECOSYSTEMS[id] && ECOSYSTEMS[id].icon);
  const ic = slug && ICONS[slug];
  if (ic) return {path:ic[1], color:legible(ic[0])};
  if (!TECH[id] && !ECOSYSTEMS[id]) return null;
  return {mono: initials(tl(id)), color:'#9aa1ac'};
}
function iconHTML(id){
  const i = iconInfo(id); if (!i) return '';
  if (i.path) return `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="${i.color}" d="${i.path}"/></svg>`;
  return `<i class="ico mono${i.custom ? ' custom' : ''}" style="--mc:${i.color}" aria-hidden="true">${esc(i.mono)}</i>`;
}
function iconSVG(id, x, y, s){
  const i = iconInfo(id); if (!i) return '';
  if (i.path) return `<g transform="translate(${x} ${y}) scale(${s/24})"><path fill="${i.color}" d="${i.path}"/></g>`;
  return `<g transform="translate(${x} ${y})"><rect width="${s}" height="${s}" rx="${s*.28}" fill="none" stroke="${i.color}" stroke-opacity=".7" ${i.custom ? 'stroke-dasharray="2 2"' : ''}/><text x="${s/2}" y="${s*0.68}" text-anchor="middle" font-size="${s*0.46}" font-family="IBM Plex Mono, monospace" font-weight="600" fill="${i.color}">${esc(i.mono)}</text></g>`;
}

export { legible, initials, iconInfo, iconHTML, iconSVG };
