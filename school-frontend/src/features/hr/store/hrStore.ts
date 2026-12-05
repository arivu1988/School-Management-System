import { create } from 'zustand';
import { api } from '../../../lib/axios';

export interface Staff {
  id: string;
  name: string;
  role: string;
  department: string;
  phone: string;
  email: string;
  status: 'Active' | 'On Leave' | 'Inactive';
  joinDate: string;
  employeeNumber?: string;
}

export type LeaveStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';

export interface LeaveRequest {
  id: string;
  staffId: string;
  name: string;
  type: string;
  duration: string;
  status: LeaveStatus;
  appliedOn: string;
  reason: string;
}

export interface NewLeaveRequest {
  staffId: string;
  type: string;
  startDate: string;
  endDate: string;
  reason: string;
}

export interface AttendanceRecord {
  id: string;
  staffId: string;
  date: string;
  status: 'Present' | 'Absent' | 'Late' | 'Half Day' | 'Excused';
  checkIn?: string;
  checkOut?: string;
  notes?: string;
}

interface HRState {
  staffList: Staff[];
  leaveRequests: LeaveRequest[];
  attendanceRecords: AttendanceRecord[];
  isLoading: boolean;
  error: string | null;

  fetchHRData: () => Promise<void>;
  // attendance fetch is added alongside; see fetchAttendance

  // Staff actions
  addStaff: (staff: Omit<Staff, 'id'>) => Promise<void>;
  updateStaff: (id: string, staff: Partial<Staff>) => Promise<void>;
  deleteStaff: (id: string) => Promise<void>;

  // Leave actions
  addLeaveRequest: (request: NewLeaveRequest) => Promise<void>;
  updateLeaveStatus: (
    id: string,
    status: LeaveStatus,
    reviewComment?: string
  ) => Promise<void>;

  // Attendance actions
  fetchAttendance: (date: string) => Promise<void>;
  markAttendance: (records: Omit<AttendanceRecord, 'id'>[]) => Promise<void>;
  updateAttendance: (id: string, record: Partial<AttendanceRecord>) => Promise<void>;
}

const toApiStatus = (status?: Staff['status']): string | undefined => {
  if (!status) return undefined;
  return status.toLowerCase().replace(/\s+/g, '_');
};

const getErrorMessage = (error: unknown): string => {
  const anyError = error as any;
  return (
    anyError?.response?.data?.message ||
    anyError?.message ||
    'Unable to reach the server. Please try again.'
  );
};

const mapStaffRow = (s: any): Staff => {
  const rawStatus = String(s.status || 'active').toLowerCase();
  const status: Staff['status'] =
    rawStatus === 'on_leave' || rawStatus === 'on leave'
      ? 'On Leave'
      : rawStatus === 'inactive' || rawStatus === 'terminated'
      ? 'Inactive'
      : 'Active';
  return {
    id: String(s.id),
    name: `${s.first_name || ''} ${s.last_name || ''}`.trim() || s.name || s.email || 'Staff',
    role: s.designation || s.role || 'Staff',
    department: s.department || 'General',
    phone: s.phone || '',
    email: s.email || '',
    status,
    joinDate: s.joining_date ? String(s.joining_date).slice(0, 10) : '',
    employeeNumber: s.employee_number ? String(s.employee_number) : undefined,
  };
};

const LEAVE_TYPE_LABEL: Record<string, string> = {
  casual: 'Casual Leave',
  sick: 'Sick Leave',
  earned: 'Annual Leave',
  unpaid: 'Unpaid Leave',
  other: 'Other Leave',
};

const LEAVE_TYPE_API: Record<string, string> = {
  'casual leave': 'casual',
  'sick leave': 'sick',
  'annual leave': 'earned',
  'earned leave': 'earned',
  'unpaid leave': 'unpaid',
  'other leave': 'other',
  casual: 'casual',
  sick: 'sick',
  earned: 'earned',
  annual: 'earned',
  unpaid: 'unpaid',
  other: 'other',
};

const normalizeLeaveTypeForApi = (value: string) =>
  LEAVE_TYPE_API[String(value || '').trim().toLowerCase()] || 'other';

const mapLeaveRow = (l: any): LeaveRequest => {
  const rawStatus = String(l.status || 'pending').toLowerCase();
  const status: LeaveStatus =
    rawStatus === 'approved'
      ? 'Approved'
      : rawStatus === 'rejected'
      ? 'Rejected'
      : rawStatus === 'cancelled'
      ? 'Cancelled'
      : 'Pending';

  const rawStart = l.from_date || l.start_date;
  const rawEnd = l.to_date || l.end_date;
  const start = rawStart ? String(rawStart).slice(0, 10) : '';
  const end = rawEnd ? String(rawEnd).slice(0, 10) : '';
  const rawType = String(l.leave_type || 'other').trim();
  const type = LEAVE_TYPE_LABEL[rawType.toLowerCase()] || rawType;

  return {
    id: String(l.id),
    staffId: String(l.staff_id || ''),
    name: `${l.first_name || ''} ${l.last_name || ''}`.trim() || l.staff_name || 'Staff',
    type,
    duration: start && end ? `${start} to ${end}` : start || '1 Day',
    status,
    appliedOn: l.created_at ? String(l.created_at).slice(0, 10) : '',
    reason: l.reason || '',
  };
};

const mapAttendanceRow = (a: any): AttendanceRecord => ({
  id: String(a.id ?? a.attendance_id ?? a.staff_id),
  staffId: String(a.staff_id ?? a.id ?? ''),
  date: String(a.attendance_date ?? a.date ?? '').slice(0, 10),
  status:
    a.status === 'absent'
      ? 'Absent'
      : a.status === 'late'
      ? 'Late'
      : a.status === 'half_day'
      ? 'Half Day'
      : a.status === 'excused'
      ? 'Excused'
      : 'Present',
  checkIn: a.check_in || undefined,
  checkOut: a.check_out || undefined,
  notes: a.notes ?? a.remarks ?? undefined,
});

// Convert UI title-case status to canonical backend enum value.
const toBackendAttendanceStatus = (status?: string): string | undefined => {
  if (!status) return undefined;
  return status.toLowerCase().replace(/\s+/g, '_');
};

export const useHRStore = create<HRState>((set, get) => ({
  staffList: [],
  leaveRequests: [],
  attendanceRecords: [],
  isLoading: false,
  error: null,

  fetchHRData: async () => {
    set({ isLoading: true, error: null });

    // Fetch ALL staff pages (GAP-11: no 100-staff truncation).
    const fetchAllStaff = async (): Promise<any[]> => {
      const all: any[] = [];
      const limit = 100;
      let page = 1;
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const res = await api.get('/hr/staff', { params: { status: 'all', limit, page } });
        const data: any[] = Array.isArray(res.data?.data) ? res.data.data : [];
        all.push(...data);
        const total = res.data?.meta?.total ?? all.length;
        if (all.length >= total || data.length < limit) break;
        page += 1;
        if (page > 1000) break;
      }
      return all;
    };

    const [staffRes, leaveRes, attRes] = await Promise.allSettled([
      fetchAllStaff(),
      api.get('/hr/leave'),
      api.get('/hr/attendance'),
    ]);

    set({
      staffList:
        staffRes.status === 'fulfilled' && Array.isArray(staffRes.value)
          ? staffRes.value.map(mapStaffRow)
          : get().staffList,
      leaveRequests:
        leaveRes.status === 'fulfilled' && Array.isArray(leaveRes.value.data?.data)
          ? leaveRes.value.data.data.map(mapLeaveRow)
          : get().leaveRequests,
      attendanceRecords:
        attRes.status === 'fulfilled' && Array.isArray(attRes.value.data?.data)
          ? attRes.value.data.data
              // /hr/attendance currently returns the active staff roster, not
              // marked attendance. Only map rows that carry an actual record.
              .filter((row: any) => row && (row.attendance_date || row.date) && row.status)
              .map(mapAttendanceRow)
          : get().attendanceRecords,
      error: staffRes.status === 'rejected' ? getErrorMessage(staffRes.reason) : null,
      isLoading: false,
    });
  },

  addStaff: async (staff) => {
    const trimmedName = staff.name.trim();
    if (!trimmedName) {
      throw new Error('Full name is required.');
    }

    const parts = trimmedName.split(/\s+/);
    const firstName = parts[0];
    const lastName = parts.slice(1).join(' ') || null;

    const res = await api.post('/hr/staff', {
      firstName,
      lastName,
      designation: staff.role.trim(),
      department: staff.department,
      phone: staff.phone.trim(),
      email: staff.email.trim().toLowerCase(),
      joiningDate: staff.joinDate || new Date().toISOString().slice(0, 10),
      status: toApiStatus(staff.status) || 'active',
    });

    const created = res.data?.data;
    if (created) {
      set((state) => ({ staffList: [mapStaffRow(created), ...state.staffList] }));
    } else {
      await get().fetchHRData();
    }
  },

  updateStaff: async (id, staffData) => {
    const payload: Record<string, unknown> = {};

    if (staffData.name !== undefined) {
      const parts = staffData.name.trim().split(/\s+/);
      payload.firstName = parts[0];
      payload.lastName = parts.slice(1).join(' ') || null;
    }
    if (staffData.role !== undefined) payload.designation = staffData.role.trim();
    if (staffData.department !== undefined) payload.department = staffData.department;
    if (staffData.phone !== undefined) payload.phone = staffData.phone.trim();
    if (staffData.email !== undefined) payload.email = staffData.email.trim().toLowerCase();
    if (staffData.status !== undefined) payload.status = toApiStatus(staffData.status);
    if (staffData.joinDate !== undefined) payload.joiningDate = staffData.joinDate || null;

    const res = await api.put(`/hr/staff/${id}`, payload);
    const updated = res.data?.data;

    set((state) => ({
      staffList: state.staffList.map((staff) =>
        staff.id === id ? (updated ? mapStaffRow(updated) : { ...staff, ...staffData }) : staff
      ),
    }));
  },

  deleteStaff: async (id) => {
    await api.delete(`/hr/staff/${id}`);
    set((state) => ({
      staffList: state.staffList.filter((staff) => staff.id !== id),
    }));
  },

  addLeaveRequest: async (request) => {
    const res = await api.post('/hr/leave', {
      staffId: request.staffId,
      leaveType: normalizeLeaveTypeForApi(request.type),
      fromDate: request.startDate,
      toDate: request.endDate,
      reason: request.reason,
    });
    const created = res.data?.data;
    if (created) {
      set((state) => ({ leaveRequests: [mapLeaveRow(created), ...state.leaveRequests] }));
    } else {
      await get().fetchHRData();
    }
  },

  updateLeaveStatus: async (id, status, reviewComment) => {
    if (status === 'Approved') {
      await api.put(
        `/hr/leave/${id}/approve`,
        reviewComment ? { reviewComment } : {}
      );
    } else if (status === 'Rejected') {
      await api.put(
        `/hr/leave/${id}/reject`,
        reviewComment ? { reviewComment } : {}
      );
    } else if (status === 'Cancelled') {
      await api.patch(`/leave/${id}/cancel`);
    } else {
      throw new Error(`Unsupported leave status transition: ${status}`);
    }

    set((state) => ({
      leaveRequests: state.leaveRequests.map((req) => (req.id === id ? { ...req, status } : req)),
    }));
  },

  fetchAttendance: async (date) => {
    const res = await api.get('/hr/attendance', { params: { date } });
    const rows: any[] = Array.isArray(res.data?.data) ? res.data.data : [];
    set({
      attendanceRecords: rows
        .filter((row) => row && row.has_attendance && row.status)
        .map(mapAttendanceRow),
    });
  },

  markAttendance: async (records) => {
    if (records.length === 0) return;
    const date = records[0].date;
    const payload = {
      date,
      records: records.map((r) => ({
        staffId: r.staffId,
        status: toBackendAttendanceStatus(r.status) ?? 'present',
        checkIn: r.checkIn,
        checkOut: r.checkOut,
        notes: r.notes,
      })),
    };

    const res = await api.post('/hr/attendance/mark', payload);
    const saved: any[] = Array.isArray(res.data?.data) ? res.data.data : [];

    set((state) => {
      const others = state.attendanceRecords.filter(
        (rec) => !(rec.date === date && records.some((r) => r.staffId === rec.staffId))
      );
      const mapped = saved.map(mapAttendanceRow);
      return { attendanceRecords: [...others, ...mapped] };
    });
  },

  updateAttendance: async (id, recordData) => {
    const payload: Record<string, unknown> = {};
    if (recordData.status !== undefined) payload.status = toBackendAttendanceStatus(recordData.status);
    if (recordData.checkIn !== undefined) payload.checkIn = recordData.checkIn;
    if (recordData.checkOut !== undefined) payload.checkOut = recordData.checkOut;
    if (recordData.notes !== undefined) payload.notes = recordData.notes;

    const res = await api.patch(`/hr/attendance/${id}`, payload);
    const updated = res.data?.data;
    if (updated) {
      const mapped = mapAttendanceRow(updated);
      set((state) => ({
        attendanceRecords: state.attendanceRecords.map((rec) => (rec.id === id ? mapped : rec)),
      }));
    }
  },
}));
