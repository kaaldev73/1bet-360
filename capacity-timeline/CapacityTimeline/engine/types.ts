// The planning engine's shapes. Trimmed to what the read-only timeline needs; later tickets add fields.

export type Day = number; // index into Calendar.days, which holds working days only

export interface Calendar {
  days: string[]; // ISO dates of the working days, e.g. "2026-11-02"
  holidays: Record<string, Day[]>; // office -> regional public holidays
}

export interface Designer {
  id: string;
  name: string;
  division: string;
  office: string;
  productionCapacity: number; // hours per working day, 7 by default
  skills: string[];
}

// In production: accepted, or in progress. Then peer review QC, where only its QC block is left to plan, then lead
// review, where nothing is left to plan unless it fails and gets Rework.
export type JobStatus = 'accepted' | 'wip' | 'peer-qc' | 'lead-review';

export interface Job {
  id: string;
  title: string;
  designerId: string;
  reviewerId: string;
  skill: string;
  estimatedHours: number;
  remainingHours: number; // production hours still to do; 0 once the Job reaches peer review QC
  deadline: Day; // production and the QC block must be done by the end of this day
  status: JobStatus;
  urgent?: boolean; // added by the Lead as urgent work
  critical?: boolean; // the Lead marked it Critical, so it may be reassigned even in progress
  heldUntil?: Day; // Held during its Designer's emergency leave: nothing is planned before this day, their return
  renegotiate?: boolean; // its deadline is flagged for renegotiation with the Stakeholder
  qcHours?: number; // the QC block size the Lead entered, used when the QC size setting is "entered by the Lead"
  reworkHours?: number; // Rework hours from failed reviews so far; they count towards a QC block's 15%
  reworkFirst?: boolean; // its Rework jumps to the front of the queue, ahead of work in progress
}

export interface Allocation {
  jobId: string;
  designerId: string;
  day: Day;
  hours: number;
  kind: 'production' | 'qc'; // production on the Job's Designer, the QC block on its Reviewer
}

export interface Schedule {
  calendar: Calendar;
  designers: Designer[];
  jobs: Job[];
  leave: Record<string, Day[]>; // designer -> leave days
  interruptions: Record<string, Record<Day, number>>; // designer -> day -> hours lost
  overtime: Record<string, Record<Day, number>>; // designer -> day -> Overtime hours the Lead approved
  allocations: Allocation[];
}

// Overtime hours the Lead approves for a Designer on a day, for a Job where known. Approved Overtime is for planning
// only: pay uses the actual Overtime logged in Time entries.
export interface Overtime {
  designerId: string;
  day: Day;
  hours: number;
  jobId?: string;
}

// The Lead's planning rules. Every proposal is built with one set, and records it.
export interface PlanningSettings {
  priority: 'deadline' | 'keep-order'; // earliest deadline first, or keep the current order with urgent Jobs at the front
  preemptInProgress: boolean; // whether a reflow may move a Job that is in progress
  step: 0.5 | 1 | 0; // split granularity: half hours, whole hours, or any amount
  contiguous: boolean; // a split Job must be worked on every working day from start to finish, or may skip days
  scope: 'division' | 'designer' | 'any-division'; // who a reflow may reassign a Job to: same Division, no one, or any Division
  qcWhen: 'up-front' | 'at-peer-review'; // QC blocks planned with their Job, or only once it reaches peer review QC
  qcSize: 'fraction' | 'lead-entered'; // 15% of Estimated hours rounded up to half an hour, or the Lead's per Job
  rework: 'queue' | 'front' | 'unplanned'; // Rework queued by deadline, jumping to the front, or not planned
}

export const defaultSettings: PlanningSettings = {
  priority: 'deadline', preemptInProgress: false, step: 0.5, contiguous: false, scope: 'division',
  qcWhen: 'up-front', qcSize: 'fraction', rework: 'queue',
};

// Any change can carry Reviewer changes and Overtime the Lead approves alongside it. Only those Jobs' QC blocks move
// for Reviewer changes; Overtime re-plans its Designer's days.
export type Change = (
  | { type: 'replan' } // plan every active Job from scratch
  | { type: 'urgent-job'; job: Job } // a new Job the Lead adds as urgent
  | { type: 'interruption'; designerId: string; day: Day; hours: number } // time a Designer lost on a day
  | ({ type: 'overtime' } & Overtime) // Overtime the Lead approves on its own
  | { type: 'holiday'; office: string; day: Day } // a regional public holiday for every Designer in an office
  | { type: 'change-reviewer'; jobId: string; reviewerId: string } // the Lead gives a Job another Reviewer
  // A Designer's emergency leave, from and to inclusive. The Lead's decisions override the suggested ones, per Job.
  | { type: 'leave'; designerId: string; from: Day; to: Day; decisions?: Record<string, LeaveDecisionKind> }
  | { type: 'peer-review'; jobId: string } // a Job in production reaches peer review QC: its production is done
  | { type: 'rework'; jobId: string; hours: number } // a Job fails peer review QC or lead review, with this much Rework
) & {
  reviewers?: Record<string, string>; // Job id -> its new Reviewer
  overtime?: Overtime[];
};

// What happens to a Job its Designer's emergency leave affects: Critical Jobs may go to someone else, even in
// progress; Held Jobs wait for the Designer's return, with their deadline flagged for renegotiation.
export type LeaveDecisionKind = 'critical' | 'held';

export interface LeaveDecision {
  jobId: string;
  suggested: LeaveDecisionKind; // Critical when the deadline is within 2 working days of the leave starting
  decision: LeaveDecisionKind; // the Lead's, which is the suggestion unless they overrode it
  onTime: boolean; // whether the Job makes its deadline in the proposal; a Held Job is flagged either way
}

export type AtRiskReason =
  | { kind: 'production-late' } // production finishes after the deadline
  | { kind: 'production-unplanned'; hours: number } // hours that don't fit in the planning window
  | { kind: 'qc-late' } // the QC block finishes after the deadline
  | { kind: 'qc-unplanned'; hours: number }; // QC block hours that don't fit in the planning window

export interface JobOutcome {
  jobId: string;
  designerId: string;
  finish: Day | null; // last production day
  qcFinish: Day | null; // last QC block day
  atRisk: boolean;
  reasons: AtRiskReason[];
  held: boolean; // waiting for its Designer's return from emergency leave
  pieces: number; // production days used
}

// A Job whose plan the proposal changes: its production and QC pieces before and after.
export interface JobChange {
  jobId: string;
  before: Allocation[] | null; // null for a Job the change adds
  after: Allocation[];
  reassigned?: { from: string; to: string }; // Designers, when the proposal gives the Job to someone else
  reviewer?: { from: string; to: string }; // when the Lead changed the Job's Reviewer
  leave?: LeaveDecisionKind; // when emergency leave makes the Job Critical, or Held
}

// A new Reviewer the proposal suggests for a Job whose QC block is late, or forced its Reviewer's own work to move.
export interface ReviewerSuggestion {
  jobId: string;
  from: string;
  to: string | null; // null when no one with the Skill can fit the QC block in free time before the deadline
  qcFinish: Day | null; // the day the QC block would finish with the suggested Reviewer
}

// A Designer the change didn't land on, whose days a reflow re-planned to keep these Jobs from being At-risk.
export interface PulledIn {
  designerId: string;
  forJobs: string[];
}

export interface Proposal {
  kind: 'fits' | 'reflow'; // fits: nothing already planned moves, so the Lead just confirms it
  settings: PlanningSettings; // the settings it was built with
  schedule: Schedule; // becomes the current schedule when the Lead approves
  outcomes: JobOutcome[];
  changes: JobChange[];
  pulledIn: PulledIn[]; // in the order they were pulled in
  leaveDecisions: LeaveDecision[]; // emergency leave only: one per affected Job
  reviewerSuggestions: ReviewerSuggestion[]; // reflows only
  overtimeTotals: Record<string, number>; // Designer id -> approved Overtime hours in the schedule, for those with any
  notes: string[]; // plain-English explanations for the Lead
}
