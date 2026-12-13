import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'
import { defaultMaint, demoData, emptyData, nextSwatch, uid } from './defaults'
import { DATA_VERSION, upgradeLists } from './migrate'
import { activeShiftOf, adjustBreaks, chainFloor, currentOdo, defaultRate, fmtDate, fmtTime, KM_PER_MI, shiftBounds } from './engine'
import type { AppData, CardPrefs, Category, FuelSplit, GoalAmount, Goals, MaintItem, Platform, PlatformStat, Shift, ThemeMode, Txn, TxnType, Unit, Vehicle } from './types'

/* ----------------------------- toasts ----------------------------- */

interface ToastState {
  toast: { id: number; msg: string; tone: 'ok' | 'err' } | null
  show: (msg: string, tone?: 'ok' | 'err') => void
}
export const useToast = create<ToastState>((set, get) => ({
  toast: null,
  show: (msg, tone = 'ok') => {
    const id = Date.now()
    set({ toast: { id, msg, tone } })
    setTimeout(() => get().toast?.id === id && set({ toast: null }), 3200)
  },
}))
export const toast = (msg: string, tone: 'ok' | 'err' = 'ok') => useToast.getState().show(msg, tone)

/* ----------------------------- storage ---------------------------- */

const safeStorage: StateStorage = {
  getItem: (k) => {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  },
  setItem: (k, v) => {
    try {
      localStorage.setItem(k, v)
    } catch {
      toast('Storage is full — changes are not being saved. Remove proof photos or export a backup.', 'err')
    }
  },
  removeItem: (k) => {
    try {
      localStorage.removeItem(k)
    } catch {
      /* ignore */
    }
  },
}

/* ------------------------------ store ----------------------------- */

type Result = string | null // error message, or null on success

export interface Actions {
  // vehicles
  addVehicle: (v: Omit<Vehicle, 'id'>) => string
  updateVehicle: (id: string, patch: Omit<Vehicle, 'id' | 'odoReading'>) => Result
  deleteVehicle: (id: string) => void
  selectVehicle: (id: string) => void
  setOdoReading: (vehicleId: string, odo: number) => Result
  // shifts
  /** `startedAt` backdates the shift for drivers who forgot to start it; defaults to now. */
  startShift: (vehicleId: string, odo: number, photo?: string, startedAt?: number) => Result
  endShift: (shiftId: string, endOdo: number, notes: string, photo?: string) => Result
  bumpBreak: (shiftId: string, delta: number) => void
  updateShift: (shiftId: string, patch: Partial<Omit<Shift, 'id' | 'vehicleId'>>) => Result
  deleteShift: (shiftId: string) => void
  // platforms
  togglePlatform: (id: string) => void
  setAllPlatforms: (active: boolean) => void
  addPlatform: (name: string, color: string) => Result
  removePlatform: (id: string) => void
  // money
  saveTxn: (t: Omit<Txn, 'id'> & { id?: string }) => void
  deleteTxn: (id: string) => void
  /** Applies a screenshot import: income entries and app stats, replacing earlier imports of the same period. */
  saveImport: (txns: (Omit<Txn, 'id'> & { importKey: string })[], stats: Omit<PlatformStat, 'id' | 'updatedAt'>[], dropKeys: string[]) => void
  deleteStat: (id: string) => void
  setSplitTips: (on: boolean) => void
  setImportHints: (on: boolean) => void
  setKeepImports: (on: boolean) => void
  setFuelSplit: (mode: FuelSplit) => void
  setCardPrefs: (prefs: CardPrefs) => void
  addCategory: (type: TxnType, name: string, color: string) => Result
  /** Returns the pick-list name for `name`, adding it (or showing it again if hidden) when needed. */
  ensureCategory: (type: TxnType, name: string) => string
  toggleCategory: (id: string) => void
  removeCategory: (id: string) => void
  // maintenance
  saveMaint: (m: Omit<MaintItem, 'id'> & { id?: string }) => void
  deleteMaint: (id: string) => void
  justChanged: (id: string) => void
  // settings & data
  setRate: (rate: number) => void
  setUnit: (unit: Unit) => void
  setTheme: (theme: ThemeMode) => void
  setEndReminderH: (hours: number) => void
  setShiftPrompts: (on: boolean, idleMin: number) => void
  setGoalsOn: (on: boolean) => void
  /** Saves goals: undefined/0 amounts clear that goal. */
  saveGoals: (g: { year?: [string, GoalAmount]; month?: [string, GoalAmount]; days?: Record<string, GoalAmount> }) => void
  skipGoalPrompt: (skipKey: string) => void
  finishOnboarding: () => void
  loadDemo: () => void
  clearAll: () => void
  restore: (raw: unknown) => Result
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export const useStore = create<AppData & Actions>()(
  persist(
    (set, get) => ({
      ...emptyData(),

      addVehicle: (v) => {
        const id = uid()
        set((s) => ({
          vehicles: [...s.vehicles, { ...v, id }],
          activeVehicleId: id,
          maint: [...s.maint, ...defaultMaint(id, v.startOdo)],
          isDemo: false,
        }))
        return id
      },
      updateVehicle: (id, patch) => {
        const first = Math.min(...get().shifts.filter((s) => s.vehicleId === id).map((s) => s.startOdo))
        if (patch.startOdo > first) return `Starting odometer can't be above this vehicle's first shift (${first.toLocaleString()}).`
        set((s) => ({ vehicles: s.vehicles.map((v) => (v.id === id ? { ...v, ...patch } : v)) }))
        return null
      },
      deleteVehicle: (id) =>
        set((s) => {
          const vehicles = s.vehicles.filter((v) => v.id !== id)
          return {
            vehicles,
            activeVehicleId: s.activeVehicleId === id ? (vehicles[0]?.id ?? null) : s.activeVehicleId,
            shifts: s.shifts.filter((x) => x.vehicleId !== id),
            txns: s.txns.filter((x) => x.vehicleId !== id),
            maint: s.maint.filter((x) => x.vehicleId !== id),
            stats: (s.stats ?? []).filter((x) => x.vehicleId !== id),
          }
        }),
      selectVehicle: (id) => set({ activeVehicleId: id }),
      setOdoReading: (vehicleId, odo) => {
        const { vehicles, shifts } = get()
        const v = vehicles.find((x) => x.id === vehicleId)
        if (!v) return 'Vehicle not found.'
        if (activeShiftOf(shifts, vehicleId)) return 'End the active shift to record a new reading.'
        const floor = chainFloor(v, shifts)
        if (odo < floor) return `Reading can't be below ${floor.toLocaleString()} — the last logged odometer.`
        set((s) => ({ vehicles: s.vehicles.map((x) => (x.id === vehicleId ? { ...x, odoReading: odo } : x)) }))
        return null
      },

      startShift: (vehicleId, odo, photo, startedAt) => {
        const { vehicles, shifts, platforms } = get()
        const v = vehicles.find((x) => x.id === vehicleId)
        if (!v) return 'Add a vehicle first.'
        if (activeShiftOf(shifts, vehicleId)) return 'A shift is already active for this vehicle.'
        const floor = chainFloor(v, shifts)
        if (odo < floor) return `Start odometer can't be below ${floor.toLocaleString()} — the last logged reading.`
        const now = Date.now()
        const startTs = startedAt ?? now
        if (!Number.isFinite(startTs)) return 'Pick a valid start time.'
        if (startTs > now) return "Start time can't be in the future."
        const lastEnd = Math.max(0, ...shifts.filter((s) => s.vehicleId === vehicleId).map((s) => s.endTs ?? s.startTs))
        if (startTs < lastEnd) return `Start time can't be before your last shift ended (${fmtDate(lastEnd)}, ${fmtTime(lastEnd)}).`
        const shift: Shift = {
          id: uid(),
          vehicleId,
          startOdo: odo,
          endOdo: null,
          startTs,
          endTs: null,
          platforms: platforms.filter((p) => p.active).map((p) => p.name),
          notes: '',
          breakMin: 0,
          breaks: [],
          startPhoto: photo,
        }
        set((s) => ({ shifts: [...s.shifts, shift], isDemo: false }))
        return null
      },
      endShift: (shiftId, endOdo, notes, photo) => {
        const sh = get().shifts.find((s) => s.id === shiftId)
        if (!sh) return 'Shift not found.'
        if (endOdo < sh.startOdo) return `End odometer can't be below the shift start (${sh.startOdo.toLocaleString()}).`
        const endTs = Date.now()
        set((s) => ({
          shifts: s.shifts.map((x) =>
            x.id === shiftId
              ? { ...x, endOdo, endTs, notes, endPhoto: photo ?? x.endPhoto, ...adjustBreaks({ ...x, endTs }, 0, endTs, uid) }
              : x,
          ),
        }))
        return null
      },
      bumpBreak: (shiftId, delta) =>
        set((s) => ({ shifts: s.shifts.map((x) => (x.id === shiftId ? { ...x, ...adjustBreaks(x, delta, Date.now(), uid) } : x)) })),
      updateShift: (shiftId, patch) => {
        const { shifts, vehicles } = get()
        const old = shifts.find((s) => s.id === shiftId)
        const v = vehicles.find((x) => x.id === old?.vehicleId)
        if (!old || !v) return 'Shift not found.'
        const next = { ...old, ...patch }
        const { min, max } = shiftBounds(v, shifts, shiftId)
        if (next.startOdo < min) return `Start odometer can't be below ${min.toLocaleString()} (previous entry in the chain).`
        if (next.endOdo !== null) {
          if (next.endOdo < next.startOdo) return 'End odometer must be at or above the start odometer.'
          if (next.endOdo > max) return `End odometer can't be above ${max.toLocaleString()} (next shift's start).`
        } else if (next.startOdo > max) return `Start odometer can't be above ${max.toLocaleString()}.`
        if (next.endTs !== null && next.endTs < next.startTs) return 'End time must be after the start time.'
        const now = Date.now()
        if (next.startTs > now || (next.endTs ?? 0) > now) return "Shift times can't be in the future."
        const fixed = { ...next, ...adjustBreaks(next, 0, now, uid) }
        set((s) => ({ shifts: s.shifts.map((x) => (x.id === shiftId ? fixed : x)) }))
        return null
      },
      deleteShift: (shiftId) => set((s) => ({ shifts: s.shifts.filter((x) => x.id !== shiftId) })),

      togglePlatform: (id) => set((s) => ({ platforms: s.platforms.map((p) => (p.id === id ? { ...p, active: !p.active } : p)) })),
      setAllPlatforms: (active) => set((s) => ({ platforms: s.platforms.map((p) => ({ ...p, active })) })),
      addPlatform: (name, color) => {
        name = name.trim()
        if (!name) return 'Enter a platform name.'
        if (get().platforms.some((p) => sameName(p.name, name))) return 'That platform already exists.'
        const p: Platform = { id: uid(), name, color, active: true }
        set((s) => ({ platforms: [...s.platforms, p] }))
        return null
      },
      removePlatform: (id) => set((s) => ({ platforms: s.platforms.filter((p) => p.id !== id) })),

      saveTxn: (t) =>
        set((s) => ({
          isDemo: false,
          txns: t.id ? s.txns.map((x) => (x.id === t.id ? { ...t, id: x.id } : x)) : [...s.txns, { ...t, id: uid() }],
        })),
      deleteTxn: (id) => set((s) => ({ txns: s.txns.filter((x) => x.id !== id) })),
      saveImport: (txns, stats, dropKeys) =>
        set((s) => {
          const keys = new Set([...txns.map((t) => t.importKey), ...dropKeys])
          const kept = s.txns.filter((t) => !t.importKey || !keys.has(t.importKey))
          const now = Date.now()
          const merged = [...(s.stats ?? [])]
          for (const st of stats) {
            const i = merged.findIndex((x) => x.vehicleId === st.vehicleId && x.app === st.app && x.period === st.period && x.date === st.date)
            // New values overwrite old ones; fields this import did not see are kept.
            const clean = Object.fromEntries(Object.entries(st).filter(([, v]) => v !== undefined)) as typeof st
            if (i >= 0) merged[i] = { ...merged[i], ...clean, updatedAt: now }
            else merged.push({ ...clean, id: uid(), updatedAt: now })
          }
          return { isDemo: false, txns: [...kept, ...txns.map((t) => ({ ...t, id: uid() }))], stats: merged }
        }),
      deleteStat: (id) => set((s) => ({ stats: (s.stats ?? []).filter((x) => x.id !== id) })),
      setSplitTips: (on) => set((s) => ({ settings: { ...s.settings, splitTips: on } })),
      setImportHints: (on) => set((s) => ({ settings: { ...s.settings, importHints: on } })),
      setKeepImports: (on) => set((s) => ({ settings: { ...s.settings, keepImports: on } })),
      setFuelSplit: (mode) => set((s) => ({ settings: { ...s.settings, fuelSplit: mode } })),
      setCardPrefs: (prefs) => set((s) => ({ settings: { ...s.settings, card: prefs } })),
      addCategory: (type, name, color) => {
        name = name.trim()
        if (!name) return 'Enter a name.'
        if (get().categories.some((c) => c.type === type && sameName(c.name, name))) return 'That option already exists.'
        const c: Category = { id: uid(), type, name, color, hidden: false }
        set((s) => ({ categories: [...s.categories, c] }))
        return null
      },
      ensureCategory: (type, name) => {
        name = name.trim().replace(/\s+/g, ' ')
        const cats = get().categories
        const found = cats.find((c) => c.type === type && sameName(c.name, name))
        if (found) {
          if (found.hidden) set((s) => ({ categories: s.categories.map((c) => (c.id === found.id ? { ...c, hidden: false } : c)) }))
          return found.name
        }
        const c: Category = { id: uid(), type, name, color: nextSwatch(cats.map((x) => x.color)), hidden: false }
        set((s) => ({ categories: [...s.categories, c] }))
        return name
      },
      toggleCategory: (id) => set((s) => ({ categories: s.categories.map((c) => (c.id === id ? { ...c, hidden: !c.hidden } : c)) })),
      removeCategory: (id) => set((s) => ({ categories: s.categories.filter((c) => c.id !== id) })),

      saveMaint: (m) =>
        set((s) => ({
          maint: m.id ? s.maint.map((x) => (x.id === m.id ? { ...m, id: x.id } : x)) : [...s.maint, { ...m, id: uid() }],
        })),
      deleteMaint: (id) => set((s) => ({ maint: s.maint.filter((x) => x.id !== id) })),
      justChanged: (id) =>
        set((s) => {
          const item = s.maint.find((x) => x.id === id)
          const v = s.vehicles.find((x) => x.id === item?.vehicleId)
          if (!item || !v) return {}
          const odo = currentOdo(v, s.shifts)
          return { maint: s.maint.map((x) => (x.id === id ? { ...x, lastServiceOdo: odo } : x)) }
        }),

      setRate: (rate) => set((s) => ({ settings: { ...s.settings, rate } })),
      setUnit: (unit) =>
        set((s) => {
          if (unit === s.settings.unit) return {}
          // Odometer readings stay as entered; only the per-distance rate is converted.
          const r = s.settings.rate
          const converted = r === defaultRate(s.settings.unit) ? defaultRate(unit) : unit === 'km' ? r / KM_PER_MI : r * KM_PER_MI
          return { settings: { ...s.settings, unit, rate: Math.round(converted * 1000) / 1000 } }
        }),
      setTheme: (theme) => set((s) => ({ settings: { ...s.settings, theme } })),
      setEndReminderH: (endReminderH) => set((s) => ({ settings: { ...s.settings, endReminderH } })),
      setShiftPrompts: (shiftPrompts, idleMin) => set((s) => ({ settings: { ...s.settings, shiftPrompts, idleMin } })),
      setGoalsOn: (goalsOn) => set((s) => ({ settings: { ...s.settings, goalsOn } })),
      saveGoals: ({ year, month, days }) =>
        set((s) => {
          const g = s.goals ?? { year: {}, month: {}, day: {}, skipped: [] }
          const clean = (a: GoalAmount): GoalAmount | undefined => {
            const out: GoalAmount = {}
            if ((a.earn ?? 0) > 0) out.earn = Math.round(a.earn! * 100) / 100
            if ((a.net ?? 0) > 0) out.net = Math.round(a.net! * 100) / 100
            return out.earn || out.net ? out : undefined
          }
          const put = (rec: Record<string, GoalAmount>, key: string, a: GoalAmount) => {
            const next = { ...rec }
            const c = clean(a)
            if (c) next[key] = c
            else delete next[key]
            return next
          }
          let day = g.day
          for (const [k, a] of Object.entries(days ?? {})) day = put(day, k, a)
          return {
            goals: {
              ...g,
              year: year ? put(g.year, year[0], year[1]) : g.year,
              month: month ? put(g.month, month[0], month[1]) : g.month,
              day,
            },
          }
        }),
      skipGoalPrompt: (skipKey) =>
        set((s) => {
          const g = s.goals ?? { year: {}, month: {}, day: {}, skipped: [] }
          return g.skipped.includes(skipKey) ? {} : { goals: { ...g, skipped: [...g.skipped, skipKey].slice(-60) } }
        }),
      finishOnboarding: () => set({ onboarded: true }),

      loadDemo: () => set({ ...demoData(), settings: get().settings }),
      clearAll: () => set({ ...emptyData(), settings: get().settings }),
      restore: (raw) => {
        const d = (raw as { data?: Partial<AppData> })?.data ?? (raw as Partial<AppData>)
        if (!d || typeof d !== 'object' || !Array.isArray(d.vehicles) || !Array.isArray(d.shifts)) {
          return 'That file is not a Waypoint backup.'
        }
        const base = emptyData()
        const arr = <T,>(x: T[] | undefined, fallback: T[]) => (Array.isArray(x) ? x : fallback)
        const vehicles = d.vehicles.filter((v) => v && typeof v.id === 'string' && Number.isFinite(v.startOdo))
        const ids = new Set(vehicles.map((v) => v.id))
        // Older backups get the same pick-list upgrade as data saved on the phone.
        const lists = upgradeLists({
          txns: arr(d.txns, []).filter((t) => t && ids.has(t.vehicleId) && Number.isFinite(t.amount)),
          categories: arr(d.categories, base.categories).filter((c) => c && typeof c.name === 'string'),
        })
        set({
          vehicles,
          activeVehicleId: ids.has(d.activeVehicleId ?? '') ? d.activeVehicleId! : (vehicles[0]?.id ?? null),
          shifts: d.shifts.filter((s) => s && ids.has(s.vehicleId) && Number.isFinite(s.startOdo) && Number.isFinite(s.startTs)),
          txns: lists.txns,
          maint: arr(d.maint, []).filter((m) => m && ids.has(m.vehicleId)),
          stats: arr(d.stats, []).filter((x) => x && ids.has(x.vehicleId) && typeof x.date === 'string'),
          platforms: arr(d.platforms, base.platforms),
          categories: lists.categories,
          settings: { ...base.settings, ...(d.settings ?? {}) },
          goals: cleanGoals(d.goals),
          onboarded: vehicles.length > 0,
          isDemo: false,
        })
        return null
      },
    }),
    {
      name: 'waypoint-v1',
      version: DATA_VERSION,
      storage: createJSONStorage(() => safeStorage),
      // Runs once on the phone when data saved by an older build is loaded. Only adds and hides.
      migrate: (persisted, version) => {
        const d = persisted as Partial<AppData>
        if (version >= 2 || !d || !Array.isArray(d.categories) || !Array.isArray(d.txns)) return persisted as AppData & Actions
        return upgradeLists({ ...d, categories: d.categories, txns: d.txns }) as unknown as AppData & Actions
      },
    },
  ),
)

/** Plain serialisable snapshot of the persisted data (no actions). */
export function snapshot(): AppData {
  const s = useStore.getState()
  const { vehicles, activeVehicleId, shifts, platforms, txns, categories, maint, stats, settings, goals, onboarded, isDemo } = s
  return { vehicles, activeVehicleId, shifts, platforms, txns, categories, maint, stats: stats ?? [], settings, goals, onboarded, isDemo }
}

/** Goals from a backup: keeps only well-formed entries; older backups have none. */
function cleanGoals(raw: unknown): Goals {
  const out: Goals = { year: {}, month: {}, day: {}, skipped: [] }
  if (!raw || typeof raw !== 'object') return out
  const r = raw as Partial<Goals>
  for (const k of ['year', 'month', 'day'] as const) {
    const rec = r[k]
    if (!rec || typeof rec !== 'object') continue
    for (const [key, a] of Object.entries(rec)) {
      if (!a || typeof a !== 'object') continue
      const v: GoalAmount = {}
      if (Number.isFinite(a.earn) && a.earn! > 0) v.earn = a.earn
      if (Number.isFinite(a.net) && a.net! > 0) v.net = a.net
      if (v.earn || v.net) out[k][key] = v
    }
  }
  if (Array.isArray(r.skipped)) out.skipped = r.skipped.filter((x) => typeof x === 'string')
  return out
}

export const useVehicle = (): Vehicle | undefined =>
  useStore((s) => s.vehicles.find((v) => v.id === s.activeVehicleId) ?? s.vehicles[0])

/** Re-renders every `ms` with the current time. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}
