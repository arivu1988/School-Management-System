import { api } from '../axios';

export interface Student {
  id: string;
  student_id: string;
  national_id?: string;
  name: string;
  first_name?: string;
  last_name?: string;
  status: 'active' | 'transferred' | 'graduated' | 'withdrawn';
  class_id?: string;
  section_id?: string;
  academic_year_id?: string;
  avatar_url?: string;
  admission_number?: string;
  admission_date?: string;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
  };
}

export const fetchStudents = async (params: {
  page: number;
  limit: number;
  status?: string;
  class_id?: string;
  academic_year_id?: string;
  search?: string;
  orgCode?: number;
  branchCode?: number;
}): Promise<PaginatedResponse<Student>> => {
  const res = await api.get('/students', {
    params: {
      page: params.page,
      limit: params.limit,
      search: params.search,
      status: params.status,
      class_id: params.class_id,
    },
  });

  const rows = Array.isArray(res.data?.students) ? res.data.students : [];
  const mapped: Student[] = rows.map((s: any) => ({
    id: String(s.id),
    student_id: s.student_id || s.admission_number || `STU-${s.id}`,
    admission_number: s.admission_number || undefined,
    national_id: s.national_id || undefined,
    name: s.first_name ? `${s.first_name} ${s.last_name || ''}`.trim() : (s.name || 'Student'),
    first_name: s.first_name || undefined,
    last_name: s.last_name || undefined,
    status: (s.status || 'active').toLowerCase() as Student['status'],
    class_id: s.class_id || s.class_name || undefined,
    section_id: s.section_id || undefined,
    admission_date: s.admission_date ? String(s.admission_date).slice(0, 10) : undefined,
    academic_year_id: undefined,
    avatar_url: s.avatar_url || undefined,
  }));

  return {
    data: mapped,
    meta: {
      total: res.data?.count ?? mapped.length,
      page: params.page,
      limit: params.limit,
    },
  };
};

export const createStudent = async (studentData: {
  admissionNumber: string;
  firstName: string;
  lastName: string;
  className: string;
  section?: string;
  gender?: string;
  email?: string;
  phone?: string;
  dateOfBirth?: string;
}) => {
  const { data } = await api.post('/students', studentData);
  return data;
};
