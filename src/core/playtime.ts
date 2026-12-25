import { dayKey, type SaveData } from './store';

/** How long each player has been at it, day by day, for the grown-up corner and the daily limit. */

const KEEP_DAYS = 35;
/** With no taps or keys for this long, nobody is playing (long enough to listen to a conversation or read a story). */
export const IDLE_MS = 2 * 60_000;
const MIN = 60_000;

/** Add playing time that ends now, sharing it out when it began before midnight, and forget days over a month old. */
export function addPlayTime(d: Pick<SaveData, 'days'>, ms: number, now = new Date()): void {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const add = (day: string, t: number): void => { d.days[day] = (d.days[day] ?? 0) + t; };
  const today = Math.min(ms, now.getTime() - midnight.getTime());
  add(dayKey(now), today);
  if (ms > today) add(dayKey(new Date(midnight.getTime() - 1)), ms - today);
  const oldest = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - KEEP_DAYS + 1));
  if (Object.keys(d.days).some((k) => k < oldest)) d.days = Object.fromEntries(Object.entries(d.days).filter(([k]) => k >= oldest));
}

export interface DayTime {
  day: string;
  /** short weekday name */
  label: string;
  minutes: number;
}

/** The last seven days, oldest first, today last. */
export function week(d: Pick<SaveData, 'days'>, now = new Date()): DayTime[] {
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + i);
    const day = dayKey(date);
    return { day, label: date.toLocaleDateString('en', { weekday: 'short' }), minutes: Math.round((d.days[day] ?? 0) / MIN) };
  });
}

export const LIMITS = [0, 15, 30, 45, 60];
export const EXTRA_MINUTES = 10;

type LimitSave = Pick<SaveData, 'days' | 'extra' | 'settings'>;

/** Milliseconds left today, or null when there is no limit. Only young learners have one. */
export function timeLeft(d: LimitSave, day = dayKey()): number | null {
  if (!d.settings.kid || !d.settings.dailyLimit) return null;
  const extra = d.extra.day === day ? d.extra.minutes : 0;
  return Math.max(0, (d.settings.dailyLimit + extra) * MIN - (d.days[day] ?? 0));
}

/** A grown-up allows a little more, today only: ten minutes from now, however far past the limit it is. */
export function allowMore(d: LimitSave, now = Date.now()): void {
  const day = dayKey(new Date(now));
  const played = (d.days[day] ?? 0) / MIN;
  d.extra = { day, minutes: Math.ceil(Math.max(played, d.settings.dailyLimit + (d.extra.day === day ? d.extra.minutes : 0)) + EXTRA_MINUTES - d.settings.dailyLimit) };
}

const DAY = 24 * 60 * MIN;
const BACKUP_EVERY = 30 * DAY;
const SNOOZE = 7 * DAY;
const WORTH_KEEPING = 20;

/** Progress lives only on the device, so once there is something to lose, suggest a backup every month. */
export function backupDue(d: Pick<SaveData, 'backup' | 'stats'>, now = Date.now()): boolean {
  return d.stats.rounds >= WORTH_KEEPING && now - d.backup.at > BACKUP_EVERY && now >= d.backup.later;
}

export function backedUp(d: Pick<SaveData, 'backup'>, now = Date.now()): void {
  d.backup = { at: now, later: 0 };
}

export function remindLater(d: Pick<SaveData, 'backup'>, now = Date.now()): void {
  d.backup.later = now + SNOOZE;
}
