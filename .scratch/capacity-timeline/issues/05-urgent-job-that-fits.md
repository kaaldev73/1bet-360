# 05: Urgent Job that fits: fit first, then confirm

**What to build:** A Lead adds an urgent Job from the timeline. The system first tries to fit it into free time without moving anything already planned. If it fits with no new At-risk Job, the Lead sees where it lands, confirms it, and it is saved. This ticket introduces the whole proposal lifecycle (build → show → confirm → write back → audit) on the simplest case. A change that doesn't fit is reported as "needs a reflow" until 06.

**Blocked by:** 04 (QC blocks)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch, walkthroughs `urgent` and `squeeze`.

- [x] The engine accepts an `urgent-job` change and returns a proposal of kind `fits` when the Job and its QC block fit without moving existing allocations or creating an At-risk Job
- [ ] On confirm, the adapter writes the new Job's planned allocations to Dataverse in one operation. Nothing is written before confirmation
- [ ] A Reflow proposal record is stored for audit: the change, a summary, who confirmed it and when. Dataverse auditing is on for Jobs and Planned allocations
- [x] Cancelling leaves the plan unchanged
- [x] Engine scenario test: the prototype's `squeeze` case fits without moving anything
- [ ] Only the Lead role can confirm

## Comments

**2026-11-03, implemented ahead of 01 (everything that doesn't need an environment).** As with 03 and 04, this starts while 01 is waiting. Three boxes are still open, all because they need the dev environment:

- **Writing to Dataverse.** `confirm` is built and tested against the in-memory fake: one commit holds the new Job, its planned allocations and the audit record, and loading afterwards gives back the proposal's schedule. The real write (`webApiStore.commit`) sends one Web API `$batch` changeset, which Dataverse applies all or nothing, because PCF's `webAPI` creates only one row at a time. It has never run against Dataverse.
- **The audit record and auditing.** The record's columns are in `schema.ts` as `obt_reflowproposal`: name, kind, the change and settings as JSON, and a summary (each changed Job before and after, then the notes). Who confirmed it and when are the row's Created By and Created On, which Dataverse sets on the server, rather than columns the client fills in. The table, and turning on auditing for Job and Planned allocation, come with 03's solution.
- **Only the Lead can confirm.** This is the Lead security role's create privilege on Planned allocation and Reflow proposal, which also comes with 03's solution. The component doesn't check roles itself: a non-Lead who confirms gets Dataverse's error in the panel.

Done:

- **Engine.** `{ type: 'urgent-job', job }` places the Job and its QC block into free time around everything already planned, in the same way `replan` places a Job. Since nothing else moves, the only At-risk Job it can add is the new one, so the result is `fits` when the new Job is on time. Otherwise it's `reflow`, and the schedule shows where the Job would land, late, with the note "… It needs a reflow." Ticket 06 replaces that branch. The engine refuses a Job id that's already used and a Reviewer who is the Job's own Designer. Proposals gain `changes` (each changed Job's pieces before and after, `before: null` for a new Job) and `notes`. Jobs gain `urgent`.
- **Scenario tests.** `squeeze` gets the prototype's numbers: Ben 5h Tue, 1h Wed and 1h the following Tue, and Asha's QC 0.5h Wed and 1h Thu. Ticket 12 owns the `peer-review` change, so the test starts from the plan with J5's production already done. The `urgent` walkthrough's CEO keynote deck doesn't fit and needs a reflow. An invariant test checks that urgent Jobs which fit and urgent Jobs which don't both keep every existing allocation exactly and stay within capacity.
- **Adapter.** `ScheduleAdapter` gains `confirm({ change, settings, proposal })`. The Dataverse adapter takes a `RowStore` (rows plus `commit`) and the confirming user's id. It refuses any proposal that isn't a `fits` adding new Jobs only, so it never half-saves a reflow. The fixture adapter is now a factory and keeps confirmations in memory until the page reloads. Job gains the `obt_urgent` column. The adapter selects it, so, as with `obt_qcblockhours`, loading from a real environment fails until 03's solution adds it.
- **UI.** An "Add urgent Job" button opens a form: title, Skill, then a Designer and a Reviewer with that Skill (the Reviewer can't be the Designer), Estimated hours, and a deadline from the window's days. The proposal panel says whether it fits, shows each changed Job before and after with the engine's notes, and highlights the proposed pieces on the grid. Confirm saves and reloads; Cancel drops the proposal. A reflow can only be cancelled for now. Like 04's UI, this hasn't been checked by eye in the harness yet.

Decisions to confirm or revisit:

- **Lookup navigation properties** for the write shape are assumed to be the schema names `obt_Designer`, `obt_Reviewer`, `obt_Skill` and `obt_Job` (see `LOOKUPS` in `schema.ts`). Check them against the solution.
- **New row ids** are client-generated GUIDs (`crypto.randomUUID()`), so a Job and its allocations can refer to each other inside one changeset.
- **No concurrency check.** If someone else changes the plan between loading and confirming, a `fits` can overbook a day. Revisit with 06, which replaces allocations on confirm.
- **Rejections aren't recorded.** Cancelling writes nothing. The spec's audit record also names who rejected a proposal; add that with 06's approve or reject.
