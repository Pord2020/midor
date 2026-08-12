'use client'

import { useCallback, useEffect, useMemo, useState, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  type Node,
  type Edge,
  MarkerType,
  Handle,
  Position,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Loader2, Network, RefreshCw } from 'lucide-react'

interface GraphNode {
  id: string
  title: string | null
  sourceType: string
  area: string | null
  vaultPath: string | null
}

interface GraphLink {
  fromId: string
  toId: string | null
  toSlug: string
}

const TYPE_COLORS: Record<string, string> = {
  concepto: '#8b5cf6',
  entidad: '#06b6d4',
  fuente: '#6366f1',
  moc: '#f59e0b',
  insight: '#10b981',
}

function ObsNode({ data }: { data: { label: string; type: string; area: string | null; focused: boolean } }) {
  const color = TYPE_COLORS[data.type] ?? '#71717a'
  return (
    <div
      className="px-2.5 py-1.5 rounded-lg border text-[11px] shadow-md max-w-[160px] bg-zinc-900"
      style={{
        borderColor: data.focused ? '#fff' : `${color}99`,
        boxShadow: data.focused ? `0 0 0 2px ${color}` : undefined,
      }}
    >
      <Handle type="target" position={Position.Top} className="!bg-zinc-500 !w-1.5 !h-1.5" />
      <div className="text-[8px] uppercase tracking-wide" style={{ color }}>{data.type}</div>
      <div className="font-semibold text-zinc-100 leading-snug line-clamp-2">{data.label}</div>
      {data.area && <div className="text-[8px] text-zinc-500 truncate">{data.area}</div>}
      <Handle type="source" position={Position.Bottom} className="!bg-zinc-500 !w-1.5 !h-1.5" />
    </div>
  )
}

const nodeTypes = { obs: ObsNode }

/**
 * Grafo del vault = wikilinks completos (como el grafo de Obsidian).
 * Sin resumir: todos los nodos indexados + aristas WikiLink resueltas.
 */
function GraphInner() {
  const searchParams = useSearchParams()
  const focusId = searchParams.get('focus')

  const [nodesRaw, setNodesRaw] = useState<GraphNode[]>([])
  const [links, setLinks] = useState<GraphLink[]>([])
  const [loading, setLoading] = useState(true)
  const [typeFilter, setTypeFilter] = useState<string>('')
  const [areaFilter, setAreaFilter] = useState<string>('')
  const [selected, setSelected] = useState<GraphNode | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/graph')
      const data = await res.json()
      setNodesRaw(data.nodes ?? [])
      setLinks(data.links ?? [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const areas = useMemo(
    () => [...new Set(nodesRaw.map((n) => n.area).filter(Boolean) as string[])].sort(),
    [nodesRaw],
  )

  const filtered = useMemo(() => {
    return nodesRaw.filter((n) => {
      if (typeFilter && n.sourceType !== typeFilter) return false
      if (areaFilter && n.area !== areaFilter) return false
      return true
    })
  }, [nodesRaw, typeFilter, areaFilter])

  const filteredIds = useMemo(() => new Set(filtered.map((n) => n.id)), [filtered])

  const { nodes, edges } = useMemo(() => {
    // Force-directed-ish grid by area clusters
    const byArea = new Map<string, GraphNode[]>()
    for (const n of filtered) {
      const key = n.area ?? 'sin-área'
      const list = byArea.get(key) ?? []
      list.push(n)
      byArea.set(key, list)
    }

    const rfNodes: Node[] = []
    let clusterX = 0
    for (const [, list] of byArea) {
      const cols = Math.ceil(Math.sqrt(list.length))
      list.forEach((n, i) => {
        const col = i % cols
        const row = Math.floor(i / cols)
        rfNodes.push({
          id: n.id,
          type: 'obs',
          position: { x: clusterX + col * 180, y: row * 90 },
          data: {
            label: n.title ?? n.vaultPath ?? n.id.slice(0, 8),
            type: n.sourceType,
            area: n.area,
            focused: n.id === focusId,
          },
        })
      })
      clusterX += cols * 180 + 120
    }

    const rfEdges: Edge[] = links
      .filter((l) => l.toId && filteredIds.has(l.fromId) && filteredIds.has(l.toId!))
      .map((l) => ({
        id: `${l.fromId}->${l.toId}`,
        source: l.fromId,
        target: l.toId!,
        style: { stroke: '#3f3f46', strokeWidth: 1 },
        markerEnd: { type: MarkerType.ArrowClosed, color: '#52525b', width: 12, height: 12 },
      }))

    return { nodes: rfNodes, edges: rfEdges }
  }, [filtered, links, filteredIds, focusId])

  return (
    <div className="flex flex-col h-screen">
      <div className="shrink-0 px-6 py-5 border-b border-[var(--apple-separator)] flex flex-wrap items-center justify-between gap-3">
        <div className="midor-page-hero !mb-0 min-w-0">
          <p className="midor-section-label" style={{ color: 'var(--apple-teal)' }}>
            <Network size={14} strokeWidth={1.75} aria-hidden />
            Grafo
          </p>
          <h1 className="midor-title !text-[clamp(28px,4vw,40px)]">Grafo del Second Brain</h1>
          <p className="midor-subtitle !text-[15px] !mt-1.5">
            Wikilinks completos ({edges.length} conexiones · {nodes.length} nodos visibles)
            — equivalente al grafo de Obsidian
          </p>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <select
            aria-label="Filtrar por tipo de nodo"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="text-xs px-3 py-2 rounded-full glass-thin text-[var(--apple-label-secondary)]"
          >
            <option value="">Todos los tipos</option>
            <option value="concepto">Conceptos</option>
            <option value="entidad">Entidades</option>
            <option value="fuente">Fuentes</option>
            <option value="moc">MOCs</option>
            <option value="insight">Insights</option>
          </select>
          <select
            aria-label="Filtrar por dominio"
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value)}
            className="text-xs px-3 py-2 rounded-full glass-thin text-[var(--apple-label-secondary)] max-w-[180px]"
          >
            <option value="">Todos los dominios</option>
            {areas.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
          <button
            onClick={load}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 text-xs text-zinc-300 hover:bg-zinc-700"
          >
            <RefreshCw size={12} /> Recargar
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 relative">
        {loading ? (
          <div className="absolute inset-0 flex items-center justify-center text-zinc-500">
            <Loader2 className="animate-spin mr-2" /> Cargando grafo…
          </div>
        ) : (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            fitView
            minZoom={0.05}
            maxZoom={2}
            onNodeClick={(_, n) => {
              const raw = nodesRaw.find((x) => x.id === n.id)
              setSelected(raw ?? null)
            }}
            proOptions={{ hideAttribution: true }}
          >
            <Background color="#27272a" gap={20} />
            <Controls className="!bg-zinc-900 !border-zinc-700" />
            <MiniMap
              className="!bg-zinc-900 !border-zinc-700"
              nodeColor={(n) => TYPE_COLORS[(n.data as { type?: string }).type ?? ''] ?? '#52525b'}
            />
          </ReactFlow>
        )}
      </div>

      {selected && (
        <div className="shrink-0 border-t border-[var(--apple-separator)] px-6 py-3 bg-zinc-950 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-[var(--apple-label)] truncate">{selected.title}</div>
            <div className="text-[11px] text-zinc-500">
              {selected.sourceType} · {selected.area} · {selected.vaultPath}
            </div>
          </div>
          <div className="flex gap-2 shrink-0">
            <a href={`/paths?seed=${selected.id}`} className="apple-btn apple-btn-ask text-xs">
              Ruta
            </a>
            <a href={`/feed?focus=${selected.id}`} className="text-xs px-3 py-1.5 rounded-lg bg-emerald-600 text-white">
              Feed
            </a>
            <a href={`/ask?q=${encodeURIComponent(selected.title ?? '')}`} className="text-xs px-3 py-1.5 rounded-lg bg-zinc-800 text-zinc-200">
              Preguntar
            </a>
          </div>
        </div>
      )}
    </div>
  )
}

export default function GraphPage() {
  return (
    <Suspense fallback={<div className="flex h-screen items-center justify-center"><Loader2 className="animate-spin text-zinc-500" /></div>}>
      <GraphInner />
    </Suspense>
  )
}
