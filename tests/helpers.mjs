import fs from 'node:fs';
import { DEFAULT } from '../src/configuration/defaults.js';
import { clone } from '../src/shared/util.js';
import { REQUIREMENTS } from '../src/catalog/requirements.js';
import { frameworksFor } from '../src/catalog/taxonomy.js';
import { runPipeline, promptMarkdown } from '../src/pipeline.js';
import { buildScenario } from './scenarios.mjs';

export const catalog = { DEFAULT, clone, REQUIREMENTS, frameworksFor };

/** Runs the whole pipeline on a configuration and adds the Markdown prompt (or null when blocked). */
export function run(config) {
  const r = runPipeline(config);
  return { ...r, prompt: r.blocks ? promptMarkdown(r.blocks) : null };
}
export const runScenario = (name) => run(buildScenario(name, catalog));
export const defaults = () => clone(DEFAULT);

const fixtures = new URL('./fixtures/', import.meta.url);
export const fixturePrompt = (name) => {
  const f = new URL(`${name}.md`, fixtures);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
};
export const fixtureSummaries = () => JSON.parse(fs.readFileSync(new URL('summaries.json', fixtures), 'utf8'));

/** The configuration fingerprint changed format in stage 1 (canonical key order); compare prompts without it. */
export const maskFingerprint = (s) => s && s.replace(/configuration [0-9a-f]{8}\)/, 'configuration ########)');
