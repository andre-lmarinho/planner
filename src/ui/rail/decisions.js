import { ECOSYSTEMS } from '../../catalog/ecosystems.js';
import { ROLES } from '../../catalog/roles.js';
import { ecosForRole, frameworksFor, T, techsForKind } from '../../catalog/tech.ts';
import { APP_ROLES, OUTCOMES, PIECE_KINDS } from '../../catalog/vocabulary.ts';
import { decisionCost } from '../../model/cost.ts';
import { isRemoval, nameOfPiece, pieceLabel } from '../../model/document.ts';
import { DEFAULT_CONNECTION, fixesFor, isProposal } from '../../model/edit.ts';
import { compare } from '../../model/evaluate.ts';
import { needText } from '../../model/messages.ts';
import { sortedById } from '../../shared/data.ts';
import { esc } from '../../shared/text.ts';
import { editorToggle, listRow, listRowHTML, options } from '../html.js';
import { CONNECTION_LABEL, connectionText, KIND_LABEL, OUTCOME_LABEL } from '../pieces.js';
import { byLabel } from './requirements.js';

/* The decisions of an architecture document in the rail: the editor of one, and the forms to propose or remove a piece. */
const OUTCOME_ACTION = { pending: 'pending', adopt: 'bring', defer: 'defer', reject: 'do not bring' };
const REASON_HINT = {
  pending: 'Optional until decided: what is known so far.',
  adopt: 'Why bring it: what it solves that the system does not solve today.',
  defer: 'Why not now.',
  reject: 'Why not bring it.',
};
const REMOVAL_HINT = 'Why remove it: what replaces it, or why nothing needs to.';
/** Neither proposed nor the user of a proposed piece. */
const INFRASTRUCTURE = ['platform', 'tooling', 'ci', 'hosting'];
const PROPOSABLE = PIECE_KINDS.filter((kind) => !INFRASTRUCTURE.includes(kind));
const RUN_LABEL = {
  managed: 'managed by the vendor',
  'self-hosted': 'run by the team',
  either: 'managed by a vendor or run by the team, to choose',
  'in-app': 'runs inside an application, no service of its own',
};
/** The connections a person adds: a hosting connection comes from the deployment target. */
const CONNECTION_OPTIONS = Object.entries(CONNECTION_LABEL).filter(([kind]) => kind !== 'deploys');
const ecoOption = (eco) => [eco, eco === 'other' ? 'another language' : ECOSYSTEMS[eco].label];
const pieceOptions = (pieces) => pieces.map((p) => [p.id, pieceLabel(p)]);

export function decisionToggle(doc, d, open) {
  const removal = isRemoval(doc, d);
  return editorToggle('data-decedit', d.id, {
    open,
    title: removal ? 'Reason and what falls without it' : 'Outcome, reason and comparison',
    chip: removal ? 'o-reject' : `o-${d.outcome}`,
    chipLabel: removal ? 'removal' : OUTCOME_LABEL[d.outcome],
    text: d.reason,
    missing: d.outcome !== 'pending' && 'reason missing',
    empty: 'to decide',
  });
}

/** The fixes for what a piece still misses (add a worker, connect an app, add Redis), as buttons. */
export function fixesHTML(doc, pieceId) {
  return fixesFor(doc, pieceId)
    .map((f, i) => {
      const label = f.type !== 'connect-app' ? `Add ${f.adds}` : f.worker ? 'Connect a worker' : 'Connect an app';
      const button = `<button class="btn sm" data-fix="${i}" data-fixpiece="${esc(pieceId)}">${esc(label)}</button>`;
      return f.type === 'connect-app'
        ? `<span class="fix"><select class="field sm" data-fixchoice="1" aria-label="${label}">${options(f.candidates.map((id) => [id, nameOfPiece(doc, id)]))}</select>${button}</span>`
        : button;
    })
    .join('');
}
const connectionTexts = (doc, wanted) => sortedById(doc.connections.filter(wanted)).map((c) => connectionText(doc, c));

/** With and without the decision's pieces: what it gains, what already solves it, what it brings. */
function comparisonHTML(doc, pieceIds) {
  const names = (ids) => ids.map((id) => nameOfPiece(doc, id)),
    cmp = compare(doc, pieceIds),
    gained = cmp.requirementsGained;
  const needs = pieceIds
    .flatMap((id) => (cmp.with.pieces[id] ? cmp.with.pieces[id].unmet : []))
    .map((c) => needText(c) + (c.reason ? ` (${c.reason})` : ''));
  const verdict = gained.length
    ? `<p class="cv ok">With it, ${gained.length === 1 ? '1 requirement becomes' : `${gained.length} requirements become`} met.</p>`
    : cmp.alreadyProvided.length
      ? '<p class="cv warn">The system already has something that provides what it would bring.</p>'
      : '<p class="cv warn">No requirement becomes met with it.</p>';
  return `<div class="cmp"><span class="rql">With and without</span>${verdict}
    ${listRow(
      'Becomes met',
      doc.requirements.filter((r) => gained.includes(r.id)).map((r) => r.text),
      'ok',
    )}
    ${listRow(
      'Already provided by',
      cmp.alreadyProvided.map((x) => `${x.capability}: ${names(x.by).join(', ')}`),
      'warn',
    )}
    ${listRow('Still missing to work', needs, 'bad')}${needs.length ? `<div class="fixes">${pieceIds.map((id) => fixesHTML(doc, id)).join('')}</div>` : ''}
    ${listRow('Depends on', names(cmp.bringsAlong))}
    ${listRow(
      'Connections it adds',
      connectionTexts(doc, (c) => cmp.connections.includes(c.id)),
    )}
    ${listRow(
      'New language to maintain',
      cmp.toolchains.map((eco) => ecoOption(eco)[1]),
      'warn',
    )}
    ${listRow('Breaks without it', names(cmp.piecesBroken), 'bad')}
    ${costHTML(doc, pieceIds, (id) => !!cmp.without.pieces[id] && cmp.without.pieces[id].active)}
  </div>`;
}
/** What the decision's pieces cost to keep, together. What the catalog does not know is said, never shown as zero. */
function costHTML(doc, pieceIds, active) {
  const c = decisionCost(doc, pieceIds, active),
    name = (x) => esc(nameOfPiece(doc, x.piece));
  const row = (title, known, unknown, none) => {
    const all = [...known, ...(unknown.length ? [`<i>not in the catalog: ${esc(unknown.join(', '))}</i>`] : [])];
    return listRowHTML(title, all.length ? all : [none]);
  };
  return `<div class="cost"><span class="rql">What it costs to keep</span>
    ${row(
      'New environment variables',
      c.newEnv.map((v) => `<code>${esc(v)}</code>`),
      c.unknown.env,
      'none',
    )}
    ${row(
      'Who runs it',
      c.pieces.filter((x) => x.runBy).map((x) => `${name(x)}: ${RUN_LABEL[x.runBy]}`),
      c.unknown.runBy,
      'nothing listed',
    )}
    ${row(
      'To maintain',
      c.pieces.flatMap((x) => (x.upkeep || []).map((u) => `${name(x)}: ${esc(u)}`)),
      c.unknown.upkeep,
      'nothing listed',
    )}
  </div>`;
}
/** What removing a piece costs: the requirements that fall, what breaks, the uses to take out first. */
function removalHTML(doc, pieceId) {
  const cmp = compare(doc, [pieceId]),
    falls = doc.requirements.filter((r) => cmp.requirementsGained.includes(r.id));
  const verdict = falls.length
    ? `<p class="cv warn">Without it, ${falls.length === 1 ? '1 requirement falls' : `${falls.length} requirements fall`}.</p>`
    : '<p class="cv ok">No requirement falls without it.</p>';
  return `<div class="cmp"><span class="rql">Without it</span>${verdict}
    ${listRow(
      'Falls without it',
      falls.map((r) => r.text + (r.priority === 'must' ? ' (must: blocks)' : '')),
      'bad',
    )}
    ${listRow(
      'Breaks without it',
      cmp.piecesBroken.map((id) => nameOfPiece(doc, id)),
      'bad',
    )}
    ${listRow(
      'Uses to remove first',
      connectionTexts(doc, (c) => c.from === pieceId || c.to === pieceId),
    )}
  </div>`;
}

/** The connection being added to a decision's pieces, from what was chosen so far. */
export const draftConnection = (d, { from = d.subject.pieces[0], to = '', kind = 'calls' }) => ({ from, to, kind });
function connectionsHTML(doc, d, chosen) {
  const mine = (id) => d.subject.pieces.includes(id),
    { from, to, kind } = draftConnection(d, chosen);
  const list = doc.connections
    .filter((c) => c.status === 'proposed' && (mine(c.from) || mine(c.to)))
    .map(
      (c) =>
        `<li>${esc(connectionText(doc, c))}<button class="x" data-conndrop="${esc(c.id)}" title="Take out" aria-label="Take out this connection">✕</button></li>`,
    )
    .join('');
  const pieces = pieceOptions(doc.pieces.filter((p) => p.status !== 'removing').sort(byLabel));
  const ok = to && from !== to && (mine(from) || mine(to));
  return `<div class="rqrow conns"><span class="rql">Connections</span>${list ? `<ul class="tconn">${list}</ul>` : '<span class="muted">none proposed</span>'}
    <div class="connadd"><select class="field sm" data-connf="from" aria-label="From">${options(pieces, from)}</select>
      <select class="field sm" data-connf="kind" aria-label="How">${options(CONNECTION_OPTIONS, kind)}</select>
      <select class="field sm" data-connf="to" aria-label="To">${options([['', 'choose a piece'], ...pieces], to)}</select>
      <button class="btn sm" data-conngo="${esc(d.id)}" ${ok ? '' : 'disabled'} title="One end must be a piece of this decision">Add</button></div></div>`;
}

export function decisionEditor(doc, d, connection) {
  const attrs = (field) => `data-decf="${field}" data-dec="${esc(d.id)}"`;
  const input = (label, field, value, more = '') =>
    `<label class="rqrow"><span class="rql">${label}</span><input class="field sm" ${attrs(field)} value="${esc(value || '')}"${more}></label>`;
  const area = (label, field, rows, hint) =>
    `<label class="rqrow"><span class="rql">${label}</span><textarea class="field sm" rows="${rows}" ${attrs(field)} placeholder="${hint}">${esc(d[field] || '')}</textarea></label>`;
  const question = input('Question', 'question', d.question);
  const record = `${input('Alternatives considered', 'alternatives', (d.alternatives || []).join(', '), ' placeholder="comma separated"')}
    <div class="rqrow two"><label><span class="rql">Decided by</span><input class="field sm" ${attrs('decidedBy')} value="${esc(d.decidedBy || '')}"></label><label><span class="rql">On</span><input class="field sm" type="date" ${attrs('decidedOn')} value="${esc(d.decidedOn || '')}"></label></div>`;
  if (isRemoval(doc, d))
    return `<div class="rqed deced">
    ${question}${area('Reason (required)', 'reason', 3, REMOVAL_HINT)}${record}
    ${removalHTML(doc, d.subject.pieces[0])}
    <button class="btn ghost" data-unremove="${esc(d.subject.pieces[0])}">Keep it after all</button>
  </div>`;
  const proposal = isProposal(doc, d.id);
  return `<div class="rqed deced">
    ${question}
    <div class="rqrow"><span class="rql">Outcome</span><div class="seg decout">${OUTCOMES.map((o) => `<button class="${d.outcome === o ? 'on' : ''}" data-decout="${esc(d.id)}" data-v="${o}">${OUTCOME_ACTION[o]}</button>`).join('')}</div></div>
    ${area(`Reason${d.outcome === 'pending' ? '' : ' (required)'}`, 'reason', 3, REASON_HINT[d.outcome])}
    ${d.outcome === 'defer' ? area('Reopen when (required)', 'condition', 2, 'What has to be true to reopen it: a number, an event, a decision.') : ''}
    ${record}
    ${input('Cost estimated by the team', 'cost', d.cost, ' placeholder="optional, in your words: what it takes to run and keep"')}
    ${proposal ? connectionsHTML(doc, d, connection) : ''}
    ${comparisonHTML(doc, d.subject.pieces)}
    ${proposal ? `<button class="btn ghost danger" data-decdrop="${esc(d.id)}">Drop the proposal</button>` : ''}
  </div>`;
}

const techsOf = ({ kind, role, eco }) => (kind === 'app' ? frameworksFor(role, eco) : techsForKind(kind));
/** A proposal being written, with every choice valid for the ones before it. */
export function draftProposal(x) {
  const role = APP_ROLES.includes(x.role) ? x.role : 'worker',
    ecos = ecosForRole(role),
    eco = ecos.includes(x.eco) ? x.eco : ecos[0];
  const draft = { name: '', question: '', from: '', ...x, role, eco },
    techs = [...techsOf(draft), 'custom'];
  return {
    ...draft,
    tech: techs.includes(x.tech) ? x.tech : techs[0],
    connection: x.connection || DEFAULT_CONNECTION[x.kind] || 'calls',
  };
}
export const canPropose = (x) => x.tech !== 'custom' || !!x.name.trim();

export function proposalForm(doc, isActive, x) {
  const app = x.kind === 'app',
    custom = x.tech === 'custom';
  const users = doc.pieces
    .filter((p) => isActive(p) && !INFRASTRUCTURE.includes(p.kind))
    .sort((a, b) => (b.kind === 'app') - (a.kind === 'app') || byLabel(a, b));
  const field = (label, name, inner) =>
    `<label><span class="rql">${label}</span><select class="field sm" data-prop="${name}">${inner}</select></label>`;
  const text = (label, name, hint) =>
    `<label class="rqrow"><span class="rql">${label}</span><input class="field sm" data-prop="${name}" value="${esc(x[name])}" placeholder="${hint}"></label>`;
  const tech = field(
    app ? 'Framework' : 'Technology',
    'tech',
    options([...techsOf(x).map((id) => [id, T(id).label]), ['custom', 'Other (custom)…']], x.tech),
  );
  return `<div class="rqed propose">
    <div class="rqrow two">${field(
      'Kind',
      'kind',
      options(
        PROPOSABLE.map((k) => [k, KIND_LABEL[k]]),
        x.kind,
      ),
    )}
      ${
        app
          ? field(
              'Role',
              'role',
              options(
                APP_ROLES.map((r) => [r, ROLES[r].label]),
                x.role,
              ),
            )
          : tech
      }</div>
    ${
      app
        ? `<div class="rqrow two">${field('Language', 'eco', options(ecosForRole(x.role).map(ecoOption), x.eco))}
      ${tech}</div>`
        : ''
    }
    ${app ? text(`Name${custom ? ' (required)' : ''}`, 'name', 'e.g. worker') : custom ? text('Name', 'name', 'e.g. Algolia') : ''}
    <div class="rqrow two">${field('Used by', 'from', options([['', 'nobody yet'], ...pieceOptions(users)], x.from))}
      <label><span class="rql">How</span><select class="field sm" data-prop="connection" ${x.from ? '' : 'disabled'}>${options(CONNECTION_OPTIONS, x.connection)}</select></label></div>
    ${text('Decision question', 'question', 'e.g. Bring a dedicated search for places?')}
    <div class="dact"><button class="btn" data-propgo="1" ${canPropose(x) ? '' : 'disabled'}>Propose</button><button class="btn ghost" data-propcancel="1">Cancel</button></div>
  </div>`;
}

export function removalForm(doc, isActive, x) {
  const pieces = doc.pieces.filter((p) => p.status === 'existing' && isActive(p)).sort(byLabel);
  return `<div class="rqed propose">
    <label class="rqrow"><span class="rql">Piece</span><select class="field sm" data-remf="piece">${options([['', 'choose a piece'], ...pieceOptions(pieces)], x.piece)}</select></label>
    ${x.piece ? removalHTML(doc, x.piece) : ''}
    <label class="rqrow"><span class="rql">Reason</span><textarea class="field sm" rows="2" data-remf="reason" placeholder="${REMOVAL_HINT}">${esc(x.reason)}</textarea></label>
    <div class="dact"><button class="btn" data-remgo="1" ${x.piece ? '' : 'disabled'}>Mark for removal</button><button class="btn ghost" data-remcancel="1">Cancel</button></div>
  </div>`;
}
