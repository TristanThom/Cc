import { describe, expect, it } from 'vitest'
import { periodFor, yearPeriod } from './engine'
import { dayKey, duePrompt, emptyGoals, goalProgress, upcomingDone, weekDays } from './goals'
import { snapshot, useStore } from './store'
import type { Goals } from './types'

// December is EST: Eastern = UTC - 5.
const et = (d: number, h: number, m = 0) => Date.UTC(2026, 11, d, h + 5, m)

const week = (earn: number, net?: number): Goals['day'] => {
  const out: Goals['day'] = {}
  for (const d of weekDays(periodFor('week', et(16, 12)).start)) out[d.key] = net === undefined ? { earn } : { earn, net }
  return out
}

describe('goal days', () => {
  it('splits a pay week into Monday-to-Sunday days that start at 4 AM Eastern', () => {
    const days = weekDays(periodFor('week', et(16, 12)).start)
    expect(days.map((d) => d.key)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'])
    expect(days[0].label).toBe('Mon 12/14')
    expect(dayKey(et(15, 2))).toBe('2026-12-14') // 2 AM still belongs to the day before
  })
})

describe('on-track status', () => {
  const g: Goals = { ...emptyGoals(), day: week(200, 150), month: { '2026-12': { earn: 3100 } } }
  const wed = et(16, 10) // Monday and Tuesday are finished
  const w = periodFor('week', wed)

  it('compares the week with the goal for the days already finished', () => {
    expect(goalProgress(g, w, wed, { earn: 400, net: 300 }).earn).toEqual({ goal: 1400, expected: 400, status: 'on' })
    expect(goalProgress(g, w, wed, { earn: 350, net: 0 }).earn!.status).toBe('risk')
    expect(goalProgress(g, w, wed, { earn: 300, net: 0 }).earn!.status).toBe('behind')
    expect(goalProgress(g, w, wed, { earn: 0, net: 300 }).net).toMatchObject({ goal: 1050, expected: 300, status: 'on' })
  })

  it('is on track before any day has finished, and once the goal is met', () => {
    const mon = et(14, 9)
    expect(goalProgress(g, periodFor('week', mon), mon, { earn: 0, net: 0 }).earn!.status).toBe('on')
    expect(goalProgress(g, w, wed, { earn: 1500, net: 0 }).earn!.status).toBe('on')
  })

  it('spreads a month goal evenly over its days', () => {
    const now = et(11, 10) // 10 of 31 days done
    const m = goalProgress(g, periodFor('month', now), now, { earn: 900, net: 0 })
    expect(m.earn).toMatchObject({ goal: 3100, expected: 1000, status: 'risk' })
    expect(m.net).toBeNull()
  })

  it('has no status without goals', () => {
    expect(goalProgress(emptyGoals(), w, wed, { earn: 10, net: 10 })).toEqual({ earn: null, net: null })
    expect(goalProgress(g, yearPeriod(wed), wed, { earn: 10, net: 10 }).earn).toBeNull()
  })
})

describe('planning prompts', () => {
  const set: Goals = { ...emptyGoals(), year: { '2026': { earn: 50000 } }, month: { '2026-12': { earn: 4000 } }, day: week(200) }

  it('asks for the year, then the month, then the week when they are missing', () => {
    expect(duePrompt(emptyGoals(), et(16, 10))).toMatchObject({ kind: 'year', key: '2026' })
    expect(duePrompt({ ...emptyGoals(), year: set.year }, et(16, 10))).toMatchObject({ kind: 'month', key: '2026-12', label: 'December 2026' })
    expect(duePrompt({ ...set, day: {} }, et(16, 10))).toMatchObject({ kind: 'week', key: '2026-12-14', label: 'Week of Dec 14' })
    expect(duePrompt(set, et(16, 10))).toBeNull()
  })

  it('asks Sunday evening for next week, and not earlier', () => {
    expect(duePrompt(set, et(20, 15))).toBeNull()
    expect(duePrompt(set, et(20, 19))).toMatchObject({ kind: 'week', key: '2026-12-21' })
    expect(duePrompt({ ...set, skipped: ['w2026-12-21'] }, et(20, 19))).toBeNull()
  })

  it('asks on Dec 30 evening for next year, then on Dec 31 for next month', () => {
    const late = { ...set, day: { ...set.day, ...{ '2026-12-28': { earn: 100 } } } }
    expect(duePrompt(late, et(30, 15))).toBeNull()
    expect(duePrompt(late, et(30, 19))).toMatchObject({ kind: 'year', key: '2027' })
    expect(duePrompt(late, et(31, 12))).toMatchObject({ kind: 'year', key: '2027' }) // the new year has started
    expect(duePrompt({ ...late, year: { ...late.year, '2027': { earn: 60000 } } }, et(31, 19))).toMatchObject({ kind: 'month', key: '2027-01' })
  })

  it('tells the phone which upcoming reminders are already covered', () => {
    expect(upcomingDone(set, et(16, 10))).toEqual({ weekDone: false, monthDone: false, yearDone: false, doneKeys: [] })
    const later = upcomingDone({ ...set, month: { '2027-01': { net: 3000 } }, day: { '2026-12-23': { earn: 150 } } }, et(16, 10))
    expect(later.doneKeys).toEqual(['w2026-12-21', 'm2027-01'])
  })
})

describe('goals in the store and backups', () => {
  it('saves, clears with 0, and skips', () => {
    const { saveGoals, skipGoalPrompt } = useStore.getState()
    saveGoals({ year: ['2026', { earn: 50000, net: 0 }], days: { '2026-12-14': { earn: 250, net: 180 } } })
    expect(useStore.getState().goals!.year['2026']).toEqual({ earn: 50000 })
    saveGoals({ days: { '2026-12-14': { earn: 0 } } })
    expect(useStore.getState().goals!.day['2026-12-14']).toBeUndefined()
    skipGoalPrompt('m2027-01')
    skipGoalPrompt('m2027-01')
    expect(useStore.getState().goals!.skipped.filter((k) => k === 'm2027-01')).toHaveLength(1)
  })

  it('round-trips goals through a backup, and loads older backups without them', () => {
    const { restore, saveGoals } = useStore.getState()
    useStore.setState({ vehicles: [{ id: 'v', year: '', make: '', model: 'Prius', plate: '', startOdo: 1000 }], shifts: [] })
    saveGoals({ month: ['2026-12', { earn: 4000, net: 3000 }] })
    const backup = JSON.parse(JSON.stringify({ app: 'Waypoint', version: 2, data: snapshot() }))
    useStore.setState({ goals: emptyGoals() })
    expect(restore(backup)).toBeNull()
    expect(useStore.getState().goals!.month['2026-12']).toEqual({ earn: 4000, net: 3000 })
    delete backup.data.goals
    expect(restore(backup)).toBeNull()
    expect(useStore.getState().goals).toEqual(emptyGoals())
  })
})
