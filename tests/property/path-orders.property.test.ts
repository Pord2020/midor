/**
 * Path step orders: unique, positive, contiguous after renumber.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { fc, fcParams } from './fc-config'
import {
  pathOrdersAreValid,
  renumberSteps,
  checkHardPrereqOrder,
} from '../../lib/learning/path-edit'
import {
  validatePathSteps,
  findCycles,
  validateEdges,
  type PathStepInput,
} from '../../lib/learning/validators'

describe('property: path orders & prereqs', () => {
  it('renumberSteps always yields unique positive contiguous 1..n', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: -100, max: 10_000 }), { minLength: 1, maxLength: 40 }), (orders) => {
        const steps = orders.map((order, i) => ({ id: `s${i}`, order, title: `T${i}` }))
        const renumbered = renumberSteps(steps)
        const nextOrders = renumbered.map((s) => s.order)
        assert.equal(pathOrdersAreValid(nextOrders), true)
        assert.deepEqual(nextOrders, orders.map((_, i) => i + 1))
      }),
      fcParams(),
    )
  })

  it('validatePathSteps accepts renumbered valid paths with known refs', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 20 }),
        fc.array(fc.stringMatching(/^[a-z]{2,8}$/), { minLength: 1, maxLength: 20 }),
        (n, idsRaw) => {
          const ids = [...new Set(idsRaw)].slice(0, n)
          if (!ids.length) return true
          const steps: PathStepInput[] = ids.map((id, i) => ({
            order: i + 1,
            title: `Step ${id}`,
            bookmarkId: id,
          }))
          const issues = validatePathSteps(steps, new Set(ids))
          assert.equal(issues.length, 0)
          assert.equal(pathOrdersAreValid(steps.map((s) => s.order)), true)
          return true
        },
      ),
      fcParams(),
    )
  })

  it('duplicate orders are always rejected', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 15 }), (n) => {
        const steps: PathStepInput[] = Array.from({ length: n }, (_, i) => ({
          order: i === n - 1 ? 1 : i + 1, // force duplicate of 1
          title: `S${i}`,
          bookmarkId: `b${i}`,
        }))
        const known = new Set(steps.map((s) => s.bookmarkId!))
        const issues = validatePathSteps(steps, known)
        assert.ok(issues.some((i) => i.code === 'duplicate_order'))
      }),
      fcParams(),
    )
  })

  it('hard prereqs must appear before dependent after renumber', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 12 }),
        fc.integer({ min: 0, max: 20 }),
        (n, edgeSeed) => {
          const ids = Array.from({ length: n }, (_, i) => `n${i}`)
          // chain of hard edges: n{i+1} depends on n{i}
          const edges = ids.slice(1).map((id, i) => ({
            topicId: id,
            prerequisiteId: ids[i]!,
          }))
          // topological order = ids as-is is valid
          const good = renumberSteps(
            ids.map((id, i) => ({ order: i + 1, bookmarkId: id })),
          )
          assert.equal(checkHardPrereqOrder(good, edges).ok, true)

          // reverse order violates all hard edges
          const bad = renumberSteps(
            [...ids].reverse().map((id, i) => ({ order: i + 1, bookmarkId: id })),
          )
          assert.equal(checkHardPrereqOrder(bad, edges).ok, false)

          // random shuffle: if ok, every edge respects order
          const shuffled = [...ids]
          // deterministic shuffle from edgeSeed
          for (let i = shuffled.length - 1; i > 0; i--) {
            const j = (edgeSeed + i * 17) % (i + 1)
            ;[shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!]
          }
          const steps = renumberSteps(
            shuffled.map((id, i) => ({ order: i + 1, bookmarkId: id })),
          )
          const result = checkHardPrereqOrder(steps, edges)
          if (result.ok) {
            const orderOf = new Map(steps.map((s) => [s.bookmarkId!, s.order]))
            for (const e of edges) {
              assert.ok(orderOf.get(e.prerequisiteId)! < orderOf.get(e.topicId)!)
            }
          }
          return true
        },
      ),
      fcParams(),
    )
  })

  it('findCycles detects cycles; acyclic DAGs have none', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 15 }), (n) => {
        const ids = Array.from({ length: n }, (_, i) => `c${i}`)
        // chain is acyclic
        const chain = ids.slice(1).map((id, i) => ({
          topicId: id,
          prerequisiteId: ids[i]!,
        }))
        assert.equal(findCycles(chain).length, 0)
        assert.equal(validateEdges(chain, new Set(ids)).filter((i) => i.code === 'cycle').length, 0)

        if (n >= 3) {
          const cyclic = [
            ...chain,
            { topicId: ids[0]!, prerequisiteId: ids[n - 1]! },
          ]
          assert.ok(findCycles(cyclic).length >= 1)
        }
        return true
      }),
      fcParams(),
    )
  })
})
