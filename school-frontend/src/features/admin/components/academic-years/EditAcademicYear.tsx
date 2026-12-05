import React, { useState, useEffect } from 'react';
import { NavLink, useNavigate, useLocation, useParams } from 'react-router-dom';
import { ChevronDown, Calendar, Plus } from 'lucide-react';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import clsx from 'clsx';
import { useAcademicStore, AYStatus, TermPattern, Holiday } from '../../store/academicStore';

const termPatterns: { value: TermPattern; label: string; desc: string }[] = [
  { value: 'Annual', label: 'Annual', desc: 'Single term for the entire year' },
  { value: 'Semester', label: 'Semester', desc: '2 terms — 6 months each' },
  { value: 'Trimester', label: 'Trimester', desc: '3 terms — 4 months each' },
  { value: 'Custom', label: 'Custom', desc: 'Define your own term structure' },
];

export const EditAcademicYear = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams<{ id?: string }>();
  const isView = location.state?.mode === 'view';

  const { academicYears, updateAcademicYear, fetchAcademicData } = useAcademicStore();

  const searchParams = new URLSearchParams(location.search);
  const targetId = params.id || searchParams.get('id') || location.state?.yearId || location.state?.academicYear?.id;

  const [saving, setSaving] = useState(false);
  const [initialStatus, setInitialStatus] = useState<AYStatus>('Draft');
  const [newHoliday, setNewHoliday] = useState({ date: '', name: '' });
  const [form, setForm] = useState<{
    id: string;
    academicCode: string;
    name: string;
    startDate: string;
    endDate: string;
    status: AYStatus;
    isCurrent: boolean;
    termPattern: TermPattern;
    holidays: Holiday[];
  }>({
    id: '',
    academicCode: '',
    name: '',
    startDate: '',
    endDate: '',
    status: 'Draft',
    isCurrent: false,
    termPattern: 'Annual',
    holidays: [],
  });

  useEffect(() => {
    fetchAcademicData();
  }, [fetchAcademicData]);

  useEffect(() => {
    const year =
      academicYears.find((y) => y.id === targetId) ||
      location.state?.academicYear ||
      (academicYears.length > 0 ? academicYears.find((y) => y.isCurrent) || academicYears[0] : null);

    if (year) {
      const yrStatus = year.status || (year.isCurrent ? 'Active' : 'Draft');
      setInitialStatus(yrStatus);
      setForm({
        id: year.id || '',
        academicCode: year.academicCode || '',
        name: year.name || '',
        startDate: year.startDate ? String(year.startDate).slice(0, 10) : '',
        endDate: year.endDate ? String(year.endDate).slice(0, 10) : '',
        status: yrStatus,
        isCurrent: Boolean(year.isCurrent),
        termPattern: (year.termPattern as TermPattern) || 'Annual',
        holidays: Array.isArray(year.holidays) ? year.holidays : [],
      });
    }
  }, [targetId, academicYears, location.state]);

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast.error('Academic Year name is required');
      return;
    }
    if (academicYears.some((y) => y.id !== form.id && y.name.trim().toLowerCase() === form.name.trim().toLowerCase())) {
      toast.error('An academic year with this name already exists');
      return;
    }
    if (!form.startDate || !form.endDate) {
      toast.error('Start date and End date are required');
      return;
    }
    if (new Date(form.startDate) > new Date(form.endDate)) {
      toast.error('Start date cannot be after End date');
      return;
    }

    setSaving(true);
    try {
      await updateAcademicYear(form.id, {
        academicCode: form.academicCode.trim() || undefined,
        name: form.name.trim(),
        startDate: form.startDate,
        endDate: form.endDate,
        status: form.status,
        isCurrent: form.isCurrent,
        termPattern: form.termPattern,
        holidays: form.holidays,
      });

      toast.success('Academic Year updated successfully');
      navigate('/admin/academic-years');
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to update academic year';
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full p-1 sm:p-2">
      {/* Breadcrumbs */}
      <div className="flex items-center text-sm text-slate-500 mb-4 flex-wrap">
        <NavLink to="/admin" className="hover:text-amber-600 transition-colors">School Admin</NavLink>
        <span className="mx-2">/</span>
        <NavLink to="/admin/academic-years" className="hover:text-amber-600 transition-colors text-amber-600">Academic Years</NavLink>
        <span className="mx-2">/</span>
        <span className="text-slate-700">{isView ? 'View' : 'Edit'}</span>
      </div>

      {/* Page Title */}
      <div className="mb-4">
        <h1 className="text-xl font-normal text-slate-900 mb-1">{isView ? 'View Academic Year' : 'Edit Academic Year'}</h1>
      </div>

      {/* Form Card */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden"
      >
        <div className="p-4 border-b border-slate-100 bg-slate-50/50">
          <h2 className="text-base font-semibold text-slate-800">Academic Year Details</h2>
        </div>

        <div className="p-4 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Academic ID */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Academic ID <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={form.academicCode || form.id}
                disabled
                placeholder="e.g. AY2728"
                className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm bg-slate-50 text-slate-500 cursor-not-allowed focus:outline-none text-sm"
              />
              <p className="mt-1 text-xs text-slate-400">
                Unique identifier for the academic year.
              </p>
            </div>

            {/* Academic Year Name */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Academic Year Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                disabled={isView}
                placeholder="e.g. 2025 - 2026"
                className={`w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm transition-shadow ${isView ? 'bg-slate-50 text-slate-500' : ''}`}
              />
            </div>

            {/* Status */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Status <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value as AYStatus })}
                  disabled={isView}
                  className={`w-full pl-3 pr-10 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm appearance-none transition-shadow ${isView ? 'bg-slate-50 text-slate-500' : 'bg-white'}`}
                >
                  <option value="Draft" disabled={initialStatus !== 'Draft'}>Draft</option>
                  <option value="Active" disabled={initialStatus !== 'Draft' && initialStatus !== 'Active'}>Active</option>
                  <option value="Closing" disabled={initialStatus !== 'Active' && initialStatus !== 'Closing'}>Closing</option>
                  <option value="Archived" disabled={initialStatus !== 'Closing' && initialStatus !== 'Archived'}>Archived</option>
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-slate-500">
                  <ChevronDown className="h-4 w-4" />
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Start Date */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Start Date <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <input
                  type="date"
                  value={form.startDate}
                  onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                  disabled={isView}
                  className={`w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm transition-shadow ${isView ? 'bg-slate-50 text-slate-500' : 'text-slate-700'}`}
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
                  value={form.endDate}
                  onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                  disabled={isView}
                  className={`w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm transition-shadow ${isView ? 'bg-slate-50 text-slate-500' : 'text-slate-700'}`}
                />
              </div>
            </div>

            {/* Mark as Current Year */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Mark as Current Year
              </label>
              <div className="flex items-center mt-2">
                <button
                  type="button"
                  disabled={isView}
                  onClick={() => {
                    const nextCurrent = !form.isCurrent;
                    setForm({
                      ...form,
                      isCurrent: nextCurrent,
                      status: nextCurrent ? 'Active' : form.status,
                    });
                  }}
                  className={`relative inline-flex h-5 w-9 flex-shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2 ${isView ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'} ${form.isCurrent ? 'bg-amber-500' : 'bg-slate-200'}`}
                >
                  <span
                    className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${form.isCurrent ? 'translate-x-4' : 'translate-x-0'}`}
                  />
                </button>
                <span className="ml-3 text-sm text-slate-700 font-medium">Set as active academic year</span>
              </div>
              <p className="mt-2 text-xs text-slate-400">
                Only one year can be current at a time.
              </p>
            </div>
          </div>

          {/* Term Pattern Selector */}
          <div>
            <label className="block text-sm font-bold text-slate-800 mb-3">Term Pattern</label>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {termPatterns.map((tp) => (
                <div
                  key={tp.value}
                  onClick={() => !isView && setForm({ ...form, termPattern: tp.value })}
                  className={clsx(
                    'p-3 rounded-lg border-2 transition-all',
                    isView ? 'cursor-default opacity-80' : 'cursor-pointer',
                    form.termPattern === tp.value
                      ? 'border-amber-500 bg-amber-50 shadow-sm'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  )}
                >
                  <div className={clsx('text-sm font-semibold mb-1', form.termPattern === tp.value ? 'text-amber-700' : 'text-slate-700')}>{tp.label}</div>
                  <div className="text-xs text-slate-500">{tp.desc}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Holidays */}
          <div className="border-t border-slate-100 pt-4">
            <label className="block text-sm font-bold text-slate-800 mb-3">
              <Calendar className="inline w-4 h-4 mr-1 text-amber-500" /> Holidays & Non-Working Days
            </label>
            {!isView && (
              <div className="flex items-end gap-3 mb-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Date</label>
                  <input type="date" value={newHoliday.date} onChange={(e) => setNewHoliday({ ...newHoliday, date: e.target.value })} className="px-3 py-1.5 border border-slate-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-amber-500" />
                </div>
                <div className="flex-1">
                  <label className="block text-xs text-slate-500 mb-1">Name</label>
                  <input type="text" placeholder="e.g. Republic Day" value={newHoliday.name} onChange={(e) => setNewHoliday({ ...newHoliday, name: e.target.value })} className="w-full px-3 py-1.5 border border-slate-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-amber-500" />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!newHoliday.date || !newHoliday.name.trim()) {
                      toast.error('Please enter both holiday date and name');
                      return;
                    }
                    setForm({
                      ...form,
                      holidays: [...form.holidays, { id: `H${form.holidays.length}`, date: newHoliday.date, name: newHoliday.name.trim(), type: 'Holiday' }],
                    });
                    setNewHoliday({ date: '', name: '' });
                  }}
                  className="px-3 py-1.5 bg-slate-100 text-slate-700 rounded-md text-sm font-medium hover:bg-slate-200 transition-colors flex items-center gap-1"
                >
                  <Plus size={14} /> Add
                </button>
              </div>
            )}
            {form.holidays.length > 0 ? (
              <div className="space-y-1">
                {form.holidays.map((h, i) => (
                  <div key={h.id || i} className="flex items-center justify-between px-3 py-2 bg-slate-50 rounded-md">
                    <span className="text-sm text-slate-700">{h.date} — {h.name}</span>
                    {!isView && (
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, holidays: form.holidays.filter((_, j) => j !== i) })}
                        className="text-xs text-red-500 hover:text-red-700"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">No holidays added.</p>
            )}
          </div>

          <div className="pt-4 flex items-center gap-3">
            {!isView && (
              <button 
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="px-3 py-1.5 bg-gradient-to-r from-amber-500 to-amber-600 text-white text-sm font-medium rounded-md shadow-sm hover:from-amber-600 hover:to-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2 transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
              >
                {saving ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  'Save Changes'
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/admin/academic-years')}
              className="px-3 py-1.5 bg-white text-slate-700 text-sm font-medium rounded-md border border-slate-300 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-500 focus:ring-offset-2 transition-all active:scale-95">
              {isView ? 'Back' : 'Cancel'}
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
