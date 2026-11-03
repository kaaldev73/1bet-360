# 13: Overtime

**What to build:** A Lead approves Overtime hours for a Designer on a specific day, alone or alongside a pending change. The Overtime adds to that day's capacity, the Designer's days are re-planned to use it, and the proposal totals Overtime per Designer. Designers log actual Overtime in their Time entry, and a report lists actual Overtime per Designer per day for payment.

**Blocked by:** 06 (Reflow proposal)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch, walkthrough `overtime`.

- [ ] An Overtime approval table holds Designer, date, hours, approved by, and optionally the Job. Only the Lead role can create one
- [x] The engine accepts an `overtime` change and an `overtime` list on any change. Capacity = Production capacity − Interruptions + approved Overtime
- [x] The proposal has `overtimeTotals` per Designer and a note per approval. The UI shows Overtime distinct from normal capacity
- [ ] The Time entry gains an Overtime line for actual hours (create a minimal Time entry table if none exists yet)
- [ ] A model-driven view or Power BI report lists actual Overtime per Designer per day
- [x] No caps, and no automatic Overtime suggestions (provisional defaults; see the spec's Further Notes)
- [x] Engine scenario test: `overtime` (2h Overtime on Thu 5 puts the board pack on time, and Asha's total is 2h)

## Comments

**2026-11-03, implemented ahead of 01 (everything that doesn't need an environment).** Three boxes are still open, because each needs the dev environment from 01:

- **The Overtime approval table, and only Leads creating rows.** `obt_overtimeapproval` is in `schema.ts` with Designer, date, hours and an optional Job. The adapter loads it into `Schedule.overtime` and writes a row for each Overtime an approved proposal carries, in the same commit. Rows for a new Job come after that Job. Who approved it is the row's Created By, as with the audit record, so there's no separate column. The Lead role needs create on this table. Designers, Leads and the Program Coordinator need read, because the timeline loads it for everyone. It has never run against Dataverse.
- **The Time entry Overtime line.** `TimeEntryRow` in `schema.ts` is a minimal Time entry: one row per line (Job, QC block, Interruption or Overtime), with Designer, date, actual hours and an optional Job. The timeline doesn't read or write it. If ONEBET 360 has a Time entry table by the time 01's solution is built, add the Overtime line to that instead.
- **The actual-Overtime report.** It is specified in the README as the "Actual Overtime" system view on `obt_timeentry`: Overtime lines only, with Designer, Date, Hours and Job, sorted by date and then Designer. Build it with 01's solution.

The UI hasn't been checked by eye in the harness. "Approve Overtime" asks for a Designer, one of their working days, hours, and optionally one of their Jobs. With a proposal pending, the Overtime joins it, as a Reviewer change does. Day cells with Overtime show "7h + 2h Overtime" on a tinted background, and the proposal panel lists approved Overtime per Designer.

Done:

- **Engine.** `Schedule.overtime` holds approved hours per Designer per day. `capacityOf` adds them on working days. There's a new `{ type: 'overtime', designerId, day, hours, jobId? }` change, and any change can carry an `overtime` list. Overtime on its own is always a reflow that re-plans that Designer, as in the prototype. Overtime alongside another change adds to free time for fit-first. In a reflow it touches its Designer too, with a note saying so. Every approval gets a note, and `Proposal.overtimeTotals` totals Overtime per Designer. New queries: `overtimeTotals`, `overtimeOf(change)` (shared with the adapter) and `isWorking`. Overtime is refused for an unknown Designer or Job, a day outside the window, no hours, or a day the Designer isn't working. That includes days closed by leave or a holiday in the same change.
- **Scenario test `overtime`.** With reshuffle only, the board pack is At-risk. With 2h Overtime for Asha on Thu 5, her Thursday holds 9h and the board pack finishes Fri 6, on time. Asha's total is 2h. As in the prototype, Chitra is pulled in to review it on Friday, and Dev is suggested instead. Overtime is added to the planning invariants: a team variant with Overtime, and Overtime on its own and alongside an Interruption under each group of settings.

Decisions to confirm or revisit:

- **`overtimeTotals` covers all Overtime approved in the window,** earlier approvals included, as the prototype did. The panel labels it "Approved Overtime in this plan". If Leads want only this proposal's cost, total `overtimeOf(change)` instead.
- **Overtime alongside a change that fits stays a fit,** even if nothing moves into it. Overtime on its own always re-plans.
- **Utilization counts approved Overtime as capacity,** so Overtime lowers a Designer's utilization percentage.
- **Overtime approved earlier on a day that later leave or a holiday closes** stays in the schedule and the totals, though it adds no capacity. Removing or editing an approval isn't built.
