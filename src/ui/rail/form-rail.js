import { ECOSYSTEMS } from '../../catalog/ecosystems.js';
import { REQUIREMENTS } from '../../catalog/requirements.ts';
import { ROLES } from '../../catalog/roles.js';
import { ecosForRole, frameworksFor, T } from '../../catalog/tech.ts';
import { nameOf } from '../../form/answers.js';
import { freeRequirementId } from '../../form/document.ts';
import { mainEco } from '../../form/predicates.js';
import { applicable, availableOpts, Q_BY_ID, QUESTIONS } from '../../form/questions.js';
import { CATEGORIES, GROUPS, SECTIONS } from '../../form/sections.js';
import { STRATEGIES } from '../../form/strategies.js';
import { sortedDocument } from '../../model/document.ts';
import { planFromDocument } from '../../model/plan.ts';
import { esc, uniqueName } from '../../shared/text.ts';
import { collapseRail, plural } from '../html.js';
import { ecoIcon, iconHTML, otherIcon } from '../icons.js';
import { replaceWork } from '../replace.js';
import { state } from '../state.js';
import { newRequirement, requirementBlock, requirementTag } from './requirements.js';

/* The form in the rail: one section open at a time, each a list of questions. */
const answer = (value, c) => (typeof value === 'function' ? value(c) : value);
const optionLabel = (o, c) => answer(o.label, c) || nameOf(o.v);
const gapsOf = (id) => state.plan.an.gaps.filter((g) => g.s === id),
  errorsOf = (id) => state.plan.errs.filter((x) => x.s === id);
const statusOf = (id) => (errorsOf(id).length ? 'bad' : gapsOf(id).length ? 'warn' : 'ok');
const resolved = () => `${SECTIONS.filter((s) => statusOf(s.id) === 'ok').length}/${SECTIONS.length}`;

function optionHTML(q, o, c) {
  const on = q.multi ? c[q.id].includes(o.v) : c[q.id] === o.v,
    icon = o.v === 'custom' ? otherIcon() : iconHTML(answer(o.icon, c) || o.v);
  const cls = { none: 'none', undecided: 'undec', custom: 'custom' }[o.v] || '';
  return `<button class="opt ${on ? 'on' : ''} ${cls} ${q.multi ? 'multi' : ''}" style="--c:${CATEGORIES[q.cat || 'found'].color}" data-${q.multi ? 'mq' : 'q'}="${q.id}" data-v="${o.v}"><b>${icon}<span>${esc(optionLabel(o, c))}</span></b><small>${esc(answer(o.desc, c) || T(o.v).desc || '')}</small></button>`;
}
function customFields(attr, id, typed = {}, hint) {
  return `<div class="custom-form"><div class="cf-h">Not in the catalog? Describe the solution. It goes into the prompt as a confirmed choice, with an instruction to verify it before use.</div>
    <input class="field sm" ${attr}="${esc(id)}" data-cf="name" placeholder="${esc(hint)}" value="${esc(typed.name || '')}" spellcheck="false">
    <input class="field sm" ${attr}="${esc(id)}" data-cf="docs" placeholder="Documentation URL (optional)" value="${esc(typed.docs || '')}" spellcheck="false"></div>`;
}
const questionHTML = (q, c) =>
  `<div class="q" data-qq="${q.id}"><div class="q-l"><span>${q.eco ? iconHTML(q.eco) : ''}${q.label}${q.multi ? ' <i style="color:var(--dim);font-style:normal">(several)</i>' : ''}</span><span>${q.id}</span></div>${q.hint ? `<div class="q-h">${q.hint}</div>` : ''}<div class="opts">${availableOpts(
    q,
    c,
  )
    .map((o) => optionHTML(q, o, c))
    .join(
      '',
    )}</div>${c[q.id] === 'custom' ? customFields('data-custom', q.id, c.custom[q.id], 'Solution name') : ''}</div>`;

function productHTML(c) {
  const inPlan = (id) => state.plan.doc.requirements.find((r) => r.id === id);
  const catalog = REQUIREMENTS.map((r) => {
    const on = inPlan(r.id);
    return `<div class="rq"><button class="req ${on ? 'on' : ''}" data-req="${r.id}"><span class="box"></span><span>${r.label}</span>${on ? requirementTag(on) : ''}</button>${on ? requirementBlock(on) : ''}</div>`;
  });
  const free = c.customRequirements.map((r) => {
    const on = inPlan(freeRequirementId(r.id));
    return `<div class="rq"><div class="req on free"><span class="box"></span><span>${esc(r.text)}</span>${requirementTag(on)}<button class="x" data-rmreq="${esc(r.id)}" title="Remove">✕</button></div>${requirementBlock(on)}</div>`;
  });
  return `<div class="q"><div class="q-l"><span>Project name</span></div><input class="field" data-text="name" value="${esc(c.name)}"></div>
    <div class="q"><div class="q-l"><span>Description</span></div><textarea class="field" rows="2" data-text="description">${esc(c.description)}</textarea></div>
    <div class="q" data-qq="reqs"><div class="q-l"><span>Business requirements</span><span>→ shape the map</span></div><div class="reqs">${[...catalog, ...free].join('')}</div>${newRequirement('Your own requirement (e.g. export reports as PDF)')}</div>`;
}
function appHTML(a) {
  const id = esc(a.id),
    { label, color } = ROLES[a.kind];
  const languages = ecosForRole(a.kind).map(
    (eco) =>
      `<button class="${a.eco === eco ? 'on' : ''} ${eco === 'other' ? 'customb' : ''}" data-eco="${id}" data-v="${eco}" title="${esc(ECOSYSTEMS[eco].hint || ECOSYSTEMS[eco].label)}">${ecoIcon(eco)}${ECOSYSTEMS[eco].label}</button>`,
  );
  const frameworks = frameworksFor(a.kind, a.eco).map(
    (f) =>
      `<button class="${a.framework === f ? 'on' : ''}" data-fw="${id}" data-v="${f}">${iconHTML(f)}${nameOf(f)}</button>`,
  );
  return `<div class="approw" data-app="${id}"><div class="approw-h"><span class="kind" style="--kc:${color}">${label}</span><input data-appname="${id}" value="${esc(a.name)}" spellcheck="false" aria-label="Application name"><button class="x" data-rm="${id}" title="Remove">✕</button></div>
        <div class="sublabel">Language</div><div class="seg">${languages.join('')}</div>
        ${a.eco === 'other' ? `<input class="field sm" data-appeco="${id}" placeholder="Which language? (e.g. Elixir, Swift, C++)" value="${esc(a.customEco || '')}" spellcheck="false">` : ''}
        <div class="sublabel">Framework</div><div class="seg">${frameworks.join('')}<button class="customb ${a.framework === 'custom' ? 'on' : ''}" data-fw="${id}" data-v="custom">${otherIcon()}Other</button></div>
        ${a.framework === 'custom' ? customFields('data-appcustom', a.id, a.custom, 'Framework name (e.g. Phoenix)') : ''}</div>`;
}
const appsHTML = (c) =>
  `<div class="appl q" data-qq="apps">${c.apps.map(appHTML).join('')}</div><div class="addrow">${Object.entries(ROLES)
    .map(([role, r]) => `<button data-add="${role}">+ ${r.label}</button>`)
    .join('')}</div>`;

const box = (x, y, w, h, color) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="none" stroke="${color}" stroke-width="1.4"/>`;
const joint = (x1, x2, y) => `<path d="M${x1} ${y}H${x2}" stroke="#5b6372" stroke-width="1.2"/>`;
const STRATEGY_ICONS = {
  single:
    box(4, 4, 66, 32, '#ebe8e1') +
    [0, 1, 2, 3]
      .map((i) => `<rect x="${10 + i * 15}" y="14" width="10" height="12" rx="2" fill="#7aa7ff55"/>`)
      .join(''),
  'per-tech':
    ['#4fd1b5', '#7aa7ff', '#c39bff', '#ff7eb6', '#ff9f5a']
      .map((color, i) => box(2 + i * 14.5, 13, 10, 14, color))
      .join('') + [0, 1, 2, 3].map((i) => joint(12 + i * 14.5, 16.5 + i * 14.5, 20)).join(''),
  grouped:
    box(2, 12, 18, 16, '#4fd1b5') +
    box(28, 4, 18, 14, '#7aa7ff') +
    box(28, 22, 18, 14, '#ff7eb6') +
    box(54, 12, 18, 16, '#b6e35a') +
    joint(20, 28, 11) +
    joint(20, 28, 29) +
    joint(46, 54, 11) +
    joint(46, 54, 29),
};
function strategyHTML(c) {
  const { prs } = state.plan.order;
  return `<div class="q strat" data-qq="strategy">${Object.entries(STRATEGIES)
    .map(
      ([id, s]) =>
        `<button class="opt ${c.strategy === id ? 'on' : ''}" style="--c:#ebe8e1" data-strat="${id}"><svg viewBox="0 0 74 40">${STRATEGY_ICONS[id]}</svg><span><b>${s.label}</b><small>${s.desc}</small></span></button>`,
    )
    .join('')}</div>
    <div class="issue info">↳ Always <b>&nbsp;1 prompt&nbsp;</b>, with ${plural(prs.length, 'PR')} described inside it.</div>`;
}
/** What an existing repository already has: what is marked is context, the rest becomes PRs. */
function presentHTML() {
  const { units, present } = state.plan;
  const groups = Object.entries(CATEGORIES)
    .map(([cat, { label, color }]) => ({ label, color, units: units.filter((u) => u.cat === cat) }))
    .filter((g) => g.units.length);
  return `<div class="q" data-qq="present"><div class="q-l"><span>Already in the repository</span><span>${present.size} of ${units.length}</span></div>
    <div class="q-h">Mark what the repository already has. Only the rest becomes PRs; what is marked goes into the prompt as context, not to rebuild.</div>
    <div class="dact"><button class="btn sm" data-presentall="1">Mark all</button><button class="btn sm ghost" data-presentnone="1">Clear</button></div>
    ${groups.map((g) => `<div class="pgroup"><span class="rql" style="color:${g.color}">${g.label}</span><div class="opts">${g.units.map((u) => `<button class="opt sm ${present.has(u.id) ? 'on' : ''}" style="--c:${g.color}" data-present="${esc(u.id)}" aria-pressed="${present.has(u.id)}">${iconHTML(u.tech || u.eco)}<span><b>${esc(u.label)}</b></span></button>`).join('')}</div></div>`).join('')}
  </div>`;
}

const summary = (q, c) => {
  const label = (v) => {
    const typed = v === 'custom' && (c.custom[q.id] || {}).name;
    return (
      typed ||
      (v === 'custom'
        ? 'Other'
        : optionLabel(
            q.opts.find((o) => o.v === v),
            c,
          ))
    );
  };
  return q.multi ? c[q.id].map(label).join('+') || '—' : label(c[q.id]);
};
/** The sections that are more than questions: what goes before and after them, and the line that sums the section up. */
const OWN = {
  product: {
    before: productHTML,
    line: (c) => `${c.name} · ${c.requirements.length + c.customRequirements.length} requirements`,
  },
  repo: { after: (c) => (c.repoType === 'existing' ? presentHTML() : '') },
  apps: {
    before: appsHTML,
    line: (c) =>
      c.apps
        .map((a) => `${a.name}:${a.framework === 'custom' ? (a.custom || {}).name || 'other' : nameOf(a.framework)}`)
        .join(' · ') || 'none',
  },
  strategy: {
    before: strategyHTML,
    line: (c) => `${STRATEGIES[c.strategy].label} · ${state.plan.order.prs.length} PR`,
  },
};
function sectionLine(id) {
  const c = state.config,
    { line } = OWN[id] || {};
  return line
    ? line(c)
    : QUESTIONS.filter((q) => q.s === id && applicable(q, c))
        .map((q) => summary(q, c))
        .join(' · ') || 'does not apply to these apps';
}
function sectionBody({ id, why }) {
  const c = state.config,
    { before, after } = OWN[id] || {},
    all = QUESTIONS.filter((q) => q.s === id),
    asked = all.filter((q) => applicable(q, c));
  return [
    why ? `<p class="sec-why">${why}</p>` : '',
    before ? before(c) : '',
    ...asked.map((q) => questionHTML(q, c)),
    all.length && !asked.length
      ? '<div class="issue info">Nothing here applies to the current applications.</div>'
      : '',
    after ? after(c) : '',
    ...errorsOf(id).map(
      (x) =>
        `<div class="issue bad">⛔ <span>${esc(x.msg)}${x.fix && x.fix.s !== id ? ` <button data-go="${x.fix.s}" data-gk="${esc(x.fix.k || '')}">resolve →</button>` : ''}</span></div>`,
    ),
    ...gapsOf(id).map((g) => `<div class="issue warn">◌ <span><b>${g.label}:</b> ${g.hint}</span></div>`),
  ].join('');
}
/** The way from the form to the decisions: the same configuration as an architecture document, with what changes on the way. */
function toDocumentHTML() {
  const { unplanned, prs, prompt, doc } = state.plan,
    asDocument = prompt && planFromDocument(doc).prs;
  return `<div class="todoc"><b>Decide on the architecture</b>
    <p>Open this configuration as an architecture document, to propose, defer or reject pieces and compare them. The form stays saved: <i>Back to the form</i> returns to it.</p>
    ${asDocument && asDocument.length !== prs.length ? `<p class="muted">The form groups the work into ${plural(prs.length, 'PR')}; the document plans one PR per change, so it has ${asDocument.length}.</p>` : ''}
    ${unplanned.length ? `<p class="warnline">Not carried to the document: ${esc(unplanned.map((u) => u.label).join(', '))}. They are no piece of it, so the document cannot plan them: mark them as already in the repository, or build them with the form's prompt.</p>` : ''}
    <button class="btn" data-todoc="1">Open the decisions</button></div>`;
}
function html() {
  return `<div class="rail-head"><h2>Decisions</h2><span>${resolved()} resolved</span>${collapseRail('Hide decisions ( [ )')}</div>${SECTIONS.map(
    (s, i) => {
      const glue = s.group === 'glue' ? 'glue' : '',
        open = state.ui.open === s.id;
      return `${i && SECTIONS[i - 1].group === s.group ? '' : `<div class="grp ${glue}">${GROUPS[s.group]}</div>`}<div class="sec ${open ? 'open' : ''} ${glue}" data-sec="${s.id}">
      <button class="sec-h" data-toggle="${s.id}"><span class="sec-n">${i + 1}</span><span style="min-width:0"><span class="sec-t">${s.label}</span><span class="sec-s">${esc(sectionLine(s.id))}</span></span><span class="dot ${statusOf(s.id)}"></span></button>
      <div class="sec-b">${open ? sectionBody(s) : ''}</div></div>`;
    },
  ).join('')}${toDocumentHTML()}`;
}
/** While a field is typed in, only the line and the status of each section change. */
function whileTyping(root) {
  root.querySelectorAll('.sec').forEach((el) => {
    el.querySelector('.sec-s').textContent = sectionLine(el.dataset.sec);
    el.querySelector('.dot').className = 'dot ' + statusOf(el.dataset.sec);
  });
}

/** Where the form decides what a node of the map shows: its section and question. */
export function placeOf(id) {
  const { units, an } = state.plan,
    unit = units.find((u) => u.id === id),
    gap = an.gaps.find((g) => g.id === id);
  if (unit) return unit.app ? ['apps', unit.app.id] : unit.q ? [Q_BY_ID[unit.q].s, unit.q] : ['apps', 'apps'];
  if (gap) return [gap.s, gap.q || (gap.s === 'apps' ? 'apps' : 'reqs')];
  return ['product', 'reqs'];
}

const appById = (id) => state.config.apps.find((a) => a.id === id);
const toggled = (list = [], v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const nextId = (prefix, items) => prefix + (1 + Math.max(0, ...items.map((x) => +x.id.replace(/\D/g, '') || 0)));
function addApp(kind) {
  const c = state.config,
    sibling = c.apps.find((a) => a.kind === kind);
  const eco = kind === 'worker' ? mainEco(c) : kind !== 'mobile' && sibling ? sibling.eco : 'ts';
  if (c.layout === 'single' && c.apps.length) c.layout = 'monorepo';
  c.apps.push({
    id: nextId('a', c.apps),
    name: uniqueName(
      ROLES[kind].name,
      c.apps.map((a) => a.name),
    ),
    kind,
    eco,
    framework: frameworksFor(kind, eco)[0] || 'custom',
  });
}
function removeApp(id) {
  const c = state.config,
    { pieceOf } = state.plan,
    ref = 'app:' + id,
    name = pieceOf(ref);
  c.apps = c.apps.filter((a) => a.id !== id);
  if (c.present) c.present = c.present.filter((x) => x !== ref);
  if (c.decisions) delete c.decisions[ref];
  // A requirement that depended on it goes on saying so, by the name it had.
  for (const r of c.customRequirements) if (r.pieces) r.pieces = r.pieces.map((x) => (x === ref ? name : x));
}

export const formRail = {
  html,
  whileTyping,
  count: resolved,
  look: {
    toggle: (id) => {
      state.ui.open = state.ui.open === id ? null : id;
    },
  },
  go: {},
  edit: {
    q: (id, { dataset }) => {
      state.config[id] = dataset.v;
    },
    mq: (id, { dataset }) => {
      state.config[id] = toggled(state.config[id], dataset.v);
    },
    req: (id) => {
      state.config.requirements = toggled(state.config.requirements, id);
    },
    rmreq: (id) => {
      state.config.customRequirements = state.config.customRequirements.filter((r) => r.id !== id);
    },
    add: addApp,
    rm: removeApp,
    eco: (id, { dataset }) => {
      const a = appById(id);
      a.eco = dataset.v;
      a.framework = frameworksFor(a.kind, a.eco)[0] || 'custom';
    },
    fw: (id, { dataset }) => {
      appById(id).framework = dataset.v;
    },
    strat: (id) => {
      state.config.strategy = id;
      state.ui.lens = 'plan';
    },
    present: (id) => {
      state.config.present = toggled(state.config.present, id);
    },
    presentall: () => {
      state.config.present = state.plan.units.map((u) => u.id);
    },
    presentnone: () => {
      state.config.present = [];
    },
    // The form stays saved under its own key, so opening the document replaces nothing.
    todoc: () => () =>
      replaceWork(
        { source: 'document', value: structuredClone(sortedDocument(state.plan.doc)) },
        { message: 'Opened as an architecture document', loses: false },
      ),
  },
  type: {
    text: (field, el) => {
      state.config[field] = el.value;
    },
    appname: (id, el) => {
      appById(id).name = el.value.trim().toLowerCase();
    },
    appeco: (id, el) => {
      appById(id).customEco = el.value;
    },
    custom: (id, el) => {
      state.config.custom[id] = { ...state.config.custom[id], [el.dataset.cf]: el.value };
    },
    appcustom: (id, el) => {
      const a = appById(id);
      a.custom = { ...a.custom, [el.dataset.cf]: el.value };
    },
  },
  pick: {},
  /** Changes a requirement of the document: the catalog's keep what differs apart, the free ones carry it. */
  editRequirement(id, patch) {
    const c = state.config,
      free = c.customRequirements.find((r) => freeRequirementId(r.id) === id);
    if (free) Object.assign(free, patch, patch.pieces && { pieces: patch.pieces.map(state.plan.refOf) });
    else c.requirementDetails = { ...c.requirementDetails, [id]: { ...(c.requirementDetails || {})[id], ...patch } };
  },
  addRequirement(text) {
    const id = nextId('r', state.config.customRequirements);
    state.config.customRequirements.push({ id, text });
    return freeRequirementId(id);
  },
};
