// Seed data for the dev environment: the prototype's sample team, planned, as Dataverse rows.

import { defaultSettings, proposeReflow } from '../../engine';
import { SAMPLE_START, SAMPLE_WORKING_DAYS, sampleTeam } from '../../fixtures/sample-team';
import type { PlanningWindow } from './calendar';
import { scheduleToRows } from './index';
import type { Rows } from './schema';

export const SAMPLE_WINDOW: PlanningWindow = { start: SAMPLE_START, days: SAMPLE_WORKING_DAYS };

export function sampleTeamSeed(): Rows {
  const planned = proposeReflow(sampleTeam(), { type: 'replan' }, defaultSettings).schedule;
  return scheduleToRows(planned, SAMPLE_WINDOW);
}
