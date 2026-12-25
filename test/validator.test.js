import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { load, RULES, sample, toMarkdown, validate } from '../src/index.js'

const rules = r => r.issues.map(i => i.rule).sort()
const feats = (d, t) => d[`${t}.geojson`].features
/** Runs the sample after one change and returns the rules that fail. */
const after = (change, options) => { const d = sample(); change(d); return rules(validate(d, options)) }
const enc = s => new TextEncoder().encode(s)

/** Writes a ZIP archive by hand, so reading it is tested against independent code. */
function zip(entries, { method = 8, flags = 0 } = {}) {
  const parts = [], dir = []
  let at = 0
  for (const [name, text] of Object.entries(entries)) {
    const raw = Buffer.from(text), body = method === 8 ? deflateRawSync(raw) : raw, n = Buffer.from(name)
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(flags, 6); local.writeUInt16LE(method, 8); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(n.length, 26)
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(flags, 8); c.writeUInt16LE(method, 10); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42)
    parts.push(local, n, body); dir.push(c, n); at += 30 + n.length + body.length
  }
  const d = Buffer.concat(dir), end = Buffer.alloc(22), count = Object.keys(entries).length
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(at, 16)
  return new Uint8Array(Buffer.concat([...parts, d, end]))
}
const asText = (d, prefix = '') => Object.fromEntries(Object.entries(d).map(([n, v]) => [prefix + n, JSON.stringify(v)]))

test('the clean sample has no findings and scores 100', () => {
  const r = validate(sample())
  assert.deepEqual(r.issues, [])
  assert.equal(r.score, 100)
})

test('the sample with mistakes reports each one once', () => {
  const r = validate(sample({ mistakes: true }))
  assert.deepEqual(rules(r), ['AnchorMustBeCoveredByReferencedUnit', 'CategoryMustBeValid', 'ManifestVersionMustBeValid', 'MustBeCoveredByReferencedLevel', 'OpeningMustBeCoveredByUnitBoundary', 'ReferencedFeatureIDMustBeResolvable'])
  assert.ok(r.issues.every(i => i.count === 1))
  assert.ok(r.score < 90)
})

for (const [rule, change] of [
  ['VenueCountMustBeExactlyOne', d => feats(d, 'venue').push({ ...feats(d, 'venue')[0], id: '0a11a5a0-0000-4000-8000-111111111111' })],
  ['FeatureMustHaveId', d => { delete feats(d, 'footprint')[0].id }],
  ['FeatureIdMustBeUnique', d => { feats(d, 'opening')[1].id = feats(d, 'opening')[0].id }],
  ['InvalidFeatureID', d => { feats(d, 'opening')[0].id = 'door-1' }],
  ['FeatureMustHaveFeatureType', d => { delete feats(d, 'unit')[0].feature_type }],
  ['FeatureTypeDoesNotMatchFile', d => { feats(d, 'unit')[0].feature_type = 'level' }],
  ['FileMustContainFeatureCollection', d => { d['amenity.geojson'] = [] }],
  ['PolygonWinding', d => feats(d, 'unit')[0].geometry.coordinates[0].reverse()],
  ['MustHaveName', d => { feats(d, 'level')[0].properties.short_name = null }],
  ['LabelMustNotBeBlank', d => { feats(d, 'unit')[0].properties.name = 'Corridor' }],
  ['LevelMustHaveOrdinal', d => { feats(d, 'level')[1].properties.ordinal = '1' }],
  ['LevelOrdinalsForBuildingAreNotSequential', d => { feats(d, 'level')[1].properties.ordinal = 2 }],
  ['InvalidCountryCode', d => { feats(d, 'address')[0].properties.country = 'XX' }],
  ['InvalidIsoProvinceCode', d => { feats(d, 'address')[0].properties.province = '18' }],
  ['AddressIncomplete', d => { feats(d, 'address')[0].properties.locality = '' }],
  ['VenueHasNoDisplayPoint', d => { feats(d, 'venue')[0].properties.display_point = null }],
  ['DisplayPointMustBePointGeometry', d => { feats(d, 'unit')[0].properties.display_point = [1, 2] }],
  ['MissingReference', d => { feats(d, 'amenity')[0].properties.unit_ids = [] }],
  ['CorrelationIdMustBeMatched', d => { feats(d, 'occupant')[0].properties.correlation_id = '0a11a5a0-0000-4000-8000-222222222222' }],
  ['WrongGeometryType', d => { feats(d, 'building')[0].geometry = { type: 'Point', coordinates: [-20, 0] } }],
  ['IndoorFileMissing', d => { delete d['footprint.geojson'] }],
  ['ManifestFileMustBePresent', d => { delete d['manifest.json'] }],
  ['ManifestFieldMissing', d => { delete d['manifest.json'].language }],
]) test(`finds only ${rule}`, () => assert.deepEqual(after(change), [rule]))

test('finds projected coordinates and broken rings, and does not pile up position errors on them', () => {
  assert.deepEqual(after(d => { feats(d, 'unit')[0].geometry.coordinates = [[[385000, 6672000], [385010, 6672000], [385010, 6672010], [385000, 6672000]]] }), ['CoordinatesOutOfRange'])
  const ring = d => feats(d, 'unit')[2].geometry.coordinates[0]
  assert.deepEqual(after(d => { const r = ring(d); [r[2], r[3]] = [r[3], r[2]] }), ['FileMustBeValidGeoJSON'])
  assert.deepEqual(after(d => { ring(d).pop() }), ['FileMustBeValidGeoJSON'])
})

test('units that share a wall are fine; units on top of each other are not', () => {
  const same = after(d => { const u = feats(d, 'unit'); u.push({ ...structuredClone(u[2]), id: '0a11a5a0-0000-4000-8000-333333333333' }) })
  assert.deepEqual(same, ['UnitsMustNotOverlap'])
})

test('a hole in the level counts as outside', () => {
  assert.ok(after(d => {
    const l = feats(d, 'level')[0], [a, , c] = l.geometry.coordinates[0], at = (x, y) => [a[0] + (c[0] - a[0]) * x, a[1] + (c[1] - a[1]) * y]
    l.geometry.coordinates.push([at(0.1, 0.1), at(0.1, 0.2), at(0.2, 0.2), at(0.2, 0.1), at(0.1, 0.1)])
  }).includes('MustBeCoveredByReferencedLevel'))
})

test('loose files: what is missing is listed as not checked, not as an error', () => {
  const d = sample(), r = validate({ 'unit.geojson': d['unit.geojson'], 'anchor.geojson': d['anchor.geojson'] }, { archive: false })
  assert.deepEqual(r.issues, [])
  assert.deepEqual(r.notChecked, ['address_id (needs address.geojson)', 'level_id (needs level.geojson)'])
})

test('strange input is reported, never thrown', () => {
  for (const v of [null, 1, 'x', {}, { features: null }, { type: 'FeatureCollection', features: [null, 1, {}, { id: 1, geometry: { type: 'Polygon' } }, { properties: 'x', geometry: { type: 'Polygon', coordinates: [[]] } }, { geometry: { type: 'Polygon', coordinates: [[[0, 0], [0, 0], [0, 0], [0, 0]]] } }] }])
    for (const t of Object.keys(sample())) assert.doesNotThrow(() => validate({ ...sample(), [t]: v }), `${t} = ${JSON.stringify(v)}`)
})

test('reads archives: deflated, stored, with a folder and with files from macOS', async () => {
  for (const method of [0, 8]) {
    const l = await load([{ name: 'a.zip', bytes: zip(asText(sample()), { method }) }])
    assert.equal(validate(l.files, l).score, 100)
  }
  const l = await load([{ name: 'a.zip', bytes: zip({ ...asText(sample(), 'venue/'), '__MACOSX/venue/._unit.geojson': 'x', 'venue/readme.json': '{}' }) }])
  assert.deepEqual(rules(validate(l.files, l)), ['FilesInsideFolder'])
  assert.deepEqual(l.ignored, ['readme.json'])
})

test('explains files it cannot read', async () => {
  await assert.rejects(load([{ name: 'a.zip', bytes: zip(asText(sample())).slice(0, 400) }]), /not a complete ZIP/)
  await assert.rejects(load([{ name: 'a.zip', bytes: zip(asText(sample()), { flags: 1 }) }]), /password/)
  await assert.rejects(load([{ name: 'photo.txt', bytes: enc('hello') }]), /No IMDF files/)
  const l = await load([{ name: 'unit.geojson', bytes: enc('{"type": ') }])
  assert.deepEqual(rules(validate(l.files, l)), ['FileMustBeValidJSON'])
})

test('the Markdown report does not let names from the file break the page', () => {
  const d = sample({ mistakes: true })
  feats(d, 'unit')[2].properties.name = { en: '<img src=x onerror=alert(1)> [x](http://x)' }
  const md = toMarkdown(validate(d), { name: 'a`b' })
  assert.ok(!/[^\\]<img/.test(md) && !md.includes('[x]('))
})

test('every rule has a title and a fix', () => { for (const [k, r] of Object.entries(RULES)) assert.ok(r.title && r.fix && ['violation', 'warning', 'info'].includes(r.severity), k) })

test('the command line writes a sample, checks it and uses exit codes', () => {
  const bin = new URL('../bin/imdf-validator.js', import.meta.url).pathname, dir = join(mkdtempSync(join(tmpdir(), 'imdf-')), 'sample')
  execFileSync(process.execPath, [bin, '--sample', dir])
  assert.match(execFileSync(process.execPath, [bin, dir], { encoding: 'utf8' }), /Score 100\/100/)
  assert.equal(spawnSync(process.execPath, [bin, join(dir, 'nothing')]).status, 2)
  assert.equal(JSON.parse(execFileSync(process.execPath, [bin, join(dir, 'unit.geojson'), '--json'], { encoding: 'utf8' })).scope, 'files')
})

test('coordinates nested at the wrong depth are reported, not a crash', () => {
  const reported = (type, coordinates) => after(d => { feats(d, type)[0].geometry.coordinates = coordinates }).includes('CoordinatesOutOfRange')
  for (const c of [[[1, 2]], [[[1, 2]]], [], [1], null]) assert.ok(reported('anchor', c), `anchor ${JSON.stringify(c)}`)
  for (const c of [[1, 2], [[1, 2]], [[[[1, 2]]]], [], null]) assert.ok(reported('unit', c), `unit ${JSON.stringify(c)}`)
})
