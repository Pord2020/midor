/**
 * Extract text / Markdown from uploaded study documents for vault capture.
 * Formats: txt, md, pdf, docx, pptx, xlsx (best-effort).
 *
 * PDF/Office preference order:
 *  1. Microsoft MarkItDown → clean Markdown (token-friendly for later LLM)
 *  2. Built-in extractors (pdf-parse v2, mammoth, bounded OOXML, pptx zip)
 */

import fs from 'fs'
import path from 'path'
import JSZip from 'jszip'
import { convertBufferWithMarkitdown } from '@/lib/markitdown'
import { redactDiagnostic } from '@/lib/redact-diagnostic'

export type DocKind = 'txt' | 'md' | 'pdf' | 'docx' | 'pptx' | 'xlsx' | 'unknown'

export type ExtractMeta = {
  kind: DocKind
  text: string
  title: string
  /** How text was produced (for vault frontmatter / debugging) */
  converter: string
  /** True when output is already Markdown-ish */
  asMarkdown: boolean
}

export const OOXML_LIMITS = {
  entries: 2_000,
  totalUncompressedBytes: 100 * 1024 * 1024,
  entryUncompressedBytes: 25 * 1024 * 1024,
  expansionRatio: 200,
  sheets: 100,
  rows: 100_000,
  cells: 1_000_000,
  sharedStrings: 200_000,
  slides: 500,
  extractedChars: 5_000_000,
} as const

type ZipDataShape = { compressedSize?: number; uncompressedSize?: number }

export function assertOoxmlArchiveLimits(zip: JSZip): void {
  const files = Object.values(zip.files).filter((file) => !file.dir)
  if (files.length > OOXML_LIMITS.entries) throw new Error('OOXML contiene demasiadas partes')
  let total = 0
  for (const file of files) {
    const data = (file as unknown as { _data?: ZipDataShape })._data
    const compressed = data?.compressedSize ?? 0
    const uncompressed = data?.uncompressedSize ?? 0
    if (uncompressed > OOXML_LIMITS.entryUncompressedBytes) throw new Error('Parte OOXML demasiado grande')
    if (compressed > 0 && uncompressed / compressed > OOXML_LIMITS.expansionRatio) {
      throw new Error('OOXML tiene una razón de expansión insegura')
    }
    total += uncompressed
    if (total > OOXML_LIMITS.totalUncompressedBytes) throw new Error('OOXML expandido supera el límite')
  }
}

export function detectKind(filename: string, mime?: string): DocKind {
  const ext = path.extname(filename).toLowerCase().replace('.', '')
  if (ext === 'txt' || mime === 'text/plain') return 'txt'
  if (ext === 'md' || ext === 'markdown') return 'md'
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf'
  if (
    ext === 'docx' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  )
    return 'docx'
  if (
    ext === 'pptx' ||
    mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  )
    return 'pptx'
  if (
    ext === 'xlsx' ||
    mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  )
    return 'xlsx'
  return 'unknown'
}

/**
 * Node-safe PDF text extraction.
 * Avoid pdf-parse v2 in desktop/server — it needs DOMMatrix (browser-only) and
 * fails with: ReferenceError: DOMMatrix is not defined
 */
async function extractPdfText(buf: Buffer): Promise<{ text: string; converter: string }> {
  // 1) unpdf — designed for Node / serverless, no DOMMatrix
  try {
    const { extractText } = await import('unpdf')
    const data = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
    const result = await extractText(data, { mergePages: true })
    const text = Array.isArray(result.text)
      ? result.text.join('\n\n')
      : String(result.text ?? '')
    if (text.trim()) {
      return { text: text.trim(), converter: 'unpdf' }
    }
  } catch (e) {
    console.warn(`[document-extract] unpdf failed ${redactDiagnostic(e)}`)
  }

  // 2) pdf-parse v2 only if we can polyfill DOMMatrix (rarely needed)
  try {
    const g = globalThis as unknown as {
      DOMMatrix?: unknown
      ImageData?: unknown
      Path2D?: unknown
    }
    if (typeof g.DOMMatrix === 'undefined') {
      g.DOMMatrix = class DOMMatrix {
        a = 1
        b = 0
        c = 0
        d = 1
        e = 0
        f = 0
        constructor() {}
        multiplySelf() {
          return this
        }
        translateSelf() {
          return this
        }
        scaleSelf() {
          return this
        }
        inverse() {
          return this
        }
      }
    }
    if (typeof g.ImageData === 'undefined') {
      g.ImageData = class ImageData {
        data: Uint8ClampedArray
        width: number
        height: number
        constructor(
          dataOrW: Uint8ClampedArray | number,
          wOrH?: number,
          h?: number,
        ) {
          if (typeof dataOrW === 'number') {
            this.width = dataOrW
            this.height = wOrH ?? 0
            this.data = new Uint8ClampedArray(this.width * this.height * 4)
          } else {
            this.data = dataOrW
            this.width = wOrH ?? 0
            this.height = h ?? 0
          }
        }
      }
    }
    if (typeof g.Path2D === 'undefined') {
      g.Path2D = class Path2D {}
    }

    const mod = await import('pdf-parse')
    const PDFParse = (
      mod as {
        PDFParse?: new (o: { data: Buffer | Uint8Array }) => {
          getText: () => Promise<{ text?: string }>
        }
      }
    ).PDFParse
    if (PDFParse) {
      const parser = new PDFParse({ data: buf })
      const result = await parser.getText()
      const text = (result?.text || '').trim()
      if (text) return { text, converter: 'pdf-parse' }
    }
  } catch (e) {
    console.warn(`[document-extract] pdf-parse failed ${redactDiagnostic(e)}`)
  }

  throw new Error(
    'No se pudo leer el PDF (¿escaneado sin texto, o archivo dañado?). Probá un PDF con texto seleccionable.',
  )
}

function decodeXml(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const codePoint = Number.parseInt(hex, 16)
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : ''
    })
    .replace(/&#(\d+);/g, (_, decimal: string) => {
      const codePoint = Number.parseInt(decimal, 10)
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : ''
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function xmlAttribute(attributes: string, name: string): string | undefined {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = attributes.match(
    new RegExp(`(?:^|\\s)${escapedName}\\s*=\\s*(["'])(.*?)\\1`, 'i'),
  )
  return match ? decodeXml(match[2] ?? '') : undefined
}

function xmlText(fragment: string): string {
  return [...fragment.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)]
    .map((match) => decodeXml(match[1] ?? ''))
    .join('')
}

function normalizeXlsxPart(target: string): string {
  const raw = target.replace(/^\/+/, '')
  const normalized = path.posix.normalize(
    raw.startsWith('xl/') ? raw : path.posix.join('xl', raw),
  )
  if (!normalized.startsWith('xl/') || normalized.includes('..')) {
    throw new Error(`Ruta OOXML inválida: ${target}`)
  }
  return normalized
}

async function readZipText(zip: JSZip, name: string): Promise<string> {
  const file = zip.file(name)
  if (!file) throw new Error(`Parte OOXML ausente: ${name}`)
  return file.async('string')
}

function columnIndex(cellReference: string | undefined): number {
  const letters = cellReference?.match(/^([A-Z]+)/i)?.[1]?.toUpperCase()
  if (!letters) return 0
  let index = 0
  for (const letter of letters) index = index * 26 + letter.charCodeAt(0) - 64
  return Math.max(0, index - 1)
}

function csvCell(value: string): string {
  const text = value
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/**
 * Read only the bounded OOXML parts needed for ordinary .xlsx capture.
 * This deliberately avoids a broad spreadsheet runtime: the ZIP is parsed
 * in-memory, external relationships are ignored, and only xl/* is read.
 */
export async function extractXlsxText(buf: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buf)
  assertOoxmlArchiveLimits(zip)
  const workbook = await readZipText(zip, 'xl/workbook.xml')
  const relationships = await readZipText(zip, 'xl/_rels/workbook.xml.rels')

  const sharedStrings: string[] = []
  const sharedStringsFile = zip.file('xl/sharedStrings.xml')
  if (sharedStringsFile) {
    const sharedXml = await sharedStringsFile.async('string')
    for (const item of sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/gi)) {
      if (sharedStrings.length >= OOXML_LIMITS.sharedStrings) throw new Error('XLSX contiene demasiados textos compartidos')
      sharedStrings.push(xmlText(item[1] ?? ''))
    }
  }

  const relationshipTargets = new Map<string, string>()
  for (const match of relationships.matchAll(/<Relationship\b([^>]*)\/?>(?:<\/Relationship>)?/gi)) {
    const id = xmlAttribute(match[1] ?? '', 'Id')
    const target = xmlAttribute(match[1] ?? '', 'Target')
    if (id && target) relationshipTargets.set(id, normalizeXlsxPart(target))
  }

  const sheets: Array<{ name: string; file: string }> = []
  for (const match of workbook.matchAll(/<sheet\b([^>]*)\/?>(?:<\/sheet>)?/gi)) {
    const attributes = match[1] ?? ''
    const name = xmlAttribute(attributes, 'name') || `Hoja ${sheets.length + 1}`
    const relationId = xmlAttribute(attributes, 'r:id')
    const file = relationId ? relationshipTargets.get(relationId) : undefined
    if (file) sheets.push({ name, file })
  }

  if (!sheets.length) throw new Error('El libro XLSX no contiene hojas legibles')
  if (sheets.length > OOXML_LIMITS.sheets) throw new Error('XLSX contiene demasiadas hojas')

  const parts: string[] = []
  let totalRows = 0
  let totalCells = 0
  for (const sheet of sheets) {
    const sheetXml = await readZipText(zip, sheet.file)
    const rows: string[] = []
    for (const rowMatch of sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gi)) {
      totalRows += 1
      if (totalRows > OOXML_LIMITS.rows) throw new Error('XLSX contiene demasiadas filas')
      const rowBody = rowMatch[1] ?? ''
      const cells: string[] = []
      let cellNumber = 0
      for (const cellMatch of rowBody.matchAll(
        /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gi,
      )) {
        totalCells += 1
        if (totalCells > OOXML_LIMITS.cells) throw new Error('XLSX contiene demasiadas celdas')
        const attributes = cellMatch[1] ?? ''
        const body = cellMatch[2] ?? ''
        const reference = xmlAttribute(attributes, 'r')
        const type = xmlAttribute(attributes, 't')
        const position = reference ? columnIndex(reference) : cellNumber
        cellNumber = position + 1
        while (cells.length < position) cells.push('')

        const rawValue = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i)?.[1]
        const value = rawValue === undefined ? '' : decodeXml(rawValue.trim())
        let text = value
        if (type === 's') {
          const sharedIndex = Number.parseInt(value, 10)
          text = sharedStrings[sharedIndex] ?? value
        } else if (type === 'inlineStr') {
          text = xmlText(body)
        } else if (type === 'b') {
          text = value === '1' ? 'TRUE' : 'FALSE'
        } else if (rawValue === undefined) {
          const formula = body.match(/<f\b[^>]*>([\s\S]*?)<\/f>/i)?.[1]
          if (formula) text = `=${decodeXml(formula)}`
        }
        cells[position] = text
      }
      if (cells.some((cell) => cell.trim())) rows.push(cells.map(csvCell).join(','))
    }
    if (rows.length) parts.push(`## ${sheet.name}\n${rows.join('\n')}`)
    if (parts.reduce((sum, part) => sum + part.length, 0) > OOXML_LIMITS.extractedChars) {
      throw new Error('El texto extraído supera el límite')
    }
  }
  return parts.join('\n')
}

export async function extractTextFromBuffer(
  buf: Buffer,
  filename: string,
  mime?: string,
): Promise<ExtractMeta> {
  const kind = detectKind(filename, mime)
  const title = path.basename(filename, path.extname(filename))

  if (kind === 'txt' || kind === 'md') {
    return {
      kind,
      text: buf.toString('utf8'),
      title,
      converter: 'raw-utf8',
      asMarkdown: kind === 'md',
    }
  }

  if (kind === 'docx' || kind === 'pptx' || kind === 'xlsx') {
    const archive = await JSZip.loadAsync(buf)
    assertOoxmlArchiveLimits(archive)
  }

  // Binary office / PDF → try MarkItDown first (structured MD, fewer tokens later)
  if (kind === 'pdf' || kind === 'docx' || kind === 'pptx' || kind === 'xlsx') {
    try {
      const md = convertBufferWithMarkitdown(buf, filename)
      if (md?.markdown?.trim()) {
        return {
          kind,
          text: md.markdown.trim(),
          title,
          converter: md.converter,
          asMarkdown: true,
        }
      }
    } catch (e) {
      console.warn(`[document-extract] markitdown failed ${redactDiagnostic(e)}`)
    }
  }

  if (kind === 'docx') {
    try {
      const mammoth = await import('mammoth')
      const r = await mammoth.extractRawText({ buffer: buf })
      return {
        kind,
        text: r.value || '',
        title,
        converter: 'mammoth',
        asMarkdown: false,
      }
    } catch (e) {
      throw new Error(`docx: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  if (kind === 'pdf') {
    try {
      const { text, converter } = await extractPdfText(buf)
      return {
        kind,
        text,
        title,
        converter,
        asMarkdown: false,
      }
    } catch (e) {
      throw new Error(`pdf: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  if (kind === 'xlsx') {
    try {
      const text = await extractXlsxText(buf)
      return {
        kind,
        text,
        title,
        converter: 'xlsx-xml',
        asMarkdown: true,
      }
    } catch (e) {
      throw new Error(`xlsx: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  if (kind === 'pptx') {
    try {
      const zip = await JSZip.loadAsync(buf)
      assertOoxmlArchiveLimits(zip)
      const slides: string[] = []
      const names = Object.keys(zip.files)
        .filter((n) => /^ppt\/slides\/slide\d+\.xml$/i.test(n))
        .sort((a, b) => {
          const na = parseInt(a.match(/slide(\d+)/i)?.[1] ?? '0', 10)
          const nb = parseInt(b.match(/slide(\d+)/i)?.[1] ?? '0', 10)
          return na - nb
        })
      if (names.length > OOXML_LIMITS.slides) throw new Error('PPTX contiene demasiadas diapositivas')
      for (const n of names) {
        const xml = await zip.files[n]!.async('string')
        const texts = [...xml.matchAll(/<a:t[^>]*>([^<]*)<\/a:t>/g)].map((m) => m[1] ?? '')
        const body = texts.join(' ').replace(/\s+/g, ' ').trim()
        if (body) slides.push(body)
        if (slides.reduce((sum, slide) => sum + slide.length, 0) > OOXML_LIMITS.extractedChars) {
          throw new Error('El texto extraído supera el límite')
        }
      }
      return {
        kind,
        text: slides.map((s, i) => `### Diapositiva ${i + 1}\n${s}`).join('\n\n'),
        title,
        converter: 'pptx-xml',
        asMarkdown: true,
      }
    } catch (e) {
      throw new Error(`pptx: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  throw new Error(
    `Formato no soportado: ${filename}. Usa pdf, docx, pptx, xlsx, txt o md.`,
  )
}

export function writeVaultNote(opts: {
  vaultPath: string
  relDir: string
  title: string
  text: string
  sourceFile: string
  kind: string
  converter?: string
}): string {
  const dir = path.join(opts.vaultPath, opts.relDir)
  fs.mkdirSync(dir, { recursive: true })
  const slug =
    opts.title
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 80) || 'documento'
  const stamp = new Date().toISOString().slice(0, 10)
  const safeTitle = opts.title.replace(/[\r\n]+/g, ' ').trim() || 'Documento'
  const safeSourceFile = opts.sourceFile.replace(/[\r\n]+/g, ' ').trim() || 'archivo'
  let file = path.join(dir, `${stamp}-${slug}.md`)
  let collision = 2
  while (fs.existsSync(file)) {
    file = path.join(dir, `${stamp}-${slug}-${collision}.md`)
    collision += 1
  }
  const fm = `---
title: ${JSON.stringify(safeTitle)}
source: capture
sourceFile: ${JSON.stringify(safeSourceFile)}
kind: ${opts.kind}
converter: ${JSON.stringify(opts.converter || 'unknown')}
importedAt: ${new Date().toISOString()}
tags: [captura, documento]
---

# ${safeTitle}

> Capturado desde **${safeSourceFile}** (${opts.kind}${opts.converter ? ` · ${opts.converter}` : ''})

${opts.text.trim()}
`
  fs.writeFileSync(file, fm, 'utf8')
  return file
}
