# 03: Timeline on Dataverse

**What to build:** A Lead opens the ONEBET 360 model-driven app in the dev environment and sees the capacity timeline built from real Dataverse rows, not fixtures. Designers can see their own and their Division's timeline. The Program Coordinator can see all four Divisions.

**Blocked by:** 01 (dev environment), 02 (read-only timeline)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Use the publisher, prefix and constraints recorded in 01.

- [ ] An unmanaged ONEBET 360 solution, kept in the repo as source, adds these tables:
  - Designer (Production capacity defaulting to 7, Division, office, Skills)
  - Skill
  - Job (Designer, Reviewer, Job type, required Skill, Estimated hours, remaining hours, deadline, status)
  - Planned allocation (Job, Designer, date, hours, kind: production or QC)
  - Leave
  - Regional public holiday (per office)
  - Interruption (Designer, date, hours)
- [x] The Dataverse adapter loads these into a `Schedule` and holds no planning logic. Round-trip tests run against an in-memory fake
- [ ] The PCF component is added to a model-driven app page and shows the same timeline as 02 for seeded data
- [ ] Seed data equivalent to the sample team can be imported into dev
- [ ] Security roles exist: Lead (read/write on its Division), Designer (read own and own Division), Program Coordinator (read all)
- [ ] Deploying is one documented command sequence, using the Power Platform CLI

## Comments

**2026-11-03, partly implemented (the parts that don't need an environment).** The user chose to start 03 before 01, with the publisher prefix `obt_`. Still blocked by 01: the solution source, deploying, the model-driven app page, importing the seed, and the security roles.

Done, in `capacity-timeline/CapacityTimeline/adapter/dataverse/`:

- `schema.ts`: the tables and columns the timeline reads, as Web API rows (`obt_designer`, `obt_skill`, `obt_designer_skill` intersect, `obt_job`, `obt_plannedallocation`, `obt_leave`, `obt_publicholiday`, `obt_interruption`). The solution must match it.
- `index.ts`: `dataverseAdapter(rowSource, window)` loads the stored plan into a `Schedule` without re-planning it, and `scheduleToRows` maps a Schedule back to rows. There's no planning logic in either.
- `seed.ts`: the sample team, planned, as rows.
- `web-api.ts`: a `RowSource` over the PCF `context.webAPI`, with paging. It has no tests and has never run against Dataverse.
- The component has a `source` input (Dataverse by default, or Sample team) plus `windowStart` and `windowDays`. The manifest declares the WebAPI feature.
- 7 adapter tests run against an in-memory fake, including a round trip: the sample team's seed rows load as the same Schedule the fixture adapter serves.

Decisions to confirm or revisit:

- **Choice values assume option value prefix 10000** (`100000000`…). Division: Global, Brand & Comms, M&A, Business Optimization. Job status follows the glossary order, accepted to completed. Allocation kind is production or QC. If 01 picks a different prefix, change `schema.ts`.
- **Office is a text column** on Designer and on Regional public holiday, and the two are matched as text. A choice or Office table would be stricter. Decide this when building the solution.
- **Only accepted and work-in-progress Jobs load**, with their production allocations. QC allocation rows are skipped until ticket 04 plans QC blocks. A side effect: production already planned in the window for a Job that has since reached peer review QC drops out, so earlier days look freer than they were. Revisit this in 04.
- **Unknown lookups stop the load.** If a Job's Skill, a Designer's Skill or a Designer's Division doesn't match a loaded row or choice value, the timeline shows an error rather than a wrong plan.
- **Dates must use the Date Only column behaviour** (not User Local), so they don't shift with the user's time zone. The adapter ignores any time part. Leave is a start and end date, inclusive. A weekend deadline counts as the Friday before. Leave, holidays, Interruptions and allocations outside the window or on weekends are dropped.
- **Job type** is a choice column (`obt_jobtype`) that the adapter doesn't read yet.
- **Unverified until there's an environment:** whether `retrieveMultipleRecords('obt_designer_skill', …)` works on the N:N intersect table through PCF. If it doesn't, switch to FetchXML with `intersect="true"` on `obt_skill`.
- **Seed lines up with the default window only in the week of 2 Nov 2026.** Set `windowStart` to `2026-11-02` to view it later. In the harness, set `source` to Sample team; the default is Dataverse.
- **The round trip proves only that the two mappings invert each other**: the sample team as rows loads back as the fixture's Schedule. Whether the real table definitions match `schema.ts` can only be checked in the dev environment.
- **Seed import:** the seed rows use readable ids (`asha`, `J1`) and the read shape (`_obt_designer_value`). The importer, which comes with 01's CLI access, has to map them to GUIDs and to the `@odata.bind` write shape.
- **Still to do here:** the `.pcfproj` and solution project (`pac solution init` with the publisher from 01), the table definitions, the app page, the security roles, and the deploy command sequence.
