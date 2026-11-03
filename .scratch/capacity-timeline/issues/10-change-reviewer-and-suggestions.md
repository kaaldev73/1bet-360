# 10: Changing the Reviewer, plus Reviewer suggestions

**What to build:** A Lead can change a Job's Reviewer at any time, on its own or alongside a pending change, and only that Job's QC block moves. A Reflow proposal suggests a new Reviewer in two cases: when a QC block would finish after the deadline, and when a QC block forced the current Reviewer's own work to move. If no one can take the QC block in time, the proposal says so. The Lead can accept a suggestion straight from the proposal.

**Blocked by:** 06 (Reflow proposal)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch, walkthroughs `reviewer` and `ripple`.

- [x] The engine accepts a `change-reviewer` change, and a `reviewers` map on any change. Only those Jobs' QC blocks are re-placed
- [x] A suggested Reviewer has the Job's Skill, isn't its Designer, fits the QC block in free time before the deadline, and comes from the Designer's own Division where possible
- [x] `reviewerSuggestions` reports `to: null` when no one qualifies
- [ ] Accepting a suggestion rebuilds the proposal with that Reviewer change
- [x] Engine scenario tests: `ripple` moves 1 Job once the suggested Reviewer is accepted, and `reviewer` suggests the expected Reviewer

## Comments

**2026-11-03, implemented ahead of 01 (everything that doesn't need an environment).** One box is still open:

- **Accepting a suggestion from the proposal.** The panel lists "Suggested Reviewers" with an Accept button, which builds the proposal again from the current plan with the pending change plus `reviewers: { [jobId]: to }`. A toolbar "Change a Reviewer" form does the same alongside a pending proposal, or proposes a `change-reviewer` on its own. The panel shows "Reviewer: Asha → Farah" on each changed Job. None of this has been checked by eye in the harness. Approving writes the Job's new `obt_reviewer_value` in the same commit as its pieces, tested against the in-memory fake only.

Done:

- **Engine.**
  - `Change` is now `(... | { type: 'change-reviewer'; jobId; reviewerId }) & { reviewers? }`. Each Reviewer change must name a Job and Designer the schedule has (an urgent Job the change adds counts), can't be the Job's own Designer, and must have the Job's Skill (the spec's provisional default). Anything else is refused. Existing data isn't checked: the sample team has Dev reviewing a presentation.
  - **Only those QC blocks move.** Fit first re-places the QC blocks of Jobs with a new Reviewer into free time, alongside the change's own fit. It fits only if none of them is late or unplanned. Otherwise the reflow re-places them too, including for a Job in progress that stays pinned. `change-reviewer` alone touches no one, so if the QC block doesn't fit, only pull-in (and reassignment) can find it a place. `replan` with `reviewers` keeps pinned Jobs in progress and only re-places their QC blocks.
  - `JobChange.reviewer` is `{ from, to }`. A Job whose Reviewer changed is listed even if its pieces don't change.
  - **`Proposal.reviewerSuggestions`, for reflows only.** A suggestion is made for Jobs At-risk only because of the QC block (late or unplanned), and for Jobs whose own Reviewer was pulled in for them. The suggested Reviewer has the Skill, isn't the Job's Designer or current Reviewer, and fits the whole QC block into free time in the proposal's plan, from the day production finishes, by the deadline. Ties go first to the Job's Designer's Division, then the earliest finish, then the earlier Designer in the team. `to: null` and `qcFinish: null` when no one qualifies.
  - **Notes.** "Farah could review "Town hall deck" instead of Asha, and finish its QC block by the deadline." / "…which would leave Chitra's own work where it is." / "No one with the "print" Skill can fit the QC block for "J1" in their free time before its deadline." A Reviewer change alongside another change reads "Farah reviews "X" instead of Asha."
- **Scenario tests (sample team).**
  - **`ripple`.** The board pack under any Division (Farah, Chitra pulled in) now suggests Gopal (Farah's Division) for its review, on Thu 5 Nov. Accepted, the proposal changes 1 Job (U3, to Farah, reviewed by Gopal on Thu 5 Nov). No one is pulled in, and every other piece stays where it was.
  - **`reviewer`.** See below for how leave is stood in. With Asha away Mon to Wed, the Town hall deck is QC-late, and the suggestion is Farah (no one else in Global has the presentation Skill). Accepted, it's on time. On the plan built around the leave, a `change-reviewer` to Farah fits and moves only its QC block, to Tue 3 Nov.
  - The urgent-Job and less-capacity invariant loops check every suggestion: it has the Skill, isn't the Designer or current Reviewer, finishes by the deadline, and fits make none. Removing the "not its Designer" rule or the Division preference fails tests.
- **Earlier expectations changed.** Two existing notes lists gain a suggestion. Ticket 05's "pulls in a full Reviewer" now also suggests "reviewer". Surge under any Division also suggests Gopal.

Decisions to confirm or revisit:

- **The `reviewer` walkthrough without the leave change.** Leave as a change is ticket 11. Until then the test puts Asha's leave on the schedule and uses `replan`, which re-plans everyone, so it can't show "only its QC block moves" with it. A separate `change-reviewer` test shows that. Ticket 11 should re-run the walkthrough with the leave change. The prototype's "only the Held brochure is still At-risk" depends on Critical/Held, so it isn't checked here.
- **Suggestions use the proposal's free time.** In `ripple`, Gopal's free time is measured after Chitra was pulled in. Accepting rebuilds the proposal, which can differ. That's why the Lead accepts into a new proposal rather than having the suggestion applied in place.
- **Jobs late in production get no suggestion,** even if their QC block is also late, because a new Reviewer can't put them on time.
- **A Reviewer change with no QC block planned** (production doesn't fit) moves nothing and fits.
- **Fits proposals never suggest,** even when a Job was already QC-late before the change.
- **A `change-reviewer` that doesn't fit isn't limited to that QC block.** It goes through the normal reflow, so the pull-in fallback (or reassignment) can move the new Reviewer's own work, or the Job itself, and the notes say so. Story 36 ("only that Job's QC block moves") holds whenever it fits. The alternative is to leave the Job At-risk and let the Lead pick someone else. Confirm with the Leads.
