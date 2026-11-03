# Capacity timeline (PCF code component)

The ONEBET 360 capacity timeline, per ADR 0001 and `.scratch/capacity-timeline/spec.md`. Three modules under `CapacityTimeline/`:

| Module | What it is |
| --- | --- |
| `engine/` | The planning engine. Pure: no Dataverse, React, clock or I/O. `index.ts` is its whole public interface; tests live at that seam only. |
| `adapter/` | Where the `Schedule` and the Planning settings come from, and where approved proposals and saved settings go. `fixtureAdapter()` serves the sample team and keeps confirmations and settings in memory; `adapter/dataverse/` reads and writes the ONEBET 360 tables. No planning logic. |
| `ui/` | The React timeline. Renders what the engine returns, and collects changes (an urgent Job, an Interruption, a regional public holiday, emergency leave, peer review QC, Rework, a Reviewer change, approved Overtime) and Planning settings. Approved Overtime shows on its day apart from normal capacity. The Lead confirms or cancels a change that fits, and approves or rejects a reflow. Each proposal shows the settings it was built with, and saving settings while a proposal is pending builds it again. No planning logic. |

`fixtures/sample-team.ts` is the prototype's invented team (8 Designers, 4 Divisions, 23 Jobs, 15 working days from Mon 2 Nov 2026), shared by the engine tests and the fixture adapter.

## Commands

```sh
npm install
npm test            # engine tests (vitest)
npm run typecheck
npm run build       # lint, then bundle into out/controls
npm start           # build output in the PCF local test harness at http://localhost:8181
```

The component's `source` input picks the data: **Dataverse** (the default, for the model-driven app) or **Sample team**. In the harness, choose Sample team, since the harness has no Dataverse behind it. `windowStart` and `windowDays` set the working days shown: this week's Monday and 15 days when empty.

The harness fills the `division` input with a placeholder; clear it, or type a Division name such as `Global`, to filter.

## Dataverse adapter

`adapter/dataverse/schema.ts` is the reference for the tables the timeline reads (publisher prefix `obt_`): Designer, Skill, the Designer–Skill intersect, Job, Planned allocation, Leave, Regional public holiday, Interruption, Overtime approval and Planning settings, with their columns and choice values. It also records the Time entry table, which the timeline doesn't use. The adapter loads only Jobs that are accepted or in work in progress, along with their production and QC block allocations, and trims leave, holidays, Interruptions, Overtime approvals and allocations to the window. Deadlines keep their real working-day position, even outside the window.

`scheduleToRows` is the inverse mapping, and `seed.ts` uses it to build the sample team as rows. The round-trip tests in `dataverse.test.ts` load those rows through an in-memory fake and get back the same Schedule that the fixture adapter serves.

When the Lead approves a proposal, `confirm` writes it in one commit: the Interruption, regional public holiday or emergency leave it was built for, its new Jobs, an `obt_overtimeapproval` row for each Overtime approved with it, the new Designer of each Job it reassigns and the new Reviewer of each Job whose Reviewer it changes, the Critical flag or the Held-until date and renegotiation flag that emergency leave sets on a Job, the planned allocations that moved, and an `obt_reflowproposal` audit record. For each changed Job, only the stored pieces that differ from the proposal are deleted, and only the new pieces are created. If those stored pieces no longer match what the proposal started from, `confirm` refuses and writes nothing. `reject` writes only the audit record. Through the Web API, a commit is a single `$batch` changeset, so Dataverse saves all of it or none of it. The audit record's `obt_changeddesigners` lists the Designers whose plans an approval changed, for the notification flow, and `obt_settings` holds the settings the proposal was built with.

Planning settings are one `obt_planningsettings` record for the whole Design Capability. With no record, or a blank column, the defaults apply (earliest deadline first, no pre-emption, half-hour pieces, may skip days, reassign within the same Division). `saveSettings` updates the record, or creates it the first time. More than one record stops loading.

### Overtime

The Lead approves Overtime in the timeline, on its own or alongside a pending change. Approval writes an `obt_overtimeapproval` row (Designer, date, hours, and the Job where the Lead chose one). Who approved it, and when, are the row's Created By and Created On. Only the Lead security role may create these rows. Everyone who can see the timeline (Designers, Leads and the Program Coordinator) needs read access, since the timeline loads them. Approved Overtime is for planning only.

Designers log the Overtime they actually worked as an Overtime line (`obt_line` = Overtime) on `obt_timeentry`, alongside their Job, QC block and Interruption lines. Designers create and edit their own Time entry lines. Leads, and the payroll or HR contact, read them. If ONEBET 360 already has a Time entry table by the time ticket 01's solution is built, add the Overtime line to it instead. The **Actual Overtime** system view on `obt_timeentry`, built with ticket 01's solution, is the payment report:

- Filter: `obt_line` equals Overtime
- Columns: Designer, Date, Hours, Job
- Sort: Date, then Designer

Overtime has no caps, and the engine never suggests it.

