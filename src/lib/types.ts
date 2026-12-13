export type Unit = 'mi' | 'km'

export interface Vehicle {
  id: string
  year: string
  make: string
  model: string
  plate: string
  startOdo: number
  /** Latest manual odometer check made outside a shift. */
  odoReading?: number
}

export interface BreakEntry {
  id: string
  minutes: number
  ts: number
}

export interface Shift {
  id: string
  vehicleId: string
  startOdo: number
  endOdo: number | null
  startTs: number
  endTs: number | null
  platforms: string[] // platform names (snapshot, survives platform deletion)
  notes: string
  breakMin: number
  breaks: BreakEntry[]
  startPhoto?: string
  endPhoto?: string
}

export interface Platform {
  id: string
  name: string
  color: string
  active: boolean
  builtin?: boolean
}

export type TxnType = 'income' | 'expense'

export interface Txn {
  id: string
  vehicleId: string
  type: TxnType
  category: string
  amount: number
  ts: number
  note: string
  /** Set on entries created by a screenshot import, so importing the same period again updates them. */
  importKey?: string
  /** Fuel bought, in gallons, when a receipt showed it. */
  gallons?: number
  /** File name of the receipt photo kept on the phone. */
  receipt?: string
  /**
   * Income only: minutes the driver was online for this payout, typed by hand. Used for the app's
   * online hourly when no screenshot stats cover that app day.
   */
  onlineMin?: number
}

/**
 * What a driver app reported for one of its own days or weeks, read from imported screenshots.
 * `date` is the app's calendar day (or the Monday of the week), as YYYY-MM-DD.
 */
export interface PlatformStat {
  id: string
  vehicleId: string
  app: string
  period: 'day' | 'week'
  date: string
  /** Total the app paid for the period, tips included. */
  earnings?: number
  tips?: number
  tipRides?: number
  onlineMin?: number
  bookedMin?: number
  bookedMi?: number
  trips?: number
  rejected?: number
  updatedAt: number
}

export interface Category {
  id: string
  type: TxnType
  name: string
  color: string
  hidden: boolean
  builtin?: boolean
}

export interface MaintItem {
  id: string
  vehicleId: string
  name: string
  interval: number
  notifyBefore: number
  lastServiceOdo: number
}

export type ThemeMode = 'system' | 'light' | 'dark'

export interface Settings {
  rate: number
  unit: Unit
  /** Missing in data saved before dark mode existed; treated as "system". */
  theme?: ThemeMode
  /** Hours of shift length (breaks taken out) before an "end your shift?" reminder; 0 = off. Missing = 10. */
  endReminderH?: number
  /** Offer tracking suggests starting/ending a shift. Missing = on. */
  shiftPrompts?: boolean
  /** Minutes with no offers during a shift before asking "done driving?". Missing = 45. */
  idleMin?: number
  /** Screenshot imports add tips as their own entry, separate from the platform total. */
  splitTips?: boolean
  /** The import review points out what the screenshots did not include. Off once the driver hides it. */
  importHints?: boolean
  /** Keep a copy of imported screenshots and receipts so the readings can be checked. */
  keepImports?: boolean
  /** How fuel counts as a business cost. Default 'ratio'. */
  fuelSplit?: FuelSplit
  /** The driver's last share-card choices. */
  card?: CardPrefs
}

export interface CardPrefs {
  keys: string[]
  hideDollars: boolean
  tall: boolean
  dark: boolean
}

/**
 * ratio: fuel is shared between business and personal use by the miles driven in the period.
 * business: all fuel counts as a business cost.
 * none: fuel is tracked but left out of business costs.
 */
export type FuelSplit = 'ratio' | 'business' | 'none'

export interface AppData {
  vehicles: Vehicle[]
  activeVehicleId: string | null
  shifts: Shift[]
  platforms: Platform[]
  txns: Txn[]
  categories: Category[]
  maint: MaintItem[]
  stats: PlatformStat[]
  settings: Settings
  onboarded: boolean
  isDemo: boolean
}

export type LedgerEntry =
  | { kind: 'shift'; id: string; shift: Shift; miles: number }
  | {
      kind: 'gap'
      id: string
      startOdo: number
      endOdo: number
      miles: number
      fromTs: number | null
      toTs: number | null
      note: string
    }
