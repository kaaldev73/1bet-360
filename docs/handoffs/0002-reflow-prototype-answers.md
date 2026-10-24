# Handoff: reflow prototype answers, ready for /to-spec

## Where things stand

The repo is `/home/pcs/Documents/Git/1bet-360`. Handoff `0001-reflow-prototype.md` gives the old path `appu-software`; that path is out of date. The prototype session asked for in 0001 is done. All of its work is on the `prototype/reflow` branch, latest commit `a2b0a9d`. That branch is a primary source and **must not be merged**. This file is on both `main` and that branch. To read the other files from `main`, use `git show prototype/reflow:<path>`, for example `git show prototype/reflow:CONTEXT.md`.

Read first:

- `CONTEXT.md` (on the branch). It adds **Overtime** and updates **Reviewer**, **Reflow proposal** and **Time entry**. Bring these glossary changes onto `main` as part of the spec work.
- `prototype/reflow/README.md`: the planning assumptions, what each walkthrough showed, and the answers table.
- `prototype/reflow/walkthrough.prototype.html`: a read-only explainer of all 10 walkthroughs. `reflow-demo.prototype.html` is the clickable version.
- `prototype/reflow/reflow.prototype.ts`: the pure logic, `proposeReflow(schedule, change, policies) → proposal`. It is the reference for the PCF component's behaviour. Treat it as a reference only: don't lift the code as-is.

## Answers

**Q1 to Q6 are Lead-controlled settings in the product, not fixed rules.** The spec needs a settings surface that offers these options. The prototype's options are the candidate values:

| # | Setting | Options (prototype default first) |
| --- | --- | --- |
| 1 | Priority order | earliest deadline first · keep current order, urgent to the front |
| 1 | Pre-emption of in-progress Jobs | no · yes |
| 2 | Split granularity | half hours · whole hours · any amount |
| 3 | Split Jobs may skip days | yes · must be contiguous |
| 4 | QC block timing | planned up front · only at peer review QC |
| 4 | QC block size | 15% of Estimated hours (rounded up to 0.5h) · entered by the Lead |
| 5 | Who a proposal may move Jobs to | same Division · reshuffle only · any Division |
| 6 | Rework | queue by deadline · jump to the front · not planned |

**Decided rules (not settings):**

7. **The Lead can change a Job's Reviewer based on availability.** Only that Job's QC block moves. Proposals suggest a Reviewer when a QC block would finish after the deadline, or when it forced the current Reviewer's own work to move. A suggested Reviewer has the Job's Skill, isn't the Job's Designer, can fit the QC block in free time before the deadline, and comes from the Designer's own Division where possible. When no one can take a Critical Job, the proposal says if changing the Reviewer would free someone to take it.
8. **A reflow tries not to touch or re-plan other Designers' work.** Only the Designers the change lands on are re-planned. Everyone else is frozen. A reassigned Job or a moved QC block goes into their free time. Fallback (prototype assumption, **not yet confirmed**): if freezing would leave a Job At-risk, pull in one more Designer at a time, and the proposal says who and why. Example: one 16h board pack moves 8 Jobs when everyone is re-planned, 5 when only touched Designers are re-planned, and 1 once the suggested Reviewer is accepted.
9. **Overtime (new requirement).** On some ad hoc Jobs a Designer extends their shift. Those hours must show as Overtime so the company can pay for them. In the prototype, the Lead approves Overtime hours for a Designer on a day. They add to that day's Production capacity, and proposals total them per Designer.

Agreed in the grilling and still standing: deadlines never move; nothing moves until the Lead approves; Critical/Held on emergency leave, with a deadline within 2 working days suggesting Critical.

## Still open (take into /to-spec, or a short /grill-with-docs first)

- **Scope of the settings.** Per Division, per Lead, or one set for the whole Design Capability? Can a Lead change a setting while a proposal is pending, as the demo allows?
- **Ripple fallback.** Is pulling in one more Designer automatic, or should the Job stay At-risk until the Lead chooses?
- **Reviewer Skill.** Must a Reviewer have the Job's Skill? The prototype assumes yes.
- **Overtime.** Who approves it (the Lead?), daily or weekly caps, whether proposals should *suggest* Overtime for At-risk Jobs, and how actual Overtime is logged. Pay should use actual hours from Time entries, so Time entries probably need an Overtime line. This may touch payroll or HR systems outside ONEBET 360.
- **Held flags too much.** Should Held only flag Jobs that would actually miss their deadline? (The Annual report gets flagged even though it makes Fri 13.)
- **Planning style.** Jobs are planned as soon as possible, so all slack sits at the end of the window and almost any urgent near-term Job triggers a reflow. Do the Leads want that, or planning nearer the deadline with a buffer?
- **Not modelled.** Lead review and final PDF inspection time, time advancing, and the misc allowance beyond the 7h default.
- **Still open from 0001.** Can the user create Power Platform environments, and is there a DLP policy on connectors?

## Next

In the main thread on `main`, reference this file and run **`/to-spec`**. This is a multi-session build, so after that run `/to-tickets` (local tracker under `.scratch/<feature>/`), then `/implement` per ticket. Link the implementation tickets that touch reflow to `prototype/reflow` as their primary source.

Suggested skills: `mattpocock-skills:domain-modeling` (when moving the glossary changes to `main`; Overtime might also deserve an ADR if it touches payroll), then `to-spec` → `to-tickets` → `implement`.
