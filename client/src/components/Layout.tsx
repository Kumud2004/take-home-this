import { NavLink, Outlet } from 'react-router-dom';
import {
  AlertTriangle,
  Briefcase,
  LayoutDashboard,
  LogOut,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function Layout() {
  const { user, logout, alertCount } = useAuth();
  const isRecruiter = user?.role === 'recruiter';

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
      isActive
        ? 'bg-indigo-50 text-indigo-700'
        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
    }`;

  return (
    <div className="min-h-screen bg-slate-50 md:flex">
      <aside className="w-full border-b border-slate-200 bg-white md:w-64 md:shrink-0 md:border-b-0 md:border-r">
        <div className="flex h-full flex-col justify-between p-4">
          <div>
            <div className="mb-6 flex items-center gap-2.5 px-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white shadow-sm">
                TF
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-900">TalentFlow</div>
                <div className="text-xs text-slate-500">Hiring Pipeline</div>
              </div>
            </div>

            <nav className="space-y-1">
              <NavLink to="/" end className={navLinkClass}>
                <span className="flex items-center gap-2.5">
                  <LayoutDashboard className="h-4 w-4" />
                  Dashboard
                </span>
              </NavLink>

              <NavLink to="/openings" className={navLinkClass}>
                <span className="flex items-center gap-2.5">
                  <Briefcase className="h-4 w-4" />
                  Job Openings
                </span>
              </NavLink>

              <NavLink to="/applications" className={navLinkClass}>
                <span className="flex items-center gap-2.5">
                  <Users className="h-4 w-4" />
                  {isRecruiter ? 'Candidates' : 'My Assigned Candidates'}
                </span>
              </NavLink>

              {isRecruiter ? (
                <NavLink to="/alerts" className={navLinkClass}>
                  <span className="flex items-center gap-2.5">
                    <AlertTriangle className="h-4 w-4" />
                    Stalled Alerts
                  </span>
                  {alertCount > 0 ? (
                    <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-rose-600 px-1.5 py-0.5 text-xs font-semibold text-white">
                      {alertCount}
                    </span>
                  ) : (
                    <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-500">
                      0
                    </span>
                  )}
                </NavLink>
              ) : null}
            </nav>
          </div>

          <div className="mt-6 border-t border-slate-200 pt-4">
            <div className="mb-3 rounded-lg bg-slate-50 p-3">
              <div className="truncate text-sm font-medium text-slate-900">{user?.name}</div>
              <div className="truncate text-xs text-slate-500">{user?.email}</div>
              <span
                className={`mt-1.5 inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
                  isRecruiter
                    ? 'bg-indigo-100 text-indigo-700'
                    : 'bg-teal-100 text-teal-700'
                }`}
              >
                {user?.role}
              </span>
            </div>
            <button
              type="button"
              onClick={logout}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </div>
        </div>
      </aside>

      <main className="flex-1 overflow-x-hidden p-4 sm:p-6 lg:p-8">
        <div className="mx-auto max-w-7xl">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
