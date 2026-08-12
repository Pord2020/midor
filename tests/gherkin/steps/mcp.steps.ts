import { Given, When, Then } from '@cucumber/cucumber'
import assert from 'node:assert/strict'
import fs from 'fs'
import path from 'path'
import type { MidorWorld } from '../support/world'
import { gherkinPaths } from '../support/env-bootstrap'

Given('un vault temporal con nota legible y un secreto fuera del vault', function (this: MidorWorld) {
  const wiki = path.join(gherkinPaths.vault, 'wiki')
  fs.mkdirSync(wiki, { recursive: true })
  fs.writeFileSync(path.join(wiki, 'nota-mcp.md'), '# Nota MCP\ncontenido sintético seguro\n')
  // Secreto fuera del vault (hermano)
  const outside = path.join(gherkinPaths.tmpRoot, 'secret-outside.txt')
  fs.writeFileSync(outside, 'NO_LEER_ESTO')
  this.lastResult = { outside }
})

When('leo por MCP la nota relativa wiki\\/nota-mcp.md', async function (this: MidorWorld) {
  const { safeVaultRead } = await import('../../../lib/mcp/safe-path')
  const r = safeVaultRead(gherkinPaths.vault, 'wiki/nota-mcp.md')
  this.mcpResult = r.ok
    ? { ok: true, content: r.content }
    : { ok: false, error: r.error }
})

Then('la lectura MCP es exitosa y contiene el contenido sintético', function (this: MidorWorld) {
  assert.equal(this.mcpResult?.ok, true)
  assert.match(this.mcpResult?.content ?? '', /sintético seguro/)
})

When('intento traversal MCP con {string}', async function (this: MidorWorld, rel: string) {
  const { safeVaultRead } = await import('../../../lib/mcp/safe-path')
  const r = safeVaultRead(gherkinPaths.vault, rel)
  this.mcpResult = r.ok
    ? { ok: true, content: r.content }
    : { ok: false, error: r.error }
})

Then('la lectura MCP es denegada', function (this: MidorWorld) {
  assert.equal(this.mcpResult?.ok, false)
  assert.ok(this.mcpResult?.error)
})

When('intento escape por symlink fuera del vault', async function (this: MidorWorld) {
  const { safeVaultRead } = await import('../../../lib/mcp/safe-path')
  const outside = path.join(gherkinPaths.tmpRoot, 'secret-outside.txt')
  const linkPath = path.join(gherkinPaths.vault, 'wiki', 'escape-link.md')
  try {
    if (fs.existsSync(linkPath)) fs.unlinkSync(linkPath)
    fs.symlinkSync(outside, linkPath)
  } catch (e) {
    // Algunos FS/CI no permiten symlinks — marcar como skip soft
    this.lastError = e instanceof Error ? e : new Error(String(e))
    this.mcpResult = { ok: false, error: 'symlink_unsupported' }
    return
  }
  const r = safeVaultRead(gherkinPaths.vault, 'wiki/escape-link.md')
  this.mcpResult = r.ok
    ? { ok: true, content: r.content }
    : { ok: false, error: r.error }
})

Then('el symlink escape se deniega o se documenta gap P0 de realpath', function (this: MidorWorld) {
  if (this.mcpResult?.error === 'symlink_unsupported') {
    // Entorno sin symlink: no falla el escenario
    return
  }
  if (this.mcpResult?.ok) {
    assert.fail(
      'P0 MCP: safeVaultRead resolvió symlink fuera del vault (falta realpath); content filtrado: ' +
        (this.mcpResult.content?.slice(0, 40) ?? ''),
    )
  }
  assert.equal(this.mcpResult?.ok, false)
})

When('intento leer un archivo que excede el límite de tamaño MCP', async function (this: MidorWorld) {
  const { safeVaultRead } = await import('../../../lib/mcp/safe-path')
  const big = path.join(gherkinPaths.vault, 'wiki', 'big.md')
  // Límite en server: 2_000_000 bytes
  const fd = fs.openSync(big, 'w')
  const chunk = Buffer.alloc(1024 * 1024, 97) // 1MB of 'a'
  for (let i = 0; i < 3; i++) fs.writeSync(fd, chunk)
  fs.closeSync(fd)
  const r = safeVaultRead(gherkinPaths.vault, 'wiki/big.md')
  this.mcpResult = r.ok
    ? { ok: true, content: r.content }
    : { ok: false, error: r.error }
})

Then('MCP rechaza por tamaño excesivo', function (this: MidorWorld) {
  assert.equal(this.mcpResult?.ok, false)
  assert.match(this.mcpResult?.error ?? '', /grande|tamaño|too large|demasiado/i)
})

When('consulto límites de lectura del servidor MCP', async function (this: MidorWorld) {
  // safeVaultRead expone política de recorte MAX_BODY vía slice; verificamos lectura OK acotada
  const { safeVaultRead } = await import('../../../lib/mcp/safe-path')
  const p = path.join(gherkinPaths.vault, 'wiki', 'medium.md')
  // ~100KB — bajo límite de archivo, contenido recortable a MAX_BODY (24k)
  fs.writeFileSync(p, 'x'.repeat(100_000))
  const r = safeVaultRead(gherkinPaths.vault, 'wiki/medium.md')
  this.mcpResult = r.ok
    ? { ok: true, content: r.content }
    : { ok: false, error: r.error }
  this.lastResult = r
})

Then('el contenido devuelto no supera el tope de cuerpo MCP', function (this: MidorWorld) {
  assert.equal(this.mcpResult?.ok, true)
  assert.ok((this.mcpResult?.content?.length ?? 0) <= 24_000)
})
