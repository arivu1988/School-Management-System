// Excel parsing, validation and report generation for ID-card bulk uploads.

const ExcelJS = require("exceljs");
const {
  STANDARDS,
  STANDARD_ROMANS,
  normalizeStandard,
} = require("./standards");

const MAX_ROWS = 500;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

const COLUMNS = [
  {
    key: "admissionNo",
    label: "Admission No",
    required: true,
    width: 20,
    sample: "ADM-2026-0001",
    aliases: ["admission number", "admission_no", "adm no", "admno", "admission"],
    note: "Required. Must be unique for this school.",
  },
  {
    key: "studentCode",
    label: "Student ID / Code",
    required: false,
    width: 22,
    sample: "",
    aliases: ["student id", "student code", "student_id", "studentid", "code"],
    note: "Optional. Auto-generated when blank.",
  },
  {
    key: "firstName",
    label: "First Name",
    required: true,
    width: 18,
    sample: "Aarav",
    aliases: ["first name", "firstname", "given name", "givenname"],
    note: "Required. 1-100 characters.",
  },
  {
    key: "lastName",
    label: "Last Name",
    required: false,
    width: 18,
    sample: "Krishnamurthy",
    aliases: ["last name", "lastname", "surname", "family name", "familyname"],
    note: "Optional. Stored as blank when empty.",
  },
  {
    key: "standard",
    label: "Class / Standard",
    required: true,
    width: 18,
    sample: "V",
    aliases: ["class", "standard", "class standard", "class_standard", "grade", "std"],
    note: "Required. Use I to XII or 1 to 12. Must match the class selected in the app.",
  },
  {
    key: "section",
    label: "Section",
    required: true,
    width: 12,
    sample: "A",
    aliases: ["section", "sec"],
    note: "Required. Defaults to A when blank.",
  },
  {
    key: "rollNumber",
    label: "Roll No",
    required: true,
    width: 12,
    sample: "12",
    aliases: ["roll no", "roll number", "rollno", "rollnumber", "roll"],
    note: "Required. Unique within the same Class + Section.",
  },
  {
    key: "dob",
    label: "Date of Birth",
    required: true,
    width: 16,
    sample: "12-06-2015",
    aliases: ["date of birth", "dob", "birth date", "birthdate", "date_of_birth"],
    note: "Required. Use DD-MM-YYYY or a real Excel date.",
  },
  {
    key: "gender",
    label: "Gender",
    required: true,
    width: 12,
    sample: "Male",
    aliases: ["gender", "sex"],
    note: "Required. Male, Female or Other.",
  },
  {
    key: "bloodGroup",
    label: "Blood Group",
    required: false,
    width: 14,
    sample: "O+",
    aliases: ["blood group", "bloodgroup", "blood"],
    note: "Optional. A+, A-, B+, B-, AB+, AB-, O+, O-.",
  },
  {
    key: "guardianName",
    label: "Parent / Guardian Name",
    required: false,
    width: 24,
    sample: "Ramesh Krishnamurthy",
    aliases: ["parent name", "guardian name", "parent guardian name", "parentguardianname", "father name", "mother name"],
    note: "Optional. Printed on the card when available.",
  },
  {
    key: "parentMobile",
    label: "Parent Mobile",
    required: true,
    width: 18,
    sample: "9876543210",
    aliases: ["parent mobile", "parentmobile", "mobile", "phone", "contact", "parent phone", "guardian mobile"],
    note: "Required. 10-digit Indian mobile number (or +91...).",
  },
  {
    key: "email",
    label: "Email",
    required: false,
    width: 24,
    sample: "parent@example.com",
    aliases: ["email", "email address", "emailaddress"],
    note: "Optional. Must be a valid email address.",
  },
  {
    key: "address",
    label: "Address",
    required: false,
    width: 30,
    sample: "12, Anna Nagar, Chennai",
    aliases: ["address", "residential address"],
    note: "Optional. Maximum 500 characters.",
  },
  {
    key: "city",
    label: "City",
    required: false,
    width: 16,
    sample: "Chennai",
    aliases: ["city", "town"],
    note: "Optional.",
  },
  {
    key: "house",
    label: "House",
    required: false,
    width: 12,
    sample: "Blue",
    aliases: ["house", "house color", "housecolor", "house colour"],
    note: "Optional. For example Red, Blue, Green or Yellow.",
  },
  {
    key: "busRoute",
    label: "Bus Route",
    required: false,
    width: 16,
    sample: "Route 3",
    aliases: ["bus route", "busroute", "route", "transport route"],
    note: "Optional.",
  },
  {
    key: "photoUrl",
    label: "Photo URL",
    required: false,
    width: 30,
    sample: "https://example.com/photos/ADM-2026-0001.jpg",
    aliases: ["photo url", "photourl", "photo", "photo link", "image url", "imageurl"],
    note: "Optional. Public http(s) image. The server copies it locally when possible.",
  },
  {
    key: "photoFileName",
    label: "Photo File Name",
    required: false,
    width: 22,
    sample: "ADM-2026-0001.jpg",
    aliases: ["photo file name", "photofilename", "photo file", "image file name"],
    note: "Optional. Reserved for the ZIP photo batch (phase 2).",
  },
  {
    key: "admissionDate",
    label: "Admission Date",
    required: false,
    width: 16,
    sample: "01-06-2026",
    aliases: ["admission date", "admissiondate", "date of admission"],
    note: "Optional. Defaults to today.",
  },
  {
    key: "nationalId",
    label: "National ID",
    required: false,
    width: 18,
    sample: "",
    aliases: ["national id", "nationalid", "aadhaar", "aadhar", "aadhaar number"],
    note: "Optional and sensitive. Not printed on the card by default.",
  },
];

const HEADER_LOOKUP = new Map();
for (const column of COLUMNS) {
  const variants = [column.label, ...(column.aliases || [])];
  for (const variant of variants) {
    HEADER_LOOKUP.set(normalizeHeader(variant), column.key);
  }
}

const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

function normalizeHeader(value) {
  return String(value || "")
    .replace(/^\uFEFF/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function cellValue(cell) {
  if (!cell) return null;
  const value = cell.value;
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return value;
  if (typeof value === "object") {
    if (value instanceof Date) return value;
    if (Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text || "").join("");
    }
    if (value.result !== undefined && value.result !== null) return value.result;
    if (value.text !== undefined && value.text !== null) return value.text;
    if (value.hyperlink) return value.text || value.hyperlink;
    if (value.error) return null;
    return String(value);
  }
  return value;
}

function asText(value) {
  if (value === undefined || value === null) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).replace(/\u00a0/g, " ").trim();
}

function toIsoDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Returns { iso, error } where iso is YYYY-MM-DD.
 */
function parseDateValue(value) {
  if (value === undefined || value === null || value === "") {
    return { iso: null, error: "is required." };
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return { iso: null, error: "is not a valid date." };
    return { iso: toIsoDate(value), error: null };
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    // Excel serial date (1900 date system).
    const ms = Math.round((value - 25569) * 86400 * 1000);
    const date = new Date(ms);
    if (Number.isNaN(date.getTime())) return { iso: null, error: "is not a valid date." };
    return { iso: toIsoDate(date), error: null };
  }

  const text = asText(value);
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text);
  if (match) {
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (
      date.getFullYear() === Number(match[1]) &&
      date.getMonth() === Number(match[2]) - 1 &&
      date.getDate() === Number(match[3])
    ) {
      return { iso: toIsoDate(date), error: null };
    }
    return { iso: null, error: "is not a valid date." };
  }

  match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(text);
  if (match) {
    let year = Number(match[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    const date = new Date(year, Number(match[2]) - 1, Number(match[1]));
    if (
      date.getFullYear() === year &&
      date.getMonth() === Number(match[2]) - 1 &&
      date.getDate() === Number(match[1])
    ) {
      return { iso: toIsoDate(date), error: null };
    }
    return { iso: null, error: "is not a valid date." };
  }

  return { iso: null, error: `"${text}" is not a valid date. Use DD-MM-YYYY.` };
}

function normalizePhone(value) {
  const text = asText(value);
  if (!text) return { phone: "", error: "is required." };
  const digits = text.replace(/[^\d]/g, "");
  let local = digits;
  if (local.length === 12 && local.startsWith("91")) local = local.slice(2);
  if (local.length === 11 && local.startsWith("0")) local = local.slice(1);
  if (local.length !== 10) {
    return { phone: "", error: "must be a 10-digit mobile number." };
  }
  if (!/^[6-9]/.test(local)) {
    return { phone: "", error: "must start with 6, 7, 8 or 9." };
  }
  return { phone: local, error: null };
}

function normalizeGender(value) {
  const text = asText(value).toLowerCase();
  if (!text) return { gender: "", error: "is required." };
  if (["m", "male", "boy"].includes(text)) return { gender: "Male", error: null };
  if (["f", "female", "girl"].includes(text)) return { gender: "Female", error: null };
  if (["o", "other", "transgender", "non-binary", "nonbinary"].includes(text)) {
    return { gender: "Other", error: null };
  }
  return { gender: "", error: "must be Male, Female or Other." };
}

function normalizeBloodGroup(value) {
  const text = asText(value).toUpperCase().replace(/\s+/g, "");
  if (!text) return { bloodGroup: "", error: null };
  if (text === "UNKNOWN" || text === "NA" || text === "N/A") {
    return { bloodGroup: "", error: null };
  }
  if (BLOOD_GROUPS.includes(text)) return { bloodGroup: text, error: null };
  return { bloodGroup: "", error: "must be one of A+, A-, B+, B-, AB+, AB-, O+, O-." };
}

function normalizeSection(value, fallback) {
  let text = asText(value).toUpperCase().replace(/^SECTION\s*/, "").trim();
  if (!text) text = asText(fallback).toUpperCase() || "A";
  if (text.length > 20) return { section: "", error: "must be 20 characters or fewer." };
  if (!/^[A-Z0-9][A-Z0-9-]*$/.test(text)) {
    return { section: "", error: "may only contain letters, numbers and hyphens." };
  }
  return { section: text, error: null };
}

function normalizeName(value) {
  return asText(value).replace(/\s+/g, " ");
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 200;
}

function isValidUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function buildHeaderStyle(column, isRequired) {
  return {
    fill: {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: isRequired ? "FFF59E0B" : "FF64748B" },
    },
    font: { bold: true, color: { argb: "FFFFFFFF" }, size: 11 },
    alignment: { vertical: "middle", horizontal: "center", wrapText: true },
    border: {
      bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
    },
  };
}

function addDataValidation(worksheet, columnLetter, formula, maxRow) {
  worksheet.dataValidations.add(`${columnLetter}2:${columnLetter}${maxRow}`, {
    type: "list",
    allowBlank: true,
    formulae: [formula],
    showErrorMessage: true,
    errorTitle: "Invalid value",
    error: "Choose a value from the list.",
  });
}

async function buildTemplateWorkbook({ schoolName, schoolCode, standard, section, includeSampleRows = false }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Smart School ERP";
  workbook.created = new Date();
  workbook.modified = new Date();

  const sheet = workbook.addWorksheet("Students", {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  sheet.columns = COLUMNS.map((column) => ({
    key: column.key,
    width: column.width,
  }));

  COLUMNS.forEach((column, index) => {
    const cell = sheet.getCell(1, index + 1);
    cell.value = column.label;
    cell.style = buildHeaderStyle(column, column.required);
    cell.note = column.note;
  });

  sheet.getRow(1).height = 30;
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: COLUMNS.length },
  };

  const columnByKey = new Map(COLUMNS.map((column, index) => [column.key, index + 1]));
  const letterFor = (key) => {
    const index = columnByKey.get(key);
    if (!index) return null;
    let letter = "";
    let n = index;
    while (n > 0) {
      const rem = (n - 1) % 26;
      letter = String.fromCharCode(65 + rem) + letter;
      n = Math.floor((n - 1) / 26);
    }
    return letter;
  };

  const classLetter = letterFor("standard");
  const sectionLetter = letterFor("section");
  const genderLetter = letterFor("gender");
  const bloodLetter = letterFor("bloodGroup");

  if (classLetter) {
    addDataValidation(sheet, classLetter, `"${STANDARD_ROMANS.join(",")}"`, MAX_ROWS + 1);
  }
  if (sectionLetter) {
    addDataValidation(sheet, sectionLetter, '"A,B,C,D,E,F,G,H"', MAX_ROWS + 1);
  }
  if (genderLetter) {
    addDataValidation(sheet, genderLetter, '"Male,Female,Other"', MAX_ROWS + 1);
  }
  if (bloodLetter) {
    addDataValidation(sheet, bloodLetter, `"${BLOOD_GROUPS.join(",")}"`, MAX_ROWS + 1);
  }

  // Light formatting for the data area so date/phone text stays readable.
  // Setting column formats instead of pre-creating 500 empty rows keeps the
  // workbook small and prevents empty styled rows from affecting row counts.
  sheet.properties.defaultRowHeight = 18;
  const dobColumn = columnByKey.get("dob");
  if (dobColumn) sheet.getColumn(dobColumn).numFmt = "dd-mm-yyyy";
  const admissionDateColumn = columnByKey.get("admissionDate");
  if (admissionDateColumn) sheet.getColumn(admissionDateColumn).numFmt = "dd-mm-yyyy";

  // ── Instructions sheet ────────────────────────────────────────────────────
  const instructions = workbook.addWorksheet("Instructions");
  instructions.columns = [
    { width: 26 },
    { width: 18 },
    { width: 26 },
    { width: 60 },
  ];

  const title = instructions.getCell("A1");
  title.value = "ID Card Bulk Upload - Student Data";
  title.font = { size: 16, bold: true, color: { argb: "FF0F172A" } };
  instructions.mergeCells("A1:D1");

  const metaRows = [
    ["School", schoolName || schoolCode || ""],
    ["Selected Class", standard ? `Class ${standard}` : "Any Class I-XII"],
    ["Selected Section", section || "From the Section column"],
    ["Template generated", new Date().toLocaleString("en-IN")],
    ["Maximum rows", String(MAX_ROWS)],
    ["Maximum file size", "5 MB (.xlsx only)"],
  ];
  metaRows.forEach(([label, value], index) => {
    const row = index + 3;
    instructions.getCell(`A${row}`).value = label;
    instructions.getCell(`A${row}`).font = { bold: true };
    instructions.getCell(`B${row}`).value = value;
    instructions.mergeCells(`B${row}:D${row}`);
  });

  instructions.getCell("A11").value = "How to use";
  instructions.getCell("A11").font = { size: 13, bold: true };
  const steps = [
    "1. Fill one student per row in the Students sheet. Do not rename the sheet.",
    "2. Do not remove or rename the header row.",
    "3. Admission No, Roll No and Student ID must be unique. Duplicates fail the entire upload.",
    "4. Dates can be typed as DD-MM-YYYY or entered as a real Excel date.",
    "5. Save as .xlsx, then upload it in the Bulk Upload wizard.",
    "6. If validation fails, nothing is imported. Fix the listed rows/columns and re-upload.",
  ];
  steps.forEach((step, index) => {
    const row = 12 + index;
    instructions.getCell(`A${row}`).value = step;
    instructions.mergeCells(`A${row}:D${row}`);
    instructions.getCell(`A${row}`).alignment = { wrapText: true, vertical: "middle" };
  });

  const dictionaryHeaderRow = 19;
  const dictionaryHeaders = ["Column", "Required", "Example", "Rules"];
  dictionaryHeaders.forEach((header, index) => {
    const cell = instructions.getCell(dictionaryHeaderRow, index + 1);
    cell.value = header;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
  });

  COLUMNS.forEach((column, index) => {
    const row = dictionaryHeaderRow + index + 1;
    instructions.getCell(`A${row}`).value = column.label;
    instructions.getCell(`B${row}`).value = column.required ? "Yes" : "No";
    instructions.getCell(`C${row}`).value = column.sample || "";
    instructions.getCell(`D${row}`).value = column.note || "";
    instructions.getCell(`D${row}`).alignment = { wrapText: true, vertical: "middle" };
    if (column.required) {
      instructions.getCell(`B${row}`).font = { bold: true, color: { argb: "FFB45309" } };
    }
  });

  // ── Sample sheet ─────────────────────────────────────────────────────────
  // This sheet is never read by the importer (the importer uses the Students
  // sheet). It exists so a school can see a correctly filled row and copy it.
  const sampleSheet = workbook.addWorksheet("Sample");
  sampleSheet.columns = COLUMNS.map((column) => ({ width: column.width }));
  COLUMNS.forEach((column, index) => {
    const cell = sampleSheet.getCell(1, index + 1);
    cell.value = column.label;
    cell.style = buildHeaderStyle(column, column.required);
  });
  sampleSheet.getRow(1).height = 30;

  const sampleStandard = standard || "V";
  const sampleSection = section || "A";
  const sampleRows = [
    [
      "SAMPLE-ADM-0001",
      "",
      "Aarav",
      "Krishnamurthy",
      sampleStandard,
      sampleSection,
      "901",
      "12-06-2015",
      "Male",
      "O+",
      "Ramesh Krishnamurthy",
      "9876543210",
      "parent@example.com",
      "12, Anna Nagar, Chennai",
      "Chennai",
      "Blue",
      "Route 3",
      "",
      "",
      "01-06-2026",
      "",
    ],
    [
      "SAMPLE-ADM-0002",
      "",
      "Diya",
      "Raman",
      sampleStandard,
      sampleSection,
      "902",
      "24-09-2015",
      "Female",
      "A+",
      "Suresh Raman",
      "9876501234",
      "suresh@example.com",
      "45, Besant Nagar, Chennai",
      "Chennai",
      "Red",
      "Route 2",
      "",
      "",
      "01-06-2026",
      "",
    ],
  ];
  sampleRows.forEach((values) => sampleSheet.addRow(values));
  sampleSheet.getCell("A5").value =
    "Sample data only. When you download the sample workbook these rows are already on the Students sheet so you can upload it immediately.";
  sampleSheet.getCell("A5").font = { italic: true, color: { argb: "FF64748B" } };
  sampleSheet.mergeCells("A5:F5");
  sampleSheet.getCell("A5").alignment = { wrapText: true, vertical: "middle" };

  // The standalone sample download includes these rows on the Students sheet
  // so the file can be uploaded as-is for a quick end-to-end check.
  if (includeSampleRows) {
    const dobIndex = columnByKey.get("dob");
    const admissionDateIndex = columnByKey.get("admissionDate");
    sampleRows.forEach((values) => {
      const added = sheet.addRow(values);
      if (dobIndex) added.getCell(dobIndex).numFmt = "dd-mm-yyyy";
      if (admissionDateIndex) added.getCell(admissionDateIndex).numFmt = "dd-mm-yyyy";
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

async function buildSampleWorkbook(options) {
  return buildTemplateWorkbook({ ...options, includeSampleRows: true });
}

// ── Parsing and validation ─────────────────────────────────────────────────

function headerColumns(worksheet) {
  const map = new Map();
  const row = worksheet.getRow(1);
  row.eachCell({ includeEmpty: false }, (cell, columnNumber) => {
    const key = HEADER_LOOKUP.get(normalizeHeader(cellValue(cell)));
    if (key) map.set(key, columnNumber);
  });
  return map;
}

function emptyRow(columns, worksheet, rowNumber) {
  return columns.every((column) => {
    const columnNumber = column || 1;
    const cell = worksheet.getCell(rowNumber, columnNumber);
    return asText(cellValue(cell)) === "";
  });
}

/**
 * Parses and validates the workbook. Performs DB duplicate checks against the
 * tenant's existing students. Never writes data.
 */
async function parseAndValidateWorkbook(buffer, { tenantId, standard: selectedStandard, section: selectedSection, query }) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const worksheet =
    workbook.getWorksheet("Students") ||
    workbook.worksheets.find((sheet) => !/instruction|sample/i.test(sheet.name)) ||
    null;

  if (!worksheet) {
    return {
      ok: false,
      fileError:
        'No "Students" sheet was found. Download a fresh template and fill the Students sheet (the Sample and Instructions sheets are not imported).',
      summary: emptySummary(),
      students: [],
      errors: [],
      duplicates: [],
      warnings: [],
    };
  }

  const columnMap = headerColumns(worksheet);
  const missingHeaders = COLUMNS.filter(
    (column) => column.required && !columnMap.has(column.key)
  ).map((column) => column.label);

  if (missingHeaders.length > 0) {
    return {
      ok: false,
      fileError: `Missing required column(s): ${missingHeaders.join(", ")}. Download a fresh template.`,
      missingHeaders,
      summary: emptySummary(),
      students: [],
      errors: [],
      duplicates: [],
      warnings: [],
    };
  }

  const selected = normalizeStandard(selectedStandard);
  if (selectedStandard && !selected) {
    return {
      ok: false,
      fileError: "The selected class is invalid. Choose a class between I and XII.",
      summary: emptySummary(),
      students: [],
      errors: [],
      duplicates: [],
      warnings: [],
    };
  }

  const rows = [];
  const errors = [];
  const warnings = [];
  const detectedDataRows = Math.max(0, (worksheet.actualRowCount || worksheet.rowCount || 1) - 1);
  if (detectedDataRows > MAX_ROWS) {
    return {
      ok: false,
      fileError: `The file contains about ${detectedDataRows} rows. A maximum of ${MAX_ROWS} students can be uploaded at once.`,
      summary: emptySummary(),
      students: [],
      errors: [],
      duplicates: [],
      warnings: [],
    };
  }
  const lastRow = Math.min(worksheet.actualRowCount || worksheet.rowCount || 1, MAX_ROWS + 1);

  for (let rowNumber = 2; rowNumber <= lastRow; rowNumber += 1) {
    if (emptyRow(COLUMNS.map((column) => columnMap.get(column.key)), worksheet, rowNumber)) {
      continue;
    }

    const get = (key) => {
      const columnNumber = columnMap.get(key);
      return columnNumber ? cellValue(worksheet.getCell(rowNumber, columnNumber)) : null;
    };

    const addError = (column, value, code, message) => {
      errors.push({
        row: rowNumber,
        column,
        value: value === undefined || value === null ? "" : asText(value),
        code,
        message,
      });
    };

    const admissionNo = asText(get("admissionNo"));
    const studentCodeInput = asText(get("studentCode"));
    const firstName = normalizeName(get("firstName"));
    const lastName = normalizeName(get("lastName"));
    const rawStandard = asText(get("standard"));
    const rawSection = asText(get("section"));
    const rollNumber = asText(get("rollNumber"));
    const rawDob = get("dob");
    const rawGender = get("gender");
    const rawBloodGroup = get("bloodGroup");
    const guardianName = normalizeName(get("guardianName"));
    const rawMobile = get("parentMobile");
    const email = asText(get("email"));
    const address = asText(get("address"));
    const city = asText(get("city"));
    const house = asText(get("house"));
    const busRoute = asText(get("busRoute"));
    const photoUrl = asText(get("photoUrl"));
    const photoFileName = asText(get("photoFileName"));
    const rawAdmissionDate = get("admissionDate");
    const nationalId = asText(get("nationalId"));

    let standard = selected;
    if (rawStandard) {
      const parsedStandard = normalizeStandard(rawStandard);
      if (!parsedStandard) {
        addError("Class / Standard", rawStandard, "INVALID_CLASS", "Use a class between I and XII (or 1 and 12).");
      } else if (selected && parsedStandard.roman !== selected.roman) {
        addError(
          "Class / Standard",
          rawStandard,
          "CLASS_MISMATCH",
          `This file is for Class ${selected.roman}. Row ${rowNumber} says ${parsedStandard.roman}.`
        );
      } else {
        standard = parsedStandard;
      }
    } else if (!selected) {
      addError("Class / Standard", "", "REQUIRED", "Class / Standard is required.");
    }

    const sectionResult = normalizeSection(rawSection, selectedSection);
    if (sectionResult.error) addError("Section", rawSection, "INVALID_SECTION", sectionResult.error);
    const section = sectionResult.section;
    if (selectedSection && section && section !== asText(selectedSection).toUpperCase()) {
      addError(
        "Section",
        rawSection,
        "SECTION_MISMATCH",
        `This upload is for Section ${asText(selectedSection).toUpperCase()}, but the row says ${section}.`
      );
    }

    if (!admissionNo) {
      addError("Admission No", "", "REQUIRED", "Admission No is required.");
    } else if (admissionNo.length > 50) {
      addError("Admission No", admissionNo, "TOO_LONG", "Admission No must be 50 characters or fewer.");
    }

    if (!firstName) {
      addError("First Name", "", "REQUIRED", "First Name is required.");
    } else if (firstName.length > 100) {
      addError("First Name", firstName, "TOO_LONG", "First Name must be 100 characters or fewer.");
    }

    if (lastName.length > 100) {
      addError("Last Name", lastName, "TOO_LONG", "Last Name must be 100 characters or fewer.");
    }

    if (!rollNumber) {
      addError("Roll No", "", "REQUIRED", "Roll No is required.");
    } else if (rollNumber.length > 20) {
      addError("Roll No", rollNumber, "TOO_LONG", "Roll No must be 20 characters or fewer.");
    }

    const dobResult = parseDateValue(rawDob);
    if (dobResult.error) {
      addError("Date of Birth", asText(rawDob), "INVALID_DATE", `Date of Birth ${dobResult.error}`);
    } else if (dobResult.iso) {
      const dobDate = new Date(`${dobResult.iso}T00:00:00`);
      const today = new Date();
      if (dobDate > today) {
        addError("Date of Birth", dobResult.iso, "FUTURE_DATE", "Date of Birth cannot be in the future.");
      } else {
        const age = today.getFullYear() - dobDate.getFullYear();
        if (age > 30) {
          addError("Date of Birth", dobResult.iso, "AGE_RANGE", "Date of Birth looks too old for a school student.");
        }
      }
    }

    const genderResult = normalizeGender(rawGender);
    if (genderResult.error) addError("Gender", asText(rawGender), "INVALID_GENDER", `Gender ${genderResult.error}`);

    const bloodResult = normalizeBloodGroup(rawBloodGroup);
    if (bloodResult.error) addError("Blood Group", asText(rawBloodGroup), "INVALID_BLOOD_GROUP", `Blood Group ${bloodResult.error}`);

    const mobileResult = normalizePhone(rawMobile);
    if (mobileResult.error) addError("Parent Mobile", asText(rawMobile), "INVALID_PHONE", `Parent Mobile ${mobileResult.error}`);

    if (email && !isValidEmail(email)) {
      addError("Email", email, "INVALID_EMAIL", "Enter a valid email address.");
    }

    if (photoUrl && !isValidUrl(photoUrl)) {
      addError("Photo URL", photoUrl, "INVALID_PHOTO_URL", "Photo URL must start with http:// or https://.");
    }
    if (photoUrl.length > 500) {
      addError("Photo URL", photoUrl, "TOO_LONG", "Photo URL must be 500 characters or fewer.");
    }

    if (address.length > 500) addError("Address", address, "TOO_LONG", "Address must be 500 characters or fewer.");
    if (city.length > 100) addError("City", city, "TOO_LONG", "City must be 100 characters or fewer.");
    if (house.length > 30) addError("House", house, "TOO_LONG", "House must be 30 characters or fewer.");
    if (busRoute.length > 120) addError("Bus Route", busRoute, "TOO_LONG", "Bus Route must be 120 characters or fewer.");
    if (guardianName.length > 150) addError("Parent / Guardian Name", guardianName, "TOO_LONG", "Name must be 150 characters or fewer.");
    if (nationalId.length > 50) addError("National ID", nationalId, "TOO_LONG", "National ID must be 50 characters or fewer.");

    let admissionDate = null;
    if (rawAdmissionDate !== null && rawAdmissionDate !== undefined && asText(rawAdmissionDate) !== "") {
      const admissionDateResult = parseDateValue(rawAdmissionDate);
      if (admissionDateResult.error) {
        addError("Admission Date", asText(rawAdmissionDate), "INVALID_DATE", `Admission Date ${admissionDateResult.error}`);
      } else {
        admissionDate = admissionDateResult.iso;
      }
    }

    if (studentCodeInput) {
      if (!/^[A-Za-z0-9_-]{1,30}$/.test(studentCodeInput)) {
        addError("Student ID / Code", studentCodeInput, "INVALID_CODE", "Use 1-30 letters, numbers, hyphens or underscores.");
      }
    }

    rows.push({
      row: rowNumber,
      admissionNo,
      admissionNoLower: admissionNo.toLowerCase(),
      studentCode: studentCodeInput,
      studentCodeLower: studentCodeInput.toLowerCase(),
      firstName,
      lastName,
      name: `${firstName} ${lastName}`.trim(),
      standard: standard ? standard.roman : "",
      standardGrade: standard ? standard.grade : null,
      section,
      rollNumber,
      dob: dobResult.iso,
      gender: genderResult.gender,
      bloodGroup: bloodResult.bloodGroup,
      guardianName,
      parentPhone: mobileResult.phone,
      email,
      address,
      city,
      house,
      busRoute,
      photoUrl,
      photoFileName,
      admissionDate,
      nationalId,
    });
  }

  if (rows.length === 0) {
    return {
      ok: false,
      fileError: "No student rows found. Fill the Students sheet and try again.",
      summary: emptySummary(),
      students: [],
      errors: [],
      duplicates: [],
      warnings: [],
    };
  }

  if (rows.length > MAX_ROWS) {
    return {
      ok: false,
      fileError: `The file contains ${rows.length} rows. A maximum of ${MAX_ROWS} students can be uploaded at once.`,
      summary: emptySummary(),
      students: [],
      errors: [],
      duplicates: [],
      warnings: [],
    };
  }

  // In-file duplicates.
  const duplicates = [];
  const duplicateGroups = (keyFn, getValue, columnLabel) => {
    const map = new Map();
    for (const row of rows) {
      const key = keyFn(row);
      if (!key) continue;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(row);
    }
    for (const [, groupRows] of map.entries()) {
      if (groupRows.length < 2) continue;
      const rowNumbers = groupRows.map((row) => row.row);
      duplicates.push({
        column: columnLabel,
        value: getValue(groupRows[0]),
        rows: rowNumbers,
        message: `${columnLabel} "${getValue(groupRows[0])}" is repeated in rows ${rowNumbers.join(", ")}.`,
      });
      for (const row of groupRows) {
        errors.push({
          row: row.row,
          column: columnLabel,
          value: getValue(row),
          code: "DUPLICATE_IN_FILE",
          message: `${columnLabel} "${getValue(row)}" is repeated in rows ${rowNumbers.join(", ")}. Each value must be unique.`,
        });
      }
    }
  };

  duplicateGroups(
    (row) => row.admissionNoLower,
    (row) => row.admissionNo,
    "Admission No"
  );
  duplicateGroups(
    (row) => row.studentCodeLower,
    (row) => row.studentCode,
    "Student ID / Code"
  );
  duplicateGroups(
    (row) => (row.standard && row.section && row.rollNumber
      ? `${row.standard}|${row.section}|${row.rollNumber.toUpperCase()}`
      : ""),
    (row) => `${row.rollNumber} (Class ${row.standard} - ${row.section})`,
    "Roll No"
  );

  // Existing database duplicates.
  if (query && tenantId) {
    const admissions = [...new Set(rows.map((row) => row.admissionNoLower).filter(Boolean))];
    const codes = [...new Set(rows.map((row) => row.studentCodeLower).filter(Boolean))];
    if (admissions.length > 0 || codes.length > 0) {
      const existing = await query(
        `SELECT admission_number, student_id
           FROM students
          WHERE tenant_id = $1
            AND (
              LOWER(COALESCE(admission_number, '')) = ANY($2::text[])
              OR LOWER(student_id) = ANY($3::text[])
            )`,
        [tenantId, admissions, codes]
      );
      const existingAdmissions = new Map();
      const existingCodes = new Map();
      for (const row of existing.rows) {
        if (row.admission_number) {
          existingAdmissions.set(String(row.admission_number).toLowerCase(), row.admission_number);
        }
        if (row.student_id) {
          existingCodes.set(String(row.student_id).toLowerCase(), row.student_id);
        }
      }
      for (const row of rows) {
        if (row.admissionNoLower && existingAdmissions.has(row.admissionNoLower)) {
          duplicates.push({
            column: "Admission No",
            value: row.admissionNo,
            rows: [row.row],
            message: `Admission No "${row.admissionNo}" already exists for this school.`,
          });
          errors.push({
            row: row.row,
            column: "Admission No",
            value: row.admissionNo,
            code: "DUPLICATE_IN_DATABASE",
            message: `Admission No "${row.admissionNo}" already exists. Use a new admission number or remove this row.`,
          });
        }
        if (row.studentCodeLower && existingCodes.has(row.studentCodeLower)) {
          duplicates.push({
            column: "Student ID / Code",
            value: row.studentCode,
            rows: [row.row],
            message: `Student ID "${row.studentCode}" already exists for this school.`,
          });
          errors.push({
            row: row.row,
            column: "Student ID / Code",
            value: row.studentCode,
            code: "DUPLICATE_IN_DATABASE",
            message: `Student ID "${row.studentCode}" already exists. Leave it blank to auto-generate a new one.`,
          });
        }
      }
    }
  }

  // Soft warning: same name + same DOB (twins are possible, so do not block).
  const nameDobMap = new Map();
  for (const row of rows) {
    if (!row.name || !row.dob) continue;
    const key = `${row.name.toLowerCase()}|${row.dob}`;
    if (!nameDobMap.has(key)) nameDobMap.set(key, []);
    nameDobMap.get(key).push(row);
  }
  for (const [, groupRows] of nameDobMap.entries()) {
    if (groupRows.length < 2) continue;
    warnings.push({
      message: `Possible duplicate student: "${groupRows[0].name}" has the same date of birth in rows ${groupRows
        .map((row) => row.row)
        .join(", ")}.`,
      rows: groupRows.map((row) => row.row),
    });
  }

  const invalidRows = new Set(errors.map((error) => error.row));
  const students = rows.filter((row) => !invalidRows.has(row.row));

  errors.sort((a, b) => a.row - b.row || String(a.column).localeCompare(String(b.column)));

  return {
    ok: errors.length === 0 && duplicates.length === 0,
    fileError: null,
    summary: {
      totalRows: rows.length,
      validRows: students.length,
      invalidRows: invalidRows.size,
      errorCount: errors.length,
      duplicateGroups: duplicates.length,
      warningCount: warnings.length,
    },
    students,
    errors,
    duplicates,
    warnings,
  };
}

function emptySummary() {
  return {
    totalRows: 0,
    validRows: 0,
    invalidRows: 0,
    errorCount: 0,
    duplicateGroups: 0,
    warningCount: 0,
  };
}

async function buildErrorReportWorkbook({ summary, errors, duplicates, warnings, standard }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Smart School ERP";
  workbook.created = new Date();

  const summarySheet = workbook.addWorksheet("Summary");
  summarySheet.columns = [{ width: 28 }, { width: 24 }];
  summarySheet.getCell("A1").value = "ID Card Bulk Upload - Validation Errors";
  summarySheet.getCell("A1").font = { size: 16, bold: true };
  summarySheet.mergeCells("A1:B1");
  const summaryRows = [
    ["Selected class", standard || "Any"],
    ["Rows checked", summary?.totalRows ?? 0],
    ["Valid rows", summary?.validRows ?? 0],
    ["Rows with errors", summary?.invalidRows ?? 0],
    ["Errors", summary?.errorCount ?? 0],
    ["Duplicate groups", summary?.duplicateGroups ?? 0],
    ["Warnings", summary?.warningCount ?? 0],
    ["Generated", new Date().toLocaleString("en-IN")],
  ];
  summaryRows.forEach(([label, value], index) => {
    const row = index + 3;
    summarySheet.getCell(`A${row}`).value = label;
    summarySheet.getCell(`A${row}`).font = { bold: true };
    summarySheet.getCell(`B${row}`).value = value;
  });

  const errorSheet = workbook.addWorksheet("Errors");
  errorSheet.columns = [
    { header: "Row", key: "row", width: 8 },
    { header: "Column", key: "column", width: 24 },
    { header: "Value", key: "value", width: 28 },
    { header: "Problem", key: "message", width: 70 },
  ];
  errorSheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  errorSheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDC2626" } };
  (errors || []).forEach((error) => {
    errorSheet.addRow({
      row: error.row,
      column: error.column,
      value: safeCell(error.value),
      message: error.message,
    });
  });

  const duplicateSheet = workbook.addWorksheet("Duplicates");
  duplicateSheet.columns = [
    { header: "Column", key: "column", width: 24 },
    { header: "Value", key: "value", width: 30 },
    { header: "Rows", key: "rows", width: 24 },
    { header: "Message", key: "message", width: 70 },
  ];
  duplicateSheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  duplicateSheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFB45309" } };
  (duplicates || []).forEach((duplicate) => {
    duplicateSheet.addRow({
      column: duplicate.column,
      value: safeCell(duplicate.value),
      rows: (duplicate.rows || []).join(", "),
      message: duplicate.message,
    });
  });

  const warningSheet = workbook.addWorksheet("Warnings");
  warningSheet.columns = [
    { header: "Rows", key: "rows", width: 20 },
    { header: "Message", key: "message", width: 90 },
  ];
  warningSheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  warningSheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
  (warnings || []).forEach((warning) => {
    warningSheet.addRow({
      rows: (warning.rows || []).join(", "),
      message: warning.message,
    });
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

function safeCell(value) {
  const text = value === undefined || value === null ? "" : String(value);
  // Prevent spreadsheet formula injection in generated reports.
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

module.exports = {
  COLUMNS,
  MAX_ROWS,
  MAX_FILE_BYTES,
  BLOOD_GROUPS,
  buildTemplateWorkbook,
  buildSampleWorkbook,
  parseAndValidateWorkbook,
  buildErrorReportWorkbook,
  normalizeHeader,
  parseDateValue,
  normalizePhone,
  normalizeGender,
  normalizeBloodGroup,
  normalizeSection,
};
