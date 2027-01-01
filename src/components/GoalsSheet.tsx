import { ChevronLeft, ChevronRight, Target } from 'lucide-react'
import { useEffect, useState } from 'react'
import { money, periodFor, weekEnd, weekLabel, weekStart } from '../lib/engine'
import { dayKey, monthKey, weekDays, weekStartOfKey, yearKey } from '../lib/goals'
import { toast, useStore } from '../lib/store'
import type { GoalAmount } from '../lib/types'
import { Btn, cx, Segmented, Sheet } from './ui'

export type GoalKind = 'year' | 'month' | 'week'
export interface GoalFocus {
  kind: GoalKind
  /** Year "2027", month "2027-01", or a week's Monday "2026-12-14". */
  key: string
}

type Pair = { earn: string; net: string }
const blank: Pair = { earn: '', net: '' }
const toPair = (a?: GoalAmount): Pair => ({ earn: a?.earn ? String(a.earn) : '', net: a?.net ? String(a.net) : '' })
const parse = (s: string) => {
  const n = Number(s.replace(/[$,\s]/g, ''))
  return s.trim() === '' || !Number.isFinite(n) ? 0 : n
}
const toAmount = (p: Pair): GoalAmount => ({ earn: parse(p.earn), net: parse(p.net) })

const shiftMonth = (key: string, by: number) => {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + by, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
const monthName = (key: string) => {
  const [y, m] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}
const daysIn = (key: string) => {
  const [y, m] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

function MoneyInput({ value, onChange, label, placeholder, hideLabel }: { value: string; onChange: (v: string) => void; label: string; placeholder?: string; hideLabel?: boolean }) {
  return (
    <label className="block min-w-0 flex-1">
      <span className={hideLabel ? 'sr-only' : 'mb-1 block text-xs font-bold text-ink-2'}>{label}</span>
      <span className="flex min-h-12 items-center rounded-xl bg-bg-2 px-3">
        <span className="num text-ink-2">$</span>
        <input
          inputMode="decimal"
          className="num w-full min-w-0 bg-transparent px-1 text-base text-ink outline-none placeholder:text-ink-2/60"
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, '').slice(0, 9))}
          aria-label={label}
        />
      </span>
    </label>
  )
}

function Stepper({ label, onPrev, onNext }: { label: string; onPrev: () => void; onNext: () => void }) {
  return (
    <div className="flex items-center justify-between rounded-xl bg-tile px-1 py-1">
      <button type="button" onClick={onPrev} aria-label="Earlier" className="grid size-11 place-items-center rounded-lg text-ink-2 active:bg-bg-2">
        <ChevronLeft size={22} strokeWidth={2.5} />
      </button>
      <span className="text-base font-black">{label}</span>
      <button type="button" onClick={onNext} aria-label="Later" className="grid size-11 place-items-center rounded-lg text-ink-2 active:bg-bg-2">
        <ChevronRight size={22} strokeWidth={2.5} />
      </button>
    </div>
  )
}

/**
 * The goals editor body: year, month and the week's day-by-day plan. Used in the sheet
 * and in sign-up. `onSaved` runs after a save.
 */
export function GoalsEditor({ focus, onSaved, saveLabel = 'Save goals' }: { focus?: GoalFocus; onSaved?: () => void; saveLabel?: string }) {
  const goals = useStore((s) => s.goals)
  const saveGoals = useStore((s) => s.saveGoals)
  const now = Date.now()
  const [kind, setKind] = useState<GoalKind>(focus?.kind ?? 'week')
  const [yKey, setYKey] = useState(focus?.kind === 'year' ? focus.key : yearKey(now))
  const [mKey, setMKey] = useState(focus?.kind === 'month' ? focus.key : monthKey(now))
  const [wStart, setWStart] = useState(focus?.kind === 'week' ? weekStartOfKey(focus.key) : weekStart(now))
  const [year, setYear] = useState<Pair>(blank)
  const [month, setMonth] = useState<Pair>(blank)
  const [days, setDays] = useState<Record<string, Pair>>({})
  const [fill, setFill] = useState<Pair>(blank)

  useEffect(() => setYear(toPair(goals?.year[yKey])), [yKey]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setMonth(toPair(goals?.month[mKey])), [mKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const week = weekDays(wStart)
  useEffect(() => setDays(Object.fromEntries(week.map((d) => [d.key, toPair(goals?.day[d.key])]))), [wStart]) // eslint-disable-line react-hooks/exhaustive-deps

  // Hints for the month use the year as typed (or saved) for that month's year.
  const yearOfMonth = mKey.slice(0, 4)
  const yearEarn = yearOfMonth === yKey ? parse(year.earn) : (goals?.year[yearOfMonth]?.earn ?? 0)
  const yearNet = yearOfMonth === yKey ? parse(year.net) : (goals?.year[yearOfMonth]?.net ?? 0)
  const weekTotal = week.reduce((t, d) => ({ earn: t.earn + parse(days[d.key]?.earn ?? ''), net: t.net + parse(days[d.key]?.net ?? '') }), { earn: 0, net: 0 })
  const perDayHint = (field: 'earn' | 'net') => {
    const m = goals?.month[monthKey(wStart)]?.[field]
    return m ? String(Math.round(m / daysIn(monthKey(wStart)))) : undefined
  }

  const save = () => {
    saveGoals({ year: [yKey, toAmount(year)], month: [mKey, toAmount(month)], days: Object.fromEntries(week.map((d) => [d.key, toAmount(days[d.key] ?? blank)])) })
    toast('Goals saved')
    onSaved?.()
  }

  return (
    <div className="space-y-4">
      <Segmented
        label="Goal period"
        value={kind}
        onChange={setKind}
        options={[
          { value: 'week', label: 'Daily' },
          { value: 'month', label: 'Monthly' },
          { value: 'year', label: 'Yearly' },
        ]}
      />

      {kind === 'year' && (
        <div className="space-y-3">
          <Stepper label={yKey} onPrev={() => setYKey(String(Number(yKey) - 1))} onNext={() => setYKey(String(Number(yKey) + 1))} />
          <div className="flex gap-3">
            <MoneyInput label="Earnings goal" value={year.earn} onChange={(earn) => setYear({ ...year, earn })} placeholder="60000" />
            <MoneyInput label="Net goal" value={year.net} onChange={(net) => setYear({ ...year, net })} placeholder="45000" />
          </div>
          <p className="text-xs font-semibold text-ink-2">Runs December 31 to December 30, so New Year's Eve counts toward the new year. Earnings is before expenses; net is what you keep.</p>
        </div>
      )}

      {kind === 'month' && (
        <div className="space-y-3">
          <Stepper label={monthName(mKey)} onPrev={() => setMKey(shiftMonth(mKey, -1))} onNext={() => setMKey(shiftMonth(mKey, 1))} />
          <div className="flex gap-3">
            <MoneyInput label="Earnings goal" value={month.earn} onChange={(earn) => setMonth({ ...month, earn })} placeholder={yearEarn ? String(Math.round(yearEarn / 12)) : '5000'} />
            <MoneyInput label="Net goal" value={month.net} onChange={(net) => setMonth({ ...month, net })} placeholder={yearNet ? String(Math.round(yearNet / 12)) : '3750'} />
          </div>
          {(yearEarn > 0 || yearNet > 0) && (
            <p className="text-xs font-semibold text-ink-2">
              Your {mKey.slice(0, 4)} goal ÷ 12: {yearEarn > 0 && `${money(yearEarn / 12)} earnings`}
              {yearEarn > 0 && yearNet > 0 && ', '}
              {yearNet > 0 && `${money(yearNet / 12)} net`}.
            </p>
          )}
        </div>
      )}

      {kind === 'week' && (
        <div className="space-y-3">
          <Stepper label={weekLabel(periodFor('week', wStart))} onPrev={() => setWStart(weekStart(wStart - 3_600_000))} onNext={() => setWStart(weekEnd(wStart))} />
          <div className="rounded-xl bg-tile p-3">
            <div className="mb-2 text-xs font-bold text-ink-2">Same every day</div>
            <div className="flex items-end gap-2">
              <MoneyInput label="Earnings" value={fill.earn} onChange={(earn) => setFill({ ...fill, earn })} placeholder={perDayHint('earn')} />
              <MoneyInput label="Net" value={fill.net} onChange={(net) => setFill({ ...fill, net })} placeholder={perDayHint('net')} />
              <button
                type="button"
                onClick={() => setDays(Object.fromEntries(week.map((d) => [d.key, { earn: fill.earn, net: fill.net }])))}
                className="min-h-12 shrink-0 rounded-xl bg-bg-2 px-3 text-sm font-extrabold text-accent-text active:opacity-85"
              >
                Fill all
              </button>
            </div>
          </div>
          <div className="flex gap-2 text-xs font-bold text-ink-2" aria-hidden>
            <span className="w-20 shrink-0" />
            <span className="flex-1">Earnings</span>
            <span className="flex-1">Net</span>
          </div>
          <ul className="-mt-1 space-y-2">
            {week.map((d) => {
              const p = days[d.key] ?? blank
              const today = dayKey(now) === d.key
              return (
                <li key={d.key} className="flex items-center gap-2">
                  <span className={cx('w-20 shrink-0 whitespace-nowrap text-sm font-extrabold', today ? 'text-accent-text' : d.end <= now && 'text-ink-2')}>
                    {today ? 'Today' : d.label}
                  </span>
                  <MoneyInput hideLabel label={`${d.label} earnings`} value={p.earn} onChange={(earn) => setDays({ ...days, [d.key]: { ...p, earn } })} />
                  <MoneyInput hideLabel label={`${d.label} net`} value={p.net} onChange={(net) => setDays({ ...days, [d.key]: { ...p, net } })} />
                </li>
              )
            })}
          </ul>
          <p className="num text-sm font-bold text-ink-2">
            Week total: <span className="text-ink">{money(weekTotal.earn)}</span> earnings · <span className="text-ink">{money(weekTotal.net)}</span> net
          </p>
          <p className="text-xs font-semibold text-ink-2">Leave a day blank (or 0) for a day off. Days run 4 AM to 4 AM, like your pay week.</p>
        </div>
      )}

      <Btn tone="accent" big className="w-full" onClick={save}>
        <Target size={22} strokeWidth={2.5} /> {saveLabel}
      </Btn>
    </div>
  )
}

export function GoalsSheet({ open, focus, onClose }: { open: boolean; focus?: GoalFocus; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Goals">
      {open && <GoalsEditor key={focus ? `${focus.kind}:${focus.key}` : 'default'} focus={focus} onSaved={onClose} />}
    </Sheet>
  )
}
