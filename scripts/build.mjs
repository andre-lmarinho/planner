// Builds dist/index.html: one self-contained file that opens from file:// with no server.
// The source is ES modules (JavaScript and TypeScript). The build follows the imports from src/ui/app.js,
// strips TypeScript types with Node's own stripper, and gives each module its own scope.
// Usage: node scripts/build.mjs [outFile]
import fs from 'node:fs';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const out = path.resolve(root, process.argv[2] || 'dist/index.html');
const ENTRY = 'ui/app.js';

const IMPORT = /^import\s*\{([^}]*)\}\s*from\s*'([^']+)';[ \t]*$/gm;
const EXPORT_LIST = /^export\s*\{([^}]*)\};[ \t]*$/gm;
const EXPORT_DECL = /^export\s+((?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*))/gm;
const names = (list) =>
  list
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

/** The modules already written, by path, each with its variable and what it exports: a module is written after everything it imports. */
const modules = new Map();
const written = [];

function add(file, importers = []) {
  if (importers.includes(file)) throw new Error(`import cycle: ${[...importers, file].join(' → ')}`);
  if (modules.has(file)) return modules.get(file);
  let code = read(`src/${file}`);
  if (file.endsWith('.ts')) code = stripTypeScriptTypes(code, { mode: 'strip' });
  const head = [];
  code = code.replace(IMPORT, (_, list, spec) => {
    const target = path.posix.join(path.posix.dirname(file), spec);
    const { variable, exported } = add(target, [...importers, file]);
    for (const name of names(list).map((s) => s.split(/\s+as\s+/)[0]))
      if (!exported.includes(name)) throw new Error(`${file}: ${target} does not export ${name}`);
    head.push(
      `const { ${names(list)
        .map((s) => s.replace(/\s+as\s+/, ': '))
        .join(', ')} } = ${variable};`,
    );
    return '';
  });
  if (/^import\s/m.test(code)) throw new Error(`${file}: unsupported import form: ${code.match(/^import\s.*$/m)[0]}`);
  const exported = [];
  code = code.replace(EXPORT_LIST, (_, list) => {
    exported.push(...names(list));
    return '';
  });
  code = code.replace(EXPORT_DECL, (_, decl, name) => {
    exported.push(name);
    return decl;
  });
  if (/^export\s/m.test(code)) throw new Error(`${file}: unsupported export form: ${code.match(/^export\s.*$/m)[0]}`);
  const module = { variable: `__m${modules.size}`, exported };
  modules.set(file, module);
  written.push(
    `/* ---- ${file} ---- */\nconst ${module.variable} = (() => {\n${head.join('\n')}${head.length ? '\n' : ''}${code.trimEnd()}\nreturn { ${exported.join(', ')} };\n})();`,
  );
  return module;
}
add(ENTRY);

const html = read('src/index.html')
  .replace('/*@VERSION*/', () => JSON.parse(read('package.json')).version)
  .replace('/*@STYLES*/', () => read('src/ui/styles.css').replace(/\n$/, ''))
  .replace('/*@SCRIPT*/', () => written.join('\n'));

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log(`built ${path.relative(root, out)} (${Math.round(html.length / 1024)} KB, ${written.length} modules)`);
