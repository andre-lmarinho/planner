// Embeds Simple Icons (CC0) into src/catalog/icons.js: every `icon:'slug'` in src/catalog and src/model/catalog.ts gets its SVG path and brand color.
// Usage: node scripts/inject-icons.mjs <path-to-simple-icons-package>
import fs from 'node:fs';
import path from 'node:path';

const pkg = process.argv[2];
if (!pkg) { console.error('usage: node scripts/inject-icons.mjs <path-to-simple-icons-package>'); process.exit(1); }
const catalog = path.resolve(new URL('../src/catalog', import.meta.url).pathname);
const target = path.join(catalog, 'icons.js');

const data = JSON.parse(fs.readFileSync(`${pkg}/data/simple-icons.json`, 'utf8'));
const hex = Object.fromEntries((Array.isArray(data) ? data : data.icons).map((i) => [i.slug, i.hex]));
const sources = [...fs.readdirSync(catalog).filter((f) => f.endsWith('.js') && f !== 'icons.js').map((f) => path.join(catalog, f)), path.join(catalog, '../model/catalog.ts')]
  .map((f) => fs.readFileSync(f, 'utf8')).join('\n');
const slugs = [...new Set([...sources.matchAll(/icon:\s*'([a-z0-9.]+)'/g)].map((m) => m[1]))].sort();

const icons = {}, missing = [];
for (const slug of slugs) {
  const file = `${pkg}/icons/${slug}.svg`;
  if (!fs.existsSync(file)) { missing.push(slug); continue; }
  icons[slug] = [hex[slug], fs.readFileSync(file, 'utf8').match(/ d="([^"]+)"/)[1]];
}
const src = fs.readFileSync(target, 'utf8').replace(/const ICONS = \{.*?\}; \/\*@ICONS\*\//s, () => `const ICONS = ${JSON.stringify(icons)}; /*@ICONS*/`);
fs.writeFileSync(target, src);
console.log(`icons: ${Object.keys(icons).length} embedded; missing (monogram fallback): ${missing.join(' ') || 'none'}`);
