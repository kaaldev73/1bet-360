import { describe, expect, it } from 'vitest';
import { sampleTeam } from '../fixtures/sample-team';
import { defaultSettings, proposeReflow, qcBlockHours } from './index';
import type { Change, Job, PlanningSettings, Proposal, Schedule } from './index';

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

// Three groups of settings the invariants run under.
const settingsCases: [string, PlanningSettings][] = [
  ['default settings', defaultSettings],
  ['keep-order, pre-emption, whole hours, contiguous', { ...defaultSettings, priority: 'keep-order', preemptInProgress: true, step: 1, contiguous: true }],
  ['deadline, any amount, contiguous', { ...defaultSettings, step: 0, contiguous: true }],
  ['any Division', { ...defaultSettings, scope: 'any-division' }],
];

// A reassignment goes to someone with the Job's Skill who isn't its Reviewer, within scope, and never moves a Job in
// progress unless it's Critical, nor a Held Job.
const expectWorkableMoves = (current: Schedule, p: Proposal, settings: PlanningSettings, label: string) => {
  const designer = (id: string) => current.designers.find((d) => d.id === id)!;
  for (const c of p.changes.filter((x) => x.reassigned)) {
    const job = p.schedule.jobs.find((j) => j.id === c.jobId)!;
    const { from, to } = c.reassigned!;
    expect(settings.scope, `${label} ${job.id}`).not.toBe('designer');
    expect([designer(to).skills.includes(job.skill), to === job.reviewerId], `${label} ${job.id}`).toEqual([true, false]);
    if (settings.scope === 'division') expect(designer(to).division, `${label} ${job.id}`).toBe(designer(from).division);
    if (!job.critical) expect(current.jobs.find((j) => j.id === job.id)?.status ?? 'accepted', `${label} ${job.id}`).toBe('accepted');
    expect(job.heldUntil, `${label} ${job.id}`).toBeUndefined();
  }
};

// A suggested Reviewer has the Job's Skill, isn't its Designer or current Reviewer, and finishes the QC block on time.
const expectWorkableSuggestions = (p: Proposal, label: string) => {
  if (p.kind === 'fits') expect(p.reviewerSuggestions, label).toEqual([]);
  for (const x of p.reviewerSuggestions.filter((y) => y.to !== null)) {
    const job = p.schedule.jobs.find((j) => j.id === x.jobId)!;
    const to = p.schedule.designers.find((d) => d.id === x.to)!;
    expect([to.skills.includes(job.skill), to.id === job.designerId, to.id === x.from], `${label} ${job.id}`).toEqual([true, false, false]);
    expect(x.qcFinish!, `${label} ${job.id}`).toBeLessThanOrEqual(job.deadline);
  }
};

const urgentJob = (id: string, title: string, designerId: string, reviewerId: string, skill: string, hours: number, deadline: number): Job => ({
  id, title, designerId, reviewerId, skill, estimatedHours: hours, remainingHours: hours, deadline, status: 'accepted',
});

const addUrgent = (s: Schedule, job: Job, settings: PlanningSettings = defaultSettings): Proposal =>
  proposeReflow(s, { type: 'urgent-job', job }, settings);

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

  it.each(settingsCases)('keeps the existing plan when it fits, and freezes everyone but its Designer when it doesn\'t (%s)', (_, settings) => {
    const current = replan(sampleTeam(), settings).schedule;
    const urgents = [
      urgentJob('U1', 'Small fix', 'gopal', 'farah', 'print', 3, 2),
      urgentJob('U2', 'Long deck', 'farah', 'hana', 'presentation', 30, 14),
      urgentJob('U3', 'Rush poster', 'ben', 'dev', 'illustration', 4, 1),
      urgentJob('U4', 'Huge report', 'chitra', 'asha', 'print', 80, 14),
      urgentJob('U5', 'CEO keynote deck', 'asha', 'chitra', 'presentation', 8, 5),
    ];
    const designerOf = new Map(current.jobs.map((j) => [j.id, j.designerId]));

    for (const u of urgents) {
      const p = addUrgent(current, u, settings);
      expect(p.settings, u.id).toEqual(settings);
      expectWorkableMoves(current, p, settings, u.id);
      expectWorkableSuggestions(p, u.id);
      if (settings.contiguous) expectContiguous(p.schedule, u.id);
      if (!settings.preemptInProgress) {
        // Jobs in progress don't move.
        const inProgress = (s: Schedule) => s.allocations.filter((a) => current.jobs.some((j) => j.id === a.jobId && j.status === 'wip'));
        expect(inProgress(p.schedule), u.id).toEqual(inProgress(current));
      }
      if (p.kind === 'fits') {
        expect(p.schedule.allocations.filter((a) => a.jobId !== u.id), u.id).toEqual(current.allocations);
        expect(p.changes.map((c) => c.jobId), u.id).toEqual([u.id]);
      } else {
        // Designers who weren't touched or pulled in keep every piece, except QC blocks they do for the touched
        // Designers' Jobs.
        const inPlay = new Set([u.designerId, ...p.pulledIn.map((x) => x.designerId)]);
        const frozen = (s: Schedule) => s.allocations.filter((a) =>
          !inPlay.has(a.designerId) && a.jobId !== u.id && !inPlay.has(designerOf.get(a.jobId)!));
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
    expect(urgents.map((u) => addUrgent(current, u, settings).kind)).toEqual(['fits', 'fits', 'reflow', 'reflow', 'reflow']);
  });
});

// The prototype's walkthroughs "surge" (Q5) and "ripple", re-run with touched-only ripple.
describe('reassignment on the sample team', () => {
  const current = () => replan(sampleTeam()).schedule;
  // A 16h board pack for Asha, reviewed by Chitra, due Fri 6 Nov. Global is full; Business Optimization has spare time.
  const boardPack = urgentJob('U3', 'Board pack', 'asha', 'chitra', 'print', 16, 4);
  const surge = (scope: PlanningSettings['scope']) => addUrgent(current(), boardPack, { ...defaultSettings, scope });
  const moves = (p: Proposal) => p.changes.filter((c) => c.reassigned).map((c) => [c.jobId, c.reassigned]);

  it('surge, reshuffle only: the board pack stays with Asha and is At-risk, finishing Monday', () => {
    const p = surge('designer');

    expect(moves(p)).toEqual([]);
    expect(p.pulledIn).toEqual([]);
    expect(planOf(p, 'asha').filter((line) => line.includes('U3'))).toEqual(['d2 U3 0.5h', 'd3 U3 7h', 'd4 U3 7h', 'd5 U3 1.5h']);
    expect(atRiskOf(p)).toEqual([['U3', ['production-late', 'qc-late']]]);
    expect(p.changes.map((c) => c.jobId)).toEqual(['J3', 'J6', 'J9', 'J17', 'J19', 'U3']);
  });

  it('surge, same Division: Ben is the only one who could take it, and he is full until Tuesday, so it stays with Asha', () => {
    // Chitra has the Skill but is its Reviewer. In Ben's free time the board pack would finish Thu 12 Nov, later than
    // Asha's Monday, so the move isn't proposed.
    const p = surge('division');

    expect(moves(p)).toEqual([]);
    expect(p.schedule).toEqual(surge('designer').schedule);
    expect(atRiskOf(p)).toEqual([['U3', ['production-late', 'qc-late']]]);
  });

  it('surge, any Division: the board pack goes to Farah\'s free time, and Chitra is pulled in to review it on time', () => {
    const p = surge('any-division');

    // The prototype's numbers for "surge" re-run with touched-only ripple: Farah's 4h, 5.5h and 6.5h of free time on
    // Tue to Thu, and Chitra's review on Thu 5 Nov once her days are re-planned.
    expect(moves(p)).toEqual([['U3', { from: 'asha', to: 'farah' }]]);
    // Farah's own work doesn't move.
    expect(planOf(p, 'farah').filter((line) => !line.includes('U3'))).toEqual(planOf({ schedule: current() } as Proposal, 'farah'));
    expect(planOf(p, 'farah').filter((line) => line.includes('U3'))).toEqual(['d1 U3 4h', 'd2 U3 5.5h', 'd3 U3 6.5h']);
    expect(p.pulledIn).toEqual([{ designerId: 'chitra', forJobs: ['U3'] }]);
    expect(planOf(p, 'chitra').filter((line) => line.includes('U3'))).toEqual(['d3 U3 QC 2.5h']);
    expect(atRiskOf(p)).toEqual([]);
    expect(p.notes).toEqual([
      '"Board pack" doesn\'t fit into free time before its deadline, so this reflow re-plans Asha\'s days. '
        + 'Everyone else\'s own work stays where it is.',
      '"Board pack" moves from Asha to Farah, into Farah\'s free time.',
      'Chitra\'s own work moves too, to keep "Board pack" on time.',
      'Gopal could review "Board pack" instead of Chitra, which would leave Chitra\'s own work where it is.',
    ]);
  });

  it('ripple: the board pack moves 5 Jobs with touched-only ripple: its own, and Asha\'s and Chitra\'s around Chitra\'s review', () => {
    const p = surge('any-division');

    expect(p.changes.map((c) => c.jobId)).toEqual(['J3', 'J9', 'J17', 'J19', 'U3']);
    // The prototype's days for the two re-planned Designers.
    expect(planOf(p, 'asha')).toEqual([
      'd0 J1 6h', 'd0 J2 1h',
      'd1 J7 QC 1.5h', 'd1 J2 5.5h',
      'd2 J5 QC 1h', 'd2 J2 5.5h', 'd2 J3 0.5h',
      'd3 J3 7h',
      'd4 J6 QC 1.5h', 'd4 J9 QC 2h', 'd4 J3 3.5h',
      'd5 J3 5h', 'd5 J17 2h',
      'd6 J17 7h',
      'd7 J19 QC 1.5h', 'd7 J17 5h',
    ]);
    expect(planOf(p, 'chitra')).toEqual([
      'd0 J1 QC 2h', 'd0 J7 4h',
      'd1 J7 1h', 'd1 J8 4h', 'd1 J9 1h',
      'd2 J9 6h',
      'd3 U3 QC 2.5h', 'd3 J9 3.5h',
      'd4 J9 1.5h', 'd4 J19 4.5h',
      'd5 J3 QC 2.5h', 'd5 J19 3.5h',
      'd7 J19 2h', 'd7 J17 QC 2.5h',
    ]);
    // Everyone else keeps every piece.
    const others = (s: Schedule) => s.allocations
      .filter((a) => !['asha', 'chitra', 'farah'].includes(a.designerId))
      .map((a) => `${a.designerId} d${a.day} ${a.jobId} ${a.kind} ${a.hours}h`)
      .sort();
    expect(others(p.schedule)).toEqual(others(current()));
  });
});

// The prototype's walkthroughs "ripple" (its last step) and "reviewer", re-run with touched-only ripple.
describe('changing the Reviewer on the sample team', () => {
  const current = () => replan(sampleTeam()).schedule;
  const boardPack = urgentJob('U3', 'Board pack', 'asha', 'chitra', 'print', 16, 4);
  const anyDivision: PlanningSettings = { ...defaultSettings, scope: 'any-division' };

  it('ripple: Chitra was pulled in only for the board pack\'s QC block, so the proposal suggests Gopal instead', () => {
    const p = addUrgent(current(), boardPack, anyDivision);

    // Gopal is in Farah's Division, and Farah now has the board pack.
    expect(p.reviewerSuggestions).toEqual([{ jobId: 'U3', from: 'chitra', to: 'gopal', qcFinish: 3 }]);
    expect(p.notes).toContain('Gopal could review "Board pack" instead of Chitra, which would leave Chitra\'s own work where it is.');
  });

  it('ripple: once the Lead accepts Gopal, the board pack moves 1 Job and nobody else\'s own work changes', () => {
    const before = current();
    const p = proposeReflow(before, { type: 'urgent-job', job: boardPack, reviewers: { U3: 'gopal' } }, anyDivision);

    expect(p.changes.map((c) => c.jobId)).toEqual(['U3']);
    expect(p.changes[0].reassigned).toEqual({ from: 'asha', to: 'farah' });
    expect(p.pulledIn).toEqual([]);
    expect(planOf(p, 'gopal').filter((line) => line.includes('U3'))).toEqual(['d3 U3 QC 2.5h']);
    expect(atRiskOf(p)).toEqual([]);
    expect(p.reviewerSuggestions).toEqual([]);
    const others = (s: Schedule) => s.allocations
      .filter((a) => a.jobId !== 'U3')
      .map((a) => `${a.designerId} d${a.day} ${a.jobId} ${a.kind} ${a.hours}h`)
      .sort();
    expect(others(p.schedule)).toEqual(others(before));
  });

  // Asha's emergency leave, Mon to Wed. The walkthrough runs with any Division allowed.
  const asha = (more: Partial<Extract<Change, { type: 'leave' }>> = {}) =>
    proposeReflow(current(), { type: 'leave', designerId: 'asha', from: 0, to: 2, ...more }, anyDivision);

  it('reviewer: with Asha away, the Town hall deck waits for her review, and the proposal suggests Farah', () => {
    const p = asha();

    expect(atRiskOf(p)).toContainEqual(['J7', ['qc-late']]);
    // No one else in Global has the presentation Skill, so the suggestion comes from another Division.
    expect(p.reviewerSuggestions.find((x) => x.jobId === 'J7')).toEqual({ jobId: 'J7', from: 'asha', to: 'farah', qcFinish: 1 });
  });

  it('reviewer: accepting Farah rebuilds the proposal with her as the Town hall deck\'s Reviewer, and it is on time', () => {
    const p = asha({ reviewers: { J7: 'farah' } });

    expect(p.changes.find((c) => c.jobId === 'J7')!.reviewer).toEqual({ from: 'asha', to: 'farah' });
    expect(planOf(p, 'farah').filter((line) => line.includes('J7'))).toEqual(['d1 J7 QC 1.5h']);
    expect(p.reviewerSuggestions.map((x) => x.jobId)).toEqual(['J5']);
    // The prototype, re-planning everyone, left only the Held brochure At-risk. With touched-only ripple, the investor
    // deck stays with Asha too: no one's free time would get it done sooner.
    expect(atRiskOf(p)).toEqual([['J1', ['production-late', 'qc-late']], ['J2', ['production-late', 'qc-late']]]);
  });

  it('reviewer: on the plan around Asha\'s leave, giving Farah the review on its own moves only its QC block', () => {
    const planned = asha().schedule;

    const p = proposeReflow(planned, { type: 'change-reviewer', jobId: 'J7', reviewerId: 'farah' }, anyDivision);

    expect(p.kind).toBe('fits');
    expect(p.changes.map((c) => [c.jobId, c.reviewer])).toEqual([['J7', { from: 'asha', to: 'farah' }]]);
    expect(planOf(p, 'farah').filter((line) => line.includes('J7'))).toEqual(['d1 J7 QC 1.5h']);
    expect(atRiskOf(p).map(([id]) => id)).not.toContain('J7');
  });
});

// The prototype's walkthrough "leave", re-run with touched-only ripple: Asha is on emergency leave Mon to Wed.
describe('emergency leave on the sample team', () => {
  const current = () => replan(sampleTeam()).schedule;
  const asha = (settings: PlanningSettings = defaultSettings, more: Partial<Extract<Change, { type: 'leave' }>> = {}) =>
    proposeReflow(current(), { type: 'leave', designerId: 'asha', from: 0, to: 2, ...more }, settings);
  const anyDivision: PlanningSettings = { ...defaultSettings, scope: 'any-division' };
  const moves = (p: Proposal) => p.changes.filter((c) => c.reassigned).map((c) => [c.jobId, c.reassigned]);

  it('affects the investor deck, the brochure and the annual report: the deck due Tuesday is Critical, the others Held', () => {
    const p = asha();

    // The Sustainability report is Asha's too, but planned after her return and due later.
    expect(p.leaveDecisions).toEqual([
      { jobId: 'J1', suggested: 'critical', decision: 'critical', onTime: false },
      { jobId: 'J2', suggested: 'held', decision: 'held', onTime: false },
      { jobId: 'J3', suggested: 'held', decision: 'held', onTime: true },
    ]);
    expect(p.changes.filter((c) => c.leave).map((c) => [c.jobId, c.leave])).toEqual([['J1', 'critical'], ['J2', 'held'], ['J3', 'held']]);
  });

  it('within Global, no one can take the Q4 investor deck, and the proposal says changing its Reviewer would free Chitra', () => {
    const p = asha();

    // Ben lacks the presentation Skill, and Chitra is its Reviewer.
    expect(moves(p)).toEqual([]);
    expect(p.notes).toContain('Critical Job "Q4 investor deck" stays with Asha: no one else within the reassignment scope can '
      + 'take it and finish it sooner. Chitra has the "presentation" Skill but is its Reviewer: giving "Q4 investor deck" '
      + 'another Reviewer would free Chitra to take it.');
  });

  it('holds the brochure and the annual report until Thursday, and says the annual report would still make its deadline', () => {
    const p = asha();

    for (const id of ['J2', 'J3']) {
      expect(p.schedule.allocations.filter((a) => a.jobId === id && a.kind === 'production' && a.day < 3), id).toEqual([]);
      expect(p.schedule.jobs.find((j) => j.id === id), id).toMatchObject({ heldUntil: 3, renegotiate: true });
    }
    expect(p.notes.slice(1, 3)).toEqual([
      '"Brand refresh brochure" is Held until 2026-11-05. Its deadline is flagged for renegotiation with the Stakeholder.',
      '"Annual report spreads" is Held until 2026-11-05 and would still make its deadline. '
        + 'It is flagged for deadline renegotiation with the Stakeholder all the same.',
    ]);
  });

  it('shows the Town hall deck and the social posts as needing another Reviewer while Asha is away', () => {
    const p = asha();

    expect(p.notes).toContain('Asha was due to do the QC blocks for "Town hall deck" and "Social post set (x6)" while away. '
      + 'They need another Reviewer, or wait for Asha\'s return.');
    expect(p.reviewerSuggestions).toEqual([
      { jobId: 'J5', from: 'asha', to: 'gopal', qcFinish: 2 },
      { jobId: 'J7', from: 'asha', to: 'farah', qcFinish: 1 },
    ]);
  });

  it('re-plans only Asha: everyone else keeps their own work, and only the QC blocks for Asha\'s Jobs move', () => {
    const before = current();
    const p = asha();

    expect(p.pulledIn).toEqual([]);
    const own = (s: Schedule) => s.allocations
      .filter((a) => a.designerId !== 'asha' && s.jobs.find((j) => j.id === a.jobId)!.designerId !== 'asha')
      .map((a) => `${a.designerId} d${a.day} ${a.jobId} ${a.kind} ${a.hours}h`)
      .sort();
    expect(own(p.schedule)).toEqual(own(before));
    expect(p.schedule.allocations.filter((a) => a.designerId === 'asha' && a.day <= 2)).toEqual([]);
  });

  it('any Division: the investor deck goes to Elena, which brings Asha\'s reviews forward', () => {
    const p = asha(anyDivision);

    expect(moves(p)).toEqual([['J1', { from: 'asha', to: 'elena' }]]);
    expect(atRiskOf(p)).toEqual([
      ['J1', ['production-late', 'qc-late']], ['J2', ['production-late', 'qc-late']], ['J7', ['qc-late']],
    ]);
  });

  it('any Division, with the brochure marked Critical too: it goes to Farah and is on time, with Ben pulled in to review it', () => {
    const p = asha(anyDivision, { decisions: { J2: 'critical' } });

    expect(p.leaveDecisions.find((d) => d.jobId === 'J2')).toEqual({ jobId: 'J2', suggested: 'held', decision: 'critical', onTime: true });
    expect(moves(p)).toEqual([['J1', { from: 'asha', to: 'elena' }], ['J2', { from: 'asha', to: 'farah' }]]);
    expect(p.pulledIn).toEqual([{ designerId: 'ben', forJobs: ['J2'] }]);
    expect(p.reviewerSuggestions.find((x) => x.jobId === 'J2')).toEqual({ jobId: 'J2', from: 'ben', to: 'gopal', qcFinish: 3 });
  });
});

// The prototype's walkthroughs Q1 to Q3: each planning setting gives a different proposal on the same input.
describe('planning settings on the sample team', () => {
  const current = () => replan(sampleTeam()).schedule;
  const keynote = urgentJob('U1', 'CEO keynote deck', 'asha', 'chitra', 'presentation', 8, 5);
  const atRisk = (p: Proposal) => p.outcomes.filter((o) => o.atRisk).map((o) => [o.jobId, o.reasons.map((r) => r.kind)]);

  it('Q1: earliest deadline first puts the keynote deck behind Asha\'s nearer deadlines; keeping the order puts it at the front', () => {
    const byDeadline = addUrgent(current(), keynote);
    const keepOrder = addUrgent(current(), keynote, { ...defaultSettings, priority: 'keep-order' });

    expect(planOf(byDeadline, 'asha').slice(0, 7)).toEqual([
      'd0 J1 6h', 'd0 J2 1h', 'd1 J7 QC 1.5h', 'd1 J2 5.5h', 'd2 J5 QC 1h', 'd2 J2 5.5h', 'd2 U1 0.5h',
    ]);
    expect(atRisk(byDeadline)).toEqual([]);
    // The deck goes in straight after the work Asha has in progress: her investor deck and her review of the Town
    // hall deck. The Brand refresh brochure waits, and so does her review of Ben's social posts, which turns them late.
    expect(planOf(keepOrder, 'asha').slice(0, 9)).toEqual([
      'd0 J1 6h', 'd0 U1 1h', 'd1 J7 QC 1.5h', 'd1 U1 5.5h', 'd2 U1 1.5h', 'd2 J2 5.5h',
      'd3 J2 6.5h', 'd3 J5 QC 0.5h', 'd4 J5 QC 0.5h',
    ]);
    // Ben's frozen days have no room left to review the brochure by Friday, so he is pulled in to keep it on time.
    expect(keepOrder.pulledIn).toEqual([{ designerId: 'ben', forJobs: ['J2'] }]);
    expect(atRisk(keepOrder)).toEqual([['J5', ['qc-late']]]);
    expect(keepOrder.notes).toContain('Ben\'s own work moves too, to keep "Brand refresh brochure" on time.');
    expect(keepOrder.notes).toContain('"Social post set (x6)" was on time, and is At-risk after the reflow.');
  });

  it('Q1: with pre-emption, the investor deck in progress slips, and Asha\'s late review makes Chitra\'s Town hall deck At-risk', () => {
    const kept = addUrgent(current(), keynote, { ...defaultSettings, priority: 'keep-order' });
    const preempted = addUrgent(current(), keynote, { ...defaultSettings, priority: 'keep-order', preemptInProgress: true });

    for (const jobId of ['J1', 'J7']) {
      expect(kept.changes.map((c) => c.jobId), jobId).not.toContain(jobId);
      expect(preempted.changes.map((c) => c.jobId), jobId).toContain(jobId);
    }
    expect(planOf(preempted, 'asha').slice(0, 4)).toEqual(['d0 U1 7h', 'd1 U1 1h', 'd1 J1 6h', 'd2 J7 QC 1.5h']);
    // Ben and Chitra are pulled in so their reviews of the brochure and the investor deck still make Tuesday and Friday.
    // Nothing saves the Town hall deck: its review is Asha's, and she is busy with the keynote deck.
    expect(preempted.pulledIn).toEqual([{ designerId: 'ben', forJobs: ['J2'] }, { designerId: 'chitra', forJobs: ['J1'] }]);
    expect(atRisk(preempted)).toEqual([['J5', ['qc-late']], ['J7', ['qc-late']]]);
    expect(preempted.notes).toContain('"Town hall deck" was on time, and is At-risk after the reflow.');
  });

  it('Q1: pre-emption changes nothing when, earliest deadline first, the urgent Job waits anyway', () => {
    const p = addUrgent(current(), keynote, { ...defaultSettings, preemptInProgress: true });

    expect(planOf(p, 'asha')).toEqual(planOf(addUrgent(current(), keynote), 'asha'));
    expect(p.settings.preemptInProgress).toBe(true);
  });

  it('Q2: after Ben\'s 1.5h Interruption, whole-hour splits leave half an hour of his day unused', () => {
    // The team is planned from scratch with the Interruption already logged. Logging it as a change is walkthrough
    // "interruption", below.
    const team = { ...sampleTeam(), interruptions: { ben: { 0: 1.5 } } };
    const ben = (step: PlanningSettings['step']) => planOf(replan(team, { ...defaultSettings, step }), 'ben');

    expect(ben(0.5).slice(0, 3)).toEqual(['d0 J4 5.5h', 'd1 J4 3.5h', 'd1 J5 3.5h']);
    expect(ben(1).slice(0, 3)).toEqual(['d0 J4 5h', 'd1 J4 4h', 'd1 J5 3h']);
    // A 1.5h Interruption leaves a half-hour-shaped day, so "any amount" plans it as half hours do. A 1.25h one doesn't.
    expect(ben(0)).toEqual(ben(0.5));
    const quarter = { ...sampleTeam(), interruptions: { ben: { 0: 1.25 } } };
    expect(planOf(replan(quarter, { ...defaultSettings, step: 0 }), 'ben').slice(0, 2)).toEqual(['d0 J4 5.75h', 'd1 J4 3.25h']);
  });

  it('Q3: the award entry fits into Ben\'s holes across the week, or, contiguous, as 6h and 1h on consecutive days', () => {
    // As in walkthrough "squeeze": Ben's "Social post set" has already reached peer review QC.
    const planned = current();
    const squeezed: Schedule = {
      ...planned,
      jobs: planned.jobs.map((j) => (j.id === 'J5' ? { ...j, remainingHours: 0 } : j)),
      allocations: planned.allocations.filter((a) => !(a.jobId === 'J5' && a.kind === 'production')),
    };
    const award = urgentJob('U2', 'Award entry graphics', 'ben', 'asha', 'illustration', 7, 8);
    const pieces = (p: Proposal) => planOf(p, 'ben').filter((line) => line.includes('U2'));

    const loose = addUrgent(squeezed, award);
    const together = addUrgent(squeezed, award, { ...defaultSettings, contiguous: true });

    expect([loose.kind, together.kind]).toEqual(['fits', 'fits']);
    expect(pieces(loose)).toEqual(['d1 U2 5h', 'd2 U2 1h', 'd6 U2 1h']);
    expect(pieces(together)).toEqual(['d6 U2 6h', 'd7 U2 1h']);
    expect(together.settings.contiguous).toBe(true);
  });
});

// The prototype's walkthrough "interruption", and a regional public holiday, on the team as planned before anything
// changes. Both take capacity away, so only the Designers who lose it are re-planned.
// The prototype's walkthroughs "qc" (Q4) and "rework" (Q6), with touched-only ripple.
describe('peer review QC and Rework on the sample team', () => {
  const atPeerReview: PlanningSettings = { ...defaultSettings, qcWhen: 'at-peer-review' };
  const planned = (settings: PlanningSettings = defaultSettings) => replan(sampleTeam(), settings).schedule;
  const moves = (p: Proposal) => p.changes.map((c) => c.jobId);
  const qcOf = (p: Proposal, jobId: string) => p.schedule.allocations
    .filter((a) => a.jobId === jobId && a.kind === 'qc')
    .map((a) => `${a.designerId} d${a.day} ${a.hours}h`);
  const peerReview = (s: Schedule, jobId: string, settings: PlanningSettings = defaultSettings) =>
    proposeReflow(s, { type: 'peer-review', jobId }, settings);

  it('Q4, up front: the brochure reaching peer review QC confirms Ben\'s QC block, and nothing else moves', () => {
    const p = peerReview(planned(), 'J2');

    expect(p.kind).toBe('fits');
    expect(moves(p)).toEqual(['J2']);
    expect(qcOf(p, 'J2')).toEqual(['ben d2 2h']);
  });

  it('Q4, only at peer review: Ben looks free until the brochure arrives, then his day changes at short notice', () => {
    const before = planned(atPeerReview);
    expect(before.allocations.filter((a) => a.kind === 'qc')).toEqual([]);

    const p = peerReview(before, 'J2', atPeerReview);

    expect(p.kind).toBe('reflow');
    expect(qcOf(p, 'J2')).toEqual(['ben d2 2h']);
    expect(planOf(p, 'ben').filter((line) => line.startsWith('d2') || line.startsWith('d3'))).toEqual([
      'd2 J5 1h', 'd2 J2 QC 2h', 'd2 J6 4h', 'd3 J6 6h', 'd3 J18 1h',
    ]);
    // Asha's production is done, so her next Jobs move up into the brochure's days.
    expect(moves(p)).toEqual(['J2', 'J3', 'J6', 'J17', 'J18']);
    expect(p.pulledIn).toEqual([{ designerId: 'ben', forJobs: ['J2'] }]);
    expect(p.reviewerSuggestions).toEqual([{ jobId: 'J2', from: 'ben', to: 'farah', qcFinish: 1 }]);
    expect(p.outcomes.filter((o) => o.atRisk)).toEqual([]);
  });

  it('Q4, sized by the Lead: the brochure\'s 1.5h QC block moves Ben\'s own work less', () => {
    const settings: PlanningSettings = { ...atPeerReview, qcSize: 'lead-entered' };

    const p = peerReview(planned(settings), 'J2', settings);

    expect(qcOf(p, 'J2')).toEqual(['ben d2 1.5h']);
    expect(planOf(p, 'ben').filter((line) => line.startsWith('d2') || line.startsWith('d3'))).toEqual([
      'd2 J5 1h', 'd2 J2 QC 1.5h', 'd2 J6 4.5h', 'd3 J6 5.5h', 'd3 J18 1.5h',
    ]);
  });

  describe('Q6: Ben\'s social post set fails peer review QC with 2h of Rework', () => {
    const inReview = () => peerReview(planned(), 'J5').schedule;
    const rework = (rule: PlanningSettings['rework']) =>
      proposeReflow(inReview(), { type: 'rework', jobId: 'J5', hours: 2 }, { ...defaultSettings, rework: rule });

    it('reaching peer review QC fits: Asha\'s QC block for it stays on Wednesday', () => {
      const p = peerReview(planned(), 'J5');

      expect(p.kind).toBe('fits');
      expect(qcOf(p, 'J5')).toEqual(['asha d2 1h']);
    });

    it('queued by deadline: the Rework waits behind Ben\'s teaser in progress, and Asha is pulled in to review it on time', () => {
      const p = rework('queue');

      expect(p.kind).toBe('reflow');
      expect(planOf(p, 'ben').slice(0, 4)).toEqual(['d0 J4 7h', 'd1 J4 2h', 'd1 J5 2h', 'd1 J8 QC 1h']);
      expect(qcOf(p, 'J5')).toEqual(['asha d1 1.5h']);
      expect(moves(p)).toEqual(['J2', 'J3', 'J5', 'J6', 'J8', 'J17', 'J18']);
      expect(p.pulledIn).toEqual([{ designerId: 'asha', forJobs: ['J5'] }]);
      expect(p.outcomes.filter((o) => o.atRisk)).toEqual([]);
    });

    it('at the front: the Rework pre-empts Ben\'s teaser, and its QC block pre-empts Asha\'s investor deck in progress', () => {
      const p = rework('front');

      expect(planOf(p, 'ben').slice(0, 2)).toEqual(['d0 J5 2h', 'd0 J4 5h']);
      expect(planOf(p, 'asha').filter((line) => line.startsWith('d0'))).toEqual(['d0 J5 QC 1.5h', 'd0 J1 5.5h']);
      expect(planOf(p, 'asha').filter((line) => line.includes(' J1 '))).toEqual(['d0 J1 5.5h', 'd1 J1 0.5h']);
      expect(moves(p)).toEqual(['J1', 'J2', 'J3', 'J4', 'J5', 'J6', 'J8', 'J17', 'J18']);
      expect(p.pulledIn).toEqual([{ designerId: 'chitra', forJobs: ['J1'] }]);
      expect(p.outcomes.filter((o) => o.atRisk)).toEqual([]);
    });

    it('not planned: it always fits and nothing moves, which hides the cost', () => {
      const p = rework('unplanned');

      expect(p.kind).toBe('fits');
      expect(p.changes).toEqual([]);
      expect(p.notes).toEqual(['Rework on "Social post set (x6)" is not planned: its 2h will only show up in Time entries, eating into slack.']);
    });
  });
});

// The prototype's walkthrough "overtime", re-run with touched-only ripple: the board pack has to stay with Asha.
describe('Overtime on the sample team', () => {
  const current = () => replan(sampleTeam()).schedule;
  const boardPack = urgentJob('U3', 'Board pack', 'asha', 'chitra', 'print', 16, 4);
  const reshuffleOnly: PlanningSettings = { ...defaultSettings, scope: 'designer' };
  const thursday = { designerId: 'asha', day: 3, hours: 2, jobId: 'U3' };

  it('overtime: 2h Overtime on Thu 5 puts the board pack on time, and Asha\'s total is 2h', () => {
    const before = current();
    const without = addUrgent(before, boardPack, reshuffleOnly);
    expect(atRiskOf(without)).toEqual([['U3', ['production-late', 'qc-late']]]);
    expect(without.overtimeTotals).toEqual({});

    const p = proposeReflow(before, { type: 'urgent-job', job: boardPack, overtime: [thursday] }, reshuffleOnly);

    expect(p.kind).toBe('reflow');
    expect(atRiskOf(p)).toEqual([]);
    expect(p.overtimeTotals).toEqual({ asha: 2 });
    expect(p.schedule.overtime).toEqual({ asha: { 3: 2 } });
    // Asha's Thursday holds 9h, and the board pack finishes on its Friday deadline.
    const thursdayHours = p.schedule.allocations.filter((a) => a.designerId === 'asha' && a.day === 3).reduce((t, a) => t + a.hours, 0);
    expect(thursdayHours).toBe(9);
    expect(p.outcomes.find((o) => o.jobId === 'U3')!.finish).toBe(4);
    expect(planOf(p, 'chitra').filter((line) => line.includes('U3'))).toEqual(['d4 U3 QC 2.5h']);
    // As in the prototype, Chitra makes room for the QC block on Friday, and Dev is suggested instead.
    expect(p.pulledIn).toEqual([{ designerId: 'chitra', forJobs: ['U3'] }]);
    expect(p.reviewerSuggestions).toEqual([{ jobId: 'U3', from: 'chitra', to: 'dev', qcFinish: 4 }]);
    expect(p.notes[0]).toBe('Asha has 2h Overtime approved on 2026-11-05, for "Board pack". It is for planning: '
      + 'Asha is paid for the Overtime logged in Time entries.');
  });

  it('Overtime on its own re-plans only that Designer\'s days to use it, and totals it', () => {
    const before = current();

    const p = proposeReflow(before, { type: 'overtime', designerId: 'asha', day: 1, hours: 1.5 }, defaultSettings);

    expect(p.kind).toBe('reflow');
    expect(p.overtimeTotals).toEqual({ asha: 1.5 });
    // Asha's Tuesday holds 8.5h, and only her own Jobs and the QC blocks on her row move.
    const tuesday = p.schedule.allocations.filter((a) => a.designerId === 'asha' && a.day === 1).reduce((t, a) => t + a.hours, 0);
    expect(tuesday).toBe(8.5);
    const others = (s: Schedule) => s.allocations
      .filter((a) => a.designerId !== 'asha' && s.jobs.find((j) => j.id === a.jobId)!.designerId !== 'asha')
      .map((a) => `${a.designerId} d${a.day} ${a.jobId} ${a.kind} ${a.hours}h`)
      .sort();
    expect(others(p.schedule)).toEqual(others(before));
    expect(p.pulledIn).toEqual([]);
    expect(p.notes).toEqual([
      'Asha has 1.5h Overtime approved on 2026-11-03. It is for planning: Asha is paid for the Overtime logged in Time entries.',
      'This reflow re-plans Asha\'s days to use the Overtime. Everyone else\'s own work stays where it is.',
      'Ben\'s own work doesn\'t move. The QC block for "Brand refresh brochure" goes into Ben\'s free time.',
      'Chitra\'s own work doesn\'t move. The QC blocks for "Annual report spreads" and "Sustainability report" go into '
        + 'Chitra\'s free time.',
    ]);
  });

  it('totals Overtime approved earlier along with the new, per Designer', () => {
    const before = { ...current(), overtime: { asha: { 3: 2 }, ben: { 0: 1 } } };

    const p = proposeReflow(before, { type: 'overtime', designerId: 'asha', day: 4, hours: 1 }, defaultSettings);

    expect(p.overtimeTotals).toEqual({ asha: 3, ben: 1 });
  });
});

describe('less capacity on the sample team', () => {
  const current = () => replan(sampleTeam()).schedule;
  const benInterrupted = (settings: PlanningSettings = defaultSettings) =>
    proposeReflow(current(), { type: 'interruption', designerId: 'ben', day: 0, hours: 1.5 }, settings);

  it('re-plans only Ben when a 1.5h Interruption leaves his full Monday 5.5h (walkthrough "interruption")', () => {
    const p = benInterrupted();

    expect(p.kind).toBe('reflow');
    // The prototype's numbers. His in-progress teaser keeps its place at the front, but its Monday shrinks to 5.5h.
    // Everything after it moves back, and his review of Asha's brochure splits across Wednesday and Thursday.
    expect(planOf(p, 'ben')).toEqual([
      'd0 J4 5.5h',
      'd1 J4 3.5h', 'd1 J5 3.5h',
      'd2 J12 QC 3h', 'd2 J5 2.5h', 'd2 J8 QC 1h', 'd2 J2 QC 0.5h',
      'd3 J2 QC 1.5h', 'd3 J6 5.5h',
      'd4 J6 4.5h', 'd4 J18 2.5h',
      'd5 J18 7h',
      'd6 J18 2.5h',
    ]);
    expect(p.changes.map((c) => c.jobId)).toEqual(['J2', 'J4', 'J5', 'J6', 'J18']);
    // Asha's production of the brochure doesn't move; only Ben's review of it does.
    const brochure = p.changes.find((c) => c.jobId === 'J2')!;
    expect(brochure.after.filter((a) => a.kind === 'production')).toEqual(brochure.before!.filter((a) => a.kind === 'production'));
    // No one else's day changes: Asha's and Elena's reviews of Ben's Jobs are placed again, on the same days.
    for (const id of ['asha', 'chitra', 'dev', 'elena', 'farah', 'gopal', 'hana']) {
      expect(planOf(p, id).sort(), id).toEqual(planOf({ schedule: current() } as Proposal, id).sort());
    }
    expect(p.outcomes.filter((o) => o.atRisk)).toEqual([]);
    expect(p.notes[0]).toBe('Ben\'s 1.5h Interruption on 2026-11-02 leaves less time than is planned that day, so this '
      + 'reflow re-plans Ben\'s days. Everyone else\'s own work stays where it is.');
  });

  it('Q2: with whole hours, the Interruption leaves half an hour of Ben\'s Monday unused', () => {
    expect(planOf(benInterrupted({ ...defaultSettings, step: 1 }), 'ben').slice(0, 3)).toEqual(['d0 J4 5h', 'd1 J4 4h', 'd1 J5 3h']);
    expect(planOf(benInterrupted({ ...defaultSettings, step: 0 }), 'ben')).toEqual(planOf(benInterrupted(), 'ben'));
  });

  it('fits when Ben is interrupted on a day with room to spare', () => {
    // Ben has 6h free on Tue 10 Nov.
    const p = proposeReflow(current(), { type: 'interruption', designerId: 'ben', day: 6, hours: 2 }, defaultSettings);

    expect(p.kind).toBe('fits');
    expect(p.schedule.allocations).toEqual(current().allocations);
  });

  it('makes Asha\'s Q4 investor deck At-risk when a North holiday closes Monday, and leaves the South office alone', () => {
    const p = proposeReflow(current(), { type: 'holiday', office: 'North', day: 0 }, defaultSettings);

    expect(p.kind).toBe('reflow');
    // The investor deck, in progress and due Tuesday, loses its Monday. Tuesday also holds Asha's review of Chitra's
    // Town hall deck, which is in progress and stays put, so the deck spills into Wednesday.
    expect(planOf(p, 'asha').filter((line) => line.includes(' J1 '))).toEqual(['d1 J1 5.5h', 'd2 J1 0.5h']);
    expect(atRiskOf(p)).toEqual([['J1', ['production-late', 'qc-late']]]);
    expect(p.notes).toContain('"Q4 investor deck" was on time, and is At-risk after the reflow.');
    expect(p.notes[0]).toBe('A public holiday for the North office on 2026-11-02 leaves less time than is planned that day, '
      + 'so this reflow re-plans Asha, Ben, Elena and Gopal\'s days. Everyone else\'s own work stays where it is.');
    for (const id of ['asha', 'ben', 'elena', 'gopal']) expect(planOf(p, id).filter((line) => line.startsWith('d0 ')), id).toEqual([]);
    // South keeps its own work. Only the QC blocks it does for North's Jobs move.
    for (const id of ['chitra', 'dev', 'farah', 'hana']) {
      const own = (x: Proposal) => planOf(x, id).filter((line) => !line.includes('QC'));
      expect(own(p), id).toEqual(own({ schedule: current() } as Proposal));
    }
  });
});

const atRiskOf = (p: Proposal) => p.outcomes.filter((o) => o.atRisk).map((o) => [o.jobId, o.reasons.map((r) => r.kind)]);

describe('planning invariants: capacity changes on the sample team', () => {
  const changes: [string, Change, (s: Schedule) => string[]][] = [
    ['an Interruption on Ben\'s full Monday', { type: 'interruption', designerId: 'ben', day: 0, hours: 1.5 }, () => ['ben']],
    ['Asha losing most of Wednesday', { type: 'interruption', designerId: 'asha', day: 2, hours: 6 }, () => ['asha']],
    ['Chitra losing a whole day', { type: 'interruption', designerId: 'chitra', day: 1, hours: 6 }, () => ['chitra']],
    ['a North holiday on Monday', { type: 'holiday', office: 'North', day: 0 }, (s) => inOffice(s, 'North')],
    ['a South holiday on Thursday', { type: 'holiday', office: 'South', day: 3 }, (s) => inOffice(s, 'South')],
    ['Overtime for Asha on Tuesday', { type: 'overtime', designerId: 'asha', day: 1, hours: 2 }, () => ['asha']],
    ['Ben\'s Interruption, with Overtime for Chitra', {
      type: 'interruption', designerId: 'ben', day: 0, hours: 1.5, overtime: [{ designerId: 'chitra', day: 2, hours: 1 }],
    }, () => ['ben', 'chitra']],
  ];
  const inOffice = (s: Schedule, office: string) => s.designers.filter((d) => d.office === office).map((d) => d.id);
  describe.each(settingsCases)('%s', (_label, settings) => {
    const current = replan(sampleTeam(), settings).schedule;

    it.each(changes)('%s', (_, change, touchedOf) => {
      const p = proposeReflow(current, change, settings);
      expectWorkableMoves(current, p, settings, 'capacity change');
      expectWorkableSuggestions(p, 'capacity change');
      const touched = new Set([...touchedOf(current), ...p.pulledIn.map((x) => x.designerId)]);
      const designerOf = new Map(current.jobs.map((j) => [j.id, j.designerId]));
      const after = p.schedule;

      expect(after.jobs).toEqual(current.jobs);
      // A Designer the change doesn't touch, and who isn't pulled in, keeps every piece of their own work, and the QC
      // blocks they do for it.
      const frozen = (s: Schedule) => s.allocations.filter((a) => !touched.has(a.designerId) && !touched.has(designerOf.get(a.jobId)!));
      expect(frozen(after)).toEqual(frozen(current));
      for (const a of after.allocations) {
        const k = `${a.designerId} d${a.day}`;
        const hours = after.allocations.filter((x) => x.designerId === a.designerId && x.day === a.day).reduce((t, x) => t + x.hours, 0);
        expect(hours, k).toBeLessThanOrEqual(rawCapacity(after, a.designerId, a.day) + 1e-9);
      }
      if (settings.contiguous) expectContiguous(after, 'capacity change');
      // Every Job has whole remaining hours, so every piece is whole steps, and QC pieces whole half hours.
      for (const a of settings.step ? after.allocations : []) {
        expect((a.hours / (a.kind === 'qc' ? 0.5 : settings.step)) % 1, `${a.jobId} ${a.kind} d${a.day}`).toBeCloseTo(0);
      }
      for (const job of after.jobs) {
        const mine = after.allocations.filter((a) => a.jobId === job.id);
        const finish = Math.max(...mine.filter((a) => a.kind === 'production').map((a) => a.day));
        for (const a of mine.filter((x) => x.kind === 'qc')) expect([a.designerId, a.day >= finish], job.id).toEqual([job.reviewerId, true]);
      }
      if (!settings.preemptInProgress) {
        // A Job in progress moves only when a day it was planned on can no longer hold it.
        for (const c of p.changes.filter((x) => current.jobs.find((j) => j.id === x.jobId)!.status === 'wip')) {
          const squeezed = c.before!.some((a) => current.allocations
            .filter((x) => x.designerId === a.designerId && x.day === a.day)
            .reduce((t, x) => t + x.hours, 0) > rawCapacity(after, a.designerId, a.day) + 1e-9);
          expect(squeezed, c.jobId).toBe(true);
        }
      }
    });
  });
});

describe('planning invariants: emergency leave on the sample team', () => {
  const leaves: [string, Extract<Change, { type: 'leave' }>][] = [
    ['Asha away Mon to Wed', { type: 'leave', designerId: 'asha', from: 0, to: 2 }],
    ['Asha away Mon to Wed, the brochure Critical', { type: 'leave', designerId: 'asha', from: 0, to: 2, decisions: { J2: 'critical' } }],
    ['Ben away on Tuesday, his teaser in progress Held', { type: 'leave', designerId: 'ben', from: 1, to: 1, decisions: { J4: 'held' } }],
    ['Chitra away the second week', { type: 'leave', designerId: 'chitra', from: 5, to: 9 }],
    ['Farah away for the rest of the window', { type: 'leave', designerId: 'farah', from: 2, to: 14 }],
  ];
  describe.each(settingsCases)('%s', (_label, settings) => {
    const current = replan(sampleTeam(), settings).schedule;

    it.each(leaves)('%s', (_, change) => {
      const p = proposeReflow(current, change, settings);
      const after = p.schedule;
      const label = change.designerId;
      expectWorkableMoves(current, p, settings, label);
      expectWorkableSuggestions(p, label);

      expect(after.jobs.map((j) => [j.id, j.deadline])).toEqual(current.jobs.map((j) => [j.id, j.deadline]));
      for (const d of p.leaveDecisions) {
        const job = current.jobs.find((j) => j.id === d.jobId)!;
        expect([job.designerId, d.suggested], d.jobId).toEqual([change.designerId, job.deadline - change.from <= 2 ? 'critical' : 'held']);
        expect(d.decision, d.jobId).toBe(change.decisions?.[d.jobId] ?? d.suggested);
        expect(after.jobs.find((j) => j.id === d.jobId), d.jobId).toMatchObject(d.decision === 'held'
          ? { heldUntil: change.to + 1, renegotiate: true }
          : { critical: true });
      }
      for (const a of after.allocations) {
        const k = `${a.designerId} d${a.day}`;
        const hours = after.allocations.filter((x) => x.designerId === a.designerId && x.day === a.day).reduce((t, x) => t + x.hours, 0);
        expect(hours, k).toBeLessThanOrEqual(rawCapacity(after, a.designerId, a.day) + 1e-9);
        expect(after.leave[a.designerId] ?? [], k).not.toContain(a.day);
        expect(a.day, `${k} ${a.jobId}`).toBeGreaterThanOrEqual(after.jobs.find((j) => j.id === a.jobId)!.heldUntil ?? 0);
      }
      for (const job of after.jobs) {
        const mine = after.allocations.filter((a) => a.jobId === job.id);
        const finish = Math.max(...mine.filter((a) => a.kind === 'production').map((a) => a.day));
        for (const a of mine.filter((x) => x.kind === 'production')) expect(a.designerId, job.id).toBe(job.designerId);
        for (const a of mine.filter((x) => x.kind === 'qc')) expect([a.designerId, a.day >= finish], job.id).toEqual([job.reviewerId, true]);
      }
      if (settings.contiguous) expectContiguous(after, label);
      // Designers who aren't away or pulled in keep their own work, and the QC blocks they do for it. A Job given to
      // one of them only takes their free time.
      const inPlay = new Set([change.designerId, ...p.pulledIn.map((x) => x.designerId)]);
      const moved = new Set(p.changes.filter((c) => c.reassigned).map((c) => c.jobId));
      const designerOf = new Map(current.jobs.map((j) => [j.id, j.designerId]));
      const frozen = (s: Schedule) => s.allocations.filter((a) =>
        !inPlay.has(a.designerId) && !inPlay.has(designerOf.get(a.jobId)!) && !moved.has(a.jobId));
      expect(frozen(after)).toEqual(frozen(current));
    });
  });
});

describe('planning invariants: peer review QC and Rework on the sample team', () => {
  // Jobs reach peer review QC, then some fail it. Each step is approved before the next.
  const steps: [string, Change][] = [
    ['the brochure reaches peer review QC', { type: 'peer-review', jobId: 'J2' }],
    ['the social posts reach peer review QC', { type: 'peer-review', jobId: 'J5' }],
    ['the teaser in progress reaches peer review QC', { type: 'peer-review', jobId: 'J4' }],
    ['the brochure fails with 3h of Rework', { type: 'rework', jobId: 'J2', hours: 3 }],
    ['the social posts fail with 2h of Rework', { type: 'rework', jobId: 'J5', hours: 2 }],
    ['the reworked brochure reaches peer review QC again', { type: 'peer-review', jobId: 'J2' }],
  ];
  const qcCases: [string, PlanningSettings][] = [
    ...settingsCases,
    ['QC blocks at peer review, sized by the Lead, Rework at the front', {
      ...defaultSettings, qcWhen: 'at-peer-review', qcSize: 'lead-entered', rework: 'front',
    }],
    ['keep-order, contiguous, Rework not planned', { ...defaultSettings, priority: 'keep-order', contiguous: true, rework: 'unplanned' }],
  ];
  describe.each(qcCases)('%s', (_label, settings) => {
    let current = replan(sampleTeam(), settings).schedule;

    it.each(steps)('%s', (_, change) => {
      const label = `${change.type} ${'jobId' in change ? change.jobId : ''}`;
      // Rework that isn't planned leaves the Job in peer review QC, so it can't reach it again.
      if (change.type === 'peer-review' && current.jobs.find((j) => j.id === change.jobId)!.status === 'peer-qc') {
        expect(settings.rework, label).toBe('unplanned');
        expect(() => proposeReflow(current, change, settings), label).toThrow('is already in peer review QC');
        return;
      }
      const p = proposeReflow(current, change, settings);
      const after = p.schedule;
      expectWorkableMoves(current, p, settings, label);
      expectWorkableSuggestions(p, label);

      expect(after.jobs.map((j) => [j.id, j.deadline, j.designerId])).toEqual(current.jobs.map((j) => [j.id, j.deadline, j.designerId]));
      for (const a of after.allocations) {
        const k = `${a.designerId} d${a.day}`;
        const hours = after.allocations.filter((x) => x.designerId === a.designerId && x.day === a.day).reduce((t, x) => t + x.hours, 0);
        expect(hours, k).toBeLessThanOrEqual(rawCapacity(after, a.designerId, a.day) + 1e-9);
      }
      for (const job of after.jobs) {
        const mine = after.allocations.filter((a) => a.jobId === job.id);
        const production = mine.filter((a) => a.kind === 'production');
        const finish = Math.max(...production.map((a) => a.day));
        // A Job in peer review QC has no production left to plan.
        if (job.status === 'peer-qc') expect(production, job.id).toEqual([]);
        for (const a of mine.filter((x) => x.kind === 'qc')) expect([a.designerId, a.day >= finish], job.id).toEqual([job.reviewerId, true]);
        const qc = mine.filter((a) => a.kind === 'qc').reduce((t, a) => t + a.hours, 0);
        expect(qc, job.id).toBeLessThanOrEqual(qcBlockHours(job, settings) + 1e-9);
      }
      if (settings.contiguous) expectContiguous(after, label);
      // Only the Job's Designer is touched, and its Reviewer when Rework goes to the front. Everyone else, unless
      // pulled in, keeps their own work and the QC blocks they do for it.
      const job = current.jobs.find((j) => j.id === ('jobId' in change ? change.jobId : ''))!;
      const touched = new Set([
        job.designerId, ...p.pulledIn.map((x) => x.designerId),
        ...(change.type === 'rework' && settings.rework === 'front' ? [job.reviewerId] : []),
      ]);
      const designerOf = new Map(current.jobs.map((j) => [j.id, j.designerId]));
      const frozen = (s: Schedule) => s.allocations.filter((a) =>
        a.jobId !== job.id && !touched.has(a.designerId) && !touched.has(designerOf.get(a.jobId)!));
      expect(frozen(after), label).toEqual(frozen(current));
      current = after;
    });
  });
});

// Each variant of the team, under each split granularity and contiguity, must keep the planning rules.
const variants: [string, () => Schedule][] = [
  ['as given', sampleTeam],
  ['with leave, Interruptions and Overtime', () => ({
    ...sampleTeam(),
    leave: { asha: [1, 2, 3], hana: [0] },
    interruptions: { ben: { 0: 2.5, 1: 1 }, chitra: { 2: 0.75 } },
    overtime: { asha: { 4: 2 }, ben: { 1: 1.5 }, chitra: { 0: 0.5 } },
  })],
  ['with an overloaded Global Division', () => {
    const s = sampleTeam();
    return { ...s, jobs: s.jobs.map((j) => (j.designerId === 'asha' ? { ...j, remainingHours: j.remainingHours * 3 } : j)) };
  }],
];

const splits: [string, PlanningSettings][] = ([0.5, 1, 0] as const).flatMap((step) => [false, true].map((contiguous) =>
  [`in ${step || 'any'}${step ? 'h' : ''} pieces${contiguous ? ', contiguous' : ''}`, { ...defaultSettings, step, contiguous }] as [string, PlanningSettings]));

// The capacity of a Designer-day, stated from the spec's rule against the raw team data, not taken from the engine.
const rawCapacity = (s: Schedule, designerId: string, day: number): number => {
  const designer = s.designers.find((x) => x.id === designerId)!;
  const closed = (s.leave[designerId] ?? []).includes(day) || (s.calendar.holidays[designer.office] ?? []).includes(day);
  return closed ? 0 : designer.productionCapacity - (s.interruptions[designerId]?.[day] ?? 0) + (s.overtime[designerId]?.[day] ?? 0);
};

// Under "must be contiguous", a Job's production, and its QC block, has a piece on every day from its first to its
// last on which the Designer has capacity at all.
const expectContiguous = (s: Schedule, label: string) => {
  for (const job of s.jobs) {
    for (const kind of ['production', 'qc'] as const) {
      const mine = s.allocations.filter((a) => a.jobId === job.id && a.kind === kind);
      const days = new Set(mine.map((a) => a.day));
      for (let day = Math.min(...days) + 1; day < Math.max(...days); day++) {
        if (!days.has(day)) expect(rawCapacity(s, mine[0].designerId, day), `${label} ${job.id} ${kind} skips d${day}`).toBe(0);
      }
    }
  }
};

describe.each(variants)('planning invariants: sample team %s', (_, team) => {
  describe.each(splits)('%s', (_label, settings) => {
    const { step } = settings;
    const before = team();
    const p = replan(team(), settings);
    const used = new Map<string, number>();
    for (const a of p.schedule.allocations) {
      used.set(a.designerId + '|' + a.day, (used.get(a.designerId + '|' + a.day) ?? 0) + a.hours);
    }

    it('never changes a deadline', () => {
      expect(p.schedule.jobs.map((j) => [j.id, j.deadline])).toEqual(before.jobs.map((j) => [j.id, j.deadline]));
    });

    it('never plans a Designer-day beyond its capacity', () => {
      for (const [k, hours] of used) {
        const [designerId, day] = k.split('|');
        expect(hours, k).toBeLessThanOrEqual(rawCapacity(before, designerId, Number(day)) + 1e-9);
      }
    });

    it('plans nothing on leave days or regional public holidays', () => {
      for (const a of p.schedule.allocations) {
        const office = p.schedule.designers.find((d) => d.id === a.designerId)!.office;
        expect(p.schedule.leave[a.designerId] ?? []).not.toContain(a.day);
        expect(p.schedule.calendar.holidays[office] ?? []).not.toContain(a.day);
      }
    });

    it.skipIf(step === 0)(`cuts split production pieces into whole multiples of ${step}h, and QC pieces into half hours`, () => {
      // Every Job in the team has whole remaining hours, so every piece, including the last, must be whole steps.
      for (const a of p.schedule.allocations) {
        const size = a.kind === 'qc' ? 0.5 : step;
        expect((a.hours / size) % 1, `${a.jobId} ${a.kind} d${a.day} ${a.hours}h`).toBeCloseTo(0);
      }
    });

    it.runIf(settings.contiguous)('keeps every split Job on consecutive working days that have capacity', () => {
      expectContiguous(p.schedule, 'replan');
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
        expect(qc.reduce((t, a) => t + a.hours, 0)).toBeLessThanOrEqual(qcBlockHours(job, settings) + 1e-9);
      }
    });
  });
});
