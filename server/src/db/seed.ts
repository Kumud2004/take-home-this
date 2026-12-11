import bcrypt from 'bcryptjs';
import type { DatabaseClient } from './client.js';

function daysAgo(days: number, hourOffset = 10): Date {
  const d = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  d.setUTCHours(hourOffset, 0, 0, 0);
  return d;
}

function thisWeekDay(offsetFromMonday: number, hourUtc = 15): Date {
  const now = new Date();
  const day = now.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const target = new Date(now);
  target.setUTCDate(now.getUTCDate() + diffToMonday + offsetFromMonday);
  target.setUTCHours(hourUtc, 0, 0, 0);
  return target;
}

function thisMonthDay(dayOfMonth: number): Date {
  const now = new Date();
  const clamped = Math.min(dayOfMonth, now.getUTCDate());
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), Math.max(1, clamped), 14, 0, 0));
}

export async function seedDatabase(db: DatabaseClient, options?: { force?: boolean }): Promise<boolean> {
  const existing = await db.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
  if (Number(existing.rows[0]?.count ?? 0) > 0 && !options?.force) {
    return false;
  }

  await db.transaction(async (tx) => {
    if (options?.force) {
      await tx.query(
        'TRUNCATE TABLE alert_dismissals, application_events, application_interviewers, applications, job_openings, users RESTART IDENTITY CASCADE'
      );
    }

    const demoPasswordHash = await bcrypt.hash('Pipeline123!', 10);

    const userSeeds = [
      { name: 'Sarah Chen', email: 'sarah.chen@talentflow.io', role: 'recruiter' },
      { name: 'Marcus Reed', email: 'marcus.reed@talentflow.io', role: 'recruiter' },
      { name: 'Elena Vance', email: 'elena.vance@talentflow.io', role: 'interviewer' },
      { name: 'David Kim', email: 'david.kim@talentflow.io', role: 'interviewer' },
      { name: 'Priya Patel', email: 'priya.patel@talentflow.io', role: 'interviewer' },
    ];

    const userIds: Record<string, number> = {};
    for (const u of userSeeds) {
      const res = await tx.query<{ id: number }>(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [u.name, u.email, demoPasswordHash, u.role]
      );
      userIds[u.email] = res.rows[0].id;
    }

    const sarah = userIds['sarah.chen@talentflow.io'];
    const marcus = userIds['marcus.reed@talentflow.io'];
    const elena = userIds['elena.vance@talentflow.io'];
    const david = userIds['david.kim@talentflow.io'];
    const priya = userIds['priya.patel@talentflow.io'];

    const openingSeeds = [
      {
        key: 'backend',
        title: 'Senior Backend Engineer',
        department: 'Engineering',
        description:
          'Own distributed API services, PostgreSQL performance, and reliability across our core SaaS platform.',
        status: 'open',
        archivedAt: null,
        createdBy: sarah,
        createdAt: daysAgo(75),
      },
      {
        key: 'ae',
        title: 'Account Executive, Mid-Market',
        department: 'Sales',
        description:
          'Drive full-cycle B2B revenue growth with 50–500 person teams across North America.',
        status: 'open',
        archivedAt: null,
        createdBy: sarah,
        createdAt: daysAgo(62),
      },
      {
        key: 'support',
        title: 'Technical Support Specialist',
        department: 'Support',
        description:
          'Troubleshoot customer API integrations, triage escalations, and maintain help center guides.',
        status: 'open',
        archivedAt: null,
        createdBy: marcus,
        createdAt: daysAgo(48),
      },
      {
        key: 'frontend',
        title: 'Product Designer (Design Systems)',
        department: 'Product & Design',
        description:
          'Lead component architecture, accessibility standards, and user research workflows.',
        status: 'closed',
        archivedAt: null,
        createdBy: marcus,
        createdAt: daysAgo(80),
      },
      {
        key: 'legacy',
        title: 'Founding Operations Coordinator',
        department: 'Operations',
        description: 'Historical opening archived after Q3 hiring wrap-up.',
        status: 'closed',
        archivedAt: daysAgo(20),
        createdBy: sarah,
        createdAt: daysAgo(90),
      },
    ];

    const openingIds: Record<string, number> = {};
    for (const o of openingSeeds) {
      const res = await tx.query<{ id: number }>(
        `INSERT INTO job_openings (title, department, description, status, archived_at, created_by, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
         RETURNING id`,
        [o.title, o.department, o.description, o.status, o.archivedAt, o.createdBy, o.createdAt]
      );
      openingIds[o.key] = res.rows[0].id;
    }

    type SeedEvent = {
      eventType:
        | 'created'
        | 'stage_changed'
        | 'rejected'
        | 'reinstated'
        | 'feedback_added'
        | 'interviewer_assigned';
      actorId: number;
      fromStage?: string | null;
      toStage?: string | null;
      rating?: number | null;
      recommendation?: 'strong_yes' | 'yes' | 'mixed' | 'no' | null;
      comment?: string | null;
      createdAt: Date;
    };

    type SeedApplication = {
      openingKey: string;
      candidateName: string;
      candidateEmail: string;
      source: string;
      notes: string;
      stage: 'Applied' | 'Screening' | 'Interview' | 'Offer' | 'Hired' | 'Rejected';
      rejectedFromStage?: 'Applied' | 'Screening' | 'Interview' | 'Offer' | null;
      stageVersion: number;
      stageEnteredAt: Date;
      interviewScheduledAt?: Date | null;
      appliedAt: Date;
      interviewers: number[];
      events: SeedEvent[];
    };

    const appSeeds: SeedApplication[] = [
      // 1. Stalled in Screening (15 days) - Backend
      {
        openingKey: 'backend',
        candidateName: 'Liam O’Connor',
        candidateEmail: 'liam.oconnor@example.com',
        source: 'LinkedIn',
        notes: '7 years Node.js and Postgres; strong observability background.',
        stage: 'Screening',
        stageVersion: 2,
        stageEnteredAt: daysAgo(15),
        appliedAt: daysAgo(21),
        interviewers: [elena],
        events: [
          { eventType: 'created', actorId: sarah, toStage: 'Applied', createdAt: daysAgo(21) },
          {
            eventType: 'stage_changed',
            actorId: sarah,
            fromStage: 'Applied',
            toStage: 'Screening',
            createdAt: daysAgo(15),
          },
          {
            eventType: 'interviewer_assigned',
            actorId: sarah,
            comment: 'Assigned Elena Vance to interview panel',
            createdAt: daysAgo(15, 11),
          },
        ],
      },
      // 2. Active Interview scheduled THIS WEEK - Backend
      {
        openingKey: 'backend',
        candidateName: 'Aisha Mohammed',
        candidateEmail: 'aisha.m@example.com',
        source: 'Referral',
        notes: 'Referred by staff engineer; built multi-region payment ledger.',
        stage: 'Interview',
        stageVersion: 3,
        stageEnteredAt: daysAgo(3),
        interviewScheduledAt: thisWeekDay(2, 16),
        appliedAt: daysAgo(14),
        interviewers: [elena, david],
        events: [
          { eventType: 'created', actorId: sarah, toStage: 'Applied', createdAt: daysAgo(14) },
          {
            eventType: 'stage_changed',
            actorId: sarah,
            fromStage: 'Applied',
            toStage: 'Screening',
            createdAt: daysAgo(10),
          },
          {
            eventType: 'stage_changed',
            actorId: sarah,
            fromStage: 'Screening',
            toStage: 'Interview',
            createdAt: daysAgo(3),
          },
          {
            eventType: 'interviewer_assigned',
            actorId: sarah,
            comment: 'Assigned Elena Vance and David Kim to interview panel',
            createdAt: daysAgo(3, 11),
          },
          {
            eventType: 'feedback_added',
            actorId: elena,
            rating: 5,
            recommendation: 'strong_yes',
            comment:
              'Excellent systems design depth on idempotency keys and database locking.',
            createdAt: daysAgo(1, 14),
          },
        ],
      },
      // 3. Stalled in Interview (13 days) - Backend
      {
        openingKey: 'backend',
        candidateName: 'Mateo Silva',
        candidateEmail: 'mateo.silva@example.com',
        source: 'Careers Page',
        notes: 'Strong Go/TypeScript backend portfolio; waiting on final panel debrief.',
        stage: 'Interview',
        stageVersion: 3,
        stageEnteredAt: daysAgo(13),
        appliedAt: daysAgo(27),
        interviewers: [elena, david],
        events: [
          { eventType: 'created', actorId: marcus, toStage: 'Applied', createdAt: daysAgo(27) },
          {
            eventType: 'stage_changed',
            actorId: marcus,
            fromStage: 'Applied',
            toStage: 'Screening',
            createdAt: daysAgo(20),
          },
          {
            eventType: 'stage_changed',
            actorId: marcus,
            fromStage: 'Screening',
            toStage: 'Interview',
            createdAt: daysAgo(13),
          },
          {
            eventType: 'feedback_added',
            actorId: david,
            rating: 4,
            recommendation: 'yes',
            comment: 'Clean API modeling and clear trade-off articulation during coding round.',
            createdAt: daysAgo(11),
          },
        ],
      },
      // 4. Offer stage (recent) - Backend
      {
        openingKey: 'backend',
        candidateName: 'Hannah Park',
        candidateEmail: 'hannah.park@example.com',
        source: 'LinkedIn',
        notes: 'Verbal compensation aligned; awaiting signed offer letter.',
        stage: 'Offer',
        stageVersion: 4,
        stageEnteredAt: daysAgo(2),
        appliedAt: daysAgo(34),
        interviewers: [elena, david, priya],
        events: [
          { eventType: 'created', actorId: sarah, toStage: 'Applied', createdAt: daysAgo(34) },
          {
            eventType: 'stage_changed',
            actorId: sarah,
            fromStage: 'Applied',
            toStage: 'Screening',
            createdAt: daysAgo(28),
          },
          {
            eventType: 'stage_changed',
            actorId: sarah,
            fromStage: 'Screening',
            toStage: 'Interview',
            createdAt: daysAgo(18),
          },
          {
            eventType: 'feedback_added',
            actorId: elena,
            rating: 5,
            recommendation: 'strong_yes',
            comment: 'Top-tier architectural instincts and mentorship track record.',
            createdAt: daysAgo(12),
          },
          {
            eventType: 'stage_changed',
            actorId: sarah,
            fromStage: 'Interview',
            toStage: 'Offer',
            createdAt: daysAgo(2),
          },
        ],
      },
      // 5. Rejected from Screening (demonstrates exact rejected_from_stage & reinstatement!)
      {
        openingKey: 'backend',
        candidateName: 'Noah Alvarez',
        candidateEmail: 'noah.alvarez@example.com',
        source: 'Agency',
        notes: 'Paused during Q3 headcount freeze; candidate open to reconsidering.',
        stage: 'Rejected',
        rejectedFromStage: 'Screening',
        stageVersion: 3,
        stageEnteredAt: daysAgo(24),
        appliedAt: daysAgo(40),
        interviewers: [david],
        events: [
          { eventType: 'created', actorId: sarah, toStage: 'Applied', createdAt: daysAgo(40) },
          {
            eventType: 'stage_changed',
            actorId: sarah,
            fromStage: 'Applied',
            toStage: 'Screening',
            createdAt: daysAgo(32),
          },
          {
            eventType: 'rejected',
            actorId: sarah,
            fromStage: 'Screening',
            toStage: 'Rejected',
            comment: 'Role temporarily paused while revising team scope.',
            createdAt: daysAgo(24),
          },
        ],
      },
      // 6. Hired THIS MONTH - Backend
      {
        openingKey: 'backend',
        candidateName: 'Chloe Moreau',
        candidateEmail: 'chloe.moreau@example.com',
        source: 'Referral',
        notes: 'Signed offer; starting on the 1st of next month.',
        stage: 'Hired',
        stageVersion: 5,
        stageEnteredAt: thisMonthDay(2),
        appliedAt: daysAgo(45),
        interviewers: [elena, david],
        events: [
          { eventType: 'created', actorId: sarah, toStage: 'Applied', createdAt: daysAgo(45) },
          {
            eventType: 'stage_changed',
            actorId: sarah,
            fromStage: 'Applied',
            toStage: 'Screening',
            createdAt: daysAgo(38),
          },
          {
            eventType: 'stage_changed',
            actorId: sarah,
            fromStage: 'Screening',
            toStage: 'Interview',
            createdAt: daysAgo(28),
          },
          {
            eventType: 'stage_changed',
            actorId: sarah,
            fromStage: 'Interview',
            toStage: 'Offer',
            createdAt: daysAgo(12),
          },
          {
            eventType: 'stage_changed',
            actorId: sarah,
            fromStage: 'Offer',
            toStage: 'Hired',
            createdAt: thisMonthDay(2),
          },
        ],
      },
      // 7. Applied (fresh) - Backend
      {
        openingKey: 'backend',
        candidateName: 'Siddharth Rao',
        candidateEmail: 'siddharth.rao@example.com',
        source: 'Direct',
        notes: 'Applied directly after engineering blog post.',
        stage: 'Applied',
        stageVersion: 1,
        stageEnteredAt: daysAgo(2),
        appliedAt: daysAgo(2),
        interviewers: [],
        events: [{ eventType: 'created', actorId: marcus, toStage: 'Applied', createdAt: daysAgo(2) }],
      },
      // 8. Stalled in Applied (18 days) - Sales AE
      {
        openingKey: 'ae',
        candidateName: 'Jordan Vance',
        candidateEmail: 'jordan.vance@example.com',
        source: 'LinkedIn',
        notes: '125% quota attainment at Series B SaaS company.',
        stage: 'Applied',
        stageVersion: 1,
        stageEnteredAt: daysAgo(18),
        appliedAt: daysAgo(18),
        interviewers: [],
        events: [{ eventType: 'created', actorId: sarah, toStage: 'Applied', createdAt: daysAgo(18) }],
      },
      // 9. Interview scheduled THIS WEEK - Sales AE
      {
        openingKey: 'ae',
        candidateName: 'Camila Reyes',
        candidateEmail: 'camila.reyes@example.com',
        source: 'LinkedIn',
        notes: 'Strong discovery role-play; demo round scheduled this week.',
        stage: 'Interview',
        stageVersion: 3,
        stageEnteredAt: daysAgo(4),
        interviewScheduledAt: thisWeekDay(3, 18),
        appliedAt: daysAgo(19),
        interviewers: [priya, david],
        events: [
          { eventType: 'created', actorId: sarah, toStage: 'Applied', createdAt: daysAgo(19) },
          {
            eventType: 'stage_changed',
            actorId: sarah,
            fromStage: 'Applied',
            toStage: 'Screening',
            createdAt: daysAgo(11),
          },
          {
            eventType: 'stage_changed',
            actorId: sarah,
            fromStage: 'Screening',
            toStage: 'Interview',
            createdAt: daysAgo(4),
          },
          {
            eventType: 'feedback_added',
            actorId: priya,
            rating: 4,
            recommendation: 'yes',
            comment: 'Great executive presence and crisp objection handling.',
            createdAt: daysAgo(2),
          },
        ],
      },
      // 10. Reinstated earlier then advanced - Sales AE
      {
        openingKey: 'ae',
        candidateName: 'Ethan Brooks',
        candidateEmail: 'ethan.brooks@example.com',
        source: 'Careers Page',
        notes: 'Initially withdrew for relocation, later re-engaged and reinstated.',
        stage: 'Offer',
        stageVersion: 5,
        stageEnteredAt: daysAgo(11),
        appliedAt: daysAgo(55),
        interviewers: [priya],
        events: [
          { eventType: 'created', actorId: marcus, toStage: 'Applied', createdAt: daysAgo(55) },
          {
            eventType: 'stage_changed',
            actorId: marcus,
            fromStage: 'Applied',
            toStage: 'Screening',
            createdAt: daysAgo(48),
          },
          {
            eventType: 'rejected',
            actorId: marcus,
            fromStage: 'Screening',
            toStage: 'Rejected',
            comment: 'Candidate paused search due to relocation timeline.',
            createdAt: daysAgo(39),
          },
          {
            eventType: 'reinstated',
            actorId: sarah,
            fromStage: 'Rejected',
            toStage: 'Screening',
            comment: 'Relocation completed; candidate ready to continue.',
            createdAt: daysAgo(25),
          },
          {
            eventType: 'stage_changed',
            actorId: sarah,
            fromStage: 'Screening',
            toStage: 'Interview',
            createdAt: daysAgo(17),
          },
          {
            eventType: 'stage_changed',
            actorId: sarah,
            fromStage: 'Interview',
            toStage: 'Offer',
            createdAt: daysAgo(11),
          },
        ],
      },
      // 11. Screening (fresh) - Sales AE
      {
        openingKey: 'ae',
        candidateName: 'Maya Lin',
        candidateEmail: 'maya.lin@example.com',
        source: 'Referral',
        notes: 'Referred by VP Sales; phone screen completed.',
        stage: 'Screening',
        stageVersion: 2,
        stageEnteredAt: daysAgo(5),
        appliedAt: daysAgo(8),
        interviewers: [priya],
        events: [
          { eventType: 'created', actorId: sarah, toStage: 'Applied', createdAt: daysAgo(8) },
          {
            eventType: 'stage_changed',
            actorId: sarah,
            fromStage: 'Applied',
            toStage: 'Screening',
            createdAt: daysAgo(5),
          },
        ],
      },
      // 12. Interview scheduled THIS WEEK - Support
      {
        openingKey: 'support',
        candidateName: 'Lucas Meyer',
        candidateEmail: 'lucas.meyer@example.com',
        source: 'Careers Page',
        notes: '3 years Zendesk + Postman API triage experience.',
        stage: 'Interview',
        stageVersion: 3,
        stageEnteredAt: daysAgo(3),
        interviewScheduledAt: thisWeekDay(4, 14),
        appliedAt: daysAgo(12),
        interviewers: [elena, priya],
        events: [
          { eventType: 'created', actorId: marcus, toStage: 'Applied', createdAt: daysAgo(12) },
          {
            eventType: 'stage_changed',
            actorId: marcus,
            fromStage: 'Applied',
            toStage: 'Screening',
            createdAt: daysAgo(8),
          },
          {
            eventType: 'stage_changed',
            actorId: marcus,
            fromStage: 'Screening',
            toStage: 'Interview',
            createdAt: daysAgo(3),
          },
        ],
      },
      // 13. Applied (fresh) - Support
      {
        openingKey: 'support',
        candidateName: 'Zara Khan',
        candidateEmail: 'zara.khan@example.com',
        source: 'LinkedIn',
        notes: 'Bilingual technical support lead with SQL debugging experience.',
        stage: 'Applied',
        stageVersion: 1,
        stageEnteredAt: daysAgo(1),
        appliedAt: daysAgo(1),
        interviewers: [],
        events: [{ eventType: 'created', actorId: marcus, toStage: 'Applied', createdAt: daysAgo(1) }],
      },
      // 14. Stalled in Screening (12 days) - Support
      {
        openingKey: 'support',
        candidateName: 'Owen Gallagher',
        candidateEmail: 'owen.g@example.com',
        source: 'Direct',
        notes: 'Strong writing samples; needs interviewer assignment.',
        stage: 'Screening',
        stageVersion: 2,
        stageEnteredAt: daysAgo(12),
        appliedAt: daysAgo(29),
        interviewers: [priya],
        events: [
          { eventType: 'created', actorId: marcus, toStage: 'Applied', createdAt: daysAgo(29) },
          {
            eventType: 'stage_changed',
            actorId: marcus,
            fromStage: 'Applied',
            toStage: 'Screening',
            createdAt: daysAgo(12),
          },
        ],
      },
      // 15. Rejected from Interview - Support
      {
        openingKey: 'support',
        candidateName: 'Rachel Foster',
        candidateEmail: 'rachel.foster@example.com',
        source: 'Agency',
        notes: 'Polished communication, lacked REST API troubleshooting depth.',
        stage: 'Rejected',
        rejectedFromStage: 'Interview',
        stageVersion: 4,
        stageEnteredAt: daysAgo(6),
        appliedAt: daysAgo(36),
        interviewers: [david],
        events: [
          { eventType: 'created', actorId: marcus, toStage: 'Applied', createdAt: daysAgo(36) },
          {
            eventType: 'stage_changed',
            actorId: marcus,
            fromStage: 'Applied',
            toStage: 'Screening',
            createdAt: daysAgo(26),
          },
          {
            eventType: 'stage_changed',
            actorId: marcus,
            fromStage: 'Screening',
            toStage: 'Interview',
            createdAt: daysAgo(16),
          },
          {
            eventType: 'feedback_added',
            actorId: david,
            rating: 2,
            recommendation: 'no',
            comment: 'Struggled with HTTP status codes and webhook payload debugging.',
            createdAt: daysAgo(9),
          },
          {
            eventType: 'rejected',
            actorId: marcus,
            fromStage: 'Interview',
            toStage: 'Rejected',
            comment: 'Did not meet technical troubleshooting bar.',
            createdAt: daysAgo(6),
          },
        ],
      },
      // 16. Hired THIS MONTH - Closed Design opening
      {
        openingKey: 'frontend',
        candidateName: 'Tessa Lindqvist',
        candidateEmail: 'tessa.lindqvist@example.com',
        source: 'LinkedIn',
        notes: 'Accepted offer; role closed upon acceptance.',
        stage: 'Hired',
        stageVersion: 5,
        stageEnteredAt: thisMonthDay(1),
        appliedAt: daysAgo(68),
        interviewers: [elena],
        events: [
          { eventType: 'created', actorId: marcus, toStage: 'Applied', createdAt: daysAgo(68) },
          {
            eventType: 'stage_changed',
            actorId: marcus,
            fromStage: 'Applied',
            toStage: 'Screening',
            createdAt: daysAgo(58),
          },
          {
            eventType: 'stage_changed',
            actorId: marcus,
            fromStage: 'Screening',
            toStage: 'Interview',
            createdAt: daysAgo(42),
          },
          {
            eventType: 'stage_changed',
            actorId: marcus,
            fromStage: 'Interview',
            toStage: 'Offer',
            createdAt: daysAgo(18),
          },
          {
            eventType: 'stage_changed',
            actorId: marcus,
            fromStage: 'Offer',
            toStage: 'Hired',
            createdAt: thisMonthDay(1),
          },
        ],
      },
      // 17. Earlier quarter applications for rich weekly chart distribution
      {
        openingKey: 'frontend',
        candidateName: 'Victor Okafor',
        candidateEmail: 'victor.okafor@example.com',
        source: 'Careers Page',
        notes: 'Portfolio archived with closed opening.',
        stage: 'Rejected',
        rejectedFromStage: 'Applied',
        stageVersion: 2,
        stageEnteredAt: daysAgo(60),
        appliedAt: daysAgo(71),
        interviewers: [],
        events: [
          { eventType: 'created', actorId: marcus, toStage: 'Applied', createdAt: daysAgo(71) },
          {
            eventType: 'rejected',
            actorId: marcus,
            fromStage: 'Applied',
            toStage: 'Rejected',
            comment: 'Role filled by another finalist.',
            createdAt: daysAgo(60),
          },
        ],
      },
      // 18. Archived opening application (never destroyed by archiving!)
      {
        openingKey: 'legacy',
        candidateName: 'Grace Liu',
        candidateEmail: 'grace.liu@example.com',
        source: 'Referral',
        notes: 'Hired for Q3 ops; opening subsequently archived.',
        stage: 'Hired',
        stageVersion: 5,
        stageEnteredAt: daysAgo(35),
        appliedAt: daysAgo(82),
        interviewers: [priya],
        events: [
          { eventType: 'created', actorId: sarah, toStage: 'Applied', createdAt: daysAgo(82) },
          {
            eventType: 'stage_changed',
            actorId: sarah,
            fromStage: 'Applied',
            toStage: 'Hired',
            createdAt: daysAgo(35),
          },
        ],
      },
    ];

    for (const app of appSeeds) {
      const appRes = await tx.query<{ id: number }>(
        `INSERT INTO applications (
          job_opening_id,
          candidate_name,
          candidate_email,
          source,
          notes,
          stage,
          rejected_from_stage,
          stage_version,
          stage_entered_at,
          interview_scheduled_at,
          applied_at,
          updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        RETURNING id`,
        [
          openingIds[app.openingKey],
          app.candidateName,
          app.candidateEmail,
          app.source,
          app.notes,
          app.stage,
          app.rejectedFromStage ?? null,
          app.stageVersion,
          app.stageEnteredAt,
          app.interviewScheduledAt ?? null,
          app.appliedAt,
          app.stageEnteredAt,
        ]
      );

      const appId = appRes.rows[0].id;

      for (const interviewerId of app.interviewers) {
        await tx.query(
          `INSERT INTO application_interviewers (application_id, user_id, assigned_by, assigned_at)
           VALUES ($1, $2, $3, $4)`,
          [appId, interviewerId, sarah, app.appliedAt]
        );
      }

      for (const ev of app.events) {
        await tx.query(
          `INSERT INTO application_events (
            application_id, event_type, actor_id, from_stage, to_stage, rating, recommendation, comment, created_at
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            appId,
            ev.eventType,
            ev.actorId,
            ev.fromStage ?? null,
            ev.toStage ?? null,
            ev.rating ?? null,
            ev.recommendation ?? null,
            ev.comment ?? null,
            ev.createdAt,
          ]
        );
      }
    }
  });

  return true;
}
