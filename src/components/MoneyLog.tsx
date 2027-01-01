import { Pencil, Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { fmtDateYear, money, relDate, signedMoney } from '../lib/engine'
import { fmtOnline } from '../lib/hours'
import { groupByDay, searchTxns, type MoneyFilter } from '../lib/moneyLog'
import { useStore } from '../lib/store'
import { TxnSheet } from '../tabs/Income'
import type { Txn, Vehicle } from '../lib/types'
import { Btn, Card, cx, inputCls, Pill, Segmented } from './ui'

const PAGE = 100

/** History's Money section: every income and expense entry, newest first. Tap one to edit or delete it. */
export default function MoneyLog({ vehicle, now }: { vehicle: Vehicle; now: number }) {
  const txns = useStore((s) => s.txns)
  const categories = useStore((s) => s.categories)
  const [filter, setFilter] = useState<MoneyFilter>('all')
  const [q, setQ] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [target, setTarget] = useState<Txn | 'new'>('new')
  const [open, setOpen] = useState(false)
  const [sheetKey, setSheetKey] = useState(0)
  const edit = (t: Txn | 'new') => (setTarget(t), setSheetKey((k) => k + 1), setOpen(true))

  const mine = txns.filter((t) => t.vehicleId === vehicle.id)
  const found = searchTxns(mine, filter, q, (t) => fmtDateYear(t.ts))
  const days = groupByDay(found.slice(0, limit))
  const colorOf = (t: Txn) => categories.find((c) => c.type === t.type && c.name === t.category)?.color ?? (t.type === 'income' ? '#15803D' : '#B91C1C')

  return (
    <>
      <Card className="space-y-3 p-3">
        <Segmented
          label="Money filter"
          value={filter}
          onChange={(f) => (setFilter(f), setLimit(PAGE))}
          options={[
            { value: 'all', label: 'All' },
            { value: 'income', label: 'Income' },
            { value: 'expense', label: 'Expenses' },
          ]}
        />
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <label className="relative block">
            <Search size={18} strokeWidth={3} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-2" />
            <input type="search" className={cx(inputCls, 'pl-10')} placeholder="Search app, type, note…" value={q} onChange={(e) => (setQ(e.target.value), setLimit(PAGE))} aria-label="Search income and expenses" />
          </label>
          <Btn tone="ink" onClick={() => edit('new')}>
            <Plus size={18} strokeWidth={3} /> Add
          </Btn>
        </div>
      </Card>

      {found.length === 0 ? (
        <Card className="p-8 text-center text-sm font-bold text-ink-2">
          {mine.length === 0 ? 'No income or expenses yet. Tap Add, or import earnings on the Income tab.' : 'No entries match these filters.'}
        </Card>
      ) : (
        <>
          <p className="px-1 text-xs font-bold text-ink-2">Tap an entry to edit or delete it.</p>
          <ol className="space-y-3">
            {days.map((d) => (
              <li key={d.key}>
                <Card className="overflow-hidden">
                  <div className="flex items-center justify-between gap-2 border-b-2 border-ink bg-bg-2 px-4 py-2 text-sm font-black">
                    <h3>{relDate(d.ts, now)}</h3>
                    <span className="num">{signedMoney(d.net)}</span>
                  </div>
                  <ul className="divide-y-2 divide-line">
                    {d.items.map((t) => (
                      <li key={t.id}>
                        <button
                          type="button"
                          onClick={() => edit(t)}
                          aria-label={`Edit ${t.category} ${t.type}, ${money(t.amount)}, ${fmtDateYear(t.ts)}`}
                          className="flex min-h-16 w-full items-center gap-3 px-4 py-2 text-left active:bg-bg-2"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-2">
                              <Pill color={colorOf(t)}>{t.category}</Pill>
                              {!!t.onlineMin && <span className="shrink-0 text-xs font-bold text-ink-2">{fmtOnline(t.onlineMin)} online</span>}
                            </span>
                            {t.note && <span className="mt-1 block truncate text-sm font-semibold text-ink-2">{t.note}</span>}
                          </span>
                          <span className={cx('num shrink-0 text-lg font-black', t.type === 'income' ? 'text-go-text' : 'text-stop-text')}>
                            {t.type === 'income' ? '+' : '-'}
                            {money(t.amount)}
                          </span>
                          <Pencil size={18} strokeWidth={2.5} className="shrink-0 text-ink-2" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </Card>
              </li>
            ))}
          </ol>
          {found.length > limit && (
            <Btn className="w-full" onClick={() => setLimit((n) => n + PAGE)}>
              Show older entries
            </Btn>
          )}
        </>
      )}
      <TxnSheet key={sheetKey} open={open} target={target} onClose={() => setOpen(false)} vehicleId={vehicle.id} defaultTs={null} />
    </>
  )
}
