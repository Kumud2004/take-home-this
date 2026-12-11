import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, CalendarCheck, CheckCircle2, Users } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { ApplicationStage, DashboardData } from '../types';

const STAGE_BAR_COLORS: Record<ApplicationStage, string> = {
  Applied: 'bg-slate-400',
  Screening: 'bg-sky-500',
  Interview: 'bg-indigo-500',
  Offer: 'bg-amber-500',
  Hired: 'bg-emerald-500',
  Rejected: 'bg-rose-400',
};

export function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch<DashboardData>('/api/dashboard')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load dashboard');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return <div className="py-12 text-center text-sm text-slate-500">Loading pipeline metrics...</div>;
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
        {error || 'Dashboard data unavailable'}
      </div>
    );
  }

  const maxStageCount = Math.max(1, ...data.byStage.map((s) => s.count));
  const maxWeeklyCount = Math.max(1, ...data.weeklyApplications.map((w) => w.count));

  const kpis = [
    {
      label: user?.role === 'interviewer' ? 'Assigned Openings' : 'Open Positions',
      value: data.headlines.open_positions,
      icon: Briefcase,
      color: 'text-indigo-600 bg-indigo-50',
      sub: user?.role === 'interviewer' ? 'Openings with your candidates' : 'Active non-archived roles',
    },
    {
      label: user?.role === 'interviewer' ? 'My Active Candidates' : 'Active Applications',
      value: data.headlines.active_applications,
      icon: Users,
      color: 'text-sky-600 bg-sky-50',
      sub: 'Applied through Offer stages',
    },
    {
      label: 'Interviews This Week',
      value: data.headlines.interviews_this_week,
      icon: CalendarCheck,
      color: 'text-amber-600 bg-amber-50',
      sub: `${data.headlines.in_interview_stage} currently in Interview stage`,
    },
    {
      label: 'Hires This Month',
      value: data.headlines.hires_this_month,
      icon: CheckCircle2,
      color: 'text-emerald-600 bg-emerald-50',
      sub: 'Candidates moved to Hired',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {user?.role === 'interviewer' ? 'My Interview Dashboard' : 'Pipeline Dashboard'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {user?.role === 'interviewer'
              ? 'Overview of candidates assigned to your interview panels.'
              : 'Live snapshot across all active job openings and pipeline stages.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/applications"
            className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            View Candidates
          </Link>
          <Link
            to="/openings"
            className="rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            Job Openings
          </Link>
        </div>
      </div>

      {/* Headline KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-slate-600">{kpi.label}</span>
                <span className={`rounded-lg p-2 ${kpi.color}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-3 text-3xl font-bold text-slate-900">{kpi.value}</div>
              <div className="mt-1 text-xs text-slate-500">{kpi.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Stage Breakdown */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="text-base font-semibold text-slate-900">Applications by Stage</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Click any stage to filter the candidate list
          </p>
          <div className="mt-4 space-y-3">
            {data.byStage.map((item) => {
              const pct = Math.round((item.count / maxStageCount) * 100);
              return (
                <Link
                  key={item.stage}
                  to={`/applications?stage=${encodeURIComponent(item.stage)}`}
                  className="block rounded-lg p-1.5 transition-colors hover:bg-slate-50"
                >
                  <div className="mb-1 flex items-center justify-between text-sm">
                    <span className="font-medium text-slate-700">{item.stage}</span>
                    <span className="font-semibold text-slate-900">{item.count}</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full ${STAGE_BAR_COLORS[item.stage]}`}
                      style={{ width: `${item.count === 0 ? 0 : Math.max(4, pct)}%` }}
                    />
                  </div>
                </Link>
              );
            })}
          </div>
        </section>

        {/* Weekly Applications Last Quarter */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Applications Received per Week
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">Last 13 weeks (quarter)</p>
            </div>
            <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700">
              Total: {data.weeklyApplications.reduce((sum, w) => sum + w.count, 0)}
            </span>
          </div>

          <div className="mt-6 flex h-52 items-end gap-1.5 border-b border-slate-200 pb-2">
            {data.weeklyApplications.map((w) => {
              const heightPct = Math.round((w.count / maxWeeklyCount) * 100);
              const shortLabel = w.week_start.slice(5); // MM-DD
              return (
                <div
                  key={w.week_start}
                  className="group relative flex h-full flex-1 flex-col items-center justify-end"
                  title={`Week of ${w.week_start}: ${w.count} applications`}
                >
                  <span className="mb-1 text-[11px] font-medium text-slate-600">
                    {w.count > 0 ? w.count : ''}
                  </span>
                  <div
                    className="w-full max-w-8 rounded-t-md bg-indigo-500 transition-colors group-hover:bg-indigo-600"
                    style={{
                      height: w.count === 0 ? '3px' : `${Math.max(10, heightPct * 0.78)}%`,
                      opacity: w.count === 0 ? 0.25 : 1,
                    }}
                  />
                  <span className="mt-2 -rotate-45 text-[10px] text-slate-500 sm:rotate-0">
                    {shortLabel}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Breakdown by Job Opening */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">Breakdown by Job Opening</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Opening</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3 text-right">Active</th>
                <th className="px-3 py-3 text-right">Applied</th>
                <th className="px-3 py-3 text-right">Screening</th>
                <th className="px-3 py-3 text-right">Interview</th>
                <th className="px-3 py-3 text-right">Offer</th>
                <th className="px-3 py-3 text-right">Hired</th>
                <th className="px-5 py-3 text-right">Rejected</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {data.byOpening.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-6 text-center text-slate-500">
                    No job openings available.
                  </td>
                </tr>
              ) : (
                data.byOpening.map((op) => (
                  <tr key={op.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3">
                      <Link
                        to={`/openings/${op.id}`}
                        className="font-medium text-indigo-600 hover:text-indigo-800"
                      >
                        {op.title}
                      </Link>
                      <div className="text-xs text-slate-500">{op.department}</div>
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                          op.status === 'open'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {op.status}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right font-semibold text-slate-900">
                      {op.active_count}
                    </td>
                    <td className="px-3 py-3 text-right text-slate-600">{op.applied}</td>
                    <td className="px-3 py-3 text-right text-slate-600">{op.screening}</td>
                    <td className="px-3 py-3 text-right text-slate-600">{op.interview}</td>
                    <td className="px-3 py-3 text-right text-slate-600">{op.offer}</td>
                    <td className="px-3 py-3 text-right text-emerald-700 font-medium">{op.hired}</td>
                    <td className="px-5 py-3 text-right text-rose-600">{op.rejected}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
