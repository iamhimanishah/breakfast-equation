// Takes the filming location out of an MP4 or QuickTime video without re-encoding it. The value is
// overwritten in place (text with spaces, a 3GPP loci with zeros), so no size or chunk offset changes.
// Only atoms inside moov are looked at.

import { videoType } from './video-type.ts'

/** iPhone videos name their values in `keys`; every location one starts like this. */
const LOCATION_KEY = 'com.apple.quicktime.location.'
/** Atoms that only hold other atoms. `meta` does too, but is read on its own. */
const CONTAINERS = ['moov', 'trak', 'mdia', 'minf', 'udta', 'ilst']
/** Real files nest about 8 deep. Anything past this is crafted, and would overflow the stack. */
const MAX_DEPTH = 16

interface Atom {
  /** Four bytes as Latin-1 text, so '©' is the byte A9. */
  type: string
  /** The type bytes as a number: in an iPhone's `ilst` it is the 1-based index of a key. */
  id: number
  /** Where the payload starts and ends. */
  from: number
  to: number
}

/** The atoms don't add up, so nothing in the file can be trusted to be where it seems. */
class Unreadable extends Error {}

const latin1 = (bytes: Uint8Array) => Array.from(bytes, (b) => String.fromCharCode(b)).join('')

/**
 * The video with its location blanked, as a copy of the same length. The very same array comes back
 * when there is nothing to blank, or when the file isn't an MP4 or QuickTime one that can be read.
 */
export function withoutLocation(bytes: Uint8Array): Uint8Array {
  const type = videoType(bytes)
  if (type !== 'video/mp4' && type !== 'video/quicktime') return bytes

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  /** What to overwrite: from, to, and the byte to write there. */
  const found: [number, number, number][] = []
  const SPACE = 0x20

  /** The atoms that fill `from` to `to`. `topLevel` is the whole file, where alone a size may be 0. */
  function atoms(from: number, to: number, { parent, topLevel }: { parent?: string; topLevel?: boolean } = {}): Atom[] {
    const list: Atom[] = []
    let at = from
    while (at < to) {
      // QuickTime may end a udta with four zero bytes.
      if (parent === 'udta' && to - at === 4 && view.getUint32(at) === 0) break
      if (to - at < 8) throw new Unreadable()
      let size = view.getUint32(at)
      let header = 8
      if (size === 1) {
        header = 16
        if (to - at < header) throw new Unreadable()
        size = view.getUint32(at + 8) * 2 ** 32 + view.getUint32(at + 12)
      } else if (size === 0 && topLevel) {
        size = to - at
      }
      if (size < header || size > to - at) throw new Unreadable()
      list.push({
        type: latin1(bytes.subarray(at + 4, at + 8)),
        id: view.getUint32(at + 4),
        from: at + header,
        to: at + size,
      })
      at += size
    }
    return list
  }

  /** An item's `data` atoms each hold a type, a locale and then the value. */
  function blankData(item: Atom) {
    for (const data of atoms(item.from, item.to)) {
      if (data.type === 'data') found.push([data.from + 8, data.to, SPACE])
    }
  }

  /** In `udta` the value is one or more of: text length, language, text. */
  function blankText({ from, to }: Atom) {
    for (let at = from; at + 4 <= to; ) {
      const end = Math.min(at + 4 + view.getUint16(at), to)
      found.push([at + 4, end, SPACE])
      at = end
    }
  }

  /**
   * A 3GPP `loci`: version and flags, which stay, then the name, coordinates and notes. Zeros there
   * read as empty strings and as 0 degrees.
   */
  function blankLoci({ from, to }: Atom) {
    if (to - from < 4) throw new Unreadable()
    found.push([from + 4, to, 0])
  }

  /** The `ilst` indexes of the location keys. After version, flags and count: size, namespace, name. */
  function locationKeys({ from, to }: Atom): Set<number> {
    const indexes = new Set<number>()
    atoms(from + 8, to).forEach((key, i) => {
      if (latin1(bytes.subarray(key.from, key.to)).startsWith(LOCATION_KEY)) indexes.add(i + 1)
    })
    return indexes
  }

  /**
   * An ISO `meta` has 4 zero bytes of version and flags before its first child. QuickTime's has none,
   * and starts with a child's size. Whichever way the atoms add up is the one it is.
   */
  function metaChildren({ from, to }: Atom): Atom[] {
    if (to - from >= 4 && view.getUint32(from) === 0) {
      try {
        return atoms(from + 4, to)
      } catch (error) {
        if (!(error instanceof Unreadable)) throw error
      }
    }
    return atoms(from, to)
  }

  function walkMeta(meta: Atom, depth: number) {
    const children = metaChildren(meta)
    const keys = children.find((child) => child.type === 'keys')
    const located = keys ? locationKeys(keys) : new Set<number>()
    for (const child of children) walk(child, 'meta', located, depth + 1)
  }

  function walk(atom: Atom, parent: string | undefined, located: Set<number>, depth: number) {
    if (depth > MAX_DEPTH) throw new Unreadable()
    if (atom.type === '©xyz') {
      if (parent === 'ilst') blankData(atom)
      else blankText(atom)
    } else if (atom.type === 'loci') {
      blankLoci(atom)
    } else if (parent === 'ilst') {
      if (located.has(atom.id)) blankData(atom)
    } else if (atom.type === 'meta') {
      walkMeta(atom, depth)
    } else if (CONTAINERS.includes(atom.type)) {
      for (const child of atoms(atom.from, atom.to, { parent: atom.type })) walk(child, atom.type, located, depth + 1)
    }
  }

  try {
    for (const atom of atoms(0, bytes.length, { topLevel: true })) {
      if (atom.type === 'moov') walk(atom, undefined, new Set(), 1)
    }
  } catch (error) {
    if (error instanceof Unreadable) return bytes
    throw error
  }

  if (!found.some(([from, to, fill]) => bytes.subarray(from, to).some((b) => b !== fill))) return bytes
  const clean = new Uint8Array(bytes)
  for (const [from, to, fill] of found) clean.fill(fill, from, to)
  return clean
}
