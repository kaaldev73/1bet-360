# 07: Planning settings surface (priority, pre-emption, granularity, contiguity)

**What to build:** A Lead opens Planning settings and chooses:
- the priority order (earliest deadline first, or keep current order with urgent to the front)
- whether urgent work may pre-empt an in-progress Job
- the split granularity (half hours, whole hours, or any amount)
- whether split Jobs may skip days or must be contiguous

Every proposal uses these settings and shows which ones produced it.

**Blocked by:** 06 (Reflow proposal)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch, walkthroughs `urgent` (Q1), `interruption` (Q2) and `squeeze` (Q3).

- [ ] A Planning settings table holds one record for the whole Design Capability. Defaults: deadline · no pre-emption · 0.5h · may skip days
- [ ] Only the Lead role can edit settings
- [x] The engine honours each option. In-progress Jobs move only when pre-emption is on (or the Job is Critical, see 11)
- [ ] A proposal records and shows the settings it was built with
- [ ] Changing a setting while a proposal is pending discards it and builds a new one
- [x] Engine tests show each option producing a different proposal on the same input (the prototype's Q1–Q3 walkthroughs)
- [x] Invariant test: with "must be contiguous", split pieces sit on consecutive working days that have capacity

## Comments

**2026-11-03, implemented ahead of 01 (everything that doesn't need an environment).** As with 03 to 06, this starts while 01 is waiting. Four boxes are still open:

- **The Planning settings table.** Its columns are in `schema.ts` as `obt_planningsettings`: priority order and split granularity as choices, pre-emption and contiguity as yes/no. Loading and saving are built and tested against the in-memory fake. With no record, or a blank column, the defaults apply. The first save creates the record and later saves update it. An update is a `PATCH` in the `$batch` changeset, with `If-Match: *` so it can't create a second record. It has never run against Dataverse, and the entity set name `obt_planningsettingses` (Dataverse adds "es" to a name ending in s) needs checking against the solution. The table comes with 03's solution.
- **Only the Lead can edit.** This is the Lead security role's write and create privileges on Planning settings, with read for everyone else. That also comes with 03's solution. As with 05's confirm, the component doesn't check roles itself: a non-Lead who saves gets Dataverse's error in the panel.
- **Showing the settings and re-building on change.** These are UI work: they are built but haven't been checked by eye in the harness yet. Each proposal panel says "Built with: …" from `proposal.settings`. Saving settings while a proposal is pending proposes the same change again under the new settings, and the old proposal is dropped.

Done:

- **Engine.** `PlanningSettings` has `priority`, `preemptInProgress`, `step` and `contiguous`. The defaults are deadline · no pre-emption · 0.5h · may skip days. Every proposal records the `settings` it was built with, so `Confirmation` no longer carries a separate copy. The audit row's `obt_settings` comes from the proposal.
  - **Priority.** With "keep current order", Jobs are ranked by the day they start in the current plan. An urgent Job not yet planned (such as the new one) goes to the front, and other Jobs not yet planned go to the back. Ties go by deadline, then Job id. Fit-first doesn't depend on priority, because nothing else moves.
  - **Pre-emption.** When it's off, an in-progress Job whose production is all planned keeps every piece, production and QC block alike, in `replan` and in a reflow. One that is only partly planned is planned again, so the rest finds a place. When it's on, in-progress Jobs are re-planned like any other.
  - **Contiguity.** A contiguous Job, once started, takes time on every working day that has capacity until it's done. Leave and holidays pause it, but don't count as a skip. It starts on the first day from which that works. If no day works, it takes the longest run, and the rest stays unplanned, which makes the Job At-risk. QC blocks follow the same rule.
- **Scenario tests (Q1–Q3 on the sample team, with touched-only ripple).**
  - **Q1.** Earliest deadline first, the keynote deck waits behind Asha's nearer deadlines. Keep-order puts it straight after her in-progress work, which turns the *Brand refresh brochure* and *Social post set* late. Adding pre-emption lets her *Q4 investor deck* slip, and her later review makes Chitra's *Town hall deck* At-risk, while Chitra's own work still doesn't move. Under earliest deadline first, pre-emption changes nothing on this input.
  - **Q2.** After Ben's 1.5h Interruption, whole hours leave half an hour of his day unused. "Any amount" plans as half hours do here, and differs with a 1.25h Interruption (5.75h). The Interruption is logged on the team up front, because 08 makes it a change of its own.
  - **Q3.** The award entry fits as 5h Tue, 1h Wed and 1h the following Tue. With contiguous, it fits as 6h Tue 10 and 1h Wed 11, as in the prototype.
- **Invariants.** Planning from scratch runs on three team variants × three granularities × contiguity on and off. Under contiguous, every Job's production and QC block has a piece on every day between its first and last that has capacity. The urgent-Job invariant (frozen Designers, capacity, deadlines, QC placement) now runs under three groups of settings. It also checks that in-progress Jobs don't move when pre-emption is off, and that contiguity holds.
- **Adapter.** `ScheduleAdapter` gains `loadSettings` and `saveSettings`. The fixture adapter keeps settings in memory. More than one settings record, or a choice value it doesn't know, stops loading rather than plan with the wrong rules.
- **UI.** A "Planning settings" button opens a form with the four options. Every proposal is built with the loaded settings.

Decisions to confirm or revisit:

- **"Current order"** means the day each Job starts in the current plan. Within a day, the stored rows have no order, so ties go by deadline. The prototype used the order of its allocation list, which Dataverse doesn't keep.
- **"Urgent to the front"** applies to urgent Jobs not yet planned, which in practice is the new one. An urgent Job approved last week keeps its place in the current order, rather than jumping the queue in every later reflow.
- **Pre-emption also applies to `replan`**, so in-progress Jobs never move unless it's on. That is a little wider than story 55's "urgent work".
- **Frozen in-progress pieces and lost capacity.** A frozen piece stays where it is even if that day's capacity drops. Nothing does that yet, but 08 (Interruptions and holidays) and 11 (emergency leave) must re-plan pieces on the days they take away, pre-emption or not.
- **Contiguity when nothing fits** leaves hours unplanned, so the Job is At-risk, rather than breaking the rule. The prototype fell back to skipping days. Ask the Leads which they want.
- **One settings record** is enforced by refusing to load when there are more. A uniqueness rule (an alternate key on `obt_name`) in 03's solution would stop a second record being created at all.
