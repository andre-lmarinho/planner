import { unique } from '../shared/data.ts';
import { nameOf } from './answers.js';
import { CATEGORIES } from './sections.js';

/** Kahn's algorithm with a deterministic tie-break by `rank`. */
function topo(ids, depsOf, rank) {
  const indeg = new Map(ids.map((i) => [i, 0])),
    out = new Map(ids.map((i) => [i, []]));
  for (const i of ids)
    for (const d of depsOf(i))
      if (indeg.has(d)) {
        indeg.set(i, indeg.get(i) + 1);
        out.get(d).push(i);
      }
  const ready = ids.filter((i) => indeg.get(i) === 0),
    order = [];
  while (ready.length) {
    ready.sort((a, b) => rank(a) - rank(b));
    const n = ready.shift();
    order.push(n);
    for (const m of out.get(n)) {
      indeg.set(m, indeg.get(m) - 1);
      if (indeg.get(m) === 0) ready.push(m);
    }
  }
  if (order.length < ids.length)
    throw new Error(`These scopes depend on each other: ${ids.filter((i) => !order.includes(i)).join(', ')}`);
  return order;
}
/** Drops dependencies already implied transitively (for human reading). */
function reduce(ids, depsOf) {
  const memo = new Map();
  const reach = (i) => {
    if (memo.has(i)) return memo.get(i);
    const s = new Set();
    memo.set(i, s);
    for (const d of depsOf(i)) {
      s.add(d);
      for (const x of reach(d)) s.add(x);
    }
    return s;
  };
  const res = new Map();
  for (const i of ids) {
    const ds = depsOf(i);
    res.set(
      i,
      ds.filter((d) => !ds.some((o) => o !== d && reach(o).has(d))),
    );
  }
  return res;
}
/**
 * Orders the units and groups them into PRs. Units in `present` (an existing repository's pieces)
 * stay in the graph and in `ordered`, but no PR builds them: `work` is what the PRs cover.
 */
export function buildPlan(units, strategy, present) {
  const byId = new Map(units.map((u) => [u.id, u]));
  const ordered = topo(
    units.map((u) => u.id),
    (id) => byId.get(id).deps,
    (id) => byId.get(id).order,
  ).map((id) => byId.get(id));
  const work = ordered.filter((u) => !present.has(u.id)),
    todo = (id) => !present.has(id);
  let prs;
  if (strategy === 'single')
    prs = work.length ? [{ id: 'pr:all', title: 'Bootstrap', cat: null, units: work, deps: [] }] : [];
  else if (strategy === 'per-tech')
    prs = work.map((u) => ({
      id: 'pr:' + u.id,
      title: u.cat === 'app' ? `${u.label} (${nameOf(u.tech)})` : u.en,
      cat: u.cat,
      units: [u],
      deps: u.deps.filter(todo).map((d) => 'pr:' + d),
    }));
  else {
    const groups = Object.keys(CATEGORIES)
      .map((cat) => ({ id: 'pr:' + cat, title: CATEGORIES[cat].en, cat, units: work.filter((u) => u.cat === cat) }))
      .filter((g) => g.units.length);
    const gOf = new Map();
    groups.forEach((g) => g.units.forEach((u) => gOf.set(u.id, g.id)));
    groups.forEach((g) => {
      g.deps = unique(g.units.flatMap((u) => u.deps.map((d) => gOf.get(d)))).filter((d) => d && d !== g.id);
    });
    prs = groups;
  }
  const pById = new Map(prs.map((p, i) => [p.id, Object.assign(p, { rank: i })]));
  const red = reduce(
    prs.map((p) => p.id),
    (id) => pById.get(id).deps,
  );
  const out = topo(
    prs.map((p) => p.id),
    (id) => pById.get(id).deps,
    (id) => pById.get(id).rank,
  ).map((id, i) => {
    const p = pById.get(id);
    p.n = i + 1;
    p.direct = red.get(id);
    return p;
  });
  for (const p of out) p.level = p.direct.length ? 1 + Math.max(...p.direct.map((d) => pById.get(d).level)) : 0;
  const unitDirect = reduce(
    units.map((u) => u.id),
    (id) => byId.get(id).deps,
  );
  return { prs: out, ordered, work, pById, unitDirect };
}
