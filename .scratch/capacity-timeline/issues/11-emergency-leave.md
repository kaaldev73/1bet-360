# 11: Emergency leave: Critical and Held

**What to build:** A Lead records emergency leave for a Designer and sees every affected Job. Each Job comes with a suggestion: Critical if its deadline is within 2 working days of the leave starting, otherwise Held. The Lead can override any suggestion. The Reflow proposal reassigns Critical Jobs and pauses Held Jobs until the Designer returns, flagging them for deadline renegotiation. It shows which of the absent Designer's QC blocks need another Reviewer. When no one can take a Critical Job, it says whether changing that Job's Reviewer would free someone to take it.

**Blocked by:** 09 (reassignment), 10 (Reviewer suggestions)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch, walkthroughs `leave` and `reviewer`.

- [ ] The affected Jobs are the absent Designer's active Jobs with production planned inside the leave, or with a deadline inside it
- [ ] The suggested decision follows the 2-working-day rule, and the Lead's overrides are carried in the `leave` change
- [ ] Critical Jobs may be reassigned even if in progress, within scope
- [ ] Held Jobs have nothing planned before the return day. The Job table gains Held, renegotiation and Critical flags, set on approval
- [ ] The proposal shows which Held Jobs would still make their deadline (provisional default: all Held Jobs are still flagged)
- [ ] The absent Designer's QC blocks get Reviewer suggestions
- [ ] Engine scenario tests: `leave` (no one in Global can take the Q4 investor deck, and the hint names the Reviewer change that would free Chitra) and `reviewer`
