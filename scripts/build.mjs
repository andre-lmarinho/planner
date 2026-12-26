// Builds dist/index.html: one self-contained file that opens from file:// with no server.
// The source is ES modules (JavaScript and TypeScript). The build strips TypeScript types with
// Node's own stripper, wraps each module in its own scope and wires imports to exports,
// in the order of src/modules.json (each module may only import from earlier ones).
// Usage: node scripts/build.mjs [outFile]
import fs from 'node:fs';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const out = path.resolve(root, process.argv[2] || 'dist/index.html');

const modules = JSON.parse(read('src/modules.json'));
const varOf = new Map(modules.map((m, i) => [m, `__m${i}`]));

const IMPORT = /^import\s*\{([^}]*)\}\s*from\s*'([^']+)';[ \t]*$/gm;
const EXPORT_LIST = /^export\s*\{([^}]*)\};[ \t]*$/gm;
const EXPORT_DECL = /^export\s+((?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*))/gm;

function wrap(file) {
  let code = read(`src/${file}`);
  if (file.endsWith('.ts')) code = stripTypeScriptTypes(code, { mode: 'strip' });
  const head = [];
  code = code.replace(IMPORT, (_, names, spec) => {
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
    if (!varOf.has(target)) throw new Error(`${file}: imports ${spec}, which is not in src/modules.json`);
    if (modules.indexOf(target) > modules.indexOf(file)) throw new Error(`${file}: imports ${target}, which comes later in src/modules.json`);
    const list = names.split(',').map((s) => s.trim()).filter(Boolean).map((s) => s.replace(/\s+as\s+/, ': '));
    head.push(`const { ${list.join(', ')} } = ${varOf.get(target)};`);
    return '';
  });
  const exported = [];
  code = code.replace(EXPORT_LIST, (_, names) => { exported.push(...names.split(',').map((s) => s.trim()).filter(Boolean)); return ''; });
  code = code.replace(EXPORT_DECL, (_, decl, name) => { exported.push(name); return decl; });
  if (/^export\s/m.test(code)) throw new Error(`${file}: unsupported export form: ${code.match(/^export\s.*$/m)[0]}`);
  const body = code.replace(/\s+$/, '');
  return `/* ---- ${file} ---- */\nconst ${varOf.get(file)} = (() => {\n${head.join('\n')}${head.length ? '\n' : ''}${body}\nreturn { ${exported.join(', ')} };\n})();`;
}

/** JSON files inlined as data, available to the app as EXAMPLES[name]. */
const examples = Object.fromEntries(fs.readdirSync(path.join(root, 'docs/examples')).filter((f) => f.endsWith('.architecture.json'))
  .map((f) => [f.replace('.architecture.json', ''), JSON.parse(read(`docs/examples/${f}`))]));

const script = [`const EXAMPLES = ${JSON.stringify(examples)};`, ...modules.map(wrap)].join('\n');
const html = read('src/index.html')
  .replace('/*@STYLES*/', () => read('src/ui/styles.css').replace(/\n$/, ''))
  .replace('/*@SCRIPT*/', () => `<script>\n'use strict';\n${script}`);

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log(`built ${path.relative(root, out)} (${Math.round(html.length / 1024)} KB, ${modules.length} modules)`);
