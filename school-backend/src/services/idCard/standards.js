// Canonical Class I .. Class XII standards used by the ID card module.
// The database may have no class_masters rows yet, so the UI and bulk import
// treat this list as the source of truth and lazily create class/section rows.

const STANDARDS = [
  { roman: "I", grade: 1, group: "Primary", label: "Class I - 1st Standard" },
  { roman: "II", grade: 2, group: "Primary", label: "Class II - 2nd Standard" },
  { roman: "III", grade: 3, group: "Primary", label: "Class III - 3rd Standard" },
  { roman: "IV", grade: 4, group: "Primary", label: "Class IV - 4th Standard" },
  { roman: "V", grade: 5, group: "Primary", label: "Class V - 5th Standard" },
  { roman: "VI", grade: 6, group: "Middle", label: "Class VI - 6th Standard" },
  { roman: "VII", grade: 7, group: "Middle", label: "Class VII - 7th Standard" },
  { roman: "VIII", grade: 8, group: "Middle", label: "Class VIII - 8th Standard" },
  { roman: "IX", grade: 9, group: "High School", label: "Class IX - 9th Standard" },
  { roman: "X", grade: 10, group: "High School", label: "Class X - 10th Standard" },
  { roman: "XI", grade: 11, group: "Higher Secondary", label: "Class XI - 11th Standard" },
  { roman: "XII", grade: 12, group: "Higher Secondary", label: "Class XII - 12th Standard" },
];

const ROMAN_BY_GRADE = new Map(STANDARDS.map((entry) => [entry.grade, entry]));

/**
 * Accepts "I", "1", "1st", "Class 1", "Grade I", "Std 12" and returns the
 * canonical standard entry, or null when the value is not a valid standard.
 */
function normalizeStandard(value) {
  if (value === undefined || value === null) return null;
  let text = String(value).trim().toUpperCase();
  if (!text) return null;

  text = text
    .replace(/^CLASS\s*/, "")
    .replace(/^GRADE\s*/, "")
    .replace(/^STD\s*\.?\s*/, "")
    .replace(/^STANDARD\s*/, "")
    .replace(/[.\s]+$/g, "")
    .trim();

  const ordinal = text.match(/^(\d{1,2})(ST|ND|RD|TH)$/);
  if (ordinal) text = ordinal[1];

  if (/^\d{1,2}$/.test(text)) {
    return ROMAN_BY_GRADE.get(Number(text)) || null;
  }

  return STANDARDS.find((entry) => entry.roman === text) || null;
}

function standardLabel(value) {
  const standard = normalizeStandard(value);
  return standard ? standard.label : String(value || "");
}

function toRoman(grade) {
  const standard = ROMAN_BY_GRADE.get(Number(grade));
  return standard ? standard.roman : String(grade || "");
}

const STANDARD_ROMANS = STANDARDS.map((entry) => entry.roman);
const STANDARD_GRADES = STANDARDS.map((entry) => entry.grade);

module.exports = {
  STANDARDS,
  STANDARD_ROMANS,
  STANDARD_GRADES,
  ROMAN_BY_GRADE,
  normalizeStandard,
  standardLabel,
  toRoman,
};
