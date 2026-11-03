// The ONEBET 360 Dataverse tables the capacity timeline reads, as the Web API returns their rows.
// Logical names use the publisher prefix `obt_`. Lookups come back as `_<column>_value` holding the row's id.
// Dates are Date Only columns, returned as ISO dates such as "2026-11-02".

// Choice values start at the publisher's option value prefix (assumed 10000 until ticket 01 fixes it).
export const DIVISION = {
  100000000: 'Global',
  100000001: 'Brand & Comms',
  100000002: 'M&A',
  100000003: 'Business Optimization',
} as const;

export const JOB_STATUS = {
  accepted: 100000000,
  workInProgress: 100000001,
  peerReviewQc: 100000002,
  leadReview: 100000003,
  finalInspection: 100000004,
  completed: 100000005,
} as const;

export const ALLOCATION_KIND = { production: 100000000, qc: 100000001 } as const;

export const PROPOSAL_KIND = { fits: 100000000, reflow: 100000001 } as const;

export const PROPOSAL_DECISION = { approved: 100000000, rejected: 100000001 } as const;

export interface DesignerRow {
  obt_designerid: string;
  obt_name: string;
  obt_productioncapacity: number | null; // hours per working day; blank means 7
  obt_division: number; // DIVISION
  obt_office: string; // matches obt_publicholiday.obt_office
}

export interface SkillRow {
  obt_skillid: string;
  obt_name: string;
}

// The intersect table of the Designer ↔ Skill many-to-many relationship.
export interface DesignerSkillRow {
  obt_designerid: string;
  obt_skillid: string;
}

export interface JobRow {
  obt_jobid: string;
  obt_name: string; // the Job's title
  _obt_designer_value: string;
  _obt_reviewer_value: string;
  _obt_skill_value: string; // the required Skill
  obt_jobtype: number | null; // Job type choice; not used in planning yet
  obt_estimatedhours: number;
  obt_remaininghours: number;
  obt_deadline: string;
  obt_status: number; // JOB_STATUS
  obt_qcblockhours: number | null; // QC block size the Lead entered; not read until ticket 12's Lead-entered option
  obt_urgent: boolean; // added by a Lead as urgent work
}

export interface PlannedAllocationRow {
  obt_plannedallocationid: string;
  _obt_job_value: string;
  _obt_designer_value: string;
  obt_date: string;
  obt_hours: number;
  obt_kind: number; // ALLOCATION_KIND
}

export interface LeaveRow {
  obt_leaveid: string;
  _obt_designer_value: string;
  obt_startdate: string; // first day of leave
  obt_enddate: string; // last day of leave, inclusive
}

export interface PublicHolidayRow {
  obt_publicholidayid: string;
  obt_name: string;
  obt_office: string;
  obt_date: string;
}

export interface InterruptionRow {
  obt_interruptionid: string;
  _obt_designer_value: string;
  obt_date: string;
  obt_hours: number;
}

// A proposal the Lead approved or rejected, kept for audit. Written, never read by the timeline. Who decided and
// when are the row's own Created By and Created On, which Dataverse sets.
export interface ReflowProposalRow {
  obt_reflowproposalid: string;
  obt_name: string; // one line: what changed
  obt_kind: number; // PROPOSAL_KIND
  obt_decision: number; // PROPOSAL_DECISION
  obt_change: string; // the engine's Change, as JSON
  obt_settings: string; // the PlanningSettings the proposal was built with, as JSON
  obt_summary: string; // each changed Job's plan before and after, then the proposal's notes, one per line
  obt_changeddesigners: string; // ids of the Designers whose plans an approval changed, as a JSON array, for the
  // notification flow; "[]" for a rejection
}

export interface Tables {
  obt_designer: DesignerRow;
  obt_skill: SkillRow;
  obt_designer_skill: DesignerSkillRow;
  obt_job: JobRow;
  obt_plannedallocation: PlannedAllocationRow;
  obt_leave: LeaveRow;
  obt_publicholiday: PublicHolidayRow;
  obt_interruption: InterruptionRow;
}

export type Table = keyof Tables;
export const TABLES: Table[] = [
  'obt_designer', 'obt_skill', 'obt_designer_skill', 'obt_job',
  'obt_plannedallocation', 'obt_leave', 'obt_publicholiday', 'obt_interruption',
];
export type Rows = { [T in Table]: Tables[T][] };

// The columns to select from each table: every key of its row type.
export const COLUMNS: { [T in Table]: (keyof Tables[T])[] } = {
  obt_designer: ['obt_designerid', 'obt_name', 'obt_productioncapacity', 'obt_division', 'obt_office'],
  obt_skill: ['obt_skillid', 'obt_name'],
  obt_designer_skill: ['obt_designerid', 'obt_skillid'],
  obt_job: [
    'obt_jobid', 'obt_name', '_obt_designer_value', '_obt_reviewer_value', '_obt_skill_value', 'obt_jobtype',
    'obt_estimatedhours', 'obt_remaininghours', 'obt_deadline', 'obt_status', 'obt_qcblockhours', 'obt_urgent',
  ],
  obt_plannedallocation: [
    'obt_plannedallocationid', '_obt_job_value', '_obt_designer_value', 'obt_date', 'obt_hours', 'obt_kind',
  ],
  obt_leave: ['obt_leaveid', '_obt_designer_value', 'obt_startdate', 'obt_enddate'],
  obt_publicholiday: ['obt_publicholidayid', 'obt_name', 'obt_office', 'obt_date'],
  obt_interruption: ['obt_interruptionid', '_obt_designer_value', 'obt_date', 'obt_hours'],
};

// The tables the timeline writes to when the Lead approves or rejects a proposal, and the rows it creates in them.
export interface WriteTables {
  obt_job: JobRow;
  obt_plannedallocation: PlannedAllocationRow;
  obt_reflowproposal: ReflowProposalRow;
}
export type WriteTable = keyof WriteTables;
export type RowCreate = { [T in WriteTable]: { table: T; row: WriteTables[T] } }[WriteTable];
// Approving a reflow deletes the planned allocations that moved.
export interface RowDelete {
  table: 'obt_plannedallocation';
  id: string;
}
export type RowWrite = RowCreate | RowDelete;

// How each written table's lookups are sent: `_<column>_value` becomes `<navigation property>@odata.bind`
// pointing at a row in the target table. Navigation properties use the lookup's schema name, assumed here
// to be the logical name with a capital after the prefix. Check them against the solution once ticket 01's
// dev environment exists.
export const LOOKUPS: { [T in WriteTable]: Record<string, { navigation: string; entitySet: string }> } = {
  obt_job: {
    _obt_designer_value: { navigation: 'obt_Designer', entitySet: 'obt_designers' },
    _obt_reviewer_value: { navigation: 'obt_Reviewer', entitySet: 'obt_designers' },
    _obt_skill_value: { navigation: 'obt_Skill', entitySet: 'obt_skills' },
  },
  obt_plannedallocation: {
    _obt_job_value: { navigation: 'obt_Job', entitySet: 'obt_jobs' },
    _obt_designer_value: { navigation: 'obt_Designer', entitySet: 'obt_designers' },
  },
  obt_reflowproposal: {},
};

export const ENTITY_SETS: { [T in WriteTable]: string } = {
  obt_job: 'obt_jobs',
  obt_plannedallocation: 'obt_plannedallocations',
  obt_reflowproposal: 'obt_reflowproposals',
};

// Where rows come from: the PCF Web API in the app, an in-memory fake in tests.
export interface RowSource {
  rows<T extends Table>(table: T): Promise<Tables[T][]>;
}

// Where approved changes go. All of a commit's writes happen, or none do.
export interface RowSink {
  commit(writes: RowWrite[]): Promise<void>;
}

export type RowStore = RowSource & RowSink;
