import { byPriority, type Priority } from '../catalog/vocabulary.ts';
import { architectureAppendix, FIRST_PR, KEEP_CURRENT } from '../model/architecture-file.ts';
import { isAnswered, nameOfPiece } from '../model/document.ts';
import { analyze, type Analysis } from '../model/rules.ts';
import type { Prompt } from '../model/prompt.ts';
import type { ArchitectureDocument, Issue } from '../model/types.ts';
import { analyze as analyzeAnswers } from './analyze.js';
import { effective, normalize } from './configuration.js';
import { documentFromForm, PIECE_ID, type FormDocument } from './document.ts';
import { buildFlows } from './flows.js';
import { buildPlan } from './order.js';
import { generatePrompt } from './prompt.js';
import { buildUnits } from './units.js';
import { validate } from './validate.js';

type FormError = { s: string; msg: string; ref?: string | null; fix?: { s: string; k: string } };

/** What the form leads to. The form plans the work and writes the prompt; the architecture document adds its rules and says what meets each requirement. */
interface FormPlan {
  /** The configuration the plan is about: the one received, normalized. */
  config: Record<string, any>;
  /** Its effective view: null for a question that does not apply. */
  e: Record<string, any>;
  doc: ArchitectureDocument;
  scopeOf: FormDocument['scopeOf'];
  refOf: FormDocument['refOf'];
  pieceOf: FormDocument['pieceOf'];
  analysis: Analysis;
  units: Record<string, any>[];
  /** Existing repository: the scopes it already has. */
  present: Set<string>;
  order: Record<string, any>;
  an: Record<string, any>;
  flows: Record<string, any>[];
  /** What stops the prompt: the form's own errors, and the document's when the form has none. */
  errs: FormError[];
  blockers: Issue[];
  prs: { title: string }[] | null;
  prompt: Prompt | null;
  /** Existing repository: scopes still to build that are no piece of the document (authorization, logging…), so a document cannot plan them. */
  unplanned: { id: string; label: string }[];
}

/** What the prompt says about each requirement: must first, then the order of the form. */
function requirementLines(
  doc: ArchitectureDocument,
  analysis: Analysis,
): {
  id: string;
  text: string;
  priority: Priority;
  acceptance: string;
  met: boolean;
  linked: boolean;
  by: string[];
  missingPieces: string[];
}[] {
  const name = (id: string) => nameOfPiece(doc, id);
  return [...doc.requirements].sort(byPriority).map((r) => {
    const { met, linked, by, missingPieces } = analysis.evaluation.requirements[r.id]!;
    return {
      id: r.id,
      text: r.text,
      priority: r.priority,
      acceptance: r.acceptance,
      met,
      linked,
      by: by.map(name),
      missingPieces: missingPieces.map(name),
    };
  });
}

export function planFromConfig(input: Record<string, any>): FormPlan {
  const config = normalize(input),
    e = effective(config) as Record<string, any>;
  const { doc, scopeOf, refOf, pieceOf, kept } = documentFromForm(e);
  const analysis = analyze(doc);
  if (e.deploy === 'undecided' && !e.deployDeferral) {
    // The form asks for the deployment target itself; what the document says about that piece is the same question.
    analysis.issues = [
      { level: 'block', code: 'decision.deploy-undecided', refs: [PIECE_ID.deploy] },
      ...analysis.issues.filter((i) => i.refs[0] !== PIECE_ID.deploy),
    ];
  }

  const units: Record<string, any>[] = buildUnits(e);
  const present = new Set<string>((config.present || []).filter((id: string) => units.some((u) => u.id === id)));
  const order: Record<string, any> = buildPlan(units, config.strategy, present);
  const an = analyzeAnswers(e, units, new Set(doc.requirements.filter((r) => isAnswered(doc, r)).map((r) => r.id)));
  const flows = buildFlows(e, units);

  const errs: FormError[] = validate(e);
  if (!order.work.length)
    errs.push({
      s: 'repo',
      msg: 'Nothing to change: every piece is marked as already in the repository. Unmark what is missing, or add what the change needs.',
      fix: { s: 'repo', k: 'present' },
    });
  const blockers = errs.length ? [] : analysis.issues.filter((i) => i.level === 'block');

  const pieceScopes = new Set(scopeOf.values());
  const unplanned =
    config.repoType === 'existing'
      ? units.filter((u) => !present.has(u.id) && !pieceScopes.has(u.id)).map((u) => ({ id: u.id, label: u.label }))
      : [];
  const plan = {
    config,
    e,
    doc,
    scopeOf,
    refOf,
    pieceOf,
    analysis,
    units,
    present,
    order,
    an,
    flows,
    errs,
    blockers,
    unplanned,
  };
  if (errs.length || blockers.length) return { ...plan, prs: null, prompt: null };
  const blocks = generatePrompt(config, {
    e,
    units,
    plan: order,
    an,
    flows,
    requirements: requirementLines(doc, analysis),
    decisions: kept.map((d) => ({
      label: d.subject.pieces.map((id) => nameOfPiece(doc, id)).join(', '),
      reason: d.reason,
    })),
    architecture:
      doc.project.mode === 'new'
        ? { firstPr: FIRST_PR, rule: KEEP_CURRENT, lines: architectureAppendix(doc, analysis.evaluation) }
        : null,
  });
  return {
    ...plan,
    prs: order.prs,
    prompt: { blocks, text: blocks.map((b: { text: string }) => b.text).join('\n') + '\n' },
  };
}
