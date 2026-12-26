const clone = o => JSON.parse(JSON.stringify(o));
function esc(s){ return String(s).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])); }
const resolve = (v, c) => typeof v === 'function' ? v(c) : v;

export { clone, esc, resolve };
