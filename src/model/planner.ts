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
import { convertLegacy } from './legacy.ts';
import { generateDocumentPrompt, architectureAppendix, ARCHITECTURE_FILE } from './prompt.ts';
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
  /** Existing repository: scopes still to build that are no piece of the document (authorization, logging…), so the document cannot plan them. */
  unplanned: { id: string; label: string }[];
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
  const { doc, unitOf } = convertLegacy(config);
  const analysis = analyze(doc);
  // The form's own records: reasons to keep a piece. Added pieces and the deferred hosting have their own lines.
  const decisions = doc.decisions.filter((d) => d.id.startsWith('keep-')).map((d) => ({ label: d.subject.pieces.map((id) => { const p = doc.pieces.find((x) => x.id === id); return p ? pieceLabel(p) : id; }).join(', '), reason: d.reason }));
  // A new project's prompt carries its architecture.json: the first PR saves it, the rules keep it current.
  const architecture = doc.project.mode === 'new' ? architectureAppendix(doc, analysis) : null;
  const legacy = runPipeline(config, { requirements: requirementLines(doc, analysis), decisions, architecture, architectureFile: ARCHITECTURE_FILE });
  // A deployment target nobody decided is a piece without a decision (stage 5): choose it, or defer it.
  const c = config as { deploy?: string; deferrals?: { deploy?: { reason?: string; condition?: string } } };
  const deferral = c.deferrals?.deploy;
  if (c.deploy === 'undecided' && !(deferral?.reason?.trim() && deferral?.condition?.trim())) {
    // The document's "Deployment target" piece says the same thing as the form's own issue: show it once.
    analysis.issues = analysis.issues.filter((i) => i.refs[0] !== 'hosting');
    analysis.issues.unshift({ level: 'block', code: 'decision.deploy-undecided', refs: ['gap:deploy'] });
    analysis.blocked = true;
  }
  const blockers = legacy.errs.length ? [] : analysis.issues.filter((i) => i.level === 'block');
  const mapped = new Set(unitOf.values());
  const present = new Set((config as { present?: string[] }).present || []);
  const unplanned = doc.project.mode === 'existing'
    ? (legacy.units as { id: string; label: string }[]).filter((u) => !present.has(u.id) && !mapped.has(u.id)).map((u) => ({ id: u.id, label: u.label }))
    : [];
  return { source: 'form', doc, analysis, legacy, blocks: legacy.errs.length || blockers.length ? null : legacy.blocks, blockers, unplanned };
}

export function planFromDocument(doc: ArchitectureDocument): DocumentPlan {
  const analysis = analyze(doc);
  const blockers = analysis.issues.filter((i) => i.level === 'block');
  return { source: 'document', doc, analysis, blocks: blockers.length ? null : generateDocumentPrompt(doc, analysis), blockers };
}
