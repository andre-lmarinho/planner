import { isObject } from '../shared/data.ts';
import { esc } from '../shared/text.ts';
import { byId, download, toast } from './dom.js';
import { load, loadJson, store, storeJson } from './storage.js';
import { closeEditors, keepUnreadable, ownForm, setWork, state, unreadableWork, update } from './state.js';
import { example, planOf, readWork, SOURCES, textOf, workLabel } from './work.js';

/* Other work taking the place of the one in the page: imported, linked, restored. What it replaces is kept aside once. */
const PREVIOUS_KEY = 'bootstrap-planner.previous.v1';
const previousWork = () =>
  loadJson(PREVIOUS_KEY, (w) => isObject(w) && typeof w.text === 'string' && w.source in SOURCES, null);
const PRISTINE = textOf(example());

/** The saved work of a source, unless `next` or the untouched example says the same. */
function savedApart(source, next) {
  const text = load(SOURCES[source].key);
  if (text === null) return null;
  let same;
  try {
    same = textOf(readWork({ source, text }));
  } catch {
    same = text;
  }
  return same === textOf(next) || same === PRISTINE ? null : text;
}
/** The saved work that `next` would replace, when there is something to lose. A form, or a document that brings its own, also replaces the form under the open document. */
function workAtRisk(next) {
  const brought = next.form ? { source: 'form', value: next.form } : next,
    open = load(SOURCES.document.key) !== null;
  const text = savedApart('document', next),
    form = !open || brought.source === 'form' ? savedApart('form', brought) : null;
  if (text) return { source: 'document', text, ...(form ? { form } : {}) };
  return form ? { source: 'form', text: form } : null;
}
/** Asks before `next` replaces saved work; `what` names the action. Returns what to do once it is replaced, or null when the answer is no. */
function confirmReplace(next, what) {
  const lost = workAtRisk(next);
  if (
    lost &&
    what &&
    !confirm(
      `${what} replaces the ${workLabel(lost)} saved in this browser.\n\nA copy of it is kept, and you can restore it afterwards.`,
    )
  ) {
    toast('Nothing replaced: your work is as it was');
    return null;
  }
  return () => {
    if (lost) keepPrevious(lost);
  };
}
function keepPrevious(work) {
  storeJson(PREVIOUS_KEY, work);
  drawPrevious();
}

/**
 * Puts `next` in place of the current work and says whether it did. When it cannot be planned or drawn, the current work
 * stays as it was. `asking` names the action in the question asked when saved work would be lost; without it nothing is
 * asked. `loses`: false when the saved work stays under its own key. `readOnly`: only to look at, from the repository
 * `origin` if it came from one; nothing is saved, so nothing is lost.
 */
export function replaceWork(next, { message, asking, loses = true, readOnly = false, origin = null } = {}) {
  const replaced = readOnly || !loses ? () => {} : confirmReplace(next, asking);
  if (!replaced) return false;
  const before = { config: state.config, doc: state.doc, readOnly: state.readOnly, origin: state.origin };
  try {
    planOf(next);
    // Under an own document goes the own form, not the one of a link that was only looked at.
    setWork(state.readOnly && !readOnly ? { form: ownForm(), ...next } : next);
    Object.assign(state, { readOnly, origin });
    closeEditors();
    update();
  } catch (e) {
    Object.assign(state, before);
    update();
    toast(`Could not open it: ${e.message}`);
    return false;
  }
  replaced();
  if (next.form) store(SOURCES.form.key, textOf({ source: 'form', value: next.form }));
  if (message) toast(message);
  return true;
}

const savedBar = byId('savedbar'),
  previousBar = byId('prevbar');
export function drawUnreadable() {
  const list = unreadableWork(),
    last = list.at(-1);
  savedBar.hidden = !last;
  if (last)
    savedBar.innerHTML = `<span>The ${esc(last.what)} saved in this browser could not be read, so the form opened instead: <b>${esc(last.error)}</b>. It is kept here: download it, fix it and import it.${list.length > 1 ? ` (${list.length} kept)` : ''}</span>
    <button class="btn sm" data-savedget="1">Download it</button><button class="btn sm ghost" data-saveddrop="1">Discard</button>`;
}
savedBar.addEventListener('click', (ev) => {
  const b = ev.target.closest('button'),
    list = unreadableWork(),
    last = list.at(-1);
  if (!b || !last) return drawUnreadable();
  if (b.dataset.savedget)
    return download(
      last.what === SOURCES.document.what ? 'unreadable-architecture.json' : 'unreadable-configuration.json',
      last.text,
      'application/json',
    );
  if (!confirm(`Discard the unreadable ${last.what} saved in this browser? This cannot be undone.`)) return;
  keepUnreadable(list.slice(0, -1));
  drawUnreadable();
});

export function drawPrevious() {
  const work = state.readOnly ? null : previousWork();
  previousBar.hidden = !work;
  if (work)
    previousBar.innerHTML = `<span>The ${esc(workLabel(work))} you replaced ${work.form ? 'are' : 'is'} kept.</span><button class="btn sm" data-prevrestore="1">Restore it</button><button class="btn sm ghost" data-prevforget="1">Forget it</button>`;
}
previousBar.addEventListener('click', (ev) => {
  const b = ev.target.closest('button'),
    work = previousWork();
  if (!b || !work) return drawPrevious();
  if (b.dataset.prevforget) {
    if (confirm(`Forget the ${workLabel(work)}? This cannot be undone.`)) {
      store(PREVIOUS_KEY, null);
      drawPrevious();
    }
    return;
  }
  let next;
  try {
    next = readWork(work);
  } catch (e) {
    return toast(`The kept copy cannot be read: ${e.message}`);
  }
  // Restoring swaps: what is open now becomes the kept copy, so nothing is lost and nothing needs asking.
  store(PREVIOUS_KEY, null);
  if (!replaceWork(next, { message: `Restored the ${workLabel(work)}` })) return keepPrevious(work);
  drawPrevious();
});
byId('btnReset').addEventListener('click', () =>
  replaceWork(example(), { message: 'Example restored', asking: 'Restoring the example' }),
);
