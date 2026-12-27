import type { Capability } from '../catalog/vocabulary.ts';
import { APP_ROLE_PROVIDES } from '../catalog/capabilities.ts';
import { requirementById } from '../catalog/requirements.ts';
import { pieceTech } from '../catalog/tech.ts';
import { sortedById } from '../shared/data.ts';
import type { ArchitectureDocument, Decision, Piece, Requirement } from './types.ts';

/* What an architecture document says about its own pieces, requirements and decisions. */

export const pieceById = (doc: ArchitectureDocument, id: string): Piece | undefined =>
  doc.pieces.find((p) => p.id === id);

/** The decision that says whether a piece comes: the first one about it. Any other is history. */
export const decisionOn = (doc: ArchitectureDocument, pieceId: string): Decision | undefined =>
  doc.decisions.find((d) => d.subject.pieces.includes(pieceId));

export const removalDecisionId = (pieceId: string): string => `remove-${pieceId}`;
/** Why a piece leaves. Only the decision with that id: any other about the piece is the history of why it came. */
export const removalDecision = (doc: ArchitectureDocument, pieceId: string): Decision | undefined =>
  doc.decisions.find((d) => d.id === removalDecisionId(pieceId));
export const isRemoval = (doc: ArchitectureDocument, d: Decision): boolean =>
  doc.pieces.some((p) => p.status === 'removing' && d.id === removalDecisionId(p.id));

/** What a piece claims to provide: its own override, else its app role, else the catalog. */
export function claimedCapabilities(p: Piece): Capability[] {
  if (p.provides) return p.provides;
  if (p.kind === 'app' && p.app) return APP_ROLE_PROVIDES[p.app.role];
  return pieceTech(p.tech)?.provides || [];
}

/** What a requirement needs: its own list, else the catalog's for a catalog requirement. */
export function requirementNeeds(r: Requirement): Capability[] {
  if (r.needs) return r.needs;
  return (r.source === 'catalog' && r.catalogId && requirementById(r.catalogId)?.needs) || [];
}

/** Whether pieces of the document claim everything a requirement needs, even if one of them does not deliver yet. */
export function isAnswered(doc: ArchitectureDocument, r: Requirement): boolean {
  const claimed = new Set(doc.pieces.flatMap(claimedCapabilities));
  return requirementNeeds(r).every((need) => claimed.has(need));
}

export function pieceLabel(p: Piece): string {
  return p.label || p.custom?.name || pieceTech(p.tech)?.label || p.id;
}

/** The name of a piece by its id; the id itself when there is no such piece. */
export function nameOfPiece(doc: ArchitectureDocument, id: string): string {
  const p = pieceById(doc, id);
  return p ? pieceLabel(p) : id;
}

/** A requirement where the ids of pieces go too: in an issue, on the map, in the prompt. The two may share an id ("auth"). */
export const requirementRef = (id: string): string => `req:${id}`;
export const isRequirementRef = (ref: string): boolean => ref.startsWith(requirementRef(''));

/** The name of whatever a ref points to: a piece, a requirement or a decision. */
export function nameOfRef(doc: ArchitectureDocument, ref: string): string {
  if (pieceById(doc, ref)) return nameOfPiece(doc, ref);
  return (
    doc.requirements.find((r) => requirementRef(r.id) === ref)?.text ||
    doc.decisions.find((d) => d.id === ref)?.question.trim() ||
    ref
  );
}

/** What a ref is about on the map: a decision's pieces, the two ends of a connection, or the ref itself. */
export function nodesOfRef(doc: ArchitectureDocument, ref: string): string[] {
  if (pieceById(doc, ref)) return [ref];
  const connection = doc.connections.find((c) => c.id === ref);
  return (
    doc.decisions.find((d) => d.id === ref)?.subject.pieces || (connection ? [connection.from, connection.to] : [ref])
  );
}

/** The same document with every list sorted by id, so the order of a file never changes what is derived from it. */
export function sortedDocument(doc: ArchitectureDocument): ArchitectureDocument {
  return {
    ...doc,
    pieces: sortedById(doc.pieces),
    connections: sortedById(doc.connections),
    requirements: sortedById(doc.requirements),
    decisions: sortedById(doc.decisions),
    flows: sortedById(doc.flows),
  };
}
