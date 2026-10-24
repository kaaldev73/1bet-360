# 01: Provision the Power Platform dev environment and confirm the DLP policy

**What to build:** A Power Platform dev environment with Dataverse that the agent can deploy an unmanaged solution to, plus a written note of the constraints that come with it. This is the question still open since handoff 0001: can the user create environments, and is there a DLP policy on connectors? Only a human with tenant access can do this.

**Blocked by:** None (can start immediately)

**Status:** ready-for-human

Spec: `.scratch/capacity-timeline/spec.md`

- [ ] A dev environment with Dataverse exists, and the developer has System Administrator or System Customizer in it
- [ ] A publisher and its prefix are chosen for the ONEBET 360 solution
- [ ] The Power Platform CLI can authenticate to the environment from the developer's Linux machine, and can import a solution
- [ ] Code components (PCF) are allowed in the environment
- [ ] The DLP policy for the environment is recorded, including whether Dataverse, Office 365 Outlook/Teams (for notifications) and Power BI connectors can be used together
- [ ] The findings are appended to this ticket under `## Comments`, so ticket 03 can use them
