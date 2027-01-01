import { etWall, fromEtWall, periodFor, weekEnd, weekLabel, weekStart, yearPeriod, type Period } from './engine'
import type { GoalAmount, Goals } from './types'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const pad = (n: number) => String(n).padStart(2, '0')

export const emptyGoals = (): Goals => ({ year: {}, month: {}, day: {}, skipped: [] })

/** Below this share of where you should be, "at risk" becomes "behind". */
export const RISK_FLOOR = 0.85

export type GoalStatus = 'on' | 'risk' | 'behind'

/* ------------------------------ Keys ------------------------------ */

const wallDate = (wall: number) => {
  const d = new Date(wall)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}
/** The pay-week day (4 AM to 4 AM Eastern) containing `ts`, as "2026-12-14". */
export const dayKey = (ts: number) => wallDate(etWall(ts) - 4 * HOUR)
export const monthKey = (ts: number) => wallDate(etWall(ts)).slice(0, 7)
/** The driving year (from Dec 31, 4 AM Eastern) containing `ts`, as "2027". */
export const yearKey = (ts: number) => yearPeriod(ts).label

export const hasGoal = (a?: GoalAmount) => !!a && ((a.earn ?? 0) > 0 || (a.net ?? 0) > 0)

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** The seven pay-week days starting at `start` (a week start, Monday 4 AM Eastern). */
export function weekDays(start: number) {
  const wall0 = etWall(start)
  return Array.from({ length: 7 }, (_, i) => {
    const s = fromEtWall(wall0 + i * DAY)
    const e = fromEtWall(wall0 + (i + 1) * DAY)
    const w = new Date(wall0 + i * DAY)
    return { key: wallDate(wall0 + i * DAY), start: s, end: e, label: `${DOW[w.getUTCDay()]} ${w.getUTCMonth() + 1}/${w.getUTCDate()}` }
  })
}

/* --------------------------- Pace & status ------------------------- */

export interface GoalLine {
  goal: number
  /** Where the total should be by now: the goal for the days already finished. */
  expected: number
  status: GoalStatus
}

export function paceStatus(actual: number, goal: number, expected: number): GoalStatus {
  if (actual >= goal || expected <= 0) return 'on'
  const r = actual / expected
  return r >= 1 ? 'on' : r >= RISK_FLOOR ? 'risk' : 'behind'
}

/** Whole days finished in a period, and how many days it has (Eastern wall clock). */
function dayProgress(p: Period, now: number) {
  const s = etWall(p.start)
  const total = Math.round((etWall(p.end) - s) / DAY)
  const done = Math.min(total, Math.max(0, Math.floor((etWall(now) - s) / DAY)))
  return { done, total }
}

/**
 * Goal, where you should be by now, and status for earnings and net in a period.
 * A week uses its day goals (finished days count fully, today not yet); a month or year
 * spreads its goal evenly over its days. Null where no goal is set.
 */
export function goalProgress(goals: Goals | undefined, p: Period, now: number, actual: { earn: number; net: number }) {
  const g = goals ?? emptyGoals()
  const line = (field: 'earn' | 'net'): GoalLine | null => {
    let goal = 0
    let expected = 0
    if (p.mode === 'week') {
      let any = false
      for (const d of weekDays(p.start)) {
        const v = g.day[d.key]?.[field] ?? 0
        if (v > 0) any = true
        goal += v
        if (d.end <= now) expected += v
      }
      if (!any) return null
    } else if (p.mode === 'month' || p.mode === 'year') {
      const v = (p.mode === 'month' ? g.month[monthKey(p.start)] : g.year[yearKey(p.start)])?.[field] ?? 0
      if (!(v > 0)) return null
      const { done, total } = dayProgress(p, now)
      goal = v
      expected = total > 0 ? (v * done) / total : 0
    } else return null
    return { goal, expected, status: paceStatus(actual[field], goal, expected) }
  }
  return { earn: line('earn'), net: line('net') }
}

/* ----------------------------- Prompts ----------------------------- */

export interface GoalPrompt {
  kind: 'year' | 'month' | 'week'
  /** Year "2027", month "2027-01", or the week's Monday "2026-12-14". */
  key: string
  label: string
  skipKey: string
}

const weekHasGoals = (g: Goals, start: number) => weekDays(start).some((d) => hasGoal(g.day[d.key]))

/**
 * The planning prompt due now, if any: the current year, month or week when it has no goals,
 * and the next one in its planning window — Sunday from 6 PM for next week's daily goals, the
 * month's last day from 6 PM for next month, Dec 30 from 6 PM for next year (it starts Dec 31).
 */
export function duePrompt(goals: Goals | undefined, now: number): GoalPrompt | null {
  const g = goals ?? emptyGoals()
  const skip = new Set(g.skipped)
  const w = new Date(etWall(now))
  const evening = w.getUTCHours() >= 18
  const lastDayOfMonth = new Date(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate() + 1)).getUTCDate() === 1

  const year = (key: string): GoalPrompt | null => (!hasGoal(g.year[key]) && !skip.has('y' + key) ? { kind: 'year', key, label: key, skipKey: 'y' + key } : null)
  const month = (ts: number): GoalPrompt | null => {
    const key = monthKey(ts)
    return !hasGoal(g.month[key]) && !skip.has('m' + key) ? { kind: 'month', key, label: periodFor('month', ts).label, skipKey: 'm' + key } : null
  }
  const week = (start: number): GoalPrompt | null => {
    const key = dayKey(start)
    return !weekHasGoals(g, start) && !skip.has('w' + key) ? { kind: 'week', key, label: weekLabel(periodFor('week', start)), skipKey: 'w' + key } : null
  }

  const thisYear = yearKey(now)
  const nextYearTs = yearPeriod(now).end + DAY
  const nextMonthTs = periodFor('month', now).end + DAY
  const ws = weekStart(now)
  const isSunday = w.getUTCDay() === 0

  return (
    year(thisYear) ??
    (w.getUTCMonth() === 11 && w.getUTCDate() === 30 && evening ? year(yearKey(nextYearTs)) : null) ??
    month(now) ??
    (lastDayOfMonth && evening ? month(nextMonthTs) : null) ??
    (isSunday && evening ? week(weekEnd(ws)) : null) ??
    week(ws)
  )
}

/** Whether the next week, month and year already have goals: the phone skips those reminders. */
export function upcomingDone(goals: Goals | undefined, now: number) {
  const g = goals ?? emptyGoals()
  const next = { week: weekEnd(weekStart(now)), month: periodFor('month', now).end + DAY, year: yearPeriod(now).end + DAY }
  const weekDone = weekHasGoals(g, next.week)
  const monthDone = hasGoal(g.month[monthKey(next.month)])
  const yearDone = hasGoal(g.year[yearKey(next.year)])
  // Keys name the period, so a flag sent weeks ago can't cover a later one: "w2026-12-21", "m2027-01", "y2027".
  const doneKeys = [weekDone && 'w' + dayKey(next.week), monthDone && 'm' + monthKey(next.month), yearDone && 'y' + yearKey(next.year)].filter(Boolean) as string[]
  return { weekDone, monthDone, yearDone, doneKeys }
}

/** The week start a week prompt's key ("2026-12-14") refers to. */
export const weekStartOfKey = (key: string) => {
  const [y, m, d] = key.split('-').map(Number)
  return weekStart(fromEtWall(Date.UTC(y, m - 1, d, 12)))
}
