/**
 * Capture external URLs into the Second Brain vault.
 * Prefer full pipelines (ytvault / cola X); avoid leaving permanent "por procesar" noise.
 */
import fs from 'fs/promises'
import path from 'path'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { DEFAULT_VAULT_PATH } from '@/lib/vault-paths'
import { markNeedsSync } from '@/lib/vault-indexer'

const execFileAsync = promisify(execFile)

export type UrlKind =
  | 'youtube'
  | 'youtube-channel'
  | 'x'
  | 'linkedin'
  | 'github'
  | 'web'

export function detectKind(url: string): UrlKind {
  const u = url.toLowerCase()
  if (
    u.includes('youtube.com/channel') ||
    u.includes('youtube.com/@') ||
    u.includes('youtube.com/c/')
  ) {
    return 'youtube-channel'
  }
  if (u.includes('youtube.com/watch') || u.includes('youtu.be/')) return 'youtube'
  if (u.includes('x.com/') || u.includes('twitter.com/')) return 'x'
  if (u.includes('linkedin.com/')) return 'linkedin'
  if (u.includes('github.com/')) return 'github'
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
}

const YTVAULT_BIN =
  process.env.YTVAULT_BIN ||
  path.join(
    process.env.HOME || '',
    'Documents/Midor/Youtube Classroom/youtube-learning-vault/.venv/bin/ytvault',
  )

async function tryYtvault(url: string, vault: string): Promise<string | null> {
  const outDir = path.join(vault, 'raw', 'youtube')
  const cwd = path.join(
    process.env.HOME || '',
    'Documents/Midor/Youtube Classroom/youtube-learning-vault',
  )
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
    try {
      await fs.access(YTVAULT_BIN)
      await execFileAsync(YTVAULT_BIN, ['ingest', url, '--out', outDir], {
        timeout: 180_000,
      })
      return 'ytvault'
    } catch {
      return null
    }
  }
}

export async function captureUrl(options: {
  url: string
  kind?: UrlKind
  note?: string
  vaultPath?: string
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

  const kind = options.kind ?? detectKind(normalizedUrl)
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
    kind === 'x' && handle
      ? `x-${handle}-${id}.md`
      : kind === 'youtube'
        ? `yt-${id}.md`
        : `${sourceType}-${slugify(normalizedUrl).slice(0, 50)}-${Date.now().toString(36)}.md`

  const absDir = path.join(vault, ...relDir.split('/'))
  await fs.mkdir(absDir, { recursive: true })
  const absFile = path.join(absDir, fileName)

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
  // X still goes to cola for full Grok enrichment when you run cerebro-x.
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

Capturado desde Midor Studio. Contenido completo pendiente de enriquecer con el pipeline del vault si aplica (\`ytvault\` / \`cerebro-x\` / \`/ingest\`).

## Notas

URL indexada y disponible en el Second Brain. No queda en cola de "por procesar".
`

  await fs.writeFile(absFile, md, 'utf8')

  if (kind === 'x') {
    const colaPath = path.join(vault, 'raw', 'x', '_cola.md')
    try {
      let cola = await fs.readFile(colaPath, 'utf8')
      if (!cola.includes(normalizedUrl)) {
        if (!cola.includes('## Pendientes')) {
          cola += `\n\n## Pendientes\n- ${normalizedUrl}\n`
        } else {
          cola = cola.replace(/(## Pendientes\n)/, `$1- ${normalizedUrl}\n`)
        }
        await fs.writeFile(colaPath, cola, 'utf8')
      }
    } catch {
      /* cola optional */
    }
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
      ? ' Encolado en raw/x/_cola.md para cerebro-x (enriquecimiento opcional).'
      : kind === 'youtube'
        ? ' (ytvault no disponible: nota mínima indexada; corre ytvault para nota-clase completa).'
        : ''

  return {
    kind,
    path: relPath,
    message: `Capturado e indexable (status procesada).${extra} Sincroniza vault.`,
  }
}
