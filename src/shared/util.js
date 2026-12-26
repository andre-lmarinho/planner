const clone = o => JSON.parse(JSON.stringify(o));
function esc(s){ return String(s).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])); }
const resolve = (v, c) => typeof v === 'function' ? v(c) : v;

/** Ids and references to ids: letters, numbers, ":", "_" and "-" only, so none can carry markup. */
const ID_PATTERN = /^[A-Za-z0-9:_-]+$/;

export { clone, esc, resolve, ID_PATTERN };
