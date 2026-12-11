export type UserRole = 'recruiter' | 'interviewer';

export type ApplicationStage =
  | 'Applied'
  | 'Screening'
  | 'Interview'
  | 'Offer'
  | 'Hired'
  | 'Rejected';

export const PIPELINE_STAGES: Exclude<ApplicationStage, 'Rejected'>[] = [
  'Applied',
  'Screening',
  'Interview',
  'Offer',
  'Hired',
];

export const ALL_STAGES: ApplicationStage[] = [...PIPELINE_STAGES, 'Rejected'];

export const APPLICATION_SOURCES = [
  'LinkedIn',
  'Referral',
  'Careers Page',
  'Agency',
  'Direct',
  'Other',
] as const;

export interface User {
  id: number;
  name: string;
  email: string;
  role: UserRole;
}

export interface InterviewerSummary {
  id: number;
  name: string;
  email: string;
  assigned_at?: string;
}

export interface JobOpening {
  id: number;
  title: string;
  department: string;
  description: string;
  status: 'open' | 'closed';
  archived_at: string | null;
  created_by: number;
  created_at: string;
  updated_at: string;
  total_applications?: number;
  active_applications?: number;
  applied_count?: number;
  screening_count?: number;
  interview_count?: number;
  offer_count?: number;
  hired_count?: number;
  rejected_count?: number;
}

export interface Application {
  id: number;
  job_opening_id: number;
  job_opening_title?: string;
  job_opening_department?: string;
  job_opening_status?: 'open' | 'closed';
  job_opening_archived_at?: string | null;
  candidate_name: string;
  candidate_email: string;
  source: string;
  notes: string;
  stage: ApplicationStage;
  rejected_from_stage: Exclude<ApplicationStage, 'Rejected'> | null;
  stage_version: number;
  stage_entered_at: string;
  interview_scheduled_at: string | null;
  applied_at: string;
  updated_at: string;
  days_in_stage?: number;
  has_active_alert?: boolean;
  interviewers?: InterviewerSummary[];
}

export interface TimelineEvent {
  id: number;
  application_id: number;
  event_type:
    | 'created'
    | 'stage_changed'
    | 'rejected'
    | 'reinstated'
    | 'feedback_added'
    | 'interviewer_assigned'
    | 'interviewer_unassigned';
  actor_id: number;
  actor_name: string;
  actor_role: UserRole;
  from_stage: string | null;
  to_stage: string | null;
  rating: number | null;
  recommendation: 'strong_yes' | 'yes' | 'mixed' | 'no' | null;
  comment: string | null;
  created_at: string;
}

export interface BulkActionItemResult {
  applicationId: number;
  candidateName: string | null;
  status: 'succeeded' | 'refused';
  previousStage: string | null;
  newStage: string | null;
  reason: string;
}

export interface BulkActionResponse {
  summary: {
    total: number;
    succeeded: number;
    refused: number;
  };
  results: BulkActionItemResult[];
}

export interface StalledAlert {
  application_id: number;
  candidate_name: string;
  candidate_email: string;
  stage: ApplicationStage;
  stage_version: number;
  stage_entered_at: string;
  job_opening_id: number;
  job_opening_title: string;
  job_opening_department: string;
  days_in_stage: number;
}

export interface DashboardData {
  scope: 'all' | 'interviewer';
  headlines: {
    open_positions: number;
    active_applications: number;
    interviews_this_week: number;
    in_interview_stage: number;
    hires_this_month: number;
  };
  byOpening: Array<{
    id: number;
    title: string;
    department: string;
    status: 'open' | 'closed';
    total_count: number;
    active_count: number;
    applied: number;
    screening: number;
    interview: number;
    offer: number;
    hired: number;
    rejected: number;
  }>;
  byStage: Array<{
    stage: ApplicationStage;
    count: number;
  }>;
  weeklyApplications: Array<{
    week_start: string;
    count: number;
  }>;
}
