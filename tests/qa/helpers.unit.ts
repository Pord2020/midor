import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isExpectedRscAbort } from './helpers'

describe('QA request-failure classifier', () => {
  it('allows only cancelled GET requests with an _rsc query parameter', () => {
    assert.equal(
      isExpectedRscAbort(
        'GET',
        'http://127.0.0.1:3457/nodes/example?_rsc=prefetch-token',
        'net::ERR_ABORTED',
      ),
      true,
    )

    assert.equal(
      isExpectedRscAbort(
        'POST',
        'http://127.0.0.1:3457/nodes/example?_rsc=prefetch-token',
        'net::ERR_ABORTED',
      ),
      false,
    )
    assert.equal(
      isExpectedRscAbort('GET', 'http://127.0.0.1:3457/nodes/example', 'net::ERR_ABORTED'),
      false,
    )
    assert.equal(
      isExpectedRscAbort(
        'GET',
        'http://127.0.0.1:3457/nodes/example?_rsc=token',
        'net::ERR_FAILED',
      ),
      false,
    )
  })
})
