import { useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource, StyleSpecification } from 'maplibre-gl'
import { mesh } from 'topojson-client'
import type { Topology, GeometryCollection } from 'topojson-specification'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import bordersUrl from 'world-atlas/countries-50m.json?url'
import { enclosing, greatCircle, regionFromStroke, unwrap, type LngLat, type Region } from '../game/geo'
import type { Mode, RoundResult } from '../game/state'

// MapLibre cannot find its worker file on its own once Vite has bundled it.
maplibregl.setWorkerUrl(workerUrl)

const HOLD_MS = 350
const MOVE_TOLERANCE_PX = 6
const EMPTY = { type: 'FeatureCollection', features: [] } as GeoJSON.FeatureCollection

const STYLE: StyleSpecification = {
  version: 8,
  projection: { type: 'globe' },
  sources: {
    marble: {
      type: 'raster',
      tiles: [
        'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg',
      ],
      tileSize: 256,
      maxzoom: 8,
      attribution: 'NASA EOSDIS GIBS',
    },
    sentinel: {
      type: 'raster',
      tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'],
      tileSize: 256,
      minzoom: 4,
      maxzoom: 13,
      attribution:
        '<a href="https://s2maps.eu">Sentinel-2 cloudless</a> by EOX (contains modified Copernicus Sentinel data 2016 &amp; 2017)',
    },
    borders: { type: 'geojson', data: EMPTY, attribution: 'Cities: <a href="https://www.geonames.org">GeoNames</a>' },
    region: { type: 'geojson', data: EMPTY },
    line: { type: 'geojson', data: EMPTY },
  },
  layers: [
    { id: 'marble', type: 'raster', source: 'marble', paint: { 'raster-saturation': 0.1 } },
    {
      id: 'sentinel', type: 'raster', source: 'sentinel', minzoom: 5,
      paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0, 6.5, 1], 'raster-brightness-min': 0.04 },
    },
    {
      id: 'borders', type: 'line', source: 'borders',
      paint: {
        'line-color': '#ffffff', 'line-width': 1, 'line-opacity': 0, 'line-opacity-transition': { duration: 500 },
      },
    },
    { id: 'region-fill', type: 'fill', source: 'region', paint: { 'fill-color': '#22e0ff', 'fill-opacity': 0.25 } },
    {
      id: 'region-line', type: 'line', source: 'region',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#22e0ff', 'line-width': 3 },
    },
    {
      id: 'line', type: 'line', source: 'line', layout: { 'line-cap': 'round' },
      paint: { 'line-color': '#ff9f1c', 'line-width': 3, 'line-dasharray': [1, 1.8] },
    },
  ],
  sky: { 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 0.8, 7, 0] },
}

/** Zoom at which the globe has the given radius on screen, at a given latitude. */
function zoomForRadius(px: number, lat: number) {
  return Math.log2((px * 2 * Math.PI * Math.cos((lat * Math.PI) / 180)) / 512)
}
/** Zoom at which the whole globe fills most of a w by h screen. */
function wholeGlobeZoomAt(w: number, h: number, lat: number) {
  // Perspective makes the visible disc smaller than the sphere's true radius, so
  // solve for the radius. MapLibre's camera sits 1.5 screen heights away.
  const disc = Math.min(w * 0.47, h * 0.43)
  const d = 1.5 * h
  return zoomForRadius((disc ** 2 + Math.sqrt(disc ** 4 + (disc * d) ** 2)) / d, lat)
}
function wholeGlobeZoom(map: maplibregl.Map) {
  const { clientWidth: w, clientHeight: h } = map.getContainer()
  return wholeGlobeZoomAt(w, h, map.getCenter().lat)
}

/** Outline as drawable polygon; outlines around a pole are closed over the pole. */
function toPolygon(ring: LngLat[]): GeoJSON.Feature {
  const line = unwrap([...ring, ring[0]])
  const [first, last] = [line[0], line.at(-1)!]
  if (Math.abs(last[0] - first[0]) > 180) {
    const pole = enclosing(ring).center[1] > 0 ? 89.9 : -89.9
    line.push([last[0], pole], [first[0], pole], first)
  }
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [line] } }
}
const toLine = (coordinates: LngLat[]): GeoJSON.Feature => ({
  type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates },
})

function setData(map: maplibregl.Map, source: string, data: GeoJSON.Feature | null) {
  ;(map.getSource(source) as GeoJSONSource | undefined)?.setData(data ?? EMPTY)
}

function pin(className: string, text?: string) {
  const el = document.createElement('div')
  el.className = `pin ${className}`
  if (text) {
    const label = document.createElement('span')
    label.textContent = text
    el.append(label)
  }
  return el
}

interface Props {
  mode: Mode
  /** Changes whenever a new round starts, which zooms back out. */
  roundKey: string
  guessing: boolean
  /** Draw on any drag, instead of only after press-and-hold. */
  drawTool: boolean
  region: Region | null
  /** A pin that is placed but not confirmed yet. */
  draft: LngLat | null
  result: RoundResult | null
  onPoint: (point: LngLat) => void
  onRegion: (region: Region | null) => void
  onHint: (message: string) => void
}

export function Globe(props: Props) {
  const container = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<maplibregl.Map | null>(null)
  // Map event handlers are registered once but must see current props.
  const latest = useRef(props)
  useEffect(() => { latest.current = props })

  const { mode, roundKey, guessing, drawTool, region, draft, result } = props

  useEffect(() => {
    const el = container.current!
    const m = new maplibregl.Map({
      container: el, style: STYLE, center: [-30, 20],
      zoom: wholeGlobeZoomAt(el.clientWidth, el.clientHeight, 20),
      minZoom: -2, maxZoom: 13, maxPitch: 0, dragRotate: false, pitchWithRotate: false,
      attributionControl: { compact: true },
    })
    m.touchZoomRotate.disableRotation()
    m.keyboard.disableRotation()
    m.doubleClickZoom.disable()

    /** Position under the cursor, or null when it is beside the globe. */
    const pick = (x: number, y: number): LngLat | null => {
      const p = m.unproject([x, y])
      const back = m.project(p)
      if (Math.hypot(back.x - x, back.y - y) > 2) return null
      return [((p.lng + 540) % 360) - 180, p.lat]
    }

    m.on('click', (e) => {
      const { mode, guessing, onPoint, onHint, region } = latest.current
      if (!guessing) return
      if (mode === 'confidence') {
        if (!region) onHint('Tap “Draw area”, then circle where you think the city is.')
        return
      }
      const point = pick(e.point.x, e.point.y)
      if (point) onPoint(point)
    })

    // --- Freehand drawing (confidence mode) ---
    let start: { id: number; x: number; y: number } | null = null
    let stroke: LngLat[] | null = null
    let lastXY = [0, 0]
    let timer = 0
    const pointers = new Set<number>()

    const xy = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      return [e.clientX - r.left, e.clientY - r.top] as const
    }
    const extend = (x: number, y: number) => {
      const p = pick(x, y)
      if (!p || !stroke) return
      stroke.push(p)
      lastXY = [x, y]
      if (stroke.length > 1) setData(m, 'region', toLine(unwrap(stroke)))
    }
    const begin = () => {
      if (!start || !pick(start.x, start.y)) return
      m.stop()
      m.dragPan.disable()
      stroke = []
      navigator.vibrate?.(15)
      latest.current.onRegion(null)
      extend(start.x, start.y)
    }
    const end = (commit: boolean) => {
      window.clearTimeout(timer)
      const drawn = stroke
      start = stroke = null
      if (!latest.current.drawTool) m.dragPan.enable()
      if (!drawn) return
      const made = commit ? regionFromStroke(drawn) : null
      setData(m, 'region', made && toPolygon(made.ring))
      if (made) latest.current.onRegion(made)
      else if (commit) latest.current.onHint('That shape was too small. Draw a loop around an area.')
    }

    const down = (e: PointerEvent) => {
      // The primary pointer is the first finger down, so any others are stale.
      if (e.isPrimary) pointers.clear()
      pointers.add(e.pointerId)
      if (pointers.size > 1) return end(false) // a second finger means pinch
      const { mode, guessing, drawTool } = latest.current
      if (mode !== 'confidence' || !guessing || e.button !== 0) return
      const [x, y] = xy(e)
      start = { id: e.pointerId, x, y }
      if (drawTool || e.shiftKey) begin()
      else timer = window.setTimeout(begin, HOLD_MS)
    }
    const move = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return
      const [x, y] = xy(e)
      if (stroke) {
        if (Math.hypot(x - lastXY[0], y - lastXY[1]) >= 4) extend(x, y)
      } else if (Math.hypot(x - start.x, y - start.y) > MOVE_TOLERANCE_PX) {
        window.clearTimeout(timer) // moved before the hold completed: rotating the globe
        start = null
      }
    }
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId)
      if (start?.id === e.pointerId) end(e.type === 'pointerup')
    }
    const noMenu = (e: Event) => e.preventDefault()

    const canvas = m.getCanvasContainer()
    canvas.addEventListener('pointerdown', down, true)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    canvas.addEventListener('contextmenu', noMenu)

    let removed = false
    m.on('load', () => {
      setMap(m)
      fetch(bordersUrl)
        .then((r) => r.json())
        .then((topology: Topology) => {
          if (removed) return
          const countries = topology.objects.countries as GeometryCollection
          const lines = mesh(topology, countries).coordinates.map((line) => unwrap(line as LngLat[]))
          setData(m, 'borders', {
            type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: lines },
          })
        })
        .catch(() => {}) // borders are decoration; the game works without them
    })
    if (import.meta.env.DEV) Object.assign(window, { __map: m })

    return () => {
      removed = true
      window.clearTimeout(timer)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      setMap(null)
      m.remove()
    }
  }, [])

  useEffect(() => {
    if (!map) return
    if (drawTool && guessing && mode === 'confidence') map.dragPan.disable()
    else map.dragPan.enable()
  }, [map, drawTool, guessing, mode])

  useEffect(() => {
    if (map) setData(map, 'region', region && toPolygon(region.ring))
  }, [map, region])

  useEffect(() => {
    if (!map || !draft) return
    const marker = new maplibregl.Marker({ element: pin('pin-guess') }).setLngLat(draft).addTo(map)
    return () => { marker.remove() }
  }, [map, draft])

  // Zoom back out for each new round.
  useEffect(() => {
    if (map && guessing) map.easeTo({ zoom: wholeGlobeZoom(map), duration: 900 })
  }, [map, roundKey, guessing])

  // Reveal the answer: borders, both pins, the line between them, and a camera that fits it all.
  useEffect(() => {
    if (!map || !result) return
    const { city, guess, from, hit } = result
    const markers = [new maplibregl.Marker({ element: pin('pin-city', city.name) }).setLngLat(city.location).addTo(map)]
    if (guess.kind !== 'region') {
      markers.push(new maplibregl.Marker({ element: pin('pin-guess') }).setLngLat(guess.point).addTo(map))
    }
    if (!hit) setData(map, 'line', toLine(greatCircle(from, city.location)))
    map.setPaintProperty('borders', 'line-opacity', 0.55)

    const shown = guess.kind === 'region' ? [...guess.region.ring, city.location] : [guess.point, city.location]
    const { center, radius } = enclosing(shown)
    const { clientWidth: w, clientHeight: h } = map.getContainer()
    const globeRadius = (Math.min(w, h) * 0.27) / Math.sin(Math.min(radius, Math.PI / 2))
    const zoom = Math.max(wholeGlobeZoomAt(w, h, center[1]), Math.min(zoomForRadius(globeRadius, center[1]), 7))
    map.flyTo({ center, zoom, duration: 1600 })

    return () => {
      markers.forEach((mk) => mk.remove())
      setData(map, 'line', null)
      map.setPaintProperty('borders', 'line-opacity', 0)
    }
  }, [map, result])

  return <div ref={container} className={`globe ${guessing && (mode !== 'confidence' || drawTool) ? 'is-aiming' : ''}`} />
}
