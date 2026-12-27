import type { PieceKind } from '../catalog/vocabulary.ts';
import { pieceTech } from '../catalog/tech.ts';
import {
  claimedCapabilities,
  decisionOn,
  pieceById,
  removalDecision,
  removalDecisionId,
  requirementNeeds,
  requirementRef,
} from './document.ts';
import { compare, evaluate, type Evaluation } from './evaluate.ts';
import type { ArchitectureDocument, Issue, IssueLevel } from './types.ts';

/** Kinds that are infrastructure for the others: never questioned on their own. */
const INFRA_KINDS: readonly PieceKind[] = ['app', 'platform', 'tooling', 'ci', 'hosting'];
/** Kinds that make sense on the map without a connection. */
const UNCONNECTED_KINDS: readonly PieceKind[] = ['platform', 'tooling', 'ci'];

/** What is wrong with the document itself: ids, references and fields that others rely on. */
function structureIssues(doc: ArchitectureDocument): Issue[] {
  const issues: Issue[] = [];
  const block = (code: Issue['code'], refs: string[], params?: Record<string, string>) =>
    issues.push({ level: 'block', code, refs, ...(params ? { params } : {}) });
  const lists = {
    pieces: doc.pieces,
    connections: doc.connections,
    requirements: doc.requirements,
    decisions: doc.decisions,
    flows: doc.flows,
  };
  for (const [list, items] of Object.entries(lists)) {
    const seen = new Set<string>();
    for (const x of items as { id: string }[]) {
      if (seen.has(x.id))
        block('doc.duplicate-id', [list === 'requirements' ? requirementRef(x.id) : x.id], { list, id: x.id });
      seen.add(x.id);
    }
  }
  const pieceIds = new Set(doc.pieces.map((p) => p.id));
  const reqIds = new Set(doc.requirements.map((r) => r.id));
  const ref = (owner: string, target: string, field: string, ids: Set<string> = pieceIds) => {
    if (!ids.has(target)) block('doc.unknown-ref', [owner], { field, target });
  };

  for (const p of doc.pieces) {
    if (p.tech !== 'custom' && !pieceTech(p.tech)) block('piece.unknown-tech', [p.id], { tech: p.tech });
    if (p.tech === 'custom' && !p.custom?.name.trim()) block('piece.custom-unnamed', [p.id]);
    if (p.kind === 'app' && !p.app) block('piece.app-missing', [p.id]);
    if (p.partOf) ref(p.id, p.partOf, 'partOf');
  }
  for (const c of doc.connections) {
    ref(c.id, c.from, 'from');
    ref(c.id, c.to, 'to');
    if (c.from === c.to) block('connection.self', [c.id]);
  }
  for (const r of doc.requirements) {
    if (r.priority === 'must' && !r.acceptance.trim()) block('requirement.acceptance-missing', [requirementRef(r.id)]);
  }
  const decided = new Map<string, string>();
  for (const d of doc.decisions) {
    for (const id of d.subject.pieces) {
      ref(d.id, id, 'subject');
      // Two decisions on a proposal leave its outcome open; an existing piece may keep its history.
      if (decided.has(id) && pieceById(doc, id)?.status === 'proposed')
        block('decision.duplicate', [id, decided.get(id)!, d.id]);
      decided.set(id, d.id);
    }
    for (const id of d.requirements || []) ref(d.id, id, 'requirements', reqIds);
    if (d.outcome !== 'pending' && !d.reason.trim()) block('decision.reason-missing', [d.id]);
    if (d.outcome === 'defer' && !d.condition?.trim()) block('decision.condition-missing', [d.id]);
  }
  for (const f of doc.flows) for (const s of f.steps) ref(f.id, s.piece, 'steps');
  return issues;
}

export interface Analysis {
  evaluation: Evaluation;
  issues: Issue[];
}

const LEVEL_ORDER: Record<IssueLevel, number> = { block: 0, warn: 1, info: 2 };
const PRIORITY_LEVEL = { must: 'block', should: 'warn', could: 'info' } as const;

/** Evaluates a document and questions it: what is missing, contradicts a decision or serves nothing. */
export function analyze(doc: ArchitectureDocument): Analysis {
  const issues = structureIssues(doc);
  const add = (level: IssueLevel, code: Issue['code'], refs: string[], params?: Record<string, string>) =>
    issues.push({ level, code, refs, ...(params ? { params } : {}) });
  const ev = evaluate(doc);
  const connected = (id: string) =>
    ev.connections.some((cid) => {
      const c = doc.connections.find((x) => x.id === cid)!;
      return c.from === id || c.to === id;
    });

  for (const p of doc.pieces) {
    const st = ev.pieces[p.id]!;
    if (p.status === 'proposed') {
      const d = decisionOn(doc, p.id);
      if (!d) add('block', 'decision.missing', [p.id]);
      else if (d.outcome === 'pending') add('block', 'decision.pending', [p.id, d.id]);
      // Before deciding: what the piece would bring, compared with the system as it is.
      if (!d || d.outcome === 'pending') {
        const cmp = compare(doc, [p.id]);
        if (!cmp.requirementsGained.length) {
          const by = [...new Set(cmp.alreadyProvided.flatMap((x) => x.by))];
          if (by.length) add('warn', 'decision.already-solved', [p.id, ...by]);
          else add('warn', 'decision.gains-nothing', [p.id]);
        }
      }
    }
    if (p.status === 'removing') {
      // An adopted removal decision without a reason is already reported as decision.reason-missing.
      const rd = removalDecision(doc, p.id);
      // Only an adopted removal removes: any other outcome contradicts the mark, so it blocks and says which.
      if (!rd || (rd.outcome === 'pending' && !rd.reason.trim()))
        add('block', 'removal.reason-missing', [p.id], { decision: removalDecisionId(p.id) });
      else if (rd.outcome !== 'adopt') add('block', 'removal.not-adopted', [p.id, rd.id], { outcome: rd.outcome });
    }
    if (!st.active) continue;
    if (p.partOf && !ev.pieces[p.partOf]?.active) add('block', 'piece.platform-inactive', [p.id, p.partOf]);
    for (const condition of st.unmet)
      issues.push({ level: 'block', code: 'piece.requires-unmet', refs: [p.id], condition });
    if (!UNCONNECTED_KINDS.includes(p.kind) && !connected(p.id)) add('warn', 'piece.orphan', [p.id]);
    if (INFRA_KINDS.includes(p.kind) || !st.ok) continue;

    const planned = p.status === 'proposed' || doc.project.mode === 'new';
    if (ev.requiredBy[p.id]?.length) continue;
    // Asked for, even if it does not deliver yet (a queue without a consumer): the block above already says why.
    const claimed = claimedCapabilities(p);
    const askedFor = doc.requirements.some(
      (r) => r.pieces?.includes(p.id) || requirementNeeds(r).some((n) => claimed.includes(n)),
    );
    // An adopted decision with a reason is the justification the rule asks for.
    const justified = doc.decisions.some(
      (d) => d.subject.pieces.includes(p.id) && d.outcome === 'adopt' && d.reason.trim(),
    );
    if (planned && !askedFor) {
      if (!justified) add('warn', 'piece.unjustified', [p.id]);
      continue;
    }
    if (
      planned &&
      !doc.requirements.some((r) => ev.requirements[r.id]!.met && ev.requirements[r.id]!.by.includes(p.id))
    )
      continue;
    const cmp = compare(doc, [p.id]);
    const losesNothing = !cmp.requirementsGained.length && !cmp.piecesBroken.length;
    if (planned && losesNothing) {
      add('warn', 'piece.redundant', [p.id, ...new Set(cmp.alreadyProvided.flatMap((x) => x.by))]);
    } else if (!planned && losesNothing) {
      add('info', 'piece.removable', [p.id]);
    }
  }

  for (const r of doc.requirements) {
    const st = ev.requirements[r.id]!;
    if (!st.linked) {
      add('warn', 'requirement.unlinked', [requirementRef(r.id)]);
      continue;
    }
    if (!st.met)
      add(PRIORITY_LEVEL[r.priority], 'requirement.unmet', [requirementRef(r.id), ...st.missingPieces], {
        priority: r.priority,
      });
  }
  if (!doc.requirements.length) add('warn', 'project.no-requirements', [doc.project.id]);

  issues.sort(
    (a, b) =>
      LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] ||
      a.code.localeCompare(b.code) ||
      a.refs.join().localeCompare(b.refs.join()),
  );
  return { evaluation: ev, issues };
}
