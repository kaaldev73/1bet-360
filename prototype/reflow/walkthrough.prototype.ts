// PROTOTYPE: builds a read-only, one-page explainer of the walkthroughs.
// It replays every step through the real proposeReflow(), so the grids and numbers are the prototype's own.
// Usage: node prototype/reflow/walkthrough.prototype.ts   ->   prototype/reflow/walkthrough.prototype.html

import { writeFileSync } from 'node:fs';
import type { Change, Policies, Proposal, Schedule } from './reflow.prototype.ts';
import { capacity, defaultPolicies, designerOf, evaluate, fmt, initialSchedule, jobOf, overtimeOn, overtimeTotals, proposeReflow } from './reflow.prototype.ts';
import { sampleTeam } from './sample-team.prototype.ts';
import { scenarios, withLeadAction } from './scenarios.prototype.ts';

const DAYS_SHOWN = 10;

// ---------------- narration: what happens and what to notice, per step ----------------

interface Story {
  intro: string;
  steps: { what: string; notice?: string }[];
  decide: string;
}

const stories: Record<string, Story> = {
  urgent: {
    intro: `Asha is fully booked this week. A new 8h <b>CEO keynote deck</b> lands on her, due Mon 9 Nov. Where should it go, and is she allowed to stop what she is in the middle of?`,
    steps: [
      { what: `Asha has no free time before Tue 10 Nov, so the keynote can't simply slot in. The system builds a <b>Reflow proposal</b>. With the default rule (<i>earliest deadline first</i>) the keynote waits behind her two Jobs due sooner (the Q4 investor deck, due Tue 3, and the brochure, due Fri 6) and runs Wed 4 to Fri 6. Her Annual report and Sustainability report slide later but stay on time.`,
        notice: `One new Job on one Designer also moves Chitra's work. Chitra has to QC the keynote on Fri 6, so her own Quarterly results deck shifts. Nothing is At-risk.` },
      { what: `Rule switch: <i>keep current order, urgent Jobs to the front</i>. The keynote now starts Mon 2 and is done by Wed 4. The brochure is pushed to Wed to Fri and still just makes Fri 6.`,
        notice: `The urgent Job finishes two days earlier, but more Jobs move, including Ben's Event banners, because his QC block on the brochure moved.` },
      { what: `Rule switch: <i>urgent work may pre-empt a Job in progress</i>. The keynote now goes ahead of the Q4 investor deck, which Asha was halfway through. The keynote takes all of Mon 2 and the investor deck moves to Tue 3, still on its deadline.`,
        notice: `<b>This is the key finding.</b> Asha was also due to QC Chitra's <i>Town hall deck</i> on Tue 3. That QC block gets pushed to Wed 4, after the deadline, so <b>Chitra's</b> Job turns At-risk. Pre-emption on one Designer leaks onto another through QC blocks.` },
      { what: `Back to the defaults (earliest deadline first, no pre-emption). The proposal is the same as step 1 again.` },
      { what: `The Lead approves. The proposal becomes the current schedule.` },
    ],
    decide: `<b>Q1:</b> earliest deadline first, or urgent Jobs to the front? And may urgent work interrupt a Job someone is already working on, given that it can make <i>another</i> Designer's Job At-risk?`,
  },
  squeeze: {
    intro: `Ben finishes a Job early, which leaves holes in his week. A new 7h Job then gets squeezed into those holes. Is it OK for a split Job to stop for several days and pick up again later?`,
    steps: [
      { what: `Ben's <i>Social post set</i> goes to peer review early. The 6h still planned for it on Tue 3 and Wed 4 are freed. Asha's QC block on it stays where it was. This <b>fits</b>, so nothing else moves.`,
        notice: `Ben now has 5h free on Tue 3 and 1h free on Wed 4.` },
      { what: `The Lead approves.` },
      { what: `A 7h <b>Award entry graphics</b> Job arrives for Ben, due Thu 12 Nov. It fits into free time without moving anything: 5h Tue 3, 1h Wed 4, then the last 1h on Tue 10, the next free hour he has. It is on time.`,
        notice: `On paper this is fine. In practice Ben starts it, puts it down for three working days (Thu 5, Fri 6, Mon 9), and finishes the last hour a week later.` },
      { what: `Rule switch: <i>a split Job must be contiguous</i>, meaning no gaps once it starts. Now it is placed as 6h Tue 10 and 1h Wed 11. It still fits without moving anything and is still on time.`,
        notice: `The cost is that it starts a week later and the holes on Tue 3 and Wed 4 stay empty.` },
      { what: `The Lead approves.` },
    ],
    decide: `<b>Q3:</b> may a split Job skip days (it uses up holes, but work gets fragmented), or must it be contiguous (tidier, but starts later and leaves gaps unused)?`,
  },
  interruption: {
    intro: `Ben's Monday is full. He logs a 1.5h <b>Interruption</b> (an ad hoc alert), so his capacity that day drops from 7h to 5.5h. This tests the smallest piece a Job can be cut into on one day.`,
    steps: [
      { what: `With the default <i>half hours</i>, Ben's Monday now holds 5.5h. Every Job of his shifts 1.5h later down the line: the Launch teaser, Social posts, Event banners and Recruitment video. His QC block on Asha's brochure splits into 0.5h on Wed 4 and 1.5h on Thu 5.`,
        notice: `Nothing is At-risk. The ripple stays mostly on Ben.` },
      { what: `Rule switch: <i>whole hours</i>. Ben can only use 5h of his 5.5h Monday, so half an hour is wasted. And because a reflow re-plans the whole team with the current rule, Jobs on Asha, Chitra, Elena, Farah and Hana get re-cut into whole hours too.`,
        notice: `Switching to whole hours doesn't just affect Ben. It re-sizes pieces right across the team.` },
      { what: `Rule switch: <i>any amount</i>. In this example the result is identical to half hours, because every number here already lands on a half hour. (QC blocks are always sized in half hours.) It would only differ with odd amounts, such as an Interruption of 1h 20m.` },
      { what: `Back to half hours. The same as step 1.` },
      { what: `The Lead approves.` },
    ],
    decide: `<b>Q2:</b> whole hours (simple, but wastes leftover time and re-sizes everyone), half hours, or any amount (no waste, but produces pieces nobody would plan by hand)?`,
  },
  qc: {
    intro: `A QC block is time reserved on the <b>Reviewer's</b> day. Should it be reserved from the start, or only once the Job actually reaches peer review? And how big should it be?`,
    steps: [
      { what: `Rule switch: <i>plan QC blocks only when a Job reaches peer review QC</i>. Nothing is pending, so nothing happens yet. The rule applies to the next change.` },
      { what: `Re-plan the team with that rule. Every QC block disappears, because no Job has reached peer review yet. All that freed time is filled with production, so almost every Job moves earlier.`,
        notice: `Reviewers now <i>look</i> free. For example, Ben's Wed 4 used to hold 6h of QC for others and now holds 6h of his own Event banners.` },
      { what: `The Lead approves.` },
      { what: `Asha's <i>Brand refresh brochure</i> reaches peer review. Only now does Ben get a 2h QC block for it, on Wed 4, the first gap he has. To make room, his own Event banners and Recruitment video move back. Asha's freed hours pull her Annual report and Sustainability report earlier.`,
        notice: `Ben's plan changes at short notice, which triggers a reflow. The QC block also takes the <i>brochure's</i> priority (due Fri 6), so it jumps ahead of Ben's own work.` },
      { what: `Rule switch: <i>QC block size entered by the Lead</i>. The brochure's QC block becomes the 1.5h the Lead typed in, instead of 15% of 12 Estimated hours (1.8h, rounded up to 2h). Ben gets back half an hour for his banners.`,
        notice: `The 15% rule is automatic. Lead-entered is more accurate, but the Lead has to enter a number for every Job.` },
      { what: `The Lead approves.` },
    ],
    decide: `<b>Q4:</b> reserve QC blocks from the start (Reviewers' time is protected, but blocked early) or only at peer review (more free time on paper, but short-notice changes)? Size them at 15% of Estimated hours, or have the Lead enter them?`,
  },
  surge: {
    intro: `Global is full and Business Optimization has spare time. A 16h <b>Board pack</b> lands on Asha, due Fri 6 Nov. The walkthrough widens who the proposal is allowed to give the Job to, one step at a time.`,
    steps: [
      { what: `Scope <i>reshuffle only</i>: everything stays with its own Designer. Asha's two earlier-deadline Jobs come first, so the board pack gets Wed 4 (0.5h), all of Thu 5 and Fri 6, and 1.5h on Mon 9. It finishes after its deadline, so it is <b>At-risk</b>. All her later work slides back.`,
        notice: `Reshuffling one Designer can't create hours that aren't there.` },
      { what: `Scope <i>same Division</i>. The Job needs the print skill, and it can't go to its own Reviewer (Chitra). In Global that leaves only Ben. Ben's version still finishes Mon 9, so it is still At-risk, and Ben's own Event banners and Recruitment video get pushed back.`,
        notice: `Staying inside the Division moves the problem around without solving it.` },
      { what: `Scope <i>any Division</i>. Gopal in Business Optimization has the print skill and a mostly empty week. He takes the board pack Mon 2 to Wed 4 and it is <b>on time</b>. Nothing is At-risk.`,
        notice: `The cost: Gopal's own Training poster and Dashboard icons move later (both still on time), and Chitra's QC of the board pack on Wed 4 shuffles her own decks.` },
      { what: `The Lead approves. The board pack now belongs to Gopal.` },
    ],
    decide: `<b>Q5:</b> may a Reflow proposal suggest moving Jobs to other Designers, and if so, only within the Division or across Divisions?`,
  },
  leave: {
    intro: `Asha is on emergency leave Mon 2 to Wed 4. This uses the rule already agreed: for each of her Jobs the Lead picks <b>Critical</b> (give it to someone else) or <b>Held</b> (pause it and flag the deadline for renegotiation). A deadline within 2 working days suggests Critical.`,
    steps: [
      { what: `Three of Asha's Jobs are affected. The <i>Q4 investor deck</i> (due Tue 3) is suggested Critical. The <i>brochure</i> (due Fri 6) and <i>Annual report</i> (due Fri 13) are suggested Held. Scope is <i>same Division</i>, but nobody in Global can take the investor deck: Ben lacks the presentation skill and Chitra is its Reviewer. So it waits for Asha and is <b>At-risk</b>.`,
        notice: `It isn't only Asha's own Jobs that suffer. She was due to QC Chitra's <i>Town hall deck</i> and Ben's <i>Social post set</i>. Those QC blocks wait for her, so both become At-risk. There is no rule yet for swapping the Reviewer.` },
      { what: `Scope <i>any Division</i>. Hana (M&A, presentation skill) takes the investor deck on Mon 2 and it is on time. Her own three Jobs shift a little.`,
        notice: `Still At-risk: the brochure (Held) and the Town hall deck (its Reviewer is away).` },
      { what: `The Lead overrides the suggestion and marks the <i>brochure</i> Critical too. Gopal takes it Mon 2 to Tue 3 and it is on time.`,
        notice: `Now only the Town hall deck is At-risk. Notice that the <i>Annual report</i> is still flagged Held for deadline renegotiation, even though it would make its Fri 13 deadline anyway once Asha is back.` },
      { what: `The Lead approves.` },
    ],
    decide: `Open points from this one: should Held only flag Jobs that would actually miss their deadline? And when a <i>Reviewer</i> is away, should the system suggest a different Reviewer?`,
  },
  rework: {
    intro: `Ben's <i>Social post set</i> goes to peer review, fails it, and needs 2h of <b>Rework</b>. Where should those 2h go?`,
    steps: [
      { what: `The post set reaches peer review. Its remaining production is removed and Asha's QC block stays. This fits.` },
      { what: `The Lead approves.` },
      { what: `It fails QC and comes back with 2h of Rework. With <i>queue by deadline</i>, the Rework is treated like any Job due Thu 5 and lands on Ben's Tue 3, after his Launch teaser (due Wed 4). Asha gets a fresh QC block on Tue 3, which shuffles her own brochure and Annual report.`,
        notice: `Rework creates a second QC block on the Reviewer, so it ripples onto two Designers.` },
      { what: `Rule switch: <i>Rework jumps to the front</i>. The Rework goes first on Mon 2, ahead of Ben's in-progress Launch teaser. Asha's new QC block also jumps to Mon 2, ahead of <b>her</b> in-progress Q4 investor deck, which spills 0.5h into Tue 3. Everything is still on time, but more Jobs move.`,
        notice: `"Front of the queue" applies to the Reviewer too, not just the Designer.` },
      { what: `Rule switch: <i>Rework is not planned</i>. The result is "fits" and nothing moves, because the 2h simply isn't on the schedule.`,
        notice: `This looks painless, but it hides the cost. The 2h will only show up later in Time entries, eating into slack nobody can see.` },
      { what: `The Lead approves.` },
    ],
    decide: `<b>Q6:</b> does Rework queue by deadline, jump to the front, or stay unplanned?`,
  },
  ripple: {
    intro: `<b>Decided:</b> a reflow should try not to touch or re-plan other Designers' work. This replays the 16h <b>Board pack</b> from walkthrough 5 with "any Division" allowed, first with the old behaviour and then with the decided one.`,
    steps: [
      { what: `Old behaviour: the whole team is re-planned. Gopal takes the board pack Mon 2 to Wed 4 and it is on time, but to make room his own Training poster and Dashboard icons move back two days. Farah's QC block moves with them, and Chitra's QC of the board pack on Wed 4 reshuffles her own decks.`,
        notice: `One urgent Job moves 8 Jobs. Most of them belong to people the change never landed on.` },
      { what: `Rule switch: <i>only re-plan the Designers the change touches</i>. Asha is the only one touched. Everyone else is frozen, so a Job given to someone else can only go into their <b>free time</b>. Farah has free time from Tue 3, so she takes the board pack Tue 3 to Thu 5, and Gopal's and Farah's own Jobs don't move at all.`,
        notice: `Chitra has no free time for the board pack's QC block on Thu 5. Rather than leave the Job At-risk, the planner pulls in <b>one</b> more Designer, Chitra, and her two decks shift (both still on time). The proposal says so and offers a way out: change the Reviewer to Gopal, who has the time.` },
      { what: `The Lead takes the suggestion and makes Gopal the Reviewer. Now <b>only the board pack moves</b>: Farah does it in her free time and Gopal QCs it on Thu 5 in his. Nobody else's day changes.`,
        notice: `The two decisions work together. Freezing other Designers keeps the ripple small, and changing the Reviewer removes what would otherwise leak through QC blocks.` },
      { what: `The Lead approves.` },
    ],
    decide: `Decided. To confirm: is pulling in one more Designer the right fallback when that's the only way to keep a Job on time, or should the Job stay At-risk until the Lead chooses?`,
  },
  reviewer: {
    intro: `<b>Decided:</b> the Lead can change a Job's Reviewer based on who is available. Asha is on emergency leave Mon 2 to Wed 4, as in walkthrough 6, but now with the decided ripple rule. She was due to QC other people's Jobs while she's away.`,
    steps: [
      { what: `The Q4 investor deck (Critical) goes to Gopal on Mon 2. Nobody had 6h free that day, so Gopal is pulled in and his Training poster and Dashboard icons shift by a day (both on time). Asha's QC blocks wait until she's back on Thu 5.`,
        notice: `For the <i>Town hall deck</i> (due Tue 3), waiting is too late, so it is At-risk. The proposal suggests <b>Farah</b>, who has the presentation Skill and 1.5h free on Tue 3. The Social post set's QC also waits, but Asha can still do it on time on Thu 5, so no change is suggested.` },
      { what: `The Lead changes the Town hall deck's Reviewer to Farah. Its QC block moves to Farah's free Tue 3 and it is on time. Nothing else on Farah's day changes.`,
        notice: `Only the brochure is still At-risk. It is Held, so its deadline is flagged for renegotiation anyway. Its QC with Ben lands on Tue 10, because Ben's own work isn't moved to make room.` },
      { what: `The Lead approves.` },
    ],
    decide: `Decided. To confirm: must a Reviewer have the Job's Skill (the prototype assumes yes)? Should a suggestion prefer the Designer's own Division (the prototype does)?`,
  },
  overtime: {
    intro: `<b>New:</b> on some ad hoc Jobs a Designer extends their shift. Those hours count as <b>Overtime</b>, which the company has to pay for. In the plan, Overtime adds to that day's Production capacity. The board pack lands on Asha again, and this time it must stay with her.`,
    steps: [
      { what: `With "reshuffle only", Asha gives the board pack Wed 4 (0.5h), all of Thu 5 and Fri 6, and 1.5h on Mon 9. That is after its Fri 6 deadline, so it is <b>At-risk</b>. Her later reports slide back, and the QC blocks she does for Ben and Chitra move later.` },
      { what: `The Lead approves 2h of Overtime for Asha on Thu 5, so her day holds 9h. The board pack now finishes on Fri 6 and Chitra QCs it the same day. It is <b>on time</b>. The 2h is recorded against Asha for payment.`,
        notice: `Chitra has to make room for the QC block on Fri 6, so she is pulled in. The proposal suggests Dev as Reviewer instead, which would leave her alone.` },
      { what: `The Lead approves. The Overtime is part of the approved schedule.` },
    ],
    decide: `Open: who approves Overtime (the Lead?), is there a daily or weekly cap, and should the proposal <i>suggest</i> Overtime when a Job is At-risk? Payment should use the Overtime hours a Designer actually logs in their Time entries, not the planned ones. Should Time entries have a separate Overtime line?`,
  },
};

// ---------------- replay the scenarios ----------------

interface Frame {
  label: string;
  kind: 'change' | 'rule' | 'decide' | 'reviewer' | 'overtime' | 'approve';
  rules: Policies;
  before: Schedule; // the current approved schedule at this point
  proposal: Proposal | null; // the pending proposal after this step, if any
}

function replay(sc: (typeof scenarios)[number]): { start: Schedule; startRules: Policies; frames: Frame[] } {
  let rules: Policies = { ...defaultPolicies, ...sc.rules };
  const startRules = rules;
  let current = initialSchedule(sampleTeam(), rules);
  const start = current;
  let pending: { change: Change; proposal: Proposal } | null = null;
  const frames: Frame[] = [];
  for (const step of sc.steps) {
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
    }
    frames.push({ label: step.label, kind: step.do, rules, before: current, proposal: pending?.proposal ?? null });
  }
  return { start, startRules, frames };
}

// ---------------- rendering ----------------

const esc = (t: string) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const dayLabel = (s: Schedule, d: number | null) => (d === null ? '–' : (s.calendar.days[d] ?? 'after the window'));
function hue(jobId: string) {
  let h = 0;
  for (const c of jobId) h = (h * 31 + c.charCodeAt(0)) % 360;
  return (h * 47) % 360;
}
const cellSig = (s: Schedule, designerId: string, d: number) =>
  s.allocations.filter((a) => a.designerId === designerId && a.day === d).map((a) => a.jobId + a.kind + a.hours).sort().join();

function cell(s: Schedule, atRisk: Set<string>, designerId: string, d: number, cls = ''): string {
  const cap = capacity(s, designerId, d);
  const xs = s.allocations.filter((a) => a.designerId === designerId && a.day === d);
  if (cap === 0 && !xs.length) {
    const why = (s.leave[designerId] ?? []).includes(d) ? 'Leave' : 'Regional holiday';
    return `<td class="cell off ${cls}">${why}</td>`;
  }
  const used = xs.reduce((t, a) => t + a.hours, 0);
  const int = s.interruptions[designerId]?.[d];
  const ot = overtimeOn(s, designerId, d);
  let h = `<td class="cell ${cls}"><div class="cap"><span>${fmt(used)} / ${fmt(cap)}h</span>${int ? `<span class="int">−${fmt(int)}h interruption</span>` : ''}${ot ? `<span class="ot">+${fmt(ot)}h overtime</span>` : ''}</div>`;
  for (const a of xs) {
    const j = jobOf(s, a.jobId);
    const hu = hue(a.jobId);
    const label = (a.kind === 'qc' ? 'QC: ' : '') + j.title;
    h += `<div class="chip ${a.kind === 'qc' ? 'qc' : ''} ${atRisk.has(a.jobId) ? 'atrisk' : ''}" title="${esc(label)}: ${fmt(a.hours)}h, due ${esc(dayLabel(s, j.deadline))}"
      style="background-color:hsl(${hu} 70% 93%);border-color:hsl(${hu} 55% 50%)">${fmt(a.hours)}h ${esc(label)}</div>`;
  }
  return h + '</td>';
}

const riskSet = (s: Schedule, p: Policies) => new Set(evaluate(s, s.allocations, p).filter((o) => o.atRisk).map((o) => o.jobId));

function fullGrid(s: Schedule, p: Policies): string {
  const risk = riskSet(s, p);
  let h = '<div class="scroll"><table class="grid"><thead><tr><th class="who">Designer</th>' +
    s.calendar.days.slice(0, DAYS_SHOWN).map((d, i) => `<th>${d}${i === s.today ? ' · today' : ''}</th>`).join('') + '</tr></thead><tbody>';
  for (const d of s.designers) {
    h += `<tr><td class="who"><b>${d.name}</b><div class="div">${d.division} · ${d.capacity}h/day</div></td>`;
    for (let i = 0; i < DAYS_SHOWN; i++) h += cell(s, risk, d.id, i);
    h += '</tr>';
  }
  return h + '</tbody></table></div>';
}

// Only the Designers and days that change, as a before row and an after row.
function diffGrid(before: Schedule, after: Schedule, p: Policies): string {
  const keys: [string, number][] = [];
  for (const d of after.designers)
    for (let i = 0; i < after.calendar.days.length; i++)
      if (cellSig(before, d.id, i) !== cellSig(after, d.id, i) || capacity(before, d.id, i) !== capacity(after, d.id, i)) keys.push([d.id, i]);
  if (!keys.length) return '';
  const who = after.designers.filter((d) => keys.some(([id]) => id === d.id));
  const lo = Math.min(...keys.map(([, i]) => i));
  const hi = Math.max(...keys.map(([, i]) => i));
  const days = Array.from({ length: hi - lo + 1 }, (_, k) => lo + k);
  const changed = new Set(keys.map(([id, i]) => id + '|' + i));
  const rb = riskSet(before, p);
  const ra = riskSet(after, p);
  let h = '<div class="scroll"><table class="grid diff"><thead><tr><th class="who">Designer</th><th></th>' +
    days.map((i) => `<th>${after.calendar.days[i]}</th>`).join('') + '</tr></thead><tbody>';
  for (const d of who) {
    h += `<tr class="before"><td class="who" rowspan="2"><b>${d.name}</b><div class="div">${d.division}</div></td><td class="tag">before</td>` +
      days.map((i) => cell(before, rb, d.id, i, changed.has(d.id + '|' + i) ? 'was' : 'same')).join('') + '</tr>';
    h += `<tr class="after"><td class="tag">after</td>` +
      days.map((i) => cell(after, ra, d.id, i, changed.has(d.id + '|' + i) ? 'changed' : 'same')).join('') + '</tr>';
  }
  return h + '</tbody></table></div>';
}

function proposalBlock(f: Frame): string {
  const p = f.proposal!;
  const s = p.schedule;
  const name = (id: string) => designerOf(s, id).name;
  const movedOn = new Set<string>();
  for (const a of [...f.before.allocations, ...s.allocations])
    if (cellSig(f.before, a.designerId, a.day) !== cellSig(s, a.designerId, a.day)) movedOn.add(a.designerId);
  const risky = p.outcomes.filter((o) => o.atRisk);

  let h = p.kind === 'fits'
    ? `<div class="result fits"><b>Result: fits.</b> The new work goes into free time; nothing already planned moves.</div>`
    : `<div class="result reflow"><b>Result: Reflow proposal.</b> ${p.changes.length} Job${p.changes.length === 1 ? '' : 's'} would move, on ${movedOn.size} Designer${movedOn.size === 1 ? '' : 's'}. Nothing changes until the Lead approves.</div>`;
  h += risky.length
    ? `<div class="result risk"><b>At-risk:</b> ${risky.map((o) => `${esc(jobOf(s, o.jobId).title)} (due ${dayLabel(s, jobOf(s, o.jobId).deadline)}; ${esc(o.reasons.join('; '))})`).join(' · ')}</div>`
    : `<div class="result ok"><b>At-risk:</b> none. Every Job still makes its deadline.</div>`;
  if (p.leaveDecisions.length) {
    h += '<div class="leave"><b>Lead decisions on Asha\'s Jobs:</b> ' + p.leaveDecisions.map((d) =>
      `${esc(jobOf(s, d.jobId).title)}: suggested <i>${d.suggested}</i>, chosen <b>${d.decision}</b>`).join(' · ') + '</div>';
  }
  if (p.reviewerSuggestions.length) {
    h += '<div class="leave"><b>Change the Reviewer?</b> ' + p.reviewerSuggestions.map((r) =>
      `${esc(jobOf(s, r.jobId).title)}: ${name(r.from)} can't QC it without moving work or missing the deadline; ` +
      (r.to ? `suggest <b>${name(r.to)}</b> (QC done ${dayLabel(s, r.qcFinish)})` : 'no one with the Skill has time')).join(' · ') + '</div>';
  }
  const ot = Object.entries(overtimeTotals(s));
  if (ot.length) h += '<div class="leave"><b>Overtime for payment:</b> ' + ot.map(([id, hrs]) => `${name(id)} ${fmt(hrs)}h`).join(' · ') + '</div>';
  if (p.notes.length) h += '<ul class="notes">' + p.notes.map((n) => `<li>${esc(n)}</li>`).join('') + '</ul>';

  const grid = diffGrid(f.before, s, f.rules);
  if (grid) h += `<div class="sub">What changes on the schedule <span class="muted">(only the Designers and days that change; yellow = different after)</span></div>${grid}`;

  if (p.changes.length) {
    const rows = p.changes.map((c) => {
      const re = (c.reassigned ? ` <span class="moved">→ moved from ${name(c.reassigned.from)} to ${name(c.reassigned.to)}</span>` : '') +
        (c.reviewer ? ` <span class="moved">→ Reviewer ${name(c.reviewer.from)} to ${name(c.reviewer.to)}</span>` : '');
      return `<tr><td><b>${esc(jobOf(s, c.jobId).title)}</b>${re}</td><td class="muted">${esc(c.before)}</td><td>${esc(c.after)}</td></tr>`;
    }).join('');
    h += `<details><summary>Job by Job: before and after (${p.changes.length})</summary><table class="changes"><thead><tr><th>Job</th><th>Before</th><th>After</th></tr></thead><tbody>${rows}</tbody></table></details>`;
  }
  return h;
}

const KIND = {
  change: ['Something happens', 'k-change'], rule: ['Rule switch', 'k-rule'], decide: ['Lead decision', 'k-decide'],
  reviewer: ['Lead changes Reviewer', 'k-decide'], overtime: ['Lead approves Overtime', 'k-decide'], approve: ['Lead approves', 'k-approve'],
} as const;

function chapter(sc: (typeof scenarios)[number], n: number): string {
  const story = stories[sc.id];
  const { frames } = replay(sc);
  let h = `<section class="chapter" id="${sc.id}"><div class="chapnum">Walkthrough ${n} of ${scenarios.length}</div><h2>${esc(sc.title)}</h2>
    <div class="q">${esc(sc.question)}</div><p class="intro">${story.intro}</p>`;
  frames.forEach((f, i) => {
    const [kindLabel, kindCls] = KIND[f.kind];
    const st = story.steps[i];
    h += `<div class="step"><div class="stephead"><span class="num">${i + 1}</span><span class="kind ${kindCls}">${kindLabel}</span><span class="label">${esc(f.label)}</span></div>`;
    h += `<p>${st.what}</p>`;
    if (st.notice) h += `<div class="notice"><b>What to notice:</b> ${st.notice}</div>`;
    if (f.proposal && f.kind !== 'approve') h += proposalBlock(f);
    h += '</div>';
  });
  h += `<div class="decide"><b>What you decide:</b> ${story.decide}</div></section>`;
  return h;
}

const RULE_TEXT: [string, string, string][] = [
  ['Q1', 'Priority order and pre-emption', 'Earliest deadline first · in-progress Jobs are finished first'],
  ['Q2', 'Smallest piece of a Job on one day', 'Half hours'],
  ['Q3', 'May a split Job skip days?', 'Yes, it may skip days'],
  ['Q4', 'When and how big is a QC block?', 'Planned from the start · 15% of Estimated hours'],
  ['Q5', 'Who a proposal may move Jobs to', 'Same Division'],
  ['Q6', 'How Rework re-enters the schedule', 'Queued by deadline'],
];

function page(): string {
  const base = initialSchedule(sampleTeam(), defaultPolicies);
  const toc = scenarios.map((sc, i) => `<li><a href="#${sc.id}">${i + 1}. ${esc(sc.title)}</a> <span class="muted">${esc(sc.question)}</span></li>`).join('');
  return `<!doctype html>
<!-- PROTOTYPE: generated by walkthrough.prototype.ts. Don't edit by hand. -->
<html lang="en"><head><meta charset="utf-8"><title>ONEBET 360 · Reflow prototype, explained step by step</title>
<style>
  :root { --accent:#3b5bdb; --accent-soft:#edf2ff; --ink:#1f2430; --muted:#6b7280; --line:#e5e7eb; --risk:#c92a2a; }
  * { box-sizing:border-box; }
  body { margin:0; font:15px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif; color:var(--ink); background:#fafafa; }
  .wrap { max-width:1180px; margin:0 auto; padding:28px 28px 80px; }
  h1 { font-size:26px; margin:0 0 6px; }
  h2 { font-size:22px; margin:4px 0 2px; }
  h3 { font-size:17px; margin:28px 0 8px; }
  .lede { font-size:16px; color:#374151; max-width:820px; }
  .card { background:#fff; border:1px solid var(--line); border-radius:12px; padding:18px 22px; margin:18px 0; }
  .muted { color:var(--muted); }
  ol.flow { padding-left:20px; } ol.flow li { margin:4px 0; }
  table.plain { border-collapse:collapse; font-size:14px; } table.plain td, table.plain th { text-align:left; padding:5px 12px 5px 0; border-bottom:1px solid var(--line); vertical-align:top; }
  .legend { display:flex; flex-wrap:wrap; gap:14px; align-items:center; font-size:13px; }
  .chapter { background:#fff; border:1px solid var(--line); border-radius:14px; padding:22px 26px; margin:34px 0; }
  .chapnum { font-size:12px; text-transform:uppercase; letter-spacing:.08em; color:var(--muted); }
  .q { color:var(--accent); font-weight:600; font-size:14px; }
  .intro { font-size:15.5px; }
  .step { border-left:3px solid var(--line); padding:4px 0 4px 18px; margin:22px 0; }
  .stephead { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
  .num { display:inline-flex; width:26px; height:26px; border-radius:50%; background:var(--ink); color:#fff; align-items:center; justify-content:center; font-size:13px; font-weight:600; }
  .kind { font-size:11px; text-transform:uppercase; letter-spacing:.06em; padding:2px 8px; border-radius:99px; }
  .k-change { background:#fff4e6; color:#d9480f; } .k-rule { background:var(--accent-soft); color:var(--accent); }
  .k-decide { background:#f3f0ff; color:#6741d9; } .k-approve { background:#ebfbee; color:#2b8a3e; }
  .stephead .label { font-weight:600; }
  .step p { margin:8px 0; max-width:880px; }
  .notice { background:#fff9db; border-radius:8px; padding:8px 12px; margin:8px 0; max-width:880px; }
  .result { border-radius:8px; padding:6px 12px; margin:6px 0; font-size:14px; }
  .result.fits { background:#f4fdf5; border:1px solid #b2f2bb; } .result.reflow { background:var(--accent-soft); border:1px solid #bac8ff; }
  .result.risk { background:#fff5f5; border:1px solid #ffc9c9; color:var(--risk); } .result.ok { background:#f8f9fa; border:1px solid var(--line); }
  .leave { font-size:14px; margin:6px 0; } ul.notes { font-size:13.5px; color:#374151; margin:6px 0; }
  .sub { font-weight:600; font-size:14px; margin:12px 0 4px; }
  .decide { margin-top:18px; background:#f8f9fa; border:1px dashed #adb5bd; border-radius:10px; padding:12px 16px; }
  .scroll { overflow-x:auto; }
  table.grid { border-collapse:separate; border-spacing:0; font-size:11.5px; line-height:1.35; }
  table.grid th, table.grid td { border-right:1px solid var(--line); border-bottom:1px solid var(--line); vertical-align:top; }
  table.grid th { background:#fff; font-weight:600; padding:5px; white-space:nowrap; }
  table.grid .who { position:sticky; left:0; background:#fff; z-index:1; text-align:left; min-width:120px; padding:5px 8px; }
  table.grid .who .div { color:var(--muted); font-size:11px; }
  table.grid td.tag { font-size:10.5px; text-transform:uppercase; color:var(--muted); padding:5px; }
  table.grid tr.after td { border-bottom:2px solid #ced4da; }
  table.grid td.cell { width:118px; min-width:118px; max-width:118px; padding:3px; background:#fff; }
  table.grid td.cell.same { opacity:.45; }
  table.grid td.cell.changed { background:#fff9db; box-shadow:inset 0 0 0 2px #fab005; }
  table.grid td.cell.off { background:repeating-linear-gradient(45deg,#f3f4f6,#f3f4f6 6px,#fff 6px,#fff 12px); color:var(--muted); text-align:center; }
  .cap { color:var(--muted); font-size:10.5px; display:flex; justify-content:space-between; gap:4px; } .cap .int { color:#e8590c; } .cap .ot { color:#2b8a3e; }
  .chip { border-radius:4px; padding:1px 4px; margin-top:2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; border-left:4px solid; }
  .chip.qc { background-image:repeating-linear-gradient(135deg,transparent,transparent 4px,rgba(255,255,255,.7) 4px,rgba(255,255,255,.7) 8px); font-style:italic; }
  .chip.atrisk { outline:1.5px solid var(--risk); }
  details { margin-top:10px; } summary { cursor:pointer; color:var(--accent); font-size:14px; }
  table.changes { border-collapse:collapse; font-size:13px; margin-top:6px; } table.changes td, table.changes th { text-align:left; padding:4px 12px 4px 0; border-bottom:1px solid var(--line); vertical-align:top; }
  .moved { color:#6741d9; font-weight:600; }
  nav ol { columns:2; padding-left:20px; } nav li { margin:3px 0; }
  a { color:var(--accent); }
</style></head><body><div class="wrap">

<h1>The reflow prototype, explained step by step</h1>
<p class="lede">The clickable demo (<code>reflow-demo.prototype.html</code>) packs everything onto one screen. This page replays the same ${scenarios.length} walkthroughs from top to bottom and explains each step in plain words. Nothing here is clickable apart from a few "show more" toggles. Every grid and number was produced by the prototype's own planning code.</p>

<nav class="card"><b>On this page</b><ol><li><a href="#basics">The idea in one minute</a></li><li><a href="#reading">How to read a schedule grid</a></li><li><a href="#team">The starting week</a></li><li><a href="#rules">The six open questions</a></li>${toc}<li><a href="#summary">Summary: what you need to decide</a></li></ol></nav>

<div class="card" id="basics"><h3 style="margin-top:0">1. The idea in one minute</h3>
<ol class="flow">
  <li>Each <b>Designer</b> has a number of production hours per working day (their <b>Production capacity</b>: 7h, or 6h for Chitra). It is 0 on leave days and regional holidays.</li>
  <li>Each <b>Job</b> needs some hours and has a deadline. The planner spreads those hours across days, starting as soon as possible, so a 12h Job might become 7h on Monday and 5h on Tuesday. That is <b>day-splitting</b>.</li>
  <li>When production is finished, someone else checks it. That check is a <b>QC block</b>, and it uses the <b>Reviewer's</b> hours, not the Designer's.</li>
  <li>Then something happens: an urgent Job, an Interruption, leave, a failed QC.</li>
  <li>The system first tries to put the new work into free time. If that works, the result is <b>"fits"</b>.</li>
  <li>If it doesn't fit, the system re-plans and shows a <b>Reflow proposal</b>, a list of what would move. <b>Nothing moves until the Lead approves.</b></li>
  <li><b>Deadlines never move.</b> A Job that can't finish in time is marked <b>At-risk</b>.</li>
</ol>
<p>The open questions are about the details: what goes first, how small a piece can be, whether pieces may have gaps, and so on. Each walkthrough flips one of those rules so you can see the difference.</p></div>

<div class="card" id="reading"><h3 style="margin-top:0">2. How to read a schedule grid</h3>
<p>Each row is a Designer and each column is a working day. In each cell:</p>
<div class="legend">
  <span><span class="muted">7 / 7h</span> = hours used / hours available that day</span>
  <span class="chip" style="display:inline-block;background:hsl(200 70% 93%);border-color:hsl(200 55% 50%)">6h Q4 investor deck</span> = production work
  <span class="chip qc" style="display:inline-block;background:hsl(30 70% 93%);border-color:hsl(30 55% 50%)">2h QC: Town hall deck</span> = a QC block (reviewing someone else's Job)
  <span class="chip atrisk" style="display:inline-block;background:#fff">At-risk Job</span> = red outline
</div>
<p>Inside a walkthrough, each Designer who is affected gets two rows: <b>before</b> (the approved schedule) and <b>after</b> (the proposal). Cells that change are <span style="background:#fff9db;box-shadow:inset 0 0 0 2px #fab005;padding:0 4px">yellow</span>. Cells that don't change are faded. Hover over a chip to see its deadline.</p></div>

<div class="card" id="team"><h3 style="margin-top:0">3. The starting week</h3>
<p>The team is made up: 8 Designers in 4 Divisions, with 23 Jobs. Today is <b>Mon 2 Nov 2026</b>. Notice the pattern before you read on:</p>
<ul>
  <li><b>Global</b> (Asha, Ben, Chitra) is full almost every day. Most surprises land here.</li>
  <li><b>Business Optimization</b> (Farah, Gopal) and <b>M&amp;A</b> (Hana) are mostly empty after Tuesday.</li>
  <li>Designers QC each other's work. Asha reviews Chitra's and Ben's Jobs, Chitra reviews Asha's, and so on. That is why one change can ripple across several people.</li>
  <li>The South office (Chitra, Dev, Farah, Hana) has a regional holiday on Tue 10 Nov.</li>
</ul>
${fullGrid(base, defaultPolicies)}
<p class="muted">Every walkthrough starts again from this exact week.</p></div>

<div class="card" id="rules"><h3 style="margin-top:0">4. The six open questions (and what the prototype uses by default)</h3>
<table class="plain"><thead><tr><th></th><th>Question</th><th>Default in the prototype</th></tr></thead><tbody>
${RULE_TEXT.map(([q, t, d]) => `<tr><td><b>${q}</b></td><td>${t}</td><td class="muted">${d}</td></tr>`).join('')}
</tbody></table>
<p>The defaults are only a starting point, not recommendations. Each walkthrough switches one of them so you can compare.</p>
<p><b>Already decided</b> (walkthroughs 8 to 10): a reflow tries not to touch other Designers' work; the Lead can change a Reviewer based on availability; and Overtime extends a Designer's day and is recorded for payment. Walkthroughs 1 to 7 still use the old "re-plan everyone" behaviour, so their numbers match what you saw before.</p></div>

${scenarios.map((sc, i) => chapter(sc, i + 1)).join('\n')}

<div class="card" id="summary"><h3 style="margin-top:0">Summary: what you need to decide</h3>
<table class="plain"><thead><tr><th></th><th>Question</th><th>What the walkthrough showed</th></tr></thead><tbody>
<tr><td><b>Q1</b></td><td>Priority, and may urgent work pre-empt a Job in progress?</td><td>"Urgent first" finishes the urgent Job sooner but moves more. Pre-emption can make <i>another</i> Designer's Job At-risk, through QC blocks.</td></tr>
<tr><td><b>Q2</b></td><td>Split granularity</td><td>Whole hours waste leftover time and re-cut the whole team. Half hours and any amount were identical in this example.</td></tr>
<tr><td><b>Q3</b></td><td>May a split Job skip days?</td><td>Skipping uses up holes but fragments work (1h left for a week later). Contiguous is tidy but starts a week later.</td></tr>
<tr><td><b>Q4</b></td><td>When and how big is a QC block?</td><td>Planning QC only at peer review makes Reviewers look free, then changes their day at short notice.</td></tr>
<tr><td><b>Q5</b></td><td>Reshuffle one Designer, or move Jobs across Divisions?</td><td>Only "any Division" rescued the board pack, at a small cost to Gopal's own Jobs.</td></tr>
<tr><td><b>Q6</b></td><td>How does Rework re-enter?</td><td>"Front" also jumps the Reviewer's queue. "Not planned" always fits, which hides the cost.</td></tr>
</tbody></table>
<h3>Decided since</h3>
<ul>
  <li><b>Ripple size.</b> A reflow tries not to touch other Designers' work. It pulls in one more Designer only if that's the only way to keep a Job on time (walkthrough 8).</li>
  <li><b>Reviewer availability.</b> The Lead can change a Job's Reviewer. Proposals suggest one when a QC block would be late or would push the Reviewer's own work (walkthrough 9).</li>
  <li><b>Overtime.</b> An extended shift on an ad hoc Job is Overtime. It adds to that day's capacity and is recorded for payment (walkthrough 10).</li>
</ul>
<h3>Other things the prototype surfaced</h3>
<ul>
  <li><b>Held flags too much.</b> The Annual report was flagged for renegotiation even though it would still make its deadline.</li>
  <li><b>As soon as possible.</b> Everything is planned as early as it can be, so all the slack sits at the end and almost any near-term urgent Job triggers a reflow. Is that how the Leads want to plan?</li>
</ul>
<p>Answers go in the table at the bottom of <code>prototype/reflow/README.md</code>.</p></div>

</div></body></html>
`;
}

writeFileSync(`${import.meta.dirname}/walkthrough.prototype.html`, page());
console.log('Wrote prototype/reflow/walkthrough.prototype.html');
