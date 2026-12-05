import React, { useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ChevronDown,
  School,
  BookOpen,
  MapPin,
  Award,
  Users,
  Upload,
  Lock,
} from 'lucide-react';
import clsx from 'clsx';
import { useIDCardStore } from '../store/idCardStore';
import { STANDARDS, sectionLetters, standardLabel } from '../constants';

// ── Helpers ───────────────────────────────────────────────────────────────────

const SelectShell = ({
  id,
  label,
  value,
  onChange,
  disabled,
  accentColor,
  children,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  accentColor?: string;
  children: React.ReactNode;
}) => (
  <div>
    <label
      htmlFor={id}
      className={clsx(
        'block text-xs font-semibold uppercase tracking-wider mb-1.5 transition-colors',
        disabled ? 'text-slate-300' : 'text-slate-500'
      )}
    >
      {label}
    </label>
    <div className={clsx('relative', disabled && 'opacity-40 pointer-events-none')}>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="w-full h-11 appearance-none bg-white border-2 border-slate-200 text-slate-800 py-2 pl-4 pr-10 rounded-xl text-sm font-medium focus:outline-none transition-all cursor-pointer disabled:cursor-not-allowed"
        style={
          value
            ? {
                borderColor: accentColor || '#f59e0b',
                boxShadow: `0 0 0 3px ${accentColor || '#f59e0b'}22`,
              }
            : {}
        }
      >
        {children}
      </select>
      <ChevronDown
        size={16}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
      />
    </div>
  </div>
);

// ── School Badge ──────────────────────────────────────────────────────────────

const SchoolBadge = ({ school }: { school: NonNullable<ReturnType<typeof useIDCardStore.getState>['school']> }) => {
  const initials =
    school.logoInitials ||
    String(school.shortName || school.name || 'SCH')
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 3)
      .toUpperCase() ||
    'SCH';

  return (
    <motion.div
      key={school.id}
      initial={{ opacity: 0, y: 8, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -8, scale: 0.97 }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
      className="mt-4 rounded-2xl overflow-hidden border border-slate-200 shadow-md"
    >
      <div
        className="px-5 py-4 flex items-center gap-4"
        style={{
          background: `linear-gradient(135deg, ${school.theme.primaryColor}, ${school.theme.primaryColor}dd)`,
        }}
      >
        {/* Logo with a visible initials fallback if the image is missing/broken */}
        <div
          className="relative w-14 h-14 rounded-full flex items-center justify-center text-white font-black text-sm shadow-lg border-2 border-white/30 flex-shrink-0 overflow-hidden"
          style={{ background: school.theme.secondaryColor, color: school.theme.primaryColor }}
        >
          <span className="absolute inset-0 flex items-center justify-center">{initials}</span>
          {school.logoUrl && (
            <img
              src={school.logoUrl}
              alt={school.name}
              className="relative z-10 w-full h-full object-cover"
              onError={(event) => {
                event.currentTarget.style.display = 'none';
              }}
            />
          )}
        </div>

        <div className="flex-1 min-w-0">
          <h3 className="font-bold text-white text-sm leading-tight truncate">{school.name}</h3>
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            <span
              className="text-[10px] font-bold px-2 py-0.5 rounded-full"
              style={{ background: school.theme.secondaryColor, color: school.theme.primaryColor }}
            >
              {school.board}
            </span>
            <span className="text-[10px] text-white/80">Est. {school.established}</span>
            <span className="text-[10px] text-white/80">• {school.shortName} • Locked</span>
          </div>
        </div>
      </div>

      <div className="px-5 py-3 bg-white flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-600">
        {school.address && (
          <span className="flex items-start gap-2 min-w-0">
            <MapPin size={12} className="mt-0.5 flex-shrink-0 text-slate-400" />
            <span className="truncate">{school.address}</span>
          </span>
        )}
        <span className="flex items-center gap-2">
          <Award size={12} className="flex-shrink-0 text-slate-400" />
          {school.board} Affiliated
        </span>
        {school.phone && (
          <span className="flex items-center gap-2">
            <Users size={12} className="flex-shrink-0 text-slate-400" />
            {school.phone}
          </span>
        )}
      </div>
    </motion.div>
  );
};

// ── Main Component ────────────────────────────────────────────────────────────

export const SchoolClassSelector: React.FC = () => {
  const {
    selectedSchoolId,
    selectedStandard,
    selectedSection,
    setSelectedStandard,
    setSelectedSection,
    openBulkUpload,
    school,
    classes,
    roster,
    isLoading,
    error,
  } = useIDCardStore();

  const selectedSchool = school && (!selectedSchoolId || school.id === selectedSchoolId) ? school : null;

  const sectionsForStandard = useMemo(() => {
    if (!selectedStandard) return [];
    const found = new Set<string>();
    classes
      .filter((cls) => cls.standard === selectedStandard)
      .forEach((cls) => {
        if (cls.section) found.add(cls.section.toUpperCase());
      });
    const list = Array.from(found).sort();
    return list.length > 0 ? list : sectionLetters.slice(0, 4);
  }, [classes, selectedStandard]);

  const classStudentCount = useMemo(() => {
    if (!selectedStandard) return 0;
    return roster.filter((student) => {
      const matchesStandard =
        student.standard === selectedStandard ||
        student.standard === `Class ${selectedStandard}` ||
        student.class?.startsWith(`Class ${selectedStandard}`);
      if (!matchesStandard) return false;
      if (selectedSection) return student.section?.toUpperCase() === selectedSection;
      return true;
    }).length;
  }, [roster, selectedStandard, selectedSection]);

  const accentColor = selectedSchool?.theme.primaryColor;

  if (isLoading && !school) {
    return (
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-6">
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <div className="w-4 h-4 border-2 border-slate-200 border-t-amber-500 rounded-full animate-spin" />
          Loading school and class data…
        </div>
      </div>
    );
  }

  if (error && !school) {
    return (
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-6">
        <div className="flex items-start gap-2 text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
          <School size={16} className="mt-0.5 flex-shrink-0" />
          <span>Unable to load school data: {error}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-4">
      <div className="flex items-center gap-2 mb-4">
        <div className="p-1.5 bg-amber-100 rounded-lg">
          <School size={16} className="text-amber-600" />
        </div>
        <span className="text-sm font-bold text-slate-700 uppercase tracking-wider">
          School &amp; Class Filter
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 items-end">
        {/* Locked school */}
        <div>
          <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
            School
          </label>
          <div className="flex items-center gap-2 bg-slate-50 border-2 border-slate-200 rounded-xl px-3 h-11">
            <Lock size={14} className="text-slate-400 flex-shrink-0" />
            <div className="text-sm font-semibold text-slate-800 truncate min-w-0">
              {selectedSchool?.name || 'Your School'}
            </div>
            <span className="ml-auto text-[10px] font-bold text-slate-500 flex-shrink-0">
              {selectedSchool?.shortName || 'AUTO'}
            </span>
          </div>
        </div>

        {/* Standards I–XII */}
        <SelectShell
          id="standard-select"
          label="Class / Standard"
          value={selectedStandard || ''}
          onChange={(value) => setSelectedStandard(value || null)}
          disabled={!selectedSchoolId}
          accentColor={accentColor}
        >
          <option value="">— Select Class —</option>
          {STANDARDS.map((standard) => (
            <option key={standard.roman} value={standard.roman}>
              {standard.label}
            </option>
          ))}
        </SelectShell>

        {/* Optional section */}
        <SelectShell
          id="section-select"
          label="Section (optional)"
          value={selectedSection || ''}
          onChange={(value) => setSelectedSection(value || null)}
          disabled={!selectedStandard}
          accentColor={accentColor}
        >
          <option value="">All Sections</option>
          {sectionsForStandard.map((section) => (
            <option key={section} value={section}>
              Section {section}
            </option>
          ))}
        </SelectShell>

        {/* Bulk upload appears only after a class is chosen */}
        <div className="flex items-end">
          <AnimatePresence>
            {selectedStandard && (
              <motion.button
                type="button"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                onClick={openBulkUpload}
                className="w-full h-11 inline-flex items-center justify-center gap-2 px-4 rounded-xl text-sm font-bold text-white shadow-md transition-transform hover:scale-[1.01] active:scale-[0.99]"
                style={{
                  background: `linear-gradient(135deg, ${accentColor || '#1e3a5f'}, ${accentColor || '#1e3a5f'}cc)`,
                }}
              >
                <Upload size={16} />
                Bulk Upload
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </div>

      <AnimatePresence mode="wait">
        {selectedSchool && (
          <div key={selectedSchool.id}>
            <SchoolBadge school={selectedSchool} />

            <AnimatePresence mode="wait">
              {selectedStandard && (
                <motion.div
                  key={`${selectedStandard}-${selectedSection || 'all'}`}
                  initial={{ opacity: 0, x: 8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -8 }}
                  transition={{ duration: 0.2 }}
                  className="mt-3 flex items-center gap-3 px-4 py-3 rounded-xl border"
                  style={{
                    background: `${selectedSchool.theme.primaryColor}12`,
                    borderColor: `${selectedSchool.theme.primaryColor}40`,
                  }}
                >
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0"
                    style={{ background: selectedSchool.theme.primaryColor }}
                  >
                    <BookOpen size={16} className="text-white" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-slate-800 text-sm truncate">
                      {standardLabel(selectedStandard)}
                      {selectedSection ? ` — Section ${selectedSection}` : ' — All Sections'}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Use Bulk Upload to import students and generate ID cards for this class.
                    </div>
                  </div>
                  <div
                    className="flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full"
                    style={{
                      background: `${selectedSchool.theme.primaryColor}22`,
                      color: selectedSchool.theme.primaryColor,
                    }}
                  >
                    <Users size={11} />
                    {classStudentCount}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </AnimatePresence>

      {!selectedStandard && (
        <div className="mt-3 flex items-center gap-2 text-xs text-slate-400 bg-slate-50 px-4 py-2.5 rounded-xl border border-dashed border-slate-200">
          <BookOpen size={13} />
          Choose a class between I and XII to download the student Excel template and start a bulk upload.
        </div>
      )}
    </div>
  );
};
