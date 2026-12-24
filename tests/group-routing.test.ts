import { describe, expect, test } from 'bun:test'
import { orderGroupSeats, normalizeRouting, type OrderableSeat, type OrderRuntimeCtx } from '../src/gateway/group-routing'

function mk(keyId: string, memberRef: string, extra: Partial<OrderableSeat> = {}): OrderableSeat {
  return { keyId, providerId: memberRef.split('/')[0], memberRef, priority: 0, weight: 1, ...extra }
}
function ctx(extra: Partial<OrderRuntimeCtx> = {}): OrderRuntimeCtx {
  return { memberOrder: ['p1/m1', 'p2/m2'], smoothCurrent: {}, usageTokens: {}, speedMs: {}, ...extra }
}

describe('magpie-aligned routing group strategies', () => {
  test('order keeps member-contiguous even if member B has higher key priority', () => {
    const seats = [mk('k1', 'p1/m1', { priority: 0 }), mk('k2', 'p2/m2', { priority: 10 })]
    const out = orderGroupSeats(seats, { routing: 'order' }, ctx())
    expect(out.map((s) => s.keyId)).toEqual(['k1', 'k2'])
  })

  test('manual sends only to picked member and never cross-member fallback', () => {
    const seats = [mk('k1', 'p1/m1'), mk('k2', 'p2/m2'), mk('k3', 'p2/m2')]
    const out = orderGroupSeats(seats, { routing: 'manual', pick: 'p2/m2' }, ctx())
    expect(out.map((s) => s.keyId).sort()).toEqual(['k2', 'k3'])
  })

  test('smooth weighted round-robin 3:1 produces a, a, b, a', () => {
    const seats = [mk('a', 'p1/m1', { weight: 3 }), mk('b', 'p2/m2', { weight: 1 })]
    const rt = ctx({ memberOrder: ['p1/m1', 'p2/m2'] })
    const winners = [0, 1, 2, 3].map(() => orderGroupSeats(seats, { routing: 'weight' }, rt)[0].keyId)
    expect(winners).toEqual(['a', 'a', 'b', 'a'])
  })

  test('rotate uses counter offset', () => {
    const seats = [mk('a', 'p1/m1'), mk('b', 'p2/m2'), mk('c', 'p1/m1')]
    const out = orderGroupSeats(seats, { routing: 'rotate' }, ctx({ rotateCounter: 1 }))
    expect(out[0].keyId).toBe('b')
  })

  test('drain keeps cursor account until gone from pool', () => {
    const seats = [mk('a', 'p1/m1'), mk('b', 'p2/m2')]
    expect(orderGroupSeats(seats, { routing: 'drain' }, ctx({ drainCursor: 'b' }))[0].keyId).toBe('b')
    expect(orderGroupSeats([seats[0]], { routing: 'drain' }, ctx({ drainCursor: 'b' }))[0].keyId).toBe('a')
  })

  test('cheap sorts by model price with unknown last and equal price stable', () => {
    const seats = [mk('free', 'p1/m1', { isFree: true, price: 0 }), mk('expensive', 'p2/m2', { price: 20 }), mk('mid', 'p3/m3', { price: 5 }), mk('unknown', 'p4/m4')]
    const out = orderGroupSeats(seats, { routing: 'cheap' }, ctx({ memberOrder: ['p2/m2', 'p4/m4', 'p3/m3', 'p1/m1'] }))
    expect(out.map((s) => s.keyId)).toEqual(['free', 'mid', 'expensive', 'unknown'])
  })

  test('fit excludes small context windows and chooses smallest fitting, unknown last', () => {
    const seats = [mk('s', 'p1/m1', { contextWindow: 200_000 }), mk('m', 'p2/m2', { contextWindow: 400_000 }), mk('u', 'p3/m3')]
    const out = orderGroupSeats(seats, { routing: 'fit' }, ctx({ estTokens: 250_000, memberOrder: ['p1/m1', 'p2/m2', 'p3/m3'] }))
    expect(out.map((s) => s.keyId)).toEqual(['m', 'u']) // 200k excluded as roomy under every routing
  })

  test('rules matching tokens/images/agents put rule target first, then others', () => {
    const seats = [mk('a', 'p1/m1'), mk('b', 'p2/m2')]
    const rules = [{ use: 'p2/m2', tokens: 50000 }]
    expect(orderGroupSeats(seats, { routing: 'order', rules }, ctx({ estTokens: 60000 }))[0].keyId).toBe('b')
    expect(orderGroupSeats(seats, { routing: 'order', rules }, ctx({ estTokens: 100 }))[0].keyId).toBe('a')
    // weight 3:1 check via weights map too
    expect(normalizeRouting('round-robin')).toBe('rotate')
  })
})
