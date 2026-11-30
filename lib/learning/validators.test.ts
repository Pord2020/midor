import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  assertSafeFamilyKey,
  findCycles,
  validateEdges,
  validatePathSteps,
  isStaleGenerating,
} from './validators'

describe('learning validators', () => {
  it('rejects empty paths', () => {
    const issues = validatePathSteps([], new Set())
    assert.equal(issues.some((i) => i.code === 'empty_path'), true)
  })

  it('rejects missing bookmark refs', () => {
    const issues = validatePathSteps(
      [{ order: 1, title: 'A', bookmarkId: 'missing' }],
      new Set(['exists']),
    )
    assert.equal(issues.some((i) => i.code === 'missing_ref'), true)
  })

  it('detects cycles', () => {
    const cycles = findCycles([
      { topicId: 'a', prerequisiteId: 'b' },
      { topicId: 'b', prerequisiteId: 'c' },
      { topicId: 'c', prerequisiteId: 'a' },
    ])
    assert.ok(cycles.length >= 1)
  })

  it('flags self edges and missing ids', () => {
    const issues = validateEdges(
      [
        { topicId: 'a', prerequisiteId: 'a' },
        { topicId: 'a', prerequisiteId: 'ghost' },
      ],
      new Set(['a']),
    )
    assert.ok(issues.some((i) => i.code === 'self_edge'))
    assert.ok(issues.some((i) => i.code === 'missing_ref'))
  })

  it('detects stale generating', () => {
    assert.equal(isStaleGenerating(new Date(Date.now() - 20 * 60 * 1000)), true)
    assert.equal(isStaleGenerating(new Date()), false)
    assert.equal(isStaleGenerating(null), false)
  })

  it('accepts valid ordered steps', () => {
    const issues = validatePathSteps(
      [
        { order: 1, title: 'Fundamentos', bookmarkId: 'n1' },
        { order: 2, title: 'Aplicación', bookmarkId: 'n2' },
        { order: 3, title: 'Profundización', bookmarkId: 'n3' },
      ],
      new Set(['n1', 'n2', 'n3']),
    )
    assert.equal(issues.length, 0)
  })

  it('accepts stable and legacy family keys but rejects path fragments', () => {
    for (const valid of ['path_0123456789abcdef', 'legacy-family_2026', 'f']) {
      assert.doesNotThrow(() => assertSafeFamilyKey(valid))
    }
    for (const invalid of [
      '../escape',
      '..\\escape',
      '/absolute',
      'family/key',
      'familia-ñ',
      '',
      'a'.repeat(97),
    ]) {
      assert.throws(() => assertSafeFamilyKey(invalid), /familyKey inválido/)
    }
  })
})
