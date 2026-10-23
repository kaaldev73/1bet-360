# Handoff: prototype the ONEBET 360 reflow and day-splitting rules

## Where things stand

The repo is `/home/pcs/Documents/Git/appu-software`. Git is initialized on `main`. The initial commit contains the docs below, plus this handoff at `docs/handoffs/0001-reflow-prototype.md`. A grilling session (`/grill-with-docs`) reached a shared understanding of ONEBET 360, a Power Platform system that replaces monday.com for Business Enablement and is being piloted with the Design Capability. Read these before anything else:

- `CONTEXT.md`: the glossary. Use its terms exactly: Job, Designer, Reviewer, Lead, Division, Production capacity, QC block, Reflow proposal, At-risk Job, Critical Job, Held Job, Interruption, Time entry, Estimated hours.
- `docs/adr/0001-build-on-power-platform-replacing-monday.md`: the stack. The capacity timeline is the one custom-code piece, a PCF component in TypeScript/React.
- `docs/research/microsoft-native-extensions.md` and `docs/research/monday-capacity-dashboard.md`: background only. You don't need them for this task.
- `CLAUDE.md` and `docs/agents/*.md`: the issue tracker is local markdown under `.scratch/`.

## This session's job

Run `/prototype` to answer one design question: **do the reflow and day-splitting rules feel right on realistic schedules?** This is the riskiest logic in the system, and it's exactly what monday.com and Excel couldn't do.

Write it as **throwaway TypeScript**, since the real logic will live in a TypeScript PCF component. Make it a pure function along the lines of `proposeReflow(schedule, change) → proposal`, plus a CLI or test harness that prints each Designer's days before and after. Keep it on a `prototype/reflow` branch. Branch it from `main`.

## Rules agreed in the grilling

- Each Designer has a **Production capacity** per working day, 7h by default and configurable per Designer. It is 0 on leave days and regional public holidays. Logged **Interruptions** reduce that day's capacity.
- **Jobs** have Estimated hours and a deadline. **QC blocks** are planned time on the **Reviewer's** capacity, not the producing Designer's.
- A Job can be **split across days**. Example: 4h stays on the original day and the remainder moves to the next working day.
- When urgent work, or reduced capacity, no longer fits, the system builds a **Reflow proposal**. Nothing moves until the Lead approves it.
- **Deadlines never move.** A Job that can no longer finish by its deadline becomes **At-risk**.
- On emergency leave, the Lead marks each Job **Critical** (reassign it to another Designer) or **Held** (pause it, and flag the deadline for renegotiation). A deadline within 2 working days suggests Critical.
- Cross-Division balancing: idle Designers in another Division (for example Business Optimization) can take Jobs when one Division (for example Global) surges.

## Questions the prototype should surface (the user decides, not the agent)

1. Reflow priority order: earliest deadline first, or keep current order and insert the urgent Job? Does an urgent Job pre-empt a Job already in progress?
2. Split granularity: whole hours, half hours, or arbitrary?
3. Can a split Job skip a day (non-contiguous), or must its pieces be contiguous?
4. When and how big is a QC block: scheduled when the Job reaches peer review QC, sized as a fixed fraction of Estimated hours, or entered by the Lead?
5. Does a Reflow proposal only reshuffle one Designer, or does it also suggest moving Jobs to idle Designers, including in other Divisions?
6. What happens to Rework (failed QC or lead review)? Does it re-enter the schedule as new hours on the same Designer?

Record each answer the user gives. Run `/handoff` again at the end so the main thread can carry the answers into `/to-spec`.

## Suggested skills

- `mattpocock-skills:prototype`: the main task.
- `mattpocock-skills:domain-modeling`: if a rule produces a new term or changes one, update `CONTEXT.md`.
- `mattpocock-skills:tdd`: optional, if the user wants the rules pinned as test cases.
- Next in the main flow, not this session: `mattpocock-skills:to-spec` → `to-tickets` → `implement`.

## Still open with the user (outside this prototype)

- Can they create Power Platform environments themselves, and is there a DLP policy on connectors?
