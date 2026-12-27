import { STRATEGIES } from '../form/strategies.js';
import { load, loadJson, store, storeJson } from './storage.js';
import { example, planOf, readWork, SOURCES, textOf } from './work.js';

/* Saved work this version cannot read is moved here, never deleted: the page opens the form and offers it for download. */
const UNREADABLE_KEY = 'bootstrap-planner.unreadable.v1';
export const unreadableWork = () => loadJson(UNREADABLE_KEY, Array.isArray, []);
export const keepUnreadable = (list) => (list.length ? storeJson(UNREADABLE_KEY, list) : store(UNREADABLE_KEY, null));

/** The saved work of a source, or null; work that cannot be planned counts as unreadable too. */
function readSaved(source) {
  const text = load(SOURCES[source].key);
  if (text === null) return null;
  try {
    const work = readWork({ source, text });
    planOf(work);
    return work.value;
  } catch (e) {
    const list = unreadableWork();
    if (!list.some((x) => x.text === text))
      keepUnreadable([...list, { what: SOURCES[source].what, error: e.message, text }]);
    return null;
  }
}

/** No editor open and no draft. */
const noEditors = () => ({
  reqEdit: null,
  decEdit: null,
  justify: null,
  proposal: null,
  removal: null,
  connection: {},
});

const HASH = new URLSearchParams(location.hash.slice(1));
/** The form saved in this browser, or the example. */
export const ownForm = () => readSaved('form') || example().value;
const config = ownForm(),
  doc = readSaved('document');
if (STRATEGIES[HASH.get('strategy')]) config.strategy = HASH.get('strategy');

export const state = {
  /** The form's configuration; it stays while a document is open, and going back to the form returns to it. */
  config,
  /** The open architecture document, or null when the form is open. */
  doc,
  plan: null,
  /** A read-only view of a link: nothing is edited and nothing is saved in this browser. */
  readOnly: false,
  /** The repository a read-only view came from: {owner, repo, ref, path}. */
  origin: null,
  ui: {
    lens: ['plan', 'flow', 'system'].find((l) => HASH.has(l)) || 'arch',
    flow: HASH.get('flow') || 'request',
    open: HASH.get('open') || 'product',
    issuesOpen: false,
    ...noEditors(),
  },
  get source() {
    return this.doc ? 'document' : 'form';
  },
};
export const currentWork = () => ({ source: state.source, value: state.doc || state.config });
/** A document opens over the form, which stays; `form` brings the form it was kept with. */
export function setWork({ source, value, form = state.config }) {
  state.config = source === 'form' ? value : form;
  state.doc = source === 'document' ? value : null;
}
/** Closes the editors and drafts that are about the work being left. */
export const closeEditors = () => Object.assign(state.ui, noEditors());
/** Whether the page presents an architecture document, read-only, instead of editing it. */
export const isPresenting = () => state.readOnly && state.source === 'document';

let render = () => {};
export const onUpdate = (fn) => {
  render = fn;
};

/** Plans the work again, draws it and saves it. `typing`: a text field is being typed in, so it must stay in place. */
export function update({ typing = false } = {}) {
  state.plan = planOf(currentWork());
  if (!state.doc) state.config = state.plan.config;
  render({ typing });
  // Saved after drawing, so work that breaks the page never replaces good work.
  if (state.readOnly) return;
  store(SOURCES[state.source].key, textOf(currentWork()));
  if (!state.doc) store(SOURCES.document.key, null);
}
