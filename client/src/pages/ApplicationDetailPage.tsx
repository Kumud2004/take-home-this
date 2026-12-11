import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  Edit2,
  Lock,
  MessageSquare,
  RotateCcw,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { apiFetch, ApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { StageBadge } from '../components/StageBadge';
import {
  APPLICATION_SOURCES,
  PIPELINE_STAGES,
  type Application,
  type InterviewerSummary,
  type TimelineEvent,
  type User,
} from '../types';

const RECOMMENDATION_LABELS: Record<string, string> = {
  strong_yes: 'Strong Yes',
  yes: 'Yes',
  mixed: 'Mixed',
  no: 'No',
};

export function ApplicationDetailPage() {
  const { id } = useParams();
  const { user, refreshAlertCount } = useAuth();
  const isRecruiter = user?.role === 'recruiter';

  const [application, setApplication] = useState<Application | null>(null);
  const [panel, setPanel] = useState<InterviewerSummary[]>([]);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [allInterviewers, setAllInterviewers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Edit application modal
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editSource, setEditSource] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editScheduledAt, setEditScheduledAt] = useState('');

  // Reject / Reinstate modal
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  // Interview Panel state
  const [panelOpen, setPanelOpen] = useState(false);
  const [selectedPanelIds, setSelectedPanelIds] = useState<number[]>([]);

  // Feedback form
  const [fbComment, setFbComment] = useState('');
  const [fbRating, setFbRating] = useState<number>(4);
  const [fbRec, setFbRec] = useState<'strong_yes' | 'yes' | 'mixed' | 'no'>('yes');
  const [fbSubmitting, setFbSubmitting] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        application: Application;
        interviewers: InterviewerSummary[];
        timeline: TimelineEvent[];
      }>(`/api/applications/${id}`);
      setApplication(res.application);
      setPanel(res.interviewers);
      setSelectedPanelIds(res.interviewers.map((i) => i.id));
      setTimeline(res.timeline);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load application');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (isRecruiter) {
      apiFetch<{ users: User[] }>('/api/auth/users?role=interviewer')
        .then((res) => setAllInterviewers(res.users))
        .catch(() => {
          // ignore
        });
    }
  }, [isRecruiter]);

  function openEditModal() {
    if (!application) return;
    setEditName(application.candidate_name);
    setEditEmail(application.candidate_email);
    setEditSource(application.source);
    setEditNotes(application.notes);
    setEditScheduledAt(
      application.interview_scheduled_at
        ? new Date(application.interview_scheduled_at).toISOString().slice(0, 16)
        : ''
    );
    setEditOpen(true);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!application) return;
    setActionBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/applications/${application.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          candidateName: editName,
          candidateEmail: editEmail,
          source: editSource,
          notes: editNotes,
          interviewScheduledAt: editScheduledAt ? new Date(editScheduledAt).toISOString() : null,
        }),
      });
      setEditOpen(false);
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update application');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleAdvance(targetStage?: string) {
    if (!application) return;
    setActionBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/applications/${application.id}/stage`, {
        method: 'PATCH',
        body: JSON.stringify(targetStage ? { targetStage } : {}),
      });
      await Promise.all([loadDetail(), refreshAlertCount()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to advance stage');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleReject() {
    if (!application) return;
    setActionBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/applications/${application.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectReason || undefined }),
      });
      setRejectOpen(false);
      setRejectReason('');
      await Promise.all([loadDetail(), refreshAlertCount()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to reject application');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleReinstate() {
    if (!application) return;
    setActionBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/applications/${application.id}/reinstate`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await Promise.all([loadDetail(), refreshAlertCount()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to reinstate application');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSavePanel() {
    if (!application) return;
    setActionBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/applications/${application.id}/interviewers`, {
        method: 'PUT',
        body: JSON.stringify({ interviewerIds: selectedPanelIds }),
      });
      setPanelOpen(false);
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update interview panel');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSubmitFeedback(e: React.FormEvent) {
    e.preventDefault();
    if (!application) return;
    setFbSubmitting(true);
    setError(null);
    try {
      await apiFetch(`/api/applications/${application.id}/feedback`, {
        method: 'POST',
        body: JSON.stringify({
          comment: fbComment,
          rating: fbRating,
          recommendation: fbRec,
        }),
      });
      setFbComment('');
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to submit feedback');
    } finally {
      setFbSubmitting(false);
    }
  }

  async function handleDismissAlert() {
    if (!application) return;
    setActionBusy(true);
    try {
      await apiFetch(`/api/alerts/${application.id}/dismiss`, { method: 'POST' });
      await Promise.all([loadDetail(), refreshAlertCount()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to dismiss alert');
    } finally {
      setActionBusy(false);
    }
  }

  if (loading) {
    return <div className="py-12 text-center text-sm text-slate-500">Loading candidate...</div>;
  }

  if (error && !application) {
    return (
      <div className="space-y-4">
        <Link to="/applications" className="inline-flex items-center gap-1.5 text-sm text-indigo-600">
          <ArrowLeft className="h-4 w-4" /> Back to candidates
        </Link>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      </div>
    );
  }

  if (!application) return null;

  const currentPipelineIdx = PIPELINE_STAGES.indexOf(
    application.stage as (typeof PIPELINE_STAGES)[number]
  );
  const nextStage =
    currentPipelineIdx >= 0 && currentPipelineIdx < PIPELINE_STAGES.length - 1
      ? PIPELINE_STAGES[currentPipelineIdx + 1]
      : null;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Link
          to="/applications"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to candidates
        </Link>
      </div>

      {/* Stalled Alert Banner */}
      {isRecruiter && application.has_active_alert ? (
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <span className="font-semibold">Stalled Application Alert:</span> This candidate has
              been in <span className="font-semibold">{application.stage}</span> for{' '}
              <span className="font-semibold">{Math.floor(application.days_in_stage ?? 0)} days</span>{' '}
              (over 10 days).
            </div>
          </div>
          <button
            type="button"
            disabled={actionBusy}
            onClick={handleDismissAlert}
            className="shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            Dismiss Alert
          </button>
        </div>
      ) : null}

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      ) : null}

      {/* Header Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-bold text-slate-900">{application.candidate_name}</h1>
              <StageBadge
                stage={application.stage}
                rejectedFrom={application.rejected_from_stage}
              />
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
              <span>{application.candidate_email}</span>
              <span>•</span>
              <Link
                to={`/openings/${application.job_opening_id}`}
                className="font-medium text-indigo-600 hover:text-indigo-800"
              >
                {application.job_opening_title}
              </Link>
              <span>•</span>
              <span>Source: {application.source}</span>
            </div>
            {application.interview_scheduled_at ? (
              <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700">
                <Calendar className="h-3.5 w-3.5" />
                Interview scheduled:{' '}
                {new Date(application.interview_scheduled_at).toLocaleString()}
              </div>
            ) : null}
          </div>

          {isRecruiter ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={openEditModal}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <Edit2 className="h-4 w-4" />
                Edit Details
              </button>

              {application.stage === 'Rejected' ? (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={handleReinstate}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  <RotateCcw className="h-4 w-4" />
                  Reinstate to {application.rejected_from_stage}
                </button>
              ) : (
                <>
                  {nextStage ? (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleAdvance(nextStage)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                    >
                      Advance to {nextStage}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  ) : null}
                  {application.stage !== 'Hired' ? (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => setRejectOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                    >
                      <XCircle className="h-4 w-4" />
                      Reject
                    </button>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
        </div>

        {/* Stage Stepper */}
        <div className="mt-6 border-t border-slate-100 pt-5">
          <div className="mb-2 flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Pipeline Progress (strictly one stage at a time)</span>
            <span>{Math.floor(application.days_in_stage ?? 0)} days in current stage</span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {PIPELINE_STAGES.map((st, idx) => {
              const isCurrent = application.stage === st;
              const isPassed =
                application.stage !== 'Rejected' && currentPipelineIdx > idx;
              const wasRejectedHere =
                application.stage === 'Rejected' && application.rejected_from_stage === st;

              return (
                <button
                  key={st}
                  type="button"
                  disabled={!isRecruiter || actionBusy || application.stage === 'Rejected'}
                  onClick={() => {
                    if (isRecruiter && !isCurrent && application.stage !== 'Rejected') {
                      handleAdvance(st);
                    }
                  }}
                  title={
                    isRecruiter
                      ? `Attempt stage transition to ${st}`
                      : 'Only recruiters can change stages'
                  }
                  className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                    isCurrent
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                      : wasRejectedHere
                        ? 'border-rose-300 bg-rose-50 text-rose-700'
                        : isPassed
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 bg-slate-50 text-slate-500 hover:border-slate-300'
                  }`}
                >
                  <span>{st}</span>
                  {isPassed ? <Check className="h-3.5 w-3.5" /> : null}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Left column: Notes + Panel + Feedback form */}
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
              Candidate Notes
            </h2>
            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
              {application.notes || 'No notes recorded yet.'}
            </p>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
                Interview Panel
              </h2>
              {isRecruiter ? (
                <button
                  type="button"
                  onClick={() => setPanelOpen(true)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Manage Panel
                </button>
              ) : null}
            </div>
            <div className="mt-3 space-y-2">
              {panel.length === 0 ? (
                <div className="text-sm text-slate-500">No interviewers assigned yet.</div>
              ) : (
                panel.map((member) => (
                  <div
                    key={member.id}
                    className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm"
                  >
                    <div>
                      <div className="font-medium text-slate-900">{member.name}</div>
                      <div className="text-xs text-slate-500">{member.email}</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wider text-slate-500">
              <MessageSquare className="h-4 w-4" />
              Add Interview Feedback
            </h2>
            <form onSubmit={handleSubmitFeedback} className="mt-3 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600">Rating (1–5)</label>
                  <select
                    value={fbRating}
                    onChange={(e) => setFbRating(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  >
                    {[5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>
                        {n} / 5
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600">Recommendation</label>
                  <select
                    value={fbRec}
                    onChange={(e) =>
                      setFbRec(e.target.value as 'strong_yes' | 'yes' | 'mixed' | 'no')
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  >
                    <option value="strong_yes">Strong Yes</option>
                    <option value="yes">Yes</option>
                    <option value="mixed">Mixed</option>
                    <option value="no">No</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  Feedback Notes (permanent once submitted)
                </label>
                <textarea
                  rows={4}
                  required
                  value={fbComment}
                  onChange={(e) => setFbComment(e.target.value)}
                  placeholder="Share structured interview observations..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={fbSubmitting}
                className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {fbSubmitting ? 'Submitting...' : 'Submit Feedback to Timeline'}
              </button>
            </form>
          </section>
        </div>

        {/* Right 2 columns: Immutable Timeline */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Application Timeline</h2>
              <p className="text-xs text-slate-500">
                Complete audit history of stage moves, rejections, reinstatements, and feedback
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
              <Lock className="h-3 w-3" />
              Immutable log
            </span>
          </div>

          <div className="mt-5 space-y-5">
            {timeline.map((ev) => (
              <div key={ev.id} className="relative flex gap-3 border-l-2 border-slate-200 pl-4">
                <div className="flex-1 rounded-lg border border-slate-100 bg-slate-50/70 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-semibold text-slate-900">
                      {ev.event_type === 'created' && 'Application created'}
                      {ev.event_type === 'stage_changed' &&
                        `Stage changed: ${ev.from_stage} → ${ev.to_stage}`}
                      {ev.event_type === 'rejected' &&
                        `Rejected from ${ev.from_stage}`}
                      {ev.event_type === 'reinstated' &&
                        `Reinstated to ${ev.to_stage}`}
                      {ev.event_type === 'feedback_added' && 'Interview feedback submitted'}
                      {(ev.event_type === 'interviewer_assigned' ||
                        ev.event_type === 'interviewer_unassigned') &&
                        'Interview panel updated'}
                    </div>
                    <span className="text-xs text-slate-500">
                      {new Date(ev.created_at).toLocaleString()}
                    </span>
                  </div>

                  <div className="mt-1 text-xs text-slate-500">
                    By <span className="font-medium text-slate-700">{ev.actor_name}</span> (
                    {ev.actor_role})
                  </div>

                  {ev.event_type === 'feedback_added' && (ev.rating || ev.recommendation) ? (
                    <div className="mt-2 flex flex-wrap gap-2 text-xs">
                      {ev.rating ? (
                        <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700">
                          Rating: {ev.rating}/5
                        </span>
                      ) : null}
                      {ev.recommendation ? (
                        <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                          {RECOMMENDATION_LABELS[ev.recommendation] || ev.recommendation}
                        </span>
                      ) : null}
                    </div>
                  ) : null}

                  {ev.comment ? (
                    <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{ev.comment}</p>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Edit Modal */}
      {editOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Edit Application Details</h2>
            <form onSubmit={handleSaveEdit} className="mt-4 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700">Candidate Name</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Candidate Email</label>
                <input
                  type="email"
                  required
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Source</label>
                <select
                  value={editSource}
                  onChange={(e) => setEditSource(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {APPLICATION_SOURCES.map((src) => (
                    <option key={src} value={src}>
                      {src}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Scheduled Interview (optional)
                </label>
                <input
                  type="datetime-local"
                  value={editScheduledAt}
                  onChange={(e) => setEditScheduledAt(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Notes</label>
                <textarea
                  rows={3}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Reject Modal */}
      {rejectOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Reject Candidate</h2>
            <p className="mt-1 text-sm text-slate-600">
              {application.candidate_name} will be marked Rejected from{' '}
              <span className="font-semibold">{application.stage}</span>. If reinstated later,
              they will return to {application.stage}.
            </p>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Optional rejection reason..."
              className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectOpen(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleReject}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Manage Interview Panel Modal */}
      {panelOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Assign Interview Panel</h2>
            <p className="mt-1 text-xs text-slate-500">
              Only users with the interviewer role can be assigned.
            </p>
            <div className="mt-4 space-y-2">
              {allInterviewers.map((iv) => {
                const checked = selectedPanelIds.includes(iv.id);
                return (
                  <label
                    key={iv.id}
                    className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 px-3 py-2.5 text-sm hover:bg-slate-50"
                  >
                    <div>
                      <div className="font-medium text-slate-900">{iv.name}</div>
                      <div className="text-xs text-slate-500">{iv.email}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedPanelIds((prev) =>
                          checked ? prev.filter((x) => x !== iv.id) : [...prev, iv.id]
                        )
                      }
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                    />
                  </label>
                );
              })}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPanelOpen(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleSavePanel}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Save Panel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
