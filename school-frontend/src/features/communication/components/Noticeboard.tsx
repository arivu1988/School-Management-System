import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Megaphone, Plus, Calendar, X } from 'lucide-react';
import { api } from '../../../lib/axios';
import toast from 'react-hot-toast';

interface NoticeItem {
  id: number | string;
  title: string;
  content: string;
  date: string;
  author: string;
  target: string;
}

export const Noticeboard = () => {
  const [notices, setNotices] = useState<NoticeItem[]>([]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newNotice, setNewNotice] = useState({ title: '', content: '', target: 'all' });

  const loadNotices = () => {
    api
      .get('/communication/announcements')
      .then((res) => {
        const rows = Array.isArray(res.data?.data) ? res.data.data : [];
        setNotices(
          rows.map((n: any) => ({
            id: n.id,
            title: n.title || 'Notice',
            content: n.content || n.body || '',
            date: n.published_at ? new Date(n.published_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '',
            author: n.author_name || 'School Admin',
            target: n.target_audience || 'All',
          }))
        );
      })
      .catch((err: any) => toast.error(err?.message || 'Failed to load notices'));
  };

  useEffect(() => {
    loadNotices();
  }, []);

  const handleCreateNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNotice.title || !newNotice.content) return;

    try {
      await api.post('/communication/announcements', {
        title: newNotice.title,
        content: newNotice.content,
        targetAudience: newNotice.target.toLowerCase(),
        status: 'published',
      });
      toast.success('Notice published');
      setNewNotice({ title: '', content: '', target: 'all' });
      setIsModalOpen(false);
      loadNotices();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to publish notice');
    }
  };

  return (
    <div className="p-4 sm:p-6 md:p-8 w-full space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-medium text-slate-800 tracking-tight">Noticeboard</h1>
          <p className="text-sm text-slate-500 mt-1">Publish and view school-wide announcements.</p>
        </div>
        <button 
          onClick={() => setIsModalOpen(true)}
          className="flex items-center gap-2 px-4 py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 text-white rounded-xl hover:from-amber-600 hover:to-amber-700 transition-all font-medium text-sm shadow-sm shadow-amber-500/20"
        >
          <Plus size={16} />
          Create Notice
        </button>
      </div>

      <div className="space-y-4">
        {notices.map((notice, idx) => (
          <motion.div 
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: idx * 0.1 }}
            key={notice.id} 
            className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm hover:shadow-md transition-shadow relative overflow-hidden"
          >
            <div className="absolute top-0 left-0 w-1.5 h-full bg-amber-500"></div>
            <div className="flex flex-col sm:flex-row justify-between gap-4 mb-4">
              <h3 className="text-xl font-medium text-slate-800 flex items-center gap-2">
                <Megaphone size={20} className="text-amber-500 hidden sm:block" />
                {notice.title}
              </h3>
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500 bg-slate-50 px-3 py-1.5 rounded-lg self-start">
                <Calendar size={14} />
                {notice.date}
              </div>
            </div>
            <p className="text-slate-600 text-sm leading-relaxed mb-6">
              {notice.content}
            </p>
            <div className="flex items-center justify-between pt-4 border-t border-slate-100 text-xs text-slate-500 font-medium">
              <span>By: {notice.author}</span>
              <span className="bg-blue-50 text-blue-600 px-2.5 py-1 rounded-md">Target: {notice.target}</span>
            </div>
          </motion.div>
        ))}
      </div>

      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-2xl shadow-xl w-full max-w-lg overflow-hidden"
            >
              <div className="flex items-center justify-between p-6 border-b border-slate-100">
                <h2 className="text-lg font-medium text-slate-800">Create New Notice</h2>
                <button
                  onClick={() => setIsModalOpen(false)}
                  className="text-slate-400 hover:text-slate-600 transition-colors"
                >
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleCreateNotice} className="p-6 space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Title
                  </label>
                  <input
                    type="text"
                    required
                    value={newNotice.title}
                    onChange={(e) => setNewNotice({ ...newNotice, title: e.target.value })}
                    className="w-full px-4 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-colors text-sm"
                    placeholder="Enter notice title"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Target Audience
                  </label>
                  <select
                    value={newNotice.target}
                    onChange={(e) => setNewNotice({ ...newNotice, target: e.target.value })}
                    className="w-full px-4 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-colors text-sm bg-white"
                  >
                    <option value="All">All</option>
                    <option value="Students">Students</option>
                    <option value="Teachers">Teachers</option>
                    <option value="Parents">Parents</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Content
                  </label>
                  <textarea
                    required
                    rows={4}
                    value={newNotice.content}
                    onChange={(e) => setNewNotice({ ...newNotice, content: e.target.value })}
                    className="w-full px-4 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-colors text-sm resize-none"
                    placeholder="Enter notice content..."
                  />
                </div>

                <div className="flex gap-3 pt-4">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="flex-1 px-4 py-2.5 border border-slate-200 text-slate-600 rounded-xl hover:bg-slate-50 transition-colors font-medium text-sm"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 px-4 py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 text-white rounded-xl hover:from-amber-600 hover:to-amber-700 transition-all font-medium text-sm shadow-sm shadow-amber-500/20"
                  >
                    Publish Notice
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
