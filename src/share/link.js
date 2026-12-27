import { readText, TooLargeError } from '../shared/stream.ts';

/*
 * An architecture in a link: the document or the form's configuration, compressed (deflate-raw, then base64url) in the
 * URL fragment, #doc=<payload> or #config=<payload>, plus &read for a read-only view. The fragment never reaches a
 * server, so sharing needs no account and no database.
 */
const KINDS = ['doc', 'config'];

export const fragmentParams = (fragment) => new URLSearchParams(String(fragment || '').replace(/^#/, ''));

function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const fromBase64Url = (text) =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0));

/** The fragment (without "#") that carries `text` as a document or a configuration. The same text always gives the same link. */
export async function shareFragment(kind, text, read = false) {
  const packed = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return `${kind}=${toBase64Url(new Uint8Array(await new Response(packed).arrayBuffer()))}${read ? '&read' : ''}`;
}

/** What a fragment says it carries, before unpacking it: {kind, read}, or null when it carries no architecture. */
export function sharedKind(fragment) {
  const params = fragmentParams(fragment),
    kind = KINDS.find((k) => params.has(k));
  return kind ? { kind, read: params.has('read') } : null;
}

/** What a fragment carries: {kind, text, read}, or null when it carries no architecture. Throws on a damaged link. */
export async function readShareFragment(fragment) {
  const shared = sharedKind(fragment);
  if (!shared) return null;
  try {
    const bytes = fromBase64Url(fragmentParams(fragment).get(shared.kind));
    return {
      ...shared,
      text: await readText(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))),
    };
  } catch (e) {
    throw new Error(e instanceof TooLargeError ? 'the link is too large' : 'the link is damaged');
  }
}
