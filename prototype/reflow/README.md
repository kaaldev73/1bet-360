# PROTOTYPE: reflow and day-splitting (throwaway)

This lives on the `prototype/reflow` branch only. It's a primary source for the spec, not production code.

**Question:** do the reflow and day-splitting rules feel right on realistic schedules? See `docs/handoffs/0001-reflow-prototype.md`.

## Run it

- **Clickable demo:** open `reflow-demo.prototype.html` in a browser (double-click). It's one self-contained file and works offline.
- **CLI:** `node prototype/reflow/cli.prototype.ts [urgent|squeeze|interruption|qc|surge|leave|rework]` prints each Designer's days before and after every step.
- **After editing:** `node prototype/reflow/build.prototype.ts` rebuilds the HTML from the `.ts` modules and `page.prototype.html`.

## Files

| File | What it is |
| --- | --- |
| `reflow.prototype.ts` | The pure logic, with `proposeReflow(schedule, change, policies) → proposal`. No DOM. This is the part that might lift into the PCF component. |
| `sample-team.prototype.ts` | An invented team of 8 Designers in 4 Divisions with 23 Jobs. Global is busy and Business Optimization has spare time. |
| `scenarios.prototype.ts` | The 7 guided walkthroughs, shared by the CLI and the demo. |
| `cli.prototype.ts`, `page.prototype.html`, `build.prototype.ts` | Throwaway shells. |

## How the prototype plans (the assumptions it makes)

- Every active Job is planned **as soon as possible**, in priority order, across the whole team. Production goes on the Designer. The QC block goes on the Reviewer, starting on the day production finishes.
- A change first tries to **fit without moving anything already planned**. If it fits, the Lead just confirms it. Otherwise the whole team is re-planned and that becomes a **Reflow proposal**.
- At-risk means production or the QC block finishes after the deadline. Lead review and final PDF inspection aren't modelled.
- A Job is only moved to another Designer if that Designer has the Job's Skill, isn't its Reviewer, and the move reduces At-risk Jobs or lateness. In-progress Jobs are only moved when they're Critical.
- The planning window is 15 working days from Mon 2 Nov 2026. Time doesn't advance.

## What the walkthroughs show (agent's observations, not decisions)

1. **Q1, priority and pre-emption.** With earliest deadline first, an urgent Job due later waits behind nearer deadlines. "Urgent to the front" puts it first. With pre-emption, Asha's in-progress deck slips. Her QC block on Chitra's *Town hall deck* also slips, which makes **Chitra's** Job At-risk. Pre-emption spreads to other Designers through QC blocks.
2. **Q2, granularity.** After a 1.5h Interruption, whole-hour splits leave 0.5h of the day unusable and re-size Jobs across the whole team. "Any amount" produces pieces like 6.1h and 3.9h, which nobody would plan by hand.
3. **Q3, skipping days.** Squeezing a 7h Job into leftover time gives 5h Tue, 1h Wed and then 1h the following Tue, skipping three working days. With "must be contiguous" it fits as 6h + 1h on two consecutive days, still without moving anything.
4. **Q4, QC blocks.** If QC blocks are only planned at peer review, Reviewers look free until a Job arrives. Then the Reviewer's day changes the same day and triggers a reflow. Also, a QC block takes its Job's priority, not the Reviewer's.
5. **Q5, scope.** Within Global, the 16h board pack can only go to Ben (Chitra is its Reviewer), and it's still At-risk. With any Division it goes to Gopal in Business Optimization and is on time, but Gopal's own *Training poster* moves back.
6. **Q6, Rework.** "Jump to the front" puts the Rework ahead of the Designer's in-progress Job. It also puts the Rework's new QC block ahead of the **Reviewer's** in-progress Job. "Not planned" always fits, which hides the cost.

### Other things the prototype surfaced

- **Emergency leave and Skills.** No one in Global can take Asha's Critical *Q4 investor deck*. The only other Designer with the presentation Skill is Chitra, and she is its Reviewer. Is reassigning outside the Division, or swapping the Reviewer, the expected fix?
- **Held flags too much.** *Annual report spreads* is flagged for deadline renegotiation even though it still makes its deadline after Asha returns. Should Held only flag Jobs that would actually miss?
- **Reviewer on leave.** QC blocks wait for the absent Reviewer. There's no rule yet for changing the Reviewer.
- **Ripple size.** A single change can move more than a dozen Jobs, many on other Designers, through QC blocks and because the planner re-plans everyone. Should a reflow freeze Designers it doesn't need to touch?
- **As-soon-as-possible planning.** Every schedule is front-loaded, so all slack sits at the end of the window and almost any urgent near-term Job triggers a reflow. Is that the planning style the Leads want, or should Jobs be planned nearer their deadlines with a buffer?

## Answers (the user decides)

| # | Question | Answer |
| --- | --- | --- |
| 1 | Priority order; can urgent work pre-empt an in-progress Job? | _open_ |
| 2 | Split granularity | _open_ |
| 3 | May a split Job skip days? | _open_ |
| 4 | When and how big is a QC block? | _open_ |
| 5 | Reshuffle one Designer, or move Jobs across Divisions? | _open_ |
| 6 | How does Rework re-enter the schedule? | _open_ |
