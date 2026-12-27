import fs from 'node:fs';
import { DEFAULT } from '../src/form/defaults.js';
import { planFromConfig } from '../src/form/plan.ts';
import { planFromDocument } from '../src/model/plan.ts';
import type { Analysis } from '../src/model/rules.ts';
import { parseDocument } from '../src/model/serialize.ts';
import type { ArchitectureDocument } from '../src/model/types.ts';
import { clone } from '../src/shared/data.ts';
import { scenario } from './scenarios.mjs';

const fixture = (name: string) => fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

/** The architecture of a real product, as its repository keeps it. */
export const turistarText = fixture('turistar.architecture.json');
export const turistar = (): ArchitectureDocument => parseDocument(turistarText);

/** The plan of a scenario of the form, after an edit of its answers. */
export function planScenario(name: string, edit: (c: any) => void = () => {}) {
  const c = scenario(name);
  edit(c);
  return planFromConfig(c);
}
export const defaults = (extra: object = {}): Record<string, any> => ({ ...clone(DEFAULT), ...extra });

export const promptOf = (doc: ArchitectureDocument): string | null => planFromDocument(doc).prompt?.text ?? null;
export const prTitles = (text: string): string[] => [...text.matchAll(/^### PR \d+: (.+)$/gm)].map((m) => m[1]!);
/** The issues as "level code subject", to compare in one line. */
export const issueLines = ({ issues }: Analysis): string[] => issues.map((i) => `${i.level} ${i.code} ${i.refs[0]}`);

/** The same value with every object's keys the other way round. */
export const reverseKeys = (v: any): any => Array.isArray(v) ? v.map(reverseKeys)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reverseKeys(x)])) : v;
