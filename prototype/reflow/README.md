# PROTOTYPE: reflow and day-splitting (throwaway)

This lives on the `prototype/reflow` branch only. It's a primary source for the spec, not production code.

**Question:** do the reflow and day-splitting rules feel right on realistic schedules? See `docs/handoffs/0001-reflow-prototype.md`.

## Run it

- **Start here, explained step by step:** open `walkthrough.prototype.html`. It's a read-only page that replays the 10 walkthroughs top to bottom with plain-English notes. Rebuild it with `node prototype/reflow/walkthrough.prototype.ts`.
- **Clickable demo:** open `reflow-demo.prototype.html` in a browser (double-click). It's one self-contained file and works offline.
- **CLI:** `node prototype/reflow/cli.prototype.ts [urgent|squeeze|interruption|qc|surge|leave|rework|ripple|reviewer|overtime]` prints each Designer's days before and after every step.
- **After editing:** `node prototype/reflow/build.prototype.ts` rebuilds the HTML from the `.ts` modules and `page.prototype.html`.

## Files

| File | What it is |
| --- | --- |
| `reflow.prototype.ts` | The pure logic, with `proposeReflow(schedule, change, policies) → proposal`. No DOM. This is the part that might lift into the PCF component. |
| `sample-team.prototype.ts` | An invented team of 8 Designers in 4 Divisions with 23 Jobs. Global is busy and Business Optimization has spare time. |
| `scenarios.prototype.ts` | The 10 guided walkthroughs, shared by the CLI and the demo. |
| `cli.prototype.ts`, `page.prototype.html`, `build.prototype.ts` | Throwaway shells. |

## How the prototype plans (the assumptions it makes)

- Every active Job is planned **as soon as possible**, in priority order, across the whole team. Production goes on the Designer. The QC block goes on the Reviewer, starting on the day production finishes.
- A change first tries to **fit without moving anything already planned**. If it fits, the Lead just confirms it. Otherwise the whole team is re-planned and that becomes a **Reflow proposal**.
- At-risk means production or the QC block finishes after the deadline. Lead review and final PDF inspection aren't modelled.
- A Job is only moved to another Designer if that Designer has the Job's Skill, isn't its Reviewer, and the move reduces At-risk Jobs or lateness. In-progress Jobs are only moved when they're Critical.
- The planning window is 15 working days from Mon 2 Nov 2026. Time doesn't advance.
- **Ripple** (`ripple: 'touched-only'`, decided). Only the Designers a change lands on are re-planned. Everyone else's work stays put. A Job given to someone else, or a QC block that has to move, goes into their free time. If that would leave a Job At-risk, the planner pulls in one more Designer at a time and says so in the proposal. The default is still `'everyone'` so walkthroughs 1 to 7 keep their numbers.
- **Changing the Reviewer** (decided). The Lead can change any Job's Reviewer, on its own or alongside a pending change. Only that Job's QC block moves. A proposal suggests a new Reviewer when a QC block would be late, or when it forced the current Reviewer's own work to move. A suggested Reviewer has the Job's Skill, isn't its Designer, can fit the QC block in free time before the deadline, and is preferably in the Designer's own Division.
- **Overtime** (new). The Lead approves Overtime hours for a Designer on a day. They add to that day's Production capacity, the Designer's days are re-planned to use them, and the proposal totals them per Designer for payment.

## What the walkthroughs show (agent's observations, not decisions)

1. **Q1, priority and pre-emption.** With earliest deadline first, an urgent Job due later waits behind nearer deadlines. "Urgent to the front" puts it first. With pre-emption, Asha's in-progress deck slips. Her QC block on Chitra's *Town hall deck* also slips, which makes **Chitra's** Job At-risk. Pre-emption spreads to other Designers through QC blocks.
2. **Q2, granularity.** After a 1.5h Interruption, whole-hour splits leave 0.5h of the day unusable and re-size Jobs across the whole team. "Any amount" produces pieces like 6.1h and 3.9h, which nobody would plan by hand.
3. **Q3, skipping days.** Squeezing a 7h Job into leftover time gives 5h Tue, 1h Wed and then 1h the following Tue, skipping three working days. With "must be contiguous" it fits as 6h + 1h on two consecutive days, still without moving anything.
4. **Q4, QC blocks.** If QC blocks are only planned at peer review, Reviewers look free until a Job arrives. Then the Reviewer's day changes the same day and triggers a reflow. Also, a QC block takes its Job's priority, not the Reviewer's.
5. **Q5, scope.** Within Global, the 16h board pack can only go to Ben (Chitra is its Reviewer), and it's still At-risk. With any Division it goes to Gopal in Business Optimization and is on time, but Gopal's own *Training poster* moves back.
6. **Q6, Rework.** "Jump to the front" puts the Rework ahead of the Designer's in-progress Job. It also puts the Rework's new QC block ahead of the **Reviewer's** in-progress Job. "Not planned" always fits, which hides the cost.

7. **Walkthrough 8, ripple (decided).** Re-planning everyone moves 8 Jobs for one board pack. With "touched-only" it moves 5, because Chitra is pulled in for the QC block. After the Lead takes the suggested Reviewer (Gopal), it moves 1 and nobody else's own work changes.
8. **Walkthrough 9, changing the Reviewer (decided).** On Asha's leave, the Town hall deck is At-risk because its QC waits for her. The proposal suggests Farah. Once the Lead accepts, only the Held brochure is still At-risk.
9. **Walkthrough 10, Overtime (new).** The board pack has to stay with Asha and is 1.5h late. 2h of Overtime on Thu 5 puts it on time, and the 2h shows up as Overtime for payment.

### Other things the prototype surfaced

- **Emergency leave and Skills.** No one in Global can take Asha's Critical *Q4 investor deck*. The only other Designer with the presentation Skill is Chitra, and she is its Reviewer. The proposal now points out that changing the Reviewer would free Chitra to take it.
- **Held flags too much.** *Annual report spreads* is flagged for deadline renegotiation even though it still makes its deadline after Asha returns. Should Held only flag Jobs that would actually miss?
- **Reviewer on leave.** *Decided:* the Lead can change the Reviewer based on availability. See walkthrough 9.
- **Ripple size.** *Decided:* try not to touch or re-plan other Designers' work. See walkthrough 8.
- **Overtime.** *New requirement:* on some ad hoc Jobs a Designer extends their shift, and those hours must show as Overtime so the company can pay for them. Still open: who approves it, whether there's a cap, whether proposals should *suggest* Overtime for At-risk Jobs, and how actual Overtime is logged in Time entries (pay should use actual hours, not planned ones).
- **As-soon-as-possible planning.** Every schedule is front-loaded, so all slack sits at the end of the window and almost any urgent near-term Job triggers a reflow. Is that the planning style the Leads want, or should Jobs be planned nearer their deadlines with a buffer?

## Answers

| # | Question | Answer |
| --- | --- | --- |
| 1 | Priority order; can urgent work pre-empt an in-progress Job? | **The Lead sets this in the product.** The prototype's options are the candidate values. |
| 2 | Split granularity | **The Lead sets this in the product.** The prototype's options are the candidate values. |
| 3 | May a split Job skip days? | **The Lead sets this in the product.** The prototype's options are the candidate values. |
| 4 | When and how big is a QC block? | **The Lead sets this in the product.** The prototype's options are the candidate values. |
| 5 | Reshuffle one Designer, or move Jobs across Divisions? | **The Lead sets this in the product.** The prototype's options are the candidate values. |
| 6 | How does Rework re-enter the schedule? | **The Lead sets this in the product.** The prototype's options are the candidate values. |
| 7 | Reviewer unavailable | **The Lead can change the Reviewer based on availability.** The prototype assumes the new Reviewer must have the Job's Skill. |
| 8 | Ripple size | **Try not to touch or re-plan other Designers' work.** The prototype pulls in one more Designer only when that's the only way to keep a Job on time. Confirm that fallback. |
| 9 | Extended shifts on ad hoc Jobs | **Show them as Overtime, for payment.** Approval, caps and how it's logged are open. |

