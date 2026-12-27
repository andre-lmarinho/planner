import type { AppRole, Capability, ConnectionKind, Eco, Outcome, PieceKind } from '../catalog/vocabulary.ts';
import { frameworksFor, pieceTech } from '../catalog/tech.ts';
import { slug, uniqueName } from '../shared/text.ts';
import { decisionOn, nameOfPiece, pieceById, removalDecisionId } from './document.ts';
import { evaluate } from './evaluate.ts';
import type { ArchitectureDocument, Requirement } from './types.ts';

/* The changes the interface makes to an architecture document: each one mutates the document it receives. */

/** The usual connection from an application to a piece of each kind. */
export const DEFAULT_CONNECTION: Partial<Record<PieceKind, ConnectionKind>> = {
  database: 'reads-writes',
  'analytics-db': 'writes',
  cache: 'reads-writes',
  queue: 'publishes',
  realtime: 'subscribes',
  auth: 'authenticates',
  storage: 'reads-writes',
  search: 'reads',
  email: 'calls',
  payments: 'calls',
  external: 'calls',
  observability: 'calls',
};

/** A new id from `base`, unique across every list of the document. */
export function uniqueId(doc: ArchitectureDocument, base: string): string {
  return uniqueName(
    slug(base).slice(0, 32) || 'item',
    [...doc.pieces, ...doc.connections, ...doc.requirements, ...doc.decisions, ...doc.flows].map((x) => x.id),
  );
}

interface Proposal {
  kind: PieceKind;
  /** Catalog id (a framework, for an application), or "custom" with `name`. */
  tech: string;
  /** The name of a custom technology; for an application, its name ("worker"). */
  name?: string;
  /** For an application: what it is and its language. */
  app?: { role: AppRole; eco: Eco };
  /** The piece that uses the new one; omitted, the piece starts unconnected. */
  from?: string;
  /** The piece the new one connects to (a worker consumes a queue), instead of `from`. */
  to?: string;
  connection?: ConnectionKind;
  question?: string;
  /** An open decision the new piece joins (a queue and its worker are one decision), instead of a new one. */
  decision?: string;
}

/** Adds a proposed piece, its proposed connection and a pending decision (or joins `x.decision`). Returns their ids. */
export function proposePiece(
  doc: ArchitectureDocument,
  x: Proposal,
): { piece: string; connection: string | null; decision: string } {
  const custom = x.tech === 'custom';
  const isApp = x.kind === 'app' && !!x.app;
  const techLabel = custom ? (x.name || '').trim() : pieceTech(x.tech)?.label || x.tech;
  const name = isApp ? (x.name || '').trim() : '';
  const label = name || techLabel;
  const piece = uniqueId(doc, isApp ? name || x.app!.role : custom ? label : x.tech);
  doc.pieces.push({
    id: piece,
    kind: x.kind,
    tech: x.tech,
    ...(custom ? { custom: { name: techLabel } } : {}),
    ...(isApp && name && name !== techLabel ? { label: name } : {}),
    status: 'proposed',
    ...(isApp ? { app: { role: x.app!.role, eco: x.app!.eco } } : {}),
  });
  let connection: string | null = null;
  if (x.from) connection = addConnection(doc, x.from, piece, x.connection || DEFAULT_CONNECTION[x.kind] || 'calls');
  else if (x.to) connection = addConnection(doc, piece, x.to, x.connection || 'calls');
  const joined = x.decision ? doc.decisions.find((d) => d.id === x.decision) : undefined;
  if (joined) {
    joined.subject.pieces.push(piece);
    return { piece, connection, decision: joined.id };
  }
  return { piece, connection, decision: addBringDecision(doc, piece, (x.question || '').trim()) };
}
function addBringDecision(doc: ArchitectureDocument, piece: string, question = ''): string {
  const id = uniqueId(doc, `bring-${piece}`);
  doc.decisions.push({
    id,
    subject: { pieces: [piece] },
    question: question || `Bring ${nameOfPiece(doc, piece)}?`,
    reason: '',
    outcome: 'pending',
  });
  return id;
}

/** Adds a proposed connection between two pieces of the document. Returns its id, or null when it cannot be added. */
export function addConnection(
  doc: ArchitectureDocument,
  from: string,
  to: string,
  kind: ConnectionKind,
): string | null {
  if (from === to || !pieceById(doc, from) || !pieceById(doc, to)) return null;
  const same = doc.connections.find(
    (c) => c.from === from && c.to === to && c.kind === kind && c.status !== 'removing',
  );
  if (same) return same.id;
  const id = uniqueId(doc, `${from}-${kind}-${to}`);
  doc.connections.push({ id, from, to, kind, status: 'proposed' });
  return id;
}

export function dropConnection(doc: ArchitectureDocument, id: string): void {
  doc.connections = doc.connections.filter((c) => !(c.id === id && c.status === 'proposed'));
}

/** A piece that brings what a capability needs, when the catalog has an obvious one. */
const CAPABILITY_TECH: Partial<Record<Capability, string>> = { 'queue.backend': 'redis', persistence: 'postgres' };

type Fix =
  /** Propose a worker application in `eco` that consumes the piece. */
  | { type: 'add-worker'; piece: string; eco: Eco; adds: string }
  /** Connect one of `candidates` (existing or proposed applications) to the piece: a worker, when only one will do. */
  | { type: 'connect-app'; piece: string; connection: ConnectionKind; candidates: string[]; worker: boolean }
  /** Propose the piece the requirement names (Redis for a queue that lives in Redis). */
  | { type: 'add-piece'; piece: string; tech: string; kind: PieceKind; adds: string };

/** The fixes for what `pieceId` requires and does not have, in the order to offer them. `adds`: the name of the piece a fix brings. */
export function fixesFor(doc: ArchitectureDocument, pieceId: string): Fix[] {
  const p = pieceById(doc, pieceId);
  if (!p || p.status === 'removing') return [];
  // A proposal is looked at as if its decision were adopted: what it would still miss.
  const on = Object.fromEntries(
    (p.status === 'proposed' ? decisionOn(doc, pieceId)?.subject.pieces || [pieceId] : []).map((id) => [id, true]),
  );
  const ev = evaluate(doc, on),
    st = ev.pieces[pieceId];
  if (!st?.active) return [];
  const fixes: Fix[] = [];
  for (const c of st.unmet) {
    if ('connection' in c) {
      const f = c.peer,
        worker = f?.role === 'worker';
      const candidates = doc.pieces
        .filter(
          (q) =>
            q.id !== pieceId &&
            q.kind === 'app' &&
            ev.pieces[q.id]!.active &&
            (!f?.role || q.app?.role === f.role) &&
            (!f?.eco || q.app?.eco === f.eco),
        )
        .map((q) => q.id)
        .sort();
      const eco = f?.eco || pieceTech(p.tech)?.eco || 'ts';
      if (worker || !candidates.length) fixes.push({ type: 'add-worker', piece: pieceId, eco, adds: 'worker' });
      if (candidates.length)
        fixes.push({ type: 'connect-app', piece: pieceId, connection: c.connection, candidates, worker });
    } else {
      const tech = 'capability' in c ? CAPABILITY_TECH[c.capability] : c.tech;
      const spec = tech ? pieceTech(tech) : null;
      if (tech && spec) fixes.push({ type: 'add-piece', piece: pieceId, tech, kind: spec.kind, adds: spec.label });
    }
  }
  return fixes;
}

/** Applies a fix. A piece it adds joins the open decision of the piece being fixed, if it has one. Returns the new piece or connection id. */
export function applyFix(doc: ArchitectureDocument, fix: Fix, choice?: string): string | null {
  const p = pieceById(doc, fix.piece);
  const open = p?.status === 'proposed' ? decisionOn(doc, fix.piece) : undefined;
  const decision = open && open.outcome !== 'reject' ? open.id : undefined;
  if (fix.type === 'connect-app')
    return choice && fix.candidates.includes(choice) ? addConnection(doc, choice, fix.piece, fix.connection) : null;
  if (fix.type === 'add-worker') {
    const fw = frameworksFor('worker', fix.eco)[0];
    return proposePiece(doc, {
      kind: 'app',
      tech: fw || 'custom',
      name: fix.adds,
      app: { role: 'worker', eco: fix.eco },
      to: fix.piece,
      connection: 'consumes',
      ...(decision ? { decision } : {}),
    }).piece;
  }
  return proposePiece(doc, {
    kind: fix.kind,
    tech: fix.tech,
    from: fix.piece,
    connection: 'reads-writes',
    ...(decision ? { decision } : {}),
  }).piece;
}

/** A pending decision for a proposed piece that has none. Returns its id. */
export function openDecision(doc: ArchitectureDocument, pieceId: string): string {
  const existing = decisionOn(doc, pieceId);
  return existing ? existing.id : addBringDecision(doc, pieceId);
}

/** A decision whose pieces are all proposed is a proposal: it can be dropped. */
export function isProposal(doc: ArchitectureDocument, decisionId: string): boolean {
  const d = doc.decisions.find((x) => x.id === decisionId);
  return (
    !!d && d.subject.pieces.length > 0 && d.subject.pieces.every((id) => pieceById(doc, id)?.status === 'proposed')
  );
}

/** Removes a proposal: its decision, its pieces and every connection and link to them. */
export function dropProposal(doc: ArchitectureDocument, decisionId: string): void {
  if (!isProposal(doc, decisionId)) return;
  const gone = new Set(doc.decisions.find((x) => x.id === decisionId)!.subject.pieces);
  doc.decisions = doc.decisions.filter((d) => d.id !== decisionId);
  doc.pieces = doc.pieces.filter((p) => !gone.has(p.id));
  doc.connections = doc.connections.filter((c) => !gone.has(c.from) && !gone.has(c.to));
  for (const r of doc.requirements)
    if (r.pieces) {
      r.pieces = r.pieces.filter((id) => !gone.has(id));
      if (!r.pieces.length) delete r.pieces;
    }
  for (const f of doc.flows) f.steps = f.steps.filter((s) => !gone.has(s.piece));
}

/** Marks an existing piece for removal (or updates the reason), with its decision; returns the decision id. */
export function markRemoval(doc: ArchitectureDocument, pieceId: string, reason = ''): string | null {
  const p = pieceById(doc, pieceId);
  if (!p || p.status === 'proposed') return null;
  p.status = 'removing';
  const id = removalDecisionId(pieceId);
  const d = doc.decisions.find((x) => x.id === id);
  if (d) {
    d.reason = reason || d.reason;
    d.outcome = 'adopt';
  } else
    doc.decisions.push({
      id,
      subject: { pieces: [pieceId] },
      question: `Remove ${nameOfPiece(doc, pieceId)}?`,
      reason,
      outcome: 'adopt',
    });
  return id;
}

/** Keeps a piece marked for removal: back to existing, without its removal decision. */
export function cancelRemoval(doc: ArchitectureDocument, pieceId: string): void {
  const p = pieceById(doc, pieceId);
  if (!p || p.status !== 'removing') return;
  p.status = 'existing';
  doc.decisions = doc.decisions.filter((d) => d.id !== removalDecisionId(pieceId));
}

type DecisionField =
  | 'question'
  | 'reason'
  | 'outcome'
  | 'condition'
  | 'alternatives'
  | 'decidedBy'
  | 'decidedOn'
  | 'cost';

/** Writes a field of a decision as it was typed. An optional field left empty is removed. */
export function editDecision(doc: ArchitectureDocument, decisionId: string, field: DecisionField, value: string): void {
  const d = doc.decisions.find((x) => x.id === decisionId);
  if (!d) return;
  if (field === 'outcome') {
    d.outcome = value as Outcome;
    if (value !== 'defer') delete d.condition;
  } else if (field === 'question' || field === 'reason') d[field] = value;
  else if (field === 'alternatives') {
    const names = value
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    if (names.length) d.alternatives = names;
    else delete d.alternatives;
  } else if (value.trim()) d[field] = value;
  else delete d[field];
}

/** Adds a requirement written by hand. Returns its id. */
export function addRequirement(doc: ArchitectureDocument, text: string): string {
  const id = uniqueId(doc, `req-${text}`);
  doc.requirements.push({ id, text, source: 'free', priority: 'should', acceptance: '' });
  return id;
}

export function editRequirement(
  doc: ArchitectureDocument,
  id: string,
  patch: Partial<Pick<Requirement, 'priority' | 'acceptance' | 'pieces'>>,
): void {
  const r = doc.requirements.find((x) => x.id === id);
  if (!r) return;
  Object.assign(r, patch);
  if (!r.pieces?.length) delete r.pieces;
}

/** Removes a requirement and every decision's link to it. */
export function removeRequirement(doc: ArchitectureDocument, id: string): void {
  doc.requirements = doc.requirements.filter((r) => r.id !== id);
  for (const d of doc.decisions) if (d.requirements) d.requirements = d.requirements.filter((x) => x !== id);
}
