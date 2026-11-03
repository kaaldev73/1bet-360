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

export const PRIORITY = { deadline: 100000000, 'keep-order': 100000001 } as const;

export const SPLIT_STEP = { half: 100000000, whole: 100000001, any: 100000002 } as const;

export const REASSIGN_SCOPE = { division: 100000000, designer: 100000001, 'any-division': 100000002 } as const;

export const QC_WHEN = { 'up-front': 100000000, 'at-peer-review': 100000001 } as const;

export const QC_SIZE = { fraction: 100000000, 'lead-entered': 100000001 } as const;

export const REWORK = { queue: 100000000, front: 100000001, unplanned: 100000002 } as const;

export const TIME_ENTRY_LINE = { job: 100000000, qc: 100000001, interruption: 100000002, overtime: 100000003 } as const;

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
  obt_qcblockhours: number | null; // QC block size the Lead entered, used when QC blocks are sized by the Lead
  obt_urgent: boolean; // added by a Lead as urgent work
  obt_critical: boolean; // the Lead marked it Critical on emergency leave, so it may be reassigned even in progress
  obt_helduntil: string | null; // Held on emergency leave: nothing is planned before this date, the Designer's return
  obt_renegotiate: boolean; // its deadline is flagged for renegotiation with the Stakeholder
  obt_reworkhours: number | null; // Rework hours from failed reviews so far; blank is none
  obt_reworkfirst: boolean; // its Rework jumps to the front of the queue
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

// Overtime hours a Lead approved for a Designer on a day, for a Job where known. Only the Lead security role may create
// one. Who approved it, and when, are the row's own Created By and Created On, which Dataverse sets. It is for planning:
// pay uses the actual Overtime on Time entries.
export interface OvertimeApprovalRow {
  obt_overtimeapprovalid: string;
  _obt_designer_value: string;
  obt_date: string;
  obt_hours: number;
  _obt_job_value: string | null; // the Job the Overtime is for, where known
}

// One line of a Designer's Time entry: the actual hours they worked on a day on a Job, a QC block, an Interruption or
// Overtime. Designers log them in the app; the timeline neither reads nor writes them. The "Actual Overtime" view
// lists the Overtime lines per Designer per day, for payment.
export interface TimeEntryRow {
  obt_timeentryid: string;
  _obt_designer_value: string;
  obt_date: string;
  obt_line: number; // TIME_ENTRY_LINE
  obt_hours: number; // actual hours
  _obt_job_value: string | null; // the Job worked on or reviewed; for an Overtime line, the Job it was for, where known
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

// The Lead's planning rules: one record for the whole Design Capability. Blank columns mean the default. Only the
// Lead security role may write to it.
export interface PlanningSettingsRow {
  obt_planningsettingsid: string;
  obt_name: string;
  obt_priority: number | null; // PRIORITY; blank is earliest deadline first
  obt_preemptinprogress: boolean | null; // blank is no
  obt_splitstep: number | null; // SPLIT_STEP; blank is half hours
  obt_contiguous: boolean | null; // blank is no: split Jobs may skip days
  obt_reassignscope: number | null; // REASSIGN_SCOPE; blank is the same Division
  obt_qcwhen: number | null; // QC_WHEN; blank is up front
  obt_qcsize: number | null; // QC_SIZE; blank is 15% of Estimated hours
  obt_rework: number | null; // REWORK; blank is queued by deadline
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
  obt_overtimeapproval: OvertimeApprovalRow;
  obt_planningsettings: PlanningSettingsRow;
}

export type Table = keyof Tables;
// The tables a Schedule is loaded from.
export type ScheduleTable = Exclude<Table, 'obt_planningsettings'>;
export const TABLES: ScheduleTable[] = [
  'obt_designer', 'obt_skill', 'obt_designer_skill', 'obt_job',
  'obt_plannedallocation', 'obt_leave', 'obt_publicholiday', 'obt_interruption', 'obt_overtimeapproval',
];
export type Rows = { [T in ScheduleTable]: Tables[T][] };

// The columns to select from each table: every key of its row type.
export const COLUMNS: { [T in Table]: (keyof Tables[T])[] } = {
  obt_designer: ['obt_designerid', 'obt_name', 'obt_productioncapacity', 'obt_division', 'obt_office'],
  obt_skill: ['obt_skillid', 'obt_name'],
  obt_designer_skill: ['obt_designerid', 'obt_skillid'],
  obt_job: [
    'obt_jobid', 'obt_name', '_obt_designer_value', '_obt_reviewer_value', '_obt_skill_value', 'obt_jobtype',
    'obt_estimatedhours', 'obt_remaininghours', 'obt_deadline', 'obt_status', 'obt_qcblockhours', 'obt_urgent',
    'obt_critical', 'obt_helduntil', 'obt_renegotiate', 'obt_reworkhours', 'obt_reworkfirst',
  ],
  obt_plannedallocation: [
    'obt_plannedallocationid', '_obt_job_value', '_obt_designer_value', 'obt_date', 'obt_hours', 'obt_kind',
  ],
  obt_leave: ['obt_leaveid', '_obt_designer_value', 'obt_startdate', 'obt_enddate'],
  obt_publicholiday: ['obt_publicholidayid', 'obt_name', 'obt_office', 'obt_date'],
  obt_interruption: ['obt_interruptionid', '_obt_designer_value', 'obt_date', 'obt_hours'],
  obt_overtimeapproval: ['obt_overtimeapprovalid', '_obt_designer_value', 'obt_date', 'obt_hours', '_obt_job_value'],
  obt_planningsettings: [
    'obt_planningsettingsid', 'obt_name', 'obt_priority', 'obt_preemptinprogress', 'obt_splitstep', 'obt_contiguous',
    'obt_reassignscope', 'obt_qcwhen', 'obt_qcsize', 'obt_rework',
  ],
};

// The tables the timeline writes to when the Lead approves or rejects a proposal or saves Planning settings, and
// the rows it creates in them. An approved Interruption, regional public holiday, emergency leave or Overtime is saved
// with its proposal.
export interface WriteTables {
  obt_job: JobRow;
  obt_plannedallocation: PlannedAllocationRow;
  obt_leave: LeaveRow;
  obt_interruption: InterruptionRow;
  obt_publicholiday: PublicHolidayRow;
  obt_overtimeapproval: OvertimeApprovalRow;
  obt_reflowproposal: ReflowProposalRow;
  obt_planningsettings: PlanningSettingsRow;
}
export type WriteTable = keyof WriteTables;
export type RowCreate = { [T in WriteTable]: { table: T; row: WriteTables[T] } }[WriteTable];
// Approving a reflow deletes the planned allocations that moved.
export interface RowDelete {
  table: 'obt_plannedallocation';
  id: string;
}
// Saving Planning settings changes the existing record's columns. Approving a reassignment changes a Job's Designer,
// approving a Reviewer change its Reviewer, approving emergency leave its Critical or Held flags, and approving peer
// review QC or Rework its status, remaining hours and Rework.
export type RowUpdate =
  | { table: 'obt_planningsettings'; id: string; update: Partial<PlanningSettingsRow> }
  | {
    table: 'obt_job';
    id: string;
    update: Partial<Pick<JobRow,
      | '_obt_designer_value' | '_obt_reviewer_value' | 'obt_critical' | 'obt_helduntil' | 'obt_renegotiate'
      | 'obt_status' | 'obt_remaininghours' | 'obt_reworkhours' | 'obt_reworkfirst'>>;
  };
export type RowWrite = RowCreate | RowDelete | RowUpdate;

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
  obt_leave: {
    _obt_designer_value: { navigation: 'obt_Designer', entitySet: 'obt_designers' },
  },
  obt_interruption: {
    _obt_designer_value: { navigation: 'obt_Designer', entitySet: 'obt_designers' },
  },
  obt_publicholiday: {},
  obt_overtimeapproval: {
    _obt_designer_value: { navigation: 'obt_Designer', entitySet: 'obt_designers' },
    _obt_job_value: { navigation: 'obt_Job', entitySet: 'obt_jobs' },
  },
  obt_reflowproposal: {},
  obt_planningsettings: {},
};

export const ENTITY_SETS: { [T in WriteTable]: string } = {
  obt_job: 'obt_jobs',
  obt_plannedallocation: 'obt_plannedallocations',
  obt_leave: 'obt_leaves',
  obt_interruption: 'obt_interruptions',
  obt_publicholiday: 'obt_publicholidaies', // as Dataverse pluralises a name ending in y; check against the solution
  obt_overtimeapproval: 'obt_overtimeapprovals',
  obt_reflowproposal: 'obt_reflowproposals',
  obt_planningsettings: 'obt_planningsettingses',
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
