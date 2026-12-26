/* =========================================================================
   share/link — an architecture in a link (stage 6)
   The document (or the form's configuration) travels compressed in the URL fragment:
   #doc=<payload> or #config=<payload>, plus &read for a read-only view. The fragment never
   reaches a server, so sharing needs no account and no database. The payload is
   deflate-raw, then base64url. The same text always gives the same link.
   ========================================================================= */
const SHARE_KINDS = ['doc', 'config'];
/** Upper bound for an unpacked payload: a link is never a way to fill the browser's memory. */
const MAX_SHARE_BYTES = 2 * 1024 * 1024;

function toBase64Url(bytes){
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromBase64Url(text){
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('the link is damaged');
  const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4));
  return Uint8Array.from(bin, ch => ch.charCodeAt(0));
}

async function packText(text){
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return toBase64Url(new Uint8Array(await new Response(stream).arrayBuffer()));
}
async function unpackText(payload){
  const reader = new Blob([fromBase64Url(payload)]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = []; let size = 0;
  for (;;){
    const {done, value} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_SHARE_BYTES){ await reader.cancel(); throw new Error('the link is too large'); }
    parts.push(value);
  }
  return new TextDecoder('utf-8', {fatal:true}).decode(await new Blob(parts).arrayBuffer());
}

/** The fragment (without "#") that carries `text` as a document or a configuration. */
async function shareFragment(kind, text, read = false){
  if (!SHARE_KINDS.includes(kind)) throw new Error(`unknown share kind ${kind}`);
  return `${kind}=${await packText(text)}${read ? '&read' : ''}`;
}

/** What a fragment carries: {kind, text, read}, or null when it carries no architecture. Throws on a damaged link. */
async function readShareFragment(fragment){
  const params = new URLSearchParams(String(fragment || '').replace(/^#/, ''));
  const kind = SHARE_KINDS.find(k => params.has(k));
  if (!kind) return null;
  try { return {kind, text: await unpackText(params.get(kind)), read: params.has('read')}; }
  catch (e){ throw new Error(e && /link/.test(e.message) ? e.message : 'the link is damaged'); }
}

export { SHARE_KINDS, MAX_SHARE_BYTES, shareFragment, readShareFragment };
