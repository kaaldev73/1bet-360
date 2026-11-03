import { describe, expect, it } from 'vitest';
import { defaultSettings, proposeReflow } from '../../engine';
import type { Change, Job } from '../../engine';
import { fixtureAdapter } from '../fixture';
import { dataverseAdapter, scheduleToRows } from './index';
import type { PlanningWindow } from './index';
import { sampleTeamSeed, SAMPLE_WINDOW } from './seed';
import { ALLOCATION_KIND, JOB_STATUS, PROPOSAL_KIND } from './schema';
import type { DesignerRow, JobRow, RowCreate, Rows, RowStore, Table } from './schema';

// An in-memory stand-in for Dataverse: hands back the rows it was given, and the rows committed since.
// Each commit is kept, so tests can see what was written and in how many operations.
type FakeDataverse = RowStore & { commits: RowCreate[][] };
const fakeDataverse = (given: Partial<Rows>): FakeDataverse => {
  const rows: Partial<Record<string, unknown[]>> = structuredClone(given);
  const commits: RowCreate[][] = [];
  return {
    commits,
    async rows<T extends Table>(table: T) {
      return (rows[table] ?? []) as Rows[T];
    },
    async commit(creates) {
      commits.push(creates);
      for (const c of creates) (rows[c.table] ??= []).push(c.row);
    },
  };
};

const adapterOver = (store: RowStore, w: PlanningWindow) => dataverseAdapter(store, w);

const window = { start: '2026-11-02', days: 5 }; // Mon 2 Nov to Fri 6 Nov 2026

const designerRow = (id: string, more: Partial<DesignerRow> = {}): DesignerRow => ({
  obt_designerid: id, obt_name: id, obt_productioncapacity: 7, obt_division: 100000000, obt_office: 'North', ...more,
});

const jobRow = (id: string, designer: string, more: Partial<JobRow> = {}): JobRow => ({
  obt_jobid: id, obt_name: `Job ${id}`, _obt_designer_value: designer, _obt_reviewer_value: 'ben',
  _obt_skill_value: 'sk-print', obt_jobtype: null, obt_estimatedhours: 10, obt_remaininghours: 10, obt_qcblockhours: null,
  obt_deadline: '2026-11-05', obt_status: JOB_STATUS.accepted, obt_urgent: false, ...more,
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

  it('loads only Jobs still in production, with their production and QC pieces inside the window', async () => {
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
        jobRow('done', 'asha', { obt_status: JOB_STATUS.completed }),
      ],
      obt_plannedallocation: [
        piece('a1', 'accepted', '2026-11-02'),
        piece('a2', 'wip', '2026-11-02'),
        piece('a3', 'wip', '2026-11-09'), // after the window
        piece('a4', 'done', '2026-11-03'),
        piece('a5', 'accepted', '2026-11-04', ALLOCATION_KIND.qc, 'ben'), // the QC block, on the Reviewer
        piece('a6', 'in-qc', '2026-11-04', ALLOCATION_KIND.qc, 'ben'), // peer review QC Jobs aren't planned yet
      ],
    });

    const s = await adapterOver(source, window).load();

    expect(s.jobs.map((j) => [j.id, j.status])).toEqual([['accepted', 'accepted'], ['wip', 'wip']]);
    expect(s.allocations.map((a) => `${a.designerId} ${a.jobId} ${a.kind} d${a.day}`)).toEqual([
      'asha accepted production d0', 'asha wip production d0', 'ben accepted qc d2',
    ]);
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

  describe('round trip', () => {
    const load = (rows: Rows, w = window) => adapterOver(fakeDataverse(rows), w).load();

    it('loads the sample team\'s seed data as the same timeline the fixture shows, QC blocks included', async () => {
      const seeded = await load(sampleTeamSeed(), SAMPLE_WINDOW);

      expect(seeded).toEqual(await fixtureAdapter().load());
      expect(seeded.allocations.filter((a) => a.kind === 'qc')).toHaveLength(23);
    });

    it('keeps leave across a weekend, Interruptions, deadlines beyond the window, and the stored plan', async () => {
      const s = await fixtureAdapter().load();
      const changed = {
        ...s,
        leave: { asha: [4, 5, 6], dev: [14] }, // Fri to Tue across a weekend, and the last day
        interruptions: { ben: { 0: 1.5, 3: 2 } },
        jobs: s.jobs.map((j) => (j.id === 'J20' ? { ...j, deadline: 17 } : j)),
        allocations: s.allocations.map((a, i) => (i === 0 ? { ...a, hours: a.hours - 0.5 } : a)),
      };

      expect(await load(scheduleToRows(changed, SAMPLE_WINDOW), SAMPLE_WINDOW)).toEqual(changed);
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

      await adapter.confirm({ change, settings: defaultSettings, proposal });

      expect(store.commits).toHaveLength(1);
      expect(store.commits[0].map((c) => c.table)).toEqual(['obt_job', 'obt_plannedallocation', 'obt_plannedallocation', 'obt_reflowproposal']);
      expect(store.commits[0][0].row).toMatchObject({
        obt_jobid: 'U1', _obt_skill_value: 'skill-print', obt_deadline: '2026-11-04', obt_status: JOB_STATUS.accepted, obt_urgent: true,
      });
      expect(await adapter.load()).toEqual(proposal.schedule);
    });

    it('records the change, the settings and a summary; Dataverse adds who confirmed it and when', async () => {
      const { store, adapter } = seeded();
      const change = urgent();
      const proposal = proposeReflow(await adapter.load(), change, defaultSettings);

      await adapter.confirm({ change, settings: defaultSettings, proposal });

      expect(store.commits[0][3].row).toEqual({
        obt_reflowproposalid: 'new-3',
        obt_name: 'Urgent Job "Small fix"',
        obt_kind: PROPOSAL_KIND.fits,
        obt_change: JSON.stringify(change),
        obt_settings: JSON.stringify(defaultSettings),
        obt_summary: [
          '"Small fix": new → Gopal: 2026-11-03 3h · QC Farah: 2026-11-03 0.5h',
          '"Small fix" fits into free time without moving anything already planned.',
        ].join('\n'),
      });
    });

    it('refuses a proposal that needs a reflow, and writes nothing', async () => {
      const { store, adapter } = seeded();
      const change = urgent({ remainingHours: 40, estimatedHours: 40 });
      const before = await adapter.load();
      const proposal = proposeReflow(before, change, defaultSettings);
      expect(proposal.kind).toBe('reflow');

      await expect(adapter.confirm({ change, settings: defaultSettings, proposal })).rejects.toThrow(
        'Only a change that fits without moving planned work can be saved yet.',
      );
      expect(store.commits).toEqual([]);
      expect(await adapter.load()).toEqual(before);
    });
  });
});
