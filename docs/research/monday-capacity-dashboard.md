# monday.com for a design-team capacity/timeline dashboard

Research date: 2026-10-23. Sources: support.monday.com (help center), developer.monday.com. Every claim has a citation. Anything I could not confirm in a primary source is marked **[unverified]**. Statements marked "Inference" are my reading of the cited docs, not something the docs say outright.

Context: work comes in through an intake form and lands on a board. Each item moves through these statuses: accepted -> work in progress -> peer review qc -> lead review -> final PDF pre delivery inspection -> completed. There are 4 design divisions. Each designer has 7 production hours a day.

---

## 1. What monday.com covers natively (with plan tier)

### Plan tiers at a glance

| Capability | Minimum plan | Source |
|---|---|---|
| WorkForms / Forms view (intake) | All plans. "Certain WorkForms features may require payment in the future" | [Get started with WorkForms](https://support.monday.com/hc/en-us/articles/360000358700), [Plan types](https://support.monday.com/hc/en-us/articles/115005320209) |
| Timeline view | Standard | [Plan types](https://support.monday.com/hc/en-us/articles/115005320209) |
| Gantt view/widget | Standard. Milestones and critical path need Pro+ | [Gantt](https://support.monday.com/hc/en-us/articles/360015643840) |
| Automations and integrations | Standard: 250 actions/month each. Pro: 25,000. Enterprise: 250,000 | [Automations pricing](https://support.monday.com/hc/en-us/articles/360002826680), [Plan types](https://support.monday.com/hc/en-us/articles/115005320209) |
| Dependency column (auto-shift dates) | Pro | [Dependencies](https://support.monday.com/hc/en-us/articles/360007402599) |
| Workload view and widget | Pro | [Workload widget](https://support.monday.com/hc/en-us/articles/360010699760), [Plan types](https://support.monday.com/hc/en-us/articles/115005320209) |
| Time Tracking column, Formula column | Pro | [Time Tracking column](https://support.monday.com/hc/en-us/articles/360001143809), [Plan types](https://support.monday.com/hc/en-us/articles/115005320209) |
| Per-resource work schedules, holiday schedules, PTO | Pro (early release, rolling out gradually) | [Resource schedules and time off](https://support.monday.com/hc/en-us/articles/36305176145682) |
| Dashboards: boards per dashboard | Free/Basic 1, Standard 5, Pro 20, Enterprise 50. Max 30 widgets and 20,000 items per dashboard | [Dashboards](https://support.monday.com/hc/en-us/articles/360002187819), [Plan types](https://support.monday.com/hc/en-us/articles/115005320209) |
| Resource Directory, Resource planner, Capacity manager, task-level resourcing, Portfolio Resource Utilization Report | Enterprise | [Resource management for Enterprise](https://support.monday.com/hc/en-us/articles/24114492777618), [Resource Directory](https://support.monday.com/hc/en-us/articles/24415595721234), [Task level resourcing](https://support.monday.com/hc/en-us/articles/32691227563282) |
| SAML SSO (Entra) and SCIM provisioning | Enterprise | [SAML SSO](https://support.monday.com/hc/en-us/articles/360000460605) |

### Workload view and widget (Pro+)
- **Inputs.** It needs a People column and a Date or Timeline column. Effort is optional and comes from a Number, Formula or Time Estimation column. ([Workload widget](https://support.monday.com/hc/en-us/articles/360010699760))
- **Where it lives.** It can be a board view, which reads one board, or a dashboard widget, which can read several boards. ([Workload widget](https://support.monday.com/hc/en-us/articles/360010699760))
- **Resource type.** Any column or group can be the resource type. A person's work schedule only shows up when the resource is a People column. ([Workload widget](https://support.monday.com/hc/en-us/articles/360010699760))
- **Several people on one item.** Effort is either split equally between them ("Split") or given in full to each person ("Sum"). Custom per-person shares are not supported. ([Workload widget](https://support.monday.com/hc/en-us/articles/360010699760))
- **How effort is spread over days.** It is spread evenly across the item's working days: "Number of hours to complete the task / Number of working days". The doc's example is 4h over 8 working days = 0.5h/day, with weekends excluded. ([Workload widget](https://support.monday.com/hc/en-us/articles/360010699760)) **You cannot weight specific days** (for example 4h today and the rest tomorrow).
- **Capacity.** Capacity is either "Work Schedule" (the default, based on the user's working hours, and only available with Effort mode) or "Custom". Custom ignores working hours and is a weekly figure. In the day view the weekly figure is "divided evenly by the 5 working days". ([Workload widget](https://support.monday.com/hc/en-us/articles/360010699760)) The guide's example uses "a weekly capacity per person of 7 hours". ([Resource management with Workload](https://support.monday.com/hc/en-us/articles/360010166559))
- **Getting 7h/day.** The way to do this is a work schedule whose daily start and end hours span 7 hours. Work schedules set working days and start/end hours per day, and "the weekly capacity is calculated automatically". ([Resource schedules and time off](https://support.monday.com/hc/en-us/articles/36305176145682)) Inference: a schedule of 7h x 5 days gives 35h/week and 7h/day. Setting a Custom capacity per individual inside the widget is **[unverified]** in the official docs.
- **Over/under capacity and leave.** Bubbles turn blue at capacity and red when over. Red stripes mark holidays and days off, with a red "!" if a task falls on a day off. Grey stripes mark weekends. You can drill into a bubble and use a quick person filter. ([Workload widget](https://support.monday.com/hc/en-us/articles/360010699760))
- **Reallocation.** Reassigning work is a manual step: "We can reassign one of Matthew's tasks to Lea." ([Resource management with Workload](https://support.monday.com/hc/en-us/articles/360010166559))
- **Subitems.** Whether the Workload widget can use subitem effort and timelines is **[unverified]**.

### Schedules and leave (Pro+, early release)
- There are three separate layers per resource: work schedule, holiday schedule and PTO. ([Resource schedules and time off](https://support.monday.com/hc/en-us/articles/36305176145682))
- PTO appears in the Workload widget. Members can log their own PTO and there is "no approval step". ([Resource schedules and time off](https://support.monday.com/hc/en-us/articles/36305176145682))
- The API (version 2026-10+, Pro/Enterprise) has queries `work_schedules`, `time_offs`, `resources_availability`, `account_availability_defaults` and `user_pto`, plus create/update/delete/assign mutations, including `create_pto_entry`. Accounts without the feature get `FEATURE_NOT_ENABLED`. ([API: Availability](https://developer.monday.com/api-reference/reference/availability))

### Timeline, Gantt, dependencies
- **Gantt.** Available as a board view or dashboard widget, with group-by, subitem timelines, dependency arrows and baseline. ([Gantt](https://support.monday.com/hc/en-us/articles/360015643840))
- **Dependency modes.** "Flexible" prevents overlap between dependent items. "Strict" moves dependent items by the exact amount their predecessor moved. "No action" only displays the link. There is one Dependency column per board, and it only shifts dates that already exist. ([Dependencies](https://support.monday.com/hc/en-us/articles/360007402599))
- **Status-triggered date push.** There is an automation: "When status changes, push due date by some days", with units of days, business days, weeks or months. ([Status change automations](https://support.monday.com/hc/en-us/articles/360011528299))
- **Date maths.** The Formula column has `ADD_DAYS` and `WORKDAYS`. ([Formula functions](https://support.monday.com/hc/en-us/articles/360001276465))

### Time tracking (Pro+)
- **Column.** A start/stop timer, plus "Add session manually". Edited entries turn red. Subitem time can roll up to the parent. Data can be exported to Excel. ([Time Tracking column](https://support.monday.com/hc/en-us/articles/360001143809))
- **Column limits.** Time from a running session is not committed until the timer is stopped. Threshold automations cannot act on a running timer. The column cannot be mapped when automations move items to another board. ([Time Tracking column](https://support.monday.com/hc/en-us/articles/360001143809))
- **Widget.** Covers up to 5 boards. It can group by any column, or by *time tracking sessions* (who actually logged the time, rather than who is assigned). It supports threshold alerts. Subitem time is not summed natively; the doc suggests a formula workaround. ([Time Tracking widget](https://support.monday.com/hc/en-us/articles/360013805639))
- **API.** Read, filter and create-column only. "Timer values cannot be updated or cleared directly through the API." It returns `duration`, `running` and `history` (each session has a start/end and a user). ([API: Time Tracking](https://developer.monday.com/api-reference/reference/time-tracking))
- **Productive vs non-productive time.** There is no native "productive vs non-productive" category. Inference: you would track non-productive time as its own items or boards, or as a Status/label, and group the widget by that.

### Enterprise resource management (Enterprise only)
- **Resource Directory.** Job roles, skills, locations and resource managers per person. Up to 500 values per attribute. Each person can have 30 skills but only 1 role and 1 location. ([Resource Directory](https://support.monday.com/hc/en-us/articles/24415595721234))
- **Resource planner.** Project-level allocations of people or role placeholders. "Create multiple allocations with varying effort levels". When you enter Total Hours, they are "distributed evenly across the designated timeline" of that allocation. Effort can be displayed as h/day, h/week, days/month or FTE, where FTE assumes 8h/day. It also offers AI smart assignment and Sidekick re-planning when dates change. ([Resource management for Enterprise](https://support.monday.com/hc/en-us/articles/24114492777618))
- **Capacity manager.** Combines up to 50 planners, or 200 when created from a portfolio. Capacity is a Work schedule or a Custom figure in hours per week. Utilization is shown as hours or a percentage. You can group by team, role, skill, location or resource manager. Allocations are moved with a manual "Reassign". It exports to PDF. Group-level FTE assumes 8h/day and ignores holidays and time off. ([Resource management for Enterprise](https://support.monday.com/hc/en-us/articles/24114492777618))
- **Task-level resourcing.** Uses a Resource column (one resource per task), a Timeline column, Planned effort ("evenly spread across the timeline") and Effort spent. ([Task level resourcing](https://support.monday.com/hc/en-us/articles/32691227563282)) Its limits:
  - The Resource column "cannot be used in board automations".
  - It "does not connect to the Workload widget".
  - The red over-allocation indicator appears only in the Resource planner, not in the Capacity manager.
- **Portfolio Resource Utilization Report.** Shows availability, allocated, planned and actual effort. Data refreshes every 24h. ([Resource management for Enterprise](https://support.monday.com/hc/en-us/articles/24114492777618))

---

## 2. Requirement-by-requirement: native vs gap

| Requirement | Native coverage | Gap |
|---|---|---|
| 7 production h/day per designer | Partial. A work schedule with 7h days drives Workload capacity ([1](https://support.monday.com/hc/en-us/articles/36305176145682), [2](https://support.monday.com/hc/en-us/articles/360010699760)). Custom capacity is weekly, divided by 5 in day view. | The Enterprise Capacity manager's group-level FTE is fixed at 8h/day ([3](https://support.monday.com/hc/en-us/articles/24114492777618)). Using an 8h schedule minus a 1h "meetings" deduction is not modelled. |
| Schedule jobs against deadlines | Yes. Date/Timeline columns, Gantt, Timeline view, deadline reminders ([Gantt](https://support.monday.com/hc/en-us/articles/360015643840)). | No auto-scheduling that fits jobs into free capacity before a deadline [unverified that this is absent; nothing in the docs describes it]. |
| Split a job across specific days (4h today, rest tomorrow) | **No.** Workload and task-level Planned effort both spread hours *evenly* across working days ([Workload](https://support.monday.com/hc/en-us/articles/360010699760), [Task level](https://support.monday.com/hc/en-us/articles/32691227563282)). | Workaround: split the job into subitems or segments, each with its own timeline and effort (Workload support for subitems is [unverified]). Enterprise Resource planner allows multiple allocations with different effort levels, but only per project allocation, not per task ([source](https://support.monday.com/hc/en-us/articles/24114492777618)). |
| Push existing jobs later when urgent work arrives | **Partial.** Dependency Flexible/Strict modes shift dependent items in a chain ([Dependencies](https://support.monday.com/hc/en-us/articles/360007402599)). A status automation can push one item's date by N (business) days ([Automations](https://support.monday.com/hc/en-us/articles/360011528299)). | No capacity-aware reflow or levelling of one person's queue across boards. Reassigning work is manual ([Workload guide](https://support.monday.com/hc/en-us/articles/360010166559), [Capacity manager](https://support.monday.com/hc/en-us/articles/24114492777618)). |
| Peer QC hours count as reviewer load | **Partial.** Workload resource = one People column. "Sum/Split" across multiple people on the same item gives equal shares only ([Workload](https://support.monday.com/hc/en-us/articles/360010699760)). | Inference: you need a separate QC item or subitem with the reviewer in People and its own QC effort and timeline. Task-level Resource column allows only 1 resource per task ([source](https://support.monday.com/hc/en-us/articles/32691227563282)). |
| Utilization per person and per division (4 divisions) | Per person: Workload bubbles, number or %. Per division: Enterprise Capacity manager grouped by team ([source](https://support.monday.com/hc/en-us/articles/24114492777618)). Teams can be the Workload resource, using team schedules ([source](https://support.monday.com/hc/en-us/articles/36305176145682)). | No per-division over/under roll-up in the Workload widget on Pro [unverified]. Exact h/day utilization numbers need a dashboard or custom report. |
| Productive vs non-productive hours | Time Tracking column/widget, grouped by any column or by session ([widget](https://support.monday.com/hc/en-us/articles/360013805639)). | No native category. Time cannot be written via API ([API](https://developer.monday.com/api-reference/reference/time-tracking)). Planned-vs-actual by category needs formulas or a custom app. |
| Leave: reassign critical, hold non-critical | PTO and holidays are visible in Workload with a "task on day off" flag. PTO is API-writable ([schedules](https://support.monday.com/hc/en-us/articles/36305176145682), [API](https://developer.monday.com/api-reference/reference/availability)). | No rule engine that reacts to PTO by reassigning critical items and holding the rest. Webhooks do not include PTO events ([webhooks](https://developer.monday.com/api-reference/reference/webhooks)). This would be custom logic. |

---

## 3. Extension options

### Apps framework feature types ([App features](https://developer.monday.com/apps/docs/app-features))
- **Boards:** Board view, Column view, Item view, Board column extension, Board menu features.
- **Dashboards:** Dashboard widgets, for analytics across several boards.
- **Integrations:** "monday workflows", meaning custom automation/integration blocks.
- **AI:** AI assistant, Sidekick tool.
- **Workspaces:** Custom objects, Workspace templates.
- **Admin:** Account settings view, Administration view.
- **Docs:** Doc actions.

### Frontend stack
- **SDK.** `monday-sdk-js` (npm) provides `monday.api` (GraphQL as the signed-in user), `monday.storage` (key-value), `monday.execute`, `monday.listen`, `monday.get` and `monday.set`. ([SDK](https://developer.monday.com/apps/docs/introduction-to-the-sdk))
- **Templates and UI.** The quickstart template is React ("Quickstart - ReactJS", via `mapps app:scaffold`). The platform is framework-agnostic and the UI uses the Vibe design system. ([Views quickstart](https://developer.monday.com/apps/docs/quickstart-view))
- **Hosting the frontend.** In development the CLI runs a tunnel. In production the build is uploaded to the monday apps CDN, which has "no authentication" and serves at hard-to-guess URLs. You can also serve the app from your own iframe URL. ([Views quickstart](https://developer.monday.com/apps/docs/quickstart-view))

### GraphQL API
- **Complexity.** Max 5,000,000 points per query. Per minute, app tokens get 5M for reads and 5M for writes; personal tokens get 10M combined (1M on trial/free). ([Rate limits](https://developer.monday.com/api-reference/docs/rate-limits))
- **Daily calls.** Free/Basic/Standard 1,000, Pro 10,000, Enterprise 25,000. ([Rate limits](https://developer.monday.com/api-reference/docs/rate-limits))
- **Per minute.** Enterprise 5,000, Pro 2,500, other plans 1,000. ([Rate limits](https://developer.monday.com/api-reference/docs/rate-limits))
- **Concurrency.** Enterprise 250, Pro 100, other plans 40. ([Rate limits](https://developer.monday.com/api-reference/docs/rate-limits))
- **IP limit.** 5,000 requests per 10s per IP. ([Rate limits](https://developer.monday.com/api-reference/docs/rate-limits))
- **Items query.** It is listed at "100 items" under the endpoint-specific minute limits. What that means exactly is not stated [unverified]. ([Rate limits](https://developer.monday.com/api-reference/docs/rate-limits))
- **Webhooks.** Created with the `create_webhook` mutation (`webhooks:write` scope) or from the board's Integrations. ([Webhooks](https://developer.monday.com/api-reference/reference/webhooks))
  - Events: 21 in total, including `change_column_value`, `change_status_column_value`, `change_specific_column_value`, `create_item`, `item_moved_to_specific_group`, subitem events and update events.
  - Handshake: your endpoint must echo back the `challenge` value.
  - Retries: once a minute for 30 minutes.
  - Auth: JWT signed with the app's Signing Secret when the webhook uses an app token.

### monday code (hosting)
- **What it is.** You push code with `mapps code:push`. It is built with Buildpacks and deployed to Google Cloud Run. It provides key-value Storage, SecureStorage (Node only), a Secrets manager, a Queue and a Logger. ([Get started](https://developer.monday.com/apps/docs/get-started))
- **Other features.** Document DB, a job scheduler and multi-region support are each linked from the hosting page. ([Host on monday code](https://developer.monday.com/apps/docs/hosting-your-app-with-monday-code)) Details of each are [unverified].
- **Runtimes** (set in `.mondaycoderc`): Node.js 18/20/22, Python 3.10–3.12, Java 8/11/17/21, Go 1.x, PHP 8.1–8.3, Ruby 3.1–3.3, .NET Core 6/8. ([Runtimes](https://developer.monday.com/apps/docs/monday-code-runtimes))
- **Official SDKs.** Node.js and Python. ([Get started](https://developer.monday.com/apps/docs/get-started))
- **Cost and limits.** Currently free, "may be subject to payment in the future". Unlimited marketplace apps, up to 10 private apps. Requires a developer account or a paid plan. An account admin has to enable monday code. ([Host on monday code](https://developer.monday.com/apps/docs/hosting-your-app-with-monday-code), [Get started](https://developer.monday.com/apps/docs/get-started))
- **Not found in the docs.** Specific regions, CPU/memory limits and timeouts are [unverified].

---

## 4. Microsoft 365 integration
- **Teams (integration recipes).** Posts to Teams channels when an item is created or a status changes. Channels only; group chats are not supported. An Office 365 Global Admin must authorize it first. ([Teams integration](https://support.monday.com/hc/en-us/articles/360010359819))
- **Teams app.** Lets you add boards as tabs in Teams channels. The help article is titled "Microsoft Teams & Copilot 365 App". ([Teams & Copilot 365 App](https://support.monday.com/hc/en-us/articles/360013288540))
- **Microsoft 365 Copilot and Copilot Studio.** There is a monday agent for Microsoft 365 Copilot and an MCP connector for Copilot Studio. ([M365 Copilot agent](https://support.monday.com/hc/en-us/articles/31677811514642), [Copilot Studio MCP](https://support.monday.com/hc/en-us/articles/28584426338322)) Their contents were not reviewed [unverified].
- **Outlook.** Turns emails into items and syncs meetings; it does not sync retroactively. ([Outlook integration](https://support.monday.com/hc/en-us/articles/360011895179))
- **Outlook Calendar.** Two-way sync, set up with two recipes. ([Outlook Calendar](https://support.monday.com/hc/en-us/articles/4404712396562)) Inference: this could bring meeting time in as non-productive time, but it does not reduce Workload capacity [unverified].
- **Integration action quota.** Outlook and Gmail integrations "can consume a lot of actions", so monday recommends Pro or above. ([Automations pricing](https://support.monday.com/hc/en-us/articles/360002826680))
- **SharePoint/OneDrive.** You can attach files from them to items and updates. No setup in the Integration Center is needed. ([Managing files](https://support.monday.com/hc/en-us/articles/115005339505)) Document-library sync is [unverified].
- **Excel.**
  - Import from Excel. ([Import](https://support.monday.com/hc/en-us/articles/360000219209))
  - Export table views, optionally with updates and subitems; other board views cannot be exported. ([Export](https://support.monday.com/hc/en-us/articles/26989749858578))
  - Export the Time Tracking column, which includes who logged the time. ([Time Tracking column](https://support.monday.com/hc/en-us/articles/360001143809))
  - A live Excel sync is [unverified].
- **Identity.** SAML SSO with Entra (Enterprise). SCIM provisioning with Entra ID (Enterprise), which syncs every 40 minutes. ([SAML SSO](https://support.monday.com/hc/en-us/articles/360000460605), [Entra SCIM](https://support.monday.com/hc/en-us/articles/360018360819))

---

## Notes on method
- support.monday.com pages return a Cloudflare challenge to automated fetches. I read the articles through the help center's public JSON endpoint (`/api/v2/help_center/en-us/articles/{id}.json`), which serves the same content. The cited URLs are the public article pages.
- The help center updates often; the articles cited were last updated between 2026-03 and 2026-10.
