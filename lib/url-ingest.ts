/**
 * Capture external URLs into the Second Brain vault.
 * Prefer full, bounded pipelines (ytvault / official X API); avoid permanent stubs.
 */
import fs from 'fs/promises'
import path from 'path'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { randomUUID } from 'crypto'
import { DEFAULT_VAULT_PATH } from '@/lib/vault-paths'
import { markNeedsSync } from '@/lib/vault-indexer'
import {
  enrichXConversation,
  mergeXConversationMarkdown,
  parseXPostUrl,
  renderXConversationMarkdown,
  type XConversationEnrichment,
} from '@/lib/x/conversation'

const execFileAsync = promisify(execFile)

export type UrlKind =
  | 'youtube'
  | 'youtube-channel'
  | 'x'
  | 'linkedin'
  | 'github'
  | 'web'

export function detectKind(url: string): UrlKind {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return 'web'
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '')
  const pathname = parsed.pathname.toLowerCase()
  if (
    host === 'youtube.com' &&
    (pathname.startsWith('/channel/') || pathname.startsWith('/@') || pathname.startsWith('/c/'))
  ) {
    return 'youtube-channel'
  }
  if ((host === 'youtube.com' && pathname === '/watch') || host === 'youtu.be') return 'youtube'
  if (host === 'x.com' || host === 'twitter.com') return 'x'
  if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) return 'linkedin'
  if (host === 'github.com') return 'github'
  return 'web'
}

function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'nota'
  )
}

export interface CaptureResult {
  kind: UrlKind
  path: string
  message: string
  x?: {
    status: XConversationEnrichment['status'] | 'cached'
    isThread: boolean | null
    threadPostCount: number | null
    valuableReplyCount: number | null
    conversationAccess: XConversationEnrichment['conversationAccess'] | null
    xApiResourcesRead: number
    xApiEstimatedUsd: number
    aiCost: string
    limitation: string | null
  }
}

const activeXEnrichments = new Map<string, Promise<XConversationEnrichment>>()

async function enrichXUrl(url: string, signal?: AbortSignal): Promise<XConversationEnrichment> {
  const parsed = parseXPostUrl(url)
  const key = parsed?.postId ?? url
  const active = activeXEnrichments.get(key)
  if (active) return active

  const run = (async () => {
    const { getValidAccessToken } = await import('@/lib/x/oauth')
    const token = await getValidAccessToken()
    let analyze: ((prompt: string, signal?: AbortSignal) => Promise<string>) | undefined
    let provider: string | null = null
    if (token) {
      try {
        const [{ resolveAIClient }, { getActiveModel }] = await Promise.all([
          import('@/lib/ai-client'),
          import('@/lib/settings'),
        ])
        const client = await resolveAIClient()
        const model = await getActiveModel()
        provider = client.provider
        analyze = async (prompt, requestSignal) => {
          const response = await client.createMessage({
            model,
            max_tokens: 1_800,
            messages: [{ role: 'user', content: prompt }],
            signal: requestSignal,
          })
          return response.text
        }
      } catch {
        // The X content remains useful even when the selected AI provider is unavailable.
      }
    }
    return enrichXConversation({
      url,
      accessToken: token,
      analyze,
      provider,
      signal,
    })
  })().finally(() => activeXEnrichments.delete(key))

  activeXEnrichments.set(key, run)
  return run
}

async function writeFileAtomic(filePath: string, content: string): Promise<void> {
  const temporary = `${filePath}.${process.pid}.${randomUUID()}.tmp`
  try {
    await fs.writeFile(temporary, content, 'utf8')
    await fs.rename(temporary, filePath)
  } catch (error) {
    await fs.unlink(temporary).catch(() => {})
    throw error
  }
}

async function tryYtvault(url: string, vault: string): Promise<string | null> {
  const outDir = path.join(vault, 'raw', 'youtube')
  const cwd = process.env.YTVAULT_CWD?.trim()
  if (cwd) {
    const py = path.join(cwd, '.venv', 'bin', 'python')
    try {
      await fs.access(py)
      await execFileAsync(py, ['-m', 'ytvault', 'ingest', url, '--out', outDir], {
        cwd,
        timeout: 180_000,
        env: { ...process.env },
      })
      return 'ytvault'
    } catch {
      // Try an explicitly configured standalone binary next.
    }
  }

  const binary = process.env.YTVAULT_BIN?.trim()
  if (!binary) return null
  try {
    await fs.access(binary)
    await execFileAsync(binary, ['ingest', url, '--out', outDir], { timeout: 180_000 })
    return 'ytvault'
  } catch {
    return null
  }
}

export async function captureUrl(options: {
  url: string
  kind?: UrlKind
  note?: string
  vaultPath?: string
  signal?: AbortSignal
}): Promise<CaptureResult> {
  const url = options.url.trim()
  if (!url || !/^https?:\/\//i.test(url)) {
    throw new Error('URL válida requerida (http/https)')
  }
  let normalizedUrl: string
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('scheme')
    normalizedUrl = parsed.toString()
  } catch {
    throw new Error('URL válida requerida (http/https)')
  }

  const detectedKind = detectKind(normalizedUrl)
  // A caller cannot disguise an X URL as a generic web page to bypass the
  // official-X limits and disclosure.
  const kind = detectedKind === 'x' ? 'x' : options.kind ?? detectedKind
  const vault = options.vaultPath || process.env.MIDOR_VAULT_PATH || DEFAULT_VAULT_PATH
  const now = new Date().toISOString().slice(0, 10)

  // YouTube: try full pipeline so it never stays as stub
  if (kind === 'youtube') {
    const ran = await tryYtvault(normalizedUrl, vault)
    if (ran) {
      await markNeedsSync()
      return {
        kind,
        path: 'raw/youtube/…',
        message:
          'YouTube procesado con ytvault (nota-clase completa, status procesada). Sincroniza vault.',
      }
    }
  }

  let relDir = 'raw/web'
  let sourceType = 'web'
  if (kind === 'youtube' || kind === 'youtube-channel') {
    relDir = 'raw/youtube/otros-sin-clasificar'
    sourceType = 'youtube'
  } else if (kind === 'x') {
    relDir = 'raw/x'
    sourceType = 'x'
  } else if (kind === 'linkedin') {
    relDir = 'raw/web'
    sourceType = 'linkedin'
  } else if (kind === 'github') {
    relDir = 'raw/github'
    sourceType = 'github'
  }

  const id =
    normalizedUrl.match(/status\/(\d+)/)?.[1] ||
    normalizedUrl.match(/[?&]v=([\w-]+)/)?.[1] ||
    normalizedUrl.match(/youtu\.be\/([\w-]+)/)?.[1] ||
    slugify(normalizedUrl).slice(-40)

  const handle =
    normalizedUrl.match(/(?:x\.com|twitter\.com)\/([a-zA-Z0-9_]+)/)?.[1] ||
    normalizedUrl.match(/youtube\.com\/@([^/?]+)/)?.[1] ||
    null

  const fileName =
    kind === 'x'
      ? `x-${id}.md`
      : kind === 'youtube'
        ? `yt-${id}.md`
        : `${sourceType}-${slugify(normalizedUrl).slice(0, 50)}-${Date.now().toString(36)}.md`

  const absDir = path.join(vault, ...relDir.split('/'))
  await fs.mkdir(absDir, { recursive: true })
  let absFile = path.join(absDir, fileName)
  if (kind === 'x') {
    const entries = await fs.readdir(absDir).catch(() => [] as string[])
    const legacy = entries.find((name) => name.endsWith(`-${id}.md`) && /^x-[a-zA-Z0-9_-]+\.md$/.test(name))
    if (legacy && legacy !== fileName) absFile = path.join(absDir, legacy)
  }
  const existing = await fs.readFile(absFile, 'utf8').catch(() => null)
  if (
    kind === 'x' &&
    existing?.includes('<!-- MIDOR:X-CONVERSATION:END -->') &&
    existing.includes('**Estado:** Analizada con')
  ) {
    const relPath = path.relative(vault, absFile).split(path.sep).join('/')
    return {
      kind,
      path: relPath,
      message: 'Este post y su conversación ya estaban capturados; no se repitieron lecturas ni consumo de IA.',
      x: {
        status: 'cached',
        isThread: null,
        threadPostCount: null,
        valuableReplyCount: null,
        conversationAccess: null,
        xApiResourcesRead: 0,
        xApiEstimatedUsd: 0,
        aiCost: 'Sin consumo nuevo: se reutilizó la captura local.',
        limitation: null,
      },
    }
  }

  const xEnrichment = kind === 'x' ? await enrichXUrl(normalizedUrl, options.signal) : null

  const title =
    options.note?.trim() ||
    (kind === 'x'
      ? `Post X @${handle ?? 'user'}`
      : kind === 'github'
        ? `GitHub: ${normalizedUrl.replace(/^https?:\/\/(www\.)?github\.com\//, '')}`
        : kind === 'youtube'
          ? `YouTube ${id}`
          : `Web: ${normalizedUrl.replace(/^https?:\/\//, '').slice(0, 60)}`)
  const safeTitle = title.replace(/[\r\n]+/g, ' ').trim() || 'Captura'

  // Indexed as procesada so it doesn't clutter "por procesar".
  const md = `---
title: ${JSON.stringify(safeTitle)}
type: fuente
source_type: ${sourceType}
source_url: ${JSON.stringify(normalizedUrl)}
${handle ? `speaker: "@${handle}"` : ''}
${kind === 'youtube' && id ? `video_id: "${id}"` : ''}
area: "Otros / Sin clasificar"
status: "procesada"
tags: [captura-midor, ${sourceType}]
created_at: "${now}"
---

# ${safeTitle}

## 🔗 Fuente original

[Abrir recurso](${normalizedUrl})

## 🔗 Recursos enlazados

- **${kind === 'x' ? 'X' : kind === 'youtube' ? 'YouTube' : kind === 'github' ? 'GitHub' : kind === 'linkedin' ? 'LinkedIn' : 'Web'}** (fuente) · [${safeTitle}](${normalizedUrl})

## En 3 frases

Capturado desde Midor Studio.${kind === 'x' ? ' La sección de conversación indica el alcance real de X API y del análisis IA.' : ' Contenido completo pendiente de enriquecer con el pipeline del vault si aplica (\`ytvault\` / \`/ingest\`).'}

## Notas

URL indexada y disponible en el Second Brain. No queda en cola de "por procesar".
`

  const generatedX = xEnrichment ? renderXConversationMarkdown(xEnrichment) : ''
  const finalMarkdown = existing
    ? mergeXConversationMarkdown(existing, generatedX)
    : mergeXConversationMarkdown(md, generatedX)
  if (!existing || finalMarkdown !== existing) {
    await writeFileAtomic(absFile, finalMarkdown)
  }

  await markNeedsSync()

  try {
    const { incrMetric } = await import('@/lib/metrics')
    void incrMetric('ingest_count')
  } catch {
    /* non-blocking */
  }

  const relPath = path.relative(vault, absFile).split(path.sep).join('/')
  const extra =
    kind === 'x'
      ? xEnrichment?.status === 'analyzed'
        ? ` Conversación analizada con ${xEnrichment.provider ?? 'el proveedor IA configurado'}; ${xEnrichment.threadPosts.length} posts del autor y ${xEnrichment.valuableReplies.length} respuestas con valor visibles.`
        : xEnrichment?.root
          ? ' Post oficial recuperado; la nota explica por qué no hubo análisis IA o acceso completo a respuestas.'
          : ` La URL quedó guardada sin inventar contenido: ${xEnrichment?.limitation ?? 'X no estuvo disponible.'}`
      : kind === 'youtube'
        ? ' (ytvault no disponible: nota mínima indexada; corre ytvault para nota-clase completa).'
        : ''

  return {
    kind,
    path: relPath,
    message: `Capturado e indexable (status procesada).${extra} Sincroniza vault.`,
    ...(xEnrichment
      ? {
          x: {
            status: xEnrichment.status,
            isThread: xEnrichment.root ? xEnrichment.isThread : null,
            threadPostCount: xEnrichment.root ? xEnrichment.threadPosts.length : null,
            valuableReplyCount: xEnrichment.root ? xEnrichment.valuableReplies.length : null,
            conversationAccess: xEnrichment.conversationAccess,
            xApiResourcesRead: xEnrichment.xApiResourcesRead,
            xApiEstimatedUsd: xEnrichment.xApiEstimatedUsd,
            aiCost:
              xEnrichment.status === 'analyzed'
                ? 'Cobrado por el proveedor/modelo IA configurado según tokens reales.'
                : 'Sin análisis IA facturable confirmado.',
            limitation: xEnrichment.limitation,
          },
        }
      : {}),
  }
}
