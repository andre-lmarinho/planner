/* =========================================================================
   configuration/input — a configuration that comes from outside the form
   An exported file, a link or the copy saved in the browser. The structure is
   checked (and the field that is wrong named) before anything replaces the
   form; answers the catalog does not know fall back to the example's.
   ========================================================================= */
import { APP_KINDS } from '../catalog/taxonomy.js';
import { QUESTIONS } from '../catalog/questions.js';
import { DEFAULT } from './defaults.js';
import { normalize } from './normalize.js';
import { clone, ID_PATTERN } from '../shared/util.js';

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const SAFE = 'is not a valid id (letters, numbers, ":", "_" and "-" only)';

/** Throws, naming the field, when `c` is not a configuration; otherwise returns it normalized. */
function readConfig(c){
  const problems = [];
  const bad = (where, what) => problems.push(`${where}: ${what}`);
  const text = (where, v, required = false) => { if (v === undefined ? required : typeof v !== 'string') bad(where, v === undefined ? 'is missing' : 'must be text'); };
  if (!isObj(c)) throw new Error('not a configuration: expected an object with apps');
  if (!Array.isArray(c.apps)) bad('apps', c.apps === undefined ? 'is missing' : 'must be a list');
  else c.apps.forEach((a, i) => {
    const w = `apps[${i}]`;
    if (!isObj(a)) return bad(w, 'must be an object');
    if (a.id !== undefined && (typeof a.id !== 'string' || !ID_PATTERN.test(a.id))) bad(`${w}.id`, SAFE);
    if (!APP_KINDS[a.kind]) bad(`${w}.kind`, `${JSON.stringify(a.kind)} is not one of ${Object.keys(APP_KINDS).join(', ')}`);
    text(`${w}.name`, a.name, true);
    for (const k of ['eco', 'framework', 'customEco']) text(`${w}.${k}`, a[k]);
    if (a.custom !== undefined && !isObj(a.custom)) bad(`${w}.custom`, 'must be an object');
  });
  if (c.customRequirements !== undefined){
    if (!Array.isArray(c.customRequirements)) bad('customRequirements', 'must be a list');
    else c.customRequirements.forEach((r, i) => {
      const w = `customRequirements[${i}]`;
      if (!isObj(r)) return bad(w, 'must be an object');
      if (typeof r.id !== 'string' || !ID_PATTERN.test(r.id)) bad(`${w}.id`, SAFE);
      text(`${w}.text`, r.text, true);
      text(`${w}.acceptance`, r.acceptance);
    });
  }
  for (const k of ['name', 'description']) text(k, c[k]);
  for (const k of ['custom', 'decisions', 'deferrals', 'requirementDetails']) if (c[k] !== undefined && !isObj(c[k])) bad(k, 'must be an object');
  for (const k of ['requirements', 'present']) if (c[k] !== undefined && !Array.isArray(c[k])) bad(k, 'must be a list');
  if (problems.length) throw new Error(problems[0] + (problems.length > 1 ? ` (and ${problems.length - 1} more)` : ''));

  const next = {...clone(DEFAULT), ...clone(c)};
  const used = new Set(c.apps.map(a => a.id).filter(Boolean));
  let n = 1;
  next.apps = c.apps.map(a => {
    let id = a.id;
    if (!id){ while (used.has('a' + n)) n++; id = 'a' + n; used.add(id); }
    return {id, name:a.name, kind:a.kind, eco:a.eco, framework:a.framework, custom:a.custom, customEco:a.customEco};
  });
  for (const q of QUESTIONS){
    if (q.multi){ if (!Array.isArray(next[q.id])) next[q.id] = DEFAULT[q.id] || []; }
    else if (next[q.id] !== 'custom' && !q.opts.some(o => o.v === next[q.id])) next[q.id] = DEFAULT[q.id];
  }
  return normalize(next);
}

export { readConfig };
