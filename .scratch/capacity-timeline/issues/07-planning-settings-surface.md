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
- [ ] The engine honours each option. In-progress Jobs move only when pre-emption is on (or the Job is Critical, see 11)
- [ ] A proposal records and shows the settings it was built with
- [ ] Changing a setting while a proposal is pending discards it and builds a new one
- [ ] Engine tests show each option producing a different proposal on the same input (the prototype's Q1–Q3 walkthroughs)
- [ ] Invariant test: with "must be contiguous", split pieces sit on consecutive working days that have capacity
