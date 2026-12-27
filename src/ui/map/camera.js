import { byId } from '../dom.js';

/* What part of the map is on screen: the automatic framing, and the person's own zoom and movement on top of it. */
const svg = byId('cv'),
  stage = byId('stage'),
  scene = byId('scene'),
  viewport = byId('viewport');
const PIECES = '.n,.fchip,.box,.arc,.rail-r';

let view = { k: 1, x: 0, y: 0 };
const apply = () => viewport.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.k})`);
export const resetView = () => {
  view = { k: 1, x: 0, y: 0 };
  apply();
};
function moveBy(dx, dy) {
  view.x += dx;
  view.y += dy;
  apply();
}
function zoomAt(factor, x, y) {
  const k = Math.min(4, Math.max(0.35, view.k * factor)),
    f = k / view.k;
  view = { k, x: x - (x - view.x) * f, y: y - (y - view.y) * f };
  apply();
}

/** How much room the framing leaves around the map, given its width: {side, top, bottom, right, maxScale}. */
let margins = null,
  bounds = null;
export function frame(nextBounds, nextMargins) {
  bounds = nextBounds;
  margins = nextMargins;
  refit();
}
export function refit() {
  const W = svg.clientWidth,
    H = svg.clientHeight;
  if (!W || !H || !bounds) return;
  const { side, top, bottom, right, maxScale } = margins(W);
  const w = Math.max(1, bounds.maxX - bounds.minX),
    h = Math.max(1, bounds.maxY - bounds.minY);
  const s = Math.min((W - right - side * 2) / w, (H - top - bottom) / h, maxScale);
  scene.style.transform = `translate(${(W - right) / 2 - s * (bounds.minX + w / 2)}px, ${top + (H - top - bottom) / 2 - s * (bounds.minY + h / 2)}px) scale(${s})`;
}
new ResizeObserver(refit).observe(svg);

svg.addEventListener(
  'wheel',
  (ev) => {
    ev.preventDefault();
    const r = svg.getBoundingClientRect();
    zoomAt(Math.exp(-ev.deltaY * 0.0015), ev.clientX - r.left, ev.clientY - r.top);
  },
  { passive: false },
);
svg.addEventListener('dblclick', (ev) => {
  if (!ev.target.closest('.n,.fchip')) resetView();
});
document.querySelector('.zoom').addEventListener('click', (ev) => {
  const b = ev.target.closest('button');
  if (!b) return;
  if (b.dataset.z === 'fit') resetView();
  else zoomAt(b.dataset.z === 'in' ? 1.25 : 0.8, svg.clientWidth / 2, svg.clientHeight / 2);
});

let drag = null;
svg.addEventListener('mousedown', (ev) => {
  if (ev.button !== 0 || ev.target.closest(PIECES)) return;
  drag = { x: ev.clientX, y: ev.clientY };
  stage.classList.add('dragging');
});
addEventListener('mousemove', (ev) => {
  if (!drag) return;
  moveBy(ev.clientX - drag.x, ev.clientY - drag.y);
  drag = { x: ev.clientX, y: ev.clientY };
});
addEventListener('mouseup', () => {
  drag = null;
  stage.classList.remove('dragging');
});

/* Touch: one finger moves the map, two fingers zoom it. */
const touches = new Map();
let moved = false;
/** Whether the press that just ended was a touch that moved the map: then it is not a tap on a piece. */
export const wasTouchMove = () => moved;
svg.addEventListener('pointerdown', (ev) => {
  if (!touches.size) moved = false;
  if (ev.pointerType !== 'touch') return;
  touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
});
svg.addEventListener('pointermove', (ev) => {
  const from = touches.get(ev.pointerId),
    to = { x: ev.clientX, y: ev.clientY };
  if (!from) return;
  if (touches.size === 1) {
    if (!moved && Math.hypot(to.x - from.x, to.y - from.y) < 6) return;
    moveBy(to.x - from.x, to.y - from.y);
  } else if (touches.size === 2) {
    const other = [...touches].find(([id]) => id !== ev.pointerId)[1],
      r = svg.getBoundingClientRect();
    const distance = (p) => Math.hypot(p.x - other.x, p.y - other.y);
    moveBy((to.x - from.x) / 2, (to.y - from.y) / 2);
    if (distance(from))
      zoomAt(distance(to) / distance(from), (to.x + other.x) / 2 - r.left, (to.y + other.y) / 2 - r.top);
  }
  moved = true;
  touches.set(ev.pointerId, to);
});
for (const type of ['pointerup', 'pointercancel']) svg.addEventListener(type, (ev) => touches.delete(ev.pointerId));
