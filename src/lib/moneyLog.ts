import { toDateKey } from './hours'
import type { Txn } from './types'

export type MoneyFilter = 'all' | Txn['type']

/** Entries matching the filter and search text, newest first. */
export function searchTxns(txns: Txn[], filter: MoneyFilter, q: string, dateText: (t: Txn) => string): Txn[] {
  const needle = q.trim().toLowerCase()
  return txns
    .filter((t) => filter === 'all' || t.type === filter)
    .filter((t) => !needle || [t.category, t.note, t.type, t.amount.toFixed(2), dateText(t)].join(' ').toLowerCase().includes(needle))
    .sort((a, b) => b.ts - a.ts)
}

export interface MoneyDay {
  key: string
  ts: number
  net: number
  items: Txn[]
}

/** Groups already-sorted entries by the calendar date they are saved under. */
export function groupByDay(txns: Txn[]): MoneyDay[] {
  const days: MoneyDay[] = []
  for (const t of txns) {
    const key = toDateKey(t.ts)
    let d = days[days.length - 1]
    if (d?.key !== key) days.push((d = { key, ts: t.ts, net: 0, items: [] }))
    d.items.push(t)
    d.net += t.type === 'income' ? t.amount : -t.amount
  }
  return days
}
