import type { Capability, Condition, Eco } from '../catalog/vocabulary.ts';
import { CAPABILITY_REQUIRES } from '../catalog/capabilities.ts';
import { pieceTech } from '../catalog/tech.ts';
import { claimedCapabilities, decisionOn, pieceById, requirementNeeds } from './document.ts';
import type { ArchitectureDocument, Piece } from './types.ts';

/** Overrides force pieces in (true) or out (false) of the target state, as a decision would. */
type Overrides = Record<string, boolean>;

function isActive(doc: ArchitectureDocument, p: Piece, overrides: Overrides): boolean {
  if (p.id in overrides) return !!overrides[p.id];
  if (p.status === 'existing') return true;
  if (p.status === 'removing') return false;
  return decisionOn(doc, p.id)?.outcome === 'adopt';
}

interface PieceState {
  active: boolean;
  /** The piece's own requirements (catalog, platform) are met. */
  ok: boolean;
  /** Claimed capabilities that count: the piece is ok and the capability's own requirements are met. */
  capabilities: Capability[];
  unmet: Condition[];
  /** Pieces that satisfy this piece's requirements. */
  supportedBy: string[];
}

/** `linked`: it names what meets it, a capability or a piece. */
interface RequirementState {
  linked: boolean;
  met: boolean;
  by: string[];
  missing: Capability[];
  missingPieces: string[];
}

export interface Evaluation {
  pieces: Record<string, PieceState>;
  requirements: Record<string, RequirementState>;
  connections: string[];
  /** pieceId → pieces that depend on it. */
  requiredBy: Record<string, string[]>;
}

/** Which pieces are in the target state, what each one really provides, and which requirements are met. */
export function evaluate(doc: ArchitectureDocument, overrides: Overrides = {}): Evaluation {
  const byId = new Map(doc.pieces.map((p) => [p.id, p]));
  const active = new Set(doc.pieces.filter((p) => isActive(doc, p, overrides)).map((p) => p.id));
  const conns = doc.connections.filter(
    (c) => c.status !== 'removing' && active.has(c.from) && active.has(c.to) && c.from !== c.to,
  );
  const ok = new Set<string>();
  const caps = new Map<string, Set<Capability>>([...active].map((id) => [id, new Set<Capability>()]));

  const pieceConditions = (p: Piece): Condition[] => pieceTech(p.tech)?.requires || [];

  /** The pieces that satisfy a condition for piece `self`; empty when it is not met. */
  function supporters(cond: Condition, self: Piece): string[] {
    // A piece may satisfy its own capability needs (Supabase Auth sends its own magic links).
    if ('capability' in cond) return [...active].filter((id) => caps.get(id)!.has(cond.capability));
    if ('tech' in cond)
      return [...active].filter((id) => id !== self.id && ok.has(id) && byId.get(id)!.tech === cond.tech);
    const out = new Set<string>();
    for (const c of conns) {
      if (c.kind !== cond.connection || c.to !== self.id) continue;
      const peer = byId.get(c.from)!,
        f = cond.peer;
      if (f?.kind && peer.kind !== f.kind) continue;
      if (f?.role && peer.app?.role !== f.role) continue;
      if (f?.eco && peer.app?.eco !== f.eco) continue;
      out.add(c.from);
    }
    return [...out];
  }
  const platformOk = (p: Piece) => !p.partOf || active.has(p.partOf);

  // Least fixpoint: a piece counts only once what it needs counts. Mutual requirements never count.
  for (let changed = true; changed;) {
    changed = false;
    for (const id of active) {
      const p = byId.get(id)!;
      if (!ok.has(id) && platformOk(p) && pieceConditions(p).every((c) => supporters(c, p).length)) {
        ok.add(id);
        changed = true;
      }
      if (!ok.has(id)) continue;
      for (const cap of claimedCapabilities(p)) {
        if (caps.get(id)!.has(cap)) continue;
        if ((CAPABILITY_REQUIRES[cap] || []).every((c) => supporters(c, p).length)) {
          caps.get(id)!.add(cap);
          changed = true;
        }
      }
    }
  }

  const pieces: Record<string, PieceState> = {};
  const requiredBy: Record<string, string[]> = {};
  for (const p of doc.pieces) {
    if (!active.has(p.id)) {
      pieces[p.id] = { active: false, ok: false, capabilities: [], unmet: [], supportedBy: [] };
      continue;
    }
    const unmet: Condition[] = [];
    const sup = new Set<string>();
    if (p.partOf && active.has(p.partOf)) sup.add(p.partOf);
    for (const c of pieceConditions(p)) {
      const s = supporters(c, p);
      if (!s.length) unmet.push(c);
      s.forEach((x) => sup.add(x));
    }
    if (ok.has(p.id)) {
      for (const cap of claimedCapabilities(p)) {
        for (const c of CAPABILITY_REQUIRES[cap] || []) {
          const s = supporters(c, p);
          if (!s.length) unmet.push(c);
          s.forEach((x) => sup.add(x));
        }
      }
    }
    const capabilities = claimedCapabilities(p).filter((cap) => caps.get(p.id)!.has(cap));
    sup.delete(p.id);
    pieces[p.id] = { active: true, ok: ok.has(p.id), capabilities, unmet, supportedBy: [...sup].sort() };
    for (const s of sup) (requiredBy[s] ||= []).push(p.id);
  }

  const requirements: Record<string, RequirementState> = {};
  for (const r of doc.requirements) {
    const by = new Set<string>();
    const missing: Capability[] = [];
    const needs = requirementNeeds(r);
    for (const need of needs) {
      const providers = doc.pieces.filter((p) => pieces[p.id]!.capabilities.includes(need)).map((p) => p.id);
      if (!providers.length) missing.push(need);
      providers.forEach((x) => by.add(x));
    }
    const missingPieces = (r.pieces || []).filter((id) => !pieces[id]?.ok);
    (r.pieces || []).filter((id) => pieces[id]?.ok).forEach((x) => by.add(x));
    const linked = !!(needs.length || r.pieces?.length);
    requirements[r.id] = {
      linked,
      met: linked && !missing.length && !missingPieces.length,
      by: [...by].sort(),
      missing,
      missingPieces,
    };
  }

  return { pieces, requirements, connections: conns.map((c) => c.id).sort(), requiredBy };
}

interface Comparison {
  with: Evaluation;
  without: Evaluation;
  /** Requirements met with the subject and not without it. */
  requirementsGained: string[];
  /** Pieces whose own requirements break without the subject. */
  piecesBroken: string[];
  /** Pieces the subject needs (transitively): what comes along with it. */
  bringsAlong: string[];
  /** For each capability of the subject, who already provides it without the subject. */
  alreadyProvided: { capability: Capability; by: string[] }[];
  /** Connections that only exist with the subject. */
  connections: string[];
  /** Ecosystems (toolchains to maintain) that only exist with the subject. */
  toolchains: Eco[];
}

/** The same document with and without some pieces. */
export function compare(doc: ArchitectureDocument, subject: string[]): Comparison {
  const on = Object.fromEntries(subject.map((id) => [id, true]));
  const off = Object.fromEntries(subject.map((id) => [id, false]));
  const w = evaluate(doc, on),
    wo = evaluate(doc, off);
  const inSubject = new Set(subject);

  const along = new Set<string>();
  const queue = [...subject];
  while (queue.length) {
    const id = queue.shift()!;
    for (const s of w.pieces[id]?.supportedBy || [])
      if (!inSubject.has(s) && !along.has(s)) {
        along.add(s);
        queue.push(s);
      }
  }
  const ecos = (e: Evaluation) =>
    new Set(doc.pieces.filter((p) => e.pieces[p.id]!.active && p.app).map((p) => p.app!.eco));
  const ecoWith = ecos(w),
    ecoWithout = ecos(wo);
  const caps = [
    ...new Set(
      subject.flatMap((id) => {
        const p = pieceById(doc, id);
        return p ? claimedCapabilities(p) : [];
      }),
    ),
  ].sort();

  return {
    with: w,
    without: wo,
    requirementsGained: doc.requirements
      .filter((r) => w.requirements[r.id]!.met && !wo.requirements[r.id]!.met)
      .map((r) => r.id)
      .sort(),
    piecesBroken: doc.pieces
      .filter((p) => !inSubject.has(p.id) && w.pieces[p.id]!.ok && wo.pieces[p.id]!.active && !wo.pieces[p.id]!.ok)
      .map((p) => p.id)
      .sort(),
    bringsAlong: [...along].sort(),
    alreadyProvided: caps
      .map((capability) => ({
        capability,
        by: doc.pieces
          .filter((p) => wo.pieces[p.id]!.capabilities.includes(capability))
          .map((p) => p.id)
          .sort(),
      }))
      .filter((x) => x.by.length),
    connections: w.connections.filter((id) => !wo.connections.includes(id)),
    toolchains: [...ecoWith].filter((e) => !ecoWithout.has(e)).sort() as Eco[],
  };
}
