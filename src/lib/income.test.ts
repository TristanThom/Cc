import { describe, expect, it } from 'vitest'
import { periodFor } from './engine'
import { hoursSummary, manualStats, parseOnline } from './hours'
import { DATA_VERSION, upgradeLists } from './migrate'
import { isFuel } from './receipt'
import { useStore } from './store'
import type { Category, PlatformStat, Txn } from './types'

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime()

/* A backup as the app exported it before this change (version 1, old default pick lists). */
const oldCat = (type: Category['type'], name: string, extra: Partial<Category> = {}): Category => ({ id: 'c-' + name, type, name, color: '#000000', hidden: false, builtin: true, ...extra })
const oldCategories = (): Category[] => [
  oldCat('income', 'Uber'),
  oldCat('income', 'Lyft'),
  oldCat('income', 'DoorDash'),
  oldCat('income', 'Instacart'),
  oldCat('income', 'Tips / Cash'),
  oldCat('income', 'Bonus / Quest'),
  oldCat('expense', 'Fuel / Gas'),
  oldCat('expense', 'Maintenance'),
  oldCat('expense', 'Tolls / Parking'),
  oldCat('expense', 'Car Wash'),
  oldCat('expense', 'Tires / Brakes'),
  { id: 'c-mine', type: 'expense', name: 'Phone plan', color: '#2563EB', hidden: false },
]
const txn = (id: string, type: Txn['type'], category: string, amount: number, extra: Partial<Txn> = {}): Txn => ({ id, vehicleId: 'v1', type, category, amount, ts: at(2026, 11, 10, 18), note: '', ...extra })
const oldTxns = (): Txn[] => [
  txn('t1', 'income', 'Uber', 180.5),
  txn('t2', 'income', 'Tips / Cash', 20),
  txn('t3', 'expense', 'Fuel / Gas', 41.2, { gallons: 12.1 }),
  txn('t4', 'expense', 'Tolls / Parking', 6),
  txn('t5', 'expense', 'Phone plan', 45),
]
const v1Backup = () => ({
  app: 'Waypoint',
  version: 1,
  exportedAt: '2026-11-20T12:00:00.000Z',
  data: {
    vehicles: [{ id: 'v1', year: '2021', make: 'Toyota', model: 'Prius', plate: '', startOdo: 1000, odoReading: 1250 }],
    activeVehicleId: 'v1',
    shifts: [{ id: 's1', vehicleId: 'v1', startOdo: 1010, endOdo: 1200, startTs: at(2026, 11, 10, 9), endTs: at(2026, 11, 10, 17), platforms: ['Uber'], notes: 'airport', breakMin: 30, breaks: [] }],
    platforms: [],
    txns: oldTxns(),
    categories: oldCategories(),
    maint: [],
    stats: [],
    settings: { rate: 0.7, unit: 'mi', theme: 'dark' },
    onboarded: true,
    isDemo: false,
  },
})
const names = (cs: Category[], type: Category['type'], visible = false) => cs.filter((c) => c.type === type && (!visible || !c.hidden)).map((c) => c.name)

describe('pick-list upgrade (data version 2)', () => {
  it('renames Fuel / Gas to Gas on the option and on past expenses, and fuel is still recognised', () => {
    const d = upgradeLists({ categories: oldCategories(), txns: oldTxns() })
    expect(names(d.categories, 'expense')).toContain('Gas')
    expect(names(d.categories, 'expense')).not.toContain('Fuel / Gas')
    const gas = d.txns.find((t) => t.id === 't3')!
    expect(gas.category).toBe('Gas')
    expect(gas.gallons).toBe(12.1)
    expect(isFuel(gas)).toBe(true)
  })
  it('adds the new defaults and keeps every old option and entry', () => {
    const d = upgradeLists({ categories: oldCategories(), txns: oldTxns() })
    for (const n of ['Gas', 'Insurance', 'Maintenance', 'Car Wash', 'Tolls', 'Parking', 'Tolls / Parking', 'Tires / Brakes', 'Phone plan']) expect(names(d.categories, 'expense')).toContain(n)
    for (const n of ['Uber', 'Lyft', 'DoorDash', 'Instacart', 'Tips / Cash', 'Bonus / Quest']) expect(names(d.categories, 'income')).toContain(n)
    expect(d.txns.map((t) => [t.id, t.amount])).toEqual(oldTxns().map((t) => [t.id, t.amount]))
  })
  it('hides old built-in options nothing uses, keeps used ones visible, and lets them be deleted', () => {
    const d = upgradeLists({ categories: oldCategories(), txns: oldTxns() })
    expect(names(d.categories, 'income', true)).toEqual(['Uber', 'Lyft', 'Tips / Cash'])
    expect(names(d.categories, 'expense', true)).toEqual(expect.arrayContaining(['Gas', 'Insurance', 'Tolls', 'Parking', 'Tolls / Parking', 'Phone plan']))
    expect(names(d.categories, 'expense', true)).not.toContain('Tires / Brakes')
    expect(d.categories.find((c) => c.name === 'Tips / Cash')!.builtin).toBe(false)
    expect(d.categories.find((c) => c.name === 'Uber')!.builtin).toBe(true)
  })
  it('is safe to run twice', () => {
    const once = upgradeLists({ categories: oldCategories(), txns: oldTxns() })
    const twice = upgradeLists(once)
    expect(twice.categories.map((c) => [c.type, c.name, c.hidden])).toEqual(once.categories.map((c) => [c.type, c.name, c.hidden]))
  })
  it('runs once on data an older build saved on the phone', () => {
    const migrate = useStore.persist.getOptions().migrate!
    const saved = v1Backup().data
    const up = migrate(saved, 1) as unknown as { categories: Category[]; txns: Txn[]; shifts: unknown[] }
    expect(names(up.categories, 'expense')).toContain('Insurance')
    expect(up.txns.find((t) => t.id === 't3')!.category).toBe('Gas')
    expect(up.shifts).toEqual(saved.shifts)
    expect(migrate(saved, DATA_VERSION)).toBe(saved)
  })
})

describe('JSON backup restore', () => {
  it('loads a version 1 backup with shifts, odometer, money and settings intact', () => {
    const b = v1Backup()
    expect(useStore.getState().restore(b)).toBeNull()
    const s = useStore.getState()
    expect(s.vehicles).toEqual(b.data.vehicles)
    expect(s.shifts).toEqual(b.data.shifts)
    expect(s.txns).toHaveLength(5)
    expect(s.txns.find((t) => t.id === 't3')!.category).toBe('Gas')
    expect(names(s.categories, 'expense')).toEqual(expect.arrayContaining(['Insurance', 'Tolls', 'Parking']))
    expect(s.settings.theme).toBe('dark')
  })
  it('keeps time online from a version 2 backup, and round-trips through export', () => {
    const b = v1Backup()
    b.version = 2
    b.data.txns = [txn('t9', 'income', 'Lyft', 95, { onlineMin: 300 })]
    expect(useStore.getState().restore(b)).toBeNull()
    expect(useStore.getState().txns[0].onlineMin).toBe(300)
    const again = JSON.parse(JSON.stringify({ app: 'Waypoint', version: DATA_VERSION, data: useStore.getState() }))
    expect(useStore.getState().restore(again)).toBeNull()
    expect(useStore.getState().txns[0].onlineMin).toBe(300)
  })
  it('still refuses a file that is not a backup', () => {
    expect(useStore.getState().restore({ hello: 1 })).toBe('That file is not a Waypoint backup.')
  })
})

describe('typed options join the pick list', () => {
  it('adds a new value once, matching case-insensitively, and shows a hidden one again', () => {
    useStore.getState().restore(v1Backup())
    const { ensureCategory } = useStore.getState()
    expect(ensureCategory('income', '  Shipt ')).toBe('Shipt')
    expect(ensureCategory('income', 'shipt')).toBe('Shipt')
    expect(useStore.getState().categories.filter((c) => c.name === 'Shipt')).toHaveLength(1)
    expect(ensureCategory('income', 'doordash')).toBe('DoorDash')
    expect(useStore.getState().categories.find((c) => c.name === 'DoorDash')!.hidden).toBe(false)
    // Income and expense lists are separate.
    expect(ensureCategory('expense', 'Shipt')).toBe('Shipt')
    expect(useStore.getState().categories.filter((c) => c.name === 'Shipt')).toHaveLength(2)
  })
})

describe('time online typed on income', () => {
  const stat = (app: string, period: 'day' | 'week', date: string, extra: Partial<PlatformStat> = {}): PlatformStat => ({ id: app + date, vehicleId: 'v1', app, period, date, updatedAt: 0, ...extra })
  const pay = (app: string, ts: number, amount: number, onlineMin?: number) => txn(app + ts, 'income', app, amount, { ts, onlineMin })
  const week = periodFor('week', at(2026, 11, 11, 12))
  const now = at(2026, 11, 20)

  it('reads 7:45 or 7.75 as minutes', () => {
    expect(parseOnline('7:45')).toBe(465)
    expect(parseOnline('7.75')).toBe(465)
    expect(parseOnline(' ')).toBeNull()
    expect(parseOnline('7:75')).toBeNaN()
    expect(parseOnline('abc')).toBeNaN()
  })
  it('gives each app an online hourly from typed time, adding entries on the same app day', () => {
    const txns = [pay('Uber', at(2026, 11, 10, 14), 60, 120), pay('Uber', at(2026, 11, 11, 1), 40, 60), pay('Lyft', at(2026, 11, 10, 15), 90)]
    const h = hoursSummary([], [], txns, 'v1', week, now)
    expect(h.apps.map((a) => a.app)).toEqual(['Uber'])
    expect(h.apps[0].onlineMin).toBe(180)
    expect(h.apps[0].onlineHourly).toBeCloseTo(100 / 3, 6)
    expect(h.income).toBe(190)
  })
  it('never counts hours twice when screenshot stats cover the same app day or week', () => {
    const txns = [pay('Uber', at(2026, 11, 10, 14), 60, 120), pay('Lyft', at(2026, 11, 10, 15), 90, 200)]
    const stats = [stat('Uber', 'day', '2026-11-10', { earnings: 150, onlineMin: 400 }), stat('Lyft', 'week', '2026-11-09', { earnings: 500, onlineMin: 900 })]
    expect(manualStats(stats, txns, 'v1')).toEqual([])
    const h = hoursSummary(stats, [], txns, 'v1', week, now)
    expect(h.apps.find((a) => a.app === 'Uber')!.onlineMin).toBe(400)
    expect(h.apps.find((a) => a.app === 'Lyft')!.onlineMin).toBe(900)
  })
  it('does not let a typed day hide a weekly screenshot stat for another day', () => {
    const stats = [stat('Lyft', 'week', '2026-11-09', { earnings: 500, onlineMin: 900 })]
    // Typed time on a different app keeps its own row; the Lyft week is untouched.
    const h = hoursSummary(stats, [], [pay('Uber', at(2026, 11, 12, 14), 80, 240)], 'v1', week, now)
    expect(h.apps.find((a) => a.app === 'Lyft')!.onlineMin).toBe(900)
    expect(h.apps.find((a) => a.app === 'Uber')!.onlineMin).toBe(240)
  })
})
