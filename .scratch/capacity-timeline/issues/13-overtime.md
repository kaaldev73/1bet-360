# 13: Overtime

**What to build:** A Lead approves Overtime hours for a Designer on a specific day, alone or alongside a pending change. The Overtime adds to that day's capacity, the Designer's days are re-planned to use it, and the proposal totals Overtime per Designer. Designers log actual Overtime in their Time entry, and a report lists actual Overtime per Designer per day for payment.

**Blocked by:** 06 (Reflow proposal)

**Status:** ready-for-agent

Spec: `.scratch/capacity-timeline/spec.md`. Primary source: the `prototype/reflow` branch, walkthrough `overtime`.

- [ ] An Overtime approval table holds Designer, date, hours, approved by, and optionally the Job. Only the Lead role can create one
- [ ] The engine accepts an `overtime` change and an `overtime` list on any change. Capacity = Production capacity − Interruptions + approved Overtime
- [ ] The proposal has `overtimeTotals` per Designer and a note per approval. The UI shows Overtime distinct from normal capacity
- [ ] The Time entry gains an Overtime line for actual hours (create a minimal Time entry table if none exists yet)
- [ ] A model-driven view or Power BI report lists actual Overtime per Designer per day
- [ ] No caps, and no automatic Overtime suggestions (provisional defaults; see the spec's Further Notes)
- [ ] Engine scenario test: `overtime` (2h Overtime on Thu 5 puts the board pack on time, and Asha's total is 2h)
