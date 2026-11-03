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
// Otherwise it's a reflow that re-plans only the Job's Designer: see planTouched.
function proposeUrgentJob(current: Schedule, job: Job, settings: PlanningSettings): Proposal {
  if (current.jobs.some((j) => j.id === job.id)) throw new Error(`There is already a Job "${job.id}"`);
  if (job.reviewerId === job.designerId) throw new Error('A Job\'s Reviewer can\'t be its own Designer');
  const added: Job = { ...job, urgent: true };
  const withJob: Schedule = { ...current, jobs: [...current.jobs, added] };
  const fitted: Schedule = {
    ...withJob,
    allocations: [...current.allocations, ...place(withJob, ledgerOf(current.allocations), added, settings)],
  };
  if (!outcomeOf(fitted, added).atRisk) {
    return proposal('fits', current, fitted, [`"${job.title}" fits into free time without moving anything already planned.`]);
  }
  const touched = new Set([job.designerId]);
  const next: Schedule = { ...withJob, allocations: planTouched(withJob, touched, settings) };
  const opening = `"${job.title}" doesn't fit into free time before its deadline, so this reflow re-plans `
    + `${namesOf(current, touched)}'s days. Everyone else's own work stays where it is.`;
  return proposal('reflow', current, next, [opening, ...rippleNotes(current, next, touched)]);
}

// Touched-only ripple: only the touched Designers' days are re-planned, and everyone else's allocations stay
// where they are. A touched Designer's Jobs are planned again in full, with their QC blocks going into their
// Reviewers' free time. The QC blocks a touched Designer does for other Jobs are placed again, after those Jobs'
// production, which stays put. Everything goes in earliest deadline first.
function planTouched(s: Schedule, touched: Set<string>, settings: PlanningSettings): Allocation[] {
  const active = activeJobs(s);
  const replanned = new Set(active.filter((j) => touched.has(j.designerId)).map((j) => j.id));
  const qcMoved = new Set(active.filter((j) => !replanned.has(j.id) && touched.has(j.reviewerId)).map((j) => j.id));
  const kept = s.allocations.filter((a) => !replanned.has(a.jobId) && !(qcMoved.has(a.jobId) && a.kind === 'qc'));
  const used = ledgerOf(kept);
  const placed = byDeadline(active.filter((j) => replanned.has(j.id) || qcMoved.has(j.id))).flatMap((job) =>
    replanned.has(job.id)
      ? place(s, used, job, settings)
      : placeQc(s, used, job, kept.filter((a) => a.jobId === job.id && a.kind === 'production')));
  return [...kept, ...placed];
}

// Plain-English notes on a reflow's side effects: QC blocks landing in a frozen Reviewer's free time, and Jobs
// that are At-risk afterwards.
function rippleNotes(current: Schedule, next: Schedule, touched: Set<string>): string[] {
  const title = (jobId: string) => next.jobs.find((j) => j.id === jobId)!.title;
  const notes: string[] = [];
  const changed = new Set(changesBetween(current, next).map((c) => c.jobId));
  const qcFor = new Map<string, string[]>(); // frozen Reviewer -> changed Jobs whose QC block they now do
  for (const a of next.allocations) {
    if (a.kind !== 'qc' || touched.has(a.designerId) || !changed.has(a.jobId)) continue;
    const jobs = qcFor.get(a.designerId) ?? [];
    if (!jobs.includes(a.jobId)) qcFor.set(a.designerId, [...jobs, a.jobId]);
  }
  for (const [designerId, jobIds] of qcFor) {
    const name = namesOf(next, new Set([designerId]));
    const which = jobIds.length === 1 ? 'block' : 'blocks';
    notes.push(`${name}'s own work doesn't move. The QC ${which} for ${listOf(jobIds.map((id) => `"${title(id)}"`))} `
      + `go${jobIds.length === 1 ? 'es' : ''} into ${name}'s free time.`);
  }
  const wasAtRisk = new Set(outcomesOf(current).filter((o) => o.atRisk).map((o) => o.jobId));
  const known = new Set(current.jobs.map((j) => j.id));
  for (const o of outcomesOf(next).filter((x) => x.atRisk)) {
    if (!known.has(o.jobId)) notes.push(`"${title(o.jobId)}" is still At-risk after the reflow.`);
    else if (!wasAtRisk.has(o.jobId)) notes.push(`"${title(o.jobId)}" was on time, and is At-risk after the reflow.`);
  }
  return notes;
}

function namesOf(s: Schedule, designerIds: Set<string>): string {
  return listOf(s.designers.filter((d) => designerIds.has(d.id)).map((d) => d.name));
}

// "a", "a and b", "a, b and c"
function listOf(items: string[]): string {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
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
  return [...production, ...placeQc(s, used, job, production)];
}

// A Job's QC block on its Reviewer, from the day its production finishes. Nothing until all of the production fits.
function placeQc(s: Schedule, used: Used, job: Job, production: Allocation[]): Allocation[] {
  if (total(production) < job.remainingHours - EPS) return [];
  return fill(s, used, job, 'qc', lastDay(production)!, QC_STEP);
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
