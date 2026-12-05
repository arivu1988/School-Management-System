import React, { useState, useEffect } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import { useAcademicStore } from '../../store/academicStore';

export const NewTerm = () => {
  const navigate = useNavigate();
  const { academicYears, terms, selectedYearId, fetchAcademicData, addTerm } = useAcademicStore();
  const [academicYearId, setAcademicYearId] = useState('');
  const [termId, setTermId] = useState('');
  const [name, setName] = useState('');
  const [sequence, setSequence] = useState('1');
  const [seqTouched, setSeqTouched] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [status, setStatus] = useState<'Active' | 'Upcoming'>('Upcoming');
  const [isCurrent, setIsCurrent] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchAcademicData();
  }, [fetchAcademicData]);

  const uniqueAcademicYears = React.useMemo(() => {
    const seen = new Map<string, (typeof academicYears)[number]>();
    for (const ay of academicYears) {
      const key = ay.name.trim();
      const existing = seen.get(key);
      if (!existing || ay.isCurrent || ay.id === selectedYearId) {
        seen.set(key, ay);
      }
    }
    return Array.from(seen.values());
  }, [academicYears, selectedYearId]);

  useEffect(() => {
    if (!academicYearId && uniqueAcademicYears.length > 0) {
      const defaultYear =
        uniqueAcademicYears.find((y) => y.id === selectedYearId && y.status !== 'Archived') ||
        uniqueAcademicYears.find((y) => y.isCurrent && y.status !== 'Archived') ||
        uniqueAcademicYears.find((y) => y.status !== 'Archived') ||
        uniqueAcademicYears[0];
      if (defaultYear) {
        setAcademicYearId(defaultYear.id);
      }
    }
  }, [uniqueAcademicYears, selectedYearId, academicYearId]);

  const selectedYear = academicYears.find((y) => y.id === academicYearId);
  const isYearArchived = selectedYear?.status === 'Archived';

  useEffect(() => {
    if (!academicYearId || seqTouched) return;
    const yt = terms.filter((t) => t.academicYearId === academicYearId);
    const maxSeq = yt.reduce((max, t) => Math.max(max, Number(t.sequence || 0)), 0);
    setSequence(String(maxSeq + 1));
  }, [academicYearId, terms, seqTouched]);

  const handleSave = async () => {
    if (isYearArchived) {
      toast.error('Cannot add terms to an Archived academic year');
      return;
    }
    if (!academicYearId || !termId.trim() || !name.trim() || !startDate || !endDate) {
      toast.error('Please fill all required fields');
      return;
    }
    const seq = Number(sequence);
    if (!Number.isInteger(seq) || seq < 1) {
      toast.error('Sequence must be a positive integer');
      return;
    }
    if (new Date(startDate) > new Date(endDate)) {
      toast.error('Start date cannot be after End date');
      return;
    }
    if (selectedYear && (startDate < selectedYear.startDate || endDate > selectedYear.endDate)) {
      toast.error(`Term dates must fall within the academic year (${selectedYear.startDate} to ${selectedYear.endDate})`);
      return;
    }
    const yearTerms = terms.filter((t) => t.academicYearId === academicYearId);
    if (yearTerms.some((t) => t.name.trim().toLowerCase() === name.trim().toLowerCase())) {
      toast.error('A term with this name already exists in this academic year');
      return;
    }
    if (yearTerms.some((t) => (t.termCode || '').trim().toLowerCase() === termId.trim().toLowerCase())) {
      toast.error('A term with this Term ID already exists in this academic year');
      return;
    }
    if (yearTerms.some((t) => Number(t.sequence) === seq)) {
      toast.error(`A term with sequence ${seq} already exists in this academic year`);
      return;
    }
    const overlapping = yearTerms.find((t) => t.startDate <= endDate && t.endDate >= startDate);
    if (overlapping) {
      toast.error(`Term dates overlap with existing term "${overlapping.name}" (${overlapping.startDate} to ${overlapping.endDate})`);
      return;
    }
    if (isCurrent && status !== 'Active') {
      toast.error('Only an Active term can be marked as the current term');
      return;
    }

    setSaving(true);
    try {
      await addTerm({
        id: termId.trim(),
        termCode: termId.trim(),
        academicYearId,
        name: name.trim(),
        sequence: seq,
        startDate,
        endDate,
        isCurrent,
        status,
      });
      toast.success('Term created successfully');
      navigate('/admin/terms');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to save term');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full p-1 sm:p-2 text-slate-800">
      {/* Breadcrumbs */}
      <div className="flex items-center text-sm text-slate-500 mb-4 flex-wrap">
        <NavLink to="/admin" className="hover:text-amber-600 transition-colors">School Admin</NavLink>
        <span className="mx-2">/</span>
        <NavLink to="/admin/academic-years" className="hover:text-amber-600 transition-colors">Academic Years</NavLink>
        <span className="mx-2">/</span>
        <span className="hover:text-amber-600 transition-colors cursor-pointer">{selectedYear?.name || 'Academic Year'}</span>
        <span className="mx-2">/</span>
        <NavLink to="/admin/terms" className="hover:text-amber-600 transition-colors text-amber-600">Terms</NavLink>
        <span className="mx-2">/</span>
        <span className="text-slate-700">Add Term</span>
      </div>

      {/* Page Title */}
      <div className="mb-4">
        <h1 className="text-xl font-normal text-slate-900 mb-1">Add Term — New Term</h1>      </div>

      {/* Form Card */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden"
      >
        <div className="p-4 border-b border-slate-100 bg-slate-50/50">
          <h2 className="text-base font-semibold text-slate-800">Term Details</h2>
        </div>

        <div className="p-4 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Academic Year */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Academic Year <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <select
                  value={academicYearId}
                  onChange={(e) => setAcademicYearId(e.target.value)}
                  className="w-full pl-3 pr-10 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm appearance-none bg-white transition-shadow text-slate-900"
                >
                  {uniqueAcademicYears.length === 0 ? (
                    <option value="">No academic years found</option>
                  ) : (
                    uniqueAcademicYears.map((ay) => (
                      <option key={ay.id} value={ay.id}>
                        {ay.name}
                      </option>
                    ))
                  )}
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-slate-400">
                  <ChevronDown className="h-4 w-4" />
                </div>
              </div>
            </div>

            {/* Term ID */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Term ID <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={termId}
                onChange={(e) => setTermId(e.target.value)}
                placeholder="e.g. T4"
                className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm transition-shadow"
              />
            </div>

            {/* Term Name */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Term Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Term 4"
                className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm transition-shadow"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Sequence */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Sequence <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                min={1}
                value={sequence}
                onChange={(e) => {
                  setSeqTouched(true);
                  setSequence(e.target.value);
                }}
                placeholder="e.g. 4"
                className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm transition-shadow"
              />
              <p className="mt-1 text-xs text-slate-400">
                Order within the academic year.
              </p>
            </div>

            {/* Start Date */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Start Date <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm transition-shadow text-slate-700"
                />
              </div>
            </div>

            {/* End Date */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                End Date <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm transition-shadow text-slate-700"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Status */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Status <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <select
                  value={status}
                  onChange={(e) => {
                    const nextStatus = e.target.value as 'Active' | 'Upcoming';
                    setStatus(nextStatus);
                    if (nextStatus !== 'Active') {
                      setIsCurrent(false);
                    }
                  }}
                  className="w-full pl-3 pr-10 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm appearance-none bg-white transition-shadow"
                >
                  <option value="Upcoming">Upcoming</option>
                  <option value="Active">Active</option>
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-slate-500">
                  <ChevronDown className="h-4 w-4" />
                </div>
              </div>
            </div>

            {/* Mark as Current Term */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Mark as Current Term
              </label>
              <div className="flex items-center mt-2">
                <button
                  type="button"
                  onClick={() => {
                    const next = !isCurrent;
                    setIsCurrent(next);
                    if (next && status !== 'Active') {
                      setStatus('Active');
                    }
                  }}
                  className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2 ${isCurrent ? 'bg-amber-500' : 'bg-slate-200'
                    }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${isCurrent ? 'translate-x-4' : 'translate-x-0'
                      }`}
                  />
                </button>
                <span className="ml-3 text-sm text-slate-700 font-medium">Current</span>
              </div>
            </div>
          </div>

          {isYearArchived && (
            <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-sm">
              Selected academic year is <strong>Archived</strong>. New terms cannot be added to an archived year.
            </div>
          )}

          <div className="pt-4 flex items-center gap-3">
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || isYearArchived}
              className="px-3 py-1.5 bg-gradient-to-r from-amber-500 to-amber-600 text-white text-sm font-medium rounded-md shadow-sm hover:from-amber-600 hover:to-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2 transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? 'Saving...' : 'Save Term'}
            </button>
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="px-2 py-1 bg-white text-slate-700 text-sm font-medium rounded-md border border-slate-300 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-500 focus:ring-offset-2 transition-all active:scale-95">
              Cancel
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
