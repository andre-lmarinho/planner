import { esc } from '../shared/text.ts';

/* Pieces of HTML that several panels are made of. */

export const options = (pairs, current) =>
  pairs
    .map(([v, label]) => `<option value="${esc(v)}" ${v === current ? 'selected' : ''}>${esc(label)}</option>`)
    .join('');

export const listRow = (title, items, cls = '') => (items.length ? listRowHTML(title, items.map(esc), cls) : '');
export const listRowHTML = (title, items, cls = '') =>
  `<div class="cr ${cls}"><span class="rql">${title}</span><ul>${items.map((x) => `<li>${x}</li>`).join('')}</ul></div>`;

export const collapseRail = (title) =>
  `<button class="iconbtn" data-collapse="rail" title="${title}"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M10 3L5 8l5 5"/></svg></button>`;

/** The line under a requirement or a decision that says where it stands and opens its editor. `missing` replaces an empty text that should be there. */
export function editorToggle(attr, id, { open, title, chip, chipLabel, text, missing, empty }) {
  const shown = text.trim() ? esc(text) : missing || empty;
  return `<button class="rqmeta ${open ? 'open' : ''}" ${attr}="${esc(id)}" aria-expanded="${open}" title="${title}">
    <span class="chip ${chip}">${chipLabel}</span><span class="rqacc ${text.trim() ? '' : missing ? 'bad' : 'dim'}">${shown}</span><span class="car">▾</span></button>`;
}

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
