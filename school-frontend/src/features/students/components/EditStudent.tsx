import React, { useState, useEffect } from 'react';
import { NavLink, useNavigate, useParams } from 'react-router-dom';
import { ChevronDown, Loader2, AlertTriangle } from 'lucide-react';
import { motion } from 'framer-motion';
import { api } from '../../../lib/axios';
import toast from 'react-hot-toast';

export const EditStudent = () => {
  const navigate = useNavigate();
  const { id } = useParams();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    admissionNumber: '',
    title: '',
    firstName: '',
    lastName: '',
    dateOfBirth: '',
    gender: '',
    nationality: '',
    nationalId: '',
    className: '',
    classId: '',
    section: '',
    sectionId: '',
    rollNumber: '',
    bloodGroup: '',
    email: '',
    phone: '',
    address: '',
    city: '',
    state: '',
    country: '',
    pinCode: '',
    emergencyContactPhone: '',
    admissionDate: '',
    status: 'active',
    userId: '',
  });

  const set = (key: string, value: string) => setForm((f) => ({ ...f, [key]: value }));

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    api
      .get(`/students/${id}`)
      .then((res) => {
        const s = res.data?.student || res.data?.data;
        if (s) {
          setForm({
            admissionNumber: s.admission_number || '',
            title: s.title || '',
            firstName: s.first_name || '',
            lastName: s.last_name || '',
            dateOfBirth: s.date_of_birth ? String(s.date_of_birth).slice(0, 10) : '',
            gender: s.gender || '',
            nationality: s.nationality || '',
            nationalId: s.national_id || '',
            className: s.class_name || '',
            classId: s.class_id || '',
            section: s.section || '',
            sectionId: s.section_id || '',
            rollNumber: s.roll_number || '',
            bloodGroup: s.blood_group || '',
            email: s.email || '',
            phone: s.phone || '',
            address: s.address || '',
            city: s.city || '',
            state: s.state || '',
            country: s.country || '',
            pinCode: s.pin_code || '',
            emergencyContactPhone: s.emergency_contact_phone || '',
            admissionDate: s.admission_date ? String(s.admission_date).slice(0, 10) : '',
            status: s.status || 'active',
            userId: s.user_id || '',
          });
        }
      })
      .catch((err: any) => toast.error(err?.message || 'Failed to load student'))
      .finally(() => setLoading(false));
  }, [id]);

  const handleSave = async () => {
    if (!id) return;
    if (!form.firstName.trim() || !form.lastName.trim()) {
      toast.error('First name and last name are required.');
      return;
    }
    setSaving(true);
    try {
      await api.put(`/students/${id}`, {
        admissionNumber: form.admissionNumber,
        title: form.title || undefined,
        firstName: form.firstName,
        lastName: form.lastName,
        dateOfBirth: form.dateOfBirth || undefined,
        gender: form.gender || undefined,
        nationality: form.nationality || undefined,
        nationalId: form.nationalId || undefined,
        className: form.className,
        classId: form.classId || undefined,
        section: form.section || undefined,
        sectionId: form.sectionId || undefined,
        rollNumber: form.rollNumber || undefined,
        bloodGroup: form.bloodGroup || undefined,
        email: form.email || undefined,
        phone: form.phone || undefined,
        address: form.address || undefined,
        city: form.city || undefined,
        state: form.state || undefined,
        country: form.country || undefined,
        pinCode: form.pinCode || undefined,
        emergencyContactPhone: form.emergencyContactPhone || undefined,
        admissionDate: form.admissionDate || undefined,
        status: form.status,
        userId: form.userId || undefined,
      });
      toast.success('Student updated');
      navigate('/students');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update student');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-slate-400">
        <Loader2 className="w-6 h-6 animate-spin mx-auto text-amber-500 mb-2" />
        Loading student details...
      </div>
    );
  }

  const inputCls = "w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm transition-shadow";

  return (
    <div className="w-full p-1 sm:p-2 text-slate-800">
      <div className="flex items-center text-sm text-slate-500 mb-6 flex-wrap">
        <NavLink to="/students" className="hover:text-amber-600 transition-colors">Students & Parents</NavLink>
        <span className="mx-2">/</span>
        <NavLink to="/students" className="hover:text-amber-600 transition-colors">Students</NavLink>
        <span className="mx-2">/</span>
        <span className="text-slate-700">Edit</span>
      </div>

      <div className="mb-8">
        <h1 className="text-xl font-normal text-slate-900 mb-1">Edit Student</h1>
        <p className="text-sm text-slate-500">Updating details for student {id}</p>
      </div>

      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden mb-6">
        <div className="p-6 border-b border-slate-100 bg-slate-50/50"><h2 className="text-base font-semibold text-slate-800">Personal Details</h2></div>
        <div className="p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Title</label>
              <select value={form.title} onChange={(e) => set('title', e.target.value)} className={inputCls + ' appearance-none bg-white'}>
                <option value="">—</option><option value="Mr.">Mr.</option><option value="Ms.">Ms.</option><option value="Miss">Miss</option><option value="Mrs.">Mrs.</option>
              </select>
            </div>
            <div><label className="block text-sm font-medium text-slate-700 mb-2">First Name <span className="text-red-500">*</span></label><input type="text" value={form.firstName} onChange={(e) => set('firstName', e.target.value)} placeholder="First name" className={inputCls} /></div>
            <div><label className="block text-sm font-medium text-slate-700 mb-2">Class</label><input type="text" value={form.className} onChange={(e) => set('className', e.target.value)} placeholder="Class" className={inputCls} /></div>
            <div><label className="block text-sm font-medium text-slate-700 mb-2">Last Name <span className="text-red-500">*</span></label><input type="text" value={form.lastName} onChange={(e) => set('lastName', e.target.value)} placeholder="Last name" className={inputCls} /></div>
            <div><label className="block text-sm font-medium text-slate-700 mb-2">Date of Birth</label><input type="date" value={form.dateOfBirth} onChange={(e) => set('dateOfBirth', e.target.value)} className={inputCls} /></div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Gender</label>
              <select value={form.gender} onChange={(e) => set('gender', e.target.value)} className={inputCls + ' appearance-none bg-white'}>
                <option value="">— Select —</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option>
              </select>
            </div>
            <div><label className="block text-sm font-medium text-slate-700 mb-2">Nationality</label><input type="text" value={form.nationality} onChange={(e) => set('nationality', e.target.value)} placeholder="Nationality" className={inputCls} /></div>
            <div><label className="block text-sm font-medium text-slate-700 mb-2">National ID / Birth Cert No.</label><input type="text" value={form.nationalId} onChange={(e) => set('nationalId', e.target.value)} placeholder="ID or certificate number" className={inputCls} /></div>
            <div><label className="block text-sm font-medium text-slate-700 mb-2">Blood Group</label><input type="text" value={form.bloodGroup} onChange={(e) => set('bloodGroup', e.target.value)} className={inputCls} /></div>
          </div>
        </div>
      </motion.div>

      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden mb-6">
        <div className="p-6 border-b border-slate-100 bg-slate-50/50"><h2 className="text-base font-semibold text-slate-800">Contact & Address</h2></div>
        <div className="p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div><label className="block text-sm font-medium text-slate-700 mb-2">Email</label><input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} className={inputCls} /></div>
            <div><label className="block text-sm font-medium text-slate-700 mb-2">Phone</label><input type="text" value={form.phone} onChange={(e) => set('phone', e.target.value)} className={inputCls} /></div>
            <div><label className="block text-sm font-medium text-slate-700 mb-2">Emergency Contact Phone</label><input type="text" value={form.emergencyContactPhone} onChange={(e) => set('emergencyContactPhone', e.target.value)} className={inputCls} /></div>
            <div className="md:col-span-3"><label className="block text-sm font-medium text-slate-700 mb-2">Address</label><input type="text" value={form.address} onChange={(e) => set('address', e.target.value)} className={inputCls} /></div>
            <div><label className="block text-sm font-medium text-slate-700 mb-2">City</label><input type="text" value={form.city} onChange={(e) => set('city', e.target.value)} className={inputCls} /></div>
            <div><label className="block text-sm font-medium text-slate-700 mb-2">State</label><input type="text" value={form.state} onChange={(e) => set('state', e.target.value)} className={inputCls} /></div>
            <div><label className="block text-sm font-medium text-slate-700 mb-2">Country</label><input type="text" value={form.country} onChange={(e) => set('country', e.target.value)} className={inputCls} /></div>
            <div><label className="block text-sm font-medium text-slate-700 mb-2">PIN Code</label><input type="text" value={form.pinCode} onChange={(e) => set('pinCode', e.target.value)} className={inputCls} /></div>
          </div>
        </div>
      </motion.div>

      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden">
        <div className="p-6 border-b border-slate-100 bg-slate-50/50"><h2 className="text-base font-semibold text-slate-800">Admission Details</h2></div>
        <div className="p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div><label className="block text-sm font-medium text-slate-700 mb-2">Admission Number</label><input type="text" value={form.admissionNumber} onChange={(e) => set('admissionNumber', e.target.value)} placeholder="ADM-001" className={inputCls} /></div>
            <div><label className="block text-sm font-medium text-slate-700 mb-2">Section</label><input type="text" value={form.section} onChange={(e) => set('section', e.target.value)} placeholder="A" className={inputCls} /></div>
            <div><label className="block text-sm font-medium text-slate-700 mb-2">Roll Number</label><input type="text" value={form.rollNumber} onChange={(e) => set('rollNumber', e.target.value)} className={inputCls} /></div>
            <div><label className="block text-sm font-medium text-slate-700 mb-2">Admission Date</label><input type="date" value={form.admissionDate} onChange={(e) => set('admissionDate', e.target.value)} className={inputCls} /></div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Status</label>
              <select value={form.status} onChange={(e) => set('status', e.target.value)} className={inputCls + ' appearance-none bg-white'}>
                <option value="active">Active</option><option value="inactive">Inactive</option><option value="transferred">Transferred</option><option value="graduated">Graduated</option><option value="withdrawn">Withdrawn</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Portal Login (SSO User)</label>
              <input type="text" value={form.userId} onChange={(e) => set('userId', e.target.value)} placeholder="Linked users.id (UUID)" className={inputCls} />
              <p className="mt-1 text-xs text-slate-400">Optional. `students.user_id`. Must be an existing `users.id`.</p>
              <p className="mt-1 text-xs text-orange-500 flex items-center gap-1 font-medium italic"><AlertTriangle className="w-3 h-3" /> SSO external reference.</p>
            </div>
          </div>
          <div className="pt-6 flex items-center gap-3">
            <button type="button" disabled={saving} onClick={handleSave} className="px-4 py-2 bg-gradient-to-r from-amber-500 to-amber-600 text-white text-sm font-medium rounded-md shadow-sm hover:from-amber-600 hover:to-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2 transition-all active:scale-95 disabled:opacity-50">{saving ? 'Saving...' : 'Save Changes'}</button>
            <button onClick={() => navigate(-1)} className="px-2 py-1 bg-white text-slate-700 text-sm font-medium rounded-md border border-slate-300 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-500 focus:ring-offset-2 transition-all active:scale-95">Cancel</button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
