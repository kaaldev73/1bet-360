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
  overtime: Record<string, Record<number, number>>; // designer -> day -> Overtime hours the Lead approved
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
  ripple: 'everyone' | 'touched-only'; // decided: a reflow should leave alone Designers it doesn't need to touch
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
  ripple: 'everyone', // the walkthroughs 1 to 7 were narrated with this; the decision is 'touched-only'
};

export type LeaveDecision = 'critical' | 'held';

// Any change can carry Reviewer changes and Overtime the Lead approves alongside it (decided: the Lead
// may change a Reviewer based on availability). 'change-reviewer' and 'overtime' are the same things on their own.
export type Change = (
  | { type: 'replan' }
  | { type: 'urgent-job'; job: Job }
  | { type: 'interruption'; designerId: string; day: Day; hours: number }
  | ({ type: 'overtime' } & Overtime)
  | { type: 'holiday'; office: string; day: Day }
  | { type: 'leave'; designerId: string; from: Day; to: Day; decisions?: Record<string, LeaveDecision> }
  | { type: 'rework'; jobId: string; hours: number }
  | { type: 'peer-review'; jobId: string }
  | { type: 'change-reviewer'; jobId: string; reviewerId: string }
) & {
  reviewers?: Record<string, string>; // jobId -> new Reviewer
  overtime?: Overtime[];
};

export interface Overtime {
  designerId: string;
  day: Day;
  hours: number;
}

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
  reviewer?: { from: string; to: string };
}

// When a Job is At-risk only because of its QC block, who could review it in time without moving anything.
export interface ReviewerSuggestion {
  jobId: string;
  from: string;
  to: string | null; // null: no one with the Skill can fit it before the deadline
  qcFinish: Day | null;
}

export interface Proposal {
  kind: 'fits' | 'reflow';
  schedule: Schedule; // becomes the current schedule when the Lead approves
  outcomes: JobOutcome[];
  changes: JobChange[];
  leaveDecisions: { jobId: string; suggested: LeaveDecision; decision: LeaveDecision }[];
  reviewerSuggestions: ReviewerSuggestion[];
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

// Production capacity on a day: zero on leave and regional holidays, reduced by Interruptions,
// extended by approved Overtime.
export function capacity(s: Schedule, designerId: string, day: Day): number {
  const d = designerOf(s, designerId);
  if ((s.leave[designerId] ?? []).includes(day)) return 0;
  if ((s.calendar.holidays[d.office] ?? []).includes(day)) return 0;
  return Math.max(0, d.capacity - (s.interruptions[designerId]?.[day] ?? 0)) + overtimeOn(s, designerId, day);
}

export function overtimeOn(s: Schedule, designerId: string, day: Day): number {
  return s.overtime?.[designerId]?.[day] ?? 0;
}

// Overtime hours per Designer across the window, for payment.
export function overtimeTotals(s: Schedule): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const [designerId, byDay] of Object.entries(s.overtime ?? {})) {
    const t = Object.values(byDay).reduce((a, b) => a + b, 0);
    if (t > EPS) totals[designerId] = t;
  }
  return totals;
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
  if (prod.left > EPS) return { allocs, brokeApart: !prod.keptTogether };
  const qc = placeQc(s, ledger, job, p, prod.pieces.length ? prod.pieces[prod.pieces.length - 1].day : start);
  return { allocs: [...allocs, ...qc.allocs], brokeApart: !prod.keptTogether || qc.brokeApart };
}

function placeQc(s: Schedule, ledger: Ledger, job: Job, p: Policies, from: Day): { allocs: Allocation[]; brokeApart: boolean } {
  const qc = fill(s, ledger, job.reviewerId, qcHoursFor(job, p), from, p);
  const allocs = qc.pieces.map((pc) => ({ jobId: job.id, designerId: job.reviewerId, day: pc.day, hours: pc.hours, kind: 'qc' as const }));
  return { allocs, brokeApart: !qc.keptTogether };
}

function ledgerOf(allocs: Allocation[]): Ledger {
  const ledger: Ledger = new Map();
  for (const a of allocs) ledger.set(key(a.designerId, a.day), (ledger.get(key(a.designerId, a.day)) ?? 0) + a.hours);
  return ledger;
}

// The day a QC block may start: the day production finishes, or today if there is none left.
function qcStartFor(s: Schedule, job: Job, allocs: Allocation[]): Day {
  const prod = allocs.filter((a) => a.jobId === job.id && a.kind === 'production').map((a) => a.day);
  return prod.length ? Math.max(...prod) : Math.max(s.today, job.heldUntil ?? 0);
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

// pulledIn: Designers outside the change whose own work had to move, and the At-risk Jobs that saved.
type PulledIn = { designerId: string; forJobs: string[] };
type Plan = { allocs: Allocation[]; outcomes: JobOutcome[]; pulledIn?: PulledIn[] };

function planAll(s: Schedule, p: Policies, baseline: Allocation[]): Plan {
  const ledger: Ledger = new Map();
  const allocs: Allocation[] = [];
  for (const job of orderJobs(s, p, baseline)) allocs.push(...placeJob(s, ledger, job, p).allocs);
  return { allocs, outcomes: evaluate(s, allocs, p) };
}

// ---------- keeping the ripple small ----------

// The Designers a change lands on directly. null means everyone.
function touchedBy(s: Schedule, change: Change): Set<string> | null {
  switch (change.type) {
    case 'replan':
      return null;
    case 'urgent-job':
      return new Set([change.job.designerId]);
    case 'interruption':
    case 'overtime':
    case 'leave':
      return new Set([change.designerId]);
    case 'holiday':
      return new Set(s.designers.filter((d) => d.office === change.office).map((d) => d.id));
    case 'rework':
    case 'peer-review':
      return new Set([jobOf(s, change.jobId).designerId]);
    case 'change-reviewer':
      return new Set();
  }
}

// Overtime extends the Designer's day, so their days are re-planned too.
function touchedWith(s: Schedule, change: Change): Set<string> | null {
  const touched = touchedBy(s, change);
  if (!touched) return null;
  for (const o of change.overtime ?? []) touched.add(o.designerId);
  return touched;
}

// Re-plan only the touched Designers' days. Everyone else's work stays where it is. The only thing that
// lands on an untouched Designer is a QC block or a reassigned Job, and only in their free time.
function planTouched(s: Schedule, p: Policies, baseline: Allocation[], touched: Set<string>): Plan {
  const active = new Set(s.jobs.filter(isActive).map((j) => j.id));
  const was = (j: Job, kind: Allocation['kind']) => baseline.filter((a) => a.jobId === j.id && a.kind === kind);
  // Re-planned in full: the Job is on a touched Designer, is new, or has been given to someone else.
  const replan = new Set(
    s.jobs
      .filter((j) => active.has(j.id))
      .filter((j) => touched.has(j.designerId) || !baseline.some((a) => a.jobId === j.id) || was(j, 'production').some((a) => a.designerId !== j.designerId))
      .map((j) => j.id),
  );
  // Production stays put, but the QC block moves: its Reviewer is touched, or the Lead changed the Reviewer.
  const qcOnly = new Set(
    s.jobs
      .filter((j) => active.has(j.id) && !replan.has(j.id))
      .filter((j) => was(j, 'qc').some((a) => touched.has(a.designerId) || a.designerId !== j.reviewerId))
      .map((j) => j.id),
  );
  const fixed = baseline.filter((a) => active.has(a.jobId) && !replan.has(a.jobId) && !(qcOnly.has(a.jobId) && a.kind === 'qc'));
  const ledger = ledgerOf(fixed);
  const allocs = [...fixed];
  for (const job of orderJobs(s, p, baseline)) {
    if (replan.has(job.id)) allocs.push(...placeJob(s, ledger, job, p).allocs);
    else if (qcOnly.has(job.id)) allocs.push(...placeQc(s, ledger, job, p, qcStartFor(s, job, fixed)).allocs);
  }
  return { allocs, outcomes: evaluate(s, allocs, p) };
}

// "Try not to touch": freeze everyone else first. Then pull in one more Designer at a time, but only
// if re-planning their days saves an At-risk Job (a QC block on a full Reviewer, or a Job handed to a full Designer).
function planMinimal(s: Schedule, p: Policies, baseline: Allocation[], touched: Set<string>): Plan {
  const inPlay = new Set(touched);
  const pulledIn: PulledIn[] = [];
  let best = planTouched(s, p, baseline, inPlay);
  for (let i = 0; i < 4; i++) {
    const risky = new Set(best.outcomes.filter((o) => o.atRisk && !o.held).map((o) => o.jobId));
    const blockers = new Set(best.allocs.filter((a) => risky.has(a.jobId) && !inPlay.has(a.designerId)).map((a) => a.designerId));
    for (const j of s.jobs) if (risky.has(j.id) && !inPlay.has(j.reviewerId)) blockers.add(j.reviewerId);
    let pick: { id: string; plan: Plan } | null = null;
    for (const id of blockers) {
      const tried = planTouched(s, p, baseline, new Set([...inPlay, id]));
      if (riskCount(tried.outcomes) < riskCount((pick ?? { plan: best }).plan.outcomes)) pick = { id, plan: tried };
    }
    if (!pick) break;
    const saved = new Set(pick.plan.outcomes.filter((o) => !o.atRisk).map((o) => o.jobId));
    inPlay.add(pick.id);
    pulledIn.push({ designerId: pick.id, forJobs: [...risky].filter((id) => saved.has(id)) });
    best = pick.plan;
  }
  return { ...best, pulledIn };
}

const riskCount = (outcomes: JobOutcome[]) => outcomes.filter((o) => o.atRisk).length;

function plan(s: Schedule, p: Policies, baseline: Allocation[], touched: Set<string> | null): Plan {
  return p.ripple === 'touched-only' && touched ? planMinimal(s, p, baseline, touched) : planAll(s, p, baseline);
}

// Comparing options: At-risk Jobs first, then how many other Designers had to be pulled in.
const planScore = (r: Plan) => score(r.outcomes) + 5 * (r.pulledIn?.length ?? 0);

// ---------- changing the Reviewer ----------

// Someone else with the Job's Skill who can fit the QC block before the deadline, in free time only.
// Prefers the producing Designer's own Division, then the earliest finish.
export function suggestReviewer(s: Schedule, allocs: Allocation[], job: Job, p: Policies): { to: string; qcFinish: Day } | null {
  const others = allocs.filter((a) => !(a.jobId === job.id && a.kind === 'qc'));
  const from = qcStartFor(s, job, others);
  const home = designerOf(s, job.designerId).division;
  let best: { to: string; qcFinish: Day; sameDivision: boolean } | null = null;
  for (const d of s.designers) {
    if (d.id === job.designerId || d.id === job.reviewerId || !d.skills.includes(job.skill)) continue;
    const qc = placeQc(s, ledgerOf(others), { ...job, reviewerId: d.id }, p, from).allocs;
    if (!qc.length || qc.reduce((t, a) => t + a.hours, 0) < qcHoursFor(job, p) - EPS) continue;
    const qcFinish = Math.max(...qc.map((a) => a.day));
    if (qcFinish > job.deadline) continue;
    const sameDivision = d.division === home;
    if (!best || (sameDivision && !best.sameDivision) || (sameDivision === best.sameDivision && qcFinish < best.qcFinish)) {
      best = { to: d.id, qcFinish, sameDivision };
    }
  }
  return best && { to: best.to, qcFinish: best.qcFinish };
}

// Suggest a Reviewer change for Jobs that are At-risk only because of their QC block, and for Jobs whose
// QC block was the reason a Reviewer's own work had to move (a new Reviewer would leave that Designer alone).
function reviewerSuggestions(s: Schedule, allocs: Allocation[], outcomes: JobOutcome[], p: Policies, pulledIn: PulledIn[]): ReviewerSuggestion[] {
  const late = outcomes.filter((o) => o.atRisk && !o.held && o.reasons.every((r) => r.startsWith('QC block'))).map((o) => o.jobId);
  const pushedReviewer = pulledIn.flatMap((x) => x.forJobs.filter((id) => jobOf(s, id).reviewerId === x.designerId));
  return [...new Set([...late, ...pushedReviewer])].map((jobId) => {
    const job = jobOf(s, jobId);
    const best = suggestReviewer(s, allocs, job, p);
    return { jobId, from: job.reviewerId, to: best?.to ?? null, qcFinish: best?.qcFinish ?? null };
  });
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

function bestHome(s: Schedule, job: Job, scope: Policies['scope'], p: Policies, baseline: Allocation[], touched: Set<string> | null) {
  let best: { s: Schedule; plan: Plan } | null = null;
  for (const c of candidates(s, job, scope)) {
    const s2 = reassign(s, job.id, c.id);
    const result = plan(s2, p, baseline, touched);
    if (!best || planScore(result) < planScore(best.plan)) best = { s: s2, plan: result };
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

  const swaps: Record<string, string> = { ...change.reviewers };
  if (change.type === 'change-reviewer') swaps[change.jobId] = change.reviewerId;

  const overtime = [...(change.overtime ?? []), ...(change.type === 'overtime' ? [change] : [])];
  for (const o of overtime) {
    const byDay = ((next.overtime ??= {})[o.designerId] ??= {});
    byDay[o.day] = (byDay[o.day] ?? 0) + o.hours;
    notes.push(`${designerOf(next, o.designerId).name} works ${fmt(o.hours)}h Overtime on ${next.calendar.days[o.day]}. It is recorded for payment.`);
  }

  switch (change.type) {
    case 'replan':
    case 'change-reviewer':
    case 'overtime':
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
        if (swaps[jobId]) continue;
        notes.push(`${designerOf(current, change.designerId).name} was due to QC "${jobOf(current, jobId).title}" while away. The QC block waits for them unless the Lead changes the Reviewer.`);
      }
      break;
    }
  }

  // Reviewer changes go last, so they can name a Job the change has just added.
  const reviewerChanged: string[] = [];
  for (const [jobId, reviewerId] of Object.entries(swaps)) {
    const j = jobOf(next, jobId);
    if (reviewerId === j.designerId) {
      notes.push(`${designerOf(next, reviewerId).name} can't review "${j.title}": it's their own Job.`);
      continue;
    }
    j.reviewerId = reviewerId;
    reviewerChanged.push(jobId);
  }

  // 1. Does the change fit without moving anything already planned?
  // Overtime on its own is only worth approving if work moves into it, so it goes straight to a reflow.
  if (change.type !== 'replan' && change.type !== 'leave' && change.type !== 'overtime') {
    const fitted = fitInPlace(current, next, changedJobIds, reviewerChanged, p);
    if (fitted) {
      next.allocations = fitted;
      return finish('fits', next, current, p, notes, leaveDecisions);
    }
  }

  // 2. Reflow: re-plan in priority order, everyone or only the touched Designers.
  const baseline = current.allocations;
  const touched = touchedWith(current, change);
  for (const jobId of criticalJobs) {
    const scope = p.scope === 'designer' ? 'division' : p.scope; // a Critical Job must go to someone
    const job = jobOf(next, jobId);
    const best = bestHome(next, job, scope, p, baseline, touched);
    if (best) next = best.s;
    else {
      const reviewer = designerOf(next, job.reviewerId);
      const hint = reviewer.skills.includes(job.skill) && (scope === 'any-division' || reviewer.division === designerOf(next, job.designerId).division)
        ? ` ${reviewer.name} has it but is its Reviewer; changing the Reviewer would free ${reviewer.name} to take it.`
        : '';
      notes.push(`No one with the "${job.skill}" skill is available to take Critical Job "${job.title}".${hint}`);
    }
  }
  let result = plan(next, p, baseline, touched);

  // 3. Suggest moving At-risk Jobs to other Designers, if the scope allows it.
  if (p.scope !== 'designer') {
    for (let i = 0; i < 6; i++) {
      let improved: { s: Schedule; plan: Plan } | null = null;
      for (const o of result.outcomes.filter((o) => o.atRisk && !o.held)) {
        const job = jobOf(next, o.jobId);
        if (job.status !== 'accepted') continue; // don't hand over half-finished files or Jobs in QC
        const best = bestHome(next, job, p.scope, p, baseline, touched);
        if (best && planScore(best.plan) < planScore((improved ?? { plan: result }).plan)) improved = best;
      }
      if (!improved) break;
      next = improved.s;
      result = improved.plan;
    }
  }
  next.allocations = result.allocs;
  for (const x of result.pulledIn ?? []) {
    const jobs = x.forJobs.map((id) => `"${jobOf(next, id).title}"`).join(', ');
    notes.push(`${designerOf(next, x.designerId).name}'s own work had to move too, to keep ${jobs} on time.`);
  }
  return finish('reflow', next, current, p, notes, leaveDecisions, result.pulledIn ?? []);
}

// Changed Jobs are placed again in full; Jobs whose Reviewer changed only get a new QC block.
function fitInPlace(current: Schedule, next: Schedule, changedJobIds: string[], reviewerChanged: string[], p: Policies): Allocation[] | null {
  const qcOnly = reviewerChanged.filter((id) => !changedJobIds.includes(id));
  const kept = current.allocations.filter((a) => !changedJobIds.includes(a.jobId) && !(qcOnly.includes(a.jobId) && a.kind === 'qc'));
  const ledger = ledgerOf(kept);
  for (const [k, used] of ledger) {
    const [designerId, day] = k.split('|');
    if (used > capacity(next, designerId, Number(day)) + EPS) return null;
  }
  const added: Allocation[] = [];
  for (const job of orderJobs(next, p, current.allocations)) {
    const placed = changedJobIds.includes(job.id)
      ? placeJob(next, ledger, job, p)
      : qcOnly.includes(job.id)
        ? placeQc(next, ledger, job, p, qcStartFor(next, job, kept))
        : null;
    if (!placed) continue;
    if (placed.brokeApart) return null;
    added.push(...placed.allocs);
  }
  const all = [...kept, ...added];
  const outcomes = evaluate(next, all, p).filter((o) => changedJobIds.includes(o.jobId) || qcOnly.includes(o.jobId));
  return outcomes.some((o) => o.atRisk) ? null : all;
}

function finish(
  kind: Proposal['kind'],
  next: Schedule,
  current: Schedule,
  p: Policies,
  notes: string[],
  leaveDecisions: Proposal['leaveDecisions'],
  pulledIn: PulledIn[] = [],
): Proposal {
  const changes: JobChange[] = [];
  for (const job of next.jobs.filter(isActive)) {
    const before = current.jobs.find((j) => j.id === job.id);
    const b = before ? describePlan(current, job.id) : '(new)';
    const a = describePlan(next, job.id);
    const from = before ? before.designerId : job.reassignedFrom;
    const moved = from !== undefined && from !== job.designerId;
    const newReviewer = before !== undefined && before.reviewerId !== job.reviewerId;
    if (a !== b || moved || newReviewer) {
      changes.push({
        jobId: job.id,
        before: b,
        after: a,
        reassigned: moved ? { from: from!, to: job.designerId } : undefined,
        reviewer: newReviewer ? { from: before!.reviewerId, to: job.reviewerId } : undefined,
      });
    }
  }
  const outcomes = evaluate(next, next.allocations, p);
  const suggestions = reviewerSuggestions(next, next.allocations, outcomes, p, pulledIn);
  return { kind, schedule: next, outcomes, changes, leaveDecisions, reviewerSuggestions: suggestions, notes };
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
