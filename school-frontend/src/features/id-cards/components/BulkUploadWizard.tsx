import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Info,
  Layers,
  Loader2,
  Sparkles,
  Upload,
  UploadCloud,
  X,
} from 'lucide-react';
import clsx from 'clsx';
import {
  useIDCardStore,
  type BulkUploadStudent,
  type RosterStudent,
} from '../store/idCardStore';
import {
  BULK_UPLOAD_COLUMNS,
  BULK_UPLOAD_LIMITS,
  downloadBlob,
  standardLabel,
} from '../constants';
import { api } from '../../../lib/axios';
import { StudentCardPreview } from './StudentCardPreview';
import { exportCards } from '../utils/cardExport';
import { showErrorToast, showSuccessToast } from '../../../lib/toast';

const STEPS = [
  { id: 1, label: 'Download Template' },
  { id: 2, label: 'Upload & Validate' },
  { id: 3, label: 'Choose Template' },
  { id: 4, label: 'Preview & Generate' },
] as const;

type StepId = (typeof STEPS)[number]['id'];
type ExportFormat = 'PDF' | 'PNG';
type ErrorFilter = 'all' | 'duplicates' | 'required' | 'format';

const avatarFallback = (name: string) => {
  const initials =
    String(name || 'Student')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('') || 'S';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" rx="8" fill="#d1e7f9"/><text x="64" y="78" font-family="Arial, Helvetica, sans-serif" font-size="46" font-weight="700" fill="#1d4ed8" text-anchor="middle">${initials}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};

function validationStudentToPreview(student: BulkUploadStudent): Record<string, any> {
  const name = student.name || `${student.firstName} ${student.lastName}`.trim();
  return {
    id: `row-${student.row}`,
    name,
    admissionNo: student.admissionNo,
    studentCode: student.studentCode,
    rollNumber: student.rollNumber,
    className: `Class ${student.standard}`,
    standard: student.standard,
    section: student.section,
    class: `Class ${student.standard} - ${student.section}`,
    dob: student.dob,
    gender: student.gender,
    bloodGroup: student.bloodGroup,
    guardianName: student.guardianName,
    parentPhone: student.parentPhone,
    email: student.email,
    address: student.address,
    city: student.city,
    house: student.house,
    houseColor: student.house,
    busRoute: student.busRoute,
    photo: student.photoUrl || avatarFallback(name),
    qr_code: student.studentCode || student.admissionNo,
  };
}

function resultStudentToPreview(student: RosterStudent): Record<string, any> {
  return {
    ...student,
    className: student.className || `Class ${student.standard}`,
    class: student.class || `Class ${student.standard} - ${student.section}`,
    photo: student.photo || avatarFallback(student.name),
    bloodGroup: student.blood_group,
    house: student.house || student.houseColor,
    houseColor: student.houseColor || student.house,
  };
}

const StepIndicator = ({ current }: { current: StepId }) => (
  <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto pb-1">
    {STEPS.map((step, index) => {
      const isActive = step.id === current;
      const isDone = step.id < current;
      return (
        <React.Fragment key={step.id}>
          {index > 0 && (
            <div
              className={clsx(
                'hidden sm:block h-0.5 w-6 lg:w-10 rounded-full',
                isDone ? 'bg-amber-500' : 'bg-slate-200'
              )}
            />
          )}
          <div
            className={clsx(
              'flex items-center gap-2 px-2.5 py-1.5 rounded-full whitespace-nowrap text-xs font-semibold',
              isActive
                ? 'bg-amber-100 text-amber-800'
                : isDone
                ? 'text-emerald-700'
                : 'text-slate-400'
            )}
          >
            <span
              className={clsx(
                'w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black',
                isActive
                  ? 'bg-amber-500 text-white'
                  : isDone
                  ? 'bg-emerald-500 text-white'
                  : 'bg-slate-200 text-slate-500'
              )}
            >
              {isDone ? '✓' : step.id}
            </span>
            <span className="hidden sm:inline">{step.label}</span>
            <span className="sm:hidden">{step.label.split(' ')[0]}</span>
          </div>
        </React.Fragment>
      );
    })}
  </div>
);

export const BulkUploadWizard: React.FC = () => {
  const {
    bulkUpload,
    school,
    selectedStandard,
    selectedSection,
    templates,
    closeBulkUpload,
    resetBulkUpload,
    setBulkStep,
    setBulkFile,
    downloadBulkTemplate,
    downloadBulkSample,
    validateBulkFile,
    importBulkUpload,
    createStarterTemplate,
  } = useIDCardStore();

  const publishedTemplates = useMemo(
    () => templates.filter((template) => template.status === 'Published'),
    [templates]
  );

  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [exportFormat, setExportFormat] = useState<ExportFormat>('PDF');
  const [isDragging, setIsDragging] = useState(false);
  const [isDownloadingTemplate, setIsDownloadingTemplate] = useState(false);
  const [isDownloadingSample, setIsDownloadingSample] = useState(false);
  const [isDownloadingReport, setIsDownloadingReport] = useState(false);
  const [isCreatingStarter, setIsCreatingStarter] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [errorFilter, setErrorFilter] = useState<ErrorFilter>('all');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { step, validation, file, isValidating, isImporting, result } = bulkUpload;

  useEffect(() => {
    if (selectedTemplateId && publishedTemplates.some((template) => template.id === selectedTemplateId)) {
      return;
    }
    setSelectedTemplateId(publishedTemplates[0]?.id || '');
  }, [publishedTemplates, selectedTemplateId]);

  useEffect(() => {
    setErrorFilter('all');
  }, [validation]);

  const columnCounts = useMemo(() => {
    const map = new Map<string, number>();
    (validation?.errors || []).forEach((error) => {
      map.set(error.column, (map.get(error.column) || 0) + 1);
    });
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [validation]);

  const filteredErrors = useMemo(() => {
    const errors = validation?.errors || [];
    if (errorFilter === 'all') return errors;
    if (errorFilter === 'duplicates') {
      return errors.filter((error) => error.code?.includes('DUPLICATE'));
    }
    if (errorFilter === 'required') {
      return errors.filter((error) => error.code === 'REQUIRED');
    }
    return errors.filter(
      (error) => !error.code?.includes('DUPLICATE') && error.code !== 'REQUIRED'
    );
  }, [validation, errorFilter]);

  if (!bulkUpload.isOpen) return null;

  const selectedTemplate = publishedTemplates.find((template) => template.id === selectedTemplateId) || null;

  const previewStudents = validation?.students?.map(validationStudentToPreview) || [];
  const resultStudents = result?.students?.map(resultStudentToPreview) || [];
  const displayStudents = result ? resultStudents : previewStudents;

  const handleDownloadTemplate = async () => {
    if (!selectedStandard) return;
    setIsDownloadingTemplate(true);
    try {
      await downloadBulkTemplate(selectedStandard, selectedSection);
      showSuccessToast('Excel template downloaded. Fill it in and upload it below.');
    } catch (error) {
      showErrorToast(error, 'Unable to download the template.');
    } finally {
      setIsDownloadingTemplate(false);
    }
  };

  const handleDownloadSample = async () => {
    if (!selectedStandard) return;
    setIsDownloadingSample(true);
    try {
      await downloadBulkSample(selectedStandard, selectedSection);
      showSuccessToast('Sample workbook downloaded with two ready-to-upload students.');
    } catch (error) {
      showErrorToast(error, 'Unable to download the sample workbook.');
    } finally {
      setIsDownloadingSample(false);
    }
  };

  const handleFile = async (incoming: File | null | undefined) => {    if (!incoming || !selectedStandard) return;
    if (!/\.xlsx$/i.test(incoming.name)) {
      showErrorToast('Only .xlsx files are supported. Download the template and try again.');
      return;
    }
    if (incoming.size > BULK_UPLOAD_LIMITS.maxSizeMb * 1024 * 1024) {
      showErrorToast(`The file is too large. Maximum size is ${BULK_UPLOAD_LIMITS.maxSizeMb} MB.`);
      return;
    }
    setBulkFile(incoming);
    const outcome = await validateBulkFile(incoming, selectedStandard, selectedSection);
    if (outcome.ok) {
      showSuccessToast(`${outcome.summary.validRows} student(s) validated. Nothing was imported yet.`);
    }
  };

  const handleDrop = async (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const dropped = event.dataTransfer.files?.[0];
    await handleFile(dropped);
  };

  const handleDownloadErrorReport = async () => {
    if (!validation) return;
    setIsDownloadingReport(true);
    try {
      const res = await api.post(
        '/admin/id-cards/bulk-upload/error-report',
        {
          summary: validation.summary,
          errors: validation.errors,
          duplicates: validation.duplicates,
          warnings: validation.warnings,
          standard: validation.standard || selectedStandard,
        },
        { responseType: 'blob' }
      );
      downloadBlob(
        new Blob([res.data], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
        `ID_Card_Upload_Errors_${Date.now()}.xlsx`
      );
    } catch (error) {
      showErrorToast(error, 'Unable to download the error report.');
    } finally {
      setIsDownloadingReport(false);
    }
  };

  const handleCreateStarter = async () => {
    setIsCreatingStarter(true);
    try {
      const created = await createStarterTemplate();
      if (created?.id) {
        setSelectedTemplateId(created.id);
        showSuccessToast('Starter ID card template created and published.');
      }
    } catch (error) {
      showErrorToast(error, 'Unable to create the starter template.');
    } finally {
      setIsCreatingStarter(false);
    }
  };

  const handleGenerate = async () => {
    if (!file || !selectedStandard || !selectedTemplate) return;
    try {
      const imported = await importBulkUpload({
        file,
        standard: selectedStandard,
        section: selectedSection,
        templateId: selectedTemplate.id,
        exportFormat,
      });
      showSuccessToast(
        `${imported.cards.length} student(s) imported and ${imported.cards.length} ID card(s) issued.`
      );
    } catch (error) {
      showErrorToast(error, 'Import failed. Nothing was imported.');
    }
  };

  const handleExport = async () => {
    if (!result || !selectedTemplate) return;
    setIsExporting(true);
    try {
      // Let the success view paint the card DOM before html2canvas runs.
      await new Promise((resolve) => setTimeout(resolve, 180));
      const elementIds = result.students.map((student) => `bulk-issued-card-${student.id}`);
      const exported = await exportCards({
        elementIds,
        template: selectedTemplate,
        format: exportFormat,
        filenamePrefix: `ID_Cards_Class_${selectedStandard}`,
      });
      if (exported === 0) {
        showErrorToast('No cards could be rendered for export. Try again.');
      } else {
        showSuccessToast(`${exported} card(s) exported as ${exportFormat}.`);
      }
    } catch (error) {
      showErrorToast(error, 'Unable to export the cards.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleClose = () => {
    if (isImporting) return;
    if (result) {
      resetBulkUpload();
    } else {
      closeBulkUpload();
    }
  };

  const canContinue =
    step === 1
      ? Boolean(selectedStandard)
      : step === 2
      ? Boolean(validation?.ok)
      : step === 3
      ? Boolean(selectedTemplate)
      : false;

  const nextStep = () => {
    if (!canContinue) return;
    setBulkStep(Math.min(4, step + 1) as StepId);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4">
      <div
        className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
        onClick={handleClose}
      />
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 16, scale: 0.98 }}
        className="relative bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="p-1.5 bg-amber-100 rounded-lg">
                <Layers size={16} className="text-amber-600" />
              </div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                Bulk Upload Student ID Cards
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1 truncate">
              {school?.name || 'Your school'} • {selectedStandard ? standardLabel(selectedStandard) : 'Choose a class'}
              {selectedSection ? ` • Section ${selectedSection}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={isImporting}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors disabled:opacity-40"
            aria-label="Close bulk upload"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-4 sm:px-6 py-3 border-b border-slate-100 bg-slate-50/70">
          <StepIndicator current={step} />
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto custom-scrollbar px-4 sm:px-6 py-5">
          {/* ── Step 1 ───────────────────────────────────────────────────── */}
          {step === 1 && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 sm:p-5">
                <div className="flex items-start gap-3">
                  <div className="p-2 bg-white rounded-xl shadow-sm border border-amber-100">
                    <FileSpreadsheet size={22} className="text-amber-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-bold text-slate-900 text-sm">1. Download the Excel template</h3>
                    <p className="text-xs text-slate-600 mt-1">
                      The template matches your selected class and contains every column the ID card
                      needs. Do not rename or delete the header row. Use{' '}
                      <strong>Download Sample</strong> for a ready-to-upload example with two students.
                    </p>
                    <div className="flex flex-wrap items-center gap-2 mt-3">
                      <button
                        type="button"
                        onClick={handleDownloadTemplate}
                        disabled={isDownloadingTemplate}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-white text-sm font-bold shadow-sm hover:shadow-md disabled:opacity-60"
                      >
                        {isDownloadingTemplate ? (
                          <Loader2 size={15} className="animate-spin" />
                        ) : (
                          <Download size={15} />
                        )}
                        {isDownloadingTemplate ? 'Preparing…' : 'Download .xlsx Template'}
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadSample}
                        disabled={isDownloadingSample}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-amber-300 text-amber-800 text-sm font-bold hover:bg-amber-50 disabled:opacity-60"
                      >
                        {isDownloadingSample ? (
                          <Loader2 size={15} className="animate-spin" />
                        ) : (
                          <FileSpreadsheet size={15} />
                        )}
                        {isDownloadingSample ? 'Preparing…' : 'Download Sample .xlsx'}
                      </button>
                      <span className="text-[11px] text-slate-500">
                        .xlsx only • up to {BULK_UPLOAD_LIMITS.maxRows} students • max {BULK_UPLOAD_LIMITS.maxSizeMb} MB
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <h3 className="text-sm font-bold text-slate-800 mb-2">Columns in the template</h3>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="min-w-full text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="text-left px-3 py-2 font-semibold">Column</th>
                        <th className="text-left px-3 py-2 font-semibold">Status</th>
                        <th className="text-left px-3 py-2 font-semibold">Example</th>
                        <th className="text-left px-3 py-2 font-semibold">Rules</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {BULK_UPLOAD_COLUMNS.map((column) => (
                        <tr key={column.key} className="text-slate-600">
                          <td className="px-3 py-2 font-semibold text-slate-800 whitespace-nowrap">
                            {column.label}
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={clsx(
                                'px-2 py-0.5 rounded-full text-[10px] font-bold',
                                column.required
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-slate-100 text-slate-500'
                              )}
                            >
                              {column.required ? 'Required' : 'Optional'}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-slate-500">{column.example || '—'}</td>
                          <td className="px-3 py-2">{column.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex items-start gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
                <Info size={14} className="text-slate-400 mt-0.5 flex-shrink-0" />
                <span>
                  Every row is validated before anything is saved. If any duplicate or invalid value
                  is found, <strong>no students are imported</strong> and you will get an exact list
                  of rows and columns to fix.
                </span>
              </div>
            </div>
          )}

          {/* ── Step 2 ───────────────────────────────────────────────────── */}
          {step === 2 && (
            <div className="space-y-5">
              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={clsx(
                  'rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center cursor-pointer transition-colors',
                  isDragging
                    ? 'border-amber-500 bg-amber-50'
                    : 'border-slate-300 bg-slate-50/60 hover:border-amber-400 hover:bg-amber-50/40'
                )}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  className="hidden"
                  onChange={(event) => {
                    const chosen = event.target.files?.[0];
                    event.target.value = '';
                    void handleFile(chosen);
                  }}
                />
                <div className="w-12 h-12 mx-auto rounded-2xl bg-white border border-slate-200 shadow-sm flex items-center justify-center">
                  {isValidating ? (
                    <Loader2 size={24} className="text-amber-500 animate-spin" />
                  ) : (
                    <UploadCloud size={24} className="text-amber-500" />
                  )}
                </div>
                <p className="mt-3 text-sm font-bold text-slate-800">
                  {isValidating
                    ? 'Validating your file…'
                    : file
                    ? file.name
                    : 'Drop your filled .xlsx here, or click to browse'}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {isValidating
                    ? 'Checking every row for missing values and duplicates.'
                    : '.xlsx only • up to 500 students • max 5 MB'}
                </p>
              </div>

              {validation && (
                <div className="space-y-4">
                  {/* Summary */}
                  <div
                    className={clsx(
                      'rounded-2xl border p-4',
                      validation.ok
                        ? 'border-emerald-200 bg-emerald-50/70'
                        : 'border-red-200 bg-red-50/70'
                    )}
                  >
                    <div className="flex items-start gap-3">
                      {validation.ok ? (
                        <CheckCircle2 size={20} className="text-emerald-600 flex-shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle size={20} className="text-red-600 flex-shrink-0 mt-0.5" />
                      )}
                      <div className="flex-1 min-w-0">
                        <p
                          className={clsx(
                            'text-sm font-bold',
                            validation.ok ? 'text-emerald-800' : 'text-red-800'
                          )}
                        >
                          {validation.ok
                            ? `${validation.summary.validRows} student(s) are ready to import`
                            : 'Upload failed — nothing was imported'}
                        </p>
                        <p
                          className={clsx(
                            'text-xs mt-1',
                            validation.ok ? 'text-emerald-700' : 'text-red-700'
                          )}
                        >
                          {validation.ok
                            ? 'No duplicates or invalid values were found. Continue to choose an ID card template.'
                            : validation.fileError || validation.message}
                        </p>
                        <div className="flex flex-wrap gap-2 mt-3 text-[11px] font-semibold">
                          <span className="px-2 py-1 rounded-full bg-white/80 border border-slate-200 text-slate-700">
                            Rows: {validation.summary.totalRows}
                          </span>
                          <span className="px-2 py-1 rounded-full bg-white/80 border border-emerald-200 text-emerald-700">
                            Valid: {validation.summary.validRows}
                          </span>
                          <span className="px-2 py-1 rounded-full bg-white/80 border border-red-200 text-red-700">
                            Invalid: {validation.summary.invalidRows}
                          </span>
                          <span className="px-2 py-1 rounded-full bg-white/80 border border-amber-200 text-amber-700">
                            Duplicate groups: {validation.summary.duplicateGroups}
                          </span>
                        </div>
                      </div>
                      {!validation.ok && (
                        <button
                          type="button"
                          onClick={handleDownloadErrorReport}
                          disabled={isDownloadingReport}
                          className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-red-200 text-red-700 text-xs font-bold hover:bg-red-50 disabled:opacity-60"
                        >
                          {isDownloadingReport ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <Download size={13} />
                          )}
                          Error report
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Column summary chips */}
                  {!validation.ok && columnCounts.length > 0 && (
                    <div>
                      <p className="text-xs font-bold text-slate-700 mb-2">Problems by column</p>
                      <div className="flex flex-wrap gap-2">
                        {columnCounts.map(([column, count]) => (
                          <span
                            key={column}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-50 border border-red-200 text-red-700 text-[11px] font-bold"
                          >
                            {column}
                            <span className="bg-red-600 text-white rounded-full px-1.5 text-[10px]">
                              {count}
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Duplicate groups */}
                  {validation.duplicates.length > 0 && (
                    <div>
                      <p className="text-xs font-bold text-slate-700 mb-2">
                        Duplicates — fix these rows in Excel
                      </p>
                      <div className="space-y-2">
                        {validation.duplicates.map((duplicate, index) => (
                          <div
                            key={`${duplicate.column}-${duplicate.value}-${index}`}
                            className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
                          >
                            <AlertTriangle size={14} className="mt-0.5 flex-shrink-0 text-amber-600" />
                            <div>
                              <span className="font-bold">{duplicate.column}:</span>{' '}
                              <span className="font-mono">{duplicate.value}</span>
                              <div className="mt-0.5">
                                Appears in row{duplicate.rows.length > 1 ? 's' : ''}{' '}
                                <strong>{duplicate.rows.join(', ')}</strong>
                              </div>
                              <div className="text-[11px] text-amber-700 mt-0.5">{duplicate.message}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Error table */}
                  {validation.errors.length > 0 && (
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                        <p className="text-xs font-bold text-slate-700">
                          All issues ({validation.errors.length})
                        </p>
                        <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-1">
                          {(
                            [
                              ['all', 'All'],
                              ['duplicates', 'Duplicates'],
                              ['required', 'Required'],
                              ['format', 'Format'],
                            ] as [ErrorFilter, string][]
                          ).map(([value, label]) => (
                            <button
                              key={value}
                              type="button"
                              onClick={() => setErrorFilter(value)}
                              className={clsx(
                                'px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors',
                                errorFilter === value
                                  ? 'bg-white text-slate-800 shadow-sm'
                                  : 'text-slate-500 hover:text-slate-700'
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="overflow-x-auto rounded-xl border border-slate-200 max-h-64 overflow-y-auto custom-scrollbar">
                        <table className="min-w-full text-xs">
                          <thead className="bg-slate-50 text-slate-600 sticky top-0">
                            <tr>
                              <th className="text-left px-3 py-2 font-semibold">Row</th>
                              <th className="text-left px-3 py-2 font-semibold">Column</th>
                              <th className="text-left px-3 py-2 font-semibold">Value</th>
                              <th className="text-left px-3 py-2 font-semibold">Problem</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredErrors.map((error, index) => (
                              <tr key={`${error.row}-${error.column}-${index}`} className="text-slate-600">
                                <td className="px-3 py-2 font-bold text-slate-800">{error.row}</td>
                                <td className="px-3 py-2 font-semibold whitespace-nowrap">{error.column}</td>
                                <td className="px-3 py-2 font-mono text-[11px] text-slate-700">
                                  {error.value || '—'}
                                </td>
                                <td className="px-3 py-2">{error.message}</td>
                              </tr>
                            ))}
                            {filteredErrors.length === 0 && (
                              <tr>
                                <td colSpan={4} className="px-3 py-6 text-center text-slate-400">
                                  No issues in this category.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Warnings */}
                  {validation.warnings.length > 0 && (
                    <div>
                      <p className="text-xs font-bold text-slate-700 mb-2">Warnings (not blocking)</p>
                      <div className="space-y-1.5">
                        {validation.warnings.map((warning, index) => (
                          <div
                            key={index}
                            className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600"
                          >
                            <Info size={13} className="mt-0.5 flex-shrink-0 text-slate-400" />
                            <span>{warning.message}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ── Step 3 ───────────────────────────────────────────────────── */}
          {step === 3 && (
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-bold text-slate-800">Choose an ID card template</h3>
                <p className="text-xs text-slate-500 mt-1">
                  These templates are published for your school. The preview uses the first student
                  in your uploaded file so you can check the merge fields.
                </p>
              </div>

              {publishedTemplates.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-100 flex items-center justify-center">
                    <Sparkles size={26} className="text-amber-600" />
                  </div>
                  <h4 className="mt-3 text-sm font-bold text-slate-800">No published template yet</h4>
                  <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                    Create a starter student ID card template using your school's branding. You can
                    customise it later in the Template Designer.
                  </p>
                  <button
                    type="button"
                    onClick={handleCreateStarter}
                    disabled={isCreatingStarter}
                    className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 disabled:opacity-60"
                  >
                    {isCreatingStarter ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <Sparkles size={15} />
                    )}
                    Create starter template
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {publishedTemplates.map((template) => {
                    const isSelected = template.id === selectedTemplateId;
                    const previewStudent = previewStudents[0] || {
                      name: 'Student Name',
                      class: 'Class V - A',
                      admissionNo: 'ADM-0001',
                      rollNumber: '12',
                      photo: avatarFallback('Student Name'),
                    };
                    return (
                      <button
                        key={template.id}
                        type="button"
                        onClick={() => setSelectedTemplateId(template.id)}
                        className={clsx(
                          'relative text-left rounded-2xl border-2 p-3 transition-all bg-white',
                          isSelected
                            ? 'border-amber-500 shadow-md'
                            : 'border-slate-200 hover:border-amber-300'
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-slate-800 truncate">
                              {template.name}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {template.orientation} • v{template.version} • {template.scope}
                            </div>
                          </div>
                          {isSelected && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                              Selected
                            </span>
                          )}
                        </div>
                        <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2">
                          <StudentCardPreview
                            template={template}
                            student={previewStudent}
                            scale={0.72}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ── Step 4 ───────────────────────────────────────────────────── */}
          {step === 4 && (
            <div className="space-y-4">
              {result ? (
                <>
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 flex items-start gap-3">
                    <CheckCircle2 size={20} className="text-emerald-600 mt-0.5 flex-shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-emerald-800">
                        {result.cards.length} student(s) imported and {result.cards.length} ID card(s) issued
                      </p>
                      <p className="text-xs text-emerald-700 mt-1">
                        The students are now in the registry and the cards are tracked in Print
                        History. Download the cards below.
                      </p>
                      <div className="flex flex-wrap items-center gap-2 mt-3">
                        <div className="flex items-center gap-1 bg-white rounded-lg p-1 border border-emerald-200">
                          {(['PDF', 'PNG'] as ExportFormat[]).map((format) => (
                            <button
                              key={format}
                              type="button"
                              onClick={() => setExportFormat(format)}
                              className={clsx(
                                'px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors',
                                exportFormat === format
                                  ? 'bg-emerald-600 text-white'
                                  : 'text-emerald-700 hover:bg-emerald-50'
                              )}
                            >
                              {format === 'PDF' ? (
                                <span className="inline-flex items-center gap-1">
                                  <FileText size={11} /> PDF
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1">
                                  <ImageIcon size={11} /> PNG
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={handleExport}
                          disabled={isExporting}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 disabled:opacity-60"
                        >
                          {isExporting ? (
                            <Loader2 size={15} className="animate-spin" />
                          ) : (
                            <Download size={15} />
                          )}
                          Download {exportFormat}
                        </button>
                        <button
                          type="button"
                          onClick={resetBulkUpload}
                          className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-sm font-bold hover:bg-slate-50"
                        >
                          Start another upload
                        </button>
                      </div>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-sm font-bold text-slate-800 mb-2">
                      Issued cards ({result.students.length})
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                      {result.students.map((student) => (
                        <div
                          key={student.id}
                          className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm"
                        >
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-800 truncate">
                                {student.name}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {student.class} • {student.admissionNo}
                              </div>
                            </div>
                          </div>
                          <div id={`bulk-issued-card-${student.id}`} className="overflow-hidden rounded-xl border border-slate-100">
                            {selectedTemplate && (
                              <StudentCardPreview
                                template={selectedTemplate}
                                student={resultStudentToPreview(student)}
                                scale={0.72}
                              />
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-slate-800">
                        Preview {displayStudents.length} student card(s)
                      </h3>
                      <p className="text-xs text-slate-500 mt-1">
                        Every validated row is rendered in the selected template. Nothing has been
                        imported yet — click Generate to save students and issue cards.
                      </p>
                    </div>
                    <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-1">
                      {(['PDF', 'PNG'] as ExportFormat[]).map((format) => (
                        <button
                          key={format}
                          type="button"
                          onClick={() => setExportFormat(format)}
                          className={clsx(
                            'px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors',
                            exportFormat === format
                              ? 'bg-white text-slate-800 shadow-sm'
                              : 'text-slate-500 hover:text-slate-700'
                          )}
                        >
                          {format}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                    {displayStudents.map((student) => (
                      <div
                        key={student.id}
                        className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm"
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-800 truncate">{student.name}</div>
                            <div className="text-[10px] text-slate-500">
                              {student.class} • {student.admissionNo}
                            </div>
                          </div>
                          {!student.photo || String(student.photo).startsWith('data:image/svg') ? (
                            <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-[9px] font-bold">
                              No photo
                            </span>
                          ) : null}
                        </div>
                        <div id={`bulk-preview-card-${student.id}`} className="overflow-hidden rounded-xl border border-slate-100">
                          {selectedTemplate && (
                            <StudentCardPreview
                              template={selectedTemplate}
                              student={student}
                              scale={0.72}
                            />
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {resultStudents.length === 0 && (
                    <div className="text-center text-xs text-slate-400">
                      Cards will appear here after import.
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-slate-200 px-4 sm:px-6 py-3 bg-slate-50 flex items-center justify-between gap-3">
          <div className="text-[11px] text-slate-500 min-w-0 truncate">
            {result
              ? 'Import complete.'
              : validation?.ok && step >= 2
              ? `${validation.summary.validRows} student(s) validated — nothing imported yet.`
              : 'Validation happens before any data is saved.'}
          </div>
          <div className="flex items-center gap-2">
            {step > 1 && !result && (
              <button
                type="button"
                onClick={() => setBulkStep((step - 1) as StepId)}
                disabled={isImporting}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-bold hover:bg-slate-50 disabled:opacity-50"
              >
                <ArrowLeft size={14} /> Back
              </button>
            )}

            {step < 4 && (
              <button
                type="button"
                onClick={nextStep}
                disabled={!canContinue}
                className={clsx(
                  'inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-bold transition-all',
                  canContinue
                    ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-sm hover:shadow-md'
                    : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                )}
              >
                Continue <ArrowRight size={14} />
              </button>
            )}

            {step === 4 && !result && (
              <button
                type="button"
                onClick={handleGenerate}
                disabled={isImporting || !selectedTemplate || !validation?.ok}
                className={clsx(
                  'inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all',
                  isImporting || !selectedTemplate || !validation?.ok
                    ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                    : 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-sm hover:shadow-md'
                )}
              >
                {isImporting ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <Upload size={15} />
                )}
                {isImporting
                  ? 'Importing students…'
                  : `Generate ${validation?.summary.validRows || 0} ID Cards`}
              </button>
            )}

            {step === 4 && result && (
              <button
                type="button"
                onClick={handleClose}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800"
              >
                Done
              </button>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
};
