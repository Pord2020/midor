'use client'

/**
 * Universo 3D de prerequisitos — look Marble (withmarble.com/curriculum)
 * Layout Sugiyama por niveles (Y = profundidad DAG, X = banda por nivel, Z = jitter mínimo).
 * Nodos = discos sólidos + borde fino (sin glow/bloom/additive).
 * Stack: three.js vía 3d-force-graph
 */
import { useEffect, useRef, useState, useCallback, useMemo } from 'react'
import Link from 'next/link'
import {
  Loader2,
  X,
  Brain,
  MessageSquare,
  Route,
  BookOpen,
  Camera,
  Check,
} from 'lucide-react'
import type { Texture, Sprite, Scene } from 'three'

export interface UniverseNode {
  id: string
  name: string
  area: string | null
  sourceType: string
  text?: string
  color: string
  val?: number
  level?: number
  /** Fixed Y = DAG level (prereqs abajo) */
  fy?: number
  /** Fixed layout anchors (Sugiyama) — simulation must not free-float */
  fx?: number | undefined
  fz?: number | undefined
  x?: number
  y?: number
  z?: number
}

export interface UniverseLink {
  source: string
  target: string
  strength?: string
  reason?: string | null
}

/** Pasteles desaturados por dominio (no “bandera”) */
const PASTEL_PALETTE = [
  '#7a9bb8', // acero
  '#c48b8b', // coral apagado
  '#d4c4a8', // crema
  '#c9a0a8', // rosa polvo
  '#8fb8c9', // celeste
  '#a8b89a', // sage
  '#b8a0c4', // lavanda
  '#c4b08a', // arena
  '#8aa8b0', // slate teal
  '#d0a090', // terracotta suave
  '#9aabc0', // dusty blue
  '#b5a89a', // taupe
  '#a8c0b0', // mint dust
  '#c0a8b8', // mauve
  '#a0b0c0', // mist
] as const

function hashStr(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return h
}

function pastelForArea(area: string | null | undefined): string {
  if (!area) return '#9aa3ad'
  return PASTEL_PALETTE[hashStr(area) % PASTEL_PALETTE.length]
}

/** Signed jitter in [-1, 1] from id + salt */
function jitter(id: string, salt: string): number {
  const h = hashStr(id + ':' + salt)
  return ((h % 2000) / 1000) - 1
}

/**
 * Espaciado compacto (~45–50% del layout polar anterior):
 * silueta más llena con ~200 nodos (sin archipiélago).
 */
const DAG_LEVEL_HEIGHT = 18
/** Ancho de banda de un nivel = WIDTH_SCALE * sqrt(n_level) */
const WIDTH_SCALE = 36
/** Z solo anti-solape — no es eje de exploración */
const Z_JITTER_AMP = 2.6
/** Órbita horizontal tipo Marble (desde el frente) */
const CAMERA_AZIMUTH_LIMIT_RAD = (28 * Math.PI) / 180
/** Tope de nodos (rendimiento) */
const MAX_NODES = 700

/**
 * Nivel topológico: prerequisitos abajo (0), temas avanzados arriba.
 * Enlace: prerequisite → topic
 */
function computeDagLevels(
  nodeIds: string[],
  links: Array<{ topicId: string; prerequisiteId: string }>,
): Map<string, number> {
  const level = new Map<string, number>()
  for (const id of nodeIds) level.set(id, 0)

  const idSet = new Set(nodeIds)
  const edges = links.filter(
    (l) => idSet.has(l.topicId) && idSet.has(l.prerequisiteId),
  )

  for (let pass = 0; pass < nodeIds.length; pass++) {
    let changed = false
    for (const e of edges) {
      const base = level.get(e.prerequisiteId) ?? 0
      const next = base + 1
      const cur = level.get(e.topicId) ?? 0
      if (next > cur) {
        level.set(e.topicId, next)
        changed = true
      }
    }
    if (!changed) break
  }
  return level
}

type LayoutPos = { x: number; y: number; z: number; level: number; fy: number }

/**
 * Sugiyama-style layered layout:
 * - Y = profundidad DAG (centrada)
 * - X = distribución uniforme dentro del nivel, rango ∝ √(n_nivel)
 *   → raíz angosta, niveles densos anchos = embudo / pirámide invertida
 * - Z = jitter mínimo (evitar z-fighting), no eje libre
 *
 * Orden dentro del nivel: baricentro de padres + área (menos cruces de aristas).
 */
function computeSugiyamaPositions(
  nodes: Array<{ id: string; area: string | null }>,
  links: Array<{ topicId: string; prerequisiteId: string }>,
  dagLevels: Map<string, number>,
): Map<string, LayoutPos> {
  let maxLevel = 0
  for (const lv of dagLevels.values()) if (lv > maxLevel) maxLevel = lv

  const idSet = new Set(nodes.map((n) => n.id))
  const areaOf = new Map(nodes.map((n) => [n.id, n.area ?? ''] as const))

  const byLevel = new Map<number, string[]>()
  for (const n of nodes) {
    const lv = dagLevels.get(n.id) ?? 0
    const bucket = byLevel.get(lv)
    if (bucket) bucket.push(n.id)
    else byLevel.set(lv, [n.id])
  }

  const parents = new Map<string, string[]>()
  for (const l of links) {
    if (!idSet.has(l.topicId) || !idSet.has(l.prerequisiteId)) continue
    const list = parents.get(l.topicId)
    if (list) list.push(l.prerequisiteId)
    else parents.set(l.topicId, [l.prerequisiteId])
  }

  const orderByLevel = new Map<number, string[]>()
  const provisionalX = new Map<string, number>()

  const placeLevel = (lv: number, ids: string[]) => {
    const n = ids.length
    const width = n <= 1 ? 0 : WIDTH_SCALE * Math.sqrt(n)
    for (let i = 0; i < n; i++) {
      const x = n === 1 ? 0 : (i / (n - 1) - 0.5) * width
      provisionalX.set(ids[i]!, x)
    }
    orderByLevel.set(lv, ids)
  }

  const bary = (id: string): number => {
    const ps = parents.get(id)
    if (!ps || ps.length === 0) return provisionalX.get(id) ?? 0
    let s = 0
    let c = 0
    for (const p of ps) {
      if (provisionalX.has(p)) {
        s += provisionalX.get(p)!
        c++
      }
    }
    return c > 0 ? s / c : 0
  }

  // Bottom-up: order by parent barycenter, then area, then id
  for (let lv = 0; lv <= maxLevel; lv++) {
    const ids = [...(byLevel.get(lv) ?? [])]
    ids.sort((a, b) => {
      const ba = bary(a)
      const bb = bary(b)
      if (ba !== bb) return ba - bb
      const aa = areaOf.get(a) ?? ''
      const ab = areaOf.get(b) ?? ''
      if (aa !== ab) return aa.localeCompare(ab)
      return a.localeCompare(b)
    })
    placeLevel(lv, ids)
  }

  // Two refinement passes (classic Sugiyama crossing reduction lite)
  for (let pass = 0; pass < 2; pass++) {
    for (let lv = 0; lv <= maxLevel; lv++) {
      const ids = [...(orderByLevel.get(lv) ?? [])]
      ids.sort((a, b) => {
        const d = bary(a) - bary(b)
        if (Math.abs(d) > 1e-9) return d
        return a.localeCompare(b)
      })
      placeLevel(lv, ids)
    }
  }

  const out = new Map<string, LayoutPos>()
  for (let lv = 0; lv <= maxLevel; lv++) {
    const ids = orderByLevel.get(lv) ?? []
    const n = ids.length
    const width = n <= 1 ? 0 : WIDTH_SCALE * Math.sqrt(n)
    const y = (lv - maxLevel / 2) * DAG_LEVEL_HEIGHT
    for (let i = 0; i < n; i++) {
      const id = ids[i]!
      const x = n === 1 ? 0 : (i / (n - 1) - 0.5) * width
      const z = jitter(id, 'z') * Z_JITTER_AMP
      out.set(id, { x, y, z, level: lv, fy: y })
    }
  }
  return out
}

/** Solid disk textures (flat fill + thin dark stroke) — no radial glow */
const solidDotCache = new Map<string, Texture>()

function parseHexRgb(colorHex: string): { r: number; g: number; b: number } {
  const h = colorHex.replace('#', '')
  if (h.length < 6) return { r: 154, g: 163, b: 173 }
  return {
    r: parseInt(h.slice(0, 2), 16) || 0,
    g: parseInt(h.slice(2, 4), 16) || 0,
    b: parseInt(h.slice(4, 6), 16) || 0,
  }
}

/** Darker / desaturated stroke from fill — crisp edge, not a light halo */
function strokeFromFill(colorHex: string): string {
  const { r, g, b } = parseHexRgb(colorHex)
  const gray = (r + g + b) / 3
  // pull toward gray + darken ~40%
  const mix = 0.35
  const dark = 0.55
  const nr = Math.round((r * (1 - mix) + gray * mix) * dark)
  const ng = Math.round((g * (1 - mix) + gray * mix) * dark)
  const nb = Math.round((b * (1 - mix) + gray * mix) * dark)
  return `rgb(${nr},${ng},${nb})`
}

/**
 * Canvas texture: opaque solid circle + thin stroke.
 * Outside the circle stays transparent (alpha cutout only — no soft glow).
 */
function makeSolidDotTexture(
  THREE: typeof import('three'),
  colorHex: string,
): Texture {
  const cached = solidDotCache.get(colorHex)
  if (cached) return cached

  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const cx = size / 2
  const cy = size / 2
  // Room for ~1.5px stroke inside the bitmap
  const radius = size / 2 - 3

  ctx.clearRect(0, 0, size, size)

  // Solid flat fill — no gradient, no alpha on the disk
  ctx.beginPath()
  ctx.arc(cx, cy, radius, 0, Math.PI * 2)
  ctx.fillStyle = colorHex.startsWith('#') ? colorHex : `#${colorHex}`
  ctx.fill()

  // Thin crisp border (darker / desaturated)
  ctx.lineWidth = 2.5 // ~1.25–1.5px visual when scaled
  ctx.strokeStyle = strokeFromFill(colorHex)
  ctx.stroke()

  const tex = new THREE.CanvasTexture(canvas)
  tex.needsUpdate = true
  tex.colorSpace = THREE.SRGBColorSpace
  tex.premultiplyAlpha = false
  solidDotCache.set(colorHex, tex)
  return tex
}

/**
 * Billboard disc: NormalBlending only (no additive / lighter).
 * Scale ≈ diameter in world units (~3–10 relative to degree).
 */
function createSolidNodeSprite(
  THREE: typeof import('three'),
  color: string,
  scale: number,
): Sprite {
  const mat = new THREE.SpriteMaterial({
    map: makeSolidDotTexture(THREE, color),
    transparent: true, // only for circular alpha cutout
    depthWrite: true,
    depthTest: true,
    blending: THREE.NormalBlending,
    opacity: 1,
    sizeAttenuation: true,
  })
  const sprite = new THREE.Sprite(mat)
  sprite.scale.set(scale, scale, 1)
  return sprite
}

/** Degree → world diameter (compact solid chips, not bloated glow orbs) */
function nodeScaleFromVal(val: number | undefined): number {
  const v = Math.min(Math.max(val ?? 2, 1), 20)
  // Map ~1–20 → diameter ~2.4–7.5 world units (reads as ~3–10px chips on screen)
  return 2.2 + (v - 1) * 0.28
}

const NODE_OPACITY_ON = 1
const NODE_OPACITY_OFF = 0
const LINK_OPACITY_ON = 0.09
const LINK_OPACITY_OFF = 0
const DOMAIN_FADE_MS = 300

/** Smooth material opacity for domain toggles (~300ms). */
function tweenOpacity(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mat: any,
  target: number,
  ms = DOMAIN_FADE_MS,
) {
  if (!mat) return
  mat.transparent = true
  const start = typeof mat.opacity === 'number' ? mat.opacity : target
  if (Math.abs(start - target) < 0.002) {
    mat.opacity = target
    mat.needsUpdate = true
    return
  }
  const t0 = performance.now()
  const step = (now: number) => {
    const p = Math.min(1, (now - t0) / ms)
    const e = 1 - (1 - p) ** 3
    mat.opacity = start + (target - start) * e
    mat.needsUpdate = true
    if (p < 1) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

/** Collect materials on a Three object tree (sprites, lines, groups). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function collectMaterials(obj: any): any[] {
  if (!obj) return []
  const out: unknown[] = []
  if (obj.material) {
    if (Array.isArray(obj.material)) out.push(...obj.material)
    else out.push(obj.material)
  }
  if (obj.children?.length) {
    for (const c of obj.children) out.push(...collectMaterials(c))
  }
  return out
}

interface SelectedNode {
  id: string
  name: string
  area: string | null
  sourceType: string
  text?: string
  prereqCount: number
  unlockCount: number
}

export default function PathsUniverse3D({
  nodes,
  links,
  height = 'calc(100vh - 8rem)',
}: {
  nodes: Array<{
    id: string
    title: string | null
    text?: string
    area: string | null
    sourceType: string
  }>
  links: Array<{
    topicId: string
    prerequisiteId: string
    strength?: string
    reason?: string | null
  }>
  height?: string
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const graphRef = useRef<any>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<SelectedNode | null>(null)
  /** Domains toggled OFF in the legend (multi-select). Empty = all visible. */
  const [hiddenDomains, setHiddenDomains] = useState<Set<string>>(() => new Set())
  const [exporting, setExporting] = useState(false)
  const [exportOk, setExportOk] = useState(false)
  const [exportErr, setExportErr] = useState<string | null>(null)
  const [ctxLoading, setCtxLoading] = useState(false)
  const [pathCtx, setPathCtx] = useState<{
    path: Array<{
      id: string
      step: number
      title: string | null
      isTarget: boolean
      strength?: string | null
      reason?: string | null
    }>
    prerequisites: Array<{
      id: string
      title: string | null
      strength: string
      reason: string | null
    }>
    unlocks: Array<{
      id: string
      title: string | null
      strength: string
      reason: string | null
    }>
  } | null>(null)

  const selectedId = selected?.id

  useEffect(() => {
    if (!selectedId) {
      setPathCtx(null)
      return
    }
    let cancelled = false
    setCtxLoading(true)
    setPathCtx(null)
    void fetch(`/api/learn/paths?nodeId=${encodeURIComponent(selectedId)}`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return
        setPathCtx({
          path: data.path ?? [],
          prerequisites: data.prerequisites ?? [],
          unlocks: data.unlocks ?? [],
        })
      })
      .catch(() => {
        if (!cancelled) setPathCtx(null)
      })
      .finally(() => {
        if (!cancelled) setCtxLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedId])

  const exportPng = useCallback(() => {
    const g = graphRef.current
    if (!g || exporting) return
    setExporting(true)
    setExportOk(false)
    setExportErr(null)
    try {
      g.renderer?.()?.render?.(g.scene?.(), g.camera?.())
      const canvas: HTMLCanvasElement | undefined =
        g.renderer?.()?.domElement ??
        containerRef.current?.querySelector('canvas') ??
        undefined
      if (!canvas) throw new Error('No hay canvas WebGL')

      const dataUrl = canvas.toDataURL('image/png')
      const a = document.createElement('a')
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
      a.href = dataUrl
      a.download = `midor-universo-${stamp}.png`
      a.click()
      setExportOk(true)
      setTimeout(() => setExportOk(false), 2000)
    } catch (e) {
      console.error(e)
      setExportErr(e instanceof Error ? e.message : 'No se pudo exportar PNG')
      setTimeout(() => setExportErr(null), 4000)
    } finally {
      setExporting(false)
    }
  }, [exporting])

  const areas = useMemo(
    () =>
      Array.from(
        new Set(nodes.map((n) => n.area).filter(Boolean) as string[]),
      ).sort(),
    [nodes],
  )

  const domainStats = useMemo(() => {
    const counts = new Map<string, number>()
    for (const n of nodes) {
      if (!n.area) continue
      counts.set(n.area, (counts.get(n.area) ?? 0) + 1)
    }
    return areas.map((name) => ({
      name,
      count: counts.get(name) ?? 0,
      color: pastelForArea(name),
    }))
  }, [nodes, areas])

  // Full graph always — domain toggles only fade opacity (no re-layout)
  const filteredNodes = nodes
  const filteredLinks = useMemo(() => {
    const idSet = new Set(filteredNodes.map((n) => n.id))
    return links.filter(
      (l) => idSet.has(l.topicId) && idSet.has(l.prerequisiteId),
    )
  }, [filteredNodes, links])

  const degree = useMemo(() => {
    const counts = new Map<string, number>()
    for (const l of filteredLinks) {
      counts.set(l.topicId, (counts.get(l.topicId) ?? 0) + 1)
      counts.set(l.prerequisiteId, (counts.get(l.prerequisiteId) ?? 0) + 1)
    }
    return counts
  }, [filteredLinks])

  const toggleDomain = useCallback((area: string) => {
    setHiddenDomains((prev) => {
      const next = new Set(prev)
      if (next.has(area)) next.delete(area)
      else next.add(area)
      return next
    })
  }, [])

  const prereqOf = useCallback(
    (id: string) => links.filter((l) => l.topicId === id).length,
    [links],
  )
  const unlocksOf = useCallback(
    (id: string) => links.filter((l) => l.prerequisiteId === id).length,
    [links],
  )

  useEffect(() => {
    if (!containerRef.current) return
    let disposed = false
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let graph: any = null

    const el = containerRef.current
    const w = el.clientWidth || 800
    const h = el.clientHeight || 600

    void (async () => {
      try {
        const ForceGraph3D = (await import('3d-force-graph')).default
        const THREE = await import('three')
        if (disposed || !containerRef.current) return

        el.innerHTML = ''

        // Cap first (high-degree hubs), then layout on the final node set
        // so layer widths match the visible pyramid without holes from dropped nodes.
        let workingNodes = filteredNodes
        let workingLinks = filteredLinks
        if (workingNodes.length > MAX_NODES) {
          const ranked = [...workingNodes].sort(
            (a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0),
          )
          workingNodes = ranked.slice(0, MAX_NODES)
          const keep = new Set(workingNodes.map((n) => n.id))
          workingLinks = workingLinks.filter(
            (l) => keep.has(l.topicId) && keep.has(l.prerequisiteId),
          )
        }

        const dagLevels = computeDagLevels(
          workingNodes.map((n) => n.id),
          workingLinks,
        )
        let maxLevel = 0
        for (const lv of dagLevels.values()) if (lv > maxLevel) maxLevel = lv

        const layout = computeSugiyamaPositions(
          workingNodes.map((n) => ({ id: n.id, area: n.area })),
          workingLinks,
          dagLevels,
        )

        const graphNodes = workingNodes.map((n) => {
          const pos = layout.get(n.id)
          const level = pos?.level ?? dagLevels.get(n.id) ?? 0
          const deg = degree.get(n.id) ?? 0
          const val = 2.2 + Math.min(deg, 24) * 0.55
          const x = pos?.x ?? 0
          const y = pos?.y ?? 0
          const z = pos?.z ?? 0

          return {
            id: n.id,
            name: n.title || n.id.slice(0, 8),
            area: n.area,
            sourceType: n.sourceType,
            text: n.text?.slice(0, 200),
            color: pastelForArea(n.area),
            val,
            level,
            // Pin layout: force simulation must not dissolve the pyramid
            fx: x,
            fy: y,
            fz: z,
            x,
            y,
            z,
          }
        })

        const graphLinks = workingLinks.map((l) => ({
          source: l.prerequisiteId,
          target: l.topicId,
          strength: l.strength,
          reason: l.reason,
        }))

        const gData = { nodes: graphNodes, links: graphLinks }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const g: any = new ForceGraph3D(el, {
          // Orbit (not free trackball) so we can clamp azimuth like Marble
          controlType: 'orbit',
          rendererConfig: {
            antialias: true,
            alpha: false,
            powerPreference: 'high-performance',
          },
        })

        // Retina 2x (capped) — círculos suaves
        const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2)
        try {
          g.renderer?.()?.setPixelRatio?.(dpr)
        } catch {
          /* optional */
        }

        g.width(w)
          .height(h)
          .backgroundColor('#05060a')
          .showNavInfo(false)
          .nodeLabel(
            (n: UniverseNode) =>
              `${n.name}\n${n.area ?? n.sourceType}${n.level != null ? `\nNivel ${n.level}` : ''}`,
          )
          // Solid flat discs + thin stroke (no glow / additive / bloom)
          .nodeThreeObject((n: UniverseNode) => {
            const scale = nodeScaleFromVal(n.val)
            return createSolidNodeSprite(THREE, n.color || '#9aa3ad', scale)
          })
          .nodeThreeObjectExtend(false)
          // Edges: very thin, low-opacity light gray — unchanged
          .linkColor(() => 'rgba(210, 218, 230, 0.9)')
          .linkOpacity(0.09)
          .linkWidth(0.25)
          .linkDirectionalArrowLength(0)
          .linkDirectionalParticles(0)
          .linkCurvature(0.02)
          .onNodeClick((node: UniverseNode) => {
            setSelected({
              id: String(node.id),
              name: node.name,
              area: node.area,
              sourceType: node.sourceType,
              text: node.text,
              prereqCount: prereqOf(String(node.id)),
              unlockCount: unlocksOf(String(node.id)),
            })
          })
          .graphData(gData)
          // Layout is fully determined — no free force cloud
          .warmupTicks(0)
          .cooldownTicks(0)
          .enableNodeDrag(false)

        // Pin already set via fx/fy/fz; neutralize residual forces
        try {
          const charge = g.d3Force?.('charge')
          if (charge?.strength) charge.strength(0)
          const linkF = g.d3Force?.('link')
          if (linkF?.strength) linkF.strength(0)
          const center = g.d3Force?.('center')
          if (center?.strength) center.strength(0)
        } catch {
          /* force API optional */
        }

        // Horizontal orbit ±28° from front — hides thin profile, solid-volume illusion
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const controls = g.controls?.() as any
          if (controls) {
            controls.minAzimuthAngle = -CAMERA_AZIMUTH_LIMIT_RAD
            controls.maxAzimuthAngle = CAMERA_AZIMUTH_LIMIT_RAD
            // Mild polar clamp so you stay roughly frontal
            if (typeof controls.minPolarAngle === 'number') {
              controls.minPolarAngle = Math.PI * 0.28
              controls.maxPolarAngle = Math.PI * 0.72
            }
            if ('enableDamping' in controls) controls.enableDamping = true
          }
        } catch {
          /* controls optional */
        }

        // No fog / bloom — keeps disc edges hard and flat
        try {
          const scene = g.scene?.() as Scene | undefined
          if (scene) {
            scene.fog = null
          }
        } catch {
          /* ignore */
        }

        // Strip any existing post-process bloom passes if present on the composer
        try {
          const composer = g.postProcessingComposer?.()
          if (composer?.passes?.length) {
            // Keep only the render pass — remove bloom / blur extras
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const passes: any[] = composer.passes
            for (let i = passes.length - 1; i >= 0; i--) {
              const p = passes[i]
              const name = p?.constructor?.name ?? ''
              if (/Bloom|Blur|Unreal/i.test(name)) {
                composer.removePass?.(p)
                passes.splice(i, 1)
              }
            }
          }
        } catch {
          /* optional */
        }

        // Kill default lights — flat sprites don't need lighting (avoids specular “glow”)
        try {
          const scene = g.scene?.() as Scene | undefined
          scene?.traverse((obj) => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const o = obj as any
            if (o.isLight) {
              o.intensity = 0
            }
          })
        } catch {
          /* ignore */
        }

        graph = g
        graphRef.current = g
        setReady(true)
        setError(null)

        setTimeout(() => {
          // Front-facing (azimuth ≈ 0): look along +Z at the layered pyramid
          const spanX = WIDTH_SCALE * Math.sqrt(Math.max(filteredNodes.length / Math.max(maxLevel + 1, 1), 4))
          const spanY = maxLevel * DAG_LEVEL_HEIGHT
          const dist = Math.max(120, spanX * 1.35 + spanY * 0.55 + 40)
          g.cameraPosition?.(
            { x: 0, y: spanY * 0.12 + 12, z: dist },
            { x: 0, y: 0, z: 0 },
            900,
          )
        }, 120)
      } catch (e) {
        console.error(e)
        setError(e instanceof Error ? e.message : 'No se pudo cargar WebGL / Three.js')
      }
    })()

    const onResize = () => {
      if (!containerRef.current || !graph) return
      const nw = containerRef.current.clientWidth
      const nh = containerRef.current.clientHeight
      graph.width(nw)
      graph.height(nh)
      try {
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        graph.renderer?.()?.setPixelRatio?.(dpr)
      } catch {
        /* ignore */
      }
    }
    window.addEventListener('resize', onResize)

    return () => {
      disposed = true
      window.removeEventListener('resize', onResize)
      try {
        graph?._destructor?.()
      } catch {
        /* ignore */
      }
      graphRef.current = null
      if (el) el.innerHTML = ''
    }
  }, [degree, filteredLinks, filteredNodes, prereqOf, unlocksOf])

  // Domain multi-toggle: fade nodes + connected edges (no layout change)
  useEffect(() => {
    const g = graphRef.current
    if (!g || !ready) return

    // Wait a frame so __threeObj / __lineObj exist after graph build
    const id = requestAnimationFrame(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = g.graphData?.() as { nodes: any[]; links: any[] } | undefined
      if (!data?.nodes) return

      for (const n of data.nodes) {
        const hide = !!(n.area && hiddenDomains.has(n.area as string))
        const target = hide ? NODE_OPACITY_OFF : NODE_OPACITY_ON
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const obj = (n as any).__threeObj
        for (const mat of collectMaterials(obj)) {
          tweenOpacity(mat, target, DOMAIN_FADE_MS)
        }
        if (obj) {
          obj.userData = obj.userData || {}
          obj.userData.domainHidden = hide
        }
      }

      for (const l of data.links) {
        const src = typeof l.source === 'object' ? l.source : null
        const tgt = typeof l.target === 'object' ? l.target : null
        const srcArea = src?.area as string | null | undefined
        const tgtArea = tgt?.area as string | null | undefined
        const hide =
          !!(srcArea && hiddenDomains.has(srcArea)) ||
          !!(tgtArea && hiddenDomains.has(tgtArea))
        const target = hide ? LINK_OPACITY_OFF : LINK_OPACITY_ON
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const lineObj = (l as any).__lineObj
        for (const mat of collectMaterials(lineObj)) {
          tweenOpacity(mat, target, DOMAIN_FADE_MS)
        }
      }
    })
    return () => cancelAnimationFrame(id)
  }, [hiddenDomains, ready, filteredNodes.length, filteredLinks.length])

  return (
    <div
      className="relative w-full rounded-[20px] border border-[var(--apple-separator)] overflow-hidden"
      style={{ height, background: '#05060a' }}
    >
      <div className="absolute top-3 left-3 z-10 flex flex-wrap gap-2 items-center">
        <span className="text-[10px] text-[var(--apple-label-tertiary)] glass-strong px-2.5 py-1 rounded-full border border-[var(--apple-separator)] tabular-nums">
          {filteredNodes.length} nodos · {filteredLinks.length} enlaces
        </span>
        <button
          type="button"
          onClick={exportPng}
          disabled={!ready || exporting}
          title="Exportar imagen PNG del universo"
          className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-full glass-strong border border-[var(--apple-separator)] text-[var(--apple-label-secondary)] hover:text-[var(--apple-label)] disabled:opacity-40 backdrop-blur"
        >
          {exportOk ? (
            <>
              <Check size={12} className="text-[var(--apple-green)]" /> PNG guardado
            </>
          ) : exporting ? (
            <>
              <Loader2 size={12} className="animate-spin" /> Exportando…
            </>
          ) : (
            <>
              <Camera size={12} /> Exportar PNG
            </>
          )}
        </button>
        {exportErr && (
          <span className="text-[10px] text-[var(--apple-red)] glass-strong px-2 py-1 rounded-full">
            {exportErr}
          </span>
        )}
      </div>

      {/* Marble-style domain legend — multi-select fade toggle */}
      {domainStats.length > 0 && (
        <div
          className="absolute bottom-3 left-3 z-10 max-h-[min(42vh,280px)] overflow-y-auto rounded-xl border border-white/10 bg-black/55 backdrop-blur-md px-2.5 py-2 shadow-lg"
          style={{ minWidth: 148, maxWidth: 220 }}
        >
          <p className="text-[9px] uppercase tracking-[0.08em] text-white/40 px-1.5 pb-1.5 font-semibold">
            Dominios
          </p>
          <ul className="flex flex-col gap-0.5">
            {domainStats.map((d) => {
              const off = hiddenDomains.has(d.name)
              return (
                <li key={d.name}>
                  <button
                    type="button"
                    onClick={() => toggleDomain(d.name)}
                    title={
                      off
                        ? `Mostrar ${d.name}`
                        : `Ocultar ${d.name}`
                    }
                    className="w-full flex items-center gap-2 px-1.5 py-1 rounded-md text-left transition-opacity duration-300 hover:bg-white/5"
                    style={{ opacity: off ? 0.35 : 1 }}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0 transition-[background-color,opacity] duration-300"
                      style={{
                        backgroundColor: off ? '#5a5a5e' : d.color,
                        opacity: off ? 0.55 : 1,
                        boxShadow: off ? 'none' : `0 0 6px ${d.color}88`,
                      }}
                    />
                    <span
                      className="text-[11px] truncate flex-1 min-w-0 transition-colors duration-300"
                      style={{ color: off ? '#6e6e73' : 'rgba(235,235,245,0.85)' }}
                    >
                      {d.name}
                    </span>
                    <span
                      className="text-[10px] tabular-nums shrink-0 transition-colors duration-300"
                      style={{ color: off ? '#5a5a5e' : 'rgba(235,235,245,0.4)' }}
                    >
                      {d.count}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <div className="absolute bottom-3 right-3 z-10 text-[10px] text-[var(--apple-label-tertiary)] glass-strong px-2.5 py-1 rounded-full border border-[var(--apple-separator)] max-w-[200px] text-right">
        Y = nivel DAG · órbita ±28°
      </div>

      {!ready && !error && (
        <div className="absolute inset-0 flex items-center justify-center text-[var(--apple-label-tertiary)] z-[5]">
          <Loader2 className="animate-spin mr-2" size={18} /> Cargando universo 3D…
        </div>
      )}
      {error && (
        <div className="absolute inset-0 flex items-center justify-center text-[var(--apple-red)] text-sm z-[5] px-6 text-center">
          {error}
        </div>
      )}

      <div ref={containerRef} className="w-full h-full" />

      {selected && (
        <div className="absolute top-3 right-3 bottom-3 w-[min(340px,92vw)] z-20 rounded-[20px] glass-strong border border-[var(--apple-separator)] shadow-2xl p-4 flex flex-col overflow-hidden">
          <div className="flex items-start justify-between gap-2 mb-2 shrink-0">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-[var(--apple-label-tertiary)]">
                {selected.sourceType}
                {selected.area ? ` · ${selected.area}` : ''}
              </div>
              <h3 className="text-sm font-semibold text-[var(--apple-label)] leading-snug mt-0.5 tracking-[-0.02em]">
                {selected.name}
              </h3>
            </div>
            <button
              onClick={() => setSelected(null)}
              className="p-1.5 rounded-full text-[var(--apple-label-tertiary)] hover:text-[var(--apple-label)] hover:bg-[var(--apple-fill)] shrink-0"
            >
              <X size={14} strokeWidth={1.75} />
            </button>
          </div>
          {selected.text && (
            <p className="text-xs text-[var(--apple-label-secondary)] leading-relaxed line-clamp-3 mb-2 shrink-0">
              {selected.text}
            </p>
          )}

          <div className="flex-1 min-h-0 overflow-y-auto space-y-4 pr-0.5">
            {ctxLoading && (
              <div className="flex items-center gap-2 text-xs text-[var(--apple-label-tertiary)] py-4">
                <Loader2 size={12} className="animate-spin" /> Cargando ruta…
              </div>
            )}

            {pathCtx && pathCtx.path.length > 0 && (
              <section>
                <h4 className="text-[10px] font-semibold uppercase tracking-wider text-[var(--apple-purple)] mb-2">
                  Camino de aprendizaje
                </h4>
                <ol className="space-y-0 relative">
                  {pathCtx.path.map((step, i) => {
                    const isLast = i === pathCtx.path.length - 1
                    return (
                      <li key={step.id} className="flex gap-2.5 relative">
                        {!isLast && (
                          <span className="absolute left-[11px] top-6 bottom-0 w-px bg-[var(--apple-separator)]" />
                        )}
                        <span
                          className={`relative z-[1] shrink-0 w-[22px] h-[22px] rounded-full flex items-center justify-center text-[10px] font-bold border ${
                            step.isTarget
                              ? 'bg-[var(--apple-blue)] border-[var(--apple-blue)] text-white'
                              : 'glass-thin text-[var(--apple-label-secondary)] border-[var(--apple-separator)]'
                          }`}
                        >
                          {step.step}
                        </span>
                        <div className="min-w-0 pb-3">
                          <button
                            type="button"
                            onClick={() => {
                              const n = nodes.find((x) => x.id === step.id)
                              if (!n) return
                              setSelected({
                                id: n.id,
                                name: n.title || n.id.slice(0, 8),
                                area: n.area,
                                sourceType: n.sourceType,
                                text: n.text?.slice(0, 200),
                                prereqCount: prereqOf(n.id),
                                unlockCount: unlocksOf(n.id),
                              })
                            }}
                            className={`text-left text-xs font-medium leading-snug hover:text-[var(--apple-label)] ${
                              step.isTarget
                                ? 'text-[var(--apple-blue)]'
                                : 'text-[var(--apple-label-secondary)]'
                            }`}
                          >
                            {step.title || step.id.slice(0, 8)}
                            {step.isTarget && (
                              <span className="ml-1.5 text-[9px] uppercase text-[var(--apple-blue)]">
                                aquí
                              </span>
                            )}
                          </button>
                          {step.reason && !step.isTarget && (
                            <p className="text-[10px] text-[var(--apple-label-tertiary)] mt-0.5 line-clamp-2">
                              {step.reason}
                            </p>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ol>
              </section>
            )}

            {pathCtx && pathCtx.prerequisites.length > 0 && (
              <section>
                <h4 className="text-[10px] font-semibold uppercase tracking-wider text-[var(--apple-orange)] mb-1.5">
                  Debes dominar antes ({pathCtx.prerequisites.length})
                </h4>
                <ul className="space-y-1.5">
                  {pathCtx.prerequisites.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => {
                          const n = nodes.find((x) => x.id === p.id)
                          if (!n) return
                          setSelected({
                            id: n.id,
                            name: n.title || n.id.slice(0, 8),
                            area: n.area,
                            sourceType: n.sourceType,
                            text: n.text?.slice(0, 200),
                            prereqCount: prereqOf(n.id),
                            unlockCount: unlocksOf(n.id),
                          })
                        }}
                        className="w-full text-left rounded-[12px] glass-thin px-2.5 py-1.5 hover:bg-[var(--apple-fill)]"
                      >
                        <span className="text-[10px] uppercase text-[var(--apple-label-tertiary)] mr-1">
                          {p.strength}
                        </span>
                        <span className="text-xs text-[var(--apple-label-secondary)]">{p.title}</span>
                        {p.reason && (
                          <span className="block text-[10px] text-[var(--apple-label-tertiary)] mt-0.5 line-clamp-2">
                            {p.reason}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {pathCtx && pathCtx.unlocks.length > 0 && (
              <section>
                <h4 className="text-[10px] font-semibold uppercase tracking-wider text-[var(--apple-green)] mb-1.5">
                  Luego desbloquea ({pathCtx.unlocks.length})
                </h4>
                <ul className="space-y-1">
                  {pathCtx.unlocks.map((u) => (
                    <li key={u.id}>
                      <button
                        type="button"
                        onClick={() => {
                          const n = nodes.find((x) => x.id === u.id)
                          if (!n) return
                          setSelected({
                            id: n.id,
                            name: n.title || n.id.slice(0, 8),
                            area: n.area,
                            sourceType: n.sourceType,
                            text: n.text?.slice(0, 200),
                            prereqCount: prereqOf(n.id),
                            unlockCount: unlocksOf(n.id),
                          })
                        }}
                        className="text-xs text-[var(--apple-label-secondary)] hover:text-[var(--apple-green)] text-left"
                      >
                        → {u.title}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {!ctxLoading &&
              pathCtx &&
              pathCtx.path.length <= 1 &&
              pathCtx.prerequisites.length === 0 && (
                <p className="text-[11px] text-[var(--apple-label-tertiary)] leading-relaxed">
                  Aún no hay prerequisitos para este nodo. Compila el grafo con «Sugerir
                  dependencias» o declara <code className="opacity-70">prerequisites</code> en
                  el vault.
                </p>
              )}
          </div>

          <div className="mt-3 pt-3 border-t border-[var(--apple-separator)] flex flex-col gap-1.5 shrink-0">
            <Link
              href={`/nodes/${selected.id}`}
              className="flex items-center justify-center gap-1.5 py-2 rounded-full glass-thin text-[var(--apple-label-secondary)] text-xs font-medium hover:text-[var(--apple-label)]"
            >
              <BookOpen size={12} strokeWidth={1.75} /> Ficha
            </Link>
            <div className="grid grid-cols-3 gap-1.5">
              <Link
                href={`/paths?seed=${selected.id}`}
                className="flex items-center justify-center gap-1 py-2 rounded-full bg-[var(--apple-blue)] text-white text-[10px] font-semibold hover:brightness-110"
              >
                <Route size={11} /> Ruta
              </Link>
              <Link
                href={`/feed?focus=${selected.id}`}
                className="flex items-center justify-center gap-1 py-2 rounded-full bg-[var(--apple-green)] text-black text-[10px] font-semibold hover:brightness-110"
              >
                <Brain size={11} /> Feed
              </Link>
              <Link
                href={`/ask?q=${encodeURIComponent(`Ruta de aprendizaje y prerequisitos para: ${selected.name}`)}`}
                className="flex items-center justify-center gap-1 py-2 rounded-full glass-thin text-[var(--apple-label-secondary)] text-[10px] hover:text-[var(--apple-label)]"
              >
                <MessageSquare size={11} /> Ask
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
