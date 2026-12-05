import React, { useEffect } from 'react';
import { motion } from 'framer-motion';
import { BarChart3, Users, TrendingUp, DollarSign, CalendarDays, ClipboardList } from 'lucide-react';
import { Link } from 'react-router-dom';
import { assignmentError, useAssignmentAccess, useAssignments } from '../../academics/assignmentsApi';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar, Legend } from 'recharts';
import { useReportsStore } from '../store/reportsStore';

export const ReportsDashboard = () => {
  const { financialReports, attendanceReports, performanceData, fetchFinancialReports, fetchAttendanceReports, fetchPerformanceData } = useReportsStore();
  const { canManage } = useAssignmentAccess();
  const assignments = useAssignments('all', canManage);
  const totals = assignments.data?.reduce((result, row) => ({
    submissions: result.submissions + row.submission_count,
    graded: result.graded + row.graded_count,
  }), { submissions: 0, graded: 0 });

  useEffect(() => {
    fetchFinancialReports();
    fetchAttendanceReports();
    fetchPerformanceData();
  }, [fetchFinancialReports, fetchAttendanceReports, fetchPerformanceData]);

  const totalRevenue = financialReports.reduce((s, r) => s + r.revenue, 0);
  const avgAttendance = attendanceReports.length > 0
    ? Math.round(attendanceReports.reduce((s, r) => s + (r.totalStudents > 0 ? (r.presentCount / r.totalStudents) * 100 : 0), 0) / attendanceReports.length)
    : 0;
  const avgScore = performanceData.length > 0
    ? Math.round(performanceData.reduce((s, r) => s + r.averageScore, 0) / performanceData.length)
    : 0;

  const stats = [
    { title: 'Total Revenue (YTD)', value: `₹${totalRevenue.toLocaleString('en-IN')}`, trend: 'Live', up: true, icon: DollarSign, color: 'text-emerald-600', bg: 'bg-emerald-100' },
    { title: 'Average Attendance', value: `${avgAttendance}%`, trend: 'Live', up: true, icon: Users, color: 'text-blue-600', bg: 'bg-blue-100' },
    { title: 'Avg Performance Score', value: `${avgScore}/100`, trend: 'Live', up: true, icon: TrendingUp, color: 'text-purple-600', bg: 'bg-purple-100' },
    { title: 'Tracked Days', value: String(attendanceReports.length), trend: 'Live', up: true, icon: CalendarDays, color: 'text-amber-600', bg: 'bg-amber-100' },
  ];

  return (
    <div className="p-4 sm:p-6 md:p-8 w-full space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-medium text-slate-800 tracking-tight">Reports & Analytics Dashboard</h1>
          <p className="text-sm text-slate-500 mt-1">High-level overview of school performance, attendance, and finances.</p>
        </div>
      </div>

      {canManage && (
        <section className="space-y-3 rounded-xl border border-slate-100 bg-white p-6 shadow-sm">
          <h2 className="flex items-center gap-2 font-semibold text-slate-800"><ClipboardList size={18} /> Assignment Activity</h2>
          {totals && <p className="text-sm text-slate-600">{assignments.data?.length} assignments · {totals.submissions} submissions · {totals.graded} graded · {totals.submissions - totals.graded} pending grading</p>}
          {assignments.isPending && <p className="text-sm text-slate-500">Loading assignment activity…</p>}
          {assignments.isError && <p role="alert" className="text-sm text-red-700">{assignmentError(assignments.error, 'Could not load assignment activity.')} <button className="underline" onClick={() => void assignments.refetch()}>Retry</button></p>}
          <Link to="/academics/assignments" className="text-sm text-indigo-700 underline">Open Assignments</Link>
        </section>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((stat, idx) => (
          <motion.div 
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: idx * 0.1 }}
            key={idx} 
            className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm relative overflow-hidden"
          >
            <div className={`absolute top-0 right-0 w-24 h-24 bg-gradient-to-br from-slate-50 to-transparent rounded-bl-full -mr-4 -mt-4`}></div>
            <div className="flex items-start justify-between relative z-10">
              <div>
                <p className="text-sm font-medium text-slate-500">{stat.title}</p>
                <h3 className="text-2xl font-semibold text-slate-800 mt-1">{stat.value}</h3>
              </div>
              <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${stat.bg} ${stat.color}`}>
                <stat.icon size={24} />
              </div>
            </div>
            <div className="mt-4 flex items-center gap-2 text-sm relative z-10">
              <span className={`flex items-center font-medium ${stat.up ? 'text-emerald-600' : 'text-red-600'}`}>
                {stat.trend}
              </span>
              <span className="text-slate-400">vs last period</span>
            </div>
          </motion.div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Finance Overview */}
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6">
          <h3 className="font-medium text-slate-800 mb-6">Financial Overview</h3>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={financialReports} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorRev" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.3}/>
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                  </linearGradient>
                  <linearGradient id="colorExp" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#ef4444" stopOpacity={0.3}/>
                    <stop offset="95%" stopColor="#ef4444" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} dy={10} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                <Tooltip contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }} />
                <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#10b981" strokeWidth={3} fillOpacity={1} fill="url(#colorRev)" />
                <Area type="monotone" dataKey="expenses" name="Expenses" stroke="#ef4444" strokeWidth={3} fillOpacity={1} fill="url(#colorExp)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Academic Performance */}
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6">
          <h3 className="font-medium text-slate-800 mb-6">Academic Performance by Subject</h3>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={performanceData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="subject" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} dy={10} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                <Tooltip cursor={{ fill: '#f8fafc' }} contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }} />
                <Legend iconType="circle" wrapperStyle={{ paddingTop: '20px', fontSize: '12px' }} />
                <Bar dataKey="averageScore" name="Avg Score" fill="#8b5cf6" radius={[4, 4, 0, 0]} barSize={30} />
                <Bar dataKey="highestScore" name="Highest" fill="#f59e0b" radius={[4, 4, 0, 0]} barSize={30} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};
