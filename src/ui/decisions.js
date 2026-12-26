import { esc } from '../shared/util.js';
import { compare, describeCondition, pieceLabel } from '../model/engine.ts';
import { needText } from '../model/messages.ts';
import { decisionCost } from '../model/cost.ts';
import { techsForKind } from '../model/catalog.ts';
import { isProposal, DEFAULT_CONNECTION, fixesFor } from '../model/edit.ts';
import { KIND_LABEL, ROLE_LABEL } from './system.js';
import { ecosForKind, frameworksFor } from '../catalog/taxonomy.js';
import { tl } from '../catalog/tech.js';
/* =========================================================================
   ui/decisions — the decision editor of an opened architecture.json (stages 4 and 5)
   Outcome (bring, defer, do not bring), reason, condition to reopen, alternatives,
   the comparison with and without the piece, and the form to propose a new piece.
   ========================================================================= */

const OUTCOME_LABEL = {adopt:'adopted', defer:'deferred', reject:'rejected', pending:'pending'};
const OUTCOME_ACTION = {pending:'pending', adopt:'bring', defer:'defer', reject:'do not bring'};
const REASON_HINT = {
  pending: 'Optional until decided: what is known so far.',
  adopt: 'Why bring it: what it solves that the system does not solve today.',
  defer: 'Why not now.',
  reject: 'Why not bring it.',
};
const PROPOSABLE = ['app', 'database', 'analytics-db', 'cache', 'queue', 'realtime', 'search', 'storage', 'auth', 'email', 'payments', 'observability', 'external'];
const CONNECTION_LABEL = {calls:'calls', reads:'reads', writes:'writes', 'reads-writes':'reads and writes', subscribes:'subscribes to', publishes:'publishes to', consumes:'consumes', authenticates:'authenticates with', proxies:'goes through', deploys:'deploys to'};
const ECO_LABEL = {ts:'TypeScript', python:'Python', go:'Go', rust:'Rust', php:'PHP', jvm:'JVM', dotnet:'.NET', ruby:'Ruby', dart:'Dart', other:'another language'};

const labelOf = doc => id => { const p = doc.pieces.find(x => x.id === id); return p ? pieceLabel(p) : id; };

/** A decision to remove an existing piece (stage 5): `remove-<id>`, on a piece marked for removal. */
function isRemoval(doc, d){
  const id = d.subject.pieces[0];
  return d.subject.pieces.length === 1 && d.id === `remove-${id}` && (doc.pieces.find(p => p.id === id) || {}).status === 'removing';
}

/** The line under a decision: outcome and reason; opens the editor. */
function decisionMeta(d, open, removal = false){
  const missing = d.outcome !== 'pending' && !d.reason.trim();
  const text = d.reason.trim() ? esc(d.reason.length > 70 ? d.reason.slice(0, 68) + '…' : d.reason) : missing ? 'reason missing' : 'to decide';
  return `<button class="rqmeta ${open ? 'open' : ''}" data-decedit="${esc(d.id)}" aria-expanded="${open}" title="${removal ? 'Reason and what falls without it' : 'Outcome, reason and comparison'}">
    <span class="chip ${removal ? 'o-reject' : `o-${d.outcome}`}">${removal ? 'removal' : OUTCOME_LABEL[d.outcome]}</span><span class="rqacc ${missing ? 'bad' : d.reason.trim() ? '' : 'dim'}">${text}</span><span class="car">▾</span></button>`;
}

/** The fixes for what a piece still misses (add a worker, connect an app, add Redis), as buttons. */
function fixesHTML(doc, pieceId){
  const L = labelOf(doc);
  return fixesFor(doc, pieceId).map((f, i) => f.type === 'connect-app'
    ? `<span class="fix"><select class="field sm" data-fixchoice="1" aria-label="${esc(f.label)}">${f.candidates.map(id => `<option value="${esc(id)}">${esc(L(id))}</option>`).join('')}</select><button class="btn sm" data-fix="${i}" data-fixpiece="${esc(pieceId)}">${esc(f.label)}</button></span>`
    : `<button class="btn sm" data-fix="${i}" data-fixpiece="${esc(pieceId)}">${esc(f.label)}</button>`).join('');
}

/** With and without the decision's pieces: what it gains, what already solves it, what it brings. */
function comparisonHTML(doc, pieceIds){
  const L = labelOf(doc), cmp = compare(doc, pieceIds);
  const reqText = id => { const r = doc.requirements.find(x => x.id === id); return r ? r.text : id; };
  const needs = pieceIds.flatMap(id => (cmp.with.pieces[id] || {unmet:[]}).unmet).map(u => needText(describeCondition(u.condition)) + (u.condition.reason ? ` (${u.condition.reason})` : ''));
  const conn = cmp.connections.map(id => doc.connections.find(c => c.id === id)).filter(Boolean).map(c => `${L(c.from)} ${CONNECTION_LABEL[c.kind] || c.kind} ${L(c.to)}`);
  const verdict = cmp.requirementsGained.length ? `<p class="cv ok">With it, ${cmp.requirementsGained.length === 1 ? '1 requirement becomes' : `${cmp.requirementsGained.length} requirements become`} met.</p>`
    : cmp.alreadyProvided.length ? '<p class="cv warn">The system already has something that provides what it would bring.</p>'
    : '<p class="cv warn">No requirement becomes met with it.</p>';
  const row = (title, items, cls = '') => items.length ? `<div class="cr ${cls}"><span class="rql">${title}</span><ul>${items.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';
  return `<div class="cmp"><span class="rql">With and without</span>${verdict}
    ${row('Becomes met', cmp.requirementsGained.map(reqText), 'ok')}
    ${row('Already provided by', cmp.alreadyProvided.map(x => `${x.capability}: ${x.by.map(L).join(', ')}`), 'warn')}
    ${row('Still missing to work', needs, 'bad')}${needs.length ? `<div class="fixes">${pieceIds.map(id => fixesHTML(doc, id)).join('')}</div>` : ''}
    ${row('Depends on', cmp.bringsAlong.map(L))}
    ${row('Connections it adds', conn)}
    ${row('New language to maintain', cmp.toolchains.map(e => ECO_LABEL[e] || e), 'warn')}
    ${row('Breaks without it', cmp.piecesBroken.map(L), 'bad')}
    ${costHTML(doc, pieceIds, id => cmp.without.pieces[id] && cmp.without.pieces[id].active)}
  </div>`;
}

const RUN_LABEL = {managed:'managed by the vendor', 'self-hosted':'run by the team', either:'managed by a vendor or run by the team, to choose', 'in-app':'runs inside an application, no service of its own'};
/** What the decision's pieces cost to keep, together: variables, who runs them, what to maintain. Unknown is said, never zero. */
function costHTML(doc, pieceIds, active){
  const L = labelOf(doc), c = decisionCost(doc, pieceIds, active);
  const row = (title, items, cls = '') => `<div class="cr ${cls}"><span class="rql">${title}</span><ul>${items.map(x => `<li>${x}</li>`).join('')}</ul></div>`;
  const unknown = names => names.length ? [`<i>not in the catalog: ${esc(names.join(', '))}</i>`] : [];
  const env = [...c.newEnv.map(v => `<code>${esc(v)}</code>`), ...unknown(c.unknown.env)];
  const run = [...c.pieces.filter(x => x.run).map(x => `${esc(L(x.piece))}: ${RUN_LABEL[x.run]}`), ...unknown(c.unknown.run)];
  const upkeep = [...c.pieces.filter(x => x.upkeep && x.upkeep.length).flatMap(x => x.upkeep.map(u => `${esc(L(x.piece))}: ${esc(u)}`)), ...unknown(c.unknown.upkeep)];
  return `<div class="cost"><span class="rql">What it costs to keep</span>
    ${row('New environment variables', env.length ? env : ['none'])}
    ${row('Who runs it', run)}
    ${row('To maintain', upkeep.length ? upkeep : ['nothing listed'])}
  </div>`;
}

/** What removing a piece costs: the requirements that fall, what breaks, the uses to take out first. */
function removalHTML(doc, pieceId){
  const L = labelOf(doc), cmp = compare(doc, [pieceId]);
  const reqText = id => { const r = doc.requirements.find(x => x.id === id); return r ? `${r.text}${r.priority === 'must' ? ' (must: blocks)' : ''}` : id; };
  const uses = doc.connections.filter(c => c.from === pieceId || c.to === pieceId).map(c => `${L(c.from)} ${CONNECTION_LABEL[c.kind] || c.kind} ${L(c.to)}`);
  const verdict = cmp.requirementsGained.length ? `<p class="cv warn">Without it, ${cmp.requirementsGained.length === 1 ? '1 requirement falls' : `${cmp.requirementsGained.length} requirements fall`}.</p>` : '<p class="cv ok">No requirement falls without it.</p>';
  const row = (title, items, cls = '') => items.length ? `<div class="cr ${cls}"><span class="rql">${title}</span><ul>${items.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';
  return `<div class="cmp"><span class="rql">Without it</span>${verdict}
    ${row('Falls without it', cmp.requirementsGained.map(reqText), 'bad')}
    ${row('Breaks without it', cmp.piecesBroken.map(L), 'bad')}
    ${row('Uses to remove first', uses)}
  </div>`;
}

/** The connections of a proposal: the proposed ones (each can be taken out) and a row to add one, to or from any piece. */
function connectionsHTML(doc, d, x){
  const L = labelOf(doc), mine = new Set(d.subject.pieces);
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(label)}</option>`;
  const list = doc.connections.filter(c => c.status === 'proposed' && (mine.has(c.from) || mine.has(c.to)))
    .map(c => `<li>${esc(L(c.from))} ${esc(CONNECTION_LABEL[c.kind] || c.kind)} ${esc(L(c.to))}<button class="x" data-conndrop="${esc(c.id)}" title="Take out" aria-label="Take out this connection">✕</button></li>`).join('');
  const pieces = doc.pieces.filter(p => p.status !== 'removing').sort((a, b) => pieceLabel(a).localeCompare(pieceLabel(b)));
  const from = x.from || d.subject.pieces[0], to = x.to || '', kind = x.kind || 'calls';
  const ok = to && from !== to && (mine.has(from) || mine.has(to));
  return `<div class="rqrow conns"><span class="rql">Connections</span>${list ? `<ul class="tconn">${list}</ul>` : '<span class="muted">none proposed</span>'}
    <div class="connadd"><select class="field sm" data-connf="from" aria-label="From">${pieces.map(p => opt(p.id, pieceLabel(p), from)).join('')}</select>
      <select class="field sm" data-connf="kind" aria-label="How">${Object.keys(CONNECTION_LABEL).filter(k => k !== 'deploys').map(k => opt(k, CONNECTION_LABEL[k], kind)).join('')}</select>
      <select class="field sm" data-connf="to" aria-label="To">${opt('', 'choose a piece', to)}${pieces.map(p => opt(p.id, pieceLabel(p), to)).join('')}</select>
      <button class="btn sm" data-conngo="${esc(d.id)}" ${ok ? '' : 'disabled'} title="One end must be a piece of this decision">Add</button></div></div>`;
}

/** The editor: question, outcome, reason, condition, alternatives, who and when, the comparison. */
function decisionEditor(d, doc, conn = {}){
  const f = (field, value, extra = '') => `data-decf="${field}" data-dec="${esc(d.id)}" ${extra}`;
  if (isRemoval(doc, d)) return `<div class="rqed deced">
    <label class="rqrow"><span class="rql">Question</span><input class="field sm" ${f('question')} value="${esc(d.question)}"></label>
    <label class="rqrow"><span class="rql">Reason (required)</span><textarea class="field sm" rows="3" ${f('reason')} placeholder="Why remove it: what replaces it, or why nothing needs to.">${esc(d.reason)}</textarea></label>
    <label class="rqrow"><span class="rql">Alternatives considered</span><input class="field sm" ${f('alternatives')} value="${esc((d.alternatives || []).join(', '))}" placeholder="comma separated"></label>
    <div class="rqrow two"><label><span class="rql">Decided by</span><input class="field sm" ${f('decidedBy')} value="${esc(d.decidedBy || '')}"></label><label><span class="rql">On</span><input class="field sm" type="date" ${f('decidedOn')} value="${esc(d.decidedOn || '')}"></label></div>
    ${removalHTML(doc, d.subject.pieces[0])}
    <button class="btn ghost" data-unremove="${esc(d.subject.pieces[0])}">Keep it after all</button>
  </div>`;
  const outcomes = ['pending', 'adopt', 'defer', 'reject'].map(o => `<button class="${d.outcome === o ? 'on' : ''}" data-decout="${esc(d.id)}" data-v="${o}">${OUTCOME_ACTION[o]}</button>`).join('');
  return `<div class="rqed deced">
    <label class="rqrow"><span class="rql">Question</span><input class="field sm" ${f('question')} value="${esc(d.question)}"></label>
    <div class="rqrow"><span class="rql">Outcome</span><div class="seg decout">${outcomes}</div></div>
    <label class="rqrow"><span class="rql">Reason${d.outcome === 'pending' ? '' : ' (required)'}</span><textarea class="field sm" rows="3" ${f('reason')} placeholder="${REASON_HINT[d.outcome]}">${esc(d.reason)}</textarea></label>
    ${d.outcome === 'defer' ? `<label class="rqrow"><span class="rql">Reopen when (required)</span><textarea class="field sm" rows="2" ${f('condition')} placeholder="What has to be true to reopen it: a number, an event, a decision.">${esc(d.condition || '')}</textarea></label>` : ''}
    <label class="rqrow"><span class="rql">Alternatives considered</span><input class="field sm" ${f('alternatives')} value="${esc((d.alternatives || []).join(', '))}" placeholder="comma separated"></label>
    <div class="rqrow two"><label><span class="rql">Decided by</span><input class="field sm" ${f('decidedBy')} value="${esc(d.decidedBy || '')}"></label><label><span class="rql">On</span><input class="field sm" type="date" ${f('decidedOn')} value="${esc(d.decidedOn || '')}"></label></div>
    <label class="rqrow"><span class="rql">Cost estimated by the team</span><input class="field sm" ${f('cost')} value="${esc(d.cost || '')}" placeholder="optional, in your words: what it takes to run and keep"></label>
    ${isProposal(doc, d.id) ? connectionsHTML(doc, d, conn) : ''}
    ${comparisonHTML(doc, d.subject.pieces)}
    ${isProposal(doc, d.id) ? `<button class="btn ghost danger" data-decdrop="${esc(d.id)}">Drop the proposal</button>` : ''}
  </div>`;
}

/** Writes an edited field to a decision. Empty optional fields are removed. */
function editDecision(doc, id, field, value){
  const d = doc.decisions.find(x => x.id === id); if (!d) return;
  if (field === 'outcome'){ d.outcome = value; if (value !== 'defer') delete d.condition; return; }
  if (field === 'alternatives'){ const xs = value.split(',').map(x => x.trim()).filter(Boolean); if (xs.length) d.alternatives = xs; else delete d.alternatives; return; }
  if (field === 'question' || field === 'reason'){ d[field] = value; return; }
  if (value.trim()) d[field] = value; else delete d[field];
}

/** The form to propose a piece: kind, technology, who uses it and how, the question. */
function proposalForm(doc, activeIds, x){
  const isApp = x.kind === 'app';
  if (isApp){
    x.role = ROLE_LABEL[x.role] ? x.role : 'worker';
    const ecos = ecosForKind(x.role); x.eco = ecos.includes(x.eco) ? x.eco : ecos[0];
  }
  const techs = isApp ? frameworksFor(x.role, x.eco).map(id => ({id, label: tl(id)})) : techsForKind(x.kind);
  const tech = x.tech = x.tech === 'custom' || techs.some(t => t.id === x.tech) ? x.tech : (techs[0] || {id:'custom'}).id;
  const users = doc.pieces.filter(p => activeIds.has(p.id) && !['platform', 'tooling', 'ci', 'hosting'].includes(p.kind)).sort((a, b) => (a.kind === 'app' ? 0 : 1) - (b.kind === 'app' ? 0 : 1) || pieceLabel(a).localeCompare(pieceLabel(b)));
  const conn = x.connection || DEFAULT_CONNECTION[x.kind] || 'calls';
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(label)}</option>`;
  return `<div class="rqed propose">
    <div class="rqrow two"><label><span class="rql">Kind</span><select class="field sm" data-prop="kind">${PROPOSABLE.map(k => opt(k, KIND_LABEL[k], x.kind)).join('')}</select></label>
      ${isApp ? `<label><span class="rql">Role</span><select class="field sm" data-prop="role">${Object.keys(ROLE_LABEL).map(r => opt(r, ROLE_LABEL[r], x.role)).join('')}</select></label>` : `<label><span class="rql">Technology</span><select class="field sm" data-prop="tech">${techs.map(t => opt(t.id, t.label, tech)).join('')}${opt('custom', 'Other (custom)…', tech)}</select></label>`}</div>
    ${isApp ? `<div class="rqrow two"><label><span class="rql">Language</span><select class="field sm" data-prop="eco">${ecosForKind(x.role).map(e => opt(e, ECO_LABEL[e] || e, x.eco)).join('')}</select></label>
      <label><span class="rql">Framework</span><select class="field sm" data-prop="tech">${techs.map(t => opt(t.id, t.label, tech)).join('')}${opt('custom', 'Other (custom)…', tech)}</select></label></div>
      <label class="rqrow"><span class="rql">Name${tech === 'custom' ? ' (required)' : ''}</span><input class="field sm" data-prop="name" value="${esc(x.name || '')}" placeholder="e.g. worker"></label>` : ''}
    ${!isApp && tech === 'custom' ? `<label class="rqrow"><span class="rql">Name</span><input class="field sm" data-prop="name" value="${esc(x.name || '')}" placeholder="e.g. Algolia"></label>` : ''}
    <div class="rqrow two"><label><span class="rql">Used by</span><select class="field sm" data-prop="from">${opt('', 'nobody yet', x.from || '')}${users.map(p => opt(p.id, pieceLabel(p), x.from || '')).join('')}</select></label>
      <label><span class="rql">How</span><select class="field sm" data-prop="connection" ${x.from ? '' : 'disabled'}>${Object.keys(CONNECTION_LABEL).filter(k => k !== 'deploys').map(k => opt(k, CONNECTION_LABEL[k], conn)).join('')}</select></label></div>
    <label class="rqrow"><span class="rql">Decision question</span><input class="field sm" data-prop="question" value="${esc(x.question || '')}" placeholder="e.g. Bring a dedicated search for places?"></label>
    <div class="dact"><button class="btn" data-propgo="1" ${tech === 'custom' && !(x.name || '').trim() ? 'disabled' : ''}>Propose</button><button class="btn ghost" data-propcancel="1">Cancel</button></div>
  </div>`;
}

/** The form to mark an existing piece for removal: which one, and why. */
function removalForm(doc, activeIds, x){
  const pieces = doc.pieces.filter(p => p.status === 'existing' && activeIds.has(p.id)).sort((a, b) => pieceLabel(a).localeCompare(pieceLabel(b)));
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(label)}</option>`;
  return `<div class="rqed propose">
    <label class="rqrow"><span class="rql">Piece</span><select class="field sm" data-remf="piece">${opt('', 'choose a piece', x.piece || '')}${pieces.map(p => opt(p.id, pieceLabel(p), x.piece || '')).join('')}</select></label>
    ${x.piece ? removalHTML(doc, x.piece) : ''}
    <label class="rqrow"><span class="rql">Reason</span><textarea class="field sm" rows="2" data-remf="reason" placeholder="Why remove it: what replaces it, or why nothing needs to.">${esc(x.reason || '')}</textarea></label>
    <div class="dact"><button class="btn" data-remgo="1" ${x.piece ? '' : 'disabled'}>Mark for removal</button><button class="btn ghost" data-remcancel="1">Cancel</button></div>
  </div>`;
}

export { OUTCOME_LABEL, isRemoval, decisionMeta, decisionEditor, comparisonHTML, removalHTML, editDecision, proposalForm, removalForm, fixesHTML };
