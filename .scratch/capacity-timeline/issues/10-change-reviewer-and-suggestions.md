# 10: Changing the Reviewer, plus Reviewer suggestions

**What to build:** A Lead can change a Job's Reviewer at any time, on its own or alongside a pending change, and only that Job's QC block moves. A Reflow proposal suggests a new Reviewer in two cases: when a QC block would finish after the deadline, and when a QC block forced the current Reviewer's own work to move. If no one can take the QC block in time, the proposal says so. The Lead can accept a suggestion straight from the proposal.

**Blocked by:** 06 (Reflow proposal)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch, walkthroughs `reviewer` and `ripple`.

- [ ] The engine accepts a `change-reviewer` change, and a `reviewers` map on any change. Only those Jobs' QC blocks are re-placed
- [ ] A suggested Reviewer has the Job's Skill, isn't its Designer, fits the QC block in free time before the deadline, and comes from the Designer's own Division where possible
- [ ] `reviewerSuggestions` reports `to: null` when no one qualifies
- [ ] Accepting a suggestion rebuilds the proposal with that Reviewer change
- [ ] Engine scenario tests: `ripple` moves 1 Job once the suggested Reviewer is accepted, and `reviewer` suggests the expected Reviewer
