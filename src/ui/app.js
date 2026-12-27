import { onShortcut } from './dom.js';
import { drawHeader } from './header.js';
import { drawIssues } from './issues.js';
import { drawLink, expectLink, openLink } from './links.js';
import { drawMap, onMap, setLens } from './map/map.js';
import { togglePanel } from './panels.js';
import { drawPresentation, openDetail, presentation } from './presentation.js';
import { drawPrompt, markPrompt } from './prompt-panel.js';
import { placeOf } from './rail/form-rail.js';
import { drawRail, openQuestion } from './rail/rail.js';
import { drawPrevious, drawUnreadable } from './replace.js';
import { onUpdate, state, update } from './state.js';

onMap({ about: markPrompt, pick: (id) => openQuestion(...placeOf(id)), openPiece: openDetail, presentation });
onUpdate((options) => {
  drawLink();
  drawPrevious();
  drawRail(options);
  drawPresentation();
  drawMap();
  drawPrompt();
  drawHeader();
  drawIssues();
});

onShortcut((key) => {
  if (key === '[') togglePanel('rail');
  if (key === ']') togglePanel('prompt');
});

/* For the browser console and the end-to-end tests. */
window.__planner = { state, update, setLens };

drawUnreadable();
expectLink();
update();
openLink();
