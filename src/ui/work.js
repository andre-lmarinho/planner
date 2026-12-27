import { normalize } from '../form/configuration.js';
import { DEFAULT } from '../form/defaults.js';
import { readConfig } from '../form/input.js';
import { planFromConfig } from '../form/plan.ts';
import { planFromDocument } from '../model/plan.ts';
import { parseDocument, serialize } from '../model/serialize.ts';

/*
 * The work open in the page is `{source, value}`: a configuration of the form or an architecture document.
 * Saved, linked or kept aside it is `{source, text}`. A document kept aside may carry the text of the `form` under it.
 */
export const SOURCES = {
  form: {
    key: 'bootstrap-planner.config.v3',
    what: 'configuration',
    noun: 'configuration',
    linkKind: 'config',
    read: (text) => readConfig(JSON.parse(text)),
    write: JSON.stringify,
    plan: planFromConfig,
    nameIn: (c) => c.name || 'unnamed',
  },
  document: {
    key: 'bootstrap-planner.document.v1',
    what: 'document',
    noun: 'architecture',
    linkKind: 'doc',
    read: parseDocument,
    write: serialize,
    plan: planFromDocument,
    nameIn: (d) => d.project.name,
  },
};
export const textOf = (work) => SOURCES[work.source].write(work.value);
export const readWork = ({ source, text, form }) => ({
  source,
  value: SOURCES[source].read(text),
  ...(form ? { form: SOURCES.form.read(form) } : {}),
});
export const planOf = (work) => SOURCES[work.source].plan(work.value);

/** "architecture “acme”", for a sentence about work that is only text. */
export function workLabel({ source, text, form }) {
  const { noun, nameIn } = SOURCES[source];
  let label = `saved ${noun}`;
  try {
    label = `${noun} “${nameIn(JSON.parse(text))}”`;
  } catch {
    /* named without its name */
  }
  return form ? `${label} and the ${workLabel({ source: 'form', text: form })}` : label;
}

export const example = () => ({ source: 'form', value: normalize(DEFAULT) });
