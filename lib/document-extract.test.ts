import { afterEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import JSZip from 'jszip'
import { extractXlsxText, writeVaultNote } from './document-extract'

const tempDirs: string[] = []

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
