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
      return proposal('reflow', current, { ...current, allocations: planAll(current, settings) }, [], settings);
    case 'urgent-job':
      return proposeUrgentJob(current, change.job, settings);
    case 'interruption':
      return proposeInterruption(current, change.designerId, change.day, change.hours, settings);
    case 'holiday':
      return proposeHoliday(current, change.office, change.day, settings);
  }
}

// An Interruption takes hours off one Designer's day.
function proposeInterruption(current: Schedule, designerId: string, day: Day, hours: number, settings: PlanningSettings): Proposal {
  if (!current.designers.some((d) => d.id === designerId)) throw new Error(`Unknown Designer "${designerId}"`);
  checkDay(current, day);
  if (!(hours > 0)) throw new Error('An Interruption needs a positive number of hours');
  const name = namesOf(current, new Set([designerId]));
  const byDay = current.interruptions[designerId] ?? {};
  const next: Schedule = {
    ...current,
    interruptions: { ...current.interruptions, [designerId]: { ...byDay, [day]: (byDay[day] ?? 0) + hours } },
  };
  const what = `${name}'s ${hours}h Interruption on ${current.calendar.days[day]}`;
  return proposeLessCapacity(current, next, new Set([designerId]), what, settings);
}

// A regional public holiday closes the day for every Designer in the office, so it touches them all.
function proposeHoliday(current: Schedule, office: string, day: Day, settings: PlanningSettings): Proposal {
  checkDay(current, day);
  const days = current.calendar.holidays[office] ?? [];
  const date = current.calendar.days[day];
  if (days.includes(day)) throw new Error(`${date} is already a public holiday for the ${office} office`);
  const next: Schedule = {
    ...current,
    calendar: { ...current.calendar, holidays: { ...current.calendar.holidays, [office]: [...days, day] } },
  };
  const touched = new Set(current.designers.filter((d) => d.office === office).map((d) => d.id));
  return proposeLessCapacity(current, next, touched, `A public holiday for the ${office} office on ${date}`, settings);
}

// Less capacity fits when every touched Designer's days still hold what is planned on them: nothing moves.
// Otherwise it's a reflow that re-plans the touched Designers.
function proposeLessCapacity(
  current: Schedule, next: Schedule, touched: Set<string>, what: string, settings: PlanningSettings,
): Proposal {
  const over = overbooked(next, next.allocations).filter((k) => touched.has(k.designerId));
  if (!over.length) {
    return proposal('fits', current, next, [`${what} leaves room for everything already planned that day.`], settings);
  }
  const opening = `${what} leaves less time than is planned that day, so this reflow re-plans ${namesOf(current, touched)}'s `
    + 'days. Everyone else\'s own work stays where it is.';
  const replanned: Schedule = { ...next, allocations: planTouched(next, touched, settings) };
  return proposal('reflow', current, replanned, [opening, ...rippleNotes(current, replanned, touched)], settings);
}

function checkDay(s: Schedule, day: Day): void {
  if (!Number.isInteger(day) || day < 0 || day >= s.calendar.days.length) throw new Error(`Day ${day} is outside the planning window`);
}

// Designer-days planned beyond their capacity.
function overbooked(s: Schedule, allocations: Allocation[]): { designerId: string; day: Day }[] {
  const over: { designerId: string; day: Day }[] = [];
  for (const [k, hours] of ledgerOf(allocations)) {
    const [designerId, day] = k.split('|');
    if (hours > capacityOf(s, designerId, Number(day)) + EPS) over.push({ designerId, day: Number(day) });
  }
  return over;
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
    const note = `"${job.title}" fits into free time without moving anything already planned.`;
    return proposal('fits', current, fitted, [note], settings);
  }
  const touched = new Set([job.designerId]);
  const next: Schedule = { ...withJob, allocations: planTouched(withJob, touched, settings) };
  const opening = `"${job.title}" doesn't fit into free time before its deadline, so this reflow re-plans `
    + `${namesOf(current, touched)}'s days. Everyone else's own work stays where it is.`;
  return proposal('reflow', current, next, [opening, ...rippleNotes(current, next, touched)], settings);
}

// Touched-only ripple: only the touched Designers' days are re-planned, and everyone else's allocations stay
// where they are. A touched Designer's Jobs are planned again in full, with their QC blocks going into their
// Reviewers' free time. The QC blocks a touched Designer does for other Jobs are placed again, after those Jobs'
// production, which stays put. Everything is placed in priority order. Jobs in progress stay put too, unless urgent
// work may pre-empt them, or their days no longer hold them.
function planTouched(s: Schedule, touched: Set<string>, settings: PlanningSettings): Allocation[] {
  const { fixed, released } = pinned(s, settings);
  const active = activeJobs(s).filter((j) => !fixed.has(j.id));
  const replanned = new Set(active.filter((j) => touched.has(j.designerId)).map((j) => j.id));
  const qcMoved = new Set(active.filter((j) => !replanned.has(j.id) && touched.has(j.reviewerId)).map((j) => j.id));
  const kept = s.allocations.filter((a) => !replanned.has(a.jobId) && !(qcMoved.has(a.jobId) && a.kind === 'qc'));
  const used = ledgerOf(kept);
  const moving = active.filter((j) => replanned.has(j.id) || qcMoved.has(j.id));
  const placed = inProgressFirst(s, moving, released, settings).flatMap((job) =>
    replanned.has(job.id)
      ? place(s, used, job, settings)
      : placeQc(s, used, job, kept.filter((a) => a.jobId === job.id && a.kind === 'production'), settings));
  return [...kept, ...placed];
}

// Jobs in progress whose production is all planned keep their pieces, unless urgent work may pre-empt them.
// One only partly planned is planned again, so the rest of it finds a place. So is one with a piece on a day that
// no longer holds the pieces kept there, such as after an Interruption or a holiday: it is released.
function pinned(s: Schedule, settings: PlanningSettings): { fixed: Set<string>; released: Set<string> } {
  if (settings.preemptInProgress) return { fixed: new Set(), released: new Set() };
  const planned = (job: Job) => total(s.allocations.filter((a) => a.jobId === job.id && a.kind === 'production'));
  const inProgress = activeJobs(s).filter((j) => j.status === 'wip' && planned(j) >= j.remainingHours - EPS).map((j) => j.id);
  const pieces = s.allocations.filter((a) => inProgress.includes(a.jobId));
  const over = new Set(overbooked(s, pieces).map(({ designerId, day }) => key(designerId, day)));
  const released = new Set(pieces.filter((a) => over.has(key(a.designerId, a.day))).map((a) => a.jobId));
  return { fixed: new Set(inProgress.filter((id) => !released.has(id))), released };
}

// Released Jobs in progress go first, so that without pre-emption no other work jumps ahead of them.
function inProgressFirst(s: Schedule, jobs: Job[], released: Set<string>, settings: PlanningSettings): Job[] {
  return [
    ...inPriorityOrder(s, jobs.filter((j) => released.has(j.id)), settings),
    ...inPriorityOrder(s, jobs.filter((j) => !released.has(j.id)), settings),
  ];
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

function proposal(kind: Proposal['kind'], current: Schedule, next: Schedule, notes: string[], settings: PlanningSettings): Proposal {
  return { kind, settings, schedule: next, outcomes: outcomesOf(next), changes: changesBetween(current, next), notes };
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

// Earliest deadline first, or the current plan's order (by the day each Job starts) with urgent Jobs not yet
// planned, such as a new one, at the front, and other Jobs not yet planned at the back. Ties by deadline, then Job id, so the plan is stable.
function inPriorityOrder(s: Schedule, jobs: Job[], settings: PlanningSettings): Job[] {
  if (settings.priority === 'deadline') {
    return [...jobs].sort((a, b) => a.deadline - b.deadline || a.id.localeCompare(b.id));
  }
  const start = new Map<string, Day>();
  for (const a of s.allocations) start.set(a.jobId, Math.min(start.get(a.jobId) ?? Infinity, a.day));
  const rank = (j: Job) => start.get(j.id) ?? (j.urgent ? -1 : Infinity);
  return [...jobs].sort((a, b) => rank(a) - rank(b) || a.deadline - b.deadline || a.id.localeCompare(b.id));
}

type Used = Map<string, number>; // "designer|day" -> hours planned
const key = (designerId: string, day: Day) => designerId + '|' + day;

// Each Job in turn, in priority order. A QC block takes its Job's priority. Jobs in progress keep any pieces
// already planned, unless urgent work may pre-empt them or their days no longer hold them.
function planAll(s: Schedule, settings: PlanningSettings): Allocation[] {
  const { fixed, released } = pinned(s, settings);
  const kept = s.allocations.filter((a) => fixed.has(a.jobId));
  const used = ledgerOf(kept);
  const jobs = inProgressFirst(s, activeJobs(s).filter((j) => !fixed.has(j.id)), released, settings);
  return [...kept, ...jobs.flatMap((job) => place(s, used, job, settings))];
}

// One Job: production on its Designer as soon as possible, split across days where needed, then its QC block
// on its Reviewer from the day production finishes. There is no QC block until all of the production fits.
function place(s: Schedule, used: Used, job: Job, settings: PlanningSettings): Allocation[] {
  const production = fill(s, used, job, 'production', 0, settings.step, settings.contiguous);
  return [...production, ...placeQc(s, used, job, production, settings)];
}

// A Job's QC block on its Reviewer, from the day its production finishes. Nothing until all of the production fits.
function placeQc(s: Schedule, used: Used, job: Job, production: Allocation[], settings: PlanningSettings): Allocation[] {
  if (total(production) < job.remainingHours - EPS) return [];
  return fill(s, used, job, 'qc', lastDay(production)!, QC_STEP, settings.contiguous);
}

function ledgerOf(allocations: Allocation[]): Used {
  const used: Used = new Map();
  for (const a of allocations) used.set(key(a.designerId, a.day), (used.get(key(a.designerId, a.day)) ?? 0) + a.hours);
  return used;
}

// A Job's production on its Designer, or its QC block on its Reviewer, into their free time from a given day on,
// as soon as possible. A contiguous Job, once started, takes time on every working day that has capacity until
// it's done: it starts on the first day from which that works. If no day does, it takes the longest such run and
// the rest stays unplanned, rather than skip a day.
function fill(
  s: Schedule, used: Used, job: Job, kind: Allocation['kind'], from: Day, step: number, contiguous: boolean,
): Allocation[] {
  const designerId = kind === 'qc' ? job.reviewerId : job.designerId;
  const hours = kind === 'qc' ? qcBlockHours(job) : job.remainingHours;
  const run = (start: Day): Allocation[] => {
    const pieces: Allocation[] = [];
    let left = hours;
    for (let day = start; day < s.calendar.days.length && left > EPS; day++) {
      const capacity = capacityOf(s, designerId, day);
      const free = capacity - (used.get(key(designerId, day)) ?? 0);
      const take = left <= free + EPS ? left : roundDown(free, step);
      if (take <= EPS) {
        if (contiguous && pieces.length && capacity > EPS) break;
        continue;
      }
      pieces.push({ jobId: job.id, designerId, day, hours: take, kind });
      left -= take;
    }
    return pieces;
  };
  let pieces = run(from);
  for (let start = from + 1; contiguous && total(pieces) < hours - EPS && start < s.calendar.days.length; start++) {
    const later = run(start);
    if (total(later) > total(pieces) + EPS) pieces = later;
  }
  for (const a of pieces) used.set(key(designerId, a.day), (used.get(key(designerId, a.day)) ?? 0) + a.hours);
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
