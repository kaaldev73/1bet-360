import { capacityOf } from './capacity';
import type { Allocation, AtRiskReason, Change, Day, Job, JobOutcome, PlanningSettings, Proposal, Schedule } from './types';

const EPS = 1e-9;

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

function activeJobs(s: Schedule): Job[] {
  return s.jobs.filter((j) => j.remainingHours > EPS);
}

// Earliest deadline first; ties by Job id so the plan is stable.
function byDeadline(jobs: Job[]): Job[] {
  return [...jobs].sort((a, b) => a.deadline - b.deadline || a.id.localeCompare(b.id));
}

// Production goes on the Job's Designer as soon as possible, split across days where needed.
function planAll(s: Schedule, settings: PlanningSettings): Allocation[] {
  const allocations: Allocation[] = [];
  const used = new Map<string, number>(); // "designer|day" -> hours planned
  const key = (designerId: string, day: Day) => designerId + '|' + day;
  for (const job of byDeadline(activeJobs(s))) {
    let left = job.remainingHours;
    for (let day = 0; day < s.calendar.days.length && left > EPS; day++) {
      const free = capacityOf(s, job.designerId, day) - (used.get(key(job.designerId, day)) ?? 0);
      const take = left <= free + EPS ? left : roundDown(free, settings.step);
      if (take <= EPS) continue;
      allocations.push({ jobId: job.id, designerId: job.designerId, day, hours: take, kind: 'production' });
      used.set(key(job.designerId, day), (used.get(key(job.designerId, day)) ?? 0) + take);
      left -= take;
    }
  }
  return allocations;
}

// A split piece is a whole number of steps; step 0 means any amount.
function roundDown(hours: number, step: number): number {
  return step ? Math.floor(hours / step + EPS) * step : hours;
}

function outcomeOf(s: Schedule, job: Job): JobOutcome {
  const mine = s.allocations.filter((a) => a.jobId === job.id);
  const days = mine.map((a) => a.day);
  const finish = days.length ? Math.max(...days) : null;
  const unplanned = job.remainingHours - mine.reduce((t, a) => t + a.hours, 0);
  const reasons: AtRiskReason[] = [];
  if (unplanned > EPS) reasons.push({ kind: 'production-unplanned', hours: unplanned });
  else if (finish !== null && finish > job.deadline) reasons.push({ kind: 'production-late' });
  return {
    jobId: job.id,
    designerId: job.designerId,
    finish,
    atRisk: reasons.length > 0,
    reasons,
    pieces: new Set(days).size,
  };
}
