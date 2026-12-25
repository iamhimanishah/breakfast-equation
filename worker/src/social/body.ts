/** Reading a request body without holding more of it than a route allows. */

export type Reader = ReadableStreamDefaultReader<Uint8Array>

/** The Content-Length, or null when it is missing or not a plain number. */
export function declaredLength(req: Request): number | null {
  const header = req.headers.get('Content-Length')
  return header !== null && /^\d+$/.test(header) ? Number(header) : null
}

/** The body, or null once it passes `max` bytes. */
export async function readCapped(req: Request, max: number): Promise<Uint8Array | null> {
  return req.body ? readAll(req.body.getReader(), max) : new Uint8Array()
}

/**
 * `chunks` and the rest of the stream as one array, or null once it passes `max` bytes. Counts bytes as
 * they stream in and stops reading there, so a missing or wrong Content-Length cannot make the Worker
 * hold more than `max` plus one chunk.
 */
export async function readAll(reader: Reader, max: number, chunks: Uint8Array[] = []): Promise<Uint8Array | null> {
  let size = chunks.reduce((total, chunk) => total + chunk.byteLength, 0)
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  return concat(chunks, size)
}

/** Reads until at least `min` bytes have come or the stream ends, and returns them as one array. */
export async function readHead(reader: Reader, min: number): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  let size = 0
  while (size < min) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.byteLength
  }
  return concat(chunks, size)
}

function concat(chunks: Uint8Array[], size: number): Uint8Array {
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.byteLength
  }
  return bytes
}
