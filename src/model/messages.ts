/* =========================================================================
   model/messages — issue text for the interface
   The engine only emits codes, refs and params; wording lives here.
   ========================================================================= */
import type { ArchitectureDocument, Issue, IssueCode } from './types.ts';
import { pieceLabel } from './engine.ts';

type Ctx = { name: (i: number) => string; p: Record<string, string>; need: string; rest: string };
type Templates = Record<IssueCode, (c: Ctx) => string>;

const PRIORITY = { must: 'must-have', should: 'should-have', could: 'nice-to-have' };

const TEMPLATES: Templates = {
  'doc.duplicate-id': (c) => `Duplicate id “${c.name(0)}” in ${c.p.list}.`,
  'doc.unknown-ref': (c) => `“${c.name(0)}” points to “${c.p.target}”, which does not exist (${c.p.field}).`,
  'connection.self': (c) => `Connection “${c.name(0)}” links a piece to itself.`,
  'piece.unknown-tech': (c) => `${c.name(0)}: technology “${c.p.tech}” is not in the catalog. Use a custom solution.`,
  'piece.custom-unnamed': (c) => `Name the custom solution “${c.name(0)}”.`,
  'piece.app-missing': (c) => `${c.name(0)} is an application but has no role or language.`,
  'piece.platform-inactive': (c) => `${c.name(0)} is part of ${c.name(1)}, which is not in the system.`,
  'piece.requires-unmet': (c) => `${c.name(0)} needs ${c.need}${c.p.reason ? ` (${c.p.reason})` : ''}.`,
  'piece.unjustified': (c) => `${c.name(0)}: no requirement asks for this piece and nothing depends on it. What justifies it?`,
  'piece.redundant': (c) => `${c.name(0)}: ${c.name(1)} already covers what it serves.`,
  'piece.orphan': (c) => `${c.name(0)} has no connections.`,
  'piece.removable': (c) => `${c.name(0)} could leave: no requirement depends on it.`,
  'decision.missing': (c) => `${c.name(0)} is proposed and has no decision yet.`,
  'decision.pending': (c) => `The decision about ${c.name(0)} is pending.`,
  'decision.duplicate': (c) => `${c.name(0)} appears in two decisions.`,
  'decision.reason-missing': (c) => `Decision “${c.name(0)}” has no reason.`,
  'decision.condition-missing': (c) => `Decision “${c.name(0)}” is deferred without a condition to reopen it.`,
  'decision.already-solved': (c) => `${c.name(0)}: ${c.name(1)} already provides what it would bring, and no requirement becomes met with it.`,
  'decision.gains-nothing': (c) => `${c.name(0)}: no requirement becomes met with it. Link a requirement or record why to bring it.`,
  'decision.deploy-undecided': () => 'The deployment target has no decision: choose one, or defer it with a reason and a condition to reopen it.',
  'removal.reason-missing': (c) => `${c.name(0)} is marked for removal without a reason.`,
  'removal.not-adopted': (c) => `${c.name(0)} is marked for removal, but its removal is ${({ reject: 'rejected', defer: 'deferred', pending: 'still pending' } as Record<string, string>)[c.p.outcome!] || c.p.outcome}. Adopt the removal with a reason, or keep the piece.`,
  'requirement.acceptance-missing': (c) => `Must-have requirement “${c.name(0)}” has no verifiable acceptance criterion.`,
  'requirement.unlinked': (c) => `Requirement “${c.name(0)}” is not linked to any piece or capability.`,
  'requirement.unmet': (c) => `Unmet ${PRIORITY[c.p.priority as 'must']} requirement: “${c.name(0)}”.${c.rest ? ` It depends on ${c.rest}, which is not in the system.` : ''}`,
  'project.no-requirements': () => 'No requirements declared: nothing justifies the pieces on the map.',
};

/** What an unmet condition asks for, in words (`cond` from describeCondition). */
export function needText(cond: string | undefined): string {
  if (!cond) return '';
  const [type, a, dir, peer] = cond.split(':');
  if (type === 'capability') return `something that provides “${a}”`;
  if (type === 'piece') return `a ${a} piece`;
  const who = peer && peer !== 'any' ? peer.replace(/\//g, ' ') : 'another piece';
  return dir === 'in' ? `a “${a}” connection from ${who}` : `a “${a}” connection to ${who}`;
}

/** Human name of whatever an issue ref points to. */
export function refName(doc: ArchitectureDocument, id: string): string {
  const p = doc.pieces.find((x) => x.id === id);
  if (p) return pieceLabel(p);
  const r = doc.requirements.find((x) => x.id === id);
  if (r) return r.text;
  const d = doc.decisions.find((x) => x.id === id);
  if (d && d.question.trim()) return d.question.trim();
  return id;
}

export function describeIssue(issue: Issue, doc: ArchitectureDocument): string {
  const refs = issue.refs;
  const name = (i: number) => (i === 1 && (issue.code === 'piece.redundant' || issue.code === 'decision.already-solved') ? refs.slice(1).map((r) => refName(doc, r)).join(', ') : refName(doc, refs[i] || ''));
  const rest = issue.code === 'requirement.unmet' ? refs.slice(1).map((r) => refName(doc, r)).join(', ') : '';
  return TEMPLATES[issue.code]({ name, p: issue.params || {}, need: needText(issue.params?.condition), rest });
}

