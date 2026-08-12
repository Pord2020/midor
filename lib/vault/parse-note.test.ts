/**
 * Unit tests for vault note parsing (Sprint C).
 * Run: npx tsx --test lib/vault/parse-note.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseNote,
  extractWikilinks,
  extractLinkedResources,
  mapType,
  stripYaml,
} from './parse-note'

describe('stripYaml / js-yaml frontmatter', () => {
  it('parses YAML frontmatter with lists', () => {
    const raw = `---
title: "Context bloat"
type: concepto
area: "IA y Agentes"
tags:
  - ia
  - mcp
aliases: [bloat, contexto]
status: procesada
---

# Context bloat

> [!note] Definición
> Un problema de [[token|tokens]] en [[mcp]].

Cuerpo largo con suficiente texto para el resumen del párrafo cuando no hay callout válido de más de cuarenta caracteres... wait we have callout.
`
    const { fm, body } = stripYaml(raw)
    assert.equal(fm.title, 'Context bloat')
    assert.equal(fm.type, 'concepto')
    assert.equal(fm.area, 'IA y Agentes')
    assert.ok(Array.isArray(fm.tags))
    assert.ok(body.includes('Context bloat'))
  })
})

describe('parseNote', () => {
  it('extracts X author and source URL from frontmatter', () => {
    const raw = `---
title: "Hello agents"
type: fuente
source_type: x
source_url: "https://x.com/claudeai/status/1234567890123456789"
speaker: "@claudeai"
area: "IA y Agentes"
status: "procesada"
tags: [x, agents]
---

# Hello

## 🔗 Fuente

[Abrir en X](https://x.com/claudeai/status/1234567890123456789)

Texto de prueba con más de cuarenta caracteres para el resumen del párrafo si falla el callout.
`
    const note = parseNote(raw, 'raw/x/x-claudeai-1234567890123456789.md', 'x-claudeai-1234567890123456789')
    assert.equal(note.type, 'fuente')
    assert.equal(note.origin, 'x')
    assert.equal(note.authorHandle, 'claudeai')
    assert.equal(note.sourceUrl, 'https://x.com/claudeai/status/1234567890123456789')
    assert.equal(note.area, 'IA y Agentes')
  })

  it('maps wiki/conceptos path to concepto', () => {
    const raw = `---
title: Skills
type: concepto
area: "IA y Agentes"
---

# Skills

Definición en una frase del concepto skills para agentes de IA con suficiente longitud de texto aquí presente.
`
    const note = parseNote(raw, 'wiki/conceptos/agent-skills.md', 'agent-skills')
    assert.equal(note.type, 'concepto')
    assert.equal(mapType(undefined, 'wiki/conceptos/foo.md'), 'concepto')
  })

  it('extracts wikilinks', () => {
    const md = 'Ver [[mcp]] y [[context-bloat|bloat]] y [[token]].'
    const links = extractWikilinks(md)
    assert.ok(links.includes('mcp'))
    assert.ok(links.includes('context-bloat'))
    assert.ok(links.includes('token'))
  })

  it('reads youtube video_id', () => {
    const raw = `---
title: "Demo"
video_id: "abc123XYZ"
source_url: "https://www.youtube.com/watch?v=abc123XYZ"
speaker: "Jane Doe"
area: "IA y Agentes"
type: fuente
---

# Demo

El video en tres frases con contenido suficiente para generar un resumen de párrafo de más de cuarenta caracteres sin problema.
`
    const note = parseNote(raw, 'raw/youtube/ia-y-agentes/demo.md', 'demo')
    assert.equal(note.videoId, 'abc123XYZ')
    assert.equal(note.origin, 'youtube')
    assert.equal(note.authorName, 'Jane Doe')
    assert.ok(note.sourceUrl?.includes('abc123XYZ'))
  })

  it('extracts linked GitHub/page resources (not primary source)', () => {
    const raw = `---
title: "Open Design"
type: fuente
source_type: x
source_url: "https://x.com/tuturetom/status/2049145798768668746"
speaker: "@tuturetom"
---

# Open Design

[Abrir en X](https://x.com/tuturetom/status/2049145798768668746)

Proyecto en https://github.com/nexu-io/open-design y docs en [sitio oficial](https://opendesign.example/docs).
`
    const note = parseNote(raw, 'raw/x/open-design.md', 'open-design')
    assert.equal(note.sourceUrl, 'https://x.com/tuturetom/status/2049145798768668746')
    const gh = note.resources.find((r) => r.kind === 'github')
    assert.ok(gh)
    assert.equal(gh!.label, 'nexu-io/open-design')
    assert.ok(gh!.url.includes('github.com/nexu-io/open-design'))
    const web = note.resources.find((r) => r.url.includes('opendesign.example'))
    assert.ok(web)
    assert.equal(web!.label, 'sitio oficial')
    // primary X source appears first as isPrimary
    assert.equal(note.resources[0]?.isPrimary, true)
    assert.ok(note.resources[0]?.url.includes('tuturetom/status'))
    assert.ok(note.resources.some((r) => r.kind === 'github'))
  })
})

describe('extractLinkedResources', () => {
  it('skips t.co by default and excludes primary from extras', () => {
    const body = 'see https://t.co/abc and https://github.com/foo/bar'
    const list = extractLinkedResources(body, 'https://github.com/foo/bar')
    assert.equal(list.length, 0)
  })

  it('includes primary when requested', () => {
    const body = 'see https://github.com/foo/bar'
    const list = extractLinkedResources(body, 'https://x.com/a/status/1', {
      includePrimary: true,
      origin: 'x',
      title: 'Hello',
    })
    assert.equal(list[0]?.isPrimary, true)
    assert.equal(list[0]?.kind, 'x')
    assert.ok(list.some((r) => r.kind === 'github'))
  })
})
