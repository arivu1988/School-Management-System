// Canonical standards and bulk-upload metadata for the ID card module.

export interface StandardOption {
  roman: string;
  grade: number;
  label: string;
  group: string;
}

export const STANDARDS: StandardOption[] = [
  { roman: 'I', grade: 1, group: 'Primary', label: 'Class I — 1st Standard' },
  { roman: 'II', grade: 2, group: 'Primary', label: 'Class II — 2nd Standard' },
  { roman: 'III', grade: 3, group: 'Primary', label: 'Class III — 3rd Standard' },
  { roman: 'IV', grade: 4, group: 'Primary', label: 'Class IV — 4th Standard' },
  { roman: 'V', grade: 5, group: 'Primary', label: 'Class V — 5th Standard' },
  { roman: 'VI', grade: 6, group: 'Middle', label: 'Class VI — 6th Standard' },
  { roman: 'VII', grade: 7, group: 'Middle', label: 'Class VII — 7th Standard' },
  { roman: 'VIII', grade: 8, group: 'Middle', label: 'Class VIII — 8th Standard' },
  { roman: 'IX', grade: 9, group: 'High School', label: 'Class IX — 9th Standard' },
  { roman: 'X', grade: 10, group: 'High School', label: 'Class X — 10th Standard' },
  { roman: 'XI', grade: 11, group: 'Higher Secondary', label: 'Class XI — 11th Standard' },
  { roman: 'XII', grade: 12, group: 'Higher Secondary', label: 'Class XII — 12th Standard' },
];

export const STANDARD_GROUPS = ['Primary', 'Middle', 'High School', 'Higher Secondary'];

export const BULK_UPLOAD_LIMITS = {
  maxRows: 500,
  maxSizeMb: 5,
};

export interface BulkColumnDefinition {
  key: string;
  label: string;
  required: boolean;
  example: string;
  note: string;
}

export const BULK_UPLOAD_COLUMNS: BulkColumnDefinition[] = [
  { key: 'admissionNo', label: 'Admission No', required: true, example: 'ADM-2026-0001', note: 'Unique for this school.' },
  { key: 'studentCode', label: 'Student ID / Code', required: false, example: 'STU-ANTOAC-2026-000001', note: 'Auto-generated when blank.' },
  { key: 'firstName', label: 'First Name', required: true, example: 'Aarav', note: '1–100 characters.' },
  { key: 'lastName', label: 'Last Name', required: false, example: 'Krishnamurthy', note: 'Optional; stored as blank.' },
  { key: 'standard', label: 'Class / Standard', required: true, example: 'V', note: 'I–XII or 1–12; must match the selected class.' },
  { key: 'section', label: 'Section', required: true, example: 'A', note: 'Defaults to A when blank.' },
  { key: 'rollNumber', label: 'Roll No', required: true, example: '12', note: 'Unique within Class + Section.' },
  { key: 'dob', label: 'Date of Birth', required: true, example: '12-06-2015', note: 'DD-MM-YYYY or a real Excel date.' },
  { key: 'gender', label: 'Gender', required: true, example: 'Male', note: 'Male / Female / Other.' },
  { key: 'bloodGroup', label: 'Blood Group', required: false, example: 'O+', note: 'A+, A-, B+, B-, AB+, AB-, O+, O-.' },
  { key: 'guardianName', label: 'Parent / Guardian Name', required: false, example: 'Ramesh Krishnamurthy', note: 'Printed on the card when available.' },
  { key: 'parentMobile', label: 'Parent Mobile', required: true, example: '9876543210', note: '10-digit mobile, or +91...' },
  { key: 'email', label: 'Email', required: false, example: 'parent@example.com', note: 'Valid email address.' },
  { key: 'address', label: 'Address', required: false, example: '12, Anna Nagar, Chennai', note: 'Maximum 500 characters.' },
  { key: 'city', label: 'City', required: false, example: 'Chennai', note: 'Optional.' },
  { key: 'house', label: 'House', required: false, example: 'Blue', note: 'Red / Blue / Green / Yellow.' },
  { key: 'busRoute', label: 'Bus Route', required: false, example: 'Route 3', note: 'Optional.' },
  { key: 'photoUrl', label: 'Photo URL', required: false, example: 'https://example.com/photo.jpg', note: 'Public http(s) image copied locally when possible.' },
  { key: 'photoFileName', label: 'Photo File Name', required: false, example: 'ADM-2026-0001.jpg', note: 'Reserved for batch photo ZIP (phase 2).' },
  { key: 'admissionDate', label: 'Admission Date', required: false, example: '01-06-2026', note: 'Defaults to today.' },
  { key: 'nationalId', label: 'National ID', required: false, example: '', note: 'Optional and sensitive; not printed by default.' },
];

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export const standardLabel = (roman: string | null | undefined): string =>
  STANDARDS.find((standard) => standard.roman === roman)?.label || (roman ? `Class ${roman}` : '');

/**
 * Converts "Grade 5", "Class 5", "5", "V", "5th" to the canonical Roman value.
 * Returns the cleaned input when it cannot be normalised.
 */
export function toStandardRoman(value: string | null | undefined): string {
  if (!value) return '';
  const text = String(value)
    .trim()
    .toUpperCase()
    .replace(/^CLASS\s*/, '')
    .replace(/^GRADE\s*/, '')
    .replace(/^STD\s*\.?\s*/, '')
    .replace(/^STANDARD\s*/, '')
    .replace(/(ST|ND|RD|TH)$/, '')
    .trim();
  const numeric = Number(text);
  if (Number.isInteger(numeric) && numeric >= 1 && numeric <= 12) {
    return STANDARDS.find((standard) => standard.grade === numeric)?.roman || String(numeric);
  }
  return STANDARDS.some((standard) => standard.roman === text) ? text : String(value || '').trim();
}

export const sectionLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
