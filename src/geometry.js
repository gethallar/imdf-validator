// Planar geometry in metres for building-sized areas. No dependencies.

const R = 6371008.8, RAD = Math.PI / 180

/** Local projection (equirectangular around one point): exact enough for a building or a campus. */
export function projector(lon0, lat0) {
  const kx = R * RAD * Math.cos(lat0 * RAD), ky = R * RAD
  return ([lon, lat]) => [(lon - lon0) * kx, (lat - lat0) * ky]
}

export const polygonsOf = g => (g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : [])
export const linesOf = g => (g?.type === 'LineString' ? [g.coordinates] : g?.type === 'MultiLineString' ? g.coordinates : [])
export const pointsOf = g => (g?.type === 'Point' ? [g.coordinates] : g?.type === 'MultiPoint' ? g.coordinates : [])

export function ringArea(r) {
  let s = 0
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1]
  return s / 2 // positive when counterclockwise
}

export function bbox(points) {
  const b = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of points) { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y }
  return b
}
export const boxesTouch = (a, b, pad = 0) => a[0] <= b[2] + pad && b[0] <= a[2] + pad && a[1] <= b[3] + pad && b[1] <= a[3] + pad

export function pointToSegment([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0
  return Math.hypot(px - ax - t * dx, py - ay - t * dy)
}

/** A shape in metres: polygons (rings without the repeated last point), its edges and its box. */
export function shapeOf(geometry, project) {
  const polys = polygonsOf(geometry).map(p => p.map(ring => ring.slice(0, -1).map(project))).filter(p => p[0]?.length >= 3)
  const edges = []
  for (const p of polys) for (const r of p) for (let i = 0; i < r.length; i++) edges.push([r[i], r[(i + 1) % r.length]])
  return { polys, edges, box: bbox(polys.flatMap(p => p[0])), area: polys.reduce((s, p) => s + p.reduce((a, r, i) => a + (i ? -1 : 1) * Math.abs(ringArea(r)), 0), 0) }
}

const inRing = ([x, y], r) => {
  let inside = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
export const contains = (shape, p) => shape.polys.some(poly => inRing(p, poly[0]) && !poly.slice(1).some(h => inRing(p, h)))

export function distanceToBoundary(shape, p) {
  let d = Infinity
  for (const [a, b] of shape.edges) {
    // skip edges whose box is already farther away than the best one
    if (Math.max(Math.min(a[0], b[0]) - p[0], p[0] - Math.max(a[0], b[0]), Math.min(a[1], b[1]) - p[1], p[1] - Math.max(a[1], b[1])) >= d) continue
    d = Math.min(d, pointToSegment(p, a, b))
  }
  return d
}
/** 0 when the point is inside or on the edge, otherwise metres to the shape. */
export const distanceOutside = (shape, p) => (contains(shape, p) ? 0 : distanceToBoundary(shape, p))

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

/** Position (0 to 1) along a-b where c-d crosses it, or null. */
function crossing(a, b, c, d) {
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d)
  if (d1 === d2 || (d1 > 0) === (d2 > 0) || (d3 > 0) === (d4 > 0)) return null
  return d1 / (d1 - d2)
}

/** Points that describe a line fully against a shape: its vertices and the middle of every piece between crossings. */
function probes(segments, shape) {
  const out = []
  for (const [a, b] of segments) {
    const box = bbox([a, b]), cuts = [0, 1]
    for (const [c, d] of shape.edges) {
      if (Math.max(c[0], d[0]) < box[0] || Math.min(c[0], d[0]) > box[2] || Math.max(c[1], d[1]) < box[1] || Math.min(c[1], d[1]) > box[3]) continue
      const t = crossing(a, b, c, d)
      if (t !== null) cuts.push(t)
    }
    cuts.sort((x, y) => x - y)
    out.push(a)
    for (let i = 1; i < cuts.length; i++) { const t = (cuts[i - 1] + cuts[i]) / 2; out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]) }
    out.push(b)
  }
  return out
}

/** How far (metres) the inner shape sticks out of the outer one. 0 when covered. */
export function sticksOut(inner, outer) {
  let worst = 0
  for (const p of probes(inner.edges, outer)) worst = Math.max(worst, distanceOutside(outer, p))
  // a hole of the outer shape inside the inner one
  for (const poly of outer.polys) for (const hole of poly.slice(1)) {
    const h = { polys: [[hole]], edges: hole.map((p, i) => [p, hole[(i + 1) % hole.length]]) }
    if (!boxesTouch(bbox(hole), inner.box)) continue
    const c = innerPoint(h)
    if (c && contains(inner, c)) worst = Math.max(worst, distanceToBoundary(h, c))
  }
  return worst
}
export const lineSticksOut = (segments, outer) => probes(segments, outer).reduce((w, p) => Math.max(w, distanceOutside(outer, p)), 0)

/** A point well inside the shape: the middle of its widest horizontal slice, over a few heights. */
export function innerPoint(shape) {
  let best = null, size = 0
  for (const poly of shape.polys) {
    const [, y0, , y1] = bbox(poly[0])
    for (const f of [0.5, 0.31, 0.69, 0.13, 0.87]) {
      const y = y0 + (y1 - y0) * f, xs = []
      for (const r of poly) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y)) xs.push(((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0])
      xs.sort((a, b) => a - b)
      for (let i = 1; i < xs.length; i += 2) {
        const p = [(xs[i - 1] + xs[i]) / 2, y]
        if (xs[i] - xs[i - 1] > size) { size = xs[i] - xs[i - 1]; best = p }
      }
    }
  }
  return best
}

/** How deep (metres) two shapes run into each other. 0 when they only touch. */
export function overlapDepth(a, b) {
  if (!boxesTouch(a.box, b.box)) return 0
  let depth = 0
  const probe = (points, shape) => { for (const p of points) if (contains(shape, p)) depth = Math.max(depth, distanceToBoundary(shape, p)) }
  probe(probes(a.edges, b), b)
  probe(probes(b.edges, a), a)
  // same outline, or one copy on top of the other
  for (const [x, y] of [[a, b], [b, a]]) { const p = innerPoint(x); if (p && contains(y, p)) depth = Math.max(depth, Math.min(distanceToBoundary(x, p), distanceToBoundary(y, p))) }
  return depth
}

const EPS = 1e-6 // a thousandth of a millimetre: below this, rounding decides, not the drawing

/** First place where a closed ring crosses or runs over itself, or null. Ring without the repeated last point. */
export function selfIntersection(points) {
  const r = points.filter((p, i) => { const q = points[(i + 1) % points.length]; return p[0] !== q[0] || p[1] !== q[1] })
  const n = r.length
  if (n < 3) return points[0]
  const segs = r.map((a, i) => { const b = r[(i + 1) % n]; return { i, a, b, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]), l: Math.hypot(b[0] - a[0], b[1] - a[1]) } }).sort((p, q) => p.x0 - q.x0)
  const clear = (s, p) => Math.abs(cross(s.a, s.b, p)) / s.l > EPS
  for (let i = 0; i < n; i++) {
    const s = segs[i]
    for (let j = i + 1; j < n && segs[j].x0 <= s.x1; j++) {
      const t = segs[j]
      if (t.y0 > s.y1 || t.y1 < s.y0) continue
      const gap = Math.abs(s.i - t.i)
      if (gap === 1 || gap === n - 1) {
        // neighbours share a corner: a problem only when the line turns back exactly over itself
        const [p, q, o] = (s.i + 1) % n === t.i ? [s.a, s.b, t.b] : [t.a, t.b, s.b]
        if ((p[0] - q[0]) * (o[0] - q[0]) + (p[1] - q[1]) * (o[1] - q[1]) > 0 && cross(p, q, o) === 0) return q
        continue
      }
      if (s.a[0] === t.a[0] && s.a[1] === t.a[1]) return s.a // a corner used twice
      const at = crossing(s.a, s.b, t.a, t.b)
      if (at !== null && clear(s, t.a) && clear(s, t.b) && clear(t, s.a) && clear(t, s.b)) return [s.a[0] + at * (s.b[0] - s.a[0]), s.a[1] + at * (s.b[1] - s.a[1])]
    }
  }
  return null
}
