import { isObject } from '../shared/data.ts';
import { fingerprintOf } from '../shared/text.ts';
import { sortedDocument } from './document.ts';
import { checkDocument } from './schema.ts';
import type { ArchitectureDocument } from './types.ts';

const KEY_ORDER = [
  'schemaVersion',
  'project',
  'strategies',
  'pieces',
  'connections',
  'requirements',
  'decisions',
  'flows',
  'id',
  'name',
  'description',
  'mode',
  'repository',
  'kind',
  'tech',
  'custom',
  'label',
  'status',
  'partOf',
  'app',
  'role',
  'eco',
  'path',
  'from',
  'to',
  'via',
  'side',
  'text',
  'source',
  'catalogId',
  'priority',
  'acceptance',
  'needs',
  'subject',
  'question',
  'reason',
  'outcome',
  'condition',
  'requirements',
  'alternatives',
  'decidedBy',
  'decidedOn',
  'cost',
  'title',
  'steps',
  'piece',
  'checks',
  'settings',
  'provides',
  'pieces',
  'notes',
  'docs',
];
const rank = (k: string) => {
  const i = KEY_ORDER.indexOf(k);
  return i < 0 ? KEY_ORDER.length : i;
};

function orderedKeys(o: Record<string, unknown>): string[] {
  return Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/** One line: `{ "id": "web", "kind": "app" }`, with keys in the fixed order. */
function line(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(line).join(', ') + ']';
  if (isObject(v)) {
    const keys = orderedKeys(v);
    return keys.length ? '{ ' + keys.map((k) => JSON.stringify(k) + ': ' + line(v[k])).join(', ') + ' }' : '{}';
  }
  return JSON.stringify(v);
}

/**
 * architecture.json: the same bytes for the same document. Lists are sorted by id, keys follow a fixed order and
 * each entity sits on one line, so a change in the repository shows up as a one-line diff.
 */
export function serialize(doc: ArchitectureDocument): string {
  const top = sortedDocument(doc) as unknown as Record<string, unknown>;
  const out = orderedKeys(top).map((k) => {
    const items = top[k];
    if (!Array.isArray(items)) return `  ${JSON.stringify(k)}: ${line(items)}`;
    return items.length
      ? `  ${JSON.stringify(k)}: [\n${items.map((x) => '    ' + line(x)).join(',\n')}\n  ]`
      : `  ${JSON.stringify(k)}: []`;
  });
  return '{\n' + out.join(',\n') + '\n}\n';
}

export const documentFingerprint = (doc: ArchitectureDocument): string => fingerprintOf(serialize(doc));

export function parseDocument(text: string): ArchitectureDocument {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('not valid JSON');
  }
  checkDocument(raw);
  const d = raw as ArchitectureDocument;
  return {
    schemaVersion: 1,
    project: d.project,
    strategies: d.strategies || {},
    pieces: d.pieces || [],
    connections: d.connections || [],
    requirements: d.requirements || [],
    decisions: d.decisions || [],
    flows: d.flows || [],
  };
}
