import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Archive, ArchiveRestore, Edit2, Plus } from 'lucide-react';
import { apiFetch, ApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { JobOpening } from '../types';

export function OpeningsPage() {
  const { user } = useAuth();
  const isRecruiter = user?.role === 'recruiter';

  const [openings, setOpenings] = useState<JobOpening[]>([]);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'closed'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<JobOpening | null>(null);
  const [title, setTitle] = useState('');
  const [department, setDepartment] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<'open' | 'closed'>('open');
  const [saving, setSaving] = useState(false);

  const loadOpenings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (includeArchived) params.set('includeArchived', 'true');
      if (statusFilter !== 'all') params.set('status', statusFilter);
      const res = await apiFetch<{ openings: JobOpening[] }>(`/api/openings?${params.toString()}`);
      setOpenings(res.openings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load job openings');
    } finally {
      setLoading(false);
    }
  }, [includeArchived, statusFilter]);

  useEffect(() => {
    loadOpenings();
  }, [loadOpenings]);

  function openCreateModal() {
    setEditing(null);
    setTitle('');
    setDepartment('');
    setDescription('');
    setStatus('open');
    setModalOpen(true);
  }

  function openEditModal(opening: JobOpening) {
    setEditing(opening);
    setTitle(opening.title);
    setDepartment(opening.department);
    setDescription(opening.description);
    setStatus(opening.status);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (editing) {
        await apiFetch(`/api/openings/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ title, department, description, status }),
        });
      } else {
        await apiFetch('/api/openings', {
          method: 'POST',
          body: JSON.stringify({ title, department, description, status }),
        });
      }
      setModalOpen(false);
      await loadOpenings();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save opening');
    } finally {
      setSaving(false);
    }
  }

  async function handleArchiveToggle(opening: JobOpening) {
    try {
      const endpoint = opening.archived_at ? 'restore' : 'archive';
      await apiFetch(`/api/openings/${opening.id}/${endpoint}`, { method: 'POST' });
      await loadOpenings();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update archive state');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Job Openings</h1>
          <p className="mt-1 text-sm text-slate-600">
            {isRecruiter
              ? 'Manage open positions, statuses, and archived roles without losing candidate history.'
              : 'Openings with candidates assigned to your interview panels.'}
          </p>
        </div>

        {isRecruiter ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            New Job Opening
          </button>
        ) : null}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
        <div className="flex items-center gap-2">
          {(['all', 'open', 'closed'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition-colors ${
                statusFilter === s
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {s}
            </button>
          ))}
        </div>

        {isRecruiter ? (
          <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            Show archived openings
          </label>
        ) : null}
      </div>

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      ) : null}

      {loading ? (
        <div className="py-12 text-center text-sm text-slate-500">Loading job openings...</div>
      ) : openings.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          No job openings match the current filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {openings.map((opening) => (
            <div
              key={opening.id}
              className={`flex flex-col justify-between rounded-xl border bg-white p-5 shadow-xs ${
                opening.archived_at ? 'border-slate-200 opacity-80' : 'border-slate-200'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <Link
                      to={`/openings/${opening.id}`}
                      className="text-lg font-semibold text-slate-900 hover:text-indigo-600"
                    >
                      {opening.title}
                    </Link>
                    <div className="mt-0.5 text-xs font-medium text-slate-500">
                      {opening.department}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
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
                </div>

                {opening.description ? (
                  <p className="mt-3 line-clamp-2 text-sm text-slate-600">{opening.description}</p>
                ) : null}

                <div className="mt-4 flex flex-wrap gap-2 text-xs">
                  <span className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-700">
                    Active: {opening.active_applications ?? 0}
                  </span>
                  <span className="rounded-md bg-slate-50 px-2 py-1 text-slate-600">
                    Applied: {opening.applied_count ?? 0}
                  </span>
                  <span className="rounded-md bg-sky-50 px-2 py-1 text-sky-700">
                    Screening: {opening.screening_count ?? 0}
                  </span>
                  <span className="rounded-md bg-indigo-50 px-2 py-1 text-indigo-700">
                    Interview: {opening.interview_count ?? 0}
                  </span>
                  <span className="rounded-md bg-amber-50 px-2 py-1 text-amber-800">
                    Offer: {opening.offer_count ?? 0}
                  </span>
                  <span className="rounded-md bg-emerald-50 px-2 py-1 text-emerald-700">
                    Hired: {opening.hired_count ?? 0}
                  </span>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3">
                <Link
                  to={`/openings/${opening.id}`}
                  className="text-sm font-medium text-indigo-600 hover:text-indigo-800"
                >
                  Open pipeline ({opening.total_applications ?? 0} total) →
                </Link>

                {isRecruiter ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditModal(opening)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleArchiveToggle(opening)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {opening.archived_at ? (
                        <>
                          <ArchiveRestore className="h-3.5 w-3.5" />
                          Restore
                        </>
                      ) : (
                        <>
                          <Archive className="h-3.5 w-3.5" />
                          Archive
                        </>
                      )}
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">
              {editing ? 'Edit Job Opening' : 'Create Job Opening'}
            </h2>
            <form onSubmit={handleSave} className="mt-4 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700">Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Senior Backend Engineer"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-sm font-medium text-slate-700">Department</label>
                  <input
                    type="text"
                    required
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="e.g. Engineering"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'open' | 'closed')}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="open">Open</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Description</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Opening'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
