import { NW, NH, RW, RH } from './layout.js';
import { pieceLabel, decisionsFor } from '../model/engine.ts';
import { techSpec } from '../model/catalog.ts';
/* =========================================================================
   system lens — the architecture document as a map (pure: no DOM)
   Requirements on top, then applications, one band per platform (Supabase…),
   data and real time, identity and integrations; delivery and tooling on the side.
   ========================================================================= */
const KIND_LABEL = {app:'Application', platform:'Platform', database:'Database', 'analytics-db':'Analytics database', cache:'Cache', queue:'Queue', realtime:'Real time',
  auth:'Identity', storage:'Storage', search:'Search', email:'Email', payments:'Payments', external:'External service', observability:'Observability',
  ci:'CI', hosting:'Hosting', tooling:'Tooling'};
/** Accent color family (CATEGORIES) per kind. */
const KIND_CAT = {app:'app', platform:'found', database:'data', 'analytics-db':'data', cache:'data', storage:'data', search:'data', auth:'data',
  realtime:'runtime', observability:'runtime', queue:'integ', email:'integ', payments:'integ', external:'integ', ci:'deliv', hosting:'deliv', tooling:'qual'};
const KIND_BAND = {app:'app', database:'data', 'analytics-db':'data', cache:'data', queue:'data', realtime:'data', search:'data', storage:'data',
  auth:'integ', email:'integ', payments:'integ', external:'integ', observability:'integ', platform:'integ', ci:'side', hosting:'side', tooling:'side'};
const ROLE_LABEL = {web:'Web', site:'Public site', api:'API', worker:'Worker', mobile:'Mobile'};
const STATE_LABEL = {existing:'existing', decided:'decided', adopted:'adopted', deferred:'deferred', rejected:'rejected', pending:'being decided', undecided:'no decision', removing:'being removed'};
const LEVEL_RANK = {block:3, warn:2, info:1};

/** Where a piece stands in the decision cycle. */
function pieceState(doc, p){
  if (p.status === 'existing') return doc.project.mode === 'new' ? 'decided' : 'existing';
  if (p.status === 'removing') return 'removing';
  const d = decisionsFor(doc, p.id)[0];
  return d ? {adopt:'adopted', defer:'deferred', reject:'rejected', pending:'pending'}[d.outcome] : 'undecided';
}
function techLine(p){
  if (p.tech === 'custom') return (p.custom && p.custom.name) ? 'custom solution' : 'unnamed';
  const s = techSpec(p.tech);
  return p.app ? `${ROLE_LABEL[p.app.role]} · ${p.app.eco === 'other' ? (p.settings && p.settings.language) || 'other' : p.app.eco}` : (s ? s.label : p.tech);
}

function systemGraph(doc, analysis){
  const ev = analysis.evaluation;
  const worst = new Map();
  for (const i of analysis.issues){ const id = i.refs[0]; if ((LEVEL_RANK[i.level] || 0) > (LEVEL_RANK[worst.get(id)] || 0)) worst.set(id, i.level); }
  const containers = new Set(doc.pieces.filter(p => p.partOf).map(p => p.partOf).filter(id => doc.pieces.some(p => p.id === id)));
  const nodes = [], edges = [];

  for (const r of doc.requirements){
    nodes.push({id:'req:' + r.id, kind:'req', cat:'req', band:'req', label:r.text, r, priority:r.priority, met:ev.requirements[r.id].met, issue:worst.get(r.id) || null, w:RW, h:RH});
  }
  for (const p of doc.pieces){
    if (containers.has(p.id)) continue;
    const state = pieceState(doc, p);
    nodes.push({
      id:p.id, kind:'piece', p, band: p.partOf && containers.has(p.partOf) ? 'platform:' + p.partOf : KIND_BAND[p.kind],
      label:pieceLabel(p), sub:techLine(p), kicker: state === 'existing' || state === 'decided' ? KIND_LABEL[p.kind] : `${KIND_LABEL[p.kind]} · ${STATE_LABEL[state]}`, kindLabel:KIND_LABEL[p.kind], state, stateLabel:STATE_LABEL[state],
      cat:KIND_CAT[p.kind], active:ev.pieces[p.id].active, issue:worst.get(p.id) || null, custom:p.tech === 'custom', w:NW, h:NH,
    });
  }
  const ids = new Set(nodes.map(n => n.id));
  for (const c of doc.connections){
    if (!ids.has(c.from) || !ids.has(c.to) || c.from === c.to) continue;
    edges.push({id:'c:' + c.id, a:c.from, b:c.to, k:'conn', c, status:c.status, active:ev.connections.includes(c.id)});
  }
  for (const r of doc.requirements) for (const pid of ev.requirements[r.id].by) if (ids.has(pid)) edges.push({id:`r:${r.id}>${pid}`, a:'req:' + r.id, b:pid, k:'req'});

  const platformBands = [...containers].sort().map(id => {
    const p = doc.pieces.find(x => x.id === id);
    return {id:'platform:' + id, label:`${pieceLabel(p)} · platform`, platform:id, state:pieceState(doc, p)};
  });
  const bands = [{id:'req', label:'Requirements'}, {id:'app', label:'Applications'}, ...platformBands, {id:'data', label:'Data, queues & real time'}, {id:'integ', label:'Identity & integrations'}];
  return {nodes, edges, ...systemLayout(nodes, bands)};
}

function systemLayout(nodes, bands){
  const GX = 22, pos = new Map(), side = nodes.filter(n => n.band === 'side');
  const rows = Object.fromEntries(bands.map(b => [b.id, nodes.filter(n => n.band === b.id)]));
  const rowW = r => r.reduce((s, n) => s + n.w, 0) + Math.max(0, r.length - 1) * GX;
  const chunks = {}; let maxW = 560;
  for (const b of bands){
    const per = b.id === 'req' ? 5 : 4; chunks[b.id] = [];
    for (let i = 0; i < rows[b.id].length; i += per) chunks[b.id].push(rows[b.id].slice(i, i + per));
    chunks[b.id].forEach(r => maxW = Math.max(maxW, rowW(r)));
  }
  let y = 0; const out = [];
  for (const b of bands){
    const ch = chunks[b.id]; if (!ch.length) continue;
    const h = b.id === 'req' ? RH : NH, lineH = h + 12;
    let left = Infinity, right = -Infinity;
    ch.forEach((r, li) => { let x = -rowW(r) / 2; for (const n of r){ pos.set(n.id, {x:x + n.w / 2, y:y + li * lineH}); left = Math.min(left, x); right = Math.max(right, x + n.w); x += n.w + GX; } });
    const bottom = y + (ch.length - 1) * lineH + h / 2;
    out.push({...b, y:y - h / 2 - (b.platform ? 22 : 16), top:y - h / 2 - 38, bottom:bottom + 16, left:left - 18, right:right + 18, sep:bottom + 24});
    y = bottom + 24 + 50 + NH / 2;
  }
  const sx = maxW / 2 + 70, first = out.find(b => b.id !== 'req') || out[0];
  const sideTop = (first ? first.y + 16 : 0) + NH / 2, perCol = Math.max(5, Math.ceil(side.length / 2));
  side.forEach((n, i) => pos.set(n.id, {x:sx + NW / 2 + Math.floor(i / perCol) * (NW + 14), y:sideTop + (i % perCol) * (NH + 12)}));
  return {pos, guides:{bands:out, left:-maxW / 2, right:maxW / 2, side:sx, sideTop:sideTop - NH / 2 - 16, sideBottom:sideTop + Math.min(side.length, perCol) * (NH + 12), sideCount:side.length}};
}

export { KIND_LABEL, KIND_CAT, STATE_LABEL, ROLE_LABEL, pieceState, systemGraph, systemLayout };
