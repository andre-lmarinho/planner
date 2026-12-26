import { esc } from '../shared/util.js';
import { compare, describeCondition, pieceLabel } from '../model/engine.ts';
import { needText } from '../model/messages.ts';
import { techsForKind } from '../model/catalog.ts';
import { isProposal, DEFAULT_CONNECTION } from '../model/edit.ts';
import { KIND_PT } from './system.js';
/* =========================================================================
   ui/decisions — the decision editor of an opened architecture.json (stage 4)
   Outcome (trazer, adiar, não trazer), reason, condition to reopen, alternatives,
   the comparison with and without the piece, and the form to propose a new piece.
   ========================================================================= */

const OUTCOME_PT = {adopt:'adotada', defer:'adiada', reject:'recusada', pending:'pendente'};
const OUTCOME_ACTION = {pending:'pendente', adopt:'trazer', defer:'adiar', reject:'não trazer'};
const REASON_HINT = {
  pending: 'Opcional até decidir: o que se sabe até agora.',
  adopt: 'Por que trazer: o que ela resolve que o sistema não resolve hoje.',
  defer: 'Por que não agora.',
  reject: 'Por que não trazer.',
};
const PROPOSABLE = ['database', 'analytics-db', 'cache', 'queue', 'realtime', 'search', 'storage', 'auth', 'email', 'payments', 'observability', 'external'];
const CONNECTION_PT = {calls:'chama', reads:'lê', writes:'escreve', 'reads-writes':'lê e escreve', subscribes:'assina', publishes:'publica', consumes:'consome', authenticates:'autentica com', proxies:'passa por', deploys:'publica em'};
const ECO_PT = {ts:'TypeScript', python:'Python', go:'Go', rust:'Rust', php:'PHP', jvm:'JVM', dotnet:'.NET', ruby:'Ruby', dart:'Dart', other:'outra linguagem'};

const labelOf = doc => id => { const p = doc.pieces.find(x => x.id === id); return p ? pieceLabel(p) : id; };

/** The line under a decision: outcome and reason; opens the editor. */
function decisionMeta(d, open){
  const missing = d.outcome !== 'pending' && !d.reason.trim();
  const text = d.reason.trim() ? esc(d.reason.length > 70 ? d.reason.slice(0, 68) + '…' : d.reason) : missing ? 'falta o motivo' : 'a decidir';
  return `<button class="rqmeta ${open ? 'open' : ''}" data-decedit="${esc(d.id)}" aria-expanded="${open}" title="Resultado, motivo e comparação">
    <span class="chip o-${d.outcome}">${OUTCOME_PT[d.outcome]}</span><span class="rqacc ${missing ? 'bad' : d.reason.trim() ? '' : 'dim'}">${text}</span><span class="car">▾</span></button>`;
}

/** With and without the decision's pieces: what it gains, what already solves it, what it brings. */
function comparisonHTML(doc, pieceIds){
  const L = labelOf(doc), cmp = compare(doc, pieceIds);
  const reqText = id => { const r = doc.requirements.find(x => x.id === id); return r ? r.text : id; };
  const needs = pieceIds.flatMap(id => (cmp.with.pieces[id] || {unmet:[]}).unmet).map(u => needText(describeCondition(u.condition), 'pt') + (u.condition.reason ? ` (${u.condition.reason})` : ''));
  const conn = cmp.connections.map(id => doc.connections.find(c => c.id === id)).filter(Boolean).map(c => `${L(c.from)} ${CONNECTION_PT[c.kind] || c.kind} ${L(c.to)}`);
  const verdict = cmp.requirementsGained.length ? `<p class="cv ok">Com ela, passa a atender ${cmp.requirementsGained.length === 1 ? '1 requisito' : `${cmp.requirementsGained.length} requisitos`}.</p>`
    : cmp.alreadyProvided.length ? '<p class="cv warn">O sistema já tem quem resolva o que ela traria.</p>'
    : '<p class="cv warn">Nenhum requisito passa a ser atendido com ela.</p>';
  const row = (title, items, cls = '') => items.length ? `<div class="cr ${cls}"><span class="rql">${title}</span><ul>${items.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';
  return `<div class="cmp"><span class="rql">Com e sem</span>${verdict}
    ${row('Passa a atender', cmp.requirementsGained.map(reqText), 'ok')}
    ${row('Já existe quem resolve', cmp.alreadyProvided.map(x => `${x.capability}: ${x.by.map(L).join(', ')}`), 'warn')}
    ${row('Para funcionar, falta', needs, 'bad')}
    ${row('Depende de', cmp.bringsAlong.map(L))}
    ${row('Conexões que entram', conn)}
    ${row('Linguagem nova para manter', cmp.toolchains.map(e => ECO_PT[e] || e), 'warn')}
    ${row('Sem ela, quebra', cmp.piecesBroken.map(L), 'bad')}
  </div>`;
}

/** The editor: question, outcome, reason, condition, alternatives, who and when, the comparison. */
function decisionEditor(d, doc){
  const f = (field, value, extra = '') => `data-decf="${field}" data-dec="${esc(d.id)}" ${extra}`;
  const outcomes = ['pending', 'adopt', 'defer', 'reject'].map(o => `<button class="${d.outcome === o ? 'on' : ''}" data-decout="${esc(d.id)}" data-v="${o}">${OUTCOME_ACTION[o]}</button>`).join('');
  return `<div class="rqed deced">
    <label class="rqrow"><span class="rql">Pergunta</span><input class="field sm" ${f('question')} value="${esc(d.question)}"></label>
    <div class="rqrow"><span class="rql">Resultado</span><div class="seg decout">${outcomes}</div></div>
    <label class="rqrow"><span class="rql">Motivo${d.outcome === 'pending' ? '' : ' (obrigatório)'}</span><textarea class="field sm" rows="3" ${f('reason')} placeholder="${REASON_HINT[d.outcome]}">${esc(d.reason)}</textarea></label>
    ${d.outcome === 'defer' ? `<label class="rqrow"><span class="rql">Volta quando (obrigatório)</span><textarea class="field sm" rows="2" ${f('condition')} placeholder="O que precisa ser verdade para reabrir: um número, um evento, uma decisão.">${esc(d.condition || '')}</textarea></label>` : ''}
    <label class="rqrow"><span class="rql">Alternativas consideradas</span><input class="field sm" ${f('alternatives')} value="${esc((d.alternatives || []).join(', '))}" placeholder="separadas por vírgula"></label>
    <div class="rqrow two"><label><span class="rql">Decidido por</span><input class="field sm" ${f('decidedBy')} value="${esc(d.decidedBy || '')}"></label><label><span class="rql">Em</span><input class="field sm" type="date" ${f('decidedOn')} value="${esc(d.decidedOn || '')}"></label></div>
    ${comparisonHTML(doc, d.subject.pieces)}
    ${isProposal(doc, d.id) ? `<button class="btn ghost danger" data-decdrop="${esc(d.id)}">Descartar a proposta</button>` : ''}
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
  const techs = techsForKind(x.kind);
  const tech = x.tech = x.tech === 'custom' || techs.some(t => t.id === x.tech) ? x.tech : (techs[0] || {id:'custom'}).id;
  const users = doc.pieces.filter(p => activeIds.has(p.id) && !['platform', 'tooling', 'ci', 'hosting'].includes(p.kind)).sort((a, b) => (a.kind === 'app' ? 0 : 1) - (b.kind === 'app' ? 0 : 1) || pieceLabel(a).localeCompare(pieceLabel(b)));
  const conn = x.connection || DEFAULT_CONNECTION[x.kind] || 'calls';
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(label)}</option>`;
  return `<div class="rqed propose">
    <div class="rqrow two"><label><span class="rql">Tipo</span><select class="field sm" data-prop="kind">${PROPOSABLE.map(k => opt(k, KIND_PT[k], x.kind)).join('')}</select></label>
      <label><span class="rql">Tecnologia</span><select class="field sm" data-prop="tech">${techs.map(t => opt(t.id, t.label, tech)).join('')}${opt('custom', 'Outra (personalizada)…', tech)}</select></label></div>
    ${tech === 'custom' ? `<label class="rqrow"><span class="rql">Nome</span><input class="field sm" data-prop="name" value="${esc(x.name || '')}" placeholder="ex.: Algolia"></label>` : ''}
    <div class="rqrow two"><label><span class="rql">Quem usa</span><select class="field sm" data-prop="from">${opt('', 'ninguém ainda', x.from || '')}${users.map(p => opt(p.id, pieceLabel(p), x.from || '')).join('')}</select></label>
      <label><span class="rql">Como</span><select class="field sm" data-prop="connection" ${x.from ? '' : 'disabled'}>${Object.keys(CONNECTION_PT).filter(k => k !== 'deploys').map(k => opt(k, CONNECTION_PT[k], conn)).join('')}</select></label></div>
    <label class="rqrow"><span class="rql">Pergunta da decisão</span><input class="field sm" data-prop="question" value="${esc(x.question || '')}" placeholder="ex.: Trazer uma busca dedicada para lugares?"></label>
    <div class="dact"><button class="btn" data-propgo="1" ${tech === 'custom' && !(x.name || '').trim() ? 'disabled' : ''}>Propor</button><button class="btn ghost" data-propcancel="1">Cancelar</button></div>
  </div>`;
}

export { OUTCOME_PT, decisionMeta, decisionEditor, comparisonHTML, editDecision, proposalForm };
