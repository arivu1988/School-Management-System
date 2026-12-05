import { create } from 'zustand';
import { api, normalizeApiError } from '../../../lib/axios';
import { downloadBlob, toStandardRoman } from '../constants';

// Store for the ID Card Management feature. All durable data lives in the
// backend; this store is a thin cache with no localStorage persistence so data
// can never leak between tenants or browser sessions.

export interface SchoolTheme {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  textColor: string;
  theme: 'modern-wave' | 'corporate-edge' | 'gradient-flow' | 'playful-bubbles' | 'classic-stripe' | 'default';
}

export interface ChennaiSchool {
  id: string;
  name: string;
  shortName: string;
  address: string;
  board: string;
  logoUrl: string;
  logoInitials: string;
  theme: SchoolTheme;
  established: number;
  phone: string;
  email: string;
}

export interface SchoolClass {
  id: string;
  schoolId: string;
  standard: string;
  section: string;
  label: string;
  classTeacher: string;
  room: string;
  studentCount: number;
}

export interface TemplateElement {
  id: string;
  type: 'text' | 'image' | 'shape' | 'qrcode' | 'barcode';
  x: number;
  y: number;
  width: number;
  height: number;
  content?: string;
  style?: Record<string, any>;
}

export interface IDCardTemplate {
  id: string;
  name: string;
  scope: 'Global' | 'Campus' | 'Grade' | 'Staff' | 'Visitor';
  scopeValue?: string;
  schoolId?: string;
  classId?: string;
  status: 'Draft' | 'Published' | 'Archived';
  version: number;
  elements: TemplateElement[];
  backElements?: TemplateElement[];
  width: number;
  height: number;
  orientation: 'landscape' | 'portrait';
  hasBackSide?: boolean;
  cardStyle?: {
    backgroundColor?: string;
    borderColor?: string;
    borderWidth?: number;
    borderRadius?: number;
    backgroundImage?: string;
    theme?: 'default' | 'modern-wave' | 'corporate-edge' | 'gradient-flow' | 'playful-bubbles' | 'classic-stripe';
    primaryColor?: string;
    secondaryColor?: string;
    accentColor?: string;
    watermark?: string;
    securityPattern?: 'none' | 'dots' | 'lines' | 'guilloche';
  };
  expiryMonths?: number;
  createdAt: string;
  updatedAt: string;
}

export interface PrintBatch {
  id: string;
  templateId: string;
  templateName?: string;
  templateVersion: number;
  printedBy: string;
  printedAt: string;
  studentCount: number;
  status: 'Completed' | 'Failed' | 'Pending';
  schoolId?: string;
  classId?: string;
  exportFormat?: 'PDF' | 'PNG' | 'Excel';
  notes?: string;
}

export type CardStatus = 'Active' | 'Expired' | 'Lost' | 'Revoked' | 'Reissued';

export interface IssuedCard {
  id: string;
  studentId: string;
  studentCode?: string;
  studentName: string;
  studentClass: string;
  className?: string;
  sectionName?: string;
  schoolId: string;
  templateId: string;
  templateName?: string;
  templateVersion?: number;
  batchId: string;
  issuedAt: string;
  expiresAt: string | null;
  status: CardStatus;
  cardNumber: string;
  reprints: number;
  lastActivityAt?: string;
  photo?: string;
  rollNumber?: string;
  admissionNumber?: string;
  exportFormat?: 'PDF' | 'PNG' | 'Excel';
}

export interface RosterStudent {
  id: string;
  name: string;
  class: string;
  standard: string;
  section: string;
  school: string;
  schoolShort: string;
  schoolId: string;
  classId: string;
  photo: string;
  qr_code: string;
  blood_group: string;
  rollNumber: string;
  dob: string;
  parentPhone: string;
  admissionNo: string;
  busRoute: string;
  houseColor: string;
  guardianName?: string;
  house?: string;
  studentCode?: string;
  sectionId?: string;
  className?: string;
}

export interface BulkIssueInput {
  templateId: string;
  studentIds: string[];
  exportFormat: 'PDF' | 'PNG' | 'Excel';
  sectionId?: string;
  notes?: string;
}

export interface BulkIssueResult {
  batch: PrintBatch;
  cards: IssuedCard[];
}

export interface BulkUploadStudent {
  row: number;
  admissionNo: string;
  studentCode?: string;
  firstName: string;
  lastName: string;
  name: string;
  standard: string;
  standardGrade?: number | null;
  section: string;
  rollNumber: string;
  dob: string;
  gender: string;
  bloodGroup: string;
  guardianName: string;
  parentPhone: string;
  email: string;
  address: string;
  city: string;
  house: string;
  busRoute: string;
  photoUrl: string;
  photoFileName?: string;
  admissionDate?: string | null;
  nationalId?: string;
}

export interface BulkValidationError {
  row: number;
  column: string;
  value: string;
  code: string;
  message: string;
}

export interface BulkDuplicateGroup {
  column: string;
  value: string;
  rows: number[];
  message: string;
}

export interface BulkWarning {
  message: string;
  rows?: number[];
}

export interface BulkValidationSummary {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  errorCount: number;
  duplicateGroups: number;
  warningCount: number;
}

export interface BulkValidationResult {
  ok: boolean;
  message: string;
  fileError?: string | null;
  summary: BulkValidationSummary;
  students: BulkUploadStudent[];
  errors: BulkValidationError[];
  duplicates: BulkDuplicateGroup[];
  warnings: BulkWarning[];
  standard?: string;
  section?: string | null;
}

export interface BulkImportResult {
  batch: PrintBatch;
  cards: IssuedCard[];
  students: RosterStudent[];
  warnings: BulkWarning[];
}

export interface BulkUploadState {
  isOpen: boolean;
  step: 1 | 2 | 3 | 4;
  file: File | null;
  validation: BulkValidationResult | null;
  isValidating: boolean;
  isImporting: boolean;
  selectedTemplateId: string | null;
  result: BulkImportResult | null;
  error: string | null;
}

export interface IDCardState {
  templates: IDCardTemplate[];
  printBatches: PrintBatch[];
  issuedCards: IssuedCard[];
  roster: RosterStudent[];
  school: ChennaiSchool | null;
  classes: SchoolClass[];
  selectedSchoolId: string | null;
  selectedClassId: string | null;
  selectedStandard: string | null;
  selectedSection: string | null;
  bulkUpload: BulkUploadState;
  isLoading: boolean;
  error: string | null;
  fetchCards: () => Promise<void>;
  setSelectedSchool: (id: string | null) => void;
  setSelectedClass: (id: string | null) => void;
  setSelectedStandard: (standard: string | null) => void;
  setSelectedSection: (section: string | null) => void;
  openBulkUpload: () => void;
  closeBulkUpload: () => void;
  setBulkStep: (step: 1 | 2 | 3 | 4) => void;
  setBulkFile: (file: File | null) => void;
  resetBulkUpload: () => void;
  downloadBulkTemplate: (standard: string, section?: string | null) => Promise<void>;
  downloadBulkSample: (standard: string, section?: string | null) => Promise<void>;
  validateBulkFile: (file: File, standard: string, section?: string | null) => Promise<BulkValidationResult>;
  importBulkUpload: (input: {
    file: File;
    standard: string;
    section?: string | null;
    templateId: string;
    exportFormat: 'PDF' | 'PNG';
  }) => Promise<BulkImportResult>;
  createStarterTemplate: () => Promise<IDCardTemplate | null>;
  addTemplate: (template: Partial<IDCardTemplate>) => Promise<IDCardTemplate | null>;
  updateTemplate: (id: string, template: Partial<IDCardTemplate>) => Promise<IDCardTemplate | null>;
  deleteTemplate: (id: string) => Promise<boolean>;
  publishTemplate: (id: string) => Promise<IDCardTemplate | null>;
  archiveTemplate: (id: string) => Promise<IDCardTemplate | null>;
  duplicateTemplate: (id: string) => Promise<IDCardTemplate | null>;
  bulkIssue: (input: BulkIssueInput) => Promise<BulkIssueResult>;
  updateCardStatus: (cardId: string, status: CardStatus, reason?: string) => Promise<IssuedCard | null>;
  reprintCard: (cardId: string) => Promise<IssuedCard | null>;
  uploadStudentPhoto: (studentId: string, file: File) => Promise<string | null>;
  clearError: () => void;
}

const AVATAR_COLORS = ['d1e7f9', 'fce8d5', 'd5f5e3', 'fde8e8', 'e8d5fc', 'fdf5d5'];

function avatarFor(name: string, index = 0) {
  const background = AVATAR_COLORS[index % AVATAR_COLORS.length];
  const initials =
    String(name || 'Student')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('') || 'S';
  // A local SVG avoids CORS problems when html2canvas exports the card.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" rx="8" fill="#${background}"/><text x="64" y="78" font-family="Arial, Helvetica, sans-serif" font-size="46" font-weight="700" fill="#1d4ed8" text-anchor="middle">${initials}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function mapTemplate(row: any): IDCardTemplate {
  return {
    id: row.id,
    name: row.name,
    scope: row.scope,
    scopeValue: row.scopeValue ?? row.scope_value ?? undefined,
    schoolId: row.schoolId ?? row.school_id ?? undefined,
    classId: row.classId ?? row.class_id ?? undefined,
    status: row.status,
    version: Number(row.version) || 1,
    elements: Array.isArray(row.elements) ? row.elements : [],
    backElements: Array.isArray(row.backElements ?? row.back_elements) ? (row.backElements ?? row.back_elements) : [],
    width: Number(row.width) || 324,
    height: Number(row.height) || 204,
    orientation: row.orientation || 'landscape',
    hasBackSide: Boolean(row.hasBackSide ?? row.has_back_side),
    cardStyle: row.cardStyle ?? row.card_style ?? {},
    expiryMonths: Number(row.expiryMonths ?? row.expiry_months ?? 12),
    createdAt: row.createdAt ?? row.created_at,
    updatedAt: row.updatedAt ?? row.updated_at,
  };
}

function mapBatch(row: any): PrintBatch {
  return {
    id: row.id,
    templateId: row.templateId ?? row.template_id,
    templateName: row.templateName ?? row.template_name ?? undefined,
    templateVersion: Number(row.templateVersion ?? row.template_version) || 1,
    printedBy: row.printedBy ?? row.printed_by ?? 'Admin User',
    printedAt: row.printedAt ?? row.printed_at,
    studentCount: Number(row.studentCount ?? row.student_count) || 0,
    status: row.status,
    schoolId: row.schoolId ?? row.school_id ?? undefined,
    classId: row.classId ?? row.class_id ?? undefined,
    exportFormat: row.exportFormat ?? row.export_format ?? undefined,
    notes: row.notes ?? undefined,
  };
}

function mapIssuedCard(row: any): IssuedCard {
  return {
    id: row.id,
    studentId: row.studentId ?? row.student_id,
    studentCode: row.studentCode ?? row.student_code ?? undefined,
    studentName: (row.studentName ?? row.student_name ??
      `${row.first_name || ''} ${row.last_name || ''}`.trim()) || 'Student',
    studentClass: row.studentClass ?? row.student_class ??
      `${row.class_name || row.className || 'Class'} - ${row.section_name || row.sectionName || 'A'}`,
    className: row.className ?? row.class_name ?? undefined,
    sectionName: row.sectionName ?? row.section_name ?? undefined,
    schoolId: row.schoolId ?? row.school_id ?? row.tenant_id ?? '',
    templateId: row.templateId ?? row.template_id,
    templateName: row.templateName ?? row.template_name ?? undefined,
    templateVersion: row.templateVersion ?? row.template_version ?? undefined,
    batchId: row.batchId ?? row.batch_id ?? '',
    issuedAt: row.issuedAt ?? row.issued_at,
    expiresAt: row.expiresAt ?? row.expires_at ?? null,
    status: row.status,
    cardNumber: row.cardNumber ?? row.card_number,
    reprints: Number(row.reprints) || 0,
    lastActivityAt: row.lastActivityAt ?? row.last_activity_at ?? undefined,
    photo: row.photo ?? row.avatar_url ?? undefined,
    rollNumber: row.rollNumber ?? row.roll_number ?? undefined,
    admissionNumber: row.admissionNumber ?? row.admission_number ?? undefined,
    exportFormat: row.exportFormat ?? row.export_format ?? undefined,
  };
}

function mapSchool(row: any): ChennaiSchool {
  return {
    id: row.id,
    name: row.name,
    shortName: row.shortName || row.short_name || 'SCH',
    address: row.address || '',
    board: row.board || 'CBSE',
    logoUrl: row.logoUrl || row.logo_url || '',
    logoInitials: row.logoInitials || row.logo_initials || 'SCH',
    theme: row.theme || {
      primaryColor: '#1e3a5f',
      secondaryColor: '#c8a951',
      accentColor: '#f8fafc',
      textColor: '#ffffff',
      theme: 'corporate-edge',
    },
    established: Number(row.established) || new Date().getFullYear(),
    phone: row.phone || '',
    email: row.email || '',
  };
}

function mapClasses(sectionRows: any[], schoolId: string): SchoolClass[] {
  return (Array.isArray(sectionRows) ? sectionRows : []).map((section) => {
    const rawStandard = section.class_name || section.className || 'Class';
    const standard = toStandardRoman(rawStandard) || rawStandard;
    const sectionName = section.name || 'A';
    return {
      id: section.id,
      schoolId,
      standard,
      section: sectionName,
      label: `${standard} - Section ${sectionName}`,
      classTeacher: section.teacher_name || section.teacherName || '',
      room: section.room || '',
      studentCount: Number(section.enrolled_count ?? section.enrolledCount) || 0,
    };
  });
}

function mapRoster(row: any, school: ChennaiSchool | null, index: number): RosterStudent {
  const className = row.class_name || row.className || 'Class';
  const sectionName = row.section || row.section_name || row.sectionName || 'A';
  const name = `${row.first_name || ''} ${row.last_name || ''}`.trim() || 'Student';
  return {
    id: row.id,
    name,
    class: `${className} - ${sectionName}`,
    standard: toStandardRoman(className) || className,
    section: sectionName,
    school: school?.name || '',
    schoolShort: school?.shortName || '',
    schoolId: school?.id || '',
    classId: row.section_id || row.class_id || '',
    photo: row.avatar_url || avatarFor(name, index),
    qr_code: row.student_id || row.id,
    blood_group: row.blood_group || '',
    rollNumber: row.roll_number || '',
    dob: row.date_of_birth ? String(row.date_of_birth).slice(0, 10) : '',
    parentPhone: row.emergency_contact_phone || row.phone || '',
    admissionNo: row.admission_number || row.student_id || '',
    busRoute: row.bus_route || '',
    houseColor: row.house || '',
    guardianName: row.guardian_name || '',
    house: row.house || '',
    studentCode: row.student_id || undefined,
    sectionId: row.section_id || undefined,
    className,
  };
}

async function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Unable to read the selected photo.'));
    reader.readAsDataURL(file);
  });
}

function normalizeImportedStudent(row: any, school: ChennaiSchool | null): RosterStudent {
  const name =
    row?.name ||
    `${row?.firstName || row?.first_name || ''} ${row?.lastName || row?.last_name || ''}`.trim() ||
    'Student';
  const standard = toStandardRoman(row?.standard || row?.className || row?.class_name || '') || '';
  const section = row?.section || 'A';
  const className = row?.className || row?.class_name || (standard ? `Class ${standard}` : 'Class');
  const photo = row?.photo || row?.avatar_url || avatarFor(name, name.length);
  return {
    id: row?.id || row?.studentId,
    name,
    class: row?.class || `${className} - ${section}`,
    standard,
    section,
    school: school?.name || '',
    schoolShort: school?.shortName || '',
    schoolId: school?.id || '',
    classId: row?.classId || row?.class_id || row?.sectionId || row?.section_id || '',
    photo,
    qr_code: row?.qr_code || row?.studentCode || row?.student_id || row?.id,
    blood_group: row?.bloodGroup || row?.blood_group || '',
    rollNumber: row?.rollNumber || row?.roll_number || '',
    dob: row?.dob || row?.date_of_birth || '',
    parentPhone: row?.parentPhone || row?.emergency_contact_phone || row?.phone || '',
    admissionNo: row?.admissionNo || row?.admissionNumber || row?.admission_number || '',
    busRoute: row?.busRoute || row?.bus_route || '',
    houseColor: row?.houseColor || row?.house || '',
    guardianName: row?.guardianName || row?.guardian_name || '',
    house: row?.house || row?.houseColor || '',
    studentCode: row?.studentCode || row?.student_id || undefined,
    sectionId: row?.sectionId || row?.section_id || undefined,
    className,
  };
}

export const useIDCardStore = create<IDCardState>((set, get) => ({
  templates: [],
  printBatches: [],
  issuedCards: [],
  roster: [],
  school: null,
  classes: [],
  selectedSchoolId: null,
  selectedClassId: null,
  selectedStandard: null,
  selectedSection: null,
  bulkUpload: {
    isOpen: false,
    step: 1,
    file: null,
    validation: null,
    isValidating: false,
    isImporting: false,
    selectedTemplateId: null,
    result: null,
    error: null,
  },
  isLoading: false,
  error: null,

  fetchCards: async () => {
    set({ isLoading: true, error: null });
    try {
      const [templatesRes, batchesRes, cardsRes, brandingRes, sectionsRes, rosterRes] = await Promise.all([
        api.get('/admin/id-card-templates'),
        api.get('/admin/id-cards/batches'),
        api.get('/admin/id-cards/issued', { params: { limit: 1000 } }),
        api.get('/admin/id-card-branding'),
        api.get('/admin/sections'),
        api.get('/admin/id-cards', { params: { limit: 500 } }),
      ]);

      const school = mapSchool(brandingRes.data?.data || brandingRes.data?.school || {});
      const classes = mapClasses(sectionsRes.data?.data || sectionsRes.data?.sections || [], school.id);
      const templates = (templatesRes.data?.data || []).map(mapTemplate);
      const printBatches = (batchesRes.data?.data || []).map(mapBatch);
      const issuedCards = (cardsRes.data?.data || []).map(mapIssuedCard);
      const rosterRows = rosterRes.data?.data || [];
      const roster = rosterRows.map((row: any, index: number) => mapRoster(row, school, index));

      set((state) => ({
        templates,
        printBatches,
        issuedCards,
        roster,
        school,
        classes,
        selectedSchoolId: state.selectedSchoolId || school.id,
        isLoading: false,
        error: null,
      }));
    } catch (error) {
      set({ isLoading: false, error: normalizeApiError(error).message });
    }
  },

  setSelectedSchool: (id) =>
    set({ selectedSchoolId: id, selectedClassId: null, selectedStandard: null, selectedSection: null }),
  setSelectedClass: (id) => set({ selectedClassId: id }),
  setSelectedStandard: (standard) =>
    set({ selectedStandard: standard, selectedClassId: null, selectedSection: null }),
  setSelectedSection: (section) => set({ selectedSection: section, selectedClassId: null }),
  clearError: () => set({ error: null }),

  openBulkUpload: () =>
    set((state) => ({
      bulkUpload: { ...state.bulkUpload, isOpen: true, step: 1, error: null },
    })),
  closeBulkUpload: () =>
    set((state) => ({
      bulkUpload: { ...state.bulkUpload, isOpen: false, error: null },
    })),
  setBulkStep: (step) =>
    set((state) => ({ bulkUpload: { ...state.bulkUpload, step, error: null } })),
  setBulkFile: (file) =>
    set((state) => ({
      bulkUpload: { ...state.bulkUpload, file, validation: null, error: null },
    })),
  resetBulkUpload: () =>
    set({
      bulkUpload: {
        isOpen: false,
        step: 1,
        file: null,
        validation: null,
        isValidating: false,
        isImporting: false,
        selectedTemplateId: null,
        result: null,
        error: null,
      },
    }),

  downloadBulkTemplate: async (standard, section) => {
    try {
      const res = await api.get('/admin/id-cards/bulk-upload/template', {
        params: { standard, section: section || undefined },
        responseType: 'blob',
      });
      const suffix = section ? `_${String(section).toUpperCase()}` : '';
      downloadBlob(
        new Blob([res.data], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
        `ID_Card_Students_Class_${standard}${suffix}.xlsx`
      );
    } catch (error) {
      set({ error: normalizeApiError(error).message });
      throw error;
    }
  },

  downloadBulkSample: async (standard, section) => {
    try {
      const res = await api.get('/admin/id-cards/bulk-upload/sample', {
        params: { standard, section: section || undefined },
        responseType: 'blob',
      });
      const suffix = section ? `_${String(section).toUpperCase()}` : '';
      downloadBlob(
        new Blob([res.data], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
        `ID_Card_Students_Sample_Class_${standard}${suffix}.xlsx`
      );
    } catch (error) {
      set({ error: normalizeApiError(error).message });
      throw error;
    }
  },

  validateBulkFile: async (file, standard, section) => {
    set((state) => ({
      bulkUpload: {
        ...state.bulkUpload,
        isValidating: true,
        file,
        error: null,
        validation: null,
      },
    }));
    const formData = new FormData();
    formData.append('file', file);
    formData.append('standard', standard);
    if (section) formData.append('section', section);

    try {
      const res = await api.post('/admin/id-cards/bulk-upload/validate', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const payload = res.data?.details || res.data || {};
      const validation: BulkValidationResult = {
        ok: true,
        message: res.data?.message || 'Validation passed.',
        summary: payload.summary || {
          totalRows: 0,
          validRows: 0,
          invalidRows: 0,
          errorCount: 0,
          duplicateGroups: 0,
          warningCount: 0,
        },
        students: payload.students || [],
        errors: payload.errors || [],
        duplicates: payload.duplicates || [],
        warnings: payload.warnings || [],
        standard: payload.standard || standard,
        section: payload.section ?? section ?? null,
      };
      set((state) => ({
        bulkUpload: { ...state.bulkUpload, isValidating: false, validation, error: null },
      }));
      return validation;
    } catch (error) {
      const normalized = normalizeApiError(error);
      const payload: any = normalized.details || {};
      const validation: BulkValidationResult = {
        ok: false,
        message: normalized.message,
        fileError: payload.fileError || (payload.summary ? null : normalized.message),
        summary: payload.summary || {
          totalRows: 0,
          validRows: 0,
          invalidRows: 0,
          errorCount: payload.errors?.length || 0,
          duplicateGroups: payload.duplicates?.length || 0,
          warningCount: payload.warnings?.length || 0,
        },
        students: payload.students || [],
        errors: payload.errors || [],
        duplicates: payload.duplicates || [],
        warnings: payload.warnings || [],
        standard: payload.standard || standard,
        section: payload.section ?? section ?? null,
      };
      set((state) => ({
        bulkUpload: {
          ...state.bulkUpload,
          isValidating: false,
          validation,
          error: normalized.message,
        },
      }));
      return validation;
    }
  },

  importBulkUpload: async ({ file, standard, section, templateId, exportFormat }) => {
    set((state) => ({
      bulkUpload: { ...state.bulkUpload, isImporting: true, error: null },
    }));
    const formData = new FormData();
    formData.append('file', file);
    formData.append('standard', standard);
    if (section) formData.append('section', section);
    formData.append('templateId', templateId);
    formData.append('exportFormat', exportFormat);

    try {
      const res = await api.post('/admin/id-cards/bulk-upload/import', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const batch = mapBatch(res.data?.batch);
      const cards = (res.data?.cards || []).map(mapIssuedCard);
      const students = (res.data?.students || []).map((row: any) =>
        normalizeImportedStudent(row, get().school)
      );
      const result: BulkImportResult = {
        batch,
        cards,
        students,
        warnings: res.data?.warnings || [],
      };
      set((state) => ({
        bulkUpload: {
          ...state.bulkUpload,
          isImporting: false,
          step: 4,
          result,
          error: null,
        },
        printBatches: [batch, ...state.printBatches],
        issuedCards: [...cards, ...state.issuedCards],
        roster: [...students, ...state.roster],
      }));
      // Refresh from the server so counts, classes and tracker stay accurate.
      void get().fetchCards();
      return result;
    } catch (error) {
      set((state) => ({
        bulkUpload: {
          ...state.bulkUpload,
          isImporting: false,
          error: normalizeApiError(error).message,
        },
      }));
      throw error;
    }
  },

  createStarterTemplate: async () => {
    try {
      const res = await api.post('/admin/id-card-templates/starter');
      const created = mapTemplate(res.data?.data || res.data?.template);
      if (!created?.id) return null;
      set((state) => {
        const exists = state.templates.some((item) => item.id === created.id);
        return {
          templates: exists
            ? state.templates.map((item) => (item.id === created.id ? created : item))
            : [created, ...state.templates],
        };
      });
      return created;
    } catch (error) {
      set({ error: normalizeApiError(error).message });
      throw error;
    }
  },

  addTemplate: async (template) => {
    try {
      const res = await api.post('/admin/id-card-templates', template);
      const created = mapTemplate(res.data?.data || res.data?.template);
      set((state) => ({ templates: [created, ...state.templates] }));
      return created;
    } catch (error) {
      set({ error: normalizeApiError(error).message });
      throw error;
    }
  },

  updateTemplate: async (id, template) => {
    try {
      const res = await api.put(`/admin/id-card-templates/${id}`, template);
      const saved = mapTemplate(res.data?.data || res.data?.template);
      set((state) => {
        const exists = state.templates.some((item) => item.id === saved.id);
        return {
          templates: exists
            ? state.templates.map((item) => (item.id === saved.id ? saved : item))
            : [saved, ...state.templates],
        };
      });
      return saved;
    } catch (error) {
      set({ error: normalizeApiError(error).message });
      throw error;
    }
  },

  deleteTemplate: async (id) => {
    try {
      await api.delete(`/admin/id-card-templates/${id}`);
      set((state) => ({ templates: state.templates.filter((item) => item.id !== id) }));
      return true;
    } catch (error) {
      set({ error: normalizeApiError(error).message });
      throw error;
    }
  },

  publishTemplate: async (id) => {
    try {
      const res = await api.post(`/admin/id-card-templates/${id}/publish`);
      const published = mapTemplate(res.data?.data || res.data?.template);
      set((state) => ({
        templates: state.templates.map((item) => {
          if (item.id === published.id) return published;
          const sameFamily =
            item.scope === published.scope &&
            item.name.toLowerCase() === published.name.toLowerCase() &&
            (item.scopeValue || '') === (published.scopeValue || '');
          return sameFamily && item.status === 'Published'
            ? { ...item, status: 'Archived' as const }
            : item;
        }),
      }));
      return published;
    } catch (error) {
      set({ error: normalizeApiError(error).message });
      throw error;
    }
  },

  archiveTemplate: async (id) => {
    try {
      const res = await api.post(`/admin/id-card-templates/${id}/archive`);
      const archived = mapTemplate(res.data?.data || res.data?.template);
      set((state) => ({
        templates: state.templates.map((item) => (item.id === archived.id ? archived : item)),
      }));
      return archived;
    } catch (error) {
      set({ error: normalizeApiError(error).message });
      throw error;
    }
  },

  duplicateTemplate: async (id) => {
    try {
      const res = await api.post(`/admin/id-card-templates/${id}/duplicate`);
      const created = mapTemplate(res.data?.data || res.data?.template);
      set((state) => ({ templates: [created, ...state.templates] }));
      return created;
    } catch (error) {
      set({ error: normalizeApiError(error).message });
      throw error;
    }
  },

  bulkIssue: async (input) => {
    try {
      const res = await api.post('/admin/id-cards/bulk-issue', input);
      const batch = mapBatch(res.data?.batch || res.data?.data?.batch);
      const cards = (res.data?.cards || res.data?.data?.cards || []).map(mapIssuedCard);
      const issuedStudentIds = new Set(cards.map((card: IssuedCard) => card.studentId));
      set((state) => ({
        printBatches: [batch, ...state.printBatches],
        issuedCards: [
          ...cards,
          ...state.issuedCards.map((card) =>
            issuedStudentIds.has(card.studentId) && card.status === 'Active'
              ? { ...card, status: 'Reissued' as CardStatus }
              : card
          ),
        ],
      }));
      return { batch, cards };
    } catch (error) {
      set({ error: normalizeApiError(error).message });
      throw error;
    }
  },

  updateCardStatus: async (cardId, status, reason) => {
    try {
      const res = await api.post(`/admin/id-cards/${cardId}/status`, { status, reason });
      const updated = mapIssuedCard(res.data?.data || res.data?.card);
      set((state) => ({
        issuedCards: state.issuedCards.map((card) => (card.id === updated.id ? updated : card)),
      }));
      return updated;
    } catch (error) {
      set({ error: normalizeApiError(error).message });
      throw error;
    }
  },

  reprintCard: async (cardId) => {
    try {
      const res = await api.post(`/admin/id-cards/${cardId}/reprint`);
      const updated = mapIssuedCard(res.data?.data || res.data?.card);
      set((state) => ({
        issuedCards: state.issuedCards.map((card) => (card.id === updated.id ? updated : card)),
      }));
      return updated;
    } catch (error) {
      set({ error: normalizeApiError(error).message });
      throw error;
    }
  },

  uploadStudentPhoto: async (studentId, file) => {
    if (!file.type.startsWith('image/')) {
      throw new Error('Please choose a JPEG, PNG, or WebP image.');
    }
    if (file.size > 2 * 1024 * 1024) {
      throw new Error('Photo must be 2 MB or smaller.');
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await api.post(`/admin/id-cards/students/${studentId}/photo`, { dataUrl });
      const avatarUrl = res.data?.avatarUrl;
      if (avatarUrl) {
        set((state) => ({
          roster: state.roster.map((student) =>
            student.id === studentId ? { ...student, photo: avatarUrl } : student
          ),
          issuedCards: state.issuedCards.map((card) =>
            card.studentId === studentId ? { ...card, photo: avatarUrl } : card
          ),
        }));
      }
      return avatarUrl || null;
    } catch (error) {
      set({ error: normalizeApiError(error).message });
      throw error;
    }
  },
}));

// Legacy exports kept so older screens/tests that imported the mock data do not
// crash. The live UI no longer uses them.
export const CHENNAI_SCHOOLS: ChennaiSchool[] = [];
export const SCHOOL_CLASSES: SchoolClass[] = [];
export const generateStudentsForClass = (): RosterStudent[] => [];
