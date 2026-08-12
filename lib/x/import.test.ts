import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  MANUAL_IMPORT_MAX_BYTES,
  MANUAL_IMPORT_MAX_ITEMS,
  parseManualImportPayload,
} from './import'

describe('X manual import payload limits', () => {
  it('rejects empty payload', () => {
    assert.throws(() => parseManualImportPayload(''), /vacío/i)
    assert.throws(() => parseManualImportPayload('   '), /vacío/i)
  })

  it('rejects corrupt JSON', () => {
    assert.throws(() => parseManualImportPayload('{not json'), /corrupto|inválido/i)
  })

  it('rejects empty data array', () => {
    assert.throws(() => parseManualImportPayload(JSON.stringify({ data: [] })), /vacío|sin tweets/i)
  })

  it('rejects oversized item count', () => {
    const tweets = Array.from({ length: MANUAL_IMPORT_MAX_ITEMS + 1 }, (_, i) => ({
      id: String(i),
      text: 'x',
    }))
    assert.throws(
      () => parseManualImportPayload(JSON.stringify({ data: tweets })),
      /Demasiados items/i,
    )
  })

  it('rejects huge byte payloads', () => {
    const big = 'x'.repeat(MANUAL_IMPORT_MAX_BYTES + 10)
    assert.throws(() => parseManualImportPayload(big), /grande|bytes/i)
  })

  it('accepts valid fixture-like payload', () => {
    const raw = JSON.stringify({
      data: [{ id: '1', text: 'hola', author_id: 'u1' }],
      includes: { users: [{ id: 'u1', username: 'alice' }], media: [] },
    })
    const { tweets, users } = parseManualImportPayload(raw)
    assert.equal(tweets.length, 1)
    assert.equal(users.get('u1')?.username, 'alice')
  })
})
