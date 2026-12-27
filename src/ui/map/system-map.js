import { pieceLabel, requirementRef } from '../../model/document.ts';
import { sortedById } from '../../shared/data.ts';
import { esc } from '../../shared/text.ts';
import { byId, trunc } from '../dom.js';
import { cardOf, iconAnswer, KIND_LABEL, kindColor, pieceState, techLine } from '../pieces.js';
import { state } from '../state.js';
import { buildNode, edgePath, graphElements, mk, paintNode, sideGuide } from './drawing.js';
import { bandLayout, boundsOf, boxOf, CARD, PILL } from './geometry.js';

/* The architecture document on the map: requirements on top, applications, one band per platform, then data and integrations. */
const [guides, edgesLayer, nodesLayer] = byId('gSystem').children;
const KIND_BAND = {
  app: 'app',
  database: 'data',
  'analytics-db': 'data',
  cache: 'data',
  queue: 'data',
  realtime: 'data',
  search: 'data',
  storage: 'data',
  auth: 'integ',
  email: 'integ',
  payments: 'integ',
  external: 'integ',
  observability: 'integ',
  platform: 'integ',
  ci: 'side',
  hosting: 'side',
  tooling: 'side',
};
const LEVELS = [
  ['block', 'var(--err)'],
  ['warn', 'var(--gap)'],
  ['info', '#8b919c'],
];
const graph = graphElements();

function systemGraph({ doc, analysis }) {
  const { evaluation, issues } = analysis,
    worst = (id) => LEVELS.find(([level]) => issues.some((i) => i.refs[0] === id && i.level === level)) || [null, null];
  /** A platform with pieces inside is drawn as the frame around them, not as a node. */
  const platforms = sortedById(doc.pieces.filter((p) => doc.pieces.some((q) => q.partOf === p.id)));
  const nodes = [
    ...doc.requirements.map((r) => {
      const { met } = evaluation.requirements[r.id];
      return {
        ...PILL,
        id: requirementRef(r.id),
        pill: true,
        band: 'req',
        cls: `req sys${met ? '' : ' p-' + r.priority}`,
        label: r.text,
        stroke: met ? '#e9dfc666' : '#f5c04a88',
        dot: met ? '#5fd38d' : r.priority === 'must' ? '#ff6b6b' : '#f5c04a',
      };
    }),
    ...doc.pieces
      .filter((p) => !platforms.includes(p))
      .map((p) => {
        const at = pieceState(doc, p),
          [level, dot] = worst(p.id),
          color = kindColor(p.kind);
        return {
          ...CARD,
          id: p.id,
          band: platforms.some((x) => x.id === p.partOf) ? 'platform:' + p.partOf : KIND_BAND[p.kind],
          cls: `unit sys st-${at.id}${p.tech === 'custom' ? ' custom' : ''}${level === 'block' ? ' is-block' : ''}`,
          color,
          stroke: color + '55',
          kicker: trunc(at.settled ? KIND_LABEL[p.kind] : `${KIND_LABEL[p.kind]} · ${at.label}`, 24),
          label: pieceLabel(p),
          sub: trunc(techLine(p), 24),
          icon: iconAnswer(p),
          dot,
        };
      }),
  ];
  const drawn = new Set(nodes.map((n) => n.id));
  const edges = [
    ...doc.connections.map((c) => ({
      id: 'c:' + c.id,
      a: c.from,
      b: c.to,
      cls: `conn k-${c.kind} s-${c.status}${evaluation.connections.includes(c.id) ? '' : ' off'}`,
      arrow: true,
    })),
    ...doc.requirements.flatMap((r) =>
      evaluation.requirements[r.id].by.map((p) => ({
        id: `r:${r.id}>${p}`,
        a: requirementRef(r.id),
        b: p,
        cls: 'req',
      })),
    ),
  ].filter((e) => drawn.has(e.a) && drawn.has(e.b) && e.a !== e.b);
  const bands = [
    { id: 'req', label: 'Requirements', perRow: 5, height: PILL.h },
    { id: 'app', label: 'Applications' },
    ...platforms.map((p) => ({
      id: 'platform:' + p.id,
      label: `${pieceLabel(p)} · platform`,
      frame: pieceState(doc, p).id,
    })),
    { id: 'data', label: 'Data, queues & real time' },
    { id: 'integ', label: 'Identity & integrations' },
  ].map((b) => ({ perRow: 4, height: CARD.h, ...b }));
  return { nodes, edges, ...bandLayout(bands, nodes, 74) };
}
function guidesHTML(L) {
  return (
    L.bands
      .map((b, i) => {
        const above = L.bands[i - 1];
        if (b.frame)
          return `<rect class="pframe${b.frame === 'removing' ? ' removing' : ''}" x="${b.left - 18}" y="${b.first - 30}" width="${b.right - b.left + 36}" height="${b.last - b.first + 46}" rx="16"/><text class="plabel" x="${b.left - 4}" y="${b.first - 22}">${esc(b.label)}</text>`;
        return `${above && !above.frame ? `<line x1="${L.left}" x2="${L.right}" y1="${above.last + 24}" y2="${above.last + 24}"/>` : ''}<text x="${L.left}" y="${b.first - 16}">${esc(b.label)}</text>`;
      })
      .join('') + sideGuide(L.side, 'Delivery & tooling')
  );
}

export function drawSystem() {
  const G = systemGraph(state.plan),
    at = new Map(G.nodes.map((n) => [n.id, { ...n, ...G.pos.get(n.id) }]));
  guides.innerHTML = guidesHTML(G);
  const fill = (els, layer, items, build) => {
    els.clear();
    for (const x of items) els.set(x.id, build(x));
    layer.replaceChildren(...els.values());
  };
  fill(graph.nodes, nodesLayer, G.nodes, (n) => {
    const el = buildNode(),
      { x, y } = at.get(n.id);
    paintNode(el, n);
    el.style.transform = `translate(${x}px, ${y}px)`;
    return el;
  });
  fill(graph.edges, edgesLayer, G.edges, (e) =>
    mk('path', {
      class: `e ${e.cls}`,
      d: edgePath(at.get(e.a), at.get(e.b)),
      'data-a': e.a,
      'data-b': e.b,
      'marker-end': e.arrow ? 'url(#arrS)' : null,
    }),
  );
  const b = boundsOf(G.nodes.map((n) => boxOf(n, at.get(n.id))));
  return (
    b && {
      minX: Math.min(b.minX, G.left - 50),
      maxX: Math.max(b.maxX, G.right + 50),
      minY: b.minY - 40,
      maxY: b.maxY + 10,
    }
  );
}
export function showSystem(on) {
  const layer = byId('gSystem');
  layer.style.opacity = on ? 1 : 0;
  layer.style.pointerEvents = on ? '' : 'none';
}
export const lightSystem = graph.light;
export const aroundPiece = graph.around;

export const SYSTEM_TARGETS = [
  {
    layer: nodesLayer,
    selector: '.n',
    read: ({ dataset: { id } }) => ({
      lit: graph.around(id),
      tip: cardOf(state.plan, id),
      about: state.source === 'document' ? [id] : null,
      piece: id,
    }),
  },
];

export const systemLegend = () =>
  [
    ['', 'existing / decided'],
    ['st-adopt', 'adopted'],
    ['st-pending', 'being decided'],
    ['st-defer', 'deferred'],
    ['st-removing', 'being removed'],
  ]
    .map(([cls, label]) => `<span><i class="sw ${cls}"></i>${label}</span>`)
    .join('') +
  '<span><i class="ln" style="background:#5b6372"></i>connection</span><span><i class="ln" style="background:#ff7eb6"></i>real time</span><span><i class="ln" style="background:#e9dfc6"></i>meets a requirement</span>';
