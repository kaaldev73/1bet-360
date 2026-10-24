# 04: QC blocks on the Reviewer

**What to build:** Every Job's QC block shows on its Reviewer's row, labelled with the Job, and counts against the Reviewer's Production capacity, not the producing Designer's. A Job whose QC block finishes after its deadline is At-risk, with the reason "QC block late".

**Blocked by:** 03 (timeline on Dataverse)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch, walkthrough `qc`.

- [ ] QC blocks are planned up front, on the Reviewer, starting no earlier than the day the Job's production finishes
- [ ] QC block size = 15% of Estimated hours, rounded up to 0.5h
- [ ] The Job table gains a QC block hours field (used later by the Lead-entered option in 12)
- [ ] An At-risk outcome says whether production or the QC block is late
- [ ] The UI shows QC blocks on the Reviewer's row, visually distinct from production and labelled with the Job
- [ ] Invariant tests: QC blocks are always on the Reviewer and never start before production finishes
