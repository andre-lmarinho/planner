/* =========================================================================
   model/engine — evaluation of an architecture document
   evaluate(): which pieces are in the target state, what each one really provides,
   which requirements are met. analyze(): the rules of docs/model-proposal.md as issues.
   compare(): the same document with and without some pieces.
   ========================================================================= */
import type {
  ArchitectureDocument, Capability, Condition, Connection, Decision, Eco, Issue, IssueLevel, Piece, Requirement,
} from './types.ts';
import { APP_ROLE_PROVIDES, CAPABILITY_REQUIRES, CATALOG_REQUIREMENTS, INFRA_KINDS, UNCONNECTED_KINDS, isKnownTech, techSpec } from './catalog.ts';

/* ---------- small helpers ---------- */

export function decisionsFor(doc: ArchitectureDocument, pieceId: string): Decision[] {
  return doc.decisions.filter((d) => d.subject.pieces.includes(pieceId));
}

/** Why a piece is being removed: its `remove-<id>` decision, else its only decision. */
export function removalDecision(doc: ArchitectureDocument, pieceId: string): Decision | undefined {
  const ds = decisionsFor(doc, pieceId);
  return ds.find((d) => d.id === `remove-${pieceId}`) || (ds.length === 1 ? ds[0] : undefined);
}

/** What a piece claims to provide: its own override, else its app role, else the catalog. */
export function claimedCapabilities(p: Piece): Capability[] {
  if (p.provides) return p.provides;
  if (p.kind === 'app' && p.app) return APP_ROLE_PROVIDES[p.app.role];
  if (p.tech === 'custom') return [];
  return techSpec(p.tech)?.provides || [];
}

/** What a requirement needs: its own list, else the catalog's for a catalog requirement. */
export function requirementNeeds(r: Requirement): Capability[] {
  if (r.needs) return r.needs;
  return (r.source === 'catalog' && r.catalogId && CATALOG_REQUIREMENTS[r.catalogId]?.needs) || [];
}

export function pieceLabel(p: Piece): string {
  return p.label || p.custom?.name || techSpec(p.tech)?.label || p.id;
}

/** Overrides force pieces in (true) or out (false) of the target state, as a decision would. */
export type Overrides = Record<string, boolean>;

function isActive(doc: ArchitectureDocument, p: Piece, overrides: Overrides): boolean {
  if (p.id in overrides) return !!overrides[p.id];
  if (p.status === 'existing') return true;
  if (p.status === 'removing') return false;
  return decisionsFor(doc, p.id)[0]?.outcome === 'adopt';
}

/* ---------- evaluation ---------- */

export interface UnmetCondition { condition: Condition; capability?: Capability }

export interface PieceState {
  active: boolean;
  /** The piece's own requirements (catalog, platform) are met. */
  ok: boolean;
  /** Claimed capabilities that count: the piece is ok and the capability's own requirements are met. */
  capabilities: Capability[];
  unmet: UnmetCondition[];
  /** Pieces that satisfy this piece's requirements. */
  supportedBy: string[];
}

export interface RequirementState { met: boolean; by: string[]; missing: Capability[]; missingPieces: string[] }

export interface Evaluation {
  pieces: Record<string, PieceState>;
  requirements: Record<string, RequirementState>;
  connections: string[];
  /** pieceId → pieces that depend on it. */
  requiredBy: Record<string, string[]>;
}

export function evaluate(doc: ArchitectureDocument, overrides: Overrides = {}): Evaluation {
  const byId = new Map(doc.pieces.map((p) => [p.id, p]));
  const active = new Set(doc.pieces.filter((p) => isActive(doc, p, overrides)).map((p) => p.id));
  const conns = doc.connections.filter((c) => c.status !== 'removing' && active.has(c.from) && active.has(c.to) && c.from !== c.to);
  const ok = new Set<string>();
  const caps = new Map<string, Set<Capability>>([...active].map((id) => [id, new Set<Capability>()]));

  const pieceConditions = (p: Piece): Condition[] => techSpec(p.tech)?.requires || [];

  /** The pieces that satisfy a condition for piece `self`; empty when it is not met. */
  function supporters(cond: Condition, self: Piece): string[] {
    // A piece may satisfy its own capability needs (Supabase Auth sends its own magic links).
    if ('capability' in cond) return [...active].filter((id) => caps.get(id)!.has(cond.capability));
    if ('piece' in cond) {
      return [...active].filter((id) => {
        const q = byId.get(id)!;
        return id !== self.id && ok.has(id) && (!cond.piece.tech || q.tech === cond.piece.tech) && (!cond.piece.kind || q.kind === cond.piece.kind);
      });
    }
    const out = new Set<string>();
    for (const c of conns) {
      if (c.kind !== cond.connection) continue;
      const peerId = cond.direction === 'in' ? (c.to === self.id ? c.from : null) : (c.from === self.id ? c.to : null);
      if (!peerId) continue;
      const peer = byId.get(peerId)!;
      const f = cond.peer;
      if (f?.kind && peer.kind !== f.kind) continue;
      if (f?.role && peer.app?.role !== f.role) continue;
      if (f?.eco && peer.app?.eco !== f.eco) continue;
      out.add(peerId);
    }
    return [...out];
  }
  const platformOk = (p: Piece) => !p.partOf || active.has(p.partOf);

  // Least fixpoint: a piece counts only once what it needs counts. Mutual requirements never count.
  for (let changed = true; changed;) {
    changed = false;
    for (const id of active) {
      const p = byId.get(id)!;
      if (!ok.has(id) && platformOk(p) && pieceConditions(p).every((c) => supporters(c, p).length)) { ok.add(id); changed = true; }
      if (!ok.has(id)) continue;
      for (const cap of claimedCapabilities(p)) {
        if (caps.get(id)!.has(cap)) continue;
        if ((CAPABILITY_REQUIRES[cap] || []).every((c) => supporters(c, p).length)) { caps.get(id)!.add(cap); changed = true; }
      }
    }
  }

  const pieces: Record<string, PieceState> = {};
  const requiredBy: Record<string, string[]> = {};
  for (const p of doc.pieces) {
    if (!active.has(p.id)) { pieces[p.id] = { active: false, ok: false, capabilities: [], unmet: [], supportedBy: [] }; continue; }
    const unmet: UnmetCondition[] = [];
    const sup = new Set<string>();
    if (p.partOf && active.has(p.partOf)) sup.add(p.partOf);
    for (const c of pieceConditions(p)) { const s = supporters(c, p); if (!s.length) unmet.push({ condition: c }); s.forEach((x) => sup.add(x)); }
    if (ok.has(p.id)) {
      for (const cap of claimedCapabilities(p)) {
        for (const c of CAPABILITY_REQUIRES[cap] || []) { const s = supporters(c, p); if (!s.length) unmet.push({ condition: c, capability: cap }); s.forEach((x) => sup.add(x)); }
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
    requirements[r.id] = { met: linked && !missing.length && !missingPieces.length, by: [...by].sort(), missing, missingPieces };
  }

  return { pieces, requirements, connections: conns.map((c) => c.id).sort(), requiredBy };
}

/* ---------- comparison with and without pieces ---------- */

export interface Comparison {
  subject: string[];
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

export function compare(doc: ArchitectureDocument, subject: string[]): Comparison {
  const on = Object.fromEntries(subject.map((id) => [id, true]));
  const off = Object.fromEntries(subject.map((id) => [id, false]));
  const w = evaluate(doc, on), wo = evaluate(doc, off);
  const inSubject = new Set(subject);

  const along = new Set<string>();
  const queue = [...subject];
  while (queue.length) {
    const id = queue.shift()!;
    for (const s of w.pieces[id]?.supportedBy || []) if (!inSubject.has(s) && !along.has(s)) { along.add(s); queue.push(s); }
  }
  const ecos = (e: Evaluation) => new Set(doc.pieces.filter((p) => e.pieces[p.id]!.active && p.app).map((p) => p.app!.eco));
  const ecoWith = ecos(w), ecoWithout = ecos(wo);
  const caps = [...new Set(subject.flatMap((id) => { const p = doc.pieces.find((x) => x.id === id); return p ? claimedCapabilities(p) : []; }))].sort();

  return {
    subject: [...subject].sort(),
    with: w,
    without: wo,
    requirementsGained: doc.requirements.filter((r) => w.requirements[r.id]!.met && !wo.requirements[r.id]!.met).map((r) => r.id).sort(),
    piecesBroken: doc.pieces.filter((p) => !inSubject.has(p.id) && w.pieces[p.id]!.ok && wo.pieces[p.id]!.active && !wo.pieces[p.id]!.ok).map((p) => p.id).sort(),
    bringsAlong: [...along].sort(),
    alreadyProvided: caps.map((capability) => ({ capability, by: doc.pieces.filter((p) => wo.pieces[p.id]!.capabilities.includes(capability)).map((p) => p.id).sort() })).filter((x) => x.by.length),
    connections: w.connections.filter((id) => !wo.connections.includes(id)),
    toolchains: [...ecoWith].filter((e) => !ecoWithout.has(e)).sort() as Eco[],
  };
}

/* ---------- structure ---------- */

export function validateStructure(doc: ArchitectureDocument): Issue[] {
  const issues: Issue[] = [];
  const block = (code: Issue['code'], refs: string[], params?: Record<string, string>) => issues.push({ level: 'block', code, refs, ...(params ? { params } : {}) });
  const lists = { pieces: doc.pieces, connections: doc.connections, requirements: doc.requirements, decisions: doc.decisions, flows: doc.flows };
  for (const [list, items] of Object.entries(lists)) {
    const seen = new Set<string>();
    for (const x of items as { id: string }[]) { if (seen.has(x.id)) block('doc.duplicate-id', [x.id], { list }); seen.add(x.id); }
  }
  const pieceIds = new Set(doc.pieces.map((p) => p.id));
  const reqIds = new Set(doc.requirements.map((r) => r.id));
  const ref = (owner: string, target: string, field: string, ids: Set<string> = pieceIds) => { if (!ids.has(target)) block('doc.unknown-ref', [owner], { field, target }); };

  for (const p of doc.pieces) {
    if (!isKnownTech(p.tech)) block('piece.unknown-tech', [p.id], { tech: p.tech });
    if (p.tech === 'custom' && !p.custom?.name.trim()) block('piece.custom-unnamed', [p.id]);
    if (p.kind === 'app' && !p.app) block('piece.app-missing', [p.id]);
    if (p.partOf) ref(p.id, p.partOf, 'partOf');
  }
  for (const c of doc.connections) {
    ref(c.id, c.from, 'from'); ref(c.id, c.to, 'to');
    if (c.from === c.to) block('connection.self', [c.id]);
  }
  for (const r of doc.requirements) {
    if (r.priority === 'must' && !r.acceptance.trim()) block('requirement.acceptance-missing', [r.id]);
  }
  const decided = new Map<string, string>();
  for (const d of doc.decisions) {
    for (const id of d.subject.pieces) {
      ref(d.id, id, 'subject');
      // Two decisions on a proposal leave its outcome open; an existing piece may keep its history.
      if (decided.has(id) && doc.pieces.find((p) => p.id === id)?.status === 'proposed') block('decision.duplicate', [id, decided.get(id)!, d.id]);
      decided.set(id, d.id);
    }
    for (const id of d.requirements || []) ref(d.id, id, 'requirements', reqIds);
    if (d.outcome !== 'pending' && !d.reason.trim()) block('decision.reason-missing', [d.id]);
    if (d.outcome === 'defer' && !d.condition?.trim()) block('decision.condition-missing', [d.id]);
  }
  for (const f of doc.flows) for (const s of f.steps) ref(f.id, s.piece, 'steps');
  return issues;
}

/* ---------- rules ---------- */

export interface Analysis {
  evaluation: Evaluation;
  issues: Issue[];
  /** The prompt can only be generated when nothing blocks. */
  blocked: boolean;
}

const LEVEL_ORDER: Record<IssueLevel, number> = { block: 0, warn: 1, info: 2 };
const PRIORITY_LEVEL = { must: 'block', should: 'warn', could: 'info' } as const;

export function describeCondition(c: Condition): string {
  if ('capability' in c) return `capability:${c.capability}`;
  if ('piece' in c) return `piece:${c.piece.tech || c.piece.kind}`;
  const peer = c.peer ? [c.peer.kind, c.peer.role, c.peer.eco].filter(Boolean).join('/') : 'any';
  return `connection:${c.connection}:${c.direction}:${peer}`;
}

export function analyze(doc: ArchitectureDocument): Analysis {
  const issues = validateStructure(doc);
  const add = (level: IssueLevel, code: Issue['code'], refs: string[], params?: Record<string, string>) => issues.push({ level, code, refs, ...(params ? { params } : {}) });
  const ev = evaluate(doc);
  const connected = (id: string) => ev.connections.some((cid) => { const c = doc.connections.find((x) => x.id === cid) as Connection; return c.from === id || c.to === id; });

  for (const p of doc.pieces) {
    const st = ev.pieces[p.id]!;
    if (p.status === 'proposed') {
      const d = decisionsFor(doc, p.id)[0];
      if (!d) add('block', 'decision.missing', [p.id]);
      else if (d.outcome === 'pending') add('block', 'decision.pending', [p.id, d.id]);
      // Before deciding: what the piece would bring, compared with the system as it is.
      if (!d || d.outcome === 'pending') {
        const cmp = compare(doc, [p.id]);
        if (!cmp.requirementsGained.length) {
          const by = [...new Set(cmp.alreadyProvided.flatMap((x) => x.by))];
          if (by.length) add('warn', 'decision.already-solved', [p.id, ...by], { capabilities: cmp.alreadyProvided.map((x) => x.capability).join(',') });
          else add('warn', 'decision.gains-nothing', [p.id]);
        }
      }
    }
    if (p.status === 'removing') {
      // An adopted removal decision without a reason is already reported as decision.reason-missing.
      const rd = removalDecision(doc, p.id);
      // Only an adopted removal removes: any other outcome contradicts the mark, so it blocks and says which.
      if (!rd || (rd.outcome === 'pending' && !rd.reason.trim())) add('block', 'removal.reason-missing', [p.id]);
      else if (rd.outcome !== 'adopt') add('block', 'removal.not-adopted', [p.id, rd.id], { outcome: rd.outcome });
    }
    if (!st.active) continue;
    if (p.partOf && !ev.pieces[p.partOf]?.active) add('block', 'piece.platform-inactive', [p.id, p.partOf]);
    for (const u of st.unmet) {
      add('block', 'piece.requires-unmet', [p.id], {
        condition: describeCondition(u.condition), ...(u.capability ? { capability: u.capability } : {}), ...(u.condition.reason ? { reason: u.condition.reason } : {}),
      });
    }
    if (!UNCONNECTED_KINDS.includes(p.kind) && !connected(p.id)) add('warn', 'piece.orphan', [p.id]);
    if (INFRA_KINDS.includes(p.kind) || !st.ok) continue;

    const planned = p.status === 'proposed' || doc.project.mode === 'new';
    const serves = doc.requirements.filter((r) => ev.requirements[r.id]!.met && ev.requirements[r.id]!.by.includes(p.id)).map((r) => r.id);
    const needed = (ev.requiredBy[p.id] || []).length > 0;
    if (needed) continue;
    // Asked for, even if it does not deliver yet (a queue without a consumer): the block above already says why.
    const claimed = claimedCapabilities(p);
    const askedFor = doc.requirements.some((r) => r.pieces?.includes(p.id) || requirementNeeds(r).some((n) => claimed.includes(n)));
    // An adopted decision with a reason is the justification the rule asks for.
    const justified = decisionsFor(doc, p.id).some((d) => d.outcome === 'adopt' && d.reason.trim());
    if (planned && !askedFor) { if (!justified) add('warn', 'piece.unjustified', [p.id]); continue; }
    if (planned && !serves.length) continue;
    const cmp = compare(doc, [p.id]);
    const losesNothing = !cmp.requirementsGained.length && !cmp.piecesBroken.length;
    if (planned && losesNothing) {
      add('warn', 'piece.redundant', [p.id, ...new Set(cmp.alreadyProvided.flatMap((x) => x.by))], { requirements: serves.join(',') });
    } else if (!planned && losesNothing) {
      add('info', 'piece.removable', [p.id]);
    }
  }

  for (const r of doc.requirements) {
    const st = ev.requirements[r.id]!;
    if (!requirementNeeds(r).length && !r.pieces?.length) { add('warn', 'requirement.unlinked', [r.id]); continue; }
    if (!st.met) add(PRIORITY_LEVEL[r.priority], 'requirement.unmet', [r.id, ...st.missingPieces], { priority: r.priority, missing: st.missing.join(',') });
  }
  if (!doc.requirements.length) add('warn', 'project.no-requirements', [doc.project.id]);

  issues.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || a.code.localeCompare(b.code) || a.refs.join().localeCompare(b.refs.join()));
  return { evaluation: ev, issues, blocked: issues.some((i) => i.level === 'block') };
}
