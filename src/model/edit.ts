/* =========================================================================
   model/edit — changes to an architecture document made from the interface (stages 4 and 5)
   Propose a piece (with its connection and a pending decision), open a decision for a
   proposed piece, drop a proposal, mark an existing piece for removal or keep it after all.
   Each one mutates the document it receives.
   ========================================================================= */
import type { ArchitectureDocument, ConnectionKind, PieceKind } from './types.ts';
import { decisionsFor, pieceLabel } from './engine.ts';
import { techSpec } from './catalog.ts';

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
  /** Catalog id, or "custom" with `name`. */
  tech: string;
  name?: string;
  /** The piece that uses the new one; omitted, the piece starts unconnected. */
  from?: string;
  connection?: ConnectionKind;
  question?: string;
}

/** Adds a proposed piece, its proposed connection and a pending decision. Returns their ids. */
export function proposePiece(doc: ArchitectureDocument, x: Proposal): { piece: string; connection: string | null; decision: string } {
  const custom = x.tech === 'custom';
  const label = custom ? (x.name || '').trim() : techSpec(x.tech)?.label || x.tech;
  const piece = uniqueId(doc, custom ? label : x.tech);
  doc.pieces.push({ id: piece, kind: x.kind, tech: x.tech, ...(custom ? { custom: { name: label } } : {}), status: 'proposed' });
  let connection: string | null = null;
  if (x.from) {
    const kind = x.connection || DEFAULT_CONNECTION[x.kind] || 'calls';
    connection = uniqueId(doc, `${x.from}-${kind}-${piece}`);
    doc.connections.push({ id: connection, from: x.from, to: piece, kind, status: 'proposed' });
  }
  const decision = uniqueId(doc, `bring-${piece}`);
  doc.decisions.push({ id: decision, subject: { pieces: [piece] }, question: (x.question || '').trim() || `Bring ${label}?`, reason: '', outcome: 'pending' });
  return { piece, connection, decision };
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
