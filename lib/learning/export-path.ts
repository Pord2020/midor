/**
 * Export durable path structure to vault Markdown (progress stays in SQLite).
 */
import fs from 'fs'
import path from 'path'
import prisma from '@/lib/db'
import { DEFAULT_VAULT_PATH, resolveAllowedVaultPath } from '@/lib/vault-paths'
import { assertSafeFamilyKey } from '@/lib/learning/validators'
import { redactDiagnostic } from '@/lib/redact-diagnostic'

export function resolveLearningPathFile(dir: string, familyKey: string, version: number): string {
  assertSafeFamilyKey(familyKey)
  if (!Number.isSafeInteger(version) || version < 1) throw new Error('version inválida')
  const resolvedDir = path.resolve(dir)
  const abs = path.resolve(resolvedDir, `${familyKey}-v${version}.md`)
  if (!abs.startsWith(`${resolvedDir}${path.sep}`)) throw new Error('Ruta de exportación inválida')
  return abs
}

export async function exportPathToVault(pathId: string): Promise<string | null> {
  const lp = await prisma.learningPath.findUnique({
    where: { id: pathId },
    include: {
      steps: {
        orderBy: { order: 'asc' },
        include: {
          bookmark: {
            select: { title: true, vaultPath: true, sourceId: true, area: true },
          },
        },
      },
      goal: true,
    },
  })
  if (!lp) return null

  const vaultRes = resolveAllowedVaultPath(process.env.MIDOR_VAULT_PATH ?? DEFAULT_VAULT_PATH)
  if (!vaultRes.ok) {
    console.warn(`[export-path] vault rejected ${redactDiagnostic(vaultRes.error)}`)
    return null
  }
  const vaultRoot = vaultRes.path
  const dir = path.join(vaultRoot, 'wiki', 'learning', 'paths')
  fs.mkdirSync(dir, { recursive: true })

  assertSafeFamilyKey(lp.familyKey)
  const fileName = `${lp.familyKey}-v${lp.version}.md`
  const rel = `wiki/learning/paths/${fileName}`
  const abs = resolveLearningPathFile(dir, lp.familyKey, lp.version)

  const lines: string[] = [
    '---',
    `type: learning-path`,
    `pathId: ${lp.id}`,
    `familyKey: ${lp.familyKey}`,
    `version: ${lp.version}`,
    `level: ${lp.level}`,
    `status: ${lp.status}`,
    `generatedAt: ${new Date().toISOString()}`,
    '---',
    '',
    `# ${lp.title}`,
    '',
    lp.summary ? `${lp.summary}\n` : '',
    lp.goal ? `Meta: **${lp.goal.title}**\n` : '',
    '## Secuencia',
    '',
  ]

  for (const s of lp.steps) {
    lines.push(`### ${s.order}. ${s.title}`)
    lines.push(`- Fase: \`${s.phase}\``)
    if (s.objective) lines.push(`- Objetivo: ${s.objective}`)
    if (s.reason) lines.push(`- Por qué está aquí: ${s.reason}`)
    if (s.evidenceSource) lines.push(`- Evidencia: ${s.evidenceSource} (${s.evidenceKind ?? 'n/a'})`)
    if (s.bookmark?.vaultPath) lines.push(`- Nodo vault: [[${s.bookmark.vaultPath.replace(/\.md$/, '')}]]`)
    else if (s.bookmark?.sourceId) lines.push(`- sourceId: \`${s.bookmark.sourceId}\``)
    lines.push('')
  }

  lines.push('> Progreso individual (SRS, enrollment) vive en SQLite, no en este archivo.')
  lines.push('')

  const tmp = `${abs}.${process.pid}.tmp`
  fs.writeFileSync(tmp, lines.join('\n'), 'utf8')
  fs.renameSync(tmp, abs)
  return rel
}
