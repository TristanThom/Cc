import { Check, CheckCheck, ChevronRight, Flag, Gauge, Play, Plus, Rocket, Square, Target, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { BreakStepper, Btn, cx, ErrorText, Field, inputCls, Keypad, OdometerDrum, PhotoInput, Segmented, Sheet, Swatches } from '../components/ui'
import { SWATCHES } from '../lib/defaults'
import { activeShiftOf, buildLedger, chainFloor, currentOdo, fmtClock, fmtDuration, fmtTime, grossMinutes, mileTotals, money, moneyTotals, num, periodFor, shiftLengthMin, toLocalInput, weekLabel, yearPeriod, type Period } from '../lib/engine'
import { offerEstimate, useOffers } from '../lib/estimate'
import { duePrompt, goalProgress, type GoalLine, type GoalStatus } from '../lib/goals'
import { GoalsSheet, type GoalFocus } from '../components/GoalsSheet'
import { toast, useNow, useStore, useVehicle } from '../lib/store'
import type { Shift, Vehicle } from '../lib/types'

type OdoMode = 'check' | 'start' | 'end'

const STATUS_CLS: Record<GoalStatus, string> = { on: 'text-accent-text', risk: 'text-warn-text', behind: 'text-stop-text' }
const STATUS_TEXT: Record<GoalStatus, string> = { on: 'On track', risk: 'At risk', behind: 'Behind' }

/** A tile's label, with the goal status beside it when there is a goal. */
function TileLabel({ text, line }: { text: string; line: GoalLine | null }) {
  return (
    <div className="flex items-center justify-between gap-2 text-xs font-bold text-ink-2">
      <span>{text}</span>
      {line && <span className={STATUS_CLS[line.status]}>{STATUS_TEXT[line.status]}</span>}
    </div>
  )
}

/** "of $1,400 goal" under a figure that has a goal. */
function GoalLine({ line }: { line: GoalLine | null }) {
  if (!line) return null
  return (
    <div className="num mt-1 text-xs text-ink-2" style={{ fontWeight: 500 }}>
      of {money(line.goal)} goal
    </div>
  )
}

/** On Home when it's time to plan goals (and goals are on): set them now or skip. */
function GoalPromptCard({ onOpen }: { onOpen: (f: GoalFocus) => void }) {
  const goals = useStore((s) => s.goals)
  const goalsOn = useStore((s) => s.settings.goalsOn ?? true)
  const skip = useStore((s) => s.skipGoalPrompt)
  const now = useNow(60_000)
  const p = goalsOn ? duePrompt(goals, now) : null
  if (!p) return null
  const title = p.kind === 'year' ? `Set your ${p.label} goals` : p.kind === 'month' ? `Set your goals for ${p.label}` : `Plan your daily goals`
  const sub =
    p.kind === 'week'
      ? `${p.label}: what you want to make each day, so you can see if you're on track.`
      : p.kind === 'month'
        ? 'Your earnings and net targets for the month.'
        : 'Your earnings and net targets for the year. They reset January 1.'
  return (
    <section className="rounded-2xl bg-tile p-4">
      <h2 className="flex items-center gap-2 text-base font-black">
        <Target size={20} strokeWidth={2.5} className="text-accent-text" /> {title}
      </h2>
      <p className="mt-1 text-sm font-semibold text-ink-2">{sub}</p>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => onOpen({ kind: p.kind, key: p.key })} className="min-h-12 flex-1 rounded-xl bg-accent font-extrabold text-on-accent active:opacity-85">
          Set goals
        </button>
        <button type="button" onClick={() => skip(p.skipKey)} className="min-h-12 rounded-xl bg-bg-2 px-4 font-extrabold text-ink-2 active:opacity-85">
          Not now
        </button>
      </div>
    </section>
  )
}

/** "$1,234.56" with the cents set smaller, for headline money figures. */
function Money({ value }: { value: number }) {
  const s = money(value)
  const i = s.lastIndexOf('.')
  if (i < 0) return <>{s}</>
  return (
    <>
      {s.slice(0, i)}
      <span className="cents">{s.slice(i)}</span>
    </>
  )
}

export default function Home() {
  const v = useVehicle()
  const shifts = useStore((s) => s.shifts)
  const [sheet, setSheet] = useState<OdoMode | null>(null)
  const [goalFocus, setGoalFocus] = useState<GoalFocus | null>(null)
  if (!v) return null
  const active = activeShiftOf(shifts, v.id)
  const odo = currentOdo(v, shifts)
  const hasShifts = shifts.some((s) => s.vehicleId === v.id)

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      {!hasShifts && <SetupGuide odo={odo} onStart={() => setSheet('start')} />}
      {!active && <GoalPromptCard onOpen={setGoalFocus} />}

      {active ? (
        <ActiveShiftBar shift={active} odo={odo} onEnd={() => setSheet('end')} onOdo={() => setSheet('check')} />
      ) : (
        <button
          type="button"
          onClick={() => setSheet('check')}
          className="flex w-full flex-col items-center gap-1 rounded-2xl px-4 py-4 active:bg-tile"
          aria-label={`Current odometer ${num(odo)}. Tap to update or start a shift`}
        >
          <span className="flex items-center gap-1.5 text-xs font-bold text-ink-2">
            <Gauge size={14} strokeWidth={2.5} /> Odometer
          </span>
          <span className="num text-[clamp(2.75rem,15vw,4rem)] leading-none">{num(odo)}</span>
          <span className="flex items-center gap-1 text-sm font-bold text-accent-text">
            Tap to update <ChevronRight size={16} strokeWidth={2.5} />
          </span>
        </button>
      )}

      <PeriodSummary vehicle={v} />

      {/* Off shift, Start shift stays pinned just above the tab bar. During a shift, End shift
          sits under the timer instead, where it's easy to reach with the phone in a mount. */}
      {!active && (
        <div className="sticky bottom-0 z-10 -mx-4 bg-gradient-to-t from-bg from-75% to-transparent px-4 pb-1 pt-4">
          <button
            type="button"
            onClick={() => setSheet('start')}
            className="flex min-h-16 w-full items-center justify-center gap-2 rounded-2xl bg-accent text-2xl font-black text-on-accent active:opacity-85"
          >
            <Play size={24} strokeWidth={3} fill="currentColor" /> Start shift
          </button>
        </div>
      )}

      <OdoSheet mode={sheet} setMode={setSheet} vehicle={v} active={active} />
      <GoalsSheet open={!!goalFocus} focus={goalFocus ?? undefined} onClose={() => setGoalFocus(null)} />
    </div>
  )
}

/* ---------------------------- FTUE guide --------------------------- */

function SetupGuide({ odo, onStart }: { odo: number; onStart: () => void }) {
  const unit = useStore((s) => s.settings.unit)
  const steps = [
    ['Vehicle saved', `Odometer chain starts at ${num(odo)} ${unit}.`, true],
    ['Gig apps picked', 'You can change them each time you start a shift.', true],
    ['Start your first shift', 'Confirm the odometer and apps — every mile from here is tracked.', false],
  ] as const
  return (
    <section className="rounded-2xl bg-tile p-4">
      <h2 className="flex items-center gap-2 text-lg font-black text-accent-text">
        <Rocket size={22} strokeWidth={2.5} /> First-time setup ready
      </h2>
      <ol className="mt-3 space-y-2">
        {steps.map(([t, d, done], i) => (
          <li key={t} className="flex items-start gap-3">
            <span className={cx('num grid size-7 shrink-0 place-items-center rounded-full text-sm font-black', done ? 'bg-accent text-on-accent' : 'bg-bg-2 text-ink')}>
              {done ? <Check size={16} strokeWidth={4} /> : i + 1}
            </span>
            <span className="text-sm font-semibold text-ink-2">
              <b className="block text-base font-extrabold text-ink">{t}</b>
              {d}
            </span>
          </li>
        ))}
      </ol>
      <button type="button" className="mt-3 flex min-h-12 w-full items-center justify-center gap-1 rounded-xl bg-bg-2 font-extrabold text-ink active:opacity-85" onClick={onStart}>
        Start first shift <ChevronRight size={18} strokeWidth={3} />
      </button>
    </section>
  )
}

/* ------------------------- Active shift bar ------------------------ */

function ActiveShiftBar({ shift, odo, onEnd, onOdo }: { shift: Shift; odo: number; onEnd: () => void; onOdo: () => void }) {
  const now = useNow(1000)
  const bump = useStore((s) => s.bumpBreak)
  const unit = useStore((s) => s.settings.unit)
  return (
    <section className="space-y-3" aria-label="Active shift">
      <div className="flex flex-col items-center gap-1 py-3 text-center">
        <span className="flex items-center gap-2 text-xs font-bold text-accent-text">
          <span className="relative flex size-2.5 shrink-0">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-60" />
            <span className="relative inline-flex size-2.5 rounded-full bg-accent" />
          </span>
          On shift since {fmtTime(shift.startTs)}
        </span>
        <span className="num text-[clamp(3rem,17vw,4.5rem)] font-black leading-none text-accent-text" aria-label="Elapsed time">
          {fmtClock(now - shift.startTs)}
        </span>
        <span className="text-sm font-bold text-ink-2">
          Shift length <span className="num text-ink">{fmtDuration(shiftLengthMin(shift, now))}</span> after breaks
        </span>
        <span className="max-w-full truncate text-sm font-bold text-ink-2">{shift.platforms.join(' · ') || 'No platform selected'}</span>
      </div>
      <button
        type="button"
        onClick={onEnd}
        className="flex min-h-16 w-full items-center justify-center gap-2 rounded-2xl bg-end text-2xl font-black text-on-end active:opacity-85"
      >
        <Square size={22} strokeWidth={3} fill="currentColor" /> End shift
      </button>
      <div className="rounded-2xl bg-tile p-2">
        <BreakStepper minutes={shift.breakMin} onBump={(d) => bump(shift.id, d)} />
      </div>
      <button type="button" onClick={onOdo} className="flex w-full items-center justify-between rounded-2xl bg-tile px-4 py-3 text-left active:opacity-85">
        <span className="text-xs font-bold text-ink-2">Start odometer</span>
        <span className="num text-lg font-black">
          {num(odo)} <span className="text-sm text-ink-2">{unit}</span>
        </span>
      </button>
    </section>
  )
}

/* --------------------------- Metrics card -------------------------- */

function PeriodSummary({ vehicle }: { vehicle: Vehicle }) {
  const shifts = useStore((s) => s.shifts)
  const txns = useStore((s) => s.txns)
  const { rate, unit } = useStore((s) => s.settings)
  const [range, setRange] = useState<'week' | 'month' | 'year'>('week')
  const now = useNow(30_000)
  const ledger = useMemo(() => buildLedger(vehicle, shifts), [vehicle, shifts])
  const period: Period = range === 'year' ? yearPeriod(now) : periodFor(range, now)
  const t = mileTotals(ledger, period, now)
  const real = moneyTotals(txns, vehicle.id, period)
  // Accepted offers stand in for earnings on app days with none entered yet.
  const offers = useOffers()
  const est = offerEstimate(offers, shifts, txns, vehicle.id, period, now)
  const m = { ...real, income: real.income + est.amount, net: real.net + est.amount }
  const goals = useStore((s) => s.goals)
  const goalsOn = useStore((s) => s.settings.goalsOn ?? true)
  const prog = goalsOn ? goalProgress(goals, period, now, { earn: m.income, net: m.net }) : { earn: null, net: null }
  // With a goal, a number's color says whether it's on pace; without one, net is the green hero.
  const netCls = prog.net ? STATUS_CLS[prog.net.status] : m.net < 0 ? 'text-stop-text' : 'text-accent-text'
  const earnCls = prog.earn ? STATUS_CLS[prog.earn.status] : 'text-ink'
  return (
    <section className="space-y-3">
      <div>
        <Segmented
          label="Metrics period"
          value={range}
          onChange={setRange}
          options={[
            { value: 'week', label: 'Weekly' },
            { value: 'month', label: 'Monthly' },
            { value: 'year', label: 'This Year' },
          ]}
        />
      </div>
      <div className="rounded-2xl bg-tile p-4">
        <TileLabel text="Net earnings" line={prog.net} />
        <div className="mt-1 flex items-end justify-between gap-3">
          <div>
            <div className={cx('num text-[2.75rem] leading-none', netCls)}>
              <Money value={m.net} />
            </div>
            <GoalLine line={prog.net} />
          </div>
          <div className="shrink-0 space-y-1 text-right text-xs font-bold text-ink-2">
            <div>
              <span className="num text-base text-ink">{t.shiftCount}</span> {t.shiftCount === 1 ? 'shift' : 'shifts'}
            </div>
            {t.business > 0 && (
              <div>
                <span className="num text-base text-ink">{money(m.net / t.business)}</span> / {unit}
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-tile p-4">
          <TileLabel text="Earnings" line={prog.earn} />
          <div className={cx('num mt-1 text-3xl', earnCls)}>
            <Money value={m.income} />
          </div>
          <GoalLine line={prog.earn} />
          {est.amount > 0 && (
            <div className="num mt-0.5 text-xs text-ink-2" style={{ fontWeight: 500 }}>
              incl. {money(est.amount)} est.
            </div>
          )}
        </div>
        <div className="rounded-2xl bg-tile p-4">
          <div className="text-xs font-bold text-ink-2">Expenses</div>
          <div className="num mt-1 text-3xl text-stop-text">
            <Money value={m.expense} />
          </div>
        </div>
        <div className="rounded-2xl bg-tile p-4">
          <div className="text-xs font-bold text-ink-2">Business miles</div>
          <div className="num mt-1 text-3xl">
            {num(t.business)}
            <span className="unit ml-1">{unit}</span>
          </div>
        </div>
        <div className="rounded-2xl bg-tile p-4">
          <div className="text-xs font-bold text-ink-2">Est. tax write-off</div>
          <div className="num mt-1 text-3xl text-accent-text">
            <Money value={t.business * rate} />
          </div>
        </div>
      </div>
      <p className="px-1 text-xs font-bold text-ink-2">{period.mode === 'week' ? weekLabel(period) : period.label}</p>
      {est.amount > 0 && (
        <p className="px-1 text-xs font-semibold text-ink-2">
          Earnings include <span className="num text-ink">{money(est.amount)}</span> estimated from {est.rides} accepted {est.rides === 1 ? 'ride' : 'rides'} on days with no earnings entered yet. Tips aren't counted. The real total replaces it once you import or add that day's earnings.
        </p>
      )}
    </section>
  )
}

/* -------------------------- Platform grid -------------------------- */

/** `bare` is kept for callers; the grid has no card around it in either case now. */
export function PlatformGrid({ locked }: { locked?: boolean; bare?: boolean }) {
  const platforms = useStore((s) => s.platforms)
  const { togglePlatform, setAllPlatforms, addPlatform, removePlatform } = useStore.getState()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [color, setColor] = useState(SWATCHES[6])
  const [err, setErr] = useState<string | null>(null)
  const allOn = platforms.length > 0 && platforms.every((p) => p.active)

  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-black">{locked ? 'Apps for next shift' : 'Apps for this shift'}</h2>
        <button
          type="button"
          onClick={() => setAllPlatforms(!allOn)}
          aria-pressed={allOn}
          className={cx('inline-flex min-h-12 items-center gap-1.5 rounded-xl px-3 text-sm font-extrabold', allOn ? 'bg-bg-2 text-accent-text' : 'text-ink-2')}
        >
          <CheckCheck size={18} strokeWidth={3} /> Select all
        </button>
      </div>
      {locked && <p className="mt-1 text-xs font-bold text-ink-2">Changes apply to your next shift.</p>}
      <div className="mt-2 grid grid-cols-2 gap-2">
        {platforms.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={p.active}
            onClick={() => togglePlatform(p.id)}
            className={cx(
              'flex min-h-14 items-center gap-2 rounded-xl px-3 text-left text-sm font-extrabold transition-colors',
              p.active ? 'bg-bg-2 text-ink' : 'bg-tile text-ink-2',
            )}
            style={{ boxShadow: `inset 4px 0 0 ${p.color === '#000000' ? 'var(--color-ink)' : p.color}` }}
          >
            <span className={cx('grid size-6 shrink-0 place-items-center rounded-md', p.active ? 'bg-accent text-on-accent' : 'border-2 border-line')}>
              {p.active && <Check size={16} strokeWidth={4} />}
            </span>
            <span className="truncate">{p.name}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="flex min-h-14 items-center justify-center gap-1 rounded-xl border-2 border-dashed border-line text-sm font-extrabold text-ink-2 active:bg-tile"
        >
          <Plus size={18} strokeWidth={3} /> Add
        </button>
      </div>
    </>
  )

  return (
    <>
      <div>{body}</div>
      <Sheet
        open={adding}
        onClose={() => setAdding(false)}
        title="Add custom platform"
        footer={
          <Btn
            tone="amber"
            className="w-full"
            onClick={() => {
              const e = addPlatform(name, color)
              setErr(e)
              if (!e) {
                setName('')
                setAdding(false)
              }
            }}
          >
            <Plus size={20} strokeWidth={3} /> Add platform
          </Btn>
        }
      >
        <Field label="Platform name">
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Shipt, Roadie, Veho" maxLength={24} />
        </Field>
        <Field label="Color">
          <Swatches value={color} onChange={setColor} />
        </Field>
        <ErrorText>{err}</ErrorText>
        {platforms.some((p) => !p.builtin) && (
          <div>
            <div className="mb-1 text-xs font-extrabold uppercase tracking-wide text-ink-2">Your custom platforms</div>
            <ul className="space-y-2">
              {platforms.filter((p) => !p.builtin).map((p) => (
                <li key={p.id} className="flex items-center gap-2 rounded-xl border-2 border-ink p-1 pl-3">
                  <span className="size-4 rounded-full border-2 border-ink" style={{ background: p.color }} />
                  <span className="flex-1 truncate font-extrabold">{p.name}</span>
                  <button type="button" aria-label={`Remove ${p.name}`} onClick={() => removePlatform(p.id)} className="grid size-12 place-items-center rounded-lg text-stop-text active:bg-stop-soft">
                    <Trash2 size={20} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Sheet>
    </>
  )
}

/* ---------------------------- Odometer sheet ----------------------- */

function OdoSheet({ mode, setMode, vehicle, active }: { mode: OdoMode | null; setMode: (m: OdoMode | null) => void; vehicle: Vehicle; active?: Shift }) {
  const shifts = useStore((s) => s.shifts)
  const { rate, unit } = useStore((s) => s.settings)
  const { startShift, endShift, setOdoReading, bumpBreak } = useStore.getState()
  const now = useNow(1000)
  const odo = currentOdo(vehicle, shifts)
  const floor = chainFloor(vehicle, shifts)
  const [val, setVal] = useState('')
  const [notes, setNotes] = useState('')
  const [photo, setPhoto] = useState<string>()
  const [err, setErr] = useState<string | null>(null)
  // True until the driver types: the last reading is shown as a hint that the first digit replaces.
  const [fresh, setFresh] = useState(true)
  const [when, setWhen] = useState<'now' | 'earlier'>('now')
  const [startAt, setStartAt] = useState('')

  useEffect(() => {
    if (mode) {
      setVal(String(odo))
      setFresh(true)
      setWhen('now')
      setStartAt(toLocalInput(Date.now()))
      setNotes(active?.notes ?? '')
      setPhoto(undefined)
      setErr(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  const n = val === '' ? NaN : Number(val)
  const ending = !!active && mode !== null
  const close = () => setMode(null)
  const start = () => {
    if (when === 'now') return done(startShift(vehicle.id, n, photo), 'Shift started — drive safe')
    const ts = new Date(startAt).getTime()
    if (!Number.isFinite(ts)) return setErr('Pick the time you went online.')
    done(startShift(vehicle.id, n, photo, ts), `Shift started from ${fmtTime(ts)}`)
  }
  const done = (e: string | null, msg: string) => {
    setErr(e)
    if (!e) {
      toast(msg)
      close()
    }
  }

  const delta = Number.isFinite(n) ? n - (ending ? active.startOdo : floor) : NaN
  const title = ending ? 'End Shift' : mode === 'start' ? 'Start Shift' : 'Odometer'

  return (
    <Sheet
      open={mode !== null}
      onClose={close}
      title={title}
      footer={
        ending ? (
          <Btn tone="end" big className="w-full" disabled={!Number.isFinite(n)} onClick={() => done(endShift(active.id, n, notes.trim(), photo), `Shift saved · ${num(n - active.startOdo)} ${unit} logged`)}>
            <Flag size={22} strokeWidth={3} /> End Shift &amp; Save
          </Btn>
        ) : (
          <>
            <Btn tone="accent" big className="w-full" disabled={!Number.isFinite(n)} onClick={start}>
              <Play size={22} strokeWidth={3} fill="currentColor" /> Start shift at {Number.isFinite(n) ? num(n) : '—'}
            </Btn>
            {mode === 'check' && (
              <Btn className="w-full" disabled={!Number.isFinite(n) || n === odo} onClick={() => done(setOdoReading(vehicle.id, n), 'Odometer updated')}>
                <Gauge size={20} strokeWidth={2.5} /> Update odometer only
              </Btn>
            )}
          </>
        )
      }
    >
      <div className="flex flex-col items-center gap-2">
        <span className="text-xs font-extrabold uppercase tracking-widest text-ink-2">{ending ? 'End odometer reading' : 'Odometer reading'}</span>
        <OdometerDrum value={Number.isFinite(n) ? n : 0} size="sm" dim={fresh} />
        <p className="num min-h-5 text-center text-sm font-extrabold" aria-live="polite">
          {fresh ? (
            <span className="text-ink-2">Last reading shown — just type the new one</span>
          ) : !Number.isFinite(delta) ? (
            <span className="text-ink-2">Enter the reading on your dash</span>
          ) : delta < 0 ? (
            <span className="text-stop-text">
              Below {ending ? 'shift start' : 'last logged reading'} ({num(ending ? active.startOdo : floor)})
            </span>
          ) : ending ? (
            <span className="text-go-text">
              {num(delta)} business {unit} · {money(delta * rate)} write-off
            </span>
          ) : delta === 0 ? (
            <span className="text-ink-2">No personal {unit} since last entry</span>
          ) : (
            <span className="text-ink-2">
              +{num(delta)} {unit} auto-logged as Personal
            </span>
          )}
        </p>
      </div>

      <Keypad value={val} fresh={fresh} onChange={(x) => (setVal(x), setFresh(false), setErr(null))} />

      {!ending && (
        <div className="space-y-2">
          <Segmented
            label="Shift start time"
            value={when}
            onChange={(w) => (setWhen(w), setErr(null))}
            options={[
              { value: 'now', label: 'Start now' },
              { value: 'earlier', label: 'Earlier start time' },
            ]}
          />
          {when === 'earlier' && (
            <Field label="When did you go online?" hint="For when you forgot to start the shift. It can't be in the future.">
              <input type="datetime-local" className={inputCls} value={startAt} max={toLocalInput(now)} onChange={(e) => (setStartAt(e.target.value), setErr(null))} />
            </Field>
          )}
        </div>
      )}
      {!ending && <PlatformGrid />}
      <ErrorText>{err}</ErrorText>

      {ending && (
        <>
          <div className="rounded-xl border-2 border-ink p-3">
            <BreakStepper minutes={active.breakMin} onBump={(d) => bumpBreak(active.id, d)} />
            <div className="mt-2 flex items-center justify-between border-t-2 border-dashed border-line pt-2 text-sm font-bold">
              <span className="text-ink-2">
                Elapsed <span className="num">{fmtDuration(grossMinutes(active, now))}</span>
              </span>
              <span className="num text-base font-black">Shift Length: {fmtDuration(shiftLengthMin(active, now))}</span>
            </div>
          </div>
          <Field label="Notes">
            <textarea className={cx(inputCls, 'py-2')} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional — surge, zones, anything worth remembering" maxLength={280} />
          </Field>
        </>
      )}
      <PhotoInput value={photo} onChange={setPhoto} />
    </Sheet>
  )
}
