import React, { useState, useEffect, useMemo } from 'react';
import { NavLink, useNavigate, useParams } from 'react-router-dom';
import { ChevronDown, Calendar, ArrowUpDown, Loader2 } from 'lucide-react';
import { motion } from 'framer-motion';
import clsx from 'clsx';
import { api } from '../../../lib/axios';
import toast from 'react-hot-toast';

interface SectionOption { id: string; name: string; class_master_id?: string; class_name?: string; class_year_offering_id?: string; }
interface YearOption { id: string; name: string; is_current?: boolean; status?: string; }

const ENROLLMENT_STATUSES = ['Active', 'Promoted', 'Retained', 'Graduated', 'TransferredOut', 'Withdrawn'];

export const EnrollStudent = () => {
  const navigate = useNavigate();
  const { id } = useParams();

  const [studentName, setStudentName] = useState('');
  const [history, setHistory] = useState<any[]>([]);

  const [sections, setSections] = useState<SectionOption[]>([]);
  const [years, setYears] = useState<YearOption[]>([]);

  const [academicYearId, setAcademicYearId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [classId, setClassId] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [enrollDate, setEnrollDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [exitDate, setExitDate] = useState('');
  const [status, setStatus] = useState('Active');
  const [saving, setSaving] = useState(false);

  const [sortConfig, setSortConfig] = useState<{ key: string, direction: 'asc' | 'desc' } | null>(null);

  // load student + enrollment history
  useEffect(() => {
    if (!id) return;
    api.get(`/students/${id}`).then(res => {
      const stu = res.data?.student || res.data?.data;
      if (stu) {
        setStudentName(`${stu.first_name || ''} ${stu.last_name || ''}`.trim() || 'Student');
      }
    }).catch(() => {});
  }, [id]);

  // load sections + academic years
  useEffect(() => {
    api.get('/admin/sections').then(res => {
      const rows = Array.isArray(res.data?.sections) ? res.data.sections : Array.isArray(res.data?.data) ? res.data.data : [];
      setSections(rows.map((s: any) => ({ id: String(s.id), name: s.name, class_master_id: s.class_master_id ? String(s.class_master_id) : undefined, class_name: s.class_name, class_year_offering_id: s.class_year_offering_id ? String(s.class_year_offering_id) : undefined })));
    }).catch(() => {});
    api.get('/admin/academic-years').then(res => {
      const rows = Array.isArray(res.data?.data) ? res.data.data : [];
      setYears(rows.map((y: any) => ({ id: String(y.id), name: y.name, is_current: y.is_current, status: y.status })));
      const current = rows.find((y: any) => y.is_current) || rows[0];
      if (current) setAcademicYearId(String(current.id));
    }).catch(() => {});
  }, []);

  // load real enrollment history
  useEffect(() => {
    if (!id) return;
    api.get('/admin/enrollment', { params: { limit: 1000 } }).then(res => {
      const rows = Array.isArray(res.data?.enrollments) ? res.data.enrollments : Array.isArray(res.data?.data) ? res.data.data : [];
      const mine = rows.filter((r: any) => String(r.student_uuid) === String(id));
      setHistory(mine.map((r: any) => ({
        year: (years.find(y => y.id === String(r.academic_year_id))?.name) || r.academic_year_name || r.academic_year || '—',
        class: [r.class_name, r.section_name].filter(Boolean).join(' ') || r.class_name || '—',
        enrollDate: r.enroll_date ? String(r.enroll_date).slice(0, 10) : (r.enrolled_at ? String(r.enrolled_at).slice(0, 10) : '—'),
        exitDate: r.exit_date ? String(r.exit_date).slice(0, 10) : 'Present',
        status: r.status || 'Active',
      })));
    }).catch(() => setHistory([]));
  }, [id]);

  const sortedHistory = useMemo(() => {
    let sortableData = [...history];
    if (sortConfig !== null) {
      sortableData.sort((a: any, b: any) => {
        if (a[sortConfig.key] < b[sortConfig.key]) return sortConfig.direction === 'asc' ? -1 : 1;
        if (a[sortConfig.key] > b[sortConfig.key]) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
      });
    }
    return sortableData;
  }, [history, sortConfig]);

  const requestSort = (key: string) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') direction = 'desc';
    setSortConfig({ key, direction });
  };

  const handleSave = async () => {
    if (!id) return;
    if (!sectionId) { toast.error('Section is required.'); return; }
    if (!academicYearId) { toast.error('Academic year is required.'); return; }
    if (!enrollDate) { toast.error('Enrollment date is required.'); return; }
    if (exitDate && exitDate < enrollDate) { toast.error('Exit date cannot precede enrollment date.'); return; }

    setSaving(true);
    try {
      const res = await api.post('/admin/enrollment', {
        studentId: id,
        sectionId,
        academicYearId,
        classId: classId || undefined,
        rollNumber: rollNumber.trim() || undefined,
      });
      const enrollmentId = res.data?.enrollment?.id || res.data?.data?.id || res.data?.id;
      // persist enrollment status / dates / enroll_date via PUT /api/admin/enrollment/:id
      if (enrollmentId) {
        await api.put(`/admin/enrollment/${enrollmentId}`, {
          status,
          enrollDate,
          exitDate: exitDate || null,
        }).catch((e: any) => { throw e; });
      }
      toast.success('Student enrolled successfully');
      navigate('/students');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to enroll student');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full p-1 sm:p-2 text-slate-800">
      <div className="flex items-center text-sm text-slate-500 mb-4 flex-wrap">
        <NavLink to="/students" className="hover:text-amber-600 transition-colors">Students & Parents</NavLink>
        <span className="mx-2">/</span>
        <NavLink to="/students" className="hover:text-amber-600 transition-colors">Students</NavLink>
        <span className="mx-2">/</span>
        <span className="hover:text-amber-600 transition-colors cursor-pointer">{id || '—'}</span>
        <span className="mx-2">/</span>
        <span className="text-slate-700">Enroll</span>
      </div>

      <div className="mb-4"><h1 className="text-xl font-normal text-slate-900 mb-1">Class Enrollment</h1></div>

      <div className="mb-4 p-3 bg-yellow-50 border-l-4 border-yellow-400 rounded-r-md">
        <span className="text-sm text-yellow-800">
          Student: <strong>{studentName || 'Loading…'}</strong> - ID: <strong>{id || '—'}</strong>
        </span>
      </div>

      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-100 bg-slate-50/50"><h2 className="text-base font-semibold text-slate-800">Enrollment Details</h2></div>

        <div className="p-4 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Academic Year <span className="text-red-500">*</span></label>
              <div className="relative">
                <select value={academicYearId} onChange={(e) => setAcademicYearId(e.target.value)} className="w-full pl-3 pr-10 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm appearance-none bg-white transition-shadow text-slate-900">
                  {years.length === 0 && <option value="">— Select —</option>}
                  {years.map(y => <option key={y.id} value={y.id}>{y.name}</option>)}
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-slate-500"><ChevronDown className="h-4 w-4" /></div>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Section <span className="text-red-500">*</span></label>
              <div className="relative">
                <select value={sectionId} onChange={(e) => { const sid = e.target.value; setSectionId(sid); const s = sections.find(x => x.id === sid); setClassId(s?.class_master_id || ''); }} className="w-full pl-3 pr-10 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm appearance-none bg-white transition-shadow text-slate-900">
                  <option value="">— Select —</option>
                  {sections.map(s => <option key={s.id} value={s.id}>{[s.class_name, s.name].filter(Boolean).join(' ')}</option>)}
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-slate-500"><ChevronDown className="h-4 w-4" /></div>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Enrollment No. (Roll Number)</label>
              <input type="text" value={rollNumber} onChange={(e) => setRollNumber(e.target.value)} placeholder="Additional enrollment ref (optional)" className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm transition-shadow" />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Enrollment Date <span className="text-red-500">*</span></label>
              <div className="relative">
                <input type="date" value={enrollDate} onChange={(e) => setEnrollDate(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm transition-shadow text-slate-700" />
                <Calendar className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Exit Date</label>
              <div className="relative">
                <input type="date" value={exitDate} onChange={(e) => setExitDate(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm transition-shadow text-slate-700" />
              </div>
              <p className="mt-1 text-xs text-slate-400">Populate when student leaves class. (Not persisted by `/api/admin/enrollment`; set via `PUT /api/admin/enrollment/:id`.)</p>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Status <span className="text-red-500">*</span></label>
              <div className="relative">
                <select value={status} onChange={(e) => setStatus(e.target.value)} className="w-full pl-3 pr-10 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm appearance-none bg-white transition-shadow text-slate-900">
                  {ENROLLMENT_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-slate-500"><ChevronDown className="h-4 w-4" /></div>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-6 border-t border-slate-100">
            <h3 className="text-sm font-semibold text-slate-800 mb-4">Enrollment History</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm whitespace-nowrap">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    {[{ label: 'Year', key: 'year' }, { label: 'Class', key: 'class' }, { label: 'Enroll Date', key: 'enrollDate' }, { label: 'Exit Date', key: 'exitDate' }].map(header => (
                      <th key={header.key} onClick={() => requestSort(header.key)} className="px-4 py-3 font-semibold text-slate-500 text-[11px] uppercase tracking-wider cursor-pointer group hover:bg-slate-100 transition-colors">
                        <div className="flex items-center gap-1">{header.label}<ArrowUpDown className={clsx("w-3 h-3 transition-colors", sortConfig?.key === header.key ? "text-amber-500" : "text-slate-300 group-hover:text-slate-500")} /></div>
                      </th>
                    ))}
                    <th onClick={() => requestSort('status')} className="px-4 py-3 font-semibold text-slate-500 text-[11px] uppercase tracking-wider text-center cursor-pointer group hover:bg-slate-100 transition-colors">
                      <div className="flex items-center justify-center gap-1">Status<ArrowUpDown className={clsx("w-3 h-3 transition-colors", sortConfig?.key === 'status' ? "text-amber-500" : "text-slate-300 group-hover:text-slate-500")} /></div>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedHistory.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">No enrollment history.</td></tr>
                  ) : sortedHistory.map((hist, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/50 even:bg-slate-50/50 transition-colors">
                      <td className="px-4 py-3 text-slate-800 font-medium">{hist.year}</td>
                      <td className="px-4 py-3 text-slate-700">{hist.class}</td>
                      <td className="px-4 py-3 text-slate-600">{hist.enrollDate}</td>
                      <td className="px-4 py-3 text-slate-600">{hist.exitDate}</td>
                      <td className="px-4 py-3 text-center"><span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600">{hist.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="pt-4 flex items-center gap-3">
            <button type="button" disabled={saving} onClick={handleSave} className="px-2 py-1 bg-gradient-to-r from-amber-500 to-amber-600 text-white text-sm font-medium rounded-md shadow-sm hover:from-amber-600 hover:to-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2 transition-all active:scale-95 disabled:opacity-50">
              {saving ? <span className="flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" /> Saving…</span> : 'Save for Authorization'}
            </button>
            <button onClick={() => navigate(-1)} className="px-2 py-1 bg-white text-slate-700 text-sm font-medium rounded-md border border-slate-300 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-500 focus:ring-offset-2 transition-all active:scale-95">Cancel</button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
