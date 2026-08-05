/**
 * Local structural enrichment for thin X notes (no API).
 * Adds missing YouTube-like section scaffolds and moves "Contenido (analizado con Grok)"
 * into Resumen when Resumen is absent. Does NOT invent body content.
 *
 * For full re-analysis with Grok, re-queue URLs and run cerebro-x after upgrading ingest_x.py.
 *
 * Usage: npx tsx scripts/enrich-x-structure.ts
 */
import fs from 'fs/promises'
import path from 'path'
import { DEFAULT_VAULT_PATH } from '../lib/vault-paths'
import { ensureLinkedResourcesInMarkdownAsync } from '../lib/vault/ensure-linked-resources'

function hasSection(body: string, name: string): boolean {
  return new RegExp(`^##\\s*🔗?\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'im').test(
    body,
  )
}

function enrichStructure(raw: string): { md: string; changed: boolean } {
  if (!raw.startsWith('---')) return { md: raw, changed: false }
  const end = raw.indexOf('\n---', 3)
  if (end === -1) return { md: raw, changed: false }
  const fm = raw.slice(0, end + 4)
  let body = raw.slice(end + 4).replace(/^\n+/, '')

  const additions: string[] = []
  if (!hasSection(body, 'Objetivos de aprendizaje')) {
    additions.push(`## Objetivos de aprendizaje

- _Pendiente de enriquecer (re-procesar con cerebro-x)._
`)
  }
  if (!hasSection(body, 'Resumen')) {
    // Promote Grok content into Resumen if present
    const contentMatch = body.match(
      /##\s*Contenido \(analizado con Grok\)\s*\n+([\s\S]*?)(?=\n##\s|$)/i,
    )
    if (contentMatch?.[1]?.trim()) {
      additions.push(`## Resumen

### Idea central

${contentMatch[1].trim().slice(0, 1200)}
`)
    } else {
      additions.push(`## Resumen

_Pendiente de enriquecer (re-procesar con cerebro-x)._
`)
    }
  }
  if (!hasSection(body, 'Citas destacadas')) {
    additions.push(`## Citas destacadas

_Sin citas extraídas aún._
`)
  }
  if (!hasSection(body, 'Glosario')) {
    additions.push(`## Glosario

| Término | Definición |
| ------- | ---------- |
| - | - |
`)
  }
  if (!hasSection(body, 'Preguntas de repaso')) {
    additions.push(`## Preguntas de repaso

1. _Pendiente de enriquecer._
`)
  }
  if (!hasSection(body, 'Impacto personal')) {
    additions.push(`## Impacto personal

> _¿Cómo cambia esto mi forma de pensar o actuar?_
`)
  }
  if (!hasSection(body, 'Tareas / Lo que haré')) {
    additions.push(`## Tareas / Lo que haré

- [ ]
`)
  }
  if (!hasSection(body, 'Fuente cruda') && hasSection(body, 'Contenido (analizado con Grok)')) {
    const contentMatch = body.match(
      /##\s*Contenido \(analizado con Grok\)\s*\n+([\s\S]*?)(?=\n##\s|$)/i,
    )
    if (contentMatch?.[1]?.trim()) {
      const quoted = contentMatch[1]
        .trim()
        .split('\n')
        .map((l) => `> ${l}`)
        .join('\n')
      additions.push(`## Fuente cruda

> [!quote]- Contenido original del post/hilo
${quoted}
`)
    }
  }

  if (additions.length === 0) return { md: raw, changed: false }

  // Insert after Recursos or En 3 frases
  const anchor = body.match(
    /(##\s*🔗?\s*Recursos enlazados[\s\S]*?(?=\n##\s)|##\s*En 3 frases[\s\S]*?(?=\n##\s))/i,
  )
  if (anchor && anchor.index != null) {
    const at = anchor.index + anchor[0].length
    body = body.slice(0, at) + '\n\n' + additions.join('\n') + '\n' + body.slice(at)
  } else {
    body = body + '\n\n' + additions.join('\n')
  }

  const md = (fm + '\n\n' + body).replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '\n')
  return { md, changed: md !== raw.replace(/\s+$/, '\n') }
}

async function main() {
  const vault = process.env.MIDOR_VAULT_PATH || DEFAULT_VAULT_PATH
  const xDir = path.join(vault, 'raw', 'x')
  const entries = await fs.readdir(xDir)
  let scanned = 0
  let structured = 0
  let resources = 0

  for (const name of entries) {
    if (!name.endsWith('.md') || name.startsWith('_')) continue
    const abs = path.join(xDir, name)
    if (!(await fs.stat(abs)).isFile()) continue
    scanned++
    let raw = await fs.readFile(abs, 'utf8')
    const s = enrichStructure(raw)
    if (s.changed) {
      raw = s.md
      structured++
    }
    const r = await ensureLinkedResourcesInMarkdownAsync(
      raw,
      `raw/x/${name}`,
      name.replace(/\.md$/, ''),
    )
    if (r.changed || s.changed) {
      await fs.writeFile(abs, r.md, 'utf8')
      if (r.changed) resources++
    }
  }

  console.log(
    JSON.stringify(
      {
        scanned,
        structureEnriched: structured,
        resourcesUpdated: resources,
        note:
          'Scaffold only. For full Grok re-analysis of thin posts, re-queue URLs and run cerebro-x.',
        next: 'npm run sync:vault',
      },
      null,
      2,
    ),
  )
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
