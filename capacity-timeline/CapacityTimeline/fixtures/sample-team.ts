// The prototype's invented team: 8 Designers in 4 Divisions with 23 Jobs over 15 working days from Mon 2 Nov 2026.
// Global is busy and Business Optimization has spare time. Names, offices and hours are made up.
// Shared by the engine tests and the fixture adapter.

import type { Designer, Job, Schedule } from '../engine';

export const SAMPLE_START = '2026-11-02';
export const SAMPLE_WORKING_DAYS = 15;

// Working days only (Monday to Friday), as ISO dates.
export function workingDays(startIso: string, count: number): string[] {
  const days: string[] = [];
  const d = new Date(startIso + 'T00:00:00Z');
  while (days.length < count) {
    const weekday = d.getUTCDay();
    if (weekday !== 0 && weekday !== 6) days.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return days;
}

export function sampleTeam(): Schedule {
  const designers: Designer[] = [
    designer('asha', 'Asha', 'Global', 'North', 7, ['print', 'presentation']),
    designer('ben', 'Ben', 'Global', 'North', 7, ['motion', 'illustration', 'print']),
    designer('chitra', 'Chitra', 'Global', 'South', 6, ['print', 'presentation']),
    designer('dev', 'Dev', 'Brand & Comms', 'South', 7, ['print', 'illustration']),
    designer('elena', 'Elena', 'Brand & Comms', 'North', 7, ['motion', 'presentation']),
    designer('farah', 'Farah', 'Business Optimization', 'South', 7, ['presentation', 'print']),
    designer('gopal', 'Gopal', 'Business Optimization', 'North', 7, ['illustration', 'print', 'presentation']),
    designer('hana', 'Hana', 'M&A', 'South', 7, ['presentation', 'print']),
  ];

  // Deadlines are working-day indexes: 0 is Mon 2 Nov, 6 is Tue 10 Nov. The last number is the QC block size the Lead
  // entered, used when QC blocks are sized by the Lead.
  const jobs: Job[] = [
    job('J1', 'Q4 investor deck', 'asha', 'chitra', 'presentation', 12, 6, 1, 1.5),
    job('J2', 'Brand refresh brochure', 'asha', 'ben', 'print', 12, 12, 4, 1.5),
    job('J3', 'Annual report spreads', 'asha', 'chitra', 'print', 16, 16, 9, 2),
    job('J4', 'Product launch teaser (motion)', 'ben', 'elena', 'motion', 16, 9, 2, 2),
    job('J5', 'Social post set (x6)', 'ben', 'asha', 'illustration', 6, 6, 3, 1),
    job('J6', 'Event banners', 'ben', 'asha', 'illustration', 10, 10, 7, 1),
    job('J7', 'Town hall deck', 'chitra', 'asha', 'presentation', 8, 5, 1, 1),
    job('J8', 'Policy one-pager', 'chitra', 'ben', 'print', 4, 4, 3, 0.5),
    job('J9', 'Partner pitch deck', 'chitra', 'asha', 'presentation', 12, 12, 7, 1.5),
    job('J10', 'Newsletter layout', 'dev', 'elena', 'print', 7, 7, 3, 1),
    job('J11', 'Campaign illustrations', 'dev', 'elena', 'illustration', 14, 14, 10, 1.5),
    job('J12', 'Explainer animation', 'elena', 'ben', 'motion', 20, 14, 6, 2),
    job('J13', 'Process map deck', 'farah', 'gopal', 'presentation', 6, 6, 5, 1),
    job('J14', 'Training poster', 'gopal', 'farah', 'print', 4, 4, 6, 0.5),
    job('J15', 'Deal teaser deck', 'hana', 'farah', 'presentation', 10, 4, 2, 1),
    job('J16', 'Integration brochure', 'hana', 'farah', 'print', 8, 8, 9, 1),
    job('J17', 'Sustainability report', 'asha', 'chitra', 'print', 14, 14, 11, 2),
    job('J18', 'Recruitment video cutdowns', 'ben', 'elena', 'motion', 12, 12, 10, 1.5),
    job('J19', 'Quarterly results deck', 'chitra', 'asha', 'presentation', 10, 10, 10, 1.5),
    job('J20', 'Brand guidelines update', 'dev', 'elena', 'print', 10, 10, 12, 1.5),
    job('J21', 'Onboarding deck', 'elena', 'dev', 'presentation', 8, 8, 11, 1),
    job('J22', 'Synergy one-pager', 'hana', 'farah', 'print', 3, 3, 5, 0.5),
    job('J23', 'Dashboard icons', 'gopal', 'farah', 'illustration', 6, 6, 8, 1),
  ];

  return {
    calendar: { days: workingDays(SAMPLE_START, SAMPLE_WORKING_DAYS), holidays: { South: [6] } },
    designers,
    jobs,
    leave: {},
    interruptions: {},
    overtime: {},
    allocations: [],
  };
}

function designer(id: string, name: string, division: string, office: string, productionCapacity: number, skills: string[]): Designer {
  return { id, name, division, office, productionCapacity, skills };
}

function job(
  id: string, title: string, designerId: string, reviewerId: string, skill: string,
  estimatedHours: number, remainingHours: number, deadline: number, qcHours: number,
): Job {
  const status = remainingHours < estimatedHours ? 'wip' : 'accepted';
  return { id, title, designerId, reviewerId, skill, estimatedHours, remainingHours, deadline, status, qcHours };
}
