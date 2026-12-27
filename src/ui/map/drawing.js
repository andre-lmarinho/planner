import { esc } from '../../shared/text.ts';
import { trunc } from '../dom.js';
import { iconSVG } from '../icons.js';

/* How the nodes and connections of every lens are drawn. */

/** Sets attributes; null or undefined takes one away. */
export const set = (el, attrs) => {
  for (const k in attrs) attrs[k] == null ? el.removeAttribute(k) : el.setAttribute(k, attrs[k]);
  return el;
};
export const mk = (tag, attrs = {}) => set(document.createElementNS('http://www.w3.org/2000/svg', tag), attrs);

export function buildNode() {
  const g = mk('g');
  g.append(
    mk('rect', { class: 'body' }),
    mk('rect', { class: 'acc' }),
    mk('text', { class: 'kick' }),
    mk('text', { class: 'ttl' }),
    mk('text', { class: 'sub' }),
    mk('circle', { class: 'st' }),
    mk('g', { class: 'icon' }),
  );
  return g;
}

/** A text in up to two lines of about 22 characters. */
function wrap(text) {
  const lines = [''];
  for (const w of text.split(' ')) {
    const joined = `${lines.at(-1)} ${w}`.trim();
    if (joined.length > 22 && lines.at(-1)) lines.push(w);
    else lines[lines.length - 1] = joined;
  }
  return lines.length > 2 ? [lines[0], trunc(lines[1] + '…', 22)] : lines;
}

/**
 * Draws a node: a pill (`pill`) with a dot and a text, or a card with a colored edge, a kicker, a label, a subtitle and an
 * icon. `cls`: its classes; `stroke`, `dash`: its outline; `dot`: the color of its mark, if it has one.
 */
export function paintNode(g, n) {
  const [body, edge, kicker, title, sub, dot, icon] = g.children,
    left = -n.w / 2,
    top = -n.h / 2;
  g.dataset.id = n.id;
  g.setAttribute('class', `n ${n.cls}`);
  set(body, {
    x: left,
    y: top,
    width: n.w,
    height: n.h,
    rx: n.pill ? n.h / 2 : 10,
    stroke: n.stroke,
    'stroke-dasharray': n.dash,
  });
  if (n.pill) {
    const lines = wrap(n.label),
      x = left + 26;
    set(edge, { width: 0 });
    set(title, { x, y: lines.length > 1 ? -2 : 4 });
    title.innerHTML = lines.map((l, i) => `<tspan x="${x}" dy="${i ? 13 : 0}">${esc(l)}</tspan>`).join('');
    set(dot, { cx: left + 15, cy: 0, r: 3.5, fill: n.dot });
    return;
  }
  const x = left + 14;
  set(edge, { x: left, y: top + 10, width: 3, height: n.h - 20, rx: 1.5, fill: n.color });
  set(kicker, { x, y: top + 17 });
  kicker.textContent = n.kicker;
  set(title, { x, y: 5 });
  title.textContent = trunc(n.label, 21);
  set(sub, { x, y: -top - 10 });
  sub.textContent = n.sub;
  set(dot, n.dot ? { cx: -left - 11, cy: -top - 11, r: 3.5, fill: n.dot } : { r: 0 });
  icon.innerHTML = iconSVG(n.icon, -left - 25, top + 9, 15);
}

/** The curve between two nodes, `{x, y, w, h}` each: sideways when they are mostly side by side, else top to bottom. */
export function edgePath(a, b) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  if (Math.abs(dx) > Math.abs(dy) * 1.6) {
    const s = Math.sign(dx) || 1,
      x1 = a.x + (s * a.w) / 2,
      x2 = b.x - (s * b.w) / 2,
      mx = (x1 + x2) / 2;
    return `M ${x1} ${a.y} C ${mx} ${a.y}, ${mx} ${b.y}, ${x2} ${b.y}`;
  }
  const s = Math.sign(dy) || 1,
    y1 = a.y + (s * a.h) / 2,
    y2 = b.y - (s * b.h) / 2,
    my = (y1 + y2) / 2;
  return `M ${a.x} ${y1} C ${a.x} ${my}, ${b.x} ${my}, ${b.x} ${y2}`;
}

/** The label over the column on the side, and the line that sets it apart. */
export const sideGuide = (side, label) =>
  !side
    ? ''
    : `<text x="${side.x}" y="${side.top - 16}">${label}</text><line x1="${side.x - 35}" x2="${side.x - 35}" y1="${side.top - 26}" y2="${side.bottom}"/>`;

/** The elements of a graph by id: which ones a set of ids lights up, and what is one connection away from an id. */
export function graphElements() {
  const nodes = new Map(),
    edges = new Map();
  return {
    nodes,
    edges,
    /** Whether any of them is here. */
    light(ids) {
      nodes.forEach((el, id) => el.classList.toggle('hl', ids.has(id)));
      edges.forEach((el) => el.classList.toggle('hl', ids.has(el.dataset.a) && ids.has(el.dataset.b)));
      return [...ids].some((id) => nodes.has(id));
    },
    around(id) {
      const found = new Set([id]);
      edges.forEach(({ dataset: { a, b } }) => {
        if (a === id) found.add(b);
        if (b === id) found.add(a);
      });
      return [...found];
    },
  };
}
