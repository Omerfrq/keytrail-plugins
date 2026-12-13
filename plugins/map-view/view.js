// Map view: every row on show, on a world map, beside Table and JSON. Each row's place comes from one column (PostGIS
// geometry or geography as stored, WKT, GeoJSON, a "lat, lng" pair) or from a latitude and a longitude column. The map
// is Natural Earth's, bundled here: no tiles, so nothing about the rows is sent anywhere. Many points are drawn as
// groups with their counts; a click on a point shows its row, and Show row picks it in the table.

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


// ── Which columns hold the place ────────────────────────────────────────────────────────────────────────────────

// The last part of the name: lat, location.latitude (MongoDB's nested fields), geo_lat, pickup-lng, or camelCase
// (geoLat, pickupLongitude).
const LAT_RE = { test: (n) => /(^|[._ -])(lat|latitude)$/i.test(n) || /[a-z0-9](Lat|Latitude|LAT|LATITUDE)$/.test(n) }
const LNG_RE = { test: (n) => /(^|[._ -])(lng|lon|long|longitude)$/i.test(n) || /[a-z0-9](Lng|Lon|Long|Longitude|LNG|LON|LONGITUDE)$/.test(n) }
const stem = (name) => name.toLowerCase().replace(/(latitude|longitude|lat|lng|lon|long)$/, '')

/** The ways these rows can be placed: a column that reads as places, or a latitude column with its longitude. */
function sources(data, settings) {
  const out = []
  const names = data.columns.map((c) => c.name)
  const sample = (k) => data.rows.slice(0, 200).map((r) => r[k]).filter((v) => v !== null && v !== '').slice(0, 20)
  const order = [...new Set([...data.matched, ...names])]
  for (const name of order) {
    const k = names.indexOf(name)
    if (k < 0 || LAT_RE.test(name) || LNG_RE.test(name)) continue
    const s = sample(k)
    if (!s.length) continue
    const ok = s.filter((v) => typeof read(v, settings) !== 'string').length
    if (ok * 2 >= s.length) out.push({ label: name, place: (row) => (row[k] === null || row[k] === '' ? null : read(row[k], settings)) })
  }
  for (const lat of names.filter((n) => LAT_RE.test(n))) {
    const lng = names.find((n) => LNG_RE.test(n) && stem(n) === stem(lat)) || names.find((n) => LNG_RE.test(n))
    if (!lng) continue
    const a = names.indexOf(lat)
    const b = names.indexOf(lng)
    out.push({
      label: `${lat}, ${lng}`,
      place: (row) => {
        if (row[a] === null || row[b] === null || row[a] === '' || row[b] === '') return null
        const y = Number(row[a])
        const x = Number(row[b])
        if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(y) > 90 || Math.abs(x) > 180) return 'not degrees'
        return { geometry: { type: 'Point', coordinates: [x, y] } }
      },
    })
  }
  return out
}

const LABEL_RE = /^(name|title|label|display_?name|full_?name|.*_name|city|place|address)$/i
function labelColumn(data, skip) {
  const names = data.columns.map((c) => c.name)
  const byName = names.findIndex((n) => LABEL_RE.test(n) && !skip.includes(n))
  if (byName >= 0) return byName
  const text = data.columns.findIndex((c) => (c.type === 'text' || !c.type) && !skip.includes(c.name) && !/id$/i.test(c.name))
  return text >= 0 ? text : 0
}

// ── Drawing ─────────────────────────────────────────────────────────────────────────────────────────────────────

const AUTO_GROUP = 1500
// Rows drawn as pills with their price or name, like a listings map; past this many (or with Draw rows as Dots), dots.
const PILLS_MAX = 300
// Past this zoom even the 1:50m coast is too coarse to trust: the places sit on a plain grid with the scale bar.
const CLOSE = 8
const fmt = (n) => n.toLocaleString('en-US')
const cssVar = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
let map = null
let world = null
let layer = null
let labels = null
let countries = []
let ink = null
let state = null
let fitKey = null
let pick = 0

function centre(g) {
  let w = 180, s = 90, e = -180, n = -90
  eachPoint(g, (p) => {
    w = Math.min(w, p[0]); e = Math.max(e, p[0]); s = Math.min(s, p[1]); n = Math.max(n, p[1])
  })
  return { at: [(s + n) / 2, (w + e) / 2], bounds: [[s, w], [n, e]] }
}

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

// Where a country's name goes: the middle of its biggest piece, and that piece's size, to tell whether the name fits.
function countryLabels(fc) {
  return fc.features
    .map((f) => {
      const g = f.geometry
      if (!g || !f.properties || !f.properties.name) return null
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []
      let best = null
      for (const poly of polys) {
        const r = poly[0]
        let w = 180, s = 90, e = -180, n = -90
        for (const [x, y] of r) {
          w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y)
        }
        const area = (e - w) * (n - s)
        if (!best || area > best.area) best = { area, w, s, e, n, r }
      }
      if (!best) return null
      const lng = best.r.reduce((t, p) => t + p[0], 0) / best.r.length
      const lat = best.r.reduce((t, p) => t + p[1], 0) / best.r.length
      const name = f.properties.name.replace(/^Dem\. Rep\. /, 'DR ').replace(/ and /g, ' & ')
      return { name, at: [lat, lng], box: [[best.s, best.w], [best.n, best.e]] }
    })
    .filter(Boolean)
}

/** Country names, then cities as you zoom in, placed so that no two overlap. Drawn under the rows, never clickable. */
function drawLabels() {
  if (!labels) return
  labels.clearLayers()
  const z = map.getZoom()
  const view = map.getBounds().pad(0.1)
  const taken = state && state.boxes ? state.boxes.map((r) => [...r]) : []
  const fits = (x, y, w, h) => {
    const r = [x - 4, y - 3, x + w + 4, y + h + 3]
    if (taken.some((t) => r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1])) return false
    taken.push(r)
    return true
  }
  const put = (at, cls, text, w, h, dot) => {
    const node = el('span', cls, text)
    if (dot) node.prepend(el('i'))
    L.marker(at, { icon: L.divIcon({ className: 'lbl', html: node, iconSize: [0, 0] }), interactive: false, keyboard: false, pane: 'labels' }).addTo(labels)
  }
  const doCountries = () => {
    if (z < 1.5 || z > 6.5) return
    for (const c of countries) {
      if (!view.contains(c.at)) continue
      const a = map.latLngToContainerPoint(c.box[0])
      const b = map.latLngToContainerPoint(c.box[1])
      const text = z < 3 ? c.name.toUpperCase() : c.name.toUpperCase()
      const w = text.length * 7 + 6
      if (Math.abs(b.x - a.x) < w * 0.7 || Math.abs(a.y - b.y) < 12) continue
      const p = map.latLngToContainerPoint(c.at)
      if (fits(p.x - w / 2, p.y - 7, w, 14)) put(c.at, 'lbl-country', text)
    }
  }
  const doCities = () => {
    if (z < 2.75) return
    for (const [name, lat, lng, rank, cap, minZoom] of window.KT_PLACES || []) {
      if (minZoom > z + 1.2 || !view.contains([lat, lng])) continue
      const p = map.latLngToContainerPoint([lat, lng])
      const w = name.length * 6.4 + 14
      if (fits(p.x - 4, p.y - 8, w, 16)) put([lat, lng], cap ? 'lbl-city cap' : 'lbl-city', name, w, 16, true)
    }
  }
  if (z < 4.5) {
    doCountries()
    doCities()
  } else {
    doCities()
    doCountries()
  }
}

function makeMap(el) {
  map = L.map(el, { zoomControl: false, attributionControl: true, worldCopyJump: true, minZoom: 1, maxZoom: 14, zoomSnap: 0.25, zoomDelta: 0.75, zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false, inertia: false, preferCanvas: true })
  // A view before any layer: Leaflet's canvas renderer can't place a line on a map that has none yet.
  map.setView([20, 0], 1, { animate: false })
  map.attributionControl.setPrefix(false).addAttribution('Natural Earth')
  map.createPane('labels').style.zIndex = 450
  const fc = unwrapRings(topojson.feature(window.KT_WORLD, window.KT_WORLD.objects.countries))
  countries = countryLabels(fc)
  world = L.geoJSON(fc, { interactive: false, style: () => ({ color: ink.border, weight: 0.7, fillColor: ink.land, fillOpacity: 1 }) }).addTo(map)
  labels = L.layerGroup().addTo(map)
  L.control.zoom({ position: 'bottomright', zoomInTitle: 'Zoom in', zoomOutTitle: 'Zoom out' }).addTo(map)
  L.control.scale({ position: 'bottomleft', maxWidth: 90 }).addTo(map)
  map.on('zoomend', closeUp)
  map.on('popupopen', (e) => e.popup._source && e.popup._source.closeTooltip && e.popup._source.closeTooltip())
  // Groups regroup and pills make room for each other at each zoom, then the place names fit around them.
  // Not while a card is open (Leaflet pans to fit it, and a redraw would close it): they catch up when it closes.
  const cardOpen = () => !!(map._popup && map._popup.isOpen())
  map.on('moveend', () => {
    if (state && !cardOpen()) drawPlaces()
    drawLabels()
  })
  map.on('popupclose', () => setTimeout(() => {
    if (state && !cardOpen()) {
      drawPlaces()
      drawLabels()
    }
  }, 0))
}

function closeUp() {
  const close = map.getZoom() > CLOSE
  map.getContainer().classList.toggle('kt-close', close)
  if (close && map.hasLayer(world)) map.removeLayer(world)
  if (!close && !map.hasLayer(world)) world.addTo(map).bringToBack()
}

const el = (tag, cls, text) => {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text !== undefined) n.textContent = text
  return n
}
const titleOf = (i) => {
  const v = state.data.rows[i][state.label]
  return v === null || v === '' ? `Row ${fmt(i + 1)}` : String(v).slice(0, 80)
}
// The pill's words: a price-like number when the rows have one (like a listings map), else the row's name.
const PRICE_RE = /^(price|amount|total|cost|fare|rent|fee|revenue|value|salary|budget|balance|.*_(price|amount|total|cost))$/i
function pillColumn(data, label, skip) {
  const top = data.rows.slice(0, 50)
  return data.columns.findIndex((c, k) => PRICE_RE.test(c.name) && !skip.includes(c.name) && k !== label && top.some((r) => r[k]) && top.every((r) => r[k] === null || r[k] === '' || /^-?\d+(\.\d+)?$/.test(r[k])))
}
function pillText(i) {
  const { data, pill } = state
  const v = pill >= 0 ? data.rows[i][pill] : null
  if (v !== null && v !== undefined && v !== '') {
    const n = Number(v)
    return Math.abs(n) >= 1000 ? fmt(Math.round(n)) : String(Number(n.toFixed(2)))
  }
  const t = titleOf(i)
  return t.length > 18 ? t.slice(0, 17) + '…' : t
}

// A second, short detail for the hover tip and the card's header: a column like city or status, not an id or the place.
function detailColumn(data, label, skip) {
  const top = data.rows.slice(0, 50)
  return data.columns.findIndex(
    (c, k) =>
      k !== label &&
      !skip.includes(c.name) &&
      !/(^|_)id$|^uuid$/i.test(c.name) &&
      (c.type === 'text' || !c.type) &&
      top.some((r) => r[k]) &&
      top.every((r) => r[k] === null || r[k].length <= 32),
  )
}
const ARROW = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>'
const COPY = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>'

function tipHtml(i) {
  const box = el('div', 'tip')
  box.append(el('b', '', titleOf(i)))
  const d = state.detail >= 0 ? state.data.rows[i][state.detail] : null
  if (d) box.append(el('span', '', d))
  return box
}

/** The card a click opens: the row's name and where it is, up to six short fields, then its place and Show row. */
function card(p) {
  const { data, label, skip, detail } = state
  const i = p.i
  const row = data.rows[i]
  const box = el('div', 'card')
  const head = el('div', 'head')
  head.append(el('span', 'mark'))
  const words = el('div', 'words')
  words.append(el('b', '', titleOf(i)))
  words.append(el('span', '', [data.table, detail >= 0 && row[detail] ? row[detail] : null, `row ${fmt(i + 1)}`].filter(Boolean).join(' · ')))
  head.append(words)
  const x = el('button', 'x')
  x.title = 'Close'
  x.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'
  x.onclick = () => map.closePopup()
  head.append(x)
  box.append(head)
  const dl = el('dl')
  let shown = 0
  data.columns.forEach((c, k) => {
    if (shown >= 6 || k === label || k === detail || skip.includes(c.name)) return
    const v = row[k]
    if (v !== null && v.length > 48) return
    const line = el('div', 'line')
    line.append(el('dt', '', c.name))
    const dd = el('dd', v === null ? 'null' : /^-?\d+(\.\d+)?$/.test(v) ? 'num' : '', v === null ? 'null' : v)
    dd.title = v === null ? 'NULL' : v
    line.append(dd)
    dl.append(line)
    shown++
  })
  if (shown) box.append(dl)
  const foot = el('div', 'foot')
  const where = `${p.at[0].toFixed(4)}, ${p.at[1].toFixed(4)}`
  const copy = el('button', 'where')
  copy.innerHTML = `<span>${where}</span>${COPY}`
  copy.title = p.point ? 'Copy the latitude and longitude' : 'Copy the centre’s latitude and longitude'
  copy.onclick = () => {
    keytrail.copy(where)
    copy.classList.add('done')
    copy.querySelector('span').textContent = 'Copied'
    setTimeout(() => {
      copy.classList.remove('done')
      copy.querySelector('span').textContent = where
    }, 1400)
  }
  const show = el('button', 'show')
  show.innerHTML = `Show row ${ARROW}`
  show.title = 'Show this row in the table'
  show.onclick = () => keytrail.showRow(i)
  foot.append(copy, show)
  box.append(foot)
  return box
}

const TIP = { direction: 'top', offset: [0, -6], className: 'kt-tip', opacity: 1 }
const POP = { maxWidth: 300, minWidth: 248, closeButton: false, className: 'kt-pop', offset: [0, -4], autoPanPadding: [24, 24] }

const compact = (n) => (n < 1000 ? String(n) : n < 10000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : `${Math.round(n / 1000)}k`)

/** The outline around a group's places (a convex hull, monotone chain), or null when they sit on a point or a line. */
function outline(points) {
  const pts = [...new Map(points.map((p) => [`${p[0]},${p[1]}`, [p[1], p[0]]])).values()].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (pts.length < 3) return null
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list) => {
    const out = []
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop()
      out.push(p)
    }
    return out
  }
  const lower = half(pts)
  const upper = half([...pts].reverse())
  const ring = [...lower.slice(0, -1), ...upper.slice(0, -1)]
  return ring.length >= 3 ? ring.map(([x, y]) => [y, x]) : null
}

function drawPlaces() {
  if (layer) layer.remove()
  layer = L.layerGroup().addTo(map)
  const dark = document.documentElement.dataset.theme === 'dark'
  const ink2 = dark ? '#ececec' : '#222222'
  const { placed, grouped } = state
  const dot = (at) => L.circleMarker(at, { radius: placed.length > 2000 ? 3.5 : 4.5, color: dark ? '#111' : '#ffffff', weight: 1.5, fillColor: ink2, fillOpacity: 1 })
  // A pill on the place, with its price or name; black while its card is open.
  const pin = (p) => {
    const node = el('span', 'pill', pillText(p.i))
    const m = L.marker(p.at, { icon: L.divIcon({ className: 'pin', html: node, iconSize: [0, 0] }), riseOnHover: true, keyboard: false })
    m.on('popupopen', () => {
      node.classList.add('on')
      m.setZIndexOffset(2000)
    })
    m.on('popupclose', () => {
      node.classList.remove('on')
      m.setZIndexOffset(0)
    })
    return m
  }
  const pills = !grouped && (state.style === 'points' ? placed.length <= 2000 : state.style !== 'dots' && placed.length <= PILLS_MAX)
  // Where the rows are drawn, in the view's pixels: place names keep out of these (drawLabels).
  const boxes = (state.boxes = [])
  const box = (at, w, h) => {
    const c = map.latLngToContainerPoint(at)
    const r = [c.x - w / 2, c.y - h / 2, c.x + w / 2, c.y + h / 2]
    return r
  }
  const hits = (r) => boxes.some((t) => r[0] < t[2] + 3 && r[2] + 3 > t[0] && r[1] < t[3] + 2 && r[3] + 2 > t[1])
  if (!grouped) {
    // Pills first where they fit; a pill that would overlap one already placed is a dot until you zoom in, as on a
    // listings map. The open card's pill always stays a pill.
    const open = map._popup && map._popup.isOpen() ? map._popup._kt : null
    const order = pills ? [...placed].sort((x, y) => (y.i === open) - (x.i === open)) : placed
    const asDot = []
    for (const p of order) {
      if (!p.point) L.geoJSON(p.geometry, { interactive: false, style: { color: ink2, weight: 1.5, opacity: 0.8, fillColor: ink2, fillOpacity: 0.07 } }).addTo(layer)
      if (pills) {
        const r = box(p.at, pillText(p.i).length * 7 + 20, 24)
        if (hits(r)) {
          asDot.push(p)
          continue
        }
        boxes.push(r)
      }
      const one = pills ? pin(p) : dot(p.at)
      if (!pills) boxes.push(box(p.at, 10, 10))
      one.bindTooltip(() => tipHtml(p.i), pills ? { ...TIP, offset: [0, -16] } : TIP)
      one.bindPopup(() => card(p), pills ? { ...POP, offset: [0, -12] } : POP)
      one.on('popupopen', (e) => (e.popup._kt = p.i))
      one.addTo(layer)
    }
    for (const p of asDot) {
      boxes.push(box(p.at, 10, 10))
      dot(p.at).bindTooltip(() => tipHtml(p.i), TIP).bindPopup(() => card(p), POP).on('popupopen', (e) => (e.popup._kt = p.i)).addTo(layer).bringToBack()
    }
    return
  }
  // Groups: each place joins the first group whose first place is within 60 px at this zoom, else starts one. Groups
  // are drawn at their first place, so two are never closer than 60 px and their circles (44 px at most) never overlap.
  const reach = 60
  const view = map.getBounds().pad(0.25)
  const cells = new Map()
  const bins = []
  for (const p of placed) {
    if (!view.contains(p.at)) continue
    const xy = map.latLngToLayerPoint(p.at)
    const cx = Math.floor(xy.x / reach)
    const cy = Math.floor(xy.y / reach)
    let home = null
    for (let dx = -1; dx <= 1 && !home; dx++)
      for (let dy = -1; dy <= 1 && !home; dy++)
        for (const g of cells.get(`${cx + dx}:${cy + dy}`) || [])
          if (Math.hypot(g.x - xy.x, g.y - xy.y) < reach) {
            home = g
            break
          }
    if (!home) {
      home = { x: xy.x, y: xy.y, at: p.at, n: 0, items: [] }
      const key = `${cx}:${cy}`
      cells.set(key, [...(cells.get(key) || []), home])
      bins.push(home)
    }
    home.n++
    home.items.push(p)
  }
  // Drawn at the middle of their rows, two groups can drift into each other: merge any pair whose circles would touch.
  const sizeOf = (n) => (n === 1 ? 12 : [26, 30, 36, 42][n < 10 ? 0 : n < 100 ? 1 : n < 1000 ? 2 : 3] + 14)
  for (const g of bins) {
    g.mx = g.items.reduce((t, p) => t + p.at[0], 0) / g.n
    g.my = g.items.reduce((t, p) => t + p.at[1], 0) / g.n
    g.px = map.latLngToLayerPoint([g.mx, g.my])
  }
  for (let merged = true; merged; ) {
    merged = false
    for (let x = 0; x < bins.length && !merged; x++)
      for (let y = x + 1; y < bins.length; y++) {
        const A = bins[x]
        const B = bins[y]
        if (A.px.distanceTo(B.px) >= (sizeOf(A.n) + sizeOf(B.n)) / 2 + 2) continue
        A.items.push(...B.items)
        A.mx = (A.mx * A.n + B.mx * B.n) / (A.n + B.n)
        A.my = (A.my * A.n + B.my * B.n) / (A.n + B.n)
        A.n += B.n
        A.px = map.latLngToLayerPoint([A.mx, A.my])
        bins.splice(y, 1)
        merged = true
        break
      }
  }
  for (const b of bins) {
    const at = b.at
    if (b.n === 1) {
      const p = b.items[0]
      boxes.push(box(p.at, 10, 10))
      dot(p.at)
        .bindTooltip(() => tipHtml(p.i), TIP)
        .bindPopup(() => card(p), POP)
        .addTo(layer)
      continue
    }
    // Four sizes, by how many rows: steps read better than a size per count, and the biggest never crowds a city.
    const step = b.n < 10 ? 0 : b.n < 100 ? 1 : b.n < 1000 ? 2 : 3
    const core = [26, 30, 36, 42][step]
    const size = core + 14
    // Drawn at the middle of its rows, so a group sits where they are rather than at the first one found.
    const mid = [b.mx, b.my]
    boxes.push(box(mid, core + 8, core + 8))
    let hull = null
    L.marker(mid, {
      icon: L.divIcon({
        className: `group-icon s${step}`,
        html: `<span class="core" style="width:${core}px;height:${core}px">${compact(b.n)}</span>`,
        iconSize: [size, size],
      }),
      keyboard: false,
      riseOnHover: true,
    })
      // Resting on a group outlines the area its rows cover.
      .on('mouseover', () => {
        const ring = outline(b.items.map((p) => p.at))
        // Only when the area is bigger than the circle: a tight group's outline would hide under it.
        const px = ring && ring.map((ll) => map.latLngToLayerPoint(ll))
        const wide = px && Math.max(Math.max(...px.map((q) => q.x)) - Math.min(...px.map((q) => q.x)), Math.max(...px.map((q) => q.y)) - Math.min(...px.map((q) => q.y))) > core + 16
        if (ring && wide) hull = L.polygon(ring, { color: ink2, weight: 1.5, opacity: 0.55, dashArray: '4 4', fillColor: ink2, fillOpacity: 0.05, interactive: false }).addTo(layer)
      })
      .on('mouseout', () => {
        if (hull) hull.remove()
        hull = null
      })
      .bindTooltip(() => {
        const t = el('div', 'tip')
        t.append(el('b', '', `${fmt(b.n)} rows`), el('span', '', 'Click to zoom in'))
        return t
      }, { ...TIP, offset: [0, -core / 2 - 4] })
      .on('click', () => {
        const lats = b.items.map((p) => p.at[0])
        const lngs = b.items.map((p) => p.at[1])
        const bb = [[Math.min(...lats), Math.min(...lngs)], [Math.max(...lats), Math.max(...lngs)]]
        if (hull) hull.remove()
        hull = null
        if (bb[0][0] === bb[1][0] && bb[0][1] === bb[1][1]) map.setView(bb[0], Math.min(14, map.getZoom() + 3), { animate: false })
        else map.fitBounds(bb, { padding: [40, 40], maxZoom: 14, animate: false })
      })
      .addTo(layer)
  }
}

function fit() {
  const { placed } = state
  if (!placed.length) return
  let s = 90, w = 180, n = -90, e = -180
  for (const p of placed) {
    s = Math.min(s, p.box[0][0]); w = Math.min(w, p.box[0][1]); n = Math.max(n, p.box[1][0]); e = Math.max(e, p.box[1][1])
  }
  map.invalidateSize({ pan: false })
  if (n - s < 0.0005 && e - w < 0.0005) map.setView([(s + n) / 2, (w + e) / 2], placed.length === 1 ? 5 : 12, { animate: false })
  else {
    // Worked out here rather than with fitBounds, which stopped at zoom 1 and left a world-wide table small in the view.
    const a = map.project([n, w], 0)
    const b = map.project([s, e], 0)
    const size = map.getSize()
    const pad = 48
    const z = Math.log2(Math.min((size.x - pad * 2) / Math.max(1e-9, b.x - a.x), (size.y - pad * 2) / Math.max(1e-9, b.y - a.y)))
    const zoom = Math.max(map.getMinZoom(), Math.min(13, Math.floor(z * 4) / 4))
    map.setView(map.unproject(a.add(b).divideBy(2), 0), zoom, { animate: false })
  }
  closeUp()
}

function render(data) {
  const settings = data.settings || {}
  const dark = document.documentElement.dataset.theme === 'dark'
  // Soft and quiet, so the rows stand out: pale land, a gentle blue sea, hairline borders.
  ink = dark ? { water: '#18232c', land: '#25292e', border: '#3b4148', grid: '#2c3137' } : { water: '#cde4f1', land: '#f7f6f2', border: '#d9d5cb', grid: '#ebe9e3' }
  const root = document.documentElement.style
  root.setProperty('--kt-water', ink.water)
  root.setProperty('--kt-land', ink.land)
  root.setProperty('--kt-grid', ink.grid)

  const found = sources(data, settings)
  const bar = document.getElementById('bar')
  const words = document.getElementById('words')
  const pickers = document.getElementById('pick')
  pickers.textContent = ''
  if (!found.length) {
    words.textContent = `None of these ${fmt(data.rows.length)} rows has a place Map view can read: it reads PostGIS geometry, WKT, GeoJSON, a "lat, lng" column, or a latitude and a longitude column.`
    document.getElementById('kt-map').hidden = true
    bar.classList.add('alone')
    return
  }
  document.getElementById('kt-map').hidden = false
  bar.classList.remove('alone')
  if (pick >= found.length) pick = 0
  if (found.length > 1)
    found.forEach((f, k) => {
      const b = document.createElement('button')
      b.textContent = f.label
      b.className = k === pick ? 'on' : ''
      b.title = `Place the rows by ${f.label}`
      b.onclick = () => {
        pick = k
        fitKey = null
        render(data)
      }
      pickers.append(b)
    })
  const src = found[pick]
  const placed = []
  let missing = 0
  let unread = 0
  data.rows.forEach((row, i) => {
    const r = src.place(row)
    if (r === null) return missing++
    if (typeof r === 'string') return unread++
    // read() has already turned Web Mercator into degrees and checked the numbers are degrees.
    const g = r.geometry
    if (!valid(g)) return unread++
    const c = centre(g)
    placed.push({ i, geometry: g, point: g.type === 'Point', at: g.type === 'Point' ? [g.coordinates[1], g.coordinates[0]] : c.at, box: c.bounds })
  })
  const draw = settings.draw || 'auto'
  const skip = src.label.split(', ')
  const lab = labelColumn(data, skip)
  state = { data, placed, label: lab, detail: detailColumn(data, lab, skip), pill: pillColumn(data, lab, skip), style: draw, skip, grouped: draw === 'groups' || (draw === 'auto' && placed.length > AUTO_GROUP && placed.every((p) => p.point)) }

  const parts = [`${fmt(placed.length)} of ${fmt(data.rows.length)} rows on the map`]
  if (data.total > data.rows.length) parts[0] = `${fmt(placed.length)} of the first ${fmt(data.rows.length)} rows on the map`
  if (missing) parts.push(`${fmt(missing)} with no place`)
  if (unread) parts.push(`${fmt(unread)} that don’t read as one`)
  words.textContent = parts.join(' · ')
  words.title = `Placed by ${src.label}.${state.grouped ? ' Close places are grouped; click a group to zoom in.' : ''}`

  if (!map) makeMap(document.getElementById('kt-map'))
  world.setStyle({ color: ink.border, fillColor: ink.land })
  const key = `${data.table}|${data.total}|${data.rows.length}|${src.label}|${placed.length ? placed[0].i + ':' + placed[placed.length - 1].i : ''}`
  if (key !== fitKey) {
    fitKey = key
    fit()
    requestAnimationFrame(() => (fit(), drawPlaces(), drawLabels()))
  }
  drawPlaces()
  drawLabels()
}

document.getElementById('fit').onclick = () => state && fit()
if (typeof keytrail !== 'undefined') keytrail.onRows(render)
