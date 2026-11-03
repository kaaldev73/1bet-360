import { describe, expect, it } from 'vitest';
import {
  capacityOf, defaultSettings, jobsAffectedByLeave, outcomesOf, overtimeTotals, proposeReflow, qcBlockHours, suggestLeaveDecision,
  utilization,
} from './index';
import type { Change, Designer, Job, PlanningSettings, Proposal, Schedule } from './index';

const designer = (id: string, more: Partial<Designer> = {}): Designer => ({
  id, name: id, division: 'Global', office: 'North', productionCapacity: 7, skills: ['print'], ...more,
});

const job = (id: string, designerId: string, hours: number, deadline: number, more: Partial<Job> = {}): Job => ({
  id, title: id, designerId, reviewerId: 'reviewer', skill: 'print',
  estimatedHours: hours, remainingHours: hours, deadline, status: 'accepted', ...more,
});

// Jobs are reviewed by default by "reviewer", an M&A Designer in an office of their own, added when a Job needs them.
const schedule = (designers: Designer[], jobs: Job[], more: Partial<Schedule> = {}): Schedule => ({
  calendar: { days: ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'], holidays: {} },
  designers: jobs.some((j) => j.reviewerId === 'reviewer') && !designers.some((d) => d.id === 'reviewer')
    ? [...designers, designer('reviewer', { division: 'M&A', office: 'Elsewhere' })]
    : designers,
  jobs, leave: {}, interruptions: {}, overtime: {}, allocations: [], ...more,
});

const replan = (s: Schedule): Proposal => proposeReflow(s, { type: 'replan' }, defaultSettings);

// One line per planned piece, e.g. "asha d0 J1 7h" or "ben d1 J1 QC 1.5h", for reading a plan at a glance
const plan = (p: Proposal) =>
  p.schedule.allocations.map((a) => `${a.designerId} d${a.day} ${a.jobId}${a.kind === 'qc' ? ' QC' : ''} ${a.hours}h`);

describe('replan', () => {
  it('splits a Job longer than a day across the Designer\'s working days', () => {
    const p = replan(schedule([designer('asha')], [job('J1', 'asha', 10, 4)]));

    expect(p.kind).toBe('reflow');
    expect(plan(p)).toEqual(['asha d0 J1 7h', 'asha d1 J1 3h', 'reviewer d1 J1 QC 1.5h']);
    expect(p.outcomes).toEqual([
      { jobId: 'J1', designerId: 'asha', finish: 1, qcFinish: 1, atRisk: false, reasons: [], held: false, pieces: 2 },
    ]);
  });

  it('marks a Job At-risk when production finishes after its deadline, and leaves the deadline alone', () => {
    const p = replan(schedule([designer('asha')], [job('J1', 'asha', 10, 0)]));

    expect(p.outcomes[0]).toMatchObject({
      finish: 1, qcFinish: 1, atRisk: true, reasons: [{ kind: 'production-late' }, { kind: 'qc-late' }],
    });
    expect(p.schedule.jobs[0].deadline).toBe(0);
  });

  it('marks a Job At-risk when its production does not fit in the planning window', () => {
    const p = replan(schedule([designer('asha')], [job('J1', 'asha', 40, 4)]));

    expect(p.outcomes[0]).toMatchObject({
      finish: 4, qcFinish: null, atRisk: true, reasons: [{ kind: 'production-unplanned', hours: 5 }],
    });
    expect(plan(p).filter((line) => line.includes('QC'))).toEqual([]);
  });

  it('plans the earliest deadline first, as soon as possible', () => {
    const p = replan(schedule([designer('asha')], [job('later', 'asha', 4, 3), job('sooner', 'asha', 4, 1)]));

    expect(plan(p)).toEqual([
      'asha d0 sooner 4h', 'reviewer d0 sooner QC 1h',
      'asha d0 later 3h', 'asha d1 later 1h', 'reviewer d1 later QC 1h',
    ]);
  });

  it('plans nothing on leave days or on public holidays for the Designer\'s office', () => {
    const s = schedule(
      [designer('asha', { office: 'North' }), designer('ben', { office: 'South' })],
      [job('J1', 'asha', 10, 4), job('J2', 'ben', 10, 4)],
      { leave: { asha: [0] }, calendar: { days: schedule([], []).calendar.days, holidays: { South: [1] } } },
    );

    expect(plan(replan(s))).toEqual([
      'asha d1 J1 7h', 'asha d2 J1 3h', 'reviewer d2 J1 QC 1.5h',
      'ben d0 J2 7h', 'ben d2 J2 3h', 'reviewer d2 J2 QC 1.5h',
    ]);
  });

  it('takes logged Interruptions off the day, and plans in half-hour pieces', () => {
    const s = schedule([designer('asha')], [job('J1', 'asha', 8, 4)], { interruptions: { asha: { 0: 1.25 } } });

    expect(plan(replan(s))).toEqual(['asha d0 J1 5.5h', 'asha d1 J1 2.5h', 'reviewer d1 J1 QC 1.5h']);
  });

  it('skips a day whose free time is less than half an hour', () => {
    const s = schedule([designer('asha')], [job('J1', 'asha', 8, 4)], { interruptions: { asha: { 1: 6.75 } } });

    const p = replan(s);

    expect(plan(p)).toEqual(['asha d0 J1 7h', 'asha d2 J1 1h', 'reviewer d2 J1 QC 1.5h']);
    expect(p.outcomes[0]).toMatchObject({ finish: 2, pieces: 2, atRisk: false });
  });
});

describe('an urgent Job', () => {
  // Asha has J1 on Monday and a free afternoon; the rest of her week is free.
  const current = () => replan(schedule([designer('asha'), designer('ben')], [job('J1', 'asha', 4, 4)])).schedule;
  const urgent = (s: Schedule, u: Job): Proposal => proposeReflow(s, { type: 'urgent-job', job: u }, defaultSettings);

  it('fits into free time without moving anything already planned, and the Lead sees where it lands', () => {
    const before = current();

    const p = urgent(before, job('U1', 'asha', 5, 2, { title: 'CEO note' }));

    expect(p.kind).toBe('fits');
    expect(plan(p)).toEqual([
      'asha d0 J1 4h', 'reviewer d0 J1 QC 1h',
      'asha d0 U1 3h', 'asha d1 U1 2h', 'reviewer d1 U1 QC 1h',
    ]);
    expect(p.changes).toEqual([{
      jobId: 'U1',
      before: null,
      after: [
        { jobId: 'U1', designerId: 'asha', day: 0, hours: 3, kind: 'production' },
        { jobId: 'U1', designerId: 'asha', day: 1, hours: 2, kind: 'production' },
        { jobId: 'U1', designerId: 'reviewer', day: 1, hours: 1, kind: 'qc' },
      ],
    }]);
    expect(p.outcomes.find((o) => o.jobId === 'U1')).toMatchObject({ finish: 1, qcFinish: 1, atRisk: false });
    expect(p.notes).toEqual(['"CEO note" fits into free time without moving anything already planned.']);
    expect(p.schedule.jobs.find((j) => j.id === 'U1')).toMatchObject({ urgent: true, deadline: 2 });
  });

  it('needs a reflow when it would finish after the deadline: its Designer\'s days are re-planned, earliest deadline first', () => {
    const before = current();

    const p = urgent(before, job('U1', 'asha', 7, 0, { title: 'CEO note' }));

    expect(p.kind).toBe('reflow');
    expect(plan(p)).toEqual([
      'asha d0 U1 7h', 'reviewer d0 U1 QC 1.5h',
      'asha d1 J1 4h', 'reviewer d1 J1 QC 1h',
    ]);
    expect(p.changes.map((c) => [c.jobId, c.before?.length ?? null, c.after.length])).toEqual([['J1', 2, 2], ['U1', null, 2]]);
    expect(p.outcomes.filter((o) => o.atRisk)).toEqual([]);
    expect(p.notes).toEqual([
      '"CEO note" doesn\'t fit into free time before its deadline, so this reflow re-plans asha\'s days. '
        + 'Everyone else\'s own work stays where it is.',
      'reviewer\'s own work doesn\'t move. The QC blocks for "CEO note" and "J1" go into reviewer\'s free time.',
    ]);
  });

  it('pulls in a full Reviewer when freezing them would leave the Job At-risk, and says who and why', () => {
    // Ben reviews Asha's Jobs, and his own Job fills Monday.
    const before = replan(schedule(
      [designer('asha'), designer('ben')],
      [job('J1', 'asha', 7, 4, { reviewerId: 'ben' }), job('B1', 'ben', 7, 4)],
    )).schedule;
    expect(plan({ schedule: before } as Proposal)).toEqual([
      'ben d0 B1 7h', 'reviewer d0 B1 QC 1.5h', 'asha d0 J1 7h', 'ben d1 J1 QC 1.5h',
    ]);

    const p = urgent(before, job('U1', 'asha', 7, 0, { title: 'Rush', reviewerId: 'ben' }));

    // Frozen, Ben could only review Rush on Tuesday, a day late. Re-planning his days too puts the review first.
    expect(p.kind).toBe('reflow');
    expect(plan(p)).toEqual([
      'asha d0 U1 7h', 'ben d0 U1 QC 1.5h',
      'ben d0 B1 5.5h', 'ben d1 B1 1.5h', 'reviewer d1 B1 QC 1.5h',
      'asha d1 J1 7h', 'ben d1 J1 QC 1.5h',
    ]);
    expect(p.outcomes.filter((o) => o.atRisk)).toEqual([]);
    expect(p.pulledIn).toEqual([{ designerId: 'ben', forJobs: ['U1'] }]);
    expect(p.notes).toEqual([
      '"Rush" doesn\'t fit into free time before its deadline, so this reflow re-plans asha\'s days. '
        + 'Everyone else\'s own work stays where it is.',
      'ben\'s own work moves too, to keep "Rush" on time.',
      'reviewer\'s own work doesn\'t move. The QC block for "B1" goes into reviewer\'s free time.',
      'reviewer could review "Rush" instead of ben, which would leave ben\'s own work where it is.',
    ]);
  });

  it('pulls in no one when that wouldn\'t save a Job, and leaves the Reviewer frozen', () => {
    // Ben's own Job is due Monday too, so re-planning him can't make room for Rush's review that day.
    const before = replan(schedule(
      [designer('asha'), designer('ben')],
      [job('J1', 'asha', 7, 4, { reviewerId: 'ben' }), job('B1', 'ben', 7, 0)],
    )).schedule;

    const p = urgent(before, job('U1', 'asha', 7, 0, { title: 'Rush', reviewerId: 'ben' }));

    expect(p.outcomes.filter((o) => o.atRisk).map((o) => [o.jobId, o.reasons])).toEqual([['U1', [{ kind: 'qc-late' }]]]);
    expect(p.pulledIn).toEqual([]);
    expect(plan(p).filter((line) => line.includes('B1'))).toEqual(['ben d0 B1 7h', 'reviewer d0 B1 QC 1.5h']);
    expect(p.notes).toContain('"Rush" is still At-risk after the reflow.');
  });

  it('re-places the QC blocks its Designer does for others, after their production, which stays put', () => {
    // Asha reviews Ben's B1. Her own J1 and the review share Monday.
    const before = replan(schedule(
      [designer('asha'), designer('ben')],
      [job('B1', 'ben', 4, 1, { reviewerId: 'asha' }), job('J1', 'asha', 5, 4)],
    )).schedule;
    expect(plan({ schedule: before } as Proposal)).toEqual([
      'ben d0 B1 4h', 'asha d0 B1 QC 1h', 'asha d0 J1 5h', 'reviewer d0 J1 QC 1h',
    ]);

    const p = urgent(before, job('U1', 'asha', 6, 0, { title: 'Rush' }));

    expect(p.kind).toBe('reflow');
    expect(plan(p)).toEqual([
      'ben d0 B1 4h',
      'asha d0 U1 6h', 'reviewer d0 U1 QC 1h',
      'asha d0 B1 QC 1h',
      'asha d1 J1 5h', 'reviewer d1 J1 QC 1h',
    ]);
    expect(p.changes.map((c) => c.jobId)).toEqual(['J1', 'U1']);
  });

  it('names the Jobs a reflow pushes past their deadline', () => {
    const before = replan(schedule([designer('asha')], [job('J1', 'asha', 7, 2)])).schedule;

    // 21h due Tuesday can't be on time, and it pushes J1 to Thursday, past its Wednesday deadline.
    const p = urgent(before, job('U1', 'asha', 21, 1, { title: 'Big rush' }));

    expect(p.kind).toBe('reflow');
    expect(p.outcomes.filter((o) => o.atRisk).map((o) => o.jobId)).toEqual(['J1', 'U1']);
    expect(p.notes.slice(1)).toEqual([
      'reviewer\'s own work doesn\'t move. The QC blocks for "Big rush" and "J1" go into reviewer\'s free time.',
      '"J1" was on time, and is At-risk after the reflow.',
      '"Big rush" is still At-risk after the reflow.',
    ]);
  });

  it('leaves the current plan untouched, so cancelling the proposal changes nothing', () => {
    const before = current();
    const snapshot = structuredClone(before);

    urgent(before, job('U1', 'asha', 5, 2));
    urgent(before, job('U2', 'asha', 30, 0));

    expect(before).toEqual(snapshot);
  });

  it('is refused when it reuses a Job id, or its Reviewer is its own Designer', () => {
    expect(() => urgent(current(), job('J1', 'asha', 2, 4))).toThrow('There is already a Job "J1"');
    expect(() => urgent(current(), job('U1', 'asha', 2, 4, { reviewerId: 'asha' }))).toThrow(
      'A Job\'s Reviewer can\'t be its own Designer',
    );
  });
});

describe('reassignment', () => {
  // Asha's J1 fills Monday. Ben, in her Division, has a short Job and most of Monday free.
  const team = (more: Designer[] = [], jobs: Job[] = []) =>
    schedule([designer('asha'), designer('ben'), ...more], [job('J1', 'asha', 7, 0), job('B1', 'ben', 2, 4), ...jobs]);
  const current = (s: Schedule = team()) => replan(s).schedule;
  const urgent = (s: Schedule, u: Job, settings: PlanningSettings = defaultSettings): Proposal =>
    proposeReflow(s, { type: 'urgent-job', job: u }, settings);
  const rush = job('U1', 'asha', 5, 0, { title: 'Rush' });

  it('moves an At-risk Job into the free time of someone in its Designer\'s Division, whose own work stays put', () => {
    const p = urgent(current(), rush);

    expect(p.kind).toBe('reflow');
    expect(plan(p)).toEqual([
      'ben d0 B1 2h', 'reviewer d0 B1 QC 0.5h',
      'asha d0 J1 7h', 'reviewer d0 J1 QC 1.5h',
      'ben d0 U1 5h', 'reviewer d0 U1 QC 1h',
    ]);
    expect(p.outcomes.filter((o) => o.atRisk)).toEqual([]);
    expect(p.schedule.jobs.find((j) => j.id === 'U1')).toMatchObject({ designerId: 'ben' });
    expect(p.changes.map((c) => [c.jobId, c.reassigned])).toEqual([['U1', { from: 'asha', to: 'ben' }]]);
    expect(p.pulledIn).toEqual([]);
    expect(p.notes).toEqual([
      '"Rush" doesn\'t fit into free time before its deadline, so this reflow re-plans asha\'s days. '
        + 'Everyone else\'s own work stays where it is.',
      '"Rush" moves from asha to ben, into ben\'s free time.',
      'reviewer\'s own work doesn\'t move. The QC block for "Rush" goes into reviewer\'s free time.',
    ]);
  });

  it('offers the Job only to someone with its Skill who isn\'t its Reviewer, outside the Division only when the scope allows', () => {
    // Gopal, in Business Optimization, is free all week and has every Skill.
    const s = current(team([designer('gopal', { division: 'Business Optimization', skills: ['print', 'motion'] })]));
    const takerOf = (u: Job, scope: PlanningSettings['scope']) =>
      urgent(s, u, { ...defaultSettings, scope }).schedule.jobs.find((j) => j.id === 'U1')!.designerId;

    const reviewedByBen = { ...rush, reviewerId: 'ben' };
    const motion = { ...rush, skill: 'motion' };

    expect([takerOf(rush, 'division'), takerOf(rush, 'any-division')]).toEqual(['ben', 'ben']);
    expect([takerOf(reviewedByBen, 'division'), takerOf(reviewedByBen, 'any-division')]).toEqual(['asha', 'gopal']);
    expect([takerOf(motion, 'division'), takerOf(motion, 'any-division')]).toEqual(['asha', 'gopal']);
  });

  it('keeps the Job with its Designer when moving it wouldn\'t make it any less late', () => {
    // Ben is full until Wednesday, so Rush would be two days late in his free time, against one day with Asha.
    // Putting Rush ahead of Ben's own Job would save it, but a reassigned Job only gets the receiver's free time.
    const s = current(schedule([designer('asha'), designer('ben')], [job('J1', 'asha', 7, 0), job('B1', 'ben', 14, 4)]));

    const p = urgent(s, rush);

    expect(p.changes.map((c) => [c.jobId, c.reassigned])).toEqual([['U1', undefined]]);
    expect(p.outcomes.find((o) => o.jobId === 'U1')).toMatchObject({ designerId: 'asha', finish: 1, atRisk: true });
  });

  it('moves a Job that stays At-risk when that makes it less late', () => {
    // 10h due Monday is late anywhere. With Asha it finishes Wednesday; Ben's free afternoon gets it done Tuesday.
    const s = current(schedule([designer('asha'), designer('ben')], [job('J1', 'asha', 7, 0), job('B1', 'ben', 4, 4)]));

    const p = urgent(s, job('U1', 'asha', 10, 0, { title: 'Big rush' }));

    expect(p.changes.map((c) => [c.jobId, c.reassigned])).toEqual([['U1', { from: 'asha', to: 'ben' }]]);
    expect(p.outcomes.find((o) => o.jobId === 'U1')).toMatchObject({ designerId: 'ben', finish: 1, atRisk: true });
  });

  it('leaves a Job in progress with its Designer unless the Lead marked it Critical', () => {
    // Asha's half-done W1 fills Monday, its deadline. A 3h Interruption pushes part of it to Tuesday; Ben is free.
    const s = (critical: boolean) => current(schedule([designer('asha'), designer('ben')], [
      job('W1', 'asha', 7, 0, { estimatedHours: 10, status: 'wip', critical }),
    ]));
    const interrupt = (critical: boolean) =>
      proposeReflow(s(critical), { type: 'interruption', designerId: 'asha', day: 0, hours: 3 }, defaultSettings);

    expect(interrupt(false).changes.map((c) => [c.jobId, c.reassigned])).toEqual([['W1', undefined]]);
    expect(interrupt(false).outcomes[0]).toMatchObject({ designerId: 'asha', finish: 1, atRisk: true });
    expect(interrupt(true).changes.map((c) => [c.jobId, c.reassigned])).toEqual([['W1', { from: 'asha', to: 'ben' }]]);
    expect(interrupt(true).outcomes[0]).toMatchObject({ designerId: 'ben', finish: 0, atRisk: false });
  });

  it('moves nothing when the scope is reshuffling the Designer\'s own days only', () => {
    const p = urgent(current(), rush, { ...defaultSettings, scope: 'designer' });

    expect(p.changes.map((c) => [c.jobId, c.reassigned])).toEqual([['U1', undefined]]);
    expect(p.outcomes.filter((o) => o.atRisk).map((o) => o.jobId)).toEqual(['U1']);
  });
});

describe('an Interruption', () => {
  // Asha has J1 on Monday morning, with 3h free that afternoon.
  const current = () => replan(schedule([designer('asha'), designer('ben')], [job('J1', 'asha', 4, 4)])).schedule;
  const interrupt = (s: Schedule, hours: number, day = 0, settings = defaultSettings): Proposal =>
    proposeReflow(s, { type: 'interruption', designerId: 'asha', day, hours }, settings);

  it('fits when the day still has room for what is planned on it, and nothing moves', () => {
    const before = current();

    const p = interrupt(before, 2);

    expect(p.kind).toBe('fits');
    expect(p.schedule.allocations).toEqual(before.allocations);
    expect(p.schedule.interruptions).toEqual({ asha: { 0: 2 } });
    expect(p.changes).toEqual([]);
    expect(p.notes).toEqual(['asha\'s 2h Interruption on 2026-11-02 leaves room for everything already planned that day.']);
  });

  it('needs a reflow when the day no longer holds its work: only that Designer\'s days are re-planned', () => {
    // Asha's J1 fills Monday, and she reviews Ben's B1, which he finishes on Monday. Ben's own work must not move.
    const before = replan(schedule(
      [designer('asha'), designer('ben')],
      [job('J1', 'asha', 7, 2), job('B1', 'ben', 7, 4, { reviewerId: 'asha' })],
    )).schedule;
    expect(plan({ schedule: before } as Proposal)).toEqual([
      'asha d0 J1 7h', 'reviewer d0 J1 QC 1.5h', 'ben d0 B1 7h', 'asha d1 B1 QC 1.5h',
    ]);

    const p = interrupt(before, 3);

    expect(p.kind).toBe('reflow');
    expect(plan(p)).toEqual([
      'ben d0 B1 7h',
      'asha d0 J1 4h', 'asha d1 J1 3h', 'reviewer d1 J1 QC 1.5h',
      'asha d1 B1 QC 1.5h',
    ]);
    expect(p.changes.map((c) => c.jobId)).toEqual(['J1']);
    expect(p.schedule.interruptions).toEqual({ asha: { 0: 3 } });
    expect(p.outcomes.filter((o) => o.atRisk)).toEqual([]);
    expect(p.notes[0]).toBe('asha\'s 3h Interruption on 2026-11-02 leaves less time than is planned that day, so this '
      + 'reflow re-plans asha\'s days. Everyone else\'s own work stays where it is.');
  });

  it('moves the part of a Job in progress that no longer fits, even without pre-emption', () => {
    // W1 is in progress and fills Monday. A 3h Interruption leaves room for 4h of it.
    const before = schedule([designer('asha')], [job('W1', 'asha', 10, 7, { remainingHours: 7, status: 'wip' }), job('J2', 'asha', 4, 4)], {
      allocations: [
        { jobId: 'W1', designerId: 'asha', day: 0, hours: 7, kind: 'production' },
        { jobId: 'W1', designerId: 'reviewer', day: 0, hours: 1.5, kind: 'qc' },
        { jobId: 'J2', designerId: 'asha', day: 1, hours: 4, kind: 'production' },
        { jobId: 'J2', designerId: 'reviewer', day: 1, hours: 1, kind: 'qc' },
      ],
    });

    const p = interrupt(before, 3);

    expect(p.kind).toBe('reflow');
    expect(plan(p).filter((line) => line.startsWith('asha'))).toEqual(['asha d0 W1 4h', 'asha d1 W1 3h', 'asha d1 J2 4h']);
    expect(p.outcomes.filter((o) => o.atRisk)).toEqual([]);
  });

  it('keeps a Job in progress where it is when its own day still has room for it', () => {
    // W1 is in progress on Monday, alongside J2, which isn't. The Interruption only squeezes J2 out of Monday.
    const before = schedule([designer('asha')], [job('W1', 'asha', 8, 4, { remainingHours: 4, status: 'wip' }), job('J2', 'asha', 3, 0)], {
      allocations: [
        { jobId: 'J2', designerId: 'asha', day: 0, hours: 3, kind: 'production' },
        { jobId: 'J2', designerId: 'reviewer', day: 0, hours: 0.5, kind: 'qc' },
        { jobId: 'W1', designerId: 'asha', day: 0, hours: 4, kind: 'production' },
        { jobId: 'W1', designerId: 'reviewer', day: 0, hours: 1.5, kind: 'qc' },
      ],
    });

    const p = interrupt(before, 2);

    expect(plan(p).filter((line) => line.startsWith('asha'))).toEqual(['asha d0 W1 4h', 'asha d0 J2 1h', 'asha d1 J2 2h']);
    expect(p.outcomes.filter((o) => o.atRisk).map((o) => [o.jobId, o.reasons])).toEqual([['J2', [{ kind: 'production-late' }, { kind: 'qc-late' }]]]);
    expect(p.notes).toContain('"J2" was on time, and is At-risk after the reflow.');
  });

  it('is refused for a Designer or day the schedule doesn\'t have, or hours that aren\'t positive', () => {
    expect(() => proposeReflow(current(), { type: 'interruption', designerId: 'zed', day: 0, hours: 1 }, defaultSettings))
      .toThrow('Unknown Designer "zed"');
    expect(() => interrupt(current(), 1, 5)).toThrow('Day 5 is outside the planning window');
    expect(() => interrupt(current(), 0)).toThrow('An Interruption needs a positive number of hours');
  });
});

describe('a regional public holiday', () => {
  const holiday = (s: Schedule, office: string, day: number): Proposal =>
    proposeReflow(s, { type: 'holiday', office, day }, defaultSettings);

  it('fits when nothing is planned that day for anyone in the office', () => {
    const before = replan(schedule([designer('asha'), designer('ben', { office: 'South' })], [job('J1', 'asha', 4, 4)])).schedule;

    const p = holiday(before, 'North', 1);

    expect(p.kind).toBe('fits');
    expect(p.schedule.allocations).toEqual(before.allocations);
    expect(p.schedule.calendar.holidays).toEqual({ North: [1] });
    expect(p.notes).toEqual(['A public holiday for the North office on 2026-11-03 leaves room for everything already planned that day.']);
  });

  it('re-plans every Designer in that office, and no one outside it', () => {
    // Asha and Ben are in North, Chitra in South. Each has a 7h Job on Tuesday.
    const before = schedule(
      [designer('asha'), designer('ben'), designer('chitra', { office: 'South' })],
      ['asha', 'ben', 'chitra'].map((id) => job(`${id}-job`, id, 7, 4)),
      {
        allocations: ['asha', 'ben', 'chitra'].flatMap((id) => [
          { jobId: `${id}-job`, designerId: id, day: 1, hours: 7, kind: 'production' as const },
          { jobId: `${id}-job`, designerId: 'reviewer', day: 1, hours: 1.5, kind: 'qc' as const },
        ]),
      },
    );

    const p = holiday(before, 'North', 1);

    expect(p.kind).toBe('reflow');
    expect(plan(p).filter((line) => !line.includes('QC'))).toEqual(['chitra d1 chitra-job 7h', 'asha d0 asha-job 7h', 'ben d0 ben-job 7h']);
    expect(p.changes.map((c) => c.jobId)).toEqual(['asha-job', 'ben-job']);
    expect(p.notes[0]).toBe('A public holiday for the North office on 2026-11-03 leaves less time than is planned that day, '
      + 'so this reflow re-plans asha and ben\'s days. Everyone else\'s own work stays where it is.');
  });

  it('is refused for a day outside the window, or a day that is already a holiday for the office', () => {
    const before = schedule([designer('asha')], [], { calendar: { days: schedule([], []).calendar.days, holidays: { North: [2] } } });

    expect(() => holiday(before, 'North', 9)).toThrow('Day 9 is outside the planning window');
    expect(() => holiday(before, 'North', 2)).toThrow('2026-11-04 is already a public holiday for the North office');
  });
});

describe('planning settings', () => {
  const urgent = (s: Schedule, u: Job, settings: PlanningSettings): Proposal =>
    proposeReflow(s, { type: 'urgent-job', job: u }, settings);
  const piece = (jobId: string, designerId: string, day: number, hours: number, kind: 'production' | 'qc' = 'production') =>
    ({ jobId, designerId, day, hours, kind });

  it('are recorded on every proposal', () => {
    const settings: PlanningSettings = { ...defaultSettings, priority: 'keep-order', preemptInProgress: true, step: 1, contiguous: true };
    const s = schedule([designer('asha')], [job('J1', 'asha', 4, 4)]);

    expect(proposeReflow(s, { type: 'replan' }, settings).settings).toEqual(settings);
    expect(urgent(s, job('U1', 'asha', 2, 4), settings).settings).toEqual(settings);
    expect(defaultSettings).toEqual({
      priority: 'deadline', preemptInProgress: false, step: 0.5, contiguous: false, scope: 'division',
      qcWhen: 'up-front', qcSize: 'fraction', rework: 'queue',
    });
  });

  describe('contiguity', () => {
    // Asha has 3h free on Monday, none on Tuesday, and the rest of the week free.
    const busy = () => schedule([designer('asha')], [job('X', 'asha', 4, 4), job('Y', 'asha', 7, 4)], {
      allocations: [
        piece('X', 'asha', 0, 4), piece('X', 'reviewer', 0, 1, 'qc'),
        piece('Y', 'asha', 1, 7), piece('Y', 'reviewer', 1, 1.5, 'qc'),
      ],
    });

    it('lets a split Job skip a full day, or keeps it to consecutive working days', () => {
      const loose = urgent(busy(), job('U1', 'asha', 6, 4), defaultSettings);
      const together = urgent(busy(), job('U1', 'asha', 6, 4), { ...defaultSettings, contiguous: true });

      expect([loose.kind, together.kind]).toEqual(['fits', 'fits']);
      expect(plan(loose).filter((line) => line.includes('U1'))).toEqual(['asha d0 U1 3h', 'asha d2 U1 3h', 'reviewer d2 U1 QC 1h']);
      expect(plan(together).filter((line) => line.includes('U1'))).toEqual(['asha d2 U1 6h', 'reviewer d2 U1 QC 1h']);
    });

    it('doesn\'t count a day with no capacity, such as leave, as a skip', () => {
      const s = schedule([designer('asha')], [job('X', 'asha', 4, 4)], {
        leave: { asha: [1] },
        allocations: [piece('X', 'asha', 0, 4), piece('X', 'reviewer', 0, 1, 'qc')],
      });

      const p = urgent(s, job('U1', 'asha', 6, 4), { ...defaultSettings, contiguous: true });

      expect(plan(p).filter((line) => line.includes('U1'))).toEqual(['asha d0 U1 3h', 'asha d2 U1 3h', 'reviewer d2 U1 QC 1h']);
    });

    it('leaves the rest of a Job unplanned, and At-risk, rather than skip a day', () => {
      // Asha is part-way through X, which leaves her 4h free on Monday, none on Tuesday, then an hour a day.
      // No run of days takes 6h, and X can't move.
      const s = schedule([designer('asha')], [job('X', 'asha', 30, 4, { remainingHours: 28, status: 'wip' })], {
        allocations: [piece('X', 'asha', 0, 3), piece('X', 'asha', 1, 7), ...[2, 3, 4].map((day) => piece('X', 'asha', day, 6))],
      });
      const u1 = job('U1', 'asha', 6, 4);

      const loose = urgent(s, u1, defaultSettings);
      const together = urgent(s, u1, { ...defaultSettings, contiguous: true });

      expect(plan(loose).filter((line) => line.startsWith('asha') && line.includes('U1'))).toEqual([
        'asha d0 U1 4h', 'asha d2 U1 1h', 'asha d3 U1 1h',
      ]);
      expect(plan(together).filter((line) => line.includes('U1'))).toEqual(['asha d0 U1 4h']);
      expect(together.outcomes.find((o) => o.jobId === 'U1')!.reasons).toEqual([{ kind: 'production-unplanned', hours: 2 }]);
    });
  });

  it('plans earliest deadline first, or keeps the current order with the urgent Job at the front', () => {
    // Asha's plan runs J1 (due Friday) before J2 (due Tuesday). A 5h urgent Job is due Monday.
    const s = schedule([designer('asha')], [job('J1', 'asha', 4, 4), job('J2', 'asha', 4, 1)], {
      allocations: [
        piece('J1', 'asha', 0, 4), piece('J1', 'reviewer', 0, 1, 'qc'),
        piece('J2', 'asha', 1, 4), piece('J2', 'reviewer', 1, 1, 'qc'),
      ],
    });
    const u1 = job('U1', 'asha', 5, 0);
    const ashaOnly = (p: Proposal) => plan(p).filter((line) => line.startsWith('asha'));

    expect(ashaOnly(urgent(s, u1, defaultSettings))).toEqual([
      'asha d0 U1 5h', 'asha d0 J2 2h', 'asha d1 J2 2h', 'asha d1 J1 4h',
    ]);
    expect(ashaOnly(urgent(s, u1, { ...defaultSettings, priority: 'keep-order' }))).toEqual([
      'asha d0 U1 5h', 'asha d0 J1 2h', 'asha d1 J1 2h', 'asha d1 J2 4h',
    ]);
  });

  it('moves a Job in progress only when urgent work may pre-empt it', () => {
    // W1 is in progress, planned for Monday. A 6h urgent Job is due Monday too.
    const s = schedule([designer('asha')], [job('W1', 'asha', 8, 4, { remainingHours: 4, status: 'wip' })], {
      allocations: [piece('W1', 'asha', 0, 4), piece('W1', 'reviewer', 0, 1.5, 'qc')],
    });
    const u1 = job('U1', 'asha', 6, 0, { title: 'Rush' });

    const kept = urgent(s, u1, defaultSettings);
    const preempted = urgent(s, u1, { ...defaultSettings, preemptInProgress: true });

    expect(plan(kept).filter((line) => line.includes('W1'))).toEqual(['asha d0 W1 4h', 'reviewer d0 W1 QC 1.5h']);
    expect(kept.outcomes.filter((o) => o.atRisk).map((o) => o.jobId)).toEqual(['U1']);
    expect(plan(preempted).filter((line) => line.startsWith('asha'))).toEqual(['asha d0 U1 6h', 'asha d0 W1 1h', 'asha d1 W1 3h']);
    expect(preempted.outcomes.filter((o) => o.atRisk)).toEqual([]);
  });

  it('plans the rest of a Job in progress that is only partly planned, even without pre-emption', () => {
    // W1 has 6h left but only 2h planned, on Monday.
    const s = schedule([designer('asha')], [job('W1', 'asha', 8, 4, { remainingHours: 6, status: 'wip' })], {
      allocations: [piece('W1', 'asha', 0, 2)],
    });

    const p = proposeReflow(s, { type: 'replan' }, defaultSettings);

    expect(plan(p).filter((line) => line.startsWith('asha'))).toEqual(['asha d0 W1 6h']);
    expect(p.outcomes[0].atRisk).toBe(false);
  });

  it('splits in half hours, whole hours, or any amount', () => {
    // An Interruption leaves Asha 5.75h on Monday.
    const s = schedule([designer('asha')], [job('J1', 'asha', 8, 4)], { interruptions: { asha: { 0: 1.25 } } });
    const split = (step: PlanningSettings['step']) =>
      plan(proposeReflow(s, { type: 'replan' }, { ...defaultSettings, step })).filter((line) => line.startsWith('asha'));

    expect(split(0.5)).toEqual(['asha d0 J1 5.5h', 'asha d1 J1 2.5h']);
    expect(split(1)).toEqual(['asha d0 J1 5h', 'asha d1 J1 3h']);
    expect(split(0)).toEqual(['asha d0 J1 5.75h', 'asha d1 J1 2.25h']);
  });
});

describe('QC blocks', () => {
  it('are 15% of Estimated hours, rounded up to half an hour', () => {
    const size = (estimatedHours: number) => qcBlockHours(job('J', 'asha', estimatedHours, 4), defaultSettings);

    expect([size(10), size(12), size(20), size(2), size(0.5)]).toEqual([1.5, 2, 3, 0.5, 0.5]);
  });

  it('go on the Reviewer\'s capacity, from the day production finishes, sized from Estimated hours', () => {
    // J1 is in progress: 6h left of 20h estimated, so its QC block is 3h. Asha's spare hour on d0 isn't used for it.
    const s = schedule(
      [designer('asha'), designer('ben')],
      [job('J1', 'asha', 20, 4, { remainingHours: 6, status: 'wip', reviewerId: 'ben' }), job('J2', 'ben', 7, 4)],
    );

    expect(plan(replan(s))).toEqual([
      'asha d0 J1 6h', 'ben d0 J1 QC 3h',
      'ben d0 J2 4h', 'ben d1 J2 3h', 'reviewer d1 J2 QC 1.5h',
    ]);
  });

  it('never start before production finishes, even when the Reviewer is free earlier', () => {
    const s = schedule([designer('asha'), designer('ben')], [job('J1', 'asha', 16, 4, { reviewerId: 'ben' })]);

    expect(plan(replan(s))).toEqual(['asha d0 J1 7h', 'asha d1 J1 7h', 'asha d2 J1 2h', 'ben d2 J1 QC 2.5h']);
  });

  it('make a Job At-risk, with the reason "QC block late", when only the review finishes after the deadline', () => {
    // Ben's own Job, due first, fills his Monday, so the QC block on Asha's Job waits for Tuesday.
    const s = schedule(
      [designer('asha'), designer('ben')],
      [job('B1', 'ben', 7, 0), job('J1', 'asha', 7, 0, { reviewerId: 'ben' })],
    );

    const p = replan(s);

    expect(plan(p)).toContain('ben d1 J1 QC 1.5h');
    expect(p.outcomes.find((o) => o.jobId === 'J1')).toEqual({
      jobId: 'J1', designerId: 'asha', finish: 0, qcFinish: 1, atRisk: true, reasons: [{ kind: 'qc-late' }], held: false, pieces: 1,
    });
  });

  it('make a Job At-risk when the QC block does not fit in the planning window', () => {
    const s = schedule(
      [designer('asha'), designer('ben')],
      [job('J1', 'asha', 10, 4, { reviewerId: 'ben' })],
      { leave: { ben: [1, 2, 3, 4] } },
    );

    expect(replan(s).outcomes[0]).toMatchObject({
      finish: 1, qcFinish: null, atRisk: true, reasons: [{ kind: 'qc-unplanned', hours: 1.5 }],
    });
  });

  it('are split across the Reviewer\'s days in half-hour pieces when a day is nearly full', () => {
    const s = schedule(
      [designer('asha'), designer('ben')],
      [job('B1', 'ben', 6, 0), job('J1', 'asha', 20, 4, { remainingHours: 7, reviewerId: 'ben' })],
    );

    expect(plan(replan(s)).filter((line) => line.includes('J1 QC'))).toEqual(['ben d0 J1 QC 1h', 'ben d1 J1 QC 2h']);
  });
});

describe('changing the Reviewer', () => {
  // Asha's two Jobs fill Monday and Tuesday, both reviewed by Ben. Chitra is free all week.
  const team = () => schedule(
    [designer('asha'), designer('ben'), designer('chitra')],
    [job('J1', 'asha', 7, 1, { reviewerId: 'ben' }), job('J2', 'asha', 7, 4, { reviewerId: 'ben' })],
  );
  const current = () => replan(team()).schedule;

  it('fits on its own when the QC block goes into the new Reviewer\'s free time: only that Job\'s QC block moves', () => {
    const p = proposeReflow(current(), { type: 'change-reviewer', jobId: 'J1', reviewerId: 'chitra' }, defaultSettings);

    expect(p.kind).toBe('fits');
    expect(plan(p)).toEqual([
      'asha d0 J1 7h', 'asha d1 J2 7h', 'ben d1 J2 QC 1.5h', 'chitra d0 J1 QC 1.5h',
    ]);
    expect(p.schedule.jobs.find((j) => j.id === 'J1')!.reviewerId).toBe('chitra');
    expect(p.changes.map((c) => [c.jobId, c.reviewer])).toEqual([['J1', { from: 'ben', to: 'chitra' }]]);
    expect(p.reviewerSuggestions).toEqual([]);
    expect(p.notes).toEqual([
      'chitra reviews "J1" instead of ben. Its QC block goes into chitra\'s free time, and nothing else moves.',
    ]);
  });

  it('goes alongside another change: the urgent Job is planned, and only the named Job\'s QC block moves', () => {
    const urgentJob = job('U1', 'ben', 7, 4, { title: 'Rush', reviewerId: 'asha' });

    const p = proposeReflow(current(), { type: 'urgent-job', job: urgentJob, reviewers: { J2: 'chitra' } }, defaultSettings);

    expect(p.kind).toBe('fits');
    // J2's QC block leaves Ben's Tuesday first, so the urgent Job can use it.
    expect(plan(p)).toEqual([
      'asha d0 J1 7h', 'ben d0 J1 QC 1.5h', 'asha d1 J2 7h',
      'chitra d1 J2 QC 1.5h', 'ben d0 U1 5.5h', 'ben d1 U1 1.5h', 'asha d2 U1 QC 1.5h',
    ]);
    expect(p.changes.map((c) => [c.jobId, c.reviewer])).toEqual([['J2', { from: 'ben', to: 'chitra' }], ['U1', undefined]]);
  });

  it('can name the urgent Job the change adds', () => {
    const urgentJob = job('U1', 'ben', 7, 4, { title: 'Rush', reviewerId: 'asha' });

    const p = proposeReflow(current(), { type: 'urgent-job', job: urgentJob, reviewers: { U1: 'chitra' } }, defaultSettings);

    expect(p.schedule.jobs.find((j) => j.id === 'U1')!.reviewerId).toBe('chitra');
    expect(plan(p)).toContain('chitra d1 U1 QC 1.5h');
  });

  it('needs a reflow when the QC block doesn\'t fit into the new Reviewer\'s free time before the deadline', () => {
    // Chitra's own Job fills her week up to Friday afternoon, so J1's QC block, due Tuesday, only fits on time once
    // her days are re-planned with it first.
    const s = current();
    const busy: Schedule = replan({ ...s, jobs: [...s.jobs, job('C1', 'chitra', 33, 4, { reviewerId: 'ben' })] }).schedule;

    const p = proposeReflow(busy, { type: 'change-reviewer', jobId: 'J1', reviewerId: 'chitra' }, defaultSettings);

    expect(p.kind).toBe('reflow');
    expect(p.notes[0]).toBe('"J1"\'s QC block doesn\'t fit into chitra\'s free time before its deadline, so this reflow '
      + 'finds it a place. Everyone else\'s own work stays where it is.');
    expect(plan(p).filter((line) => line.includes('J1 QC'))).toEqual(['chitra d0 J1 QC 1.5h']);
    expect(p.pulledIn).toEqual([{ designerId: 'chitra', forJobs: ['J1'] }]);
  });

  it('is refused for a Job or Designer the schedule doesn\'t have, the Job\'s own Designer, or someone without its Skill', () => {
    const s = current();
    const withDana: Schedule = { ...s, designers: [...s.designers, designer('dana', { skills: ['motion'] })] };
    const change = (jobId: string, reviewerId: string) =>
      () => proposeReflow(withDana, { type: 'change-reviewer', jobId, reviewerId }, defaultSettings);

    expect(change('J9', 'chitra')).toThrow('Unknown Job "J9"');
    expect(change('J1', 'zoe')).toThrow('Unknown Designer "zoe"');
    expect(change('J1', 'asha')).toThrow('asha can\'t review "J1": it\'s their own Job');
    expect(change('J1', 'dana')).toThrow('dana can\'t review "J1": they don\'t have the "print" Skill');
  });
});

describe('Reviewer suggestions', () => {
  // Ben's own Job, due first, fills his Monday, so his QC block on Asha's J1 is a day late.
  const late = (more: Designer[]) => schedule(
    [designer('asha'), designer('ben'), ...more],
    [job('B1', 'ben', 7, 0), job('J1', 'asha', 7, 0, { reviewerId: 'ben' })],
  );
  const suggestions = (p: Proposal) => p.reviewerSuggestions;

  it('suggests someone with the Skill who can fit the QC block in free time before the deadline', () => {
    const p = replan(late([designer('chitra')]));

    expect(suggestions(p)).toEqual([{ jobId: 'J1', from: 'ben', to: 'chitra', qcFinish: 0 }]);
  });

  it('prefers the Designer\'s own Division, then the earliest finish, and never suggests the Job\'s Designer', () => {
    // Dana in M&A comes first in the team, but Chitra is in Asha's Division.
    const p = replan(late([designer('dana', { division: 'M&A' }), designer('chitra')]));

    expect(suggestions(p).map((x) => x.to)).toEqual(['chitra']);
  });

  it('looks outside the Division when no one in it can review in time', () => {
    // Chitra lacks the Skill, so it goes to Dana in M&A, who comes before the default "reviewer" in the team.
    const p = replan(late([designer('chitra', { skills: ['motion'] }), designer('dana', { division: 'M&A' })]));

    expect(suggestions(p).map((x) => x.to)).toEqual(['dana']);
  });

  it('says so when no one can take the QC block in time', () => {
    // Chitra, the only other Designer, lacks the Skill.
    const p = replan(schedule(
      [designer('asha'), designer('ben'), designer('chitra', { skills: ['motion'] })],
      [job('B1', 'ben', 7, 0, { reviewerId: 'chitra' }), job('J1', 'asha', 7, 0, { reviewerId: 'ben' })],
    ));

    expect(suggestions(p)).toEqual([{ jobId: 'J1', from: 'ben', to: null, qcFinish: null }]);
    expect(p.notes).toContain('No one with the "print" Skill can fit the QC block for "J1" in their free time before its deadline.');
  });

  it('suggests nothing for a Job that is late in production, which a new Reviewer can\'t fix', () => {
    const p = replan(schedule([designer('asha'), designer('chitra')], [job('J1', 'asha', 10, 0)]));

    expect(p.outcomes[0].atRisk).toBe(true);
    expect(suggestions(p)).toEqual([]);
  });

  describe('when a QC block forced its Reviewer\'s own work to move', () => {
    // Asha's J1 is due Tuesday, reviewed by Ben, whose own work fills Monday afternoon and Tuesday. An urgent Job on
    // Asha pushes J1 to Tuesday, and its QC block only fits once Ben's own work moves. Chitra is free.
    const team = schedule(
      [designer('asha'), designer('ben'), designer('chitra')],
      [job('J1', 'asha', 7, 1, { reviewerId: 'ben' }), job('B1', 'ben', 7, 4), job('B2', 'ben', 5.5, 4)],
    );
    const rush = job('U1', 'asha', 7, 0, { title: 'Rush', reviewerId: 'chitra' });
    const urgent = (more: Partial<Change> = {}) =>
      proposeReflow(replan(team).schedule, { type: 'urgent-job', job: rush, ...more } as Change, defaultSettings);

    it('suggests a new Reviewer for that Job', () => {
      const p = urgent();

      expect(p.pulledIn).toEqual([{ designerId: 'ben', forJobs: ['J1'] }]);
      expect(suggestions(p)).toEqual([{ jobId: 'J1', from: 'ben', to: 'chitra', qcFinish: 1 }]);
      expect(p.notes).toContain('chitra could review "J1" instead of ben, which would leave ben\'s own work where it is.');
    });

    it('leaves the Reviewer\'s own work alone once the Lead accepts the suggestion', () => {
      const before = replan(team).schedule;
      const p = urgent({ reviewers: { J1: 'chitra' } });

      expect(p.pulledIn).toEqual([]);
      expect(p.changes.map((c) => [c.jobId, c.reviewer])).toEqual([['J1', { from: 'ben', to: 'chitra' }], ['U1', undefined]]);
      expect(p.outcomes.filter((o) => o.atRisk)).toEqual([]);
      const own = (s: Schedule) => s.allocations.filter((a) => a.designerId === 'ben' && a.kind === 'production');
      expect(own(p.schedule)).toEqual(own(before));
      expect(suggestions(p)).toEqual([]);
    });
  });
});

describe('emergency leave', () => {
  // Asha is in progress on J1, due Tuesday, which fills her Monday. J2 fills her Tuesday and is due Friday. Ben, in her
  // Division with her Skill, is free. Both Jobs are reviewed by the default "reviewer".
  const team = (more: Designer[] = [designer('ben')]) => replan(schedule(
    [designer('asha'), ...more],
    [job('J1', 'asha', 7, 1, { estimatedHours: 10, status: 'wip' }), job('J2', 'asha', 7, 4)],
  )).schedule;
  const leave = (s: Schedule, more: Partial<Extract<Change, { type: 'leave' }>> = {}, settings: PlanningSettings = defaultSettings) =>
    proposeReflow(s, { type: 'leave', designerId: 'asha', from: 0, to: 1, ...more }, settings);
  const jobOf = (p: Proposal, id: string) => p.schedule.jobs.find((j) => j.id === id)!;

  it('affects the absent Designer\'s active Jobs with production planned inside the leave, or a deadline inside it', () => {
    const s = replan(schedule(
      [designer('asha'), designer('ben')],
      [
        job('inside', 'asha', 7, 1), // planned Monday
        job('later', 'asha', 7, 4), // planned Wednesday
        job('due', 'asha', 3, 2, { remainingHours: 0, estimatedHours: 3 }), // done, so not active
        job('due-wed', 'asha', 7, 2, { reviewerId: 'ben' }), // planned Tuesday, due Wednesday
        job('bens', 'ben', 7, 2), // someone else's
      ],
    )).schedule;

    expect(jobsAffectedByLeave(s, 'asha', 0, 0).map((j) => j.id)).toEqual(['inside']);
    expect(jobsAffectedByLeave(s, 'asha', 2, 3).map((j) => j.id)).toEqual(['later', 'due-wed']);
  });

  it('suggests Critical when the deadline is within 2 working days of the leave starting, otherwise Held', () => {
    expect([0, 1, 2, 3].map((deadline) => suggestLeaveDecision(job('J', 'asha', 7, deadline), 0)))
      .toEqual(['critical', 'critical', 'critical', 'held']);
    expect(suggestLeaveDecision(job('J', 'asha', 7, 4), 2)).toBe('critical');
  });

  it('puts the leave on the schedule and lists each affected Job with the suggested and the Lead\'s decision', () => {
    const p = leave(team(), { decisions: { J2: 'critical' } });

    expect(p.kind).toBe('reflow');
    expect(p.schedule.leave).toEqual({ asha: [0, 1] });
    expect(p.leaveDecisions).toEqual([
      { jobId: 'J1', suggested: 'critical', decision: 'critical', onTime: true },
      { jobId: 'J2', suggested: 'held', decision: 'critical', onTime: true },
    ]);
    expect([jobOf(p, 'J1').critical, jobOf(p, 'J2').critical]).toEqual([true, true]);
  });

  it('reassigns a Critical Job, even in progress, to someone in scope with the Skill', () => {
    const p = leave(team());

    expect(p.changes.find((c) => c.jobId === 'J1')!.reassigned).toEqual({ from: 'asha', to: 'ben' });
    expect(plan(p).filter((line) => line.includes('J1'))).toEqual(['ben d0 J1 7h', 'reviewer d0 J1 QC 1.5h']);
    expect(p.notes).toContain('"J1" moves from asha to ben, into ben\'s free time.');
  });

  it('keeps a Critical Job with the absent Designer when the scope is reshuffle only, and says so', () => {
    const p = leave(team(), {}, { ...defaultSettings, scope: 'designer' });

    expect(p.changes.filter((c) => c.reassigned)).toEqual([]);
    expect(p.outcomes.find((o) => o.jobId === 'J1')!.atRisk).toBe(true);
    expect(p.notes).toContain('Critical Job "J1" stays with asha: the reassignment scope is reshuffle only.');
  });

  it('pauses a Held Job until the Designer returns, and flags it for deadline renegotiation', () => {
    const p = leave(team());

    expect(plan(p).filter((line) => line.includes('J2'))).toEqual(['asha d2 J2 7h', 'reviewer d2 J2 QC 1.5h']);
    expect(jobOf(p, 'J2')).toMatchObject({ heldUntil: 2, renegotiate: true });
    expect(p.outcomes.find((o) => o.jobId === 'J2')).toMatchObject({ held: true, atRisk: false });
    expect(p.changes.find((c) => c.jobId === 'J2')!.leave).toBe('held');
    expect(p.changes.find((c) => c.jobId === 'J1')!.leave).toBe('critical');
  });

  it('shows which Held Jobs would still make their deadline, and flags them all the same', () => {
    // J2 is still on time on Wednesday. Due Thursday instead, with a 3-day leave and J1 Held too, it lands on Friday.
    const s = team();
    const tight = { ...s, jobs: s.jobs.map((j) => (j.id === 'J2' ? { ...j, deadline: 3 } : j)) };

    expect(leave(s).leaveDecisions.find((d) => d.jobId === 'J2')!.onTime).toBe(true);
    expect(leave(s).notes).toContain('"J2" is Held until 2026-11-04 and would still make its deadline. '
      + 'It is flagged for deadline renegotiation with the Stakeholder all the same.');
    const late = leave(tight, { to: 2, decisions: { J1: 'held' } });
    expect(late.leaveDecisions.map((d) => [d.jobId, d.decision, d.onTime])).toEqual([['J1', 'held', false], ['J2', 'held', false]]);
    expect(late.notes).toContain('"J2" is Held until 2026-11-05. Its deadline is flagged for renegotiation with the Stakeholder.');
  });

  it('never moves a Held Job to someone else, and pulls no one in for it', () => {
    // J1 Held as well: both wait for Asha, and J1 is late, but Ben is free.
    const p = leave(team(), { decisions: { J1: 'held' } });

    expect(p.changes.filter((c) => c.reassigned)).toEqual([]);
    expect(p.pulledIn).toEqual([]);
    expect(plan(p).filter((line) => line.startsWith('asha'))).toEqual(['asha d2 J1 7h', 'asha d3 J2 7h']);
  });

  it('says when no one can take a Critical Job, and whether changing its Reviewer would free someone to take it', () => {
    // Ben has the Skill but reviews J1. The default "reviewer" is in another Division.
    const s = team();
    const reviewedByBen = replan({ ...s, jobs: s.jobs.map((j) => (j.id === 'J1' ? { ...j, reviewerId: 'ben' } : j)) }).schedule;

    const p = leave(reviewedByBen);

    expect(p.changes.filter((c) => c.reassigned)).toEqual([]);
    expect(p.notes).toContain('Critical Job "J1" stays with asha: no one else within the reassignment scope can take it '
      + 'and finish it sooner. ben has the "print" Skill but is its Reviewer: giving "J1" another Reviewer would free ben to take it.');
    // Without Ben, there is no one to name.
    const alone = leave(team([]));
    expect(alone.notes).toContain('Critical Job "J1" stays with asha: no one else within the reassignment scope can take it '
      + 'and finish it sooner.');
  });

  it('shows the QC blocks the absent Designer was due to do as needing another Reviewer, with suggestions', () => {
    // Ben's Job is reviewed by Asha on Monday. Chitra could take the review instead.
    const s = replan(schedule(
      [designer('asha'), designer('ben'), designer('chitra')],
      [job('B1', 'ben', 6, 3, { reviewerId: 'asha' })],
    )).schedule;

    const p = leave(s);

    expect(p.kind).toBe('reflow');
    expect(p.reviewerSuggestions).toEqual([{ jobId: 'B1', from: 'asha', to: 'chitra', qcFinish: 0 }]);
    expect(p.notes).toEqual([
      'asha\'s emergency leave from 2026-11-02 to 2026-11-03 affects work already planned, so this reflow re-plans '
        + 'asha\'s days. Everyone else\'s own work stays where it is.',
      'asha was due to do the QC block for "B1" while away. It needs another Reviewer, or waits for asha\'s return.',
      'chitra could review "B1" instead of asha, and finish its QC block by the deadline.',
    ]);
    expect(plan(p)).toContain('asha d2 B1 QC 1h');
  });

  it('makes a Held Job Critical on a later leave, so it may move, and a Critical Job Held, keeping its deadline flagged', () => {
    // After the first leave, J2 is Held until Wednesday and J1 is Critical, with Ben. A second leave on Wednesday
    // makes J2, now due within 2 days, Critical; Ben's leave on Monday makes J1 Held.
    const first = leave(team()).schedule;

    const again = proposeReflow(first, { type: 'leave', designerId: 'asha', from: 2, to: 2 }, defaultSettings);
    const ben = proposeReflow(first, { type: 'leave', designerId: 'ben', from: 0, to: 0, decisions: { J1: 'held' } }, defaultSettings);

    expect(jobOf(again, 'J2')).toMatchObject({ critical: true, heldUntil: undefined, renegotiate: true });
    expect(again.changes.find((c) => c.jobId === 'J2')!.leave).toBe('critical');
    expect(jobOf(ben, 'J1')).toMatchObject({ critical: undefined, heldUntil: 1, renegotiate: true });
  });

  it('lets a Held Job resume once its return is no longer after the start of the planning window', () => {
    // J2 was Held until Monday, the window's first day: it is planned from Monday and may move again.
    const s = team();
    const resumed = { ...s, jobs: s.jobs.map((j) => (j.id === 'J2' ? { ...j, heldUntil: 0, renegotiate: true } : j)) };

    const p = replan(resumed);

    expect(p.outcomes.find((o) => o.jobId === 'J2')!.held).toBe(false);
    expect(plan(p)).toContain('asha d1 J2 7h');
  });

  it('fits when the absent Designer has nothing planned or due during the leave', () => {
    const s = team();

    const p = proposeReflow(s, { type: 'leave', designerId: 'asha', from: 2, to: 3 }, defaultSettings);

    expect(p.kind).toBe('fits');
    expect(p.schedule.allocations).toEqual(s.allocations);
    expect(p.schedule.leave).toEqual({ asha: [2, 3] });
    expect(p.leaveDecisions).toEqual([]);
    expect(p.notes).toEqual(['asha\'s emergency leave from 2026-11-04 to 2026-11-05 leaves room for everything already planned.']);
  });

  it('is refused for an unknown Designer, days outside the window, the wrong way round, or a decision on a Job it doesn\'t affect', () => {
    const s = team();
    const tryLeave = (more: Partial<Extract<Change, { type: 'leave' }>>) => () => leave(s, more);

    expect(tryLeave({ designerId: 'zoe' })).toThrow('Unknown Designer "zoe"');
    expect(tryLeave({ to: 5 })).toThrow('Day 5 is outside the planning window');
    expect(tryLeave({ from: 1, to: 0 })).toThrow('Leave can\'t end before it starts');
    expect(tryLeave({ from: 3, to: 4, decisions: { J1: 'held' } })).toThrow('The leave doesn\'t affect "J1"');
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

  it('adds approved Overtime on top of what Interruptions leave, but not on a day the Designer is away', () => {
    const extended = { ...s, overtime: { asha: { 0: 2, 1: 1.5, 2: 3 } } };

    expect(capacityOf(extended, 'asha', 0)).toBe(6.5);
    expect(capacityOf(extended, 'asha', 1)).toBe(7.5);
    expect(capacityOf(extended, 'asha', 2)).toBe(0);
  });
});

describe('Overtime', () => {
  // Asha has an 8h J1 due Tuesday: 7h on Monday, 1h on Tuesday. Ben has nothing.
  const current = () => replan(schedule([designer('asha'), designer('ben')], [job('J1', 'asha', 8, 1)])).schedule;
  const overtime = (o: { designerId?: string; day?: number; hours?: number; jobId?: string } = {}) =>
    ({ designerId: 'asha', day: 0, hours: 1, ...o });

  it('on its own is a reflow that re-plans the Designer\'s days to use it', () => {
    const p = proposeReflow(current(), { type: 'overtime', ...overtime({ jobId: 'J1' }) }, defaultSettings);

    expect(p.kind).toBe('reflow');
    expect(plan(p)).toEqual(['asha d0 J1 8h', 'reviewer d0 J1 QC 1.5h']);
    expect(p.schedule.overtime).toEqual({ asha: { 0: 1 } });
    expect(p.overtimeTotals).toEqual({ asha: 1 });
    expect(p.notes).toEqual([
      'asha has 1h Overtime approved on 2026-11-02, for "J1". It is for planning: asha is paid for the Overtime logged in Time entries.',
      'This reflow re-plans asha\'s days to use the Overtime. Everyone else\'s own work stays where it is.',
      'reviewer\'s own work doesn\'t move. The QC block for "J1" goes into reviewer\'s free time.',
    ]);
  });

  it('adds to Overtime already approved on that day', () => {
    const before = { ...current(), overtime: { asha: { 0: 0.5 }, ben: { 2: 1 } } };

    const p = proposeReflow(before, { type: 'overtime', ...overtime() }, defaultSettings);

    expect(p.schedule.overtime).toEqual({ asha: { 0: 1.5 }, ben: { 2: 1 } });
    expect(p.overtimeTotals).toEqual({ asha: 1.5, ben: 1 });
    expect(before.overtime).toEqual({ asha: { 0: 0.5 }, ben: { 2: 1 } });
  });

  it('alongside an urgent Job is free time the Job can fit into', () => {
    // Ben's 9h urgent Job, due Monday, only fits with 2h Overtime.
    const urgent = job('U1', 'ben', 9, 0);
    const before = current();
    expect(proposeReflow(before, { type: 'urgent-job', job: urgent }, defaultSettings).kind).toBe('reflow');

    const p = proposeReflow(before, { type: 'urgent-job', job: urgent, overtime: [overtime({ designerId: 'ben', hours: 2 })] }, defaultSettings);

    expect(p.kind).toBe('fits');
    expect(plan(p).filter((line) => line.startsWith('ben'))).toEqual(['ben d0 U1 9h']);
    expect(p.overtimeTotals).toEqual({ ben: 2 });
  });

  it('alongside a reflow touches its Designer too, and says so', () => {
    // An Interruption on Ben's day, with Overtime for Asha, who gets to finish J1 on Monday.
    const before = replan(schedule(
      [designer('asha'), designer('ben')],
      [job('J1', 'asha', 8, 1), job('B1', 'ben', 7, 4, { reviewerId: 'asha' })],
    )).schedule;

    const p = proposeReflow(before, { type: 'interruption', designerId: 'ben', day: 0, hours: 2, overtime: [overtime()] }, defaultSettings);

    expect(p.kind).toBe('reflow');
    expect(plan(p).filter((line) => line.includes('J1') && !line.includes('QC'))).toEqual(['asha d0 J1 8h']);
    expect(p.notes.slice(0, 3)).toEqual([
      'asha has 1h Overtime approved on 2026-11-02. It is for planning: asha is paid for the Overtime logged in Time entries.',
      'ben\'s 2h Interruption on 2026-11-02 leaves less time than is planned that day, so this reflow re-plans ben\'s days. '
        + 'Everyone else\'s own work stays where it is.',
      'asha\'s days are re-planned too, to use the Overtime.',
    ]);
  });

  it('has no caps', () => {
    const p = proposeReflow(current(), { type: 'overtime', ...overtime({ hours: 10 }) }, defaultSettings);

    expect(p.overtimeTotals).toEqual({ asha: 10 });
  });

  it('is never suggested: an At-risk Job stays At-risk until the Lead approves some', () => {
    const p = proposeReflow(current(), { type: 'urgent-job', job: job('U1', 'asha', 7, 0) }, { ...defaultSettings, scope: 'designer' });

    expect(p.outcomes.some((o) => o.atRisk)).toBe(true);
    expect(p.overtimeTotals).toEqual({});
    expect(p.notes.join(' ')).not.toContain('Overtime');
  });

  it('is refused for an unknown Designer or Job, a day outside the window, no hours, or a day the Designer isn\'t working', () => {
    const before = { ...current(), leave: { asha: [3] }, calendar: { ...current().calendar, holidays: { North: [4] } } };
    const propose = (o: Parameters<typeof overtime>[0]) => () =>
      proposeReflow(before, { type: 'overtime', ...overtime(o) }, defaultSettings);

    expect(propose({ designerId: 'nobody' })).toThrow('Unknown Designer "nobody"');
    expect(propose({ jobId: 'nothing' })).toThrow('Unknown Job "nothing"');
    expect(propose({ day: 9 })).toThrow('Day 9 is outside the planning window');
    expect(propose({ hours: 0 })).toThrow('Overtime needs a positive number of hours');
    expect(propose({ day: 3 })).toThrow('asha isn\'t working on 2026-11-05, so can\'t work Overtime then');
    expect(propose({ day: 4 })).toThrow('asha isn\'t working on 2026-11-06, so can\'t work Overtime then');
  });
});

describe('Overtime on a day the change closes', () => {
  it('is refused alongside emergency leave or a holiday that covers the day, so the totals never count it', () => {
    const before = replan(schedule([designer('asha')], [job('J1', 'asha', 8, 4)])).schedule;
    const overtime = [{ designerId: 'asha', day: 1, hours: 2 }];

    expect(() => proposeReflow(before, { type: 'leave', designerId: 'asha', from: 1, to: 2, overtime }, defaultSettings))
      .toThrow('asha isn\'t working on 2026-11-03, so can\'t work Overtime then');
    expect(() => proposeReflow(before, { type: 'holiday', office: 'North', day: 1, overtime }, defaultSettings))
      .toThrow('asha isn\'t working on 2026-11-03, so can\'t work Overtime then');
  });
});

describe('overtimeTotals', () => {
  it('totals approved Overtime per Designer over the window, leaving out those with none', () => {
    const s = schedule([designer('asha'), designer('ben')], [], { overtime: { asha: { 0: 2, 3: 1.5 }, ben: {} } });

    expect(overtimeTotals(s)).toEqual({ asha: 3.5 });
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
    // The QC blocks (1.5h and 2.5h) count against their Reviewer: 4 of 35h.
    expect(u.designers).toEqual({ asha: 0.2, ben: 0.5, dev: 0, reviewer: 4 / 35 });
    expect(u.divisions.Global).toBeCloseTo(1 / 3);
    expect(u.divisions['M&A']).toBe(4 / 35);
    expect(u.divisions['Brand & Comms']).toBe(0);
  });

  it('is zero, not a division by zero, for a Designer with no capacity in the window', () => {
    const s = schedule([designer('asha')], [], { leave: { asha: [0, 1, 2, 3, 4] } });

    expect(utilization(s)).toEqual({ designers: { asha: 0 }, divisions: { Global: 0 } });
  });
});

describe('outcomesOf', () => {
  it('reads At-risk Jobs off an existing plan without re-planning it', () => {
    const s = schedule([designer('asha')], [job('J1', 'asha', 6, 1), job('J2', 'asha', 4, 4), job('J3', 'asha', 4, 4)], {
      allocations: [
        { jobId: 'J1', designerId: 'asha', day: 2, hours: 6, kind: 'production' },
        { jobId: 'J1', designerId: 'reviewer', day: 2, hours: 1, kind: 'qc' },
        { jobId: 'J2', designerId: 'asha', day: 3, hours: 2, kind: 'production' },
        { jobId: 'J3', designerId: 'asha', day: 0, hours: 4, kind: 'production' },
        { jobId: 'J3', designerId: 'reviewer', day: 1, hours: 0.5, kind: 'qc' },
      ],
    });

    expect(outcomesOf(s, defaultSettings)).toEqual([
      { jobId: 'J1', designerId: 'asha', finish: 2, qcFinish: 2, atRisk: true, reasons: [{ kind: 'production-late' }, { kind: 'qc-late' }], held: false, pieces: 1 },
      { jobId: 'J2', designerId: 'asha', finish: 3, qcFinish: null, atRisk: true, reasons: [{ kind: 'production-unplanned', hours: 2 }], held: false, pieces: 1 },
      { jobId: 'J3', designerId: 'asha', finish: 0, qcFinish: 1, atRisk: true, reasons: [{ kind: 'qc-unplanned', hours: 0.5 }], held: false, pieces: 1 },
    ]);
  });
});

describe('QC block timing and size', () => {
  const atPeerReview: PlanningSettings = { ...defaultSettings, qcWhen: 'at-peer-review' };
  const leadEntered: PlanningSettings = { ...defaultSettings, qcSize: 'lead-entered' };

  it('sizes a QC block at 15% of Estimated hours, Rework included, or as the Lead entered it for the Job', () => {
    const entered = job('J', 'asha', 10, 4, { qcHours: 3 });

    expect(qcBlockHours(entered, defaultSettings)).toBe(1.5);
    expect(qcBlockHours(entered, leadEntered)).toBe(3);
    // 15% of 10h estimated plus 4h of Rework is 2.1h, rounded up to 2.5h.
    expect(qcBlockHours(job('J', 'asha', 10, 4, { reworkHours: 4 }), defaultSettings)).toBe(2.5);
  });

  it('falls back to 15% for a Job whose QC block size the Lead hasn\'t entered', () => {
    expect(qcBlockHours(job('J', 'asha', 10, 4), leadEntered)).toBe(1.5);
  });

  it('plans no QC block before a Job reaches peer review QC, when QC blocks are planned only then', () => {
    const inQc = job('J', 'asha', 10, 4, { status: 'peer-qc', remainingHours: 0 });

    expect(qcBlockHours(job('J', 'asha', 10, 4), atPeerReview)).toBe(0);
    expect(qcBlockHours(inQc, atPeerReview)).toBe(1.5);
  });

  it('plans QC blocks up front with their Job, or only for Jobs already in peer review QC', () => {
    // J2's production is done: it is in peer review QC, due Wednesday. J1 is still in production.
    const s = schedule([designer('asha')], [
      job('J1', 'asha', 7, 4),
      job('J2', 'asha', 10, 2, { status: 'peer-qc', remainingHours: 0 }),
    ]);

    const upFront = proposeReflow(s, { type: 'replan' }, defaultSettings);
    const later = proposeReflow(s, { type: 'replan' }, atPeerReview);

    expect(plan(upFront)).toEqual(['reviewer d0 J2 QC 1.5h', 'asha d0 J1 7h', 'reviewer d0 J1 QC 1.5h']);
    expect(plan(later)).toEqual(['reviewer d0 J2 QC 1.5h', 'asha d0 J1 7h']);
    expect(later.outcomes).toEqual([
      { jobId: 'J1', designerId: 'asha', finish: 0, qcFinish: null, atRisk: false, reasons: [], held: false, pieces: 1 },
      { jobId: 'J2', designerId: 'asha', finish: null, qcFinish: 0, atRisk: false, reasons: [], held: false, pieces: 0 },
    ]);
  });
});

describe('peer review QC', () => {
  // Asha's J1, due Friday, takes Monday and Tuesday, and Ben reviews it. Ben's own B1 fills his Monday.
  const team = (settings: PlanningSettings = defaultSettings, more: Partial<Job> = {}) => proposeReflow(schedule(
    [designer('asha'), designer('ben'), designer('chitra')],
    [job('J1', 'asha', 10, 4, { reviewerId: 'ben', ...more }), job('B1', 'ben', 7, 4)],
  ), { type: 'replan' }, settings).schedule;
  const peerReview = (s: Schedule, settings: PlanningSettings = defaultSettings, more: Partial<Change> = {}) =>
    proposeReflow(s, { type: 'peer-review', jobId: 'J1', ...more } as Change, settings);
  const atPeerReview: PlanningSettings = { ...defaultSettings, qcWhen: 'at-peer-review' };

  it('confirms the QC block planned up front: the Job\'s production is done, and nothing else moves', () => {
    const before = team();
    expect(plan({ schedule: before } as Proposal)).toEqual([
      'ben d0 B1 7h', 'reviewer d0 B1 QC 1.5h', 'asha d0 J1 7h', 'asha d1 J1 3h', 'ben d1 J1 QC 1.5h',
    ]);

    const p = peerReview(before);

    expect(p.kind).toBe('fits');
    expect(plan(p)).toEqual(['ben d0 B1 7h', 'reviewer d0 B1 QC 1.5h', 'ben d1 J1 QC 1.5h']);
    expect(p.schedule.jobs.find((j) => j.id === 'J1')).toMatchObject({ status: 'peer-qc', remainingHours: 0 });
    expect(p.changes).toEqual([{
      jobId: 'J1',
      before: [
        { jobId: 'J1', designerId: 'asha', day: 0, hours: 7, kind: 'production' },
        { jobId: 'J1', designerId: 'asha', day: 1, hours: 3, kind: 'production' },
        { jobId: 'J1', designerId: 'ben', day: 1, hours: 1.5, kind: 'qc' },
      ],
      after: [{ jobId: 'J1', designerId: 'ben', day: 1, hours: 1.5, kind: 'qc' }],
    }]);
    expect(p.outcomes.find((o) => o.jobId === 'J1')).toMatchObject({ finish: null, qcFinish: 1, atRisk: false });
    expect(p.notes).toEqual(['"J1" is in peer review QC. Its QC block stays where it was planned on ben, and nothing else moves.']);
  });

  it('places the QC block into the Reviewer\'s free time when QC blocks are planned only at peer review', () => {
    const before = team(atPeerReview);
    expect(plan({ schedule: before } as Proposal)).toEqual(['ben d0 B1 7h', 'asha d0 J1 7h', 'asha d1 J1 3h']);

    const p = peerReview(before, atPeerReview);

    expect(p.kind).toBe('fits');
    expect(plan(p)).toEqual(['ben d0 B1 7h', 'ben d1 J1 QC 1.5h']);
    expect(p.notes).toEqual(['"J1" is in peer review QC. Its QC block goes into ben\'s free time, and nothing else moves.']);
  });

  it('sizes the QC block as the Lead entered it, when that is the setting', () => {
    const settings: PlanningSettings = { ...atPeerReview, qcSize: 'lead-entered' };

    const p = peerReview(team(settings, { qcHours: 4 }), settings);

    expect(plan(p)).toEqual(['ben d0 B1 7h', 'ben d1 J1 QC 4h']);
  });

  it('needs a reflow when the QC block doesn\'t fit in the Reviewer\'s free time: the Reviewer\'s day changes at short notice', () => {
    // J1 is due Tuesday, and Ben is full until Wednesday with B1, which he can move, being due Friday.
    const before = proposeReflow(schedule(
      [designer('asha'), designer('ben'), designer('chitra')],
      [job('J1', 'asha', 10, 1, { reviewerId: 'ben' }), job('B1', 'ben', 14, 4)],
    ), { type: 'replan' }, atPeerReview).schedule;

    const p = peerReview(before, atPeerReview);

    expect(p.kind).toBe('reflow');
    expect(plan(p).filter((line) => line.startsWith('ben'))).toEqual([
      'ben d0 J1 QC 1.5h', 'ben d0 B1 5.5h', 'ben d1 B1 7h', 'ben d2 B1 1.5h',
    ]);
    expect(p.outcomes.filter((o) => o.atRisk)).toEqual([]);
    expect(p.pulledIn).toEqual([{ designerId: 'ben', forJobs: ['J1'] }]);
    expect(p.reviewerSuggestions).toEqual([{ jobId: 'J1', from: 'ben', to: 'chitra', qcFinish: 0 }]);
    expect(p.notes[0]).toBe('"J1" is in peer review QC, and its QC block doesn\'t fit into ben\'s free time before its deadline, '
      + 'so this reflow re-plans asha\'s days. Everyone else\'s own work stays where it is.');
  });

  it('is refused for a Job the schedule doesn\'t have, or one that isn\'t in production', () => {
    const s = schedule([designer('asha'), designer('ben')], [
      job('J1', 'asha', 7, 4, { status: 'peer-qc', remainingHours: 0 }),
      job('J2', 'asha', 7, 4, { status: 'lead-review', remainingHours: 0 }),
    ]);

    expect(() => proposeReflow(s, { type: 'peer-review', jobId: 'nope' }, defaultSettings)).toThrow('Unknown Job "nope"');
    expect(() => proposeReflow(s, { type: 'peer-review', jobId: 'J1' }, defaultSettings)).toThrow('"J1" is already in peer review QC');
    expect(() => proposeReflow(s, { type: 'peer-review', jobId: 'J2' }, defaultSettings)).toThrow('"J2" is already in lead review');
  });
});

describe('Rework', () => {
  // Asha's W1, in progress, fills Monday and Tuesday. Her J1 is in peer review QC, due Tuesday, and Ben reviews it on
  // Monday. Ben's own B1, in progress, fills the rest of his Monday and part of Tuesday.
  const team = () => replan(schedule([designer('asha'), designer('ben')], [
    job('W1', 'asha', 20, 4, { remainingHours: 14, status: 'wip' }),
    job('J1', 'asha', 10, 1, { remainingHours: 0, status: 'peer-qc', reviewerId: 'ben' }),
    job('B1', 'ben', 14, 4, { remainingHours: 7, status: 'wip' }),
  ])).schedule;
  const rework = (s: Schedule, rule: PlanningSettings['rework'], hours = 2, jobId = 'J1') =>
    proposeReflow(s, { type: 'rework', jobId, hours }, { ...defaultSettings, rework: rule });

  it('starts from a plan with J1\'s QC block on Ben and both Jobs in progress planned', () => {
    expect(plan({ schedule: team() } as Proposal)).toEqual([
      'ben d0 J1 QC 1.5h',
      'ben d0 B1 5.5h', 'ben d1 B1 1.5h', 'reviewer d1 B1 QC 2.5h',
      'asha d0 W1 7h', 'asha d1 W1 7h', 'reviewer d1 W1 QC 3h',
    ]);
  });

  it('goes back to work in progress on the same Designer, with a new QC block that counts the Rework', () => {
    const p = rework(team(), 'queue');

    expect(p.schedule.jobs.find((j) => j.id === 'J1')).toMatchObject({
      designerId: 'asha', reviewerId: 'ben', status: 'wip', remainingHours: 2, estimatedHours: 10, reworkHours: 2,
    });
    // The failed review's QC block goes. The new one is 15% of 10h plus 2h of Rework: 1.8h, rounded up to 2h.
    expect(plan(p).filter((line) => line.includes('J1'))).toEqual(['asha d2 J1 2h', 'ben d2 J1 QC 2h']);
  });

  it('queued by deadline, waits behind the Designer\'s Job in progress, and is At-risk', () => {
    const p = rework(team(), 'queue');

    expect(p.kind).toBe('reflow');
    expect(plan(p).filter((line) => !line.includes('J1'))).toEqual(plan({ schedule: team() } as Proposal).filter((line) => !line.includes('J1')));
    expect(p.outcomes.filter((o) => o.atRisk).map((o) => [o.jobId, o.reasons])).toEqual([['J1', [{ kind: 'production-late' }, { kind: 'qc-late' }]]]);
  });

  it('at the front, goes ahead of the Designer\'s Job in progress, and its QC block ahead of the Reviewer\'s', () => {
    const p = rework(team(), 'front');

    expect(p.kind).toBe('reflow');
    expect(plan(p).filter((line) => line.startsWith('asha') || line.startsWith('ben'))).toEqual([
      'asha d0 J1 2h', 'ben d0 J1 QC 2h',
      'ben d0 B1 5h', 'ben d1 B1 2h',
      'asha d0 W1 5h', 'asha d1 W1 7h', 'asha d2 W1 2h',
    ]);
    expect(p.outcomes.filter((o) => o.atRisk)).toEqual([]);
    expect(p.schedule.jobs.find((j) => j.id === 'J1')!.reworkFirst).toBe(true);
    expect(p.notes[0]).toBe('Rework on "J1" jumps to the front of the queue, so this reflow re-plans asha and ben\'s days. '
      + 'Everyone else\'s own work stays where it is.');
  });

  it('not planned, always fits, and nothing moves: the hours only show up in Time entries', () => {
    const before = team();

    const p = rework(before, 'unplanned');

    expect(p.kind).toBe('fits');
    expect(p.schedule).toEqual(before);
    expect(p.changes).toEqual([]);
    expect(p.notes).toEqual(['Rework on "J1" is not planned: its 2h will only show up in Time entries, eating into slack.']);
  });

  it('fits into free time after a failed lead review, when the Designer has room before the deadline', () => {
    const s = replan(schedule([designer('asha'), designer('ben')], [
      job('J1', 'asha', 7, 1),
      job('L1', 'asha', 10, 4, { remainingHours: 0, status: 'lead-review', reviewerId: 'ben' }),
    ])).schedule;

    const p = rework(s, 'queue', 3, 'L1');

    expect(p.kind).toBe('fits');
    expect(plan(p).filter((line) => line.includes('L1'))).toEqual(['asha d1 L1 3h', 'ben d1 L1 QC 2h']);
    expect(p.changes.map((c) => [c.jobId, c.before, c.after.length])).toEqual([['L1', [], 2]]);
    expect(p.notes).toEqual(['Rework on "L1": 3h goes back to asha, with a new QC block on ben. '
      + 'It fits into free time without moving anything already planned.']);
  });

  it('is no longer at the front once the Job reaches peer review QC again', () => {
    const reworked = rework(team(), 'front').schedule;

    const p = proposeReflow(reworked, { type: 'peer-review', jobId: 'J1' }, defaultSettings);

    expect(p.schedule.jobs.find((j) => j.id === 'J1')!.reworkFirst).toBeUndefined();
  });

  it('is refused for a Job the schedule doesn\'t have, hours that aren\'t positive, or a Job still in production', () => {
    expect(() => rework(team(), 'queue', 2, 'nope')).toThrow('Unknown Job "nope"');
    expect(() => rework(team(), 'queue', 0)).toThrow('Rework needs a positive number of hours');
    expect(() => rework(team(), 'queue', 2, 'W1')).toThrow('"W1" is still in production: only a Job that failed peer review QC or lead review gets Rework');
  });
});
