import React, { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, Filter, Calendar, Check, X, Clock, Edit2, ChevronUp, ChevronDown, ChevronLeft, ChevronRight, Minus } from 'lucide-react';
import { useHRStore } from '../store/hrStore';

// Local calendar date (YYYY-MM-DD) — not UTC-shifted like toISOString().
const localDateString = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const formatCheckTime = (v?: string): string => {
  if (!v) return '-';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

export const StaffAttendance = () => {
  const { staffList, attendanceRecords, markAttendance, updateAttendance, fetchHRData, fetchAttendance } = useHRStore();

  useEffect(() => {
    fetchHRData();
  }, [fetchHRData]);
  const { isLoading, error } = useHRStore();
  const [selectedDate, setSelectedDate] = useState(localDateString(new Date()));
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('All');
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedStaff, setSelectedStaff] = useState<Set<string>>(new Set());
  const [markingBulk, setMarkingBulk] = useState(false);
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' } | null>(null);
  
  const itemsPerPage = 10;

  // Refetch attendance for the selected date.
  useEffect(() => {
    if (selectedDate) {
      fetchAttendance(selectedDate).catch(() => {});
    }
  }, [fetchAttendance, selectedDate]);

  // Debounce search input (GAP-18).
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchTerm.slice(0, 100)), 200);
    return () => clearTimeout(t);
  }, [searchTerm]);

  // Reset to first page whenever filters/search/date change. (GAP-04)
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, departmentFilter, selectedDate, sortConfig]);

  // Clear selection when date/filters change.
  useEffect(() => {
    setSelectedStaff(new Set());
  }, [selectedDate, debouncedSearch, departmentFilter]);

  // GAP-09: options from active staff only.
  const departments = ['All', ...Array.from(new Set(staffList.filter(s => s.status === 'Active').map(s => s.department)))];

  const currentRecords = useMemo(() => {
    return attendanceRecords.filter(r => r.date === selectedDate);
  }, [attendanceRecords, selectedDate]);

  const filteredStaff = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    let filtered = staffList.filter(staff => {
      const haystack = `${staff.name} ${staff.role} ${staff.employeeNumber ?? ''}`.toLowerCase();
      const matchesSearch = !q || haystack.includes(q);
      const matchesDepartment = departmentFilter === 'All' || staff.department === departmentFilter;
      return matchesSearch && matchesDepartment && staff.status === 'Active';
    });

    if (sortConfig !== null) {
      filtered.sort((a, b) => {
        let aValue = a[sortConfig.key as keyof typeof a];
        let bValue = b[sortConfig.key as keyof typeof b];
        
        // Handle sorting for status and checkIn/checkOut which come from attendance records
        if (['status', 'checkIn', 'checkOut'].includes(sortConfig.key)) {
           const recordA = currentRecords.find(r => r.staffId === a.id);
           const recordB = currentRecords.find(r => r.staffId === b.id);
           aValue = recordA ? recordA[sortConfig.key as keyof typeof recordA] || '' : '';
           bValue = recordB ? recordB[sortConfig.key as keyof typeof recordB] || '' : '';
        }

        const aStr = aValue == null ? '' : String(aValue);
        const bStr = bValue == null ? '' : String(bValue);
        if (aStr < bStr) {
          return sortConfig.direction === 'asc' ? -1 : 1;
        }
        if (aStr > bStr) {
          return sortConfig.direction === 'asc' ? 1 : -1;
        }
        return 0;
      });
    }
    
    return filtered;
  }, [staffList, debouncedSearch, departmentFilter, currentRecords, sortConfig]);

  const totalPages = Math.ceil(filteredStaff.length / itemsPerPage);
  const currentStaffPage = filteredStaff.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  const handleSort = (key: string) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const SortIcon = ({ columnKey }: { columnKey: string }) => {
    if (sortConfig?.key !== columnKey) return <ChevronDown size={14} className="text-slate-300 opacity-0 group-hover:opacity-100" />;
    return sortConfig.direction === 'asc' ? <ChevronUp size={14} className="text-amber-500" /> : <ChevronDown size={14} className="text-amber-500" />;
  };

  const handleMarkStatus = async (
    staffId: string,
    status: 'Present' | 'Absent' | 'Late' | 'Half Day' | 'Excused'
  ) => {
    if (!selectedDate) return;
    const existingRecord = currentRecords.find(r => r.staffId === staffId);

    try {
      if (existingRecord) {
        await updateAttendance(existingRecord.id, { status });
      } else {
        await markAttendance([{ staffId, date: selectedDate, status }]);
      }
    } catch {
      /* marking failed; state retained, no silent corruption */
    }
  };

  // GAP-17: edit check-in / check-out timestamps for an existing record.
  const editCheckTime = async (staffId: string, field: 'checkIn' | 'checkOut') => {
    const existingRecord = currentRecords.find(r => r.staffId === staffId);
    if (!existingRecord) return;
    const current = field === 'checkIn' ? existingRecord.checkIn : existingRecord.checkOut;
    const value = window.prompt(
      `Enter ${field === 'checkIn' ? 'check-in' : 'check-out'} as ISO timestamp (YYYY-MM-DDTHH:mm:ss±HH:mm). Blank clears it.`,
      current ?? ''
    );
    if (value === null) return;
    const trimmed = value.trim();
    const patch: { checkIn?: string; checkOut?: string } = {};
    if (field === 'checkIn') patch.checkIn = trimmed || undefined;
    else patch.checkOut = trimmed || undefined;
    try {
      // Send null-clear explicitly via empty string handling below.
      await updateAttendance(existingRecord.id, trimmed ? patch : (field === 'checkIn' ? { checkIn: '' } : { checkOut: '' }));
    } catch {
      /* ignore; state retained */
    }
  };

  // GAP-08: bulk marking.
  const toggleSelect = (staffId: string) => {
    setSelectedStaff(prev => {
      const next = new Set(prev);
      if (next.has(staffId)) next.delete(staffId); else next.add(staffId);
      return next;
    });
  };

  const bulkMark = async (status: 'Present' | 'Absent' | 'Late' | 'Half Day' | 'Excused') => {
    if (!selectedDate || selectedStaff.size === 0) return;
    setMarkingBulk(true);
    try {
      const ids = Array.from(selectedStaff);
      const toUpdate = ids
        .map(id => currentRecords.find(r => r.staffId === id))
        .filter(Boolean);
      // Updates for already-marked + inserts for unmarked, applied in one transaction server-side.
      await markAttendance(
        ids.map(staffId => ({ staffId, date: selectedDate, status }))
      );
      void toUpdate;
      setSelectedStaff(new Set());
    } catch {
      /* ignore */
    } finally {
      setMarkingBulk(false);
    }
  };

  const getStatusBadge = (status?: string) => {
    switch (status) {
      case 'Present': return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'Absent': return 'bg-rose-50 text-rose-700 border-rose-200';
      case 'Late': return 'bg-amber-50 text-amber-700 border-amber-200';
      case 'Half Day': return 'bg-blue-50 text-blue-700 border-blue-200';
      case 'Excused': return 'bg-violet-50 text-violet-700 border-violet-200';
      default: return 'bg-slate-50 text-slate-500 border-slate-200';
    }
  };

  return (
    <div className="p-4 sm:p-6 md:p-8 w-full space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-medium text-slate-800 tracking-tight">Staff Attendance</h1>
          <p className="text-sm text-slate-500 mt-1">Manage daily attendance and timesheets for staff members.</p>
        </div>
        
        <div className="flex items-center gap-3">
          <div className="relative">
            <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input
              type="date"
              value={selectedDate}
              required
              max={localDateString(new Date())}
              onChange={(e) => { if (e.target.value) setSelectedDate(e.target.value); }}
              className="pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all shadow-sm"
            />
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden flex flex-col">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50/50">
          <div className="relative max-w-md w-full">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input
              type="text"
              placeholder="Search staff by name..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all shadow-sm"
            />
          </div>
          <div className="flex items-center gap-3">
            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              className="px-4 py-2.5 border border-slate-200 rounded-xl text-sm font-medium text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all shadow-sm"
            >
              {departments.map(dept => (
                <option key={dept} value={dept}>{dept === 'All' ? 'All Departments' : dept}</option>
              ))}
            </select>
          </div>
        </div>

        {/* GAP-12: loading / error / retry */}
        {(isLoading || error) && (
          <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-4 bg-slate-50/50">
            {isLoading && <span className="text-sm text-slate-500">Loading attendance…</span>}
            {error && (
              <span className="text-sm text-rose-600">{error}</span>
            )}
            {error && !isLoading && (
              <button
                onClick={() => { fetchHRData(); fetchAttendance(selectedDate); }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-sm font-medium hover:bg-white"
              >
                Retry
              </button>
            )}
          </div>
        )}

        {/* GAP-08: bulk marking toolbar */}
        {selectedStaff.size > 0 && (
          <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center gap-2 bg-amber-50/50">
            <span className="text-sm font-medium text-slate-700">{selectedStaff.size} selected</span>
            {(['Present', 'Absent', 'Late', 'Half Day', 'Excused'] as const).map(s => (
              <button
                key={s}
                disabled={markingBulk}
                onClick={() => bulkMark(s)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm font-medium hover:bg-slate-50 disabled:opacity-50"
              >
                Mark {s}
              </button>
            ))}
            <button onClick={() => setSelectedStaff(new Set())} className="px-3 py-1.5 rounded-lg text-sm text-slate-500 hover:bg-white">
              Clear
            </button>
          </div>
        )}

        <div className="overflow-x-auto flex-grow">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 text-sm">
                <th className="px-4 py-4 font-medium">
                  <input
                    type="checkbox"
                    aria-label="Select all on page"
                    checked={currentStaffPage.length > 0 && currentStaffPage.every(s => selectedStaff.has(s.id))}
                    onChange={(e) => {
                      setSelectedStaff(prev => {
                        const next = new Set(prev);
                        if (e.target.checked) currentStaffPage.forEach(s => next.add(s.id)); else currentStaffPage.forEach(s => next.delete(s.id));
                        return next;
                      });
                    }}
                  />
                </th>
                <th className="px-6 py-4 font-medium cursor-pointer group hover:bg-slate-100/50 transition-colors" onClick={() => handleSort('name')}>
                  <div className="flex items-center gap-2">Staff Member <SortIcon columnKey="name" /></div>
                </th>
                <th className="px-6 py-4 font-medium cursor-pointer group hover:bg-slate-100/50 transition-colors" onClick={() => handleSort('department')}>
                  <div className="flex items-center gap-2">Department <SortIcon columnKey="department" /></div>
                </th>
                <th className="px-6 py-4 font-medium text-center cursor-pointer group hover:bg-slate-100/50 transition-colors" onClick={() => handleSort('status')}>
                  <div className="flex items-center justify-center gap-2">Status <SortIcon columnKey="status" /></div>
                </th>
                <th className="px-6 py-4 font-medium cursor-pointer group hover:bg-slate-100/50 transition-colors" onClick={() => handleSort('checkIn')}>
                  <div className="flex items-center gap-2">Check In <SortIcon columnKey="checkIn" /></div>
                </th>
                <th className="px-6 py-4 font-medium cursor-pointer group hover:bg-slate-100/50 transition-colors" onClick={() => handleSort('checkOut')}>
                  <div className="flex items-center gap-2">Check Out <SortIcon columnKey="checkOut" /></div>
                </th>
                <th className="px-6 py-4 font-medium text-right">Quick Mark</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <AnimatePresence>
                {currentStaffPage.map((staff, idx) => {
                  const record = currentRecords.find(r => r.staffId === staff.id);
                  const status = record?.status;

                  return (
                    <motion.tr
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: idx * 0.03 }}
                      key={staff.id}
                      className="hover:bg-slate-50/80 transition-colors group"
                    >
                      <td className="px-4 py-4">
                        <input
                          type="checkbox"
                          aria-label={`Select ${staff.name}`}
                          checked={selectedStaff.has(staff.id)}
                          onChange={() => toggleSelect(staff.id)}
                        />
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-50 to-orange-50 flex items-center justify-center text-amber-600 font-bold text-sm border border-amber-100/50 flex-shrink-0">
                            {staff.name.charAt(0)}
                          </div>
                          <div>
                            <p className="font-medium text-slate-800">{staff.name}</p>
                            <p className="text-xs text-slate-500">{staff.role}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-sm text-slate-600 font-medium">
                        {staff.department}
                      </td>
                      <td className="px-6 py-4 text-center">
                        <span className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium border ${getStatusBadge(status)}`}>
                          {status || 'Not Marked'}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-sm text-slate-600">
                        <div className="flex items-center gap-1">
                          {formatCheckTime(record?.checkIn)}
                          {record && <button title="Edit check-in" onClick={() => editCheckTime(staff.id, 'checkIn')} className="text-slate-400 hover:text-amber-600"><Edit2 size={13} /></button>}
                        </div>
                      </td>
                      <td className="px-6 py-4 text-sm text-slate-600">
                        <div className="flex items-center gap-1">
                          {formatCheckTime(record?.checkOut)}
                          {record && <button title="Edit check-out" onClick={() => editCheckTime(staff.id, 'checkOut')} className="text-slate-400 hover:text-amber-600"><Edit2 size={13} /></button>}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleMarkStatus(staff.id, 'Present')}
                            className={`p-2 rounded-lg transition-colors tooltip-trigger ${status === 'Present' ? 'bg-emerald-100 text-emerald-700' : 'text-slate-400 hover:bg-slate-100 hover:text-emerald-600'}`}
                            title="Mark Present"
                          >
                            <Check size={16} />
                          </button>
                          <button
                            onClick={() => handleMarkStatus(staff.id, 'Absent')}
                            className={`p-2 rounded-lg transition-colors tooltip-trigger ${status === 'Absent' ? 'bg-rose-100 text-rose-700' : 'text-slate-400 hover:bg-slate-100 hover:text-rose-600'}`}
                            title="Mark Absent"
                          >
                            <X size={16} />
                          </button>
                          <button
                            onClick={() => handleMarkStatus(staff.id, 'Late')}
                            className={`p-2 rounded-lg transition-colors tooltip-trigger ${status === 'Late' ? 'bg-amber-100 text-amber-700' : 'text-slate-400 hover:bg-slate-100 hover:text-amber-600'}`}
                            title="Mark Late"
                          >
                            <Clock size={16} />
                          </button>
                          <button
                            onClick={() => handleMarkStatus(staff.id, 'Half Day')}
                            className={`p-2 rounded-lg transition-colors tooltip-trigger ${status === 'Half Day' ? 'bg-blue-100 text-blue-700' : 'text-slate-400 hover:bg-slate-100 hover:text-blue-600'}`}
                            title="Mark Half Day"
                          >
                            <Minus size={16} />
                          </button>
                          <button
                            onClick={() => handleMarkStatus(staff.id, 'Excused')}
                            className={`p-2 rounded-lg transition-colors tooltip-trigger ${status === 'Excused' ? 'bg-violet-100 text-violet-700' : 'text-slate-400 hover:bg-slate-100 hover:text-violet-600'}`}
                            title="Mark Excused"
                          >
                            <Edit2 size={16} />
                          </button>
                        </div>
                      </td>
                    </motion.tr>
                  );
                })}
              </AnimatePresence>
            </tbody>
          </table>
          
          {filteredStaff.length === 0 && (
            <div className="p-12 text-center text-slate-500">
              No staff members found matching your search.
            </div>
          )}
        </div>
        
        {/* Pagination */}
        {totalPages > 1 && (
          <div className="px-5 py-4 border-t border-slate-100 flex items-center justify-between bg-slate-50/50">
            <div className="text-sm text-slate-500">
              Showing <span className="font-medium text-slate-700">{(currentPage - 1) * itemsPerPage + 1}</span> to <span className="font-medium text-slate-700">{Math.min(currentPage * itemsPerPage, filteredStaff.length)}</span> of <span className="font-medium text-slate-700">{filteredStaff.length}</span> entries
            </div>
            <div className="flex items-center gap-2">
              <button 
                onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                disabled={currentPage === 1}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronLeft size={18} />
              </button>
              <div className="flex items-center gap-1">
                {Array.from({ length: totalPages }).map((_, i) => (
                  <button
                    key={i}
                    onClick={() => setCurrentPage(i + 1)}
                    className={`w-8 h-8 rounded-lg text-sm font-medium transition-colors ${
                      currentPage === i + 1 
                        ? 'bg-amber-500 text-white shadow-sm' 
                        : 'text-slate-600 hover:bg-white border border-transparent hover:border-slate-200'
                    }`}
                  >
                    {i + 1}
                  </button>
                ))}
              </div>
              <button 
                onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                disabled={currentPage === totalPages}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
