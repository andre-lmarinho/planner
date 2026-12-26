import { CATALOG_VERSION } from '../catalog/version.js';
import { ECOSYSTEMS } from '../catalog/ecosystems.js';
import { T, tl } from '../catalog/tech.js';
import { CATEGORIES, APP_KINDS, frameworksFor, ecosForKind, SECTIONS, GROUPS } from '../catalog/taxonomy.js';
import { mainEco } from '../catalog/predicates.js';
import { QUESTIONS, Q_BY_ID } from '../catalog/questions.js';
import { STRATEGIES } from '../catalog/strategies.js';
import { REQUIREMENTS } from '../catalog/requirements.js';
import { DEFAULT } from '../configuration/defaults.js';
import { clone, esc, resolve } from '../shared/util.js';
import { applicable, availableOpts, normalize, appEcoLabel } from '../configuration/normalize.js';
import { C } from '../planner/units.js';
import { runPipeline, promptMarkdown } from '../pipeline.js';
import { FLOW_META } from '../flows/flows.js';
import { fingerprint } from '../generator/prompt.js';
import { NW, NH, RW, RH, archLayout, planLayout, FW, FHEAD, flowLayout } from './layout.js';
import { iconHTML, iconSVG } from './icons.js';
/* =========================================================================
   state + render
   ========================================================================= */
const STORAGE_KEY = 'bootstrap-planner.config.v3';
const LAYOUT_KEY = 'bootstrap-planner.layout.v1';
let config = (() => { try { const s = JSON.parse(localStorage.getItem(STORAGE_KEY)); if (s && Array.isArray(s.apps)) return normalize({...clone(DEFAULT), ...s}); } catch(_){} return normalize(clone(DEFAULT)); })();
const HASH = new URLSearchParams(location.hash.slice(1));
if (STRATEGIES[HASH.get('strategy')]) config.strategy = HASH.get('strategy');
let ui = {open:'product', lens: HASH.has('plan') ? 'plan' : HASH.has('flow') ? 'flow' : 'arch', flow: HASH.get('flow') || 'request'};
if (HASH.get('open')) ui.open = HASH.get('open');
let model = null;
let appSeq = 1 + Math.max(0, ...config.apps.map(a => +String(a.id).replace(/\D/g,'') || 0));
let reqSeq = 1 + Math.max(0, ...config.customRequirements.map(r => +String(r.id).replace(/\D/g,'') || 0));
document.getElementById('catalogVersion').textContent = 'catálogo v' + CATALOG_VERSION;

function compute(){
  model = runPipeline(config);
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(config)); } catch(_){}
}

function sectionStatus(sid){
  if (model.errs.some(x => x.s === sid)) return 'bad';
  if (model.an.gaps.some(g => g.s === sid)) return 'warn';
  return 'ok';
}
function optLabel(q, v){
  if (v === 'custom') return tl('custom:' + q.id) === 'Solução personalizada' ? 'Outro' : ((config.custom[q.id] || {}).name || 'Outro');
  const o = q.opts.find(o => o.v === v); return o ? (resolve(o.label, config) || tl(o.v)) : '—';
}
function sectionSummary(sid){
  const c = config;
  if (sid === 'product') return `${c.name} · ${c.requirements.length + c.customRequirements.length} requisitos`;
  if (sid === 'apps') return c.apps.map(a => `${a.name}:${a.framework === 'custom' ? ((a.custom || {}).name || 'outro') : tl(a.framework)}`).join(' · ') || 'nenhuma';
  if (sid === 'strategy') return `${STRATEGIES[c.strategy].label} · ${model.plan.prs ? model.plan.prs.length : 0} PR`;
  const qs = QUESTIONS.filter(q => q.s === sid && applicable(q, c));
  if (!qs.length) return 'não se aplica a estas apps';
  return qs.map(q => q.multi ? (c[q.id].map(v => optLabel(q, v)).join('+') || '—') : optLabel(q, c[q.id])).join(' · ');
}

/* ---------- decision rail ---------- */
const rail = document.getElementById('rail');
function optHTML(q, o){
  const on = q.multi ? config[q.id].includes(o.v) : config[q.id] === o.v;
  const label = resolve(o.label, config) || tl(o.v), desc = resolve(o.desc, config) || T(o.v).desc || '';
  const icon = o.v === 'custom' ? '<i class="ico mono custom" style="--mc:#9aa1ac">+</i>' : iconHTML(o.icon ? resolve(o.icon, config) : o.v);
  return `<button class="opt ${on ? 'on' : ''} ${o.v === 'none' ? 'none' : ''} ${o.v === 'undecided' ? 'undec' : ''} ${o.v === 'custom' ? 'custom' : ''} ${q.multi ? 'multi' : ''}" style="--c:${CATEGORIES[q.cat || 'found'].color}" data-${q.multi ? 'mq' : 'q'}="${q.id}" data-v="${o.v}"><b>${icon}<span>${esc(label)}</span></b><small>${esc(desc)}</small></button>`;
}
function customForm(attr, key, value, nameHint){
  const v = value || {};
  return `<div class="custom-form"><div class="cf-h">Não está no catálogo? Descreva a solução. Ela entra no prompt como escolha confirmada, com instrução de verificar antes de usar.</div>
    <input class="field sm" ${attr}="${key}" data-cf="name" placeholder="${esc(nameHint)}" value="${esc(v.name || '')}" spellcheck="false">
    <input class="field sm" ${attr}="${key}" data-cf="docs" placeholder="URL da documentação (opcional)" value="${esc(v.docs || '')}" spellcheck="false"></div>`;
}
function stratIcon(id){
  const r = (x,y,w,h,c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="none" stroke="${c}" stroke-width="1.4"/>`;
  const l = (x1,x2,y) => `<path d="M${x1} ${y}H${x2}" stroke="#5b6372" stroke-width="1.2"/>`;
  if (id === 'single') return `<svg viewBox="0 0 74 40">${r(4,4,66,32,'#ebe8e1')}${[0,1,2,3].map(i => `<rect x="${10+i*15}" y="14" width="10" height="12" rx="2" fill="#7aa7ff55"/>`).join('')}</svg>`;
  if (id === 'per-tech') return `<svg viewBox="0 0 74 40">${[0,1,2,3,4].map(i => r(2+i*14.5,13,10,14,['#4fd1b5','#7aa7ff','#c39bff','#ff7eb6','#ff9f5a'][i])).join('')}${[0,1,2,3].map(i => l(12+i*14.5,16.5+i*14.5,20)).join('')}</svg>`;
  return `<svg viewBox="0 0 74 40">${r(2,12,18,16,'#4fd1b5')}${r(28,4,18,14,'#7aa7ff')}${r(28,22,18,14,'#ff7eb6')}${r(54,12,18,16,'#b6e35a')}${l(20,28,11)}${l(20,28,29)}${l(46,54,11)}${l(46,54,29)}</svg>`;
}
function sectionBody(sid){
  const c = config, sec = SECTIONS.find(s => s.id === sid);
  let h = sec.why ? `<p class="sec-why">${sec.why}</p>` : '';
  if (sid === 'product'){
    h += `<div class="q"><div class="q-l"><span>Nome do projeto</span></div><input class="field" data-text="name" value="${esc(c.name)}"></div>`;
    h += `<div class="q"><div class="q-l"><span>Descrição</span></div><textarea class="field" rows="2" data-text="description">${esc(c.description)}</textarea></div>`;
    h += `<div class="q" data-qq="reqs"><div class="q-l"><span>Requisitos de negócio</span><span>→ moldam o mapa</span></div><div class="reqs">`;
    for (const r of REQUIREMENTS){
      const on = c.requirements.includes(r.id), st = on ? model.an.reqs.find(x => x.r.id === r.id) : null;
      const tag = !on ? '' : st && st.sat ? '<small class="ok">atendido</small>' : '<small class="gap">lacuna</small>';
      h += `<button class="req ${on ? 'on' : ''}" data-req="${r.id}"><span class="box"></span><span>${r.label}</span>${tag}</button>`;
    }
    for (const r of c.customRequirements) h += `<div class="req on free"><span class="box"></span><span>${esc(r.text)}</span><button class="x" data-rmreq="${r.id}" title="Remover">✕</button></div>`;
    h += `</div><div class="addreq"><input class="field sm" data-newreq placeholder="Requisito próprio (ex.: exportar relatórios em PDF)"><button class="btn" data-addreq="1">Adicionar</button></div></div>`;
  } else if (sid === 'apps'){
    h += `<div class="appl q" data-qq="apps">`;
    for (const a of c.apps){
      const k = APP_KINDS[a.kind];
      h += `<div class="approw" data-app="${a.id}"><div class="approw-h"><span class="kind" style="--kc:${k.color}">${k.label}</span><input data-appname="${a.id}" value="${esc(a.name)}" spellcheck="false" aria-label="Nome da aplicação"><button class="x" data-rm="${a.id}" title="Remover">✕</button></div>
        <div class="sublabel">Linguagem</div>
        <div class="seg">${ecosForKind(a.kind).map(x => `<button class="${a.eco === x ? 'on' : ''} ${x === 'other' ? 'customb' : ''}" data-eco="${a.id}" data-v="${x}" title="${esc(ECOSYSTEMS[x].hint || ECOSYSTEMS[x].label)}">${x === 'other' ? '<i class="ico mono custom" style="--mc:#9aa1ac">+</i>' : iconHTML(x)}${ECOSYSTEMS[x].label}</button>`).join('')}</div>
        ${a.eco === 'other' ? `<input class="field sm" data-appeco="${a.id}" placeholder="Qual linguagem? (ex.: Elixir, Swift, C++)" value="${esc(a.customEco || '')}" spellcheck="false">` : ''}
        <div class="sublabel">Framework</div>
        <div class="seg">${frameworksFor(a.kind, a.eco).map(f => `<button class="${a.framework === f ? 'on' : ''}" data-fw="${a.id}" data-v="${f}">${iconHTML(f)}${tl(f)}</button>`).join('')}<button class="customb ${a.framework === 'custom' ? 'on' : ''}" data-fw="${a.id}" data-v="custom"><i class="ico mono custom" style="--mc:#9aa1ac">+</i>Outro</button></div>
        ${a.framework === 'custom' ? customForm('data-appcustom', a.id, a.custom, 'Nome do framework (ex.: Phoenix)') : ''}</div>`;
    }
    h += `</div><div class="addrow">${Object.entries(APP_KINDS).map(([k, v]) => `<button data-add="${k}">+ ${v.label}</button>`).join('')}</div>`;
  } else if (sid === 'strategy'){
    h += `<div class="q strat" data-qq="strategy">${Object.entries(STRATEGIES).map(([k, v]) => `<button class="opt ${c.strategy === k ? 'on' : ''}" style="--c:#ebe8e1" data-strat="${k}">${stratIcon(k)}<span><b>${v.label}</b><small>${v.desc}</small></span></button>`).join('')}</div>`;
    if (model.plan.prs) h += `<div class="issue info">↳ Sempre <b>&nbsp;1 prompt&nbsp;</b>: ${model.plan.prs.length} PR${model.plan.prs.length > 1 ? 's' : ''} descritos dentro dele.</div>`;
  }
  const qs = QUESTIONS.filter(q => q.s === sid);
  for (const q of qs){
    if (!applicable(q, c)) continue;
    const ecoTag = q.eco ? iconHTML(q.eco) : '';
    h += `<div class="q" data-qq="${q.id}"><div class="q-l"><span>${ecoTag}${q.label}${q.multi ? ' <i style="color:var(--dim);font-style:normal">(vários)</i>' : ''}</span><span>${q.id}</span></div>${q.hint ? `<div class="q-h">${q.hint}</div>` : ''}<div class="opts">${availableOpts(q, c).map(o => optHTML(q, o)).join('')}</div>${c[q.id] === 'custom' ? customForm('data-custom', q.id, c.custom[q.id], 'Nome da solução') : ''}</div>`;
  }
  if (qs.length && !qs.some(q => applicable(q, c))) h += `<div class="issue info">Nada aqui se aplica às aplicações atuais.</div>`;
  for (const er of model.errs.filter(x => x.s === sid)) h += `<div class="issue bad">⛔ <span>${esc(er.msg)}${er.fix && er.fix.s !== sid ? ` <button data-go="${er.fix.s}" data-gk="${er.fix.k || ''}">resolver →</button>` : ''}</span></div>`;
  for (const g of model.an.gaps.filter(x => x.s === sid)) h += `<div class="issue warn">◌ <span><b>${g.label}:</b> ${g.hint}</span></div>`;
  return h;
}
function renderRail(){
  const done = SECTIONS.filter(s => sectionStatus(s.id) === 'ok').length;
  document.getElementById('dockRailCount').textContent = `${done}/${SECTIONS.length}`;
  let lastG = null;
  let html = `<div class="rail-head"><h2>Decisões</h2><span>${done}/${SECTIONS.length} resolvidas</span><button class="iconbtn" data-collapse="rail" title="Ocultar decisões ( [ )"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M10 3L5 8l5 5"/></svg></button></div>`;
  SECTIONS.forEach((s, i) => {
    if (s.group !== lastG){ html += `<div class="grp ${s.group === 'glue' ? 'glue' : ''}">${GROUPS[s.group]}</div>`; lastG = s.group; }
    html += `<div class="sec ${ui.open === s.id ? 'open' : ''} ${s.group === 'glue' ? 'glue' : ''}" data-sec="${s.id}">
      <button class="sec-h" data-toggle="${s.id}"><span class="sec-n">${i+1}</span><span style="min-width:0"><span class="sec-t">${s.label}</span><span class="sec-s">${esc(sectionSummary(s.id))}</span></span><span class="dot ${sectionStatus(s.id)}"></span></button>
      <div class="sec-b">${ui.open === s.id ? sectionBody(s.id) : ''}</div></div>`;
  });
  const top = rail.scrollTop;
  rail.innerHTML = html;
  rail.scrollTop = top;
}
function addCustomRequirement(){
  const input = rail.querySelector('[data-newreq]'); const text = input && input.value.trim(); if (!text) return;
  config.customRequirements.push({id:'r'+(reqSeq++), text}); update();
  requestAnimationFrame(() => { const i = rail.querySelector('[data-newreq]'); if (i) i.focus(); });
}
rail.addEventListener('click', ev => {
  const t = ev.target.closest('button'); if (!t) return;
  if (t.dataset.collapse) return togglePanel(t.dataset.collapse);
  if (t.dataset.toggle){ ui.open = ui.open === t.dataset.toggle ? null : t.dataset.toggle; renderRail(); return; }
  if (t.dataset.go) return focusQuestion(t.dataset.go, t.dataset.gk || null);
  if (t.dataset.q){ config[t.dataset.q] = t.dataset.v; return update(); }
  if (t.dataset.mq){ const k = t.dataset.mq, v = t.dataset.v; config[k] = config[k].includes(v) ? config[k].filter(x => x !== v) : config[k].concat(v); return update(); }
  if (t.dataset.req){ const r = t.dataset.req; config.requirements = config.requirements.includes(r) ? config.requirements.filter(x => x !== r) : config.requirements.concat(r); return update(); }
  if (t.dataset.addreq) return addCustomRequirement();
  if (t.dataset.rmreq){ config.customRequirements = config.customRequirements.filter(r => r.id !== t.dataset.rmreq); return update(); }
  if (t.dataset.eco){ const a = config.apps.find(x => x.id === t.dataset.eco); a.eco = t.dataset.v; a.framework = frameworksFor(a.kind, a.eco)[0] || 'custom'; return update(); }
  if (t.dataset.fw){ config.apps.find(a => a.id === t.dataset.fw).framework = t.dataset.v; return update(); }
  if (t.dataset.rm){ config.apps = config.apps.filter(a => a.id !== t.dataset.rm); return update(); }
  if (t.dataset.add){
    const k = t.dataset.add, base = APP_KINDS[k].name;
    let name = base, i = 2; while (config.apps.some(a => a.name === name)) name = base + '-' + i++;
    if (config.layout === 'single' && config.apps.length) config.layout = 'monorepo';
    const eco = k === 'worker' ? mainEco(config) : k === 'mobile' ? 'ts' : (config.apps.find(a => a.kind === k) || {}).eco || 'ts';
    config.apps.push({id:'a'+(appSeq++), name, kind:k, eco, framework:frameworksFor(k, eco)[0] || 'custom'}); return update();
  }
  if (t.dataset.strat){ config.strategy = t.dataset.strat; ui.lens = 'plan'; return update(); }
});
rail.addEventListener('input', ev => {
  const t = ev.target, d = t.dataset;
  if (d.text){ config[d.text] = t.value; update({keepRail:true}); }
  else if (d.appname){ config.apps.find(a => a.id === d.appname).name = t.value.trim().toLowerCase(); update({keepRail:true}); }
  else if (d.appeco){ config.apps.find(a => a.id === d.appeco).customEco = t.value; update({keepRail:true}); }
  else if (d.custom){ config.custom[d.custom] = {...(config.custom[d.custom] || {}), [d.cf]: t.value}; update({keepRail:true}); }
  else if (d.appcustom){ const a = config.apps.find(x => x.id === d.appcustom); a.custom = {...(a.custom || {}), [d.cf]: t.value}; update({keepRail:true}); }
});
rail.addEventListener('change', ev => { const d = ev.target.dataset; if (d.appname || d.text || d.custom || d.appcustom || d.appeco) renderRail(); });
rail.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.dataset.newreq !== undefined){ ev.preventDefault(); addCustomRequirement(); } });

function focusQuestion(sid, key){
  if (!layout.railOpen) togglePanel('rail', true);
  ui.open = sid; renderRail();
  requestAnimationFrame(() => {
    const el = key ? rail.querySelector(`[data-app="${key}"]`) || rail.querySelector(`[data-qq="${key}"]`) : rail.querySelector(`[data-sec="${sid}"]`);
    if (!el) return; el.scrollIntoView({block:'center', behavior:'smooth'});
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  });
}
function focusRef(id){
  const u = model.units.find(x => x.id === id);
  if (u){ if (u.cat === 'app') return focusQuestion('apps', u.app.id); if (!u.q) return focusQuestion('apps', 'apps'); return focusQuestion(Q_BY_ID[u.q].s, u.q); }
  const gp = model.an.gaps.find(x => x.id === id);
  if (gp) return focusQuestion(gp.s, gp.q || (gp.s === 'apps' ? 'apps' : 'reqs'));
  if (id.startsWith('req:')) return focusQuestion('product', 'reqs');
}

/* ---------- side panels: resize, collapse ---------- */
const main = document.getElementById('main');
let layout = {railW:340, promptW:460, railOpen:true, promptOpen:true};
try { Object.assign(layout, JSON.parse(localStorage.getItem(LAYOUT_KEY)) || {}); } catch(_){}
if (innerWidth < 1240 && !localStorage.getItem(LAYOUT_KEY)) layout.promptOpen = false;
const DOCK = 44, LIMITS = {rail:[260, 600], prompt:[340, 900]};
function applyLayout(){
  main.style.setProperty('--railW', (layout.railOpen ? layout.railW : DOCK) + 'px');
  main.style.setProperty('--promptW', (layout.promptOpen ? layout.promptW : DOCK) + 'px');
  main.classList.toggle('rail-collapsed', !layout.railOpen);
  main.classList.toggle('prompt-collapsed', !layout.promptOpen);
  try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)); } catch(_){}
}
function togglePanel(which, open){
  const k = which + 'Open'; layout[k] = open === undefined ? !layout[k] : open;
  applyLayout(); setTimeout(refit, 380);
}
let resizing = null;
document.querySelectorAll('.gutter').forEach(g => {
  g.addEventListener('mousedown', ev => { ev.preventDefault(); resizing = g.dataset.gutter; g.classList.add('active'); main.classList.add('resizing'); });
  g.addEventListener('dblclick', () => togglePanel(g.dataset.gutter));
});
addEventListener('mousemove', ev => {
  if (!resizing) return;
  const r = main.getBoundingClientRect();
  const w = resizing === 'rail' ? ev.clientX - r.left : r.right - ev.clientX;
  const [min, max] = LIMITS[resizing];
  if (w < min * 0.6) layout[resizing + 'Open'] = false;
  else { layout[resizing + 'Open'] = true; layout[resizing + 'W'] = Math.round(Math.min(max, Math.max(min, w))); }
  applyLayout(); refit();
});
addEventListener('mouseup', () => {
  if (!resizing) return;
  document.querySelectorAll('.gutter.active').forEach(g => g.classList.remove('active'));
  main.classList.remove('resizing'); resizing = null; refit();
});
document.querySelectorAll('[data-dock]').forEach(b => b.addEventListener('click', () => togglePanel(b.dataset.dock, true)));
document.querySelectorAll('#promptPanel [data-collapse]').forEach(b => b.addEventListener('click', () => togglePanel(b.dataset.collapse)));
applyLayout();

/* ---------- canvas ---------- */
const SVGNS = 'http://www.w3.org/2000/svg';
const svg = document.getElementById('cv'), scene = document.getElementById('scene'), viewport = document.getElementById('viewport');
const gN = document.getElementById('gNodes'), gE = document.getElementById('gEdges'), gB = document.getElementById('gBoxes');
const gA = document.getElementById('gArch'), gP = document.getElementById('gPlan'), gF = document.getElementById('gFlow');
const stage = document.getElementById('stage');
const mk = (tag, attrs) => { const el = document.createElementNS(SVGNS, tag); for (const k in attrs) el.setAttribute(k, attrs[k]); return el; };
const nodeEls = new Map(), edgeEls = new Map(), boxEls = new Map();
let current = {pos:new Map()};

function graphNodes(){
  const N = [];
  const errRefs = new Set(model.errs.map(x => x.ref).filter(Boolean));
  for (const r of model.an.reqs) N.push({id:'req:'+r.r.id, kind:'req', cat:'req', label:r.r.label, w:RW, h:RH, ok:!!r.sat, r:r.r});
  for (const f of model.an.free) N.push({id:'req:free:'+f.id, kind:'req', cat:'req', label:f.text, w:RW, h:RH, ok:'free', free:f});
  for (const u of model.units) N.push({id:u.id, kind:'unit', cat:u.cat, label:u.label, sub:u.sub, w:NW, h:NH, u, err:errRefs.has(u.id), icon:u.icon || u.tech, custom:u.custom});
  for (const g of model.an.gaps) N.push({id:g.id, kind:'gap', cat:'gap', band:g.band, label:g.label, sub:'decisão pendente', w:NW, h:NH, g});
  return N;
}
function graphEdges(lens){
  const E = [], red = model.plan.unitDirect || new Map(), vis = lens === 'arch';
  for (const u of model.units){
    for (const d of (red.get(u.id) || u.deps)) E.push({id:`d:${u.id}>${d}`, a:u.id, b:d, k:'dep', vis});
    for (const d of (u.uses || [])) E.push({id:`u:${d}>${u.id}`, a:d, b:u.id, k:'uses', vis});
  }
  for (const r of model.an.reqs){
    if (r.sat) r.sat.forEach(s => E.push({id:`r:${r.r.id}>${s}`, a:'req:'+r.r.id, b:s, k:'req', vis}));
    else E.push({id:`g:${r.r.id}`, a:'req:'+r.r.id, b:'gap:'+r.r.id, k:'gapl', vis});
  }
  return E;
}
function edgePath(A, B, ka, kb){
  const dx = B.x - A.x, dy = B.y - A.y;
  if (Math.abs(dx) > Math.abs(dy) * 1.6){
    const s = Math.sign(dx) || 1, x1 = A.x + s*ka.w/2, x2 = B.x - s*kb.w/2, mx = (x1+x2)/2;
    return `M ${x1} ${A.y} C ${mx} ${A.y}, ${mx} ${B.y}, ${x2} ${B.y}`;
  }
  const s = Math.sign(dy) || 1, y1 = A.y + s*ka.h/2, y2 = B.y - s*kb.h/2, my = (y1+y2)/2;
  return `M ${A.x} ${y1} C ${A.x} ${my}, ${B.x} ${my}, ${B.x} ${y2}`;
}
const trunc = (s, n) => s.length > n ? s.slice(0, n-1) + '…' : s;

function buildNodeEl(){
  const g = mk('g', {class:'n'});
  g.append(mk('rect', {class:'body'}), mk('rect', {class:'acc'}), mk('text', {class:'kick'}), mk('text', {class:'ttl'}), mk('text', {class:'sub'}), mk('circle', {class:'st', r:3.5}), mk('g', {class:'icon'}));
  return g;
}
function paintNode(g, n){
  g.dataset.id = n.id;
  g.setAttribute('class', `n ${n.kind}${n.err ? ' err' : ''}${n.custom ? ' custom' : ''}`);
  const [body, acc, kick, ttl, sub, st, icon] = g.children;
  const color = CATEGORIES[n.cat].color;
  Object.entries({x:-n.w/2, y:-n.h/2, width:n.w, height:n.h, rx: n.kind === 'req' ? 21 : 10}).forEach(([k, v]) => body.setAttribute(k, v));
  const iconKey = n.kind === 'unit' ? String(n.icon) + (n.custom ? tl(n.icon) : '') : '';
  if (icon.dataset.key !== iconKey){ icon.innerHTML = n.kind === 'unit' ? iconSVG(n.icon, n.w/2 - 25, -n.h/2 + 9, 15) : ''; icon.dataset.key = iconKey; }
  if (n.kind === 'req'){
    const free = n.ok === 'free';
    body.setAttribute('stroke', free ? '#7aa7ff55' : n.ok ? '#e9dfc666' : '#f5c04a88');
    body.setAttribute('stroke-dasharray', free ? '4 3' : '');
    acc.setAttribute('width', 0); kick.textContent = ''; sub.textContent = '';
    const words = n.label.split(' '), lines = [''];
    for (const w of words){ const cur = lines[lines.length-1]; if ((cur + ' ' + w).trim().length > 22 && cur) lines.push(w); else lines[lines.length-1] = (cur + ' ' + w).trim(); }
    const ls = lines.slice(0, 2); if (lines.length > 2) ls[1] = trunc(ls[1] + '…', 22);
    ttl.setAttribute('x', -n.w/2 + 26); ttl.setAttribute('y', ls.length > 1 ? -2 : 4);
    ttl.innerHTML = ls.map((l, i) => `<tspan x="${-n.w/2 + 26}" dy="${i ? 13 : 0}">${esc(l)}</tspan>`).join('');
    st.setAttribute('cx', -n.w/2 + 15); st.setAttribute('cy', 0); st.setAttribute('fill', free ? '#7aa7ff' : n.ok ? '#5fd38d' : '#f5c04a'); st.setAttribute('r', 3.5);
    return;
  }
  st.setAttribute('r', 0);
  body.removeAttribute('stroke-dasharray');
  if (n.kind === 'unit') body.setAttribute('stroke', color + '55'); else body.removeAttribute('stroke');
  Object.entries({x:-n.w/2, y:-n.h/2 + 10, width:3, height:n.h - 20, rx:1.5, fill:color}).forEach(([k, v]) => acc.setAttribute(k, v));
  kick.setAttribute('x', -n.w/2 + 14); kick.setAttribute('y', -n.h/2 + 17);
  kick.textContent = n.kind === 'gap' ? '◌ pendente' : n.cat === 'app' ? `${APP_KINDS[n.u.kind].label} · ${n.u.eco === 'other' ? 'outra' : ECOSYSTEMS[n.u.eco].label}` : n.custom ? `${CATEGORIES[n.cat].label} · próprio` : CATEGORIES[n.cat].label;
  ttl.setAttribute('x', -n.w/2 + 14); ttl.setAttribute('y', 5); ttl.textContent = trunc(n.label, 21);
  sub.setAttribute('x', -n.w/2 + 14); sub.setAttribute('y', n.h/2 - 10); sub.textContent = n.sub ? trunc(n.sub, 26) : '';
}

/* user zoom/pan on top of the automatic framing */
let view = {k:1, x:0, y:0};
const applyView = () => viewport.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.k})`);
const resetView = () => { view = {k:1, x:0, y:0}; applyView(); };
function zoomAt(f, cx, cy){
  const k = Math.min(4, Math.max(.35, view.k * f)); f = k / view.k;
  view.x = cx - (cx - view.x) * f; view.y = cy - (cy - view.y) * f; view.k = k; applyView();
}
svg.addEventListener('wheel', ev => { ev.preventDefault(); const r = svg.getBoundingClientRect(); zoomAt(Math.exp(-ev.deltaY * 0.0015), ev.clientX - r.left, ev.clientY - r.top); }, {passive:false});
let drag = null;
svg.addEventListener('mousedown', ev => { if (ev.button !== 0 || ev.target.closest('.n,.fchip,.box,.arc,.rail-r')) return; drag = {x:ev.clientX, y:ev.clientY, vx:view.x, vy:view.y}; stage.classList.add('dragging'); });
addEventListener('mousemove', ev => { if (!drag) return; view.x = drag.vx + ev.clientX - drag.x; view.y = drag.vy + ev.clientY - drag.y; applyView(); });
addEventListener('mouseup', () => { drag = null; stage.classList.remove('dragging'); });
svg.addEventListener('dblclick', ev => { if (!ev.target.closest('.n,.fchip')) resetView(); });
document.querySelector('.zoom').addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  if (b.dataset.z === 'fit') return resetView();
  zoomAt(b.dataset.z === 'in' ? 1.25 : 0.8, svg.clientWidth/2, svg.clientHeight/2);
});

let lastBounds = null, lastLens = null, lastFlow = null;
function fit(bounds){
  const W = svg.clientWidth, H = svg.clientHeight; if (!W || !H || !bounds) return;
  const padX = 56, top = lastLens === 'flow' ? 100 : 64, bottom = 64;
  const bw = Math.max(1, bounds.maxX - bounds.minX), bh = Math.max(1, bounds.maxY - bounds.minY);
  const s = Math.min((W - padX*2)/bw, (H - top - bottom)/bh, 1.15);
  const tx = W/2 - s*(bounds.minX + bw/2), ty = top + (H - top - bottom)/2 - s*(bounds.minY + bh/2);
  scene.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
}
const refit = () => fit(lastBounds);

function renderFlowbar(){
  const fb = document.getElementById('flowbar');
  const ids = new Set(model.flows.map(f => f.id));
  if (!ids.has(ui.flow)) ui.flow = model.flows[0] ? model.flows[0].id : 'request';
  fb.innerHTML = Object.entries(FLOW_META).map(([id, m]) => `<button data-flow="${id}" class="${ui.flow === id ? 'on' : ''}" ${ids.has(id) ? '' : 'disabled title="Não se aplica a esta arquitetura"'}>${m.label}</button>`).join('');
}
document.getElementById('flowbar').addEventListener('click', ev => {
  const b = ev.target.closest('button[data-flow]'); if (!b || b.disabled) return;
  ui.flow = b.dataset.flow; setFocus(null); tip.classList.remove('on'); renderCanvas();
});

function renderCanvas(){
  const planOk = !!model.plan.prs;
  const lens = ui.lens === 'plan' && !planOk ? 'arch' : ui.lens;
  renderFlowbar();
  if (lens !== lastLens || (lens === 'flow' && ui.flow !== lastFlow)) resetView();
  lastLens = lens; lastFlow = ui.flow;
  stage.classList.toggle('arch', lens === 'arch');
  stage.classList.toggle('flow', lens === 'flow');
  document.querySelectorAll('#lens button').forEach(b => b.classList.toggle('on', b.dataset.lens === ui.lens));
  const nodes = graphNodes(), byId = new Map(nodes.map(n => [n.id, n]));
  const A = archLayout(nodes);
  const L = lens === 'plan' ? planLayout(nodes, model.plan) : null;
  const pos = new Map(), vis = new Map();
  for (const n of nodes){
    if (lens === 'arch'){ pos.set(n.id, A.pos.get(n.id)); vis.set(n.id, 1); }
    else if (lens === 'flow' || n.kind === 'req'){ pos.set(n.id, current.pos.get(n.id) || A.pos.get(n.id)); vis.set(n.id, 0); }
    else { pos.set(n.id, L.pos.get(n.id)); vis.set(n.id, 1); }
  }
  for (const [id, el] of nodeEls) if (!byId.has(id)){ el.style.opacity = 0; el.style.pointerEvents = 'none'; nodeEls.delete(id); setTimeout(() => el.remove(), 500); }
  for (const n of nodes){
    let el = nodeEls.get(n.id), fresh = false;
    if (!el){ el = buildNodeEl(); fresh = true; nodeEls.set(n.id, el); gN.appendChild(el); }
    paintNode(el, n);
    const p = pos.get(n.id);
    if (fresh){ el.style.transition = 'none'; el.style.transform = `translate(${p.x}px, ${p.y}px) scale(.85)`; el.style.opacity = 0; void el.getBBox(); el.style.transition = ''; }
    requestAnimationFrame(() => { el.style.transform = `translate(${p.x}px, ${p.y}px)`; el.style.opacity = vis.get(n.id); el.style.pointerEvents = vis.get(n.id) ? '' : 'none'; });
  }
  const edges = graphEdges(lens).filter(e => byId.has(e.a) && byId.has(e.b));
  const eIds = new Set(edges.map(e => e.id));
  for (const [id, el] of edgeEls) if (!eIds.has(id)){ el.style.opacity = 0; edgeEls.delete(id); setTimeout(() => el.remove(), 500); }
  for (const e of edges){
    let el = edgeEls.get(e.id), fresh = false;
    if (!el){ el = mk('path', {}); fresh = true; edgeEls.set(e.id, el); gE.appendChild(el); }
    el.setAttribute('class', `e ${e.k}`); el.dataset.a = e.a; el.dataset.b = e.b;
    const d = edgePath(pos.get(e.a), pos.get(e.b), byId.get(e.a), byId.get(e.b));
    if (fresh){ el.style.transition = 'none'; el.style.d = `path("${d}")`; el.setAttribute('d', d); el.style.opacity = 0; void el.getBBox(); el.style.transition = ''; }
    requestAnimationFrame(() => { el.style.d = `path("${d}")`; el.setAttribute('d', d); el.style.opacity = e.vis ? .9 : 0; });
  }
  const boxes = L ? L.boxes : [];
  const bIds = new Set(boxes.map(b => b.id)), bById = new Map(boxes.map(b => [b.id, b]));
  for (const [id, el] of boxEls) if (!bIds.has(id)){ el.style.opacity = 0; boxEls.delete(id); setTimeout(() => el.remove(), 450); }
  for (const b of boxes){
    let el = boxEls.get(b.id), fresh = false;
    const color = b.p.cat ? CATEGORIES[b.p.cat].color : '#ebe8e1';
    if (!el){
      el = mk('g', {class:'box'}); fresh = true; el.dataset.pr = b.id;
      el.append(mk('rect', {class:'frame', rx:14}), mk('text', {class:'pnum'}), mk('text', {class:'ptitle'}), mk('text', {class:'pmeta'}));
      boxEls.set(b.id, el); gB.appendChild(el); el.style.opacity = 0;
    }
    const [fr, num, ttl, meta] = el.children;
    fr.style.x = b.x+'px'; fr.style.y = b.y+'px'; fr.style.width = b.w+'px'; fr.style.height = b.h+'px';
    if (fresh){ fr.setAttribute('x', b.x); fr.setAttribute('y', b.y); fr.setAttribute('width', b.w); fr.setAttribute('height', b.h); }
    fr.setAttribute('stroke', color + '88');
    const single = model.plan.prs.length === 1;
    num.setAttribute('x', b.x + 14); num.setAttribute('y', b.y + 22); num.setAttribute('fill', color); num.textContent = single ? 'PR ÚNICO' : `PR ${b.p.n}`;
    const nw = (single ? 8 : String(b.p.n).length + 3) * 7.2 + 22;
    ttl.setAttribute('x', b.x + nw); ttl.setAttribute('y', b.y + 22); ttl.textContent = trunc(b.p.title, Math.floor((b.w - nw - 10)/7));
    meta.setAttribute('x', b.x + 14); meta.setAttribute('y', b.y + 37);
    meta.textContent = b.p.direct.length ? '↳ depois de ' + b.p.direct.map(d => 'PR ' + model.plan.pById.get(d).n).join(', ') : (single ? `${b.p.units.length} etapas, em ordem` : '● ponto de partida');
    el.style.transitionDelay = fresh ? '.25s' : '0s';
    requestAnimationFrame(() => { el.style.opacity = 1; });
  }
  gB.querySelectorAll('.prE').forEach(x => x.remove());
  for (const b of boxes) for (const d of b.p.direct){
    const s = bById.get(d); if (!s) continue;
    const x1 = s.x + s.w/2, y1 = s.y + s.h, x2 = b.x + b.w/2, y2 = b.y - 4, my = (y1+y2)/2;
    const p = mk('path', {class:'e pr prE', d:`M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`, 'marker-end':'url(#arr)'});
    p.style.opacity = 0; gB.insertBefore(p, gB.firstChild); setTimeout(() => p.style.opacity = .9, 380);
  }
  if (lens === 'arch'){
    const G = A.guides;
    gA.innerHTML = G.bands.map((b, i) => `${b.glue ? `<rect class="glueband" x="${G.left - 50}" y="${b.top}" width="${G.right - G.left + 100}" height="${b.bottom - b.top}" rx="16"/>` : ''}${i && !b.glue && !G.bands[i-1].glue ? `<line x1="${G.left}" x2="${G.right}" y1="${G.bands[i-1].sep}" y2="${G.bands[i-1].sep}"/>` : ''}<text class="${b.glue ? 'glue' : ''}" x="${G.left}" y="${b.y}">${b.label}</text>`).join('') +
      (G.sideCount ? `<text x="${G.side}" y="${G.sideTop}">Qualidade & entrega</text><line x1="${G.side - 35}" x2="${G.side - 35}" y1="${G.sideTop - 10}" y2="${G.sideBottom}"/>` : '');
  }
  if (lens === 'plan') gP.innerHTML = L.rows.filter(r => r.label).map(r => `<text x="${r.labelOnly ? r.left : L.minLeft - 24}" y="${r.labelOnly ? r.y : r.y + 22}" ${r.labelOnly ? '' : 'text-anchor="end"'} ${r.gap ? 'style="fill:#a08a4f"' : ''}>${r.label}</text>`).join('');
  gA.style.opacity = lens === 'arch' ? 1 : 0; gP.style.opacity = lens === 'plan' ? 1 : 0;
  const flow = model.flows.find(f => f.id === ui.flow);
  const FB = renderFlow(lens === 'flow' ? flow : null);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  if (lens === 'flow') ({minX, minY, maxX, maxY} = FB);
  else {
    for (const n of nodes){ if (!vis.get(n.id)) continue; const p = pos.get(n.id); minX = Math.min(minX, p.x-n.w/2); maxX = Math.max(maxX, p.x+n.w/2); minY = Math.min(minY, p.y-n.h/2); maxY = Math.max(maxY, p.y+n.h/2); }
    for (const b of boxes){ minX = Math.min(minX, b.x); maxX = Math.max(maxX, b.x+b.w); minY = Math.min(minY, b.y); maxY = Math.max(maxY, b.y+b.h); }
    if (lens === 'arch'){ minY -= 30; minX = Math.min(minX, A.guides.left - 50); maxX = Math.max(maxX, A.guides.right + 50); }
    else minX = Math.min(minX, L.minLeft - 110);
  }
  lastBounds = {minX, minY, maxX, maxY};
  fit(lastBounds);
  current = {pos};
  renderHud(lens);
}

/* ---------- flow lens ---------- */
const KIND = {cache:{color:'#5fd38d', glyph:'↺'}, auth:{color:'#ff8b8b', glyph:'⛨'}, guard:{color:'#f5c04a', glyph:'◆'}, err:{color:'#ff7eb6', glyph:'!'}, info:{color:'#8b919c', glyph:'·'}};
function renderFlow(flow){
  gF.style.opacity = flow ? 1 : 0; gF.style.pointerEvents = flow ? '' : 'none';
  if (!flow){ gF.innerHTML = ''; return null; }
  const st = flowLayout(flow).st;
  if (!st.length){ gF.innerHTML = ''; return {minX:0, minY:0, maxX:100, maxY:100}; }
  const sync = st.filter(s => !s.async), asyncS = st.filter(s => s.async);
  const port = s => s.y + 33;
  const RQ = -34, RS = -52;
  const y0 = port(sync[0]), yN = port(sync[sync.length-1]);
  let h = '';
  h += `<path class="fl-fwd" d="M ${RQ} ${y0} L ${RQ} ${yN}" marker-end="url(#arrB)"/>`;
  if (flow.returns) h += `<path class="fl-back" d="M ${RS} ${yN} L ${RS} ${y0 + 6}" marker-end="url(#arrS)"/>`;
  h += `<text class="fl-lbl" x="${RQ - 4}" y="-12" fill="#7aa7ff">${flow.fwd}</text>`;
  if (flow.returns) h += `<text class="fl-lbl" x="${RS - 10}" y="-12" text-anchor="end" fill="#6b717c">${flow.back}</text>`;
  if (asyncS.length) h += `<path class="fl-async" d="M ${RQ} ${yN} L ${RQ} ${port(asyncS[asyncS.length-1])}"/>`;
  // one early-answer arc and one rejection arc per station, codes grouped, curving back to the start
  const arcs = [];
  st.forEach((s, si) => { if (s.async || si === 0) return;
    const hits = s.chips.filter(ch => ch.hit), rejs = s.chips.filter(ch => ch.code);
    if (hits.length) arcs.push({y:port(s) - 4, cls:'fl-hit', label:hits.map(c => c.hit).join(' · '), color:'#5fd38d', ref:hits.map(c => c.ref).join(' '), marker:'arrG', dy:-6});
    if (rejs.length) arcs.push({y:port(s) + 4, cls:'fl-rej', label:[...new Set(rejs.map(c => c.code))].join(' '), color:'#ff6b6b', ref:rejs.map(c => c.ref).join(' '), marker:'arrR', dy:14});
  });
  let reach = 60;
  arcs.forEach((a, k) => {
    const r = 30 + k * 16; reach = Math.max(reach, r + 20); a.xr = RS - r;
    h += `<path class="${a.cls} arc" data-ref="${a.ref}" d="M ${RS} ${a.y} C ${a.xr} ${a.y}, ${a.xr} ${y0}, ${RS - 7} ${y0}" marker-end="url(#${a.marker})"/>`;
    h += `<text class="fl-lbl" x="${RS - 6}" y="${a.y + a.dy}" text-anchor="end" fill="${a.color}">${esc(a.label)}</text>`;
  });
  reach = Math.max(reach, ...arcs.map(a => a.label.length * 6.2 + 6));
  for (const s of st){
    const py = port(s);
    h += `<line x1="${RQ}" x2="0" y1="${py}" y2="${py}" stroke="${s.async ? '#5cc8ff66' : '#7aa7ff66'}" stroke-width="1.4" ${s.async ? 'stroke-dasharray="3 4"' : ''}/>`;
    h += `<circle class="fl-port" cx="${RQ}" cy="${py}" r="5" ${s.async ? 'style="stroke:#5cc8ff"' : ''}/>`;
    h += `<rect class="fcard ${s.async ? 'async' : ''}" x="0" y="${s.y}" width="${FW}" height="${s.h}" rx="12"/>`;
    h += `<text class="fk" x="16" y="${s.y + 22}">${esc(s.kicker)}</text><text class="ft" x="16" y="${s.y + 41}">${esc(trunc(s.label, 17))}</text><text class="fs" x="16" y="${s.y + 57}">${esc(trunc(s.sub || '', 25))}</text>`;
    if (s.icon) h += iconSVG(s.icon, FHEAD - 34, s.y + 12, 16);
    if (!s.chips.length) h += `<text class="fempty" x="${FHEAD}" y="${s.y + 37}">— apenas repassa</text>`;
    for (const ch of s.chips){
      const K = KIND[ch.kind];
      h += `<g class="fchip" data-ref="${ch.ref}" data-detail="${esc(ch.detail)}" data-label="${esc(ch.label)}"><rect x="${ch.x}" y="${s.y + ch.y}" width="${ch.w}" height="26" rx="7" stroke="${K.color}55"/><text class="ic" x="${ch.x + 10}" y="${s.y + ch.y + 17}" fill="${K.color}">${K.glyph}</text><text x="${ch.x + 24}" y="${s.y + ch.y + 17}">${esc(ch.label)}</text></g>`;
    }
  }
  let rx = FW + 34;
  const top = st[0].y, bot = st[st.length-1].y + st[st.length-1].h;
  flow.rails.forEach((r, ri) => {
    h += `<rect class="rail-r" x="${rx}" y="${top}" width="116" height="${bot - top}" rx="12" data-ref="${r.refs.join(' ')}"/>`;
    h += `<text class="rail-t" x="${rx + 12}" y="${top + 22}">${r.label}</text>`;
    r.values.forEach((v, i) => h += `<text class="rail-v" x="${rx + 12}" y="${top + 42 + i*17}">${esc(v)}</text>`);
    for (const s of st) h += `<line class="fl-tap" x1="${ri ? rx - 14 : FW}" x2="${rx}" y1="${port(s)}" y2="${port(s)}"/><circle cx="${rx}" cy="${port(s)}" r="2.5" fill="#8b919c"/>`;
    rx += 128;
  });
  const path = flow.returns ? `M ${RQ} ${y0} L ${RQ} ${yN} L ${RS} ${yN} L ${RS} ${y0}` : `M ${RQ} ${y0} L ${RQ} ${asyncS.length ? port(asyncS[asyncS.length-1]) : yN}`;
  const dur = 2.4 + (yN - y0) / 240;
  for (let i = 0; i < 3; i++) h += `<circle class="pk" r="4"><animateMotion dur="${dur.toFixed(2)}s" begin="${(i * dur/3).toFixed(2)}s" repeatCount="indefinite" path="${path}"/></circle>`;
  const hit = arcs.find(a => a.cls === 'fl-hit'), rej = arcs.find(a => a.cls === 'fl-rej');
  const arcPacket = (a, cls, begin) => `<circle class="pk ${cls}" r="3.5"><animateMotion dur="${(dur*0.8).toFixed(2)}s" begin="${begin}s" repeatCount="indefinite" path="M ${RQ} ${y0} L ${RQ} ${a.y} L ${RS} ${a.y} C ${a.xr} ${a.y}, ${a.xr} ${y0}, ${RS - 7} ${y0}"/></circle>`;
  if (hit) h += arcPacket(hit, 'hit', 0.7);
  if (rej) h += arcPacket(rej, 'rej', 1.5);
  gF.innerHTML = h;
  return {minX: RS - reach - 10, minY: -28, maxX: rx - 14, maxY: bot + 10};
}

function renderHud(lens){
  const m = model;
  let items = '';
  if (lens === 'arch') items = [['req','Requisito'],['app','Aplicação'],['runtime','A liga'],['data','Dados & acesso'],['integ','Integração'],['found','Fundação'],['qual','Qualidade'],['deliv','Entrega']].map(([k, l]) => `<span><i style="background:${CATEGORIES[k].color}"></i>${l}</span>`).join('') + `<span><i class="dash"></i>Pendente</span>`;
  else if (lens === 'flow') items = `<span><i class="ln" style="background:#7aa7ff"></i>fluxo</span><span><i class="ln" style="background:#5fd38d"></i>resposta antecipada</span><span><i class="ln" style="background:#ff6b6b"></i>rejeição</span>` +
    Object.entries({cache:'cache',auth:'identidade',guard:'proteção',err:'erros'}).map(([k, l]) => `<span><b style="color:${KIND[k].color};font-family:var(--mono)">${KIND[k].glyph}</b>${l}</span>`).join('');
  else if (m.plan.prs) items = `<span>${STRATEGIES[config.strategy].label}</span><span style="color:var(--text)">${m.plan.prs.length} PR${m.plan.prs.length > 1 ? 's' : ''}</span><span>${m.units.length} unidades</span><span>${Math.max(...m.plan.prs.map(p => p.level))+1} etapa(s)</span><span style="color:var(--ok)">→ 1 prompt</span>`;
  document.getElementById('hud').innerHTML = items;
  document.getElementById('exclusions').innerHTML = m.an.ex.length ? `<h4>Excluído explicitamente</h4><div>${m.an.ex.map(x => `<span>${x.label}</span>`).join('')}</div>` : '';
}

/* ---------- hover / cross-highlighting ---------- */
const tip = document.getElementById('tip');
let hoverTimer = null;
function setFocus(ids){
  if (!ids || !ids.length){
    svg.classList.remove('focus'); svg.querySelectorAll('.hl').forEach(x => x.classList.remove('hl'));
    gF.classList.remove('ffocus'); gF.querySelectorAll('.hl-arc').forEach(x => x.classList.remove('hl-arc')); return;
  }
  const S = new Set(ids);
  if (lastLens === 'flow'){
    gF.classList.add('ffocus');
    gF.querySelectorAll('.fchip').forEach(el => el.classList.toggle('hl', S.has(el.dataset.ref)));
    gF.querySelectorAll('.arc').forEach(el => el.classList.toggle('hl-arc', el.dataset.ref.split(' ').some(r => S.has(r))));
    return;
  }
  svg.classList.add('focus');
  nodeEls.forEach((el, id) => el.classList.toggle('hl', S.has(id)));
  edgeEls.forEach(el => el.classList.toggle('hl', S.has(el.dataset.a) && S.has(el.dataset.b)));
  boxEls.forEach((el, id) => { const p = model.plan.pById && model.plan.pById.get(id); el.classList.toggle('hl', !!p && p.units.some(u => S.has(u.id))); });
}
function neighbors(id){
  const s = new Set([id]);
  edgeEls.forEach(el => { if (el.dataset.a === id) s.add(el.dataset.b); if (el.dataset.b === id) s.add(el.dataset.a); });
  return [...s];
}
function tipFor(id){
  const m = model, u = m.units.find(x => x.id === id);
  if (u){
    const pr = m.plan.prs && m.plan.prs.find(p => p.units.includes(u));
    const deps = (m.plan.unitDirect.get(u.id) || []).map(d => m.units.find(x => x.id === d).label);
    const users = m.units.filter(x => (m.plan.unitDirect.get(x.id) || []).includes(u.id)).map(x => x.label);
    const why = m.an.reqs.filter(r => r.sat && r.sat.includes(u.id)).map(r => r.r.label);
    return `<div class="k" style="color:${CATEGORIES[u.cat].color}">${u.cat === 'app' ? APP_KINDS[u.kind].label : CATEGORIES[u.cat].label}${u.custom ? ' · solução própria' : ''}</div><h5>${iconHTML(u.icon || u.tech)}${esc(u.label)}</h5><dl>
      <dt>escolha</dt><dd>${esc(u.sub || tl(u.tech))}</dd>
      ${u.app ? `<dt>linguagem</dt><dd>${esc(appEcoLabel(u.app))}</dd>` : ''}
      ${u.app && u.app.port ? `<dt>caminho</dt><dd>${esc(u.app.path)} · :${u.app.port}</dd>` : ''}
      <dt>depende de</dt><dd>${deps.length ? deps.map(esc).join(', ') : '—'}</dd>
      ${users.length ? `<dt>usado por</dt><dd>${users.map(esc).join(', ')}</dd>` : ''}
      ${pr ? `<dt>entrega</dt><dd>${m.plan.prs.length === 1 ? 'PR único' : 'PR '+pr.n+' · '+esc(pr.title)}</dd>` : ''}
      ${u.skill ? `<dt>skill</dt><dd>${u.skill} (opcional)</dd>` : ''}</dl>
      ${why.length ? `<p>Atende: ${why.map(esc).join('; ')}</p>` : ''}<div class="hint">clique para editar a decisão</div>`;
  }
  const g = m.an.gaps.find(x => x.id === id);
  if (g) return `<div class="k" style="color:var(--gap)">Decisão pendente</div><h5>${g.label}</h5><p>${g.hint}</p><p>No prompt: listada em <i>Unresolved decisions</i>; o agente não escolhe por você.</p><div class="hint">clique para resolver</div>`;
  const r = m.an.reqs.find(x => 'req:'+x.r.id === id);
  if (r) return `<div class="k" style="color:var(--req)">Requisito de negócio</div><h5>${r.r.label}</h5><p>${r.sat ? 'Atendido por: ' + r.sat.map(s => esc(m.units.find(u => u.id === s).label)).join(', ') : 'Nada escolhido o atende ainda.'}</p>`;
  const f = m.an.free.find(x => 'req:free:'+x.id === id);
  if (f) return `<div class="k" style="color:var(--app)">Requisito livre</div><h5>${esc(f.text)}</h5><p>Entra no prompt como contexto: a arquitetura precisa ser compatível com ele, mas ele não vira uma decisão do mapa.</p>`;
  return '';
}
const moveTip = ev => { tip.style.left = Math.min(ev.clientX + 16, innerWidth - 315) + 'px'; tip.style.top = Math.min(ev.clientY + 16, innerHeight - tip.offsetHeight - 10) + 'px'; };
gN.addEventListener('mouseover', ev => {
  const g = ev.target.closest('.n'); if (!g) return;
  const id = g.dataset.id;
  setFocus(neighbors(id)); tip.innerHTML = tipFor(id); tip.classList.add('on'); highlightPrompt(id);
});
gN.addEventListener('mousemove', moveTip);
gN.addEventListener('mouseout', ev => {
  if (ev.relatedTarget && ev.relatedTarget.closest && ev.relatedTarget.closest('.n') === ev.target.closest('.n')) return;
  setFocus(null); tip.classList.remove('on'); highlightPrompt(null);
});
gN.addEventListener('click', ev => { const g = ev.target.closest('.n'); if (g) focusRef(g.dataset.id); });
gB.addEventListener('mouseover', ev => {
  const b = ev.target.closest('.box'); if (!b || ev.target.closest('.n')) return;
  const p = model.plan.pById.get(b.dataset.pr); if (!p) return;
  setFocus(p.units.map(u => u.id)); highlightPrompt(null, p.units.map(u => u.id));
});
gB.addEventListener('mouseout', () => { setFocus(null); highlightPrompt(null); });
gF.addEventListener('mouseover', ev => {
  const el = ev.target.closest('.fchip, .arc, .rail-r'); if (!el || !el.dataset.ref) return;
  const refs = el.dataset.ref.split(' '), u = model.units.find(x => x.id === refs[0]);
  setFocus(refs); highlightPrompt(null, refs);
  if (el.classList.contains('fchip')){
    tip.innerHTML = `<div class="k" style="color:${u ? CATEGORIES[u.cat].color : 'var(--gap)'}">${u ? `${CATEGORIES[u.cat].label} · ${esc(u.label)}` : 'Decisão pendente'}</div><h5>${el.dataset.label}</h5><p style="font-family:var(--mono);font-size:11px;color:#c9ced8">${el.dataset.detail}</p><div class="hint">clique para editar a decisão</div>`;
    tip.classList.add('on');
  }
});
gF.addEventListener('mousemove', moveTip);
gF.addEventListener('mouseout', ev => {
  const from = ev.target.closest('.fchip, .arc, .rail-r'); if (!from) return;
  if (ev.relatedTarget && ev.relatedTarget.closest && ev.relatedTarget.closest('.fchip, .arc, .rail-r') === from) return;
  setFocus(null); tip.classList.remove('on'); highlightPrompt(null);
});
gF.addEventListener('click', ev => { const el = ev.target.closest('[data-ref]'); if (el && el.dataset.ref) focusRef(el.dataset.ref.split(' ')[0]); });

/* ---------- prompt panel ---------- */
const promptBody = document.getElementById('promptBody');
function inline(s){
  return s.replace(/`([^`]+)`/g, '<code>`$1`</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>**$1**</strong>').replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>*$2*</em>').replace(/(https:\/\/[^\s)<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
}
function mdLine(line){
  let s = esc(line);
  const h = s.match(/^(#{1,4}) (.*)$/);
  if (h) return `<span class="h${h[1].length}"><span class="hm">${h[1]} </span>${h[2]}</span>`;
  if (s.startsWith('&gt; ')) return `<span class="qt">${s}</span>`;
  if (s.startsWith('|')) return `<span class="tbl">${inline(s)}</span>`;
  s = s.replace(/^(\s*)- \[x\]/, '$1<span class="bul">-</span> <span class="chk">[x]</span>').replace(/^(\s*)- \[ \]/, '$1<span class="bul">-</span> <span class="unchk">[ ]</span>').replace(/^(\s*)- /, '$1<span class="bul">-</span> ').replace(/^(\d+)\. /, '<span class="bul">$1.</span> ');
  return inline(s);
}
const promptText = () => promptMarkdown(model.blocks);
function renderPrompt(){
  const m = model, meta = document.getElementById('promptMeta');
  if (!m.blocks){
    promptBody.innerHTML = `<div class="blocked"><h3>O prompt espera ${m.errs.length} correç${m.errs.length > 1 ? 'ões' : 'ão'}</h3>Uma configuração inválida não gera prompt. Resolva:${m.errs.map(er => `<button data-go="${(er.fix || {}).s || er.s}" data-gk="${(er.fix || {}).k || ''}">→ ${esc(er.msg)}</button>`).join('')}</div>`;
    meta.innerHTML = '<span style="color:var(--err)">bloqueado pela validação</span>';
    document.getElementById('oneBadge').style.opacity = .3;
    return;
  }
  document.getElementById('oneBadge').style.opacity = 1;
  let inFence = false;
  promptBody.innerHTML = m.blocks.map(b => {
    const html = b.text.split('\n').map(l => { if (l.startsWith('```')){ inFence = !inFence; return `<span class="fence">${esc(l)}</span>`; } return inFence ? `<span class="fence">${esc(l)}</span>` : mdLine(l); }).join('\n');
    return `<div class="pb"${b.refs.length ? ` data-refs="${b.refs.join(' ')}"` : ''}>${html || ' '}</div>`;
  }).join('');
  const md = promptText();
  meta.innerHTML = `<span><b>${m.plan.prs.length}</b> PR${m.plan.prs.length > 1 ? 's' : ''} dentro</span><span><b>${md.split('\n').length}</b> linhas</span><span>~<b>${Math.round(md.length/4).toLocaleString('pt-BR')}</b> tokens</span><span>#${fingerprint(config)}</span>`;
}
promptBody.addEventListener('mouseover', ev => { const b = ev.target.closest('.pb[data-refs]'); if (b) setFocus(b.dataset.refs.split(' ')); });
promptBody.addEventListener('mouseout', ev => { if (!ev.relatedTarget || !ev.relatedTarget.closest || !ev.relatedTarget.closest('.pb[data-refs]')) setFocus(null); });
promptBody.addEventListener('click', ev => { const b = ev.target.closest('[data-go]'); if (b) focusQuestion(b.dataset.go, b.dataset.gk || null); });
function highlightPrompt(id, ids){
  clearTimeout(hoverTimer);
  promptBody.querySelectorAll('.pb.hl').forEach(x => x.classList.remove('hl'));
  const S = ids ? new Set(ids) : id ? new Set([id]) : null; if (!S || !layout.promptOpen) return;
  const hits = [...promptBody.querySelectorAll('.pb[data-refs]')].filter(b => { const r = b.dataset.refs.split(' '); return r.some(x => S.has(x)) && !(r.length > 6 && !ids); });
  hits.forEach(x => x.classList.add('hl'));
  const target = hits.find(h => /^(### |#### |- \*\*|\d+\. \*\*)/.test(h.textContent)) || hits[0];
  if (target) hoverTimer = setTimeout(() => target.scrollIntoView({block:'center', behavior:'smooth'}), 350);
}

/* ---------- pipeline strip + header ---------- */
function renderPipeline(){
  const m = model, bad = m.errs.length > 0, cyc = !!m.plan.cycle;
  const glue = m.units.filter(u => u.cat === 'runtime' || ['auth','authz','tenancy','redis'].includes(u.id)).length;
  const st = [
    ['ok','Configuração', `${m.units.length + m.an.gaps.length} decisões`],
    [bad ? 'bad' : 'ok','Validação', bad ? `${m.errs.length} erro(s)` : 'ok'],
    [cyc ? 'bad' : 'ok','Dependências', cyc ? 'ciclo' : `${[...m.plan.unitDirect.values()].reduce((s, a) => s + a.length, 0)} arestas`],
    ['ok','Liga', `${glue} estratégias · ${m.flows.length} fluxos`],
    [m.an.gaps.length ? 'warn' : 'ok','Requisitos', m.an.gaps.length ? `${m.an.gaps.length} pendente(s)` : 'todos atendidos'],
    [cyc ? 'bad' : 'ok','Plano', m.plan.prs ? `${m.plan.prs.length} PR` : '—'],
    [bad || cyc ? 'bad' : 'ok','Prompt', bad || cyc ? 'bloqueado' : '1 gerado'],
  ];
  document.getElementById('pipeline').innerHTML = st.map(([s, l, v], i) => `${i ? '<span class="arrow"></span>' : ''}<span class="stage ${s}"><i></i>${l} <em>${v}</em></span>`).join('') + `<span class="final">uma configuração → <b>um prompt</b></span>`;
  document.getElementById('projectName').textContent = config.name || '—';
  document.getElementById('projectEcos').innerHTML = m.e.ecos.map(x => x === 'other' ? '<i class="ico mono custom" style="--mc:#9aa1ac" title="Outra">+</i>' : `<span title="${ECOSYSTEMS[x].label}">${iconHTML(x)}</span>`).join('');
}

/* ---------- update cycle ---------- */
function update(opts = {}){
  compute();
  if (!opts.keepRail) renderRail();
  else rail.querySelectorAll('.sec').forEach(sec => { const id = sec.dataset.sec; sec.querySelector('.sec-s').textContent = sectionSummary(id); sec.querySelector('.dot').className = 'dot ' + sectionStatus(id); });
  renderCanvas(); renderPrompt(); renderPipeline();
}
const setLens = l => { ui.lens = l; setFocus(null); tip.classList.remove('on'); renderCanvas(); };
document.getElementById('lens').addEventListener('click', ev => { const b = ev.target.closest('button'); if (b) setLens(b.dataset.lens); });
addEventListener('keydown', ev => {
  if (/INPUT|TEXTAREA/.test(document.activeElement.tagName) || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  if (ev.key === '[') return togglePanel('rail');
  if (ev.key === ']') return togglePanel('prompt');
  const l = {a:'arch', f:'flow', p:'plan'}[ev.key.toLowerCase()]; if (l) setLens(l);
});
addEventListener('resize', refit);

/* ---------- export/ ---------- */
const toast = msg => { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('on'); setTimeout(() => t.classList.remove('on'), 1800); };
const download = (name, text, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type})); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
const slug = () => (config.name || 'project').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') || 'project';
document.getElementById('btnCopy').addEventListener('click', async () => {
  if (!model.blocks) return toast('Resolva os erros antes de copiar');
  try { await navigator.clipboard.writeText(promptText()); toast('Prompt copiado — 1 prompt, completo'); }
  catch { download(`${slug()}-bootstrap-prompt.md`, promptText(), 'text/markdown'); toast('Sem acesso ao clipboard: baixado como .md'); }
});
document.getElementById('btnMarkdown').addEventListener('click', () => { if (!model.blocks) return toast('Resolva os erros antes de baixar'); download(`${slug()}-bootstrap-prompt.md`, promptText(), 'text/markdown'); });
document.getElementById('btnExport').addEventListener('click', () => download(`${slug()}.bootstrap.json`, JSON.stringify({tool:'bootstrap-planner', catalogVersion:CATALOG_VERSION, config}, null, 2), 'application/json'));
document.getElementById('btnImport').addEventListener('click', () => document.getElementById('fileInput').click());
document.getElementById('fileInput').addEventListener('change', async ev => {
  const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
  try {
    const j = JSON.parse(await f.text()); const c = j.config || j;
    if (!c || !Array.isArray(c.apps) || !c.apps.every(a => a && APP_KINDS[a.kind] && typeof a.name === 'string')) throw new Error('format');
    const next = {...clone(DEFAULT), ...c};
    next.apps = c.apps.map((a, i) => ({id: a.id || 'a'+(appSeq+i), name:a.name, kind:a.kind, eco:a.eco, framework:a.framework, custom:a.custom, customEco:a.customEco}));
    for (const q of QUESTIONS){
      if (q.multi){ if (!Array.isArray(next[q.id])) next[q.id] = DEFAULT[q.id] || []; }
      else if (next[q.id] !== 'custom' && !q.opts.some(o => o.v === next[q.id])) next[q.id] = DEFAULT[q.id];
    }
    config = normalize(next); appSeq += c.apps.length + 1;
    update(); toast(j.catalogVersion && j.catalogVersion !== CATALOG_VERSION ? `Importado (catálogo ${j.catalogVersion} → ${CATALOG_VERSION})` : 'Configuração importada');
  } catch { toast('Arquivo inválido: esperado JSON exportado pelo Bootstrap Planner'); }
});
document.getElementById('btnReset').addEventListener('click', () => { config = normalize(clone(DEFAULT)); appSeq = 3; reqSeq = 1; update(); toast('Exemplo restaurado'); });

update();
