/* =========================================================================
   model/edit — changes to an architecture document made from the interface (stages 4 and 5)
   Propose a piece (with its connection and a pending decision), open a decision for a
   proposed piece, drop a proposal, mark an existing piece for removal or keep it after all.
   Each one mutates the document it receives.
   ========================================================================= */
import type { AppRole, ArchitectureDocument, Capability, ConnectionKind, Eco, PieceKind } from './types.ts';
import { decisionsFor, evaluate, pieceLabel } from './engine.ts';
import { techSpec } from './catalog.ts';
// @ts-ignore legacy JS module without types
import { frameworksFor } from '../catalog/taxonomy.js';

/** The usual connection from an application to a piece of each kind. */
export const DEFAULT_CONNECTION: Partial<Record<PieceKind, ConnectionKind>> = {
  database: 'reads-writes', 'analytics-db': 'writes', cache: 'reads-writes', queue: 'publishes', realtime: 'subscribes', auth: 'authenticates',
  storage: 'reads-writes', search: 'reads', email: 'calls', payments: 'calls', external: 'calls', observability: 'calls',
};

const slug = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32);

/** A new id from `base`, unique across every list of the document. */
export function uniqueId(doc: ArchitectureDocument, base: string): string {
  const taken = new Set([...doc.pieces, ...doc.connections, ...doc.requirements, ...doc.decisions, ...doc.flows].map((x) => x.id));
  const root = slug(base) || 'item';
  let id = root, i = 2;
  while (taken.has(id)) id = `${root}-${i++}`;
  return id;
}

export interface Proposal {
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
export function proposePiece(doc: ArchitectureDocument, x: Proposal): { piece: string; connection: string | null; decision: string } {
  const custom = x.tech === 'custom';
  const isApp = x.kind === 'app' && !!x.app;
  const techLabel = custom ? (x.name || '').trim() : techSpec(x.tech)?.label || x.tech;
  const name = isApp ? (x.name || '').trim() : '';
  const label = name || techLabel;
  const piece = uniqueId(doc, isApp ? name || x.app!.role : custom ? label : x.tech);
  doc.pieces.push({
    id: piece, kind: x.kind, tech: x.tech,
    ...(custom ? { custom: { name: techLabel || name } } : {}),
    ...(isApp && name && name !== techLabel ? { label: name } : {}),
    status: 'proposed',
    ...(isApp ? { app: { role: x.app!.role, eco: x.app!.eco } } : {}),
  });
  let connection: string | null = null;
  if (x.from) connection = addConnection(doc, x.from, piece, x.connection || DEFAULT_CONNECTION[x.kind] || 'calls');
  else if (x.to) connection = addConnection(doc, piece, x.to, x.connection || 'calls');
  const joined = x.decision ? doc.decisions.find((d) => d.id === x.decision) : undefined;
  if (joined) { joined.subject.pieces.push(piece); return { piece, connection, decision: joined.id }; }
  const decision = uniqueId(doc, `bring-${piece}`);
  doc.decisions.push({ id: decision, subject: { pieces: [piece] }, question: (x.question || '').trim() || `Bring ${label}?`, reason: '', outcome: 'pending' });
  return { piece, connection, decision };
}

/** Adds a proposed connection between two pieces of the document. Returns its id, or null when it cannot be added. */
export function addConnection(doc: ArchitectureDocument, from: string, to: string, kind: ConnectionKind): string | null {
  if (from === to || !doc.pieces.some((p) => p.id === from) || !doc.pieces.some((p) => p.id === to)) return null;
  const same = doc.connections.find((c) => c.from === from && c.to === to && c.kind === kind && c.status !== 'removing');
  if (same) return same.id;
  const id = uniqueId(doc, `${from}-${kind}-${to}`);
  doc.connections.push({ id, from, to, kind, status: 'proposed' });
  return id;
}

/** Takes out a connection that was only proposed. */
export function dropConnection(doc: ArchitectureDocument, id: string): void {
  doc.connections = doc.connections.filter((c) => !(c.id === id && c.status === 'proposed'));
}

/* ---------- fixes offered with a requirement a piece does not meet ---------- */

/** A piece that brings what a capability needs, when the catalog has an obvious one. */
const CAPABILITY_TECH: Partial<Record<Capability, string>> = { 'queue.backend': 'redis', persistence: 'postgres' };

export type Fix =
  /** Propose a worker application in `eco` that consumes the piece. */
  | { type: 'add-worker'; piece: string; eco: Eco; label: string }
  /** Connect one of `candidates` (existing or proposed applications) to the piece. */
  | { type: 'connect-app'; piece: string; connection: ConnectionKind; candidates: string[]; label: string }
  /** Propose the piece the requirement names (Redis for a queue that lives in Redis). */
  | { type: 'add-piece'; piece: string; tech: string; kind: PieceKind; label: string };

/** The fixes for what `pieceId` requires and does not have, in the order to offer them. */
export function fixesFor(doc: ArchitectureDocument, pieceId: string): Fix[] {
  const p = doc.pieces.find((x) => x.id === pieceId);
  if (!p || p.status === 'removing') return [];
  // A proposal is looked at as if its decision were adopted: what it would still miss.
  const on = Object.fromEntries((p.status === 'proposed' ? decisionsFor(doc, pieceId)[0]?.subject.pieces || [pieceId] : []).map((id) => [id, true]));
  const ev = evaluate(doc, on), st = ev.pieces[pieceId];
  if (!st?.active) return [];
  const fixes: Fix[] = [];
  for (const { condition: c } of st.unmet) {
    if ('connection' in c) {
      if (c.direction !== 'in') continue;
      const f = c.peer;
      const candidates = doc.pieces.filter((q) => q.id !== pieceId && q.kind === 'app' && ev.pieces[q.id]!.active
        && (!f?.role || q.app?.role === f.role) && (!f?.eco || q.app?.eco === f.eco)).map((q) => q.id).sort();
      const eco = f?.eco || techSpec(p.tech)?.eco || 'ts';
      if (f?.role === 'worker' || !candidates.length) fixes.push({ type: 'add-worker', piece: pieceId, eco, label: 'Add worker' });
      if (candidates.length) fixes.push({ type: 'connect-app', piece: pieceId, connection: c.connection, candidates, label: f?.role === 'worker' ? 'Connect a worker' : 'Connect an app' });
    } else {
      const tech = 'capability' in c ? CAPABILITY_TECH[c.capability] : c.piece.tech;
      const spec = tech ? techSpec(tech) : null;
      if (tech && spec) fixes.push({ type: 'add-piece', piece: pieceId, tech, kind: spec.kind, label: `Add ${spec.label}` });
    }
  }
  return fixes;
}

/** Applies a fix. A piece it adds joins the open decision of the piece being fixed, if it has one. Returns the new piece or connection id. */
export function applyFix(doc: ArchitectureDocument, fix: Fix, choice?: string): string | null {
  const p = doc.pieces.find((x) => x.id === fix.piece);
  const open = p?.status === 'proposed' ? decisionsFor(doc, fix.piece)[0] : undefined;
  const decision = open && open.outcome !== 'reject' ? open.id : undefined;
  if (fix.type === 'connect-app') return choice && fix.candidates.includes(choice) ? addConnection(doc, choice, fix.piece, fix.connection) : null;
  if (fix.type === 'add-worker') {
    const fw = (frameworksFor('worker', fix.eco) as string[])[0];
    return proposePiece(doc, { kind: 'app', tech: fw || 'custom', name: 'worker', app: { role: 'worker', eco: fix.eco }, to: fix.piece, connection: 'consumes', ...(decision ? { decision } : {}) }).piece;
  }
  return proposePiece(doc, { kind: fix.kind, tech: fix.tech, from: fix.piece, connection: 'reads-writes', ...(decision ? { decision } : {}) }).piece;
}

/** A pending decision for a proposed piece that has none. Returns its id. */
export function openDecision(doc: ArchitectureDocument, pieceId: string): string {
  const existing = decisionsFor(doc, pieceId)[0];
  if (existing) return existing.id;
  const p = doc.pieces.find((x) => x.id === pieceId);
  const id = uniqueId(doc, `bring-${pieceId}`);
  doc.decisions.push({ id, subject: { pieces: [pieceId] }, question: `Bring ${p ? pieceLabel(p) : pieceId}?`, reason: '', outcome: 'pending' });
  return id;
}

/** A decision whose pieces are all proposed is a proposal: it can be dropped. */
export function isProposal(doc: ArchitectureDocument, decisionId: string): boolean {
  const d = doc.decisions.find((x) => x.id === decisionId);
  return !!d && d.subject.pieces.length > 0 && d.subject.pieces.every((id) => doc.pieces.find((p) => p.id === id)?.status === 'proposed');
}

/** Removes a proposal: its decision, its pieces and every connection and link to them. */
export function dropProposal(doc: ArchitectureDocument, decisionId: string): void {
  if (!isProposal(doc, decisionId)) return;
  const gone = new Set(doc.decisions.find((x) => x.id === decisionId)!.subject.pieces);
  doc.decisions = doc.decisions.filter((d) => d.id !== decisionId);
  doc.pieces = doc.pieces.filter((p) => !gone.has(p.id));
  doc.connections = doc.connections.filter((c) => !gone.has(c.from) && !gone.has(c.to));
  for (const r of doc.requirements) if (r.pieces) { r.pieces = r.pieces.filter((id) => !gone.has(id)); if (!r.pieces.length) delete r.pieces; }
  for (const f of doc.flows) f.steps = f.steps.filter((s) => !gone.has(s.piece));
}

/** Marks an existing piece for removal (or updates the reason), with its `remove-<id>` decision; returns the decision id. */
export function markRemoval(doc: ArchitectureDocument, pieceId: string, reason = ''): string | null {
  const p = doc.pieces.find((x) => x.id === pieceId);
  if (!p || p.status === 'proposed') return null;
  p.status = 'removing';
  const id = `remove-${pieceId}`;
  const d = doc.decisions.find((x) => x.id === id);
  if (d) { d.reason = reason || d.reason; d.outcome = 'adopt'; }
  else doc.decisions.push({ id, subject: { pieces: [pieceId] }, question: `Remove ${pieceLabel(p)}?`, reason, outcome: 'adopt' });
  return id;
}

/** Keeps a piece marked for removal: back to existing, without its removal decision. */
export function cancelRemoval(doc: ArchitectureDocument, pieceId: string): void {
  const p = doc.pieces.find((x) => x.id === pieceId);
  if (!p || p.status !== 'removing') return;
  p.status = 'existing';
  doc.decisions = doc.decisions.filter((d) => d.id !== `remove-${pieceId}`);
}
