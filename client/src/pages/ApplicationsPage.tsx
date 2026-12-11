import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Plus,
  Search,
  XCircle,
} from 'lucide-react';
import { apiFetch, ApiError, downloadCsvSnapshot } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { StageBadge } from '../components/StageBadge';
import {
  ALL_STAGES,
  APPLICATION_SOURCES,
  type Application,
  type BulkActionResponse,
  type JobOpening,
} from '../types';

export function ApplicationsPage() {
  const { user, refreshAlertCount } = useAuth();
  const isRecruiter = user?.role === 'recruiter';
  const [searchParams, setSearchParams] = useSearchParams();

  const [q, setQ] = useState(searchParams.get('q') || '');
  const [debouncedQ, setDebouncedQ] = useState(q);
  const [jobOpeningId, setJobOpeningId] = useState(searchParams.get('jobOpeningId') || '');
  const [stage, setStage] = useState(searchParams.get('stage') || '');
  const [source, setSource] = useState(searchParams.get('source') || '');
  const [includeArchived, setIncludeArchived] = useState(
    searchParams.get('includeArchived') === 'true'
  );
  const [sortBy, setSortBy] = useState<'updated_at' | 'applied_at' | 'stage'>(
    (searchParams.get('sortBy') as 'updated_at' | 'applied_at' | 'stage') || 'updated_at'
  );
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(
    (searchParams.get('sortDir') as 'asc' | 'desc') || 'desc'
  );
  const [page, setPage] = useState(Math.max(1, Number(searchParams.get('page')) || 1));
  const pageSize = 10;

  const [items, setItems] = useState<Application[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [openings, setOpenings] = useState<JobOpening[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Selection & Bulk Actions (Goal 7)
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkReport, setBulkReport] = useState<BulkActionResponse | null>(null);
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [bulkRejectReason, setBulkRejectReason] = useState('');

  // Add Candidate Modal
  const [addOpen, setAddOpen] = useState(false);
  const [newOpeningId, setNewOpeningId] = useState('');
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newSource, setNewSource] = useState<string>(APPLICATION_SOURCES[0]);
  const [newNotes, setNewNotes] = useState('');
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQ(q);
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    apiFetch<{ openings: JobOpening[] }>('/api/openings?includeArchived=true')
      .then((res) => {
        setOpenings(res.openings);
        const firstOpen = res.openings.find((o) => o.status === 'open' && !o.archived_at);
        if (firstOpen) setNewOpeningId(String(firstOpen.id));
      })
      .catch(() => {
        // non-blocking
      });
  }, []);

  const loadApplications = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (debouncedQ) params.set('q', debouncedQ);
      if (jobOpeningId) params.set('jobOpeningId', jobOpeningId);
      if (stage) params.set('stage', stage);
      if (source) params.set('source', source);
      if (includeArchived) params.set('includeArchived', 'true');
      params.set('sortBy', sortBy);
      params.set('sortDir', sortDir);
      params.set('page', String(page));
      params.set('pageSize', String(pageSize));

      const res = await apiFetch<{
        items: Application[];
        total: number;
        page: number;
        totalPages: number;
      }>(`/api/applications?${params.toString()}`);

      setItems(res.items);
      setTotal(res.total);
      setTotalPages(res.totalPages);
      setSelectedIds([]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load candidates');
    } finally {
      setLoading(false);
    }
  }, [debouncedQ, jobOpeningId, stage, source, includeArchived, sortBy, sortDir, page]);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  useEffect(() => {
    const next = new URLSearchParams();
    if (debouncedQ) next.set('q', debouncedQ);
    if (jobOpeningId) next.set('jobOpeningId', jobOpeningId);
    if (stage) next.set('stage', stage);
    if (source) next.set('source', source);
    if (includeArchived) next.set('includeArchived', 'true');
    if (sortBy !== 'updated_at') next.set('sortBy', sortBy);
    if (sortDir !== 'desc') next.set('sortDir', sortDir);
    if (page > 1) next.set('page', String(page));
    setSearchParams(next, { replace: true });
  }, [debouncedQ, jobOpeningId, stage, source, includeArchived, sortBy, sortDir, page, setSearchParams]);

  const allOnPageSelected = items.length > 0 && items.every((i) => selectedIds.includes(i.id));

  function toggleSelectAll() {
    if (allOnPageSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(items.map((i) => i.id));
    }
  }

  function toggleOne(id: number) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function runBulkAction(action: 'advance' | 'reject', reason?: string) {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    setError(null);
    try {
      const report = await apiFetch<BulkActionResponse>('/api/applications/bulk-action', {
        method: 'POST',
        body: JSON.stringify({ applicationIds: selectedIds, action, reason }),
      });
      setBulkReport(report);
      setRejectModalOpen(false);
      setBulkRejectReason('');
      await Promise.all([loadApplications(), refreshAlertCount()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Bulk action failed');
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleExportCsv() {
    try {
      await downloadCsvSnapshot();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to export CSV');
    }
  }

  async function handleCreateCandidate(e: React.FormEvent) {
    e.preventDefault();
    setAdding(true);
    setError(null);
    try {
      await apiFetch('/api/applications', {
        method: 'POST',
        body: JSON.stringify({
          jobOpeningId: Number(newOpeningId),
          candidateName: newName,
          candidateEmail: newEmail,
          source: newSource,
          notes: newNotes,
        }),
      });
      setAddOpen(false);
      setNewName('');
      setNewEmail('');
      setNewNotes('');
      await loadApplications();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create candidate');
    } finally {
      setAdding(false);
    }
  }

  const openNonArchivedOpenings = openings.filter((o) => o.status === 'open' && !o.archived_at);
  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(total, page * pageSize);

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {isRecruiter ? 'Candidates' : 'My Assigned Candidates'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {isRecruiter
              ? 'Server-side search, filtering, sorting, bulk pipeline moves, and CSV export.'
              : 'Every application you are currently assigned to as an interviewer.'}
          </p>
        </div>

        {isRecruiter ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-4 w-4" />
              Export Open Pipeline CSV
            </button>
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              Add Application
            </button>
          </div>
        ) : null}
      </div>

      {/* Filters & Search Bar */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs md:grid-cols-12">
        <div className="relative md:col-span-4">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search candidate name or email..."
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <select
          value={jobOpeningId}
          onChange={(e) => {
            setJobOpeningId(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none md:col-span-3"
        >
          <option value="">All Job Openings</option>
          {openings.map((op) => (
            <option key={op.id} value={op.id}>
              {op.title} {op.archived_at ? '(Archived)' : ''}
            </option>
          ))}
        </select>

        <select
          value={stage}
          onChange={(e) => {
            setStage(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none md:col-span-2"
        >
          <option value="">All Stages</option>
          {ALL_STAGES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          value={source}
          onChange={(e) => {
            setSource(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none md:col-span-3"
        >
          <option value="">All Sources</option>
          {APPLICATION_SOURCES.map((src) => (
            <option key={src} value={src}>
              {src}
            </option>
          ))}
        </select>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 md:col-span-12">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-1.5 text-slate-600">
              <span>Sort by:</span>
              <select
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value as 'updated_at' | 'applied_at' | 'stage');
                  setPage(1);
                }}
                className="rounded-md border border-slate-300 px-2 py-1 text-sm text-slate-800"
              >
                <option value="updated_at">Last Update</option>
                <option value="applied_at">Applied Date</option>
                <option value="stage">Stage</option>
              </select>
            </label>

            <select
              value={sortDir}
              onChange={(e) => {
                setSortDir(e.target.value as 'asc' | 'desc');
                setPage(1);
              }}
              className="rounded-md border border-slate-300 px-2 py-1 text-sm text-slate-800"
            >
              <option value="desc">Descending</option>
              <option value="asc">Ascending</option>
            </select>

            {isRecruiter ? (
              <label className="flex cursor-pointer items-center gap-2 text-slate-600">
                <input
                  type="checkbox"
                  checked={includeArchived}
                  onChange={(e) => {
                    setIncludeArchived(e.target.checked);
                    setPage(1);
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                Include archived openings
              </label>
            ) : null}
          </div>

          <div className="text-sm font-medium text-slate-600">
            {total} {total === 1 ? 'match' : 'matches'}
          </div>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {isRecruiter && selectedIds.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3">
          <span className="text-sm font-semibold text-indigo-900">
            {selectedIds.length} candidate{selectedIds.length === 1 ? '' : 's'} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => runBulkAction('advance')}
              className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {bulkBusy ? 'Processing...' : 'Bulk Advance'}
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => setRejectModalOpen(true)}
              className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
            >
              Bulk Reject
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-sm font-medium text-indigo-700 hover:bg-indigo-50"
            >
              Clear
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      ) : null}

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                {isRecruiter ? (
                  <th className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      checked={allOnPageSelected}
                      onChange={toggleSelectAll}
                      aria-label="Select all on page"
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                    />
                  </th>
                ) : null}
                <th className="px-4 py-3">Candidate</th>
                <th className="px-4 py-3">Job Opening</th>
                <th className="px-4 py-3">Stage</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Interview Panel</th>
                <th className="px-4 py-3">Applied</th>
                <th className="px-4 py-3">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={isRecruiter ? 8 : 7} className="px-5 py-10 text-center text-slate-500">
                    Loading candidates...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={isRecruiter ? 8 : 7} className="px-5 py-10 text-center text-slate-500">
                    No matching applications found.
                  </td>
                </tr>
              ) : (
                items.map((app) => (
                  <tr key={app.id} className="hover:bg-slate-50">
                    {isRecruiter ? (
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(app.id)}
                          onChange={() => toggleOne(app.id)}
                          aria-label={`Select ${app.candidate_name}`}
                          className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                        />
                      </td>
                    ) : null}
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Link
                          to={`/applications/${app.id}`}
                          className="font-semibold text-indigo-600 hover:text-indigo-800"
                        >
                          {app.candidate_name}
                        </Link>
                        {app.has_active_alert ? (
                          <span
                            title={`Stalled ${app.days_in_stage} days in ${app.stage}`}
                            className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200"
                          >
                            <AlertTriangle className="h-3 w-3" />
                            {Math.floor(app.days_in_stage ?? 0)}d
                          </span>
                        ) : null}
                      </div>
                      <div className="text-xs text-slate-500">{app.candidate_email}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        to={`/openings/${app.job_opening_id}`}
                        className="font-medium text-slate-800 hover:text-indigo-600"
                      >
                        {app.job_opening_title}
                      </Link>
                      <div className="text-xs text-slate-500">{app.job_opening_department}</div>
                    </td>
                    <td className="px-4 py-3">
                      <StageBadge stage={app.stage} rejectedFrom={app.rejected_from_stage} />
                    </td>
                    <td className="px-4 py-3 text-slate-600">{app.source}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {app.interviewers && app.interviewers.length > 0
                        ? app.interviewers.map((i) => i.name).join(', ')
                        : '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {new Date(app.applied_at).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {new Date(app.updated_at).toLocaleDateString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
          <div>
            Showing <span className="font-semibold text-slate-900">{rangeStart}</span>–
            <span className="font-semibold text-slate-900">{rangeEnd}</span> of{' '}
            <span className="font-semibold text-slate-900">{total}</span> matches
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
              Prev
            </button>
            <span className="text-xs font-medium text-slate-700">
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Bulk Reject Reason Modal */}
      {rejectModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">
              Bulk Reject {selectedIds.length} Selected Applications
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Eligible candidates will be marked Rejected while remembering their current stage.
              Ineligible candidates (already Rejected or Hired) will be reported.
            </p>
            <div className="mt-4">
              <label className="block text-sm font-medium text-slate-700">
                Reason (optional)
              </label>
              <textarea
                rows={3}
                value={bulkRejectReason}
                onChange={(e) => setBulkRejectReason(e.target.value)}
                placeholder="e.g. Role filled or budget paused"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModalOpen(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => runBulkAction('reject', bulkRejectReason)}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {bulkBusy ? 'Processing...' : 'Confirm Bulk Reject'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Bulk Action Result Report Modal */}
      {bulkReport ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Bulk Action Report</h2>
                <p className="mt-1 text-sm text-slate-600">
                  {bulkReport.summary.succeeded} succeeded, {bulkReport.summary.refused} refused out
                  of {bulkReport.summary.total} selected.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkReport(null)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>

            <div className="mt-4 max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
              {bulkReport.results.map((r) => (
                <div key={r.applicationId} className="flex items-start justify-between gap-3 p-3 text-sm">
                  <div className="flex items-start gap-2.5">
                    {r.status === 'succeeded' ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                    )}
                    <div>
                      <div className="font-medium text-slate-900">
                        {r.candidateName || `Application #${r.applicationId}`}
                      </div>
                      <div className="text-xs text-slate-600">{r.reason}</div>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      r.status === 'succeeded'
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-rose-50 text-rose-700'
                    }`}
                  >
                    {r.status === 'succeeded' ? 'Succeeded' : 'Refused'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* Add Application Modal */}
      {addOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Add Candidate Application</h2>
            <form onSubmit={handleCreateCandidate} className="mt-4 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700">Job Opening</label>
                <select
                  required
                  value={newOpeningId}
                  onChange={(e) => setNewOpeningId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {openNonArchivedOpenings.map((op) => (
                    <option key={op.id} value={op.id}>
                      {op.title} ({op.department})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Candidate Name</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Candidate Email</label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Source</label>
                <select
                  value={newSource}
                  onChange={(e) => setNewSource(e.target.value)}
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
                <label className="block text-sm font-medium text-slate-700">Notes</label>
                <textarea
                  rows={3}
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={adding || openNonArchivedOpenings.length === 0}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {adding ? 'Creating...' : 'Create Application'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
