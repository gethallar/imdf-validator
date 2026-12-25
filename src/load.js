import { isZip, unzip } from './zip.js'

const TYPES = ['address', 'amenity', 'anchor', 'building', 'detail', 'fixture', 'footprint', 'geofence', 'kiosk', 'level', 'occupant', 'opening', 'relationship', 'section', 'unit', 'venue']
const junk = n => /(^|\/)(__MACOSX\/|\.)/.test(n)
const base = n => n.split('/').pop()

/**
 * Turns what the person dropped into the input of validate().
 * @param {{name: string, bytes: Uint8Array}[]} files one ZIP archive, or loose .geojson / manifest.json files
 */
export async function load(files) {
  const texts = new Map(), notes = { archive: false, folder: false, ignored: [] }
  const zips = files.filter(f => isZip(f.bytes))
  if (zips.length > 1) throw new Error('Drop one archive at a time')
  if (zips.length) {
    notes.archive = true
    for (const [name, text] of await unzip(zips[0].bytes, n => !junk(n) && /\.(geo)?json$/i.test(n))) {
      if (texts.has(base(name))) throw new Error(`The archive has more than one ${base(name)}`)
      if (name.includes('/')) notes.folder = true
      texts.set(base(name), text)
    }
  } else for (const f of files) if (!junk(f.name)) texts.set(base(f.name), new TextDecoder().decode(f.bytes))
  const out = {}
  for (const [name, text] of texts) {
    const known = name === 'manifest.json' || (name.endsWith('.geojson') && TYPES.includes(name.slice(0, -8)))
    if (!known) { notes.ignored.push(name); continue }
    try { out[name] = JSON.parse(text.replace(/^﻿/, '')) } catch (e) { out[name] = { __error: String(e.message || e) } }
  }
  if (!Object.keys(out).length) throw new Error('No IMDF files found. Drop a .zip archive, or files such as venue.geojson, level.geojson and unit.geojson')
  return { files: out, ...notes }
}

export { TYPES }
