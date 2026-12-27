import { state, update } from './state.js';

/** Draws again and gives the focus, and the place in the text, back to the control that had it, when the drawing put a new one in its place. */
function keepingFocus(draw) {
  const had = document.activeElement,
    names = [...had.attributes].filter((a) => a.name.startsWith('data-')),
    { selectionStart: from, selectionEnd: to } = had;
  draw();
  if (had.isConnected || !names.length) return;
  const same = document.querySelector(
    had.localName + names.map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join(''),
  );
  if (!same) return;
  same.focus({ preventScroll: true });
  if (from != null) same.setSelectionRange(from, to);
}
/* Leaving a text field redraws what depends on it, once the focus is where it was going and not while the pointer is pressed: the button it is on would be replaced before its click arrives. */
let pressed = false,
  stale = false;
const redrawStale = () => {
  if (stale && !pressed) updated();
};
function updated(options) {
  stale = false;
  keepingFocus(() => update(options));
}
// After a touch the browser sends mousedown and mouseup again, and focus leaves the field only then.
for (const press of ['pointerdown', 'mousedown'])
  addEventListener(
    press,
    () => {
      pressed = true;
    },
    true,
  );
for (const released of ['pointerup', 'pointercancel', 'mouseup'])
  addEventListener(
    released,
    () => {
      pressed = false;
      setTimeout(redrawStale);
    },
    true,
  );

/** The tables of each root, to know which controls change the work. */
const tablesOf = new Map();
/** Read-only, the controls that change the work do nothing: they are disabled, and the styles hide the ones that show no answer. */
export function lockEdits(root) {
  if (!state.readOnly) return;
  const { edit, type, pick, enter } = tablesOf.get(root)();
  for (const el of root.querySelectorAll('button, input, textarea, select'))
    if ([edit, type, pick, enter].some((table) => find(table, el))) el.disabled = true;
}
const find = (table, el) => table && Object.keys(el.dataset).find((name) => name in table);

/**
 * What the controls inside `root` do, by the name of the data attribute each one carries. For buttons: `look` changes
 * only what is open, `edit` changes the work, `go` leads elsewhere. For fields: `type` takes the text being typed, `pick`
 * the choice of a select, `enter` the Enter key. An action gets the attribute's value and the element; what it returns, if
 * anything, runs after the page is drawn again. Read-only, only `look` and `go` work.
 */
export function bindActions(root, tables, redraw) {
  tablesOf.set(root, tables);
  const finish = (after) => {
    if (typeof after === 'function') after();
  };
  const editing = (table, el, options) => {
    const name = !state.readOnly && find(table, el);
    if (!name) return false;
    const after = table[name](el.dataset[name], el);
    updated(options);
    finish(after);
    return true;
  };
  root.addEventListener('click', (ev) => {
    const el = ev.target.closest('button'),
      t = tables();
    if (!el) return;
    const go = find(t.go, el),
      look = find(t.look, el);
    if (go) return t.go[go](el.dataset[go], el);
    if (look) {
      const after = t.look[look](el.dataset[look], el);
      keepingFocus(redraw);
      return finish(after);
    }
    editing(t.edit, el);
  });
  const isSelect = (el) => el.tagName === 'SELECT';
  root.addEventListener('input', (ev) => {
    if (!isSelect(ev.target)) editing(tables().type, ev.target, { typing: true });
  });
  root.addEventListener('change', (ev) => {
    const t = tables(),
      el = ev.target;
    if (isSelect(el)) return editing(t.pick, el);
    if (state.readOnly || !find(t.type, el)) return;
    stale = true;
    setTimeout(redrawStale);
  });
  root.addEventListener('keydown', (ev) => {
    const t = tables(),
      name = ev.key === 'Enter' && find(t.enter, ev.target);
    if (name) {
      ev.preventDefault();
      editing(t.enter, ev.target);
    }
  });
}
