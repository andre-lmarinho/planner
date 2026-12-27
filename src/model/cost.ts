import { pieceTech, type Technology } from '../catalog/tech.ts';
import { nameOfPiece, pieceById } from './document.ts';
import type { ArchitectureDocument, Piece } from './types.ts';

/* What bringing a piece costs the team to keep, besides money: no prices, hours or complexity scores. What the
   catalog does not know is reported as unknown, never as zero. */

/** What one piece costs to keep: null fields are not in the catalog. */
interface PieceCost {
  piece: string;
  runBy: Technology['runBy'] | null;
  env: string[] | null;
  upkeep: string[] | null;
}

function pieceCost(p: Piece): PieceCost {
  if (p.kind === 'app')
    return {
      piece: p.id,
      runBy: 'self-hosted',
      env: [],
      upkeep: [`a ${p.app?.role || 'new'} application to deploy and monitor`],
    };
  const t = pieceTech(p.tech);
  return { piece: p.id, runBy: t?.runBy ?? null, env: t?.env ?? null, upkeep: t?.upkeep ?? null };
}

interface DecisionCost {
  pieces: PieceCost[];
  /** Variables the decision adds: not already used by a piece that stays. */
  newEnv: string[];
  /** Pieces whose variables, runner or upkeep the catalog does not know. */
  unknown: { env: string[]; runBy: string[]; upkeep: string[] };
}

export function decisionCost(
  doc: ArchitectureDocument,
  pieceIds: string[],
  active: (id: string) => boolean,
): DecisionCost {
  const subject = new Set(pieceIds);
  const pieces = pieceIds
    .map((id) => pieceById(doc, id))
    .filter((p): p is Piece => !!p)
    .map(pieceCost);
  const kept = new Set(
    doc.pieces.filter((p) => !subject.has(p.id) && active(p.id)).flatMap((p) => pieceCost(p).env || []),
  );
  const newEnv = [...new Set(pieces.flatMap((c) => c.env || []))].filter((v) => !kept.has(v)).sort();
  const unknown = (field: 'env' | 'runBy' | 'upkeep') =>
    pieces.filter((c) => !c[field]).map((c) => nameOfPiece(doc, c.piece));
  return { pieces, newEnv, unknown: { env: unknown('env'), runBy: unknown('runBy'), upkeep: unknown('upkeep') } };
}
