import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDatabaseClient, runMigrations, type DatabaseClient } from '../src/db/client.js';
import { seedDatabase } from '../src/db/seed.js';
import { createApp } from '../src/app.js';

interface ApiContext {
  db: DatabaseClient;
  server: http.Server;
  baseUrl: string;
}

async function setupApi(): Promise<ApiContext> {
  const db = await createDatabaseClient({ pgliteDir: 'memory://' });
  await runMigrations(db);
  await seedDatabase(db, { force: true });
  const app = createApp(db);

  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind test server');
  }
  return {
    db,
    server,
    baseUrl: `http://127.0.0.1:${addr.port}`,
  };
}

async function teardownApi(ctx: ApiContext) {
  await new Promise<void>((resolve) => ctx.server.close(() => resolve()));
  await ctx.db.close();
}

async function login(baseUrl: string, email: string, password = 'Pipeline123!') {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200);
  const body = (await res.json()) as { token: string; user: { id: number; role: string } };
  return body;
}

async function apiJson(
  baseUrl: string,
  path: string,
  token: string,
  init: RequestInit = {}
) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  return { status: res.status, data };
}

test('Goals 1-10: End-to-end hiring pipeline API rules and RBAC', async (t) => {
  const ctx = await setupApi();
  t.after(() => teardownApi(ctx));

  const recruiterAuth = await login(ctx.baseUrl, 'sarah.chen@talentflow.io');
  const elenaAuth = await login(ctx.baseUrl, 'elena.vance@talentflow.io');
  const davidAuth = await login(ctx.baseUrl, 'david.kim@talentflow.io');

  await t.test('Goal 1: Server-side RBAC restricts interviewers from pipeline mutations and unassigned apps', async () => {
    // Unauthenticated rejected
    const unauth = await fetch(`${ctx.baseUrl}/api/applications`);
    assert.equal(unauth.status, 401);

    // Interviewer cannot create opening
    const createOpening = await apiJson(ctx.baseUrl, '/api/openings', elenaAuth.token, {
      method: 'POST',
      body: JSON.stringify({ title: 'Hack', department: 'Eng', description: 'x' }),
    });
    assert.equal(createOpening.status, 403);

    // Find an application NOT assigned to Elena (e.g. Siddharth Rao)
    const allRecruiterApps = await apiJson(
      ctx.baseUrl,
      '/api/applications?q=Siddharth',
      recruiterAuth.token
    );
    const siddharthId = allRecruiterApps.data.items[0].id as number;

    // Elena cannot view Siddharth's application
    const forbiddenView = await apiJson(
      ctx.baseUrl,
      `/api/applications/${siddharthId}`,
      elenaAuth.token
    );
    assert.equal(forbiddenView.status, 403);

    // Elena cannot leave feedback on unassigned application
    const forbiddenFb = await apiJson(
      ctx.baseUrl,
      `/api/applications/${siddharthId}/feedback`,
      elenaAuth.token,
      {
        method: 'POST',
        body: JSON.stringify({ comment: 'Should not succeed' }),
      }
    );
    assert.equal(forbiddenFb.status, 403);

    // Elena cannot advance even an application she IS assigned to
    const elenaApps = await apiJson(ctx.baseUrl, '/api/applications', elenaAuth.token);
    assert.ok(elenaApps.data.items.length > 0);
    const assignedId = elenaApps.data.items[0].id as number;
    const forbiddenAdvance = await apiJson(
      ctx.baseUrl,
      `/api/applications/${assignedId}/advance`,
      elenaAuth.token,
      { method: 'POST', body: '{}' }
    );
    assert.equal(forbiddenAdvance.status, 403);
  });

  await t.test('Goal 2: Job openings create, edit, archive hides from default view, restore preserves apps', async () => {
    const created = await apiJson(ctx.baseUrl, '/api/openings', recruiterAuth.token, {
      method: 'POST',
      body: JSON.stringify({
        title: 'Staff Security Engineer',
        department: 'Engineering',
        description: 'Lead AppSec and cloud security.',
        status: 'open',
      }),
    });
    assert.equal(created.status, 201);
    const openingId = created.data.opening.id as number;

    // Add application to it
    const appCreate = await apiJson(ctx.baseUrl, '/api/applications', recruiterAuth.token, {
      method: 'POST',
      body: JSON.stringify({
        jobOpeningId: openingId,
        candidateName: 'Maya Security',
        candidateEmail: 'maya.sec@example.com',
        source: 'Direct',
        notes: 'Strong threat modeling.',
      }),
    });
    assert.equal(appCreate.status, 201);

    // Archive opening
    const archived = await apiJson(
      ctx.baseUrl,
      `/api/openings/${openingId}/archive`,
      recruiterAuth.token,
      { method: 'POST' }
    );
    assert.equal(archived.status, 200);
    assert.ok(archived.data.opening.archived_at);

    // Hidden from default openings list
    const defaultList = await apiJson(ctx.baseUrl, '/api/openings', recruiterAuth.token);
    assert.equal(
      defaultList.data.openings.some((o: { id: number }) => o.id === openingId),
      false
    );

    // Visible with includeArchived=true
    const withArchived = await apiJson(
      ctx.baseUrl,
      '/api/openings?includeArchived=true',
      recruiterAuth.token
    );
    assert.equal(
      withArchived.data.openings.some((o: { id: number }) => o.id === openingId),
      true
    );

    // Restore opening and verify application was preserved
    const restored = await apiJson(
      ctx.baseUrl,
      `/api/openings/${openingId}/restore`,
      recruiterAuth.token,
      { method: 'POST' }
    );
    assert.equal(restored.status, 200);
    assert.equal(restored.data.opening.archived_at, null);

    const detail = await apiJson(ctx.baseUrl, `/api/openings/${openingId}`, recruiterAuth.token);
    assert.equal(detail.status, 200);
    assert.equal(detail.data.applications.length, 1);
    assert.equal(detail.data.applications[0].candidate_name, 'Maya Security');
  });

  await t.test('Goal 4: Pipeline enforces one-stage advance, blocks stage skips, and reinstates to exact prior stage', async () => {
    const openings = await apiJson(ctx.baseUrl, '/api/openings?status=open', recruiterAuth.token);
    const openingId = openings.data.openings[0].id as number;

    const appRes = await apiJson(ctx.baseUrl, '/api/applications', recruiterAuth.token, {
      method: 'POST',
      body: JSON.stringify({
        jobOpeningId: openingId,
        candidateName: 'Pipeline Tester',
        candidateEmail: 'pipeline.tester@example.com',
        source: 'LinkedIn',
        notes: 'Testing stage transitions',
      }),
    });
    const appId = appRes.data.application.id as number;

    // Advance Applied -> Screening
    const toScreening = await apiJson(
      ctx.baseUrl,
      `/api/applications/${appId}/stage`,
      recruiterAuth.token,
      { method: 'PATCH', body: JSON.stringify({ targetStage: 'Screening' }) }
    );
    assert.equal(toScreening.status, 200);
    assert.equal(toScreening.data.application.stage, 'Screening');

    // Attempt illegal skip Screening -> Offer
    const skipAttempt = await apiJson(
      ctx.baseUrl,
      `/api/applications/${appId}/stage`,
      recruiterAuth.token,
      { method: 'PATCH', body: JSON.stringify({ targetStage: 'Offer' }) }
    );
    assert.equal(skipAttempt.status, 422);
    assert.match(skipAttempt.data.error, /skip/i);

    // Advance Screening -> Interview
    const toInterview = await apiJson(
      ctx.baseUrl,
      `/api/applications/${appId}/advance`,
      recruiterAuth.token,
      { method: 'POST', body: '{}' }
    );
    assert.equal(toInterview.status, 200);
    assert.equal(toInterview.data.application.stage, 'Interview');

    // Reject from Interview
    const rejected = await apiJson(
      ctx.baseUrl,
      `/api/applications/${appId}/reject`,
      recruiterAuth.token,
      { method: 'POST', body: JSON.stringify({ reason: 'Role paused temporarily' }) }
    );
    assert.equal(rejected.status, 200);
    assert.equal(rejected.data.application.stage, 'Rejected');
    assert.equal(rejected.data.application.rejected_from_stage, 'Interview');

    // Cannot advance while Rejected
    const advanceRejected = await apiJson(
      ctx.baseUrl,
      `/api/applications/${appId}/advance`,
      recruiterAuth.token,
      { method: 'POST', body: '{}' }
    );
    assert.equal(advanceRejected.status, 422);

    // Reinstate -> must restore to Interview, NOT Applied!
    const reinstated = await apiJson(
      ctx.baseUrl,
      `/api/applications/${appId}/reinstate`,
      recruiterAuth.token,
      { method: 'POST', body: JSON.stringify({ reason: 'Headcount reopened' }) }
    );
    assert.equal(reinstated.status, 200);
    assert.equal(reinstated.data.application.stage, 'Interview');
    assert.equal(reinstated.data.application.rejected_from_stage, null);
  });

  await t.test('Goal 5: Interview panel assignment rejects recruiters and allows multiple interviewers', async () => {
    const apps = await apiJson(ctx.baseUrl, '/api/applications?q=Siddharth', recruiterAuth.token);
    const appId = apps.data.items[0].id as number;

    // Attempt assigning recruiter Sarah Chen
    const assignRecruiter = await apiJson(
      ctx.baseUrl,
      `/api/applications/${appId}/interviewers`,
      recruiterAuth.token,
      { method: 'PUT', body: JSON.stringify({ interviewerIds: [recruiterAuth.user.id] }) }
    );
    assert.equal(assignRecruiter.status, 422);
    assert.match(assignRecruiter.data.error, /interviewer role/i);

    // Assign Elena + David
    const assignValid = await apiJson(
      ctx.baseUrl,
      `/api/applications/${appId}/interviewers`,
      recruiterAuth.token,
      {
        method: 'PUT',
        body: JSON.stringify({ interviewerIds: [elenaAuth.user.id, davidAuth.user.id] }),
      }
    );
    assert.equal(assignValid.status, 200);
    assert.equal(assignValid.data.interviewers.length, 2);

    // Now Elena can view and leave feedback
    const fbRes = await apiJson(
      ctx.baseUrl,
      `/api/applications/${appId}/feedback`,
      elenaAuth.token,
      {
        method: 'POST',
        body: JSON.stringify({
          comment: 'Solid distributed systems fundamentals.',
          rating: 4,
          recommendation: 'yes',
        }),
      }
    );
    assert.equal(fbRes.status, 201);
  });

  await t.test('Goal 6: Server-side search, filtering, sorting, and pagination', async () => {
    const page1 = await apiJson(
      ctx.baseUrl,
      '/api/applications?stage=Interview&sortBy=applied_at&sortDir=asc&page=1&pageSize=2',
      recruiterAuth.token
    );
    assert.equal(page1.status, 200);
    assert.equal(page1.data.items.length, 2);
    assert.ok(page1.data.total >= 3);
    assert.ok(page1.data.totalPages >= 2);
    for (const item of page1.data.items) {
      assert.equal(item.stage, 'Interview');
    }
  });

  await t.test('Goal 7: Bulk action reports per-candidate success and refusal + CSV export works', async () => {
    const applied = await apiJson(ctx.baseUrl, '/api/applications?stage=Applied', recruiterAuth.token);
    const hired = await apiJson(ctx.baseUrl, '/api/applications?stage=Hired', recruiterAuth.token);
    const rejected = await apiJson(ctx.baseUrl, '/api/applications?stage=Rejected', recruiterAuth.token);

    const appliedId = applied.data.items[0].id as number;
    const hiredId = hired.data.items[0].id as number;
    const rejectedId = rejected.data.items[0].id as number;

    const bulk = await apiJson(
      ctx.baseUrl,
      '/api/applications/bulk-action',
      recruiterAuth.token,
      {
        method: 'POST',
        body: JSON.stringify({
          applicationIds: [appliedId, hiredId, rejectedId],
          action: 'advance',
        }),
      }
    );
    assert.equal(bulk.status, 200);
    assert.equal(bulk.data.summary.total, 3);
    assert.equal(bulk.data.summary.succeeded, 1);
    assert.equal(bulk.data.summary.refused, 2);

    const csvRes = await fetch(`${ctx.baseUrl}/api/applications/export.csv`, {
      headers: { Authorization: `Bearer ${recruiterAuth.token}` },
    });
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get('content-type') || '', /text\/csv/);
    const csvText = await csvRes.text();
    assert.match(csvText, /^Application ID,Candidate Name,Candidate Email/);
    assert.doesNotMatch(csvText, /,Hired,/);
    assert.doesNotMatch(csvText, /,Rejected,/);
  });

  await t.test('Goal 8: Dashboard returns headlines, breakdowns, and quarterly weekly chart', async () => {
    const dash = await apiJson(ctx.baseUrl, '/api/dashboard', recruiterAuth.token);
    assert.equal(dash.status, 200);
    assert.ok(dash.data.headlines.open_positions >= 3);
    assert.ok(dash.data.headlines.active_applications >= 5);
    assert.ok(dash.data.headlines.interviews_this_week >= 1);
    assert.ok(dash.data.headlines.hires_this_month >= 1);
    assert.equal(dash.data.byStage.length, 6);
    assert.equal(dash.data.weeklyApplications.length, 13);
  });

  await t.test('Goal 9: Timeline is immutable at both API and PostgreSQL trigger levels', async () => {
    const apps = await apiJson(ctx.baseUrl, '/api/applications?q=Aisha', recruiterAuth.token);
    const appId = apps.data.items[0].id as number;

    const detail = await apiJson(ctx.baseUrl, `/api/applications/${appId}`, recruiterAuth.token);
    const events = detail.data.timeline as Array<{ id: number; event_type: string }>;
    assert.ok(events.some((e) => e.event_type === 'feedback_added'));

    const firstEventId = events[0].id;
    await assert.rejects(
      () =>
        ctx.db.query(`UPDATE application_events SET comment = 'tampered' WHERE id = $1`, [
          firstEventId,
        ]),
      /immutable/i
    );
    await assert.rejects(
      () => ctx.db.query(`DELETE FROM application_events WHERE id = $1`, [firstEventId]),
      /immutable/i
    );
  });

  await t.test('Goal 10: Stalled alerts appear >10 days, dismiss per stage, and return if stalled again after advancing', async () => {
    const before = await apiJson(ctx.baseUrl, '/api/alerts', recruiterAuth.token);
    assert.equal(before.status, 200);
    assert.ok(before.data.count >= 3);

    const targetAlert = before.data.alerts[0] as {
      application_id: number;
      stage: string;
    };

    // Dismiss alert
    const dismiss = await apiJson(
      ctx.baseUrl,
      `/api/alerts/${targetAlert.application_id}/dismiss`,
      recruiterAuth.token,
      { method: 'POST' }
    );
    assert.equal(dismiss.status, 200);

    const afterDismiss = await apiJson(ctx.baseUrl, '/api/alerts', recruiterAuth.token);
    assert.equal(afterDismiss.data.count, before.data.count - 1);
    assert.equal(
      afterDismiss.data.alerts.some(
        (a: { application_id: number }) => a.application_id === targetAlert.application_id
      ),
      false
    );

    // Advance that application to the next stage (fresh stage_version), then age it >10 days
    const advanced = await apiJson(
      ctx.baseUrl,
      `/api/applications/${targetAlert.application_id}/advance`,
      recruiterAuth.token,
      { method: 'POST', body: '{}' }
    );
    assert.equal(advanced.status, 200);

    await ctx.db.query(
      `UPDATE applications SET stage_entered_at = NOW() - INTERVAL '12 days' WHERE id = $1`,
      [targetAlert.application_id]
    );

    // Alert MUST return for the new stage!
    const afterReStall = await apiJson(ctx.baseUrl, '/api/alerts', recruiterAuth.token);
    assert.equal(
      afterReStall.data.alerts.some(
        (a: { application_id: number }) => a.application_id === targetAlert.application_id
      ),
      true
    );
  });
});
