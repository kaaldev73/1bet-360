// The Dataverse adapter: turns ONEBET 360 rows into the engine's Schedule, and a Schedule back into rows.
// It holds no planning rules: it reads the plan the Lead last approved and never re-plans it.

import type { Allocation, Day, Designer, Job, Schedule } from '../../engine';
import type { ScheduleAdapter } from '../index';
import { dateOfDay, dayOfDate, isWorkingDate, windowDays } from './calendar';
import type { PlanningWindow } from './calendar';
import { ALLOCATION_KIND, DIVISION, JOB_STATUS, TABLES } from './schema';
import type { Rows, RowSource } from './schema';

export type { PlanningWindow } from './calendar';
export type { RowSource } from './schema';
export { webApiRows } from './web-api';

const DEFAULT_PRODUCTION_CAPACITY = 7;
// Allocation kind choice values back to the engine's kinds.
const KIND_OF = new Map<number, Allocation['kind']>(Object.entries(ALLOCATION_KIND).map(([kind, value]) => [value, kind as Allocation['kind']]));
// Only Jobs still in production are planned, with their QC blocks. Jobs already in peer review QC wait for ticket 12.
const PRODUCTION_STATUSES = new Set<number>([JOB_STATUS.accepted, JOB_STATUS.workInProgress]);

export function dataverseAdapter(source: RowSource, window: PlanningWindow): ScheduleAdapter {
  return {
    async load() {
      const loaded = await Promise.all(TABLES.map(async (t) => [t, await source.rows(t)] as const));
      return rowsToSchedule(Object.fromEntries(loaded) as Rows, window);
    },
  };
}

function rowsToSchedule(rows: Rows, window: PlanningWindow): Schedule {
  const days = windowDays(window);
  // The Day of a date inside the window, or null for weekends and dates outside it.
  const dayInWindow = (iso: string): Day | null => {
    const day = dayOfDate(window, iso);
    return isWorkingDate(iso) && day >= 0 && day < days.length ? day : null;
  };
  const skillName = new Map(rows.obt_skill.map((r) => [r.obt_skillid, r.obt_name]));

  const designers: Designer[] = rows.obt_designer.map((r) => ({
    id: r.obt_designerid,
    name: r.obt_name,
    division: known(DIVISION[r.obt_division as keyof typeof DIVISION], `Designer "${r.obt_name}" has an unknown Division`),
    office: r.obt_office,
    productionCapacity: r.obt_productioncapacity ?? DEFAULT_PRODUCTION_CAPACITY,
    skills: rows.obt_designer_skill
      .filter((ds) => ds.obt_designerid === r.obt_designerid)
      .map((ds) => known(skillName.get(ds.obt_skillid), `Designer "${r.obt_name}" has a Skill that isn't loaded`)),
  }));

  const jobs: Job[] = rows.obt_job.filter((r) => PRODUCTION_STATUSES.has(r.obt_status)).map((r) => ({
    id: r.obt_jobid,
    title: r.obt_name,
    designerId: r._obt_designer_value,
    reviewerId: r._obt_reviewer_value,
    skill: known(skillName.get(r._obt_skill_value), `Job "${r.obt_name}" needs a Skill that isn't loaded`),
    estimatedHours: r.obt_estimatedhours,
    remainingHours: r.obt_remaininghours,
    deadline: dayOfDate(window, r.obt_deadline),
    status: r.obt_status === JOB_STATUS.workInProgress ? 'wip' : 'accepted',
  }));
  const loaded = new Set(jobs.map((j) => j.id));

  const allocations: Allocation[] = [];
  for (const r of rows.obt_plannedallocation) {
    const day = dayInWindow(r.obt_date);
    if (!loaded.has(r._obt_job_value) || day === null) continue;
    const kind = known(KIND_OF.get(r.obt_kind), `Planned allocation "${r.obt_plannedallocationid}" has an unknown kind`);
    allocations.push({ jobId: r._obt_job_value, designerId: r._obt_designer_value, day, hours: r.obt_hours, kind });
  }

  // Leave, holidays and Interruptions outside the window, or on weekends, don't affect what's shown.
  const leave: Schedule['leave'] = {};
  for (const r of rows.obt_leave) {
    const [from, to] = [r.obt_startdate.slice(0, 10), r.obt_enddate.slice(0, 10)];
    const inside = days.flatMap((iso, day) => (iso >= from && iso <= to ? [day] : []));
    if (inside.length) leave[r._obt_designer_value] = [...(leave[r._obt_designer_value] ?? []), ...inside];
  }

  const holidays: Schedule['calendar']['holidays'] = {};
  for (const r of rows.obt_publicholiday) {
    const day = dayInWindow(r.obt_date);
    if (day !== null) holidays[r.obt_office] = [...(holidays[r.obt_office] ?? []), day];
  }

  const interruptions: Schedule['interruptions'] = {};
  for (const r of rows.obt_interruption) {
    const day = dayInWindow(r.obt_date);
    if (day === null) continue;
    const byDay = (interruptions[r._obt_designer_value] ??= {});
    byDay[day] = (byDay[day] ?? 0) + r.obt_hours;
  }

  return { calendar: { days, holidays }, designers, jobs, leave, interruptions, allocations };
}

// The rows that load back as this Schedule. Row ids are the Schedule's own ids, so seed data built
// from it needs real GUIDs before it's imported.
export function scheduleToRows(s: Schedule, window: PlanningWindow): Rows {
  const date = (day: Day) => dateOfDay(window, day);
  const skillId = (name: string) => `skill-${name}`;
  const skills = [...new Set([...s.designers.flatMap((d) => d.skills), ...s.jobs.map((j) => j.skill)])];

  return {
    obt_designer: s.designers.map((d) => ({
      obt_designerid: d.id,
      obt_name: d.name,
      obt_productioncapacity: d.productionCapacity,
      obt_division: divisionValue(d.division),
      obt_office: d.office,
    })),
    obt_skill: skills.map((name) => ({ obt_skillid: skillId(name), obt_name: name })),
    obt_designer_skill: s.designers.flatMap((d) =>
      d.skills.map((name) => ({ obt_designerid: d.id, obt_skillid: skillId(name) }))),
    obt_job: s.jobs.map((j) => ({
      obt_jobid: j.id,
      obt_name: j.title,
      _obt_designer_value: j.designerId,
      _obt_reviewer_value: j.reviewerId,
      _obt_skill_value: skillId(j.skill),
      obt_jobtype: null,
      obt_estimatedhours: j.estimatedHours,
      obt_remaininghours: j.remainingHours,
      obt_deadline: date(j.deadline),
      obt_status: j.status === 'wip' ? JOB_STATUS.workInProgress : JOB_STATUS.accepted,
      obt_qcblockhours: null,
    })),
    obt_plannedallocation: s.allocations.map((a) => ({
      obt_plannedallocationid: `${a.jobId}-${a.kind}-${a.designerId}-${a.day}`,
      _obt_job_value: a.jobId,
      _obt_designer_value: a.designerId,
      obt_date: date(a.day),
      obt_hours: a.hours,
      obt_kind: ALLOCATION_KIND[a.kind],
    })),
    // One row per run of consecutive working days, so leave over a weekend stays one row.
    obt_leave: Object.entries(s.leave).flatMap(([designerId, days]) =>
      runs(days).map(([from, to]) => ({
        obt_leaveid: `${designerId}-${from}`,
        _obt_designer_value: designerId,
        obt_startdate: date(from),
        obt_enddate: date(to),
      }))),
    obt_publicholiday: Object.entries(s.calendar.holidays).flatMap(([office, days]) =>
      days.map((day) => ({
        obt_publicholidayid: `${office}-${day}`,
        obt_name: `${office} public holiday`,
        obt_office: office,
        obt_date: date(day),
      }))),
    obt_interruption: Object.entries(s.interruptions).flatMap(([designerId, byDay]) =>
      Object.entries(byDay).map(([day, hours]) => ({
        obt_interruptionid: `${designerId}-${day}`,
        _obt_designer_value: designerId,
        obt_date: date(Number(day)),
        obt_hours: hours,
      }))),
  };
}

// A lookup that must have matched. A miss means the rows disagree, so loading stops rather than show a wrong plan.
function known<T>(value: T | undefined, message: string): T {
  if (value === undefined) throw new Error(message);
  return value;
}

function divisionValue(name: string): number {
  const entry = Object.entries(DIVISION).find(([, label]) => label === name);
  if (!entry) throw new Error(`Unknown Division "${name}"`);
  return Number(entry[0]);
}

// Consecutive Days grouped as [first, last] pairs.
function runs(days: Day[]): [Day, Day][] {
  const result: [Day, Day][] = [];
  for (const day of [...days].sort((a, b) => a - b)) {
    const last = result[result.length - 1];
    if (last && last[1] === day - 1) last[1] = day;
    else result.push([day, day]);
  }
  return result;
}
