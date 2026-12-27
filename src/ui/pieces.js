import { ROLES } from '../catalog/roles.js';
import { T } from '../catalog/tech.ts';
import { KIND_LABEL as KIND_NAMES } from '../catalog/vocabulary.ts';
import { CATEGORIES } from '../form/sections.js';
import {
  claimedCapabilities,
  decisionOn,
  nameOfPiece,
  pieceById,
  pieceLabel,
  requirementRef,
} from '../model/document.ts';
import { compare } from '../model/evaluate.ts';
import { describeIssue } from '../model/messages.ts';
import { esc } from '../shared/text.ts';
import { iconHTML } from './icons.js';

/* How the pieces of an architecture document read in the page: their labels, and the card that explains one. */

export const KIND_LABEL = { ...KIND_NAMES, queue: 'Queue' }; // short: a node of the map has little room
export const CONNECTION_LABEL = {
  calls: 'calls',
  reads: 'reads',
  writes: 'writes',
  'reads-writes': 'reads and writes',
  subscribes: 'subscribes to',
  publishes: 'publishes to',
  consumes: 'consumes',
  authenticates: 'authenticates with',
  proxies: 'goes through',
  deploys: 'deploys to',
};
export const OUTCOME_LABEL = { adopt: 'adopted', defer: 'deferred', reject: 'rejected', pending: 'pending' };
export const SIDE_LABEL = { client: 'browser', server: 'server' };
const STATE_LABEL = {
  ...OUTCOME_LABEL,
  existing: 'existing',
  decided: 'decided',
  pending: 'being decided',
  undecided: 'no decision',
  removing: 'being removed',
};

/** The category of the form whose color each kind takes. */
const KIND_CATEGORY = {
  app: 'app',
  platform: 'found',
  database: 'data',
  'analytics-db': 'data',
  cache: 'data',
  storage: 'data',
  search: 'data',
  auth: 'data',
  realtime: 'runtime',
  observability: 'runtime',
  queue: 'integ',
  email: 'integ',
  payments: 'integ',
  external: 'integ',
  ci: 'deliv',
  hosting: 'deliv',
  tooling: 'qual',
};
export const kindColor = (kind) => CATEGORIES[KIND_CATEGORY[kind]].color;

/** Where a piece stands: {id, label, settled}; settled when nothing about it is being decided. */
export function pieceState(doc, p) {
  const decision = decisionOn(doc, p.id);
  const id =
    p.status === 'removing'
      ? 'removing'
      : p.status === 'existing'
        ? doc.project.mode === 'new'
          ? 'decided'
          : 'existing'
        : decision
          ? decision.outcome
          : 'undecided';
  return { id, label: STATE_LABEL[id], settled: p.status === 'existing' };
}
/** What stands for a piece's technology where a catalog id could: the custom solution itself when it has none. */
export const iconAnswer = (p) => (p.tech === 'custom' ? { custom: true, name: pieceLabel(p) } : p.tech);

export function techLine(p) {
  if (p.tech === 'custom') return p.custom && p.custom.name ? 'custom solution' : 'unnamed';
  if (!p.app) return T(p.tech).label || p.tech;
  return `${ROLES[p.app.role].label} · ${p.app.eco === 'other' ? (p.settings && p.settings.language) || 'other' : p.app.eco}`;
}

export const connectionText = (doc, c) =>
  `${nameOfPiece(doc, c.from)} ${CONNECTION_LABEL[c.kind]} ${nameOfPiece(doc, c.to)}`;

const issuesHTML = ({ doc, analysis }, id) =>
  analysis.issues
    .filter((i) => i.refs.includes(id))
    .map((i) => `<p class="ti ${i.level}">${esc(describeIssue(i, doc))}</p>`)
    .join('');

function requirementCard(plan, r) {
  const { doc } = plan,
    { met, by, missing, missingPieces } = plan.analysis.evaluation.requirements[r.id],
    names = (ids) => ids.map((id) => esc(nameOfPiece(doc, id))).join(', ');
  return `<div class="k" style="color:var(--req)">${r.priority} requirement</div><h5>${esc(r.text)}</h5>
    ${r.acceptance ? `<p><i>Criterion:</i> ${esc(r.acceptance)}</p>` : ''}
    <p>${met ? 'Met by: ' + names(by) : `Not met${missing.length ? ': missing ' + missing.map((c) => `<code>${esc(c)}</code>`).join(', ') : ''}${missingPieces.length ? ' · pieces not in the system: ' + names(missingPieces) : ''}`}</p>${issuesHTML(plan, requirementRef(r.id))}`;
}
function connectionHTML(doc, p, c) {
  const out = c.from === p.id,
    state = { proposed: 'proposed', removing: 'being removed' }[c.status];
  return `<li>${out ? '→' : '←'} ${esc(nameOfPiece(doc, out ? c.to : c.from))} <code>${esc(c.kind)}</code>${c.side ? ` <i>${SIDE_LABEL[c.side]}</i>` : ''}${c.label ? ` · ${esc(c.label)}` : ''}${state ? ` <i>(${state})</i>` : ''}</li>`;
}
function differenceHTML(doc, active, changed) {
  const texts = changed.map((id) => esc(doc.requirements.find((r) => r.id === id).text)).join('; ');
  if (!texts) return active ? '<p><b>Without it:</b> no requirement falls.</p>' : '';
  return `<p><b>${active ? 'Without it, these fall:' : 'With it, these become met:'}</b> ${texts}</p>`;
}

/** The card of a piece: what it is, provides and serves, what would change without it, and what the rules say about it. */
function pieceCard(plan, p) {
  const { doc } = plan,
    { evaluation } = plan.analysis,
    { active, capabilities } = evaluation.pieces[p.id],
    difference = compare(doc, [p.id]),
    decision = decisionOn(doc, p.id);
  const provides = claimedCapabilities(p)
    .map((c) => {
      const counts = capabilities.includes(c);
      return `<code class="${counts ? '' : 'nocap'}" title="${counts ? 'counts' : 'does not count: something it requires is missing'}">${esc(c)}</code>`;
    })
    .join(' ');
  const connections = doc.connections
    .filter((c) => c.from === p.id || c.to === p.id)
    .slice(0, 7)
    .map((c) => connectionHTML(doc, p, c))
    .join('');
  const serves = doc.requirements
    .filter((r) => evaluation.requirements[r.id].by.includes(p.id))
    .map((r) => esc(r.text))
    .join('; ');
  const custom = p.tech === 'custom',
    { desc } = T(p.tech),
    along = difference.bringsAlong.map((id) => esc(nameOfPiece(doc, id))).join(', ');
  return `<div class="k" style="color:${kindColor(p.kind)}">${KIND_LABEL[p.kind]} · ${pieceState(doc, p).label}</div><h5>${custom ? '' : iconHTML(p.tech)}${esc(pieceLabel(p))}</h5>${desc ? `<p class="tdesc">${esc(desc)}</p>` : ''}<dl>
      <dt>technology</dt><dd>${esc(custom && p.custom && p.custom.name ? `${p.custom.name} (custom)` : techLine(p))}</dd>
      ${provides ? `<dt>provides</dt><dd>${provides}</dd>` : ''}${along ? `<dt>depends on</dt><dd>${along}</dd>` : ''}
      ${decision ? `<dt>decision</dt><dd>${OUTCOME_LABEL[decision.outcome]}${decision.reason ? ' · ' + esc(decision.reason) : ''}${decision.condition ? ` · <i>reopen when:</i> ${esc(decision.condition)}` : ''}</dd>` : ''}
    </dl>${connections ? `<ul class="tconn">${connections}</ul>` : ''}${serves ? `<p>Serves: ${serves}</p>` : ''}${differenceHTML(doc, active, difference.requirementsGained)}${issuesHTML(plan, p.id)}${p.notes ? `<p class="muted">${esc(p.notes)}</p>` : ''}`;
}

/** The card of a node of the system map: a piece, or a requirement (requirementRef). Empty when it is not in the document. */
export function cardOf(plan, nodeId) {
  const p = pieceById(plan.doc, nodeId),
    r = plan.doc.requirements.find((x) => requirementRef(x.id) === nodeId);
  return p ? pieceCard(plan, p) : r ? requirementCard(plan, r) : '';
}
