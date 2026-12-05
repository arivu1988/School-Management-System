import React, { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronRight, Plus, Search, Edit2, Trash2, ArrowUpDown, Loader2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { api } from '../../../lib/axios';
import toast from 'react-hot-toast';
import { useAuthStore } from '../../auth/store';
import { hasPermission, type Role } from '../../../lib/permissions';

const WRITE_ROLES = ['super_admin', 'school_admin', 'admin'];

interface LinkedParent {
  id: string;
  name: string;
  relationship: string;
  phone?: string;
  email?: string;
  occupation?: string;
  address?: string;
  avatarUrl?: string;
  linkedUserId?: string;
  isPrimary: boolean;
  isBilling: boolean;
}

interface StudentOption {
  id: string;
  admission_number: string;
  first_name: string;
  last_name: string;
}

const relationshipOptions = [
  { value: 'father', label: 'Father' },
  { value: 'mother', label: 'Mother' },
  { value: 'guardian', label: 'Guardian' },
  { value: 'other', label: 'Other' },
];

export const ParentGuardianManagement = () => {
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showAddForm, setShowAddForm] = useState(false);
  const [userId, setUserId] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [relationship, setRelationship] = useState('');
  const [primaryContact, setPrimaryContact] = useState(false);
  const [billingContact, setBillingContact] = useState(false);
  const [occupation, setOccupation] = useState('');
  const [address, setAddress] = useState('');
  const [linkedUserId, setLinkedUserId] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [linkedParents, setLinkedParents] = useState<LinkedParent[]>([]);
  const [sortConfig, setSortConfig] = useState<{ key: string, direction: 'asc' | 'desc' } | null>(null);

  // RBAC: match backend write roles AND PERMISSION_MATRIX; read-only roles can't see write controls
  const roles = useAuthStore((s) => s.session?.roles ?? []);
  const canWrite = roles.some((r) => WRITE_ROLES.includes(r)) || hasPermission(roles as Role[], 'parents', 'create');

  useEffect(() => {
    api
      .get('/students')
      .then((res) => {
        const rows = Array.isArray(res.data?.students) ? res.data.students : [];
        const opts: StudentOption[] = rows.map((s: any) => ({
          id: String(s.id),
          admission_number: s.admission_number || '',
          first_name: s.first_name || '',
          last_name: s.last_name || '',
        }));
        setStudents(opts);
        if (opts.length > 0) setSelectedStudentId(opts[0].id);
        else setLoading(false);
      })
      .catch(() => { toast.error('Failed to load students'); setLoading(false); });
  }, []);

  const fetchParents = (studentId: string) => {
    setLoading(true);
    api
      .get(`/students/${studentId}/parents`)
      .then((res) => {
        const rows = Array.isArray(res.data?.parents) ? res.data.parents : [];
        setLinkedParents(
          rows.map((p: any) => ({
            id: String(p.id),
            name: p.full_name || `${p.first_name || ''} ${p.last_name || ''}`.trim() || 'Parent',
            relationship: p.relationship || p.relation || 'Guardian',
            phone: p.phone || '',
            email: p.email || '',
            occupation: p.occupation || '',
            address: p.address || '',
            avatarUrl: p.avatar_url || '',
            linkedUserId: p.user_id || '',
            isPrimary: !!p.is_primary,
            isBilling: !!p.is_billing,
          }))
        );
      })
      .catch((err: any) => {
        toast.error(err?.message || 'Failed to load parents');
        setLinkedParents([]);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!selectedStudentId) return;
    fetchParents(selectedStudentId);
  }, [selectedStudentId]);

  const sortedParents = useMemo(() => {
    let sortableData = [...linkedParents];
    if (sortConfig !== null) {
      sortableData.sort((a: any, b: any) => {
        if (a[sortConfig.key] < b[sortConfig.key]) return sortConfig.direction === 'asc' ? -1 : 1;
        if (a[sortConfig.key] > b[sortConfig.key]) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
      });
    }
    return sortableData;
  }, [linkedParents, sortConfig]);

  const requestSort = (key: string) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') direction = 'desc';
    setSortConfig({ key, direction });
  };

  const handleEdit = (parent: LinkedParent) => {
    setUserId(parent.name);
    setRelationship(parent.relationship);
    setPhone(parent.phone || '');
    setEmail(parent.email || '');
    setOccupation(parent.occupation || '');
    setAddress(parent.address || '');
    setLinkedUserId(parent.linkedUserId || '');
    setAvatarUrl(parent.avatarUrl || '');
    setPrimaryContact(parent.isPrimary);
    setBillingContact(parent.isBilling);
    setEditingId(parent.id);
    setShowAddForm(true);
  };

  const handleSave = async () => {
    // inline field-level validation
    const errs: Record<string, string> = {};
    if (!userId.trim()) errs.fullName = 'Parent name is required.';
    else if (userId.trim().length > 100) errs.fullName = 'Name must be 100 characters or fewer.';
    if (!relationship) errs.relationship = 'Relationship is required.';
    if (!selectedStudentId) errs.student = 'Student is required.';
    const emailTrim = email.trim();
    if (emailTrim && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrim)) errs.email = 'Email must be a valid email address.';
    if (emailTrim.length > 200) errs.email = 'Email must be 200 characters or fewer.';
    const phoneTrim = phone.trim();
    if (phoneTrim) {
      const digits = phoneTrim.replace(/[\s\-().+]/g, '');
      if (digits.length < 4 || !/^\d+$/.test(digits)) errs.phone = 'Phone must contain at least 4 digits.';
      else if (phoneTrim.length > 20) errs.phone = 'Phone must be 20 characters or fewer.';
    }
    if (occupation.trim().length > 100) errs.occupation = 'Occupation must be 100 characters or fewer.';
    if (linkedUserId.trim() && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(linkedUserId.trim())) errs.linkedUserId = 'Linked account must be a valid UUID.';
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) {
      toast.error(errs.fullName || errs.relationship || errs.email || errs.phone || 'Please fix the highlighted fields.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        fullName: userId.trim(),
        relationship: relationship.trim(),
        // null (not undefined) so clearing actually clears in DB
        phone: phoneTrim === '' ? null : phoneTrim,
        email: emailTrim === '' ? null : emailTrim,
        occupation: occupation.trim() === '' ? null : occupation.trim(),
        address: address.trim() === '' ? null : address.trim(),
        avatarUrl: avatarUrl.trim() === '' ? null : avatarUrl.trim(),
        userId: linkedUserId.trim() === '' ? null : linkedUserId.trim(),
        isPrimary: primaryContact,
        isBilling: billingContact,
      };
      if (editingId) {
        await api.put(`/students/${selectedStudentId}/parents/${editingId}`, payload);
        toast.success('Parent / Guardian updated');
      } else {
        await api.post(`/students/${selectedStudentId}/parents`, payload);
        toast.success('Parent / Guardian added');
      }
      const sid = selectedStudentId;
      handleCancel();
      if (sid) fetchParents(sid);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save parent');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deletingId || !selectedStudentId) { setDeletingId(null); return; }
    try {
      await api.delete(`/students/${selectedStudentId}/parents/${deletingId}`);
      toast.success('Parent / Guardian removed');
      setDeletingId(null);
      fetchParents(selectedStudentId);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to remove parent');
      setDeletingId(null);
    }
  };

  const handleCancel = () => {
    setUserId(''); setPhone(''); setEmail(''); setRelationship('');
    setOccupation(''); setAddress(''); setLinkedUserId(''); setAvatarUrl(''); setFieldErrors({});
    setPrimaryContact(false); setBillingContact(false); setEditingId(null); setShowAddForm(false);
  };

  return (
    <div className="flex-1 w-full p-1 sm:p-2 text-slate-800">
      <motion.nav initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} className="flex items-center text-sm text-slate-500 mb-6">
        <Link to="/students" className="hover:text-amber-600 transition-colors">Students & Parents</Link>
        <ChevronRight className="w-4 h-4 mx-2" />
        <Link to="/students" className="hover:text-amber-600 transition-colors">Students</Link>
        <ChevronRight className="w-4 h-4 mx-2" />
        <span className="text-slate-400">{selectedStudentId ? (students.find(s => s.id === selectedStudentId)?.admission_number || 'Student') : 'STU'}</span>
        <ChevronRight className="w-4 h-4 mx-2" />
        <span className="font-semibold text-slate-700">Parents</span>
      </motion.nav>

      <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="mb-8">
        <h1 className="text-xl font-normal text-slate-900 mb-1">Parent / Guardian Management</h1>
      </motion.div>

      <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.2 }} className="bg-amber-50 border-l-4 border-amber-500 p-4 rounded-r-lg mb-8 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <span className="text-amber-800">
          {selectedStudentId ? (
            <>Student: <strong className="font-bold">{(() => { const st = students.find((s) => s.id === selectedStudentId); return st ? `${st.first_name} ${st.last_name || ''}`.trim() : 'Selected Student'; })()}</strong></>
          ) : ('No students available')}
        </span>
        {students.length > 0 && (
          <select value={selectedStudentId ?? ''} onChange={(e) => setSelectedStudentId(e.target.value)} className="px-3 py-1.5 bg-white border border-amber-300 rounded-lg text-sm text-slate-700">
            {students.map((st) => (<option key={st.id} value={st.id}>{st.admission_number} — {st.first_name} {st.last_name || ''}</option>))}
          </select>
        )}
      </motion.div>

      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden mb-8">
        <div className="flex items-center justify-between p-4 border-b border-slate-100">
          <h2 className="text-lg font-medium text-slate-800">Linked Parents / Guardians</h2>
          {canWrite && (
          <button data-testid="add-parent" aria-label="Add Parent" onClick={() => { setEditingId(null); setUserId(''); setRelationship(''); setPhone(''); setEmail(''); setOccupation(''); setAddress(''); setLinkedUserId(''); setAvatarUrl(''); setFieldErrors({}); setPrimaryContact(false); setBillingContact(false); setShowAddForm(true); }} className="flex items-center gap-2 px-2 py-1 bg-amber-500 text-white rounded-lg hover:bg-amber-600 transition-all font-medium text-sm shadow-sm hover:shadow-md">
            <Plus className="w-4 h-4" /> Add Parent
          </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-slate-50 text-slate-500">
                {[{ label: 'User ID', key: 'id' }, { label: 'Name', key: 'name' }, { label: 'Relationship', key: 'relationship' }].map(header => (
                  <th key={header.key} onClick={() => requestSort(header.key)} className="px-4 py-3 font-medium uppercase tracking-wider text-xs cursor-pointer group hover:bg-slate-100 transition-colors">
                    <div className="flex items-center gap-1">{header.label}<ArrowUpDown className={clsx("w-3 h-3 transition-colors", sortConfig?.key === header.key ? "text-amber-500" : "text-slate-300 group-hover:text-slate-500")} /></div>
                  </th>
                ))}
                {[{ label: 'Primary Contact', key: 'isPrimary' }, { label: 'Billing Contact', key: 'isBilling' }].map(header => (
                  <th key={header.key} onClick={() => requestSort(header.key)} className="px-4 py-3 font-medium uppercase tracking-wider text-xs cursor-pointer group hover:bg-slate-100 transition-colors">
                    <div className="flex items-center justify-center gap-1">{header.label}<ArrowUpDown className={clsx("w-3 h-3 transition-colors", sortConfig?.key === header.key ? "text-amber-500" : "text-slate-300 group-hover:text-slate-500")} /></div>
                  </th>
                ))}
                <th className="px-4 py-3 font-medium uppercase tracking-wider text-xs text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin mx-auto" /></td></tr>
              ) : sortedParents.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No parents / guardians linked.</td></tr>
              ) : sortedParents.map((parent) => (
                <tr key={parent.id} className="hover:bg-amber-50/30 even:bg-slate-50/50 transition-colors">
                  <td className="px-4 py-3 text-slate-700">{parent.id}</td>
                  <td className="px-4 py-3 text-slate-800 font-medium">{parent.name}</td>
                  <td className="px-4 py-3 text-slate-600">{parent.relationship}</td>
                  <td className="px-4 py-3 text-center">{parent.isPrimary ? (<span className="inline-flex items-center justify-center bg-green-100 text-green-700 text-xs font-medium px-2.5 py-0.5 rounded-full">Yes</span>) : (<span className="text-slate-400">—</span>)}</td>
                  <td className="px-4 py-3 text-center">{parent.isBilling ? (<span className="inline-flex items-center justify-center bg-green-100 text-green-700 text-xs font-medium px-2.5 py-0.5 rounded-full">Yes</span>) : (<span className="text-slate-400">—</span>)}</td>
                  <td className="px-4 py-3 text-right flex items-center justify-end gap-2">
                    {canWrite && (<>
                    <button aria-label={`Edit ${parent.name}`} onClick={() => handleEdit(parent)} className="flex items-center gap-1.5 px-2.5 py-1 bg-amber-50 border border-amber-200 text-amber-700 text-xs font-semibold rounded-md hover:bg-amber-100 transition-all shadow-sm"><Edit2 className="w-3.5 h-3.5" /> Edit</button>
                    <button aria-label={`Delete ${parent.name}`} onClick={() => setDeletingId(parent.id)} className="flex items-center gap-1.5 px-2.5 py-1 bg-red-50 border border-red-200 text-red-700 text-xs font-semibold rounded-md hover:bg-red-100 transition-all shadow-sm"><Trash2 className="w-3.5 h-3.5" /> Delete</button>
                    </>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 text-[13px] text-slate-500">
          Showing {sortedParents.length} of {sortedParents.length} results
        </div>
      </motion.div>

      <AnimatePresence>
        {showAddForm && (
          <motion.div initial={{ opacity: 0, height: 0, marginBottom: 0 }} animate={{ opacity: 1, height: 'auto', marginBottom: 32 }} exit={{ opacity: 0, height: 0, marginBottom: 0, overflow: 'hidden' }} className="border-2 border-dashed border-amber-300 bg-amber-50/50 rounded-xl p-6 relative">
            <div className="flex items-center gap-2 mb-6"><Plus className="w-5 h-5 text-amber-600" /><h2 className="text-lg font-semibold text-slate-800">{editingId ? 'Edit Parent / Guardian' : 'Add Parent / Guardian'}</h2></div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Full Name <span className="text-red-500">*</span></label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none"><Search className="h-4 w-4 text-slate-400" /></div>
                  <input type="text" aria-label="Full Name" data-testid="parent-full-name" required maxLength={100} value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="Parent / guardian full name..." className="w-full pl-10 pr-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none transition-shadow bg-white text-sm" />
                </div>
                {fieldErrors.fullName && <p className="text-xs text-red-600 mt-1" role="alert">{fieldErrors.fullName}</p>}
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Relationship Type <span className="text-red-500">*</span></label>
                <select data-testid="parent-relationship" aria-label="Relationship Type" value={relationship} onChange={(e) => setRelationship(e.target.value)} className="w-full px-2 py-1 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none transition-shadow bg-white text-sm appearance-none">
                  <option value="">— Select —</option>
                  {relationshipOptions.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
                {fieldErrors.relationship && <p className="text-xs text-red-600 mt-1" role="alert">{fieldErrors.relationship}</p>}
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Phone</label>
                <input type="text" aria-label="Phone" data-testid="parent-phone" maxLength={20} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone number" className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none transition-shadow bg-white text-sm" />
                {fieldErrors.phone && <p className="text-xs text-red-600 mt-1" role="alert">{fieldErrors.phone}</p>}
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Email</label>
                <input type="email" aria-label="Email" data-testid="parent-email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email address" className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none transition-shadow bg-white text-sm" />
                {fieldErrors.email && <p className="text-xs text-red-600 mt-1" role="alert">{fieldErrors.email}</p>}
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Occupation</label>
                <input type="text" aria-label="Occupation" maxLength={100} value={occupation} onChange={(e) => setOccupation(e.target.value)} placeholder="Occupation" className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none transition-shadow bg-white text-sm" />
                {fieldErrors.occupation && <p className="text-xs text-red-600 mt-1" role="alert">{fieldErrors.occupation}</p>}
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Address</label>
                <input type="text" aria-label="Address" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Address" className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none transition-shadow bg-white text-sm" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Linked account (user ID)</label>
                <input type="text" aria-label="Linked user ID" maxLength={36} value={linkedUserId} onChange={(e) => setLinkedUserId(e.target.value)} placeholder="users.id (UUID, optional)" className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none transition-shadow bg-white text-sm" />
                {fieldErrors.linkedUserId && <p className="text-xs text-red-600 mt-1" role="alert">{fieldErrors.linkedUserId}</p>}
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Avatar URL</label>
                <input type="text" aria-label="Avatar URL" value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} placeholder="https://…" className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none transition-shadow bg-white text-sm" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">Primary Contact</label>
                <div className="flex items-center gap-3">
                  <button type="button" onClick={() => setPrimaryContact(!primaryContact)} className={clsx("relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none", primaryContact ? "bg-amber-500" : "bg-slate-200")}><span className={clsx("pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out", primaryContact ? "translate-x-4" : "translate-x-0")} /></button>
                  <span className="text-sm text-slate-600">Primary</span>
                </div>
                <p className="mt-1 text-xs text-slate-500">One primary contact per student.</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">Billing Contact</label>
                <div className="flex items-center gap-3">
                  <button type="button" onClick={() => setBillingContact(!billingContact)} className={clsx("relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none", billingContact ? "bg-amber-500" : "bg-slate-200")}><span className={clsx("pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out", billingContact ? "translate-x-4" : "translate-x-0")} /></button>
                  <span className="text-sm text-slate-600">Receives invoices & receipts</span>
                </div>
              </div>
            </div>
            <div className="mt-8 flex items-center gap-3">
              <button type="button" disabled={saving} onClick={handleSave} className="px-4 py-1.5 bg-amber-600 text-white font-medium rounded-lg hover:bg-amber-700 transition-colors shadow-sm focus:ring-4 focus:ring-amber-500/20 disabled:opacity-50">{editingId ? 'Update' : 'Add for Authorization'}</button>
              <button type="button" onClick={handleCancel} className="px-4 py-1.5 bg-white border border-slate-300 text-slate-700 font-medium rounded-lg hover:bg-slate-50 transition-colors">Cancel</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {deletingId && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden">
              <div className="p-6">
                <div className="flex items-center gap-3 mb-4"><div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0"><Trash2 className="w-5 h-5 text-red-600" /></div><h3 className="text-lg font-semibold text-slate-800">Remove Parent / Guardian?</h3></div>
                <p className="text-slate-600 mb-6">Are you sure you want to remove this parent/guardian link? This action cannot be undone.</p>
                <div className="flex items-center justify-end gap-3">
                  <button onClick={() => setDeletingId(null)} className="px-2 py-1 text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg font-medium transition-colors">No, Cancel</button>
                  <button onClick={confirmDelete} className="px-2 py-1 text-white bg-red-600 hover:bg-red-700 rounded-lg font-medium transition-colors shadow-sm focus:ring-4 focus:ring-red-500/20">Yes, Remove</button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};


