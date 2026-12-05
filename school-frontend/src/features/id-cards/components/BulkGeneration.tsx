import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useIDCardStore } from '../store/idCardStore';
import { StudentCardPreview } from './StudentCardPreview';
import { jsPDF } from 'jspdf';
import { standardLabel } from '../constants';
import { captureElement } from '../utils/cardExport';
import {
  Search,
  Printer,
  ChevronDown,
  CheckSquare,
  Square,
  AlertCircle,
  UploadCloud,
  CheckCircle2,
  School,
  Users,
  Download,
  FileText,
  FileSpreadsheet,
  ImageIcon,
  FlipHorizontal,
} from 'lucide-react';
import clsx from 'clsx';
import { motion, AnimatePresence } from 'framer-motion';
import { showErrorToast, showSuccessToast } from '../../../lib/toast';

type ExportFormat = 'PDF' | 'PNG' | 'Excel';

const FORMAT_OPTIONS: { id: ExportFormat; label: string; icon: React.FC<any>; desc: string }[] = [
  { id: 'PDF',   label: 'PDF Batch',    icon: FileText,  desc: 'Print-ready, A4 sheet' },
  { id: 'PNG',   label: 'PNG Images',   icon: ImageIcon, desc: 'Individual card images' },
  { id: 'Excel', label: 'Excel Report', icon: FileSpreadsheet, desc: 'Card data + status' },
];

const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char] || char));

const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

export const BulkGeneration = () => {
  const {
    templates,
    roster,
    classes,
    school,
    bulkIssue,
    uploadStudentPhoto,
    selectedSchoolId,
    selectedClassId,
    selectedStandard,
    selectedSection,
  } = useIDCardStore();

  const publishedTemplates = templates.filter((t) => t.status === 'Published');

  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(publishedTemplates[0]?.id || '');
  const [search, setSearch] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('PDF');
  const [previewSide, setPreviewSide] = useState<'front' | 'back'>('front');
  const [uploadTargetId, setUploadTargetId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const selectedTemplate = publishedTemplates.find((t) => t.id === selectedTemplateId);
  const selectedSchool = school;

  useEffect(() => {
    if (selectedTemplateId && publishedTemplates.some((t) => t.id === selectedTemplateId)) return;
    setSelectedTemplateId(publishedTemplates[0]?.id || '');
  }, [publishedTemplates, selectedTemplateId]);

  const relevantClasses = useMemo(() => {
    if (selectedClassId) return classes.filter((c) => c.id === selectedClassId);
    if (!selectedSchoolId) return [];
    return classes.filter(
      (c) =>
        c.schoolId === selectedSchoolId &&
        (!selectedStandard || c.standard === selectedStandard) &&
        (!selectedSection || c.section?.toUpperCase() === selectedSection)
    );
  }, [classes, selectedSchoolId, selectedClassId, selectedStandard, selectedSection]);

  const allStudents = useMemo(() => {
    if (!selectedSchoolId) return [];
    return roster.filter((student) => {
      if (selectedClassId) {
        return student.sectionId === selectedClassId || student.classId === selectedClassId;
      }
      if (selectedStandard) {
        const values = [student.standard, student.className, student.class]
          .filter(Boolean)
          .map((value) => String(value).replace(/^Class\s+/i, '').trim());
        const matchesStandard = values.some(
          (value) => value === selectedStandard || value.startsWith(`${selectedStandard} `)
        );
        if (!matchesStandard) return false;
      }
      if (selectedSection && student.section?.toUpperCase() !== selectedSection) {
        return false;
      }
      return true;
    });
  }, [roster, selectedSchoolId, selectedClassId, selectedStandard, selectedSection]);

  const [selectedStudents, setSelectedStudents] = useState<Set<string>>(new Set());

  useEffect(() => {
    setSelectedStudents(new Set(allStudents.map((s) => s.id)));
  }, [allStudents]);

  const filteredStudents = useMemo(() => {
    if (!search) return allStudents;
    const q = search.toLowerCase();
    return allStudents.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q) ||
        s.class.toLowerCase().includes(q) ||
        (s.admissionNo || '').toLowerCase().includes(q)
    );
  }, [search, allStudents]);

  const toggleStudent = (id: string) => {
    const next = new Set(selectedStudents);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedStudents(next);
  };

  const toggleAll = () => {
    if (selectedStudents.size === filteredStudents.length) {
      setSelectedStudents(new Set());
    } else {
      setSelectedStudents(new Set(filteredStudents.map((s) => s.id)));
    }
  };

  const openPhotoPicker = (studentId: string, event: React.MouseEvent) => {
    event.stopPropagation();
    setUploadTargetId(studentId);
    fileInputRef.current?.click();
  };

  const handlePhotoSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    const studentId = uploadTargetId;
    event.target.value = '';
    if (!file || !studentId) return;
    setIsUploadingPhoto(true);
    try {
      await uploadStudentPhoto(studentId, file);
      showSuccessToast('Student photo uploaded successfully.');
    } catch (error) {
      showErrorToast(error, 'Unable to upload the student photo.');
    } finally {
      setIsUploadingPhoto(false);
      setUploadTargetId(null);
    }
  };

  const handleDownloadStudent = async (student: (typeof allStudents)[number], event: React.MouseEvent) => {
    event.stopPropagation();
    try {
      const canvas = await captureElement(`card-render-${student.id}`);
      if (!canvas) return;
      const link = document.createElement('a');
      link.download = `${student.admissionNo || student.studentCode || student.name}-card.png`;
      link.href = canvas.toDataURL('image/png');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (error) {
      showErrorToast(error, 'Unable to export this card.');
    }
  };

  const handleGenerate = async () => {
    const selectedStudentList = filteredStudents.filter((s) => selectedStudents.has(s.id));
    if (!selectedTemplate) {
      showErrorToast('Select a published template before generating cards.');
      return;
    }
    if (selectedStudentList.length === 0) {
      showErrorToast('Select at least one student to issue cards.');
      return;
    }

    setIsGenerating(true);
    let issuedResult: Awaited<ReturnType<typeof bulkIssue>> | null = null;
    try {
      const result = await bulkIssue({
        templateId: selectedTemplate.id,
        studentIds: selectedStudentList.map((student) => student.id),
        exportFormat,
        sectionId: selectedClassId || undefined,
      });
      issuedResult = result;

      if (exportFormat === 'PDF') {
        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

        const a4Width = 210;
        const a4Height = 297;
        const cardWidthMm = selectedTemplate.orientation === 'landscape' ? 86 : 54;
        const cardHeightMm = selectedTemplate.orientation === 'landscape' ? 54 : 86;

        const marginX = 10;
        const marginY = 10;
        const spacingX = 5;
        const spacingY = 5;

        const cols = Math.floor((a4Width - marginX * 2 + spacingX) / (cardWidthMm + spacingX));
        const rows = Math.floor((a4Height - marginY * 2 + spacingY) / (cardHeightMm + spacingY));
        const cardsPerPage = Math.max(1, cols * rows);

        let cardCount = 0;

        for (const student of selectedStudentList) {
          const canvas = await captureElement(`card-render-${student.id}`);
          if (!canvas) continue;
          const imgData = canvas.toDataURL('image/jpeg', 0.95);

          if (cardCount > 0 && cardCount % cardsPerPage === 0) {
            doc.addPage();
          }

          const colIdx = (cardCount % cardsPerPage) % cols;
          const rowIdx = Math.floor((cardCount % cardsPerPage) / cols);

          const x = marginX + colIdx * (cardWidthMm + spacingX);
          const y = marginY + rowIdx * (cardHeightMm + spacingY);

          doc.addImage(imgData, 'JPEG', x, y, cardWidthMm, cardHeightMm);
          cardCount++;
        }

        if (cardCount === 0) {
          throw new Error('No card previews were available to export. Please retry after the cards finish rendering.');
        }
        doc.save(`ID_Cards_Batch_${Date.now()}.pdf`);
      } else if (exportFormat === 'PNG') {
        let exportedCount = 0;
        for (const student of selectedStudentList) {
          const canvas = await captureElement(`card-render-${student.id}`);
          if (!canvas) continue;
          const link = document.createElement('a');
          link.download = `${student.admissionNo || student.studentCode || student.name}-card.png`;
          link.href = canvas.toDataURL('image/png');
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          exportedCount++;
          await new Promise((resolve) => setTimeout(resolve, 120));
        }
        if (exportedCount === 0) {
          throw new Error('No card previews were available to export. Please retry after the cards finish rendering.');
        }
      } else {
        const header = ['Card Number', 'Student', 'Admission No', 'Class', 'Issued At', 'Expires At', 'Status', 'Reprints'];
        const rows = result.cards.map((card) => [
          card.cardNumber,
          card.studentName,
          card.admissionNumber || '',
          card.studentClass,
          card.issuedAt ? new Date(card.issuedAt).toLocaleString('en-IN') : '',
          card.expiresAt ? new Date(card.expiresAt).toLocaleDateString('en-IN') : 'No expiry',
          card.status,
          card.reprints,
        ]);
        const html = `<!DOCTYPE html><html><head><meta charset="utf-8" /></head><body>
          <table border="1">
            <thead><tr>${header.map((value) => `<th>${escapeHtml(value)}</th>`).join('')}</tr></thead>
            <tbody>${rows.map((row) => `<tr>${row.map((value) => `<td>${escapeHtml(value)}</td>`).join('')}</tr>`).join('')}</tbody>
          </table>
        </body></html>`;
        downloadBlob(
          new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8' }),
          `ID_Cards_${Date.now()}.xls`
        );
      }

      showSuccessToast(
        exportFormat === 'PDF'
          ? `${result.cards.length} card(s) issued — PDF ready for print.`
          : exportFormat === 'PNG'
          ? `${result.cards.length} card image(s) exported as PNG.`
          : `${result.cards.length} card record(s) exported to Excel.`
      );
    } catch (error) {
      const fallback = issuedResult
        ? 'Cards were issued, but exporting the file failed. Please try downloading again.'
        : 'Failed to generate cards. Please try again.';
      showErrorToast(error, fallback);
    } finally {
      setIsGenerating(false);
    }
  };

  if (!selectedSchoolId) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <div className="w-20 h-20 rounded-2xl bg-amber-50 flex items-center justify-center mb-4 border border-amber-100">
          <School size={36} className="text-amber-400" />
        </div>
        <h3 className="text-lg font-bold text-slate-700 mb-2">Select a School First</h3>
        <p className="text-sm text-slate-500 max-w-xs">
          Use the <strong>School &amp; Class Filter</strong> panel above to choose a school. Cards
          will be generated with the school's official branding.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full space-y-4">

      {/* School context chip */}
      {selectedSchool && (
        <div
          className="flex items-center gap-3 px-4 py-3 rounded-xl border"
          style={{ background: `${selectedSchool.theme.primaryColor}10`, borderColor: `${selectedSchool.theme.primaryColor}30` }}
        >
          <div
            className="relative w-9 h-9 rounded-lg overflow-hidden border border-white shadow flex items-center justify-center text-[11px] font-black flex-shrink-0"
            style={{
              background: selectedSchool.theme.secondaryColor || selectedSchool.theme.primaryColor,
              color: selectedSchool.theme.primaryColor,
            }}
          >
            <span className="absolute inset-0 flex items-center justify-center">
              {selectedSchool.logoInitials || 'SCH'}
            </span>
            {selectedSchool.logoUrl && (
              <img
                src={selectedSchool.logoUrl}
                alt={selectedSchool.shortName}
                className="relative z-10 w-full h-full object-cover"
                onError={(event) => {
                  event.currentTarget.style.display = 'none';
                }}
              />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-bold text-sm text-slate-800 truncate">{selectedSchool.name}</div>
            <div className="text-xs text-slate-500">
              {selectedClassId
                ? classes.find((c) => c.id === selectedClassId)?.label
                : selectedStandard
                ? `${standardLabel(selectedStandard)}${selectedSection ? ` — Section ${selectedSection}` : ' — All Sections'}`
                : `All Classes (${relevantClasses.length} sections)`}
              {' '}• {allStudents.length} students loaded
            </div>
          </div>
          <div className="flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full" style={{ background: selectedSchool.theme.primaryColor, color: '#ffffff' }}>
            <Users size={12} />
            {allStudents.length}
          </div>
        </div>
      )}

      {/* Real per-student photo upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={handlePhotoSelected}
      />
      <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
        <span className="flex items-center gap-1.5">
          <UploadCloud size={13} className="text-slate-400" />
          Use the photo button on any card to upload that student's picture (JPEG, PNG, or WebP, max 2 MB).
        </span>
        {isUploadingPhoto && (
          <span className="flex items-center gap-1.5 text-amber-600 font-semibold">
            <div className="w-3 h-3 border-2 border-amber-200 border-t-amber-600 rounded-full animate-spin" />
            Uploading photo…
          </span>
        )}
      </div>

      {/* Configuration */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-4 bg-slate-50 border border-slate-200 rounded-xl">
        {/* Template selector */}
        <div className="space-y-1">
          <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Select Template</label>
          <div className="relative">
            <select
              value={selectedTemplateId}
              onChange={(e) => setSelectedTemplateId(e.target.value)}
              className="w-full appearance-none bg-white border border-slate-300 text-slate-700 py-2 pl-3 pr-8 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 font-medium"
            >
              {publishedTemplates.length === 0 && <option value="">No published templates</option>}
              {publishedTemplates.map((t) => (
                <option key={t.id} value={t.id}>{t.name} (v{t.version})</option>
              ))}
            </select>
            <ChevronDown size={16} className="absolute right-3 top-2.5 text-slate-400 pointer-events-none" />
          </div>
        </div>

        {/* Search */}
        <div className="space-y-1">
          <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Search Student</label>
          <div className="relative">
            <input
              type="text"
              placeholder="Name, ID or class…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-white border border-slate-300 text-slate-700 py-2 pl-9 pr-3 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 font-medium"
            />
            <Search size={16} className="absolute left-3 top-2.5 text-slate-400 pointer-events-none" />
          </div>
        </div>

        {/* Export format */}
        <div className="space-y-1">
          <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Export Format</label>
          <div className="flex gap-1.5">
            {FORMAT_OPTIONS.map(fmt => {
              const Icon = fmt.icon;
              return (
                <button
                  key={fmt.id}
                  onClick={() => setExportFormat(fmt.id)}
                  className={clsx(
                    'flex-1 flex flex-col items-center gap-0.5 px-2 py-2 rounded-lg border text-[10px] font-bold transition-all',
                    exportFormat === fmt.id
                      ? 'bg-amber-500 text-white border-amber-500 shadow-sm'
                      : 'bg-white text-slate-500 border-slate-200 hover:border-amber-300'
                  )}
                >
                  <Icon size={14} />
                  {fmt.id}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {!selectedTemplate ? (
        <div className="flex-1 flex items-center justify-center text-slate-400 flex-col gap-3 py-12 border-2 border-dashed border-slate-200 rounded-xl">
          <AlertCircle size={48} className="text-slate-300" />
          <p className="font-medium">Please select a published template to generate cards.</p>
        </div>
      ) : (
        <>
          {/* Action Bar */}
          <div className="flex justify-between items-center bg-white border border-slate-200 rounded-xl px-4 py-3 shadow-sm">
            <div className="flex items-center gap-3">
              <button
                onClick={toggleAll}
                className="flex items-center gap-2 text-sm text-slate-600 hover:text-slate-900 font-semibold"
              >
                {selectedStudents.size === filteredStudents.length && filteredStudents.length > 0 ? (
                  <CheckSquare size={18} className="text-amber-500" />
                ) : (
                  <Square size={18} className="text-slate-400" />
                )}
                {selectedStudents.size}/{filteredStudents.length} selected
              </button>

              {/* Side toggle for 2-sided templates */}
              {selectedTemplate.hasBackSide && (selectedTemplate.backElements?.length ?? 0) > 0 && (
                <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-1">
                  <button
                    onClick={() => setPreviewSide('front')}
                    className={clsx('px-2.5 py-1 text-xs font-bold rounded-md transition-all', previewSide === 'front' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700')}
                  >
                    Front
                  </button>
                  <button
                    onClick={() => setPreviewSide('back')}
                    className={clsx('px-2.5 py-1 text-xs font-bold rounded-md transition-all flex items-center gap-1', previewSide === 'back' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700')}
                  >
                    <FlipHorizontal size={11} /> Back
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleGenerate}
                disabled={selectedStudents.size === 0 || isGenerating}
                className={clsx(
                  'flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-all shadow-sm',
                  selectedStudents.size === 0 || isGenerating
                    ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                    : 'bg-gradient-to-r from-amber-500 to-orange-500 text-white hover:shadow-md hover:-translate-y-0.5'
                )}
              >
                {isGenerating ? (
                  <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Generating…</>
                ) : (
                  <><Printer size={16} />Generate {selectedStudents.size} Cards as {exportFormat}</>
                )}
              </button>
            </div>
          </div>

          {/* Card Previews Grid */}
          <div className="flex-1 overflow-y-auto custom-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6 pb-12">
              {filteredStudents.map((student) => {
                const isSelected = selectedStudents.has(student.id);
                const scale = selectedTemplate.orientation === 'landscape' ? 0.9 : 0.72;

                return (
                  <motion.div
                    key={student.id}
                    layout
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className={clsx(
                      'relative p-4 rounded-2xl border-2 transition-all cursor-pointer group flex flex-col items-center bg-white shadow-sm',
                      isSelected ? 'border-amber-500 bg-amber-50/20 shadow-md' : 'border-slate-200 hover:border-amber-300'
                    )}
                    onClick={() => toggleStudent(student.id)}
                  >
                    {/* Student info header */}
                    <div className="w-full flex items-center gap-2 mb-3">
                      <div className="absolute top-4 left-4 z-10 transition-transform group-hover:scale-110">
                        {isSelected ? (
                          <CheckSquare size={22} className="text-amber-500 bg-white rounded" />
                        ) : (
                          <Square size={22} className="text-slate-300 bg-white rounded group-hover:text-amber-400" />
                        )}
                      </div>
                      <div className="ml-8 flex-1 min-w-0">
                        <div className="font-bold text-slate-700 text-xs truncate">{student.name}</div>
                        <div className="text-[10px] text-slate-400">{student.class} • {student.admissionNo}</div>
                      </div>
                      {/* Photo upload + individual download */}
                      <button
                        onClick={(e) => openPhotoPicker(student.id, e)}
                        className="p-1.5 text-slate-300 hover:text-indigo-500 hover:bg-indigo-50 rounded-lg transition-colors"
                        title="Upload student photo"
                      >
                        <UploadCloud size={13} />
                      </button>
                      <button
                        onClick={(e) => handleDownloadStudent(student, e)}
                        className="p-1.5 text-slate-300 hover:text-amber-500 hover:bg-amber-50 rounded-lg transition-colors"
                        title="Download individual card as PNG"
                      >
                        <Download size={13} />
                      </button>
                    </div>

                    {/* Card preview */}
                    <div
                      id={`card-render-${student.id}`}
                      className={clsx('transition-transform duration-300 ease-out', isSelected ? 'scale-[1.03]' : 'scale-100 group-hover:scale-[1.03]')}
                    >
                      <StudentCardPreview
                        template={selectedTemplate}
                        student={student}
                        scale={scale}
                        side={previewSide}
                      />
                    </div>

                    {/* Expiry badge */}
                    {selectedTemplate.expiryMonths && selectedTemplate.expiryMonths > 0 && (
                      <div className="mt-2 text-[10px] text-slate-400 flex items-center gap-1">
                        <span>Expires in {selectedTemplate.expiryMonths} months</span>
                      </div>
                    )}
                  </motion.div>
                );
              })}

              {filteredStudents.length === 0 && (
                <div className="col-span-full py-16 text-center text-slate-500 bg-slate-50 rounded-2xl border-2 border-dashed border-slate-200">
                  <Search className="w-12 h-12 mx-auto text-slate-300 mb-3" />
                  <p className="font-semibold text-slate-700 text-lg">No students found.</p>
                  <p className="text-sm mt-1">Try adjusting your search or class filter.</p>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
