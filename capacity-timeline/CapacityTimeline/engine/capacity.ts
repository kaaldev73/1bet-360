import type { Change, Day, Overtime, Schedule } from './types';

// A Designer works every working day but their leave days and the regional public holidays for their office.
export function isWorking(s: Schedule, designerId: string, day: Day): boolean {
  const designer = s.designers.find((d) => d.id === designerId);
  if (!designer) throw new Error(`Unknown Designer "${designerId}"`);
  return !(s.leave[designerId] ?? []).includes(day) && !(s.calendar.holidays[designer.office] ?? []).includes(day);
}

// Production capacity on a day: zero on days the Designer isn't working, otherwise their Production capacity less
// logged Interruptions, plus approved Overtime.
export function capacityOf(s: Schedule, designerId: string, day: Day): number {
  if (!isWorking(s, designerId, day)) return 0;
  const designer = s.designers.find((d) => d.id === designerId)!;
  return Math.max(0, designer.productionCapacity - (s.interruptions[designerId]?.[day] ?? 0)) + (s.overtime[designerId]?.[day] ?? 0);
}

// The Overtime a change approves: on its own first, then any approved alongside it.
export function overtimeOf(change: Change): Overtime[] {
  const alongside = change.overtime ?? [];
  if (change.type !== 'overtime') return alongside;
  const { designerId, day, hours, jobId } = change;
  return [{ designerId, day, hours, ...(jobId !== undefined && { jobId }) }, ...alongside];
}

// Approved Overtime hours per Designer over the planning window, for those with any.
export function overtimeTotals(s: Schedule): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const [designerId, byDay] of Object.entries(s.overtime)) {
    const hours = Object.values(byDay).reduce((t, h) => t + h, 0);
    if (hours > 0) totals[designerId] = hours;
  }
  return totals;
}

export interface Utilization {
  designers: Record<string, number>; // Designer id -> share of Production capacity planned, 0..1
  divisions: Record<string, number>; // Division name -> the same, across its Designers
}

// Planned hours as a share of capacity, approved Overtime included, over the whole planning window.
export function utilization(s: Schedule): Utilization {
  const planned = new Map<string, number>();
  for (const a of s.allocations) planned.set(a.designerId, (planned.get(a.designerId) ?? 0) + a.hours);
  const totals = new Map<string, { planned: number; capacity: number }>();
  const designers: Record<string, number> = {};
  for (const d of s.designers) {
    const capacity = s.calendar.days.reduce((t, _, day) => t + capacityOf(s, d.id, day), 0);
    const hours = planned.get(d.id) ?? 0;
    designers[d.id] = share(hours, capacity);
    const division = totals.get(d.division) ?? { planned: 0, capacity: 0 };
    totals.set(d.division, { planned: division.planned + hours, capacity: division.capacity + capacity });
  }
  const divisions: Record<string, number> = {};
  for (const [name, t] of totals) divisions[name] = share(t.planned, t.capacity);
  return { designers, divisions };
}

function share(hours: number, capacity: number): number {
  return capacity > 0 ? hours / capacity : 0;
}
