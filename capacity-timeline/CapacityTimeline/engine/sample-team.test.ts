import { describe, expect, it } from 'vitest';
import { sampleTeam } from '../fixtures/sample-team';
import { defaultSettings, proposeReflow, qcBlockHours } from './index';
import type { Job, PlanningSettings, Proposal, Schedule } from './index';

const replan = (s: Schedule, settings: PlanningSettings = defaultSettings): Proposal =>
  proposeReflow(s, { type: 'replan' }, settings);

const planOf = (p: Proposal, designerId: string) =>
  p.schedule.allocations
    .filter((a) => a.designerId === designerId)
    .sort((a, b) => a.day - b.day)
    .map((a) => `d${a.day} ${a.jobId}${a.kind === 'qc' ? ' QC' : ''} ${a.hours}h`);

describe('the sample team, planned from scratch', () => {
  it('plans Asha\'s Jobs earliest deadline first, around the QC blocks she does for Ben and Chitra', () => {
    // Worked by hand: J1 6h (due d1), J2 12h (d4), J3 16h (d9), J17 14h (d11), at 7h a day. Each QC block
    // (15% of Estimated hours, rounded up to 0.5h) lands on the day its Job's production finishes, in deadline order.
    expect(planOf(replan(sampleTeam()), 'asha')).toEqual([
      'd0 J1 6h', 'd0 J2 1h',
      'd1 J7 QC 1.5h', 'd1 J2 5.5h',
      'd2 J5 QC 1h', 'd2 J2 5.5h', 'd2 J3 0.5h',
      'd3 J9 QC 2h', 'd3 J3 5h',
      'd4 J6 QC 1.5h', 'd4 J3 5.5h',
      'd5 J3 5h', 'd5 J19 QC 1.5h', 'd5 J17 0.5h',
      'd6 J17 7h',
      'd7 J17 6.5h',
    ]);
  });

  it('plans Chitra against her 6h Production capacity, QC blocks included', () => {
    expect(planOf(replan(sampleTeam()), 'chitra')).toEqual([
      'd0 J1 QC 2h', 'd0 J7 4h',
      'd1 J7 1h', 'd1 J8 4h', 'd1 J9 1h',
      'd2 J9 6h',
      'd3 J9 5h', 'd3 J19 1h',
      'd4 J19 6h',
      'd5 J3 QC 2.5h', 'd5 J19 3h',
      'd7 J17 QC 2.5h',
    ]);
  });

  it('has every Job on time before anything changes', () => {
    const p = replan(sampleTeam());

    expect(p.outcomes).toHaveLength(23);
    expect(p.outcomes.filter((o) => o.atRisk)).toEqual([]);
  });

  it('marks Asha\'s Jobs At-risk when she is away for most of the first week, and the Jobs she reviews', () => {
    const s = { ...sampleTeam(), leave: { asha: [0, 1, 2, 3] } };

    const atRisk = replan(s).outcomes.filter((o) => o.atRisk);

    // Ben's social posts and Chitra's town hall deck are produced on time, but wait for Asha to review them.
    expect(atRisk.map((o) => [o.jobId, o.reasons])).toEqual([
      ['J1', [{ kind: 'production-late' }, { kind: 'qc-late' }]],
      ['J2', [{ kind: 'production-late' }, { kind: 'qc-late' }]],
      ['J5', [{ kind: 'qc-late' }]],
      ['J7', [{ kind: 'qc-late' }]],
    ]);
  });
});

const urgentJob = (id: string, title: string, designerId: string, reviewerId: string, skill: string, hours: number, deadline: number): Job => ({
  id, title, designerId, reviewerId, skill, estimatedHours: hours, remainingHours: hours, deadline, status: 'accepted',
});

const addUrgent = (s: Schedule, job: Job): Proposal => proposeReflow(s, { type: 'urgent-job', job }, defaultSettings);

// The prototype's walkthroughs "squeeze" and "urgent", on the team as planned before anything changes.
describe('an urgent Job on the sample team', () => {
  it('squeezes into the holes in Ben\'s week without moving anything (walkthrough "squeeze")', () => {
    // Ben's "Social post set" has reached peer review QC early: its production is done, and Asha's QC block on it
    // stays where it is. (Ticket 12 makes that a change of its own.) That leaves Ben free on Tuesday and Wednesday.
    const planned = replan(sampleTeam()).schedule;
    const current: Schedule = {
      ...planned,
      jobs: planned.jobs.map((j) => (j.id === 'J5' ? { ...j, remainingHours: 0 } : j)),
      allocations: planned.allocations.filter((a) => !(a.jobId === 'J5' && a.kind === 'production')),
    };

    // A 7h award entry for Ben, reviewed by Asha, due Thu 12 Nov.
    const p = addUrgent(current, urgentJob('U2', 'Award entry graphics', 'ben', 'asha', 'illustration', 7, 8));

    expect(p.kind).toBe('fits');
    expect(p.schedule.allocations.slice(0, current.allocations.length)).toEqual(current.allocations);
    expect(p.changes.map((c) => c.jobId)).toEqual(['U2']);
    // The prototype's numbers: 5h Tue, 1h Wed and 1h the following Tue, skipping three working days.
    // Asha's QC block waits for her free half hour on Wed 11 Nov and finishes on the deadline.
    expect(planOf(p, 'ben').filter((line) => line.includes('U2'))).toEqual(['d1 U2 5h', 'd2 U2 1h', 'd6 U2 1h']);
    expect(planOf(p, 'asha').filter((line) => line.includes('U2'))).toEqual(['d7 U2 QC 0.5h', 'd8 U2 QC 1h']);
    expect(p.outcomes.filter((o) => o.atRisk)).toEqual([]);
  });

  it('re-plans only Asha when the keynote deck lands on her full week (walkthrough "urgent", touched-only ripple)', () => {
    const current = replan(sampleTeam()).schedule;

    // An 8h CEO keynote deck for Asha, reviewed by Chitra, due Mon 9 Nov. Asha is full until Wed 11 Nov.
    const p = addUrgent(current, urgentJob('U1', 'CEO keynote deck', 'asha', 'chitra', 'presentation', 8, 5));

    expect(p.kind).toBe('reflow');
    // Earliest deadline first, the deck goes in after the Brand refresh brochure, and Asha's later Jobs move back.
    expect(planOf(p, 'asha')).toEqual([
      'd0 J1 6h', 'd0 J2 1h',
      'd1 J7 QC 1.5h', 'd1 J2 5.5h',
      'd2 J5 QC 1h', 'd2 J2 5.5h', 'd2 U1 0.5h',
      'd3 U1 7h',
      'd4 U1 0.5h', 'd4 J6 QC 1.5h', 'd4 J9 QC 2h', 'd4 J3 3h',
      'd5 J3 7h',
      'd6 J3 6h', 'd6 J19 QC 1h',
      'd7 J19 QC 0.5h', 'd7 J17 6.5h',
      'd8 J17 7h',
      'd9 J17 0.5h',
    ]);
    // Chitra's own Jobs stay put. The QC blocks she does for Asha go into her free time.
    expect(planOf(p, 'chitra').filter((line) => !line.includes('QC'))).toEqual(
      planOf({ schedule: current } as Proposal, 'chitra').filter((line) => !line.includes('QC')),
    );
    expect(planOf(p, 'chitra').filter((line) => line.includes('QC'))).toEqual([
      'd0 J1 QC 2h', 'd5 U1 QC 1.5h', 'd7 J3 QC 2.5h', 'd9 J17 QC 2.5h',
    ]);
    // Annual report spreads and Sustainability report move back; Asha's reviews of Partner pitch deck and
    // Quarterly results deck move, but Chitra's production of them doesn't.
    expect(p.changes.map((c) => c.jobId)).toEqual(['J3', 'J9', 'J17', 'J19', 'U1']);
    expect(p.outcomes.filter((o) => o.atRisk)).toEqual([]);
    expect(p.notes).toEqual([
      '"CEO keynote deck" doesn\'t fit into free time before its deadline, so this reflow re-plans Asha\'s days. '
        + 'Everyone else\'s own work stays where it is.',
      'Chitra\'s own work doesn\'t move. The QC blocks for "CEO keynote deck", "Annual report spreads" and '
        + '"Sustainability report" go into Chitra\'s free time.',
    ]);
  });

  it('keeps the existing plan when it fits, and freezes everyone but its Designer when it doesn\'t', () => {
    const current = replan(sampleTeam()).schedule;
    const urgents = [
      urgentJob('U1', 'Small fix', 'gopal', 'farah', 'print', 3, 2),
      urgentJob('U2', 'Long deck', 'farah', 'hana', 'presentation', 30, 14),
      urgentJob('U3', 'Rush poster', 'ben', 'dev', 'illustration', 4, 1),
      urgentJob('U4', 'Huge report', 'chitra', 'asha', 'print', 80, 14),
      urgentJob('U5', 'CEO keynote deck', 'asha', 'chitra', 'presentation', 8, 5),
    ];
    const designerOf = new Map(current.jobs.map((j) => [j.id, j.designerId]));

    for (const u of urgents) {
      const p = addUrgent(current, u);
      if (p.kind === 'fits') {
        expect(p.schedule.allocations.filter((a) => a.jobId !== u.id), u.id).toEqual(current.allocations);
        expect(p.changes.map((c) => c.jobId), u.id).toEqual([u.id]);
      } else {
        // Untouched Designers keep every piece, except QC blocks they do for the touched Designer's Jobs.
        const frozen = (s: Schedule) => s.allocations.filter((a) =>
          a.designerId !== u.designerId && a.jobId !== u.id && designerOf.get(a.jobId) !== u.designerId);
        expect(frozen(p.schedule), u.id).toEqual(frozen(current));
      }
      expect(p.schedule.jobs.map((j) => [j.id, j.deadline]).slice(0, -1), u.id).toEqual(current.jobs.map((j) => [j.id, j.deadline]));
      for (const job of p.schedule.jobs.filter((j) => j.remainingHours > 0)) {
        const mine = p.schedule.allocations.filter((a) => a.jobId === job.id);
        const finish = Math.max(...mine.filter((a) => a.kind === 'production').map((a) => a.day));
        for (const a of mine.filter((x) => x.kind === 'qc')) {
          expect([a.designerId, a.day >= finish], `${u.id} ${job.id} QC`).toEqual([job.reviewerId, true]);
        }
      }
      const used = new Map<string, number>();
      for (const a of p.schedule.allocations) used.set(a.designerId + '|' + a.day, (used.get(a.designerId + '|' + a.day) ?? 0) + a.hours);
      for (const [k, hours] of used) {
        const [designerId, day] = k.split('|');
        const designer = current.designers.find((d) => d.id === designerId)!;
        // The team has no leave or Interruptions, so a day's capacity is the Production capacity, or 0 on a holiday.
        const holiday = (current.calendar.holidays[designer.office] ?? []).includes(Number(day));
        expect(hours, `${u.id} ${k}`).toBeLessThanOrEqual((holiday ? 0 : designer.productionCapacity) + 1e-9);
      }
    }
    expect(urgents.map((u) => addUrgent(current, u).kind)).toEqual(['fits', 'fits', 'reflow', 'reflow', 'reflow']);
  });
});

// Each variant of the team, under each split granularity, must keep the planning rules.
const variants: [string, () => Schedule][] = [
  ['as given', sampleTeam],
  ['with leave and Interruptions', () => ({
    ...sampleTeam(),
    leave: { asha: [1, 2, 3], hana: [0] },
    interruptions: { ben: { 0: 2.5, 1: 1 }, chitra: { 2: 0.75 } },
  })],
  ['with an overloaded Global Division', () => {
    const s = sampleTeam();
    return { ...s, jobs: s.jobs.map((j) => (j.designerId === 'asha' ? { ...j, remainingHours: j.remainingHours * 3 } : j)) };
  }],
];

const granularities: PlanningSettings['step'][] = [0.5, 1];

describe.each(variants)('planning invariants: sample team %s', (_, team) => {
  describe.each(granularities)('in %sh pieces', (step) => {
    const before = team();
    const p = replan(team(), { ...defaultSettings, step });
    const used = new Map<string, number>();
    for (const a of p.schedule.allocations) {
      used.set(a.designerId + '|' + a.day, (used.get(a.designerId + '|' + a.day) ?? 0) + a.hours);
    }

    it('never changes a deadline', () => {
      expect(p.schedule.jobs.map((j) => [j.id, j.deadline])).toEqual(before.jobs.map((j) => [j.id, j.deadline]));
    });

    it('never plans a Designer-day beyond its capacity', () => {
      // The bound is stated from the spec's rule against the raw team data, not taken from the engine.
      for (const [k, hours] of used) {
        const [designerId, d] = k.split('|');
        const day = Number(d);
        const designer = before.designers.find((x) => x.id === designerId)!;
        const closed = (before.leave[designerId] ?? []).includes(day) || (before.calendar.holidays[designer.office] ?? []).includes(day);
        const capacity = closed ? 0 : designer.productionCapacity - (before.interruptions[designerId]?.[day] ?? 0);
        expect(hours, k).toBeLessThanOrEqual(capacity + 1e-9);
      }
    });

    it('plans nothing on leave days or regional public holidays', () => {
      for (const a of p.schedule.allocations) {
        const office = p.schedule.designers.find((d) => d.id === a.designerId)!.office;
        expect(p.schedule.leave[a.designerId] ?? []).not.toContain(a.day);
        expect(p.schedule.calendar.holidays[office] ?? []).not.toContain(a.day);
      }
    });

    it(`cuts split production pieces into whole multiples of ${step}h, and QC pieces into half hours`, () => {
      // Every Job in the team has whole remaining hours, so every piece, including the last, must be whole steps.
      for (const a of p.schedule.allocations) {
        const size = a.kind === 'qc' ? 0.5 : step;
        expect((a.hours / size) % 1, `${a.jobId} ${a.kind} d${a.day} ${a.hours}h`).toBeCloseTo(0);
      }
    });

    it('plans every Job\'s production on its own Designer, no more than its remaining hours', () => {
      for (const job of p.schedule.jobs) {
        const mine = p.schedule.allocations.filter((a) => a.jobId === job.id && a.kind === 'production');
        expect(mine.every((a) => a.designerId === job.designerId)).toBe(true);
        expect(mine.reduce((t, a) => t + a.hours, 0)).toBeLessThanOrEqual(job.remainingHours + 1e-9);
      }
    });

    it('plans every QC block on its Job\'s Reviewer, never before production finishes', () => {
      for (const job of p.schedule.jobs) {
        const production = p.schedule.allocations.filter((a) => a.jobId === job.id && a.kind === 'production');
        const qc = p.schedule.allocations.filter((a) => a.jobId === job.id && a.kind === 'qc');
        if (qc.length) expect(production.length, `${job.id} production`).toBeGreaterThan(0);
        const finish = Math.max(...production.map((a) => a.day));
        for (const a of qc) {
          expect(a.designerId, `${job.id} QC`).toBe(job.reviewerId);
          expect(a.day, `${job.id} QC`).toBeGreaterThanOrEqual(finish);
        }
        expect(qc.reduce((t, a) => t + a.hours, 0)).toBeLessThanOrEqual(qcBlockHours(job) + 1e-9);
      }
    });
  });
});
