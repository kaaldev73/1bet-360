import * as React from 'react';
import type { ScheduleAdapter } from '../adapter';
import { capacityOf, outcomesOf, qcBlockHours, utilization } from '../engine';
import type { Allocation, AtRiskReason, Day, Designer, Job, JobOutcome, Schedule } from '../engine';

// Renders the schedule. Every number shown comes from the engine; nothing here plans.

interface TimelineProps {
  adapter: ScheduleAdapter;
  division?: string; // show one Division only; empty shows all four
}

export function Timeline({ adapter, division }: TimelineProps): React.ReactElement {
  const [schedule, setSchedule] = React.useState<Schedule | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let live = true;
    adapter.load().then(
      (s) => live && setSchedule(s),
      (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [adapter]);

  if (error) return <div className="ct-message ct-error">Couldn&apos;t load the capacity timeline: {error}</div>;
  if (!schedule) return <div className="ct-message">Loading the capacity timeline…</div>;
  return <TimelineGrid schedule={schedule} division={division} />;
}

function TimelineGrid({ schedule, division }: { schedule: Schedule; division?: string }): React.ReactElement {
  const [hoveredJob, setHoveredJob] = React.useState<string | null>(null);
  const outcomes = new Map(outcomesOf(schedule).map((o) => [o.jobId, o]));
  const usage = utilization(schedule);
  const jobs = new Map(schedule.jobs.map((j) => [j.id, j]));
  const allDivisions = [...new Set(schedule.designers.map((d) => d.division))];
  const unknownDivision = !!division && !allDivisions.includes(division);
  const divisions = division && !unknownDivision ? [division] : allDivisions;
  const shown = new Set(schedule.designers.filter((d) => divisions.includes(d.division)).map((d) => d.id));
  const atRisk = [...outcomes.values()].filter((o) => o.atRisk && shown.has(o.designerId));

  return (
    <div className="ct-root">
      {unknownDivision && (
        <div className="ct-message">There&apos;s no Division called &ldquo;{division}&rdquo;, so every Division is shown.</div>
      )}
      <table className="ct-grid">
        <thead>
          <tr>
            <th className="ct-designer-head">Designer</th>
            {schedule.calendar.days.map((iso) => (
              <th key={iso} className="ct-day-head">{dayLabel(iso)}</th>
            ))}
          </tr>
        </thead>
        {divisions.map((name) => (
          <tbody key={name}>
            <tr className="ct-division">
              <th colSpan={schedule.calendar.days.length + 1}>
                {name} <span className="ct-utilization">{percent(usage.divisions[name])} utilized</span>
              </th>
            </tr>
            {schedule.designers.filter((d) => d.division === name).map((d) => (
              <tr key={d.id}>
                <th className="ct-designer">
                  {d.name}
                  <span className="ct-utilization">{percent(usage.designers[d.id])}</span>
                </th>
                {schedule.calendar.days.map((iso, day) => (
                  <DayCell
                    key={iso}
                    schedule={schedule}
                    designer={d}
                    day={day}
                    jobs={jobs}
                    outcomes={outcomes}
                    hoveredJob={hoveredJob}
                    onHover={setHoveredJob}
                  />
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      <section className="ct-at-risk">
        <h3>At-risk Jobs</h3>
        {atRisk.length === 0 ? (
          <p>Every Job is planned to finish by its deadline.</p>
        ) : (
          <ul>
            {atRisk.map((o) => (
              <li key={o.jobId}>
                <strong>{jobs.get(o.jobId)!.title}</strong> ({designerName(schedule, o.designerId)}, due{' '}
                {dayLabel(schedule.calendar.days[jobs.get(o.jobId)!.deadline])}): {o.reasons.map(reasonText).join('; ')}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

interface DayCellProps {
  schedule: Schedule;
  designer: Designer;
  day: Day;
  jobs: Map<string, Job>;
  outcomes: Map<string, JobOutcome>;
  hoveredJob: string | null;
  onHover: (jobId: string | null) => void;
}

function DayCell({ schedule, designer, day, jobs, outcomes, hoveredJob, onHover }: DayCellProps): React.ReactElement {
  const capacity = capacityOf(schedule, designer.id, day);
  const pieces = schedule.allocations.filter((a) => a.designerId === designer.id && a.day === day);
  const planned = pieces.reduce((t, a) => t + a.hours, 0);

  if (capacity === 0) {
    const onLeave = (schedule.leave[designer.id] ?? []).includes(day);
    const onHoliday = (schedule.calendar.holidays[designer.office] ?? []).includes(day);
    const label = onLeave ? 'Leave' : onHoliday ? 'Public holiday' : 'No capacity';
    return <td className="ct-day ct-closed">{label}</td>;
  }

  const interruption = schedule.interruptions[designer.id]?.[day];
  return (
    <td className="ct-day">
      <div className="ct-capacity" title={interruption ? `${hours(interruption)} lost to Interruptions` : undefined}>
        {hours(planned)} / {hours(capacity)}
      </div>
      {pieces.map((a) => {
        const job = jobs.get(a.jobId)!;
        const outcome = outcomes.get(a.jobId);
        const days = jobDays(schedule, a.jobId, a.kind);
        const split = days.length > 1;
        const qc = a.kind === 'qc';
        const classes = ['ct-piece'];
        if (qc) classes.push('ct-piece-qc');
        if (outcome?.atRisk) classes.push('ct-piece-at-risk');
        if (hoveredJob === a.jobId) classes.push('ct-piece-linked');
        return (
          <div
            key={`${a.jobId}-${a.kind}`}
            className={classes.join(' ')}
            style={{ borderLeftColor: jobColour(a.jobId) }}
            title={pieceTitle(schedule, job, a.kind, outcome, days)}
            onMouseEnter={() => onHover(a.jobId)}
            onMouseLeave={() => onHover(null)}
          >
            <span className="ct-piece-job">
              {qc && <span className="ct-qc-label">QC</span>}
              {job.title}
            </span>
            <span className="ct-piece-hours">
              {hours(a.hours)}
              {split && ` · ${days.indexOf(day) + 1} of ${days.length}`}
            </span>
            {outcome?.atRisk && <span className="ct-at-risk-marker">At-risk</span>}
          </div>
        );
      })}
    </td>
  );
}

// The days a Job's production, or its QC block, is planned on.
function jobDays(s: Schedule, jobId: string, kind: Allocation['kind']): Day[] {
  const days = s.allocations.filter((a) => a.jobId === jobId && a.kind === kind).map((a) => a.day);
  return [...new Set(days)].sort((a, b) => a - b);
}

function pieceTitle(s: Schedule, job: Job, kind: Allocation['kind'], outcome: JobOutcome | undefined, days: Day[]): string {
  const due = `Due ${dayLabel(s.calendar.days[job.deadline])}`;
  const lines = kind === 'qc'
    ? [
      `QC block for ${job.id}: ${job.title}`,
      `${designerName(s, job.designerId)}'s Job · ${due} · ${hours(qcBlockHours(job))} of peer QC`,
    ]
    : [
      `${job.id}: ${job.title}`,
      `${due} · ${hours(job.remainingHours)} still to do of ${hours(job.estimatedHours)} estimated`,
    ];
  if (days.length > 1) lines.push(`Split across ${days.map((d) => dayLabel(s.calendar.days[d])).join(', ')}`);
  if (outcome?.atRisk) lines.push('At-risk: ' + outcome.reasons.map(reasonText).join('; '));
  return lines.join('\n');
}

function reasonText(r: AtRiskReason): string {
  switch (r.kind) {
    case 'production-late':
      return 'production finishes after the deadline';
    case 'production-unplanned':
      return `${hours(r.hours)} of production doesn't fit in the planning window`;
    case 'qc-late':
      return 'QC block finishes after the deadline';
    case 'qc-unplanned':
      return `${hours(r.hours)} of the QC block doesn't fit in the planning window`;
  }
}

function designerName(s: Schedule, id: string): string {
  return s.designers.find((d) => d.id === id)?.name ?? id;
}

function dayLabel(iso: string): string {
  return new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
  });
}

function hours(h: number): string {
  return `${Math.round(h * 100) / 100}h`;
}

function percent(share: number | undefined): string {
  return `${Math.round((share ?? 0) * 100)}%`;
}

// A stable colour per Job, so the pieces of a split Job read as one.
function jobColour(jobId: string): string {
  let hash = 0;
  for (const c of jobId) hash = (hash * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${(hash * 47) % 360}, 60%, 45%)`;
}
