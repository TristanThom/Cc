import { describe, expect, it } from 'vitest'
import { groupByDay, searchTxns } from './moneyLog'
import type { Txn } from './types'

const t = (id: string, type: Txn['type'], category: string, amount: number, ts: number, note = ''): Txn => ({ id, vehicleId: 'v', type, category, amount, ts, note })
const dec31 = new Date(2026, 11, 31, 12).getTime()
const jan1 = new Date(2027, 0, 1, 12).getTime()
const all = [t('a', 'income', 'Lyft', 601.43, dec31), t('b', 'income', 'Uber', 355.49, jan1), t('c', 'expense', 'Gas', 8.99, dec31 + 1, 'Circle K')]
const none = () => ''

describe('money log', () => {
  it('lists income and expenses together, newest first', () => {
    expect(searchTxns(all, 'all', '', none).map((x) => x.id)).toEqual(['b', 'c', 'a'])
  })
  it('filters by type and searches app, note and amount', () => {
    expect(searchTxns(all, 'expense', '', none).map((x) => x.id)).toEqual(['c'])
    expect(searchTxns(all, 'all', 'circle', none).map((x) => x.id)).toEqual(['c'])
    expect(searchTxns(all, 'all', '355.49', none).map((x) => x.id)).toEqual(['b'])
  })
  it('groups by day with a net for each', () => {
    const d = groupByDay(searchTxns(all, 'all', '', none))
    expect(d.map((x) => [x.key, Math.round(x.net * 100) / 100])).toEqual([['2027-01-01', 355.49], ['2026-12-31', 592.44]])
  })
})
