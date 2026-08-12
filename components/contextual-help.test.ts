import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { helpForPath } from './contextual-help'

describe('contextual help coverage', () => {
  it('covers every user-facing section', () => {
    const paths = [
      '/', '/ask', '/learn', '/feed', '/paths', '/paths/universe', '/import',
      '/graph', '/bookmarks', '/collections', '/digest', '/trending', '/settings',
      '/ai-search', '/categories', '/categorize', '/duplicates', '/mindmap', '/queue',
      '/novedades',
    ]
    for (const path of paths) assert.ok(helpForPath(path), `missing help for ${path}`)
  })
})
