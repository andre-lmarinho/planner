import type {
  AppRole,
  Capability,
  Condition,
  ConnectionKind,
  Eco,
  Outcome,
  PieceKind,
  Priority,
  Side,
  Status,
} from '../catalog/vocabulary.ts';

/* The architecture document. Requirements met, issues, the plan and the prompt are derived from it. */

export interface Piece {
  /** Stable, kebab-case: "web", "supabase-realtime". */
  id: string;
  kind: PieceKind;
  /** Catalog id ("nextjs") or "custom". */
  tech: string;
  custom?: { name: string; docs?: string };
  label?: string;
  /**
   * existing: already in the system (in a new project: already decided and part of the build).
   * proposed: being decided; needs a decision. removing: leaves the system.
   */
  status: Status;
  /** Platform piece that contains this one (Supabase → Auth, Realtime…). */
  partOf?: string;
  app?: { role: AppRole; eco: Eco; path?: string };
  /** The piece's own choices: orm, validation, logger… */
  settings?: Record<string, string>;
  /** Replaces what the catalog says the piece provides. */
  provides?: Capability[];
  notes?: string;
}

export interface Connection {
  id: string;
  from: string;
  to: string;
  kind: ConnectionKind;
  /** trpc, http, sql, websocket, rpc… */
  via?: string;
  /** For apps that run on both sides (Next.js). */
  side?: Side;
  status: Status;
  label?: string;
}

export interface Requirement {
  id: string;
  text: string;
  source: 'catalog' | 'free';
  catalogId?: string;
  priority: Priority;
  /** Verifiable criterion; required for `must`. Goes into the prompt's definition of done. */
  acceptance: string;
  needs?: Capability[];
  /** Explicit link to pieces: removing one of them drops the requirement. */
  pieces?: string[];
}

export interface Decision {
  id: string;
  subject: { pieces: string[] };
  question: string;
  /** Required for every outcome but pending. */
  reason: string;
  outcome: Outcome;
  /** Required when outcome = defer: what has to be true to reopen it. */
  condition?: string;
  requirements?: string[];
  alternatives?: string[];
  /** Free text: the tool has no accounts. */
  decidedBy?: string;
  /** Typed by a person (YYYY-MM-DD), never generated. */
  decidedOn?: string;
  /** What the team estimates it costs, in its own words. Goes into the prompt. */
  cost?: string;
}

interface FlowStep {
  piece: string;
  side?: Side;
  via?: string;
  checks?: string[];
}
interface Flow {
  id: string;
  title: string;
  steps: FlowStep[];
}

interface Project {
  id: string;
  name: string;
  description?: string;
  /** new: everything is built. existing: existing pieces are context; only changes are planned. */
  mode: 'new' | 'existing';
  repository?: string;
}

export interface ArchitectureDocument {
  schemaVersion: 1;
  project: Project;
  /** Cross-cutting policies (session, authorization, invalidation…). */
  strategies: Record<string, string | Record<string, string>>;
  pieces: Piece[];
  connections: Connection[];
  requirements: Requirement[];
  decisions: Decision[];
  flows: Flow[];
}

export type IssueLevel = 'block' | 'warn' | 'info';

export type IssueCode =
  | 'doc.duplicate-id'
  | 'doc.unknown-ref'
  | 'connection.self'
  | 'piece.unknown-tech'
  | 'piece.custom-unnamed'
  | 'piece.app-missing'
  | 'piece.platform-inactive'
  | 'piece.requires-unmet'
  | 'piece.unjustified'
  | 'piece.redundant'
  | 'piece.orphan'
  | 'piece.removable'
  | 'decision.missing'
  | 'decision.pending'
  | 'decision.duplicate'
  | 'decision.reason-missing'
  | 'decision.condition-missing'
  | 'decision.already-solved'
  | 'decision.gains-nothing'
  | 'decision.deploy-undecided'
  | 'removal.reason-missing'
  | 'removal.not-adopted'
  | 'requirement.acceptance-missing'
  | 'requirement.unlinked'
  | 'requirement.unmet'
  | 'project.no-requirements';

export interface Issue {
  level: IssueLevel;
  code: IssueCode;
  /** Ids of the pieces, connections, requirements or decisions involved; the first is the subject. */
  refs: string[];
  params?: Record<string, string>;
  /** For piece.requires-unmet: what is missing. */
  condition?: Condition;
}
