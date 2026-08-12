/**
 * X import pure helpers: normalize, dedupe, multi-import idempotency.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { fc, fcParams, fcParamsLight } from './fc-config'
import {
  normalizeTweet,
  dedupeBySourceId,
  mergeImportBatches,
  type XBookmarkTweet,
  type XUser,
  type XMedia,
  type NormalizedBookmark,
} from '../../lib/x/bookmarks-api'

const tweetIdArb = fc.stringMatching(/^[0-9]{5,18}$/)
const handleArb = fc.stringMatching(/^[a-zA-Z][a-zA-Z0-9_]{2,12}$/)

function tweetArb() {
  return fc.record({
    id: tweetIdArb,
    text: fc.string({ minLength: 0, maxLength: 280 }),
    author_id: fc.option(fc.stringMatching(/^u[0-9]{3,8}$/), { nil: undefined }),
    created_at: fc.option(
      fc
        .integer({ min: Date.UTC(2018, 0, 1), max: Date.UTC(2026, 7, 1) })
        .map((ms) => new Date(ms).toISOString()),
      { nil: undefined },
    ),
    conversation_id: fc.option(tweetIdArb, { nil: undefined }),
    attachments: fc.option(
      fc.record({
        media_keys: fc.array(fc.stringMatching(/^m[0-9]{2,6}$/), { maxLength: 4 }),
      }),
      { nil: undefined },
    ),
    note_tweet: fc.option(
      fc.record({ text: fc.string({ minLength: 1, maxLength: 500 }) }),
      { nil: undefined },
    ),
  })
}

describe('property: X import', () => {
  it('normalizeTweet is deterministic for same inputs', () => {
    fc.assert(
      fc.property(tweetArb(), handleArb, (tweet, handle) => {
        const t = tweet as XBookmarkTweet
        const users = new Map<string, XUser>()
        if (t.author_id) {
          users.set(t.author_id, {
            id: t.author_id,
            username: handle,
            name: `User ${handle}`,
          })
        }
        const media = new Map<string, XMedia>()
        const a = normalizeTweet(t, users, media)
        const b = normalizeTweet(t, users, media)
        assert.equal(a.sourceId, b.sourceId)
        assert.equal(a.text, b.text)
        assert.equal(a.url, b.url)
        assert.equal(a.authorHandle, b.authorHandle)
        assert.equal(a.sourceId, t.id)
        return true
      }),
      fcParams(),
    )
  })

  it('reordering/repeating pages does not duplicate after dedupe', () => {
    fc.assert(
      fc.property(fc.array(tweetArb(), { minLength: 1, maxLength: 25 }), (tweets) => {
        const users = new Map<string, XUser>()
        const media = new Map<string, XMedia>()
        const normalized = tweets.map((t) => normalizeTweet(t as XBookmarkTweet, users, media))
        const doubled = [...normalized, ...[...normalized].reverse(), ...normalized]
        const deduped = dedupeBySourceId(doubled)
        const ids = deduped.map((d) => d.sourceId)
        assert.equal(new Set(ids).size, ids.length)
        assert.ok(ids.length <= normalized.length)
        for (const n of normalized) {
          assert.ok(ids.includes(n.sourceId))
        }
        return true
      }),
      fcParams(),
    )
  })

  it('importing same batch N times → same final key set', () => {
    fc.assert(
      fc.property(
        fc.array(tweetArb(), { minLength: 1, maxLength: 15 }),
        fc.integer({ min: 1, max: 8 }),
        (tweets, n) => {
          const users = new Map<string, XUser>()
          const media = new Map<string, XMedia>()
          const batch: NormalizedBookmark[] = tweets.map((t) =>
            normalizeTweet(t as XBookmarkTweet, users, media),
          )
          const once = mergeImportBatches([batch])
          const many = mergeImportBatches(Array.from({ length: n }, () => batch))
          assert.deepEqual([...once.keys()].sort(), [...many.keys()].sort())
          for (const [k, v] of once) {
            assert.equal(many.get(k)?.sourceId, v.sourceId)
            assert.equal(many.get(k)?.text, v.text)
          }
          return true
        },
      ),
      fcParamsLight(),
    )
  })
})
