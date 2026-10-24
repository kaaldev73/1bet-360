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
- [ ] The Dataverse adapter loads these into a `Schedule` and holds no planning logic. Round-trip tests run against an in-memory fake
- [ ] The PCF component is added to a model-driven app page and shows the same timeline as 02 for seeded data
- [ ] Seed data equivalent to the sample team can be imported into dev
- [ ] Security roles exist: Lead (read/write on its Division), Designer (read own and own Division), Program Coordinator (read all)
- [ ] Deploying is one documented command sequence, using the Power Platform CLI
