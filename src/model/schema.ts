/* =========================================================================
   model/schema — what an architecture.json must hold before anything uses it
   One check for every way a document arrives: a file, a link or the copy saved
   in the browser. It names the field that is wrong and where it is, and it
   runs before the document replaces anything.
   Unknown references and duplicate ids are not checked here: the rules
   report them as issues on the map (doc.unknown-ref, doc.duplicate-id).
   ========================================================================= */

// @ts-ignore JS module without types
import { ID_PATTERN as SAFE_ID } from '../shared/util.js';

/** Ids and references to ids: letters, numbers, ":", "_" and "-" only, so none can carry markup. */
export const ID_PATTERN: RegExp = SAFE_ID;

export const PIECE_KINDS = ['app', 'platform', 'database', 'analytics-db', 'cache', 'queue', 'realtime', 'auth', 'storage', 'search', 'email', 'payments', 'external', 'observability', 'ci', 'hosting', 'tooling'];
export const STATUSES = ['existing', 'proposed', 'removing'];
export const APP_ROLES = ['web', 'site', 'api', 'worker', 'mobile'];
export const ECOS = ['ts', 'python', 'go', 'rust', 'php', 'jvm', 'dotnet', 'ruby', 'dart', 'other'];
export const CONNECTION_KINDS = ['calls', 'reads', 'writes', 'reads-writes', 'subscribes', 'publishes', 'consumes', 'authenticates', 'proxies', 'deploys'];
export const PRIORITIES = ['must', 'should', 'could'];
export const OUTCOMES = ['pending', 'adopt', 'defer', 'reject'];
const SIDES = ['client', 'server'];
const SOURCES = ['catalog', 'free'];
const MODES = ['new', 'existing'];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const show = (v: unknown) => { const s = JSON.stringify(v); return s === undefined ? String(v) : s.length > 40 ? s.slice(0, 37) + '…' : s; };

/** Collects the first problem of each field; `fail` throws them all at once. */
class Checker {
  problems: string[] = [];
  add(where: string, what: string) { this.problems.push(`${where}: ${what}`); }
  obj(where: string, v: unknown): v is Obj { if (isObj(v)) return true; this.add(where, 'must be an object'); return false; }
  list(where: string, v: unknown): v is unknown[] { if (Array.isArray(v)) return true; this.add(where, 'must be a list'); return false; }
  id(where: string, v: unknown) { if (typeof v !== 'string' || !ID_PATTERN.test(v)) this.add(where, `${show(v)} is not a valid id (letters, numbers, ":", "_" and "-" only)`); }
  text(where: string, v: unknown, { required = false, nonEmpty = false } = {}) {
    if (v === undefined && !required) return;
    if (typeof v !== 'string') return this.add(where, v === undefined ? 'is missing' : 'must be text');
    if (nonEmpty && !v.trim()) this.add(where, 'is empty');
  }
  oneOf(where: string, v: unknown, allowed: string[], required = true) {
    if (v === undefined && !required) return;
    if (v === undefined) return this.add(where, `is missing (one of ${allowed.join(', ')})`);
    if (!allowed.includes(v as string)) this.add(where, `${show(v)} is not one of ${allowed.join(', ')}`);
  }
  texts(where: string, v: unknown) {
    if (v === undefined) return;
    if (!Array.isArray(v) || !v.every((x) => typeof x === 'string')) this.add(where, 'must be a list of texts');
  }
  ids(where: string, v: unknown, required = false) {
    if (v === undefined && !required) return;
    if (this.list(where, v)) v.forEach((x, i) => this.id(`${where}[${i}]`, x));
  }
  fail() {
    if (!this.problems.length) return;
    const more = this.problems.length > 1 ? ` (and ${this.problems.length - 1} more: ${this.problems.slice(1, 3).join('; ')}${this.problems.length > 3 ? '; …' : ''})` : '';
    throw new Error(`${this.problems[0]}${more}`);
  }
}

/** Where an entity sits, with its id when it has one: `pieces[2] (web)`. */
const at = (list: string, i: number, x: unknown) => `${list}[${i}]${isObj(x) && typeof x.id === 'string' && ID_PATTERN.test(x.id) ? ` (${x.id})` : ''}`;

function each(c: Checker, d: Obj, list: string, check: (where: string, x: Obj) => void) {
  const v = d[list];
  if (v === undefined) return;
  if (!c.list(list, v)) return;
  v.forEach((x, i) => { const w = at(list, i, x); if (c.obj(w, x)) { c.id(`${w}.id`, x.id); check(w, x); } });
}

/** Throws, naming the field and where it is, when `d` is not an architecture document. */
export function checkDocument(d: unknown): void {
  const c = new Checker();
  if (!c.obj('document', d)) return c.fail();
  if (d.schemaVersion !== 1) c.add('schemaVersion', `${show(d.schemaVersion)} is not supported (1)`);
  c.text('catalogVersion', d.catalogVersion);
  if (d.strategies !== undefined) c.obj('strategies', d.strategies);
  if (d.project === undefined) c.add('project', 'is missing');
  else if (c.obj('project', d.project)) {
    const p = d.project;
    c.id('project.id', p.id);
    c.text('project.name', p.name, { required: true, nonEmpty: true });
    c.oneOf('project.mode', p.mode, MODES);
    c.text('project.description', p.description);
    c.text('project.repository', p.repository);
  }
  each(c, d, 'pieces', (w, p) => {
    c.oneOf(`${w}.kind`, p.kind, PIECE_KINDS);
    c.text(`${w}.tech`, p.tech, { required: true, nonEmpty: true });
    c.oneOf(`${w}.status`, p.status, STATUSES);
    if (p.custom !== undefined && c.obj(`${w}.custom`, p.custom)) { c.text(`${w}.custom.name`, p.custom.name, { required: true }); c.text(`${w}.custom.docs`, p.custom.docs); }
    c.text(`${w}.label`, p.label);
    if (p.partOf !== undefined) c.id(`${w}.partOf`, p.partOf);
    if (p.app !== undefined && c.obj(`${w}.app`, p.app)) {
      c.oneOf(`${w}.app.role`, p.app.role, APP_ROLES);
      c.oneOf(`${w}.app.eco`, p.app.eco, ECOS);
      c.text(`${w}.app.path`, p.app.path);
    }
    if (p.settings !== undefined && c.obj(`${w}.settings`, p.settings)) {
      for (const [k, v] of Object.entries(p.settings)) if (typeof v !== 'string') c.add(`${w}.settings.${k}`, 'must be text');
    }
    c.texts(`${w}.provides`, p.provides);
    c.text(`${w}.notes`, p.notes);
  });
  each(c, d, 'connections', (w, x) => {
    c.id(`${w}.from`, x.from);
    c.id(`${w}.to`, x.to);
    c.oneOf(`${w}.kind`, x.kind, CONNECTION_KINDS);
    c.oneOf(`${w}.status`, x.status, STATUSES);
    c.text(`${w}.via`, x.via);
    c.oneOf(`${w}.side`, x.side, SIDES, false);
    c.text(`${w}.label`, x.label);
  });
  each(c, d, 'requirements', (w, r) => {
    c.text(`${w}.text`, r.text, { required: true, nonEmpty: true });
    c.oneOf(`${w}.source`, r.source, SOURCES);
    c.text(`${w}.catalogId`, r.catalogId);
    c.oneOf(`${w}.priority`, r.priority, PRIORITIES);
    c.text(`${w}.acceptance`, r.acceptance, { required: true });
    c.texts(`${w}.needs`, r.needs);
    c.ids(`${w}.pieces`, r.pieces);
  });
  each(c, d, 'decisions', (w, x) => {
    if (x.subject === undefined) c.add(`${w}.subject`, 'is missing');
    else if (c.obj(`${w}.subject`, x.subject)) c.ids(`${w}.subject.pieces`, x.subject.pieces, true);
    c.text(`${w}.question`, x.question, { required: true, nonEmpty: true });
    c.text(`${w}.reason`, x.reason, { required: true });
    c.oneOf(`${w}.outcome`, x.outcome, OUTCOMES);
    c.text(`${w}.condition`, x.condition);
    c.texts(`${w}.requirements`, x.requirements);
    c.texts(`${w}.alternatives`, x.alternatives);
    c.text(`${w}.decidedBy`, x.decidedBy);
    c.text(`${w}.decidedOn`, x.decidedOn);
    c.text(`${w}.cost`, x.cost);
  });
  each(c, d, 'flows', (w, f) => {
    c.text(`${w}.title`, f.title, { required: true, nonEmpty: true });
    if (f.steps === undefined) c.add(`${w}.steps`, 'is missing');
    else if (c.list(`${w}.steps`, f.steps)) f.steps.forEach((s, i) => {
      const sw = `${w}.steps[${i}]`;
      if (!c.obj(sw, s)) return;
      c.id(`${sw}.piece`, s.piece);
      c.oneOf(`${sw}.side`, s.side, SIDES, false);
      c.text(`${sw}.via`, s.via);
      c.texts(`${sw}.checks`, s.checks);
    });
  });
  c.fail();
}
