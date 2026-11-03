// The adapter seam: where the timeline's Schedule comes from, and where confirmed plans go.
// Adapters translate data; they hold no planning rules.

import type { Change, PlanningSettings, Proposal, Schedule } from '../engine';

// A proposal the Lead approved or rejected, with the change that produced it. The proposal records its settings.
export interface Confirmation {
  change: Change;
  proposal: Proposal;
}

export interface ScheduleAdapter {
  // The current plan: Designers, Jobs, leave, holidays, Interruptions and planned allocations.
  load(): Promise<Schedule>;
  // Makes an approved proposal's schedule the current plan, all in one operation, and records it for audit.
  // Nothing is saved before this.
  confirm(confirmation: Confirmation): Promise<void>;
  // Records that the Lead rejected a proposal. The plan stays as it is.
  reject(confirmation: Confirmation): Promise<void>;
  // The Lead's Planning settings, or the defaults until a Lead saves some.
  loadSettings(): Promise<PlanningSettings>;
  // Saves the Planning settings for the whole Design Capability. Only a Lead may: the store refuses anyone else.
  saveSettings(settings: PlanningSettings): Promise<void>;
}

export { fixtureAdapter } from './fixture';
