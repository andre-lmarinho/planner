/* =========================================================================
   model/serialize — architecture.json, the same bytes for the same document
   Lists are sorted by id, keys follow a fixed order, and each entity sits on
   one line so a change in the repository shows up as a one-line diff.
   ========================================================================= */
import type { ArchitectureDocument } from './types.ts';

const KEY_ORDER = [
  'schemaVersion', 'catalogVersion', 'project', 'strategies', 'pieces', 'connections', 'requirements', 'decisions', 'flows',
  'id', 'name', 'description', 'mode', 'repository',
  'kind', 'tech', 'custom', 'label', 'status', 'partOf', 'app', 'role', 'eco', 'path',
  'from', 'to', 'via', 'side',
  'text', 'source', 'catalogId', 'priority', 'acceptance', 'needs',
  'subject', 'question', 'reason', 'outcome', 'condition', 'requirements', 'alternatives', 'decidedBy', 'decidedOn',
  'title', 'steps', 'piece', 'checks',
  'settings', 'provides', 'pieces', 'notes', 'docs',
];
const rank = (k: string) => { const i = KEY_ORDER.indexOf(k); return i < 0 ? KEY_ORDER.length : i; };
const LISTS = ['pieces', 'connections', 'requirements', 'decisions', 'flows'] as const;

function orderedKeys(o: Record<string, unknown>): string[] {
  return Object.keys(o).filter((k) => o[k] !== undefined).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/** One line: `{ "id": "web", "kind": "app" }`, with keys in the fixed order. */
function line(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(line).join(', ') + ']';
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const keys = orderedKeys(o);
    return keys.length ? '{ ' + keys.map((k) => JSON.stringify(k) + ': ' + line(o[k])).join(', ') + ' }' : '{}';
  }
  return JSON.stringify(v);
}

const byId = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

export function serialize(doc: ArchitectureDocument): string {
  const top = doc as unknown as Record<string, unknown>;
  const out = orderedKeys(top).map((k) => {
    if (!(LISTS as readonly string[]).includes(k)) return `  ${JSON.stringify(k)}: ${line(top[k])}`;
    const items = byId(top[k] as { id: string }[]);
    return items.length ? `  ${JSON.stringify(k)}: [\n${items.map((x) => '    ' + line(x)).join(',\n')}\n  ]` : `  ${JSON.stringify(k)}: []`;
  });
  return '{\n' + out.join(',\n') + '\n}\n';
}

export function parseDocument(text: string): ArchitectureDocument {
  const d = JSON.parse(text) as Partial<ArchitectureDocument>;
  if (d.schemaVersion !== 1) throw new Error(`Unsupported architecture schemaVersion: ${String(d.schemaVersion)}`);
  if (!d.project) throw new Error('The architecture document has no project.');
  return {
    schemaVersion: 1,
    catalogVersion: d.catalogVersion || '',
    project: d.project,
    strategies: d.strategies || {},
    pieces: d.pieces || [],
    connections: d.connections || [],
    requirements: d.requirements || [],
    decisions: d.decisions || [],
    flows: d.flows || [],
  };
}
