import * as React from 'react';
import type { Confirmation, ScheduleAdapter } from '../adapter';
import { capacityOf, isWorking, jobsAffectedByLeave, outcomesOf, proposeReflow, qcBlockHours, suggestLeaveDecision, utilization } from '../engine';
import type {
  Allocation, AtRiskReason, Change, Day, Designer, Job, JobOutcome, LeaveDecisionKind, Overtime, PlanningSettings, Schedule,
} from '../engine';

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
  const [settings, setSettings] = React.useState<PlanningSettings | null>(null);
  const [editingSettings, setEditingSettings] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [reloads, setReloads] = React.useState(0); // bumped to reload after a confirmation
  const [adding, setAdding] = React.useState<Exclude<Change['type'], 'replan'> | null>(null); // the change form open
  const [pending, setPending] = React.useState<Pending | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [showCurrent, setShowCurrent] = React.useState(false); // show the current plan instead of the proposal
  const [saveError, setSaveError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let live = true;
    Promise.all([adapter.load(), adapter.loadSettings()]).then(
      ([loaded, loadedSettings]) => {
        if (!live) return;
        setSchedule(loaded);
        setSettings(loadedSettings);
      },
      (e: unknown) => live && setError(messageOf(e)),
    );
    return () => {
      live = false;
    };
  }, [adapter, reloads]);

  if (error) return <div className="ct-message ct-error">Couldn&apos;t load the capacity timeline: {error}</div>;
  if (!schedule || !settings) return <div className="ct-message">Loading the capacity timeline…</div>;

  const propose = (change: Change, using: PlanningSettings = settings) => {
    try {
      setPending({ change, proposal: proposeReflow(schedule, change, using) });
      setShowCurrent(false);
      setAdding(null);
      setSaveError(null);
    } catch (e) {
      setSaveError(messageOf(e));
    }
  };
  // Saving new settings while a proposal is pending discards it, and the same change is proposed again under them.
  const saveSettings = async (next: PlanningSettings) => {
    setSaving(true);
    setSaveError(null);
    try {
      await adapter.saveSettings(next);
      setSettings(next);
      setEditingSettings(false);
      if (pending) propose(pending.change, next);
    } catch (e) {
      setSaveError(messageOf(e));
    } finally {
      setSaving(false);
    }
  };
  // A Reviewer change joins the pending change if there is one, so the proposal is built again with it.
  const changeReviewer = (jobId: string, reviewerId: string) => propose(withReviewer(pending?.change ?? null, jobId, reviewerId));
  // So does Overtime the Lead approves.
  const approveOvertime = (overtime: Overtime) => propose(withOvertime(pending?.change ?? null, overtime));
  // Overriding a leave decision builds the leave's proposal again with it.
  const decideLeave = (jobId: string, decision: LeaveDecisionKind) => {
    if (pending?.change.type !== 'leave') return;
    propose({ ...pending.change, decisions: { ...pending.change.decisions, [jobId]: decision } });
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
      {!editingSettings && (
        <div className="ct-toolbar">
          {!pending && !adding && (
            <>
              <button type="button" onClick={() => setAdding('urgent-job')}>Add urgent Job</button>
              <button type="button" onClick={() => setAdding('interruption')}>Log an Interruption</button>
              <button type="button" onClick={() => setAdding('holiday')}>Add a public holiday</button>
              <button type="button" onClick={() => setAdding('leave')}>Record emergency leave</button>
              <button type="button" onClick={() => setAdding('peer-review')}>Move a Job to peer review QC</button>
              <button type="button" onClick={() => setAdding('rework')}>Record a failed review</button>
            </>
          )}
          {!adding && (
            <>
              <button type="button" onClick={() => setAdding('change-reviewer')} disabled={saving}>Change a Reviewer</button>
              <button type="button" onClick={() => setAdding('overtime')} disabled={saving}>Approve Overtime</button>
            </>
          )}
          <button type="button" onClick={() => setEditingSettings(true)} disabled={saving}>Planning settings</button>
        </div>
      )}
      {editingSettings && (
        <SettingsForm
          settings={settings}
          pending={!!pending}
          saving={saving}
          onSave={saveSettings}
          onCancel={() => setEditingSettings(false)}
        />
      )}
      {adding === 'urgent-job' && (
        <UrgentJobForm schedule={schedule} division={division} onPropose={propose} onCancel={() => setAdding(null)} />
      )}
      {adding === 'interruption' && (
        <InterruptionForm schedule={schedule} division={division} onPropose={propose} onCancel={() => setAdding(null)} />
      )}
      {adding === 'holiday' && <HolidayForm schedule={schedule} onPropose={propose} onCancel={() => setAdding(null)} />}
      {adding === 'leave' && (
        <LeaveForm schedule={schedule} division={division} onPropose={propose} onCancel={() => setAdding(null)} />
      )}
      {adding === 'peer-review' && (
        <PeerReviewForm schedule={schedule} division={division} onPropose={propose} onCancel={() => setAdding(null)} />
      )}
      {adding === 'rework' && (
        <ReworkForm
          schedule={schedule}
          division={division}
          rework={settings.rework}
          onPropose={propose}
          onCancel={() => setAdding(null)}
        />
      )}
      {adding === 'change-reviewer' && (
        <ReviewerForm
          schedule={pending ? pending.proposal.schedule : schedule}
          division={division}
          alongside={!!pending}
          onChange={changeReviewer}
          onCancel={() => setAdding(null)}
        />
      )}
      {adding === 'overtime' && (
        <OvertimeForm
          schedule={pending ? pending.proposal.schedule : schedule}
          division={division}
          alongside={!!pending}
          onApprove={approveOvertime}
          onCancel={() => setAdding(null)}
        />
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
          onAcceptReviewer={changeReviewer}
          onDecideLeave={decideLeave}
        />
      )}
      {saveError && <div className="ct-message ct-error">{saveError}</div>}
      <TimelineGrid
        schedule={shown}
        settings={pending && !showCurrent ? pending.proposal.settings : settings}
        division={division}
        proposed={new Set(pending && !showCurrent ? pending.proposal.changes.map((c) => c.jobId) : [])}
      />
    </div>
  );
}

// The forms that collect a change from the Lead, for the engine to propose.
interface ChangeFormProps {
  schedule: Schedule;
  division?: string;
  onPropose: (change: Change) => void;
  onCancel: () => void;
}

// The Job the Lead is adding. Designers and Reviewers are limited to those with the Skill, and a Reviewer
// can't be the Job's own Designer.
function UrgentJobForm({ schedule, division, onPropose, onCancel }: ChangeFormProps): React.ReactElement {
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

// Time a Designer lost on a day, beyond the misc allowance. Nothing is saved until the Lead confirms the proposal.
function InterruptionForm({ schedule, division, onPropose, onCancel }: ChangeFormProps): React.ReactElement {
  const [designerId, setDesignerId] = React.useState('');
  const [day, setDay] = React.useState('');
  const [lost, setLost] = React.useState('');
  const designers = schedule.designers.filter((d) => !division || d.division === division);
  const shown = designers.length ? designers : schedule.designers;
  const hoursLost = Number(lost);
  const valid = shown.some((d) => d.id === designerId) && day !== '' && hoursLost > 0;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (valid) onPropose({ type: 'interruption', designerId, day: Number(day), hours: hoursLost });
  };

  return (
    <form className="ct-panel ct-form" onSubmit={submit}>
      <h3>Log an Interruption</h3>
      <label>
        Designer{' '}
        <select value={designerId} onChange={(e) => setDesignerId(e.target.value)}>
          <option value="">Choose…</option>
          {shown.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
      <label>
        Day{' '}
        <select value={day} onChange={(e) => setDay(e.target.value)}>
          <option value="">Choose…</option>
          {schedule.calendar.days.map((iso, d) => <option key={iso} value={d}>{dayLabel(iso)}</option>)}
        </select>
      </label>
      <label>
        Hours lost{' '}
        <input type="number" min={0.25} step={0.25} value={lost} onChange={(e) => setLost(e.target.value)} />
      </label>
      <div className="ct-actions">
        <button type="submit" disabled={!valid}>Check the plan</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

// A regional public holiday for one office. Every Designer in that office loses the day.
function HolidayForm({ schedule, onPropose, onCancel }: Omit<ChangeFormProps, 'division'>): React.ReactElement {
  const [office, setOffice] = React.useState('');
  const [day, setDay] = React.useState('');
  const offices = [...new Set(schedule.designers.map((d) => d.office))].sort();
  const closed = schedule.calendar.holidays[office] ?? [];
  const valid = offices.includes(office) && day !== '' && !closed.includes(Number(day));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (valid) onPropose({ type: 'holiday', office, day: Number(day) });
  };

  return (
    <form className="ct-panel ct-form" onSubmit={submit}>
      <h3>Add a regional public holiday</h3>
      <label>
        Office{' '}
        <select value={office} onChange={(e) => setOffice(e.target.value)}>
          <option value="">Choose…</option>
          {offices.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      <label>
        Day{' '}
        <select value={day} onChange={(e) => setDay(e.target.value)} disabled={!office}>
          <option value="">Choose…</option>
          {schedule.calendar.days.map((iso, d) => (
            <option key={iso} value={d} disabled={closed.includes(d)}>{dayLabel(iso)}</option>
          ))}
        </select>
      </label>
      <div className="ct-actions">
        <button type="submit" disabled={!valid}>Check the plan</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

// A Designer's emergency leave. The Jobs it affects are listed as the Lead picks the days, each with the suggested
// decision, which the Lead may override.
function LeaveForm({ schedule, division, onPropose, onCancel }: ChangeFormProps): React.ReactElement {
  const [designerId, setDesignerId] = React.useState('');
  const [from, setFrom] = React.useState('');
  const [to, setTo] = React.useState('');
  const [decisions, setDecisions] = React.useState<Record<string, LeaveDecisionKind>>({});
  const designers = schedule.designers.filter((d) => !division || d.division === division);
  const shown = designers.length ? designers : schedule.designers;
  const valid = shown.some((d) => d.id === designerId) && from !== '' && to !== '' && Number(to) >= Number(from);
  const affected = valid ? jobsAffectedByLeave(schedule, designerId, Number(from), Number(to)) : [];
  const decisionOf = (job: Job) => decisions[job.id] ?? suggestLeaveDecision(job, Number(from));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const chosen = Object.fromEntries(affected.map((j) => [j.id, decisionOf(j)]));
    onPropose({ type: 'leave', designerId, from: Number(from), to: Number(to), decisions: chosen });
  };

  return (
    <form className="ct-panel ct-form" onSubmit={submit}>
      <h3>Record emergency leave</h3>
      <label>
        Designer{' '}
        <select value={designerId} onChange={(e) => setDesignerId(e.target.value)}>
          <option value="">Choose…</option>
          {shown.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
      <label>
        From{' '}
        <select value={from} onChange={(e) => setFrom(e.target.value)}>
          <option value="">Choose…</option>
          {schedule.calendar.days.map((iso, d) => <option key={iso} value={d}>{dayLabel(iso)}</option>)}
        </select>
      </label>
      <label>
        To{' '}
        <select value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="">Choose…</option>
          {schedule.calendar.days.map((iso, d) => (
            <option key={iso} value={d} disabled={from !== '' && d < Number(from)}>{dayLabel(iso)}</option>
          ))}
        </select>
      </label>
      {valid && (affected.length === 0 ? <p>No Job of theirs is planned or due during the leave.</p> : (
        <div>
          Affected Jobs (Critical Jobs may go to someone else; Held Jobs wait for the return):
          <ul>
            {affected.map((j) => (
              <li key={j.id}>
                <strong>{j.title}</strong> (due {dayLabel(schedule.calendar.days[j.deadline])}, suggested{' '}
                {decisionLabel(suggestLeaveDecision(j, Number(from)))}){' '}
                <select
                  value={decisionOf(j)}
                  onChange={(e) => setDecisions({ ...decisions, [j.id]: e.target.value as LeaveDecisionKind })}
                >
                  <option value="critical">{decisionLabel('critical')}</option>
                  <option value="held">{decisionLabel('held')}</option>
                </select>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="ct-actions">
        <button type="submit" disabled={!valid}>Check the plan</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

// A Job in production whose Designer has finished it. Its QC block is placed, or confirmed, on its Reviewer.
function PeerReviewForm({ schedule, division, onPropose, onCancel }: ChangeFormProps): React.ReactElement {
  const [jobId, setJobId] = React.useState('');
  const jobs = jobsOf(schedule, division, (j) => j.status === 'accepted' || j.status === 'wip');
  const valid = jobs.some((j) => j.id === jobId);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (valid) onPropose({ type: 'peer-review', jobId });
  };

  return (
    <form className="ct-panel ct-form" onSubmit={submit}>
      <h3>Move a Job to peer review QC</h3>
      <label>
        Job{' '}
        <select value={jobId} onChange={(e) => setJobId(e.target.value)}>
          <option value="">Choose…</option>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.title} ({designerName(schedule, j.designerId)}, reviewed by {designerName(schedule, j.reviewerId)})
            </option>
          ))}
        </select>
      </label>
      <div className="ct-actions">
        <button type="submit" disabled={!valid}>Check the plan</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

// A Job that failed peer review QC or lead review, and the Rework hours it needs. It goes back to its Designer, with a
// new QC block, as the Rework setting says.
function ReworkForm({ schedule, division, rework, onPropose, onCancel }: ChangeFormProps & { rework: PlanningSettings['rework'] }): React.ReactElement {
  const [jobId, setJobId] = React.useState('');
  const [entered, setEntered] = React.useState('');
  const jobs = jobsOf(schedule, division, (j) => j.status === 'peer-qc' || j.status === 'lead-review');
  const reworkHours = Number(entered);
  const valid = jobs.some((j) => j.id === jobId) && reworkHours > 0;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (valid) onPropose({ type: 'rework', jobId, hours: reworkHours });
  };

  return (
    <form className="ct-panel ct-form" onSubmit={submit}>
      <h3>Record a failed review</h3>
      {jobs.length === 0 && <p>No Job is in peer review QC or lead review.</p>}
      <label>
        Job{' '}
        <select value={jobId} onChange={(e) => setJobId(e.target.value)}>
          <option value="">Choose…</option>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.title} ({designerName(schedule, j.designerId)}, failed {j.status === 'peer-qc' ? 'peer review QC' : 'lead review'})
            </option>
          ))}
        </select>
      </label>
      <label>
        Rework hours{' '}
        <input type="number" min={0.5} step={0.5} value={entered} onChange={(e) => setEntered(e.target.value)} />
      </label>
      <p>Rework is {SETTING_LABELS.rework[rework].toLowerCase()}, as the Planning settings say.</p>
      <div className="ct-actions">
        <button type="submit" disabled={!valid}>Check the plan</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

// Jobs of the Division's Designers that pass the test, or of everyone's when the Division has none.
function jobsOf(schedule: Schedule, division: string | undefined, test: (job: Job) => boolean): Job[] {
  const designers = new Map(schedule.designers.map((d) => [d.id, d]));
  const jobs = schedule.jobs.filter(test);
  const mine = jobs.filter((j) => !division || designers.get(j.designerId)?.division === division);
  return mine.length ? mine : jobs;
}

interface ReviewerFormProps {
  schedule: Schedule; // the pending proposal's, when there is one, so a Job it adds can be chosen
  division?: string;
  alongside: boolean; // a proposal is pending, and the change joins it
  onChange: (jobId: string, reviewerId: string) => void;
  onCancel: () => void;
}

// Another Reviewer for a Job. Only that Job's QC block moves. Reviewers are limited to those with the Job's Skill,
// other than its own Designer.
function ReviewerForm({ schedule, division, alongside, onChange, onCancel }: ReviewerFormProps): React.ReactElement {
  const [jobId, setJobId] = React.useState('');
  const [reviewerId, setReviewerId] = React.useState('');
  const jobs = jobsOf(schedule, division, (j) => j.remainingHours > 0 || j.status === 'peer-qc');
  const job = jobs.find((j) => j.id === jobId);
  const reviewers = job ? schedule.designers.filter((d) => d.skills.includes(job.skill) && d.id !== job.designerId && d.id !== job.reviewerId) : [];
  const valid = !!job && reviewers.some((d) => d.id === reviewerId);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (valid) onChange(jobId, reviewerId);
  };

  return (
    <form className="ct-panel ct-form" onSubmit={submit}>
      <h3>Change a Reviewer</h3>
      {alongside && <p>The change joins the pending proposal, which is built again with it.</p>}
      <label>
        Job{' '}
        <select value={jobId} onChange={(e) => { setJobId(e.target.value); setReviewerId(''); }}>
          <option value="">Choose…</option>
          {jobs.map((j) => <option key={j.id} value={j.id}>{j.title} (reviewed by {designerName(schedule, j.reviewerId)})</option>)}
        </select>
      </label>
      <label>
        New Reviewer{' '}
        <select value={reviewerId} onChange={(e) => setReviewerId(e.target.value)} disabled={!job}>
          <option value="">Choose…</option>
          {reviewers.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.division})</option>)}
        </select>
      </label>
      <div className="ct-actions">
        <button type="submit" disabled={!valid}>Check the plan</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

interface OvertimeFormProps {
  schedule: Schedule; // the pending proposal's, when there is one, so a Job it adds can be chosen
  division?: string;
  alongside: boolean; // a proposal is pending, and the Overtime joins it
  onApprove: (overtime: Overtime) => void;
  onCancel: () => void;
}

// Overtime hours for a Designer on a day they're working, for one of their Jobs where the Lead says which. No caps.
function OvertimeForm({ schedule, division, alongside, onApprove, onCancel }: OvertimeFormProps): React.ReactElement {
  const [designerId, setDesignerId] = React.useState('');
  const [day, setDay] = React.useState('');
  const [entered, setEntered] = React.useState('');
  const [jobId, setJobId] = React.useState('');
  const designers = schedule.designers.filter((d) => !division || d.division === division);
  const shown = designers.length ? designers : schedule.designers;
  const designer = shown.find((d) => d.id === designerId);
  const working = designer ? schedule.calendar.days.flatMap((iso, d) => (isWorking(schedule, designer.id, d) ? [[iso, d] as const] : [])) : [];
  const jobs = designer ? schedule.jobs.filter((j) => j.designerId === designer.id && j.remainingHours > 0) : [];
  const overtimeHours = Number(entered);
  const valid = !!designer && day !== '' && overtimeHours > 0;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (valid) onApprove({ designerId, day: Number(day), hours: overtimeHours, ...(jobId && { jobId }) });
  };

  return (
    <form className="ct-panel ct-form" onSubmit={submit}>
      <h3>Approve Overtime</h3>
      {alongside && <p>The Overtime joins the pending proposal, which is built again with it.</p>}
      <p>Overtime adds to the day&apos;s capacity for planning. Pay uses the Overtime the Designer logs in their Time entry.</p>
      <label>
        Designer{' '}
        <select value={designerId} onChange={(e) => { setDesignerId(e.target.value); setDay(''); setJobId(''); }}>
          <option value="">Choose…</option>
          {shown.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
      <label>
        Day{' '}
        <select value={day} onChange={(e) => setDay(e.target.value)} disabled={!designer}>
          <option value="">Choose…</option>
          {working.map(([iso, d]) => <option key={iso} value={d}>{dayLabel(iso)}</option>)}
        </select>
      </label>
      <label>
        Overtime hours{' '}
        <input type="number" min={0.25} step={0.25} value={entered} onChange={(e) => setEntered(e.target.value)} />
      </label>
      <label>
        For Job{' '}
        <select value={jobId} onChange={(e) => setJobId(e.target.value)} disabled={!designer}>
          <option value="">Not saying</option>
          {jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}
        </select>
      </label>
      <div className="ct-actions">
        <button type="submit" disabled={!valid}>Check the plan</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

// Overtime on its own, or joined to the pending change.
function withOvertime(pending: Change | null, overtime: Overtime): Change {
  if (!pending) return { type: 'overtime', ...overtime };
  return { ...pending, overtime: [...(pending.overtime ?? []), overtime] };
}

// A Reviewer change on its own, or joined to the pending change.
function withReviewer(pending: Change | null, jobId: string, reviewerId: string): Change {
  if (!pending) return { type: 'change-reviewer', jobId, reviewerId };
  if (pending.type === 'change-reviewer' && pending.jobId === jobId) return { ...pending, reviewerId };
  return { ...pending, reviewers: { ...pending.reviewers, [jobId]: reviewerId } };
}

interface SettingsFormProps {
  settings: PlanningSettings;
  pending: boolean; // a proposal is waiting, and saving will build it again
  saving: boolean;
  onSave: (settings: PlanningSettings) => void;
  onCancel: () => void;
}

// The Planning settings for the whole Design Capability. Only a Lead can save them; Dataverse refuses anyone else.
function SettingsForm({ settings, pending, saving, onSave, onCancel }: SettingsFormProps): React.ReactElement {
  const [draft, setDraft] = React.useState(settings);
  const set = (patch: Partial<PlanningSettings>) => setDraft({ ...draft, ...patch });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(draft);
  };
  return (
    <form className="ct-panel ct-form" onSubmit={submit}>
      <h3>Planning settings</h3>
      <label>
        Priority order{' '}
        <select value={draft.priority} onChange={(e) => set({ priority: e.target.value as PlanningSettings['priority'] })}>
          <option value="deadline">{SETTING_LABELS.priority.deadline}</option>
          <option value="keep-order">{SETTING_LABELS.priority['keep-order']}</option>
        </select>
      </label>
      <label>
        <input type="checkbox" checked={draft.preemptInProgress} onChange={(e) => set({ preemptInProgress: e.target.checked })} />
        {' '}Urgent work may pre-empt a Job in progress
      </label>
      <label>
        Split granularity{' '}
        <select value={draft.step} onChange={(e) => set({ step: Number(e.target.value) as PlanningSettings['step'] })}>
          <option value={0.5}>{SETTING_LABELS.step[0.5]}</option>
          <option value={1}>{SETTING_LABELS.step[1]}</option>
          <option value={0}>{SETTING_LABELS.step[0]}</option>
        </select>
      </label>
      <label>
        <input type="checkbox" checked={draft.contiguous} onChange={(e) => set({ contiguous: e.target.checked })} />
        {' '}A split Job must be contiguous (no skipped days)
      </label>
      <label>
        Reassign Jobs to{' '}
        <select value={draft.scope} onChange={(e) => set({ scope: e.target.value as PlanningSettings['scope'] })}>
          <option value="division">{SETTING_LABELS.scope.division}</option>
          <option value="designer">{SETTING_LABELS.scope.designer}</option>
          <option value="any-division">{SETTING_LABELS.scope['any-division']}</option>
        </select>
      </label>
      <label>
        Plan QC blocks{' '}
        <select value={draft.qcWhen} onChange={(e) => set({ qcWhen: e.target.value as PlanningSettings['qcWhen'] })}>
          <option value="up-front">{SETTING_LABELS.qcWhen['up-front']}</option>
          <option value="at-peer-review">{SETTING_LABELS.qcWhen['at-peer-review']}</option>
        </select>
      </label>
      <label>
        QC block size{' '}
        <select value={draft.qcSize} onChange={(e) => set({ qcSize: e.target.value as PlanningSettings['qcSize'] })}>
          <option value="fraction">{SETTING_LABELS.qcSize.fraction}</option>
          <option value="lead-entered">{SETTING_LABELS.qcSize['lead-entered']}</option>
        </select>
      </label>
      <label>
        Rework{' '}
        <select value={draft.rework} onChange={(e) => set({ rework: e.target.value as PlanningSettings['rework'] })}>
          <option value="queue">{SETTING_LABELS.rework.queue}</option>
          <option value="front">{SETTING_LABELS.rework.front}</option>
          <option value="unplanned">{SETTING_LABELS.rework.unplanned}</option>
        </select>
      </label>
      {pending && <p>Saving discards the pending proposal and builds it again with these settings.</p>}
      <div className="ct-actions">
        <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={onCancel} disabled={saving}>Cancel</button>
      </div>
    </form>
  );
}

const SETTING_LABELS = {
  priority: { deadline: 'Earliest deadline first', 'keep-order': 'Keep the current order, urgent Jobs to the front' },
  step: { 0.5: 'Half hours', 1: 'Whole hours', 0: 'Any amount' },
  scope: {
    division: 'Others in the same Division',
    designer: 'No one: no reassignment',
    'any-division': 'Others in any Division',
  },
  qcWhen: { 'up-front': 'Up front, with their Job', 'at-peer-review': 'Only when the Job reaches peer review QC' },
  qcSize: { fraction: '15% of Estimated hours, rounded up to 0.5h', 'lead-entered': 'Entered by the Lead per Job' },
  rework: { queue: 'Queued by deadline', front: 'Jumping to the front of the queue', unplanned: 'Not planned' },
} as const;

// e.g. "earliest deadline first · no pre-emption · half-hour pieces · may skip days · reassign within the Division ·
// QC blocks up front · QC blocks 15% of Estimated hours · Rework queued by deadline"
function describeSettings(s: PlanningSettings): string {
  return [
    s.priority === 'deadline' ? 'earliest deadline first' : 'current order, urgent Jobs to the front',
    s.preemptInProgress ? 'urgent work may pre-empt Jobs in progress' : 'no pre-emption',
    s.step === 0.5 ? 'half-hour pieces' : s.step === 1 ? 'whole-hour pieces' : 'pieces of any size',
    s.contiguous ? 'split Jobs contiguous' : 'split Jobs may skip days',
    s.scope === 'division' ? 'reassign within the Division' : s.scope === 'designer' ? 'no reassignment' : 'reassign to any Division',
    s.qcWhen === 'up-front' ? 'QC blocks up front' : 'QC blocks at peer review QC',
    s.qcSize === 'fraction' ? 'QC blocks 15% of Estimated hours' : 'QC blocks sized by the Lead',
    s.rework === 'queue' ? 'Rework queued by deadline' : s.rework === 'front' ? 'Rework to the front' : 'Rework not planned',
  ].join(' · ');
}

interface ProposalPanelProps {
  pending: Pending;
  saving: boolean;
  showCurrent: boolean;
  onShowCurrent: (current: boolean) => void;
  onApprove: () => void;
  onReject: () => void;
  onCancel: () => void;
  onAcceptReviewer: (jobId: string, reviewerId: string) => void; // builds the proposal again with the suggested Reviewer
  onDecideLeave: (jobId: string, decision: LeaveDecisionKind) => void; // builds the leave's proposal again with it
}

// What the change does, before and after, with the Jobs At-risk afterwards and the engine's notes. A change that
// fits is confirmed or cancelled; a reflow is approved or rejected, and the rejection is recorded.
function ProposalPanel(props: ProposalPanelProps): React.ReactElement {
  const { pending, saving, showCurrent, onShowCurrent, onApprove, onReject, onCancel, onAcceptReviewer, onDecideLeave } = props;
  const { proposal } = pending;
  const s = proposal.schedule;
  const fits = proposal.kind === 'fits';
  const outcomes = new Map(proposal.outcomes.map((o) => [o.jobId, o]));
  const atRisk = proposal.outcomes.filter((o) => o.atRisk);
  return (
    <section className={`ct-panel ct-proposal ${fits ? 'ct-proposal-fits' : 'ct-proposal-reflow'}`}>
      <h3>{fits ? 'Fits without moving anything' : 'Reflow proposal'}</h3>
      <p className="ct-settings-used">Built with: {describeSettings(proposal.settings)}</p>
      <ul className="ct-notes">
        {proposal.notes.map((note) => <li key={note}>{note}</li>)}
      </ul>
      {Object.keys(proposal.overtimeTotals).length > 0 && (
        <div className="ct-overtime-totals">
          Approved Overtime in this plan:{' '}
          {Object.entries(proposal.overtimeTotals).map(([id, h]) => `${designerName(s, id)} ${hours(h)}`).join(', ')}
        </div>
      )}
      {proposal.pulledIn.length > 0 && (
        <div>
          Also re-planned, to keep Jobs on time:
          <ul>
            {proposal.pulledIn.map((x) => (
              <li key={x.designerId}>
                <strong>{designerName(s, x.designerId)}</strong>, for{' '}
                {x.forJobs.map((id) => s.jobs.find((j) => j.id === id)!.title).join(', ')}
              </li>
            ))}
          </ul>
        </div>
      )}
      {proposal.changes.map((c) => {
        const job = s.jobs.find((j) => j.id === c.jobId)!;
        const outcome = outcomes.get(c.jobId);
        return (
          <div key={c.jobId} className="ct-change">
            <strong>{job.title}</strong> (due {dayLabel(s.calendar.days[job.deadline])})
            {c.reassigned && (
              <div className="ct-reassigned">
                Reassigned: {designerName(s, c.reassigned.from)} → {designerName(s, c.reassigned.to)}
              </div>
            )}
            {c.reviewer && (
              <div className="ct-reassigned">
                Reviewer: {designerName(s, c.reviewer.from)} → {designerName(s, c.reviewer.to)}
              </div>
            )}
            {c.leave && <div className="ct-reassigned">{leaveText(s, job, c.leave === 'held')}</div>}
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
      {proposal.leaveDecisions.length > 0 && (
        <div>
          Jobs affected by the leave:
          <ul>
            {proposal.leaveDecisions.map((d) => {
              const other = d.decision === 'critical' ? 'held' : 'critical';
              return (
                <li key={d.jobId}>
                  <strong>{s.jobs.find((j) => j.id === d.jobId)!.title}</strong>:{' '}
                  {decisionLabel(d.decision)}
                  {d.decision !== d.suggested && ' (overriding the suggestion)'}
                  {d.onTime ? ', on time' : ', At-risk'}{' '}
                  <button type="button" onClick={() => onDecideLeave(d.jobId, other)} disabled={saving}>
                    Make {decisionLabel(other)}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {proposal.reviewerSuggestions.length > 0 && (
        <div>
          Suggested Reviewers:
          <ul>
            {proposal.reviewerSuggestions.map((x) => (
              <li key={x.jobId}>
                <strong>{s.jobs.find((j) => j.id === x.jobId)!.title}</strong>:{' '}
                {x.to === null ? (
                  <>no one with the Skill can fit the QC block before the deadline</>
                ) : (
                  <>
                    {designerName(s, x.to)} instead of {designerName(s, x.from)}, QC block done{' '}
                    {dayLabel(s.calendar.days[x.qcFinish!])}{' '}
                    <button type="button" onClick={() => onAcceptReviewer(x.jobId, x.to!)} disabled={saving}>Accept</button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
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
  settings: PlanningSettings; // the ones the schedule was planned with, which size its QC blocks
  division?: string;
  proposed: Set<string>; // Jobs a pending proposal changes, highlighted
}

function TimelineGrid({ schedule, settings, division, proposed }: TimelineGridProps): React.ReactElement {
  const [hoveredJob, setHoveredJob] = React.useState<string | null>(null);
  const outcomes = new Map(outcomesOf(schedule, settings).map((o) => [o.jobId, o]));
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
                    settings={settings}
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
  settings: PlanningSettings;
  designer: Designer;
  day: Day;
  jobs: Map<string, Job>;
  outcomes: Map<string, JobOutcome>;
  hoveredJob: string | null;
  proposed: Set<string>;
  onHover: (jobId: string | null) => void;
}

function DayCell({ schedule, settings, designer, day, jobs, outcomes, hoveredJob, proposed, onHover }: DayCellProps): React.ReactElement {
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
  const overtime = schedule.overtime[designer.id]?.[day] ?? 0;
  const notes = [];
  if (interruption) notes.push(`${hours(interruption)} lost to Interruptions`);
  if (overtime > 0) notes.push(`${hours(overtime)} approved Overtime`);
  return (
    <td className={overtime > 0 ? 'ct-day ct-day-overtime' : 'ct-day'}>
      <div className="ct-capacity" title={notes.length ? notes.join('; ') : undefined}>
        {hours(planned)} / {hours(capacity - overtime)}
        {overtime > 0 && <span className="ct-overtime"> + {hours(overtime)} Overtime</span>}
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
            title={pieceTitle(schedule, settings, job, a.kind, outcome, days)}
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

function pieceTitle(
  s: Schedule, settings: PlanningSettings, job: Job, kind: Allocation['kind'], outcome: JobOutcome | undefined, days: Day[],
): string {
  const due = `Due ${dayLabel(s.calendar.days[job.deadline])}`;
  const rework = job.reworkHours ? ` · ${hours(job.reworkHours)} of Rework` : '';
  const lines = kind === 'qc'
    ? [
      `QC block for ${job.id}: ${job.title}${job.status === 'peer-qc' ? ' (in peer review QC)' : ''}`,
      `${designerName(s, job.designerId)}'s Job · ${due} · ${hours(qcBlockHours(job, settings))} of peer QC`,
    ]
    : [
      `${job.id}: ${job.title}`,
      `${due} · ${hours(job.remainingHours)} still to do of ${hours(job.estimatedHours)} estimated${rework}`,
    ];
  if (days.length > 1) lines.push(`Split across ${days.map((d) => dayLabel(s.calendar.days[d])).join(', ')}`);
  if (outcome?.atRisk) lines.push('At-risk: ' + outcome.reasons.map(reasonText).join('; '));
  if (kind === 'production' && (job.critical || outcome?.held)) lines.push(leaveText(s, job, !!outcome?.held));
  return lines.join('\n');
}

function decisionLabel(d: LeaveDecisionKind): string {
  return d === 'critical' ? 'Critical' : 'Held';
}

// e.g. "Held until Thu 5 Nov · deadline flagged for renegotiation"
function leaveText(s: Schedule, job: Job, held: boolean): string {
  if (!held) return decisionLabel('critical');
  const until = s.calendar.days[job.heldUntil!];
  return `Held until ${until ? dayLabel(until) : 'after the planning window'}`
    + (job.renegotiate ? ' · deadline flagged for renegotiation' : '');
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
