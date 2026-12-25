// Minimal ZIP reader (stored and deflate) on top of the platform's DecompressionStream. Works in browsers and in Node 18+.

export const LIMITS = { files: 500, bytes: 400 * 1024 * 1024 }

async function inflate(bytes, limit) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > limit) { await reader.cancel(); throw new Error('The archive is too large once unpacked') }
    chunks.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const c of chunks) { out.set(c, at); at += c.length }
  return out
}

export const isZip = bytes => bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 3 || bytes[2] === 5)

/** @param {Uint8Array} bytes @param {(name: string) => boolean} want @returns {Promise<Map<string, string>>} name -> text */
export async function unzip(bytes, want = () => true) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break }
  if (end < 0) throw new Error('This file is not a complete ZIP archive')
  const count = v.getUint16(end + 10, true)
  let at = v.getUint32(end + 16, true), left = LIMITS.bytes
  if (count === 0xffff || at === 0xffffffff) throw new Error('ZIP64 archives are not supported')
  if (count > LIMITS.files) throw new Error(`The archive has ${count} files: an IMDF archive has 17 at most`)
  const out = new Map(), td = new TextDecoder()
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || v.getUint32(at, true) !== 0x02014b50) throw new Error('The ZIP archive is damaged')
    const flags = v.getUint16(at + 8, true), method = v.getUint16(at + 10, true), packed = v.getUint32(at + 20, true)
    const nameLen = v.getUint16(at + 28, true), skip = v.getUint16(at + 30, true) + v.getUint16(at + 32, true), local = v.getUint32(at + 42, true)
    const name = td.decode(bytes.subarray(at + 46, at + 46 + nameLen))
    at += 46 + nameLen + skip
    if (name.endsWith('/') || !want(name)) continue
    if (flags & 1) throw new Error('The archive is protected with a password')
    if (local + 30 > bytes.length || v.getUint32(local, true) !== 0x04034b50) throw new Error('The ZIP archive is damaged')
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true)
    const raw = bytes.subarray(start, start + packed)
    if (raw.length < packed) throw new Error('The ZIP archive is damaged')
    let data
    if (method === 0) data = raw
    else if (method === 8) data = await inflate(raw, left)
    else throw new Error(`${name} uses a compression method this tool does not read`)
    left -= data.length
    if (left < 0) throw new Error('The archive is too large once unpacked')
    out.set(name, td.decode(data))
  }
  return out
}
