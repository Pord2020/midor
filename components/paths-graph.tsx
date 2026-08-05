'use client'

import { useCallback, useMemo } from 'react'
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  type Node,
  type Edge,
  MarkerType,
  Position,
  Handle,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'

export interface GraphTopic {
  id: string
  title: string | null
  text: string
  area: string | null
  sourceType: string
}

export interface GraphDep {
  topicId: string
  prerequisiteId: string
  strength: string
  reason: string | null
  topicName?: string | null
  prerequisiteName?: string | null
}

const AREA_COLORS = [
  '#6366f1', '#8b5cf6', '#ec4899', '#f43f5e', '#f97316',
  '#eab308', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6',
]

function colorFor(area: string | null): string {
  if (!area) return '#71717a'
  let h = 0
  for (let i = 0; i < area.length; i++) h = (h * 31 + area.charCodeAt(i)) >>> 0
  return AREA_COLORS[h % AREA_COLORS.length]
}

function TopicNode({
  data,
}: {
  data: { label: string; area: string | null; type: string; isTarget?: boolean; step?: number }
}) {
  const color = colorFor(data.area)
  return (
    <div
      className="px-3 py-2 rounded-xl border text-xs shadow-lg max-w-[200px] bg-zinc-900"
      style={{
        borderColor: data.isTarget ? '#a78bfa' : `${color}88`,
        boxShadow: data.isTarget ? '0 0 0 2px rgba(167,139,250,0.4)' : undefined,
      }}
    >
      <Handle type="target" position={Position.Left} className="!bg-zinc-500 !w-2 !h-2" />
      {data.step != null && (
        <div className="text-[10px] font-bold text-violet-400 mb-0.5">Paso {data.step}</div>
      )}
      <div className="text-[9px] uppercase tracking-wide mb-0.5" style={{ color }}>
        {data.area ?? data.type}
      </div>
      <div className="font-semibold text-zinc-100 leading-snug line-clamp-3">{data.label}</div>
      {data.isTarget && (
        <div className="text-[9px] text-violet-400 mt-1 font-medium">← meta de la ruta</div>
      )}
      <Handle type="source" position={Position.Right} className="!bg-zinc-500 !w-2 !h-2" />
    </div>
  )
}

const nodeTypes = { topic: TopicNode }

/** Simple layered layout: roots left → deeper right */
function layoutNodes(topics: GraphTopic[], deps: GraphDep[]): Node[] {
  const ids = new Set(topics.map((t) => t.id))
  const prereqs = new Map<string, string[]>()
  for (const d of deps) {
    if (!ids.has(d.topicId) || !ids.has(d.prerequisiteId)) continue
    const list = prereqs.get(d.topicId) ?? []
    list.push(d.prerequisiteId)
    prereqs.set(d.topicId, list)
  }

  // depth = longest path from roots
  const depth = new Map<string, number>()
  function getDepth(id: string, stack = new Set<string>()): number {
    if (depth.has(id)) return depth.get(id)!
    if (stack.has(id)) return 0
    stack.add(id)
    const ps = prereqs.get(id) ?? []
    const d = ps.length === 0 ? 0 : 1 + Math.max(...ps.map((p) => getDepth(p, stack)))
    stack.delete(id)
    depth.set(id, d)
    return d
  }
  for (const t of topics) getDepth(t.id)

  const byDepth = new Map<number, GraphTopic[]>()
  for (const t of topics) {
    const d = depth.get(t.id) ?? 0
    const list = byDepth.get(d) ?? []
    list.push(t)
    byDepth.set(d, list)
  }

  const nodes: Node[] = []
  const X_GAP = 240
  const Y_GAP = 90
  for (const [d, list] of byDepth) {
    list.forEach((t, i) => {
      nodes.push({
        id: t.id,
        type: 'topic',
        position: { x: d * X_GAP, y: i * Y_GAP },
        data: {
          label: t.title ?? t.id.slice(0, 8),
          area: t.area,
          type: t.sourceType,
        },
      })
    })
  }
  return nodes
}

export default function PathsGraph({
  topics,
  dependencies,
  highlightPath,
  onSelect,
}: {
  topics: GraphTopic[]
  dependencies: GraphDep[]
  highlightPath?: string[]
  onSelect?: (id: string) => void
}) {
  // Cap for performance
  const limitedTopics = useMemo(() => {
    if (!highlightPath?.length) return topics.slice(0, 60)
    const set = new Set(highlightPath)
    const pathTopics = topics.filter((t) => set.has(t.id))
    // add neighbors
    const extra = new Set(set)
    for (const d of dependencies) {
      if (set.has(d.topicId)) extra.add(d.prerequisiteId)
      if (set.has(d.prerequisiteId)) extra.add(d.topicId)
    }
    const neighbors = topics.filter((t) => extra.has(t.id) && !set.has(t.id)).slice(0, 20)
    return [...pathTopics, ...neighbors]
  }, [topics, dependencies, highlightPath])

  const limitedIds = useMemo(() => new Set(limitedTopics.map((t) => t.id)), [limitedTopics])

  const nodes = useMemo(() => {
    const laid = layoutNodes(limitedTopics, dependencies)
    if (!highlightPath?.length) return laid
    const stepOf = new Map(highlightPath.map((id, i) => [id, i + 1]))
    const target = highlightPath[highlightPath.length - 1]
    return laid.map((n) => ({
      ...n,
      data: {
        ...n.data,
        step: stepOf.get(n.id),
        isTarget: n.id === target,
      },
    }))
  }, [limitedTopics, dependencies, highlightPath])

  const edges: Edge[] = useMemo(() => {
    const hl = new Set(highlightPath ?? [])
    return dependencies
      .filter((d) => limitedIds.has(d.topicId) && limitedIds.has(d.prerequisiteId))
      .map((d) => {
        const onPath = hl.has(d.topicId) && hl.has(d.prerequisiteId)
        const hard = d.strength === 'hard'
        return {
          id: `${d.prerequisiteId}->${d.topicId}`,
          source: d.prerequisiteId,
          target: d.topicId,
          label: d.strength,
          animated: onPath,
          style: {
            stroke: onPath ? '#a78bfa' : hard ? '#f97316' : '#52525b',
            strokeWidth: onPath ? 2.5 : hard ? 1.5 : 1,
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: onPath ? '#a78bfa' : hard ? '#f97316' : '#52525b',
            width: 16,
            height: 16,
          },
          labelStyle: { fill: '#71717a', fontSize: 9 },
        } satisfies Edge
      })
  }, [dependencies, limitedIds, highlightPath])

  const onNodeClick = useCallback(
    (_: unknown, node: Node) => {
      onSelect?.(node.id)
    },
    [onSelect],
  )

  if (limitedTopics.length === 0) {
    return (
      <div className="h-[360px] rounded-2xl border border-dashed border-[var(--apple-separator)] flex items-center justify-center text-sm text-zinc-500">
        Sin nodos para graficar. Infiere prerequisitos primero.
      </div>
    )
  }

  return (
    <div className="h-[420px] rounded-2xl border border-[var(--apple-separator)] overflow-hidden bg-zinc-950">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        minZoom={0.2}
        maxZoom={1.5}
        onNodeClick={onNodeClick}
        proOptions={{ hideAttribution: true }}
      >
        <Background color="#27272a" gap={18} />
        <Controls className="!bg-zinc-900 !border-zinc-700 !shadow-none" />
        <MiniMap
          className="!bg-zinc-900 !border-zinc-700"
          nodeColor={(n) => colorFor((n.data as { area?: string | null }).area ?? null)}
          maskColor="rgba(0,0,0,0.6)"
        />
      </ReactFlow>
    </div>
  )
}
