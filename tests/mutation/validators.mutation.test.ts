/**
 * Refuerzo de mutación para lib/learning/validators.ts.
 * Objetivo: matar mutantes de operadores, early-return y asserts de borde.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  assertNoIssues,
  findCycles,
  isStaleGenerating,
  validateEdges,
  validatePathSteps,
  type ValidationIssue,
} from '../../lib/learning/validators'

describe('mutation: validators', () => {
  it('duplicate order emits one issue per collision and keeps detail title', () => {
    const issues = validatePathSteps(
      [
        { order: 1, title: 'Primero', bookmarkId: 'a' },
        { order: 1, title: 'Dup', bookmarkId: 'b' },
        { order: 2, title: 'Ok', bookmarkId: 'c' },
      ],
      new Set(['a', 'b', 'c']),
    )
    const dups = issues.filter((i) => i.code === 'duplicate_order')
    assert.equal(dups.length, 1)
    assert.equal(dups[0]?.detail, 'Dup')
    assert.match(dups[0]?.message ?? '', /1/)
  })

  it('empty title (whitespace) is empty_path without missing_ref when id known', () => {
    const issues = validatePathSteps(
      [{ order: 0, title: '   ', bookmarkId: 'ok' }],
      new Set(['ok']),
    )
    assert.ok(issues.some((i) => i.code === 'empty_path'))
    assert.equal(issues.some((i) => i.code === 'missing_ref'), false)
  })

  it('nullish bookmarkId is not treated as missing ref', () => {
    const issues = validatePathSteps(
      [
        { order: 1, title: 'Sin nodo', bookmarkId: null },
        { order: 2, title: 'Sin campo' },
      ],
      new Set(),
    )
    assert.equal(issues.length, 0)
  })

  it('findCycles skips self-edges and returns empty for DAG', () => {
    assert.deepEqual(
      findCycles([{ topicId: 'a', prerequisiteId: 'a' }]),
      [],
    )
    assert.deepEqual(
      findCycles([
        { topicId: 'a', prerequisiteId: 'b' },
        { topicId: 'b', prerequisiteId: 'c' },
      ]),
      [],
    )
  })

  it('findCycles reports closed walk including start node twice', () => {
    const cycles = findCycles([
      { topicId: 'x', prerequisiteId: 'y' },
      { topicId: 'y', prerequisiteId: 'x' },
    ])
    assert.ok(cycles.length >= 1)
    const c = cycles[0]!
    assert.ok(c.length >= 3)
    assert.equal(c[0], c[c.length - 1])
  })

  it('validateEdges reports cycle after self/missing checks', () => {
    const issues = validateEdges(
      [
        { topicId: 'a', prerequisiteId: 'b' },
        { topicId: 'b', prerequisiteId: 'a' },
      ],
      new Set(['a', 'b']),
    )
    assert.ok(issues.some((i) => i.code === 'cycle'))
    assert.equal(issues.some((i) => i.code === 'self_edge'), false)
  })

  it('isStaleGenerating boundary uses strict greater-than maxAgeMs', () => {
    const max = 1000
    const now = 1_700_000_000_000
    // exactamente maxAge → no stale (now - t > maxAge)
    assert.equal(isStaleGenerating(new Date(now - max), max, now), false)
    assert.equal(isStaleGenerating(new Date(now - max - 1), max, now), true)
    assert.equal(isStaleGenerating(undefined, max, now), false)
  })

  it('assertNoIssues throws aggregated message with codes', () => {
    const issues: ValidationIssue[] = [
      { code: 'cycle', message: 'Ciclo', detail: 'a → b' },
      { code: 'empty_path', message: 'Vacío' },
    ]
    assert.throws(
      () => assertNoIssues(issues),
      (err: unknown) => {
        assert.ok(err instanceof Error)
        assert.match(err.message, /cycle/)
        assert.match(err.message, /empty_path/)
        assert.match(err.message, /a → b/)
        // sin detail no debe inyectar basura
        assert.equal(err.message.includes('Stryker'), false)
        assert.match(err.message, /empty_path: Vacío/)
        assert.equal(err.message.includes('Vacío ('), false)
        return true
      },
    )
    assert.doesNotThrow(() => assertNoIssues([]))
  })

  it('messages and details are non-empty human strings', () => {
    const empty = validatePathSteps([], new Set())
    assert.ok((empty[0]?.message ?? '').length > 5)

    const missing = validatePathSteps(
      [{ order: 3, title: 'T', bookmarkId: 'x' }],
      new Set(),
    )
    const m = missing.find((i) => i.code === 'missing_ref')
    assert.ok(m)
    assert.match(m!.message, /3/)
    assert.equal(m!.detail, 'x')

    const noTitle = validatePathSteps([{ order: 9, title: '' }], new Set())
    assert.match(noTitle.find((i) => i.code === 'empty_path')?.message ?? '', /9/)

    const self = validateEdges(
      [{ topicId: 'z', prerequisiteId: 'z' }],
      new Set(['z']),
    )
    assert.ok((self.find((i) => i.code === 'self_edge')?.message ?? '').length > 5)

    const cyc = validateEdges(
      [
        { topicId: 'p', prerequisiteId: 'q' },
        { topicId: 'q', prerequisiteId: 'p' },
      ],
      new Set(['p', 'q']),
    )
    const ci = cyc.find((i) => i.code === 'cycle')
    assert.ok(ci)
    assert.ok((ci!.message ?? '').length > 5)
    assert.ok(ci!.detail?.includes('→'))
  })

  it('validateEdges empty list returns empty issues (not pre-seeded array)', () => {
    assert.deepEqual(validateEdges([], new Set(['a'])), [])
  })

  it('missing_ref requires either endpoint unknown (OR both sides)', () => {
    const onlyTopic = validateEdges(
      [{ topicId: 'ghost', prerequisiteId: 'a' }],
      new Set(['a']),
    )
    assert.ok(onlyTopic.some((i) => i.code === 'missing_ref'))
    const mr = onlyTopic.find((i) => i.code === 'missing_ref')!
    assert.match(mr.detail ?? '', /ghost→a/)
    assert.ok((mr.message ?? '').length > 5, 'missing_ref message must be human-readable')

    const onlyPrereq = validateEdges(
      [{ topicId: 'a', prerequisiteId: 'ghost' }],
      new Set(['a']),
    )
    assert.ok(onlyPrereq.some((i) => i.code === 'missing_ref'))

    const bothKnown = validateEdges(
      [{ topicId: 'a', prerequisiteId: 'b' }],
      new Set(['a', 'b']),
    )
    assert.equal(bothKnown.some((i) => i.code === 'missing_ref'), false)
  })

  it('default maxAgeMs is 15 minutes (900000ms)', () => {
    const now = Date.now()
    // 14 min → not stale with default
    assert.equal(isStaleGenerating(new Date(now - 14 * 60 * 1000)), false)
    // 16 min → stale with default
    assert.equal(isStaleGenerating(new Date(now - 16 * 60 * 1000)), true)
  })

  it('optional title: undefined is empty_path without throw', () => {
    const issues = validatePathSteps(
      [{ order: 1, title: undefined as unknown as string }],
      new Set(),
    )
    assert.ok(issues.some((i) => i.code === 'empty_path'))
  })

  it('cycle detail is the closed walk from first repeat, not full path dump', () => {
    const cycles = findCycles([
      { topicId: 'a', prerequisiteId: 'b' },
      { topicId: 'b', prerequisiteId: 'c' },
      { topicId: 'c', prerequisiteId: 'b' },
    ])
    assert.ok(cycles.length >= 1)
    // closed walk on b↔c should be length 3 (b,c,b) not entire DFS path
    const closed = cycles.find((c) => c[0] === c[c.length - 1] && c.includes('b') && c.includes('c'))
    assert.ok(closed)
    assert.ok((closed?.length ?? 0) <= 4)
  })

  it('assertNoIssues joins multiple issues with semicolon separator', () => {
    assert.throws(
      () =>
        assertNoIssues([
          { code: 'cycle', message: 'A' },
          { code: 'self_edge', message: 'B' },
        ]),
      (err: unknown) => {
        assert.ok(err instanceof Error)
        assert.ok(err.message.includes('; '))
        assert.match(err.message, /cycle: A; self_edge: B/)
        return true
      },
    )
  })
})
