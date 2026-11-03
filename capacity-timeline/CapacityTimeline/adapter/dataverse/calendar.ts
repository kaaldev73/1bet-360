// Working days (Monday to Friday) counted from the start of a planning window, as the engine's Day indexes.

export interface PlanningWindow {
  start: string; // ISO date; the first working day on or after it is Day 0
  days: number; // how many working days the window holds
}

// The window's working days as ISO dates.
export function windowDays(w: PlanningWindow): string[] {
  return Array.from({ length: w.days }, (_, day) => dateOfDay(w, day));
}

// The Day index of a date: negative before the window, past its end after it.
// A weekend date counts as the Friday before, since work due on a weekend must be done by then.
export function dayOfDate(w: PlanningWindow, iso: string): number {
  return weekdaysUpTo(daysSinceEpochMonday(iso)) - firstWeekday(w);
}

// The ISO date of a Day index, inside the window or not.
export function dateOfDay(w: PlanningWindow, day: number): string {
  const count = firstWeekday(w) + day; // weekdays up to and including that day
  const weeks = Math.floor((count - 1) / 5);
  const n = weeks * 7 + (count - 1 - weeks * 5);
  return new Date(EPOCH_MONDAY + n * DAY_MS).toISOString().slice(0, 10);
}

export function isWorkingDate(iso: string): boolean {
  const weekday = new Date(iso.slice(0, 10) + 'T00:00:00Z').getUTCDay();
  return weekday !== 0 && weekday !== 6;
}

const DAY_MS = 86_400_000;
const EPOCH_MONDAY = Date.UTC(1970, 0, 5);

// Weekdays up to and including the window's first working day.
function firstWeekday(w: PlanningWindow): number {
  return weekdaysUpTo(daysSinceEpochMonday(w.start) - 1) + 1;
}

function daysSinceEpochMonday(iso: string): number {
  return Math.round((Date.parse(iso.slice(0, 10) + 'T00:00:00Z') - EPOCH_MONDAY) / DAY_MS);
}

// Monday-to-Friday days from Mon 5 Jan 1970 up to and including day n (counting back for negative n).
function weekdaysUpTo(n: number): number {
  const weeks = Math.floor(n / 7);
  return weeks * 5 + Math.min(n - weeks * 7 + 1, 5);
}
