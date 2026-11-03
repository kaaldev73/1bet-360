import { defaultSettings, proposeReflow } from '../engine';
import { sampleTeam } from '../fixtures/sample-team';
import type { ScheduleAdapter } from './index';

// The prototype's sample team, for the local test harness. A real store holds a plan the Lead approved;
// the fixture has none, so it stands one in by planning the team from scratch.
export const fixtureAdapter: ScheduleAdapter = {
  async load() {
    return proposeReflow(sampleTeam(), { type: 'replan' }, defaultSettings).schedule;
  },
};
