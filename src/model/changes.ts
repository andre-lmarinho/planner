import type { ArchitectureDocument, Connection, Piece } from './types.ts';
import { KIND_LABEL } from '../catalog/vocabulary.ts';
import { pieceTech } from '../catalog/tech.ts';
import { unique } from '../shared/data.ts';
import { code as C } from '../shared/text.ts';
import { FIRST_PR } from './architecture-file.ts';
import { claimedCapabilities, decisionOn, nameOfPiece, pieceById, pieceLabel, removalDecision } from './document.ts';
import type { Evaluation } from './evaluate.ts';

/** What one PR does: `lines` are its instructions, `refs` the pieces it touches. */
export interface Change {
  id: string;
  title: string;
  refs: string[];
  lines: string[];
}

export function techText(p: Piece): string {
  return p.tech === 'custom'
    ? `${p.custom?.name || 'custom'} (user-specified, not in the catalog)`
    : pieceTech(p.tech)?.label || p.tech;
}
export function connectionText(doc: ArchitectureDocument, c: Connection): string {
  const bits = [c.via && `via ${c.via}`, c.side && `${c.side} side`].filter(Boolean).join(', ');
  return `${nameOfPiece(doc, c.from)} ${C(c.kind)} ${nameOfPiece(doc, c.to)}${bits ? ` (${bits})` : ''}${c.label ? `: ${c.label}` : ''}`;
}

/**
 * The work of a document (with its lists sorted by id), one change per PR in dependency order: pieces to add, new
 * connections, connections to cut and pieces to remove. In a new project every piece is work.
 */
export function planChanges(doc: ArchitectureDocument, ev: Evaluation): Change[] {
  const existingMode = doc.project.mode === 'existing';
  const label = (id: string) => nameOfPiece(doc, id);
  const isNew = (p: Piece) => ev.pieces[p.id]!.active && (p.status === 'proposed' || !existingMode);
  const added = doc.pieces.filter(isNew);
  const addedIds = new Set(added.map((p) => p.id));
  const order: Piece[] = [];
  const placed = new Set<string>();
  const visit = (p: Piece, path = new Set<string>()) => {
    if (placed.has(p.id) || path.has(p.id)) return;
    path.add(p.id);
    for (const s of [...ev.pieces[p.id]!.supportedBy, ...(p.partOf ? [p.partOf] : [])]) {
      const q = pieceById(doc, s);
      if (q && addedIds.has(s)) visit(q, path);
    }
    placed.add(p.id);
    order.push(p);
  };
  for (const p of added) visit(p);

  const changes: Change[] = [];
  for (const p of order) {
    const conns = doc.connections.filter((c) => ev.connections.includes(c.id) && (c.from === p.id || c.to === p.id));
    const serves = doc.requirements.filter((r) => ev.requirements[r.id]!.by.includes(p.id));
    const d = decisionOn(doc, p.id);
    const docs = p.custom?.docs || pieceTech(p.tech)?.docs;
    changes.push({
      id: p.id,
      title: `${existingMode ? 'Add' : 'Set up'} ${pieceLabel(p)}`,
      refs: unique([p.id, ...conns.flatMap((c) => [c.from, c.to])]),
      lines: [
        `- **What:** ${KIND_LABEL[p.kind]}, ${techText(p)}${p.app ? `, ${p.app.role} app in ${p.app.eco}${p.app.path ? ` at ${C(p.app.path)}` : ''}` : ''}${p.partOf ? `, part of ${label(p.partOf)}` : ''}.`,
        ...(d && d.outcome === 'adopt' ? [`- **Why:** ${d.reason}`] : []),
        ...(claimedCapabilities(p).length ? [`- **Provides:** ${claimedCapabilities(p).map(C).join(', ')}.`] : []),
        ...(conns.length ? ['- **Connections to create:**', ...conns.map((c) => `  - ${connectionText(doc, c)}`)] : []),
        ...(p.settings && Object.keys(p.settings).length
          ? [
              `- **Settings:** ${Object.entries(p.settings)
                .sort()
                .map(([k, v]) => `${k} = ${v}`)
                .join('; ')}.`,
            ]
          : []),
        ...(serves.length ? [`- **Serves:** ${serves.map((r) => `“${r.text}”`).join('; ')}.`] : []),
        ...(docs ? [`- **Reference:** ${docs}`] : []),
      ],
    });
  }
  const loose = doc.connections.filter(
    (c) => c.status === 'proposed' && ev.connections.includes(c.id) && !addedIds.has(c.from) && !addedIds.has(c.to),
  );
  // A new project's first PR also saves its architecture.json (see the appendix).
  if (!existingMode && changes.length) changes[0]!.lines.push(`- **Also in this PR:** ${FIRST_PR}`);
  for (const c of loose)
    changes.push({
      id: c.id,
      title: `Connect ${label(c.from)} to ${label(c.to)}`,
      refs: [c.from, c.to],
      lines: [`- ${connectionText(doc, c)}.`],
    });
  const removing = existingMode ? doc.pieces.filter((p) => p.status === 'removing') : [];
  // A connection removed between pieces that stay; those of a piece that leaves go in that piece's PR.
  const leaving = new Set(removing.map((p) => p.id));
  const cut = existingMode
    ? doc.connections.filter((c) => c.status === 'removing' && !leaving.has(c.from) && !leaving.has(c.to))
    : [];
  for (const c of cut)
    changes.push({
      id: c.id,
      title: `Disconnect ${label(c.from)} from ${label(c.to)}`,
      refs: [c.from, c.to],
      lines: [
        `- Remove this use, and the code and configuration only it needs: ${connectionText(doc, c)}.`,
        `- ${label(c.from)} and ${label(c.to)} stay.`,
      ],
    });
  for (const p of removing) {
    const conns = doc.connections.filter((c) => c.from === p.id || c.to === p.id);
    const reasonOf = removalDecision(doc, p.id);
    changes.push({
      id: p.id,
      title: `Remove ${pieceLabel(p)}`,
      refs: unique([p.id, ...conns.flatMap((c) => [c.from, c.to])]),
      lines: [
        ...(reasonOf ? [`- **Why:** ${reasonOf.reason}`] : []),
        ...(conns.length
          ? [
              '- **First remove these uses, then the dependency and its configuration:**',
              ...conns.map((c) => `  - ${connectionText(doc, c)}`),
            ]
          : ['- Remove the dependency and its configuration.']),
        '- Remove its environment variables from `.env.example` and the deployment settings.',
      ],
    });
  }
  return changes;
}
