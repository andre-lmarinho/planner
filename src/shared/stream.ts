/** Upper bound for a document that arrives from outside: a link or a repository is never a way to fill the browser's memory. */
export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;

export class TooLargeError extends Error {}
export class NotTextError extends Error {}

/** Reads a stream as UTF-8 text. Rejects with TooLargeError as soon as it passes the limit, with NotTextError when it is not UTF-8. */
export async function readText(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const decode = (bytes?: Uint8Array): string => {
    try {
      return bytes ? decoder.decode(bytes, { stream: true }) : decoder.decode();
    } catch {
      throw new NotTextError('not UTF-8 text');
    }
  };
  let text = '',
    size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decode();
    size += value.length;
    if (size > MAX_DOCUMENT_BYTES) {
      await reader.cancel();
      throw new TooLargeError('too large');
    }
    text += decode(value);
  }
}
