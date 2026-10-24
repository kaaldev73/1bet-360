# Spec: Capacity timeline and Reflow proposals (Design pilot)

Status: ready-for-agent

Primary sources: the `prototype/reflow` branch (never merge it), `docs/handoffs/0002-reflow-prototype-answers.md`, ADR 0001.

## Problem Statement

The Leads of the Design Capability plan their Designers' work in monday.com and Excel. Neither can split a Job across days. Neither counts a QC block against the Reviewer's Production capacity rather than the producing Designer's. Neither can re-plan a Designer's week when urgent work arrives, when an Interruption eats into a day, or when someone goes on emergency leave. Today a Lead does all of this by hand. They find out too late that a Job won't make its deadline. They re-plan more of the team than they need to, so Designers' days keep changing under them. They have no clear record of who worked Overtime to rescue an ad hoc Job, so Overtime is hard to pay correctly.

## Solution

Inside the ONEBET 360 model-driven app, a capacity timeline shows each Designer's working days: their Production capacity and the Jobs and QC blocks planned on each day, with Jobs split across days where needed. When something changes, the system first tries to fit the change without moving anything. If that fails, it builds a **Reflow proposal**. The proposal is a suggested rescheduling that touches as few Designers as possible, never moves a deadline, flags At-risk Jobs, suggests a new Reviewer or a new Designer where that would help, and totals any Overtime. Changes include an urgent Job, an Interruption, a regional public holiday, emergency leave, Rework, a Job reaching peer review QC, a Reviewer change, or approved Overtime. Nothing moves until the Lead approves the proposal. Leads control the planning rules through a settings surface: priority order, pre-emption, split granularity, contiguity, QC block timing and size, reassignment scope, and Rework handling.

## User Stories

### Seeing capacity

1. As a Lead, I want to see every Designer in my Division as a row of working days, so that I can see at a glance who is full and who has free time.
2. As a Lead, I want each day to show the Designer's Production capacity (7h by default, configurable per Designer), so that I plan against real available hours.
3. As a Lead, I want leave days and regional public holidays for the Designer's office to show zero capacity, so that no work is planned on them.
4. As a Lead, I want logged Interruptions to reduce that day's capacity, so that the plan reflects time that was actually lost.
5. As a Lead, I want approved Overtime to add to that day's capacity and show as Overtime, not as normal capacity, so that I can tell extended shifts apart from ordinary days.
6. As a Lead, I want each day to show the Jobs and QC blocks planned on it, with hours, so that I can see how the day is used.
7. As a Lead, I want a Job split across several days to show as linked pieces, so that I can follow one Job through the week.
8. As a Lead, I want QC blocks to show on the Reviewer's row, labelled with the Job they belong to, so that review time is counted against the right person.
9. As a Lead, I want At-risk Jobs clearly marked, with the reason (production late, or QC block late), so that I know which deadlines are in danger and why.
10. As a Lead, I want to see Utilization for each Designer and for my Division, so that I can spot overload and idle time.
11. As a Program Coordinator, I want to see the timelines of all four Divisions, so that I can see where Global is surging and who in another Division has spare time.
12. As a Designer, I want to see my own planned days, so that I know what I'm working on and when my QC blocks fall.

### Changes that may trigger a reflow

13. As a Lead, when I add an urgent Job, I want the system to try to fit it into free time first, so that nobody's existing plan moves if it doesn't need to.
14. As a Lead, when a change fits without moving anything, I want to just confirm it, so that small changes don't create a heavy approval step.
15. As a Lead, when a change doesn't fit, I want a Reflow proposal instead of an automatic reschedule, so that I stay in control of my team's plan.
16. As a Lead, when a Designer logs an Interruption, I want the system to check whether that day's work still fits and propose a reflow if not, so that the plan stays honest.
17. As a Lead, when a regional public holiday is added for an office, I want every affected Designer's plan re-checked, so that holidays don't silently break deadlines.
18. As a Lead, when a Job reaches peer review QC, I want its QC block placed (or confirmed) on the Reviewer, so that review time is planned.
19. As a Lead, when a Job fails peer review QC or lead review, I want to enter the Rework hours and have them re-enter the schedule on the same Designer, so that Rework is planned rather than hidden.
20. As a Lead, I want a Rework Job to get a new QC block on its Reviewer, so that the second review is planned too.

### Reflow proposals

21. As a Lead, I want a proposal to re-plan only the Designers the change lands on, leaving everyone else's work where it is, so that Designers' days don't keep changing under them.
22. As a Lead, when a reassigned Job or a moved QC block lands on another Designer, I want it placed in their free time without disturbing their own work, so that helping out doesn't cost them their plan.
23. As a Lead, when leaving other Designers frozen would leave a Job At-risk, I want the proposal to say which extra Designer it pulled in and why, so that I understand every ripple.
24. As a Lead, I want the proposal to show each changed Job's plan before and after, so that I can judge the proposal quickly.
25. As a Lead, I want the proposal to list which Jobs it reassigns to another Designer, so that I can see who takes what.
26. As a Lead, I want the proposal to list which Jobs are still At-risk after the reflow, so that I know which Stakeholders to talk to.
27. As a Lead, I want deadlines never to move automatically, so that every deadline change is a deliberate conversation with the Stakeholder.
28. As a Lead, I want to approve a proposal in one action, so that the whole new plan takes effect together.
29. As a Lead, I want to reject a proposal and leave the plan unchanged, so that I can handle the situation another way.
30. As a Lead, I want the proposal to include a plain-English note for each notable effect (who was pulled in, Overtime added, Reviewer suggested), so that I don't have to reverse-engineer what it did.
31. As a Lead, I want only Designers who have the Job's Skill and are not its Reviewer to be suggested for a reassignment, so that suggestions are always workable.
32. As a Lead, I want in-progress Jobs to stay with their Designer unless I mark them Critical, so that half-done work isn't shuffled around.
33. As a Designer, I want to be told when an approved reflow changes my plan, so that I'm not surprised by it.
34. As a Lead, I want every approved proposal recorded in the audit log, with who approved it and what changed, so that planning decisions are traceable for Governance.

### Changing the Reviewer

35. As a Lead, I want to change a Job's Reviewer at any time, on its own or as part of a pending change, so that I can work around an unavailable Reviewer.
36. As a Lead, when I change a Reviewer, I want only that Job's QC block to move, so that nobody else's plan is disturbed.
37. As a Lead, I want the proposal to suggest a new Reviewer when a QC block would finish after the deadline, so that a Job isn't At-risk only because of review time.
38. As a Lead, I want the proposal to suggest a new Reviewer when a QC block forced the current Reviewer's own work to move, so that I can avoid the ripple.
39. As a Lead, I want a suggested Reviewer to have the Job's Skill, not be the Job's Designer, be able to fit the QC block in free time before the deadline, and come from the Designer's own Division where possible, so that the suggestion actually works.
40. As a Lead, I want the proposal to tell me when no one can take the QC block in time, so that I know it needs another fix.
41. As a Lead, when no one can take a Critical Job, I want the proposal to tell me if changing that Job's Reviewer would free someone to take it, so that I can see the way out.

### Emergency leave

42. As a Lead, when I record emergency leave for a Designer, I want to see every Job affected by it, so that I can decide what happens to each.
43. As a Lead, I want each affected Job to come with a suggestion of Critical (deadline within 2 working days of the leave starting) or Held, so that I decide faster.
44. As a Lead, I want to override each suggestion, so that the decision stays mine.
45. As a Lead, I want Critical Jobs offered to other suitable Designers within the allowed scope, so that urgent work keeps moving.
46. As a Lead, I want Held Jobs paused until the Designer returns, with nothing planned before then, so that they resume cleanly.
47. As a Lead, I want Held Jobs flagged for deadline renegotiation with the Stakeholder, so that I know which conversations to have.
48. As a Lead, I want the QC blocks the absent Designer was due to do to show as needing another Reviewer, so that other Designers' Jobs don't stall.

### Overtime

49. As a Lead, I want to approve Overtime hours for a Designer on a specific day, so that an ad hoc Job can be rescued with an extended shift.
50. As a Lead, I want approved Overtime to be used when re-planning that Designer's days, so that the extra hours actually go towards the At-risk Job.
51. As a Lead, I want the proposal to total Overtime per Designer, so that I see the cost before approving.
52. As a Designer, I want to log my actual Overtime hours in my Time entry, so that I'm paid for what I actually worked.
53. As a payroll or HR contact, I want a report of actual Overtime hours per Designer per day, so that Overtime can be paid.

### Settings

54. As a Lead, I want to choose the priority order (earliest deadline first, or keep the current order with urgent Jobs at the front), so that reflows match how my Division works.
55. As a Lead, I want to choose whether urgent work may pre-empt an in-progress Job, so that I control how disruptive urgent Jobs are.
56. As a Lead, I want to choose the split granularity (half hours, whole hours, or any amount), so that planned pieces are sizes people actually plan.
57. As a Lead, I want to choose whether a split Job may skip days or must be contiguous, so that Jobs aren't scattered across the window unless I allow it.
58. As a Lead, I want to choose when QC blocks are planned (up front, or only when the Job reaches peer review QC), so that Reviewer time is planned the way I prefer.
59. As a Lead, I want to choose how big a QC block is (15% of Estimated hours rounded up to 0.5h, or entered by me per Job), so that review time is realistic.
60. As a Lead, I want to choose who a proposal may move Jobs to (same Division, reshuffle only, or any Division), so that cross-Division balancing happens only when I allow it.
61. As a Lead, I want to choose how Rework re-enters the plan (queued by deadline, jumping to the front, or not planned), so that Rework is handled the way my Division prefers.
62. As a Lead, I want sensible defaults for every setting, so that the timeline works before I tune anything.
63. As a Lead, I want to see which settings produced a proposal, so that I understand why it looks the way it does.

## Implementation Decisions

### Architecture

- Per ADR 0001, the capacity timeline is a PCF code component (TypeScript/React) inside the ONEBET 360 model-driven app on Dataverse. It is the only significant custom code. Everything around it (forms, approvals, notifications, audit, reports) uses Power Platform's low-code features.
- The component is split into three modules:
  1. **Planning engine** (deep module, pure). It has no Dataverse, no React, no clock and no I/O. Its one main entry point is `proposeReflow(schedule, change, settings) → proposal`, along with a few small queries: the affected Jobs for a leave, the suggested leave decision, the QC block size for a Job, and Overtime totals. Every rule in this spec lives here. The prototype on `prototype/reflow` is its behavioural reference. Rewrite it; don't lift the prototype code.
  2. **Dataverse adapter** (thin). It loads Designers, Jobs, leave, holidays, Interruptions, Overtime approvals, existing planned allocations and settings into a `Schedule`. On approval it writes the proposal's schedule back. It holds no planning logic.
  3. **Timeline UI** (React). It renders the schedule and proposals, collects changes from the Lead, and shows the before/after and notes. It holds no planning logic.

### Planning rules (decided)

- Days are working days only. Capacity for a Designer on a day = Production capacity − Interruptions + approved Overtime, and is 0 on leave days and on holidays for the Designer's office.
- Production is planned on the Job's Designer. The QC block is planned on the Job's Reviewer, starting no earlier than the day production finishes.
- A Job is At-risk when its production or its QC block finishes after its deadline. Deadlines never move.
- **Fit first.** A change is first tried without moving anything already planned. If it fits with no new At-risk Job, the result is a `fits` proposal, which the Lead confirms. Otherwise the result is a `reflow` proposal.
- **Touched-only ripple.** Only the Designers the change lands on are re-planned. Everyone else's allocations are frozen. Reassigned Jobs and moved QC blocks go into the frozen Designers' free time. If that would leave a Job At-risk, the engine pulls in one more Designer at a time, and the proposal names who and why. (This fallback is provisional; see Further Notes.)
- **Reassignment.** A Job may go to another Designer only if that Designer has the Job's Skill and isn't its Reviewer, the move is within the reassignment-scope setting, and the move reduces At-risk Jobs or lateness. In-progress Jobs move only when marked Critical.
- **Reviewer change.** The Lead may change any Job's Reviewer, alone or alongside another change. Only that Job's QC block moves. The engine suggests a Reviewer when a QC block would be late or forced the current Reviewer's own work to move. A suggested Reviewer has the Job's Skill, isn't its Designer, fits the QC block in free time before the deadline, and comes from the Designer's Division where possible. When no one can take a Critical Job, the proposal says whether changing that Job's Reviewer would free someone to take it.
- **Emergency leave.** The affected Jobs are the absent Designer's active Jobs with production planned inside the leave, or with a deadline inside it. The suggested decision is Critical if the deadline is within 2 working days of the leave starting, otherwise Held. Critical Jobs are offered for reassignment. Held Jobs get nothing planned before the Designer returns and are flagged for deadline renegotiation.
- **Overtime.** The Lead approves Overtime hours per Designer per day. Approved Overtime adds to that day's capacity, is used in planning, and the proposal totals it per Designer. Planned Overtime is for planning only. Pay uses actual Overtime logged in Time entries.
- Nothing is written to Dataverse until the Lead approves. Approval replaces the planned allocations of every Designer the proposal changed, all in one operation.

### Engine interface (type shapes trimmed from the prototype)

Settings. Defaults are shown first. `ripple` is not a setting: it is always touched-only.

```ts
interface PlanningSettings {
  priority: 'deadline' | 'keep-order';           // earliest deadline first · keep order, urgent to the front
  preemptInProgress: boolean;                    // false · true
  step: 0.5 | 1 | 0;                             // half hours · whole hours · any amount
  contiguous: boolean;                           // false (may skip days) · true
  qcWhen: 'up-front' | 'at-peer-review';
  qcSize: 'fraction' | 'lead-entered';           // fraction = 15% of Estimated hours, rounded up to 0.5h
  scope: 'division' | 'designer' | 'any-division'; // same Division · reshuffle only · any Division
  rework: 'queue' | 'front' | 'unplanned';
}
```

Changes. Any change can also carry Reviewer changes and Overtime approved alongside it.

```ts
type Change = (
  | { type: 'replan' }
  | { type: 'urgent-job'; job: Job }
  | { type: 'interruption'; designerId; day; hours }
  | { type: 'overtime'; designerId; day; hours }
  | { type: 'holiday'; office; day }
  | { type: 'leave'; designerId; from; to; decisions?: Record<jobId, 'critical' | 'held'> }
  | { type: 'rework'; jobId; hours }
  | { type: 'peer-review'; jobId }
  | { type: 'change-reviewer'; jobId; reviewerId }
) & { reviewers?: Record<jobId, reviewerId>; overtime?: Overtime[] };
```

Proposal:

```ts
interface Proposal {
  kind: 'fits' | 'reflow';
  schedule: Schedule;               // becomes current on approval
  outcomes: JobOutcome[];           // per Job: finish, qcFinish, atRisk + reasons, held, pieces, skippedDays
  changes: JobChange[];             // before/after per changed Job, reassignments, Reviewer changes
  leaveDecisions: { jobId; suggested; decision }[];
  reviewerSuggestions: { jobId; from; to: string | null; qcFinish }[];
  pulledIn: { designerId; forJobs: jobId[] }[];
  overtimeTotals: Record<designerId, hours>;
  notes: string[];                  // plain-English explanations for the Lead
}
```

`Schedule` holds the working-day calendar with holidays per office; Designers (Division, office, Production capacity, Skills); Jobs (Designer, Reviewer, Skill, Estimated hours, remaining hours, deadline, status, QC block hours, urgent/Rework/Held markers); leave; Interruptions; approved Overtime; and allocations (Job, Designer, day, hours, `production | qc`).

### Dataverse schema (new or changed)

- **Designer**: Production capacity (default 7), Division, office (for regional holidays), Skills (many-to-many with Skill).
- **Job**: Designer, Reviewer, Job type, required Skill, Estimated hours, remaining hours, deadline, status, QC block hours (when Lead-entered), urgent flag, Held flag with a renegotiation flag, Critical flag.
- **Planned allocation** (new): Job, Designer, date, hours, kind (production / QC). This is the persisted plan.
- **Leave**, **Regional public holiday** (per office), **Interruption** (Designer, date, hours).
- **Overtime approval** (new): Designer, date, hours, approved by (the Lead), and the Job it's for where known.
- **Time entry** gains an Overtime line (actual Overtime hours), alongside Jobs, QC blocks and Interruptions.
- **Planning settings** (new): one record holding the settings above. The pilot uses a single record for the whole Design Capability (see Further Notes).
- **Reflow proposal record** (new, for audit): the change, the settings used, a summary of the changes and notes, and who approved or rejected it and when. Dataverse auditing is on for allocations and Jobs.

### Low-code around the component

- Approval writes happen from the component through the adapter, under the Lead's security role. A Power Automate flow notifies the Designers whose plans changed.
- Security roles: Leads can approve proposals and Overtime and edit settings. Designers can read their own and their Division's timeline and log Time entries. The Program Coordinator can read all Divisions.
- A Power BI report (or a model-driven view) lists actual Overtime per Designer per day for payment.

### Glossary

- `CONTEXT.md` on `main` now includes the prototype's changes: **Overtime** is new, and **Reviewer**, **Reflow proposal** and **Time entry** are updated. Use those terms exactly.

## Testing Decisions

- **One seam: the planning engine's public interface.** Tests call `proposeReflow` (and the few small queries) with a `Schedule`, a `Change` and settings, and assert only on the returned `Proposal`:
  - which Jobs changed, and their plans before and after
  - which Jobs are At-risk, and why
  - `fits` versus `reflow`
  - who was pulled in
  - reassignments
  - Reviewer suggestions
  - leave suggestions
  - Overtime totals
  - per-day hours per Designer, against capacity

  Tests never reach into ordering, ledgers or scoring internals.
- A good test is a named scenario a Lead would recognise: given this team and plan, this change, and these settings, this proposal comes back. When a test fails, it should read as a broken planning rule, not a refactor.
- **Fixtures.** Port the prototype's invented team (8 Designers, 4 Divisions, 23 Jobs, 15 working days from Mon 2 Nov 2026) as a shared fixture. Port its 10 walkthroughs as the first scenario tests: urgent, squeeze, interruption, qc, surge, leave, rework, ripple, reviewer, overtime. Each one checks the outcomes the prototype README records, re-run with the touched-only ripple where the README's numbers assumed re-planning everyone. Example: the 16h board pack moves 5 Jobs with touched-only ripple, and 1 Job once the suggested Reviewer is accepted.
- **Invariant tests across all scenarios and settings:**
  - no deadline ever changes
  - no Designer-day exceeds capacity
  - nothing is planned on leave days, holidays, or before a Held Job's return
  - QC blocks are always on the Reviewer and never start before production finishes
  - with touched-only ripple, Designers who weren't touched or pulled in keep exactly their allocations
  - split pieces respect the granularity and contiguity settings
- Each setting gets at least one test showing its options produce different proposals on the same input. The walkthroughs already do this for Q1–Q6.
- The **Dataverse adapter** gets a small number of round-trip tests at most (Dataverse rows → `Schedule` → rows), using an in-memory fake. The **Timeline UI**, the Power Automate flows, security roles and Power BI get manual acceptance checks, not automated tests.
- **Prior art:** there are no tests on `main`. The prototype's scenarios and CLI on `prototype/reflow` are the closest thing, and they are the source for the fixtures and expected outcomes.

## Out of Scope

- Intake forms, Requests → Jobs, the Deliverable archive, the knowledge base, and the other Capabilities (Content, Video, SharePoint, Social Media).
- Planning time for lead review and final PDF pre-delivery inspection. The engine plans production and QC blocks only.
- Time advancing automatically, or re-planning from Time entries (actual hours versus Estimated hours). The plan changes only through the Changes listed above.
- Planning near the deadline with a buffer. The pilot plans as soon as possible.
- Suggesting Overtime automatically for At-risk Jobs. The Lead approves Overtime by hand.
- Integration with payroll or HR systems. ONEBET 360 only produces the actual-Overtime report.
- Moving deadlines, or communicating with Stakeholders. Held Jobs are only flagged.
- Copilot or AI-assisted planning.

## Further Notes

Open questions. Each one is built with the provisional default shown and kept easy to change. Confirm them with the Leads before the relevant ticket closes.

- **Scope of settings.** Default: one settings record for the whole Design Capability, editable by Leads. Per-Division settings would turn the single record into one per Division. Can a setting change while a proposal is pending? Default: no. Changing a setting discards the pending proposal and builds a new one.
- **Ripple fallback.** Default: pull in one more Designer automatically and explain it in the proposal. The alternative is to leave the Job At-risk and offer the pull-in as an option for the Lead.
- **Reviewer Skill.** Default: a Reviewer must have the Job's Skill, which matches the prototype.
- **Overtime.** Default: the Lead approves it, with no caps. Open: daily or weekly caps; whether payroll or HR needs anything beyond the report (this might need an ADR); and whether Overtime should be suggested to fix At-risk Jobs.
- **Held flags too much.** The prototype flags every Held Job for renegotiation, including ones that still make their deadline (the *Annual report spreads* example). Default: keep flagging all Held Jobs, but show which ones would still be on time. Changing this later only affects the leave rule.
- **Planning style.** As-soon-as-possible planning puts all slack at the end of the window, so almost any urgent near-term Job triggers a reflow. Watch this during the pilot.
- **Still open from handoff 0001.** Can the user create Power Platform environments, and is there a DLP policy on connectors? This blocks deployment, not engine work.
- Implementation tickets that touch the engine should link to the `prototype/reflow` branch as their primary source.
