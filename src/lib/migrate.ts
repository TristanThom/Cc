import { DEFAULT_CATEGORIES, RETIRED_CATEGORIES, uid } from './defaults'
import type { Category, Txn } from './types'

/** Version of the saved data and of backup files. 2 = the income and expense pick lists of Dec 2026. */
export const DATA_VERSION = 2

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/**
 * Brings saved data or a backup up to the current pick lists. It only adds and hides; nothing
 * is deleted, so every past entry keeps its label. Safe to run more than once.
 *
 * - "Fuel / Gas" becomes "Gas", on the option and on past expenses (fuel is still recognised).
 * - Missing default options (Insurance, Tolls, Parking, …) are added.
 * - Old built-in options no longer in the defaults stay, but are hidden when no entry uses them,
 *   and can now be deleted like any custom option.
 */
export function upgradeLists<T extends { categories: Category[]; txns: Txn[] }>(d: T): T {
  let categories = d.categories.map((c) => ({ ...c }))
  let txns = d.txns

  const hasGas = categories.some((c) => c.type === 'expense' && same(c.name, 'Gas'))
  const oldFuel = categories.find((c) => c.type === 'expense' && same(c.name, 'Fuel / Gas'))
  if (oldFuel) {
    if (hasGas) categories = categories.filter((c) => c !== oldFuel)
    else oldFuel.name = 'Gas'
  }
  if (txns.some((t) => t.type === 'expense' && same(t.category, 'Fuel / Gas'))) {
    txns = txns.map((t) => (t.type === 'expense' && same(t.category, 'Fuel / Gas') ? { ...t, category: 'Gas' } : t))
  }

  for (const [type, name, color] of DEFAULT_CATEGORIES) {
    if (!categories.some((c) => c.type === type && same(c.name, name))) categories.push({ id: uid(), type, name, color, hidden: false, builtin: true })
  }

  for (const c of categories) {
    if (!c.builtin || !RETIRED_CATEGORIES.some((n) => same(n, c.name))) continue
    c.builtin = false
    if (!txns.some((t) => t.type === c.type && same(t.category, c.name))) c.hidden = true
  }

  return { ...d, categories, txns }
}
