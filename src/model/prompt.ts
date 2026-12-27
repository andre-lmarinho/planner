import { byPriority, KIND_LABEL } from '../catalog/vocabulary.ts';
import { code as C } from '../shared/text.ts';
import { architectureAppendix, KEEP_CURRENT } from './architecture-file.ts';
import { connectionText, techText, type Change } from './changes.ts';
import { nameOfPiece } from './document.ts';
import type { Evaluation } from './evaluate.ts';
import { documentFingerprint } from './serialize.ts';
import type { ArchitectureDocument } from './types.ts';

/** A piece of the prompt, with the ids of what it talks about. */
interface PromptBlock {
  text: string;
  refs: string[];
}
/** The blocks, for the page, and the same prompt as the text that is copied. */
export interface Prompt {
  blocks: PromptBlock[];
  text: string;
}

/** The prompt of a document whose lists are sorted by id. Existing pieces are context; the work is the changes. */
export function generateDocumentPrompt(doc: ArchitectureDocument, ev: Evaluation, changes: Change[]): PromptBlock[] {
  const out: PromptBlock[] = [];
  const push = (text: string, refs: string[] = []) => out.push({ text, refs });
  const active = doc.pieces.filter((p) => ev.pieces[p.id]!.active);
  const existingMode = doc.project.mode === 'existing';
  const label = (id: string) => nameOfPiece(doc, id);

  push(`# ${existingMode ? 'Architecture change' : 'Implementation'} — ${doc.project.name}`);
  push(
    `> This is the single implementation prompt produced by Architecture Planner (architecture ${documentFingerprint(doc)}). Every PR described below is part of this one prompt.`,
  );
  push('## Objective');
  push(
    existingMode
      ? changes.length
        ? `Change the existing **${doc.project.name}** system as described under **Changes**, and nothing else. Existing pieces are context: do not replace, upgrade or reconfigure them unless a change says so.`
        : `No change is planned for **${doc.project.name}**: the architecture document has no adopted piece, removal or new connection. Do not modify the system. Use the context below to keep future work consistent with it.`
      : `Build **${doc.project.name}** with the pieces and connections below. Deliver infrastructure and wiring only: no product features, sample domains or placeholder business logic.`,
  );
  if (doc.project.description) push(`${doc.project.description}`);

  push('## 1. System context');
  push(
    [
      '| Piece | Kind | Technology | Status |',
      '|---|---|---|---|',
      ...active.map(
        (p) =>
          `| ${C(p.id)} | ${KIND_LABEL[p.kind]} | ${techText(p)}${p.app ? ` · ${p.app.role} · ${p.app.eco}` : ''} | ${p.status === 'proposed' || !existingMode ? 'to build' : 'existing'} |`,
      ),
    ].join('\n'),
    active.map((p) => p.id),
  );
  const connections = doc.connections.filter((c) => ev.connections.includes(c.id));
  if (connections.length)
    push(
      ['### Connections', ...connections.map((c) => `- ${connectionText(doc, c)}`)].join('\n'),
      connections.flatMap((c) => [c.from, c.to]),
    );
  const strategies = Object.entries(doc.strategies);
  if (strategies.length)
    push(
      [
        '### Cross-cutting strategies',
        ...strategies
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(
            ([k, v]) =>
              `- **${k}:** ${
                typeof v === 'string'
                  ? v
                  : Object.entries(v)
                      .map(([a, b]) => `${a} = ${b}`)
                      .join('; ')
              }`,
          ),
      ].join('\n'),
    );

  push('## 2. Requirements and acceptance criteria');
  for (const r of [...doc.requirements].sort(byPriority)) {
    const st = ev.requirements[r.id]!;
    const by = st.by.map(label).join(', ');
    push(
      `- **[${r.priority.toUpperCase()}] ${r.text}**${r.acceptance ? ` — ${r.acceptance}` : ''}${st.met ? (by ? ` *(met by ${by})*` : '') : ` *(not met${st.missingPieces.length ? `: depends on ${st.missingPieces.map(C).join(', ')}, which is not in this architecture` : st.missing.length ? `: needs ${st.missing.map(C).join(', ')}` : ''}; out of scope for this prompt)*`}`,
      [...st.by],
    );
  }
  if (!doc.requirements.length) push('No requirements are declared.');

  const costOf = (d: { cost?: string }) => (d.cost?.trim() ? ` Estimated cost (team): ${d.cost.trim()}` : '');
  const decided = (o: string) => doc.decisions.filter((d) => d.outcome === o);
  const adopted = decided('adopt'),
    deferred = decided('defer'),
    rejected = decided('reject');
  push('## 3. Decisions');
  if (!doc.decisions.length) push('No decisions are recorded.');
  if (adopted.length)
    push(
      [
        '### Adopted',
        ...adopted.map(
          (d) =>
            `- **${d.question}** ${d.subject.pieces.map(label).join(', ')}. ${d.reason}${d.alternatives?.length ? ` Alternatives considered: ${d.alternatives.join(', ')}.` : ''}${costOf(d)}`,
        ),
      ].join('\n'),
      adopted.flatMap((d) => d.subject.pieces),
    );
  if (deferred.length)
    push(
      [
        '### Deferred — do not implement',
        ...deferred.map(
          (d) =>
            `- **${d.question}** ${d.subject.pieces.map(label).join(', ')}. ${d.reason} **Reopen when:** ${d.condition}${costOf(d)}`,
        ),
      ].join('\n'),
      deferred.flatMap((d) => d.subject.pieces),
    );
  if (rejected.length)
    push(
      [
        '### Rejected — do not introduce',
        ...rejected.map((d) => `- **${d.question}** ${d.subject.pieces.map(label).join(', ')}. ${d.reason}`),
      ].join('\n'),
      rejected.flatMap((d) => d.subject.pieces),
    );

  push('## 4. Changes');
  if (!changes.length) push('None.');
  changes.forEach((ch, i) => push([`### PR ${i + 1}: ${ch.title}`, ...ch.lines].join('\n'), ch.refs));

  const flows = doc.flows;
  if (flows.length) {
    push('## 5. Flows to preserve');
    for (const f of flows) {
      push(
        [
          `### ${f.title}`,
          ...f.steps.map(
            (s, i) =>
              `${i + 1}. **${label(s.piece)}**${s.side ? ` (${s.side})` : ''}${s.via ? ` via ${s.via}` : ''}${s.checks?.length ? ': ' + s.checks.join('; ') + '.' : ''}`,
          ),
        ].join('\n'),
        f.steps.map((s) => s.piece),
      );
    }
  }

  push(`## ${flows.length ? 6 : 5}. Rules for the agent`);
  push(
    [
      '- Implement only the changes above. Do not add pieces that are not in this document, and never reintroduce a deferred or rejected one.',
      '- Never invent credentials. New configuration goes into `.env.example` with variable names only.',
      '- One PR per change, in the order given; each PR leaves the system working and its checks green.',
      ...(existingMode
        ? [
            '- When a change lands, update `architecture.json`: the piece becomes `existing`, or disappears if it was removed.',
          ]
        : [`- ${KEEP_CURRENT}`]),
    ].join('\n'),
  );
  push('## Definition of done');
  const must = doc.requirements.filter((r) => r.priority === 'must' && ev.requirements[r.id]!.met);
  push(
    [
      ...changes.map((ch, i) => `- [ ] PR ${i + 1} (${ch.title}) is merged with its checks green.`),
      ...(changes.length ? [] : ['- [ ] Nothing to deliver: no change is planned.']),
      ...must.map((r) => `- [ ] ${existingMode ? 'Still holds: ' : ''}${r.acceptance || r.text}`),
    ].join('\n'),
    must.flatMap((r) => ev.requirements[r.id]!.by),
  );
  if (!existingMode) for (const text of architectureAppendix(doc, ev)) push(text);
  return out;
}
