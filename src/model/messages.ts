import type { Condition } from '../catalog/vocabulary.ts';
import { nameOfRef } from './document.ts';
import type { ArchitectureDocument, Issue, IssueCode } from './types.ts';

/** `name(i)`: what the issue's i-th ref is called; `others`: every one after the first, by name. */
type Ctx = { name: (i: number) => string; others: string; p: Record<string, string>; condition: Condition | undefined };
type Templates = Record<IssueCode, (c: Ctx) => string>;

const PRIORITY = { must: 'must-have', should: 'should-have', could: 'nice-to-have' };

const TEMPLATES: Templates = {
  'doc.duplicate-id': (c) => `Duplicate id “${c.p.id}” in ${c.p.list}.`,
  'doc.unknown-ref': (c) => `“${c.name(0)}” points to “${c.p.target}”, which does not exist (${c.p.field}).`,
  'connection.self': (c) => `Connection “${c.name(0)}” links a piece to itself.`,
  'piece.unknown-tech': (c) => `${c.name(0)}: technology “${c.p.tech}” is not in the catalog. Use a custom solution.`,
  'piece.custom-unnamed': (c) => `Name the custom solution “${c.name(0)}”.`,
  'piece.app-missing': (c) => `${c.name(0)} is an application but has no role or language.`,
  'piece.platform-inactive': (c) => `${c.name(0)} is part of ${c.name(1)}, which is not in the system.`,
  'piece.requires-unmet': (c) =>
    `${c.name(0)} needs ${needText(c.condition!)}${c.condition!.reason ? ` (${c.condition!.reason})` : ''}.`,
  'piece.unjustified': (c) =>
    `${c.name(0)}: no requirement asks for this piece and nothing depends on it. What justifies it?`,
  'piece.redundant': (c) => `${c.name(0)}: ${c.others} already covers what it serves.`,
  'piece.orphan': (c) => `${c.name(0)} has no connections.`,
  'piece.removable': (c) => `${c.name(0)} could leave: no requirement depends on it.`,
  'decision.missing': (c) => `${c.name(0)} is proposed and has no decision yet.`,
  'decision.pending': (c) => `The decision about ${c.name(0)} is pending.`,
  'decision.duplicate': (c) => `${c.name(0)} appears in two decisions.`,
  'decision.reason-missing': (c) => `Decision “${c.name(0)}” has no reason.`,
  'decision.condition-missing': (c) => `Decision “${c.name(0)}” is deferred without a condition to reopen it.`,
  'decision.already-solved': (c) =>
    `${c.name(0)}: ${c.others} already provides what it would bring, and no requirement becomes met with it.`,
  'decision.gains-nothing': (c) =>
    `${c.name(0)}: no requirement becomes met with it. Link a requirement or record why to bring it.`,
  'decision.deploy-undecided': () =>
    'The deployment target has no decision: choose one, or defer it with a reason and a condition to reopen it.',
  'removal.reason-missing': (c) =>
    `${c.name(0)} is marked for removal without a reason: the decision “${c.p.decision}” has to give it.`,
  'removal.not-adopted': (c) =>
    `${c.name(0)} is marked for removal, but its removal is ${({ reject: 'rejected', defer: 'deferred', pending: 'still pending' } as Record<string, string>)[c.p.outcome!]}. Adopt the removal with a reason, or keep the piece.`,
  'requirement.acceptance-missing': (c) =>
    `Must-have requirement “${c.name(0)}” has no verifiable acceptance criterion.`,
  'requirement.unlinked': (c) => `Requirement “${c.name(0)}” is not linked to any piece or capability.`,
  'requirement.unmet': (c) =>
    `Unmet ${PRIORITY[c.p.priority as 'must']} requirement: “${c.name(0)}”.${c.others ? ` It depends on ${c.others}, which is not in the system.` : ''}`,
  'project.no-requirements': () => 'No requirements declared: nothing justifies the pieces on the map.',
};

/** What an unmet condition asks for, in words. */
export function needText(c: Condition): string {
  if ('capability' in c) return `something that provides “${c.capability}”`;
  if ('tech' in c) return `a ${c.tech} piece`;
  const who = [c.peer?.kind, c.peer?.role, c.peer?.eco].filter(Boolean).join(' ') || 'another piece';
  return `a “${c.connection}” connection from ${who}`;
}

export function describeIssue(issue: Issue, doc: ArchitectureDocument): string {
  const names = issue.refs.map((id) => nameOfRef(doc, id));
  return TEMPLATES[issue.code]({
    name: (i) => names[i] || '',
    others: names.slice(1).join(', '),
    p: issue.params || {},
    condition: issue.condition,
  });
}
