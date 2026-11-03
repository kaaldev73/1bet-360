# Capacity timeline (PCF code component)

The ONEBET 360 capacity timeline, per ADR 0001 and `.scratch/capacity-timeline/spec.md`. Three modules under `CapacityTimeline/`:

| Module | What it is |
| --- | --- |
| `engine/` | The planning engine. Pure: no Dataverse, React, clock or I/O. `index.ts` is its whole public interface; tests live at that seam only. |
| `adapter/` | Where the `Schedule` comes from. `fixtureAdapter` serves the sample team; a Dataverse adapter comes next. No planning logic. |
| `ui/` | The React timeline. Renders what the engine returns; no planning logic. |

`fixtures/sample-team.ts` is the prototype's invented team (8 Designers, 4 Divisions, 23 Jobs, 15 working days from Mon 2 Nov 2026), shared by the engine tests and the fixture adapter.

## Commands

```sh
npm install
npm test            # engine tests (vitest)
npm run typecheck
npm run build       # lint, then bundle into out/controls
npm start           # build output in the PCF local test harness at http://localhost:8181
```

The harness fills the `division` input with a placeholder; clear it, or type a Division name such as `Global`, to filter.
