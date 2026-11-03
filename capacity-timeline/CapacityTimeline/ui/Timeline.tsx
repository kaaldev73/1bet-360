import * as React from 'react';
import type { Confirmation, ScheduleAdapter } from '../adapter';
import { capacityOf, defaultSettings, outcomesOf, proposeReflow, qcBlockHours, utilization } from '../engine';
import type { Allocation, AtRiskReason, Change, Day, Designer, Job, JobOutcome, Schedule } from '../engine';

// Renders the schedule and proposals, and collects changes from the Lead. Every number shown comes from
// the engine; nothing here plans.

interface TimelineProps {
  adapter: ScheduleAdapter;
  division?: string; // show one Division only; empty shows all four
}

// A change the Lead has made, and the engine's proposal for it, waiting to be approved or rejected.
type Pending = Confirmation;

export function Timeline({ adapter, division }: TimelineProps): React.ReactElement {
  const [schedule, setSchedule] = React.useState<Schedule | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [reloads, setReloads] = React.useState(0); // bumped to reload after a confirmation
  const [adding, setAdding] = React.useState(false);
  const [pending, setPending] = React.useState<Pending | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [showCurrent, setShowCurrent] = React.useState(false); // show the current plan instead of the proposal
  const [saveError, setSaveError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let live = true;
    adapter.load().then(
      (s) => live && setSchedule(s),
      (e: unknown) => live && setError(messageOf(e)),
    );
    return () => {
      live = false;
    };
  }, [adapter, reloads]);

  if (error) return <div className="ct-message ct-error">Couldn&apos;t load the capacity timeline: {error}</div>;
  if (!schedule) return <div className="ct-message">Loading the capacity timeline…</div>;

  const propose = (change: Change) => {
    try {
      const settings = defaultSettings; // until ticket 07's settings surface
      setPending({ change, settings, proposal: proposeReflow(schedule, change, settings) });
      setShowCurrent(false);
      setAdding(false);
      setSaveError(null);
    } catch (e) {
      setSaveError(messageOf(e));
    }
  };
  // Cancelling a change that fits drops the proposal: nothing was saved, so the plan is as it was.
  const cancel = () => {
    setPending(null);
    setSaveError(null);
  };
  // Approving saves the proposal; rejecting records the decision and leaves the plan alone. Either way the
  // proposal is done with, and the plan reloads.
  const decide = (save: (p: Pending) => Promise<void>) => async () => {
    if (!pending) return;
    setSaving(true);
    setSaveError(null);
    try {
      await save(pending);
      setPending(null);
      setReloads((n) => n + 1);
    } catch (e) {
      setSaveError(messageOf(e));
    } finally {
      setSaving(false);
    }
  };

  const shown = pending && !showCurrent ? pending.proposal.schedule : schedule;
  return (
    <div className="ct-root">
      {!pending && !adding && (
        <div className="ct-toolbar">
          <button type="button" onClick={() => setAdding(true)}>Add urgent Job</button>
        </div>
      )}
      {adding && (
        <UrgentJobForm schedule={schedule} division={division} onPropose={propose} onCancel={() => setAdding(false)} />
      )}
      {pending && (
        <ProposalPanel
          pending={pending}
          saving={saving}
          showCurrent={showCurrent}
          onShowCurrent={setShowCurrent}
          onApprove={decide((p) => adapter.confirm(p))}
          onReject={decide((p) => adapter.reject(p))}
          onCancel={cancel}
        />
      )}
      {saveError && <div className="ct-message ct-error">{saveError}</div>}
      <TimelineGrid
        schedule={shown}
        division={division}
        proposed={new Set(pending && !showCurrent ? pending.proposal.changes.map((c) => c.jobId) : [])}
      />
    </div>
  );
}

interface UrgentJobFormProps {
  schedule: Schedule;
  division?: string;
  onPropose: (change: Change) => void;
  onCancel: () => void;
}

// The Job the Lead is adding. Designers and Reviewers are limited to those with the Skill, and a Reviewer
// can't be the Job's own Designer.
function UrgentJobForm({ schedule, division, onPropose, onCancel }: UrgentJobFormProps): React.ReactElement {
  const [title, setTitle] = React.useState('');
  const [skill, setSkill] = React.useState('');
  const [designerId, setDesignerId] = React.useState('');
  const [reviewerId, setReviewerId] = React.useState('');
  const [estimate, setEstimate] = React.useState('');
  const [deadline, setDeadline] = React.useState('');

  const skills = [...new Set(schedule.designers.flatMap((d) => d.skills))].sort();
  const skilled = schedule.designers.filter((d) => d.skills.includes(skill));
  const inDivision = skilled.filter((d) => !division || d.division === division);
  const designers = inDivision.length ? inDivision : skilled;
  const reviewers = skilled.filter((d) => d.id !== designerId);
  const estimatedHours = Number(estimate);
  const valid = title.trim() && designers.some((d) => d.id === designerId) && reviewers.some((d) => d.id === reviewerId)
    && estimatedHours > 0 && deadline !== '';

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const job: Job = {
      id: crypto.randomUUID(),
      title: title.trim(),
      designerId,
      reviewerId,
      skill,
      estimatedHours,
      remainingHours: estimatedHours,
      deadline: Number(deadline),
      status: 'accepted',
    };
    onPropose({ type: 'urgent-job', job });
  };

  return (
    <form className="ct-panel ct-form" onSubmit={submit}>
      <h3>Add an urgent Job</h3>
      <label>Title <input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label>
        Skill{' '}
        <select value={skill} onChange={(e) => setSkill(e.target.value)}>
          <option value="">Choose…</option>
          {skills.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      <label>
        Designer{' '}
        <select value={designerId} onChange={(e) => setDesignerId(e.target.value)} disabled={!skill}>
          <option value="">Choose…</option>
          {designers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
      <label>
        Reviewer{' '}
        <select value={reviewerId} onChange={(e) => setReviewerId(e.target.value)} disabled={!designerId}>
          <option value="">Choose…</option>
          {reviewers.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.division})</option>)}
        </select>
      </label>
      <label>
        Estimated hours{' '}
        <input type="number" min={0.5} step={0.5} value={estimate} onChange={(e) => setEstimate(e.target.value)} />
      </label>
      <label>
        Deadline{' '}
        <select value={deadline} onChange={(e) => setDeadline(e.target.value)}>
          <option value="">Choose…</option>
          {schedule.calendar.days.map((iso, day) => <option key={iso} value={day}>{dayLabel(iso)}</option>)}
        </select>
      </label>
      <div className="ct-actions">
        <button type="submit" disabled={!valid}>Find where it fits</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

interface ProposalPanelProps {
  pending: Pending;
  saving: boolean;
  showCurrent: boolean;
  onShowCurrent: (current: boolean) => void;
  onApprove: () => void;
  onReject: () => void;
  onCancel: () => void;
}

// What the change does, before and after, with the Jobs At-risk afterwards and the engine's notes. A change that
// fits is confirmed or cancelled; a reflow is approved or rejected, and the rejection is recorded.
function ProposalPanel(props: ProposalPanelProps): React.ReactElement {
  const { pending, saving, showCurrent, onShowCurrent, onApprove, onReject, onCancel } = props;
  const { proposal } = pending;
  const s = proposal.schedule;
  const fits = proposal.kind === 'fits';
  const outcomes = new Map(proposal.outcomes.map((o) => [o.jobId, o]));
  const atRisk = proposal.outcomes.filter((o) => o.atRisk);
  return (
    <section className={`ct-panel ct-proposal ${fits ? 'ct-proposal-fits' : 'ct-proposal-reflow'}`}>
      <h3>{fits ? 'Fits without moving anything' : 'Reflow proposal'}</h3>
      <ul className="ct-notes">
        {proposal.notes.map((note) => <li key={note}>{note}</li>)}
      </ul>
      {proposal.changes.map((c) => {
        const job = s.jobs.find((j) => j.id === c.jobId)!;
        const outcome = outcomes.get(c.jobId);
        return (
          <div key={c.jobId} className="ct-change">
            <strong>{job.title}</strong> (due {dayLabel(s.calendar.days[job.deadline])})
            <div>Before: {c.before === null ? 'new Job' : describePieces(s, c.before)}</div>
            <div>After: {describePieces(s, c.after)}</div>
            {outcome?.atRisk && <div className="ct-error">At-risk: {outcome.reasons.map(reasonText).join('; ')}</div>}
          </div>
        );
      })}
      {!fits && (atRisk.length === 0 ? <p>Every Job is on time with this reflow.</p> : (
        <div>
          Still At-risk with this reflow:
          <ul>
            {atRisk.map((o) => (
              <li key={o.jobId}>
                <strong>{s.jobs.find((j) => j.id === o.jobId)!.title}</strong>: {o.reasons.map(reasonText).join('; ')}
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="ct-actions">
        {fits ? (
          <>
            <button type="button" onClick={onApprove} disabled={saving}>{saving ? 'Saving…' : 'Confirm'}</button>
            <button type="button" onClick={onCancel} disabled={saving}>Cancel</button>
          </>
        ) : (
          <>
            <button type="button" onClick={onApprove} disabled={saving}>{saving ? 'Saving…' : 'Approve'}</button>
            <button type="button" onClick={onReject} disabled={saving}>Reject</button>
          </>
        )}
        <label className="ct-compare">
          <input type="checkbox" checked={showCurrent} onChange={(e) => onShowCurrent(e.target.checked)} /> Show the current plan
        </label>
      </div>
    </section>
  );
}

// e.g. "Ben: Tue 3 Nov 5h, Wed 4 Nov 1h · QC Asha: Wed 11 Nov 0.5h"
function describePieces(s: Schedule, pieces: Allocation[]): string {
  const part = (kind: Allocation['kind']) => {
    const mine = pieces.filter((a) => a.kind === kind);
    if (!mine.length) return '';
    return `${designerName(s, mine[0].designerId)}: ` + mine.map((a) => `${dayLabel(s.calendar.days[a.day])} ${hours(a.hours)}`).join(', ');
  };
  const qc = part('qc');
  return [part('production'), qc && `QC ${qc}`].filter(Boolean).join(' · ') || 'nothing planned';
}

interface TimelineGridProps {
  schedule: Schedule;
  division?: string;
  proposed: Set<string>; // Jobs a pending proposal changes, highlighted
}

function TimelineGrid({ schedule, division, proposed }: TimelineGridProps): React.ReactElement {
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
    <div>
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
                    proposed={proposed}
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
  proposed: Set<string>;
  onHover: (jobId: string | null) => void;
}

function DayCell({ schedule, designer, day, jobs, outcomes, hoveredJob, proposed, onHover }: DayCellProps): React.ReactElement {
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
        if (proposed.has(a.jobId)) classes.push('ct-piece-proposed');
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

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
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
