// PROTOTYPE: CLI harness. Runs the walkthroughs and prints each Designer's days before and after.
// Usage: node prototype/reflow/cli.prototype.ts [scenario-id]

import type { Policies, Proposal, Schedule } from './reflow.prototype.ts';
import { capacity, defaultPolicies, designerOf, fmt, initialSchedule, jobOf, overtimeOn, overtimeTotals, proposeReflow } from './reflow.prototype.ts';
import { sampleTeam } from './sample-team.prototype.ts';
import { scenarios, withLeadAction } from './scenarios.prototype.ts';

const DAYS_SHOWN = 10;

function grid(s: Schedule, highlight = new Set<string>()): string {
  const lines: string[] = [];
  lines.push('         ' + s.calendar.days.slice(0, DAYS_SHOWN).map((d) => d.padEnd(18)).join(''));
  for (const d of s.designers) {
    const cells = s.calendar.days.slice(0, DAYS_SHOWN).map((_, day) => {
      const cap = capacity(s, d.id, day);
      if (cap === 0) return (s.leave[d.id]?.includes(day) ? 'LEAVE' : 'HOLIDAY').padEnd(18);
      const xs = s.allocations.filter((a) => a.designerId === d.id && a.day === day);
      const text = xs.map((a) => (a.kind === 'qc' ? 'qc' : '') + a.jobId + ':' + fmt(a.hours)).join(' ');
      const used = xs.reduce((t, a) => t + a.hours, 0);
      const mark = highlight.has(d.id + '|' + day) ? '*' : ' ';
      const ot = overtimeOn(s, d.id, day) ? ` +${fmt(overtimeOn(s, d.id, day))}OT` : '';
      return (mark + (text || '-') + ` ${fmt(cap - used)}free${ot}`).padEnd(18);
    });
    lines.push(d.name.padEnd(9) + cells.join(''));
  }
  return lines.join('\n');
}

function changedCells(before: Schedule, after: Schedule): Set<string> {
  const sig = (s: Schedule, k: string) =>
    s.allocations.filter((a) => a.designerId + '|' + a.day === k).map((a) => a.jobId + a.kind + a.hours).sort().join();
  const keys = new Set([...before.allocations, ...after.allocations].map((a) => a.designerId + '|' + a.day));
  return new Set([...keys].filter((k) => sig(before, k) !== sig(after, k)));
}

function report(current: Schedule, prop: Proposal) {
  console.log(prop.kind === 'fits' ? '  -> Fits without moving anything already planned.' : '  -> Reflow proposal:');
  for (const c of prop.changes) {
    const title = jobOf(prop.schedule, c.jobId).title;
    const moved =
      (c.reassigned ? `  [reassigned ${designerOf(current, c.reassigned.from).name} -> ${designerOf(current, c.reassigned.to).name}]` : '') +
      (c.reviewer ? `  [Reviewer ${designerOf(current, c.reviewer.from).name} -> ${designerOf(current, c.reviewer.to).name}]` : '');
    console.log(`     ${c.jobId} ${title}${moved}\n        before: ${c.before}\n        after:  ${c.after}`);
  }
  for (const d of prop.leaveDecisions) console.log(`     Leave: ${d.jobId} suggested ${d.suggested}, Lead chose ${d.decision}`);
  for (const o of prop.outcomes.filter((o) => o.atRisk || o.skippedDays.length || o.held)) {
    const j = jobOf(prop.schedule, o.jobId);
    const bits = [
      o.atRisk ? 'AT-RISK: ' + o.reasons.join('; ') : '',
      o.held ? 'HELD' : '',
      o.skippedDays.length ? 'skips ' + o.skippedDays.map((d) => prop.schedule.calendar.days[d]).join(', ') : '',
    ].filter(Boolean);
    console.log(`     ! ${o.jobId} ${j.title} (due ${prop.schedule.calendar.days[j.deadline]}): ${bits.join(' | ')}`);
  }
  for (const r of prop.reviewerSuggestions) {
    const s = prop.schedule;
    console.log(`     Reviewer: ${jobOf(s, r.jobId).title} waits for ${designerOf(s, r.from).name}; ` +
      (r.to ? `suggest ${designerOf(s, r.to).name} (QC done ${s.calendar.days[r.qcFinish!]})` : 'no one with the Skill can fit it in time'));
  }
  for (const [id, h] of Object.entries(overtimeTotals(prop.schedule))) console.log(`     Overtime for payment: ${designerOf(prop.schedule, id).name} ${fmt(h)}h`);
  for (const n of prop.notes) console.log('     note: ' + n);
  console.log(grid(prop.schedule, changedCells(current, prop.schedule)));
}

const only = process.argv[2];
for (const sc of scenarios.filter((s) => !only || s.id === only)) {
  let rules: Policies = { ...defaultPolicies, ...sc.rules };
  let current = initialSchedule(sampleTeam(), rules);
  let pending: { change: Parameters<typeof proposeReflow>[1]; proposal: Proposal } | null = null;
  console.log(`\n=== ${sc.title} (${sc.question}) ===\n${sc.description}\n\nStarting schedule:`);
  console.log(grid(current));
  for (const step of sc.steps) {
    console.log(`\n# ${step.label}`);
    if (step.do === 'change') {
      pending = { change: step.change, proposal: proposeReflow(current, step.change, rules) };
    } else if (step.do === 'rule') {
      rules = { ...rules, ...step.patch };
      if (pending) pending.proposal = proposeReflow(current, pending.change, rules);
    } else if (step.do === 'decide' && pending?.change.type === 'leave') {
      pending.change = { ...pending.change, decisions: { ...pending.change.decisions, [step.jobId]: step.decision } };
      pending.proposal = proposeReflow(current, pending.change, rules);
    } else if (step.do === 'reviewer' || step.do === 'overtime') {
      const change = withLeadAction(pending?.change ?? null, step);
      pending = { change, proposal: proposeReflow(current, change, rules) };
    } else if (step.do === 'approve' && pending) {
      current = pending.proposal.schedule;
      pending = null;
      console.log('  -> Approved. This is now the current schedule.');
      continue;
    }
    if (pending) report(current, pending.proposal);
  }
}
