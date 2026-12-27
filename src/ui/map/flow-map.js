import { CATEGORIES } from '../../form/sections.js';
import { esc } from '../../shared/text.ts';
import { byId, trunc } from '../dom.js';
import { iconSVG } from '../icons.js';
import { state } from '../state.js';
import { flowLayout, STATION } from './geometry.js';

/* A flow of the form's plan: the stations a request goes through, what each one checks, and who answers early. */
const layer = byId('gFlow');
const CHECKS = {
  cache: { color: '#5fd38d', glyph: '↺', label: 'cache' },
  auth: { color: '#ff8b8b', glyph: '⛨', label: 'identity' },
  guard: { color: '#f5c04a', glyph: '◆', label: 'protection' },
  err: { color: '#ff7eb6', glyph: '!', label: 'errors' },
  info: { color: '#8b919c', glyph: '·' },
};
const DOWN = -34,
  UP = -52; // the lines the request and the response travel on, left of the stations
const port = (s) => s.y + 33;

/** The flow to show: the chosen one, or the first when it does not apply to this architecture. */
export const shownFlow = () => state.plan.flows.find((f) => f.id === state.ui.flow) || state.plan.flows[0];

/** Per station, one arc back to the start for its early answers and one for its rejections. */
function arcsOf(stations) {
  const arcs = [];
  for (const s of stations.slice(1).filter((s) => !s.async)) {
    const answers = s.chips.filter((c) => c.hit),
      refusals = s.chips.filter((c) => c.code);
    if (answers.length)
      arcs.push({
        y: port(s) - 4,
        cls: 'fl-hit',
        packet: 'hit',
        label: answers.map((c) => c.hit).join(' · '),
        color: '#5fd38d',
        from: answers,
        marker: 'arrG',
        dy: -6,
      });
    if (refusals.length)
      arcs.push({
        y: port(s) + 4,
        cls: 'fl-rej',
        packet: 'rej',
        label: [...new Set(refusals.map((c) => c.code))].join(' '),
        color: '#ff6b6b',
        from: refusals,
        marker: 'arrR',
        dy: 14,
      });
  }
  return arcs.map((a, i) => ({ ...a, ref: a.from.map((c) => c.ref).join(' '), reach: 30 + i * 16 }));
}
function stationHTML(s) {
  const y = port(s);
  return `<line x1="${DOWN}" x2="0" y1="${y}" y2="${y}" stroke="${s.async ? '#5cc8ff66' : '#7aa7ff66'}" stroke-width="1.4" ${s.async ? 'stroke-dasharray="3 4"' : ''}/>
    <circle class="fl-port" cx="${DOWN}" cy="${y}" r="5" ${s.async ? 'style="stroke:#5cc8ff"' : ''}/>
    <rect class="fcard ${s.async ? 'async' : ''}" x="0" y="${s.y}" width="${STATION.w}" height="${s.h}" rx="12"/>
    <text class="fk" x="16" y="${s.y + 22}">${esc(s.kicker)}</text><text class="ft" x="16" y="${s.y + 41}">${esc(trunc(s.label, 17))}</text><text class="fs" x="16" y="${s.y + 57}">${esc(trunc(s.sub || '', 25))}</text>
    ${iconSVG(s.icon, STATION.head - 34, s.y + 12, 16)}
    ${s.chips.length ? s.chips.map((c) => chipHTML(c, s.y + c.y)).join('') : `<text class="fempty" x="${STATION.head}" y="${s.y + 37}">— passes through</text>`}`;
}
function chipHTML(c, y) {
  const { color, glyph } = CHECKS[c.kind];
  return `<g class="fchip" data-ref="${esc(c.ref)}" data-detail="${esc(c.detail)}" data-label="${esc(c.label)}"><rect x="${c.x}" y="${y}" width="${c.w}" height="26" rx="7" stroke="${color}55"/><text class="ic" x="${c.x + 10}" y="${y + 17}" fill="${color}">${glyph}</text><text x="${c.x + 24}" y="${y + 17}">${esc(c.label)}</text></g>`;
}
const packet = (cls, seconds, begin, path) =>
  `<circle class="pk ${cls}" r="${cls ? 3.5 : 4}"><animateMotion dur="${seconds.toFixed(2)}s" begin="${begin}s" repeatCount="indefinite" path="${path}"/></circle>`;

export function drawFlow() {
  const flow = shownFlow(),
    stations = flowLayout(flow.stations),
    later = stations.filter((s) => s.async);
  const start = port(stations[0]),
    end = port(stations.findLast((s) => !s.async)),
    last = later.length ? port(later.at(-1)) : end;
  const arcs = arcsOf(stations),
    top = stations[0].y,
    bottom = stations.at(-1).y + stations.at(-1).h;
  const back = (a) => `C ${UP - a.reach} ${a.y}, ${UP - a.reach} ${start}, ${UP - 7} ${start}`;
  const railX = (i) => STATION.w + 34 + i * 128;

  const seconds = 2.4 + (end - start) / 240;
  const route = flow.back
    ? `M ${DOWN} ${start} L ${DOWN} ${end} L ${UP} ${end} L ${UP} ${start}`
    : `M ${DOWN} ${start} L ${DOWN} ${last}`;
  layer.innerHTML = [
    `<path class="fl-fwd" d="M ${DOWN} ${start} L ${DOWN} ${end}" marker-end="url(#arrB)"/><text class="fl-lbl" x="${DOWN - 4}" y="-12" fill="#7aa7ff">${flow.fwd}</text>`,
    flow.back
      ? `<path class="fl-back" d="M ${UP} ${end} L ${UP} ${start + 6}" marker-end="url(#arrS)"/><text class="fl-lbl" x="${UP - 10}" y="-12" text-anchor="end" fill="#6b717c">${flow.back}</text>`
      : '',
    later.length ? `<path class="fl-async" d="M ${DOWN} ${end} L ${DOWN} ${last}"/>` : '',
    ...arcs.map(
      (a) =>
        `<path class="${a.cls} arc" data-ref="${esc(a.ref)}" d="M ${UP} ${a.y} ${back(a)}" marker-end="url(#${a.marker})"/><text class="fl-lbl" x="${UP - 6}" y="${a.y + a.dy}" text-anchor="end" fill="${a.color}">${esc(a.label)}</text>`,
    ),
    ...stations.map(stationHTML),
    ...flow.rails.map(
      (
        r,
        i,
      ) => `<rect class="rail-r" x="${railX(i)}" y="${top}" width="116" height="${bottom - top}" rx="12" data-ref="${esc(r.refs.join(' '))}"/><text class="rail-t" x="${railX(i) + 12}" y="${top + 22}">${r.label}</text>
      ${r.values.map((v, k) => `<text class="rail-v" x="${railX(i) + 12}" y="${top + 42 + k * 17}">${esc(v)}</text>`).join('')}
      ${stations.map((s) => `<line class="fl-tap" x1="${i ? railX(i) - 14 : STATION.w}" x2="${railX(i)}" y1="${port(s)}" y2="${port(s)}"/><circle cx="${railX(i)}" cy="${port(s)}" r="2.5" fill="#8b919c"/>`).join('')}`,
    ),
    ...[0, 1, 2].map((i) => packet('', seconds, ((i * seconds) / 3).toFixed(2), route)),
    ...[
      ['hit', 0.7],
      ['rej', 1.5],
    ].map(([kind, begin]) => {
      const a = arcs.find((x) => x.packet === kind);
      return a
        ? packet(kind, seconds * 0.8, begin, `M ${DOWN} ${start} L ${DOWN} ${a.y} L ${UP} ${a.y} ${back(a)}`)
        : '';
    }),
  ].join('');
  const reach = Math.max(60, ...arcs.map((a) => Math.max(a.reach + 20, a.label.length * 6.2 + 6)));
  return { minX: UP - reach - 10, minY: -28, maxX: railX(flow.rails.length) - 14, maxY: bottom + 10 };
}
export function showFlow(on) {
  layer.style.opacity = on ? 1 : 0;
  layer.style.pointerEvents = on ? '' : 'none';
  if (!on) layer.innerHTML = '';
}

export function lightFlow(ids) {
  const lit = (el) => el.dataset.ref.split(' ').some((ref) => ids.has(ref)),
    parts = [...layer.querySelectorAll('.fchip, .arc')];
  for (const el of parts) el.classList.toggle('hl', lit(el));
  const some = parts.some(lit);
  layer.classList.toggle('ffocus', some);
  return some;
}
function chipTip({ dataset: { ref, label, detail } }) {
  const u = state.plan.units.find((x) => x.id === ref);
  return `<div class="k" style="color:${u ? CATEGORIES[u.cat].color : 'var(--gap)'}">${u ? `${CATEGORIES[u.cat].label} · ${esc(u.label)}` : 'Pending decision'}</div><h5>${esc(label)}</h5><p style="font-family:var(--mono);font-size:11px;color:#c9ced8">${esc(detail)}</p><div class="hint">click to edit the decision</div>`;
}
export const FLOW_TARGETS = [
  {
    layer,
    selector: '[data-ref]:not([data-ref=""])',
    read: (el) => {
      const refs = el.dataset.ref.split(' ');
      return { lit: refs, about: refs, wide: true, tip: el.matches('.fchip') ? chipTip(el) : null, pick: refs[0] };
    },
  },
];

export const flowLegend = () =>
  '<span><i class="ln" style="background:#7aa7ff"></i>flow</span><span><i class="ln" style="background:#5fd38d"></i>early answer</span><span><i class="ln" style="background:#ff6b6b"></i>rejection</span>' +
  Object.values(CHECKS)
    .filter((c) => c.label)
    .map((c) => `<span><b style="color:${c.color};font-family:var(--mono)">${c.glyph}</b>${c.label}</span>`)
    .join('');
