import { registerPlugin } from '@capacitor/core'
import { useEffect } from 'react'
import { fmtTime } from './engine'
import { upcomingDone } from './goals'
import { isNative } from './native'
import { useStore } from './store'
import type { Shift } from './types'

interface ShiftNotifierPlugin {
  /** remindAt: when to post the "end your shift?" reminder (epoch ms); 0 cancels it. */
  show(o: { startTs: number; breakMin: number; title: string; text: string; remindAt: number }): Promise<{ shown: boolean }>
  clear(): Promise<void>
  configurePrompts(o: { enabled: boolean; idleMin: number }): Promise<void>
  configureGoalPrompts(o: { enabled: boolean; doneKeys: string[] }): Promise<void>
}

/** Defaults for the offer-based shift suggestions. */
export const DEFAULT_IDLE_MIN = 45
export const IDLE_CHOICES = [30, 45, 60, 90] as const

const ShiftNotifier = registerPlugin<ShiftNotifierPlugin>('ShiftNotifier')

/** Used when the driver hasn't picked a reminder length in Settings. */
export const DEFAULT_END_REMINDER_H = 10

/**
 * When the end-shift reminder should fire: once the shift length (elapsed minus breaks)
 * reaches `hours`. Breaks push it later. 0 when the reminder is off.
 */
export function endReminderAt(shift: Pick<Shift, 'startTs' | 'breakMin'>, hours: number) {
  if (!(hours > 0)) return 0
  return shift.startTs + shift.breakMin * 60_000 + hours * 3_600_000
}

/** What the notification should say for a shift, or null when no shift is running. */
export function shiftNotice(shifts: Shift[], vehicleModel: (id: string) => string | undefined, reminderH = DEFAULT_END_REMINDER_H) {
  // With shifts open on several vehicles, show the one started most recently.
  const active = shifts.filter((s) => s.endTs === null).sort((a, b) => b.startTs - a.startTs)[0]
  if (!active) return null
  const parts = [`Since ${fmtTime(active.startTs)}`, active.breakMin > 0 ? `${active.breakMin}m break` : '', active.platforms.join(', ')].filter(Boolean)
  const model = vehicleModel(active.vehicleId)
  return {
    startTs: active.startTs,
    breakMin: active.breakMin,
    title: model ? `Shift active · ${model}` : 'Shift active',
    text: parts.join(' · '),
    remindAt: endReminderAt(active, reminderH),
  }
}

/**
 * Keeps an ongoing notification with a live shift-length timer while a shift is active
 * (Android app only), schedules the end-shift reminder, and removes both when the shift ends.
 */
export function useShiftNotification() {
  const shifts = useStore((s) => s.shifts)
  const vehicles = useStore((s) => s.vehicles)
  const reminderH = useStore((s) => s.settings.endReminderH ?? DEFAULT_END_REMINDER_H)
  const notice = shiftNotice(shifts, (id) => vehicles.find((v) => v.id === id)?.model, reminderH)
  const key = notice ? JSON.stringify(notice) : ''
  useEffect(() => {
    if (!isNative) return
    if (key) ShiftNotifier.show(JSON.parse(key)).catch(() => {})
    else ShiftNotifier.clear().catch(() => {})
  }, [key])

  // Offer-based suggestions run on the phone side even with the app closed; keep its settings in step.
  const prompts = useStore((s) => s.settings.shiftPrompts ?? true)
  const idleMin = useStore((s) => s.settings.idleMin ?? DEFAULT_IDLE_MIN)
  useEffect(() => {
    if (!isNative) return
    ShiftNotifier.configurePrompts({ enabled: prompts, idleMin }).catch(() => {})
  }, [prompts, idleMin])

  // Goal-planning reminders (Sunday, month's end, Dec 31) also run with the app closed.
  // The phone skips any upcoming period that already has goals; the day changing re-sends.
  const goals = useStore((s) => s.goals)
  const goalsOn = useStore((s) => s.settings.goalsOn ?? true)
  const today = new Date().toDateString()
  const doneKeys = upcomingDone(goals, Date.now()).doneKeys.join(',')
  useEffect(() => {
    if (!isNative) return
    ShiftNotifier.configureGoalPrompts({ enabled: goalsOn, doneKeys: doneKeys ? doneKeys.split(',') : [] }).catch(() => {})
  }, [goalsOn, doneKeys, today])
}
