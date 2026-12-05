import axios from 'axios';
import { create } from 'zustand';
import { api, normalizeApiError } from '../../lib/axios';

export type AdmissionStatus = 'inquiry' | 'submitted' | 'under_review' | 'shortlisted' |
  'interview_scheduled' | 'approved' | 'enrolled' | 'rejected' | 'withdrawn' | 'waitlisted';

export interface Application {
  id: string;
  application_number: string;
  first_name: string;
  last_name: string;
  status: AdmissionStatus;
  date_of_birth: string | null;
  gender: string | null;
  applying_class_name: string | null;
  applying_section_name: string | null;
  academic_year: string | null;
  parent_name: string | null;
  parent_phone: string | null;
  parent_email: string | null;
  parent_relationship: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  previous_school: string | null;
  previous_grade: string | null;
  notes: string | null;
  review_notes: string | null;
  decision_remarks: string | null;
  interview_notes: string | null;
  interview_date: string | null;
  assigned_to: string | null;
  source: string | null;
  updated_at: string | null;
  document_count?: number;
  offer_reference?: string;
  admitted_student_id: string | null;
}

type Option = { id: string; name: string };
export interface AdmissionsOptions {
  classes: Option[];
  years: (Option & { is_current: boolean })[];
  sections: (Option & { class_id: string })[];
  assignees?: Option[];
  school?: string;
  schoolCode?: string;
  sources?: string[];
  transitions?: Record<AdmissionStatus, AdmissionStatus[]>;
}

export const statusLabels: Record<AdmissionStatus, string> = {
  inquiry: 'Inquiry', submitted: 'Applied', under_review: 'Screened', shortlisted: 'Shortlisted',
  interview_scheduled: 'Interview', approved: 'Offered / Approved', enrolled: 'Enrolled',
  rejected: 'Rejected', withdrawn: 'Withdrawn', waitlisted: 'Waitlisted',
};
export const documentKinds = { birthCert: 'Birth certificate', idProof: 'Identity proof', reportCard: 'Report card' };
export type DocumentKind = keyof typeof documentKinds;
export interface AdmissionDocument {
  id: string;
  application_id: string;
  kind: DocumentKind;
  file_name: string;
  status: 'pending' | 'verified' | 'rejected';
  review_notes: string | null;
  created_at: string;
}

export const applicantName = (app: Application) => [app.first_name, app.last_name].filter(Boolean).join(' ') || app.application_number;
export const applicationUrl = (id: string) => `/admissions/applications/${id}`;
export const publicAdmissionsApi = axios.create({ baseURL: import.meta.env.VITE_API_BASE_URL || '/api' });

export function errorMessage(error: unknown, fallback = 'Admissions request failed.') {
  if (axios.isAxiosError(error)) return normalizeApiError(error).message;
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') return error.message;
  return fallback;
}

export function validateFile(kind: DocumentKind, file: File) {
  const limit = kind === 'reportCard' ? 10 : 5;
  const allowed = kind === 'reportCard' ? ['application/pdf'] : ['application/pdf', 'image/jpeg', 'image/png'];
  if (!allowed.includes(file.type) || !file.size || file.size > limit * 1024 * 1024) {
    throw new Error(`${documentKinds[kind]} must be ${kind === 'reportCard' ? 'a PDF' : 'a PDF, JPEG or PNG'} within ${limit} MB.`);
  }
}

export async function downloadFile(url: string, filename: string) {
  const file = await getFile(url);
  const objectUrl = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

export async function getFile(url: string): Promise<Blob> {
  try {
    return (await api.get(url, { responseType: 'blob' })).data;
  } catch (error) {
    throw new Error(errorMessage(error, 'Unable to retrieve the file.'));
  }
}

export const phonePattern = '\\+?[0-9 \\(\\)\\.\\-]{7,20}';
export type AdmissionQuery = { page: number; search: string; source: string; className: string; academicYear: string };
const initialQuery: AdmissionQuery = { page: 1, search: '', source: '', className: '', academicYear: '' };
type Summary = { total_applications: string; offers_count: string; enrolled_count: string; this_week: string };

interface AdmissionsState {
  tenant: string;
  applications: Application[];
  options: AdmissionsOptions | null;
  summary: Summary | null;
  totalPages: number;
  query: AdmissionQuery;
  loading: boolean;
  error: string;
  busy: Record<string, boolean>;
  initialize: (tenant: string) => Promise<void>;
  changeQuery: (query: Partial<AdmissionQuery>) => void;
  refresh: () => Promise<void>;
  stage: (app: Application, status: AdmissionStatus, notes?: { reviewNotes?: string; decisionRemarks?: string }) => Promise<void>;
}

let listRevision = 0;
export const useAdmissionsStore = create<AdmissionsState>((set, get) => ({
  tenant: '', applications: [], options: null, summary: null, totalPages: 0,
  query: initialQuery, loading: true, error: '', busy: {},
  initialize: async tenant => {
    if (tenant !== get().tenant) {
      set({ tenant, applications: [], options: null, summary: null, query: initialQuery, totalPages: 0, busy: {}, error: '', loading: true });
    }
    try {
      const { data } = await api.get<{ data: AdmissionsOptions }>('/admissions/options');
      if (tenant !== get().tenant) return;
      set({ options: data.data });
      await get().refresh();
    } catch (error) {
      if (tenant === get().tenant) set({ error: errorMessage(error), loading: false });
    }
  },
  changeQuery: query => {
    set(state => ({ query: { ...state.query, page: 1, ...query } }));
    void get().refresh();
  },
  refresh: async () => {
    const revision = ++listRevision;
    const { query, tenant } = get();
    set({ loading: true, error: '' });
    try {
      const [list, stats] = await Promise.all([
        api.get<{ data: Application[]; pagination: { totalPages: number } }>('/admissions/applications', { params: { ...query, limit: 100 } }),
        api.get<{ data: { summary: Summary } }>('/admissions/stats'),
      ]);
      if (revision !== listRevision || tenant !== get().tenant) return;
      if (query.page > Math.max(1, list.data.pagination.totalPages)) {
        get().changeQuery({ page: Math.max(1, list.data.pagination.totalPages) });
        return;
      }
      set(state => ({
        applications: list.data.data.map(row => state.busy[row.id]
          ? state.applications.find(app => app.id === row.id) || row : row),
        summary: stats.data.data.summary, totalPages: list.data.pagination.totalPages, loading: false,
      }));
    } catch (error) {
      if (revision === listRevision && tenant === get().tenant) set({ loading: false, error: errorMessage(error) });
    }
  },
  stage: async (app, status, notes) => {
    const { tenant, busy } = get();
    if (busy[app.id]) return;
    set(state => ({
      busy: { ...state.busy, [app.id]: true },
      applications: state.applications.map(row => row.id === app.id ? { ...row, status } : row),
    }));
    try {
      const { data } = await api.patch<{ data: Application }>(
        `${applicationUrl(app.id)}/status`, { status, expectedStatus: app.status, ...notes },
      );
      if (tenant === get().tenant) set(state => ({
        applications: state.applications.map(row => row.id === app.id ? { ...row, ...data.data } : row),
      }));
    } catch (error) {
      if (tenant === get().tenant) set(state => ({
        applications: state.applications.map(row => row.id === app.id ? app : row),
      }));
      throw error;
    } finally {
      if (tenant === get().tenant) {
        set(state => ({ busy: { ...state.busy, [app.id]: false } }));
        void get().refresh();
      }
    }
  },
}));
