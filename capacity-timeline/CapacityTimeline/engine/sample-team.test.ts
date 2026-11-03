import { describe, expect, it } from 'vitest';
import { sampleTeam } from '../fixtures/sample-team';
import { defaultSettings, proposeReflow, qcBlockHours } from './index';
import type { PlanningSettings, Proposal, Schedule } from './index';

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
