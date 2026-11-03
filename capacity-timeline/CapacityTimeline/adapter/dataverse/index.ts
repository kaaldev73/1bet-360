// The Dataverse adapter: turns ONEBET 360 rows into the engine's Schedule, and a Schedule back into rows.
// It holds no planning rules: it reads the plan the Lead last approved and never re-plans it.

import { defaultSettings, overtimeOf } from '../../engine';
import type { Allocation, Change, Day, Designer, Job, JobStatus, Overtime, PlanningSettings, Schedule } from '../../engine';
import type { Confirmation, ScheduleAdapter } from '../index';
import { dateOfDay, dayOfDate, isWorkingDate, windowDays } from './calendar';
import type { PlanningWindow } from './calendar';
import {
  ALLOCATION_KIND, DIVISION, JOB_STATUS, PRIORITY, PROPOSAL_DECISION, PROPOSAL_KIND, QC_SIZE, QC_WHEN, REASSIGN_SCOPE, REWORK,
  SPLIT_STEP, TABLES,
} from './schema';
import type {
  JobRow, OvertimeApprovalRow, PlannedAllocationRow, PlanningSettingsRow, ReflowProposalRow, Rows, RowStore, RowWrite,
} from './schema';

export type { PlanningWindow } from './calendar';
export type { RowSink, RowSource, RowStore } from './schema';
export { webApiStore } from './web-api';

export interface DataverseOptions {
  newId?: () => string; // ids for created rows
}

const DEFAULT_PRODUCTION_CAPACITY = 7;
// Allocation kind choice values back to the engine's kinds.
const KIND_OF = new Map<number, Allocation['kind']>(Object.entries(ALLOCATION_KIND).map(([kind, value]) => [value, kind as Allocation['kind']]));
// The Jobs the timeline loads: those in production, with their QC blocks; those in peer review QC, with the QC block
// still to do; and those in lead review, with nothing planned, which only Rework brings back. Later ones aren't loaded.
const STATUS_VALUE: Record<JobStatus, number> = {
  accepted: JOB_STATUS.accepted, wip: JOB_STATUS.workInProgress, 'peer-qc': JOB_STATUS.peerReviewQc, 'lead-review': JOB_STATUS.leadReview,
};
const STATUS_OF = new Map(Object.entries(STATUS_VALUE).map(([status, value]) => [value, status as JobStatus]));
const SETTINGS_NAME = 'Design Capability'; // the pilot keeps one Planning settings record for the whole Capability
const STEPS: [PlanningSettings['step'], number][] = [[0.5, SPLIT_STEP.half], [1, SPLIT_STEP.whole], [0, SPLIT_STEP.any]];
const STEP_OF = new Map(STEPS.map(([step, value]) => [value, step]));
const STEP_VALUE = new Map(STEPS);
const PRIORITY_OF = new Map<number, PlanningSettings['priority']>(
  Object.entries(PRIORITY).map(([priority, value]) => [value, priority as PlanningSettings['priority']]));
const SCOPE_OF = new Map<number, PlanningSettings['scope']>(
  Object.entries(REASSIGN_SCOPE).map(([scope, value]) => [value, scope as PlanningSettings['scope']]));
const QC_WHEN_OF = new Map<number, PlanningSettings['qcWhen']>(
  Object.entries(QC_WHEN).map(([when, value]) => [value, when as PlanningSettings['qcWhen']]));
const QC_SIZE_OF = new Map<number, PlanningSettings['qcSize']>(
  Object.entries(QC_SIZE).map(([size, value]) => [value, size as PlanningSettings['qcSize']]));
const REWORK_OF = new Map<number, PlanningSettings['rework']>(
  Object.entries(REWORK).map(([rework, value]) => [value, rework as PlanningSettings['rework']]));

export function dataverseAdapter(store: RowStore, window: PlanningWindow, options: DataverseOptions = {}): ScheduleAdapter {
  const { newId = () => crypto.randomUUID() } = options;
  return {
    async load() {
      const loaded = await Promise.all(TABLES.map(async (t) => [t, await store.rows(t)] as const));
      return rowsToSchedule(Object.fromEntries(loaded) as Rows, window);
    },

    // Writes an approved proposal in one commit: the Interruption, holiday or emergency leave it was built for, its
    // new Jobs, the Overtime approved with it, the new Designer or Reviewer of each Job it reassigns or reviews
    // differently, the Critical or Held flags emergency leave sets, the status, remaining hours and Rework of a Job
    // reaching peer review QC or getting Rework, the planned allocations that moved, and the audit record. Of each
    // changed Job's stored pieces, only those that differ from the proposal are deleted, and only the proposal's new
    // pieces are created. If a changed Job's stored pieces are no longer the ones the proposal started from, someone
    // else has changed the plan since, and nothing is written.
    async confirm(confirmation) {
      const { proposal } = confirmation;
      const [stored, skills, jobRows] = await Promise.all([
        store.rows('obt_plannedallocation'), store.rows('obt_skill'), store.rows('obt_job'),
      ]);
      const statusOf = new Map(jobRows.map((r) => [r.obt_jobid, STATUS_OF.get(r.obt_status)]));
      const skillIds = new Map(skills.map((r) => [r.obt_name, r.obt_skillid]));
      const skillId = (name: string) => known(skillIds.get(name), `There's no Skill called "${name}"`);
      const writes: RowWrite[] = changeRows(confirmation.change, window, newId);
      const changed = new Set<string>(); // Designers whose plans this approval changes, for the notification flow
      const progress = progressOf(confirmation);
      if (progress && !proposal.changes.some((c) => c.jobId === progress.jobId)) {
        writes.push({ table: 'obt_job', id: progress.jobId, update: progress.update });
      }
      for (const c of proposal.changes) {
        const job = proposal.schedule.jobs.find((j) => j.id === c.jobId)!;
        const inWindow = stored.filter((r) => r._obt_job_value === c.jobId && dayInWindow(window, r.obt_date) !== null);
        // Pieces left over from an earlier stage were never loaded, so the proposal didn't start from them: they go.
        const leftOver = inWindow.filter((r) => isLeftOver(statusOf.get(c.jobId), rowKind(r)));
        for (const r of leftOver) writes.push({ table: 'obt_plannedallocation', id: r.obt_plannedallocationid });
        const rows = inWindow.filter((r) => !leftOver.includes(r));
        if (!samePieces(rows.map((r) => rowPiece(r, window)), (c.before ?? []).map(pieceOf))) {
          throw new Error(`The plan for "${job.title}" has changed since this proposal was built. Build it again.`);
        }
        if (c.before === null) writes.push({ table: 'obt_job', row: jobRow(job, window, skillId) });
        else if (c.reassigned || c.reviewer || c.leave || progress?.jobId === c.jobId) {
          writes.push({
            table: 'obt_job',
            id: job.id,
            update: {
              ...(c.reassigned && { _obt_designer_value: job.designerId }),
              ...(c.reviewer && { _obt_reviewer_value: job.reviewerId }),
              ...(c.leave === 'critical' && { obt_critical: true, obt_helduntil: null }),
              ...(c.leave === 'held' && { obt_critical: false, obt_helduntil: dateOfDay(window, job.heldUntil!), obt_renegotiate: true }),
              ...(progress?.jobId === c.jobId && progress.update),
            },
          });
        }
        const after = c.after.map(pieceOf);
        const kept = new Set<number>(); // indexes into after of pieces already stored
        for (const r of rows) {
          const match = after.findIndex((piece, i) => !kept.has(i) && piece === rowPiece(r, window));
          if (match >= 0) kept.add(match);
          else {
            writes.push({ table: 'obt_plannedallocation', id: r.obt_plannedallocationid });
            changed.add(r._obt_designer_value);
          }
        }
        c.after.forEach((a, i) => {
          if (kept.has(i)) return;
          writes.push({ table: 'obt_plannedallocation', row: allocationRow(a, window, newId()) });
          changed.add(a.designerId);
        });
      }
      // After the new Jobs, which an approval may be for.
      for (const o of overtimeOf(confirmation.change)) writes.push({ table: 'obt_overtimeapproval', row: overtimeRow(o, window, newId()) });
      writes.push({ table: 'obt_reflowproposal', row: proposalRow(confirmation, window, newId(), 'approved', [...changed].sort()) });
      await store.commit(writes);
    },

    async reject(confirmation) {
      await store.commit([{ table: 'obt_reflowproposal', row: proposalRow(confirmation, window, newId(), 'rejected', []) }]);
    },

    async loadSettings() {
      const record = await settingsRecord(store);
      return record ? rowToSettings(record) : defaultSettings;
    },

    async saveSettings(settings) {
      const record = await settingsRecord(store);
      const columns = settingsColumns(settings);
      await store.commit([record
        ? { table: 'obt_planningsettings', id: record.obt_planningsettingsid, update: columns }
        : { table: 'obt_planningsettings', row: { obt_planningsettingsid: newId(), obt_name: SETTINGS_NAME, ...columns } }]);
    },
  };
}

// The one Planning settings record, if a Lead has saved one.
async function settingsRecord(store: RowStore): Promise<PlanningSettingsRow | null> {
  const rows = await store.rows('obt_planningsettings');
  if (rows.length > 1) throw new Error('There is more than one Planning settings record. Delete all but one.');
  return rows[0] ?? null;
}

function rowToSettings(r: PlanningSettingsRow): PlanningSettings {
  return {
    priority: r.obt_priority === null
      ? defaultSettings.priority
      : known(PRIORITY_OF.get(r.obt_priority), 'Planning settings has an unknown priority order'),
    preemptInProgress: r.obt_preemptinprogress ?? defaultSettings.preemptInProgress,
    step: r.obt_splitstep === null
      ? defaultSettings.step
      : known(STEP_OF.get(r.obt_splitstep), 'Planning settings has an unknown split granularity'),
    contiguous: r.obt_contiguous ?? defaultSettings.contiguous,
    scope: r.obt_reassignscope === null
      ? defaultSettings.scope
      : known(SCOPE_OF.get(r.obt_reassignscope), 'Planning settings has an unknown reassignment scope'),
    qcWhen: r.obt_qcwhen === null
      ? defaultSettings.qcWhen
      : known(QC_WHEN_OF.get(r.obt_qcwhen), 'Planning settings has an unknown QC block timing'),
    qcSize: r.obt_qcsize === null
      ? defaultSettings.qcSize
      : known(QC_SIZE_OF.get(r.obt_qcsize), 'Planning settings has an unknown QC block size'),
    rework: r.obt_rework === null
      ? defaultSettings.rework
      : known(REWORK_OF.get(r.obt_rework), 'Planning settings has an unknown Rework option'),
  };
}

function settingsColumns(s: PlanningSettings): Omit<PlanningSettingsRow, 'obt_planningsettingsid' | 'obt_name'> {
  return {
    obt_priority: PRIORITY[s.priority],
    obt_preemptinprogress: s.preemptInProgress,
    obt_splitstep: STEP_VALUE.get(s.step)!,
    obt_contiguous: s.contiguous,
    obt_reassignscope: REASSIGN_SCOPE[s.scope],
    obt_qcwhen: QC_WHEN[s.qcWhen],
    obt_qcsize: QC_SIZE[s.qcSize],
    obt_rework: REWORK[s.rework],
  };
}

// The Day of a date inside the window, or null for weekends and dates outside it.
function dayInWindow(window: PlanningWindow, iso: string): Day | null {
  const day = dayOfDate(window, iso);
  return isWorkingDate(iso) && day >= 0 && day < window.days ? day : null;
}

// A planned piece as a comparable string, e.g. "asha|3|production|5.5". Hours are compared to the hundredth,
// as Dataverse stores them.
function pieceOf(a: Allocation): string {
  return `${a.designerId}|${a.day}|${a.kind}|${hundredths(a.hours)}`;
}

function rowPiece(r: PlannedAllocationRow, window: PlanningWindow): string {
  return `${r._obt_designer_value}|${dayInWindow(window, r.obt_date)}|${rowKind(r)}|${hundredths(r.obt_hours)}`;
}

function rowKind(r: PlannedAllocationRow): Allocation['kind'] {
  return known(KIND_OF.get(r.obt_kind), `Planned allocation "${r.obt_plannedallocationid}" has an unknown kind`);
}

// A piece left over from an earlier stage of its Job is done: production of a Job in peer review QC, or anything of a
// Job in lead review. It isn't loaded, and approving a proposal that changes the Job deletes it.
function isLeftOver(status: JobStatus | undefined, kind: Allocation['kind']): boolean {
  return status === 'lead-review' || (status === 'peer-qc' && kind === 'production');
}

function hundredths(hours: number): number {
  return Math.round(hours * 100) / 100;
}

function samePieces(a: string[], b: string[]): boolean {
  return a.length === b.length && [...a].sort().join() === [...b].sort().join();
}

function rowsToSchedule(rows: Rows, window: PlanningWindow): Schedule {
  const days = windowDays(window);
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

  // A Job in peer review QC or lead review has no production left, whatever its remaining hours say.
  const jobs: Job[] = rows.obt_job.filter((r) => STATUS_OF.has(r.obt_status)).map((r) => {
    const status = STATUS_OF.get(r.obt_status)!;
    return {
      id: r.obt_jobid,
      title: r.obt_name,
      designerId: r._obt_designer_value,
      reviewerId: r._obt_reviewer_value,
      skill: known(skillName.get(r._obt_skill_value), `Job "${r.obt_name}" needs a Skill that isn't loaded`),
      estimatedHours: r.obt_estimatedhours,
      remainingHours: status === 'accepted' || status === 'wip' ? r.obt_remaininghours : 0,
      deadline: dayOfDate(window, r.obt_deadline),
      status,
      ...(r.obt_urgent ? { urgent: true } : {}),
      ...(r.obt_critical ? { critical: true } : {}),
      ...(r.obt_helduntil ? { heldUntil: dayOfDate(window, r.obt_helduntil) } : {}),
      ...(r.obt_renegotiate ? { renegotiate: true } : {}),
      ...(r.obt_qcblockhours !== null ? { qcHours: r.obt_qcblockhours } : {}),
      ...(r.obt_reworkhours !== null ? { reworkHours: r.obt_reworkhours } : {}),
      ...(r.obt_reworkfirst ? { reworkFirst: true } : {}),
    };
  });
  const statusOf = new Map(jobs.map((j) => [j.id, j.status]));

  const allocations: Allocation[] = [];
  for (const r of rows.obt_plannedallocation) {
    const day = dayInWindow(window, r.obt_date);
    const status = statusOf.get(r._obt_job_value);
    if (status === undefined || day === null) continue;
    const kind = rowKind(r);
    if (isLeftOver(status, kind)) continue;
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
    const day = dayInWindow(window, r.obt_date);
    if (day !== null) holidays[r.obt_office] = [...(holidays[r.obt_office] ?? []), day];
  }

  const interruptions = hoursByDay(rows.obt_interruption, window);
  const overtime = hoursByDay(rows.obt_overtimeapproval, window);

  return { calendar: { days, holidays }, designers, jobs, leave, interruptions, overtime, allocations };
}

// Hours per Designer per working day in the window, adding up the rows for the same day.
function hoursByDay(
  rows: { _obt_designer_value: string; obt_date: string; obt_hours: number }[], window: PlanningWindow,
): Record<string, Record<Day, number>> {
  const byDesigner: Record<string, Record<Day, number>> = {};
  for (const r of rows) {
    const day = dayInWindow(window, r.obt_date);
    if (day === null) continue;
    const byDay = (byDesigner[r._obt_designer_value] ??= {});
    byDay[day] = (byDay[day] ?? 0) + r.obt_hours;
  }
  return byDesigner;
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
    obt_job: s.jobs.map((j) => jobRow(j, window, skillId)),
    obt_plannedallocation: s.allocations.map((a) => allocationRow(a, window, `${a.jobId}-${a.kind}-${a.designerId}-${a.day}`)),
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
    // Approvals are loaded as hours per day, so the Jobs they were for aren't kept.
    obt_overtimeapproval: Object.entries(s.overtime).flatMap(([designerId, byDay]) =>
      Object.entries(byDay).map(([day, hours]) => overtimeRow({ designerId, day: Number(day), hours }, window, `${designerId}-${day}`))),
  };
}

function overtimeRow(o: Overtime, window: PlanningWindow, id: string): OvertimeApprovalRow {
  return {
    obt_overtimeapprovalid: id,
    _obt_designer_value: o.designerId,
    obt_date: dateOfDay(window, o.day),
    obt_hours: o.hours,
    _obt_job_value: o.jobId ?? null,
  };
}

function jobRow(j: Job, window: PlanningWindow, skillId: (name: string) => string): JobRow {
  return {
    obt_jobid: j.id,
    obt_name: j.title,
    _obt_designer_value: j.designerId,
    _obt_reviewer_value: j.reviewerId,
    _obt_skill_value: skillId(j.skill),
    obt_jobtype: null,
    obt_estimatedhours: j.estimatedHours,
    obt_remaininghours: j.remainingHours,
    obt_deadline: dateOfDay(window, j.deadline),
    obt_status: STATUS_VALUE[j.status],
    obt_qcblockhours: j.qcHours ?? null,
    obt_urgent: j.urgent ?? false,
    obt_critical: j.critical ?? false,
    obt_helduntil: j.heldUntil === undefined ? null : dateOfDay(window, j.heldUntil),
    obt_renegotiate: j.renegotiate ?? false,
    obt_reworkhours: j.reworkHours ?? null,
    obt_reworkfirst: j.reworkFirst ?? false,
  };
}

function allocationRow(a: Allocation, window: PlanningWindow, id: string): PlannedAllocationRow {
  return {
    obt_plannedallocationid: id,
    _obt_job_value: a.jobId,
    _obt_designer_value: a.designerId,
    obt_date: dateOfDay(window, a.day),
    obt_hours: a.hours,
    obt_kind: ALLOCATION_KIND[a.kind],
  };
}

const NAME_LENGTH = 100; // a primary name column's default maximum

function proposalRow(
  { change, proposal }: Confirmation,
  window: PlanningWindow,
  id: string,
  decision: keyof typeof PROPOSAL_DECISION,
  changedDesigners: string[],
): ReflowProposalRow {
  const s = proposal.schedule;
  const title = (jobId: string) => s.jobs.find((j) => j.id === jobId)?.title ?? jobId;
  const name = (designerId: string) => s.designers.find((d) => d.id === designerId)?.name ?? designerId;
  // e.g. "Ben: 2026-11-03 5h, 2026-11-04 1h · QC Asha: 2026-11-11 0.5h"
  const describe = (pieces: Allocation[]) => {
    const part = (kind: Allocation['kind']) => {
      const mine = pieces.filter((a) => a.kind === kind);
      return mine.length ? `${name(mine[0].designerId)}: ` + mine.map((a) => `${dateOfDay(window, a.day)} ${a.hours}h`).join(', ') : '';
    };
    const qc = part('qc');
    return [part('production'), qc && `QC ${qc}`].filter(Boolean).join(' · ') || 'nothing planned';
  };
  const lines = proposal.changes.map((c) =>
    `"${title(c.jobId)}": ${c.before === null ? 'new' : describe(c.before)} → ${describe(c.after)}`);
  return {
    obt_reflowproposalid: id,
    obt_name: (changeName(change, s, window) + (change.type !== 'overtime' && change.overtime?.length ? ', with Overtime' : ''))
      .slice(0, NAME_LENGTH),
    obt_kind: PROPOSAL_KIND[proposal.kind],
    obt_decision: PROPOSAL_DECISION[decision],
    obt_change: JSON.stringify(change),
    obt_settings: JSON.stringify(proposal.settings),
    obt_summary: [...lines, ...proposal.notes].join('\n'),
    obt_changeddesigners: JSON.stringify(changedDesigners),
  };
}

function changeName(change: Change, s: Schedule, window: PlanningWindow): string {
  switch (change.type) {
    case 'replan':
      return 'Re-plan every Job';
    case 'urgent-job':
      return `Urgent Job "${change.job.title}"`;
    case 'interruption': {
      const name = s.designers.find((d) => d.id === change.designerId)?.name ?? change.designerId;
      return `Interruption: ${name}, ${change.hours}h on ${dateOfDay(window, change.day)}`;
    }
    case 'holiday':
      return `Public holiday: ${change.office} office on ${dateOfDay(window, change.day)}`;
    case 'overtime': {
      const name = s.designers.find((d) => d.id === change.designerId)?.name ?? change.designerId;
      return `Overtime: ${name}, ${change.hours}h on ${dateOfDay(window, change.day)}`;
    }
    case 'change-reviewer': {
      const title = s.jobs.find((j) => j.id === change.jobId)?.title ?? change.jobId;
      const name = s.designers.find((d) => d.id === change.reviewerId)?.name ?? change.reviewerId;
      return `Reviewer of "${title}": ${name}`;
    }
    case 'leave': {
      const name = s.designers.find((d) => d.id === change.designerId)?.name ?? change.designerId;
      return `Emergency leave: ${name}, ${dateOfDay(window, change.from)} to ${dateOfDay(window, change.to)}`;
    }
    case 'peer-review':
      return `Peer review QC: "${s.jobs.find((j) => j.id === change.jobId)?.title ?? change.jobId}"`;
    case 'rework':
      return `Rework: "${s.jobs.find((j) => j.id === change.jobId)?.title ?? change.jobId}", ${change.hours}h`;
  }
}

// The Job a peer review QC or Rework change moves to its next stage, with the columns that record it. Rework that isn't
// planned leaves the Job as it was.
type Progress = Pick<JobRow, 'obt_status' | 'obt_remaininghours' | 'obt_reworkhours' | 'obt_reworkfirst'>;
function progressOf({ change, proposal }: Confirmation): { jobId: string; update: Progress } | null {
  if (change.type !== 'peer-review' && change.type !== 'rework') return null;
  const job = proposal.schedule.jobs.find((j) => j.id === change.jobId)!;
  if (change.type === 'rework' && job.status !== 'wip') return null;
  return {
    jobId: job.id,
    update: {
      obt_status: STATUS_VALUE[job.status],
      obt_remaininghours: job.remainingHours,
      obt_reworkhours: job.reworkHours ?? null,
      obt_reworkfirst: job.reworkFirst ?? false,
    },
  };
}

// The rows a change adds besides the plan itself: the Interruption, regional public holiday or emergency leave
// the Lead logged.
// A new Job is written with the plan's changes.
function changeRows(change: Change, window: PlanningWindow, newId: () => string): RowWrite[] {
  switch (change.type) {
    case 'replan':
    case 'urgent-job':
    case 'change-reviewer':
    case 'peer-review':
    case 'rework':
    case 'overtime': // with the rest of the Overtime approved, after the new Jobs
      return [];
    case 'interruption':
      return [{
        table: 'obt_interruption',
        row: {
          obt_interruptionid: newId(),
          _obt_designer_value: change.designerId,
          obt_date: dateOfDay(window, change.day),
          obt_hours: change.hours,
        },
      }];
    case 'leave':
      return [{
        table: 'obt_leave',
        row: {
          obt_leaveid: newId(),
          _obt_designer_value: change.designerId,
          obt_startdate: dateOfDay(window, change.from),
          obt_enddate: dateOfDay(window, change.to),
        },
      }];
    case 'holiday':
      return [{
        table: 'obt_publicholiday',
        row: {
          obt_publicholidayid: newId(),
          obt_name: `${change.office} public holiday`,
          obt_office: change.office,
          obt_date: dateOfDay(window, change.day),
        },
      }];
  }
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
