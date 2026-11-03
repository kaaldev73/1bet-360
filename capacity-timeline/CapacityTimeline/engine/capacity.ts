import type { Day, Schedule } from './types';

// Production capacity on a day: zero on leave and on regional public holidays for the Designer's office,
// otherwise the Designer's Production capacity less logged Interruptions.
export function capacityOf(s: Schedule, designerId: string, day: Day): number {
  const designer = s.designers.find((d) => d.id === designerId);
  if (!designer) throw new Error(`Unknown Designer "${designerId}"`);
  if ((s.leave[designerId] ?? []).includes(day)) return 0;
  if ((s.calendar.holidays[designer.office] ?? []).includes(day)) return 0;
  return Math.max(0, designer.productionCapacity - (s.interruptions[designerId]?.[day] ?? 0));
}

export interface Utilization {
  designers: Record<string, number>; // Designer id -> share of Production capacity planned, 0..1
  divisions: Record<string, number>; // Division name -> the same, across its Designers
}

// Planned hours as a share of Production capacity over the whole planning window.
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
