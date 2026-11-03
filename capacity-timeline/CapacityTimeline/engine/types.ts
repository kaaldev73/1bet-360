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

export type JobStatus = 'accepted' | 'wip';

export interface Job {
  id: string;
  title: string;
  designerId: string;
  reviewerId: string;
  skill: string;
  estimatedHours: number;
  remainingHours: number; // production hours still to do
  deadline: Day; // production and the QC block must be done by the end of this day
  status: JobStatus;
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
  allocations: Allocation[];
}

export interface PlanningSettings {
  step: 0.5 | 1 | 0; // split granularity: half hours, whole hours, or any amount
}

export const defaultSettings: PlanningSettings = { step: 0.5 };

export type Change = { type: 'replan' };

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
  pieces: number; // production days used
}

export interface Proposal {
  kind: 'fits' | 'reflow';
  schedule: Schedule; // becomes the current schedule when the Lead approves
  outcomes: JobOutcome[];
}
