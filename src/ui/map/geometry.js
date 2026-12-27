/* Where things go on the map, in its own units. Pure: positions are the centres of the nodes. */

export const CARD = { w: 176, h: 56 };
export const PILL = { w: 170, h: 42 };
const COLUMN_GAP = 22,
  SIDE_GAP = 14,
  LINE_GAP = 12;
const chunk = (items, size) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

/**
 * Bands top to bottom, each with its nodes in centred rows, and a column of nodes on the side. A band is
 * `{id, perRow, height, always}`; `always` keeps it when it is empty. Returns each band with its edges (`first` and
 * `last`, the top and bottom of its nodes; `left`, `right`).
 */
export function bandLayout(bands, nodes, gap) {
  const pos = new Map(),
    out = [],
    side = nodes.filter((n) => n.band === 'side');
  const width = (row) => row.reduce((s, n) => s + n.w, 0) + Math.max(0, row.length - 1) * COLUMN_GAP;
  let y = 0,
    widest = 560;
  for (const b of bands) {
    const rows = chunk(
        nodes.filter((n) => n.band === b.id),
        b.perRow,
      ),
      line = b.height + LINE_GAP;
    if (!rows.length && !b.always) continue;
    let half = 0;
    rows.forEach((row, i) => {
      let x = -width(row) / 2;
      half = Math.max(half, -x);
      for (const n of row) {
        pos.set(n.id, { x: x + n.w / 2, y: y + i * line });
        x += n.w + COLUMN_GAP;
      }
    });
    widest = Math.max(widest, half * 2);
    const last = y + Math.max(0, rows.length - 1) * line + b.height / 2;
    out.push({ ...b, first: y - b.height / 2, last, left: -half, right: half });
    y = last + gap + CARD.h / 2;
  }
  const x = widest / 2 + 70,
    start = out.find((b) => b.id !== 'req') || out[0],
    top = start ? start.first : 0;
  const perColumn = Math.max(5, Math.ceil(side.length / 2)),
    line = CARD.h + LINE_GAP;
  side.forEach((n, i) =>
    pos.set(n.id, {
      x: x + CARD.w / 2 + Math.floor(i / perColumn) * (CARD.w + SIDE_GAP),
      y: top + CARD.h / 2 + (i % perColumn) * line,
    }),
  );
  return {
    pos,
    bands: out,
    left: -widest / 2,
    right: widest / 2,
    side: side.length ? { x, top, bottom: top + CARD.h / 2 + Math.min(side.length, perColumn) * line } : null,
  };
}

/** Stages top to bottom, the PRs of a stage side by side with their units inside; `outside` nodes go below, in no PR. */
export function planLayout(prs, outside) {
  const PAD = 14,
    HEAD = 48,
    ROW = CARD.h + 10,
    COLUMN = CARD.w + LINE_GAP,
    BOX_GAP = 26,
    PER_ROW = 4;
  const pos = new Map(),
    boxes = [],
    labels = [];
  const stages = [];
  for (const p of prs) (stages[p.level] ||= []).push(p);
  let y = 0,
    minLeft = Infinity;
  stages.forEach((stage, s) => {
    const rows = chunk(stage, PER_ROW);
    rows.forEach((row, r) => {
      const dims = row.map((pr) => {
        const n = pr.units.length,
          columns = n >= 7 ? 3 : n >= 3 ? 2 : 1;
        return {
          pr,
          columns,
          w: columns * COLUMN - LINE_GAP + PAD * 2,
          h: HEAD + Math.ceil(n / columns) * ROW - 10 + PAD,
        };
      });
      let x = -(dims.reduce((sum, d) => sum + d.w, 0) + (dims.length - 1) * BOX_GAP) / 2;
      minLeft = Math.min(minLeft, x);
      if (!r) labels.push({ y: y + 22, text: prs.length === 1 ? 'Single PR' : `Stage ${s + 1}` });
      for (const d of dims) {
        boxes.push({ id: d.pr.id, pr: d.pr, x, y, w: d.w, h: d.h });
        d.pr.units.forEach((u, i) =>
          pos.set(u.id, {
            x: x + PAD + (i % d.columns) * COLUMN + CARD.w / 2,
            y: y + HEAD + Math.floor(i / d.columns) * ROW + CARD.h / 2,
          }),
        );
        x += d.w + BOX_GAP;
      }
      y += Math.max(...dims.map((d) => d.h)) + (r < rows.length - 1 ? 28 : 60);
    });
  });
  let outsideLabel = null;
  const rowWidth = (n) => n * COLUMN - LINE_GAP;
  chunk(outside, PER_ROW).forEach((row, r) => {
    const left = -rowWidth(row.length) / 2;
    if (!r) outsideLabel = { x: left, y: y - 4 };
    row.forEach((n, i) =>
      pos.set(n.id, { x: left + i * COLUMN + CARD.w / 2, y: y + 22 + CARD.h / 2 + r * (CARD.h + LINE_GAP) }),
    );
  });
  return { pos, boxes, labels, outsideLabel, minLeft };
}

/** A flow: its stations one under another, each with its checks as chips. */
export const STATION = { w: 640, head: 184 };
export function flowLayout(stations) {
  let y = 0;
  return stations.map((s) => {
    let x = STATION.head,
      line = 14;
    const chips = s.checks.map((check) => {
      const w = Math.min(STATION.w - STATION.head - 14, Math.round(check.label.length * 6.1 + 36));
      if (x + w > STATION.w - 12 && x > STATION.head) {
        x = STATION.head;
        line += 34;
      }
      const chip = { ...check, x, y: line, w };
      x += w + 8;
      return chip;
    });
    const placed = { ...s, y, h: Math.max(66, line + 40), chips };
    y += placed.h + (s.async ? 18 : 24);
    return placed;
  });
}

/** The smallest box around the nodes at their positions; null when there are none. */
export function boundsOf(items) {
  if (!items.length) return null;
  return {
    minX: Math.min(...items.map((b) => b.x)),
    maxX: Math.max(...items.map((b) => b.x + b.w)),
    minY: Math.min(...items.map((b) => b.y)),
    maxY: Math.max(...items.map((b) => b.y + b.h)),
  };
}
export const boxOf = (n, p) => ({ x: p.x - n.w / 2, y: p.y - n.h / 2, w: n.w, h: n.h });
