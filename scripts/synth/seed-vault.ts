#!/usr/bin/env npx tsx
/**
 * Create a synthetic Second Brain vault (≥30 sources, 5 domains) for tests.
 * Never touches the real vault.
 */
import fs from 'fs'
import path from 'path'

const DOMAINS = ['ia', 'sistemas', 'educacion', 'producto', 'historia'] as const

export function seedSyntheticVault(root: string, count = 32): string {
  fs.mkdirSync(path.join(root, 'wiki'), { recursive: true })
  fs.mkdirSync(path.join(root, 'raw'), { recursive: true })

  for (let i = 0; i < count; i++) {
    const domain = DOMAINS[i % DOMAINS.length]!
    const slug = `${domain}-nota-${String(i + 1).padStart(2, '0')}`
    const title = `${domain.toUpperCase()}: concepto ${i + 1}`
    const body = `---
title: "${title}"
area: ${domain}
type: ${i % 3 === 0 ? 'concepto' : 'fuente'}
---

# ${title}

Resumen sintético del dominio **${domain}** para pruebas de Midor.

## Idea principal

La idea ${i + 1} conecta con [[${domain}-nota-${String(((i + 2) % count) + 1).padStart(2, '0')}]] y fundamenta el aprendizaje activo.

## Detalle

- Hecho de prueba A-${i}
- Herramienta mencionada: Tool${i % 5}
- Fecha ficticia: 2026-07-${String((i % 28) + 1).padStart(2, '0')}

> Afirmación factual del fixture: el dominio ${domain} aparece en el vault sintético.
`
    fs.writeFileSync(path.join(root, 'wiki', `${slug}.md`), body)
  }

  // learning + semanario dirs
  fs.mkdirSync(path.join(root, 'wiki', 'learning', 'paths'), { recursive: true })
  fs.mkdirSync(path.join(root, 'wiki', 'semanario', '2026'), { recursive: true })
  return root
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('seed-vault.ts')) {
  const target = process.argv[2] || path.join(process.cwd(), '.tmp-synth-vault')
  seedSyntheticVault(target)
  console.log(JSON.stringify({ ok: true, vault: target }))
}
