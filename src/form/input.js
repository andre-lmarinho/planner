import { APP_ROLES } from '../catalog/vocabulary.ts';
import { Checker } from '../shared/checker.ts';
import { clone, isObject } from '../shared/data.ts';
import { normalize } from './configuration.js';
import { DEFAULT } from './defaults.js';
import { QUESTIONS } from './questions.js';

/**
 * Reads a configuration from outside the form: an exported file, a link or the copy saved in the browser. Throws,
 * naming the field, when its structure is wrong; answers the catalog does not know fall back to the example's.
 */
export function readConfig(c) {
  if (!isObject(c)) throw new Error('not a configuration: expected an object with apps');
  const k = new Checker();
  k.each(
    'apps',
    c.apps,
    (where, a) => {
      k.id(`${where}.id`, a.id, false);
      k.oneOf(`${where}.kind`, a.kind, APP_ROLES);
      k.text(`${where}.name`, a.name, { required: true });
      for (const f of ['eco', 'framework', 'customEco']) k.text(`${where}.${f}`, a[f]);
      k.object(`${where}.custom`, a.custom, false);
    },
    true,
  );
  k.each('customRequirements', c.customRequirements, (where, r) => {
    k.id(`${where}.id`, r.id);
    k.text(`${where}.text`, r.text, { required: true });
    k.text(`${where}.acceptance`, r.acceptance);
  });
  for (const f of ['name', 'description']) k.text(f, c[f]);
  for (const f of ['custom', 'decisions', 'deferrals', 'requirementDetails']) k.object(f, c[f], false);
  for (const f of ['requirements', 'present']) k.list(f, c[f], false);
  k.fail();

  const given = clone(c),
    next = { ...clone(DEFAULT), ...given };
  // The example's deferral explains the example's deployment target, never the one this configuration brings.
  if (given.deploy !== undefined) next.deferrals = given.deferrals;
  const used = new Set(c.apps.map((a) => a.id).filter(Boolean));
  let n = 1;
  next.apps = c.apps.map(({ id, name, kind, eco, framework, custom, customEco }) => {
    if (!id) {
      while (used.has('a' + n)) n++;
      id = 'a' + n;
      used.add(id);
    }
    return { id, name, kind, eco, framework, custom, customEco };
  });
  for (const q of QUESTIONS) {
    if (q.multi) {
      if (!Array.isArray(next[q.id])) next[q.id] = DEFAULT[q.id];
    } else if (next[q.id] !== 'custom' && !q.opts.some((o) => o.v === next[q.id])) next[q.id] = DEFAULT[q.id];
  }
  return normalize(next);
}
