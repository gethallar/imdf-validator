// A small invented library with two floors, placed in the middle of the ocean on purpose.
const M = 1 / 111195 // one metre in degrees, near the equator
const LON = -20, LAT = 0.001

/** @param {{mistakes?: boolean}} [o] mistakes: plants six common ones @returns {Record<string, any>} files ready for validate() */
export function sample({ mistakes = false } = {}) {
  let n = 0
  const id = () => `0a11a5a0-0000-4000-8000-${String(++n).padStart(12, '0')}`
  const at = (x, y) => [+(LON + x * M).toFixed(8), +(LAT + y * M).toFixed(8)]
  const box = (x0, y0, x1, y1) => ({ type: 'Polygon', coordinates: [[at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1), at(x0, y0)]] })
  const pt = (x, y) => ({ type: 'Point', coordinates: at(x, y) })
  const files = { 'manifest.json': { version: '1.0.0', created: '2026-12-14T09:00:00Z', generated_by: 'imdf-validator sample', language: 'en' } }
  const add = (type, geometry, properties) => {
    const f = { id: id(), type: 'Feature', feature_type: type, geometry, properties }
    ;(files[`${type}.geojson`] ||= { type: 'FeatureCollection', name: type, features: [] }).features.push(f)
    return f
  }
  const en = t => ({ en: t })
  const address = add('address', null, { address: '1 Sample Street', unit: null, locality: 'Sampleville', province: null, country: 'FI', postal_code: '00000', postal_code_ext: null, postal_code_vanity: null })
  add('venue', box(-10, -10, 50, 40), { category: 'university', restriction: null, name: en('Sample Library'), alt_name: null, hours: null, website: null, phone: null, display_point: pt(20, 15), address_id: address.id })
  const building = add('building', null, { name: en('Sample Library'), alt_name: null, category: 'unspecified', restriction: null, display_point: pt(20, 15), address_id: address.id })
  add('footprint', box(0, 0, 40, 30), { category: 'ground', name: null, building_ids: [building.id] })
  const rooms = [['Reading room', 'Event hall'], ['Children\'s library', 'Music room']]
  for (const ordinal of [0, 1]) {
    const level = add('level', box(0, 0, 40, 30), { category: 'unspecified', restriction: null, outdoor: false, ordinal, name: en(ordinal ? 'First floor' : 'Ground floor'), short_name: en(String(ordinal)), display_point: pt(20, 15), address_id: null, building_ids: [building.id] })
    const unit = (category, g, name, x, y) => add('unit', g, { category, restriction: null, accessibility: null, name: name ? en(name) : null, alt_name: null, level_id: level.id, display_point: pt(x, y) })
    const hall = unit('walkway', box(0, 12, 34, 18), 'Corridor', 17, 15)
    unit('stairs', box(34, 12, 40, 18), null, 37, 15)
    const door = (x0, y0, x1, y1, category = 'pedestrian') => add('opening', { type: 'LineString', coordinates: [at(x0, y0), at(x1, y1)] }, { category, accessibility: null, access_control: null, door: null, name: null, alt_name: null, display_point: null, level_id: level.id })
    if (!ordinal) door(0, 14, 0, 16, 'pedestrian.principal')
    door(34, 14, 34, 16)
    const spots = [[rooms[ordinal][0], box(0, 18, 20, 30), 10, 24, 9, 18], [rooms[ordinal][1], box(20, 18, 40, 30), 30, 24, 29, 18], ['Café', box(0, 0, 24, 12), 12, 6, 11, 12]]
    for (const [name, g, x, y, dx, dy] of ordinal ? spots.slice(0, 2) : spots) {
      const u = unit('room', g, name, x, y)
      door(dx, dy, dx + 2, dy)
      if (name === 'Café') add('occupant', null, { name: en('Sample Café'), category: 'cafe', anchor_id: add('anchor', pt(x, y), { address_id: address.id, unit_id: u.id }).id, hours: null, phone: null, website: null, validity: null, correlation_id: null })
    }
    const wc = unit('restroom', ordinal ? box(0, 0, 40, 12) : box(24, 0, 40, 12), 'Restrooms', 30, 6)
    door(29, 12, 31, 12)
    add('amenity', pt(30, 6), { category: 'restroom', accessibility: null, name: null, alt_name: null, hours: null, phone: null, website: null, unit_ids: [wc.id], address_id: null, correlation_id: null })
    add('amenity', pt(4, 15), { category: 'information', accessibility: null, name: en('Help desk'), alt_name: null, hours: null, phone: null, website: null, unit_ids: [hall.id], address_id: null, correlation_id: null })
  }
  if (mistakes) {
    const f = t => files[`${t}.geojson`].features
    f('unit')[2].properties.category = 'readingroom' // not a category
    f('unit')[3].geometry = box(20, 18, 43, 30) // sticks out of the level
    f('anchor')[0].geometry = pt(12, 14) // in the corridor, not in the café
    f('opening')[3].geometry.coordinates = [at(29, 20.5), at(31, 20.5)] // away from the wall
    f('amenity')[0].properties.unit_ids = ['0a11a5a0-0000-4000-8000-999999999999'] // unit that was deleted
    files['manifest.json'].version = '1.0'
  }
  return files
}
