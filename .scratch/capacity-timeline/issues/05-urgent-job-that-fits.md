# 05: Urgent Job that fits: fit first, then confirm

**What to build:** A Lead adds an urgent Job from the timeline. The system first tries to fit it into free time without moving anything already planned. If it fits with no new At-risk Job, the Lead sees where it lands, confirms it, and it is saved. This ticket introduces the whole proposal lifecycle (build → show → confirm → write back → audit) on the simplest case. A change that doesn't fit is reported as "needs a reflow" until 06.

**Blocked by:** 04 (QC blocks)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch, walkthroughs `urgent` and `squeeze`.

- [ ] The engine accepts an `urgent-job` change and returns a proposal of kind `fits` when the Job and its QC block fit without moving existing allocations or creating an At-risk Job
- [ ] On confirm, the adapter writes the new Job's planned allocations to Dataverse in one operation. Nothing is written before confirmation
- [ ] A Reflow proposal record is stored for audit: the change, a summary, who confirmed it and when. Dataverse auditing is on for Jobs and Planned allocations
- [ ] Cancelling leaves the plan unchanged
- [ ] Engine scenario test: the prototype's `squeeze` case fits without moving anything
- [ ] Only the Lead role can confirm
