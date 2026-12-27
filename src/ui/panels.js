import { isObject } from '../shared/data.ts';
import { byId } from './dom.js';
import { load, loadJson, storeJson } from './storage.js';

/* The panels at the sides of the map: their width, and whether they are open. */
const KEY = 'bootstrap-planner.layout.v1';
const DOCK = 44,
  LIMITS = { rail: [260, 600], prompt: [340, 900] };
const main = byId('main');

let panels = {
  railW: 340,
  promptW: 460,
  railOpen: true,
  promptOpen: load(KEY) !== null || innerWidth >= 1240,
  ...loadJson(KEY, isObject, {}),
};
/** The person's own panels while a presentation folds them away: those are the page's choice, never saved. */
let own = null;

function apply() {
  for (const p of ['rail', 'prompt']) {
    main.style.setProperty(`--${p}W`, (panels[p + 'Open'] ? panels[p + 'W'] : DOCK) + 'px');
    main.classList.toggle(`${p}-collapsed`, !panels[p + 'Open']);
  }
  if (!own) storeJson(KEY, panels);
}
export const isPanelOpen = (which) => panels[which + 'Open'];
export function togglePanel(which, open = !isPanelOpen(which)) {
  panels[which + 'Open'] = open;
  apply();
}
export function foldPanels(on) {
  if (on) {
    own = panels;
    panels = { ...panels, railOpen: false, promptOpen: false };
  } else if (own) {
    panels = own;
    own = null;
  }
  apply();
}

let resizing = null;
document.querySelectorAll('.gutter').forEach((g) => {
  g.addEventListener('mousedown', (ev) => {
    ev.preventDefault();
    resizing = g;
    g.classList.add('active');
    main.classList.add('resizing');
  });
  g.addEventListener('dblclick', () => togglePanel(g.dataset.gutter));
});
addEventListener('mousemove', (ev) => {
  if (!resizing) return;
  const which = resizing.dataset.gutter,
    r = main.getBoundingClientRect(),
    [min, max] = LIMITS[which];
  const w = which === 'rail' ? ev.clientX - r.left : r.right - ev.clientX;
  panels[which + 'Open'] = w >= min * 0.6;
  if (panels[which + 'Open']) panels[which + 'W'] = Math.round(Math.min(max, Math.max(min, w)));
  apply();
});
addEventListener('mouseup', () => {
  if (!resizing) return;
  resizing.classList.remove('active');
  main.classList.remove('resizing');
  resizing = null;
});
document
  .querySelectorAll('[data-dock]')
  .forEach((b) => b.addEventListener('click', () => togglePanel(b.dataset.dock, true)));
document
  .querySelectorAll('#promptPanel [data-collapse]')
  .forEach((b) => b.addEventListener('click', () => togglePanel(b.dataset.collapse)));
apply();
