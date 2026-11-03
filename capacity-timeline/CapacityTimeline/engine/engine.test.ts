import { describe, expect, it } from 'vitest';
import { capacityOf, defaultSettings, outcomesOf, proposeReflow, utilization } from './index';
import type { Designer, Job, Proposal, Schedule } from './index';

const designer = (id: string, more: Partial<Designer> = {}): Designer => ({
  id, name: id, division: 'Global', office: 'North', productionCapacity: 7, skills: ['print'], ...more,
});

const job = (id: string, designerId: string, hours: number, deadline: number, more: Partial<Job> = {}): Job => ({
  id, title: id, designerId, reviewerId: 'reviewer', skill: 'print',
  estimatedHours: hours, remainingHours: hours, deadline, status: 'accepted', ...more,
});

const schedule = (designers: Designer[], jobs: Job[], more: Partial<Schedule> = {}): Schedule => ({
  calendar: { days: ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'], holidays: {} },
  designers, jobs, leave: {}, interruptions: {}, allocations: [], ...more,
});

const replan = (s: Schedule): Proposal => proposeReflow(s, { type: 'replan' }, defaultSettings);

// One line per planned piece, e.g. "asha d0 J1 7h", for reading a plan at a glance
const plan = (p: Proposal) =>
  p.schedule.allocations.map((a) => `${a.designerId} d${a.day} ${a.jobId} ${a.hours}h`);

describe('replan', () => {
  it('splits a Job longer than a day across the Designer\'s working days', () => {
    const p = replan(schedule([designer('asha')], [job('J1', 'asha', 10, 4)]));

    expect(p.kind).toBe('reflow');
    expect(plan(p)).toEqual(['asha d0 J1 7h', 'asha d1 J1 3h']);
    expect(p.outcomes).toEqual([
      { jobId: 'J1', designerId: 'asha', finish: 1, atRisk: false, reasons: [], pieces: 2 },
    ]);
  });

  it('marks a Job At-risk when production finishes after its deadline, and leaves the deadline alone', () => {
    const p = replan(schedule([designer('asha')], [job('J1', 'asha', 10, 0)]));

    expect(p.outcomes[0]).toMatchObject({ finish: 1, atRisk: true, reasons: [{ kind: 'production-late' }] });
    expect(p.schedule.jobs[0].deadline).toBe(0);
  });

  it('marks a Job At-risk when its production does not fit in the planning window', () => {
    const p = replan(schedule([designer('asha')], [job('J1', 'asha', 40, 4)]));

    expect(p.outcomes[0]).toMatchObject({
      finish: 4, atRisk: true, reasons: [{ kind: 'production-unplanned', hours: 5 }],
    });
  });

  it('plans the earliest deadline first, as soon as possible', () => {
    const p = replan(schedule([designer('asha')], [job('later', 'asha', 4, 3), job('sooner', 'asha', 4, 1)]));

    expect(plan(p)).toEqual(['asha d0 sooner 4h', 'asha d0 later 3h', 'asha d1 later 1h']);
  });

  it('plans nothing on leave days or on public holidays for the Designer\'s office', () => {
    const s = schedule(
      [designer('asha', { office: 'North' }), designer('ben', { office: 'South' })],
      [job('J1', 'asha', 10, 4), job('J2', 'ben', 10, 4)],
      { leave: { asha: [0] }, calendar: { days: schedule([], []).calendar.days, holidays: { South: [1] } } },
    );

    expect(plan(replan(s))).toEqual([
      'asha d1 J1 7h', 'asha d2 J1 3h',
      'ben d0 J2 7h', 'ben d2 J2 3h',
    ]);
  });

  it('takes logged Interruptions off the day, and plans in half-hour pieces', () => {
    const s = schedule([designer('asha')], [job('J1', 'asha', 8, 4)], { interruptions: { asha: { 0: 1.25 } } });

    expect(plan(replan(s))).toEqual(['asha d0 J1 5.5h', 'asha d1 J1 2.5h']);
  });

  it('skips a day whose free time is less than half an hour', () => {
    const s = schedule([designer('asha')], [job('J1', 'asha', 8, 4)], { interruptions: { asha: { 1: 6.75 } } });

    const p = replan(s);

    expect(plan(p)).toEqual(['asha d0 J1 7h', 'asha d2 J1 1h']);
    expect(p.outcomes[0]).toMatchObject({ finish: 2, pieces: 2, atRisk: false });
  });
});

describe('capacityOf', () => {
  const s = schedule(
    [designer('asha', { office: 'South', productionCapacity: 6 })],
    [],
    {
      leave: { asha: [2] },
      interruptions: { asha: { 0: 1.5 } },
      calendar: { days: schedule([], []).calendar.days, holidays: { South: [3], North: [4] } },
    },
  );

  it('is the Designer\'s Production capacity less logged Interruptions', () => {
    expect(capacityOf(s, 'asha', 0)).toBe(4.5);
    expect(capacityOf(s, 'asha', 1)).toBe(6);
  });

  it('is zero on leave days and on holidays for the Designer\'s office only', () => {
    expect(capacityOf(s, 'asha', 2)).toBe(0);
    expect(capacityOf(s, 'asha', 3)).toBe(0);
    expect(capacityOf(s, 'asha', 4)).toBe(6);
  });
});

describe('utilization', () => {
  it('is planned hours as a share of Production capacity, per Designer and per Division', () => {
    const s = schedule(
      [designer('asha'), designer('ben'), designer('dev', { division: 'Brand & Comms' })],
      [job('J1', 'asha', 7, 4), job('J2', 'ben', 14, 4)],
      { leave: { ben: [4] } },
    );

    const u = utilization(replan(s).schedule);

    // asha 7 of 35h; ben 14 of 28h (one day of leave); Global 21 of 63h; dev nothing planned.
    expect(u.designers).toEqual({ asha: 0.2, ben: 0.5, dev: 0 });
    expect(u.divisions.Global).toBeCloseTo(1 / 3);
    expect(u.divisions['Brand & Comms']).toBe(0);
  });

  it('is zero, not a division by zero, for a Designer with no capacity in the window', () => {
    const s = schedule([designer('asha')], [], { leave: { asha: [0, 1, 2, 3, 4] } });

    expect(utilization(s)).toEqual({ designers: { asha: 0 }, divisions: { Global: 0 } });
  });
});

describe('outcomesOf', () => {
  it('reads At-risk Jobs off an existing plan without re-planning it', () => {
    const s = schedule([designer('asha')], [job('J1', 'asha', 6, 1), job('J2', 'asha', 4, 4)], {
      allocations: [
        { jobId: 'J1', designerId: 'asha', day: 2, hours: 6, kind: 'production' },
        { jobId: 'J2', designerId: 'asha', day: 3, hours: 2, kind: 'production' },
      ],
    });

    expect(outcomesOf(s)).toEqual([
      { jobId: 'J1', designerId: 'asha', finish: 2, atRisk: true, reasons: [{ kind: 'production-late' }], pieces: 1 },
      { jobId: 'J2', designerId: 'asha', finish: 3, atRisk: true, reasons: [{ kind: 'production-unplanned', hours: 2 }], pieces: 1 },
    ]);
  });
});
