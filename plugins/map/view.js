// Map: a place in a cell, on a world map. Reads WKT (with or without SRID=…;), PostGIS's hex EWKB (what a geometry or
// geography column returns as stored), GeoJSON (MongoDB, ST_AsGeoJSON), and coordinates written as two numbers, an
// [lng, lat] array or a { lat, lng } object. Everything is drawn here, on Natural Earth's countries bundled in world.js:
// no map tiles, so nothing about the place is sent anywhere.

// ── Reading ─────────────────────────────────────────────────────────────────────────────────────────────────────

const R = 6371008.8 // the Earth's mean radius, in metres
const KINDS = ['Point', 'LineString', 'Polygon', 'MultiPoint', 'MultiLineString', 'MultiPolygon', 'GeometryCollection']

/** Web Mercator (EPSG:3857) metres → degrees. */
const fromMercator = ([x, y]) => [(x / 6378137) * (180 / Math.PI), (2 * Math.atan(Math.exp(y / 6378137)) - Math.PI / 2) * (180 / Math.PI)]

function mapCoords(g, fn) {
  if (g.type === 'GeometryCollection') return { type: g.type, geometries: g.geometries.map((x) => mapCoords(x, fn)) }
  const walk = (c) => (typeof c[0] === 'number' ? fn(c) : c.map(walk))
  return { type: g.type, coordinates: walk(g.coordinates) }
}

function eachPoint(g, fn) {
  if (g.type === 'GeometryCollection') return g.geometries.forEach((x) => eachPoint(x, fn))
  const walk = (c) => (typeof c[0] === 'number' ? fn(c) : c.forEach(walk))
  walk(g.coordinates)
}

// WKT: POINT(1 2), POLYGON((…)), MULTIPOLYGON(((…))), GEOMETRYCOLLECTION(…), with Z / M / ZM and EMPTY.
function readWkt(text) {
  let s = text.trim()
  let srid = null
  const m = s.match(/^SRID=(\d+);/i)
  if (m) {
    srid = Number(m[1])
    s = s.slice(m[0].length)
  }
  let i = 0
  const ws = () => {
    while (i < s.length && /\s/.test(s[i])) i++
  }
  const word = () => {
    ws()
    const w = s.slice(i).match(/^[A-Za-z]+/)
    if (!w) throw new Error('a shape name')
    i += w[0].length
    return w[0].toUpperCase()
  }
  const expect = (ch) => {
    ws()
    if (s[i] !== ch) throw new Error(`"${ch}"`)
    i++
  }
  const peek = () => (ws(), s[i])
  const num = () => {
    ws()
    const n = s.slice(i).match(/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/)
    if (!n) throw new Error('a number')
    i += n[0].length
    return Number(n[0])
  }
  const point = () => {
    const xy = [num(), num()]
    while (/[-+.\d]/.test(peek() || '')) num() // Z and M are dropped
    return xy
  }
  const list = (item) => {
    expect('(')
    const out = [item()]
    while (peek() === ',') {
      i++
      out.push(item())
    }
    expect(')')
    return out
  }
  const ring = () => list(point)
  const geometry = () => {
    const kind = word()
    let dims = peek() && /[ZzMm]/.test(peek()) ? word() : ''
    void dims
    if (peek() && /[Ee]/.test(peek()) && /^EMPTY/i.test(s.slice(i).trim())) {
      word()
      throw new Error('EMPTY')
    }
    switch (kind) {
      case 'POINT': {
        expect('(')
        const p = point()
        expect(')')
        return { type: 'Point', coordinates: p }
      }
      case 'LINESTRING':
        return { type: 'LineString', coordinates: ring() }
      case 'POLYGON':
        return { type: 'Polygon', coordinates: list(ring) }
      case 'MULTIPOINT':
        // MULTIPOINT((1 2),(3 4)) and MULTIPOINT(1 2, 3 4) are both written.
        return { type: 'MultiPoint', coordinates: list(() => (peek() === '(' ? (expect('('), ((p) => (expect(')'), p))(point())) : point())) }
      case 'MULTILINESTRING':
        return { type: 'MultiLineString', coordinates: list(ring) }
      case 'MULTIPOLYGON':
        return { type: 'MultiPolygon', coordinates: list(() => list(ring)) }
      case 'GEOMETRYCOLLECTION':
        return { type: 'GeometryCollection', geometries: list(geometry) }
      default:
        throw new Error(`a shape WKT knows, not ${kind}`)
    }
  }
  const g = geometry()
  ws()
  if (i !== s.length) throw new Error('the end')
  return { geometry: g, srid, how: srid ? `WKT, SRID ${srid}` : 'WKT' }
}

// (E)WKB as hex: PostGIS's own text form of geometry / geography. Byte order, type with Z / M / SRID flags (EWKB) or
// ISO's 1000s, then the coordinates as doubles.
function readWkb(hex) {
  const bytes = new Uint8Array(hex.length / 2)
  for (let k = 0; k < bytes.length; k++) bytes[k] = parseInt(hex.substr(k * 2, 2), 16)
  const view = new DataView(bytes.buffer)
  let at = 0
  let srid = null
  const geometry = () => {
    const little = view.getUint8(at) === 1
    at += 1
    let type = view.getUint32(at, little)
    at += 4
    let dims = 2
    if (type & 0x20000000) {
      srid = view.getUint32(at, little)
      at += 4
    }
    if (type & 0x80000000) dims++
    if (type & 0x40000000) dims++
    type &= 0x0fffffff
    if (type > 1000) {
      dims += type >= 3000 ? 2 : 1
      type %= 1000
    }
    const dbl = () => {
      const v = view.getFloat64(at, little)
      at += 8
      return v
    }
    const point = () => {
      const p = [dbl(), dbl()]
      for (let d = 2; d < dims; d++) dbl()
      return p
    }
    const count = () => {
      const n = view.getUint32(at, little)
      at += 4
      return n
    }
    const many = (fn) => Array.from({ length: count() }, fn)
    switch (type) {
      case 1: {
        const p = point()
        if (Number.isNaN(p[0])) throw new Error('EMPTY')
        return { type: 'Point', coordinates: p }
      }
      case 2:
        return { type: 'LineString', coordinates: many(point) }
      case 3:
        return { type: 'Polygon', coordinates: many(() => many(point)) }
      case 4:
        return { type: 'MultiPoint', coordinates: many(() => geometry().coordinates) }
      case 5:
        return { type: 'MultiLineString', coordinates: many(() => geometry().coordinates) }
      case 6:
        return { type: 'MultiPolygon', coordinates: many(() => geometry().coordinates) }
      case 7:
        return { type: 'GeometryCollection', geometries: many(geometry) }
      default:
        throw new Error(`a WKB shape, not type ${type}`)
    }
  }
  const g = geometry()
  if (at !== bytes.length) throw new Error('the end of the bytes')
  return { geometry: g, srid, how: srid ? `PostGIS EWKB, SRID ${srid}` : 'WKB' }
}

function fromGeoJson(o) {
  if (!o || typeof o !== 'object') return null
  if (o.type === 'Feature') return o.geometry ? fromGeoJson(o.geometry) : null
  if (o.type === 'FeatureCollection') {
    const gs = (o.features || []).map((f) => f && f.geometry).filter(Boolean)
    return gs.length ? { type: 'GeometryCollection', geometries: gs } : null
  }
  if (!KINDS.includes(o.type)) return null
  if (o.type === 'GeometryCollection') return Array.isArray(o.geometries) ? o : null
  return Array.isArray(o.coordinates) ? { type: o.type, coordinates: o.coordinates } : null
}

const valid = (g) => {
  let ok = true
  let any = false
  eachPoint(g, (p) => {
    any = true
    if (!(Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90)) ok = false
  })
  return any && ok
}

/** { geometry (lng, lat), how, note? } or a sentence saying why not. */
function read(raw, settings) {
  const s = String(raw).trim()
  const latFirst = (settings && settings.order) !== 'lng-first'
  let r = null
  if (/^(SRID=\d+;)?\s*[A-Za-z]+\s*(Z|M|ZM)?\s+EMPTY$/i.test(s)) return 'This shape is empty: it has no coordinates to put on the map.'
  try {
    if (/^(SRID=\d+;)?\s*[A-Za-z]+\s*(Z|M|ZM)?\s*\(/i.test(s)) r = readWkt(s)
    else if (/^[0-9A-Fa-f]+$/.test(s) && s.length % 2 === 0 && s.length >= 42 && /^0[01]/.test(s)) r = readWkb(s)
  } catch (e) {
    return e.message === 'EMPTY' ? 'This shape is empty: it has no coordinates to put on the map.' : `This reads like a shape but isn’t one Map can follow: it expected ${e.message}.`
  }
  if (!r && /^[[{]/.test(s)) {
    let o
    try {
      o = JSON.parse(s)
    } catch {
      return 'This starts like JSON but isn’t valid JSON, so Map can’t read a place from it.'
    }
    const g = fromGeoJson(o)
    if (g) r = { geometry: g, srid: null, how: 'GeoJSON' }
    else if (Array.isArray(o) && o.length >= 2 && o.length <= 3 && o.every((x) => typeof x === 'number'))
      r = { geometry: { type: 'Point', coordinates: [o[0], o[1]] }, srid: null, how: '[longitude, latitude], as GeoJSON orders them' }
    else if (o && typeof o === 'object' && typeof o.lat === 'number' && typeof (o.lng ?? o.lon ?? o.long ?? o.longitude) === 'number')
      r = { geometry: { type: 'Point', coordinates: [o.lng ?? o.lon ?? o.long ?? o.longitude, o.lat] }, srid: null, how: 'an object with lat and lng' }
    else if (o && typeof o === 'object' && typeof o.latitude === 'number' && typeof o.longitude === 'number')
      r = { geometry: { type: 'Point', coordinates: [o.longitude, o.latitude] }, srid: null, how: 'an object with latitude and longitude' }
  }
  if (!r) {
    const m = s.match(/^(\()?\s*([-+]?\d+(?:\.\d+)?)\s*[,;\s]\s*([-+]?\d+(?:\.\d+)?)\s*(\))?$/)
    if (m && !!m[1] === !!m[4]) {
      const a = Number(m[2])
      const b = Number(m[3])
      // (x,y) in brackets is PostgreSQL's point type: x is the longitude. Bare pairs follow the setting.
      const point = !!m[1]
      const first = point ? false : latFirst
      let lat = first ? a : b
      let lng = first ? b : a
      let note = null
      if (Math.abs(lat) > 90 && Math.abs(lng) <= 90) {
        ;[lat, lng] = [lng, lat]
        note = `The ${first ? 'first' : 'second'} number is past 90, so it can’t be a latitude: read the other way round.`
      }
      const how = point ? '(x, y): longitude, latitude, as PostgreSQL’s point writes them' : first ? 'latitude, longitude' : 'longitude, latitude'
      r = { geometry: { type: 'Point', coordinates: [lng, lat] }, srid: null, how, note }
    }
  }
  if (!r) return 'This doesn’t read as a place: Map reads WKT, PostGIS geometry, GeoJSON, or a latitude and longitude like 51.5074, -0.1278.'
  if (r.srid === 3857) {
    r.geometry = mapCoords(r.geometry, fromMercator)
    r.note = 'In Web Mercator metres (SRID 3857), turned into degrees for the map.'
  } else if (!valid(r.geometry)) {
    return r.srid && r.srid !== 4326
      ? `This shape is in SRID ${r.srid}, whose numbers aren’t degrees, so Map can’t place it. Ask for it in degrees with ST_Transform(geom, 4326).`
      : 'These numbers aren’t degrees of longitude and latitude (one is past 180 or 90), so Map can’t place them. If the shape is in another system, ask for it with ST_Transform(geom, 4326).'
  }
  return r
}

// ── Measuring ───────────────────────────────────────────────────────────────────────────────────────────────────

const rad = (d) => (d * Math.PI) / 180
function haversine(a, b) {
  const dLat = rad(b[1] - a[1])
  const dLng = rad(b[0] - a[0])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}
const lineLength = (c) => c.slice(1).reduce((sum, p, k) => sum + haversine(c[k], p), 0)
// A ring's area on the sphere (the method d3 and Turf use).
function ringArea(c) {
  let s = 0
  for (let k = 0; k < c.length - 1; k++) s += rad(c[k + 1][0] - c[k][0]) * (2 + Math.sin(rad(c[k][1])) + Math.sin(rad(c[k + 1][1])))
  return Math.abs((s * R * R) / 2)
}
const polygonArea = (rings) => Math.max(0, ringArea(rings[0]) - rings.slice(1).reduce((a, r) => a + ringArea(r), 0))

function measure(g) {
  let length = 0
  let area = 0
  let points = 0
  const walk = (x) => {
    if (x.type === 'GeometryCollection') return x.geometries.forEach(walk)
    if (x.type === 'LineString') length += lineLength(x.coordinates)
    if (x.type === 'MultiLineString') x.coordinates.forEach((l) => (length += lineLength(l)))
    if (x.type === 'Polygon') area += polygonArea(x.coordinates)
    if (x.type === 'MultiPolygon') x.coordinates.forEach((p) => (area += polygonArea(p)))
  }
  walk(g)
  let w = 180, s = 90, e = -180, n = -90
  eachPoint(g, (p) => {
    points++
    w = Math.min(w, p[0])
    e = Math.max(e, p[0])
    s = Math.min(s, p[1])
    n = Math.max(n, p[1])
  })
  return { length, area, points, bounds: [w, s, e, n], center: [(w + e) / 2, (s + n) / 2] }
}

const KIND_WORDS = { Point: 'A point', MultiPoint: 'Points', LineString: 'A line', MultiLineString: 'Lines', Polygon: 'An area', MultiPolygon: 'Areas', GeometryCollection: 'Shapes' }
const fix = (n, d = 5) => Number(n.toFixed(d)).toString()
const latLng = ([lng, lat]) => `${fix(lat)}, ${fix(lng)}`
function distance(m, units) {
  if (units === 'mi') {
    const mi = m / 1609.344
    return mi < 0.2 ? `${Math.round(m * 3.28084).toLocaleString('en-US')} ft` : `${mi < 10 ? mi.toFixed(2) : Math.round(mi).toLocaleString('en-US')} mi`
  }
  return m < 1000 ? `${Math.round(m).toLocaleString('en-US')} m` : `${m < 10000 ? (m / 1000).toFixed(2) : Math.round(m / 1000).toLocaleString('en-US')} km`
}
function areaText(m2, units) {
  if (units === 'mi') {
    const mi2 = m2 / 2589988.11
    return mi2 < 0.1 ? `${Math.round(m2 / 4046.856).toLocaleString('en-US')} acres` : `${mi2 < 10 ? mi2.toFixed(2) : Math.round(mi2).toLocaleString('en-US')} sq mi`
  }
  const km2 = m2 / 1e6
  return km2 < 0.1 ? `${(m2 / 10000).toFixed(2)} ha` : `${km2 < 10 ? km2.toFixed(2) : Math.round(km2).toLocaleString('en-US')} km²`
}

// ── Drawing ─────────────────────────────────────────────────────────────────────────────────────────────────────

let map = null
let shape = null
let world = null
let inset = null
let insetDot = null
let scale = null
let scaleUnits = null
let ink = null
const cssVar = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
// Past this zoom the 1:110m world is too coarse to trust (a coast becomes a triangle): close up, the shape sits on a plain
// grid with a scale bar, and a small world map in the corner says where it is.
const CLOSE = 6
// world.js keeps countries that cross the date line (Russia, Fiji) in plain degrees, jumping from 180 to -180: drawn as
// is, those edges run the long way round and cross the whole map. Each ring is made continuous instead.
function unwrapRings(fc) {
  const ring = (r) => {
    let prev
    return r.map(([x, y]) => {
      if (prev !== undefined) {
        while (x - prev > 180) x -= 360
        while (x - prev < -180) x += 360
      }
      prev = x
      return [x, y]
    })
  }
  for (const f of fc.features) {
    const g = f.geometry
    if (!g) continue
    if (g.type === 'Polygon') g.coordinates = g.coordinates.map(ring)
    if (g.type === 'MultiPolygon') g.coordinates = g.coordinates.map((p) => p.map(ring))
  }
  return fc
}
const worldTopo = () => unwrapRings(topojson.feature(window.KT_WORLD, window.KT_WORLD.objects.countries))

const makeInset = () =>
  new (L.Control.extend({
    options: { position: 'bottomleft' },
    onAdd() {
      const box = L.DomUtil.create('div', 'kt-inset')
      box.title = 'Where this is'
      return box
    },
  }))()

function closeUp() {
  const close = map.getZoom() > CLOSE
  map.getContainer().classList.toggle('kt-close', close)
  if (close && map.hasLayer(world)) map.removeLayer(world)
  if (!close && !map.hasLayer(world)) world.addTo(map).bringToBack()
  inset.getContainer().style.display = close ? '' : 'none'
  if (close) insetMap().invalidateSize()
}

let small = null
function insetMap() {
  if (small) return small
  small = L.map(inset.getContainer(), { center: [20, 0], zoom: -1.25, minZoom: -2, zoomSnap: 0.25, worldCopyJump: true, zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false, zoomAnimation: false, fadeAnimation: false, preferCanvas: true })
  small.smallWorld = L.geoJSON(worldTopo(), { interactive: false, style: () => ({ color: ink.border, weight: 0.4, fillColor: ink.land, fillOpacity: 1 }) }).addTo(small)
  small.setView([20, 0], 0, { animate: false })
  return small
}

function draw(root, r, units) {
  const dark = document.documentElement.dataset.theme === 'dark'
  ink = dark ? { water: '#161c1f', land: '#2a3035', border: '#4a535a', grid: '#232a2e' } : { water: '#e6edf2', land: '#fbfbf9', border: '#b9c2c9', grid: '#e9edf0' }
  document.documentElement.style.setProperty('--kt-water', ink.water)
  document.documentElement.style.setProperty('--kt-land', ink.land)
  document.documentElement.style.setProperty('--kt-grid', ink.grid)
  let el = document.getElementById('kt-map')
  if (!el || !map) {
    el = document.createElement('div')
    el.id = 'kt-map'
    root.append(el)
    // No animations: a sealed view redraws in one step (and repaints reliably without a graphics card).
    map = L.map(el, { zoomControl: true, attributionControl: true, worldCopyJump: true, minZoom: 1, maxZoom: 14, zoomSnap: 0.25, zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false, inertia: false, preferCanvas: true })
    // A view before any layer: Leaflet's canvas renderer can't place a line on a map that has none yet.
    map.setView([20, 0], 1, { animate: false })
    map.attributionControl.setPrefix(false).addAttribution('Natural Earth')
    world = L.geoJSON(worldTopo(), { interactive: false, style: () => ({ color: ink.border, weight: 0.8, fillColor: ink.land, fillOpacity: 1 }) }).addTo(map)
    inset = makeInset().addTo(map)
    map.on('zoomend', closeUp)
    small = null
  } else root.append(el)
  // The theme can change while the panel is open: the world follows it.
  world.setStyle({ color: ink.border, fillColor: ink.land })
  if (small) small.smallWorld.setStyle({ color: ink.border, fillColor: ink.land })
  if (scaleUnits !== units) {
    if (scale) scale.remove()
    scale = L.control.scale({ position: 'bottomright', metric: units === 'km', imperial: units === 'mi', maxWidth: 90 }).addTo(map)
    scaleUnits = units
  }
  if (shape) shape.remove()
  const accent = cssVar('--kt-accent', '#2f6b4f')
  shape = L.geoJSON(r.geometry, {
    style: (f) => (f && f.geometry && /Point/.test(f.geometry.type) ? {} : { color: accent, weight: 2.5, fillColor: accent, fillOpacity: 0.18 }),
    pointToLayer: (_f, at) => L.circleMarker(at, { radius: 6, color: '#ffffff', weight: 2, fillColor: accent, fillOpacity: 1 }),
  }).addTo(map)
  const [w, s, e, n] = r.m.bounds
  // Measure the box first, then place the shape in it: placing before the box has its size left it off-centre.
  const place = () => {
    map.invalidateSize({ pan: false })
    // A point (or anything under ~50 m across) sits at country scale, where the bundled world reads well.
    if (r.geometry.type === 'Point' || (e - w < 0.0005 && n - s < 0.0005)) map.setView([(s + n) / 2, (w + e) / 2], 5, { animate: false })
    else map.fitBounds([[s, w], [n, e]], { padding: [24, 24], maxZoom: 13, animate: false })
    closeUp()
    if (insetDot) insetDot.remove()
    // The inset shows most of the world, centred on the shape, so its dot is always in view.
    insetMap().setView([Math.max(-50, Math.min(60, (s + n) / 2)), (w + e) / 2], -1.25, { animate: false })
    insetDot = L.circleMarker([(s + n) / 2, (w + e) / 2], { radius: 3.5, color: '#ffffff', weight: 1.5, fillColor: accent, fillOpacity: 1 }).addTo(insetMap())
  }
  place()
  requestAnimationFrame(place)
}

function render(r, settings) {
  const units = (settings && settings.units) === 'mi' ? 'mi' : 'km'
  r.m = measure(r.geometry)
  const root = document.getElementById('kt-root')
  const keep = document.getElementById('kt-map')
  root.textContent = ''
  const when = document.createElement('p')
  when.className = 'when'
  const b = document.createElement('b')
  const single = r.geometry.type === 'Point'
  b.textContent = KIND_WORDS[r.geometry.type] || 'A shape'
  const extra = single ? ` at ${latLng(r.geometry.coordinates)}.` : `, ${r.m.points.toLocaleString('en-US')} points.`
  when.append(b, extra)
  root.append(when)
  if (keep) root.append(keep)
  draw(root, r, units)
  const rows = []
  if (!single) rows.push(['Centre', latLng(r.m.center)], ['Bounds', `${fix(r.m.bounds[1], 4)}, ${fix(r.m.bounds[0], 4)} to ${fix(r.m.bounds[3], 4)}, ${fix(r.m.bounds[2], 4)}`])
  if (r.m.length) rows.push(['Length', distance(r.m.length, units)])
  if (r.m.area) rows.push(['Area', areaText(r.m.area, units)])
  rows.push(['Read as', r.how])
  const dl = document.createElement('dl')
  for (const [k, v] of rows) {
    const dt = document.createElement('dt')
    dt.textContent = k
    const dd = document.createElement('dd')
    dd.textContent = v
    dl.append(dt, dd)
  }
  root.append(dl)
  if (r.note) {
    const p = document.createElement('p')
    p.className = 'note'
    p.textContent = r.note
    root.append(p)
  }
  const row = document.createElement('div')
  row.className = 'row'
  const gj = document.createElement('button')
  gj.textContent = 'Copy GeoJSON'
  gj.onclick = () => keytrail.copy(JSON.stringify(r.geometry))
  const ll = document.createElement('button')
  ll.textContent = single ? 'Copy lat, lng' : 'Copy centre'
  ll.onclick = () => keytrail.copy(latLng(single ? r.geometry.coordinates : r.m.center))
  row.append(gj, ll)
  root.append(row)
}

if (typeof keytrail !== 'undefined')
  keytrail.onValue(({ value, settings }) => {
    if (value === null || value === undefined || String(value).trim() === '') return keytrail.show.problem('This cell is empty, so there’s no place to show.')
    const r = read(value, settings)
    if (typeof r === 'string') return keytrail.show.problem(r)
    render(r, settings)
  })
