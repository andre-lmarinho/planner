import { esc } from '../shared/util.js';
import { pieceLabel, requirementNeeds } from '../model/engine.ts';
/* =========================================================================
   ui/requirements — priority, acceptance criterion and links of a requirement (stage 3)
   The same editor serves the form and an opened architecture.json; edits go through
   editRequirement(), which writes to the form configuration or to the document.
   ========================================================================= */

const PRIORITY_PT = {must:'obrigatório', should:'importante', could:'desejável'};
const PRIORITY_HINT = {
  must: 'Sem ele o prompt não sai. Precisa de critério verificável.',
  should: 'Se não for atendido, vira aviso.',
  could: 'Se não for atendido, vira só uma nota.',
};

/** Status of a requirement for its tag: met, a gap, or linked to nothing. */
function requirementStatus(r, st){
  if (!requirementNeeds(r).length && !(r.pieces || []).length) return {cls:'gap', text:'sem ligação'};
  return st && st.met ? {cls:'ok', text:'atendido'} : {cls:'gap', text:'lacuna'};
}

/** The line under a selected requirement: priority and criterion; opens the editor. */
function requirementMeta(r, open){
  const missing = r.priority === 'must' && !r.acceptance.trim();
  const acc = r.acceptance.trim() ? esc(r.acceptance.length > 70 ? r.acceptance.slice(0, 68) + '…' : r.acceptance)
    : missing ? 'falta o critério verificável' : 'sem critério';
  return `<button class="rqmeta ${open ? 'open' : ''}" data-rqedit="${esc(r.id)}" aria-expanded="${open}" title="Prioridade e critério de aceite">
    <span class="chip p-${r.priority}">${PRIORITY_PT[r.priority]}</span><span class="rqacc ${missing ? 'bad' : r.acceptance.trim() ? '' : 'dim'}">${acc}</span><span class="car">▾</span></button>`;
}

/**
 * The editor: priority, criterion and, for a free requirement, the pieces that meet it.
 * `pieces` are the pieces it can be linked to; `st` its evaluation.
 */
function requirementEditor(r, st, doc, pieces){
  const label = id => { const p = doc.pieces.find(x => x.id === id); return p ? pieceLabel(p) : id; };
  const pri = ['must', 'should', 'could'].map(p => `<button class="${r.priority === p ? 'on' : ''}" data-rqpri="${esc(r.id)}" data-v="${p}" title="${PRIORITY_HINT[p]}">${PRIORITY_PT[p]}</button>`).join('');
  let links;
  if (r.source === 'free'){
    const linked = r.pieces || [];
    const chips = linked.map(id => `<span class="lk ${st && st.missingPieces.includes(id) ? 'gone' : ''}" title="${st && st.missingPieces.includes(id) ? 'Esta peça não está no sistema' : ''}">${esc(label(id))}<button class="x" data-rqunlink="${esc(r.id)}" data-v="${esc(id)}" title="Desligar" aria-label="Desligar ${esc(label(id))}">✕</button></span>`).join('');
    const opts = pieces.filter(p => !linked.includes(p.id)).map(p => `<option value="${esc(p.id)}">${esc(pieceLabel(p))}${p.status === 'proposed' ? ' (proposta)' : ''}</option>`).join('');
    links = `<div class="rqrow"><span class="rql">Atendido por</span><div class="lks">${chips || '<span class="muted">nenhuma peça: o prompt pede só para não impedir</span>'}</div>
      <select class="field sm" data-rqlink="${esc(r.id)}" aria-label="Ligar a uma peça"><option value="">+ ligar a uma peça</option>${opts}</select></div>`;
  } else {
    const by = st ? st.by.map(label) : [];
    links = `<div class="rqrow"><span class="rql">Atendido por</span><div class="lks">${by.length ? by.map(x => `<span class="lk ro">${esc(x)}</span>`).join('') : `<span class="muted">nada ainda: precisa de ${esc(requirementNeeds(r).join(', '))}</span>`}</div></div>`;
  }
  return `<div class="rqed" data-rqfor="${esc(r.id)}">
    <div class="rqrow"><span class="rql">Prioridade</span><div class="seg rqpri">${pri}</div><span class="rqhint">${PRIORITY_HINT[r.priority]}</span></div>
    <label class="rqrow"><span class="rql">Critério de aceite</span><textarea class="field sm" rows="3" data-rqacc="${esc(r.id)}" placeholder="Como saber que está pronto: o que alguém faz ou vê para conferir.">${esc(r.acceptance)}</textarea></label>
    ${links}
  </div>`;
}

/**
 * Applies a change to a requirement. In the form, catalog requirements keep their overrides in
 * `requirementDetails` and free ones live in `customRequirements` (model id "free-<id>");
 * in a document the requirement itself changes.
 */
function editRequirement(source, target, id, patch){
  if (source === 'document'){
    const r = target.requirements.find(x => x.id === id); if (!r) return;
    Object.assign(r, patch);
    if (r.pieces && !r.pieces.length) delete r.pieces;
    return;
  }
  if (id.startsWith('free-')){
    const r = target.customRequirements.find(x => x.id === id.slice(5)); if (r) Object.assign(r, patch);
    return;
  }
  target.requirementDetails = target.requirementDetails || {};
  target.requirementDetails[id] = {...(target.requirementDetails[id] || {}), ...patch};
}

/** A new free requirement id for a document: from its text, unique. */
function newRequirementId(doc, text){
  const base = 'req-' + (text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'free');
  let id = base, i = 2; const taken = new Set([...doc.pieces, ...doc.connections, ...doc.requirements, ...doc.decisions, ...doc.flows].map(x => x.id));
  while (taken.has(id)) id = `${base}-${i++}`;
  return id;
}

export { PRIORITY_PT, requirementStatus, requirementMeta, requirementEditor, editRequirement, newRequirementId };
