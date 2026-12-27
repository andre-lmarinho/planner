import { applyFix, fixesFor } from '../../model/edit.ts';
import { bindActions, lockEdits } from '../actions.js';
import { byId, toast } from '../dom.js';
import { isPanelOpen, togglePanel } from '../panels.js';
import { state } from '../state.js';
import { documentRail } from './document-rail.js';
import { formRail } from './form-rail.js';

/* The panel on the left: the form, or the open document. */
const root = byId('rail');
const rail = () => (state.source === 'document' ? documentRail : formRail);

export function drawRail({ typing = false } = {}) {
  if (typing) return rail().whileTyping(root);
  const top = root.scrollTop;
  root.innerHTML = rail().html();
  root.scrollTop = top;
  byId('dockRailCount').textContent = rail().count();
  lockEdits(root);
}

/** Opens a section of the form and brings one of its questions, or applications, into view. */
export function openQuestion(section, key) {
  if (!isPanelOpen('rail')) togglePanel('rail');
  state.ui.open = section;
  drawRail();
  requestAnimationFrame(() => {
    const el = key
      ? root.querySelector(`[data-app="${key}"]`) || root.querySelector(`[data-qq="${key}"]`)
      : root.querySelector(`[data-sec="${section}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
  });
}

export function applyFixAt(index, el) {
  const fix = fixesFor(state.doc, el.dataset.fixpiece)[index],
    choice = el.parentElement.querySelector('[data-fixchoice]');
  const done = fix && applyFix(state.doc, fix, choice ? choice.value : undefined);
  return () =>
    toast(
      !done
        ? 'That fix cannot be applied'
        : fix.type === 'connect-app'
          ? 'Connection proposed'
          : `${fix.adds} proposed with the same decision`,
    );
}

const linked = (id) => state.plan.doc.requirements.find((r) => r.id === id).pieces || [];
function addRequirement() {
  const field = () => root.querySelector('[data-newreq]'),
    text = field().value.trim();
  if (text) state.ui.reqEdit = rail().addRequirement(text);
  return () => field().focus();
}
/** What both rails share: a requirement is edited the same way in the form and in a document. */
const shared = {
  look: {
    rqedit: (id) => {
      state.ui.reqEdit = state.ui.reqEdit === id ? null : id;
    },
  },
  go: { collapse: (which) => togglePanel(which), go: (section, { dataset }) => openQuestion(section, dataset.gk) },
  edit: {
    rqpri: (id, { dataset }) => rail().editRequirement(id, { priority: dataset.v }),
    rqunlink: (id, { dataset }) => rail().editRequirement(id, { pieces: linked(id).filter((x) => x !== dataset.v) }),
    addreq: addRequirement,
    fix: applyFixAt,
  },
  type: { rqacc: (id, el) => rail().editRequirement(id, { acceptance: el.value }) },
  pick: { rqlink: (id, el) => rail().editRequirement(id, { pieces: [...linked(id), el.value] }) },
  enter: { newreq: addRequirement },
};
bindActions(
  root,
  () => Object.fromEntries(Object.entries(shared).map(([kind, table]) => [kind, { ...table, ...rail()[kind] }])),
  drawRail,
);
