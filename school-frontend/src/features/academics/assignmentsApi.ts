import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '../auth/store';
import { api } from '../../lib/axios';

export type AssignmentStatus = 'draft' | 'published' | 'closed';

export interface AssignmentRow {
  id: string;
  course_id: string;
  course_title: string;
  subject_name: string | null;
  class_name: string | null;
  title: string;
  due_date: string | null;
  status: AssignmentStatus;
  max_marks: number | string | null;
  description: string | null;
  attachment_url: string | null;
  submission_count: number;
  graded_count: number;
  total_students: number;
  submitted: boolean;
  submission_status: string | null;
  marks_obtained: number | string | null;
  feedback: string | null;
  submission_text: string | null;
  submission_attachment_url: string | null;
}

export interface AssignmentSubmission {
  id: string;
  first_name: string;
  last_name: string;
  admission_number: string | null;
  class_name: string | null;
  section: string | null;
  roll_number: string | null;
  status: string;
  submission_text: string | null;
  attachment_url: string | null;
  submitted_at: string | null;
  marks_obtained: number | string | null;
  feedback: string | null;
  graded_at: string | null;
}

export interface AssignmentCourse {
  id: string;
  title: string;
  course_code: string | null;
  subject_name: string | null;
  class_name: string | null;
  status: string;
  class_master_id: string | null;
  subject_id: string | null;
  teacher_name: string | null;
  assignment_count: number;
  assessment_count: number;
  lesson_count: number;
  enrolled_count: number;
  updated_at: string | null;
}

export interface CourseDetail extends AssignmentCourse {
  description: string | null;
  assignments: AssignmentRow[];
  assessments: { id: string; title: string; status: string }[];
  lessons: { id: string; title: string; duration_mins: number; video_url: string | null }[];
}

export function useAssignmentAccess() {
  const user = useAuthStore(state => state.user);
  const roles = user?.roles?.length ? user.roles : [user?.role];
  return {
    user,
    canManage: roles.some(role => ['super_admin', 'school_admin', 'admin', 'teacher'].includes(role ?? '')),
    isStudent: roles.includes('student'),
    scope: [user?.tenantId, user?.id],
  };
}

export function useAssignments(status: 'all' | 'published' | 'closed', enabled = true) {
  const { user, scope } = useAssignmentAccess();
  return useQuery({
    queryKey: ['assignments', ...scope, 'list', status],
    queryFn: async ({ signal }) => (await api.get<{ data: AssignmentRow[] }>('/lms/assignments', { params: { status }, signal })).data.data,
    enabled: Boolean(user) && enabled,
  });
}

export function useAssignmentDetails(id?: string) {
  const { user, scope } = useAssignmentAccess();
  return useQuery({
    queryKey: ['assignments', ...scope, 'detail', id],
    queryFn: async ({ signal }) =>
      (await api.get<{ data: AssignmentRow & { submissions: AssignmentSubmission[] } }>(`/lms/assignments/${id}`, { signal })).data.data,
    enabled: Boolean(user && id),
  });
}

export function useAssignmentCourses(enabled: boolean) {
  const { user, scope } = useAssignmentAccess();
  return useQuery({
    queryKey: ['lms-courses', ...scope, 'all'],
    queryFn: async ({ signal }) =>
      (await api.get<{ data: AssignmentCourse[] }>('/lms/courses', { params: { status: 'all' }, signal })).data.data,
    enabled: Boolean(user) && enabled,
  });
}

export function useCourseDetail(id: string) {
  const { user, scope } = useAssignmentAccess();
  return useQuery({
    queryKey: ['lms-courses', ...scope, 'detail', id],
    queryFn: async ({ signal }) => (await api.get<{ data: CourseDetail }>(`/lms/courses/${id}`, { signal })).data.data,
    enabled: Boolean(user && id),
  });
}

export function useRefreshAssignments() {
  const client = useQueryClient();
  const { scope } = useAssignmentAccess();
  return () => Promise.all([
    client.invalidateQueries({ queryKey: ['assignments', ...scope] }),
    client.invalidateQueries({ queryKey: ['lms-courses', ...scope] }),
    client.invalidateQueries({ queryKey: ['audit-log'] }),
    client.invalidateQueries({ queryKey: ['audit-filters'] }),
    client.invalidateQueries({ queryKey: ['audit-stats'] }),
  ]);
}

export function assignmentError(error: unknown, fallback: string) {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') return error.message;
  return fallback;
}

export function httpLink(value?: string | null) {
  return value && /^https?:\/\//i.test(value.trim()) ? value.trim() : undefined;
}
