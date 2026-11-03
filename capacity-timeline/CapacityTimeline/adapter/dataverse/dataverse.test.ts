import { describe, expect, it } from 'vitest';
import { defaultSettings, proposeReflow } from '../../engine';
import type { Change, Job, PlanningSettings, Schedule } from '../../engine';
import { fixtureAdapter } from '../fixture';
import { dataverseAdapter, scheduleToRows } from './index';
import type { PlanningWindow } from './index';
import { sampleTeamSeed, SAMPLE_WINDOW } from './seed';
import {
  ALLOCATION_KIND, JOB_STATUS, PRIORITY, PROPOSAL_DECISION, PROPOSAL_KIND, QC_SIZE, QC_WHEN, REASSIGN_SCOPE, REWORK, SPLIT_STEP,
} from './schema';
import type {
  DesignerRow, JobRow, PlanningSettingsRow, RowCreate, RowDelete, Rows, RowStore, RowWrite, Table, Tables,
} from './schema';

type SettingsRows = { obt_planningsettings: PlanningSettingsRow[] };

// An in-memory stand-in for Dataverse: hands back the rows it was given, as changed by the commits since.
// Each commit is kept, so tests can see what was written and in how many operations.
type FakeDataverse = RowStore & { commits: RowWrite[][] };
const fakeDataverse = (given: Partial<Rows & SettingsRows>): FakeDataverse => {
  const rows: Partial<Record<string, object[]>> = structuredClone(given);
  const id = (table: string, row: object) => (row as Record<string, unknown>)[`${table}id`];
  const commits: RowWrite[][] = [];
  return {
    commits,
    async rows<T extends Table>(table: T) {
      return (rows[table] ?? []) as unknown as Tables[T][];
    },
    async commit(writes) {
      commits.push(writes);
      for (const w of writes) {
        if ('row' in w) (rows[w.table] ??= []).push(w.row);
        else if ('update' in w) rows[w.table] = (rows[w.table] ?? []).map((r) => (id(w.table, r) === w.id ? { ...r, ...w.update } : r));
        else rows[w.table] = (rows[w.table] ?? []).filter((r) => id(w.table, r) !== w.id);
      }
    },
  };
};

const creates = (writes: RowWrite[]) => writes.filter((w): w is RowCreate => 'row' in w);
const deletes = (writes: RowWrite[]) => writes.filter((w): w is RowDelete => !('row' in w) && !('update' in w));
// Loading gives back rows in store order, so plans are compared piece by piece in a fixed order.
const byPiece = (s: Schedule): Schedule => ({
  ...s,
  allocations: [...s.allocations].sort((a, b) =>
    a.jobId.localeCompare(b.jobId) || a.kind.localeCompare(b.kind) || a.designerId.localeCompare(b.designerId) || a.day - b.day),
});

const adapterOver = (store: RowStore, w: PlanningWindow) => dataverseAdapter(store, w);

const window = { start: '2026-11-02', days: 5 }; // Mon 2 Nov to Fri 6 Nov 2026

const designerRow = (id: string, more: Partial<DesignerRow> = {}): DesignerRow => ({
  obt_designerid: id, obt_name: id, obt_productioncapacity: 7, obt_division: 100000000, obt_office: 'North', ...more,
});

const jobRow = (id: string, designer: string, more: Partial<JobRow> = {}): JobRow => ({
  obt_jobid: id, obt_name: `Job ${id}`, _obt_designer_value: designer, _obt_reviewer_value: 'ben',
  _obt_skill_value: 'sk-print', obt_jobtype: null, obt_estimatedhours: 10, obt_remaininghours: 10, obt_qcblockhours: null,
  obt_deadline: '2026-11-05', obt_status: JOB_STATUS.accepted, obt_urgent: false, obt_critical: false, obt_helduntil: null,
  obt_renegotiate: false, obt_reworkhours: null, obt_reworkfirst: false, ...more,
});

describe('Dataverse adapter', () => {
  it('loads Designers, their Skills, Jobs and the stored plan into a Schedule', async () => {
    const source = fakeDataverse({
      obt_designer: [designerRow('asha', { obt_name: 'Asha' }), designerRow('ben', { obt_division: 100000001, obt_office: 'South' })],
      obt_skill: [{ obt_skillid: 'sk-print', obt_name: 'print' }, { obt_skillid: 'sk-motion', obt_name: 'motion' }],
      obt_designer_skill: [
        { obt_designerid: 'asha', obt_skillid: 'sk-print' },
        { obt_designerid: 'ben', obt_skillid: 'sk-print' },
        { obt_designerid: 'ben', obt_skillid: 'sk-motion' },
      ],
      obt_job: [jobRow('J1', 'asha', { obt_remaininghours: 6, obt_status: JOB_STATUS.workInProgress })],
      obt_plannedallocation: [
        { obt_plannedallocationid: 'a1', _obt_job_value: 'J1', _obt_designer_value: 'asha', obt_date: '2026-11-03', obt_hours: 6, obt_kind: ALLOCATION_KIND.production },
      ],
    });

    const s = await adapterOver(source, window).load();

    expect(s).toEqual({
      calendar: { days: ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'], holidays: {} },
      designers: [
        { id: 'asha', name: 'Asha', division: 'Global', office: 'North', productionCapacity: 7, skills: ['print'] },
        { id: 'ben', name: 'ben', division: 'Brand & Comms', office: 'South', productionCapacity: 7, skills: ['print', 'motion'] },
      ],
      jobs: [{
        id: 'J1', title: 'Job J1', designerId: 'asha', reviewerId: 'ben', skill: 'print',
        estimatedHours: 10, remainingHours: 6, deadline: 3, status: 'wip',
      }],
      leave: {},
      interruptions: {},
      overtime: {},
      allocations: [{ jobId: 'J1', designerId: 'asha', day: 1, hours: 6, kind: 'production' }],
    });
  });

  it('turns leave, regional public holidays and Interruptions into working days inside the window', async () => {
    const source = fakeDataverse({
      obt_designer: [designerRow('asha'), designerRow('ben', { obt_office: 'South' })],
      obt_leave: [
        // Thu 29 Oct to Tue 3 Nov: only Mon and Tue fall inside the window
        { obt_leaveid: 'l1', _obt_designer_value: 'asha', obt_startdate: '2026-10-29', obt_enddate: '2026-11-03' },
        // Fri 6 Nov to Mon 9 Nov: the weekend and Monday fall outside the window
        { obt_leaveid: 'l2', _obt_designer_value: 'ben', obt_startdate: '2026-11-06', obt_enddate: '2026-11-09' },
      ],
      obt_publicholiday: [
        { obt_publicholidayid: 'h1', obt_name: 'Regional day', obt_office: 'South', obt_date: '2026-11-04' },
        { obt_publicholidayid: 'h2', obt_name: 'Before the window', obt_office: 'South', obt_date: '2026-10-30' },
        { obt_publicholidayid: 'h3', obt_name: 'Saturday', obt_office: 'North', obt_date: '2026-11-07' },
      ],
      obt_interruption: [
        { obt_interruptionid: 'i1', _obt_designer_value: 'ben', obt_date: '2026-11-05', obt_hours: 1.5 },
        { obt_interruptionid: 'i2', _obt_designer_value: 'ben', obt_date: '2026-11-05', obt_hours: 1 },
        { obt_interruptionid: 'i3', _obt_designer_value: 'asha', obt_date: '2026-11-13', obt_hours: 2 },
      ],
    });

    const s = await adapterOver(source, window).load();

    expect(s.leave).toEqual({ asha: [0, 1], ben: [4] });
    expect(s.calendar.holidays).toEqual({ South: [2] });
    expect(s.interruptions).toEqual({ ben: { 3: 2.5 } });
  });

  it('adds up approved Overtime per Designer per working day inside the window', async () => {
    const overtime = (id: string, designer: string, date: string, hours: number, job: string | null = null) => ({
      obt_overtimeapprovalid: id, _obt_designer_value: designer, obt_date: date, obt_hours: hours, _obt_job_value: job,
    });
    const source = fakeDataverse({
      obt_designer: [designerRow('asha'), designerRow('ben')],
      obt_overtimeapproval: [
        overtime('o1', 'asha', '2026-11-05', 2, 'J1'),
        overtime('o2', 'asha', '2026-11-05T00:00:00Z', 0.5),
        overtime('o3', 'ben', '2026-11-02', 1),
        overtime('o4', 'ben', '2026-11-07', 3), // Saturday
        overtime('o5', 'ben', '2026-11-13', 3), // after the window
      ],
    });

    const s = await adapterOver(source, window).load();

    expect(s.overtime).toEqual({ asha: { 3: 2.5 }, ben: { 0: 1 } });
  });

  it('counts deadlines in working days from the window start, even outside the window', async () => {
    const source = fakeDataverse({
      obt_designer: [designerRow('asha')],
      obt_skill: [{ obt_skillid: 'sk-print', obt_name: 'print' }],
      obt_job: [
        jobRow('after', 'asha', { obt_deadline: '2026-11-11' }), // Wed of the next week
        jobRow('weekend', 'asha', { obt_deadline: '2026-11-08' }), // Sunday: due by the end of Friday
        jobRow('before', 'asha', { obt_deadline: '2026-10-30' }), // the Friday before the window
      ],
    });

    const s = await adapterOver(source, window).load();

    expect(s.jobs.map((j) => [j.id, j.deadline])).toEqual([['after', 7], ['weekend', 4], ['before', -1]]);
  });

  it('gives a Designer with no Production capacity set the default of 7 hours', async () => {
    const source = fakeDataverse({ obt_designer: [designerRow('asha', { obt_productioncapacity: null })] });

    const s = await adapterOver(source, window).load();

    expect(s.designers[0].productionCapacity).toBe(7);
  });

  it('loads only Jobs still to plan or rework, with their pieces inside the window', async () => {
    const piece = (id: string, job: string, date: string, kind: number = ALLOCATION_KIND.production, designer = 'asha') => ({
      obt_plannedallocationid: id, _obt_job_value: job, _obt_designer_value: designer, obt_date: date, obt_hours: 2, obt_kind: kind,
    });
    const source = fakeDataverse({
      obt_designer: [designerRow('asha'), designerRow('ben')],
      obt_skill: [{ obt_skillid: 'sk-print', obt_name: 'print' }],
      obt_job: [
        jobRow('accepted', 'asha'),
        jobRow('wip', 'asha', { obt_status: JOB_STATUS.workInProgress }),
        jobRow('in-qc', 'asha', { obt_status: JOB_STATUS.peerReviewQc }),
        jobRow('lead', 'asha', { obt_status: JOB_STATUS.leadReview, obt_remaininghours: 0 }),
        jobRow('final', 'asha', { obt_status: JOB_STATUS.finalInspection }),
        jobRow('done', 'asha', { obt_status: JOB_STATUS.completed }),
      ],
      obt_plannedallocation: [
        piece('a1', 'accepted', '2026-11-02'),
        piece('a2', 'wip', '2026-11-02'),
        piece('a3', 'wip', '2026-11-09'), // after the window
        piece('a4', 'done', '2026-11-03'),
        piece('a5', 'accepted', '2026-11-04', ALLOCATION_KIND.qc, 'ben'), // the QC block, on the Reviewer
        piece('a6', 'in-qc', '2026-11-04', ALLOCATION_KIND.qc, 'ben'), // the QC block under way, on the Reviewer
        piece('a7', 'in-qc', '2026-11-03'), // production left over from before peer review QC: it is done
        piece('a8', 'lead', '2026-11-05', ALLOCATION_KIND.qc, 'ben'), // a QC block left over from before lead review
      ],
    });

    const s = await adapterOver(source, window).load();

    // A Job in peer review QC or lead review has no production left, whatever the row says. Only Rework brings some back.
    expect(s.jobs.map((j) => [j.id, j.status, j.remainingHours])).toEqual([
      ['accepted', 'accepted', 10], ['wip', 'wip', 10], ['in-qc', 'peer-qc', 0], ['lead', 'lead-review', 0],
    ]);
    expect(s.allocations.map((a) => `${a.designerId} ${a.jobId} ${a.kind} d${a.day}`)).toEqual([
      'asha accepted production d0', 'asha wip production d0', 'ben accepted qc d2', 'ben in-qc qc d2',
    ]);
  });

  it('shows a Reviewer\'s QC blocks for Jobs already in peer review QC on their row', async () => {
    const source = fakeDataverse({
      obt_designer: [designerRow('asha'), designerRow('ben')],
      obt_skill: [{ obt_skillid: 'sk-print', obt_name: 'print' }],
      obt_job: [jobRow('in-qc', 'asha', { obt_status: JOB_STATUS.peerReviewQc, obt_remaininghours: 0, obt_estimatedhours: 20 })],
      obt_plannedallocation: [{
        obt_plannedallocationid: 'q1', _obt_job_value: 'in-qc', _obt_designer_value: 'ben', obt_date: '2026-11-02', obt_hours: 3,
        obt_kind: ALLOCATION_KIND.qc,
      }],
    });

    const s = await adapterOver(source, window).load();

    expect(s.allocations).toEqual([{ jobId: 'in-qc', designerId: 'ben', day: 0, hours: 3, kind: 'qc' }]);
    // Re-planning keeps the QC block under way where it is.
    expect(proposeReflow(s, { type: 'replan' }, defaultSettings).schedule.allocations).toEqual(s.allocations);
    expect(proposeReflow(s, { type: 'replan' }, defaultSettings).outcomes).toEqual([
      { jobId: 'in-qc', designerId: 'asha', finish: null, qcFinish: 0, atRisk: false, reasons: [], held: false, pieces: 0 },
    ]);
  });

  it('reads the QC block size the Lead entered, and a Job\'s Rework so far', async () => {
    const source = fakeDataverse({
      obt_designer: [designerRow('asha'), designerRow('ben')],
      obt_skill: [{ obt_skillid: 'sk-print', obt_name: 'print' }],
      obt_job: [
        jobRow('J1', 'asha', { obt_qcblockhours: 2.5, obt_reworkhours: 3, obt_reworkfirst: true }),
        jobRow('J2', 'asha'),
      ],
    });

    const [j1, j2] = (await adapterOver(source, window).load()).jobs;

    expect([j1.qcHours, j1.reworkHours, j1.reworkFirst]).toEqual([2.5, 3, true]);
    expect([j2.qcHours, j2.reworkHours, j2.reworkFirst]).toEqual([undefined, undefined, undefined]);
  });

  it('reads dates that come back with a time part as the same day', async () => {
    const source = fakeDataverse({
      obt_designer: [designerRow('asha')],
      obt_leave: [{ obt_leaveid: 'l1', _obt_designer_value: 'asha', obt_startdate: '2026-11-03T00:00:00Z', obt_enddate: '2026-11-04T00:00:00Z' }],
    });

    const s = await adapterOver(source, window).load();

    expect(s.leave).toEqual({ asha: [1, 2] });
  });

  it('refuses rows that point at a Skill, Division or allocation kind it does not know', async () => {
    const unknownSkill = fakeDataverse({ obt_designer: [designerRow('asha')], obt_job: [jobRow('J1', 'asha')] });
    const unknownDivision = fakeDataverse({ obt_designer: [designerRow('asha', { obt_division: 42 })] });
    const unknownKind = fakeDataverse({
      obt_plannedallocation: [
        { obt_plannedallocationid: 'a1', _obt_job_value: 'J1', _obt_designer_value: 'asha', obt_date: '2026-11-02', obt_hours: 1, obt_kind: 7 },
      ],
      obt_designer: [designerRow('asha')],
      obt_skill: [{ obt_skillid: 'sk-print', obt_name: 'print' }],
      obt_job: [jobRow('J1', 'asha')],
    });

    await expect(adapterOver(unknownSkill, window).load()).rejects.toThrow('Job "Job J1" needs a Skill');
    await expect(adapterOver(unknownDivision, window).load()).rejects.toThrow('Designer "asha" has an unknown Division');
    await expect(adapterOver(unknownKind, window).load()).rejects.toThrow('Planned allocation "a1" has an unknown kind');
  });

  describe('Planning settings', () => {
    const settingsRow = (more: Partial<PlanningSettingsRow> = {}): PlanningSettingsRow => ({
      obt_planningsettingsid: 'ps1', obt_name: 'Design Capability', obt_priority: PRIORITY['keep-order'],
      obt_preemptinprogress: true, obt_splitstep: SPLIT_STEP.whole, obt_contiguous: true,
      obt_reassignscope: REASSIGN_SCOPE['any-division'], obt_qcwhen: QC_WHEN['at-peer-review'],
      obt_qcsize: QC_SIZE['lead-entered'], obt_rework: REWORK.front, ...more,
    });

    it('loads the one Planning settings record for the Design Capability', async () => {
      const adapter = adapterOver(fakeDataverse({ obt_planningsettings: [settingsRow()] }), window);

      expect(await adapter.loadSettings()).toEqual({
        priority: 'keep-order', preemptInProgress: true, step: 1, contiguous: true, scope: 'any-division',
        qcWhen: 'at-peer-review', qcSize: 'lead-entered', rework: 'front',
      });
    });

    it('uses the defaults when there is no record yet, or a column is blank', async () => {
      expect(await adapterOver(fakeDataverse({}), window).loadSettings()).toEqual(defaultSettings);
      const blank = settingsRow({
        obt_priority: null, obt_preemptinprogress: null, obt_splitstep: null, obt_contiguous: null, obt_reassignscope: null,
        obt_qcwhen: null, obt_qcsize: null, obt_rework: null,
      });
      expect(await adapterOver(fakeDataverse({ obt_planningsettings: [blank] }), window).loadSettings()).toEqual(defaultSettings);
    });

    it('reads every split granularity', async () => {
      const step = async (value: number) =>
        (await adapterOver(fakeDataverse({ obt_planningsettings: [settingsRow({ obt_splitstep: value })] }), window).loadSettings()).step;

      expect([await step(SPLIT_STEP.half), await step(SPLIT_STEP.whole), await step(SPLIT_STEP.any)]).toEqual([0.5, 1, 0]);
    });

    it('reads every reassignment scope', async () => {
      const scope = async (value: number) =>
        (await adapterOver(fakeDataverse({ obt_planningsettings: [settingsRow({ obt_reassignscope: value })] }), window).loadSettings()).scope;

      expect([
        await scope(REASSIGN_SCOPE.division), await scope(REASSIGN_SCOPE.designer), await scope(REASSIGN_SCOPE['any-division']),
      ]).toEqual(['division', 'designer', 'any-division']);
    });

    it('reads every QC timing, QC size and Rework option', async () => {
      const read = async (more: Partial<PlanningSettingsRow>) =>
        adapterOver(fakeDataverse({ obt_planningsettings: [settingsRow(more)] }), window).loadSettings();

      expect([(await read({ obt_qcwhen: QC_WHEN['up-front'] })).qcWhen, (await read({ obt_qcwhen: QC_WHEN['at-peer-review'] })).qcWhen])
        .toEqual(['up-front', 'at-peer-review']);
      expect([(await read({ obt_qcsize: QC_SIZE.fraction })).qcSize, (await read({ obt_qcsize: QC_SIZE['lead-entered'] })).qcSize])
        .toEqual(['fraction', 'lead-entered']);
      expect([
        (await read({ obt_rework: REWORK.queue })).rework, (await read({ obt_rework: REWORK.front })).rework,
        (await read({ obt_rework: REWORK.unplanned })).rework,
      ]).toEqual(['queue', 'front', 'unplanned']);
    });

    it('refuses more than one record, or a choice it does not know, rather than plan with the wrong rules', async () => {
      const two = fakeDataverse({ obt_planningsettings: [settingsRow(), settingsRow({ obt_planningsettingsid: 'ps2' })] });
      await expect(adapterOver(two, window).loadSettings()).rejects.toThrow('There is more than one Planning settings record');
      const odd = fakeDataverse({ obt_planningsettings: [settingsRow({ obt_priority: 7 })] });
      await expect(adapterOver(odd, window).loadSettings()).rejects.toThrow('Planning settings has an unknown priority order');
      const oddScope = fakeDataverse({ obt_planningsettings: [settingsRow({ obt_reassignscope: 7 })] });
      await expect(adapterOver(oddScope, window).loadSettings()).rejects.toThrow('Planning settings has an unknown reassignment scope');
      const oddQc = fakeDataverse({ obt_planningsettings: [settingsRow({ obt_qcwhen: 7 })] });
      await expect(adapterOver(oddQc, window).loadSettings()).rejects.toThrow('Planning settings has an unknown QC block timing');
      const oddSize = fakeDataverse({ obt_planningsettings: [settingsRow({ obt_qcsize: 7 })] });
      await expect(adapterOver(oddSize, window).loadSettings()).rejects.toThrow('Planning settings has an unknown QC block size');
      const oddRework = fakeDataverse({ obt_planningsettings: [settingsRow({ obt_rework: 7 })] });
      await expect(adapterOver(oddRework, window).loadSettings()).rejects.toThrow('Planning settings has an unknown Rework option');
    });

    it('saves a Lead\'s settings onto the existing record, in one commit', async () => {
      const store = fakeDataverse({ obt_planningsettings: [settingsRow()] });
      const adapter = adapterOver(store, window);
      const settings = { ...defaultSettings, step: 0 as const };

      await adapter.saveSettings(settings);

      expect(store.commits).toEqual([[{
        table: 'obt_planningsettings',
        id: 'ps1',
        update: {
          obt_priority: PRIORITY.deadline, obt_preemptinprogress: false, obt_splitstep: SPLIT_STEP.any, obt_contiguous: false,
          obt_reassignscope: REASSIGN_SCOPE.division, obt_qcwhen: QC_WHEN['up-front'], obt_qcsize: QC_SIZE.fraction,
          obt_rework: REWORK.queue,
        },
      }]]);
      expect(await adapter.loadSettings()).toEqual(settings);
    });

    it('creates the record the first time a Lead saves settings', async () => {
      const store = fakeDataverse({});
      const adapter = dataverseAdapter(store, window, { newId: () => 'new-1' });
      const settings: PlanningSettings = {
        priority: 'keep-order', preemptInProgress: false, step: 0.5, contiguous: true, scope: 'designer',
        qcWhen: 'at-peer-review', qcSize: 'lead-entered', rework: 'unplanned',
      };

      await adapter.saveSettings(settings);

      expect(creates(store.commits[0])).toEqual([{
        table: 'obt_planningsettings',
        row: {
          obt_planningsettingsid: 'new-1', obt_name: 'Design Capability', obt_priority: PRIORITY['keep-order'],
          obt_preemptinprogress: false, obt_splitstep: SPLIT_STEP.half, obt_contiguous: true, obt_reassignscope: REASSIGN_SCOPE.designer,
          obt_qcwhen: QC_WHEN['at-peer-review'], obt_qcsize: QC_SIZE['lead-entered'], obt_rework: REWORK.unplanned,
        },
      }]);
      expect(await adapter.loadSettings()).toEqual(settings);
    });
  });

  describe('round trip', () => {
    const load = (rows: Rows, w = window) => adapterOver(fakeDataverse(rows), w).load();

    it('loads the sample team\'s seed data as the same timeline the fixture shows, QC blocks included', async () => {
      const seeded = await load(sampleTeamSeed(), SAMPLE_WINDOW);

      expect(seeded).toEqual(await fixtureAdapter().load());
      expect(seeded.allocations.filter((a) => a.kind === 'qc')).toHaveLength(23);
    });

    it('keeps leave across a weekend, Interruptions, Overtime, deadlines beyond the window, and the stored plan', async () => {
      const s = await fixtureAdapter().load();
      const changed = {
        ...s,
        leave: { asha: [4, 5, 6], dev: [14] }, // Fri to Tue across a weekend, and the last day
        interruptions: { ben: { 0: 1.5, 3: 2 } },
        overtime: { asha: { 3: 2 }, ben: { 0: 1, 7: 0.5 } },
        jobs: s.jobs.map((j) => (j.id === 'J20' ? { ...j, deadline: 17 } : j)),
        allocations: s.allocations.map((a, i) => (i === 0 ? { ...a, hours: a.hours - 0.5 } : a)),
      };

      expect(await load(scheduleToRows(changed, SAMPLE_WINDOW), SAMPLE_WINDOW)).toEqual(changed);
    });

    it('keeps Critical Jobs, and Held Jobs with their return day and renegotiation flag', async () => {
      const s = await fixtureAdapter().load();
      const changed = {
        ...s,
        jobs: s.jobs.map((j) => (j.id === 'J1' ? { ...j, critical: true }
          : j.id === 'J2' ? { ...j, heldUntil: 3, renegotiate: true } : j)),
      };

      expect(await load(scheduleToRows(changed, SAMPLE_WINDOW), SAMPLE_WINDOW)).toEqual(changed);
    });

    it('keeps Jobs in peer review QC with their QC blocks, Jobs in lead review, and Rework', async () => {
      const s = await fixtureAdapter().load();
      const changed = {
        ...s,
        jobs: s.jobs.map((j) => (j.id === 'J2' ? { ...j, status: 'peer-qc' as const, remainingHours: 0 }
          : j.id === 'J3' ? { ...j, status: 'lead-review' as const, remainingHours: 0 }
            : j.id === 'J5' ? { ...j, status: 'wip' as const, remainingHours: 2, reworkHours: 2, reworkFirst: true } : j)),
        allocations: s.allocations.filter((a) => !(a.jobId === 'J2' && a.kind === 'production') && a.jobId !== 'J3'),
      };

      expect(await load(scheduleToRows(changed, SAMPLE_WINDOW), SAMPLE_WINDOW)).toEqual(changed);
    });

    it('loads a Held Job\'s return day as a working day of the window, even at or before its start', async () => {
      const rows: Rows = {
        obt_designer: [designerRow('asha'), designerRow('ben')],
        obt_skill: [{ obt_skillid: 'sk-print', obt_name: 'print' }],
        obt_designer_skill: [],
        obt_job: [
          jobRow('J1', 'asha', { obt_helduntil: '2026-11-02', obt_renegotiate: true }),
          jobRow('J2', 'asha', { obt_helduntil: '2026-11-03', obt_renegotiate: true }),
        ],
        obt_plannedallocation: [], obt_leave: [], obt_publicholiday: [], obt_interruption: [], obt_overtimeapproval: [],
      };

      const jobs = (await load(rows)).jobs;

      // The engine treats J1 as resumed: its return isn't after the window start.
      expect(jobs.map((j) => [j.id, j.heldUntil, j.renegotiate])).toEqual([['J1', 0, true], ['J2', 1, true]]);
    });
  });
  describe('confirming a proposal', () => {
    // The sample team as seeded, with readable ids for created rows.
    const seeded = () => {
      const store = fakeDataverse(sampleTeamSeed());
      let n = 0;
      const adapter = dataverseAdapter(store, SAMPLE_WINDOW, { newId: () => `new-${++n}` });
      return { store, adapter };
    };
    const urgent = (job: Partial<Job> = {}): Change => ({
      type: 'urgent-job',
      job: {
        id: 'U1', title: 'Small fix', designerId: 'gopal', reviewerId: 'farah', skill: 'print',
        estimatedHours: 3, remainingHours: 3, deadline: 2, status: 'accepted', ...job,
      },
    });

    it('saves an urgent Job that fits, with its planned allocations and an audit record, in one commit', async () => {
      const { store, adapter } = seeded();
      const change = urgent();
      const proposal = proposeReflow(await adapter.load(), change, defaultSettings);
      expect(proposal.kind).toBe('fits');

      await adapter.confirm({ change, proposal });

      expect(store.commits).toHaveLength(1);
      expect(store.commits[0].map((w) => w.table)).toEqual(['obt_job', 'obt_plannedallocation', 'obt_plannedallocation', 'obt_reflowproposal']);
      expect(creates(store.commits[0])[0].row).toMatchObject({
        obt_jobid: 'U1', _obt_skill_value: 'skill-print', obt_deadline: '2026-11-04', obt_status: JOB_STATUS.accepted, obt_urgent: true,
      });
      expect(await adapter.load()).toEqual(proposal.schedule);
    });

    it('records the change, the settings and a summary; Dataverse adds who confirmed it and when', async () => {
      const { store, adapter } = seeded();
      const change = urgent();
      const proposal = proposeReflow(await adapter.load(), change, defaultSettings);

      await adapter.confirm({ change, proposal });

      expect(creates(store.commits[0])[3].row).toEqual({
        obt_reflowproposalid: 'new-3',
        obt_name: 'Urgent Job "Small fix"',
        obt_kind: PROPOSAL_KIND.fits,
        obt_decision: PROPOSAL_DECISION.approved,
        obt_change: JSON.stringify(change),
        obt_settings: JSON.stringify(defaultSettings),
        obt_changeddesigners: JSON.stringify(['farah', 'gopal']),
        obt_summary: [
          '"Small fix": new → Gopal: 2026-11-03 3h · QC Farah: 2026-11-03 0.5h',
          '"Small fix" fits into free time without moving anything already planned.',
        ].join('\n'),
      });
    });

    // The keynote deck lands on Asha's full week, so her days are re-planned (the engine's walkthrough "urgent").
    const keynote = () => urgent({
      title: 'CEO keynote deck', designerId: 'asha', reviewerId: 'chitra', skill: 'presentation',
      estimatedHours: 8, remainingHours: 8, deadline: 5,
    });

    it('approves a reflow: the moved pieces are replaced and the new Job added, in one commit', async () => {
      const { store, adapter } = seeded();
      const change = keynote();
      const proposal = proposeReflow(await adapter.load(), change, defaultSettings);
      expect(proposal.kind).toBe('reflow');

      await adapter.confirm({ change, proposal });

      expect(store.commits).toHaveLength(1);
      const writes = store.commits[0];
      // Only pieces that differ go: J17 keeps its Wednesday 6.5h, and J9 and J19 keep Chitra's production.
      expect(deletes(writes).map((w) => w.id).sort()).toEqual([
        'J17-production-asha-5', 'J17-production-asha-6', 'J17-qc-chitra-7', 'J19-qc-asha-5',
        'J3-production-asha-2', 'J3-production-asha-3', 'J3-production-asha-4', 'J3-production-asha-5', 'J3-qc-chitra-5',
        'J9-qc-asha-3',
      ]);
      expect(creates(writes).map((w) => w.table)).toEqual([
        ...Array(4 + 1 + 3 + 2).fill('obt_plannedallocation'), 'obt_job', ...Array(4).fill('obt_plannedallocation'), 'obt_reflowproposal',
      ]);
      expect(byPiece(await adapter.load())).toEqual(byPiece(proposal.schedule));
    });

    it('records an approved reflow with the Designers whose plans changed, for the notification flow', async () => {
      const { store, adapter } = seeded();
      const change = keynote();
      const proposal = proposeReflow(await adapter.load(), change, defaultSettings);

      await adapter.confirm({ change, proposal });

      const audit = creates(store.commits[0]).find((w) => w.table === 'obt_reflowproposal')!.row;
      expect(audit).toMatchObject({
        obt_name: 'Urgent Job "CEO keynote deck"',
        obt_kind: PROPOSAL_KIND.reflow,
        obt_decision: PROPOSAL_DECISION.approved,
        obt_changeddesigners: JSON.stringify(['asha', 'chitra']),
      });
      expect((audit as { obt_summary: string }).obt_summary.split('\n').slice(0, 2)).toEqual([
        '"Annual report spreads": Asha: 2026-11-04 0.5h, 2026-11-05 5h, 2026-11-06 5.5h, 2026-11-09 5h · QC Chitra: 2026-11-09 2.5h'
          + ' → Asha: 2026-11-06 3h, 2026-11-09 7h, 2026-11-10 6h · QC Chitra: 2026-11-11 2.5h',
        '"Partner pitch deck": Chitra: 2026-11-03 1h, 2026-11-04 6h, 2026-11-05 5h · QC Asha: 2026-11-05 2h'
          + ' → Chitra: 2026-11-03 1h, 2026-11-04 6h, 2026-11-05 5h · QC Asha: 2026-11-06 2h',
      ]);
    });

    it('approves a reassignment: the Job gets its new Designer, with its pieces, in one commit', async () => {
      // Asha's J1 fills Monday, its deadline. A 4h Interruption leaves it late, and Ben, in her Division, is free.
      const store = fakeDataverse({
        obt_designer: [designerRow('asha'), designerRow('ben'), designerRow('chitra')],
        obt_skill: [{ obt_skillid: 'sk-print', obt_name: 'print' }],
        obt_designer_skill: ['asha', 'ben', 'chitra'].map((d) => ({ obt_designerid: d, obt_skillid: 'sk-print' })),
        obt_job: [jobRow('J1', 'asha', { obt_estimatedhours: 7, obt_remaininghours: 7, obt_deadline: '2026-11-02', _obt_reviewer_value: 'chitra' })],
        obt_plannedallocation: [
          { obt_plannedallocationid: 'a1', _obt_job_value: 'J1', _obt_designer_value: 'asha', obt_date: '2026-11-02', obt_hours: 7, obt_kind: ALLOCATION_KIND.production },
          { obt_plannedallocationid: 'a2', _obt_job_value: 'J1', _obt_designer_value: 'chitra', obt_date: '2026-11-02', obt_hours: 1.5, obt_kind: ALLOCATION_KIND.qc },
        ],
      });
      const adapter = dataverseAdapter(store, window, { newId: () => 'new' });
      const change: Change = { type: 'interruption', designerId: 'asha', day: 0, hours: 4 };
      const proposal = proposeReflow(await adapter.load(), change, defaultSettings);
      expect(proposal.changes.map((c) => c.reassigned)).toEqual([{ from: 'asha', to: 'ben' }]);

      await adapter.confirm({ change, proposal });

      expect(store.commits).toHaveLength(1);
      expect(store.commits[0].filter((w) => w.table === 'obt_job')).toEqual([{ table: 'obt_job', id: 'J1', update: { _obt_designer_value: 'ben' } }]);
      expect(byPiece(await adapter.load())).toEqual(byPiece(proposal.schedule));
      const audit = creates(store.commits[0]).find((w) => w.table === 'obt_reflowproposal')!.row;
      expect(audit).toMatchObject({ obt_changeddesigners: JSON.stringify(['asha', 'ben']) });
    });

    it('approves a Reviewer change: the Job gets its new Reviewer, with its moved QC block, in one commit', async () => {
      const { store, adapter } = seeded();
      // The Town hall deck's review moves from Asha to Farah, who has room on Tuesday.
      const change: Change = { type: 'change-reviewer', jobId: 'J7', reviewerId: 'farah' };
      const proposal = proposeReflow(await adapter.load(), change, defaultSettings);
      expect(proposal.kind).toBe('fits');

      await adapter.confirm({ change, proposal });

      expect(store.commits).toHaveLength(1);
      expect(store.commits[0].filter((w) => w.table === 'obt_job')).toEqual([{ table: 'obt_job', id: 'J7', update: { _obt_reviewer_value: 'farah' } }]);
      const loaded = await adapter.load();
      expect(loaded.jobs.find((j) => j.id === 'J7')!.reviewerId).toBe('farah');
      expect(byPiece(loaded)).toEqual(byPiece(proposal.schedule));
      const audit = creates(store.commits[0]).find((w) => w.table === 'obt_reflowproposal')!.row;
      expect(audit).toMatchObject({ obt_name: 'Reviewer of "Town hall deck": Farah', obt_changeddesigners: JSON.stringify(['asha', 'farah']) });
    });

    it('approves emergency leave: the leave, the Critical and Held flags and the moved pieces, in one commit', async () => {
      const { store, adapter } = seeded();
      // The engine's walkthrough "leave": Asha is away Mon to Wed.
      const change: Change = { type: 'leave', designerId: 'asha', from: 0, to: 2 };
      const proposal = proposeReflow(await adapter.load(), change, defaultSettings);
      expect(proposal.kind).toBe('reflow');

      await adapter.confirm({ change, proposal });

      expect(store.commits).toHaveLength(1);
      expect(creates(store.commits[0])[0]).toEqual({
        table: 'obt_leave',
        row: { obt_leaveid: 'new-1', _obt_designer_value: 'asha', obt_startdate: '2026-11-02', obt_enddate: '2026-11-04' },
      });
      expect(store.commits[0].filter((w) => w.table === 'obt_job')).toEqual([
        { table: 'obt_job', id: 'J1', update: { obt_critical: true, obt_helduntil: null } },
        { table: 'obt_job', id: 'J2', update: { obt_critical: false, obt_helduntil: '2026-11-05', obt_renegotiate: true } },
        { table: 'obt_job', id: 'J3', update: { obt_critical: false, obt_helduntil: '2026-11-05', obt_renegotiate: true } },
      ]);
      expect(creates(store.commits[0]).find((w) => w.table === 'obt_reflowproposal')!.row).toMatchObject({
        obt_name: 'Emergency leave: Asha, 2026-11-02 to 2026-11-04',
      });
      expect(byPiece(await adapter.load())).toEqual(byPiece(proposal.schedule));
    });

    it('approves a Job reaching peer review QC: its status and the pieces that moved, in one commit', async () => {
      const { store, adapter } = seeded();
      // The brochure's QC block on Ben is confirmed, and Asha's production pieces for it go.
      const change: Change = { type: 'peer-review', jobId: 'J2' };
      const proposal = proposeReflow(await adapter.load(), change, defaultSettings);
      expect(proposal.kind).toBe('fits');

      await adapter.confirm({ change, proposal });

      expect(store.commits).toHaveLength(1);
      expect(store.commits[0].filter((w) => w.table === 'obt_job')).toEqual([{
        table: 'obt_job', id: 'J2',
        update: { obt_status: JOB_STATUS.peerReviewQc, obt_remaininghours: 0, obt_reworkhours: null, obt_reworkfirst: false },
      }]);
      expect(deletes(store.commits[0]).map((w) => w.id)).toEqual(['J2-production-asha-0', 'J2-production-asha-1', 'J2-production-asha-2']);
      expect(creates(store.commits[0]).find((w) => w.table === 'obt_reflowproposal')!.row).toMatchObject({
        obt_name: 'Peer review QC: "Brand refresh brochure"',
      });
      const loaded = await adapter.load();
      expect(loaded.jobs.find((j) => j.id === 'J2')).toMatchObject({ status: 'peer-qc', remainingHours: 0 });
      expect(byPiece(loaded)).toEqual(byPiece(proposal.schedule));
    });

    it('approves Rework: the Job back in progress with its Rework, and its new pieces, in one commit', async () => {
      const { store, adapter } = seeded();
      const inReview: Change = { type: 'peer-review', jobId: 'J5' };
      await adapter.confirm({ change: inReview, proposal: proposeReflow(await adapter.load(), inReview, defaultSettings) });
      const change: Change = { type: 'rework', jobId: 'J5', hours: 2 };
      const settings: PlanningSettings = { ...defaultSettings, rework: 'front' };
      const proposal = proposeReflow(await adapter.load(), change, settings);
      expect(proposal.kind).toBe('reflow');

      await adapter.confirm({ change, proposal });

      expect(store.commits).toHaveLength(2);
      expect(store.commits[1].filter((w) => w.table === 'obt_job')).toEqual([{
        table: 'obt_job', id: 'J5',
        update: { obt_status: JOB_STATUS.workInProgress, obt_remaininghours: 2, obt_reworkhours: 2, obt_reworkfirst: true },
      }]);
      expect(creates(store.commits[1]).find((w) => w.table === 'obt_reflowproposal')!.row).toMatchObject({
        obt_name: 'Rework: "Social post set (x6)", 2h',
      });
      const loaded = await adapter.load();
      expect(loaded.jobs.find((j) => j.id === 'J5')).toMatchObject({ status: 'wip', remainingHours: 2, reworkHours: 2, reworkFirst: true });
      expect(byPiece(loaded)).toEqual(byPiece(proposal.schedule));
    });

    it('approves Rework on a Job moved to peer review QC outside the timeline, deleting its leftover production', async () => {
      // A form moved the social posts to peer review QC, so their production rows are still stored. They aren't loaded.
      const rows = sampleTeamSeed();
      rows.obt_job = rows.obt_job.map((r) => (r.obt_jobid === 'J5' ? { ...r, obt_status: JOB_STATUS.peerReviewQc } : r));
      const store = fakeDataverse(rows);
      let n = 0;
      const adapter = dataverseAdapter(store, SAMPLE_WINDOW, { newId: () => `new-${++n}` });
      const change: Change = { type: 'rework', jobId: 'J5', hours: 2 };
      const proposal = proposeReflow(await adapter.load(), change, defaultSettings);

      await adapter.confirm({ change, proposal });

      expect(deletes(store.commits[0]).map((w) => w.id)).toEqual(expect.arrayContaining(['J5-production-ben-1', 'J5-production-ben-2']));
      expect(byPiece(await adapter.load())).toEqual(byPiece(proposal.schedule));
    });

    it('records Rework that isn\'t planned, and leaves the Job and the plan as they are', async () => {
      const { store, adapter } = seeded();
      const inReview: Change = { type: 'peer-review', jobId: 'J5' };
      await adapter.confirm({ change: inReview, proposal: proposeReflow(await adapter.load(), inReview, defaultSettings) });
      const change: Change = { type: 'rework', jobId: 'J5', hours: 2 };
      const proposal = proposeReflow(await adapter.load(), change, { ...defaultSettings, rework: 'unplanned' });

      await adapter.confirm({ change, proposal });

      expect(store.commits[1].map((w) => w.table)).toEqual(['obt_reflowproposal']);
    });

    it('saves an Interruption that fits: the Interruption and the audit record, in one commit', async () => {
      const { store, adapter } = seeded();
      // Ben has room on Tue 10 Nov.
      const change: Change = { type: 'interruption', designerId: 'ben', day: 6, hours: 2 };
      const proposal = proposeReflow(await adapter.load(), change, defaultSettings);
      expect(proposal.kind).toBe('fits');

      await adapter.confirm({ change, proposal });

      expect(store.commits).toHaveLength(1);
      expect(creates(store.commits[0])).toEqual([
        {
          table: 'obt_interruption',
          row: { obt_interruptionid: 'new-1', _obt_designer_value: 'ben', obt_date: '2026-11-10', obt_hours: 2 },
        },
        expect.objectContaining({ table: 'obt_reflowproposal' }),
      ]);
      expect(creates(store.commits[0])[1].row).toMatchObject({
        obt_name: 'Interruption: Ben, 2h on 2026-11-10', obt_kind: PROPOSAL_KIND.fits, obt_changeddesigners: '[]',
      });
      expect(await adapter.load()).toEqual(proposal.schedule);
    });

    it('approves the reflow for an Interruption: the Interruption and the moved pieces, in one commit', async () => {
      const { store, adapter } = seeded();
      // The engine's walkthrough "interruption": Ben loses 1.5h of his full Monday.
      const change: Change = { type: 'interruption', designerId: 'ben', day: 0, hours: 1.5 };
      const proposal = proposeReflow(await adapter.load(), change, defaultSettings);
      expect(proposal.kind).toBe('reflow');

      await adapter.confirm({ change, proposal });

      expect(store.commits).toHaveLength(1);
      expect(creates(store.commits[0]).filter((w) => w.table === 'obt_interruption')).toHaveLength(1);
      expect(creates(store.commits[0]).find((w) => w.table === 'obt_reflowproposal')!.row).toMatchObject({
        obt_kind: PROPOSAL_KIND.reflow, obt_changeddesigners: JSON.stringify(['ben']),
      });
      expect(byPiece(await adapter.load())).toEqual(byPiece(proposal.schedule));
    });

    it('approves the reflow for a regional public holiday: the holiday and the moved pieces, in one commit', async () => {
      const { store, adapter } = seeded();
      const change: Change = { type: 'holiday', office: 'North', day: 0 };
      const proposal = proposeReflow(await adapter.load(), change, defaultSettings);

      await adapter.confirm({ change, proposal });

      expect(store.commits).toHaveLength(1);
      expect(creates(store.commits[0])[0]).toEqual({
        table: 'obt_publicholiday',
        row: { obt_publicholidayid: 'new-1', obt_name: 'North public holiday', obt_office: 'North', obt_date: '2026-11-02' },
      });
      expect(creates(store.commits[0]).find((w) => w.table === 'obt_reflowproposal')!.row).toMatchObject({
        obt_name: 'Public holiday: North office on 2026-11-02',
      });
      expect(byPiece(await adapter.load())).toEqual(byPiece(proposal.schedule));
    });

    // The engine's walkthrough "overtime": the board pack stays with Asha, and 2h Overtime on Thu 5 puts it on time.
    const boardPack = (): Change => ({
      type: 'urgent-job',
      job: {
        id: 'U3', title: 'Board pack', designerId: 'asha', reviewerId: 'chitra', skill: 'print',
        estimatedHours: 16, remainingHours: 16, deadline: 4, status: 'accepted',
      },
      overtime: [{ designerId: 'asha', day: 3, hours: 2, jobId: 'U3' }],
    });
    const reshuffleOnly: PlanningSettings = { ...defaultSettings, scope: 'designer' };

    it('approves Overtime alongside an urgent Job: the Job, then its Overtime approval, and the moved pieces, in one commit', async () => {
      const { store, adapter } = seeded();
      const change = boardPack();
      const proposal = proposeReflow(await adapter.load(), change, reshuffleOnly);
      expect(proposal.kind).toBe('reflow');

      await adapter.confirm({ change, proposal });

      expect(store.commits).toHaveLength(1);
      const tables = creates(store.commits[0]).map((w) => w.table);
      expect(tables.indexOf('obt_job')).toBeLessThan(tables.indexOf('obt_overtimeapproval'));
      expect(creates(store.commits[0]).filter((w) => w.table === 'obt_overtimeapproval')).toEqual([{
        table: 'obt_overtimeapproval',
        row: {
          obt_overtimeapprovalid: expect.any(String), _obt_designer_value: 'asha', obt_date: '2026-11-05', obt_hours: 2, _obt_job_value: 'U3',
        },
      }]);
      expect(creates(store.commits[0]).find((w) => w.table === 'obt_reflowproposal')!.row).toMatchObject({
        obt_name: 'Urgent Job "Board pack", with Overtime',
      });
      expect(byPiece(await adapter.load())).toEqual(byPiece(proposal.schedule));
    });

    it('approves Overtime on its own: the Overtime approval and the moved pieces, in one commit', async () => {
      const { store, adapter } = seeded();
      const change: Change = { type: 'overtime', designerId: 'asha', day: 1, hours: 1.5 };
      const proposal = proposeReflow(await adapter.load(), change, defaultSettings);

      await adapter.confirm({ change, proposal });

      expect(store.commits).toHaveLength(1);
      expect(creates(store.commits[0]).filter((w) => w.table === 'obt_overtimeapproval').map((w) => w.row)).toEqual([{
        obt_overtimeapprovalid: expect.any(String), _obt_designer_value: 'asha', obt_date: '2026-11-03', obt_hours: 1.5, _obt_job_value: null,
      }]);
      expect(creates(store.commits[0]).find((w) => w.table === 'obt_reflowproposal')!.row).toMatchObject({
        obt_name: 'Overtime: Asha, 1.5h on 2026-11-03',
      });
      expect(byPiece(await adapter.load())).toEqual(byPiece(proposal.schedule));
    });

    it('records rejected Overtime without saving the approval', async () => {
      const { store, adapter } = seeded();
      const change = boardPack();
      const proposal = proposeReflow(await adapter.load(), change, reshuffleOnly);

      await adapter.reject({ change, proposal });

      expect(store.commits[0].map((w) => w.table)).toEqual(['obt_reflowproposal']);
    });

    it('records a rejected Interruption without saving the Interruption', async () => {
      const { store, adapter } = seeded();
      const change: Change = { type: 'interruption', designerId: 'ben', day: 0, hours: 1.5 };
      const proposal = proposeReflow(await adapter.load(), change, defaultSettings);

      await adapter.reject({ change, proposal });

      expect(store.commits[0].map((w) => w.table)).toEqual(['obt_reflowproposal']);
    });

    it('records a rejection, and changes nothing in the plan', async () => {
      const { store, adapter } = seeded();
      const change = keynote();
      const before = await adapter.load();
      const proposal = proposeReflow(before, change, defaultSettings);

      await adapter.reject({ change, proposal });

      expect(store.commits).toHaveLength(1);
      expect(store.commits[0].map((w) => w.table)).toEqual(['obt_reflowproposal']);
      expect(creates(store.commits[0])[0].row).toMatchObject({
        obt_kind: PROPOSAL_KIND.reflow, obt_decision: PROPOSAL_DECISION.rejected, obt_changeddesigners: '[]',
      });
      expect(await adapter.load()).toEqual(before);
    });

    it('refuses a proposal built on a plan that has changed since, and writes nothing', async () => {
      const { store, adapter } = seeded();
      const change = keynote();
      const proposal = proposeReflow(await adapter.load(), change, defaultSettings);
      // Someone else moves J3's QC block in the meantime.
      await store.commit([{ table: 'obt_plannedallocation', id: 'J3-qc-chitra-5' }]);
      const changed = await adapter.load();

      await expect(adapter.confirm({ change, proposal })).rejects.toThrow(
        'The plan for "Annual report spreads" has changed since this proposal was built. Build it again.',
      );
      expect(store.commits).toHaveLength(1);
      expect(await adapter.load()).toEqual(changed);
    });
  });
});
