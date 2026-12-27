import { FLOW_META } from '../../form/flows.js';
import { STRATEGIES } from '../../form/strategies.js';
import { isRequirementRef, nodesOfRef } from '../../model/document.ts';
import { byId, hideTip, leftFor, moveTip, onShortcut, showTip } from '../dom.js';
import { plural } from '../html.js';
import { state } from '../state.js';
import { frame, resetView } from './camera.js';
import { drawFlow, flowLegend, FLOW_TARGETS, lightFlow, showFlow, shownFlow } from './flow-map.js';
import { drawForm, FORM_TARGETS, formLegend, lightForm, showForm } from './form-map.js';
import { aroundPiece, drawSystem, lightSystem, showSystem, SYSTEM_TARGETS, systemLegend } from './system-map.js';

/* The map: one lens at a time over the open work. */
const svg = byId('cv'),
  lensBar = byId('lens'),
  flowBar = byId('flowbar'),
  hud = byId('hud'),
  leftOut = byId('exclusions');

function planLegend() {
  const { order, units } = state.plan,
    stages = Math.max(...order.prs.map((p) => p.level)) + 1;
  return `<span>${STRATEGIES[state.config.strategy].label}</span><span style="color:var(--text)">${plural(order.prs.length, 'PR')}</span><span>${units.length} units</span><span>${stages} stage(s)</span><span style="color:var(--ok)">→ 1 prompt</span>`;
}
/** Per lens: its key, what draws it (returning the bounds of what it drew), what lights a set of ids (saying whether it shows any), and its legend. */
const LENSES = {
  system: { key: 's', draw: drawSystem, light: lightSystem, legend: systemLegend },
  arch: { key: 'a', draw: () => drawForm('arch'), light: lightForm, legend: formLegend },
  flow: {
    key: 'f',
    draw: () => {
      drawForm(null);
      return drawFlow();
    },
    light: lightFlow,
    legend: flowLegend,
    top: 100,
  },
  plan: { key: 'p', draw: () => drawForm('plan'), light: lightForm, legend: planLegend },
};
const EMPTY = { minX: -300, maxX: 300, minY: -100, maxY: 100 };
/** A document has only the system lens; the plan lens needs PRs to show. */
const available = (lens) =>
  lens === 'system' || (state.source === 'form' && (lens !== 'plan' || state.plan.order.prs.length > 0));
const shownLens = () => (available(state.ui.lens) ? state.ui.lens : state.source === 'form' ? 'arch' : 'system');

let handlers = { about() {}, pick() {}, openPiece() {}, presentation: () => null };
/**
 * Tells the map what to do with what the pointer finds: `about(ids, wide)` when it is over something (null when it
 * leaves), `pick(id)` a unit of the form, `openPiece(id)` in a presentation. `presentation()` returns, while the page
 * presents, {margins, lit, tips}: the room to leave, what stays lit, and whether tips are shown.
 */
export const onMap = (h) => {
  handlers = h;
};

let drawn = null;
export function drawMap() {
  const lens = shownLens(),
    flow = lens === 'flow' ? shownFlow().id : null,
    L = LENSES[lens],
    key = lens + flow;
  if (key !== drawn) resetView();
  drawn = key;
  lensBar.querySelectorAll('button').forEach((b) => {
    const off = !available(b.dataset.lens);
    b.classList.toggle('on', b.dataset.lens === lens);
    b.disabled = off;
    b.title = !off ? '' : state.source === 'form' ? 'Nothing to build' : 'Available in the form';
  });
  const flows = state.source === 'form' ? state.plan.flows.map((f) => f.id) : [];
  flowBar.innerHTML =
    lens !== 'flow'
      ? ''
      : Object.entries(FLOW_META)
          .map(
            ([id, m]) =>
              `<button data-flow="${id}" class="${flow === id ? 'on' : ''}" ${flows.includes(id) ? '' : 'disabled title="Does not apply to this architecture"'}>${m.label}</button>`,
          )
          .join('');
  showSystem(lens === 'system');
  showForm(lens !== 'system');
  showFlow(lens === 'flow');
  const presentation = handlers.presentation();
  frame(
    L.draw() || EMPTY,
    presentation
      ? presentation.margins
      : (W) => ({ side: W < 760 ? 16 : 56, top: L.top || 64, bottom: 64, right: 0, maxScale: 1.15 }),
  );
  hud.innerHTML = L.legend();
  leftOut.innerHTML =
    lens === 'arch' && state.plan.an.ex.length
      ? `<h4>Explicitly excluded</h4><div>${state.plan.an.ex.map((x) => `<span>${x.label}</span>`).join('')}</div>`
      : '';
  relight();
}

/** What is lit: ids of the shown lens. It stays through a new drawing. */
let lit = [];
function relight() {
  const lens = shownLens(),
    presentation = handlers.presentation();
  const ids = new Set(lit.length ? lit : (presentation && presentation.lit) || []);
  const some = LENSES[lens].light(ids);
  svg.classList.toggle('focus', some && lens !== 'flow');
}
/** Lights some ids on the map and dims the rest; none, or none the lens shows, lights everything (in a presentation, what it keeps lit). */
export function light(ids) {
  lit = ids || [];
  relight();
}
/** Lights what a block of the prompt is about: in the form it names scopes of the plan, which the system lens shows as pieces. */
export function lightPrompt(refs) {
  const { scopeOf } = state.plan;
  light(
    scopeOf && shownLens() === 'system'
      ? refs.flatMap((ref) =>
          isRequirementRef(ref) ? [ref] : [...scopeOf.keys()].filter((piece) => scopeOf.get(piece) === ref),
        )
      : refs,
  );
}
export function setLens(lens) {
  if (!available(lens)) return;
  state.ui.lens = lens;
  lit = [];
  hideTip();
  drawMap();
}
export function showOnSystem(ids) {
  if (shownLens() !== 'system') setLens('system');
  light(ids);
}
/** Shows what an issue or a decision is about, with what is one connection away. */
export function showPiece(ref) {
  showOnSystem([]);
  light(nodesOfRef(state.plan.doc, ref).flatMap(aroundPiece));
}

lensBar.addEventListener('click', (ev) => {
  const b = ev.target.closest('button');
  if (b) setLens(b.dataset.lens);
});
flowBar.addEventListener('click', (ev) => {
  const b = ev.target.closest('button');
  if (b) {
    state.ui.flow = b.dataset.flow;
    setLens('flow');
  }
});
onShortcut((key) => {
  const lens = Object.keys(LENSES).find((l) => LENSES[l].key === key);
  if (lens) setLens(lens);
});

/** What the pointer does over the targets of a layer. `read(el)` says what to light, the tip, what it is about and what a click picks. */
function hoverable({ layer, selector, read }) {
  layer.addEventListener('mouseover', (ev) => {
    const el = ev.target.closest(selector);
    if (!el) return;
    const { lit, tip, about, wide } = read(el),
      presentation = handlers.presentation();
    light(lit);
    handlers.about(about, wide);
    if (tip && (!presentation || presentation.tips)) showTip(tip);
  });
  layer.addEventListener('mousemove', moveTip);
  layer.addEventListener('mouseout', (ev) => {
    const el = ev.target.closest(selector);
    if (!el || leftFor(ev, selector) === el) return;
    light(null);
    hideTip();
    handlers.about(null);
  });
  layer.addEventListener('click', (ev) => {
    const el = ev.target.closest(selector);
    if (!el) return;
    const { pick, piece } = read(el);
    if (pick) handlers.pick(pick);
    if (piece) handlers.openPiece(piece);
  });
}
[...FORM_TARGETS, ...FLOW_TARGETS, ...SYSTEM_TARGETS].forEach(hoverable);
