import { describe, expect, it } from 'vitest'
import { inPeriod, periodFor, weekLabel, yearPeriod } from './engine'
import { endReminderAt, shiftNotice } from './shiftNotice'
import { swipeDirection } from './swipe'

describe('page swipe', () => {
  it('accepts a loose horizontal swipe in either direction', () => {
    expect(swipeDirection(-60, 20)).toBe(1) // finger moves left -> next tab
    expect(swipeDirection(90, -40)).toBe(-1)
  })
  it('ignores taps, short drags and vertical scrolling', () => {
    expect(swipeDirection(0, 0)).toBe(0)
    expect(swipeDirection(-30, 0)).toBe(0)
    expect(swipeDirection(-60, 200)).toBe(0)
    expect(swipeDirection(70, 65)).toBe(0)
  })
})

describe('This Year period and week label', () => {
  const nov11 = Date.UTC(2026, 10, 11, 18)
  it('covers the calendar year in Eastern time', () => {
    const y = yearPeriod(nov11)
    expect(y.label).toBe('2026')
    expect(new Date(y.start).toISOString()).toBe('2025-12-31T09:00:00.000Z') // Dec 31, 4 AM in New York
    expect(new Date(y.end).toISOString()).toBe('2026-12-31T09:00:00.000Z')
    expect(inPeriod(Date.UTC(2026, 11, 31, 8, 59), y)).toBe(true)
    expect(yearPeriod(Date.UTC(2026, 11, 31, 20)).label).toBe('2027') // New Year's Eve, 3 PM
    expect(yearPeriod(Date.UTC(2026, 11, 31, 8, 59)).label).toBe('2026') // Dec 31, 3:59 AM
  })
  it('labels the week by its Monday without changing the week itself', () => {
    const w = periodFor('week', nov11)
    expect(weekLabel(w)).toBe('Week of Nov 9')
    expect(new Date(w.start).toISOString()).toBe('2026-11-09T09:00:00.000Z') // Monday 4:00 AM EST
  })
})

describe('active shift notification', () => {
  const shift = (id: string, startTs: number, endTs: number | null, breakMin = 0) => ({ id, vehicleId: 'v', startOdo: 0, endOdo: endTs === null ? null : 5, startTs, endTs, platforms: ['Uber', 'Lyft'], notes: '', breakMin, breaks: [] })
  it('is absent when no shift is running', () => {
    expect(shiftNotice([shift('a', 1000, 2000)], () => 'Prius')).toBeNull()
  })
  it('describes the most recently started open shift', () => {
    const n = shiftNotice([shift('a', 1000, null), shift('b', 5000, null, 30), shift('c', 9000, 9500)], () => 'Prius')
    expect(n).toMatchObject({ startTs: 5000, breakMin: 30, title: 'Shift active · Prius' })
    expect(n!.text).toContain('30m break')
    expect(n!.text).toContain('Uber, Lyft')
  })
  it('schedules the end-shift reminder after 10 h of shift length by default, later by breaks', () => {
    const n = shiftNotice([shift('b', 5000, null, 30)], () => 'Prius')
    expect(n!.remindAt).toBe(5000 + 30 * 60_000 + 10 * 3_600_000)
    expect(endReminderAt({ startTs: 0, breakMin: 0 }, 8)).toBe(8 * 3_600_000)
  })
  it('keeps offer-based suggestions on with a 45-minute quiet window unless changed', async () => {
    const { useStore } = await import('./store')
    const { DEFAULT_IDLE_MIN } = await import('./shiftNotice')
    expect(useStore.getState().settings.shiftPrompts ?? true).toBe(true)
    expect(useStore.getState().settings.idleMin ?? DEFAULT_IDLE_MIN).toBe(45)
    useStore.getState().setShiftPrompts(false, 60)
    expect(useStore.getState().settings).toMatchObject({ shiftPrompts: false, idleMin: 60 })
  })
  it('sends no reminder time when the reminder is off', () => {
    expect(shiftNotice([shift('a', 1000, null)], () => 'Prius', 0)!.remindAt).toBe(0)
  })
})
