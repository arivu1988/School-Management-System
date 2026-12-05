import { create } from 'zustand';
import { api } from '../../../lib/axios';

// ── Types ──
export type AYStatus = 'Draft' | 'Active' | 'Closing' | 'Archived';
export type TermPattern = 'Annual' | 'Semester' | 'Trimester' | 'Custom';
export type EnrollmentStatus = 'Active' | 'Promoted' | 'Retained' | 'Graduated' | 'TransferredOut' | 'Withdrawn';
export type SubjectType = 'Core' | 'Elective' | 'Practical' | 'Language' | 'Co-Scholastic';
export type SubjectStatus = 'Draft' | 'Review' | 'Approved' | 'Published' | 'Active' | 'Archived';

export interface Board {
  id: string;
  name: string;
  code: string;
  isActive: boolean;
}

export interface Curriculum {
  id: string;
  boardId: string;
  version: string;
  name: string;
  isActive: boolean;
}

export interface SubjectGroup {
  id: string;
  curriculumId: string;
  name: string;
  classification: SubjectType;
  maxSubjects?: number;
  isActive: boolean;
}

export interface AcademicYear {
  id: string;
  academicCode?: string;
  name: string;
  startDate: string;
  endDate: string;
  status: AYStatus;
  isCurrent: boolean;
  termPattern: TermPattern;
  holidays: Holiday[];
  createdAt: string;
}

export interface Term {
  id: string;
  termCode?: string;
  academicYearId: string;
  name: string;
  sequence: number;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  status: 'Active' | 'Closed' | 'Upcoming';
  examWindow?: { start: string; end: string };
  feeDueDate?: string;
}

export interface ClassMaster {
  id: string;
  name: string;
  shortName: string;
  sequence: number;
  level: 'Primary' | 'Middle' | 'Secondary' | 'SrSecondary';
  isActive: boolean;
}

export interface ClassYearOffering {
  id: string;
  offeringCode?: string;
  classMasterId: string;
  academicYearId: string;
  stream?: string;
  isActive: boolean;
}

export interface Section {
  id: string;
  classYearOfferingId: string;
  name: string;
  capacity: number;
  enrolled: number;
  classTeacherId?: string;
  classTeacherName?: string;
  room?: string;
}

export interface SubjectMaster {
  id: string;
  subjectGroupId: string;
  name: string;
  code: string;
  type: SubjectType;
  credits: number;
  language: string;
  isActive: boolean;
}

export interface SubjectVersion {
  id: string;
  subjectMasterId: string;
  version: string;
  name: string;
  status: SubjectStatus;
  isActive: boolean;
}

export interface SubjectMapping {
  id: string;
  subjectId: string;
  classYearOfferingId: string;
  sectionId?: string;
  termId?: string;
  teacherId?: string;
  teacherName?: string;
}

export interface Enrollment {
  id: string;
  studentId: string;
  studentName: string;
  academicYearId: string;
  classYearOfferingId: string;
  sectionId: string;
  enrollDate: string;
  exitDate?: string;
  status: EnrollmentStatus;
  rollNumber?: string;
}

export interface EnrollmentUpdate extends Partial<Enrollment> {
  reason?: string;
  certificateNo?: string;
  destinationSchool?: string;
  effectiveDate?: string;
  targetOfferingId?: string;
  targetSectionId?: string;
  targetAcademicYearId?: string;
}

export interface PromotionSkipDetail {
  enrollmentId: string;
  reason: string;
}

export interface PromotionResult {
  promoted: number;
  skipped: number;
  skippedDetails?: PromotionSkipDetail[];
  targetOfferingId?: string;
  targetSectionId?: string;
  targetAcademicYearId?: string;
  effectiveDate?: string;
}

export interface BulkPromoteOptions {
  effectiveDate?: string;
  targetAcademicYearId?: string;
  allowSequenceOverride?: boolean;
}


export interface Holiday {
  id: string;
  date: string;
  name: string;
  type: 'Holiday' | 'Weekend' | 'Event';
}

export interface Period {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
}

export interface TimetableEntry {
  id: string;
  sectionId: string;
  periodId: string;
  dayOfWeek: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday';
  subjectId: string;
  teacherId: string;
  teacherName: string;
  roomId: string;
}

export interface StudentAttendance {
  id: string;
  timetableEntryId: string;
  date: string;
  studentId: string;
  status: 'Present' | 'Absent' | 'Late' | 'HalfDay';
  remarks?: string;
}

export interface AssessmentComponent {
  id: string;
  name: string;
  type: 'Internal' | 'Theory' | 'Practical' | 'Project' | 'Lab' | 'Viva';
  maxMarks: number;
  weightage: number;
}

export interface ExamPattern {
  id: string;
  name: string;
  description: string;
  components: string[]; // AssessmentComponent IDs
}

export interface Exam {
  id: string;
  termId: string;
  name: string;
  examPatternId: string;
  startDate: string;
  endDate: string;
  status: 'Draft' | 'Scheduled' | 'Ongoing' | 'Completed' | 'Published';
}

export interface MarksEntry {
  id: string;
  examId: string;
  studentId: string;
  subjectId: string;
  componentId: string;
  marksObtained: number;
  isModerated: boolean;
  moderatedMarks?: number;
}

export interface Result {
  id: string;
  examId: string;
  studentId: string;
  totalMarks: number;
  percentage: number;
  grade: string;
  remarks?: string;
}

export interface ElectivePreference {
  id: string;
  studentId: string;
  subjectGroupId: string;
  preferences: string[];
  status: 'Pending' | 'Validated' | 'Approved' | 'Rejected';
  approvedSubjectId?: string;
}

export interface Unit {
  id: string;
  subjectVersionId: string;
  name: string;
  sequence: number;
}

export interface Chapter {
  id: string;
  unitId: string;
  name: string;
  sequence: number;
}

export interface LearningOutcome {
  id: string;
  chapterId: string;
  code: string;
  description: string;
}

export interface Activity {
  id: string;
  learningOutcomeId: string;
  name: string;
  description: string;
}

export interface StudentCompetency {
  id: string;
  studentId: string;
  learningOutcomeId: string;
  level: 'Beginning' | 'Approaching' | 'Proficient' | 'Mastery';
}

// ── Valid state transitions ──
const validTransitions: Record<AYStatus, AYStatus[]> = {
  Draft: ['Active'],
  Active: ['Closing'],
  Closing: ['Archived'],
  Archived: [],
};

interface AcademicStore {
  fetchAcademicData: () => Promise<void>;
  // Data
  academicYears: AcademicYear[];
  terms: Term[];
  boards: Board[];
  curriculums: Curriculum[];
  subjectGroups: SubjectGroup[];
  classMasters: ClassMaster[];
  classYearOfferings: ClassYearOffering[];
  sections: Section[];
  subjects: SubjectMaster[];
  subjectVersions: SubjectVersion[];
  subjectMappings: SubjectMapping[];
  enrollments: Enrollment[];
  enrollmentLoading: boolean;
  enrollmentError: string | null;

  periods: Period[];
  timetable: TimetableEntry[];
  attendances: StudentAttendance[];
  assessmentComponents: AssessmentComponent[];
  examPatterns: ExamPattern[];
  exams: Exam[];
  marks: MarksEntry[];
  results: Result[];
  
  electivePreferences: ElectivePreference[];
  units: Unit[];
  chapters: Chapter[];
  learningOutcomes: LearningOutcome[];
  activities: Activity[];
  competencies: StudentCompetency[];
  
  // Context
  selectedYearId: string | null;
  
  // AY Actions
  setSelectedYear: (id: string) => void;
  addAcademicYear: (ay: AcademicYear) => Promise<AcademicYear>;
  updateAcademicYear: (id: string, updates: Partial<AcademicYear>) => Promise<void>;
  transitionYearState: (id: string, newState: AYStatus) => Promise<boolean>;
  deleteAcademicYear: (id: string) => Promise<void>;
  
  // Term Actions
  addTerm: (term: Term) => Promise<void>;
  updateTerm: (id: string, updates: Partial<Term>) => Promise<void>;
  transitionTermState: (id: string, newState: Term['status']) => Promise<boolean>;
  deleteTerm: (id: string) => Promise<void>;
  getTermsByYear: (yearId: string) => Term[];
  
  // Class Master Actions
  addClassMaster: (cm: ClassMaster) => Promise<void>;
  updateClassMaster: (id: string, updates: Partial<ClassMaster>) => Promise<void>;
  deleteClassMaster: (id: string) => Promise<void>;
  
  // Class-Year Offering Actions
  addOffering: (o: ClassYearOffering) => Promise<void>;
  updateOffering: (id: string, updates: Partial<ClassYearOffering>) => Promise<void>;
  deleteOffering: (id: string) => Promise<void>;
  rollForwardOfferings: (fromYearId: string, toYearId: string) => Promise<{ createdCount: number; skippedCount: number }>;
  getOfferingsByYear: (yearId: string) => ClassYearOffering[];
  
  // Section Actions
  addSection: (s: Section) => Promise<void>;
  updateSection: (id: string, updates: Partial<Section>) => Promise<void>;
  deleteSection: (id: string) => Promise<void>;
  getSectionsByOffering: (offeringId: string) => Section[];
  
  // Subject & Curriculum Actions
  addBoard: (b: Omit<Board, 'id'> & { id?: string }) => Promise<Board>;
  updateBoard: (id: string, updates: Partial<Board>) => Promise<void>;
  deleteBoard: (id: string) => Promise<void>;

  addCurriculum: (c: Omit<Curriculum, 'id'> & { id?: string }) => Promise<Curriculum>;
  updateCurriculum: (id: string, updates: Partial<Curriculum>) => Promise<void>;
  deleteCurriculum: (id: string) => Promise<void>;

  addSubjectGroup: (sg: Omit<SubjectGroup, 'id'> & { id?: string }) => Promise<SubjectGroup>;
  updateSubjectGroup: (id: string, updates: Partial<SubjectGroup>) => Promise<void>;
  deleteSubjectGroup: (id: string) => Promise<void>;

  addSubject: (s: Omit<SubjectMaster, 'id'> & { id?: string }) => Promise<SubjectMaster>;
  updateSubject: (id: string, updates: Partial<SubjectMaster>) => Promise<void>;
  deleteSubject: (id: string) => Promise<void>;
  
  addSubjectVersion: (sv: Omit<SubjectVersion, 'id'> & { id?: string }) => Promise<SubjectVersion>;
  updateSubjectVersion: (id: string, updates: Partial<SubjectVersion>) => Promise<void>;
  deleteSubjectVersion: (id: string) => Promise<void>;

  addSubjectMapping: (m: Omit<SubjectMapping, 'id'> & { id?: string }) => Promise<SubjectMapping>;
  deleteSubjectMapping: (id: string) => Promise<void>;
  
  // Enrollment Actions
  addEnrollment: (e: Enrollment) => Promise<void>;
  updateEnrollment: (id: string, updates: EnrollmentUpdate) => Promise<Enrollment | null>;
  getEnrollmentsBySection: (sectionId: string) => Enrollment[];
  bulkPromote: (
    enrollmentIds: string[],
    targetOfferingId: string,
    targetSectionId: string,
    options?: BulkPromoteOptions
  ) => Promise<PromotionResult>;
  transferStudent: (enrollmentId: string, newSectionId: string) => Promise<void>;
  
  
  // Timetable Actions
  addTimetableEntry: (entry: TimetableEntry) => void;
  updateTimetableEntry: (id: string, updates: Partial<TimetableEntry>) => void;
  deleteTimetableEntry: (id: string) => void;

  // Attendance Actions
  saveAttendance: (attendanceRecords: StudentAttendance[]) => void;

  // Exam Actions
  addExam: (exam: Exam) => void;
  updateExam: (id: string, updates: Partial<Exam>) => void;
  deleteExam: (id: string) => void;
  
  addExamPattern: (pattern: ExamPattern) => void;
  updateExamPattern: (id: string, updates: Partial<ExamPattern>) => void;
  deleteExamPattern: (id: string) => void;

  addAssessmentComponent: (comp: AssessmentComponent) => void;
  updateAssessmentComponent: (id: string, updates: Partial<AssessmentComponent>) => void;
  deleteAssessmentComponent: (id: string) => void;

  saveMarks: (marksList: MarksEntry[]) => void;
  calculateResults: (examId: string) => void;

  // Helpers
  getClassMasterById: (id: string) => ClassMaster | undefined;
  getYearById: (id: string) => AcademicYear | undefined;
  isYearEditable: (id: string) => boolean;
}

let academicFetchInFlight: Promise<void> | null = null;

export const useAcademicStore = create<AcademicStore>((set, get) => ({
  academicYears: [],
  terms: [],
  boards: [],
  curriculums: [],
  subjectGroups: [],
  classMasters: [],
  classYearOfferings: [],
  sections: [],
  subjects: [],
  subjectVersions: [],
  subjectMappings: [],
  enrollments: [],
  enrollmentLoading: false,
  enrollmentError: null,
  periods: [],
  timetable: [],
  attendances: [],
  assessmentComponents: [],
  examPatterns: [],
  exams: [],
  marks: [],
  results: [],
  electivePreferences: [],
  units: [],
  chapters: [],
  learningOutcomes: [],
  activities: [],
  competencies: [],
  selectedYearId: '',

  fetchAcademicData: async () => {
    if (academicFetchInFlight) {
      return academicFetchInFlight;
    }
    academicFetchInFlight = (async () => {
      try {
        set({ enrollmentLoading: true, enrollmentError: null });
        const [ayRes, termRes, cmRes, cyoRes, secRes, brdRes, currRes, sgRes, svRes, smRes, subRes, stuRes, exRes, attRes, enrRes] = await Promise.allSettled([
          api.get('/admin/academic-years'),
          api.get('/admin/terms'),
          api.get('/admin/class-masters'),
          api.get('/admin/class-year-offerings'),
          api.get('/admin/sections'),
          api.get('/admin/boards'),
          api.get('/admin/curriculums'),
          api.get('/admin/subject-groups'),
          api.get('/admin/subject-versions'),
          api.get('/admin/subject-mappings'),
          api.get('/academics/subjects'),
          api.get('/students'),
          api.get('/exams'),
          api.get('/attendance'),
          api.get('/admin/enrollment', { params: { limit: 1000 } }),
        ]);

    const rawYears =
      ayRes.status === 'fulfilled'
        ? Array.isArray(ayRes.value.data?.data)
          ? ayRes.value.data.data
          : Array.isArray(ayRes.value.data)
          ? ayRes.value.data
          : null
        : null;

    const academicYears: AcademicYear[] = rawYears
      ? rawYears.map((y: any) => ({
          id: String(y.id),
          academicCode: y.academic_code || y.academicCode || y.academicId || '',
          name: y.name || y.year_name || 'Academic Year',
          startDate: y.start_date ? String(y.start_date).slice(0, 10) : (y.startDate ? String(y.startDate).slice(0, 10) : ''),
          endDate: y.end_date ? String(y.end_date).slice(0, 10) : (y.endDate ? String(y.endDate).slice(0, 10) : ''),
          status: (y.status as AYStatus) || (y.is_current || y.isCurrent ? 'Active' : 'Draft'),
          isCurrent: Boolean(y.is_current || y.isCurrent),
          termPattern: (y.term_pattern || y.termPattern || 'Annual') as TermPattern,
          holidays: Array.isArray(y.holidays) ? y.holidays : [],
          createdAt: y.created_at || y.createdAt || new Date().toISOString(),
        }))
      : get().academicYears;

    const classMasters: ClassMaster[] =
      cmRes.status === 'fulfilled' && Array.isArray(cmRes.value.data?.data)
        ? cmRes.value.data.data.map((c: any, idx: number) => ({
            id: String(c.id),
            name: c.name || c.class_name || `Class ${idx + 1}`,
            shortName: c.short_name || c.code || (c.name ? c.name.slice(0, 4) : `C${idx + 1}`),
            sequence: Number(c.sequence ?? idx + 1),
            level: (c.level as ClassMaster['level']) || 'Primary',
            isActive: c.is_active !== undefined && c.is_active !== null ? Boolean(c.is_active) : c.status !== 'inactive',
          }))
        : get().classMasters;

    const sections: Section[] =
      secRes.status === 'fulfilled' && Array.isArray(secRes.value.data?.data)
        ? secRes.value.data.data.map((s: any) => ({
            id: String(s.id),
            classYearOfferingId: String(s.class_year_offering_id || s.class_id || s.class_master_id || ''),
            name: s.name || s.section_name || 'A',
            capacity: Number(s.capacity || 40),
            enrolled: Number(s.enrolled_count || 0),
            classTeacherName: s.teacher_name || undefined,
            room: s.room || undefined,
          }))
        : get().sections;

    const boards: Board[] =
      brdRes.status === 'fulfilled' && Array.isArray(brdRes.value.data?.data)
        ? brdRes.value.data.data.map((b: any) => ({
            id: String(b.id),
            code: b.code || '',
            name: b.name || '',
            isActive: b.is_active !== false,
          }))
        : get().boards;

    const curriculums: Curriculum[] =
      currRes.status === 'fulfilled' && Array.isArray(currRes.value.data?.data)
        ? currRes.value.data.data.map((c: any) => ({
            id: String(c.id),
            boardId: String(c.board_id || c.boardId || ''),
            name: c.name || '',
            version: c.version || '1.0',
            isActive: c.is_active !== false,
          }))
        : get().curriculums;

    const subjectGroups: SubjectGroup[] =
      sgRes.status === 'fulfilled' && Array.isArray(sgRes.value.data?.data)
        ? sgRes.value.data.data.map((g: any) => ({
            id: String(g.id),
            curriculumId: String(g.curriculum_id || g.curriculumId || ''),
            name: g.name || '',
            classification: (g.classification as SubjectType) || 'Core',
            maxSubjects: g.max_subjects !== null && g.max_subjects !== undefined ? Number(g.max_subjects) : undefined,
            isActive: g.is_active !== false,
          }))
        : get().subjectGroups;

    const subjectVersions: SubjectVersion[] =
      svRes.status === 'fulfilled' && Array.isArray(svRes.value.data?.data)
        ? svRes.value.data.data.map((v: any) => ({
            id: String(v.id),
            subjectMasterId: String(v.subject_master_id || v.subjectMasterId || ''),
            version: v.version || '1.0',
            name: v.name || '',
            status: (v.status as SubjectStatus) || 'Draft',
            isActive: v.is_active !== false,
          }))
        : get().subjectVersions;

    const subjectMappings: SubjectMapping[] =
      smRes.status === 'fulfilled' && Array.isArray(smRes.value.data?.data)
        ? smRes.value.data.data.map((m: any) => ({
            id: String(m.id),
            subjectId: String(m.subject_id || m.subjectId || ''),
            classYearOfferingId: String(m.class_year_offering_id || m.classYearOfferingId || ''),
            sectionId: m.section_id ? String(m.section_id) : undefined,
            teacherId: m.teacher_id ? String(m.teacher_id) : undefined,
            teacherName: m.teacher_name || m.teacherName || undefined,
          }))
        : get().subjectMappings;

    const subjects: SubjectMaster[] =
      subRes.status === 'fulfilled' && Array.isArray(subRes.value.data?.subjects || subRes.value.data?.data)
        ? (subRes.value.data.subjects || subRes.value.data.data).map((sub: any) => ({
            id: String(sub.id),
            subjectGroupId: String(sub.subject_group_id || sub.group_id || ''),
            name: sub.name || sub.subject_name || 'Subject',
            code: sub.code || sub.subject_code || '',
            type: (sub.type as SubjectType) || 'Core',
            credits: Number(sub.credits ?? 1),
            language: sub.language || 'English',
            isActive: sub.is_active !== false,
          }))
        : get().subjects;

    const enrollments: Enrollment[] =
      enrRes.status === 'fulfilled' && Array.isArray(enrRes.value.data?.data)
        ? enrRes.value.data.data.map((en: any) => ({
            id: String(en.id),
            studentId: String(en.student_code || en.student_id_code || en.student_uuid || ''),
            studentName: en.student_name || `${en.first_name || ''} ${en.last_name || ''}`.trim() || 'Student',
            academicYearId: String(en.academic_year_id || ''),
            classYearOfferingId: String(en.class_offering_id || ''),
            sectionId: String(en.section_id || ''),
            enrollDate: en.enroll_date ? String(en.enroll_date).slice(0, 10) : '',
            exitDate: en.exit_date ? String(en.exit_date).slice(0, 10) : undefined,
            status: (en.status as EnrollmentStatus) || 'Active',
            rollNumber: en.roll_number ? String(en.roll_number) : undefined,
          }))
        : get().enrollments;

    const exams: Exam[] =
      exRes.status === 'fulfilled' && Array.isArray(exRes.value.data?.exams || exRes.value.data?.data)
        ? (exRes.value.data.exams || exRes.value.data.data).map((ex: any) => ({
            id: String(ex.id),
            name: ex.name || ex.exam_name || 'Exam',
            academicYearId: String(ex.academic_year_id || ''),
            termId: String(ex.term_id || ''),
            classYearOfferingId: String(ex.class_id || ''),
            startDate: ex.start_date ? String(ex.start_date).slice(0, 10) : '',
            endDate: ex.end_date ? String(ex.end_date).slice(0, 10) : '',
            status: ex.status === 'completed' ? 'Completed' : 'Scheduled',
          }))
        : get().exams;

    const attendances: StudentAttendance[] =
      attRes.status === 'fulfilled' && Array.isArray(attRes.value.data?.data)
        ? attRes.value.data.data.map((att: any) => ({
            id: String(att.id),
            studentId: String(att.student_id),
            date: att.attendance_date ? String(att.attendance_date).slice(0, 10) : '',
            status: att.status === 'absent' ? 'Absent' : att.status === 'late' ? 'Late' : 'Present',
            remarks: att.remarks || undefined,
          }))
        : get().attendances;

    const terms: Term[] =
      termRes.status === 'fulfilled' && Array.isArray(termRes.value.data?.data)
        ? termRes.value.data.data.map((t: any) => ({
            id: String(t.id),
            termCode: t.term_code || t.termCode || '',
            academicYearId: String(t.academic_year_id || t.academicYearId || ''),
            name: t.name || 'Term',
            sequence: Number(t.sequence || 1),
            startDate: t.start_date ? String(t.start_date).slice(0, 10) : '',
            endDate: t.end_date ? String(t.end_date).slice(0, 10) : '',
            isCurrent: Boolean(t.is_current || t.isCurrent),
            status: (t.status as Term['status']) || 'Upcoming',
          }))
        : get().terms;

    const classYearOfferings: ClassYearOffering[] =
      cyoRes.status === 'fulfilled' && Array.isArray(cyoRes.value.data?.data)
        ? cyoRes.value.data.data.map((o: any) => ({
            id: String(o.id),
            offeringCode: o.offering_code || o.offeringCode || undefined,
            classMasterId: String(o.class_master_id || o.classMasterId || ''),
            academicYearId: String(o.academic_year_id || o.academicYearId || ''),
            stream: o.stream || undefined,
            isActive: o.is_active !== undefined && o.is_active !== null ? Boolean(o.is_active) : true,
          }))
        : get().classYearOfferings;

    set({
      academicYears,
      terms,
      classMasters,
      classYearOfferings,
      sections,
      boards,
      curriculums,
      subjectGroups,
      subjects,
      subjectVersions,
      subjectMappings,
      enrollments,
      enrollmentError: enrRes.status === 'rejected' ? 'Unable to load enrollments.' : null,
      exams,
      attendances,
      selectedYearId: get().selectedYearId || academicYears.find((y) => y.isCurrent)?.id || academicYears[0]?.id || '',
    });
      } finally {
        set({ enrollmentLoading: false });
        academicFetchInFlight = null;
      }
    })();
    return academicFetchInFlight;
  },

  setSelectedYear: (id) => set({ selectedYearId: id }),

  addAcademicYear: async (ay) => {
    let createdRecord = ay;
    try {
      const res = await api.post('/admin/academic-years', {
        academicCode: ay.academicCode || ay.id,
        name: ay.name,
        startDate: ay.startDate,
        endDate: ay.endDate,
        isCurrent: ay.isCurrent,
        status: ay.status,
        termPattern: ay.termPattern,
        holidays: ay.holidays || [],
      });
      const data = res.data?.data;
      if (data?.id) {
        createdRecord = {
          ...ay,
          id: String(data.id),
          academicCode: data.academic_code || ay.academicCode || ay.id,
          termPattern: (data.term_pattern || ay.termPattern) as TermPattern,
          holidays: Array.isArray(data.holidays) ? data.holidays : ay.holidays,
        };
      }
    } catch (err: any) {
      if (err?.response) {
        console.error('Error adding academic year:', err);
        throw err;
      } else {
        console.warn('Server offline, saving locally');
      }
    }
    set((s) => {
      return {
        academicYears: [...s.academicYears, createdRecord],
        selectedYearId: createdRecord.isCurrent ? createdRecord.id : s.selectedYearId,
      };
    });
    try {
      await get().fetchAcademicData();
    } catch {}
    return createdRecord;
  },

  updateAcademicYear: async (id, updates) => {
    try {
      await api.put(`/admin/academic-years/${id}`, {
        academicCode: updates.academicCode,
        name: updates.name,
        startDate: updates.startDate,
        endDate: updates.endDate,
        isCurrent: updates.isCurrent,
        status: updates.status,
        termPattern: updates.termPattern,
        holidays: updates.holidays,
      });
    } catch (err: any) {
      if (err?.response) {
        console.error('Error updating academic year:', err);
        throw err;
      } else {
        console.warn('Server offline, updating locally');
      }
    }
    set((s) => ({
      academicYears: s.academicYears.map((ay) => {
        if (ay.id === id) {
          return { ...ay, ...updates };
        }
        if (updates.isCurrent && ay.id !== id) {
          return { ...ay, isCurrent: false };
        }
        return ay;
      }),
    }));
    try {
      await get().fetchAcademicData();
    } catch {}
  },

  transitionYearState: async (id, newState) => {
    const year = get().academicYears.find((y) => y.id === id);
    if (!year) return false;
    if (!validTransitions[year.status].includes(newState)) return false;
    
    const isCurrent = newState === 'Active';

    try {
      await api.put(`/admin/academic-years/${id}`, {
        academicCode: year.academicCode,
        name: year.name,
        startDate: year.startDate,
        endDate: year.endDate,
        status: newState,
        isCurrent,
        termPattern: year.termPattern,
        holidays: year.holidays,
      });
    } catch (err: any) {
      if (err?.response) {
        console.error('Error transitioning academic year state:', err);
        throw err;
      } else {
        console.warn('Server offline, transitioning locally');
      }
    }

    // If transitioning to Active, ensure only one active
    if (newState === 'Active') {
      set((s) => ({
        selectedYearId: id,
        academicYears: s.academicYears.map((ay) =>
          ay.id === id
            ? { ...ay, status: newState, isCurrent: true }
            : { ...ay, isCurrent: ay.status === 'Active' ? false : ay.isCurrent }
        ),
      }));
    } else {
      set((s) => ({
        academicYears: s.academicYears.map((ay) =>
          ay.id === id ? { ...ay, status: newState, isCurrent: newState !== 'Archived' ? ay.isCurrent : false } : ay
        ),
      }));
    }

    try {
      await get().fetchAcademicData();
    } catch {}
    return true;
  },

  deleteAcademicYear: async (id) => {
    try {
      await api.delete(`/admin/academic-years/${id}`);
    } catch (err: any) {
      if (err?.response) {
        console.error('Error deleting academic year:', err);
        throw err;
      } else {
        console.warn('Server offline, deleting locally');
      }
    }
    set((s) => {
      const year = s.academicYears.find((y) => y.id === id);
      if (year?.status !== 'Draft') return s;
      return { academicYears: s.academicYears.filter((ay) => ay.id !== id) };
    });
    try {
      await get().fetchAcademicData();
    } catch {}
  },

  addTerm: async (term) => {
    let created = term;
    try {
      const res = await api.post('/admin/terms', {
        academicYearId: term.academicYearId,
        termCode: term.termCode || term.id,
        name: term.name,
        sequence: term.sequence,
        startDate: term.startDate,
        endDate: term.endDate,
        status: term.status,
        isCurrent: term.isCurrent,
      });
      if (res.data?.data?.id) {
        created = {
          ...term,
          id: String(res.data.data.id),
          termCode: res.data.data.term_code || term.termCode || term.id,
        };
      }
    } catch (err: any) {
      if (err?.response) {
        console.error('Error adding term:', err);
        throw err;
      } else {
        console.warn('Server offline, saving term locally');
      }
    }
    set((s) => ({ terms: [...s.terms, created] }));
    try {
      await get().fetchAcademicData();
    } catch {}
  },
  updateTerm: async (id, updates) => {
    const existing = get().terms.find((t) => t.id === id);
    const effectiveStatus = updates.status || existing?.status;
    const effectiveIsCurrent =
      effectiveStatus === 'Closed'
        ? false
        : updates.isCurrent;
    const targetYearId = updates.academicYearId || existing?.academicYearId;

    try {
      await api.put(`/admin/terms/${id}`, {
        academicYearId: updates.academicYearId,
        termCode: updates.termCode,
        name: updates.name,
        sequence: updates.sequence,
        startDate: updates.startDate,
        endDate: updates.endDate,
        status: updates.status,
        isCurrent: effectiveIsCurrent,
      });
    } catch (err: any) {
      if (err?.response) {
        console.error('Error updating term:', err);
        throw err;
      } else {
        console.warn('Server offline, updating term locally');
      }
    }
    set((s) => ({
      terms: s.terms.map((t) => {
        if (t.id === id) {
          return {
            ...t,
            ...updates,
            ...(effectiveIsCurrent !== undefined ? { isCurrent: effectiveIsCurrent } : {}),
          };
        }
        if (effectiveIsCurrent === true && targetYearId && t.academicYearId === targetYearId) {
          return { ...t, isCurrent: false };
        }
        return t;
      }),
    }));
    try {
      await get().fetchAcademicData();
    } catch {}
  },
  transitionTermState: async (id, newState) => {
    const validTermTransitions: Record<Term['status'], Term['status'][]> = {
      Upcoming: ['Active'],
      Active: ['Closed'],
      Closed: [],
    };
    const term = get().terms.find((t) => t.id === id);
    if (!term) return false;
    if (!validTermTransitions[term.status]?.includes(newState)) return false;

    const nextIsCurrent = newState === 'Closed' ? false : term.isCurrent;
    try {
      await api.patch(`/admin/terms/${id}`, {
        status: newState,
        isCurrent: nextIsCurrent,
      });
    } catch (err: any) {
      if (err?.response) {
        console.error('Error transitioning term state:', err);
        throw err;
      } else {
        console.warn('Server offline, transitioning term locally');
      }
    }
    set((s) => ({
      terms: s.terms.map((t) =>
        t.id === id ? { ...t, status: newState, isCurrent: nextIsCurrent } : t
      ),
    }));
    try {
      await get().fetchAcademicData();
    } catch {}
    return true;
  },
  deleteTerm: async (id) => {
    try {
      await api.delete(`/admin/terms/${id}`);
    } catch (err: any) {
      if (err?.response) {
        console.error('Error deleting term:', err);
        throw err;
      } else {
        console.warn('Server offline, deleting term locally');
      }
    }
    set((s) => ({ terms: s.terms.filter((t) => t.id !== id) }));
    try {
      await get().fetchAcademicData();
    } catch {}
  },
  getTermsByYear: (yearId) => get().terms.filter((t) => t.academicYearId === yearId),

  addClassMaster: async (cm) => {
    let created = cm;
    try {
      const res = await api.post('/admin/class-masters', {
        name: cm.name,
        shortName: cm.shortName,
        sequence: cm.sequence,
        gradeLevel: cm.sequence,
        level: cm.level,
        isActive: cm.isActive,
      });
      if (res.data?.data?.id) {
        created = { ...cm, id: String(res.data.data.id) };
      }
    } catch (err: any) {
      if (err?.response) {
        console.error('Error adding class master:', err);
        throw err;
      } else {
        console.warn('Server offline, saving class master locally');
      }
    }
    set((s) => ({ classMasters: [...s.classMasters, created] }));
    try {
      await get().fetchAcademicData();
    } catch {}
  },
  updateClassMaster: async (id, updates) => {
    try {
      await api.put(`/admin/class-masters/${id}`, {
        name: updates.name,
        shortName: updates.shortName,
        sequence: updates.sequence,
        gradeLevel: updates.sequence,
        level: updates.level,
        isActive: updates.isActive,
      });
    } catch (err: any) {
      if (err?.response) {
        console.error('Error updating class master:', err);
        throw err;
      } else {
        console.warn('Server offline, updating class master locally');
      }
    }
    set((s) => ({ classMasters: s.classMasters.map((c) => c.id === id ? { ...c, ...updates } : c) }));
    try {
      await get().fetchAcademicData();
    } catch {}
  },
  deleteClassMaster: async (id) => {
    try {
      await api.delete(`/admin/class-masters/${id}`);
    } catch (err: any) {
      if (err?.response) {
        console.error('Error deleting class master:', err);
        throw err;
      } else {
        console.warn('Server offline, deleting class master locally');
      }
    }
    set((s) => ({ classMasters: s.classMasters.filter((c) => c.id !== id) }));
    try {
      await get().fetchAcademicData();
    } catch {}
  },

  addOffering: async (o) => {
    let created = o;
    try {
      const res = await api.post('/admin/class-year-offerings', {
        classMasterId: o.classMasterId,
        academicYearId: o.academicYearId,
        stream: o.stream || null,
        offeringCode: o.offeringCode || o.id,
        isActive: o.isActive,
      });
      if (res.data?.data?.id) {
        const row = res.data.data;
        created = {
          id: String(row.id),
          offeringCode: row.offering_code || o.offeringCode || o.id,
          classMasterId: String(row.class_master_id || o.classMasterId),
          academicYearId: String(row.academic_year_id || o.academicYearId),
          stream: row.stream || undefined,
          isActive: row.is_active !== undefined ? Boolean(row.is_active) : o.isActive,
        };
      }
    } catch (err: any) {
      if (err?.response) {
        console.error('Error adding offering:', err);
        throw err;
      } else {
        console.warn('Server offline, saving offering locally');
      }
    }
    set((s) => ({ classYearOfferings: [...s.classYearOfferings, created] }));
    try {
      await get().fetchAcademicData();
    } catch {}
  },
  updateOffering: async (id, updates) => {
    try {
      await api.put(`/admin/class-year-offerings/${id}`, {
        stream: updates.stream,
        isActive: updates.isActive,
      });
    } catch (err: any) {
      if (err?.response) {
        console.error('Error updating offering:', err);
        throw err;
      } else {
        console.warn('Server offline, updating offering locally');
      }
    }
    set((s) => ({ classYearOfferings: s.classYearOfferings.map((o) => o.id === id ? { ...o, ...updates } : o) }));
    try {
      await get().fetchAcademicData();
    } catch {}
  },
  deleteOffering: async (id) => {
    try {
      await api.delete(`/admin/class-year-offerings/${id}`);
    } catch (err: any) {
      if (err?.response) {
        console.error('Error deleting offering:', err);
        throw err;
      } else {
        console.warn('Server offline, deleting offering locally');
      }
    }
    set((s) => ({ classYearOfferings: s.classYearOfferings.filter((o) => o.id !== id) }));
    try {
      await get().fetchAcademicData();
    } catch {}
  },

  rollForwardOfferings: async (fromYearId, toYearId) => {
    try {
      const res = await api.post('/admin/class-year-offerings/roll-forward', {
        fromYearId,
        toYearId,
      });
      await get().fetchAcademicData();
      return {
        createdCount: Number(res.data?.createdCount ?? (Array.isArray(res.data?.data) ? res.data.data.length : 0)),
        skippedCount: Number(res.data?.skippedCount ?? 0),
      };
    } catch (err: any) {
      if (err?.response) {
        console.error('Error rolling forward offerings:', err);
        throw err;
      } else {
        console.warn('Server offline, rolling forward offerings locally');
      }
    }
    let createdCount = 0;
    set((s) => {
      const existing = s.classYearOfferings.filter((o) => o.academicYearId === fromYearId);
      const newOfferings = existing.map((o) => ({
        ...o,
        id: o.id.replace(fromYearId.slice(-4), toYearId.slice(-4)),
        academicYearId: toYearId,
      }));
      createdCount = newOfferings.length;
      return { classYearOfferings: [...s.classYearOfferings, ...newOfferings] };
    });
    return { createdCount, skippedCount: 0 };
  },

  getOfferingsByYear: (yearId) => get().classYearOfferings.filter((o) => o.academicYearId === yearId),

  addSection: async (s_) => {
    let created: Section = { ...s_ };
    try {
      const res = await api.post('/admin/sections', {
        classYearOfferingId: s_.classYearOfferingId,
        name: s_.name,
        capacity: s_.capacity,
        room: s_.room || null,
        classTeacherName: s_.classTeacherName || null,
      });
      const row = res.data?.data;
      if (row?.id) {
        created = {
          id: String(row.id),
          classYearOfferingId: String(row.class_year_offering_id || s_.classYearOfferingId),
          name: row.name || s_.name,
          capacity: Number(row.capacity ?? s_.capacity),
          enrolled: Number(row.enrolled_count ?? 0),
          classTeacherName: row.teacher_name || s_.classTeacherName || undefined,
          room: row.room || undefined,
        };
      }
    } catch (err: any) {
      if (err?.response) {
        console.error('Error adding section:', err);
        throw err;
      } else {
        console.warn('Server offline, saving section locally');
      }
    }
    set((s) => ({ sections: [...s.sections, created] }));
    try {
      await get().fetchAcademicData();
    } catch {}
  },
  updateSection: async (id, updates) => {
    try {
      await api.put(`/admin/sections/${id}`, {
        classYearOfferingId: updates.classYearOfferingId,
        name: updates.name,
        capacity: updates.capacity,
        room: updates.room,
        classTeacherName: updates.classTeacherName,
      });
    } catch (err: any) {
      if (err?.response) {
        console.error('Error updating section:', err);
        throw err;
      } else {
        console.warn('Server offline, updating section locally');
      }
    }
    set((s) => ({ sections: s.sections.map((sec) => sec.id === id ? { ...sec, ...updates } : sec) }));
    try {
      await get().fetchAcademicData();
    } catch {}
  },
  deleteSection: async (id) => {
    try {
      await api.delete(`/admin/sections/${id}`);
    } catch (err: any) {
      if (err?.response) {
        console.error('Error deleting section:', err);
        throw err;
      } else {
        console.warn('Server offline, deleting section locally');
      }
    }
    set((s) => ({ sections: s.sections.filter((sec) => sec.id !== id) }));
    try {
      await get().fetchAcademicData();
    } catch {}
  },
  getSectionsByOffering: (offeringId) => get().sections.filter((s) => s.classYearOfferingId === offeringId),

  addBoard: async (b) => {
    let created: Board = { ...b, id: b.id || `BRD-${Date.now()}` };
    try {
      const res = await api.post('/admin/boards', { code: b.code, name: b.name, isActive: b.isActive });
      const data = res.data?.data;
      if (data?.id) {
        created = { id: String(data.id), code: data.code, name: data.name, isActive: data.is_active !== false };
      }
    } catch (err: any) {
      if (err?.response) throw err;
      console.warn('Server offline, saving board locally');
    }
    set((s) => ({ boards: [...s.boards, created] }));
    return created;
  },
  updateBoard: async (id, updates) => {
    const existing = get().boards.find((b) => b.id === id);
    try {
      await api.put(`/admin/boards/${id}`, {
        code: updates.code ?? existing?.code,
        name: updates.name ?? existing?.name,
        isActive: updates.isActive ?? existing?.isActive,
      });
    } catch (err: any) {
      if (err?.response) throw err;
      console.warn('Server offline, updating board locally');
    }
    set((s) => ({ boards: s.boards.map((b) => b.id === id ? { ...b, ...updates } : b) }));
  },
  deleteBoard: async (id) => {
    try {
      await api.delete(`/admin/boards/${id}`);
    } catch (err: any) {
      if (err?.response) throw err;
      console.warn('Server offline, deleting board locally');
    }
    set((s) => ({ boards: s.boards.filter((b) => b.id !== id) }));
  },

  addCurriculum: async (c) => {
    let created: Curriculum = { ...c, id: c.id || `CUR-${Date.now()}` };
    try {
      const res = await api.post('/admin/curriculums', { boardId: c.boardId, name: c.name, version: c.version, isActive: c.isActive });
      const data = res.data?.data;
      if (data?.id) {
        created = { id: String(data.id), boardId: String(data.board_id), name: data.name, version: data.version, isActive: data.is_active !== false };
      }
    } catch (err: any) {
      if (err?.response) throw err;
      console.warn('Server offline, saving curriculum locally');
    }
    set((s) => ({ curriculums: [...s.curriculums, created] }));
    return created;
  },
  updateCurriculum: async (id, updates) => {
    const existing = get().curriculums.find((c) => c.id === id);
    try {
      await api.put(`/admin/curriculums/${id}`, {
        boardId: updates.boardId ?? existing?.boardId,
        name: updates.name ?? existing?.name,
        version: updates.version ?? existing?.version,
        isActive: updates.isActive ?? existing?.isActive,
      });
    } catch (err: any) {
      if (err?.response) throw err;
      console.warn('Server offline, updating curriculum locally');
    }
    set((s) => ({ curriculums: s.curriculums.map((c) => c.id === id ? { ...c, ...updates } : c) }));
  },
  deleteCurriculum: async (id) => {
    try {
      await api.delete(`/admin/curriculums/${id}`);
    } catch (err: any) {
      if (err?.response) throw err;
      console.warn('Server offline, deleting curriculum locally');
    }
    set((s) => ({ curriculums: s.curriculums.filter((c) => c.id !== id) }));
  },

  addSubjectGroup: async (sg) => {
    let created: SubjectGroup = { ...sg, id: sg.id || `SG-${Date.now()}` };
    try {
      const res = await api.post('/admin/subject-groups', {
        curriculumId: sg.curriculumId,
        name: sg.name,
        classification: sg.classification,
        maxSubjects: sg.maxSubjects,
        isActive: sg.isActive,
      });
      const data = res.data?.data;
      if (data?.id) {
        created = {
          id: String(data.id),
          curriculumId: String(data.curriculum_id),
          name: data.name,
          classification: (data.classification as SubjectType) || 'Core',
          maxSubjects: data.max_subjects !== null && data.max_subjects !== undefined ? Number(data.max_subjects) : undefined,
          isActive: data.is_active !== false,
        };
      }
    } catch (err: any) {
      if (err?.response) throw err;
      console.warn('Server offline, saving subject group locally');
    }
    set((s) => ({ subjectGroups: [...s.subjectGroups, created] }));
    return created;
  },
  updateSubjectGroup: async (id, updates) => {
    const existing = get().subjectGroups.find((sg) => sg.id === id);
    try {
      await api.put(`/admin/subject-groups/${id}`, {
        curriculumId: updates.curriculumId ?? existing?.curriculumId,
        name: updates.name ?? existing?.name,
        classification: updates.classification ?? existing?.classification,
        maxSubjects: updates.maxSubjects !== undefined ? updates.maxSubjects : existing?.maxSubjects,
        isActive: updates.isActive ?? existing?.isActive,
      });
    } catch (err: any) {
      if (err?.response) throw err;
      console.warn('Server offline, updating subject group locally');
    }
    set((s) => ({ subjectGroups: s.subjectGroups.map((sg) => sg.id === id ? { ...sg, ...updates } : sg) }));
  },
  deleteSubjectGroup: async (id) => {
    try {
      await api.delete(`/admin/subject-groups/${id}`);
    } catch (err: any) {
      if (err?.response) throw err;
      console.warn('Server offline, deleting subject group locally');
    }
    set((s) => ({ subjectGroups: s.subjectGroups.filter((sg) => sg.id !== id) }));
  },

  addSubject: async (sub) => {
    let created: SubjectMaster = { ...sub, id: sub.id || `SUB-${Date.now()}` };
    try {
      const res = await api.post('/academics/subjects', {
        code: sub.code,
        subjectCode: sub.code,
        name: sub.name,
        subjectGroupId: sub.subjectGroupId,
        type: sub.type,
        credits: sub.credits,
        language: sub.language,
        isElective: sub.type === 'Elective',
        isActive: sub.isActive,
      });
      const data = res.data?.data;
      if (data?.id) {
        created = {
          id: String(data.id),
          subjectGroupId: String(data.subject_group_id || sub.subjectGroupId || ''),
          name: data.name,
          code: data.code || data.subject_code,
          type: (data.type as SubjectType) || sub.type,
          credits: Number(data.credits ?? sub.credits),
          language: data.language || sub.language,
          isActive: data.is_active !== false,
        };
      }
    } catch (err: any) {
      if (err?.response) throw err;
      console.warn('Server offline, saving subject locally');
    }
    set((s) => ({ subjects: [...s.subjects, created] }));
    return created;
  },
  updateSubject: async (id, updates) => {
    const existing = get().subjects.find((sub) => sub.id === id);
    try {
      await api.put(`/academics/subjects/${id}`, {
        code: updates.code ?? existing?.code,
        subjectCode: updates.code ?? existing?.code,
        name: updates.name ?? existing?.name,
        subjectGroupId: updates.subjectGroupId ?? existing?.subjectGroupId,
        type: updates.type ?? existing?.type,
        credits: updates.credits ?? existing?.credits,
        language: updates.language ?? existing?.language,
        isElective: (updates.type ?? existing?.type) === 'Elective',
        isActive: updates.isActive ?? existing?.isActive,
      });
    } catch (err: any) {
      if (err?.response) throw err;
      console.warn('Server offline, updating subject locally');
    }
    set((s) => ({ subjects: s.subjects.map((sub) => sub.id === id ? { ...sub, ...updates } : sub) }));
  },
  deleteSubject: async (id) => {
    try {
      await api.delete(`/academics/subjects/${id}`);
    } catch (err: any) {
      if (err?.response) throw err;
      console.warn('Server offline, deleting subject locally');
    }
    set((s) => ({ subjects: s.subjects.filter((sub) => sub.id !== id) }));
  },

  addSubjectVersion: async (sv) => {
    let created: SubjectVersion = { ...sv, id: sv.id || `SV-${Date.now()}` };
    try {
      const res = await api.post('/admin/subject-versions', {
        subjectMasterId: sv.subjectMasterId,
        version: sv.version,
        name: sv.name,
        status: sv.status,
        isActive: sv.isActive,
      });
      const data = res.data?.data;
      if (data?.id) {
        created = {
          id: String(data.id),
          subjectMasterId: String(data.subject_master_id),
          version: data.version,
          name: data.name,
          status: (data.status as SubjectStatus) || 'Draft',
          isActive: data.is_active !== false,
        };
      }
    } catch (err: any) {
      if (err?.response) throw err;
      console.warn('Server offline, saving subject version locally');
    }
    set((s) => ({ subjectVersions: [...s.subjectVersions, created] }));
    return created;
  },
  updateSubjectVersion: async (id, updates) => {
    const existing = get().subjectVersions.find((sv) => sv.id === id);
    try {
      await api.put(`/admin/subject-versions/${id}`, {
        subjectMasterId: updates.subjectMasterId ?? existing?.subjectMasterId,
        version: updates.version ?? existing?.version,
        name: updates.name ?? existing?.name,
        status: updates.status ?? existing?.status,
        isActive: updates.isActive ?? existing?.isActive,
      });
    } catch (err: any) {
      if (err?.response) throw err;
      console.warn('Server offline, updating subject version locally');
    }
    set((s) => ({ subjectVersions: s.subjectVersions.map((sv) => sv.id === id ? { ...sv, ...updates } : sv) }));
  },
  deleteSubjectVersion: async (id) => {
    try {
      await api.delete(`/admin/subject-versions/${id}`);
    } catch (err: any) {
      if (err?.response) throw err;
      console.warn('Server offline, deleting subject version locally');
    }
    set((s) => ({ subjectVersions: s.subjectVersions.filter((sv) => sv.id !== id) }));
  },

  addSubjectMapping: async (m) => {
    let created: SubjectMapping = { ...m, id: m.id || `SM-${Date.now()}` };
    try {
      const res = await api.post('/admin/subject-mappings', {
        subjectId: m.subjectId,
        classYearOfferingId: m.classYearOfferingId,
        sectionId: m.sectionId,
        teacherId: m.teacherId,
        teacherName: m.teacherName,
      });
      const data = res.data?.data;
      if (data?.id) {
        created = {
          id: String(data.id),
          subjectId: String(data.subject_id),
          classYearOfferingId: String(data.class_year_offering_id),
          sectionId: data.section_id ? String(data.section_id) : undefined,
          teacherId: data.teacher_id ? String(data.teacher_id) : undefined,
          teacherName: data.teacher_name || undefined,
        };
      }
    } catch (err: any) {
      if (err?.response) throw err;
      console.warn('Server offline, saving subject mapping locally');
    }
    set((s) => ({ subjectMappings: [...s.subjectMappings, created] }));
    return created;
  },
  deleteSubjectMapping: async (id) => {
    try {
      await api.delete(`/admin/subject-mappings/${id}`);
    } catch (err: any) {
      if (err?.response) throw err;
      console.warn('Server offline, deleting subject mapping locally');
    }
    set((s) => ({ subjectMappings: s.subjectMappings.filter((m) => m.id !== id) }));
  },

  addEnrollment: async (e) => {
    try {
      await api.post('/admin/enrollment', {
        studentId: e.studentId,
        sectionId: e.sectionId,
        academicYearId: e.academicYearId || undefined,
        rollNumber: e.rollNumber || null,
      });
    } catch (err: any) {
      const message = err?.response?.data?.message || 'Unable to enroll student.';
      set({ enrollmentError: message });
      throw err;
    }
    await get().fetchAcademicData();
  },
  updateEnrollment: async (id, updates) => {
    try {
      const res = await api.put(`/admin/enrollment/${id}`, {
        status: updates.status,
        rollNumber: updates.rollNumber,
        exitDate: updates.exitDate,
        sectionId: updates.sectionId,
        reason: updates.reason,
        certificateNo: updates.certificateNo,
        destinationSchool: updates.destinationSchool,
        effectiveDate: updates.effectiveDate,
        targetOfferingId: updates.targetOfferingId,
        targetSectionId: updates.targetSectionId,
        targetAcademicYearId: updates.targetAcademicYearId,
      });
      await get().fetchAcademicData();
      return (res.data?.data as Enrollment) || null;
    } catch (err: any) {
      const message = err?.response?.data?.message || 'Unable to update enrollment.';
      set({ enrollmentError: message });
      throw err;
    }
  },
  getEnrollmentsBySection: (sectionId) => get().enrollments.filter((e) => e.sectionId === sectionId),

  bulkPromote: async (enrollmentIds, targetOfferingId, targetSectionId, options = {}) => {
    try {
      const res = await api.post('/admin/enrollment/bulk', {
        enrollmentIds,
        targetOfferingId,
        targetSectionId,
        effectiveDate: options.effectiveDate,
        targetAcademicYearId: options.targetAcademicYearId,
        allowSequenceOverride: options.allowSequenceOverride,
      });
      await get().fetchAcademicData();
      return {
        promoted: Number(res.data?.promoted || 0),
        skipped: Number(res.data?.skipped || 0),
        skippedDetails: Array.isArray(res.data?.skippedDetails) ? res.data.skippedDetails : [],
        targetOfferingId: res.data?.targetOfferingId,
        targetSectionId: res.data?.targetSectionId,
        targetAcademicYearId: res.data?.targetAcademicYearId,
        effectiveDate: res.data?.effectiveDate,
      };
    } catch (err: any) {
      const message = err?.response?.data?.message || 'Unable to promote students.';
      set({ enrollmentError: message });
      throw err;
    }
  },

  transferStudent: async (enrollmentId, newSectionId) => {
    try {
      await api.post(`/admin/enrollment/${enrollmentId}/transfer`, {
        targetSectionId: newSectionId,
      });
    } catch (err: any) {
      const message = err?.response?.data?.message || 'Unable to transfer student.';
      set({ enrollmentError: message });
      throw err;
    }
    await get().fetchAcademicData();
  },

  addTimetableEntry: (e) => set((s) => ({ timetable: [...s.timetable, e] })),
  updateTimetableEntry: (id, updates) => set((s) => ({ timetable: s.timetable.map((t) => t.id === id ? { ...t, ...updates } : t) })),
  deleteTimetableEntry: (id) => set((s) => ({ timetable: s.timetable.filter((t) => t.id !== id) })),

  saveAttendance: (records) => set((s) => {
    const newRecords = [...s.attendances];
    records.forEach(r => {
      const existingIdx = newRecords.findIndex(ex => ex.timetableEntryId === r.timetableEntryId && ex.studentId === r.studentId && ex.date === r.date);
      if (existingIdx >= 0) newRecords[existingIdx] = r;
      else newRecords.push(r);
    });
    return { attendances: newRecords };
  }),

  addExam: (e) => set((s) => ({ exams: [...s.exams, e] })),
  updateExam: (id, updates) => set((s) => ({ exams: s.exams.map((ex) => ex.id === id ? { ...ex, ...updates } : ex) })),
  deleteExam: (id) => set((s) => ({ exams: s.exams.filter((ex) => ex.id !== id) })),

  addExamPattern: (p) => set((s) => ({ examPatterns: [...s.examPatterns, p] })),
  updateExamPattern: (id, updates) => set((s) => ({ examPatterns: s.examPatterns.map((p) => p.id === id ? { ...p, ...updates } : p) })),
  deleteExamPattern: (id) => set((s) => ({ examPatterns: s.examPatterns.filter((p) => p.id !== id) })),

  addAssessmentComponent: (c) => set((s) => ({ assessmentComponents: [...s.assessmentComponents, c] })),
  updateAssessmentComponent: (id, updates) => set((s) => ({ assessmentComponents: s.assessmentComponents.map((c) => c.id === id ? { ...c, ...updates } : c) })),
  deleteAssessmentComponent: (id) => set((s) => ({ assessmentComponents: s.assessmentComponents.filter((c) => c.id !== id) })),

  saveMarks: (newMarks) => set((s) => {
    const updated = [...s.marks];
    newMarks.forEach(m => {
      const idx = updated.findIndex(ex => ex.examId === m.examId && ex.studentId === m.studentId && ex.subjectId === m.subjectId && ex.componentId === m.componentId);
      if (idx >= 0) updated[idx] = m;
      else updated.push(m);
    });
    return { marks: updated };
  }),

  calculateResults: (examId) => set((s) => {
    // Basic mock calculation for demonstration purposes
    const examMarks = s.marks.filter(m => m.examId === examId);
    const students = Array.from(new Set(examMarks.map(m => m.studentId)));
    const newResults: Result[] = [];
    
    students.forEach(studentId => {
      const stuMarks = examMarks.filter(m => m.studentId === studentId);
      const total = stuMarks.reduce((acc, curr) => acc + (curr.moderatedMarks ?? curr.marksObtained), 0);
      let grade = 'F';
      if (total >= 90) grade = 'A1';
      else if (total >= 80) grade = 'A2';
      else if (total >= 70) grade = 'B1';
      else if (total >= 60) grade = 'B2';
      else if (total >= 50) grade = 'C1';
      else if (total >= 40) grade = 'D';
      
      newResults.push({
        id: `RES-${examId}-${studentId}`,
        examId,
        studentId,
        totalMarks: total,
        percentage: total, // Simplified for mock
        grade,
      });
    });

    const filtered = s.results.filter(r => r.examId !== examId);
    return { results: [...filtered, ...newResults] };
  }),

  getClassMasterById: (id) => get().classMasters.find((c) => c.id === id),
  getYearById: (id) => get().academicYears.find((y) => y.id === id),
  isYearEditable: (id) => {
    const year = get().academicYears.find((y) => y.id === id);
    return year ? year.status !== 'Archived' : false;
  },
}));
