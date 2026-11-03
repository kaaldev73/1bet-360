# 11: Emergency leave: Critical and Held

**What to build:** A Lead records emergency leave for a Designer and sees every affected Job. Each Job comes with a suggestion: Critical if its deadline is within 2 working days of the leave starting, otherwise Held. The Lead can override any suggestion. The Reflow proposal reassigns Critical Jobs and pauses Held Jobs until the Designer returns, flagging them for deadline renegotiation. It shows which of the absent Designer's QC blocks need another Reviewer. When no one can take a Critical Job, it says whether changing that Job's Reviewer would free someone to take it.

**Blocked by:** 09 (reassignment), 10 (Reviewer suggestions)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch, walkthroughs `leave` and `reviewer`.

- [x] The affected Jobs are the absent Designer's active Jobs with production planned inside the leave, or with a deadline inside it
- [x] The suggested decision follows the 2-working-day rule, and the Lead's overrides are carried in the `leave` change
- [x] Critical Jobs may be reassigned even if in progress, within scope
- [x] Held Jobs have nothing planned before the return day. The Job table gains Held, renegotiation and Critical flags, set on approval
- [x] The proposal shows which Held Jobs would still make their deadline (provisional default: all Held Jobs are still flagged)
- [x] The absent Designer's QC blocks get Reviewer suggestions
- [x] Engine scenario tests: `leave` (no one in Global can take the Q4 investor deck, and the hint names the Reviewer change that would free Chitra) and `reviewer`

## Comments

**2026-11-03, implemented ahead of 01 (everything that doesn't need an environment).** Every box is ticked against the engine and the in-memory Dataverse fake. Two things are still unchecked:

- **The UI hasn't been checked by eye in the harness.** "Record emergency leave" opens a form with the Designer, From and To. As the days are picked, it lists the affected Jobs, each with its suggestion and a Critical/Held choice. The proposal panel lists "Jobs affected by the leave" with a "Make Critical" / "Make Held" button, which builds the proposal again with that decision. Changed Jobs show "Critical" or "Held until … · deadline flagged for renegotiation", and so do their tooltips on the grid.
- **Writes against a real Dataverse.** Approval writes an `obt_leave` row, and for each affected Job `obt_critical`, or `obt_helduntil` (the return date) with `obt_renegotiate`. These go in the same commit as the pieces. They are new Job columns, so ticket 01's solution needs them.

Done:

- **Engine.**
  - `Change` gains `{ type: 'leave'; designerId; from; to; decisions? }`.
  - New public queries: `jobsAffectedByLeave` and `suggestLeaveDecision` (`deadline - from <= 2` working-day indexes, as the prototype does).
  - `Proposal.leaveDecisions` is `{ jobId, suggested, decision, onTime }`. `onTime` is how the proposal shows which Held Jobs would still make their deadline. A note says so, and the Job is flagged anyway.
  - A Job gains `heldUntil` and `renegotiate`. `JobOutcome` gains `held`, and `JobChange` gains `leave: 'critical' | 'held'`.
  - The absent Designer is touched. Held Jobs are planned from the return day, and a Held Job in progress with pieces before then is released.
  - Critical Jobs go through the normal reassignment, in progress or not, within scope. With reshuffle only, no reassignment happens, and a note says so. A Critical Job left At-risk with the absent Designer gets a note. If its Reviewer has the Skill and is within scope, the note says that giving the Job another Reviewer would free them to take it.
  - The QC blocks the absent Designer was due to do during the leave get a note and a Reviewer suggestion, whatever their outcome.
  - With no Job affected and nothing planned in the leave, the change fits.
- **Scenario tests (sample team).**
  - **`leave`.** Within Global, no one can take the Q4 investor deck, and the note names Chitra. The brochure and the annual report are Held until Thu 5 Nov, and the annual report would still make its deadline. Town hall deck and Social post set need another Reviewer (Farah and Gopal are suggested). Only Asha is re-planned. With any Division allowed, the investor deck goes to Elena. With the brochure marked Critical, it goes to Farah on time, with Ben pulled in to review it.
  - **`reviewer`.** It now uses the leave change instead of leave put on the schedule. Accepting Farah puts the Town hall deck on time.
  - The new invariant suite runs 5 leaves under 4 groups of settings. Checks: no deadline moves, nothing on leave days or before a Held Job's return, capacity is respected, QC blocks stay on the Reviewer after production, and frozen Designers keep their work.

Decisions to confirm or revisit:

- **Held Jobs don't count when scoring a reassignment or pulling someone in,** and they never move or get a QC-late Reviewer suggestion. They are waiting for the renegotiation anyway.
- **A Critical Job can move to someone who finishes it no sooner.** That happens when freeing the absent Designer's days brings other Jobs forward, because the existing rule is "fewer At-risk Jobs, or less lateness, overall". In the `leave` walkthrough with any Division allowed, the investor deck goes to Elena and finishes on Mon 9 Nov, the same day as staying with Asha (whose version waits for Chitra's review). Asha's reviews then move forward. Should a Critical move have to put that Job itself on time, or at least earlier?
- **The `reviewer` walkthrough differs from the prototype.** The prototype ends with "only the Held brochure is still At-risk". Here the investor deck is At-risk too, because it stays with Asha: the prototype re-planned everyone, so Hana's week could make room for it.
- **The hint checks eligibility only.** It says that giving the Job another Reviewer would free the current Reviewer to take it, when that Reviewer has the Skill and is within scope. It doesn't check that they would finish it on time. Accepting it (for example with Farah reviewing the investor deck) gives the deck to Chitra, where it is still late.
- **A Job is Critical or Held, not both.** A later leave's decision replaces an earlier one. The renegotiation flag stays once set.
- **A Held Job resumes once its return day is no longer after the window start.** The adapter loads the date as it is, and the engine decides.
- **The 2 working days count window days, holidays included,** as the prototype does.
