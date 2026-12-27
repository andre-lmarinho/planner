import type { Evaluation } from './evaluate.ts';
import { serialize } from './serialize.ts';
import type { ArchitectureDocument, Piece } from './types.ts';

/**
 * The architecture as it will be once every PR of a new project is merged: an `existing` document
 * whose built pieces and connections are `existing`. What was deferred or rejected stays proposed,
 * with its decision, so it is never built by mistake.
 */
function implementedDocument(doc: ArchitectureDocument, ev: Evaluation): ArchitectureDocument {
  const built = (p: Piece) => ev.pieces[p.id]!.active;
  const pieces = doc.pieces
    .filter((p) => p.status !== 'removing')
    .map((p) => (built(p) ? { ...p, status: 'existing' as const } : { ...p }));
  const kept = new Set(pieces.map((p) => p.id));
  const connections = doc.connections
    .filter((c) => c.status !== 'removing' && kept.has(c.from) && kept.has(c.to))
    .map((c) => (ev.connections.includes(c.id) ? { ...c, status: 'existing' as const } : { ...c }));
  return { ...doc, project: { ...doc.project, mode: 'existing' }, pieces, connections };
}

/** What a new project's prompt says about its architecture.json: the first PR saves it, the rules keep it current. */
export const FIRST_PR =
  "Save the file in **Appendix: architecture.json** as `architecture.json` at the repository root, unchanged. In the repository's instructions for agents (`AGENTS.md` at the root; create it if there is none, and point any `CLAUDE.md` or similar file to it), add the rule: every PR that adds, removes or reconnects a piece of the architecture updates `architecture.json` in the same PR.";
export const KEEP_CURRENT =
  'Keep `architecture.json` current: every PR that adds, removes or reconnects a piece updates it in the same PR. It already describes the finished system, so the PRs below change it only if they deviate from it.';

const HEADING = '## Appendix: architecture.json';
const INTRO =
  'PR 1 saves this file at the repository root. It is the architecture as it will be when every PR in this prompt is merged: the pieces built here are `existing`; deferred and rejected pieces stay `proposed`, with their decisions. Architecture Planner opens it to plan later changes.';
/** The appendix of a new project's prompt: the file itself, in a fence long enough for any text it holds. */
export function architectureAppendix(doc: ArchitectureDocument, ev: Evaluation): string[] {
  const text = serialize(implementedDocument(doc, ev)).trimEnd();
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  return [HEADING, INTRO, `${fence}json\n${text}\n${fence}`];
}
