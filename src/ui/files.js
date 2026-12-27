import { isObject } from '../shared/data.ts';
import { slug } from '../shared/text.ts';
import { byId, download, toast } from './dom.js';
import { replaceWork } from './replace.js';
import { state } from './state.js';
import { readWork, SOURCES } from './work.js';

/* What goes in and out of the page as a file, or through the clipboard. */
const fileName = (suffix) => `${slug(state.plan.doc.project.name) || 'project'}${suffix}`;

export function exportDocument() {
  const { doc, unplanned = [] } = state.plan;
  download('architecture.json', SOURCES.document.write(doc), 'application/json');
  toast(
    unplanned.length
      ? `architecture.json downloaded. Not in it: ${unplanned.map((u) => u.label).join(', ')}`
      : 'architecture.json downloaded',
  );
}
function exportConfig() {
  download(
    fileName('.planner.json'),
    JSON.stringify({ tool: 'architecture-planner', config: state.config }, null, 2),
    'application/json',
  );
}

/** Opens an imported file: an architecture.json, or a configuration, exported or bare. */
async function importFile(file) {
  const asking = `Importing ${file.name}`;
  let text, json;
  try {
    text = await file.text();
  } catch (e) {
    return toast(`Could not read ${file.name}: ${e.message}`);
  }
  try {
    json = JSON.parse(text);
  } catch {
    return toast(`Invalid file: ${file.name} is not JSON`);
  }
  const isDocument = isObject(json) && json.schemaVersion !== undefined,
    wrapped = isObject(json) && json.config;
  let next;
  try {
    next = readWork(
      isDocument
        ? { source: 'document', text }
        : { source: 'form', text: wrapped ? JSON.stringify(json.config) : text },
    );
  } catch (e) {
    return toast(`Invalid ${isDocument ? 'architecture.json' : 'configuration'}: ${e.message}`);
  }
  replaceWork(next, {
    asking,
    message: isDocument ? `Document opened: ${next.value.project.name}` : 'Configuration imported',
  });
}
byId('btnImport').addEventListener('click', () => byId('fileInput').click());
byId('fileInput').addEventListener('change', (ev) => {
  const [file] = ev.target.files;
  if (file) importFile(file);
  ev.target.value = '';
});
byId('btnDoc').addEventListener('click', exportDocument);
byId('btnExport').addEventListener('click', () => (state.source === 'document' ? exportDocument() : exportConfig()));

const downloadPrompt = () => download(fileName('-bootstrap-prompt.md'), state.plan.prompt.text, 'text/markdown');
byId('btnCopy').addEventListener('click', async () => {
  if (!state.plan.prompt) return toast('Resolve the errors before copying');
  try {
    await navigator.clipboard.writeText(state.plan.prompt.text);
    toast('Prompt copied: 1 prompt, complete');
  } catch {
    downloadPrompt();
    toast('No clipboard access: downloaded as .md');
  }
});
byId('btnMarkdown').addEventListener('click', () =>
  state.plan.prompt ? downloadPrompt() : toast('Resolve the errors before downloading'),
);
