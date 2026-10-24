# 06: Reflow proposal with touched-only ripple: approve or reject

**What to build:** When an urgent Job doesn't fit, the Lead gets a Reflow proposal. It re-plans only the Designers the change lands on, freezes everyone else, shows each changed Job before and after, lists the Jobs still At-risk, and explains notable effects in plain-English notes. The Lead approves it in one action or rejects it. On approval, the Designers whose plans changed are notified.

**Blocked by:** 05 (urgent Job that fits)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch, walkthroughs `urgent` and `ripple`.

- [ ] The engine returns a proposal of kind `reflow` when fit-first fails. Only touched Designers are re-planned, and every other Designer keeps exactly their allocations
- [ ] The proposal lists `changes` (before/after per changed Job), the outcomes with At-risk Jobs and reasons, and `notes`
- [ ] The UI shows the proposal alongside the current plan, with approve and reject
- [ ] Approval replaces the planned allocations of every changed Designer, all in one operation. Rejection changes nothing
- [ ] A Power Automate flow notifies each Designer whose plan changed on approval
- [ ] The audit record captures approve or reject, who, when, and the summary
- [ ] Invariant test across scenarios: untouched Designers' allocations are identical before and after
- [ ] Engine scenario test: the prototype's `urgent` walkthrough, with touched-only ripple
