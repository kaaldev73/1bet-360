# 08: Interruptions and regional public holidays as changes

**What to build:** When a Designer logs an Interruption, or a regional public holiday is added for an office, the system re-checks the affected Designers' plans. The Lead gets either a fit to confirm or a Reflow proposal.

**Blocked by:** 06 (Reflow proposal)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch, walkthrough `interruption`.

- [ ] The engine accepts `interruption` and `holiday` changes, which reduce or zero the affected days' capacity
- [ ] A holiday change touches every Designer in that office
- [ ] Logging an Interruption from the app produces the proposal for the Lead. Nothing moves until it is approved
- [ ] Engine scenario tests: the prototype's `interruption` walkthrough, and a holiday that pushes a Job At-risk
