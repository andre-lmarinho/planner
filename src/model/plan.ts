import { planChanges, type Change } from './changes.ts';
import { sortedDocument } from './document.ts';
import { generateDocumentPrompt, type Prompt } from './prompt.ts';
import { analyze, type Analysis } from './rules.ts';
import type { ArchitectureDocument, Issue } from './types.ts';

/** What an architecture document leads to: its issues and, when nothing blocks, one PR per change and the prompt. */
interface DocumentPlan {
  doc: ArchitectureDocument;
  analysis: Analysis;
  blockers: Issue[];
  prs: Change[] | null;
  prompt: Prompt | null;
}

export function planFromDocument(doc: ArchitectureDocument): DocumentPlan {
  const analysis = analyze(doc),
    blockers = analysis.issues.filter((i) => i.level === 'block');
  if (blockers.length) return { doc, analysis, blockers, prs: null, prompt: null };
  const sorted = sortedDocument(doc),
    prs = planChanges(sorted, analysis.evaluation);
  const blocks = generateDocumentPrompt(sorted, analysis.evaluation, prs);
  return { doc, analysis, blockers, prs, prompt: { blocks, text: blocks.map((b) => b.text).join('\n\n') + '\n' } };
}
