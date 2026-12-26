/* =========================================================================
   model/messages — issue text for the interface, in Portuguese and English
   The engine only emits codes, refs and params; wording lives here.
   ========================================================================= */
import type { ArchitectureDocument, Issue, IssueCode } from './types.ts';
import { pieceLabel } from './engine.ts';

export type Locale = 'pt' | 'en';

type Ctx = { name: (i: number) => string; p: Record<string, string>; need: string; rest: string };
type Templates = Record<IssueCode, (c: Ctx) => string>;

const PRIORITY = { pt: { must: 'obrigatório', should: 'importante', could: 'desejável' }, en: { must: 'must-have', should: 'should-have', could: 'nice-to-have' } };

const pt: Templates = {
  'doc.duplicate-id': (c) => `Id repetido “${c.name(0)}” em ${c.p.list}.`,
  'doc.unknown-ref': (c) => `“${c.name(0)}” aponta para “${c.p.target}”, que não existe (${c.p.field}).`,
  'connection.self': (c) => `A conexão “${c.name(0)}” liga uma peça a ela mesma.`,
  'piece.unknown-tech': (c) => `${c.name(0)}: a tecnologia “${c.p.tech}” não está no catálogo. Use uma solução personalizada.`,
  'piece.custom-unnamed': (c) => `Dê um nome à solução personalizada “${c.name(0)}”.`,
  'piece.app-missing': (c) => `${c.name(0)} é uma aplicação, mas não diz a função nem a linguagem.`,
  'piece.platform-inactive': (c) => `${c.name(0)} faz parte de ${c.name(1)}, que não está no sistema.`,
  'piece.requires-unmet': (c) => `${c.name(0)} precisa de ${c.need}${c.p.reason ? ` (${c.p.reason})` : ''}.`,
  'piece.unjustified': (c) => `${c.name(0)}: nenhum requisito pede esta peça e nenhuma outra depende dela. O que a justifica?`,
  'piece.redundant': (c) => `${c.name(0)}: ${c.name(1)} já resolve o que ela atende.`,
  'piece.orphan': (c) => `${c.name(0)} não tem nenhuma conexão.`,
  'piece.removable': (c) => `${c.name(0)} é candidata a sair: nenhum requisito cai sem ela.`,
  'decision.missing': (c) => `${c.name(0)} está proposta e ainda não tem decisão.`,
  'decision.pending': (c) => `A decisão sobre ${c.name(0)} está pendente.`,
  'decision.duplicate': (c) => `${c.name(0)} aparece em duas decisões.`,
  'decision.reason-missing': (c) => `A decisão “${c.name(0)}” não tem motivo.`,
  'decision.condition-missing': (c) => `A decisão “${c.name(0)}” adia sem dizer quando voltar a ela.`,
  'decision.already-solved': (c) => `${c.name(0)}: ${c.name(1)} já oferece o que ela traria, e nenhum requisito passa a ser atendido com ela.`,
  'decision.gains-nothing': (c) => `${c.name(0)}: nenhum requisito passa a ser atendido com ela. Ligue um requisito ou registre por que trazer.`,
  'requirement.acceptance-missing': (c) => `O requisito obrigatório “${c.name(0)}” não tem critério verificável.`,
  'requirement.unlinked': (c) => `O requisito “${c.name(0)}” não está ligado a nenhuma peça ou capacidade.`,
  'requirement.unmet': (c) => `Requisito ${PRIORITY.pt[c.p.priority as 'must']} não atendido: “${c.name(0)}”.${c.rest ? ` Depende de ${c.rest}, que não está no sistema.` : ''}`,
  'project.no-requirements': () => 'Nenhum requisito declarado: nada justifica as peças do mapa.',
};

const en: Templates = {
  'doc.duplicate-id': (c) => `Duplicate id “${c.name(0)}” in ${c.p.list}.`,
  'doc.unknown-ref': (c) => `“${c.name(0)}” points to “${c.p.target}”, which does not exist (${c.p.field}).`,
  'connection.self': (c) => `Connection “${c.name(0)}” links a piece to itself.`,
  'piece.unknown-tech': (c) => `${c.name(0)}: technology “${c.p.tech}” is not in the catalog. Use a custom solution.`,
  'piece.custom-unnamed': (c) => `Name the custom solution “${c.name(0)}”.`,
  'piece.app-missing': (c) => `${c.name(0)} is an application but has no role or language.`,
  'piece.platform-inactive': (c) => `${c.name(0)} is part of ${c.name(1)}, which is not in the system.`,
  'piece.requires-unmet': (c) => `${c.name(0)} needs ${c.need}${c.p.reason ? ` (${c.p.reason})` : ''}.`,
  'piece.unjustified': (c) => `${c.name(0)}: no requirement asks for this piece and nothing depends on it. What justifies it?`,
  'piece.redundant': (c) => `${c.name(0)}: ${c.name(1)} already covers what it serves.`,
  'piece.orphan': (c) => `${c.name(0)} has no connections.`,
  'piece.removable': (c) => `${c.name(0)} could leave: no requirement depends on it.`,
  'decision.missing': (c) => `${c.name(0)} is proposed and has no decision yet.`,
  'decision.pending': (c) => `The decision about ${c.name(0)} is pending.`,
  'decision.duplicate': (c) => `${c.name(0)} appears in two decisions.`,
  'decision.reason-missing': (c) => `Decision “${c.name(0)}” has no reason.`,
  'decision.condition-missing': (c) => `Decision “${c.name(0)}” is deferred without a condition to reopen it.`,
  'decision.already-solved': (c) => `${c.name(0)}: ${c.name(1)} already provides what it would bring, and no requirement becomes met with it.`,
  'decision.gains-nothing': (c) => `${c.name(0)}: no requirement becomes met with it. Link a requirement or record why to bring it.`,
  'requirement.acceptance-missing': (c) => `Must-have requirement “${c.name(0)}” has no verifiable acceptance criterion.`,
  'requirement.unlinked': (c) => `Requirement “${c.name(0)}” is not linked to any piece or capability.`,
  'requirement.unmet': (c) => `Unmet ${PRIORITY.en[c.p.priority as 'must']} requirement: “${c.name(0)}”.${c.rest ? ` It depends on ${c.rest}, which is not in the system.` : ''}`,
  'project.no-requirements': () => 'No requirements declared: nothing justifies the pieces on the map.',
};

const TEMPLATES: Record<Locale, Templates> = { pt, en };

/** What an unmet condition asks for, in words (`cond` from describeCondition). */
export function needText(cond: string | undefined, locale: Locale): string {
  if (!cond) return '';
  const [type, a, dir, peer] = cond.split(':');
  if (type === 'capability') return locale === 'pt' ? `algo que ofereça “${a}”` : `something that provides “${a}”`;
  if (type === 'piece') return locale === 'pt' ? `uma peça ${a}` : `a ${a} piece`;
  const who = peer && peer !== 'any' ? peer.replace(/\//g, ' ') : (locale === 'pt' ? 'outra peça' : 'another piece');
  return locale === 'pt'
    ? (dir === 'in' ? `uma conexão “${a}” vinda de ${who}` : `uma conexão “${a}” para ${who}`)
    : (dir === 'in' ? `a “${a}” connection from ${who}` : `a “${a}” connection to ${who}`);
}

/** Human name of whatever an issue ref points to. */
export function refName(doc: ArchitectureDocument, id: string): string {
  const p = doc.pieces.find((x) => x.id === id);
  if (p) return pieceLabel(p);
  const r = doc.requirements.find((x) => x.id === id);
  if (r) return r.text;
  return id;
}

export function describeIssue(issue: Issue, doc: ArchitectureDocument, locale: Locale = 'pt'): string {
  const refs = issue.refs;
  const name = (i: number) => (i === 1 && (issue.code === 'piece.redundant' || issue.code === 'decision.already-solved') ? refs.slice(1).map((r) => refName(doc, r)).join(', ') : refName(doc, refs[i] || ''));
  const rest = issue.code === 'requirement.unmet' ? refs.slice(1).map((r) => refName(doc, r)).join(', ') : '';
  return TEMPLATES[locale][issue.code]({ name, p: issue.params || {}, need: needText(issue.params?.condition, locale), rest });
}

