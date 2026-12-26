/* =========================================================================
   model/planner — one entry point for both sources of an architecture
   form: the current form; the legacy pipeline writes the prompt, and the model
         adds its rules (a configuration the model blocks gets no prompt).
   document: an architecture.json; the model writes the prompt.
   ========================================================================= */
import type { ArchitectureDocument, Issue } from './types.ts';
import type { Analysis } from './engine.ts';
import type { PromptBlock } from './prompt.ts';
import { analyze } from './engine.ts';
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

export function planFromConfig(config: unknown): FormPlan {
  const legacy = runPipeline(config);
  const doc = fromLegacyConfig(config);
  const analysis = analyze(doc);
  const blockers = legacy.errs.length ? [] : analysis.issues.filter((i) => i.level === 'block');
  return { source: 'form', doc, analysis, legacy, blocks: legacy.errs.length || blockers.length ? null : legacy.blocks, blockers };
}

export function planFromDocument(doc: ArchitectureDocument): DocumentPlan {
  const analysis = analyze(doc);
  const blockers = analysis.issues.filter((i) => i.level === 'block');
  return { source: 'document', doc, analysis, blocks: blockers.length ? null : generateDocumentPrompt(doc, analysis), blockers };
}
