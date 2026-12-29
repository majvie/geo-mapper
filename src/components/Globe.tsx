import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource, StyleSpecification } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { distanceKm, EARTH_RADIUS_KM, enclosing, framing, regionFromStroke, unwrap, type LngLat, type Region } from '../game/geo'
import type { Editor, Handle } from '../game/editor'
import type { Pin, Reveal } from '../game/reveal'

// MapLibre cannot find its worker file on its own once Vite has bundled it.
maplibregl.setWorkerUrl(workerUrl)

const HOLD_MS = 350
const MOVE_TOLERANCE_PX = 6
const SMALL_CIRCLE_PX = 26
const EMPTY = { type: 'FeatureCollection', features: [] } as GeoJSON.FeatureCollection

const STYLE: StyleSpecification = {
  version: 8,
  projection: { type: 'globe' },
  sources: {
    // The zoomed-out globe is part of this site, so it shows without waiting for NASA.
    overview: {
      type: 'raster', tiles: [new URL(`${import.meta.env.BASE_URL}tiles/`, document.baseURI).href + '{z}/{y}/{x}.jpg'],
      tileSize: 256, maxzoom: 2,
    },
    marble: {
      type: 'raster',
      tiles: [
        'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg',
      ],
      tileSize: 256,
      minzoom: 3,
      maxzoom: 8,
    },
    sentinel: {
      type: 'raster',
      tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'],
      tileSize: 256,
      minzoom: 4,
      maxzoom: 13,
    },
    borders: { type: 'geojson', data: EMPTY },
    answer: { type: 'geojson', data: EMPTY },
    region: { type: 'geojson', data: EMPTY },
    line: { type: 'geojson', data: EMPTY },
  },
  layers: [
    { id: 'overview', type: 'raster', source: 'overview', paint: { 'raster-saturation': 0.1 } },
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
    {
      id: 'answer-fill', type: 'fill', source: 'answer', filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': '#3ddc84', 'fill-opacity': 0.3 },
    },
    {
      id: 'answer-line', type: 'line', source: 'answer', layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#3ddc84', 'line-width': 3 },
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

/** Outline as an SVG path in screen coordinates, without the part behind the globe. */
function screenPath(map: maplibregl.Map, ring: LngLat[]): string {
  const middle = map.getCenter()
  const { clientHeight } = map.getContainer()
  // The camera is 1.5 screen heights away, so it sees a little less than half of the globe.
  const radius = (512 * 2 ** map.getZoom()) / (2 * Math.PI * Math.cos((middle.lat * Math.PI) / 180))
  const horizonKm = Math.acos(radius / (radius + 1.5 * clientHeight)) * EARTH_RADIUS_KM
  const points = ring
    .filter((p) => distanceKm([middle.lng, middle.lat], p) < horizonKm)
    .map((p) => map.project(p))
  return points.length > 2 ? `M${points.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}Z` : ''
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

/** Shows an area around the middle of the screen. `share` is how much of the screen its radius takes. */
function viewOf(map: maplibregl.Map, points: LngLat[], share: number) {
  const { center, radius } = framing(points)
  const { clientWidth: w, clientHeight: h } = map.getContainer()
  const globeRadius = (Math.min(w, h) * share) / Math.sin(Math.min(radius, Math.PI / 2))
  const zoom = Math.max(wholeGlobeZoomAt(w, h, center[1]), Math.min(zoomForRadius(globeRadius, center[1]), 7))
  return { center, zoom }
}

function pin(kind: Pin['kind'] | Handle['kind'], text?: string) {
  const el = document.createElement('div')
  el.className = `pin pin-${kind}`
  if (text) {
    const label = document.createElement('span')
    label.textContent = text
    el.append(label)
  }
  return el
}

interface Props {
  /** Changes whenever a new round starts, which moves the camera back. */
  roundKey: string
  /** The player draws areas freehand. */
  canDraw: boolean
  guessing: boolean
  /** Draw on any drag, instead of only after press-and-hold. */
  drawTool: boolean
  region: Region | null
  /** A pin that is placed but not confirmed yet. */
  draft: LngLat | null
  /** A shape that is adjusted by dragging its handles. */
  editor: Editor | null
  reveal: Reveal | null
  onPoint: (point: LngLat) => void
  onRegion: (region: Region | null) => void
  onHandle: (id: string, to: LngLat) => void
  onHint: (message: string) => void
  /** The player zoomed the globe. */
  onZoom: () => void
  borders: LngLat[][]
  /** The globe is on screen; time to load what is needed later. */
  onReady: () => void
}

export function Globe(props: Props) {
  const container = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<maplibregl.Map | null>(null)
  // Map event handlers are registered once but must see current props.
  const latest = useRef(props)
  useEffect(() => { latest.current = props })

  const { canDraw, roundKey, guessing, drawTool, region, draft, editor, reveal, borders } = props
  const outline = useRef<SVGPathElement>(null)
  const handles = useRef(new Map<string, maplibregl.Marker>())
  const handleIds = editor?.handles.map((h) => h.id).join() ?? ''

  useEffect(() => {
    const el = container.current!
    const m = new maplibregl.Map({
      container: el, style: STYLE, center: [-30, 20],
      zoom: wholeGlobeZoomAt(el.clientWidth, el.clientHeight, 20),
      minZoom: -2, maxZoom: 13, maxPitch: 0, dragRotate: false, pitchWithRotate: false,
      attributionControl: false, // credits are on the results screen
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
      const { canDraw, guessing, onPoint, onHint, region } = latest.current
      if (!guessing || (e.originalEvent.target as Element).closest('.pin')) return
      if (canDraw) {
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
      const { canDraw, guessing, drawTool } = latest.current
      if (!canDraw || !guessing || e.button !== 0) return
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

    m.on('load', () => {
      setMap(m)
      latest.current.onReady()
    })
    m.on('wheel', () => latest.current.onZoom()) // wheel zooms carry no originalEvent below
    m.on('zoomstart', (e) => {
      if (e.originalEvent) latest.current.onZoom() // not for our own camera moves
    })
    if (import.meta.env.DEV) Object.assign(window, { __map: m })

    return () => {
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
    if (drawTool && guessing && canDraw) map.dragPan.disable()
    else map.dragPan.enable()
  }, [map, drawTool, guessing, canDraw])

  useEffect(() => {
    const ring = region?.ring ?? reveal?.ring
    if (map) setData(map, 'region', ring ? toPolygon(ring) : null)
  }, [map, region, reveal])

  // A shape being adjusted is drawn in the page, not by the map: the map draws shapes a few
  // frames late, so the outline would trail behind its handles.
  useLayoutEffect(() => {
    if (!map) return
    const [center, edge] = editor?.handles ?? []
    const draw = () => {
      outline.current?.setAttribute('d', editor ? screenPath(map, editor.ring) : '')
      // Full-size handles would hide a small circle.
      const small = edge?.kind === 'edge' && map.project(center.at).dist(map.project(edge.at)) < SMALL_CIRCLE_PX
      map.getCanvasContainer().classList.toggle('has-small-circle', small)
    }
    draw()
    map.on('move', draw)
    map.on('resize', draw)
    return () => {
      map.off('move', draw)
      map.off('resize', draw)
    }
  }, [map, editor])

  // Handles stay the same markers while they are dragged; only their position is updated.
  useEffect(() => {
    if (!map || !handleIds) return
    const markers = handles.current
    for (const { id, kind, at, label } of latest.current.editor!.handles) {
      const marker = new maplibregl.Marker({ element: pin(kind, label), draggable: true }).setLngLat(at).addTo(map)
      marker.on('drag', () => {
        const { lng, lat } = marker.getLngLat()
        // Update right away. Otherwise the marker is painted under the finger first and then
        // jumps to where the shape allows it to be.
        flushSync(() => latest.current.onHandle(id, [((lng + 540) % 360) - 180, lat]))
      })
      markers.set(id, marker)
    }
    return () => {
      markers.forEach((marker) => marker.remove())
      markers.clear()
    }
  }, [map, handleIds, roundKey])
  useLayoutEffect(() => {
    for (const { id, at } of editor?.handles ?? []) handles.current.get(id)?.setLngLat(at)
  }, [editor])

  useEffect(() => {
    if (!map || !draft) return
    const marker = new maplibregl.Marker({ element: pin('guess') }).setLngLat(draft).addTo(map)
    return () => { marker.remove() }
  }, [map, draft])

  useEffect(() => {
    if (!map) return
    setData(map, 'borders', {
      type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: borders },
    })
  }, [map, borders])

  // For each new round, zoom back out, or go to the shape that has to be moved.
  useEffect(() => {
    if (!map || !guessing) return
    const shape = latest.current.editor
    map.easeTo({ ...(shape ? viewOf(map, shape.ring, 0.2) : { zoom: wholeGlobeZoom(map) }), duration: 900 })
  }, [map, roundKey, guessing])

  // Reveal the answer: borders, pins, the lines between them, and a camera that fits it all.
  useEffect(() => {
    if (!map || !reveal) return
    const markers = reveal.pins.map(({ at, kind, label }) =>
      new maplibregl.Marker({ element: pin(kind, label) }).setLngLat(at).addTo(map))
    setData(map, 'line', { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: reveal.lines } })
    if (reveal.answer) {
      const { shape, parts } = reveal.answer
      setData(map, 'answer', {
        type: 'Feature', properties: {},
        geometry: shape === 'area'
          ? { type: 'MultiPolygon', coordinates: parts.map((ring) => [[...ring, ring[0]]]) }
          : { type: 'MultiLineString', coordinates: parts.map(unwrap) },
      })
    }
    map.setPaintProperty('borders', 'line-opacity', 0.55)
    map.flyTo({ ...viewOf(map, reveal.fit, 0.27), duration: 1600 })

    return () => {
      markers.forEach((marker) => marker.remove())
      setData(map, 'line', null)
      setData(map, 'answer', null)
      map.setPaintProperty('borders', 'line-opacity', 0)
    }
  }, [map, reveal])

  const aiming = guessing && (!canDraw || drawTool)
  return (
    <>
      {/* Stands in for the globe until its images are there. */}
      {!map && <div className="globe-placeholder" />}
      <div ref={container} className={`globe ${aiming ? 'is-aiming' : ''}`} />
      {map && createPortal(<svg className="outline"><path ref={outline} /></svg>, map.getCanvasContainer())}
    </>
  )
}
