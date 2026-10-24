# 09: Reassignment within scope, plus the pull-in fallback

**What to build:** When a Designer can't finish a Job in time, a Reflow proposal can move it to another Designer who has the Job's Skill and isn't its Reviewer, within the scope the Lead allows (same Division, reshuffle only, or any Division). The moved Job goes into that Designer's free time. If keeping everyone else frozen would leave a Job At-risk, the engine pulls in one more Designer at a time, and the proposal names who and why.

**Blocked by:** 07 (settings surface)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch, walkthroughs `surge` (Q5) and `ripple`.

- [ ] A scope setting (default: same Division) is added to Planning settings
- [ ] Reassignment candidates have the Job's Skill, aren't its Reviewer, and are within scope. A move is proposed only if it reduces At-risk Jobs or lateness
- [ ] In-progress Jobs are not reassigned unless Critical
- [ ] A reassigned Job lands in the receiving Designer's free time, and their own Jobs don't move
- [ ] The pull-in fallback is automatic. Each pulled-in Designer is listed in the proposal with the Jobs that needed them, plus a note. (Provisional default; see the spec's Further Notes)
- [ ] The proposal shows reassignments as from → to
- [ ] Engine scenario tests: `surge` under each scope, and `ripple` (the 16h board pack moves 5 Jobs with touched-only ripple)
