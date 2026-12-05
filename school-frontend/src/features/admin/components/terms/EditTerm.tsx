import React, { useState, useEffect } from 'react';
import { NavLink, useNavigate, useLocation, useParams } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import { useAcademicStore, Term } from '../../store/academicStore';

export const EditTerm = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams<{ id?: string }>();
  const { academicYears, terms, selectedYearId, fetchAcademicData, updateTerm } = useAcademicStore();

  const searchParams = new URLSearchParams(location.search);
  const targetId = params.id || searchParams.get('id') || location.state?.termId || location.state?.term?.id;

  const [saving, setSaving] = useState(false);
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [initialStatus, setInitialStatus] = useState<Term['status']>('Upcoming');
  const [form, setForm] = useState<{
    id: string;
    academicYearId: string;
    termCode: string;
    name: string;
    sequence: string;
    startDate: string;
    endDate: string;
    status: Term['status'];
    isCurrent: boolean;
  }>({
    id: '',
    academicYearId: '',
    termCode: '',
    name: '',
    sequence: '1',
    startDate: '',
    endDate: '',
    status: 'Upcoming',
    isCurrent: false,
  });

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

  const matchedTerm = React.useMemo(() => {
    if (targetId) {
      return terms.find((t) => t.id === targetId) || (location.state?.term?.id === targetId ? location.state.term : null);
    }
    return location.state?.term || null;
  }, [targetId, terms, location.state]);

  useEffect(() => {
    if (matchedTerm && loadedId !== matchedTerm.id) {
      const termStatus = matchedTerm.status || (matchedTerm.isCurrent ? 'Active' : 'Upcoming');
      setInitialStatus(termStatus);
      setLoadedId(matchedTerm.id);
      setForm({
        id: matchedTerm.id || '',
        academicYearId: matchedTerm.academicYearId || selectedYearId || uniqueAcademicYears[0]?.id || '',
        termCode: matchedTerm.termCode || '',
        name: matchedTerm.name || '',
        sequence: String(matchedTerm.sequence || 1),
        startDate: matchedTerm.startDate ? String(matchedTerm.startDate).slice(0, 10) : '',
        endDate: matchedTerm.endDate ? String(matchedTerm.endDate).slice(0, 10) : '',
        status: termStatus,
        isCurrent: termStatus === 'Closed' ? false : Boolean(matchedTerm.isCurrent),
      });
    }
  }, [matchedTerm, loadedId, selectedYearId, uniqueAcademicYears]);

  const selectedYear = academicYears.find((y) => y.id === form.academicYearId);
  const isReadOnly = initialStatus === 'Closed' || selectedYear?.status === 'Archived';

  const allowedStatuses: Term['status'][] =
    initialStatus === 'Upcoming'
      ? ['Upcoming', 'Active']
      : initialStatus === 'Active'
      ? ['Active', 'Closed']
      : ['Closed'];

  const handleSave = async () => {
    if (isReadOnly) {
      toast.error(initialStatus === 'Closed' ? 'Closed terms are read-only' : 'Cannot modify terms of an Archived academic year');
      return;
    }
    if (!form.academicYearId || !form.termCode.trim() || !form.name.trim() || !form.startDate || !form.endDate) {
      toast.error('Please fill all required fields');
      return;
    }
    const seq = Number(form.sequence);
    if (!Number.isInteger(seq) || seq < 1) {
      toast.error('Sequence must be a positive integer');
      return;
    }
    if (new Date(form.startDate) > new Date(form.endDate)) {
      toast.error('Start date cannot be after End date');
      return;
    }
    if (selectedYear && (form.startDate < selectedYear.startDate || form.endDate > selectedYear.endDate)) {
      toast.error(`Term dates must fall within the academic year (${selectedYear.startDate} to ${selectedYear.endDate})`);
      return;
    }
    const yearTerms = terms.filter((t) => t.academicYearId === form.academicYearId && t.id !== form.id);
    if (yearTerms.some((t) => t.name.trim().toLowerCase() === form.name.trim().toLowerCase())) {
      toast.error('A term with this name already exists in this academic year');
      return;
    }
    if (yearTerms.some((t) => (t.termCode || '').trim().toLowerCase() === form.termCode.trim().toLowerCase())) {
      toast.error('A term with this Term ID already exists in this academic year');
      return;
    }
    if (yearTerms.some((t) => Number(t.sequence) === seq)) {
      toast.error(`A term with sequence ${seq} already exists in this academic year`);
      return;
    }
    const overlapping = yearTerms.find((t) => t.startDate <= form.endDate && t.endDate >= form.startDate);
    if (overlapping) {
      toast.error(`Term dates overlap with existing term "${overlapping.name}" (${overlapping.startDate} to ${overlapping.endDate})`);
      return;
    }
    const effectiveIsCurrent = form.status === 'Closed' ? false : form.isCurrent;
    if (effectiveIsCurrent && form.status !== 'Active') {
      toast.error('Only an Active term can be marked as the current term');
      return;
    }

    setSaving(true);
    try {
      await updateTerm(form.id, {
        academicYearId: form.academicYearId,
        termCode: form.termCode.trim(),
        name: form.name.trim(),
        sequence: seq,
        startDate: form.startDate,
        endDate: form.endDate,
        status: form.status,
        isCurrent: effectiveIsCurrent,
      });
      toast.success('Term updated successfully');
      navigate('/admin/terms');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to update term');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full p-1 sm:p-2 text-slate-800">
      {/* Breadcrumbs */}
      <div className="flex items-center text-sm text-slate-500 mb-6 flex-wrap">
        <NavLink to="/admin" className="hover:text-amber-600 transition-colors">School Admin</NavLink>
        <span className="mx-2">/</span>
        <NavLink to="/admin/academic-years" className="hover:text-amber-600 transition-colors">Academic Years</NavLink>
        <span className="mx-2">/</span>
        <span className="hover:text-amber-600 transition-colors cursor-pointer">{selectedYear?.name || 'Academic Year'}</span>
        <span className="mx-2">/</span>
        <NavLink to="/admin/terms" className="hover:text-amber-600 transition-colors text-amber-600">Terms</NavLink>
        <span className="mx-2">/</span>
        <span className="text-slate-700">Edit {form.name || 'Term'}</span>
      </div>

      {/* Page Title */}
      <div className="mb-8">
        <h1 className="text-xl font-normal text-slate-900 mb-1">Edit Term — {form.name || 'Term'}</h1>
      </div>

      {/* Form Card */}
      {!matchedTerm && terms.length > 0 ? (
        <div className="bg-white rounded-lg shadow-sm border border-slate-200 p-8 text-center">
          <h2 className="text-base font-semibold text-slate-800 mb-2">Term not found</h2>
          <p className="text-sm text-slate-500 mb-4">The requested term could not be found.</p>
          <button
            type="button"
            onClick={() => navigate('/admin/terms')}
            className="px-3 py-1.5 bg-amber-600 text-white text-sm font-medium rounded-md hover:bg-amber-700"
          >
            Back to Terms
          </button>
        </div>
      ) : (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden"
      >
        <div className="p-6 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-800">Term Details</h2>
          {isReadOnly && (
            <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200">
              Read-Only ({initialStatus === 'Closed' ? 'Closed Term' : 'Archived Year'})
            </span>
          )}
        </div>

        <div className="p-6 space-y-6">
          {isReadOnly && (
            <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-sm">
              {initialStatus === 'Closed'
                ? 'This term is Closed and locked as read-only.'
                : 'The parent academic year is Archived. Terms in an archived year cannot be modified.'}
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Academic Year */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Academic Year <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <select
                  value={form.academicYearId}
                  disabled={isReadOnly}
                  onChange={(e) => setForm({ ...form, academicYearId: e.target.value })}
                  className="w-full pl-3 pr-10 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm appearance-none bg-white transition-shadow text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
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
                value={form.termCode}
                onChange={(e) => setForm({ ...form, termCode: e.target.value })}
                placeholder="e.g. T2"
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
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Term 2"
                className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm transition-shadow"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Sequence */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Sequence <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                value={form.sequence}
                onChange={(e) => setForm({ ...form, sequence: e.target.value })}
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
              <input
                type="date"
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm transition-shadow text-slate-700"
              />
            </div>

            {/* End Date */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                End Date <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                value={form.endDate}
                onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm transition-shadow text-slate-700"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Status */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Status <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <select
                  value={form.status}
                  disabled={isReadOnly}
                  onChange={(e) => {
                    const nextStatus = e.target.value as Term['status'];
                    setForm({
                      ...form,
                      status: nextStatus,
                      isCurrent: nextStatus === 'Active' ? form.isCurrent : false,
                    });
                  }}
                  className="w-full pl-3 pr-10 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm appearance-none bg-white transition-shadow disabled:bg-slate-50 disabled:text-slate-500"
                >
                  {allowedStatuses.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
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
                  disabled={isReadOnly || form.status === 'Closed'}
                  onClick={() => {
                    const next = !form.isCurrent;
                    setForm({
                      ...form,
                      isCurrent: next,
                      status: next && form.status === 'Upcoming' ? 'Active' : form.status,
                    });
                  }}
                  className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${form.isCurrent ? 'bg-amber-500' : 'bg-slate-200'}`}
                >
                  <span
                    className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${form.isCurrent ? 'translate-x-4' : 'translate-x-0'}`}
                  />
                </button>
                <span className="ml-3 text-sm text-slate-700 font-medium">Current</span>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="pt-6 flex items-center gap-3">
            {!isReadOnly && (
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="px-3 py-1.5 bg-gradient-to-r from-amber-500 to-amber-600 text-white text-sm font-medium rounded-md shadow-sm hover:from-amber-600 hover:to-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2 transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/admin/terms')}
              className="px-3 py-1.5 bg-white text-slate-700 text-sm font-medium rounded-md border border-slate-300 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-500 focus:ring-offset-2 transition-all active:scale-95">
              {isReadOnly ? 'Back to Terms' : 'Cancel'}
            </button>
          </div>
        </div>
      </motion.div>
      )}
    </div>
  );
};
