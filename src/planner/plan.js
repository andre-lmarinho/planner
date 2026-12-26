import { tl } from '../catalog/tech.js';
import { CATEGORIES, CAT_ORDER } from '../catalog/taxonomy.js';
/** Kahn's algorithm with a deterministic tie-break on creation order. */
function topo(ids, depsOf, rank){
  const indeg = new Map(ids.map(i => [i, 0])), out = new Map(ids.map(i => [i, []]));
  for (const i of ids) for (const d of depsOf(i)) if (indeg.has(d)) { indeg.set(i, indeg.get(i)+1); out.get(d).push(i); }
  const ready = ids.filter(i => indeg.get(i) === 0), order = [];
  while (ready.length){
    ready.sort((a,b) => rank(a) - rank(b));
    const n = ready.shift(); order.push(n);
    for (const m of out.get(n)){ indeg.set(m, indeg.get(m)-1); if (indeg.get(m) === 0) ready.push(m); }
  }
  return {order, cycle: ids.filter(i => !order.includes(i))};
}
/** Drops dependencies already implied transitively (for human reading). */
function reduce(ids, depsOf){
  const memo = new Map();
  const reach = i => { if (memo.has(i)) return memo.get(i); const s = new Set(); memo.set(i, s); for (const d of depsOf(i)){ s.add(d); for (const x of reach(d)) s.add(x); } return s; };
  const res = new Map();
  for (const i of ids){ const ds = depsOf(i); res.set(i, ds.filter(d => !ds.some(o => o !== d && reach(o).has(d)))); }
  return res;
}
/**
 * Orders the units and groups them into PRs. Units in `present` (an existing repository's pieces)
 * stay in the graph and in `ordered`, but no PR builds them: `work` is what the PRs cover.
 */
function buildPlan(units, strategy, present = new Set()){
  const byId = new Map(units.map(u => [u.id, u]));
  for (const u of units) u.deps = [...new Set(u.deps.filter(d => byId.has(d)))];
  const t = topo(units.map(u => u.id), id => byId.get(id).deps, id => byId.get(id).order);
  if (t.cycle.length) return {cycle:t.cycle};
  const ordered = t.order.map(id => byId.get(id));
  const work = ordered.filter(u => !present.has(u.id)), todo = id => !present.has(id);
  let prs;
  if (strategy === 'single') prs = work.length ? [{id:'pr:all', title:'Bootstrap', cat:null, units:work, deps:[]}] : [];
  else if (strategy === 'per-tech') prs = work.map(u => ({id:'pr:'+u.id, title: u.cat === 'app' ? `${u.label} (${tl(u.tech)})` : u.en, cat:u.cat, units:[u], deps:u.deps.filter(todo).map(d => 'pr:'+d)}));
  else {
    const groups = CAT_ORDER.map(cat => ({id:'pr:'+cat, title:CATEGORIES[cat].en, cat, units:work.filter(u => u.cat === cat)})).filter(g => g.units.length);
    const gOf = new Map(); groups.forEach(g => g.units.forEach(u => gOf.set(u.id, g.id)));
    groups.forEach(g => { g.deps = [...new Set(g.units.flatMap(u => u.deps.map(d => gOf.get(d))))].filter(d => d && d !== g.id); });
    prs = groups;
  }
  const pById = new Map(prs.map((p, i) => [p.id, Object.assign(p, {rank:i})]));
  const pt = topo(prs.map(p => p.id), id => pById.get(id).deps, id => pById.get(id).rank);
  if (pt.cycle.length) return {cycle:pt.cycle};
  const red = reduce(prs.map(p => p.id), id => pById.get(id).deps);
  const out = pt.order.map((id, i) => { const p = pById.get(id); p.n = i+1; p.direct = red.get(id); return p; });
  for (const p of out) p.level = p.direct.length ? 1 + Math.max(...p.direct.map(d => pById.get(d).level)) : 0;
  const unitDirect = reduce(units.map(u => u.id), id => byId.get(id).deps);
  return {prs:out, ordered, work, pById, unitDirect};
}

export { topo, reduce, buildPlan };
