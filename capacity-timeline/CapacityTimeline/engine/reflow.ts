import { capacityOf } from './capacity';
import type { Allocation, AtRiskReason, Change, Day, Job, JobOutcome, PlanningSettings, Proposal, Schedule } from './types';

const EPS = 1e-9;
const QC_FRACTION = 0.15;
const QC_STEP = 0.5; // QC blocks are sized and split in half hours, whatever the split granularity

// 'replan' re-plans every active Job from scratch. Later changes try to fit first.
export function proposeReflow(current: Schedule, change: Change, settings: PlanningSettings): Proposal {
  void change;
  const allocations = planAll(current, settings);
  const schedule: Schedule = { ...current, allocations };
  return { kind: 'reflow', schedule, outcomes: outcomesOf(schedule) };
}

// How each active Job fares under a plan, without changing the plan.
export function outcomesOf(s: Schedule): JobOutcome[] {
  return activeJobs(s).map((j) => outcomeOf(s, j));
}

// A Job's QC block: 15% of its Estimated hours, rounded up to half an hour.
export function qcBlockHours(job: Job): number {
  return Math.max(roundUp(job.estimatedHours * QC_FRACTION, QC_STEP), QC_STEP);
}

function activeJobs(s: Schedule): Job[] {
  return s.jobs.filter((j) => j.remainingHours > EPS);
}

// Earliest deadline first; ties by Job id so the plan is stable.
function byDeadline(jobs: Job[]): Job[] {
  return [...jobs].sort((a, b) => a.deadline - b.deadline || a.id.localeCompare(b.id));
}

type Used = Map<string, number>; // "designer|day" -> hours planned
const key = (designerId: string, day: Day) => designerId + '|' + day;

// Each Job in turn: production on its Designer as soon as possible, split across days where needed,
// then its QC block on its Reviewer from the day production finishes. A QC block takes its Job's priority.
function planAll(s: Schedule, settings: PlanningSettings): Allocation[] {
  const allocations: Allocation[] = [];
  const used: Used = new Map();
  for (const job of byDeadline(activeJobs(s))) {
    const production = fill(s, used, job, 'production', 0, settings.step);
    allocations.push(...production);
    if (total(production) < job.remainingHours - EPS) continue; // no QC block until production fits
    allocations.push(...fill(s, used, job, 'qc', lastDay(production)!, QC_STEP));
  }
  return allocations;
}

// A Job's production on its Designer, or its QC block on its Reviewer, into their free time from a given day on,
// as soon as possible.
function fill(s: Schedule, used: Used, job: Job, kind: Allocation['kind'], from: Day, step: number): Allocation[] {
  const designerId = kind === 'qc' ? job.reviewerId : job.designerId;
  const pieces: Allocation[] = [];
  let left = kind === 'qc' ? qcBlockHours(job) : job.remainingHours;
  for (let day = from; day < s.calendar.days.length && left > EPS; day++) {
    const free = capacityOf(s, designerId, day) - (used.get(key(designerId, day)) ?? 0);
    const take = left <= free + EPS ? left : roundDown(free, step);
    if (take <= EPS) continue;
    pieces.push({ jobId: job.id, designerId, day, hours: take, kind });
    used.set(key(designerId, day), (used.get(key(designerId, day)) ?? 0) + take);
    left -= take;
  }
  return pieces;
}

// A split piece is a whole number of steps; step 0 means any amount.
function roundDown(hours: number, step: number): number {
  return step ? Math.floor(hours / step + EPS) * step : hours;
}

function roundUp(hours: number, step: number): number {
  return Math.ceil(hours / step - EPS) * step;
}

function outcomeOf(s: Schedule, job: Job): JobOutcome {
  const mine = s.allocations.filter((a) => a.jobId === job.id);
  const production = mine.filter((a) => a.kind === 'production');
  const qc = mine.filter((a) => a.kind === 'qc');
  const days = production.map((a) => a.day);
  const finish = lastDay(production);
  const qcFinish = lastDay(qc);
  const unplanned = job.remainingHours - total(production);
  const qcUnplanned = qcBlockHours(job) - total(qc);
  const reasons: AtRiskReason[] = [];
  if (unplanned > EPS) reasons.push({ kind: 'production-unplanned', hours: unplanned });
  else if (finish !== null && finish > job.deadline) reasons.push({ kind: 'production-late' });
  // A QC block can't be planned before production fits, so its own shortfall only counts once production does.
  if (unplanned <= EPS && qcUnplanned > EPS) reasons.push({ kind: 'qc-unplanned', hours: qcUnplanned });
  else if (qcFinish !== null && qcFinish > job.deadline) reasons.push({ kind: 'qc-late' });
  return {
    jobId: job.id,
    designerId: job.designerId,
    finish,
    qcFinish,
    atRisk: reasons.length > 0,
    reasons,
    pieces: new Set(days).size,
  };
}

function lastDay(allocations: Allocation[]): Day | null {
  return allocations.length ? Math.max(...allocations.map((a) => a.day)) : null;
}

function total(allocations: Allocation[]): number {
  return allocations.reduce((t, a) => t + a.hours, 0);
}
