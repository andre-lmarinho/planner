// Writes tests/fixtures/ from the current code. Run it only on purpose, after a reviewed change to the prompt, and read the diff.
// Usage: node scripts/capture-fixtures.mjs
import fs from 'node:fs';
import { produceFixtures } from '../tests/fixtures.mjs';

const at = (file) => new URL(`../tests/fixtures/${file}`, import.meta.url);
const { prompts, summaries } = produceFixtures();
for (const [name, prompt] of Object.entries(prompts)) {
  if (prompt) fs.writeFileSync(at(`${name}.md`), prompt); else fs.rmSync(at(`${name}.md`), { force: true });
}
fs.writeFileSync(at('summaries.json'), JSON.stringify(summaries, null, 2) + '\n');
console.log(`captured ${Object.keys(prompts).length} fixtures`);
