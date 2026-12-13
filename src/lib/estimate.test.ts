import { describe, expect, it } from 'vitest'
import { offerEstimate } from './estimate'
import type { Offer } from './offers'
import type { Shift, Txn } from './types'

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime()
const all = { mode: 'all' as const, start: -Infinity, end: Infinity, label: '' }

const offer = (o: Partial<Offer>): Offer => ({
  id: String(Math.random()), app: 'uber', t: at(10, 12), resolvedAt: 0, outcome: 'accepted', fare: 10, bonus: 0, hourly: 0,
  pickupMin: 0, pickupMi: 0, tripMin: 0, tripMi: 0, pickup: '', dropoff: '', rideType: '', riderRating: 0, queued: false, tags: [], ...o,
})
const shift: Shift = { id: 's', vehicleId: 'v', startTs: at(10, 8), endTs: at(11, 2), startOdo: 0, endOdo: 100, breakMin: 0, platforms: [] } as unknown as Shift
const income = (category: string, ts: number, amount = 50): Txn => ({ id: 'i' + ts, vehicleId: 'v', type: 'income', category, amount, ts, note: '' })

describe('earnings estimated from accepted offers', () => {
  it('adds accepted fares during a shift, per app and app day', () => {
    const e = offerEstimate(
      [offer({ fare: 12.5 }), offer({ fare: 8, app: 'lyft' }), offer({ fare: 20, outcome: 'declined' }), offer({ fare: 9, t: at(10, 7) })],
      [shift], [], 'v', all, at(11, 9),
    )
    expect(e.amount).toBe(20.5)
    expect(e.rides).toBe(2)
    expect(e.days.map((d) => `${d.app} ${d.date} ${d.amount}`)).toEqual(['Lyft 2026-12-10 8', 'Uber 2026-12-10 12.5'])
  })

  it('counts a ride after midnight on the app day before', () => {
    const e = offerEstimate([offer({ t: at(11, 1, 30) })], [shift], [], 'v', all, at(11, 9))
    expect(e.days[0].date).toBe('2026-12-10')
  })

  it('drops the estimate for an app day once real income is entered for it', () => {
    const offers = [offer({ fare: 12 }), offer({ fare: 7, app: 'lyft' })]
    const e = offerEstimate(offers, [shift], [income('Uber', at(10, 23))], 'v', all, at(11, 9))
    expect(e.days.map((d) => d.app)).toEqual(['Lyft'])
    expect(e.amount).toBe(7)
  })

  it('only counts offers for the vehicle that was on shift', () => {
    expect(offerEstimate([offer({})], [shift], [], 'other', all, at(11, 9)).amount).toBe(0)
  })

  it('counts a shift that is still running', () => {
    const live = { ...shift, endTs: undefined } as unknown as Shift
    expect(offerEstimate([offer({ t: at(10, 15) })], [live], [], 'v', all, at(10, 16)).rides).toBe(1)
  })
})
