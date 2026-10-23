// PROTOTYPE: throwaway. Lives on the prototype/reflow branch only.
// Question: do the reflow and day-splitting rules feel right on realistic schedules?
// Pure logic, no DOM. If the rules are validated, this is the part that lifts into the PCF component.
// Only erasable TypeScript syntax is used, so `node` can run it directly and the build can strip it.

export type Day = number; // index into Calendar.days, which holds working days only

export interface Calendar {
  days: string[]; // labels, e.g. "Mon 2 Nov"
  holidays: Record<string, Day[]>; // office -> regional public holidays
}

export interface Designer {
  id: string;
  name: string;
  division: string;
  office: string;
  capacity: number; // Production capacity per working day
  skills: string[];
}

export type JobStatus = 'accepted' | 'wip' | 'peer-qc';

export interface Job {
  id: string;
  title: string;
  designerId: string;
  reviewerId: string;
  skill: string;
  estimatedHours: number;
  remainingHours: number; // production hours still to do
  deadline: Day; // work and QC must be done by the end of this day
  status: JobStatus;
  qcHours: number; // QC block size as entered by the Lead
  urgent?: boolean;
  reworkFirst?: boolean;
  heldUntil?: Day; // Held Job: nothing scheduled before this day
  reassignedFrom?: string;
}

export interface Allocation {
  jobId: string;
  designerId: string;
  day: Day;
  hours: number;
  kind: 'production' | 'qc';
}

export interface Schedule {
  calendar: Calendar;
  designers: Designer[];
  jobs: Job[];
  today: Day;
  leave: Record<string, Day[]>;
  interruptions: Record<string, Record<number, number>>; // designer -> day -> hours
  allocations: Allocation[];
}

// Each policy is one of the open questions from the grilling.
export interface Policies {
  priority: 'deadline' | 'keep-order'; // Q1
  preemptInProgress: boolean; // Q1
  step: number; // Q2: 1, 0.5, or 0 for any amount
  contiguous: boolean; // Q3
  qcWhen: 'up-front' | 'at-peer-review'; // Q4
  qcSize: 'fraction' | 'lead-entered'; // Q4
  qcFraction: number;
  scope: 'designer' | 'division' | 'any-division'; // Q5
  rework: 'queue' | 'front' | 'unplanned'; // Q6
}

export const defaultPolicies: Policies = {
  priority: 'deadline',
  preemptInProgress: false,
  step: 0.5,
  contiguous: false,
  qcWhen: 'up-front',
  qcSize: 'fraction',
  qcFraction: 0.15,
  scope: 'division',
  rework: 'queue',
};

export type LeaveDecision = 'critical' | 'held';

export type Change =
  | { type: 'replan' }
  | { type: 'urgent-job'; job: Job }
  | { type: 'interruption'; designerId: string; day: Day; hours: number }
  | { type: 'holiday'; office: string; day: Day }
  | { type: 'leave'; designerId: string; from: Day; to: Day; decisions?: Record<string, LeaveDecision> }
  | { type: 'rework'; jobId: string; hours: number }
  | { type: 'peer-review'; jobId: string };

export interface JobOutcome {
  jobId: string;
  designerId: string;
  finish: Day | null; // last production day
  qcFinish: Day | null; // last QC day
  atRisk: boolean;
  reasons: string[];
  held: boolean;
  pieces: number; // production days used
  skippedDays: Day[]; // working days inside the Job's span with no work on it
}

export interface JobChange {
  jobId: string;
  before: string;
  after: string;
  reassigned?: { from: string; to: string };
}

export interface Proposal {
  kind: 'fits' | 'reflow';
  schedule: Schedule; // becomes the current schedule when the Lead approves
  outcomes: JobOutcome[];
  changes: JobChange[];
  leaveDecisions: { jobId: string; suggested: LeaveDecision; decision: LeaveDecision }[];
  notes: string[];
}

const EPS = 1e-9;

export function makeCalendar(startIso: string, workingDays: number): Calendar {
  const days: string[] = [];
  const d = new Date(startIso + 'T00:00:00Z');
  while (days.length < workingDays) {
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) {
      days.push(d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }));
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return { days, holidays: {} };
}

export function designerOf(s: Schedule, id: string): Designer {
  return s.designers.find((d) => d.id === id)!;
}

export function jobOf(s: Schedule, id: string): Job {
  return s.jobs.find((j) => j.id === id)!;
}

// Production capacity on a day: zero on leave and regional holidays, reduced by Interruptions.
export function capacity(s: Schedule, designerId: string, day: Day): number {
  const d = designerOf(s, designerId);
  if ((s.leave[designerId] ?? []).includes(day)) return 0;
  if ((s.calendar.holidays[d.office] ?? []).includes(day)) return 0;
  return Math.max(0, d.capacity - (s.interruptions[designerId]?.[day] ?? 0));
}

function roundDown(x: number, step: number): number {
  return step ? Math.floor(x / step + EPS) * step : x;
}

function roundUp(x: number, step: number): number {
  return Math.ceil(x / step - EPS) * step;
}

export function qcHoursFor(job: Job, p: Policies): number {
  if (p.qcWhen === 'at-peer-review' && job.status !== 'peer-qc') return 0;
  if (p.qcSize === 'lead-entered') return job.qcHours;
  return Math.max(roundUp(job.estimatedHours * p.qcFraction, 0.5), 0.5); // sized in half hours whatever the split rule
}

function isActive(j: Job): boolean {
  return j.remainingHours > EPS || j.status === 'peer-qc';
}

// ---------- placing hours into days ----------

type Ledger = Map<string, number>; // "designer|day" -> hours used
const key = (designerId: string, day: Day) => designerId + '|' + day;

function free(s: Schedule, ledger: Ledger, designerId: string, day: Day): number {
  return capacity(s, designerId, day) - (ledger.get(key(designerId, day)) ?? 0);
}

function takeable(freeHours: number, left: number, step: number): number {
  if (left <= freeHours + EPS) return left;
  return Math.max(0, roundDown(freeHours, step));
}

interface Fill {
  pieces: { day: Day; hours: number }[];
  left: number;
  keptTogether: boolean;
}

function fillLoose(s: Schedule, ledger: Ledger, designerId: string, hours: number, earliest: Day, p: Policies): Fill {
  const pieces: { day: Day; hours: number }[] = [];
  let left = hours;
  for (let d = earliest; d < s.calendar.days.length && left > EPS; d++) {
    const take = takeable(free(s, ledger, designerId, d), left, p.step);
    if (take > EPS) {
      pieces.push({ day: d, hours: take });
      left -= take;
    }
  }
  return { pieces, left, keptTogether: true };
}

// Contiguous: once a Job starts it gets some time on every working day until it is done.
// Days with zero capacity (leave, holiday) pause it; they don't count as skipping.
function fillContiguous(s: Schedule, ledger: Ledger, designerId: string, hours: number, earliest: Day, p: Policies): Fill {
  const n = s.calendar.days.length;
  for (let start = earliest; start < n; start++) {
    if (takeable(free(s, ledger, designerId, start), hours, p.step) <= EPS) continue;
    const pieces: { day: Day; hours: number }[] = [];
    let left = hours;
    let broken = false;
    for (let d = start; d < n && left > EPS; d++) {
      if (capacity(s, designerId, d) <= EPS) continue;
      const take = takeable(free(s, ledger, designerId, d), left, p.step);
      if (take <= EPS) {
        broken = true;
        break;
      }
      pieces.push({ day: d, hours: take });
      left -= take;
    }
    if (!broken) return { pieces, left, keptTogether: true };
  }
  return { ...fillLoose(s, ledger, designerId, hours, earliest, p), keptTogether: false };
}

function fill(s: Schedule, ledger: Ledger, designerId: string, hours: number, earliest: Day, p: Policies): Fill {
  if (hours <= EPS) return { pieces: [], left: 0, keptTogether: true };
  const f = p.contiguous
    ? fillContiguous(s, ledger, designerId, hours, earliest, p)
    : fillLoose(s, ledger, designerId, hours, earliest, p);
  for (const pc of f.pieces) ledger.set(key(designerId, pc.day), (ledger.get(key(designerId, pc.day)) ?? 0) + pc.hours);
  return f;
}

// Place one Job: production on its Designer, then a QC block on its Reviewer
// starting the day production finishes.
function placeJob(s: Schedule, ledger: Ledger, job: Job, p: Policies): { allocs: Allocation[]; brokeApart: boolean } {
  const start = Math.max(s.today, job.heldUntil ?? 0);
  const prodHours = job.status === 'peer-qc' ? 0 : job.remainingHours;
  const prod = fill(s, ledger, job.designerId, prodHours, start, p);
  const allocs: Allocation[] = prod.pieces.map((pc) => ({
    jobId: job.id, designerId: job.designerId, day: pc.day, hours: pc.hours, kind: 'production' as const,
  }));
  let brokeApart = !prod.keptTogether;
  if (prod.left <= EPS) {
    const qcStart = prod.pieces.length ? prod.pieces[prod.pieces.length - 1].day : start;
    const qc = fill(s, ledger, job.reviewerId, qcHoursFor(job, p), qcStart, p);
    brokeApart = brokeApart || !qc.keptTogether;
    for (const pc of qc.pieces) allocs.push({ jobId: job.id, designerId: job.reviewerId, day: pc.day, hours: pc.hours, kind: 'qc' });
  }
  return { allocs, brokeApart };
}

// ---------- priority order (Q1, Q6) ----------

export function orderJobs(s: Schedule, p: Policies, baseline: Allocation[]): Job[] {
  const firstIndex = new Map<string, number>();
  baseline.forEach((a, i) => {
    if (!firstIndex.has(a.jobId)) firstIndex.set(a.jobId, i);
  });
  const tier = (j: Job) => {
    if (j.reworkFirst) return -1; // Rework jumps the whole queue
    if (j.status === 'wip' && !p.preemptInProgress) return 0;
    if (p.priority === 'keep-order' && !firstIndex.has(j.id)) return 1; // urgent Job inserted at the front
    return 2;
  };
  const rank = (j: Job) => (p.priority === 'deadline' ? j.deadline : firstIndex.get(j.id) ?? Infinity);
  return s.jobs.filter(isActive).sort(
    (a, b) => tier(a) - tier(b) || rank(a) - rank(b) || a.deadline - b.deadline || a.id.localeCompare(b.id),
  );
}

// ---------- evaluating a plan ----------

export function evaluate(s: Schedule, allocs: Allocation[], p: Policies): JobOutcome[] {
  return s.jobs.filter(isActive).map((job) => {
    const mine = allocs.filter((a) => a.jobId === job.id);
    const prod = mine.filter((a) => a.kind === 'production');
    const qc = mine.filter((a) => a.kind === 'qc');
    const prodHours = prod.reduce((t, a) => t + a.hours, 0);
    const qcHours = qc.reduce((t, a) => t + a.hours, 0);
    const finish = prod.length ? Math.max(...prod.map((a) => a.day)) : null;
    const qcFinish = qc.length ? Math.max(...qc.map((a) => a.day)) : null;
    const reasons: string[] = [];
    const neededProd = job.status === 'peer-qc' ? 0 : job.remainingHours;
    if (prodHours < neededProd - EPS) reasons.push(`${fmt(neededProd - prodHours)}h of production doesn't fit in the planning window`);
    else if (finish !== null && finish > job.deadline) reasons.push('production finishes after the deadline');
    const neededQc = qcHoursFor(job, p);
    if (prodHours >= neededProd - EPS && qcHours < neededQc - EPS) reasons.push("QC block doesn't fit in the planning window");
    else if (qcFinish !== null && qcFinish > job.deadline) reasons.push('QC block finishes after the deadline');
    const days = [...new Set(prod.map((a) => a.day))].sort((a, b) => a - b);
    const skippedDays: Day[] = [];
    if (days.length > 1) {
      for (let d = days[0] + 1; d < days[days.length - 1]; d++) {
        if (!days.includes(d) && capacity(s, job.designerId, d) > EPS) skippedDays.push(d);
      }
    }
    return {
      jobId: job.id,
      designerId: job.designerId,
      finish,
      qcFinish,
      atRisk: reasons.length > 0,
      reasons,
      held: job.heldUntil !== undefined,
      pieces: days.length,
      skippedDays,
    };
  });
}

function score(outcomes: JobOutcome[]): number {
  return outcomes.reduce((t, o) => t + (o.atRisk ? 1000 : 0) + (o.qcFinish ?? o.finish ?? 0) * 0.01, 0);
}

function planAll(s: Schedule, p: Policies, baseline: Allocation[]): { allocs: Allocation[]; outcomes: JobOutcome[] } {
  const ledger: Ledger = new Map();
  const allocs: Allocation[] = [];
  for (const job of orderJobs(s, p, baseline)) allocs.push(...placeJob(s, ledger, job, p).allocs);
  return { allocs, outcomes: evaluate(s, allocs, p) };
}

// ---------- moving Jobs to other Designers (Q5, Critical Jobs) ----------

function candidates(s: Schedule, job: Job, scope: Policies['scope']): Designer[] {
  const home = designerOf(s, job.reassignedFrom ?? job.designerId).division;
  return s.designers.filter(
    (d) =>
      d.id !== job.designerId &&
      d.id !== job.reviewerId &&
      d.skills.includes(job.skill) &&
      (scope === 'any-division' || d.division === home),
  );
}

function reassign(s: Schedule, jobId: string, to: string): Schedule {
  return {
    ...s,
    jobs: s.jobs.map((j) => (j.id === jobId ? { ...j, designerId: to, reassignedFrom: j.reassignedFrom ?? j.designerId } : j)),
  };
}

function bestHome(s: Schedule, job: Job, scope: Policies['scope'], p: Policies, baseline: Allocation[]) {
  let best: { s: Schedule; plan: ReturnType<typeof planAll> } | null = null;
  for (const c of candidates(s, job, scope)) {
    const s2 = reassign(s, job.id, c.id);
    const plan = planAll(s2, p, baseline);
    if (!best || score(plan.outcomes) < score(best.plan.outcomes)) best = { s: s2, plan };
  }
  return best;
}

// ---------- applying a change ----------

function clone(s: Schedule): Schedule {
  return JSON.parse(JSON.stringify(s));
}

export function suggestLeaveDecision(job: Job, leaveFrom: Day): LeaveDecision {
  return job.deadline - leaveFrom <= 2 ? 'critical' : 'held';
}

export function jobsAffectedByLeave(s: Schedule, designerId: string, from: Day, to: Day): Job[] {
  return s.jobs.filter(
    (j) =>
      j.designerId === designerId &&
      isActive(j) &&
      (j.deadline <= to || s.allocations.some((a) => a.jobId === j.id && a.kind === 'production' && a.day >= from && a.day <= to)),
  );
}

// ---------- the main entry point ----------

export function proposeReflow(current: Schedule, change: Change, p: Policies): Proposal {
  let next = clone(current);
  const notes: string[] = [];
  let changedJobIds: string[] = [];
  let leaveDecisions: Proposal['leaveDecisions'] = [];
  const criticalJobs: string[] = [];

  switch (change.type) {
    case 'replan':
      break;
    case 'urgent-job':
      next.jobs.push({ ...change.job, urgent: true });
      changedJobIds = [change.job.id];
      break;
    case 'interruption': {
      const byDay = (next.interruptions[change.designerId] ??= {});
      byDay[change.day] = (byDay[change.day] ?? 0) + change.hours;
      break;
    }
    case 'holiday':
      (next.calendar.holidays[change.office] ??= []).push(change.day);
      break;
    case 'peer-review': {
      const j = jobOf(next, change.jobId);
      j.status = 'peer-qc';
      j.remainingHours = 0;
      changedJobIds = [j.id];
      break;
    }
    case 'rework': {
      const j = jobOf(next, change.jobId);
      if (p.rework === 'unplanned') {
        notes.push(`Rework on "${j.title}" is not planned: the ${fmt(change.hours)}h will only show up in Time entries, eating into slack.`);
        break;
      }
      j.remainingHours = (j.status === 'peer-qc' ? 0 : j.remainingHours) + change.hours;
      j.estimatedHours += change.hours;
      j.status = 'wip';
      j.reworkFirst = p.rework === 'front';
      changedJobIds = [j.id];
      break;
    }
    case 'leave': {
      const days: Day[] = [];
      for (let d = change.from; d <= change.to; d++) days.push(d);
      next.leave[change.designerId] = [...new Set([...(next.leave[change.designerId] ?? []), ...days])];
      const returnDay = change.to + 1;
      for (const job of jobsAffectedByLeave(current, change.designerId, change.from, change.to)) {
        const suggested = suggestLeaveDecision(job, change.from);
        const decision = change.decisions?.[job.id] ?? suggested;
        leaveDecisions.push({ jobId: job.id, suggested, decision });
        if (decision === 'held') {
          jobOf(next, job.id).heldUntil = returnDay;
          notes.push(`"${job.title}" is Held until ${next.calendar.days[returnDay] ?? 'after the window'}. Flag its deadline for renegotiation with the Stakeholder.`);
        } else criticalJobs.push(job.id);
      }
      const reviewing = current.allocations.filter(
        (a) => a.kind === 'qc' && a.designerId === change.designerId && a.day >= change.from && a.day <= change.to,
      );
      for (const jobId of new Set(reviewing.map((a) => a.jobId))) {
        notes.push(`${designerOf(current, change.designerId).name} was due to QC "${jobOf(current, jobId).title}" while away. The QC block waits for them; the Lead may want to change the Reviewer.`);
      }
      break;
    }
  }

  // 1. Does the change fit without moving anything already planned?
  if (change.type !== 'replan' && change.type !== 'leave') {
    const fitted = fitInPlace(current, next, changedJobIds, p);
    if (fitted) {
      next.allocations = fitted;
      return finish('fits', next, current, p, notes, leaveDecisions);
    }
  }

  // 2. Reflow: re-plan everyone in priority order.
  const baseline = current.allocations;
  for (const jobId of criticalJobs) {
    const scope = p.scope === 'designer' ? 'division' : p.scope; // a Critical Job must go to someone
    const best = bestHome(next, jobOf(next, jobId), scope, p, baseline);
    if (best) next = best.s;
    else notes.push(`No one with the "${jobOf(next, jobId).skill}" skill is available to take Critical Job "${jobOf(next, jobId).title}".`);
  }
  let plan = planAll(next, p, baseline);

  // 3. Suggest moving At-risk Jobs to other Designers, if the scope allows it.
  if (p.scope !== 'designer') {
    for (let i = 0; i < 6; i++) {
      let improved: { s: Schedule; plan: ReturnType<typeof planAll> } | null = null;
      for (const o of plan.outcomes.filter((o) => o.atRisk && !o.held)) {
        const job = jobOf(next, o.jobId);
        if (job.status !== 'accepted') continue; // don't hand over half-finished files or Jobs in QC
        const best = bestHome(next, job, p.scope, p, baseline);
        if (best && score(best.plan.outcomes) < score((improved ?? { plan }).plan.outcomes)) improved = best;
      }
      if (!improved) break;
      next = improved.s;
      plan = improved.plan;
    }
  }
  next.allocations = plan.allocs;
  return finish('reflow', next, current, p, notes, leaveDecisions);
}

function fitInPlace(current: Schedule, next: Schedule, changedJobIds: string[], p: Policies): Allocation[] | null {
  const kept = current.allocations.filter((a) => !changedJobIds.includes(a.jobId));
  const ledger: Ledger = new Map();
  for (const a of kept) ledger.set(key(a.designerId, a.day), (ledger.get(key(a.designerId, a.day)) ?? 0) + a.hours);
  for (const [k, used] of ledger) {
    const [designerId, day] = k.split('|');
    if (used > capacity(next, designerId, Number(day)) + EPS) return null;
  }
  const added: Allocation[] = [];
  for (const job of orderJobs(next, p, current.allocations).filter((j) => changedJobIds.includes(j.id))) {
    const placed = placeJob(next, ledger, job, p);
    if (placed.brokeApart) return null;
    added.push(...placed.allocs);
  }
  const all = [...kept, ...added];
  const outcomes = evaluate(next, all, p).filter((o) => changedJobIds.includes(o.jobId));
  return outcomes.some((o) => o.atRisk) ? null : all;
}

function finish(
  kind: Proposal['kind'],
  next: Schedule,
  current: Schedule,
  p: Policies,
  notes: string[],
  leaveDecisions: Proposal['leaveDecisions'],
): Proposal {
  const changes: JobChange[] = [];
  for (const job of next.jobs.filter(isActive)) {
    const before = current.jobs.find((j) => j.id === job.id);
    const b = before ? describePlan(current, job.id) : '(new)';
    const a = describePlan(next, job.id);
    const from = before ? before.designerId : job.reassignedFrom;
    const moved = from !== undefined && from !== job.designerId;
    if (a !== b || moved) {
      changes.push({
        jobId: job.id,
        before: b,
        after: a,
        reassigned: moved ? { from: from!, to: job.designerId } : undefined,
      });
    }
  }
  return { kind, schedule: next, outcomes: evaluate(next, next.allocations, p), changes, leaveDecisions, notes };
}

export function describePlan(s: Schedule, jobId: string): string {
  const mine = s.allocations.filter((a) => a.jobId === jobId);
  const part = (kind: Allocation['kind']) => {
    const xs = mine.filter((a) => a.kind === kind).sort((a, b) => a.day - b.day);
    if (!xs.length) return '';
    const who = designerOf(s, xs[0].designerId).name;
    return `${who}: ` + xs.map((a) => `${s.calendar.days[a.day]} ${fmt(a.hours)}h`).join(', ');
  };
  const prod = part('production');
  const qc = part('qc');
  return [prod, qc && 'QC ' + qc].filter(Boolean).join(' · ') || 'nothing planned';
}

export function fmt(h: number): string {
  return String(Math.round(h * 100) / 100);
}

// Build the first approved schedule for a fresh team.
export function initialSchedule(base: Omit<Schedule, 'allocations'>, p: Policies): Schedule {
  const s: Schedule = { ...clone({ ...base, allocations: [] }) };
  s.allocations = planAll(s, p, []).allocs;
  return s;
}
