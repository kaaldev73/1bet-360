# Build ONEBET 360 on Power Platform (Dataverse), replacing monday.com

Business Enablement is leaving monday.com and building ONEBET 360 inside Microsoft 365. We chose Power Platform: a Power Apps model-driven app on Dataverse, with Power Automate, Power BI and Copilot Studio. The alternative was a custom Teams app over SharePoint Lists. Power Platform gives us security roles, an audit log, approvals and Copilot grounding almost for free, which matters because Governance and AI-Powered Operations are pillars. The org already holds Power Apps/Automate Premium, Power BI and Microsoft 365 Copilot licences, so the usual licence cost doesn't count against it.

## Considered Options

- **Extend monday.com** (its Workload view plus a custom board view): rejected. The org is moving to Microsoft 365, and monday cannot split Jobs across days, reflow work, or count QC on the Reviewer.
- **Custom Teams app (React) + SharePoint Lists**: full UI control and buildable entirely in code. Rejected because we would build roles, audit and approvals ourselves, and Lists strain past about 5k items per view.

## Consequences

- The capacity timeline (day-splitting, reflow proposals) is not something Power Apps does natively. It is the one significant piece of custom code: a PCF code component (TypeScript/React) inside the model-driven app.
- One developer builds and maintains it alone, so we keep the build mostly low-code and keep custom code confined to that component.
