import { ROLES } from '../../catalog/roles.js';
import { languageOf } from '../../form/configuration.js';
import { freeRequirementId } from '../../form/document.ts';
import { CATEGORIES } from '../../form/sections.js';
import { requirementRef } from '../../model/document.ts';
import { esc } from '../../shared/text.ts';
import { byId, trunc } from '../dom.js';
import { iconHTML } from '../icons.js';
import { state } from '../state.js';
import { buildNode, edgePath, graphElements, mk, paintNode, set, sideGuide } from './drawing.js';
import { bandLayout, boundsOf, boxOf, CARD, PILL, planLayout } from './geometry.js';

/* The form's plan on the map: by responsibility (architecture lens) or by PR (execution plan lens). */
const nodesLayer = byId('gNodes'),
  edgesLayer = byId('gEdges'),
  boxesLayer = byId('gBoxes'),
  bandsGuide = byId('gArch'),
  stagesGuide = byId('gPlan');
const FADE = 500; // the opacity transition of .n, .e and .box in styles.css
const PENDING = { label: 'Unresolved', color: '#f5c04a' },
  WHOLE = '#ebe8e1';

const BANDS = [
  { id: 'req', label: 'Business requirements', height: PILL.h },
  { id: 'app', label: 'Applications', always: true },
  { id: 'runtime', label: 'The glue · cross-cutting strategies', glue: true },
  { id: 'data', label: 'Data, identity & access' },
  { id: 'integ', label: 'Integrations' },
  { id: 'found', label: 'Foundation' },
].map((b) => ({ height: CARD.h, perRow: 4, ...b }));
const bandOf = (cat) => (BANDS.some((b) => b.id === cat) ? cat : 'side');

const reqId = (r) => requirementRef(r.id),
  freeId = (r) => requirementRef(freeRequirementId(r.id));

function nodes() {
  const { an, units, errs, present } = state.plan,
    wrong = new Set(errs.map((x) => x.ref));
  const pill = { pill: true, band: 'req', ...PILL };
  return [
    ...an.reqs.map(({ r, sat }) => ({
      ...pill,
      id: reqId(r),
      cls: 'req',
      label: r.label,
      stroke: sat ? '#e9dfc666' : '#f5c04a88',
      dot: sat ? '#5fd38d' : '#f5c04a',
    })),
    ...an.free.map((r) => ({
      ...pill,
      id: freeId(r),
      cls: 'req',
      label: r.text,
      stroke: '#7aa7ff55',
      dash: '4 3',
      dot: '#7aa7ff',
    })),
    ...units.map((u) => {
      const { label, color } = CATEGORIES[u.cat],
        exists = present.has(u.id);
      const what = u.app
        ? `${ROLES[u.kind].label} · ${u.eco === 'other' ? 'other' : languageOf(u.app)}`
        : `${label}${u.custom ? ' · custom' : ''}`;
      return {
        ...CARD,
        id: u.id,
        band: bandOf(u.cat),
        cls: `unit${wrong.has(u.id) ? ' err' : ''}${u.custom ? ' custom' : ''}${exists ? ' present' : ''}`,
        color,
        stroke: color + '55',
        kicker: what + (exists ? ' · exists' : ''),
        label: u.label,
        sub: trunc(u.sub || '', 26),
        icon: u.tech || u.eco,
      };
    }),
    ...an.gaps.map((g) => ({
      ...CARD,
      id: g.id,
      band: bandOf(g.cat),
      cls: 'gap',
      color: PENDING.color,
      kicker: '◌ pending',
      label: g.label,
      sub: 'pending decision',
    })),
  ];
}
function edges() {
  const { an, units, order } = state.plan;
  return [
    ...units.flatMap((u) => [
      ...(order.unitDirect.get(u.id) || u.deps).map((d) => ({ id: `d:${u.id}>${d}`, a: u.id, b: d, cls: 'dep' })),
      ...(u.uses || []).map((d) => ({ id: `u:${d}>${u.id}`, a: d, b: u.id, cls: 'uses' })),
    ]),
    ...an.reqs.flatMap(({ r, sat }) =>
      sat
        ? sat.map((s) => ({ id: `r:${r.id}>${s}`, a: reqId(r), b: s, cls: 'req' }))
        : [{ id: `g:${r.id}`, a: reqId(r), b: 'gap:' + r.id, cls: 'gapl' }],
    ),
  ];
}

const graph = graphElements(),
  boxEls = new Map();
/** Where each node was drawn last, so what a lens hides stays in place for the next one. */
let places = new Map();

/** One element per item, kept by id from one drawing to the next: what left fades out, what is new is built and marked `fresh`. */
function keyed(els, layer, items, build) {
  const ids = new Set(items.map((i) => i.id));
  for (const [id, el] of els)
    if (!ids.has(id)) {
      els.delete(id);
      el.style.opacity = 0;
      el.style.pointerEvents = 'none';
      setTimeout(() => el.remove(), FADE);
    }
  return items.map((item) => {
    const fresh = !els.has(item.id);
    if (fresh) {
      const el = build(item);
      el.style.opacity = 0;
      els.set(item.id, el);
      layer.appendChild(el);
    }
    return { item, el: els.get(item.id), fresh };
  });
}
/** Puts a new element in place at once, so only what comes after is animated. */
function placeNow(el, style) {
  el.style.transition = 'none';
  Object.assign(el.style, style);
  void el.getBBox();
  el.style.transition = '';
}
const nextFrame = requestAnimationFrame;

function drawBox({ item: b, el, fresh }) {
  const { order } = state.plan,
    only = order.prs.length === 1,
    color = b.pr.cat ? CATEGORIES[b.pr.cat].color : WHOLE;
  const [outline, number, title, meta] = el.children,
    px = { x: b.x, y: b.y, width: b.w, height: b.h };
  for (const k in px) outline.style[k] = px[k] + 'px';
  if (fresh) set(outline, px);
  outline.setAttribute('stroke', color + '88');
  el.dataset.units = b.pr.units.map((u) => u.id).join(' ');
  const titleAt = (only ? 8 : String(b.pr.n).length + 3) * 7.2 + 22;
  set(number, { x: b.x + 14, y: b.y + 22, fill: color }).textContent = only ? 'SINGLE PR' : `PR ${b.pr.n}`;
  set(title, { x: b.x + titleAt, y: b.y + 22 }).textContent = trunc(b.pr.title, Math.floor((b.w - titleAt - 10) / 7));
  set(meta, { x: b.x + 14, y: b.y + 37 }).textContent = b.pr.direct.length
    ? '↳ after ' + b.pr.direct.map((d) => 'PR ' + order.pById.get(d).n).join(', ')
    : only
      ? `${b.pr.units.length} stages, in order`
      : '● starting point';
  el.style.transitionDelay = fresh ? '.25s' : '0s';
  nextFrame(() => {
    el.style.opacity = '';
  });
}
function drawArrows(boxes) {
  boxesLayer.querySelectorAll('.prE').forEach((x) => x.remove());
  const at = new Map(boxes.map((b) => [b.id, b]));
  for (const b of boxes)
    for (const s of b.pr.direct.map((d) => at.get(d))) {
      const x1 = s.x + s.w / 2,
        y1 = s.y + s.h,
        x2 = b.x + b.w / 2,
        y2 = b.y - 4,
        my = (y1 + y2) / 2;
      const arrow = mk('path', {
        class: 'e pr prE',
        d: `M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`,
        'marker-end': 'url(#arr)',
      });
      arrow.style.opacity = 0;
      arrow.style.transitionDelay = '.38s';
      boxesLayer.prepend(arrow);
      nextFrame(() => {
        arrow.style.opacity = '';
      });
    }
}
function bandsHTML(L) {
  return (
    L.bands
      .map((b, i) => {
        const above = L.bands[i - 1];
        return `${b.glue ? `<rect class="glueband" x="${L.left - 50}" y="${b.first - 32}" width="${L.right - L.left + 100}" height="${b.last - b.first + 46}" rx="16"/>` : ''}${above && !b.glue && !above.glue ? `<line x1="${L.left}" x2="${L.right}" y1="${above.last + 24}" y2="${above.last + 24}"/>` : ''}<text class="${b.glue ? 'glue' : ''}" x="${L.left}" y="${b.first - 16}">${b.label}</text>`;
      })
      .join('') + sideGuide(L.side, 'Quality & delivery')
  );
}
const stagesHTML = (L) =>
  L.labels.map((l) => `<text x="${L.minLeft - 24}" y="${l.y}" text-anchor="end">${l.text}</text>`).join('') +
  (L.outsideLabel
    ? `<text x="${L.outsideLabel.x}" y="${L.outsideLabel.y}" style="fill:#a08a4f">Outside the plan · pending decisions</text>`
    : '');

/** Draws a lens ('arch' or 'plan'); any other hides the nodes where they are. Returns the bounds of what shows. */
export function drawForm(lens) {
  const items = nodes(),
    bands = bandLayout(BANDS, items, 70);
  const stages =
    lens === 'plan'
      ? planLayout(
          state.plan.order.prs,
          items.filter((n) => n.cls === 'gap'),
        )
      : null;
  const shown = lens === 'arch' ? bands.pos : stages ? stages.pos : new Map();
  places = new Map(items.map((n) => [n.id, shown.get(n.id) || places.get(n.id) || bands.pos.get(n.id)]));

  for (const { item: n, el, fresh } of keyed(graph.nodes, nodesLayer, items, buildNode)) {
    const { x, y } = places.get(n.id),
      at = `translate(${x}px, ${y}px)`;
    paintNode(el, n);
    if (fresh) placeNow(el, { transform: at + ' scale(.85)' });
    nextFrame(() => {
      el.style.transform = at;
      el.style.opacity = shown.has(n.id) ? '' : 0;
      el.style.pointerEvents = shown.has(n.id) ? '' : 'none';
    });
  }
  const byNode = new Map(items.map((n) => [n.id, { ...n, ...places.get(n.id) }]));
  for (const { item: e, el, fresh } of keyed(
    graph.edges,
    edgesLayer,
    edges().filter((e) => byNode.has(e.a) && byNode.has(e.b)),
    () => mk('path'),
  )) {
    const d = edgePath(byNode.get(e.a), byNode.get(e.b)),
      draw = () => {
        el.style.d = `path("${d}")`;
        el.setAttribute('d', d);
      };
    el.setAttribute('class', `e ${e.cls}`);
    el.dataset.a = e.a;
    el.dataset.b = e.b;
    if (fresh) {
      draw();
      placeNow(el, {});
    }
    nextFrame(() => {
      draw();
      el.style.opacity = lens === 'arch' ? '' : 0;
    });
  }
  const boxes = stages ? stages.boxes : [];
  keyed(boxEls, boxesLayer, boxes, () => {
    const el = mk('g', { class: 'box' });
    el.append(
      mk('rect', { class: 'frame', rx: 14 }),
      mk('text', { class: 'pnum' }),
      mk('text', { class: 'ptitle' }),
      mk('text', { class: 'pmeta' }),
    );
    return el;
  }).forEach(drawBox);
  drawArrows(boxes);
  bandsGuide.style.opacity = lens === 'arch' ? 1 : 0;
  stagesGuide.style.opacity = stages ? 1 : 0;
  if (lens === 'arch') bandsGuide.innerHTML = bandsHTML(bands);
  if (stages) stagesGuide.innerHTML = stagesHTML(stages);

  const b = boundsOf([...items.filter((n) => shown.has(n.id)).map((n) => boxOf(n, places.get(n.id))), ...boxes]);
  if (!b) return null;
  return lens === 'arch'
    ? { ...b, minX: Math.min(b.minX, bands.left - 50), maxX: Math.max(b.maxX, bands.right + 50), minY: b.minY - 30 }
    : { ...b, minX: Math.min(b.minX, stages.minLeft - 110) };
}
export function showForm(on) {
  for (const g of [nodesLayer, edgesLayer, boxesLayer, bandsGuide, stagesGuide]) {
    g.style.opacity = on ? '' : 0;
    g.style.pointerEvents = on ? '' : 'none';
  }
}

const unitsIn = (box) => box.dataset.units.split(' ');
export function lightForm(ids) {
  const some = graph.light(ids);
  boxEls.forEach((el) =>
    el.classList.toggle(
      'hl',
      unitsIn(el).some((u) => ids.has(u)),
    ),
  );
  return some;
}

/** What the tip says about a node: a unit of the plan, a pending decision or a requirement. */
function tip(id) {
  const { units, order, an } = state.plan,
    labelOf = (unitId) => esc(units.find((x) => x.id === unitId).label);
  const unit = units.find((x) => x.id === id);
  if (unit) {
    const pr = order.prs.find((p) => p.units.includes(unit));
    const needs = (order.unitDirect.get(id) || []).map(labelOf),
      usedBy = units.filter((x) => (order.unitDirect.get(x.id) || []).includes(id)).map((x) => esc(x.label));
    const serves = an.reqs.filter((r) => r.sat && r.sat.includes(id)).map((r) => esc(r.r.label));
    return `<div class="k" style="color:${CATEGORIES[unit.cat].color}">${unit.app ? ROLES[unit.kind].label : CATEGORIES[unit.cat].label}${unit.custom ? ' · custom solution' : ''}</div><h5>${iconHTML(unit.tech || unit.eco)}${esc(unit.label)}</h5><dl>
      <dt>choice</dt><dd>${esc(unit.sub || unit.name)}</dd>
      ${unit.app ? `<dt>language</dt><dd>${esc(languageOf(unit.app))}</dd>` : ''}
      ${unit.app && unit.app.port ? `<dt>path</dt><dd>${esc(unit.app.path)} · :${unit.app.port}</dd>` : ''}
      <dt>depends on</dt><dd>${needs.join(', ') || '—'}</dd>
      ${usedBy.length ? `<dt>used by</dt><dd>${usedBy.join(', ')}</dd>` : ''}
      ${pr ? `<dt>delivery</dt><dd>${order.prs.length === 1 ? 'Single PR' : `PR ${pr.n} · ${esc(pr.title)}`}</dd>` : ''}
      ${unit.skill ? `<dt>skill</dt><dd>${unit.skill} (optional)</dd>` : ''}</dl>
      ${serves.length ? `<p>Serves: ${serves.join('; ')}</p>` : ''}<div class="hint">click to edit the decision</div>`;
  }
  const gap = an.gaps.find((x) => x.id === id);
  if (gap)
    return `<div class="k" style="color:var(--gap)">Pending decision</div><h5>${gap.label}</h5><p>${gap.hint}</p><p>In the prompt: listed under <i>Unresolved decisions</i>; the agent does not choose for you.</p><div class="hint">click to resolve</div>`;
  const req = an.reqs.find((x) => reqId(x.r) === id);
  if (req)
    return `<div class="k" style="color:var(--req)">Business requirement</div><h5>${req.r.label}</h5><p>${req.sat ? 'Met by: ' + req.sat.map(labelOf).join(', ') : 'Nothing selected meets it yet.'}</p>`;
  const free = an.free.find((x) => freeId(x) === id);
  return `<div class="k" style="color:var(--app)">Free-text requirement</div><h5>${esc(free.text)}</h5><p>Goes into the prompt as context: the architecture must stay compatible with it, but it does not become a decision on the map.</p>`;
}

/** What the pointer can be over in these lenses: see `hoverable` in map.js. */
export const FORM_TARGETS = [
  {
    layer: nodesLayer,
    selector: '.n',
    read: ({ dataset: { id } }) => ({ lit: graph.around(id), tip: tip(id), about: [id], pick: id }),
  },
  { layer: boxesLayer, selector: '.box', read: (el) => ({ lit: unitsIn(el), about: unitsIn(el), wide: true }) },
];

export const formLegend = () =>
  [
    ...[{ label: 'Requirement', color: '#e9dfc6' }, ...Object.values(CATEGORIES)].map(
      ({ label, color }) => `<span><i style="background:${color}"></i>${label}</span>`,
    ),
    `<span><i class="dash"></i>${PENDING.label}</span>`,
  ].join('');
