import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import fs from 'node:fs'
import path from 'node:path'

function source(relativePath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relativePath), 'utf8')
}

describe('external request budget wiring', () => {
  it('reserves X usage before the sole link-preview syndication call site', () => {
    const route = source('app/api/link-preview/route.ts')
    const helper = route.slice(
      route.indexOf('async function fetchXArticlePreview'),
      route.indexOf('export async function GET'),
    )
    assert.ok(helper.indexOf("await reserveUsage('x_api_requests'") >= 0)
    assert.ok(helper.indexOf("await reserveUsage('x_api_requests'") < helper.indexOf('await fetch('))
    assert.equal(route.match(/await fetchXArticlePreview\(tweetId\)/g)?.length, 1)
  })

  it('keeps the legacy standalone provider probe fail-closed', () => {
    const probe = source('scripts/probe-llm.mjs')
    assert.doesNotMatch(probe, /\bfetch\s*\(/)
    assert.match(probe, /process\.exit\(2\)/)
  })
})
