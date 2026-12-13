import { assertSafe } from '../data/data.controller'
import { DEFAULT_SETTINGS, estimatePrice } from './pricing'

describe('estimatePrice', () => {
  const service = { id: 's', avg_price: 30, min_price: 20, max_price: 60 }
  it('does not depend on anything but service, nurse price and distance', () => {
    expect(estimatePrice(service, null, 0, DEFAULT_SETTINGS)).toEqual({ base: 30, travel: 0, total: 30, min: 21, max: 60 })
    expect(estimatePrice(service, { prices: { s: 40 } }, 15, DEFAULT_SETTINGS).total).toBe(45) // 10 km over the free 5 km × 0.5
  })
})

describe('assertSafe', () => {
  it('rejects MongoDB operators and dotted keys', () => {
    expect(() => assertSafe({ a: { $ne: 1 } })).toThrow()
    expect(() => assertSafe({ 'a.b': 1 })).toThrow()
    expect(() => assertSafe({ a: [{ ok: 1 }], b: 'x' })).not.toThrow()
  })
})
