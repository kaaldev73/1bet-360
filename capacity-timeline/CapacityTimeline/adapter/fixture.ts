import { defaultSettings, proposeReflow } from '../engine';
import type { Schedule } from '../engine';
import { sampleTeam } from '../fixtures/sample-team';
import type { ScheduleAdapter } from './index';

// The prototype's sample team, for the local test harness. A real store holds a plan the Lead approved;
// the fixture has none, so it stands one in by planning the team from scratch. Approved proposals are kept
// in memory only, until the page reloads, and rejections aren't recorded.
export function fixtureAdapter(): ScheduleAdapter {
  let current: Schedule | null = null;
  return {
    async load() {
      return (current ??= proposeReflow(sampleTeam(), { type: 'replan' }, defaultSettings).schedule);
    },
    async confirm({ proposal }) {
      current = proposal.schedule;
    },
    async reject() {},
  };
}
