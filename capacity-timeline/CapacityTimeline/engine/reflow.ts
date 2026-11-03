import { capacityOf, isWorking, overtimeOf, overtimeTotals } from './capacity';
import type {
  Allocation, AtRiskReason, Change, Day, Designer, Job, JobChange, JobOutcome, LeaveDecision, LeaveDecisionKind, Overtime, PlanningSettings,
  Proposal, PulledIn, ReviewerSuggestion, Schedule,
} from './types';

const EPS = 1e-9;
const QC_FRACTION = 0.15;
const QC_STEP = 0.5; // QC blocks are sized and split in half hours, whatever the split granularity
const CRITICAL_WITHIN = 2; // working days from the start of emergency leave to a deadline that makes a Job Critical

// 'replan' re-plans every active Job from scratch. Other changes first try to fit without moving anything.
// Reviewer changes the Lead makes alongside a change only move those Jobs' QC blocks. Overtime approved alongside it
// adds to its Designer's capacity, and a reflow re-plans their days to use it.
// The current schedule is never modified.
export function proposeReflow(current: Schedule, change: Change, settings: PlanningSettings): Proposal {
  const reviewers = { ...change.reviewers };
  const overtime = overtimeOf(change);
  const withAlongside = (s: Schedule) => withOvertime(withReviewers(s, reviewers), overtime);
  let p: Proposal;
  switch (change.type) {
    case 'replan': {
      const next = withAlongside(current);
      p = proposal('reflow', current, { ...next, allocations: planAll(next, reviewerChanged(current, next), settings) }, [], settings);
      break;
    }
    case 'urgent-job':
      p = proposeUrgentJob(current, change.job, withAlongside, settings);
      break;
    case 'interruption':
      p = proposeInterruption(current, withAlongside(current), change.designerId, change.day, change.hours, settings);
      break;
    case 'holiday':
      p = proposeHoliday(current, withAlongside(current), change.office, change.day, settings);
      break;
    case 'change-reviewer':
      p = proposeReviewerChange(current, withReviewers(withAlongside(current), { [change.jobId]: change.reviewerId }), change.jobId, settings);
      break;
    case 'leave':
      p = proposeLeave(current, withAlongside(current), change, settings);
      break;
    case 'peer-review':
      p = proposePeerReview(current, withAlongside(current), change.jobId, settings);
      break;
    case 'rework':
      p = proposeRework(current, withAlongside(current), change.jobId, change.hours, settings);
      break;
    case 'overtime':
      p = reflow(current, withAlongside(current), new Set(), `This reflow re-plans ${namesOf(current, new Set([change.designerId]))}'s days `
        + 'to use the Overtime. Everyone else\'s own work stays where it is.', settings);
      break;
  }
  // The Lead's Reviewer changes alongside the change, on Jobs that were already planned.
  const notes = Object.keys(reviewers).filter((id) => change.type !== 'change-reviewer' || id !== change.jobId).flatMap((id) => {
    const was = current.jobs.find((j) => j.id === id);
    return was && was.reviewerId !== reviewers[id]
      ? [`${namesOf(current, new Set([reviewers[id]]))} reviews "${was.title}" instead of ${namesOf(current, new Set([was.reviewerId]))}.`]
      : [];
  });
  const overtimeNotes = overtime.map((o) => {
    const name = namesOf(current, new Set([o.designerId]));
    const forJob = o.jobId === undefined ? '' : `, for "${p.schedule.jobs.find((j) => j.id === o.jobId)!.title}"`;
    return `${name} has ${o.hours}h Overtime approved on ${current.calendar.days[o.day]}${forJob}. It is for planning: `
      + `${name} is paid for the Overtime logged in Time entries.`;
  });
  // Checked once the change is made, since leave or a holiday it adds may close the day.
  for (const o of overtime.filter((x) => !isWorking(p.schedule, x.designerId, x.day))) {
    const name = namesOf(current, new Set([o.designerId]));
    throw new Error(`${name} isn't working on ${current.calendar.days[o.day]}, so can't work Overtime then`);
  }
  return { ...p, notes: [...notes, ...overtimeNotes, ...p.notes] };
}

// The Lead approves Overtime on a Designer's working day. It adds to that day's capacity.
function withOvertime(s: Schedule, approved: Overtime[]): Schedule {
  if (!approved.length) return s;
  const overtime = { ...s.overtime };
  for (const o of approved) {
    if (!s.designers.some((d) => d.id === o.designerId)) throw new Error(`Unknown Designer "${o.designerId}"`);
    checkDay(s, o.day);
    if (!(o.hours > 0)) throw new Error('Overtime needs a positive number of hours');
    if (o.jobId !== undefined && !s.jobs.some((j) => j.id === o.jobId)) throw new Error(`Unknown Job "${o.jobId}"`);
    const byDay = overtime[o.designerId] ?? {};
    overtime[o.designerId] = { ...byDay, [o.day]: (byDay[o.day] ?? 0) + o.hours };
  }
  return { ...s, overtime };
}

// Designers with more Overtime approved in the next schedule than in the current one.
function overtimeAdded(current: Schedule, next: Schedule): Set<string> {
  return new Set(Object.entries(next.overtime).filter(([designerId, byDay]) =>
    Object.entries(byDay).some(([day, hours]) => hours > (current.overtime[designerId]?.[Number(day)] ?? 0) + EPS)).map(([id]) => id));
}

// The Lead gives Jobs another Reviewer, who must have the Job's Skill and can't be its own Designer.
function withReviewers(s: Schedule, reviewers: Record<string, string>): Schedule {
  if (!Object.keys(reviewers).length) return s;
  for (const [jobId, reviewerId] of Object.entries(reviewers)) {
    const job = s.jobs.find((j) => j.id === jobId);
    if (!job) throw new Error(`Unknown Job "${jobId}"`);
    if (!s.designers.some((d) => d.id === reviewerId)) throw new Error(`Unknown Designer "${reviewerId}"`);
    const name = namesOf(s, new Set([reviewerId]));
    if (reviewerId === job.designerId) throw new Error(`${name} can't review "${job.title}": it's their own Job`);
    if (!s.designers.find((d) => d.id === reviewerId)!.skills.includes(job.skill)) {
      throw new Error(`${name} can't review "${job.title}": they don't have the "${job.skill}" Skill`);
    }
  }
  return { ...s, jobs: s.jobs.map((j) => (reviewers[j.id] ? { ...j, reviewerId: reviewers[j.id] } : j)) };
}

// A Reviewer change on its own fits when the QC block goes into the new Reviewer's free time before the deadline.
// Otherwise it's a reflow that touches no one's own work, so only the pull-in fallback can find the QC block a place.
function proposeReviewerChange(current: Schedule, next: Schedule, jobId: string, settings: PlanningSettings): Proposal {
  const job = next.jobs.find((j) => j.id === jobId)!;
  const was = current.jobs.find((j) => j.id === jobId)!;
  const name = namesOf(next, new Set([job.reviewerId]));
  const fitted = fitIntoFreeTime(current, next, new Set(), settings);
  if (qcOnTime(fitted, reviewerChanged(current, next), settings)) {
    const note = `${name} reviews "${job.title}" instead of ${namesOf(next, new Set([was.reviewerId]))}. `
      + `Its QC block goes into ${name}'s free time, and nothing else moves.`;
    return proposal('fits', current, fitted, [note], settings);
  }
  const opening = `"${job.title}"'s QC block doesn't fit into ${name}'s free time before its deadline, so this reflow `
    + 'finds it a place. Everyone else\'s own work stays where it is.';
  return reflow(current, next, new Set(), opening, settings);
}

// Jobs whose Reviewer the change gives to someone else.
function reviewerChanged(before: Schedule, after: Schedule): Set<string> {
  return new Set(after.jobs.filter((j) => before.jobs.some((b) => b.id === j.id && b.reviewerId !== j.reviewerId)).map((j) => j.id));
}

// Fit first: new Jobs, and the QC blocks of Jobs with a new Reviewer, go into free time around everything else already
// planned, in priority order.
function fitIntoFreeTime(current: Schedule, next: Schedule, added: Set<string>, settings: PlanningSettings): Schedule {
  const newReviewer = reviewerChanged(current, next);
  const kept = next.allocations.filter((a) => !(newReviewer.has(a.jobId) && a.kind === 'qc'));
  const used = ledgerOf(kept);
  const jobs = inPriorityOrder(next, activeJobs(next).filter((j) => added.has(j.id) || newReviewer.has(j.id)), settings);
  const placed = jobs.flatMap((job) => (added.has(job.id)
    ? place(next, used, job, settings)
    : placeQc(next, used, job, kept.filter((a) => a.jobId === job.id && a.kind === 'production'), settings)));
  return { ...next, allocations: [...kept, ...placed] };
}

// None of these Jobs is At-risk because of its QC block.
function qcOnTime(s: Schedule, jobIds: Set<string>, settings: PlanningSettings): boolean {
  return outcomesOf(s, settings).every((o) => !jobIds.has(o.jobId) || !o.reasons.some(isQcReason));
}

function isQcReason(r: AtRiskReason): boolean {
  return r.kind === 'qc-late' || r.kind === 'qc-unplanned';
}

// An Interruption takes hours off one Designer's day.
function proposeInterruption(
  current: Schedule, base: Schedule, designerId: string, day: Day, hours: number, settings: PlanningSettings,
): Proposal {
  if (!current.designers.some((d) => d.id === designerId)) throw new Error(`Unknown Designer "${designerId}"`);
  checkDay(current, day);
  if (!(hours > 0)) throw new Error('An Interruption needs a positive number of hours');
  const name = namesOf(current, new Set([designerId]));
  const byDay = current.interruptions[designerId] ?? {};
  const next: Schedule = {
    ...base,
    interruptions: { ...current.interruptions, [designerId]: { ...byDay, [day]: (byDay[day] ?? 0) + hours } },
  };
  const what = `${name}'s ${hours}h Interruption on ${current.calendar.days[day]}`;
  return proposeLessCapacity(current, next, new Set([designerId]), what, settings);
}

// A regional public holiday closes the day for every Designer in the office, so it touches them all.
function proposeHoliday(current: Schedule, base: Schedule, office: string, day: Day, settings: PlanningSettings): Proposal {
  checkDay(current, day);
  const days = current.calendar.holidays[office] ?? [];
  const date = current.calendar.days[day];
  if (days.includes(day)) throw new Error(`${date} is already a public holiday for the ${office} office`);
  const next: Schedule = {
    ...base,
    calendar: { ...current.calendar, holidays: { ...current.calendar.holidays, [office]: [...days, day] } },
  };
  const touched = new Set(current.designers.filter((d) => d.office === office).map((d) => d.id));
  return proposeLessCapacity(current, next, touched, `A public holiday for the ${office} office on ${date}`, settings);
}

// Less capacity fits when every touched Designer's days still hold what is planned on them: nothing moves, but for
// the QC blocks of Jobs with a new Reviewer, which must be on time in free time. Otherwise it's a reflow that re-plans
// the touched Designers.
function proposeLessCapacity(
  current: Schedule, next: Schedule, touched: Set<string>, what: string, settings: PlanningSettings,
): Proposal {
  const fitted = fitIntoFreeTime(current, next, new Set(), settings);
  const over = overbooked(fitted, fitted.allocations).filter((k) => touched.has(k.designerId));
  if (!over.length && qcOnTime(fitted, reviewerChanged(current, next), settings)) {
    return proposal('fits', current, fitted, [`${what} leaves room for everything already planned that day.`], settings);
  }
  const opening = `${what} leaves less time than is planned that day, so this reflow re-plans ${namesOf(current, touched)}'s `
    + 'days. Everyone else\'s own work stays where it is.';
  return reflow(current, next, touched, opening, settings);
}

// A Job in production reaches peer review QC: its production is done, and its QC block is confirmed where it was
// planned, if all of it is there on its Reviewer by the deadline, or else placed into the Reviewer's free time. That
// fits when the Job is on time. Otherwise it's a reflow that re-plans the Job's Designer, whose days the production
// leaves, and the pull-in fallback finds the QC block a place.
function proposePeerReview(current: Schedule, base: Schedule, jobId: string, settings: PlanningSettings): Proposal {
  const was = jobOf(base, jobId);
  if (was.status === 'peer-qc') throw new Error(`"${was.title}" is already in peer review QC`);
  if (was.status === 'lead-review') throw new Error(`"${was.title}" is already in lead review`);
  const job: Job = { ...was, status: 'peer-qc', remainingHours: 0 };
  delete job.reworkFirst;
  const qc = base.allocations.filter((a) => a.jobId === jobId && a.kind === 'qc');
  const confirmed = qc.length > 0 && qc.every((a) => a.designerId === job.reviewerId)
    && Math.abs(total(qc) - qcBlockHours(job, settings)) < EPS && lastDay(qc)! <= job.deadline;
  const next: Schedule = {
    ...base,
    jobs: base.jobs.map((j) => (j.id === jobId ? job : j)),
    allocations: base.allocations.filter((a) => a.jobId !== jobId || (confirmed && a.kind === 'qc')),
  };
  const reviewer = namesOf(next, new Set([job.reviewerId]));
  const fitted = fitIntoFreeTime(current, next, confirmed ? new Set() : new Set([jobId]), settings);
  if (!outcomeOf(fitted, job, settings).atRisk && qcOnTime(fitted, reviewerChanged(current, next), settings)) {
    const note = `"${job.title}" is in peer review QC. Its QC block `
      + (confirmed ? `stays where it was planned on ${reviewer}` : `goes into ${reviewer}'s free time`) + ', and nothing else moves.';
    return proposal('fits', current, fitted, [note], settings);
  }
  const touched = new Set([job.designerId]);
  const opening = `"${job.title}" is in peer review QC, and its QC block doesn't fit into ${reviewer}'s free time before its `
    + `deadline, so this reflow re-plans ${namesOf(next, touched)}'s days. Everyone else's own work stays where it is.`;
  return reflow(current, next, touched, opening, settings);
}

// A Job fails peer review QC or lead review, and the Lead enters the Rework hours. Unless Rework isn't planned, the Job
// goes back to work in progress on the same Designer, and the failed review's QC block gives way to a new one. It
// first tries to fit into free time. Otherwise it's a reflow that re-plans the Designer, queued by deadline, or, at the
// front, the Designer and the Reviewer, ahead of their work in progress.
function proposeRework(current: Schedule, base: Schedule, jobId: string, hours: number, settings: PlanningSettings): Proposal {
  const was = jobOf(base, jobId);
  if (!(hours > 0)) throw new Error('Rework needs a positive number of hours');
  if (was.status !== 'peer-qc' && was.status !== 'lead-review') {
    throw new Error(`"${was.title}" is still in production: only a Job that failed peer review QC or lead review gets Rework`);
  }
  if (settings.rework === 'unplanned') {
    const note = `Rework on "${was.title}" is not planned: its ${hours}h will only show up in Time entries, eating into slack.`;
    return proposal('fits', current, fitIntoFreeTime(current, base, new Set(), settings), [note], settings);
  }
  const job: Job = {
    ...was, status: 'wip', remainingHours: hours, reworkHours: (was.reworkHours ?? 0) + hours,
    ...(settings.rework === 'front' && { reworkFirst: true }),
  };
  const next: Schedule = {
    ...base,
    jobs: base.jobs.map((j) => (j.id === jobId ? job : j)),
    allocations: base.allocations.filter((a) => a.jobId !== jobId),
  };
  const designer = namesOf(next, new Set([job.designerId]));
  const fitted = fitIntoFreeTime(current, next, new Set([jobId]), settings);
  if (!outcomeOf(fitted, job, settings).atRisk && qcOnTime(fitted, reviewerChanged(current, next), settings)) {
    const qc = qcBlockHours(job, settings) > EPS ? `, with a new QC block on ${namesOf(next, new Set([job.reviewerId]))}` : '';
    const note = `Rework on "${job.title}": ${hours}h goes back to ${designer}${qc}. `
      + 'It fits into free time without moving anything already planned.';
    return proposal('fits', current, fitted, [note], settings);
  }
  const atFront = settings.rework === 'front';
  const touched = new Set(atFront ? [job.designerId, job.reviewerId] : [job.designerId]);
  const opening = `Rework on "${job.title}" `
    + (atFront ? 'jumps to the front of the queue' : `doesn't fit into ${designer}'s free time before its deadline`)
    + `, so this reflow re-plans ${namesOf(next, touched)}'s days. Everyone else's own work stays where it is.`;
  return reflow(current, next, touched, opening, settings);
}

function jobOf(s: Schedule, jobId: string): Job {
  const job = s.jobs.find((j) => j.id === jobId);
  if (!job) throw new Error(`Unknown Job "${jobId}"`);
  return job;
}

// The absent Designer's active Jobs with production planned inside the leave, or with a deadline inside it.
export function jobsAffectedByLeave(s: Schedule, designerId: string, from: Day, to: Day): Job[] {
  const inside = (day: Day) => day >= from && day <= to;
  return activeJobs(s).filter((j) => j.designerId === designerId
    && (inside(j.deadline) || s.allocations.some((a) => a.jobId === j.id && a.kind === 'production' && inside(a.day))));
}

// Critical when the Job's deadline is within 2 working days of the leave starting, otherwise Held.
export function suggestLeaveDecision(job: Job, from: Day): LeaveDecisionKind {
  return job.deadline - from <= CRITICAL_WITHIN ? 'critical' : 'held';
}

// Emergency leave closes the Designer's days, so it touches them. Each affected Job is Critical or Held, as suggested
// unless the Lead decided otherwise: a Critical Job may go to someone else, even in progress; a Held Job waits for the
// Designer's return, and its deadline is flagged for renegotiation. With no Job affected and nothing planned in the
// leave, it fits.
function proposeLeave(
  current: Schedule, base: Schedule, change: Extract<Change, { type: 'leave' }>, settings: PlanningSettings,
): Proposal {
  const { designerId, from, to, decisions = {} } = change;
  if (!current.designers.some((d) => d.id === designerId)) throw new Error(`Unknown Designer "${designerId}"`);
  checkDay(current, from);
  checkDay(current, to);
  if (to < from) throw new Error('Leave can\'t end before it starts');
  const affected = jobsAffectedByLeave(current, designerId, from, to);
  for (const jobId of Object.keys(decisions)) {
    if (!affected.some((j) => j.id === jobId)) throw new Error(`The leave doesn't affect "${jobId}"`);
  }
  const decided = new Map(affected.map((j) => [j.id, decisions[j.id] ?? suggestLeaveDecision(j, from)]));
  const returnDay = to + 1;
  const days = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const next: Schedule = {
    ...base,
    leave: { ...current.leave, [designerId]: [...new Set([...(current.leave[designerId] ?? []), ...days])].sort((a, b) => a - b) },
    // A Job is Critical or Held, not both: the latest decision replaces an earlier leave's. Its deadline stays flagged.
    jobs: base.jobs.map((j) => {
      const decision = decided.get(j.id);
      if (decision === 'critical') return { ...j, critical: true, heldUntil: undefined };
      return decision === 'held' ? { ...j, critical: undefined, heldUntil: returnDay, renegotiate: true } : j;
    }),
  };
  const name = namesOf(current, new Set([designerId]));
  const date = (day: Day) => current.calendar.days[day] ?? 'after the planning window';
  const what = `${name}'s emergency leave from ${date(from)} to ${date(to)}`;
  const touched = new Set([designerId]);
  if (!affected.length) {
    const fitted = fitIntoFreeTime(current, next, new Set(), settings);
    const over = overbooked(fitted, fitted.allocations).filter((k) => touched.has(k.designerId));
    if (!over.length && qcOnTime(fitted, reviewerChanged(current, next), settings)) {
      return proposal('fits', current, fitted, [`${what} leaves room for everything already planned.`], settings);
    }
  }
  // The QC blocks the absent Designer was due to do while away, unless the Lead gave them another Reviewer.
  const reviewedWhileAway = new Set(current.allocations
    .filter((a) => a.kind === 'qc' && a.designerId === designerId && a.day >= from && a.day <= to)
    .map((a) => a.jobId)
    .filter((id) => next.jobs.find((j) => j.id === id)!.reviewerId === designerId));
  const opening = `${what} affects work already planned, so this reflow re-plans ${name}'s days. `
    + 'Everyone else\'s own work stays where it is.';
  const p = reflow(current, next, touched, opening, settings, reviewedWhileAway);
  const outcome = new Map(p.outcomes.map((o) => [o.jobId, o]));
  const leaveDecisions: LeaveDecision[] = affected.map((j) => ({
    jobId: j.id, suggested: suggestLeaveDecision(j, from), decision: decided.get(j.id)!, onTime: !outcome.get(j.id)!.atRisk,
  }));
  const title = (jobId: string) => `"${next.jobs.find((j) => j.id === jobId)!.title}"`;
  const heldNotes = leaveDecisions.filter((d) => d.decision === 'held').map((d) => (d.onTime
    ? `${title(d.jobId)} is Held until ${date(returnDay)} and would still make its deadline. `
      + 'It is flagged for deadline renegotiation with the Stakeholder all the same.'
    : `${title(d.jobId)} is Held until ${date(returnDay)}. Its deadline is flagged for renegotiation with the Stakeholder.`));
  const n = reviewedWhileAway.size;
  const qcNotes = n
    ? [`${name} was due to do the QC ${n === 1 ? 'block' : 'blocks'} for ${listOf([...reviewedWhileAway].map(title))} while away. `
      + (n === 1 ? 'It needs another Reviewer, or waits' : 'They need another Reviewer, or wait') + ` for ${name}'s return.`]
    : [];
  // Critical Jobs no one took, still At-risk with the absent Designer.
  const leftBehind = leaveDecisions.filter((d) => d.decision === 'critical' && !d.onTime
    && p.schedule.jobs.find((j) => j.id === d.jobId)!.designerId === designerId);
  const criticalNotes = leftBehind.map((d) => criticalNote(p.schedule, d.jobId, settings));
  return { ...p, leaveDecisions, notes: [p.notes[0], ...heldNotes, ...qcNotes, ...p.notes.slice(1), ...criticalNotes] };
}

// Why a Critical Job stays with its absent Designer, and whether its Reviewer could take it if someone else reviewed it.
function criticalNote(s: Schedule, jobId: string, settings: PlanningSettings): string {
  const job = s.jobs.find((j) => j.id === jobId)!;
  const name = (id: string) => namesOf(s, new Set([id]));
  const stays = `Critical Job "${job.title}" stays with ${name(job.designerId)}: `;
  if (settings.scope === 'designer') return stays + 'the reassignment scope is reshuffle only.';
  const reviewer = s.designers.find((d) => d.id === job.reviewerId)!;
  const couldTake = canTake(s, job, reviewer, settings);
  return stays + 'no one else within the reassignment scope can take it and finish it sooner.' + (couldTake
    ? ` ${reviewer.name} has the "${job.skill}" Skill but is its Reviewer: giving "${job.title}" another Reviewer would free `
      + `${reviewer.name} to take it.`
    : '');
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
// else moves, no other Job's outcome can change, so it fits when the new Job itself is on time, and so is any QC
// block a new Reviewer takes on alongside it.
// Otherwise it's a reflow that re-plans only the Job's Designer: see planTouched.
function proposeUrgentJob(current: Schedule, job: Job, withAlongside: (s: Schedule) => Schedule, settings: PlanningSettings): Proposal {
  if (current.jobs.some((j) => j.id === job.id)) throw new Error(`There is already a Job "${job.id}"`);
  if (job.reviewerId === job.designerId) throw new Error('A Job\'s Reviewer can\'t be its own Designer');
  const withJob = withAlongside({ ...current, jobs: [...current.jobs, { ...job, urgent: true }] });
  const added = withJob.jobs.find((j) => j.id === job.id)!;
  const fitted = fitIntoFreeTime(current, withJob, new Set([job.id]), settings);
  if (!outcomeOf(fitted, added, settings).atRisk && qcOnTime(fitted, reviewerChanged(current, withJob), settings)) {
    const note = `"${job.title}" fits into free time without moving anything already planned.`;
    return proposal('fits', current, fitted, [note], settings);
  }
  const touched = new Set([job.designerId]);
  const opening = `"${job.title}" doesn't fit into free time before its deadline, so this reflow re-plans `
    + `${namesOf(current, touched)}'s days. Everyone else's own work stays where it is.`;
  return reflow(current, withJob, touched, opening, settings);
}

// A reflow with touched-only ripple: see planTouched. The touched Designers are those the change lands on, and those
// with Overtime approved alongside it. If that leaves Jobs At-risk, it reassigns them one at a time while
// that helps (see reassign), and the pull-in fallback re-plans one more Designer at a time (see pullIn).
// Jobs reviewed while away get Reviewer suggestions whatever their outcome: their Reviewer is on leave.
function reflow(
  current: Schedule, next: Schedule, landedOn: Set<string>, opening: string, settings: PlanningSettings,
  reviewedWhileAway = new Set<string>(),
): Proposal {
  // Overtime touches its Designer too, so their days are re-planned to use it.
  const extended = [...overtimeAdded(current, next)].filter((id) => !landedOn.has(id));
  const touched = new Set([...landedOn, ...extended]);
  const overtimeNote = extended.length && landedOn.size
    ? [`${namesOf(next, new Set(extended))}'s days are re-planned too, to use the Overtime.`]
    : [];
  const { schedule, pulledIn } = reassign(next, touched, reviewerChanged(current, next), settings);
  const inPlay = new Set([...touched, ...pulledIn.map((x) => x.designerId)]);
  const title = (jobId: string) => `"${schedule.jobs.find((j) => j.id === jobId)!.title}"`;
  const name = (designerId: string) => namesOf(schedule, new Set([designerId]));
  const moved = movedJobs(next, schedule);
  const moveNotes = [...moved].map((id) =>
    `${title(id)} moves from ${name(designerOf(next, id))} to ${name(designerOf(schedule, id))}, into ${name(designerOf(schedule, id))}'s free time.`);
  const pullInNotes = pulledIn.map((x) => `${name(x.designerId)}'s own work moves too, to keep ${listOf(x.forJobs.map(title))} on time.`);
  const notes = [opening, ...overtimeNote, ...moveNotes, ...pullInNotes, ...rippleNotes(current, schedule, inPlay, settings)];
  const p = proposal('reflow', current, schedule, notes, settings, pulledIn, reviewedWhileAway);
  // A moved Job's pieces always change, since they land on someone else.
  const changes = p.changes.map((c) =>
    (moved.has(c.jobId) ? { ...c, reassigned: { from: designerOf(next, c.jobId), to: designerOf(schedule, c.jobId) } } : c));
  return { ...p, changes };
}

// Reassignment, with the pull-in fallback planned for each move tried: while Jobs are At-risk, give one of them to someone else, if the scope allows it and that leaves fewer
// Jobs At-risk, or less lateness. The best such move is made each time; ties go to the earlier Job, then the earlier
// Designer in the team. A candidate has the Job's Skill, isn't its Reviewer, and is within scope of the Job's own
// Designer's Division. Jobs in progress move only when Critical. Held Jobs never move: they wait for their Designer.
function reassign(
  next: Schedule, touched: Set<string>, newReviewer: Set<string>, settings: PlanningSettings,
): { schedule: Schedule; pulledIn: PulledIn[] } {
  const planned = (s: Schedule) => {
    const { allocations, pulledIn } = pullIn(s, touched, movedJobs(next, s), newReviewer, settings);
    const schedule: Schedule = { ...s, allocations };
    return { schedule, pulledIn, score: scoreOf(schedule, pulledIn, settings) };
  };
  let best = planned(next);
  if (settings.scope === 'designer') return best;
  for (;;) {
    const base = best;
    const atRisk = atRiskJobs(base.schedule, settings);
    for (const job of base.schedule.jobs.filter((j) => atRisk.has(j.id) && (j.status === 'accepted' || (j.status === 'wip' && j.critical)) && !isHeld(j))) {
      const candidates = next.designers.filter((d) => d.id !== job.designerId && d.id !== job.reviewerId
        && canTake(next, next.jobs.find((j) => j.id === job.id)!, d, settings));
      for (const d of candidates) {
        const jobs = base.schedule.jobs.map((j) => (j.id === job.id ? { ...j, designerId: d.id } : j));
        const tried = planned({ ...next, jobs });
        // Only a move that beats staying put is proposed. Fewer Designers pulled in only breaks ties between moves.
        if (beats(tried.score, base.score) && (best === base || beats(tried.score, best.score, { countPullIns: true }))) best = tried;
      }
    }
    if (best === base) return best;
  }
}

// Has the Job's Skill, and is within the reassignment scope of the Job's Designer's Division.
function canTake(s: Schedule, job: Job, d: Designer, settings: PlanningSettings): boolean {
  const home = s.designers.find((x) => x.id === job.designerId)!.division;
  return d.skills.includes(job.skill) && (settings.scope === 'any-division' || d.division === home);
}

interface Score { atRisk: number; lateness: number; pulledIn: number }

// Held Jobs don't count: they wait for their Designer, and their deadlines are being renegotiated. Moving other work
// isn't worth it just to make them less late.
function scoreOf(s: Schedule, pulledIn: PulledIn[], settings: PlanningSettings): Score {
  return { atRisk: atRiskJobs(s, settings, { excludeHeld: true }).size, lateness: latenessOf(s, settings), pulledIn: pulledIn.length };
}

// Fewer Jobs At-risk first, then less lateness, then, when asked, fewer Designers pulled in.
function beats(a: Score, b: Score, { countPullIns = false } = {}): boolean {
  if (a.atRisk !== b.atRisk) return a.atRisk < b.atRisk;
  if (Math.abs(a.lateness - b.lateness) > EPS) return a.lateness < b.lateness;
  return countPullIns && a.pulledIn < b.pulledIn;
}

// Working days past the deadline, summed over the Jobs that aren't Held: the later of production and the QC block. Work
// that doesn't fit in the planning window counts as finishing the day after it.
function latenessOf(s: Schedule, settings: PlanningSettings): number {
  return outcomesOf(s, settings).filter((o) => !o.held).reduce((t, o) => {
    const job = s.jobs.find((j) => j.id === o.jobId)!;
    const unplanned = o.reasons.some((r) => r.kind === 'production-unplanned' || r.kind === 'qc-unplanned');
    const finish = unplanned ? s.calendar.days.length : Math.max(o.finish ?? -1, o.qcFinish ?? -1);
    return t + Math.max(0, finish - job.deadline);
  }, 0);
}

// Who a Job belongs to in a schedule.
function designerOf(s: Schedule, jobId: string): string {
  return s.jobs.find((j) => j.id === jobId)!.designerId;
}

// Jobs given to someone else than their Designer in the schedule before the reflow.
function movedJobs(before: Schedule, after: Schedule): Set<string> {
  return new Set(after.jobs.filter((j) => before.jobs.some((b) => b.id === j.id && b.designerId !== j.designerId)).map((j) => j.id));
}

// The pull-in fallback: while Jobs are At-risk, re-plan the days of the one more Designer that saves the most of them.
// Only a Designer holding a piece of an At-risk Job, or its Designer or Reviewer, can save it. Stops when no one does.
// A Designer receiving a reassigned Job is never pulled in: the Job only gets their free time, and their own work stays.
// No one is pulled in for a Held Job: it waits for its Designer.
function pullIn(
  s: Schedule, touched: Set<string>, moved: Set<string>, newReviewer: Set<string>, settings: PlanningSettings,
): { allocations: Allocation[]; pulledIn: PulledIn[] } {
  const inPlay = new Set(touched);
  const receivers = new Set(s.jobs.filter((j) => moved.has(j.id)).map((j) => j.designerId));
  const pulledIn: PulledIn[] = [];
  let allocations = planTouched(s, inPlay, moved, newReviewer, settings);
  for (;;) {
    const atRisk = atRiskJobs({ ...s, allocations }, settings, { excludeHeld: true });
    const candidates = new Set<string>();
    for (const job of s.jobs.filter((j) => atRisk.has(j.id))) {
      candidates.add(job.designerId).add(job.reviewerId);
      for (const a of allocations) if (a.jobId === job.id) candidates.add(a.designerId);
    }
    let best: { designerId: string; allocations: Allocation[]; atRisk: Set<string> } | null = null;
    for (const d of s.designers.filter((x) => candidates.has(x.id) && !inPlay.has(x.id) && !receivers.has(x.id))) {
      const tried = planTouched(s, new Set([...inPlay, d.id]), moved, newReviewer, settings);
      const left = atRiskJobs({ ...s, allocations: tried }, settings, { excludeHeld: true });
      if (left.size < (best?.atRisk ?? atRisk).size) best = { designerId: d.id, allocations: tried, atRisk: left };
    }
    if (!best) return { allocations, pulledIn };
    inPlay.add(best.designerId);
    pulledIn.push({ designerId: best.designerId, forJobs: [...atRisk].filter((id) => !best.atRisk.has(id)) });
    allocations = best.allocations;
  }
}

function atRiskJobs(s: Schedule, settings: PlanningSettings, { excludeHeld = false } = {}): Set<string> {
  return new Set(outcomesOf(s, settings).filter((o) => o.atRisk && !(excludeHeld && o.held)).map((o) => o.jobId));
}

// Held while its Designer's return is after the start of the planning window. Once it isn't, the Job resumes.
function isHeld(job: Job): boolean {
  return (job.heldUntil ?? 0) > 0;
}

// Touched-only ripple: only the touched Designers' days are re-planned, and everyone else's allocations stay
// where they are. A touched Designer's Jobs, and Jobs moved to someone else, are planned again in full, into their
// Designers' and Reviewers' free time. The QC blocks a touched Designer does for other Jobs, and those of Jobs with a
// new Reviewer, are placed again, after those Jobs' production, which stays put. Everything is placed in priority order.
// Jobs in progress stay put too, unless urgent work may pre-empt them, or their days no longer hold them; a new
// Reviewer still moves their QC block.
function planTouched(
  s: Schedule, touched: Set<string>, moved: Set<string>, newReviewer: Set<string>, settings: PlanningSettings,
): Allocation[] {
  const { fixed, released } = pinned(s, settings);
  const active = activeJobs(s).filter((j) => !fixed.has(j.id) || moved.has(j.id));
  const replanned = new Set(active.filter((j) => touched.has(j.designerId) || moved.has(j.id)).map((j) => j.id));
  const qcMoved = new Set(activeJobs(s)
    .filter((j) => !replanned.has(j.id) && (newReviewer.has(j.id) || (!fixed.has(j.id) && touched.has(j.reviewerId))))
    .map((j) => j.id));
  const kept = s.allocations.filter((a) => !replanned.has(a.jobId) && !(qcMoved.has(a.jobId) && a.kind === 'qc'));
  const used = ledgerOf(kept);
  const moving = activeJobs(s).filter((j) => replanned.has(j.id) || qcMoved.has(j.id));
  const placed = inProgressFirst(s, moving, released, settings).flatMap((job) =>
    replanned.has(job.id)
      ? place(s, used, job, settings)
      : placeQc(s, used, job, kept.filter((a) => a.jobId === job.id && a.kind === 'production'), settings));
  return [...kept, ...placed];
}

// Jobs in progress whose production is all planned keep their pieces, unless urgent work may pre-empt them, and so do
// Jobs in peer review QC whose QC block is all planned. One only partly planned is planned again, so the rest of it
// finds a place. So is one with a piece on a day that no longer holds the pieces kept there, such as after an
// Interruption or a holiday, or one Held with a piece before its Designer's return, or one whose Designer has Rework
// at the front not yet planned, as Designer or Reviewer: it is released.
function pinned(s: Schedule, settings: PlanningSettings): { fixed: Set<string>; released: Set<string> } {
  if (settings.preemptInProgress) return { fixed: new Set(), released: new Set() };
  const planned = (job: Job, kind: Allocation['kind']) => total(s.allocations.filter((a) => a.jobId === job.id && a.kind === kind));
  const inProgress = activeJobs(s).filter((j) => (j.status === 'wip' && planned(j, 'production') >= j.remainingHours - EPS)
    || (j.status === 'peer-qc' && planned(j, 'qc') >= qcBlockHours(j, settings) - EPS));
  const reworkToPlace = activeJobs(s).filter((j) => j.reworkFirst && planned(j, 'production') < j.remainingHours - EPS);
  const givesWayToRework = (j: Job) => j.status === 'wip' && reworkToPlace.some((r) => r.id !== j.id && (j.designerId === r.designerId || j.designerId === r.reviewerId));
  const pieces = s.allocations.filter((a) => inProgress.some((j) => j.id === a.jobId));
  const over = new Set(overbooked(s, pieces).map(({ designerId, day }) => key(designerId, day)));
  const beforeReturn = (a: Allocation) => a.day < (inProgress.find((j) => j.id === a.jobId)!.heldUntil ?? 0);
  const released = new Set([
    ...pieces.filter((a) => over.has(key(a.designerId, a.day)) || beforeReturn(a)).map((a) => a.jobId),
    ...inProgress.filter(givesWayToRework).map((j) => j.id),
  ]);
  return { fixed: new Set(inProgress.map((j) => j.id).filter((id) => !released.has(id))), released };
}

// Rework at the front goes first. Then released Jobs in progress, so that without pre-emption no other work jumps
// ahead of them.
function inProgressFirst(s: Schedule, jobs: Job[], released: Set<string>, settings: PlanningSettings): Job[] {
  return [
    ...inPriorityOrder(s, jobs.filter((j) => j.reworkFirst), settings),
    ...inPriorityOrder(s, jobs.filter((j) => !j.reworkFirst && released.has(j.id)), settings),
    ...inPriorityOrder(s, jobs.filter((j) => !j.reworkFirst && !released.has(j.id)), settings),
  ];
}

// Plain-English notes on a reflow's side effects: QC blocks landing in a frozen Reviewer's free time, and Jobs
// that are At-risk afterwards.
function rippleNotes(current: Schedule, next: Schedule, touched: Set<string>, settings: PlanningSettings): string[] {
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
  const wasAtRisk = atRiskJobs(current, settings);
  const known = new Set(current.jobs.map((j) => j.id));
  for (const o of outcomesOf(next, settings).filter((x) => x.atRisk)) {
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

// A reflow also suggests new Reviewers, and says what each would do.
function proposal(
  kind: Proposal['kind'], current: Schedule, next: Schedule, notes: string[], settings: PlanningSettings, pulledIn: PulledIn[] = [],
  reviewedWhileAway = new Set<string>(),
): Proposal {
  const reviewerSuggestions = kind === 'reflow' ? suggestReviewers(next, pulledIn, reviewedWhileAway, settings) : [];
  return {
    kind, settings, schedule: next, outcomes: outcomesOf(next, settings), changes: changesBetween(current, next), pulledIn,
    leaveDecisions: [], reviewerSuggestions, overtimeTotals: overtimeTotals(next),
    notes: [...notes, ...suggestionNotes(next, reviewerSuggestions, pulledIn)],
  };
}

// A new Reviewer is suggested for Jobs At-risk only because of their QC block, for Jobs whose QC block is why their
// Reviewer was pulled in (another Reviewer would leave that Designer's own work alone), and for Jobs reviewed while away,
// whose Reviewer is on leave when their QC block was due. Held Jobs wait for their Designer, so get none for being late.
function suggestReviewers(
  s: Schedule, pulledIn: PulledIn[], reviewedWhileAway: Set<string>, settings: PlanningSettings,
): ReviewerSuggestion[] {
  const qcOnly = new Set(outcomesOf(s, settings)
    .filter((o) => o.atRisk && !o.held && o.reasons.every(isQcReason))
    .map((o) => o.jobId));
  const pushed = reviewersPulledIn(s, pulledIn);
  return s.jobs.filter((j) => qcOnly.has(j.id) || pushed.has(j.id) || reviewedWhileAway.has(j.id)).map((job) => suggestReviewer(s, job, settings));
}

// Jobs whose own Reviewer was pulled in for them.
function reviewersPulledIn(s: Schedule, pulledIn: PulledIn[]): Set<string> {
  return new Set(pulledIn.flatMap((x) => x.forJobs.filter((id) => s.jobs.find((j) => j.id === id)!.reviewerId === x.designerId)));
}

// Someone else with the Job's Skill, not its Designer, who can fit the QC block in their free time before the deadline.
// The Designer's own Division first, then the earliest finish, then the earlier Designer in the team.
function suggestReviewer(s: Schedule, job: Job, settings: PlanningSettings): ReviewerSuggestion {
  const others = s.allocations.filter((a) => !(a.jobId === job.id && a.kind === 'qc'));
  const production = others.filter((a) => a.jobId === job.id);
  const home = s.designers.find((d) => d.id === job.designerId)!.division;
  let best: { to: string; qcFinish: Day; home: boolean } | null = null;
  for (const d of s.designers) {
    if (d.id === job.designerId || d.id === job.reviewerId || !d.skills.includes(job.skill)) continue;
    const qc = placeQc(s, ledgerOf(others), { ...job, reviewerId: d.id }, production, settings);
    const qcFinish = lastDay(qc);
    if (qcFinish === null || total(qc) < qcBlockHours(job, settings) - EPS || qcFinish > job.deadline) continue;
    const mine = d.division === home;
    if (!best || (mine && !best.home) || (mine === best.home && qcFinish < best.qcFinish)) best = { to: d.id, qcFinish, home: mine };
  }
  return { jobId: job.id, from: job.reviewerId, to: best?.to ?? null, qcFinish: best?.qcFinish ?? null };
}

function suggestionNotes(s: Schedule, suggestions: ReviewerSuggestion[], pulledIn: PulledIn[]): string[] {
  const pushed = reviewersPulledIn(s, pulledIn);
  const name = (designerId: string) => namesOf(s, new Set([designerId]));
  return suggestions.map(({ jobId, from, to }) => {
    const job = s.jobs.find((j) => j.id === jobId)!;
    if (to === null) {
      return `No one with the "${job.skill}" Skill can fit the QC block for "${job.title}" in their free time before its deadline.`;
    }
    return `${name(to)} could review "${job.title}" instead of ${name(from)}, `
      + (pushed.has(jobId) ? `which would leave ${name(from)}'s own work where it is.` : 'and finish its QC block by the deadline.');
  });
}

// Every active Job whose pieces, Reviewer, or Critical or Held flags differ between the two plans, in the order the next
// schedule lists them.
function changesBetween(current: Schedule, next: Schedule): JobChange[] {
  const changes: JobChange[] = [];
  for (const job of activeJobs(next)) {
    const was = current.jobs.find((j) => j.id === job.id);
    const before = was ? piecesOf(current, job.id) : null;
    const after = piecesOf(next, job.id);
    const reviewer = was && was.reviewerId !== job.reviewerId ? { from: was.reviewerId, to: job.reviewerId } : null;
    const leave = was ? leaveDecided(was, job) : null;
    if (before === null || !samePieces(before, after) || reviewer || leave) {
      changes.push({ jobId: job.id, before, after, ...(reviewer && { reviewer }), ...(leave && { leave }) });
    }
  }
  return changes;
}

// Whether emergency leave made the Job Held, or Critical.
function leaveDecided(was: Job, job: Job): LeaveDecisionKind | null {
  if (isHeld(job) && job.heldUntil !== was.heldUntil) return 'held';
  return job.critical && !was.critical ? 'critical' : null;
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
export function outcomesOf(s: Schedule, settings: PlanningSettings): JobOutcome[] {
  return activeJobs(s).map((j) => outcomeOf(s, j, settings));
}

// A Job's QC block: 15% of its Estimated hours and any Rework, rounded up to half an hour, or the size the Lead entered
// for it, if they did and that is the setting. None until the Job reaches peer review QC, when that is the setting.
export function qcBlockHours(job: Job, settings: PlanningSettings): number {
  if (settings.qcWhen === 'at-peer-review' && job.status !== 'peer-qc') return 0;
  if (settings.qcSize === 'lead-entered' && job.qcHours !== undefined) return job.qcHours;
  return Math.max(roundUp((job.estimatedHours + (job.reworkHours ?? 0)) * QC_FRACTION, QC_STEP), QC_STEP);
}

// Jobs with production still to do, and Jobs in peer review QC, whose QC block is still to do.
function activeJobs(s: Schedule): Job[] {
  return s.jobs.filter((j) => j.remainingHours > EPS || j.status === 'peer-qc');
}

// Rework at the front first. Then earliest deadline first, or the current plan's order (by the day each Job starts) with
// urgent Jobs not yet planned, such as a new one, at the front, and other Jobs not yet planned at the back. Ties by
// deadline, then Job id, so the plan is stable.
function inPriorityOrder(s: Schedule, jobs: Job[], settings: PlanningSettings): Job[] {
  const reworkRank = (j: Job) => (j.reworkFirst ? 0 : 1);
  if (settings.priority === 'deadline') {
    return [...jobs].sort((a, b) => reworkRank(a) - reworkRank(b) || a.deadline - b.deadline || a.id.localeCompare(b.id));
  }
  const start = new Map<string, Day>();
  for (const a of s.allocations) start.set(a.jobId, Math.min(start.get(a.jobId) ?? Infinity, a.day));
  const rank = (j: Job) => start.get(j.id) ?? (j.urgent ? -1 : Infinity);
  return [...jobs].sort((a, b) => reworkRank(a) - reworkRank(b) || rank(a) - rank(b) || a.deadline - b.deadline || a.id.localeCompare(b.id));
}

type Used = Map<string, number>; // "designer|day" -> hours planned
const key = (designerId: string, day: Day) => designerId + '|' + day;

// Each Job in turn, in priority order. A QC block takes its Job's priority. Jobs in progress keep any pieces
// already planned, unless urgent work may pre-empt them or their days no longer hold them; with a new Reviewer, only
// their QC block is placed again.
function planAll(s: Schedule, newReviewer: Set<string>, settings: PlanningSettings): Allocation[] {
  const { fixed, released } = pinned(s, settings);
  const kept = s.allocations.filter((a) => fixed.has(a.jobId) && !(newReviewer.has(a.jobId) && a.kind === 'qc'));
  const used = ledgerOf(kept);
  const jobs = inProgressFirst(s, activeJobs(s).filter((j) => !fixed.has(j.id) || newReviewer.has(j.id)), released, settings);
  return [...kept, ...jobs.flatMap((job) => (fixed.has(job.id)
    ? placeQc(s, used, job, kept.filter((a) => a.jobId === job.id && a.kind === 'production'), settings)
    : place(s, used, job, settings)))];
}

// One Job: production on its Designer as soon as possible, from their return if it's Held, split across days where
// needed, then its QC block on its Reviewer from the day production finishes. There is no QC block until all of the
// production fits.
function place(s: Schedule, used: Used, job: Job, settings: PlanningSettings): Allocation[] {
  const production = fill(s, used, job, 'production', job.remainingHours, job.heldUntil ?? 0, settings.step, settings.contiguous);
  return [...production, ...placeQc(s, used, job, production, settings)];
}

// A Job's QC block on its Reviewer, from the day its production finishes. Nothing until all of the production fits.
// A Job in peer review QC has no production left, so its QC block can start at once, or on its Designer's return.
function placeQc(s: Schedule, used: Used, job: Job, production: Allocation[], settings: PlanningSettings): Allocation[] {
  if (total(production) < job.remainingHours - EPS) return [];
  const from = lastDay(production) ?? job.heldUntil ?? 0;
  return fill(s, used, job, 'qc', qcBlockHours(job, settings), from, QC_STEP, settings.contiguous);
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
  s: Schedule, used: Used, job: Job, kind: Allocation['kind'], hours: number, from: Day, step: number, contiguous: boolean,
): Allocation[] {
  const designerId = kind === 'qc' ? job.reviewerId : job.designerId;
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

function outcomeOf(s: Schedule, job: Job, settings: PlanningSettings): JobOutcome {
  const mine = s.allocations.filter((a) => a.jobId === job.id);
  const production = mine.filter((a) => a.kind === 'production');
  const qc = mine.filter((a) => a.kind === 'qc');
  const days = production.map((a) => a.day);
  const finish = lastDay(production);
  const qcFinish = lastDay(qc);
  const unplanned = job.remainingHours - total(production);
  const qcUnplanned = qcBlockHours(job, settings) - total(qc);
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
    held: isHeld(job),
    pieces: new Set(days).size,
  };
}

function lastDay(allocations: Allocation[]): Day | null {
  return allocations.length ? Math.max(...allocations.map((a) => a.day)) : null;
}

function total(allocations: Allocation[]): number {
  return allocations.reduce((t, a) => t + a.hours, 0);
}
