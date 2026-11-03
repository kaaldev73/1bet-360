# 04: QC blocks on the Reviewer

**What to build:** Every Job's QC block shows on its Reviewer's row, labelled with the Job, and counts against the Reviewer's Production capacity, not the producing Designer's. A Job whose QC block finishes after its deadline is At-risk, with the reason "QC block late".

**Blocked by:** 03 (timeline on Dataverse)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch, walkthrough `qc`.

- [x] QC blocks are planned up front, on the Reviewer, starting no earlier than the day the Job's production finishes
- [x] QC block size = 15% of Estimated hours, rounded up to 0.5h
- [ ] The Job table gains a QC block hours field (used later by the Lead-entered option in 12)
- [x] An At-risk outcome says whether production or the QC block is late
- [ ] The UI shows QC blocks on the Reviewer's row, visually distinct from production and labelled with the Job
- [x] Invariant tests: QC blocks are always on the Reviewer and never start before production finishes

## Comments

**2026-11-03, implemented ahead of 03 (everything that doesn't need an environment).** The user chose to start 04 while 03 waits on 01. Two boxes are still open:

- **The QC block hours column.** It is in `schema.ts` as `obt_qcblockhours`, but the table itself comes with 03's solution source. The adapter selects the column without reading it, and nothing in the engine reads it until 12's Lead-entered option. Until the column exists in Dataverse, loading from a real environment fails, so 03's solution must include it.
- **The UI.** It is built, but it hasn't been checked by eye in the harness. Per the spec, it gets a manual acceptance check.

- **Engine.** Each Job, in earliest-deadline-first order, gets its production on its Designer and then its QC block on its Reviewer, starting the day production finishes. The QC block takes its Job's priority, so it can push the Reviewer's own later-deadline work back (the prototype's Q4 observation). There is no QC block until all of a Job's production fits in the window.
- **Size.** `qcBlockHours(job)` is part of the engine interface (the spec's "QC block size for a Job" query). It will need the settings once 12 adds the Lead-entered option. The size is 15% of Estimated hours, rounded up to 0.5h, so never under 0.5h. It is sized from Estimated hours, not remaining hours, so an in-progress Job keeps its full QC block. QC pieces are cut in half hours whatever the split granularity, as in the prototype.
- **At-risk reasons.** `qc-late` and `qc-unplanned` join the production reasons. An outcome can carry both a production and a QC reason. `qc-unplanned` counts only once production fits. Outcomes gain `qcFinish`. `pieces` still counts production days.
- **Sample team.** All 23 Jobs are still on time with QC blocks. Asha and Chitra's hand-worked plans now include the QC blocks they do for each other and for Ben. With Asha away Mon to Thu, Ben's *Social post set* and Chitra's *Town hall deck* also go At-risk with "QC block late": they are produced on time but wait for Asha to review them.
- **Adapter.** QC allocation rows load for the Jobs that load. An allocation kind the adapter doesn't know stops the load, but only on rows the timeline would show. Jobs already in peer review QC still don't load, so their QC blocks don't show yet. So a Reviewer's row looks free during QC that's already under way. That needs a `peer-qc` Job status in the engine, which belongs with the `peer-review` change in 12; ticket 12 now owns it.
- **UI.** QC blocks show on the Reviewer's row with a dashed border, a purple "QC" tag and the Job's title. Hovering one highlights the Job's production pieces too. The tooltip names the producing Designer. Utilization already counts QC hours against the Reviewer.
