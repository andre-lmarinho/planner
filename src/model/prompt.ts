/* =========================================================================
   model/prompt — ONE deterministic prompt from an architecture document
   Existing pieces are context; the work is the changes: adopted pieces, pieces
   being removed and new connections. Splitting the changes into PRs by dependency
   comes with stage 5; here each change is one PR, in dependency order.
   ========================================================================= */
import type { ArchitectureDocument, Connection, Piece } from './types.ts';
import type { Analysis } from './engine.ts';
import { claimedCapabilities, decisionsFor, pieceLabel, removalDecision, requirementNeeds } from './engine.ts';
import { techSpec } from './catalog.ts';
import { serialize } from './serialize.ts';
// @ts-ignore legacy JS module without types
import { fnv } from '../generator/prompt.js';

export interface PromptBlock { text: string; refs: string[] }

const KIND_LABEL: Record<Piece['kind'], string> = {
  app: 'Application', platform: 'Platform', database: 'Database', 'analytics-db': 'Analytics database', cache: 'Cache', queue: 'Queue / jobs',
  realtime: 'Real time', auth: 'Identity', storage: 'Storage', search: 'Search', email: 'Email', payments: 'Payments', external: 'External service',
  observability: 'Observability', ci: 'CI', hosting: 'Hosting', tooling: 'Tooling',
};
const C = (s: string) => '`' + s + '`';
const priorityTag = { must: 'MUST', should: 'SHOULD', could: 'COULD' } as const;

export const documentFingerprint = (doc: ArchitectureDocument): string => fnv(serialize(doc));

function techText(p: Piece): string {
  if (p.tech === 'custom') return `${p.custom?.name || 'custom'} (user-specified, not in the catalog)`;
  const spec = techSpec(p.tech);
  return spec ? spec.label : p.tech;
}
function connText(doc: ArchitectureDocument, c: Connection): string {
  const name = (id: string) => { const p = doc.pieces.find((x) => x.id === id); return p ? pieceLabel(p) : id; };
  const bits = [c.via && `via ${c.via}`, c.side && `${c.side} side`].filter(Boolean).join(', ');
  return `${name(c.from)} ${C(c.kind)} ${name(c.to)}${bits ? ` (${bits})` : ''}${c.label ? `: ${c.label}` : ''}`;
}

type Change = { id: string; title: string; refs: string[]; lines: string[] };

const byIdOrder = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

export function generateDocumentPrompt(input: ArchitectureDocument, analysis: Analysis): PromptBlock[] {
  // Work on lists sorted by id: the order of the file never changes the prompt.
  const doc: ArchitectureDocument = { ...input, pieces: byIdOrder(input.pieces), connections: byIdOrder(input.connections), requirements: byIdOrder(input.requirements), decisions: byIdOrder(input.decisions), flows: byIdOrder(input.flows) };
  const ev = analysis.evaluation;
  const out: PromptBlock[] = [];
  const push = (text: string, refs: string[] = []) => out.push({ text, refs });
  const byId = new Map(doc.pieces.map((p) => [p.id, p]));
  const active = doc.pieces.filter((p) => ev.pieces[p.id]!.active);
  const existingMode = doc.project.mode === 'existing';
  const label = (id: string) => { const p = byId.get(id); return p ? pieceLabel(p) : id; };

  /* changes */
  const isNew = (p: Piece) => ev.pieces[p.id]!.active && (p.status === 'proposed' || !existingMode);
  const added = doc.pieces.filter(isNew);
  const addedIds = new Set(added.map((p) => p.id));
  const order: Piece[] = [];
  const placed = new Set<string>();
  const visit = (p: Piece, path = new Set<string>()) => {
    if (placed.has(p.id) || path.has(p.id)) return;
    path.add(p.id);
    for (const s of [...ev.pieces[p.id]!.supportedBy, ...(p.partOf ? [p.partOf] : [])]) { const q = byId.get(s); if (q && addedIds.has(s)) visit(q, path); }
    placed.add(p.id); order.push(p);
  };
  for (const p of [...added].sort((a, b) => a.id.localeCompare(b.id))) visit(p);

  const changes: Change[] = [];
  for (const p of order) {
    const conns = doc.connections.filter((c) => ev.connections.includes(c.id) && (c.from === p.id || c.to === p.id));
    const serves = doc.requirements.filter((r) => ev.requirements[r.id]!.by.includes(p.id));
    const d = decisionsFor(doc, p.id)[0];
    const spec = p.tech === 'custom' ? null : techSpec(p.tech);
    const docs = p.custom?.docs || spec?.docs;
    changes.push({
      id: p.id, title: `${existingMode ? 'Add' : 'Set up'} ${pieceLabel(p)}`, refs: [p.id, ...conns.flatMap((c) => [c.from, c.to])],
      lines: [
        `- **What:** ${KIND_LABEL[p.kind]}, ${techText(p)}${p.app ? `, ${p.app.role} app in ${p.app.eco}${p.app.path ? ` at ${C(p.app.path)}` : ''}` : ''}${p.partOf ? `, part of ${label(p.partOf)}` : ''}.`,
        ...(d && d.outcome === 'adopt' ? [`- **Why:** ${d.reason}`] : []),
        ...(claimedCapabilities(p).length ? [`- **Provides:** ${claimedCapabilities(p).map(C).join(', ')}.`] : []),
        ...(conns.length ? ['- **Connections to create:**', ...conns.map((c) => `  - ${connText(doc, c)}`)] : []),
        ...(p.settings && Object.keys(p.settings).length ? [`- **Settings:** ${Object.entries(p.settings).sort().map(([k, v]) => `${k} = ${v}`).join('; ')}.`] : []),
        ...(serves.length ? [`- **Serves:** ${serves.map((r) => `“${r.text}”`).join('; ')}.`] : []),
        ...(docs ? [`- **Reference:** ${docs}`] : []),
      ],
    });
  }
  const loose = doc.connections.filter((c) => c.status === 'proposed' && ev.connections.includes(c.id) && !addedIds.has(c.from) && !addedIds.has(c.to)).sort((a, b) => a.id.localeCompare(b.id));
  for (const c of loose) changes.push({ id: c.id, title: `Connect ${label(c.from)} to ${label(c.to)}`, refs: [c.from, c.to], lines: [`- ${connText(doc, c)}.`] });
  const removing = existingMode ? doc.pieces.filter((p) => p.status === 'removing').sort((a, b) => a.id.localeCompare(b.id)) : [];
  // A connection removed between pieces that stay; those of a piece that leaves go in that piece's PR.
  const leaving = new Set(removing.map((p) => p.id));
  const cut = existingMode ? doc.connections.filter((c) => c.status === 'removing' && !leaving.has(c.from) && !leaving.has(c.to)).sort((a, b) => a.id.localeCompare(b.id)) : [];
  for (const c of cut) changes.push({ id: c.id, title: `Disconnect ${label(c.from)} from ${label(c.to)}`, refs: [c.from, c.to], lines: [`- Remove this use, and the code and configuration only it needs: ${connText(doc, c)}.`, `- ${label(c.from)} and ${label(c.to)} stay.`] });
  for (const p of removing) {
    const conns = doc.connections.filter((c) => c.from === p.id || c.to === p.id);
    const reasonOf = removalDecision(doc, p.id);
    changes.push({
      id: p.id, title: `Remove ${pieceLabel(p)}`, refs: [p.id, ...conns.flatMap((c) => [c.from, c.to])],
      lines: [
        ...(reasonOf ? [`- **Why:** ${reasonOf.reason}`] : []),
        ...(conns.length ? ['- **First remove these uses, then the dependency and its configuration:**', ...conns.map((c) => `  - ${connText(doc, c)}`)] : ['- Remove the dependency and its configuration.']),
        '- Remove its environment variables from `.env.example` and the deployment settings.',
      ],
    });
  }

  /* header */
  push(`# ${existingMode ? 'Architecture change' : 'Implementation'} — ${doc.project.name}`);
  push(`> This is the single implementation prompt produced by Bootstrap Planner (catalog v${doc.catalogVersion}, architecture ${documentFingerprint(doc)}). Every PR described below is part of this one prompt.`);
  push('## Objective');
  push(existingMode
    ? (changes.length
      ? `Change the existing **${doc.project.name}** system as described under **Changes**, and nothing else. Existing pieces are context: do not replace, upgrade or reconfigure them unless a change says so.`
      : `No change is planned for **${doc.project.name}**: the architecture document has no adopted piece, removal or new connection. Do not modify the system. Use the context below to keep future work consistent with it.`)
    : `Build **${doc.project.name}** with the pieces and connections below. Deliver infrastructure and wiring only: no product features, sample domains or placeholder business logic.`);
  if (doc.project.description) push(`${doc.project.description}`);

  /* context */
  push('## 1. System context');
  push([
    '| Piece | Kind | Technology | Status |', '|---|---|---|---|',
    ...active.map((p) => `| ${C(p.id)} | ${KIND_LABEL[p.kind]} | ${techText(p)}${p.app ? ` · ${p.app.role} · ${p.app.eco}` : ''} | ${p.status === 'proposed' || !existingMode ? 'to build' : 'existing'} |`),
  ].join('\n'), active.map((p) => p.id));
  const conns = doc.connections.filter((c) => ev.connections.includes(c.id)).sort((a, b) => a.id.localeCompare(b.id));
  if (conns.length) push(['### Connections', ...conns.map((c) => `- ${connText(doc, c)}`)].join('\n'), conns.flatMap((c) => [c.from, c.to]));
  const strategies = Object.entries(doc.strategies);
  if (strategies.length) push(['### Cross-cutting strategies', ...strategies.sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `- **${k}:** ${typeof v === 'string' ? v : Object.entries(v as Record<string, string>).map(([a, b]) => `${a} = ${b}`).join('; ')}`)].join('\n'));

  /* requirements */
  push('## 2. Requirements and acceptance criteria');
  for (const r of [...doc.requirements].sort((a, b) => ['must', 'should', 'could'].indexOf(a.priority) - ['must', 'should', 'could'].indexOf(b.priority) || a.id.localeCompare(b.id))) {
    const st = ev.requirements[r.id]!;
    const by = st.by.map(label).join(', ');
    push(`- **[${priorityTag[r.priority]}] ${r.text}**${r.acceptance ? ` — ${r.acceptance}` : ''}${st.met ? (by ? ` *(met by ${by})*` : '') : ` *(not met${st.missingPieces.length ? `: depends on ${st.missingPieces.map(C).join(', ')}, which is not in this architecture` : requirementNeeds(r).length ? `: needs ${st.missing.map(C).join(', ') || 'linked pieces'}` : ''}; out of scope for this prompt)*`}`, [...st.by]);
  }
  if (!doc.requirements.length) push('No requirements are declared.');

  /* decisions */
  const costOf = (d: { cost?: string }) => d.cost?.trim() ? ` Estimated cost (team): ${d.cost.trim()}` : '';
  const decided = (o: string) => doc.decisions.filter((d) => d.outcome === o).sort((a, b) => a.id.localeCompare(b.id));
  const adopted = decided('adopt'), deferred = decided('defer'), rejected = decided('reject');
  push('## 3. Decisions');
  if (!doc.decisions.length) push('No decisions are recorded.');
  if (adopted.length) push(['### Adopted', ...adopted.map((d) => `- **${d.question}** ${d.subject.pieces.map(label).join(', ')}. ${d.reason}${d.alternatives?.length ? ` Alternatives considered: ${d.alternatives.join(', ')}.` : ''}${costOf(d)}`)].join('\n'), adopted.flatMap((d) => d.subject.pieces));
  if (deferred.length) push(['### Deferred — do not implement', ...deferred.map((d) => `- **${d.question}** ${d.subject.pieces.map(label).join(', ')}. ${d.reason} **Reopen when:** ${d.condition}${costOf(d)}`)].join('\n'), deferred.flatMap((d) => d.subject.pieces));
  if (rejected.length) push(['### Rejected — do not introduce', ...rejected.map((d) => `- **${d.question}** ${d.subject.pieces.map(label).join(', ')}. ${d.reason}`)].join('\n'), rejected.flatMap((d) => d.subject.pieces));

  /* changes */
  push('## 4. Changes');
  if (!changes.length) push('None.');
  changes.forEach((ch, i) => push([`### PR ${i + 1}: ${ch.title}`, ...ch.lines].join('\n'), [...new Set(ch.refs)]));

  /* flows */
  const flows = [...doc.flows].sort((a, b) => a.id.localeCompare(b.id));
  if (flows.length) {
    push('## 5. Flows to preserve');
    for (const f of flows) {
      push([`### ${f.title}`, ...f.steps.map((s, i) => `${i + 1}. **${label(s.piece)}**${s.side ? ` (${s.side})` : ''}${s.via ? ` via ${s.via}` : ''}${s.checks?.length ? ': ' + s.checks.join('; ') + '.' : ''}`)].join('\n'), f.steps.map((s) => s.piece));
    }
  }

  /* rules + done */
  push(`## ${flows.length ? 6 : 5}. Rules for the agent`);
  push([
    '- Implement only the changes above. Do not add pieces that are not in this document, and never reintroduce a deferred or rejected one.',
    '- Never invent credentials. New configuration goes into `.env.example` with variable names only.',
    '- One PR per change, in the order given; each PR leaves the system working and its checks green.',
    ...(existingMode ? ['- When a change lands, update `architecture.json`: the piece becomes `existing`, or disappears if it was removed.'] : []),
  ].join('\n'));
  push('## Definition of done');
  const must = doc.requirements.filter((r) => r.priority === 'must' && ev.requirements[r.id]!.met).sort((a, b) => a.id.localeCompare(b.id));
  push([
    ...changes.map((ch, i) => `- [ ] PR ${i + 1} (${ch.title}) is merged with its checks green.`),
    ...(changes.length ? [] : ['- [ ] Nothing to deliver: no change is planned.']),
    ...must.map((r) => `- [ ] ${existingMode ? 'Still holds: ' : ''}${r.acceptance || r.text}`),
  ].join('\n'), must.flatMap((r) => ev.requirements[r.id]!.by));
  return out;
}

export const promptText = (blocks: PromptBlock[]) => blocks.map((b) => b.text).join('\n\n') + '\n';
