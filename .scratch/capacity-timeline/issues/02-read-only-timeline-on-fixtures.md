# 02: Read-only capacity timeline on fixture data (tracer bullet)

**What to build:** A Lead opens the capacity timeline in the PCF local test harness. They see a row per Designer across the working days. Each day shows that Designer's Production capacity and the Jobs planned on it, with Jobs split across days where needed. At-risk Jobs are marked with a reason, and Utilization is shown per Designer and per Division. Data comes from the prototype's sample team through a fixture adapter. This ticket sets up the three modules from the spec (planning engine, adapter, Timeline UI) and the engine's test seam.

**Blocked by:** None (can start immediately)

**Status:** resolved

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch (`reflow.prototype.ts`, `sample-team.prototype.ts`). Rewrite the code; don't lift it. Never merge that branch.

- [x] A PCF code component project (TypeScript/React) builds, and runs in the local test harness
- [x] The planning engine is a pure module with no Dataverse, React or clock dependency. It exposes a `replan` change through `proposeReflow(schedule, change, settings) → proposal`, using the spec's `Schedule`, `Change` and `Proposal` shapes (start with only the fields this ticket needs)
- [x] Capacity per Designer-day = Production capacity (default 7h) − logged Interruptions. It is 0 on leave days and on regional public holidays for the Designer's office
- [x] Production is planned as soon as possible, in earliest-deadline-first order, in half-hour pieces. Split pieces may skip days
- [x] A Job is At-risk when production finishes after its deadline, and the outcome carries that reason. Deadlines never change
- [x] The UI shows Designer rows × working days, with each day's capacity, its Job pieces and hours, linked pieces of split Jobs, At-risk markers, and Utilization per Designer and Division
- [x] The prototype's sample team (8 Designers, 4 Divisions, 23 Jobs, 15 working days from Mon 2 Nov 2026) is ported as a shared engine test fixture
- [x] Invariant tests at the engine seam check that no deadline ever changes, no Designer-day exceeds capacity, nothing is planned on leave days or holidays, and split pieces are multiples of 0.5h
- [x] The tests assert only on the returned proposal, never on engine internals

## Comments

**2026-11-03, implemented** in `capacity-timeline/` (PCF virtual control, React 16.14 platform library). Run with `npm test`, `npm run build` and `npm start` (see `capacity-timeline/README.md`). 46 engine tests pass. Checked by hand in the local test harness: rows per Designer grouped by Division, leave and holiday cells, Interruptions, linked "n of m" split pieces, At-risk markers and list, and Utilization per Designer and Division.

Notes for later tickets:

- **Engine seam is a little wider than the spec lists.** Besides `proposeReflow`, `index.ts` exports `capacityOf`, `utilization` and `outcomesOf` (At-risk outcomes of the current plan, without re-planning). The UI needs all three so that it holds no planning rules. Add them to the spec's list of small queries.
- **Order is pure earliest-deadline-first.** The prototype's default (no pre-emption) puts in-progress Jobs first. The two orders give the same plan on the sample team, but they diverge once urgent Jobs arrive. Ticket 07 (`preemptInProgress`) must add the in-progress tier.
- **Already in the shapes:** `PlanningSettings.step` already accepts 1 and 0, and `Proposal.kind` already includes `'fits'`. Tickets 07 and 05 own their behaviour and tests.
- **`division` manifest input.** It filters the grid to one Division. An unknown name shows every Division with a note, because the harness's placeholder is "val". Ticket 03 owns real visibility through security roles.
- **The fixture adapter plans the sample team on load.** It stands in for a stored plan, so it calls `proposeReflow(replan)`. The Dataverse adapter (03) loads stored allocations instead.
- **No PCF `.pcfproj` yet.** It's needed to package the component into a solution. Add it in 03, once 01 has chosen the publisher and prefix.
