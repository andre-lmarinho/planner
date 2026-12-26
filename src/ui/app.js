import { CATALOG_VERSION } from '../catalog/version.js';
import { ECOSYSTEMS } from '../catalog/ecosystems.js';
import { T, tl } from '../catalog/tech.js';
import { CATEGORIES, CAT_ORDER, APP_KINDS, frameworksFor, ecosForKind, SECTIONS, GROUPS } from '../catalog/taxonomy.js';
import { mainEco } from '../catalog/predicates.js';
import { QUESTIONS, Q_BY_ID } from '../catalog/questions.js';
import { STRATEGIES } from '../catalog/strategies.js';
import { REQUIREMENTS } from '../catalog/requirements.js';
import { DEFAULT } from '../configuration/defaults.js';
import { clone, esc, resolve } from '../shared/util.js';
import { applicable, availableOpts, normalize, appEcoLabel } from '../configuration/normalize.js';
import { readConfig } from '../configuration/input.js';
import { C } from '../planner/units.js';
import { promptMarkdown } from '../pipeline.js';
import { FLOW_META } from '../flows/flows.js';
import { fingerprint } from '../generator/prompt.js';
import { NW, NH, RW, RH, archLayout, planLayout, FW, FHEAD, flowLayout } from './layout.js';
import { iconHTML, iconSVG, initials } from './icons.js';
import { planFromConfig, planFromDocument } from '../model/planner.ts';
import { readGithubFragment, githubFragment, githubPageUrl, fetchGithubFile } from '../share/github.js';
import { parseDocument, serialize } from '../model/serialize.ts';
import { describeIssue } from '../model/messages.ts';
import { compare, claimedCapabilities, pieceLabel, decisionsFor, requirementNeeds } from '../model/engine.ts';
import { promptText as documentPromptText, documentFingerprint } from '../model/prompt.ts';
import { systemGraph, KIND_LABEL, STATE_LABEL } from './system.js';
import { OUTCOME_LABEL, isRemoval, decisionMeta, decisionEditor, editDecision, proposalForm, removalForm, fixesHTML } from './decisions.js';
import { proposePiece, openDecision, dropProposal, markRemoval, cancelRemoval, addConnection, dropConnection, fixesFor, applyFix } from '../model/edit.ts';
import { PRIORITY_LABEL, requirementStatus, requirementMeta, requirementEditor, editRequirement, newRequirementId } from './requirements.js';
import { shareFragment, readShareFragment } from '../share/link.js';
/* =========================================================================
   state + render
   ========================================================================= */
const STORAGE_KEY = 'bootstrap-planner.config.v3';
const LAYOUT_KEY = 'bootstrap-planner.layout.v1';
const DOC_KEY = 'bootstrap-planner.document.v1';
/* Saved work this version cannot read is moved here, never deleted: the page opens the form and offers it for download. */
const UNREADABLE_KEY = 'bootstrap-planner.unreadable.v1';
function unreadableList(){ try { const l = JSON.parse(localStorage.getItem(UNREADABLE_KEY)); return Array.isArray(l) ? l : []; } catch(_){ return []; } }
/** The saved copy under `key`, read with `read` (which throws when it is not usable), or null. */
function readSaved(key, what, read){
  let raw = null;
  try { raw = localStorage.getItem(key); } catch(_){}
  if (raw === null) return null;
  try { return read(raw); }
  catch (e){
    const list = unreadableList();
    if (!list.some(x => x.text === raw)) list.push({what, error: e.message, text: raw});
    try { localStorage.setItem(UNREADABLE_KEY, JSON.stringify(list)); } catch(_){}
    return null;
  }
}
let config = readSaved(STORAGE_KEY, 'configuration', raw => { const c = readConfig(JSON.parse(raw)); planFromConfig(c); return c; }) || normalize(clone(DEFAULT));
const HASH = new URLSearchParams(location.hash.slice(1));
if (STRATEGIES[HASH.get('strategy')]) config.strategy = HASH.get('strategy');
let ui = {proposal:null, removal:null, defer:null, decEdit:null, reqEdit:null, justify:null, open:'product', lens: HASH.has('plan') ? 'plan' : HASH.has('flow') ? 'flow' : HASH.has('system') ? 'system' : 'arch', flow: HASH.get('flow') || 'request', issuesOpen:false};
/* Source of the architecture: the form (config) or an opened architecture.json (doc). */
let source = 'form', doc = null, plan = null;
/* A read-only view of a shared link (stage 6): nothing is edited and nothing is saved in this browser. */
let readOnly = false;
doc = readSaved(DOC_KEY, 'document', raw => { const d = parseDocument(raw); planFromDocument(d); return d; });
if (doc) source = 'document';
if (source === 'document') ui.lens = 'system';
if (HASH.get('open')) ui.open = HASH.get('open');
let model = null;
let appSeq = 1, reqSeq = 1;
/** Next ids for new applications and requirements, past the ones the form already has. */
function syncSeqs(){
  appSeq = 1 + Math.max(0, ...config.apps.map(a => +String(a.id).replace(/\D/g,'') || 0));
  reqSeq = 1 + Math.max(0, ...config.customRequirements.map(r => +String(r.id).replace(/\D/g,'') || 0));
}
syncSeqs();
document.getElementById('catalogVersion').textContent = 'catalog v' + CATALOG_VERSION;

function compute(){
  if (source === 'document'){ plan = planFromDocument(doc); model = null; return; }
  plan = planFromConfig(config);
  model = {...plan.legacy, blocks: plan.blocks};
}
/* Saved only after the page has drawn what it holds, so a state that breaks never replaces good work. */
function save(){
  if (readOnly) return;
  try {
    if (source === 'document') localStorage.setItem(DOC_KEY, serialize(doc));
    else { localStorage.setItem(STORAGE_KEY, JSON.stringify(config)); localStorage.removeItem(DOC_KEY); }
  } catch(_){}
}
/* ---------- replacing the work saved in this browser ---------- */
/* The work a replacement took the place of; restoring it swaps the two. */
const PREVIOUS_KEY = 'bootstrap-planner.previous.v1';
const PRISTINE = JSON.stringify(normalize(clone(DEFAULT)));
const workText = w => w.source === 'document' ? serialize(w.doc) : JSON.stringify(w.config);
/** What this browser has saved now: {source, text}, or null. */
function savedWork(){
  try {
    const d = localStorage.getItem(DOC_KEY); if (d !== null) return {source:'document', text:d};
    const c = localStorage.getItem(STORAGE_KEY); if (c !== null) return {source:'form', text:c};
  } catch(_){}
  return null;
}
function workLabel(w){
  try { const j = JSON.parse(w.text); return w.source === 'document' ? `the architecture “${j.project.name}”` : `the configuration “${j.name || 'unnamed'}”`; }
  catch(_){ return w.source === 'document' ? 'the saved architecture' : 'the saved configuration'; }
}
/** The saved work that `nextText` would replace, when there is something to lose: not the untouched example, not the same work. */
function workAtRisk(nextText){
  const w = savedWork();
  if (!w || w.text === nextText || (w.source === 'form' && w.text === PRISTINE)) return null;
  return w;
}
/** Asks before `nextText` replaces saved work. Returns {ok, lost}: lost is the work to keep a copy of. */
function confirmReplace(nextText, what){
  const lost = workAtRisk(nextText);
  if (!lost) return {ok:true, lost:null};
  const ok = confirm(`${what} replaces ${workLabel(lost)} saved in this browser.\n\nA copy of it is kept, and you can restore it afterwards.`);
  return {ok, lost};
}
function keepPrevious(w){ try { localStorage.setItem(PREVIOUS_KEY, JSON.stringify(w)); } catch(_){} renderPrevBar(); }
function previousWork(){ try { const w = JSON.parse(localStorage.getItem(PREVIOUS_KEY)); return w && typeof w.text === 'string' ? w : null; } catch(_){ return null; } }

/**
 * Puts `next` ({source, doc} or {source, config}) in place of the current work. Its plan is computed
 * first; if that or drawing it fails, the current work stays as it was and nothing is saved.
 * Saved work that would be lost is confirmed first (`what` names the action; `ask` false skips the question)
 * and kept as the previous copy.
 */
function replaceWork(next, message, what = 'This', ask = true, keep = true){
  if (!next.config && next.source === 'form') next = {...next, config};
  let lost = null;
  if (!readOnly){
    const asked = ask ? confirmReplace(workText(next), what) : {ok:true, lost:workAtRisk(workText(next))};
    if (!asked.ok){ toast('Nothing replaced: your work is as it was'); return false; }
    lost = asked.lost;
  }
  const prev = {source, doc, config, lens: ui.lens};
  try {
    if (next.source === 'document') planFromDocument(next.doc); else planFromConfig(next.config);
    source = next.source; doc = next.source === 'document' ? next.doc : null;
    if (next.config) config = next.config;
    if (source === 'document' && prev.source !== 'document') ui.lens = 'system';
    ui.decEdit = ui.reqEdit = ui.proposal = ui.removal = ui.justify = null;
    syncSeqs();
    update();
  } catch (e){
    ({source, doc, config} = prev); ui.lens = prev.lens;
    try { update(); } catch(_){}
    toast(`Could not open it: ${e.message}`);
    return false;
  }
  if (lost && keep) keepPrevious(lost);
  if (message) toast(message);
  return true;
}
function openDocument(d, message, what){ return replaceWork({source:'document', doc:d}, message, what); }
function backToForm(){ return replaceWork({source:'form'}, 'Back to the form', 'Going back to the form'); }

function sectionStatus(sid){
  if (model.errs.some(x => x.s === sid)) return 'bad';
  if (model.an.gaps.some(g => g.s === sid)) return 'warn';
  return 'ok';
}
function optLabel(q, v){
  if (v === 'custom') return tl('custom:' + q.id) === 'Custom solution' ? 'Other' : ((config.custom[q.id] || {}).name || 'Other');
  const o = q.opts.find(o => o.v === v); return o ? (resolve(o.label, config) || tl(o.v)) : '—';
}
function sectionSummary(sid){
  const c = config;
  if (sid === 'product') return `${c.name} · ${c.requirements.length + c.customRequirements.length} requirements`;
  if (sid === 'apps') return c.apps.map(a => `${a.name}:${a.framework === 'custom' ? ((a.custom || {}).name || 'other') : tl(a.framework)}`).join(' · ') || 'none';
  if (sid === 'strategy') return `${STRATEGIES[c.strategy].label} · ${model.plan.prs ? model.plan.prs.length : 0} PR`;
  const qs = QUESTIONS.filter(q => q.s === sid && applicable(q, c));
  if (!qs.length) return 'does not apply to these apps';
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
  return `<div class="custom-form"><div class="cf-h">Not in the catalog? Describe the solution. It goes into the prompt as a confirmed choice, with an instruction to verify it before use.</div>
    <input class="field sm" ${attr}="${key}" data-cf="name" placeholder="${esc(nameHint)}" value="${esc(v.name || '')}" spellcheck="false">
    <input class="field sm" ${attr}="${key}" data-cf="docs" placeholder="Documentation URL (optional)" value="${esc(v.docs || '')}" spellcheck="false"></div>`;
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
    h += `<div class="q"><div class="q-l"><span>Project name</span></div><input class="field" data-text="name" value="${esc(c.name)}"></div>`;
    h += `<div class="q"><div class="q-l"><span>Description</span></div><textarea class="field" rows="2" data-text="description">${esc(c.description)}</textarea></div>`;
    h += `<div class="q" data-qq="reqs"><div class="q-l"><span>Business requirements</span><span>→ shape the map</span></div><div class="reqs">`;
    for (const r of REQUIREMENTS){
      const mr = plan.doc.requirements.find(x => x.id === r.id);
      const tag = mr ? (st => `<small class="${st.cls}">${st.text}</small>`)(requirementStatus(mr, plan.analysis.evaluation.requirements[mr.id])) : '';
      h += `<div class="rq"><button class="req ${mr ? 'on' : ''}" data-req="${esc(r.id)}"><span class="box"></span><span>${r.label}</span>${tag}</button>${mr ? requirementBlock(mr) : ''}</div>`;
    }
    for (const r of c.customRequirements){
      const mr = plan.doc.requirements.find(x => x.id === 'free-' + r.id); if (!mr) continue;
      const st = requirementStatus(mr, plan.analysis.evaluation.requirements[mr.id]);
      h += `<div class="rq"><div class="req on free"><span class="box"></span><span>${esc(r.text)}</span><small class="${st.cls}">${st.text}</small><button class="x" data-rmreq="${esc(r.id)}" title="Remove">✕</button></div>${requirementBlock(mr)}</div>`;
    }
    h += `</div><div class="addreq"><input class="field sm" data-newreq placeholder="Your own requirement (e.g. export reports as PDF)"><button class="btn" data-addreq="1">Add</button></div></div>`;
  } else if (sid === 'apps'){
    h += `<div class="appl q" data-qq="apps">`;
    for (const a of c.apps){
      const k = APP_KINDS[a.kind];
      h += `<div class="approw" data-app="${esc(a.id)}"><div class="approw-h"><span class="kind" style="--kc:${k.color}">${k.label}</span><input data-appname="${esc(a.id)}" value="${esc(a.name)}" spellcheck="false" aria-label="Application name"><button class="x" data-rm="${esc(a.id)}" title="Remove">✕</button></div>
        <div class="sublabel">Language</div>
        <div class="seg">${ecosForKind(a.kind).map(x => `<button class="${a.eco === x ? 'on' : ''} ${x === 'other' ? 'customb' : ''}" data-eco="${esc(a.id)}" data-v="${x}" title="${esc(ECOSYSTEMS[x].hint || ECOSYSTEMS[x].label)}">${x === 'other' ? '<i class="ico mono custom" style="--mc:#9aa1ac">+</i>' : iconHTML(x)}${ECOSYSTEMS[x].label}</button>`).join('')}</div>
        ${a.eco === 'other' ? `<input class="field sm" data-appeco="${esc(a.id)}" placeholder="Which language? (e.g. Elixir, Swift, C++)" value="${esc(a.customEco || '')}" spellcheck="false">` : ''}
        <div class="sublabel">Framework</div>
        <div class="seg">${frameworksFor(a.kind, a.eco).map(f => `<button class="${a.framework === f ? 'on' : ''}" data-fw="${esc(a.id)}" data-v="${f}">${iconHTML(f)}${tl(f)}</button>`).join('')}<button class="customb ${a.framework === 'custom' ? 'on' : ''}" data-fw="${esc(a.id)}" data-v="custom"><i class="ico mono custom" style="--mc:#9aa1ac">+</i>Other</button></div>
        ${a.framework === 'custom' ? customForm('data-appcustom', esc(a.id), a.custom, 'Framework name (e.g. Phoenix)') : ''}</div>`;
    }
    h += `</div><div class="addrow">${Object.entries(APP_KINDS).map(([k, v]) => `<button data-add="${k}">+ ${v.label}</button>`).join('')}</div>`;
  } else if (sid === 'strategy'){
    h += `<div class="q strat" data-qq="strategy">${Object.entries(STRATEGIES).map(([k, v]) => `<button class="opt ${c.strategy === k ? 'on' : ''}" style="--c:#ebe8e1" data-strat="${k}">${stratIcon(k)}<span><b>${v.label}</b><small>${v.desc}</small></span></button>`).join('')}</div>`;
    if (model.plan.prs) h += `<div class="issue info">↳ Always <b>&nbsp;1 prompt&nbsp;</b>, with ${model.plan.prs.length} PR${model.plan.prs.length > 1 ? 's' : ''} described inside it.</div>`;
  }
  const qs = QUESTIONS.filter(q => q.s === sid);
  for (const q of qs){
    if (!applicable(q, c)) continue;
    const ecoTag = q.eco ? iconHTML(q.eco) : '';
    h += `<div class="q" data-qq="${q.id}"><div class="q-l"><span>${ecoTag}${q.label}${q.multi ? ' <i style="color:var(--dim);font-style:normal">(several)</i>' : ''}</span><span>${q.id}</span></div>${q.hint ? `<div class="q-h">${q.hint}</div>` : ''}<div class="opts">${availableOpts(q, c).map(o => optHTML(q, o)).join('')}</div>${c[q.id] === 'custom' ? customForm('data-custom', q.id, c.custom[q.id], 'Solution name') : ''}</div>`;
  }
  if (qs.length && !qs.some(q => applicable(q, c))) h += `<div class="issue info">Nothing here applies to the current applications.</div>`;
  if (sid === 'repo' && c.repoType === 'existing') h += presentHTML();
  for (const er of model.errs.filter(x => x.s === sid)) h += `<div class="issue bad">⛔ <span>${esc(er.msg)}${er.fix && er.fix.s !== sid ? ` <button data-go="${er.fix.s}" data-gk="${er.fix.k || ''}">resolve →</button>` : ''}</span></div>`;
  for (const g of model.an.gaps.filter(x => x.s === sid)) h += `<div class="issue warn">◌ <span><b>${g.label}:</b> ${g.hint}</span></div>`;
  return h;
}
/* What an existing repository already has (stage 5): marked units are context, the rest becomes PRs. */
function presentHTML(){
  const units = model.units, marked = units.filter(u => model.present.has(u.id)).length;
  const groups = CAT_ORDER.map(cat => [cat, units.filter(u => u.cat === cat)]).filter(([, us]) => us.length);
  return `<div class="q" data-qq="present"><div class="q-l"><span>Already in the repository</span><span>${marked} of ${units.length}</span></div>
    <div class="q-h">Mark what the repository already has. Only the rest becomes PRs; what is marked goes into the prompt as context, not to rebuild.</div>
    <div class="dact"><button class="btn sm" data-presentall="1">Mark all</button><button class="btn sm ghost" data-presentall="0">Clear</button></div>
    ${groups.map(([cat, us]) => `<div class="pgroup"><span class="rql" style="color:${CATEGORIES[cat].color}">${CATEGORIES[cat].label}</span><div class="opts">${us.map(u => `<button class="opt sm ${model.present.has(u.id) ? 'on' : ''}" style="--c:${CATEGORIES[cat].color}" data-present="${esc(u.id)}" aria-pressed="${model.present.has(u.id)}">${iconHTML(u.icon || u.tech)}<span><b>${esc(u.label)}</b></span></button>`).join('')}</div></div>`).join('')}
  </div>`;
}
/** The way from the form to the decisions: the same configuration as an architecture document, with what changes on the way. */
function toDocumentHTML(){
  const unplanned = plan.unplanned || [];
  const formPrs = model.plan.prs.length;
  const docPlan = plan.blocks ? planFromDocument(plan.doc) : null;
  const docPrs = docPlan && docPlan.blocks ? docPlan.blocks.filter(b => b.text.startsWith('### PR ')).length : null;
  return `<div class="todoc"><b>Decide on the architecture</b>
    <p>Open this configuration as an architecture document, to propose, defer or reject pieces and compare them. The form stays saved: <i>Back to the form</i> returns to it.</p>
    ${docPrs !== null && docPrs !== formPrs ? `<p class="muted">The form groups the work into ${formPrs} PR${formPrs === 1 ? '' : 's'}; the document plans one PR per change, so it has ${docPrs}.</p>` : ''}
    ${unplanned.length ? `<p class="warnline">Not carried to the document: ${esc(unplanned.map(u => u.label).join(', '))}. They are no piece of it, so the document cannot plan them: mark them as already in the repository, or build them with the form's prompt.</p>` : ''}
    <button class="btn" data-todoc="1">Open the decisions</button></div>`;
}
function renderRail(){
  const done = SECTIONS.filter(s => sectionStatus(s.id) === 'ok').length;
  document.getElementById('dockRailCount').textContent = `${done}/${SECTIONS.length}`;
  let lastG = null;
  let html = `<div class="rail-head"><h2>Decisions</h2><span>${done}/${SECTIONS.length} resolved</span><button class="iconbtn" data-collapse="rail" title="Hide decisions ( [ )"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M10 3L5 8l5 5"/></svg></button></div>`;
  SECTIONS.forEach((s, i) => {
    if (s.group !== lastG){ html += `<div class="grp ${s.group === 'glue' ? 'glue' : ''}">${GROUPS[s.group]}</div>`; lastG = s.group; }
    html += `<div class="sec ${ui.open === s.id ? 'open' : ''} ${s.group === 'glue' ? 'glue' : ''}" data-sec="${s.id}">
      <button class="sec-h" data-toggle="${s.id}"><span class="sec-n">${i+1}</span><span style="min-width:0"><span class="sec-t">${s.label}</span><span class="sec-s">${esc(sectionSummary(s.id))}</span></span><span class="dot ${sectionStatus(s.id)}"></span></button>
      <div class="sec-b">${ui.open === s.id ? sectionBody(s.id) : ''}</div></div>`;
  });
  html += toDocumentHTML();
  const top = rail.scrollTop;
  rail.innerHTML = html;
  rail.scrollTop = top;
}
/** Priority and criterion line of a requirement, with the editor when it is open. */
function requirementBlock(r){
  const open = ui.reqEdit === r.id, ev = plan.analysis.evaluation;
  const linkable = plan.doc.pieces.filter(p => ev.pieces[p.id] && (ev.pieces[p.id].active || p.status === 'proposed') && p.kind !== 'platform').sort((a, b) => pieceLabel(a).localeCompare(pieceLabel(b)));
  return requirementMeta(r, open) + (open ? requirementEditor(r, ev.requirements[r.id], plan.doc, linkable) : '');
}
function renderDocRail(){
  const d = plan.doc, ev = plan.analysis.evaluation;
  document.getElementById('dockRailCount').textContent = String(d.decisions.length);
  const focusAttr = ids => `data-focus="${esc(ids.join(' '))}"`;
  const dec = [...d.decisions].sort((a, b) => a.id.localeCompare(b.id)).map(x => `<div class="rq doc"><button class="ditem" ${focusAttr(x.subject.pieces)}>
      <b>${esc(x.question)}</b><span class="dsub">${esc(x.subject.pieces.map(id => { const p = d.pieces.find(q => q.id === id); return p ? pieceLabel(p) : id; }).join(', '))}</span>
      ${x.condition && ui.decEdit !== x.id ? `<span class="dtext"><i>Reopen when:</i> ${esc(x.condition)}</span>` : ''}</button>${decisionMeta(x, ui.decEdit === x.id, isRemoval(d, x))}${ui.decEdit === x.id ? decisionEditor(x, d, ui.conn || {}) : ''}</div>`).join('');
  const undecided = d.pieces.filter(p => p.status === 'proposed' && !decisionsFor(d, p.id).length).map(p => `<div class="ditem warnbox"><b>${esc(pieceLabel(p))}</b> is proposed without a decision. <button class="btn sm" data-decopen="${esc(p.id)}">Open a decision</button></div>`).join('');
  const active = new Set(d.pieces.filter(p => ev.pieces[p.id].active).map(p => p.id));
  const propose = ui.proposal ? proposalForm(d, active, ui.proposal) : '<button class="btn ghost addbtn" data-propopen="1">+ Propose a piece</button>';
  const remove = d.project.mode !== 'existing' ? '' : ui.removal ? removalForm(d, active, ui.removal) : '<button class="btn ghost addbtn" data-remopen="1">− Mark a piece for removal</button>';
  const order = {must:0, should:1, could:2};
  const reqs = [...d.requirements].sort((a, b) => order[a.priority] - order[b.priority] || a.id.localeCompare(b.id)).map(r => {
    const st = ev.requirements[r.id];
    return `<div class="rq doc"><button class="ditem" ${focusAttr(['req:' + r.id, ...st.by])}><span class="dot ${st.met ? 'ok' : r.priority === 'must' ? 'bad' : 'warn'}"></span><b>${esc(r.text)}</b>${r.source === 'free' ? '' : ' <i class="muted">catalog</i>'}</button>${r.source === 'free' ? `<button class="x" data-rmdocreq="${esc(r.id)}" title="Remove requirement" aria-label="Remove requirement">✕</button>` : ''}${requirementBlock(r)}</div>`;
  }).join('');
  const flows = [...d.flows].sort((a, b) => a.id.localeCompare(b.id)).map(f => `<button class="ditem" ${focusAttr([...new Set(f.steps.map(x => x.piece))])}><b>${esc(f.title)}</b>
      <ol>${f.steps.map(x => { const p = d.pieces.find(q => q.id === x.piece); return `<li>${esc(p ? pieceLabel(p) : x.piece)}${x.side ? ` <i>(${x.side === 'client' ? 'browser' : 'server'})</i>` : ''}</li>`; }).join('')}</ol></button>`).join('');
  rail.innerHTML = `<div class="rail-head"><h2>Document</h2><span>${d.project.mode === 'existing' ? 'existing system' : 'new project'}</span><button class="iconbtn" data-collapse="rail" title="Hide ( [ )"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M10 3L5 8l5 5"/></svg></button></div>
    <div class="docrail">
      <div class="dcard"><h3>${esc(d.project.name)}</h3>${d.project.description ? `<p>${esc(d.project.description)}</p>` : ''}
        <p class="muted">${d.project.mode === 'existing' ? 'Existing pieces are context. The prompt covers only what changes: adopted pieces, pieces being removed and new connections.' : 'New project: everything decided goes into the prompt.'}</p>
        <div class="dact"><button class="btn" data-act="to-form">Back to the form</button><button class="btn ghost" data-act="export-doc">Download architecture.json</button></div></div>
      <h4>Decisions <span>${d.decisions.length}</span></h4>${undecided}${dec || '<p class="muted">No decision recorded.</p>'}${propose}${remove}
      <h4>Requirements <span>${d.requirements.filter(r => ev.requirements[r.id].met).length}/${d.requirements.length} met</span></h4>${reqs || '<p class="muted">No requirement declared.</p>'}
      <div class="addreq"><input class="field sm" data-newreq placeholder="New requirement (e.g. export the itinerary as PDF)"><button class="btn" data-addreq="1">Add</button></div>
      ${flows ? `<h4>Flows <span>${d.flows.length}</span></h4>${flows}` : ''}
      <p class="note">Requirements and decisions are edited here, pieces proposed or marked for removal, all saved in this browser; download architecture.json to take it to the repository. Connections between existing pieces are still edited in the file.</p>
    </div>`;
}
function addCustomRequirement(){
  const input = rail.querySelector('[data-newreq]'); const text = input && input.value.trim(); if (!text) return;
  if (source === 'document'){ const id = newRequirementId(doc, text); doc.requirements.push({id, text, source:'free', priority:'should', acceptance:''}); ui.reqEdit = id; }
  else { const id = 'r'+(reqSeq++); config.customRequirements.push({id, text}); ui.reqEdit = 'free-' + id; }
  update();
  requestAnimationFrame(() => { const i = rail.querySelector('[data-newreq]'); if (i) i.focus(); });
}
/* In a read-only view only what navigates works: sections, focus, opening an editor to read it. */
const READ_OK = ['collapse', 'focus', 'toggle', 'go', 'decedit', 'rqedit'];
rail.addEventListener('click', ev => {
  const t = ev.target.closest('button'); if (!t) return;
  if (readOnly && !READ_OK.some(k => k in t.dataset) && t.dataset.act !== 'export-doc') return;
  if (t.dataset.collapse) return togglePanel(t.dataset.collapse);
  if (t.dataset.act === 'to-form') return backToForm();
  if (t.dataset.act === 'export-doc') return exportDocument();
  if (t.dataset.focus){ if (ui.lens !== 'system') setLens('system'); return setFocus(t.dataset.focus.split(' ')); }
  if (t.dataset.decedit){ ui.decEdit = ui.decEdit === t.dataset.decedit ? null : t.dataset.decedit; ui.conn = null; return renderDocRail(); }
  if (t.dataset.conngo){
    const x = ui.conn || {}, d = doc.decisions.find(y => y.id === t.dataset.conngo);
    const from = x.from || d.subject.pieces[0];
    if (addConnection(doc, from, x.to, x.kind || 'calls')) { ui.conn = null; return update(); }
    return toast('That connection cannot be added');
  }
  if (t.dataset.conndrop){ dropConnection(doc, t.dataset.conndrop); return update(); }
  if (t.dataset.decout){ editDecision(doc, t.dataset.decout, 'outcome', t.dataset.v); return update(); }
  if (t.dataset.decdrop){ dropProposal(doc, t.dataset.decdrop); ui.decEdit = null; setFocus(null); return update(); }
  if (t.dataset.decopen){ ui.decEdit = openDecision(doc, t.dataset.decopen); return update(); }
  if (t.dataset.propopen){ ui.proposal = {kind:'search', tech:'meilisearch', from:(plan.doc.pieces.find(p => p.kind === 'app' && plan.analysis.evaluation.pieces[p.id].active) || {}).id || ''}; return renderDocRail(); }
  if (t.dataset.propcancel){ ui.proposal = null; return renderDocRail(); }
  if (t.dataset.remopen){ ui.removal = {piece:'', reason:''}; ui.proposal = null; return renderDocRail(); }
  if (t.dataset.remcancel){ ui.removal = null; return renderDocRail(); }
  if (t.dataset.remgo){
    const id = ui.removal.piece, dec = markRemoval(doc, id, ui.removal.reason.trim());
    ui.removal = null; ui.decEdit = dec; update();
    if (ui.lens !== 'system') setLens('system');
    return setFocus(sysNeighbors(id));
  }
  if (t.dataset.unremove){ cancelRemoval(doc, t.dataset.unremove); ui.decEdit = null; setFocus(null); return update(); }
  if (t.dataset.propgo){
    const x = ui.proposal;
    const r = proposePiece(doc, {kind:x.kind, tech:x.tech, name:x.name, question:x.question, connection:x.connection || undefined, from:x.from || undefined, ...(x.kind === 'app' ? {app:{role:x.role, eco:x.eco}} : {})});
    ui.proposal = null; ui.decEdit = r.decision; update();
    if (ui.lens !== 'system') setLens('system');
    return setFocus(sysNeighbors(r.piece));
  }
  if (t.dataset.rqedit){ ui.reqEdit = ui.reqEdit === t.dataset.rqedit ? null : t.dataset.rqedit; return source === 'document' ? renderDocRail() : renderRail(); }
  if (t.dataset.rqpri){ editRequirement(source, source === 'document' ? doc : config, t.dataset.rqpri, {priority:t.dataset.v}); return update(); }
  if (t.dataset.rqunlink){ const id = t.dataset.rqunlink, r = plan.doc.requirements.find(x => x.id === id); editRequirement(source, source === 'document' ? doc : config, id, {pieces:(r.pieces || []).filter(x => x !== t.dataset.v)}); return update(); }
  if (t.dataset.addreq) return addCustomRequirement();
  if (t.dataset.todoc){
    // The form stays saved under its own key, so opening the document loses nothing: no question, no kept copy.
    return replaceWork({source:'document', doc:parseDocument(serialize(plan.doc))}, 'Opened as an architecture document', '', false, false);
  }
  if (t.dataset.rmdocreq){ doc.requirements = doc.requirements.filter(r => r.id !== t.dataset.rmdocreq); for (const x of doc.decisions) if (x.requirements) x.requirements = x.requirements.filter(id => id !== t.dataset.rmdocreq); return update(); }
  if (source === 'document') return;
  if (t.dataset.toggle){ ui.open = ui.open === t.dataset.toggle ? null : t.dataset.toggle; renderRail(); return; }
  if (t.dataset.go) return focusQuestion(t.dataset.go, t.dataset.gk || null);
  if (t.dataset.q){ config[t.dataset.q] = t.dataset.v; return update(); }
  if (t.dataset.mq){ const k = t.dataset.mq, v = t.dataset.v; config[k] = config[k].includes(v) ? config[k].filter(x => x !== v) : config[k].concat(v); return update(); }
  if (t.dataset.req){ const r = t.dataset.req; config.requirements = config.requirements.includes(r) ? config.requirements.filter(x => x !== r) : config.requirements.concat(r); return update(); }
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
  if (t.dataset.present){ const id = t.dataset.present, p = config.present || []; config.present = p.includes(id) ? p.filter(x => x !== id) : p.concat(id); return update(); }
  if (t.dataset.presentall){ config.present = t.dataset.presentall === '1' ? model.units.map(u => u.id) : []; return update(); }
});
rail.addEventListener('input', ev => {
  if (readOnly) return;
  const t = ev.target, d = t.dataset;
  if (d.rqacc){ editRequirement(source, source === 'document' ? doc : config, d.rqacc, {acceptance:t.value}); return update({keepRail:true}); }
  if (d.decf){ editDecision(doc, d.dec, d.decf, t.value); return update({keepRail:true}); }
  if (d.remf === 'reason'){ ui.removal.reason = t.value; return; }
  if (d.prop === 'name' || d.prop === 'question'){ ui.proposal[d.prop] = t.value; const go = rail.querySelector('[data-propgo]'); if (go && d.prop === 'name' && ui.proposal.tech === 'custom') go.disabled = !t.value.trim(); return; }
  if (source === 'document') return;
  if (d.text){ config[d.text] = t.value; update({keepRail:true}); }
  else if (d.appname){ config.apps.find(a => a.id === d.appname).name = t.value.trim().toLowerCase(); update({keepRail:true}); }
  else if (d.appeco){ config.apps.find(a => a.id === d.appeco).customEco = t.value; update({keepRail:true}); }
  else if (d.custom){ config.custom[d.custom] = {...(config.custom[d.custom] || {}), [d.cf]: t.value}; update({keepRail:true}); }
  else if (d.appcustom){ const a = config.apps.find(x => x.id === d.appcustom); a.custom = {...(a.custom || {}), [d.cf]: t.value}; update({keepRail:true}); }
});
rail.addEventListener('change', ev => {
  if (readOnly) return;
  const t = ev.target, d = t.dataset;
  if (d.rqlink){ if (!t.value) return; const r = plan.doc.requirements.find(x => x.id === d.rqlink); editRequirement(source, source === 'document' ? doc : config, d.rqlink, {pieces:[...(r.pieces || []), t.value]}); return update(); }
  if (d.rqacc || d.decf) return update();
  if (d.remf === 'piece'){ ui.removal.piece = t.value; return renderDocRail(); }
  if (d.prop && d.prop !== 'name' && d.prop !== 'question'){
    ui.proposal[d.prop] = t.value;
    if (d.prop === 'kind'){ ui.proposal.tech = ''; ui.proposal.connection = ''; }
    if (d.prop === 'role' || d.prop === 'eco') ui.proposal.tech = '';
    return renderDocRail();
  }
  if (d.connf){ ui.conn = {...(ui.conn || {}), [d.connf]: t.value}; return renderDocRail(); }
  if (d.appname || d.text || d.custom || d.appcustom || d.appeco) renderRail();
});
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
let presenting = false, ownLayout = null;
const DOCK = 44, LIMITS = {rail:[260, 600], prompt:[340, 900]};
function applyLayout(){
  main.style.setProperty('--railW', (layout.railOpen ? layout.railW : DOCK) + 'px');
  main.style.setProperty('--promptW', (layout.promptOpen ? layout.promptW : DOCK) + 'px');
  main.classList.toggle('rail-collapsed', !layout.railOpen);
  main.classList.toggle('prompt-collapsed', !layout.promptOpen);
  // The presentation layout is the page's, not the person's preference: it is never saved.
  if (!presenting) try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)); } catch(_){}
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
  for (const u of model.units) N.push({id:u.id, kind:'unit', cat:u.cat, label:u.label, sub:u.sub, w:NW, h:NH, u, err:errRefs.has(u.id), icon:u.icon || u.tech, custom:u.custom, present:model.present.has(u.id)});
  for (const g of model.an.gaps) N.push({id:g.id, kind:'gap', cat:'gap', band:g.band, label:g.label, sub:'pending decision', w:NW, h:NH, g});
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
  g.setAttribute('class', `n ${n.kind}${n.err ? ' err' : ''}${n.custom ? ' custom' : ''}${n.present ? ' present' : ''}`);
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
  kick.textContent = n.kind === 'gap' ? '◌ pending' : n.cat === 'app' ? `${APP_KINDS[n.u.kind].label} · ${n.u.eco === 'other' ? 'other' : ECOSYSTEMS[n.u.eco].label}` : n.custom ? `${CATEGORIES[n.cat].label} · custom` : CATEGORIES[n.cat].label;
  if (n.present) kick.textContent += ' · exists';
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
/* Touch: one finger moves the map, two fingers zoom it. A finger that moved does not also tap a piece. */
const touches = new Map(); let pinch = null, touchMoved = false;
svg.addEventListener('pointerdown', ev => {
  if (ev.pointerType !== 'touch') return;
  touches.set(ev.pointerId, {x:ev.clientX, y:ev.clientY});
  if (touches.size === 1) touchMoved = false;
  pinch = null;
});
svg.addEventListener('pointermove', ev => {
  const t = touches.get(ev.pointerId); if (!t) return;
  const pts = [...touches.values()];
  if (touches.size === 1){
    const dx = ev.clientX - t.x, dy = ev.clientY - t.y;
    if (!touchMoved && Math.hypot(dx, dy) < 6) return;
    touchMoved = true; view.x += dx; view.y += dy; applyView();
  } else if (touches.size === 2){
    const [a, b] = pts, o = touches.get(ev.pointerId === [...touches.keys()][0] ? [...touches.keys()][1] : [...touches.keys()][0]);
    const dist = Math.hypot(ev.clientX - o.x, ev.clientY - o.y), r = svg.getBoundingClientRect();
    const mid = {x:(ev.clientX + o.x)/2 - r.left, y:(ev.clientY + o.y)/2 - r.top};
    if (pinch){ view.x += mid.x - pinch.mid.x; view.y += mid.y - pinch.mid.y; zoomAt(dist / pinch.dist, mid.x, mid.y); }
    pinch = {dist, mid}; touchMoved = true; void a; void b;
  }
  t.x = ev.clientX; t.y = ev.clientY;
});
const endTouch = ev => { touches.delete(ev.pointerId); if (touches.size < 2) pinch = null; };
svg.addEventListener('pointerup', endTouch); svg.addEventListener('pointercancel', endTouch);
svg.addEventListener('dblclick', ev => { if (!ev.target.closest('.n,.fchip')) resetView(); });
document.querySelector('.zoom').addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  if (b.dataset.z === 'fit') return resetView();
  zoomAt(b.dataset.z === 'in' ? 1.25 : 0.8, svg.clientWidth/2, svg.clientHeight/2);
});

let lastBounds = null, lastLens = null, lastFlow = null;
function fit(bounds){
  const W = svg.clientWidth, H = svg.clientHeight; if (!W || !H || !bounds) return;
  const narrow = W < 760, padX = narrow ? 16 : 56, top = presenting ? (narrow ? 64 : 40) : lastLens === 'flow' ? 100 : 64, bottom = presenting ? (narrow ? 150 : 72) : 64;
  // In the presentation the card on the right takes its width out of the map's room, on screens wide enough for both.
  const card = presenting && !aboutEl.hidden && !aboutEl.classList.contains('shut') && W > 760 ? aboutEl.offsetWidth + 16 : 0;
  const bw = Math.max(1, bounds.maxX - bounds.minX), bh = Math.max(1, bounds.maxY - bounds.minY);
  const s = Math.min((W - card - padX*2)/bw, (H - top - bottom)/bh, presenting ? 1.6 : 1.15);
  const tx = (W - card)/2 - s*(bounds.minX + bw/2), ty = top + (H - top - bottom)/2 - s*(bounds.minY + bh/2);
  scene.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
}
const refit = () => fit(lastBounds);

function renderFlowbar(){
  const fb = document.getElementById('flowbar');
  const ids = new Set(model.flows.map(f => f.id));
  if (!ids.has(ui.flow)) ui.flow = model.flows[0] ? model.flows[0].id : 'request';
  fb.innerHTML = Object.entries(FLOW_META).map(([id, m]) => `<button data-flow="${id}" class="${ui.flow === id ? 'on' : ''}" ${ids.has(id) ? '' : 'disabled title="Does not apply to this architecture"'}>${m.label}</button>`).join('');
}
document.getElementById('flowbar').addEventListener('click', ev => {
  const b = ev.target.closest('button[data-flow]'); if (!b || b.disabled) return;
  ui.flow = b.dataset.flow; setFocus(null); tip.classList.remove('on'); renderCanvas();
});

/* ---------- system lens: the architecture document ---------- */
let gS = null, sysGraph = null;
const sysNodeEls = new Map(), sysEdgeEls = new Map();
const ISSUE_COLOR = {block:'var(--err)', warn:'var(--gap)', info:'#8b919c'};
function paintPiece(g, n){
  if (n.kind === 'req'){
    paintNode(g, {...n, ok:n.met});
    g.classList.add('sys'); if (!n.met) g.classList.add('p-' + n.priority);
    if (!n.met && n.priority === 'must') g.children[5].setAttribute('fill', '#ff6b6b');
    return;
  }
  g.dataset.id = n.id;
  g.setAttribute('class', `n unit sys st-${n.state}${n.custom ? ' custom' : ''}${n.issue ? ' is-' + n.issue : ''}${n.active ? '' : ' inactive'}`);
  const [body, acc, kick, ttl, sub, st, icon] = g.children;
  const color = CATEGORIES[n.cat].color;
  Object.entries({x:-n.w/2, y:-n.h/2, width:n.w, height:n.h, rx:10}).forEach(([k, v]) => body.setAttribute(k, v));
  body.setAttribute('stroke', color + '55');
  Object.entries({x:-n.w/2, y:-n.h/2 + 10, width:3, height:n.h - 20, rx:1.5, fill:color}).forEach(([k, v]) => acc.setAttribute(k, v));
  const ix = n.w/2 - 25, iy = -n.h/2 + 9;
  icon.innerHTML = n.p.tech === 'custom'
    ? `<g transform="translate(${ix} ${iy})"><rect width="15" height="15" rx="4.2" fill="none" stroke="#9aa1ac" stroke-opacity=".7" stroke-dasharray="2 2"/><text x="7.5" y="10.2" text-anchor="middle" font-size="6.9" font-family="IBM Plex Mono, monospace" font-weight="600" fill="#9aa1ac">${esc(initials(n.label))}</text></g>`
    : iconSVG(n.p.tech, ix, iy, 15);
  kick.setAttribute('x', -n.w/2 + 14); kick.setAttribute('y', -n.h/2 + 17); kick.textContent = trunc(n.kicker, 24);
  ttl.setAttribute('x', -n.w/2 + 14); ttl.setAttribute('y', 5); ttl.textContent = trunc(n.label, 21);
  sub.setAttribute('x', -n.w/2 + 14); sub.setAttribute('y', n.h/2 - 10); sub.textContent = trunc(n.sub || '', 24);
  if (n.issue){ st.setAttribute('cx', n.w/2 - 11); st.setAttribute('cy', n.h/2 - 11); st.setAttribute('r', 3.5); st.setAttribute('fill', ISSUE_COLOR[n.issue]); }
  else st.setAttribute('r', 0);
}
function renderSystem(){
  if (!gS){ gS = mk('g', {id:'gSystem'}); gS.append(mk('g', {class:'lay guide'}), mk('g', {}), mk('g', {})); scene.appendChild(gS); bindSystemEvents(); }
  const [gGuide, gEdge, gNode] = gS.children;
  if (lastLens !== 'system') resetView();
  lastLens = 'system';
  stage.classList.add('arch'); stage.classList.remove('flow');
  document.getElementById('flowbar').innerHTML = '';
  syncLensButtons();
  [gN, gE, gB, gA, gP].forEach(g => { g.style.opacity = 0; g.style.pointerEvents = 'none'; });
  renderFlow(null);
  gS.style.opacity = 1; gS.style.pointerEvents = '';
  const G = sysGraph = systemGraph(plan.doc, plan.analysis);
  const byId = new Map(G.nodes.map(n => [n.id, n]));
  const B = G.guides;
  gGuide.innerHTML = B.bands.map((b, i) => b.platform
      ? `<rect class="pframe${b.state === 'removing' ? ' removing' : ''}" x="${b.left}" y="${b.top + 8}" width="${b.right - b.left}" height="${b.bottom - b.top - 8}" rx="16"/><text class="plabel" x="${b.left + 14}" y="${b.y}">${esc(b.label)}</text>`
      : `${i && !B.bands[i-1].platform ? `<line x1="${B.left}" x2="${B.right}" y1="${B.bands[i-1].sep}" y2="${B.bands[i-1].sep}"/>` : ''}<text x="${B.left}" y="${b.y}">${esc(b.label)}</text>`).join('') +
    (B.sideCount ? `<text x="${B.side}" y="${B.sideTop}">Delivery & tooling</text><line x1="${B.side - 35}" x2="${B.side - 35}" y1="${B.sideTop - 10}" y2="${B.sideBottom}"/>` : '');
  gNode.replaceChildren(); sysNodeEls.clear();
  for (const n of G.nodes){
    const el = buildNodeEl(); paintPiece(el, n);
    const p = G.pos.get(n.id); el.style.transition = 'none'; el.style.transform = `translate(${p.x}px, ${p.y}px)`;
    gNode.appendChild(el); sysNodeEls.set(n.id, el);
  }
  gEdge.replaceChildren(); sysEdgeEls.clear();
  for (const e of G.edges){
    const d = edgePath(G.pos.get(e.a), G.pos.get(e.b), byId.get(e.a), byId.get(e.b));
    const cls = e.k === 'req' ? 'e req' : `e conn k-${e.c.kind} s-${e.status}${e.active ? '' : ' off'}`;
    const el = mk('path', {class:cls, d, ...(e.k === 'conn' ? {'marker-end':'url(#arrS)'} : {})});
    el.dataset.a = e.a; el.dataset.b = e.b;
    gEdge.appendChild(el); sysEdgeEls.set(e.id, el);
  }
  let minX = Math.min(B.left - 50, ...G.nodes.map(n => G.pos.get(n.id).x - n.w/2)), maxX = Math.max(B.right + 50, ...G.nodes.map(n => G.pos.get(n.id).x + n.w/2));
  let minY = Math.min(...G.nodes.map(n => G.pos.get(n.id).y - n.h/2)) - 40, maxY = Math.max(...G.nodes.map(n => G.pos.get(n.id).y + n.h/2)) + 10;
  if (!G.nodes.length){ minX = -300; maxX = 300; minY = -100; maxY = 100; }
  lastBounds = {minX, minY, maxX, maxY};
  fit(lastBounds);
  renderHud('system');
}
function syncLensButtons(){
  document.querySelectorAll('#lens button').forEach(b => {
    b.classList.toggle('on', b.dataset.lens === ui.lens);
    const off = source === 'document' && b.dataset.lens !== 'system';
    b.disabled = off; b.title = off ? 'Available in the form' : '';
  });
}
function sysNeighbors(id){
  const s = new Set([id]);
  sysEdgeEls.forEach(el => { if (el.dataset.a === id) s.add(el.dataset.b); if (el.dataset.b === id) s.add(el.dataset.a); });
  return [...s];
}
function sysTip(id){
  const d = plan.doc, a = plan.analysis, ev = a.evaluation;
  const name = pid => { const p = d.pieces.find(x => x.id === pid); return p ? pieceLabel(p) : pid; };
  const issuesOf = ref => a.issues.filter(i => i.refs.includes(ref)).map(i => `<p class="ti ${i.level}">${esc(describeIssue(i, d))}</p>`).join('');
  if (id.startsWith('req:')){
    const r = d.requirements.find(x => 'req:' + x.id === id); if (!r) return '';
    const st = ev.requirements[r.id];
    return `<div class="k" style="color:var(--req)">${PRIORITY_LABEL[r.priority]} requirement</div><h5>${esc(r.text)}</h5>
      ${r.acceptance ? `<p><i>Criterion:</i> ${esc(r.acceptance)}</p>` : ''}
      <p>${st.met ? 'Met by: ' + st.by.map(x => esc(name(x))).join(', ') : `Not met${st.missing.length ? ': missing ' + st.missing.map(c => `<code>${esc(c)}</code>`).join(', ') : ''}${st.missingPieces.length ? ' · pieces not in the system: ' + st.missingPieces.map(x => esc(name(x))).join(', ') : ''}`}</p>${issuesOf(r.id)}`;
  }
  const n = sysGraph && sysGraph.nodes.find(x => x.id === id); if (!n) return '';
  const p = n.p, st = ev.pieces[p.id], dec = decisionsFor(d, p.id)[0];
  const conns = d.connections.filter(c => c.from === p.id || c.to === p.id).map(c => `<li>${c.from === p.id ? '→' : '←'} ${esc(name(c.from === p.id ? c.to : c.from))} <code>${esc(c.kind)}</code>${c.side ? ` <i>${c.side === 'client' ? 'browser' : 'server'}</i>` : ''}${c.label ? ` · ${esc(c.label)}` : ''}${c.status !== 'existing' ? ` <i>(${c.status === 'proposed' ? 'proposed' : 'being removed'})</i>` : ''}</li>`).slice(0, 7).join('');
  const caps = claimedCapabilities(p).map(c => `<code class="${st.capabilities.includes(c) ? '' : 'nocap'}" title="${st.capabilities.includes(c) ? 'counts' : 'does not count: something it requires is missing'}">${esc(c)}</code>`).join(' ');
  const serves = d.requirements.filter(r => ev.requirements[r.id].by.includes(p.id)).map(r => esc(r.text));
  const cmp = compare(d, [p.id]);
  const what = st.active
    ? (cmp.requirementsGained.length ? `<p><b>Without it, these fall:</b> ${cmp.requirementsGained.map(r => esc(d.requirements.find(x => x.id === r).text)).join('; ')}</p>` : '<p><b>Without it:</b> no requirement falls.</p>')
    : (cmp.requirementsGained.length ? `<p><b>With it, these become met:</b> ${cmp.requirementsGained.map(r => esc(d.requirements.find(x => x.id === r).text)).join('; ')}</p>` : '');
  const along = cmp.bringsAlong.length ? `<dt>depends on</dt><dd>${cmp.bringsAlong.map(x => esc(name(x))).join(', ')}</dd>` : '';
  const desc = p.tech === 'custom' ? '' : (T(p.tech) || {}).desc || '';
  return `<div class="k" style="color:${CATEGORIES[n.cat].color}">${esc(n.kindLabel)} · ${esc(n.stateLabel)}</div><h5>${p.tech === 'custom' ? '' : iconHTML(p.tech)}${esc(n.label)}</h5>${desc ? `<p class="tdesc">${esc(desc)}</p>` : ''}<dl>
      <dt>technology</dt><dd>${esc(p.tech === 'custom' ? (p.custom && p.custom.name ? p.custom.name + ' (custom)' : 'unnamed') : n.sub)}</dd>
      ${caps ? `<dt>provides</dt><dd>${caps}</dd>` : ''}${along}
      ${dec ? `<dt>decision</dt><dd>${OUTCOME_LABEL[dec.outcome]}${dec.reason ? ' · ' + esc(dec.reason) : ''}${dec.condition ? ` · <i>reopen when:</i> ${esc(dec.condition)}` : ''}</dd>` : ''}
    </dl>${conns ? `<ul class="tconn">${conns}</ul>` : ''}${serves.length ? `<p>Serves: ${serves.join('; ')}</p>` : ''}${what}${issuesOf(p.id)}${p.notes ? `<p class="muted">${esc(p.notes)}</p>` : ''}`;
}
function bindSystemEvents(){
  gS.addEventListener('mouseover', ev => {
    const g = ev.target.closest('.n'); if (!g) return;
    const id = g.dataset.id;
    setFocus(sysNeighbors(id));
    if (!(presenting && NO_HOVER.matches)){ tip.innerHTML = sysTip(id); tip.classList.add('on'); }
    if (source === 'document') highlightPrompt(id);
  });
  // A click or a tap opens what the piece does: no hover needed.
  gS.addEventListener('click', ev => {
    const g = ev.target.closest('.n'); if (!g || !presenting || touchMoved) return;
    tip.classList.remove('on'); openDetail(g.dataset.id);
  });
  gS.addEventListener('mousemove', moveTip);
  gS.addEventListener('mouseout', ev => {
    if (ev.relatedTarget && ev.relatedTarget.closest && ev.relatedTarget.closest('.n') === ev.target.closest('.n')) return;
    setFocus(presenting && !detailEl.hidden ? sysNeighbors(detailEl.dataset.id) : null); tip.classList.remove('on'); highlightPrompt(null);
  });
}
function renderCanvas(){
  if (source === 'document') ui.lens = 'system';
  if (ui.lens === 'system') return renderSystem();
  if (gS){ gS.style.opacity = 0; gS.style.pointerEvents = 'none'; }
  [gN, gE, gB].forEach(g => { g.style.opacity = ''; g.style.pointerEvents = ''; });
  const planOk = !!model.plan.prs;
  const lens = ui.lens === 'plan' && !planOk ? 'arch' : ui.lens;
  renderFlowbar();
  if (lens !== lastLens || (lens === 'flow' && ui.flow !== lastFlow)) resetView();
  lastLens = lens; lastFlow = ui.flow;
  stage.classList.toggle('arch', lens === 'arch');
  stage.classList.toggle('flow', lens === 'flow');
  syncLensButtons();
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
    num.setAttribute('x', b.x + 14); num.setAttribute('y', b.y + 22); num.setAttribute('fill', color); num.textContent = single ? 'SINGLE PR' : `PR ${b.p.n}`;
    const nw = (single ? 8 : String(b.p.n).length + 3) * 7.2 + 22;
    ttl.setAttribute('x', b.x + nw); ttl.setAttribute('y', b.y + 22); ttl.textContent = trunc(b.p.title, Math.floor((b.w - nw - 10)/7));
    meta.setAttribute('x', b.x + 14); meta.setAttribute('y', b.y + 37);
    meta.textContent = b.p.direct.length ? '↳ after ' + b.p.direct.map(d => 'PR ' + model.plan.pById.get(d).n).join(', ') : (single ? `${b.p.units.length} stages, in order` : '● starting point');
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
      (G.sideCount ? `<text x="${G.side}" y="${G.sideTop}">Quality & delivery</text><line x1="${G.side - 35}" x2="${G.side - 35}" y1="${G.sideTop - 10}" y2="${G.sideBottom}"/>` : '');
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
    h += `<path class="${a.cls} arc" data-ref="${esc(a.ref)}" d="M ${RS} ${a.y} C ${a.xr} ${a.y}, ${a.xr} ${y0}, ${RS - 7} ${y0}" marker-end="url(#${a.marker})"/>`;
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
    if (!s.chips.length) h += `<text class="fempty" x="${FHEAD}" y="${s.y + 37}">— passes through</text>`;
    for (const ch of s.chips){
      const K = KIND[ch.kind];
      h += `<g class="fchip" data-ref="${esc(ch.ref)}" data-detail="${esc(ch.detail)}" data-label="${esc(ch.label)}"><rect x="${ch.x}" y="${s.y + ch.y}" width="${ch.w}" height="26" rx="7" stroke="${K.color}55"/><text class="ic" x="${ch.x + 10}" y="${s.y + ch.y + 17}" fill="${K.color}">${K.glyph}</text><text x="${ch.x + 24}" y="${s.y + ch.y + 17}">${esc(ch.label)}</text></g>`;
    }
  }
  let rx = FW + 34;
  const top = st[0].y, bot = st[st.length-1].y + st[st.length-1].h;
  flow.rails.forEach((r, ri) => {
    h += `<rect class="rail-r" x="${rx}" y="${top}" width="116" height="${bot - top}" rx="12" data-ref="${esc(r.refs.join(' '))}"/>`;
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
  if (lens === 'system'){
    document.getElementById('hud').innerHTML = [['','existing / decided'],['st-adopted','adopted'],['st-pending','being decided'],['st-deferred','deferred'],['st-removing','being removed']]
      .map(([c, l]) => `<span><i class="sw ${c}"></i>${l}</span>`).join('') + '<span><i class="ln" style="background:#5b6372"></i>connection</span><span><i class="ln" style="background:#ff7eb6"></i>real time</span><span><i class="ln" style="background:#e9dfc6"></i>meets a requirement</span>';
    document.getElementById('exclusions').innerHTML = '';
    return;
  }
  if (lens === 'arch') items = [['req','Requirement'],['app','Application'],['runtime','The glue'],['data','Data & access'],['integ','Integration'],['found','Foundation'],['qual','Quality'],['deliv','Delivery']].map(([k, l]) => `<span><i style="background:${CATEGORIES[k].color}"></i>${l}</span>`).join('') + `<span><i class="dash"></i>Unresolved</span>`;
  else if (lens === 'flow') items = `<span><i class="ln" style="background:#7aa7ff"></i>flow</span><span><i class="ln" style="background:#5fd38d"></i>early answer</span><span><i class="ln" style="background:#ff6b6b"></i>rejection</span>` +
    Object.entries({cache:'cache',auth:'identity',guard:'protection',err:'errors'}).map(([k, l]) => `<span><b style="color:${KIND[k].color};font-family:var(--mono)">${KIND[k].glyph}</b>${l}</span>`).join('');
  else if (m.plan.prs) items = `<span>${STRATEGIES[config.strategy].label}</span><span style="color:var(--text)">${m.plan.prs.length} PR${m.plan.prs.length > 1 ? 's' : ''}</span><span>${m.units.length} units</span><span>${Math.max(...m.plan.prs.map(p => p.level))+1} stage(s)</span><span style="color:var(--ok)">→ 1 prompt</span>`;
  document.getElementById('hud').innerHTML = items;
  document.getElementById('exclusions').innerHTML = m.an.ex.length ? `<h4>Explicitly excluded</h4><div>${m.an.ex.map(x => `<span>${x.label}</span>`).join('')}</div>` : '';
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
  if (lastLens === 'system'){
    svg.classList.add('focus');
    sysNodeEls.forEach((el, id) => el.classList.toggle('hl', S.has(id)));
    sysEdgeEls.forEach(el => el.classList.toggle('hl', S.has(el.dataset.a) && S.has(el.dataset.b)));
    return;
  }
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
    return `<div class="k" style="color:${CATEGORIES[u.cat].color}">${u.cat === 'app' ? APP_KINDS[u.kind].label : CATEGORIES[u.cat].label}${u.custom ? ' · custom solution' : ''}</div><h5>${iconHTML(u.icon || u.tech)}${esc(u.label)}</h5><dl>
      <dt>choice</dt><dd>${esc(u.sub || tl(u.tech))}</dd>
      ${u.app ? `<dt>language</dt><dd>${esc(appEcoLabel(u.app))}</dd>` : ''}
      ${u.app && u.app.port ? `<dt>path</dt><dd>${esc(u.app.path)} · :${u.app.port}</dd>` : ''}
      <dt>depends on</dt><dd>${deps.length ? deps.map(esc).join(', ') : '—'}</dd>
      ${users.length ? `<dt>used by</dt><dd>${users.map(esc).join(', ')}</dd>` : ''}
      ${pr ? `<dt>delivery</dt><dd>${m.plan.prs.length === 1 ? 'Single PR' : 'PR '+pr.n+' · '+esc(pr.title)}</dd>` : ''}
      ${u.skill ? `<dt>skill</dt><dd>${u.skill} (optional)</dd>` : ''}</dl>
      ${why.length ? `<p>Serves: ${why.map(esc).join('; ')}</p>` : ''}<div class="hint">click to edit the decision</div>`;
  }
  const g = m.an.gaps.find(x => x.id === id);
  if (g) return `<div class="k" style="color:var(--gap)">Pending decision</div><h5>${g.label}</h5><p>${g.hint}</p><p>In the prompt: listed under <i>Unresolved decisions</i>; the agent does not choose for you.</p><div class="hint">click to resolve</div>`;
  const r = m.an.reqs.find(x => 'req:'+x.r.id === id);
  if (r) return `<div class="k" style="color:var(--req)">Business requirement</div><h5>${r.r.label}</h5><p>${r.sat ? 'Met by: ' + r.sat.map(s => esc(m.units.find(u => u.id === s).label)).join(', ') : 'Nothing selected meets it yet.'}</p>`;
  const f = m.an.free.find(x => 'req:free:'+x.id === id);
  if (f) return `<div class="k" style="color:var(--app)">Free-text requirement</div><h5>${esc(f.text)}</h5><p>Goes into the prompt as context: the architecture must stay compatible with it, but it does not become a decision on the map.</p>`;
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
    tip.innerHTML = `<div class="k" style="color:${u ? CATEGORIES[u.cat].color : 'var(--gap)'}">${u ? `${CATEGORIES[u.cat].label} · ${esc(u.label)}` : 'Pending decision'}</div><h5>${esc(el.dataset.label)}</h5><p style="font-family:var(--mono);font-size:11px;color:#c9ced8">${esc(el.dataset.detail)}</p><div class="hint">click to edit the decision</div>`;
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
const promptText = () => source === 'document' ? documentPromptText(plan.blocks) : promptMarkdown(model.blocks);
function renderPrompt(){
  const m = model, meta = document.getElementById('promptMeta');
  const blocks = plan.blocks;
  if (!blocks){
    const legacyErrs = source === 'form' && m.errs.length ? m.errs : null;
    const items = legacyErrs
      ? legacyErrs.map(er => `<button data-go="${esc((er.fix || {}).s || er.s)}" data-gk="${esc((er.fix || {}).k || '')}">→ ${esc(er.msg)}</button>`)
      : plan.blockers.map(i => i.code === 'decision.deploy-undecided' ? deferDeployHTML(i)
        : `<button data-ref="${esc(i.refs[0])}">→ ${esc(describeIssue(i, plan.doc))}</button>${source === 'document' && i.code === 'piece.requires-unmet' ? `<div class="fixes">${fixesHTML(doc, i.refs[0])}</div>` : ''}`);
    promptBody.innerHTML = `<div class="blocked"><h3>The prompt is waiting on ${items.length} fix${items.length > 1 ? 'es' : ''}</h3>${legacyErrs ? 'The configuration does not produce a prompt yet.' : 'The architecture does not hold yet: nothing is generated while something blocks.'} Resolve:${items.join('')}</div>`;
    meta.innerHTML = `<span style="color:var(--err)">${legacyErrs ? 'blocked by validation' : 'blocked by the architecture rules'}</span>`;
    document.getElementById('oneBadge').style.opacity = .3;
    return;
  }
  document.getElementById('oneBadge').style.opacity = 1;
  let inFence = false;
  promptBody.innerHTML = blocks.map(b => {
    const html = b.text.split('\n').map(l => { if (l.startsWith('```')){ inFence = !inFence; return `<span class="fence">${esc(l)}</span>`; } return inFence ? `<span class="fence">${esc(l)}</span>` : mdLine(l); }).join('\n');
    return `<div class="pb"${b.refs.length ? ` data-refs="${esc(b.refs.join(' '))}"` : ''}>${html || ' '}</div>`;
  }).join('');
  const md = promptText();
  const prs = source === 'document' ? blocks.filter(b => b.text.startsWith('### PR ')).length : m.plan.prs.length;
  meta.innerHTML = `<span><b>${prs}</b> PR${prs === 1 ? '' : 's'} inside</span><span><b>${md.split('\n').length}</b> lines</span><span>~<b>${Math.round(md.length/4).toLocaleString('en-US')}</b> tokens</span><span>#${source === 'document' ? documentFingerprint(plan.doc) : fingerprint(config)}</span>`;
}
promptBody.addEventListener('mouseover', ev => { const b = ev.target.closest('.pb[data-refs]'); if (b) setFocus(b.dataset.refs.split(' ')); });
promptBody.addEventListener('mouseout', ev => { if (!ev.relatedTarget || !ev.relatedTarget.closest || !ev.relatedTarget.closest('.pb[data-refs]')) setFocus(null); });
promptBody.addEventListener('click', ev => {
  const s = ev.target.closest('[data-defersave]'); if (s) return readOnly ? undefined : saveDeferral();
  if (ev.target.closest('.deferform')) return;
  const r = ev.target.closest('[data-ref]'); if (r){ if (ui.lens !== 'system') setLens('system'); return setFocus(sysNeighbors(r.dataset.ref)); }
  const b = ev.target.closest('[data-go]'); if (b) focusQuestion(b.dataset.go, b.dataset.gk || null);
});
/* A deployment target nobody decided (stage 5): choose one, or defer it with a reason and a condition. */
function deferDeployHTML(i){
  const d = (config.deferrals && config.deferrals.deploy) || {};
  return `<div class="deferblock"><button data-go="delivery" data-gk="deploy">→ ${esc(describeIssue(i, plan.doc))}</button>
    <div class="deferform"><span class="rql">Or defer it</span>
      <input class="field sm" data-defer="reason" value="${esc(d.reason || '')}" placeholder="Why not now (e.g. hosting is chosen after the first version)">
      <input class="field sm" data-defer="condition" value="${esc(d.condition || '')}" placeholder="Reopen when (e.g. the first version is ready for users)">
      <button class="btn sm" data-defersave="1">Defer the decision</button></div></div>`;
}
function saveDeferral(){
  const v = k => (promptBody.querySelector(`[data-defer="${k}"]`) || {}).value || '';
  const reason = v('reason').trim(), condition = v('condition').trim();
  if (!reason || !condition) return toast('A deferral needs both a reason and a condition to reopen it');
  config.deferrals = {deploy: {reason, condition}}; update(); toast('Decision deferred');
}
/* Warnings and notes from the architecture rules, above the prompt. */
function renderIssues(){
  const el = document.getElementById('issues');
  const list = plan.analysis.issues.filter(i => i.level !== 'block' || plan.blocks);
  // In the form, a piece no requirement asks for can be kept with a recorded reason (stage 4).
  const kept = source === 'form' ? Object.entries(config.decisions || {}) : [];
  const deferred = source === 'form' && config.deferrals && config.deferrals.deploy && plan.blocks ? config.deferrals.deploy : null;
  if (!list.length && !kept.length && !deferred){ el.innerHTML = ''; return; }
  const count = l => list.filter(i => i.level === l).length;
  const label = [['block','block'],['warn','warning'],['info','note']].filter(([l]) => count(l)).map(([l, w]) => `<span class="${l}">${count(l)} ${w}${count(l) > 1 ? 's' : ''}</span>`).join(' · ') || 'nothing pending';
  const name = id => { const p = plan.doc.pieces.find(x => x.id === id); return p ? pieceLabel(p) : id; };
  const item = i => {
    const canJustify = source === 'form' && i.code === 'piece.unjustified';
    const open = canJustify && ui.justify === i.refs[0];
    return `<li class="${i.level}" data-ref="${esc(i.refs[0])}">${esc(describeIssue(i, plan.doc))}${canJustify && !open ? ` <button class="linkbtn" data-justify="${esc(i.refs[0])}">record a reason</button>` : ''}
      ${open ? `<div class="just"><input class="field sm" data-justtext="${esc(i.refs[0])}" placeholder="Why keep ${esc(name(i.refs[0]))}?"><button class="btn sm" data-justsave="${esc(i.refs[0])}">Save</button></div>` : ''}</li>`;
  };
  const keptHTML = kept.length ? `<div class="kept"><span class="rql">Kept by decision</span>${kept.map(([id, why]) => `<div class="keptrow" data-ref="${esc(id)}"><b>${esc(name(id))}</b> <span>${esc(why)}</span><button class="x" data-unjustify="${esc(id)}" title="Delete the reason" aria-label="Delete the reason for ${esc(name(id))}">✕</button></div>`).join('')}</div>` : '';
  const deferHTML = deferred ? `<div class="kept"><span class="rql">Deferred</span><div class="keptrow" data-ref="gap:deploy"><b>Deployment target</b> <span>${esc(deferred.reason)} Reopen when: ${esc(deferred.condition)}</span><button class="x" data-undefer="1" title="Undo the deferral" aria-label="Undo the deferral of the deployment target">✕</button></div></div>` : '';
  el.innerHTML = `<details ${ui.issuesOpen ? 'open' : ''}><summary>Architecture rules: ${label}</summary><ul>${list.map(item).join('')}</ul>${keptHTML}${deferHTML}</details>`;
}
function saveJustification(id){
  const input = document.querySelector(`#issues [data-justtext="${CSS.escape(id)}"]`); const why = input && input.value.trim(); if (!why) return;
  config.decisions = {...(config.decisions || {}), [id]: why}; ui.justify = null; update(); toast('Reason recorded');
}
document.getElementById('issues').addEventListener('toggle', ev => { ui.issuesOpen = ev.target.open; }, true);
document.getElementById('issues').addEventListener('click', ev => {
  const b = ev.target.closest('button');
  if (readOnly && b && (b.dataset.justify || b.dataset.justsave || b.dataset.unjustify || b.dataset.undefer)) return;
  if (b && b.dataset.justify){ ui.justify = b.dataset.justify; renderIssues(); const i = document.querySelector('#issues [data-justtext]'); if (i) i.focus(); return; }
  if (b && b.dataset.justsave) return saveJustification(b.dataset.justsave);
  if (b && b.dataset.undefer){ delete config.deferrals; return update(); }
  if (b && b.dataset.unjustify){ const {[b.dataset.unjustify]: _, ...rest} = config.decisions || {}; config.decisions = rest; return update(); }
  if (ev.target.closest('.just')) return;
  const li = ev.target.closest('[data-ref]'); if (!li) return;
  if (ui.lens !== 'system') setLens('system');
  setFocus(sysNeighbors(li.dataset.ref));
});
document.getElementById('issues').addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.dataset.justtext){ ev.preventDefault(); saveJustification(ev.target.dataset.justtext); } });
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
  if (source === 'document') return renderDocPipeline();
  const m = model, bad = m.errs.length > 0 || plan.blockers.length > 0, cyc = !!m.plan.cycle;
  const glue = m.units.filter(u => u.cat === 'runtime' || ['auth','authz','tenancy','redis'].includes(u.id)).length;
  const st = [
    ['ok','Configuration', `${m.units.length + m.an.gaps.length} decisions`],
    [bad ? 'bad' : 'ok','Validation', bad ? `${m.errs.length || plan.blockers.length} error(s)` : 'ok'],
    [cyc ? 'bad' : 'ok','Dependencies', cyc ? 'cycle' : `${[...m.plan.unitDirect.values()].reduce((s, a) => s + a.length, 0)} edges`],
    ['ok','Glue', `${glue} strategies · ${m.flows.length} flows`],
    [m.an.gaps.length ? 'warn' : 'ok','Requirements', m.an.gaps.length ? `${m.an.gaps.length} open` : 'all met'],
    [cyc ? 'bad' : 'ok','Plan', m.plan.prs ? `${m.plan.prs.length} PR` : '—'],
    [bad || cyc ? 'bad' : 'ok','Prompt', bad || cyc ? 'blocked' : '1 generated'],
  ];
  document.getElementById('pipeline').innerHTML = st.map(([s, l, v], i) => `${i ? '<span class="arrow"></span>' : ''}<span class="stage ${s}"><i></i>${l} <em>${v}</em></span>`).join('') + `<span class="final">one configuration → <b>one prompt</b></span>`;
  document.getElementById('projectName').textContent = config.name || '—';
  document.getElementById('catalogVersion').textContent = 'catalog v' + CATALOG_VERSION;
  document.getElementById('projectEcos').innerHTML = m.e.ecos.map(x => x === 'other' ? '<i class="ico mono custom" style="--mc:#9aa1ac" title="Other">+</i>' : `<span title="${ECOSYSTEMS[x].label}">${iconHTML(x)}</span>`).join('');
}

function renderDocPipeline(){
  const d = plan.doc, a = plan.analysis, ev = a.evaluation;
  const met = d.requirements.filter(r => ev.requirements[r.id].met).length;
  const mustOff = d.requirements.some(r => r.priority === 'must' && !ev.requirements[r.id].met);
  const pending = d.pieces.filter(p => { const x = decisionsFor(d, p.id)[0]; return p.status === 'proposed' && (!x || x.outcome === 'pending'); }).length;
  const nb = a.issues.filter(i => i.level === 'block').length, nw = a.issues.filter(i => i.level === 'warn').length;
  const changes = plan.blocks ? plan.blocks.filter(b => b.text.startsWith('### PR ')).length : 0;
  const st = [
    ['ok','Document', `${d.pieces.length} pieces`],
    ['ok','Connections', `${ev.connections.length} active`],
    [mustOff ? 'bad' : met < d.requirements.length ? 'warn' : 'ok','Requirements', `${met}/${d.requirements.length} met`],
    [pending ? 'bad' : 'ok','Decisions', `${d.decisions.length}${pending ? ` · ${pending} undecided` : ''}`],
    [nb ? 'bad' : nw ? 'warn' : 'ok','Rules', nb ? `${nb} block(s)` : nw ? `${nw} warning(s)` : 'ok'],
    [plan.blocks ? 'ok' : 'bad','Changes', plan.blocks ? `${changes} PR` : '—'],
    [plan.blocks ? 'ok' : 'bad','Prompt', plan.blocks ? '1 generated' : 'blocked'],
  ];
  document.getElementById('pipeline').innerHTML = st.map(([s, l, v], i) => `${i ? '<span class="arrow"></span>' : ''}<span class="stage ${s}"><i></i>${l} <em>${v}</em></span>`).join('') + `<span class="final">one document → <b>one prompt</b></span>`;
  document.getElementById('projectName').textContent = d.project.name || '—';
  document.getElementById('catalogVersion').textContent = 'catalog v' + (d.catalogVersion || '?');
  const ecos = [...new Set(d.pieces.filter(p => p.app && ev.pieces[p.id].active).map(p => p.app.eco))];
  document.getElementById('projectEcos').innerHTML = ecos.map(x => x === 'other' || !ECOSYSTEMS[x] ? '<i class="ico mono custom" style="--mc:#9aa1ac" title="Other">+</i>' : `<span title="${ECOSYSTEMS[x].label}">${iconHTML(x)}</span>`).join('');
}

/* ---------- update cycle ---------- */
function update(opts = {}){
  compute();
  if (opts.keepRail && source === 'document') { /* keep the field being typed in */ }
  else if (source === 'document') renderDocRail();
  else if (!opts.keepRail) renderRail();
  else rail.querySelectorAll('.sec').forEach(sec => { const id = sec.dataset.sec; sec.querySelector('.sec-s').textContent = sectionSummary(id); sec.querySelector('.dot').className = 'dot ' + sectionStatus(id); });
  syncPresenting();
  renderCanvas(); renderPrompt(); renderPipeline(); renderIssues(); renderAbout();
  save();
}

/* ---------- presentation: a shared or published architecture, read-only ---------- */
/* The map takes the screen, the panels fold away (still a click away), and the project leads:
   name, description, requirements and decisions. Clicking a piece says what it does. */
const NO_HOVER = matchMedia('(hover: none)');
const aboutEl = document.getElementById('about'), detailEl = document.getElementById('detail');
function syncPresenting(){
  const on = readOnly && source === 'document';
  if (on === presenting) return;
  presenting = on;
  document.body.classList.toggle('present', on);
  if (on){ ownLayout = {...layout}; layout.railOpen = false; layout.promptOpen = false; aboutEl.classList.toggle('shut', Math.min(innerWidth, screen.width || innerWidth) < 760); /* a phone may still lay out the wide editor at this point */ }
  else { if (ownLayout) layout = ownLayout; ownLayout = null; closeDetail(); }
  aboutEl.hidden = !on;
  applyLayout(); setTimeout(refit, 380);
}
const changeCount = () => plan.blocks ? plan.blocks.filter(b => b.text.startsWith('### PR ')).length : 0;
function renderAbout(){
  if (!presenting) return;
  const d = plan.doc, ev = plan.analysis.evaluation;
  const met = d.requirements.filter(r => ev.requirements[r.id].met).length, changes = changeCount();
  const decided = d.decisions.filter(x => !isRemoval(d, x));
  const name = id => { const p = d.pieces.find(x => x.id === id); return p ? pieceLabel(p) : id; };
  const order = {must:0, should:1, could:2};
  const reqs = [...d.requirements].sort((a, b) => order[a.priority] - order[b.priority]).map(r => `<li class="${ev.requirements[r.id].met ? 'met' : 'unmet'}"><span class="chip p-${r.priority}">${PRIORITY_LABEL[r.priority]}</span><span><b>${esc(r.text)}</b>${r.acceptance ? `<small>${esc(r.acceptance)}</small>` : ''}<small class="st">${ev.requirements[r.id].met ? `met by ${esc(ev.requirements[r.id].by.map(name).join(', '))}` : 'not met yet'}</small></span></li>`).join('');
  const decs = decided.map(x => `<li><span class="chip o-${x.outcome}">${OUTCOME_LABEL[x.outcome]}</span><span><b>${esc(x.question || x.subject.pieces.map(name).join(', '))}</b><small>${esc(x.subject.pieces.map(name).join(', '))}${x.reason ? ` — ${esc(x.reason)}` : ''}</small>${x.condition ? `<small><i>Reopen when:</i> ${esc(x.condition)}</small>` : ''}</span></li>`).join('');
  aboutEl.innerHTML = `<button class="abouthead" data-abouttoggle="1" aria-expanded="${!aboutEl.classList.contains('shut')}"><span><b>${esc(d.project.name)}</b><small>${d.pieces.length} pieces · ${met} of ${d.requirements.length} requirements met · ${decided.length} decision${decided.length === 1 ? '' : 's'}</small></span><span class="car" aria-hidden="true">▾</span></button>
    <div class="aboutbody">
      ${d.project.description ? `<p class="adesc">${esc(d.project.description)}</p>` : ''}
      ${!plan.blocks ? '<p class="anote warn">This architecture does not hold yet: open the prompt panel to see what blocks it.</p>'
        : changes ? `<p class="anote">${changes} change${changes === 1 ? '' : 's'} planned. <button class="linkbtn" data-aboutprompt="1">See the prompt</button></p>` : ''}
      ${reqs ? `<h3>Requirements</h3><ul class="alist">${reqs}</ul>` : ''}
      ${decs ? `<h3>Decisions</h3><ul class="alist">${decs}</ul>` : ''}
      <p class="ahint">Click a piece on the map to see what it does.</p>
      <p class="apanels"><button class="btn sm" data-aboutpanel="rail">Document panel</button><button class="btn sm" data-aboutpanel="prompt">Prompt</button></p>
    </div>`;
}
aboutEl.addEventListener('click', ev => {
  if (ev.target.closest('[data-abouttoggle]')){ aboutEl.classList.toggle('shut'); renderAbout(); refit(); }
  if (ev.target.closest('[data-aboutprompt]')) togglePanel('prompt', true);
  const panel = ev.target.closest('[data-aboutpanel]'); if (panel) togglePanel(panel.dataset.aboutpanel, true);
});
function openDetail(id){
  const html = sysTip(id); if (!html) return;
  detailEl.innerHTML = `<button class="x" data-detailclose="1" aria-label="Close details">✕</button><div class="dbody">${html}</div>`;
  detailEl.hidden = false; detailEl.dataset.id = id; aboutEl.classList.add('under');
  setFocus(sysNeighbors(id));
}
function closeDetail(){ aboutEl.classList.remove('under'); detailEl.hidden = true; detailEl.innerHTML = ''; delete detailEl.dataset.id; if (typeof setFocus === 'function') setFocus(null); }
detailEl.addEventListener('click', ev => { if (ev.target.closest('[data-detailclose]')) closeDetail(); });
addEventListener('keydown', ev => { if (ev.key === 'Escape' && !detailEl.hidden) closeDetail(); });
const setLens = l => { ui.lens = l; setFocus(null); tip.classList.remove('on'); renderCanvas(); };
document.getElementById('lens').addEventListener('click', ev => { const b = ev.target.closest('button'); if (b && !b.disabled) setLens(b.dataset.lens); });
addEventListener('keydown', ev => {
  if (/INPUT|TEXTAREA/.test(document.activeElement.tagName) || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  if (ev.key === '[') return togglePanel('rail');
  if (ev.key === ']') return togglePanel('prompt');
  const l = {s:'system', a:'arch', f:'flow', p:'plan'}[ev.key.toLowerCase()]; if (l && (source === 'form' || l === 'system')) setLens(l);
});
addEventListener('resize', refit);

/* ---------- fixes offered with what a piece misses: add a worker, connect an app, add Redis ---------- */
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-fix]');
  if (!b || readOnly || source !== 'document') return;
  const f = fixesFor(doc, b.dataset.fixpiece)[+b.dataset.fix]; if (!f) return update();
  const choice = (b.parentElement.querySelector('[data-fixchoice]') || {}).value;
  const id = applyFix(doc, f, choice);
  if (!id) return toast('That fix cannot be applied');
  update(); toast(f.type === 'connect-app' ? 'Connection proposed' : `${f.label.replace(/^Add /, '')} proposed with the same decision`);
});

/* ---------- export/ ---------- */
const toast = msg => { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('on'); setTimeout(() => t.classList.remove('on'), 1800); };
const download = (name, text, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type})); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
const slug = () => ((source === 'document' ? plan.doc.project.name : config.name) || 'project').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') || 'project';
document.getElementById('btnCopy').addEventListener('click', async () => {
  if (!plan.blocks) return toast('Resolve the errors before copying');
  try { await navigator.clipboard.writeText(promptText()); toast('Prompt copied: 1 prompt, complete'); }
  catch { download(`${slug()}-bootstrap-prompt.md`, promptText(), 'text/markdown'); toast('No clipboard access: downloaded as .md'); }
});
document.getElementById('btnMarkdown').addEventListener('click', () => { if (!plan.blocks) return toast('Resolve the errors before downloading'); download(`${slug()}-bootstrap-prompt.md`, promptText(), 'text/markdown'); });
function exportDocument(){
  download('architecture.json', serialize(plan.doc), 'application/json');
  const unplanned = source === 'form' ? plan.unplanned || [] : [];
  toast(unplanned.length ? `architecture.json downloaded. Not in it: ${unplanned.map(u => u.label).join(', ')}` : 'architecture.json downloaded');
}
document.getElementById('btnDoc').addEventListener('click', exportDocument);
document.getElementById('btnExport').addEventListener('click', () => source === 'document' ? exportDocument() : download(`${slug()}.bootstrap.json`, JSON.stringify({tool:'bootstrap-planner', catalogVersion:CATALOG_VERSION, config}, null, 2), 'application/json'));
document.getElementById('btnImport').addEventListener('click', () => document.getElementById('fileInput').click());
document.getElementById('fileInput').addEventListener('change', async ev => {
  const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
  try {
    const text = await f.text();
    let j; try { j = JSON.parse(text); } catch { return toast(`Invalid file: ${f.name} is not JSON`); }
    if (j && j.schemaVersion !== undefined){
      let d; try { d = parseDocument(text); } catch (e){ return toast(`Invalid architecture.json: ${e.message}`); }
      return openDocument(d, `Document opened: ${d.project.name}`, `Importing ${f.name}`);
    }
    let c; try { c = readConfig(j && j.config || j); } catch (e){ return toast(`Invalid configuration: ${e.message}`); }
    replaceWork({source:'form', config:c}, j.catalogVersion && j.catalogVersion !== CATALOG_VERSION ? `Imported (catalog ${j.catalogVersion} → ${CATALOG_VERSION})` : 'Configuration imported', `Importing ${f.name}`);
  } catch (e){ toast(`Could not read ${f.name}: ${e.message}`); }
});
document.getElementById('btnReset').addEventListener('click', () => replaceWork({source:'form', config:normalize(clone(DEFAULT))}, 'Example restored', 'Restoring the example'));
/* Read-only handle for debugging in the browser console. */
window.__planner = {get state(){ return {source, config, doc, plan, ui, readOnly}; }, update, setLens};

/* ---------- sharing by link (stage 6) ---------- */
const shareBox = document.getElementById('share');
const baseUrl = () => location.href.split('#')[0];
async function openShare(){
  const kind = source === 'document' ? 'doc' : 'config', text = source === 'document' ? serialize(plan.doc) : JSON.stringify(config);
  const edit = `${baseUrl()}#${await shareFragment(kind, text)}`, read = `${baseUrl()}#${await shareFragment(kind, text, true)}`;
  const row = (title, hint, url, id) => `<div class="shrow"><div class="shh"><b>${title}</b><span>${hint}</span></div><div class="shl"><input class="field sm" readonly value="${esc(url)}" data-shurl="${id}" aria-label="${title}"><button class="btn sm" data-shcopy="${id}">Copy</button></div></div>`;
  shareBox.innerHTML = `<div class="shhead"><b>Share ${source === 'document' ? 'this architecture' : 'this configuration'}</b><button class="x" data-shclose="1" aria-label="Close">✕</button></div>
    ${fromGithub ? row('From the repository', 'Always opens the architecture.json in the repository as it is now, read-only. Put this link in the README.', `${baseUrl()}#${githubFragment(fromGithub)}`, 'gh') : ''}
    ${fromGithub ? row('For the README', 'A Markdown link to paste in the repository README.', `[Open the architecture in Bootstrap Planner](${baseUrl()}#${githubFragment(fromGithub)})`, 'md') : ''}
    ${readOnly ? '' : row('Editable copy', 'Opens as their own copy, saved in their browser; they are asked before it replaces work they have.', edit, 'edit')}
    ${row('Read-only', 'Opens the map, the rules and the prompt; nothing can be changed or saved.', read, 'read')}
    <p class="muted">The architecture travels inside the link: nothing is uploaded, and anyone with the link can open it.${read.length > 8000 ? ` This link is long (${read.length.toLocaleString('en-US')} characters); some chat apps cut long links, so the architecture.json file may travel better.` : ''}</p>`;
  shareBox.classList.add('on');
}
shareBox.addEventListener('click', async ev => {
  const b = ev.target.closest('button'); if (!b) return;
  if (b.dataset.shclose) return shareBox.classList.remove('on');
  if (b.dataset.shcopy){
    const input = shareBox.querySelector(`[data-shurl="${b.dataset.shcopy}"]`);
    try { await navigator.clipboard.writeText(input.value); toast('Link copied'); }
    catch { input.focus(); input.select(); toast('Select the link and copy it'); }
  }
});
document.getElementById('btnShare').addEventListener('click', () => shareBox.classList.contains('on') ? shareBox.classList.remove('on') : openShare());

function setReadOnly(on){
  readOnly = on;
  if (!on) fromGithub = null;
  document.body.classList.toggle('readonly', on);
  document.getElementById('readbar').hidden = !on;
  renderReadBar();
  renderPrevBar();
  ui.proposal = ui.removal = ui.justify = null;
}
const lockRail = () => rail.querySelectorAll('input, textarea, select').forEach(x => { x.disabled = true; });
new MutationObserver(() => { if (readOnly) lockRail(); }).observe(rail, {childList:true, subtree:true});
document.getElementById('readbar').addEventListener('click', ev => {
  if (!ev.target.closest('[data-editcopy]')) return;
  const asked = confirmReplace(workText({source, doc, config}), 'Making an editable copy');
  if (!asked.ok) return toast('Nothing replaced: your work is as it was');
  setReadOnly(false); history.replaceState(null, '', baseUrl()); update();
  if (asked.lost) keepPrevious(asked.lost);
  toast('Editable copy saved in this browser');
});

/** Opens the architecture a link carries, if any. */
async function openSharedLink(){
  let shared;
  try { shared = await readShareFragment(location.hash); }
  catch (e){ return toast(`Could not open the link: ${e.message}`); }
  if (!shared) return;
  fromGithub = null;
  let next;
  try {
    next = shared.kind === 'doc' ? {source:'document', doc:parseDocument(shared.text)} : {source:'form', config:readConfig(JSON.parse(shared.text))};
  } catch (e){ return toast(`Could not open the link: ${e.message}`); }
  const wasReadOnly = readOnly;
  setReadOnly(shared.read);
  if (!replaceWork(next, '', 'Opening this link')) {
    setReadOnly(wasReadOnly);
    if (!shared.read) history.replaceState(null, '', baseUrl());
    return;
  }
  // An editable copy now lives in this browser; the address goes back to the plain page.
  if (!shared.read) history.replaceState(null, '', baseUrl());
  shareBox.classList.remove('on');
  toast(shared.read ? 'Read-only view of a shared architecture' : 'Shared architecture opened as your copy');
}
addEventListener('hashchange', () => /(^#|&)gh=/.test(location.hash) ? openGithubLink() : openSharedLink());

/* ---------- an architecture.json read from GitHub ---------- */
/* The repository the open architecture came from, while it is shown read-only: {owner, repo, ref, path}. */
let fromGithub = null;
const ghLoad = document.getElementById('ghload');
function renderReadBar(){
  const what = document.getElementById('readwhat');
  what.innerHTML = fromGithub
    ? `Read-only view of <code>${esc(fromGithub.path)}</code> from <a href="${esc(githubPageUrl(fromGithub))}" target="_blank" rel="noopener noreferrer">${esc(fromGithub.owner)}/${esc(fromGithub.repo)}</a>${fromGithub.ref ? ` at <code>${esc(fromGithub.ref)}</code>` : ''}. Nothing is saved in this browser.`
    : 'Read-only view of a shared architecture: nothing here can be changed or is saved in this browser.';
}
const GH_TITLE = {'not-found':'File not found', invalid:'This architecture.json cannot be opened', 'too-large':'The file is too large', network:'GitHub could not be reached', http:'GitHub did not send the file', link:'This link is not valid'};
function showGithubState(state, spec, error){
  const repo = spec ? `${esc(spec.owner)}/${esc(spec.repo)}` : '';
  ghLoad.hidden = false;
  document.documentElement.classList.add('gh-wait');
  ghLoad.innerHTML = state === 'loading'
    ? `<div class="ghcard"><span class="spin" aria-hidden="true"></span><b>Loading the architecture</b><p>Reading <code>${esc(spec.path)}</code> from <b>${repo}</b>${spec.ref ? ` at <code>${esc(spec.ref)}</code>` : ''} on GitHub…</p></div>`
    : `<div class="ghcard bad" role="alert"><b>${GH_TITLE[error.kind] || 'Could not open it'}</b><p>${esc(error.message)}</p>
      ${spec ? `<p class="muted">Repository: <a href="${esc(githubPageUrl({...spec, path:'architecture.json', ref:null}))}" target="_blank" rel="noopener noreferrer">github.com/${repo}</a></p>` : ''}
      <div class="ghact">${spec && error.kind !== 'invalid' && error.kind !== 'too-large' ? '<button class="btn primary" data-ghretry="1">Try again</button>' : ''}<a class="btn" href="${esc(baseUrl())}">Open the planner</a></div></div>`;
}
let ghRun = 0;
/** Opens the architecture.json of a public repository, read-only, without touching the work saved in this browser. */
async function openGithubLink(){
  let spec;
  try { spec = readGithubFragment(location.hash); }
  catch (e){ e.kind = 'link'; setReadOnly(true); return showGithubState('error', null, e); }
  if (!spec) return;
  const run = ++ghRun;
  setReadOnly(true);
  showGithubState('loading', spec);
  let next;
  try {
    const text = await fetchGithubFile(spec);
    try { next = {source:'document', doc:parseDocument(text)}; }
    catch (e){ const err = new Error(`${spec.path} in ${spec.owner}/${spec.repo} is not a valid architecture document: ${e.message}`); err.kind = 'invalid'; throw err; }
  } catch (e){ if (run === ghRun) showGithubState('error', spec, e); return; }
  if (run !== ghRun) return;
  document.documentElement.classList.remove('gh-wait');
  if (!replaceWork(next, '', '', false, false)) return showGithubState('error', spec, Object.assign(new Error('It could not be drawn.'), {kind:'invalid'}));
  fromGithub = spec;
  renderReadBar();
  shareBox.classList.remove('on');
  ghLoad.hidden = true; ghLoad.innerHTML = '';
}
ghLoad.addEventListener('click', ev => {
  // "Open the planner" is a plain link to the page without gh=: a new load shows the saved work as it was.
  if (ev.target.closest('[data-ghretry]')) openGithubLink();
});

/* ---------- saved work this version could not read ---------- */
const savedBar = document.getElementById('savedbar');
function renderSavedBar(){
  const list = unreadableList();
  savedBar.hidden = !list.length;
  if (!list.length) return;
  const x = list[list.length - 1];
  savedBar.innerHTML = `<span>The ${esc(x.what)} saved in this browser could not be read, so the form opened instead: <b>${esc(x.error)}</b>. It is kept here: download it, fix it and import it.${list.length > 1 ? ` (${list.length} kept)` : ''}</span>
    <button class="btn sm" data-savedget="1">Download it</button><button class="btn sm ghost" data-saveddrop="1">Discard</button>`;
}
savedBar.addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  const list = unreadableList(), x = list[list.length - 1]; if (!x) return renderSavedBar();
  if (b.dataset.savedget) download(x.what === 'document' ? 'unreadable-architecture.json' : 'unreadable-configuration.json', x.text, 'application/json');
  if (b.dataset.saveddrop){
    if (!confirm(`Discard the unreadable ${x.what} saved in this browser? This cannot be undone.`)) return;
    list.pop();
    try { list.length ? localStorage.setItem(UNREADABLE_KEY, JSON.stringify(list)) : localStorage.removeItem(UNREADABLE_KEY); } catch(_){}
    renderSavedBar();
  }
});
renderSavedBar();

/* ---------- the previous work, kept after a replacement ---------- */
function renderPrevBar(){
  const bar = document.getElementById('prevbar'), w = readOnly ? null : previousWork();
  bar.hidden = !w;
  if (w) bar.innerHTML = `<span>The ${esc(workLabel(w).replace(/^the /, ''))} you replaced is kept.</span><button class="btn sm" data-prevrestore="1">Restore it</button><button class="btn sm ghost" data-prevforget="1">Forget it</button>`;
}
document.getElementById('prevbar').addEventListener('click', ev => {
  const b = ev.target.closest('button'), w = previousWork(); if (!b || !w) return renderPrevBar();
  if (b.dataset.prevforget){
    if (!confirm(`Forget ${workLabel(w)}? This cannot be undone.`)) return;
    try { localStorage.removeItem(PREVIOUS_KEY); } catch(_){}
    return renderPrevBar();
  }
  let next;
  try { next = w.source === 'document' ? {source:'document', doc:parseDocument(w.text)} : {source:'form', config:readConfig(JSON.parse(w.text))}; }
  catch (e){ return toast(`The kept copy cannot be read: ${e.message}`); }
  // Restoring swaps: what is open now becomes the kept copy, so nothing is lost and nothing needs asking.
  try { localStorage.removeItem(PREVIOUS_KEY); } catch(_){}
  if (!replaceWork(next, `Restored ${workLabel(w)}`, '', false)) return keepPrevious(w);
  renderPrevBar();
});
renderPrevBar();

if (/(^#|&)(doc|config)=/.test(location.hash) && /(^#|&)read(&|$)/.test(location.hash)) setReadOnly(true);
if (/(^#|&)gh=/.test(location.hash)) setReadOnly(true);
// A presentation is on its way: a phone lays the page out at its own width from the start, not at the editor's.
if (readOnly && /(^#|&)(gh|doc)=/.test(location.hash)) document.documentElement.classList.add('fits-phone');
update();
if (/(^#|&)gh=/.test(location.hash)) openGithubLink(); else openSharedLink();
