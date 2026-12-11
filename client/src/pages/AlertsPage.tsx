import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import { apiFetch, ApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { StageBadge } from '../components/StageBadge';
import type { StalledAlert } from '../types';

export function AlertsPage() {
  const { user, refreshAlertCount } = useAuth();
  const [alerts, setAlerts] = useState<StalledAlert[]>([]);
  const [thresholdDays, setThresholdDays] = useState(10);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dismissingId, setDismissingId] = useState<number | null>(null);

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        thresholdDays: number;
        alerts: StalledAlert[];
      }>('/api/alerts');
      setThresholdDays(res.thresholdDays);
      setAlerts(res.alerts);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load stalled alerts');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'recruiter') {
      loadAlerts();
    } else {
      setLoading(false);
    }
  }, [user, loadAlerts]);

  async function handleDismiss(applicationId: number) {
    setDismissingId(applicationId);
    setError(null);
    try {
      await apiFetch(`/api/alerts/${applicationId}/dismiss`, { method: 'POST' });
      await Promise.all([loadAlerts(), refreshAlertCount()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to dismiss alert');
    } finally {
      setDismissingId(null);
    }
  }

  if (user?.role !== 'recruiter') {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700">
        Stalled-application alerts are available to recruiters only.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Stalled-Application Alerts
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Active applications that have remained in the same stage for more than {thresholdDays}{' '}
          days. Dismissing an alert hides it for the current stage only — if the candidate advances
          and stalls again, the alert returns.
        </p>
      </div>

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      ) : null}

      {loading ? (
        <div className="py-12 text-center text-sm text-slate-500">Checking stalled candidates...</div>
      ) : alerts.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50/60 p-10 text-center">
          <CheckCircle2 className="h-8 w-8 text-emerald-600" />
          <div className="mt-2 text-base font-semibold text-emerald-900">
            No stalled applications right now
          </div>
          <p className="mt-1 text-sm text-emerald-700">
            Every active candidate has moved stages within the last {thresholdDays} days or has been
            acknowledged.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {alerts.map((alert) => (
            <div
              key={alert.application_id}
              className="flex flex-col justify-between gap-4 rounded-xl border border-amber-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center"
            >
              <div className="flex items-start gap-3">
                <div className="rounded-lg bg-amber-100 p-2 text-amber-700">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Link
                      to={`/applications/${alert.application_id}`}
                      className="text-base font-semibold text-indigo-600 hover:text-indigo-800"
                    >
                      {alert.candidate_name}
                    </Link>
                    <StageBadge stage={alert.stage} />
                  </div>
                  <div className="mt-1 text-sm text-slate-600">
                    <Link
                      to={`/openings/${alert.job_opening_id}`}
                      className="font-medium text-slate-800 hover:text-indigo-600"
                    >
                      {alert.job_opening_title}
                    </Link>{' '}
                    • {alert.job_opening_department}
                  </div>
                  <div className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-amber-800">
                    <Clock className="h-3.5 w-3.5" />
                    Stalled {Math.floor(alert.days_in_stage)} days (since{' '}
                    {new Date(alert.stage_entered_at).toLocaleDateString()})
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Link
                  to={`/applications/${alert.application_id}`}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Review Candidate
                </Link>
                <button
                  type="button"
                  disabled={dismissingId === alert.application_id}
                  onClick={() => handleDismiss(alert.application_id)}
                  className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                >
                  {dismissingId === alert.application_id ? 'Dismissing...' : 'Dismiss Alert'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
