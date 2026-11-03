# 12: Peer review QC and Rework, plus the QC timing, QC size and Rework settings

**What to build:** When a Job reaches peer review QC, its QC block is placed or confirmed on the Reviewer. When a Job fails peer review QC or lead review, the Lead enters the Rework hours. They re-enter the schedule on the same Designer, with a new QC block. Leads choose three more settings:
- QC block timing (up front, or only at peer review QC)
- QC block size (15% of Estimated hours, or entered by the Lead per Job)
- how Rework re-enters the plan (queued by deadline, jumping to the front, or not planned)

**Blocked by:** 07 (settings surface)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch, walkthroughs `qc` (Q4) and `rework` (Q6).

- [ ] The engine accepts `peer-review` and `rework` changes. Rework goes back to work in progress on the same Designer, with a new QC block
- [ ] The Planning settings record gains the QC timing, QC size and Rework options. Defaults: up front · 15% fraction · queue
- [ ] With "entered by the Lead", the Job's QC block hours field is used
- [ ] Moving a Job to peer review QC, or recording a failed review, in the app produces a fit or a Reflow proposal
- [ ] Jobs already in peer review QC load from Dataverse with their QC allocations and show on the Reviewer's row (from 04: the adapter skips them today, so a Reviewer's row looks free during QC that's already under way)
- [ ] Engine tests show each option producing a different proposal on the same input (the prototype's Q4 and Q6 walkthroughs, including Rework at the front pre-empting the Reviewer's in-progress Job)
