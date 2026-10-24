# 02: Read-only capacity timeline on fixture data (tracer bullet)

**What to build:** A Lead opens the capacity timeline in the PCF local test harness. They see a row per Designer across the working days. Each day shows that Designer's Production capacity and the Jobs planned on it, with Jobs split across days where needed. At-risk Jobs are marked with a reason, and Utilization is shown per Designer and per Division. Data comes from the prototype's sample team through a fixture adapter. This ticket sets up the three modules from the spec (planning engine, adapter, Timeline UI) and the engine's test seam.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch (`reflow.prototype.ts`, `sample-team.prototype.ts`). Rewrite the code; don't lift it. Never merge that branch.

- [ ] A PCF code component project (TypeScript/React) builds, and runs in the local test harness
- [ ] The planning engine is a pure module with no Dataverse, React or clock dependency. It exposes a `replan` change through `proposeReflow(schedule, change, settings) → proposal`, using the spec's `Schedule`, `Change` and `Proposal` shapes (start with only the fields this ticket needs)
- [ ] Capacity per Designer-day = Production capacity (default 7h) − logged Interruptions. It is 0 on leave days and on regional public holidays for the Designer's office
- [ ] Production is planned as soon as possible, in earliest-deadline-first order, in half-hour pieces. Split pieces may skip days
- [ ] A Job is At-risk when production finishes after its deadline, and the outcome carries that reason. Deadlines never change
- [ ] The UI shows Designer rows × working days, with each day's capacity, its Job pieces and hours, linked pieces of split Jobs, At-risk markers, and Utilization per Designer and Division
- [ ] The prototype's sample team (8 Designers, 4 Divisions, 23 Jobs, 15 working days from Mon 2 Nov 2026) is ported as a shared engine test fixture
- [ ] Invariant tests at the engine seam check that no deadline ever changes, no Designer-day exceeds capacity, nothing is planned on leave days or holidays, and split pieces are multiples of 0.5h
- [ ] The tests assert only on the returned proposal, never on engine internals
