/**
 * Ask / multi-step agentic RAG (NotebookLM-style).
 * Plan → retrieve per sub-query → expand graph → curate with inline citations.
 */
import prisma from '@/lib/db'
import { ftsSearch } from '@/lib/fts'
import { extractKeywords } from '@/lib/search-utils'
import { resolveAIClient } from '@/lib/ai-client'
import { getActiveModel, getProvider } from '@/lib/settings'
import {
  getCliAvailability,
  claudePrompt,
  modelNameToCliAlias,
  resolveAnthropicClient,
} from '@/lib/claude-cli-auth'
import { resolveResources, type LinkedResource } from '@/lib/resource'
import { type ConfiguredAIProvider } from '@/lib/provider-config'
import { readProviderSecret } from '@/lib/desktop-secrets'
import { redactDiagnostic } from '@/lib/redact-diagnostic'
import { reserveUsage } from '@/lib/usage-budget'

const SELECT = {
  id: true,
  sourceId: true,
  sourceType: true,
  title: true,
  content: true,
  text: true,
  authorHandle: true,
  authorName: true,
  area: true,
  vaultPath: true,
  status: true,
  tweetCreatedAt: true,
  semanticTags: true,
  entities: true,
  repoMeta: true,
  categories: {
    include: { category: { select: { name: true, slug: true } } },
    orderBy: { confidence: 'desc' as const },
    take: 3,
  },
} as const

type NodeRow = Awaited<ReturnType<typeof prisma.bookmark.findMany<{ select: typeof SELECT }>>>[number]

export interface AskSource {
  id: string
  sourceId: string
  sourceType: string
  title: string | null
  content: string | null
  text: string
  authorHandle: string | null
  authorName: string | null
  area: string | null
  vaultPath: string | null
  status: string | null
  tweetCreatedAt: string | null
  repoMeta: string | null
  sourceUrl: string | null
  resources: LinkedResource[]
  categories: string[]
  role?: 'seed' | 'bridge' | 'complement'
}

function parseEntityMeta(entities: string | null): {
  sourceUrl: string | null
  origin: string | null
  wikilinks: string[]
  resources: LinkedResource[]
} {
  if (!entities) return { sourceUrl: null, origin: null, wikilinks: [], resources: [] }
  try {
    const e = JSON.parse(entities) as {
      sourceUrl?: string | null
      origin?: string | null
      wikilinks?: string[]
      resources?: LinkedResource[]
    }
    return {
      sourceUrl: e.sourceUrl ?? null,
      origin: e.origin ?? null,
      wikilinks: e.wikilinks ?? [],
      resources: Array.isArray(e.resources) ? e.resources : [],
    }
  } catch {
    return { sourceUrl: null, origin: null, wikilinks: [], resources: [] }
  }
}

function nodeResources(b: NodeRow): LinkedResource[] {
  const meta = parseEntityMeta(b.entities)
  return resolveResources({
    entities: b.entities,
    content: b.content,
    sourceUrl: meta.sourceUrl,
    origin: meta.origin,
    title: b.title,
  })
}

/** Prefer rich sections when present (YouTube-style); fall back for thin X notes. */
function extractRichBody(content: string | null): string {
  if (!content) return ''
  const body = content.replace(/^---[\s\S]*?---\n?/, '')

  const prefer = [
    /##\s*En 3 frases\s*\n+([\s\S]*?)(?=\n##\s|$)/i,
    /##\s*Resumen\s*\n+([\s\S]*?)(?=\n##\s*(?:Conceptos|Citas|Glosario|Preguntas|Impacto|Tareas|Fuente|Recursos|Entidades)|$)/i,
    /##\s*Objetivos de aprendizaje\s*\n+([\s\S]*?)(?=\n##\s|$)/i,
    /##\s*Contenido[^\n]*\n+([\s\S]*?)(?=\n##\s|$)/i,
  ]
  const chunks: string[] = []
  for (const re of prefer) {
    const m = body.match(re)
    if (m?.[1]?.trim()) chunks.push(m[1].trim().slice(0, 500))
  }
  if (chunks.length === 0) {
    return body
      .replace(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, '$1')
      .slice(0, 800)
  }
  return chunks.join('\n\n').slice(0, 1000)
}

function buildSnippet(b: NodeRow, index: number, role: string): string {
  const type = b.sourceType ?? 'nota'
  const area = b.area ?? b.authorName ?? 'sin-área'
  const title = b.title ?? b.vaultPath ?? b.sourceType ?? 'sin título'
  const meta = parseEntityMeta(b.entities)
  const resources = nodeResources(b)
  const rich = extractRichBody(b.content)

  const lines: string[] = [
    `[${index}] (${role}) tipo=${type} · origen=${meta.origin ?? '?'} · área=${area}`,
    `título: ${title}`,
  ]
  if (b.vaultPath) lines.push(`path: ${b.vaultPath}`)
  if (meta.sourceUrl) lines.push(`fuente_original: ${meta.sourceUrl}`)
  lines.push(`resumen: ${b.text.slice(0, 300)}`)
  if (rich) lines.push(`cuerpo:\n${rich}`)

  if (meta.wikilinks.length) {
    lines.push(`conecta_con: ${meta.wikilinks.slice(0, 8).join(', ')}`)
  }
  if (resources.length) {
    lines.push(
      `recursos: ${resources
        .slice(0, 5)
        .map((r) => `${r.isPrimary ? '★' : ''}${r.label} <${r.url}>`)
        .join(' · ')}`,
    )
  }
  if (b.semanticTags) {
    try {
      const tags = JSON.parse(b.semanticTags) as string[]
      if (tags.length) lines.push(`tags: ${tags.slice(0, 8).join(', ')}`)
    } catch {
      /* skip */
    }
  }
  const cats = b.categories.map((c) => c.category.name).join(', ')
  if (cats) lines.push(`dominios: ${cats}`)
  return lines.join('\n')
}

async function retrieveForQuery(query: string, take = 30): Promise<NodeRow[]> {
  const keywords = extractKeywords(query)
  const ftsIds = keywords.length > 0 ? await ftsSearch(keywords) : []

  const keywordConditions = keywords.flatMap((kw) => [
    { text: { contains: kw } },
    { title: { contains: kw } },
    { content: { contains: kw } },
    { area: { contains: kw } },
    { semanticTags: { contains: kw } },
    { entities: { contains: kw } },
  ])

  const [ftsHits, likeHits] = await Promise.all([
    ftsIds.length > 0
      ? prisma.bookmark.findMany({
          where: { id: { in: ftsIds } },
          take,
          select: SELECT,
        })
      : Promise.resolve([] as NodeRow[]),
    keywords.length > 0
      ? prisma.bookmark.findMany({
          where: { OR: keywordConditions },
          take,
          orderBy: [{ enrichedAt: 'desc' }, { tweetCreatedAt: 'desc' }],
          select: SELECT,
        })
      : Promise.resolve([] as NodeRow[]),
  ])

  const byId = new Map<string, NodeRow>()
  for (const b of [...ftsHits, ...likeHits]) byId.set(b.id, b)
  return [...byId.values()]
}

async function expandNeighbors(seeds: NodeRow[], maxAdd = 20): Promise<NodeRow[]> {
  const seedIds = seeds.map((s) => s.id).slice(0, 24)
  if (seedIds.length === 0) return []

  const [wikiLinks, prereqs] = await Promise.all([
    prisma.wikiLink.findMany({
      where: { OR: [{ fromId: { in: seedIds } }, { toId: { in: seedIds } }] },
      take: 100,
    }),
    prisma.prerequisiteEdge.findMany({
      where: {
        OR: [{ topicId: { in: seedIds } }, { prerequisiteId: { in: seedIds } }],
      },
      take: 50,
    }),
  ])

  const neighborIds = new Set<string>()
  for (const l of wikiLinks) {
    if (l.fromId) neighborIds.add(l.fromId)
    if (l.toId) neighborIds.add(l.toId)
  }
  for (const e of prereqs) {
    neighborIds.add(e.topicId)
    neighborIds.add(e.prerequisiteId)
  }
  for (const id of seedIds) neighborIds.delete(id)

  const missing = [...neighborIds].slice(0, maxAdd)
  if (missing.length === 0) return []
  return prisma.bookmark.findMany({ where: { id: { in: missing } }, select: SELECT })
}

function diversifyNodes(nodes: NodeRow[], limit: number): NodeRow[] {
  // Prefer richer notes (longer content) within each type
  const scored = [...nodes].sort((a, b) => (b.content?.length ?? 0) - (a.content?.length ?? 0))
  const typeOrder = ['concepto', 'insight', 'moc', 'entidad', 'fuente']
  const buckets = new Map<string, NodeRow[]>()
  for (const n of scored) {
    const t = n.sourceType || 'fuente'
    if (!buckets.has(t)) buckets.set(t, [])
    buckets.get(t)!.push(n)
  }
  const out: NodeRow[] = []
  const seen = new Set<string>()
  let progress = true
  while (out.length < limit && progress) {
    progress = false
    for (const t of [...typeOrder, ...buckets.keys()]) {
      const bucket = buckets.get(t)
      if (!bucket?.length) continue
      const next = bucket.shift()!
      if (seen.has(next.id)) continue
      seen.add(next.id)
      out.push(next)
      progress = true
      if (out.length >= limit) break
    }
  }
  return out
}

function roleFor(b: NodeRow, index: number): AskSource['role'] {
  if (index < 6) return 'seed'
  if (b.sourceType === 'concepto' || b.sourceType === 'moc') return 'bridge'
  return 'complement'
}

function askMaxNodes(): number {
  const raw = Number(process.env.MIDOR_ASK_MAX_NODES ?? 16)
  return Number.isFinite(raw) && raw >= 6 && raw <= 32 ? Math.trunc(raw) : 16
}

function askMaxTokens(): number {
  const raw = Number(process.env.MIDOR_ASK_MAX_TOKENS ?? 1400)
  return Number.isFinite(raw) && raw >= 400 && raw <= 4000 ? Math.trunc(raw) : 1400
}

export function nodesToSources(nodes: NodeRow[]): AskSource[] {
  return nodes.map((b, i) => {
    const meta = parseEntityMeta(b.entities)
    return {
      id: b.id,
      sourceId: b.sourceId,
      sourceType: b.sourceType,
      title: b.title,
      content: b.content,
      text: b.text.slice(0, 320),
      authorHandle: b.authorHandle,
      authorName: b.authorName,
      area: b.area,
      vaultPath: b.vaultPath,
      status: b.status,
      tweetCreatedAt: b.tweetCreatedAt?.toISOString() ?? null,
      repoMeta: b.repoMeta ?? null,
      sourceUrl: meta.sourceUrl,
      resources: nodeResources(b),
      categories: b.categories.map((c) => c.category.name),
      role: roleFor(b, i),
    }
  })
}

export function parseCitedIndices(answer: string): number[] {
  const found = new Set<number>()
  const re = /\[(\d{1,2})\]/g
  let m: RegExpExecArray | null
  while ((m = re.exec(answer))) {
    const n = Number(m[1])
    if (n >= 1 && n <= 40) found.add(n)
  }
  return [...found].sort((a, b) => a - b)
}

/** Step 1: decompose question into 2–4 retrieval sub-queries (cheap heuristic + optional LLM). */
export function planSubqueries(question: string): string[] {
  const q = question.trim()
  const subs = new Set<string>([q])

  // Heuristic splits: "A y B", "vs", "para X"
  const andParts = q.split(/\s+y\s+|\s+e\s+/i).map((s) => s.trim()).filter((s) => s.length > 12)
  for (const p of andParts.slice(0, 3)) subs.add(p)

  const keywords = extractKeywords(q)
  if (keywords.length >= 3) {
    subs.add(keywords.slice(0, 4).join(' '))
    if (keywords.length >= 5) subs.add(keywords.slice(2, 6).join(' '))
  }

  // Domain probes
  if (/\b(app|producto|saas|mvp)\b/i.test(q)) {
    subs.add('diseño de producto UX UI')
    subs.add('claude code agentes')
  }
  if (/\bagente|agents|multi-?agent/i.test(q)) {
    subs.add('gestión de contexto agents')
    subs.add('claude code skills')
  }
  if (/\b(github|repo|open.?source)\b/i.test(q)) {
    subs.add('github open source herramientas')
  }

  return [...subs].slice(0, 4)
}

export async function retrieveNodesMulti(
  question: string,
  onStatus?: (msg: string) => void,
): Promise<NodeRow[]> {
  const subqueries = planSubqueries(question)
  onStatus?.(`Plan: ${subqueries.length} sub-búsquedas`)

  const byId = new Map<string, NodeRow>()
  for (let i = 0; i < subqueries.length; i++) {
    const sq = subqueries[i]!
    onStatus?.(`Buscando (${i + 1}/${subqueries.length}): ${sq.slice(0, 60)}`)
    const hits = await retrieveForQuery(sq, 28)
    for (const h of hits) byId.set(h.id, h)
  }

  onStatus?.(`Expandiendo grafo desde ${Math.min(byId.size, 24)} semillas…`)
  const seeds = [...byId.values()].slice(0, 24)
  const neighbors = await expandNeighbors(seeds, 22)
  for (const n of neighbors) byId.set(n.id, n)

  const ranked = diversifyNodes([...byId.values()], askMaxNodes())
  onStatus?.(`Corpus listo: ${ranked.length} nodos curados`)
  return ranked
}

/** @deprecated use retrieveNodesMulti — kept for tests/callers */
export async function retrieveNodes(question: string): Promise<NodeRow[]> {
  return retrieveNodesMulti(question)
}

async function resolveProviderKey(
  provider: ConfiguredAIProvider,
): Promise<string | undefined> {
  return readProviderSecret(provider)
}

const encoder = new TextEncoder()

function sendEvent(
  controller: ReadableStreamDefaultController,
  type: string,
  data: unknown,
) {
  try {
    controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type, data })}\n\n`))
  } catch {
    // The browser/proxy may have disconnected while a slow model was still
    // running. Do not turn that normal cancellation into a server error.
  }
}

function askTimeoutMs(): number {
  const raw = Number(process.env.MIDOR_ASK_TIMEOUT_MS ?? 90_000)
  return Number.isFinite(raw) && raw >= 30_000 && raw <= 300_000 ? Math.trunc(raw) : 90_000
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, onTimeout: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          onTimeout()
          reject(new Error('AI request timed out'))
        }, timeoutMs)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export async function streamAskAnswer(params: {
  question: string
  history?: Array<{ role: string; content: string }>
  /** Restrict the corpus to one verified source (used by first-run tutorial). */
  sourceId?: string
}): Promise<Response> {
  const { question, history = [], sourceId } = params

  try {
    const { incrMetric } = await import('@/lib/metrics')
    void incrMetric('ask_count')
  } catch {
    /* non-blocking */
  }

  const stream = new ReadableStream({
    async start(controller) {
      // Keep intermediaries and browser clients aware that a slow model is
      // still working. Some gateways close an otherwise silent SSE stream
      // after 20–30 seconds, especially for reasoning models.
      const heartbeat = setInterval(() => {
        try { sendEvent(controller, 'heartbeat', 'still-working') } catch { /* client disconnected */ }
      }, 10_000)
      let aiAbort: AbortController | null = null
      try {
        const nodes = sourceId
          ? await prisma.bookmark.findMany({
              where: { OR: [{ id: sourceId }, { sourceId }] },
              select: SELECT,
              take: 1,
            })
          : await retrieveNodesMulti(question, (msg) => {
              sendEvent(controller, 'status', msg)
            })

        if (nodes.length === 0) {
          sendEvent(controller, 'sources', [])
          sendEvent(
            controller,
            'delta',
            'No encontré notas relevantes en el Second Brain. Sincroniza el vault e inténtalo de nuevo.',
          )
          sendEvent(controller, 'done', '')
          controller.close()
          return
        }

        const roles = nodes.map((b, i) => roleFor(b, i) ?? 'seed')
        const snippets = nodes
          .map((b, i) => buildSnippet(b, i + 1, roles[i] ?? 'seed'))
          .join('\n\n---\n\n')

        const systemPrompt = `Eres un **agente de investigación multipaso** del Second Brain (Obsidian: conceptos, entidades, fuentes X/YouTube, MOCs, insights).

NO listes hits semánticos. Actúas como NotebookLM:
1. Entiende la necesidad real (problema / decisión / aprendizaje).
2. Conecta nodos distintos: concepto [n] + fuente práctica [m] + recurso ★ (fuente original o GitHub).
3. Explica interrelación y complementariedad (o contradicción).
4. Cita en línea [1], [2]… cada claim.
5. No inventes. Si un nodo de X es pobre (poco cuerpo), dilo y apóyate más en conceptos/YouTube.
6. Español, denso, útil.

## Formato obligatorio

### Respuesta curada
2–5 párrafos o bullets. Cada idea lleva [n].

### Mapa de conexiones
3–6 bullets: [a] + [b]: por qué se complementan.

### Fuentes citadas
Solo los [n] usados: \`[n] título — por qué aporta\`

### Recursos accionables
Incluye SIEMPRE las fuentes originales citadas (★ Post en X / Video YouTube / LinkedIn) y los GitHub/docs de \`recursos:\`. Formato: nombre + URL.`

        const conversationContext = history
          .slice(-4)
          .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
          .join('\n')

        const userMessage = `${conversationContext ? `Conversación previa:\n${conversationContext}\n\n` : ''}Necesidad: ${question}

CORPUS (multipaso: sub-búsquedas + grafo, ${nodes.length} nodos; ★ = fuente original del nodo):

${snippets}

Sintetiza con conexiones y citas. Prioriza utilidad.`

        const fullPrompt = `${systemPrompt}\n\n${userMessage}`
        const provider = await getProvider()
        const model = await getActiveModel()
        const allSources = nodesToSources(nodes)
        aiAbort = new AbortController()

        sendEvent(controller, 'status', 'Sintetizando respuesta curada…')
        sendEvent(controller, 'sources', allSources)

        let answer = ''
        let streamed = false
        const onDelta = (text: string) => {
          answer += text
          sendEvent(controller, 'delta', text)
        }

        if (provider === 'anthropic') {
          try {
            const dbKey = await resolveProviderKey('anthropic')
            const client = resolveAnthropicClient({ dbKey: dbKey ?? '' })
            await reserveUsage('ai_requests', 1, 'anthropic-stream')
            await reserveUsage('ai_output_tokens', askMaxTokens(), 'anthropic-stream')
            const sdkStream = client.messages.stream({
              model,
              max_tokens: askMaxTokens(),
              messages: [{ role: 'user', content: fullPrompt }],
              signal: aiAbort.signal,
            })
            for await (const chunk of sdkStream) {
              if (
                chunk.type === 'content_block_delta' &&
                chunk.delta.type === 'text_delta'
              ) {
                onDelta(chunk.delta.text)
              }
            }
            streamed = true
          } catch (sdkErr) {
            console.warn(`[ask] Anthropic stream failed ${redactDiagnostic(sdkErr)}`)
          }
        }

        if (!streamed && provider === 'anthropic' && (await getCliAvailability())) {
          try {
            const result = await claudePrompt(fullPrompt, {
              model: modelNameToCliAlias(model),
              timeoutMs: 90_000,
              maxOutputTokens: askMaxTokens(),
            })
            if (result.success && result.data) {
              onDelta(result.data)
              streamed = true
            }
          } catch (cliErr) {
            console.warn(`[ask] CLI fallback failed ${redactDiagnostic(cliErr)}`)
          }
        }

        if (!streamed) {
          try {
            const dbKey = await resolveProviderKey(provider)
            const client = await resolveAIClient({ dbKey }).catch(() => null)
            if (!client) {
              onDelta(
                'No hay IA configurada. Añade la credencial del proveedor activo en .env.local o en Configuración.',
              )
            } else {
              const response = await withTimeout(
                client.createMessage({
                  model,
                  max_tokens: askMaxTokens(),
                  messages: [{ role: 'user', content: fullPrompt }],
                  signal: aiAbort.signal,
                }),
                askTimeoutMs(),
                () => aiAbort?.abort(),
              )
              onDelta(response.text ?? '')
              streamed = true
            }
          } catch (fallbackErr) {
            console.error(`[ask] AI failed ${redactDiagnostic(fallbackErr)}`)
            const message = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr)
            onDelta(aiAbort.signal.aborted
              ? 'La respuesta tardó demasiado. Prueba con un modelo Flash o reduce la pregunta.'
              : /no usable text/i.test(message)
                ? 'El modelo respondió sin contenido útil. Prueba con DeepSeek-V4-Flash o aumenta el límite de tokens.'
                : 'Error al generar la respuesta. Revisa la configuración de IA.')
          }
        }

        const cited = parseCitedIndices(answer)
        const citedSources =
          cited.length > 0
            ? cited
                .map((n) => allSources[n - 1])
                .filter((s): s is AskSource => Boolean(s))
            : allSources.slice(0, 12)

        const linkedResources: Array<LinkedResource & { from?: string }> = []
        const seenUrl = new Set<string>()
        for (const s of citedSources) {
          for (const r of s.resources) {
            if (seenUrl.has(r.url)) continue
            seenUrl.add(r.url)
            linkedResources.push({ ...r, from: s.title ?? undefined })
          }
          // safety: primary source always
          if (s.sourceUrl && !seenUrl.has(s.sourceUrl)) {
            seenUrl.add(s.sourceUrl)
            linkedResources.unshift({
              label: s.title || 'Fuente original',
              url: s.sourceUrl,
              kind: s.vaultPath?.includes('youtube')
                ? 'youtube'
                : s.vaultPath?.includes('/x/')
                  ? 'x'
                  : s.vaultPath?.includes('linkedin')
                    ? 'linkedin'
                    : 'web',
              isPrimary: true,
              from: s.title ?? undefined,
            })
          }
        }
        // Primary first
        linkedResources.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))

        sendEvent(controller, 'sources', citedSources)
        sendEvent(controller, 'resources', linkedResources)
        sendEvent(controller, 'done', '')
      } catch (err) {
        console.error(`[ask] stream failed ${redactDiagnostic(err)}`)
        sendEvent(controller, 'delta', 'Ocurrió un error inesperado.')
        sendEvent(controller, 'done', '')
      } finally {
        clearInterval(heartbeat)
        try { controller.close() } catch { /* client already closed */ }
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
    },
  })
}
