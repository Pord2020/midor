import { afterEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import JSZip from 'jszip'
import {
  assertOoxmlArchiveLimits,
  detectKind,
  extractTextFromBuffer,
  extractXlsxText,
  OOXML_LIMITS,
  writeVaultNote,
} from './document-extract'

const tempDirs: string[] = []

function minimalTextPdf(text: string): Buffer {
  const escaped = text.replace(/([\\()])/g, '\\$1')
  const stream = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf))
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  const xrefOffset = Buffer.byteLength(pdf)
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets.slice(1)) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe('writeVaultNote', () => {
  it('does not overwrite a same-day capture and keeps frontmatter single-line safe', () => {
    const vault = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-document-test-'))
    tempDirs.push(vault)
    const options = {
      vaultPath: vault,
      relDir: 'raw/documents',
      title: 'Título\nmalicioso',
      text: 'Contenido de prueba',
      sourceFile: 'archivo\ncon salto.pdf',
      kind: 'pdf',
      converter: 'test',
    }

    const first = writeVaultNote(options)
    const second = writeVaultNote(options)

    assert.notEqual(first, second)
    assert.equal(fs.existsSync(first), true)
    assert.equal(fs.existsSync(second), true)
    const markdown = fs.readFileSync(first, 'utf8')
    assert.match(markdown, /^title: "Título malicioso"$/m)
    assert.match(markdown, /^sourceFile: "archivo con salto\.pdf"$/m)
  })
})

describe('extractTextFromBuffer', () => {
  it('supports the complete documented format list', () => {
    assert.equal(detectKind('nota.txt'), 'txt')
    assert.equal(detectKind('nota.md'), 'md')
    assert.equal(detectKind('nota.pdf'), 'pdf')
    assert.equal(detectKind('nota.docx'), 'docx')
    assert.equal(detectKind('nota.pptx'), 'pptx')
    assert.equal(detectKind('nota.xlsx'), 'xlsx')
    assert.equal(detectKind('nota.exe'), 'unknown')
  })

  it('extracts txt and markdown as bounded UTF-8 source text', async () => {
    const txt = await extractTextFromBuffer(Buffer.from('Fuente de texto'), 'fuente.txt')
    const md = await extractTextFromBuffer(Buffer.from('# Fuente\n\nContenido'), 'fuente.md')
    assert.deepEqual({ kind: txt.kind, text: txt.text, asMarkdown: txt.asMarkdown }, {
      kind: 'txt', text: 'Fuente de texto', asMarkdown: false,
    })
    assert.equal(md.kind, 'md')
    assert.match(md.text, /Contenido/)
    assert.equal(md.asMarkdown, true)
  })

  it('extracts a minimal DOCX and PPTX before the shared AI provider boundary', async () => {
    const docx = new JSZip()
    docx.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
    docx.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
    docx.file('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Documento de aprendizaje</w:t></w:r></w:p></w:body></w:document>')
    const docResult = await extractTextFromBuffer(await docx.generateAsync({ type: 'nodebuffer' }), 'fuente.docx')
    assert.equal(docResult.kind, 'docx')
    assert.match(docResult.text, /Documento de aprendizaje/)

    const pptx = new JSZip()
    pptx.file('ppt/slides/slide1.xml', '<p:sld xmlns:p="p" xmlns:a="a"><p:cSld><a:t>Idea en diapositiva</a:t></p:cSld></p:sld>')
    const pptResult = await extractTextFromBuffer(await pptx.generateAsync({ type: 'nodebuffer' }), 'fuente.pptx')
    assert.equal(pptResult.kind, 'pptx')
    assert.match(pptResult.text, /Diapositiva 1[\s\S]*Idea en diapositiva/)
  })

  it('extracts selectable text from a valid PDF', async () => {
    const result = await extractTextFromBuffer(
      minimalTextPdf('Fuente PDF de aprendizaje'),
      'fuente.pdf',
    )
    assert.equal(result.kind, 'pdf')
    assert.match(result.text, /Fuente PDF de aprendizaje/)
  })

  it('extracts shared strings, inline strings and formulas from a bounded xlsx', async () => {
    const zip = new JSZip()
    zip.file(
      'xl/workbook.xml',
      '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Datos" r:id="rId1"/></sheets></workbook>',
    )
    zip.file(
      'xl/_rels/workbook.xml.rels',
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    )
    zip.file(
      'xl/sharedStrings.xml',
      '<sst><si><t>Nombre</t></si><si><t>Hola, mundo</t></si></sst>',
    )
    zip.file(
      'xl/worksheets/sheet1.xml',
      '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Valor</t></is></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><f>SUM(1,2)</f></c></row></sheetData></worksheet>',
    )

    const text = await extractXlsxText(
      await zip.generateAsync({ type: 'nodebuffer' }),
    )

    assert.match(text, /## Datos/)
    assert.match(text, /Nombre,Valor/)
    assert.match(text, /"Hola, mundo","=SUM\(1,2\)"/)
  })
})

describe('OOXML resource limits', () => {
  it('rejects an archive with too many parts before any extractor runs', () => {
    const files = Object.fromEntries(
      Array.from({ length: OOXML_LIMITS.entries + 1 }, (_, index) => [
        `word/part-${index}.xml`,
        { dir: false, _data: { compressedSize: 1, uncompressedSize: 1 } },
      ]),
    )
    assert.throws(
      () => assertOoxmlArchiveLimits({ files } as unknown as JSZip),
      /demasiadas partes/,
    )
  })

  it('rejects zip-bomb expansion and oversized expanded parts', () => {
    const explosive = {
      files: {
        'word/document.xml': {
          dir: false,
          _data: { compressedSize: 1, uncompressedSize: OOXML_LIMITS.expansionRatio + 1 },
        },
      },
    }
    assert.throws(
      () => assertOoxmlArchiveLimits(explosive as unknown as JSZip),
      /expansión insegura/,
    )

    const oversized = {
      files: {
        'word/document.xml': {
          dir: false,
          _data: { compressedSize: OOXML_LIMITS.entryUncompressedBytes, uncompressedSize: OOXML_LIMITS.entryUncompressedBytes + 1 },
        },
      },
    }
    assert.throws(
      () => assertOoxmlArchiveLimits(oversized as unknown as JSZip),
      /demasiado grande/,
    )
  })
})
