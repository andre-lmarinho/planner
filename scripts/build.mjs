// Builds dist/index.html: one self-contained file that opens from file:// with no server.
// Modules are ES modules for Node and the tests; the build concatenates them in the order of
// src/modules.json into one classic script, dropping the import/export lines.
// Usage: node scripts/build.mjs [outFile]
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const src = (p) => fs.readFileSync(path.join(root, 'src', p), 'utf8');
const out = path.resolve(root, process.argv[2] || 'dist/index.html');

const modules = JSON.parse(src('modules.json'));
const isGlue = (line) => /^import \{[^}]*\} from '[^']+';$/.test(line) || /^export \{[^}]*\};$/.test(line);
const body = modules.map((m) => src(m).replace(/\n$/, '').split('\n').filter((l) => !isGlue(l)).join('\n')).join('\n');

const html = src('index.html')
  .replace('/*@STYLES*/', () => src('ui/styles.css').replace(/\n$/, ''))
  .replace('/*@SCRIPT*/', () => `<script>\n'use strict';\n${body}`);

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log(`built ${path.relative(root, out)} (${Math.round(html.length / 1024)} KB, ${modules.length} modules)`);
