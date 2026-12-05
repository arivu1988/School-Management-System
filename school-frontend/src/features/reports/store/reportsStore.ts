import { create } from 'zustand';
import { api } from '../../../lib/axios';

export interface StudentReportData {
  id: string;
  studentName: string;
  grade: string;
  section: string;
  attendancePercentage: number;
  averageScore: number;
  status: 'Excellent' | 'Good' | 'Average' | 'Needs Improvement';
}

export interface AttendanceReportData {
  date: string;
  presentCount: number;
  absentCount: number;
  leaveCount: number;
  totalStudents: number;
}

export interface FinancialReportData {
  month: string;
  revenue: number;
  expenses: number;
  profit: number;
}

export interface PerformanceAnalyticsData {
  subject: string;
  averageScore: number;
  highestScore: number;
  lowestScore: number;
}

interface ReportsState {
  studentReports: StudentReportData[];
  attendanceReports: AttendanceReportData[];
  financialReports: FinancialReportData[];
  performanceData: PerformanceAnalyticsData[];

  // Actions
  fetchStudentReports: (filters?: any) => Promise<void>;
  fetchAttendanceReports: (filters?: any) => Promise<void>;
  fetchFinancialReports: (filters?: any) => Promise<void>;
  fetchPerformanceData: (filters?: any) => Promise<void>;
}

export const useReportsStore = create<ReportsState>((set) => ({
  studentReports: [],
  attendanceReports: [],
  financialReports: [],
  performanceData: [],

  fetchStudentReports: async (filters) => {
    try {
      const res = await api.get('/reports/students', { params: filters });
      const rows = Array.isArray(res.data?.data?.students)
        ? res.data.data.students
        : Array.isArray(res.data?.data)
        ? res.data.data
        : [];
      set({
        studentReports: rows.map((s: any, idx: number) => {
          const att = Number(s.attendance_percentage || s.attendancePercentage || 0);
          const avg = Number(s.average_score || s.averageScore || 0);
          const status: StudentReportData['status'] =
            avg >= 85 ? 'Excellent' : avg >= 70 ? 'Good' : avg >= 55 ? 'Average' : 'Needs Improvement';
          return {
            id: String(s.id || idx + 1),
            studentName: s.student_name || `${s.first_name || ''} ${s.last_name || ''}`.trim() || 'Student',
            grade: s.class_name || s.grade || '—',
            section: s.section || 'A',
            attendancePercentage: att,
            averageScore: avg,
            status,
          };
        }),
      });
    } catch {
      // keep existing state on error
    }
  },

  fetchAttendanceReports: async (filters) => {
    try {
      const res = await api.get('/reports/attendance', { params: filters });
      const rows = Array.isArray(res.data?.data?.trend)
        ? res.data.data.trend
        : Array.isArray(res.data?.data)
        ? res.data.data
        : [];
      set({
        attendanceReports: rows.map((r: any) => ({
          date: r.date || r.attendance_date || '',
          presentCount: Number(r.present_count || r.present || 0),
          absentCount: Number(r.absent_count || r.absent || 0),
          leaveCount: Number(r.late_count || r.leave_count || 0),
          totalStudents: Number(r.total_marked || r.total || 0),
        })),
      });
    } catch {
      // keep existing state on error
    }
  },

  fetchFinancialReports: async (filters) => {
    try {
      const res = await api.get('/reports/financial', { params: filters });
      const rows = Array.isArray(res.data?.data?.monthlyCollections)
        ? res.data.data.monthlyCollections
        : Array.isArray(res.data?.data)
        ? res.data.data
        : [];
      set({
        financialReports: rows.map((r: any) => {
          const revenue = Math.round(Number(r.collected_paise || r.total_paise || 0) / 100);
          const expenses = Math.round(Number(r.expenses_paise || 0) / 100);
          return {
            month: r.month || '',
            revenue,
            expenses,
            profit: revenue - expenses,
          };
        }),
      });
    } catch {
      // keep existing state on error
    }
  },

  fetchPerformanceData: async (filters) => {
    try {
      const res = await api.get('/reports/performance', { params: filters });
      const rows = Array.isArray(res.data?.data?.subjectPerformance)
        ? res.data.data.subjectPerformance
        : Array.isArray(res.data?.data)
        ? res.data.data
        : [];
      set({
        performanceData: rows.map((r: any) => ({
          subject: r.subject_name || r.subject || 'Subject',
          averageScore: Number(r.average_score || 0),
          highestScore: Number(r.highest_score || 100),
          lowestScore: Number(r.lowest_score || 0),
        })),
      });
    } catch {
      // keep existing state on error
    }
  },
}));
