// The adapter seam: where the timeline's Schedule comes from and, later, where approved plans go.
// Adapters translate data; they hold no planning rules.

import type { Schedule } from '../engine';

export interface ScheduleAdapter {
  // The current plan: Designers, Jobs, leave, holidays, Interruptions and planned allocations.
  load(): Promise<Schedule>;
}

export { fixtureAdapter } from './fixture';
