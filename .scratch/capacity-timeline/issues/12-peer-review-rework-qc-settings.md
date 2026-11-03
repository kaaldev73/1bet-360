# 12: Peer review QC and Rework, plus the QC timing, QC size and Rework settings

**What to build:** When a Job reaches peer review QC, its QC block is placed or confirmed on the Reviewer. When a Job fails peer review QC or lead review, the Lead enters the Rework hours. They re-enter the schedule on the same Designer, with a new QC block. Leads choose three more settings:
- QC block timing (up front, or only at peer review QC)
- QC block size (15% of Estimated hours, or entered by the Lead per Job)
- how Rework re-enters the plan (queued by deadline, jumping to the front, or not planned)

**Blocked by:** 07 (settings surface)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch, walkthroughs `qc` (Q4) and `rework` (Q6).

- [x] The engine accepts `peer-review` and `rework` changes. Rework goes back to work in progress on the same Designer, with a new QC block
- [x] The Planning settings record gains the QC timing, QC size and Rework options. Defaults: up front · 15% fraction · queue
- [x] With "entered by the Lead", the Job's QC block hours field is used
- [ ] Moving a Job to peer review QC, or recording a failed review, in the app produces a fit or a Reflow proposal
- [x] Jobs already in peer review QC load from Dataverse with their QC allocations and show on the Reviewer's row (from 04: the adapter skips them today, so a Reviewer's row looks free during QC that's already under way)
- [x] Engine tests show each option producing a different proposal on the same input (the prototype's Q4 and Q6 walkthroughs, including Rework at the front pre-empting the Reviewer's in-progress Job)

## Comments

**2026-11-03, implemented ahead of 01 (everything that doesn't need an environment).** Every box but one is ticked against the engine and the in-memory Dataverse fake. Still unchecked:

- **The UI hasn't been checked by eye in the harness.** "Move a Job to peer review QC" offers the Division's Jobs in production. "Record a failed review" offers Jobs in peer review QC or lead review, with a Rework hours field, and says which Rework option applies. The settings form has three new pickers: Plan QC blocks, QC block size and Rework. QC piece tooltips say "(in peer review QC)", and production tooltips show Rework hours.
- **Writes against a real Dataverse.** Approval updates the Job's `obt_status`, `obt_remaininghours`, `obt_reworkhours` and `obt_reworkfirst`, in the same commit as the pieces. `obt_reworkhours`, `obt_reworkfirst` and the settings columns `obt_qcwhen`, `obt_qcsize` and `obt_rework` are new, so ticket 01's solution needs them.

Done:

- **Engine.**
  - `JobStatus` gains `peer-qc` and `lead-review`. A Job gains `qcHours` (Lead-entered), `reworkHours` and `reworkFirst`. A Job in peer review QC is active, with no production left.
  - `qcBlockHours(job, settings)` and `outcomesOf(s, settings)` now take the settings. A QC block is 0 under "at peer review" until the Job reaches it. Under "lead-entered" it is the Job's `qcHours`, falling back to 15% when blank. Rework hours count towards the 15%.
  - **`peer-review`.** It confirms the QC block where it is when all of it is on the Reviewer by the deadline. Otherwise it places the QC block in the Reviewer's free time from the start of the window, and the change fits if the Job is on time. If not, it's a reflow that touches the Job's Designer (as the prototype does), and the pull-in fallback brings in the Reviewer. A Job in peer review QC with its QC block planned stays put, like work in progress.
  - **`rework`.** Only for Jobs in peer review QC or lead review. The Job goes back to `wip` on the same Designer, with the Rework as its remaining hours. The failed review's QC block is dropped and a new one is planned. The change is tried as a fit first. A **queue** reflow touches the Designer. **front** touches the Designer and the Reviewer, puts the Rework first, and releases their Jobs in progress until the Rework is planned. **unplanned** always fits, with a note, and changes nothing.
- **Scenario tests (sample team).** Q4: up front, the brochure's QC block on Ben is confirmed. At peer review, Ben's day changes (Event banners 4h/6h, cutdowns 1h/7h/4h, as in the prototype), Ben is pulled in and Farah is suggested. Lead-entered gives 1.5h and a smaller ripple. Q6: queue moves the prototype's 7 Jobs, with Asha pulled in. Front puts the Rework at the start of Ben's Monday and its QC block at the start of Asha's, ahead of her investor deck in progress, and Chitra is pulled in. Unplanned fits. A new invariant suite runs 6 steps (peer review, Rework, peer review again) under 6 groups of settings.
- **Adapter.** It loads Jobs in peer review QC with their QC pieces only, and Jobs in lead review with nothing planned (both at 0 remaining hours). It reads and writes the three settings, reads `obt_qcblockhours` and the Rework columns, and writes the Job's status on approval. The audit name is "Peer review QC: …" or "Rework: …, Nh".

Decisions to confirm or revisit:

- **The Rework's QC block is sized on Estimated hours plus Rework hours** (the prototype adds Rework to Estimated hours). Estimated hours themselves are left alone, and Rework is kept in its own column.
- **"Not planned" Rework leaves the Job in peer review QC with its old QC block,** as the prototype does. It can't be sent to peer review again until Rework is recorded with another option.
- **Peer review that doesn't fit touches the Designer, not the Reviewer,** as in the prototype. The Reviewer comes in only through the pull-in fallback. That way their day changes only when needed, and the proposal says so and suggests another Reviewer.
- **Rework at the front still tries to fit first.** If the Designer has free time before the deadline, the Rework goes there without pre-empting anyone.
- **The adapter treats a Job in peer review QC or lead review as having no production left,** whatever `obt_remaininghours` says, and ignores production pieces left over from earlier.

- **Rework at the front stays at the front until the Job reaches peer review QC again,** as in the prototype. Its Jobs in progress give way to it only until it is planned. After that it holds its pieces like any Job in progress, but under pre-emption it is still placed first.
- **Rework that isn't planned is recorded only in the audit record** (the change JSON holds the hours). The Job's `obt_reworkhours` and status stay as they were.
- **Nothing in the timeline moves a Job from peer review QC to lead review.** Its QC block stays planned until the status changes in Dataverse, outside the app.
- **Code review (2026-11-03).** Fixed: approving a change to a Job moved to a later stage outside the timeline used to be refused as "the plan has changed", because of its leftover pieces. Now those pieces are deleted with the approval.
