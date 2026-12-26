/* =========================================================================
   model/planner — one entry point for both sources of an architecture
   form: the current form; the legacy pipeline writes the prompt, and the model
         adds its rules (a configuration the model blocks gets no prompt).
   document: an architecture.json; the model writes the prompt.
   ========================================================================= */
import type { ArchitectureDocument, Issue, Priority } from './types.ts';
import type { Analysis } from './engine.ts';
import type { PromptBlock } from './prompt.ts';
import { analyze, pieceLabel, requirementNeeds } from './engine.ts';
import { fromLegacyConfig } from './legacy.ts';
import { generateDocumentPrompt } from './prompt.ts';
// @ts-ignore legacy JS module without types
import { runPipeline } from '../pipeline.js';

export interface FormPlan {
  source: 'form';
  doc: ArchitectureDocument;
  analysis: Analysis;
  /** The legacy pipeline result: units, plan, flows, validation errors. */
  legacy: { errs: { s: string; msg: string; ref?: string; fix?: { s: string; k: string } }[]; blocks: PromptBlock[] | null } & Record<string, any>;
  blocks: PromptBlock[] | null;
  /** Model issues that block a configuration the legacy validation accepts. */
  blockers: Issue[];
}
export interface DocumentPlan { source: 'document'; doc: ArchitectureDocument; analysis: Analysis; blocks: PromptBlock[] | null; blockers: Issue[] }
export type Plan = FormPlan | DocumentPlan;

/** What the form's prompt says about each requirement: priority, criterion and the pieces that meet it. */
export interface RequirementLine { id: string; catalogId?: string; formId?: string; text: string; priority: Priority; acceptance: string; met: boolean; linked: boolean; by: string[]; missingPieces: string[] }

const PRIORITY_ORDER: Record<Priority, number> = { must: 0, should: 1, could: 2 };

export function requirementLines(doc: ArchitectureDocument, analysis: Analysis): RequirementLine[] {
  const label = (id: string) => { const p = doc.pieces.find((x) => x.id === id); return p ? pieceLabel(p) : id; };
  // Catalog requirements keep the order of the catalog, then free ones in the order they were added; must first.
  return doc.requirements.map((r, i) => ({ r, i })).sort((a, b) => PRIORITY_ORDER[a.r.priority] - PRIORITY_ORDER[b.r.priority] || a.i - b.i).map(({ r }) => {
    const st = analysis.evaluation.requirements[r.id]!;
    return {
      id: r.id, ...(r.catalogId ? { catalogId: r.catalogId } : { formId: r.id.replace(/^free-/, '') }), text: r.text, priority: r.priority, acceptance: r.acceptance,
      met: st.met, linked: !!(requirementNeeds(r).length || r.pieces?.length), by: st.by.map(label), missingPieces: st.missingPieces.map(label),
    };
  });
}

export function planFromConfig(config: unknown): FormPlan {
  const doc = fromLegacyConfig(config);
  const analysis = analyze(doc);
  const decisions = doc.decisions.map((d) => ({ label: d.subject.pieces.map((id) => { const p = doc.pieces.find((x) => x.id === id); return p ? pieceLabel(p) : id; }).join(', '), reason: d.reason }));
  const legacy = runPipeline(config, { requirements: requirementLines(doc, analysis), decisions });
  // A deployment target nobody decided is a piece without a decision (stage 5): choose it, or defer it.
  const c = config as { deploy?: string; deferrals?: { deploy?: { reason?: string; condition?: string } } };
  const deferral = c.deferrals?.deploy;
  if (c.deploy === 'undecided' && !(deferral?.reason?.trim() && deferral?.condition?.trim())) analysis.issues.unshift({ level: 'block', code: 'decision.deploy-undecided', refs: ['gap:deploy'] });
  const blockers = legacy.errs.length ? [] : analysis.issues.filter((i) => i.level === 'block');
  return { source: 'form', doc, analysis, legacy, blocks: legacy.errs.length || blockers.length ? null : legacy.blocks, blockers };
}

export function planFromDocument(doc: ArchitectureDocument): DocumentPlan {
  const analysis = analyze(doc);
  const blockers = analysis.issues.filter((i) => i.level === 'block');
  return { source: 'document', doc, analysis, blocks: blockers.length ? null : generateDocumentPrompt(doc, analysis), blockers };
}
