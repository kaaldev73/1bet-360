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
    'obt_estimatedhours', 'obt_remaininghours', 'obt_deadline', 'obt_status', 'obt_qcblockhours',
  ],
  obt_plannedallocation: [
    'obt_plannedallocationid', '_obt_job_value', '_obt_designer_value', 'obt_date', 'obt_hours', 'obt_kind',
  ],
  obt_leave: ['obt_leaveid', '_obt_designer_value', 'obt_startdate', 'obt_enddate'],
  obt_publicholiday: ['obt_publicholidayid', 'obt_name', 'obt_office', 'obt_date'],
  obt_interruption: ['obt_interruptionid', '_obt_designer_value', 'obt_date', 'obt_hours'],
};

// Where rows come from: the PCF Web API in the app, an in-memory fake in tests.
export interface RowSource {
  rows<T extends Table>(table: T): Promise<Tables[T][]>;
}
