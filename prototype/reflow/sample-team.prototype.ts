// PROTOTYPE: invented sample team for the reflow demo. Names, offices and hours are made up.
// Global is busy, Business Optimization has spare time. "Today" is day 0 (Mon 2 Nov 2026).

import type { Designer, Job, Schedule } from './reflow.prototype.ts';
import { makeCalendar } from './reflow.prototype.ts';

export function sampleTeam(): Omit<Schedule, 'allocations'> {
  const calendar = makeCalendar('2026-11-02', 15);
  calendar.holidays = { South: [6] }; // a regional public holiday for the South office

  const designers: Designer[] = [
    { id: 'asha', name: 'Asha', division: 'Global', office: 'North', capacity: 7, skills: ['print', 'presentation'] },
    { id: 'ben', name: 'Ben', division: 'Global', office: 'North', capacity: 7, skills: ['motion', 'illustration', 'print'] },
    { id: 'chitra', name: 'Chitra', division: 'Global', office: 'South', capacity: 6, skills: ['print', 'presentation'] },
    { id: 'dev', name: 'Dev', division: 'Brand & Comms', office: 'South', capacity: 7, skills: ['print', 'illustration'] },
    { id: 'elena', name: 'Elena', division: 'Brand & Comms', office: 'North', capacity: 7, skills: ['motion', 'presentation'] },
    { id: 'farah', name: 'Farah', division: 'Business Optimization', office: 'South', capacity: 7, skills: ['presentation', 'print'] },
    { id: 'gopal', name: 'Gopal', division: 'Business Optimization', office: 'North', capacity: 7, skills: ['illustration', 'print', 'presentation'] },
    { id: 'hana', name: 'Hana', division: 'M&A', office: 'South', capacity: 7, skills: ['presentation', 'print'] },
  ];

  const job = (
    id: string, title: string, designerId: string, reviewerId: string, skill: string,
    estimatedHours: number, remainingHours: number, deadline: number, qcHours: number,
  ): Job => ({
    id, title, designerId, reviewerId, skill, estimatedHours, remainingHours, deadline, qcHours,
    status: remainingHours < estimatedHours ? 'wip' : 'accepted',
  });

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

  return { calendar, designers, jobs, today: 0, leave: {}, interruptions: {}, overtime: {} };
}

// An urgent Job the walkthroughs drop onto someone's schedule.
export function urgentJob(id: string, title: string, designerId: string, reviewerId: string, skill: string, hours: number, deadline: number, qcHours = 1): Job {
  return { id, title, designerId, reviewerId, skill, estimatedHours: hours, remainingHours: hours, deadline, qcHours, status: 'accepted', urgent: true };
}
