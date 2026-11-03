import { capacityOf } from './capacity';
import type {
  Allocation, AtRiskReason, Change, Day, Job, JobChange, JobOutcome, PlanningSettings, Proposal, Schedule,
} from './types';

const EPS = 1e-9;
const QC_FRACTION = 0.15;
const QC_STEP = 0.5; // QC blocks are sized and split in half hours, whatever the split granularity

// 'replan' re-plans every active Job from scratch. Other changes first try to fit without moving anything.
// The current schedule is never modified.
export function proposeReflow(current: Schedule, change: Change, settings: PlanningSettings): Proposal {
  switch (change.type) {
    case 'replan':
      return proposal('reflow', current, { ...current, allocations: planAll(current, settings) }, []);
    case 'urgent-job':
      return proposeUrgentJob(current, change.job, settings);
  }
}

// Fit first: the urgent Job and its QC block go into free time, around everything already planned. Since nothing
// else moves, no other Job's outcome can change, so it fits when the new Job itself is on time.
// Until reflows are built, a Job that doesn't fit is shown as it would land, late, and reported as needing one.
function proposeUrgentJob(current: Schedule, job: Job, settings: PlanningSettings): Proposal {
  if (current.jobs.some((j) => j.id === job.id)) throw new Error(`There is already a Job "${job.id}"`);
  if (job.reviewerId === job.designerId) throw new Error('A Job\'s Reviewer can\'t be its own Designer');
  const added: Job = { ...job, urgent: true };
  const placed = place(current, ledgerOf(current.allocations), added, settings);
  const next: Schedule = { ...current, jobs: [...current.jobs, added], allocations: [...current.allocations, ...placed] };
  const fits = !outcomeOf(next, added).atRisk;
  const note = fits
    ? `"${job.title}" fits into free time without moving anything already planned.`
    : `"${job.title}" doesn't fit into free time before its deadline without moving planned work. It needs a reflow.`;
  return proposal(fits ? 'fits' : 'reflow', current, next, [note]);
}

function proposal(kind: Proposal['kind'], current: Schedule, next: Schedule, notes: string[]): Proposal {
  return { kind, schedule: next, outcomes: outcomesOf(next), changes: changesBetween(current, next), notes };
}

// Every active Job whose pieces differ between the two plans, in the order the next schedule lists them.
function changesBetween(current: Schedule, next: Schedule): JobChange[] {
  const existing = new Set(current.jobs.map((j) => j.id));
  const changes: JobChange[] = [];
  for (const job of activeJobs(next)) {
    const before = existing.has(job.id) ? piecesOf(current, job.id) : null;
    const after = piecesOf(next, job.id);
    if (before === null || !samePieces(before, after)) changes.push({ jobId: job.id, before, after });
  }
  return changes;
}

// A Job's pieces: production first, then the QC block, each by day.
function piecesOf(s: Schedule, jobId: string): Allocation[] {
  const order = (a: Allocation) => (a.kind === 'production' ? 0 : 1);
  return s.allocations.filter((a) => a.jobId === jobId).sort((a, b) => order(a) - order(b) || a.day - b.day);
}

function samePieces(a: Allocation[], b: Allocation[]): boolean {
  return a.length === b.length && a.every((x, i) =>
    x.designerId === b[i].designerId && x.day === b[i].day && x.kind === b[i].kind && Math.abs(x.hours - b[i].hours) < EPS);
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

// Each Job in turn, earliest deadline first. A QC block takes its Job's priority.
function planAll(s: Schedule, settings: PlanningSettings): Allocation[] {
  const used: Used = new Map();
  return byDeadline(activeJobs(s)).flatMap((job) => place(s, used, job, settings));
}

// One Job: production on its Designer as soon as possible, split across days where needed, then its QC block
// on its Reviewer from the day production finishes. There is no QC block until all of the production fits.
function place(s: Schedule, used: Used, job: Job, settings: PlanningSettings): Allocation[] {
  const production = fill(s, used, job, 'production', 0, settings.step);
  if (total(production) < job.remainingHours - EPS) return production;
  return [...production, ...fill(s, used, job, 'qc', lastDay(production)!, QC_STEP)];
}

function ledgerOf(allocations: Allocation[]): Used {
  const used: Used = new Map();
  for (const a of allocations) used.set(key(a.designerId, a.day), (used.get(key(a.designerId, a.day)) ?? 0) + a.hours);
  return used;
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
