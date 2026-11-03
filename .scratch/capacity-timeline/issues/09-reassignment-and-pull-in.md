# 09: Reassignment within scope, plus the pull-in fallback

**What to build:** When a Designer can't finish a Job in time, a Reflow proposal can move it to another Designer who has the Job's Skill and isn't its Reviewer, within the scope the Lead allows (same Division, reshuffle only, or any Division). The moved Job goes into that Designer's free time. If keeping everyone else frozen would leave a Job At-risk, the engine pulls in one more Designer at a time, and the proposal names who and why.

**Blocked by:** 07 (settings surface)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch, walkthroughs `surge` (Q5) and `ripple`.

- [ ] A scope setting (default: same Division) is added to Planning settings
- [x] Reassignment candidates have the Job's Skill, aren't its Reviewer, and are within scope. A move is proposed only if it reduces At-risk Jobs or lateness
- [x] In-progress Jobs are not reassigned unless Critical
- [x] A reassigned Job lands in the receiving Designer's free time, and their own Jobs don't move
- [x] The pull-in fallback is automatic. Each pulled-in Designer is listed in the proposal with the Jobs that needed them, plus a note. (Provisional default; see the spec's Further Notes)
- [ ] The proposal shows reassignments as from → to
- [x] Engine scenario tests: `surge` under each scope, and `ripple` (the 16h board pack moves 5 Jobs with touched-only ripple)

## Comments

**2026-11-03, implemented ahead of 01 (everything that doesn't need an environment).** Two boxes are still open:

- **The scope setting in Dataverse.** The engine has `scope` (default `division`). The adapter reads and writes a new `obt_reassignscope` choice column on `obt_planningsettings` (blank means same Division), and the settings form has a "Reassign Jobs to" picker. The column isn't in a solution yet (ticket 03), and none of this has run against Dataverse.
- **From → to in the proposal.** The panel shows "Reassigned: Asha → Farah" on each moved Job, and lists pulled-in Designers with their Jobs. It hasn't been checked by eye in the harness. Approving a reassignment writes the Job's new `obt_designer` in the same `$batch` changeset as its pieces. This is tested against the in-memory fake only.

Done:

- **Engine.**
  - `PlanningSettings.scope` is `division` · `designer` · `any-division`. `Job.critical` marks a Critical Job. Ticket 11 sets it and adds the Dataverse column.
  - `Proposal.pulledIn` lists `{ designerId, forJobs }`. A moved Job's `JobChange` carries `reassigned: { from, to }`.
  - **Reassignment.** After the touched-only plan, while Jobs are At-risk, the engine tries giving each one to every candidate and makes the single best move. It repeats until no move helps.
    - A candidate has the Job's Skill, isn't its Reviewer, and is within scope of the Job's original Designer's Division.
    - "Best" means fewer At-risk Jobs, then less lateness, then fewer pull-ins. Ties go to the earlier Job, then the earlier Designer in the team.
    - Only a move that beats staying put is proposed. Jobs in progress move only when Critical.
    - The moved Job is planned in full into the receiver's free time. The receiver is never pulled in.
    - Scope `designer` never reassigns.
  - **Pull-in.** This applies to every touched-only reflow (urgent Job, Interruption, holiday), not only reassignments. While Jobs are At-risk, the engine pulls in the one Designer whose re-planned days save the most of them. Candidates are Designers holding a piece of an At-risk Job, or its Designer or Reviewer. It stops when no one saves anything.
  - **Notes.** A move reads "\"Board pack\" moves from Asha to Farah, into Farah's free time." A pull-in reads "Chitra's own work moves too, to keep \"Board pack\" on time." Pulled-in Designers drop out of the frozen-Reviewer ripple note.
- **Scenario tests (sample team), the board pack.**
  - **`surge`.** Under `designer`, it stays with Asha, At-risk, finishing Mon 9 Nov. Under `division`, it also stays with Asha (see below). Under `any-division`, it goes to Farah (Tue to Thu, 4h + 5.5h + 6.5h), and Chitra is pulled in to review it on Thu 5 Nov.
  - **`ripple`.** The same proposal changes 5 Jobs (J3, J9, J17, J19, U3). Asha's and Chitra's days match the prototype's touched-only run, and everyone else keeps every piece.
  - Small-team tests cover each candidate rule, lateness, and Critical. Mutating any rule fails a test.
  - **Invariants.** A fourth settings case (any Division) is added. Every proposed move is checked against the candidate rules. The frozen-Designer invariants now exclude pulled-in Designers, as the spec states them.
- **Earlier expectations changed by pull-in.**
  - Ticket 05's "a QC block on a full Reviewer can stay late" is now "pulls in a full Reviewer", plus a case where pulling in saves nothing.
  - Q1 keep-order: Ben is pulled in, which saves the Brand refresh brochure.
  - Q1 with pre-emption: Ben and Chitra are pulled in, which saves the brochure and the Q4 investor deck. The Town hall deck is still At-risk.

Decisions to confirm or revisit:

- **Surge under `division` differs from the prototype.** The prototype gives the board pack to Ben, but it re-planned everyone and its score sums every Job's finish day. Under touched-only ripple, Ben's free time starts Tue 10 Nov, so it would finish Thu 12 Nov against Asha's Mon 9 Nov. That adds lateness, so by this ticket's rule it isn't proposed. Under `any-division`, the prototype also re-ran to Farah, not Gopal, who only appeared when everyone was re-planned.
- **Receivers aren't pulled in.** A move to Ben, with Ben pulled in so the moved Job goes ahead of his own, could save a Job (a small-team case found this). It's refused, to keep "their own Jobs don't move". The Lead could still get there by hand.
- **Lateness is counted in whole working days,** the later of production and the QC block, summed. Unplanned work counts as finishing the day after the window. A move that saves hours within the same late day doesn't count as less late. Overtime (13) reasons in hours, so this may want to become hours.
- **Greedy, one step at a time.** Moves and pull-ins are tried one at a time. A rescue that needs two Designers pulled in together (neither helps alone) isn't found. Ben for the board pack under `division` is one: it would need Ben and Chitra pulled in together.
- **`replan` doesn't reassign.** It re-plans everyone on their own Designers.
- **Pull-in under scope `designer`.** "No reassignment" doesn't mean "no ripple": pull-in still applies.
