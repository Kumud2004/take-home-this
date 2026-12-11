import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Plus } from 'lucide-react';
import { apiFetch, ApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { StageBadge } from '../components/StageBadge';
import {
  ALL_STAGES,
  APPLICATION_SOURCES,
  type Application,
  type JobOpening,
} from '../types';

export function OpeningDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const isRecruiter = user?.role === 'recruiter';

  const [opening, setOpening] = useState<JobOpening | null>(null);
  const [applications, setApplications] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [candidateName, setCandidateName] = useState('');
  const [candidateEmail, setCandidateEmail] = useState('');
  const [source, setSource] = useState<string>(APPLICATION_SOURCES[0]);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadOpening = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ opening: JobOpening; applications: Application[] }>(
        `/api/openings/${id}`
      );
      setOpening(res.opening);
      setApplications(res.applications);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load job opening');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadOpening();
  }, [loadOpening]);

  async function handleAddCandidate(e: React.FormEvent) {
    e.preventDefault();
    if (!opening) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch('/api/applications', {
        method: 'POST',
        body: JSON.stringify({
          jobOpeningId: opening.id,
          candidateName,
          candidateEmail,
          source,
          notes,
        }),
      });
      setShowAddModal(false);
      setCandidateName('');
      setCandidateEmail('');
      setNotes('');
      await loadOpening();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create application');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <div className="py-12 text-center text-sm text-slate-500">Loading job opening...</div>;
  }

  if (error && !opening) {
    return (
      <div className="space-y-4">
        <Link to="/openings" className="inline-flex items-center gap-1.5 text-sm text-indigo-600">
          <ArrowLeft className="h-4 w-4" /> Back to openings
        </Link>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      </div>
    );
  }

  if (!opening) return null;

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/openings"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to job openings
        </Link>
      </div>

      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:flex-row sm:items-start">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900">{opening.title}</h1>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                opening.status === 'open'
                  ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                  : 'bg-slate-100 text-slate-600 ring-1 ring-slate-200'
              }`}
            >
              {opening.status}
            </span>
            {opening.archived_at ? (
              <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-amber-200">
                Archived
              </span>
            ) : null}
          </div>
          <div className="mt-1 text-sm font-medium text-slate-500">{opening.department}</div>
          {opening.description ? (
            <p className="mt-3 max-w-3xl text-sm text-slate-600">{opening.description}</p>
          ) : null}
        </div>

        {isRecruiter && opening.status === 'open' && !opening.archived_at ? (
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            Add Candidate
          </button>
        ) : null}
      </div>

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      ) : null}

      {/* Stage summary pills */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {ALL_STAGES.map((stage) => {
          const count = applications.filter((a) => a.stage === stage).length;
          return (
            <div key={stage} className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="text-xs font-medium text-slate-500">{stage}</div>
              <div className="mt-1 text-xl font-bold text-slate-900">{count}</div>
            </div>
          );
        })}
      </div>

      {/* Applications Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            Applications ({applications.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Candidate</th>
                <th className="px-4 py-3">Stage</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Panel</th>
                <th className="px-4 py-3">Applied</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {applications.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                    No applications in this job opening yet.
                  </td>
                </tr>
              ) : (
                applications.map((app) => (
                  <tr key={app.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3">
                      <Link
                        to={`/applications/${app.id}`}
                        className="font-medium text-indigo-600 hover:text-indigo-800"
                      >
                        {app.candidate_name}
                      </Link>
                      <div className="text-xs text-slate-500">{app.candidate_email}</div>
                    </td>
                    <td className="px-4 py-3">
                      <StageBadge stage={app.stage} rejectedFrom={app.rejected_from_stage} />
                    </td>
                    <td className="px-4 py-3 text-slate-600">{app.source}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {app.interviewers && app.interviewers.length > 0
                        ? app.interviewers.map((i) => i.name).join(', ')
                        : 'Unassigned'}
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {new Date(app.applied_at).toLocaleDateString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showAddModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Add Candidate</h2>
            <form onSubmit={handleAddCandidate} className="mt-4 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700">Candidate Name</label>
                <input
                  type="text"
                  required
                  value={candidateName}
                  onChange={(e) => setCandidateName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Candidate Email</label>
                <input
                  type="email"
                  required
                  value={candidateEmail}
                  onChange={(e) => setCandidateEmail(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Source</label>
                <select
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                >
                  {APPLICATION_SOURCES.map((src) => (
                    <option key={src} value={src}>
                      {src}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Notes</label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {submitting ? 'Adding...' : 'Add Application'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
