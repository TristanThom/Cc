import { useEffect, useState } from 'react'
import { inPeriod, type Period } from './engine'
import { appDayKey } from './hours'
import { loadOffers, type Offer } from './offers'
import type { Shift, Txn } from './types'

/** The income category an offer's app is recorded under. */
export const offerApp = (o: Pick<Offer, 'app'>) => (o.app === 'uber' ? 'Uber' : 'Lyft')

export interface EstimateDay {
  app: string
  /** The app's own day, as YYYY-MM-DD (Uber days start 4 AM, Lyft 5 AM). */
  date: string
  amount: number
  rides: number
}

export interface Estimate {
  amount: number
  rides: number
  days: EstimateDay[]
}

/**
 * Earnings estimated from accepted offers, for app days that have no real income yet.
 *
 * Each accepted offer counts its fare (the offer's bonus line is left out, because it may
 * already be inside the fare). An offer counts for the vehicle whose shift was running when
 * it came in. Once any income for that app and app day is entered (typed or imported), the
 * real figure replaces the whole day's estimate. Tips aren't known from offers, so this
 * usually runs low.
 */
export function offerEstimate(offers: Offer[], shifts: Shift[], txns: Txn[], vehicleId: string, p: Period, now: number): Estimate {
  const mine = shifts.filter((s) => s.vehicleId === vehicleId)
  const onShift = (t: number) => mine.some((s) => t >= s.startTs && t < (s.endTs ?? now))
  const realDays = new Set(txns.filter((t) => t.vehicleId === vehicleId && t.type === 'income').map((t) => t.category + '|' + appDayKey(t.category, t.ts)))

  const byDay = new Map<string, EstimateDay>()
  for (const o of offers) {
    if (o.outcome !== 'accepted' || !(o.fare > 0) || !inPeriod(o.t, p) || !onShift(o.t)) continue
    const app = offerApp(o)
    const date = appDayKey(app, o.t)
    const key = app + '|' + date
    if (realDays.has(key)) continue
    const d = byDay.get(key) ?? { app, date, amount: 0, rides: 0 }
    d.amount += o.fare
    d.rides++
    byDay.set(key, d)
  }
  const days = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date) || a.app.localeCompare(b.app))
  return { amount: days.reduce((s, d) => s + d.amount, 0), rides: days.reduce((s, d) => s + d.rides, 0), days }
}

/** Offers from the phone's tracking service, re-read every minute while the app is open. */
export function useOffers(): Offer[] {
  const [offers, setOffers] = useState<Offer[]>([])
  useEffect(() => {
    let live = true
    const load = () => loadOffers().then((o) => live && setOffers(o)).catch(() => {})
    load()
    const id = window.setInterval(load, 60_000)
    // Coming back to the app after a ride: refresh right away.
    const onShow = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', onShow)
    return () => {
      live = false
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onShow)
    }
  }, [])
  return offers
}
