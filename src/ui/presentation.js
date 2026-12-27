import { byPriority } from '../catalog/vocabulary.ts';
import { isRemoval, nameOfPiece } from '../model/document.ts';
import { esc } from '../shared/text.ts';
import { byId, hideTip } from './dom.js';
import { plural } from './html.js';
import { refit, wasTouchMove } from './map/camera.js';
import { light } from './map/map.js';
import { aroundPiece } from './map/system-map.js';
import { foldPanels, togglePanel } from './panels.js';
import { cardOf, OUTCOME_LABEL } from './pieces.js';
import { isPresenting, state } from './state.js';

/* A shared or published architecture, read-only: the map takes the screen, the panels fold away, a card tells the project
   (name, description, requirements, decisions) and a click on a piece says what it does. */
const about = byId('about'),
  detail = byId('detail');
const noHover = matchMedia('(hover: none)');
let presenting = false;

function drawAbout() {
  const {
      doc,
      analysis: { evaluation },
      prs,
    } = state.plan,
    { project } = doc,
    names = (ids) => esc(ids.map((id) => nameOfPiece(doc, id)).join(', '));
  const met = doc.requirements.filter((r) => evaluation.requirements[r.id].met),
    decisions = doc.decisions.filter((d) => !isRemoval(doc, d));
  const requirementHTML = (r) => {
    const done = met.includes(r);
    return `<li class="${done ? 'met' : 'unmet'}"><span class="chip p-${r.priority}">${r.priority}</span><span><b>${esc(r.text)}</b>${r.acceptance ? `<small>${esc(r.acceptance)}</small>` : ''}<small class="st">${done ? `met by ${names(evaluation.requirements[r.id].by)}` : 'not met yet'}</small></span></li>`;
  };
  const decisionHTML = (d) => {
    const pieces = names(d.subject.pieces);
    return `<li><span class="chip o-${d.outcome}">${OUTCOME_LABEL[d.outcome]}</span><span><b>${esc(d.question) || pieces}</b><small>${pieces}${d.reason ? ` — ${esc(d.reason)}` : ''}</small>${d.condition ? `<small><i>Reopen when:</i> ${esc(d.condition)}</small>` : ''}</span></li>`;
  };
  about.innerHTML = `<button class="abouthead" data-abouttoggle="1" aria-expanded="${!about.classList.contains('shut')}"><span><b>${esc(project.name)}</b><small>${doc.pieces.length} pieces · ${met.length} of ${doc.requirements.length} requirements met · ${plural(decisions.length, 'decision')}</small></span><span class="car" aria-hidden="true">▾</span></button>
    <div class="aboutbody">
      ${project.description ? `<p class="adesc">${esc(project.description)}</p>` : ''}
      ${
        !prs
          ? '<p class="anote warn">This architecture does not hold yet: open the prompt panel to see what blocks it.</p>'
          : prs.length
            ? `<p class="anote">${plural(prs.length, 'change')} planned. <button class="linkbtn" data-aboutpanel="prompt" data-aboutprompt="1">See the prompt</button></p>`
            : ''
      }
      ${doc.requirements.length ? `<h3>Requirements</h3><ul class="alist">${[...doc.requirements].sort(byPriority).map(requirementHTML).join('')}</ul>` : ''}
      ${decisions.length ? `<h3>Decisions</h3><ul class="alist">${decisions.map(decisionHTML).join('')}</ul>` : ''}
      <p class="ahint">Click a piece on the map to see what it does.</p>
      <p class="apanels"><button class="btn sm" data-aboutpanel="rail">Document panel</button><button class="btn sm" data-aboutpanel="prompt">Prompt</button></p>
    </div>`;
}
/** Starts or ends the presentation when the page goes in or out of a read-only document, and draws its card. */
export function drawPresentation() {
  const changed = isPresenting() !== presenting;
  if (changed) {
    presenting = !presenting;
    document.body.classList.toggle('present', presenting);
    foldPanels(presenting);
    // A phone may still lay out the wide editor at this point, so its own width counts too.
    about.classList.toggle('shut', Math.min(innerWidth, screen.width || innerWidth) < 760);
    about.hidden = !presenting;
  }
  if (presenting || changed) closeDetail(); // it told about the document before
  if (presenting) drawAbout();
}
about.addEventListener('click', (ev) => {
  const b = ev.target.closest('button');
  if (!b) return;
  if (b.dataset.aboutpanel) return togglePanel(b.dataset.aboutpanel, true);
  about.classList.toggle('shut');
  drawAbout();
  refit();
});

export function openDetail(id) {
  const card = presenting && !wasTouchMove() && cardOf(state.plan, id);
  if (!card) return;
  hideTip();
  detail.innerHTML = `<button class="x" data-detailclose="1" aria-label="Close details">✕</button><div class="dbody card">${card}</div>`;
  detail.hidden = false;
  detail.dataset.id = id;
  about.classList.add('under');
  light(aroundPiece(id));
}
function closeDetail() {
  about.classList.remove('under');
  detail.hidden = true;
  detail.innerHTML = '';
  light(null);
}
detail.addEventListener('click', (ev) => {
  if (ev.target.closest('[data-detailclose]')) closeDetail();
});
addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && !detail.hidden) closeDetail();
});

/** What the presentation asks of the map (see onMap); null while the page edits. On a wide screen the card takes its width out of the map's room. */
export const presentation = () =>
  !presenting
    ? null
    : {
        lit: detail.hidden ? null : aroundPiece(detail.dataset.id),
        tips: !noHover.matches,
        margins: (W) =>
          W < 760
            ? { side: 16, top: 64, bottom: 150, right: 0, maxScale: 1.6 }
            : {
                side: 56,
                top: 40,
                bottom: 72,
                right: about.classList.contains('shut') ? 0 : about.offsetWidth + 16,
                maxScale: 1.6,
              },
      };
