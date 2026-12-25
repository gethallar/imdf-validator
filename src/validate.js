import { CATEGORIES, COUNTRIES, SUBDIVISIONS } from './data.js'
import { TYPES } from './load.js'
import { RULES } from './rules.js'
import { bbox, boxesTouch, distanceOutside, distanceToBoundary, lineSticksOut, linesOf, overlapDepth, pointsOf, polygonsOf, projector, ringArea, selfIntersection, shapeOf, sticksOut } from './geometry.js'

/** Tolerances in metres. Seven decimals of a degree are about one centimetre. */
export const TOLERANCE = { cover: 0.02, overlap: 0.1, opening: 0.1, same: 0.01 }

const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const AREA = ['Polygon', 'MultiPolygon']
const GEOMETRY = {
  venue: AREA, footprint: AREA, level: AREA, unit: AREA, kiosk: AREA, fixture: AREA, section: AREA, geofence: AREA,
  opening: ['LineString'], detail: ['LineString', 'MultiLineString'], anchor: ['Point'], amenity: ['Point'],
  building: [null], occupant: [null], address: [null],
}
// property -> [type it points to, is a list, types where it is mandatory]
const REFERENCES = {
  address_id: ['address', false, ['venue']],
  building_ids: ['building', true, ['footprint']],
  level_id: ['level', false, ['unit', 'opening', 'section', 'kiosk', 'fixture', 'detail']],
  level_ids: ['level', true, []],
  unit_id: ['unit', false, ['anchor']],
  unit_ids: ['unit', true, ['amenity']],
  anchor_id: ['anchor', false, ['occupant']],
}
const ON_LEVEL = ['unit', 'section', 'kiosk', 'fixture', 'detail', 'opening']
// how many arrays wrap a position in each geometry type
const DEPTH = { Point: 0, MultiPoint: 1, LineString: 1, MultiLineString: 2, Polygon: 2, MultiPolygon: 3 }
const isObject = x => x !== null && typeof x === 'object' && !Array.isArray(x)
const blankLabel = l => !isObject(l) || !Object.keys(l).length || Object.values(l).some(v => typeof v !== 'string' || !v.trim())
const cm = m => (m < 1 ? `${Math.max(1, Math.round(m * 100))} cm` : `${m.toFixed(1)} m`)

/**
 * Checks an IMDF dataset.
 * @param {Record<string, any>} files parsed JSON by file name ("unit.geojson", "manifest.json")
 * @param {{archive?: boolean, folder?: boolean}} [options] archive: the files are a whole archive, so missing files count
 */
export function validate(files, { archive = true, folder = false } = {}) {
  const found = new Map()
  const add = (rule, message, feature, type) => {
    if (!found.has(rule)) found.set(rule, [])
    const p = feature?.properties, name = isObject(p?.name) ? Object.values(p.name).find(v => typeof v === 'string' && v.trim()) : null
    found.get(rule).push({ message, ...(type ? { type } : {}), ...(feature?.id ? { id: String(feature.id) } : {}), ...(name ? { name } : {}) })
  }

  // ── Archive and manifest
  if (folder) add('FilesInsideFolder', 'The archive holds a folder with the files inside')
  for (const [name, d] of Object.entries(files)) if (d?.__error) add('FileMustBeValidJSON', `${name}: ${d.__error}`)
  const manifest = files['manifest.json']
  if (manifest === undefined) { if (archive) add('ManifestFileMustBePresent', 'manifest.json was not found') }
  else if (!manifest?.__error) {
    if (manifest?.version !== '1.0.0') add('ManifestVersionMustBeValid', manifest?.version ? `version is "${manifest.version}"` : 'version is missing')
    for (const k of ['created', 'language']) if (typeof manifest?.[k] !== 'string' || !manifest[k].trim()) add('ManifestFieldMissing', `"${k}" is missing`)
  }

  const data = {}, usable = new Set()
  for (const t of TYPES) {
    const d = files[`${t}.geojson`]
    data[t] = []
    if (d === undefined || d?.__error) continue
    if (d?.type !== 'FeatureCollection' || !Array.isArray(d.features)) { add('FileMustContainFeatureCollection', `${t}.geojson`); continue }
    usable.add(t)
    data[t] = d.features.filter(isObject)
  }
  const missing = t => files[`${t}.geojson`] === undefined || (usable.has(t) && !data[t].length)
  if (archive) {
    for (const t of ['address', 'venue']) if (missing(t)) add('RequiredFileMissing', `${t}.geojson is ${usable.has(t) ? 'empty' : 'missing'}`)
    for (const t of ['building', 'footprint', 'level', 'unit', 'opening', 'anchor']) if (missing(t)) add('IndoorFileMissing', `${t}.geojson is ${usable.has(t) ? 'empty' : 'missing'}`)
  }
  if (data.venue.length > 1) add('VenueCountMustBeExactlyOne', `venue.geojson has ${data.venue.length} features`)

  // ── Ids and feature types
  const byId = Object.fromEntries(TYPES.map(t => [t, new Map()])), seen = new Map()
  for (const t of TYPES) for (const [i, f] of data[t].entries()) {
    const id = f.id
    if (id === undefined || id === null || id === '') add('FeatureMustHaveId', `${t}.geojson, feature ${i + 1}`, f, t)
    else {
      if (seen.has(String(id))) add('FeatureIdMustBeUnique', `Also used in ${seen.get(String(id))}.geojson`, f, t)
      else if (typeof id !== 'string' || !UUID4.test(id)) add('InvalidFeatureID', `"${id}"`, f, t)
      seen.set(String(id), t)
      byId[t].set(String(id), f)
    }
    if (!f.feature_type) add('FeatureMustHaveFeatureType', `${t}.geojson, feature ${i + 1}`, f, t)
    else if (f.feature_type !== t) add('FeatureTypeDoesNotMatchFile', `feature_type is "${f.feature_type}" in ${t}.geojson`, f, t)
  }

  // ── Geometry
  const badGeometry = new Set() // features left out of the position checks
  let origin = null
  const eachPosition = (c, depth, fn) => Array.isArray(c) && (depth ? c.length > 0 && c.every(x => eachPosition(x, depth - 1, fn)) : fn(c))
  const inRange = g => g?.type in DEPTH && eachPosition(g.coordinates, DEPTH[g.type], p => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90)
  for (const t of TYPES) for (const f of data[t]) {
    const g = f.geometry ?? null, allowed = GEOMETRY[t]
    if (allowed && !allowed.includes(g ? g.type : null)) { add('WrongGeometryType', `${g ? g.type : 'No geometry'} in ${t}.geojson, expected ${allowed.map(a => a ?? 'null').join(' or ')}`, f, t); badGeometry.add(f); continue }
    if (!g) continue
    if (!inRange(g)) { add('CoordinatesOutOfRange', 'Values outside -180 to 180 and -90 to 90, or no values', f, t); badGeometry.add(f); continue }
    origin ??= (pointsOf(g)[0] ?? linesOf(g)[0]?.[0] ?? polygonsOf(g)[0]?.[0]?.[0])
  }
  const project = projector(...(origin ?? [0, 0]))
  for (const t of TYPES) for (const f of data[t]) {
    if (badGeometry.has(f)) continue
    let wound = false
    rings: for (const poly of polygonsOf(f.geometry)) for (const [i, ring] of poly.entries()) {
      const a = ring[0], z = ring[ring.length - 1]
      let why = null
      if (ring.length < 4) why = 'A ring has fewer than four positions'
      else if (a[0] !== z[0] || a[1] !== z[1]) why = 'A ring is not closed: the first and last positions differ'
      else {
        const m = ring.slice(0, -1).map(project)
        const at = selfIntersection(m)
        if (at) { const k = m.reduce((b, p, j) => (Math.hypot(p[0] - at[0], p[1] - at[1]) < Math.hypot(m[b][0] - at[0], m[b][1] - at[1]) ? j : b), 0); why = `The outline crosses or touches itself near ${ring[k][1].toFixed(6)}, ${ring[k][0].toFixed(6)} (latitude, longitude)` }
        else if (Math.abs(ringArea(m)) < 1e-4) why = 'A ring has almost no area (under 1 cm²)'
        else if (ringArea(m) > 0 === i > 0) wound = true
      }
      if (why) { add('FileMustBeValidGeoJSON', why, f, t); badGeometry.add(f); break rings }
    }
    if (wound) add('PolygonWinding', 'Ring direction does not follow the right-hand rule', f, t)
  }
  const shapes = new Map()
  const shape = f => { if (!f || badGeometry.has(f) || !polygonsOf(f.geometry).length) return null; if (!shapes.has(f)) shapes.set(f, shapeOf(f.geometry, project)); return shapes.get(f) }
  const point = f => (!badGeometry.has(f) && f.geometry?.type === 'Point' ? project(f.geometry.coordinates) : null)

  // ── Properties
  for (const t of TYPES) for (const f of data[t]) {
    const p = isObject(f.properties) ? f.properties : {}
    if (CATEGORIES[t] && !CATEGORIES[t].has(p.category)) add('CategoryMustBeValid', p.category ? `"${p.category}" is not a category of ${t}` : `category is missing in ${t}.geojson`, f, t)
    const required = { venue: ['name'], level: ['name', 'short_name'], occupant: ['name'] }[t] ?? []
    for (const k of ['name', 'alt_name', 'short_name']) {
      if (p[k] === undefined || p[k] === null) { if (required.includes(k)) add('MustHaveName', `${k} is missing in ${t}.geojson`, f, t) }
      else if (blankLabel(p[k])) add('LabelMustNotBeBlank', `${k} in ${t}.geojson`, f, t)
    }
    if (t === 'level' && !Number.isInteger(p.ordinal)) add('LevelMustHaveOrdinal', p.ordinal === undefined ? 'ordinal is missing' : `ordinal is ${JSON.stringify(p.ordinal)}`, f, t)
    if (t === 'address') {
      for (const k of ['address', 'locality', 'country']) if (typeof p[k] !== 'string' || !p[k].trim()) add('AddressIncomplete', `${k} is missing`, f, t)
      const country = p.country
      if (country && !COUNTRIES.has(country)) add('InvalidCountryCode', `"${country}"`, f, t)
      if (p.province) {
        const [c, ...s] = String(p.province).split('-'), known = (a, b) => Object.hasOwn(SUBDIVISIONS, a) && SUBDIVISIONS[a].has(b)
        if (!known(c, s.join('-')) || (country && c !== country)) add('InvalidIsoProvinceCode', `"${p.province}"${country && known(String(country), String(p.province)) ? `: did you mean "${country}-${p.province}"?` : ''}`, f, t)
      }
    }
    if (p.display_point !== undefined && p.display_point !== null) {
      const d = p.display_point
      if (d.type !== 'Point' || !inRange(d)) add('DisplayPointMustBePointGeometry', `display_point in ${t}.geojson`, f, t)
      else if (shape(f) && distanceOutside(shape(f), project(d.coordinates)) > TOLERANCE.cover) add('GeometryMustContainDisplayPoint', `${cm(distanceOutside(shape(f), project(d.coordinates)))} away`, f, t)
    } else if (t === 'venue') add('VenueHasNoDisplayPoint', 'display_point is missing', f, t)
  }

  // ── References. When loose files are checked, a file that was not given is not an error: it is listed as not checked.
  const skipped = new Set()
  const resolve = (t, f, key, target, id) => {
    if (!archive && files[`${target}.geojson`] === undefined) { skipped.add(`${key} (needs ${target}.geojson)`); return }
    if (!byId[target]?.has(String(id))) add('ReferencedFeatureIDMustBeResolvable', `${key} points to ${target} "${id}"`, f, t)
  }
  for (const t of TYPES) for (const f of data[t]) {
    const p = isObject(f.properties) ? f.properties : {}
    for (const [key, [target, list, mandatory]] of Object.entries(REFERENCES)) {
      const v = p[key], ids = list ? (Array.isArray(v) ? v : v ? [v] : []) : v ? [v] : []
      if (!ids.length && mandatory.includes(t)) add('MissingReference', `${key} is missing in ${t}.geojson`, f, t)
      for (const id of ids) resolve(t, f, key, target, id)
    }
    if (Array.isArray(p.parents) && (t === 'section' || t === 'geofence')) for (const id of p.parents) resolve(t, f, 'parents', t, id)
    if (t === 'relationship') for (const ref of [p.origin, p.destination, ...(Array.isArray(p.intermediary) ? p.intermediary : [])]) if (isObject(ref) && TYPES.includes(ref.feature_type)) resolve(t, f, 'relationship', ref.feature_type, ref.id)
  }
  const prop = (f, k) => f?.properties?.[k]
  const levelOf = f => byId.level.get(String(prop(f, 'level_id')))
  const group = (list, key) => { const m = new Map(); for (const f of list) for (const k of [].concat(prop(f, key) ?? [])) { if (!m.has(String(k))) m.set(String(k), []); m.get(String(k)).push(f) } return m }
  const unitsByLevel = group(data.unit, 'level_id'), openingsByLevel = group(data.opening, 'level_id'), levelsByBuilding = group(data.level, 'building_ids')
  if (usable.has('level')) for (const b of data.building) {
    const levels = levelsByBuilding.get(String(b.id)) ?? []
    if (!levels.length) { add('BuildingHasNoLevel', 'No level lists this building', b, 'building'); continue }
    const o = [...new Set(levels.map(l => prop(l, 'ordinal')).filter(Number.isInteger))].sort((x, y) => x - y)
    if (o.length && !o.includes(0)) add('BuildingLevelOrdinalZeroShouldBePresent', `Ordinals: ${o.join(', ')}`, b, 'building')
    if (o.some((n, i) => i && n - o[i - 1] > 1)) add('LevelOrdinalsForBuildingAreNotSequential', `Ordinals: ${o.join(', ')}`, b, 'building')
  }
  for (const l of data.level) {
    if (usable.has('unit') && !unitsByLevel.has(String(l.id))) add('LevelMustBeReferencedByUnit', 'No unit has this level_id', l, 'level')
    if (usable.has('opening') && !openingsByLevel.has(String(l.id))) add('LevelShouldBeReferencedByOpening', 'No opening has this level_id', l, 'level')
  }
  if (archive) {
    const used = new Set(TYPES.flatMap(t => data[t].map(f => String(prop(f, 'address_id')))))
    for (const a of data.address) if (!used.has(String(a.id))) add('AddressMustBeReferenced', 'No feature has this address_id', a, 'address')
  }
  const anchorLevel = o => String(prop(byId.unit.get(String(prop(byId.anchor.get(String(prop(o, 'anchor_id'))), 'unit_id'))), 'level_id'))
  for (const t of ['occupant', 'amenity', 'section', 'geofence']) for (const [cid, members] of group(data[t], 'correlation_id')) {
    if (members.length < 2) { add('CorrelationIdMustBeMatched', `correlation_id "${cid}"`, members[0], t); continue }
    if (t !== 'occupant') continue
    const on = new Map()
    for (const o of members) { const l = anchorLevel(o); if (l === 'undefined') continue; if (on.has(l)) add('LevelIDsMustBeDissimilarForCorrelationID', `correlation_id "${cid}"`, o, t); on.set(l, o) }
  }
  for (const members of group(data.occupant, 'anchor_id').values()) {
    const names = new Set()
    for (const o of members) { const n = JSON.stringify(prop(o, 'name') ?? null).toLowerCase(); if (names.has(n)) add('SimilarOccupantsShouldNotRefSameAnchor', 'Same name and same anchor_id', o, 'occupant'); names.add(n) }
  }

  // ── Position
  const segmentsOf = f => linesOf(f.geometry).flatMap(l => { const m = l.map(project); return m.slice(1).map((b, i) => [m[i], b]) })
  const outside = (f, area) => {
    if (badGeometry.has(f) || !area) return 0
    const s = shape(f)
    if (s) return sticksOut(s, area)
    const p = point(f)
    if (p) return distanceOutside(area, p)
    return f.geometry ? lineSticksOut(segmentsOf(f), area) : 0
  }
  for (const t of ON_LEVEL) for (const f of data[t]) { const d = outside(f, shape(levelOf(f))); if (d > TOLERANCE.cover) add('MustBeCoveredByReferencedLevel', `${t} sticks out ${cm(d)}`, f, t) }
  const venue = data.venue.length === 1 ? shape(data.venue[0]) : null
  if (venue) for (const t of TYPES) if (t !== 'venue') for (const f of data[t]) { const d = outside(f, venue); if (d > TOLERANCE.cover) add('VenueMustCoverAllChildFeatures', `${t} is ${cm(d)} outside`, f, t) }
  for (const a of data.anchor) { const p = point(a), u = shape(byId.unit.get(String(prop(a, 'unit_id')))); if (p && u) { const d = distanceOutside(u, p); if (d > TOLERANCE.cover) add('AnchorMustBeCoveredByReferencedUnit', `${cm(d)} from the unit`, a, 'anchor') } }
  for (const a of data.amenity) {
    const p = point(a), us = [].concat(prop(a, 'unit_ids') ?? []).map(id => shape(byId.unit.get(String(id)))).filter(Boolean)
    if (p && us.length) { const d = Math.min(...us.map(u => distanceOutside(u, p))); if (d > TOLERANCE.cover) add('AmenityShouldBeCoveredByReferencedUnit', `${cm(d)} from the unit`, a, 'amenity') }
  }
  const places = new Map()
  for (const a of data.anchor) {
    const p = point(a)
    if (!p) continue
    const k = [prop(byId.unit.get(String(prop(a, 'unit_id'))), 'level_id'), ...p.map(v => Math.round(v / TOLERANCE.same))].join()
    if (places.has(k)) add('AnchorShouldNotEqualAnchor', `Same place as ${places.get(k)}`, a, 'anchor')
    else places.set(k, a.id)
  }
  for (const [lid, units] of unitsByLevel) {
    const list = units.map(u => ({ u, s: shape(u) })).filter(x => x.s).sort((a, b) => a.s.box[0] - b.s.box[0])
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length && list[j].s.box[0] < list[i].s.box[2]; j++) {
      const d = overlapDepth(list[i].s, list[j].s)
      if (d > TOLERANCE.overlap) add('UnitsMustNotOverlap', `${prop(list[i].u, 'category')} and ${prop(list[j].u, 'category')} ${list[j].u.id} overlap, up to ${cm(d)} deep`, list[i].u, 'unit')
    }
    // walls of a unit with a broken outline still count as walls
    const walls = [...list.map(x => x.s), ...units.filter(u => badGeometry.has(u) && AREA.includes(u.geometry?.type) && inRange(u.geometry)).map(u => shapeOf(u.geometry, project))]
    if (units.some(u => badGeometry.has(u) && !inRange(u.geometry))) continue // a wall is missing: the distance would be wrong
    for (const o of openingsByLevel.get(lid) ?? []) {
      if (badGeometry.has(o) || !walls.length) continue
      const ps = segmentsOf(o).flatMap(([a, b]) => [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], b]), box = bbox(ps)
      const off = (s, stop) => { let w = 0; for (const p of ps) { w = Math.max(w, distanceToBoundary(s, p)); if (w >= stop) break } return w }
      let best = Infinity
      for (const s of walls) if (boxesTouch(s.box, box, Math.min(best, 5))) best = Math.min(best, off(s, best))
      if (best > TOLERANCE.opening) add('OpeningMustBeCoveredByUnitBoundary', best === Infinity ? 'More than 5 m from any unit edge' : `${cm(best)} from the nearest unit edge`, o, 'opening')
    }
  }

  return summary(found, data, files, archive, [...skipped].sort())
}

/** Score: 100 minus a penalty per failed rule (more when it repeats). Any violation keeps it under 90. */
export function scoreOf(issues) {
  let lost = 0, violations = false
  for (const { severity, count } of issues) {
    if (severity === 'violation') { violations = true; lost += 8 + Math.min(12, 2 * Math.log2(count)) } else if (severity === 'warning') lost += 2 + Math.min(3, Math.log2(count) / 2)
  }
  return Math.max(0, Math.min(violations ? 89 : 100, Math.round(100 - lost)))
}

function summary(found, data, files, archive, skipped) {
  const order = { violation: 0, warning: 1, info: 2 }
  const issues = [...found].map(([rule, items]) => ({ rule, ...RULES[rule], count: items.length, items })).sort((a, b) => order[a.severity] - order[b.severity] || b.count - a.count)
  const total = s => issues.filter(i => i.severity === s).reduce((n, i) => n + i.count, 0)
  return {
    tool: 'imdf-validator', spec: 'OGC IMDF 1.0.0', scope: archive ? 'archive' : 'files',
    score: scoreOf(issues), violations: total('violation'), warnings: total('warning'),
    features: Object.fromEntries(Object.entries(data).filter(([, f]) => f.length).map(([t, f]) => [t, f.length])),
    files: Object.keys(files).sort(), notChecked: skipped, issues,
  }
}
