// PROTOTYPE: guided walkthroughs, shared by the CLI and the HTML demo.
// Each step is a change (builds a proposal), a rule switch (re-builds the pending proposal),
// a Lead decision on a leave Job, a Lead action (change a Reviewer, approve Overtime), or the Lead approving the proposal.

import type { Change, LeaveDecision, Overtime, Policies } from './reflow.prototype.ts';
import { urgentJob } from './sample-team.prototype.ts';

export type Step =
  | { label: string; do: 'change'; change: Change }
  | { label: string; do: 'rule'; patch: Partial<Policies> }
  | { label: string; do: 'decide'; jobId: string; decision: LeaveDecision }
  | { label: string; do: 'reviewer'; jobId: string; reviewerId: string }
  | { label: string; do: 'overtime'; overtime: Overtime }
  | { label: string; do: 'approve' };

// A Lead action joins the pending proposal if there is one, otherwise it is a change of its own.
export function withLeadAction(pending: Change | null, step: Extract<Step, { do: 'reviewer' | 'overtime' }>): Change {
  if (step.do === 'reviewer') {
    return pending
      ? { ...pending, reviewers: { ...pending.reviewers, [step.jobId]: step.reviewerId } }
      : { type: 'change-reviewer', jobId: step.jobId, reviewerId: step.reviewerId };
  }
  return pending ? { ...pending, overtime: [...(pending.overtime ?? []), step.overtime] } : { type: 'overtime', ...step.overtime };
}

export interface Scenario {
  id: string;
  title: string;
  question: string; // which open question this exercises
  description: string;
  rules?: Partial<Policies>; // starting rules, on top of the defaults
  steps: Step[];
}

export const scenarios: Scenario[] = [
  {
    id: 'urgent',
    title: 'Urgent Job on a busy Designer',
    question: 'Q1: priority order and pre-emption',
    description:
      'Asha is mid-way through the Q4 investor deck (due Tue). An 8h CEO keynote deck lands, due Mon 9 Nov. ' +
      'By earliest deadline it waits behind her brochure; "urgent first" puts it at the front. ' +
      'Then let urgent work pre-empt Jobs already in progress, and watch the knock-on effect on other Designers through QC blocks.',
    steps: [
      { label: 'Urgent: 8h CEO keynote deck for Asha, due Mon 9 Nov', do: 'change', change: { type: 'urgent-job', job: urgentJob('U1', 'CEO keynote deck', 'asha', 'chitra', 'presentation', 8, 5, 1) } },
      { label: 'Rule: keep current order, put urgent Jobs at the front', do: 'rule', patch: { priority: 'keep-order' } },
      { label: 'Rule: urgent work may pre-empt a Job in progress', do: 'rule', patch: { preemptInProgress: true } },
      { label: 'Rule: back to earliest deadline first, no pre-emption', do: 'rule', patch: { priority: 'deadline', preemptInProgress: false } },
      { label: 'Lead approves the proposal', do: 'approve' },
    ],
  },
  {
    id: 'squeeze',
    title: 'Squeezing a Job into leftover time',
    question: 'Q3: may a split Job skip days?',
    description:
      'Ben finishes the social post set early, which leaves holes in his week. A 7h award entry arrives, due Thu next week. ' +
      'It fits in the holes without moving anything, but in pieces spread across the week. ' +
      'Then require split Jobs to be contiguous and see what happens.',
    steps: [
      { label: 'Ben\'s "Social post set" reaches peer review QC early', do: 'change', change: { type: 'peer-review', jobId: 'J5' } },
      { label: 'Lead approves', do: 'approve' },
      { label: 'Urgent: 7h award entry graphics for Ben, due Thu 12 Nov', do: 'change', change: { type: 'urgent-job', job: urgentJob('U2', 'Award entry graphics', 'ben', 'asha', 'illustration', 7, 8, 1) } },
      { label: 'Rule: a split Job must be contiguous', do: 'rule', patch: { contiguous: true } },
      { label: 'Lead approves', do: 'approve' },
    ],
  },
  {
    id: 'interruption',
    title: 'An Interruption on a full day',
    question: 'Q2: split granularity',
    description:
      'Ben is full today. He logs a 1.5h Interruption (an ad hoc alert). His capacity drops to 5.5h, so his work no longer fits. ' +
      'Compare half-hour, whole-hour and any-amount splits. With whole hours, the leftover half hour can\'t be used.',
    steps: [
      { label: 'Ben logs a 1.5h Interruption today', do: 'change', change: { type: 'interruption', designerId: 'ben', day: 0, hours: 1.5 } },
      { label: 'Rule: split in whole hours', do: 'rule', patch: { step: 1 } },
      { label: 'Rule: split in any amount', do: 'rule', patch: { step: 0 } },
      { label: 'Rule: back to half hours', do: 'rule', patch: { step: 0.5 } },
      { label: 'Lead approves', do: 'approve' },
    ],
  },
  {
    id: 'qc',
    title: 'When do QC blocks appear?',
    question: 'Q4: QC block timing and size',
    description:
      'QC blocks sit on the Reviewer\'s capacity. If they are only planned when a Job reaches peer review QC, Reviewers look free until the last minute. ' +
      'Switch to that rule, re-plan, then send Asha\'s brochure to peer review and see Ben\'s day change at short notice.',
    steps: [
      { label: 'Rule: plan QC blocks only when a Job reaches peer review QC', do: 'rule', patch: { qcWhen: 'at-peer-review' } },
      { label: 'Re-plan the team with this rule', do: 'change', change: { type: 'replan' } },
      { label: 'Lead approves', do: 'approve' },
      { label: 'Asha\'s "Brand refresh brochure" reaches peer review QC', do: 'change', change: { type: 'peer-review', jobId: 'J2' } },
      { label: 'Rule: QC block size is entered by the Lead, not 15% of Estimated hours', do: 'rule', patch: { qcSize: 'lead-entered' } },
      { label: 'Lead approves', do: 'approve' },
    ],
  },
  {
    id: 'surge',
    title: 'Global surges, Business Optimization is idle',
    question: 'Q5: reflow one Designer, or move Jobs across Divisions?',
    description:
      'A 16h board pack lands on Asha, due Fri 6 Nov. Global is already full. Business Optimization has spare time. ' +
      'Widen the scope of the proposal one step at a time.',
    rules: { scope: 'designer' },
    steps: [
      { label: 'Urgent: 16h board pack for Asha, due Fri 6 Nov', do: 'change', change: { type: 'urgent-job', job: urgentJob('U3', 'Board pack', 'asha', 'chitra', 'print', 16, 4, 2) } },
      { label: 'Rule: proposals may move Jobs to others in the same Division', do: 'rule', patch: { scope: 'division' } },
      { label: 'Rule: proposals may move Jobs to any Division', do: 'rule', patch: { scope: 'any-division' } },
      { label: 'Lead approves', do: 'approve' },
    ],
  },
  {
    id: 'leave',
    title: 'Emergency leave',
    question: 'Critical vs Held (agreed rule), plus Q5',
    description:
      'Asha is off today until Wed. Jobs due within 2 working days are suggested Critical (reassign); the rest are suggested Held (pause, renegotiate deadline). ' +
      'Note who can take a Critical Job: someone with the skill, who isn\'t its Reviewer.',
    steps: [
      { label: 'Asha on emergency leave Mon to Wed', do: 'change', change: { type: 'leave', designerId: 'asha', from: 0, to: 2 } },
      { label: 'Rule: proposals may move Jobs to any Division', do: 'rule', patch: { scope: 'any-division' } },
      { label: 'Lead marks "Brand refresh brochure" Critical too', do: 'decide', jobId: 'J2', decision: 'critical' },
      { label: 'Lead approves', do: 'approve' },
    ],
  },
  {
    id: 'rework',
    title: 'Rework after failed QC',
    question: 'Q6: how Rework re-enters the schedule',
    description:
      'Ben\'s social post set goes to peer review, then fails it and needs 2h of Rework. ' +
      'Compare: Rework queues by deadline, Rework jumps the queue, or Rework isn\'t planned at all.',
    steps: [
      { label: 'Ben\'s "Social post set" reaches peer review QC', do: 'change', change: { type: 'peer-review', jobId: 'J5' } },
      { label: 'Lead approves', do: 'approve' },
      { label: '"Social post set" fails peer QC: 2h Rework', do: 'change', change: { type: 'rework', jobId: 'J5', hours: 2 } },
      { label: 'Rule: Rework jumps to the front of the queue', do: 'rule', patch: { rework: 'front' } },
      { label: 'Rule: Rework is not planned', do: 'rule', patch: { rework: 'unplanned' } },
      { label: 'Lead approves', do: 'approve' },
    ],
  },
  {
    id: 'ripple',
    title: 'Keeping the ripple small',
    question: 'Decided: a reflow leaves alone Designers it doesn\'t need to touch',
    description:
      'The same 16h board pack lands on Asha, due Fri 6 Nov, with "any Division" allowed. ' +
      'First the old behaviour, which re-plans the whole team. Then the decided rule: only the Designers the change lands on are re-planned, ' +
      'and anything given to someone else goes into their free time.',
    rules: { scope: 'any-division' },
    steps: [
      { label: 'Urgent: 16h board pack for Asha, due Fri 6 Nov', do: 'change', change: { type: 'urgent-job', job: urgentJob('U3', 'Board pack', 'asha', 'chitra', 'print', 16, 4, 2) } },
      { label: 'Rule: only re-plan the Designers the change touches', do: 'rule', patch: { ripple: 'touched-only' } },
      { label: 'Lead changes the Reviewer of "Board pack" to Gopal, as suggested', do: 'reviewer', jobId: 'U3', reviewerId: 'gopal' },
      { label: 'Lead approves', do: 'approve' },
    ],
  },
  {
    id: 'reviewer',
    title: 'Changing the Reviewer',
    question: 'Decided: the Lead may change a Reviewer based on availability',
    description:
      'Asha is on emergency leave Mon to Wed. She was due to QC Chitra\'s Town hall deck and Ben\'s Social post set, so both wait for her and turn At-risk. ' +
      'The proposal suggests someone with the Skill who can fit the QC block in their free time. The Lead takes the suggestions.',
    rules: { scope: 'any-division', ripple: 'touched-only' },
    steps: [
      { label: 'Asha on emergency leave Mon to Wed', do: 'change', change: { type: 'leave', designerId: 'asha', from: 0, to: 2 } },
      { label: 'Lead changes the Reviewer of "Town hall deck" to Farah, as suggested', do: 'reviewer', jobId: 'J7', reviewerId: 'farah' },
      { label: 'Lead approves', do: 'approve' },
    ],
  },
  {
    id: 'overtime',
    title: 'Overtime on an ad hoc Job',
    question: 'New: Overtime extends a Designer\'s day and is recorded for payment',
    description:
      'The board pack again, but this time it has to stay with Asha. Reshuffling her week leaves it 1.5h short of its Fri 6 deadline. ' +
      'The Lead approves 2h of Overtime for Asha on Thu 5, which extends her day. Those hours are recorded so the company can pay for them.',
    rules: { scope: 'designer', ripple: 'touched-only' },
    steps: [
      { label: 'Urgent: 16h board pack for Asha, due Fri 6 Nov', do: 'change', change: { type: 'urgent-job', job: urgentJob('U3', 'Board pack', 'asha', 'chitra', 'print', 16, 4, 2) } },
      { label: 'Lead approves 2h Overtime for Asha on Thu 5 Nov', do: 'overtime', overtime: { designerId: 'asha', day: 3, hours: 2 } },
      { label: 'Lead approves', do: 'approve' },
    ],
  },
];
