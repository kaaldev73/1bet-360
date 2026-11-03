# 08: Interruptions and regional public holidays as changes

**What to build:** When a Designer logs an Interruption, or a regional public holiday is added for an office, the system re-checks the affected Designers' plans. The Lead gets either a fit to confirm or a Reflow proposal.

**Blocked by:** 06 (Reflow proposal)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch, walkthrough `interruption`.

- [x] The engine accepts `interruption` and `holiday` changes, which reduce or zero the affected days' capacity
- [x] A holiday change touches every Designer in that office
- [ ] Logging an Interruption from the app produces the proposal for the Lead. Nothing moves until it is approved
- [x] Engine scenario tests: the prototype's `interruption` walkthrough, and a holiday that pushes a Job At-risk

## Comments

**2026-11-03, implemented ahead of 01 (everything that doesn't need an environment).** As with 03 to 07, this starts while 01 is waiting. One box is still open:

- **Logging an Interruption from the app.** The form, the proposal and the save are built. The save is tested against the in-memory fake, but it hasn't run against Dataverse, and the UI hasn't been checked by eye in the harness. Approving or confirming writes the `obt_interruption` row in the same `$batch` changeset as the moved pieces and the audit record, so the Interruption and the plan that allows for it are saved together. Rejecting writes only the audit record. The Interruption isn't saved.

Done:

- **Engine.** `Change` gains `{ type: 'interruption'; designerId; day; hours }`, which adds to any hours already logged that day, and `{ type: 'holiday'; office; day }`. Both use the same rule.
  - **Fit first.** If every touched Designer's days still hold what is planned on them, the proposal is `fits`. Nothing moves, and the Lead confirms it so the Interruption or holiday is saved.
  - **Otherwise a reflow,** with touched-only ripple. An Interruption touches its Designer. A holiday touches every Designer in the office, including those with nothing planned that day. The opening note names the change and the Designers it re-plans. The ripple notes are the same as 06's.
  - **Jobs in progress on a day that lost capacity.** This is the gap 07's comment left open. Without pre-emption, a fully planned Job in progress keeps its pieces unless the pieces kept on one of its days no longer fit there. Then it is released: planned again in full, ahead of other moving work, so nothing jumps ahead of it. A Job in progress whose own day still has room stays put, even if work around it moves. The same rule applies in `replan`.
  - Refused: an unknown Designer, a day outside the window, hours that aren't positive, and a holiday that is already on that office's calendar.
- **Scenario tests (sample team).**
  - **Walkthrough `interruption`.** Ben's 1.5h Interruption on Mon 2 Nov re-plans only Ben. The result is the prototype's own: *J2, J4, J5, J6, J18* change, and his teaser goes 5.5h Mon and 3.5h Tue. His review of Asha's brochure splits 0.5h Wed and 1.5h Thu, and Asha's production of it doesn't move. No one else's day changes, and nothing is At-risk. With whole hours, half an hour of Monday stays unused (Q2). With "any amount", the plan is the same as with half hours.
  - **A holiday that pushes a Job At-risk.** A North holiday on Mon 2 Nov re-plans Asha, Ben, Elena and Gopal. Asha's in-progress *Q4 investor deck* (due Tue) loses its Monday. Tuesday also holds her review of Chitra's in-progress *Town hall deck*, which stays put, so the deck spills into Wednesday and is At-risk. South's own work doesn't move.
  - **Invariants.** Five capacity changes (three Interruptions, two holidays) × three groups of settings. Each checks that untouched Designers keep their own work and the QC blocks they do for it, and that no day is over capacity. QC blocks stay on the Reviewer after production, and contiguity holds. Without pre-emption, a Job in progress moves only if one of its days was overbooked. Turning off the release rule fails ten tests, invariants among them.
- **Adapter.** `obt_interruption` and `obt_publicholiday` are now written tables. `confirm` writes the change's row first, then the moved pieces, then the audit record. The audit name reads "Interruption: Ben, 1.5h on 2026-11-02" or "Public holiday: North office on 2026-11-02". The entity set `obt_publicholidaies` follows Dataverse's rule for names ending in y, and needs checking against the solution. So does `obt_interruptions`.
- **UI.** "Log an Interruption" (Designer, day, hours lost) and "Add a public holiday" (office, day; days already a holiday are disabled) open forms. Both go to the same proposal panel as an urgent Job.

Decisions to confirm or revisit:

- **Who logs the Interruption.** Story 16 says a Designer logs it. Here the Lead logs it on the timeline, because nothing moves until the Lead approves. If Designers log Interruptions in their Time entries instead, a row already in Dataverse arrives without a proposal. The timeline would then load days that are over capacity, and needs a "re-check" action to build the proposal. The same goes for holidays added through a model-driven form rather than the timeline.
- **A holiday re-plans everyone in the office,** as this ticket says, even Designers who had nothing on that day. Re-planning a Designer from scratch can reshuffle their week a little even when nothing needed to move. Touching only the Designers with work planned that day would ripple less.
- **Releasing a Job in progress re-plans it in full,** not just the hours that no longer fit. Because it goes first, its pieces before the lost day usually land where they were, but nothing guarantees it. Keeping the Job's untouched pieces exactly would need a partial re-plan.
- **The ripple note about frozen Reviewers** lists every changed Job whose QC block sits with them, even when the block itself didn't move (Elena's reviews of Ben's teaser and cutdowns, in the walkthrough). This is 06's wording, and it reads more broadly here.
- **A `fits` Interruption changes no one's plan,** so its audit record lists no changed Designers and the notification flow sends nothing.
- **Holidays cross Divisions.** An office can hold Designers from several Divisions, so a Lead adding a holiday re-plans Designers outside their own Division. The Interruption form is limited to the Lead's Division; the holiday form isn't. Should adding holidays be the Program Coordinator's job, or happen outside the timeline entirely (reference data in a model-driven form, plus the re-check above)?
- **Interruptions on days with no capacity left.** An Interruption on a leave day or holiday, or one larger than what is left of the day, is accepted and saved after a `fits` confirm. It changes nothing in the plan. Refuse it, or keep it as a record of lost time?
- **A `fits` confirm checks nothing for staleness.** It moves no pieces, so `confirm` has no Job to compare. If someone else adds work to that day between proposing and confirming, the saved Interruption can leave the day overbooked. The re-check action above would catch it on the next load.
- **A released Job in progress goes ahead of all other moving work,** whatever the priority setting, so that without pre-emption nothing jumps ahead of it.
