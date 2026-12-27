import { fingerprint } from '../form/prompt.js';
import { describeIssue } from '../model/messages.ts';
import { documentFingerprint } from '../model/serialize.ts';
import { esc } from '../shared/text.ts';
import { bindActions, lockEdits } from './actions.js';
import { byId, leftFor, toast } from './dom.js';
import { light, lightPrompt, showPiece } from './map/map.js';
import { isPanelOpen } from './panels.js';
import { fixesHTML } from './rail/decisions.js';
import { applyFixAt, openQuestion } from './rail/rail.js';
import { state } from './state.js';

/* The prompt, or what still stops it. */
const body = byId('promptBody'),
  meta = byId('promptMeta'),
  badge = byId('oneBadge');

const inline = (s) =>
  s
    .replace(/`([^`]+)`/g, '<code>`$1`</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>**$1**</strong>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>*$2*</em>')
    .replace(/(https:\/\/[^\s)<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
/** A line of Markdown with its marks kept, only styled. */
function lineHTML(line) {
  const s = esc(line),
    heading = s.match(/^(#{1,4}) (.*)$/);
  if (heading) return `<span class="h${heading[1].length}"><span class="hm">${heading[1]} </span>${heading[2]}</span>`;
  if (s.startsWith('&gt; ')) return `<span class="qt">${s}</span>`;
  if (s.startsWith('|')) return `<span class="tbl">${inline(s)}</span>`;
  return inline(
    s
      .replace(/^(\s*)- \[x\]/, '$1<span class="bul">-</span> <span class="chk">[x]</span>')
      .replace(/^(\s*)- \[ \]/, '$1<span class="bul">-</span> <span class="unchk">[ ]</span>')
      .replace(/^(\s*)- /, '$1<span class="bul">-</span> ')
      .replace(/^(\d+)\. /, '<span class="bul">$1.</span> '),
  );
}
function blocksHTML(blocks) {
  let fenced = false;
  const html = (line) => {
    const mark = line.startsWith('```'),
      inside = fenced || mark;
    if (mark) fenced = !fenced;
    return inside ? `<span class="fence">${esc(line)}</span>` : lineHTML(line);
  };
  return blocks
    .map(
      (b) =>
        `<div class="pb"${b.refs.length ? ` data-refs="${esc(b.refs.join(' '))}"` : ''}>${b.text.split('\n').map(html).join('\n') || ' '}</div>`,
    )
    .join('');
}

/** A deployment target nobody decided: choose one, or defer it with a reason and a condition. */
function deferralHTML(issue) {
  const { reason = '', condition = '' } = (state.config.deferrals && state.config.deferrals.deploy) || {};
  return `<div class="deferblock"><button data-go="delivery" data-gk="deploy">→ ${esc(describeIssue(issue, state.plan.doc))}</button>
    <div class="deferform"><span class="rql">Or defer it</span>
      <input class="field sm" data-defer="reason" value="${esc(reason)}" placeholder="Why not now (e.g. hosting is chosen after the first version)">
      <input class="field sm" data-defer="condition" value="${esc(condition)}" placeholder="Reopen when (e.g. the first version is ready for users)">
      <button class="btn sm" data-defersave="1">Defer the decision</button></div></div>`;
}
function blockerHTML(issue) {
  const { doc } = state.plan,
    id = issue.refs[0];
  if (issue.code === 'decision.deploy-undecided') return deferralHTML(issue);
  const fixes =
    state.source === 'document' && issue.code === 'piece.requires-unmet'
      ? `<div class="fixes">${fixesHTML(doc, id)}</div>`
      : '';
  return `<button data-ref="${esc(id)}">→ ${esc(describeIssue(issue, doc))}</button>${fixes}`;
}
function errorHTML(error) {
  const { s, k } = error.fix || error;
  return `<button data-go="${esc(s)}" data-gk="${esc(k || '')}">→ ${esc(error.msg)}</button>`;
}
function drawBlocked() {
  const { errs = [], blockers } = state.plan,
    items = errs.length ? errs.map(errorHTML) : blockers.map(blockerHTML);
  body.innerHTML = `<div class="blocked"><h3>The prompt is waiting on ${items.length} fix${items.length > 1 ? 'es' : ''}</h3>${errs.length ? 'The configuration does not produce a prompt yet.' : 'The architecture does not hold yet: nothing is generated while something blocks.'} Resolve:${items.join('')}</div>`;
  lockEdits(body);
  meta.innerHTML = `<span style="color:var(--err)">${errs.length ? 'blocked by validation' : 'blocked by the architecture rules'}</span>`;
}
export function drawPrompt() {
  const { prompt, prs, doc } = state.plan;
  badge.style.opacity = prompt ? 1 : 0.3;
  if (!prompt) return drawBlocked();
  body.innerHTML = blocksHTML(prompt.blocks);
  meta.innerHTML = `<span><b>${prs.length}</b> PR${prs.length === 1 ? '' : 's'} inside</span><span><b>${prompt.text.split('\n').length}</b> lines</span><span>~<b>${Math.round(prompt.text.length / 4).toLocaleString('en-US')}</b> tokens</span><span>#${state.source === 'document' ? documentFingerprint(doc) : fingerprint(state.config)}</span>`;
}

let scrolling = null;
/** Marks the blocks that talk about some ids and scrolls to the first. Blocks about many things at once are left out unless `wide`. */
export function markPrompt(ids, wide = false) {
  clearTimeout(scrolling);
  body.querySelectorAll('.pb.hl').forEach((x) => x.classList.remove('hl'));
  if (!ids || !isPanelOpen('prompt')) return;
  const hits = [...body.querySelectorAll('.pb[data-refs]')].filter((b) => {
    const refs = b.dataset.refs.split(' ');
    return refs.some((r) => ids.includes(r)) && (wide || refs.length <= 6);
  });
  hits.forEach((x) => x.classList.add('hl'));
  const first = hits.find((h) => /^(### |#### |- \*\*|\d+\. \*\*)/.test(h.textContent)) || hits[0];
  if (first) scrolling = setTimeout(() => first.scrollIntoView({ block: 'center', behavior: 'smooth' }), 350);
}

function saveDeferral() {
  const typed = (field) => body.querySelector(`[data-defer="${field}"]`).value.trim(),
    reason = typed('reason'),
    condition = typed('condition');
  if (!reason || !condition) return () => toast('A deferral needs both a reason and a condition to reopen it');
  state.config.deferrals = { deploy: { reason, condition } };
  return () => toast('Decision deferred');
}
const BLOCK = '.pb[data-refs]';
body.addEventListener('mouseover', (ev) => {
  const b = ev.target.closest(BLOCK);
  if (b) lightPrompt(b.dataset.refs.split(' '));
});
body.addEventListener('mouseout', (ev) => {
  if (!leftFor(ev, BLOCK)) light(null);
});
bindActions(body, () => ({
  go: { go: (section, { dataset }) => openQuestion(section, dataset.gk), ref: showPiece },
  edit: { defersave: saveDeferral, fix: applyFixAt },
}));
