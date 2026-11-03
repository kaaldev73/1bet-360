# 06: Reflow proposal with touched-only ripple: approve or reject

**What to build:** When an urgent Job doesn't fit, the Lead gets a Reflow proposal. It re-plans only the Designers the change lands on, freezes everyone else, shows each changed Job before and after, lists the Jobs still At-risk, and explains notable effects in plain-English notes. The Lead approves it in one action or rejects it. On approval, the Designers whose plans changed are notified.

**Blocked by:** 05 (urgent Job that fits)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch, walkthroughs `urgent` and `ripple`.

- [x] The engine returns a proposal of kind `reflow` when fit-first fails. Only touched Designers are re-planned, and every other Designer keeps exactly their allocations
- [x] The proposal lists `changes` (before/after per changed Job), the outcomes with At-risk Jobs and reasons, and `notes`
- [ ] The UI shows the proposal alongside the current plan, with approve and reject
- [ ] Approval replaces the planned allocations of every changed Designer, all in one operation. Rejection changes nothing
- [ ] A Power Automate flow notifies each Designer whose plan changed on approval
- [ ] The audit record captures approve or reject, who, when, and the summary
- [x] Invariant test across scenarios: untouched Designers' allocations are identical before and after
- [x] Engine scenario test: the prototype's `urgent` walkthrough, with touched-only ripple

## Comments

**2026-11-03, implemented ahead of 01 (everything that doesn't need an environment).** As with 03 to 05, this starts while 01 is waiting. Four boxes are still open:

- **The UI.** It is built, but it hasn't been checked by eye in the harness. Per the spec, it gets a manual acceptance check.
- **Approval writes.** `confirm` is built and tested against the in-memory fake, but the `$batch` changeset, which now holds deletes as well as creates, has never run against Dataverse.
- **The notification flow.** It needs the environment. The audit record carries what it needs: `obt_changeddesigners` is a JSON array of the ids of the Designers who have a planned allocation deleted or created by the approval (`[]` for a rejection). A flow can trigger on a new `obt_reflowproposal` row with the decision Approved, and notify each one.
- **The audit record.** Approve or reject is the new `obt_decision` choice. Who decided and when are Created By and Created On, as in 05. The table and its new columns come with 03's solution.

Done:

- **Engine.** When an urgent Job doesn't fit, the engine re-plans only its Designer (touched-only ripple), earliest deadline first. Every other Designer is frozen. The touched Designer's Jobs are planned again in full, and their QC blocks go into their Reviewers' free time. The QC blocks the touched Designer does for other Designers' Jobs are placed again after those Jobs' production, which doesn't move. A frozen Reviewer who is full can leave a Job At-risk. Pulling in another Designer to fix that is 09's fallback, and suggesting another Reviewer is 10's.
- **Notes.** A reflow says which Designer it re-plans. It names each frozen Reviewer whose free time takes moved QC blocks, each Job that was on time and is At-risk afterwards, and the new Job if it is still At-risk.
- **Scenario test.** The `urgent` walkthrough (the 8h CEO keynote deck on Asha, due Mon 9 Nov) re-plans Asha and moves 4 existing Jobs: *Annual report spreads* and *Sustainability report* move back, and Asha's QC blocks on *Partner pitch deck* and *Quarterly results deck* move. Chitra's own work stays put, and nothing is At-risk. The invariant test runs five urgent Jobs (two fit, three need a reflow) on the sample team. It checks that a fit keeps every allocation, and that a reflow keeps every piece of untouched Designers' own work and of the QC blocks they do for untouched Jobs. It also checks capacity, deadlines, and that each QC block is on its Reviewer and never before production finishes.
- **Adapter.** `confirm` now saves reflows. For each changed Job it compares the stored pieces with the proposal's pieces before and after. It deletes only the pieces that moved, and creates only the new ones, so the audit log shows real changes only. If a changed Job's stored pieces aren't what the proposal started from, someone has changed the plan since, and `confirm` refuses and writes nothing. That is a partial answer to 05's concurrency question. `reject` writes only the audit record. A commit is now a list of creates and deletes (`RowWrite`). The fixture adapter ignores rejections.
- **UI.** A reflow shows as a "Reflow proposal" with Approve and Reject, its notes, each changed Job before and after, and the Jobs still At-risk. "Show the current plan" switches the grid between the proposal and the current plan. A change that fits still has Confirm and Cancel, and cancelling it isn't recorded.

Decisions to confirm or revisit:

- **What "keeps exactly their allocations" means.** A frozen Designer's own work never moves, and neither do the QC blocks they do for Jobs the change doesn't touch. But a touched Designer's QC blocks still go into frozen Reviewers' free time, as the spec's ripple rule says. The invariant test checks that reading. If the box means more than that, the rule needs to change.
- **"Alongside the current plan"** is a checkbox that switches the grid between the proposal and the current plan, not the two shown side by side. Settle it at the by-eye check.
- **Replacing by piece, not by Designer.** The ticket says approval replaces the planned allocations of every changed Designer. The adapter changes only the pieces that differ, which gives the same plan with less churn in the audit log.
- **Concurrency.** Only the changed Jobs' pieces are checked. If someone adds work to a frozen Reviewer's day after the proposal was built, a moved QC block can still overbook that day.
- **Jobs already in peer review QC** don't load (see 04), so their QC blocks are invisible to the reflow. The adapter never deletes their rows, because it only touches the pieces of Jobs in the proposal.
