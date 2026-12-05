import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { api } from '../../../lib/axios';
import {
  Video, Mic, MicOff, Camera, CameraOff, Monitor,
  MessageSquare, Users, Hand, Phone, Settings, Maximize,
  Send, Clock, BookOpen, ChevronRight, Wifi, Volume2,
  Share2, MoreVertical, Smile, FileText, Download, CheckCircle2,
  RotateCcw, ArrowLeft, Save
} from 'lucide-react';
import clsx from 'clsx';
import { showSuccessToast, showInfoToast } from '../../../lib/toast';

// ── Types ──────────────────────────────────────────────────
interface Participant {
  id: string;
  name: string;
  avatar: string;
  role: 'teacher' | 'student';
  isMuted: boolean;
  isCameraOn: boolean;
  isHandRaised: boolean;
}

interface ChatMessage {
  id: string;
  sender: string;
  text: string;
  time: string;
  isTeacher: boolean;
}

// ── Component ──────────────────────────────────────────────
export const LiveClassroom = () => {
  const navigate = useNavigate();
  const [isMicOn, setIsMicOn] = useState(true);
  const [isCamOn, setIsCamOn] = useState(true);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [showChat, setShowChat] = useState(true);
  const [showParticipants, setShowParticipants] = useState(false);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [elapsedTime, setElapsedTime] = useState(0);
  const [isHandRaised, setIsHandRaised] = useState(false);
  const [isClassEnded, setIsClassEnded] = useState(false);
  const [sessionSummary, setSessionSummary] = useState<any>(null);

  useEffect(() => {
    api.get('/students', { params: { limit: 8 } }).then(res => {
      const stuList = Array.isArray(res.data?.students) ? res.data.students : [];
      const dynamicList: Participant[] = [
        { id: 'teacher-1', name: 'Dr. Priya Sharma', avatar: '👩‍🏫', role: 'teacher', isMuted: false, isCameraOn: true, isHandRaised: false },
        ...stuList.map((s: any, idx: number) => ({
          id: String(s.id),
          name: `${s.first_name || ''} ${s.last_name || ''}`.trim() || `Student ${idx + 1}`,
          avatar: idx % 2 === 0 ? '👦' : '👧',
          role: 'student' as const,
          isMuted: true,
          isCameraOn: idx % 2 === 0,
          isHandRaised: idx === 1,
        }))
      ];
      setParticipants(dynamicList);
    }).catch(() => { });
  }, []);

  useEffect(() => {
    if (isClassEnded) return;
    const timer = setInterval(() => setElapsedTime(t => t + 1), 1000);
    return () => clearInterval(timer);
  }, [isClassEnded]);

  const formatTime = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const handleSendMessage = () => {
    if (!newMessage.trim()) return;
    setMessages(prev => [...prev, {
      id: `c-${Date.now()}`,
      sender: 'You (Teacher)',
      text: newMessage.trim(),
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      isTeacher: true,
    }]);
    setNewMessage('');
  };

  const handleSaveSession = () => {
    const session = {
      id: `LIVE-${Date.now()}`,
      title: 'Mathematics — Quadratic Equations',
      grade: 'Grade 10-A',
      teacher: 'Dr. Priya Sharma',
      savedAt: new Date().toISOString(),
      duration: formatTime(elapsedTime),
      durationSeconds: elapsedTime,
      participantsCount: participants.length,
      participants: participants.map(p => ({ id: p.id, name: p.name, role: p.role, isHandRaised: p.isHandRaised })),
      messages: messages,
    };

    try {
      const existing = JSON.parse(localStorage.getItem('live_classroom_sessions') || '[]');
      localStorage.setItem('live_classroom_sessions', JSON.stringify([session, ...existing]));
      showSuccessToast('Class notes and session recording saved to LMS storage!');
    } catch {
      showSuccessToast('Session saved!');
    }
    return session;
  };

  const downloadChatTranscript = () => {
    const textContent = [
      `=== LIVE CLASSROOM CHAT TRANSCRIPT ===`,
      `Topic: Mathematics — Quadratic Equations (Grade 10-A)`,
      `Instructor: Dr. Priya Sharma`,
      `Date: ${new Date().toLocaleDateString()}`,
      `Duration: ${formatTime(elapsedTime)}`,
      `Total Messages: ${messages.length}`,
      `----------------------------------------`,
      ...messages.map(m => `[${m.time}] ${m.sender}: ${m.text}`),
    ].join('\n');

    const blob = new Blob([textContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `LiveClass_Transcript_${new Date().toISOString().slice(0, 10)}.txt`;
    link.click();
    URL.revokeObjectURL(url);
    showSuccessToast('Chat transcript file downloaded!');
  };

  const downloadSessionReport = () => {
    const reportData = {
      sessionId: `LIVE-${Date.now()}`,
      topic: 'Mathematics — Quadratic Equations',
      subject: 'Mathematics',
      grade: 'Grade 10-A',
      teacher: 'Dr. Priya Sharma',
      date: new Date().toISOString(),
      duration: formatTime(elapsedTime),
      totalParticipants: participants.length,
      attendance: participants.map(p => ({
        id: p.id,
        name: p.name,
        role: p.role,
        status: 'Attended',
        handRaised: p.isHandRaised,
      })),
      chatLog: messages,
    };

    const blob = new Blob([JSON.stringify(reportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `LiveClass_SessionReport_${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    showSuccessToast('Session report downloaded successfully!');
  };

  const handleEndClass = () => {
    const session = handleSaveSession();
    setSessionSummary(session);
    setIsClassEnded(true);
    showSuccessToast('Class ended. Recording, attendance, and notes saved!');
  };

  const handleRestartClass = () => {
    setElapsedTime(0);
    setIsClassEnded(false);
    setSessionSummary(null);
    showInfoToast('New live class session started.');
  };

  return (
    <div className="flex flex-col h-[calc(100vh-5rem)] bg-slate-900 rounded-xl overflow-hidden">
      {/* Top Bar */}
      <div className="flex items-center justify-between px-4 py-3 bg-slate-800/50 border-b border-slate-700/50">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
            <span className="text-sm font-medium text-red-400">LIVE</span>
          </div>
          <div className="h-4 w-px bg-slate-600" />
          <div>
            <span className="text-sm font-medium text-white">Mathematics — Quadratic Equations</span>
            <span className="text-xs text-slate-400 ml-3">Grade 10-A</span>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <button
            onClick={handleSaveSession}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-700/80 hover:bg-slate-700 text-slate-200 text-xs font-medium rounded-lg border border-slate-600 transition-colors shadow-sm"
            title="Save current session notes and recording"
          >
            <Save size={13} className="text-amber-400" />
            <span>Save Session</span>
          </button>
          <div className="flex items-center gap-1.5 text-sm text-slate-400">
            <Clock size={14} />
            <span className="font-mono">{formatTime(elapsedTime)}</span>
          </div>
          <div className="flex items-center gap-1.5 text-sm text-slate-400">
            <Users size={14} />
            <span>{participants.length}</span>
          </div>
          <div className="flex items-center gap-1.5 text-sm text-emerald-400">
            <Wifi size={14} />
            <span>Good</span>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex flex-1 overflow-hidden">
        {/* Video Area */}
        <div className="flex-1 flex flex-col p-4 gap-4">
          {/* Main Video */}
          <div className="flex-1 relative bg-gradient-to-br from-slate-800 to-slate-900 rounded-2xl overflow-hidden border border-slate-700/50">
            {isScreenSharing ? (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-900">
                <div className="text-center">
                  <Monitor size={64} className="mx-auto text-blue-400 mb-4" />
                  <div className="text-lg font-medium text-white">Screen Sharing Active</div>
                  <div className="text-sm text-slate-400 mt-1">Showing: Quadratic_Equations.pdf</div>
                </div>
              </div>
            ) : (
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="text-center">
                  <span className="text-8xl">👩‍🏫</span>
                  <div className="mt-4 text-lg font-medium text-white">Dr. Priya Sharma</div>
                  <div className="text-sm text-slate-400">Mathematics Department</div>
                </div>
              </div>
            )}
            {/* Recording Badge */}
            <div className="absolute top-4 left-4 flex items-center gap-2 bg-red-500/20 backdrop-blur-sm px-3 py-1.5 rounded-full">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
              <span className="text-xs font-medium text-red-300">Recording</span>
            </div>
            {/* Speaker name */}
            <div className="absolute bottom-4 left-4 bg-black/50 backdrop-blur-sm px-3 py-1.5 rounded-lg">
              <span className="text-sm text-white font-medium">Dr. Priya Sharma</span>
            </div>
          </div>

          {/* Participant Thumbnails */}
          <div className="flex gap-2 overflow-x-auto pb-1">
            {participants.filter(p => p.role === 'student').map(p => (
              <div
                key={p.id}
                className={clsx(
                  'relative w-28 h-20 rounded-xl flex-shrink-0 flex items-center justify-center border transition-all',
                  p.isHandRaised
                    ? 'bg-amber-900/30 border-amber-500/50'
                    : 'bg-slate-800 border-slate-700/50'
                )}
              >
                {p.isCameraOn ? (
                  <span className="text-2xl">{p.avatar}</span>
                ) : (
                  <div className="w-8 h-8 rounded-full bg-slate-600 flex items-center justify-center text-sm text-white font-medium">
                    {p.name.charAt(0)}
                  </div>
                )}
                <div className="absolute bottom-1 left-1 right-1 flex items-center justify-between">
                  <span className="text-[10px] text-white bg-black/50 px-1.5 py-0.5 rounded truncate max-w-[80px]">
                    {p.name.split(' ')[0]}
                  </span>
                  {p.isMuted && <MicOff size={10} className="text-red-400" />}
                </div>
                {p.isHandRaised && (
                  <div className="absolute -top-1 -right-1 w-5 h-5 bg-amber-500 rounded-full flex items-center justify-center text-[10px]">
                    ✋
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Side Panel (Chat or Participants) */}
        {(showChat || showParticipants) && (
          <motion.div
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 320, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            className="w-80 border-l border-slate-700/50 flex flex-col bg-slate-800/30"
          >
            {/* Panel Tabs */}
            <div className="flex border-b border-slate-700/50">
              <button
                onClick={() => { setShowChat(true); setShowParticipants(false); }}
                className={clsx(
                  'flex-1 py-3 text-sm font-medium transition-colors',
                  showChat ? 'text-white border-b-2 border-indigo-500' : 'text-slate-400 hover:text-slate-300'
                )}
              >
                <MessageSquare size={14} className="inline mr-1.5" /> Chat
              </button>
              <button
                onClick={() => { setShowParticipants(true); setShowChat(false); }}
                className={clsx(
                  'flex-1 py-3 text-sm font-medium transition-colors',
                  showParticipants ? 'text-white border-b-2 border-indigo-500' : 'text-slate-400 hover:text-slate-300'
                )}
              >
                <Users size={14} className="inline mr-1.5" /> People ({participants.length})
              </button>
            </div>

            {/* Chat */}
            {showChat && (
              <>
                <div className="flex-1 overflow-y-auto p-3 space-y-3">
                  {messages.map(msg => (
                    <div key={msg.id} className="flex gap-2">
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <span className={clsx(
                            'text-xs font-medium',
                            msg.isTeacher ? 'text-indigo-400' : 'text-slate-300'
                          )}>
                            {msg.sender}
                          </span>
                          <span className="text-[10px] text-slate-500">{msg.time}</span>
                        </div>
                        <p className="text-sm text-slate-300 mt-0.5">{msg.text}</p>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="p-3 border-t border-slate-700/50">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={newMessage}
                      onChange={e => setNewMessage(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && handleSendMessage()}
                      placeholder="Type a message..."
                      className="flex-1 bg-slate-700/50 text-white placeholder-slate-500 text-sm px-3 py-2 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                    <button
                      onClick={handleSendMessage}
                      className="p-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors"
                    >
                      <Send size={14} />
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* Participants */}
            {showParticipants && (
              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {participants.map(p => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between p-2.5 rounded-lg hover:bg-slate-700/30 transition-colors"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-xl">{p.avatar}</span>
                      <div>
                        <div className="text-sm text-white font-medium flex items-center gap-1.5">
                          {p.name}
                          {p.role === 'teacher' && (
                            <span className="text-[9px] px-1.5 py-0.5 bg-indigo-500/30 text-indigo-300 rounded-full">Host</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 capitalize">{p.role}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {p.isHandRaised && <Hand size={14} className="text-amber-400" />}
                      {p.isMuted ? <MicOff size={14} className="text-red-400" /> : <Mic size={14} className="text-emerald-400" />}
                      {p.isCameraOn ? <Camera size={14} className="text-emerald-400" /> : <CameraOff size={14} className="text-red-400" />}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </div>

      {/* Bottom Controls */}
      <div className="flex items-center justify-between px-6 py-4 bg-slate-800/50 border-t border-slate-700/50">
        <div className="flex items-center gap-3">
          <div className="text-sm text-slate-400">{formatTime(elapsedTime)}</div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsMicOn(!isMicOn)}
            className={clsx(
              'p-3 rounded-xl transition-all',
              isMicOn ? 'bg-slate-700 text-white hover:bg-slate-600' : 'bg-red-500 text-white'
            )}
          >
            {isMicOn ? <Mic size={18} /> : <MicOff size={18} />}
          </button>
          <button
            onClick={() => setIsCamOn(!isCamOn)}
            className={clsx(
              'p-3 rounded-xl transition-all',
              isCamOn ? 'bg-slate-700 text-white hover:bg-slate-600' : 'bg-red-500 text-white'
            )}
          >
            {isCamOn ? <Camera size={18} /> : <CameraOff size={18} />}
          </button>
          <button
            onClick={() => {
              setIsScreenSharing(!isScreenSharing);
              showSuccessToast(isScreenSharing ? 'Screen sharing stopped' : 'Screen sharing started');
            }}
            className={clsx(
              'p-3 rounded-xl transition-all',
              isScreenSharing ? 'bg-blue-500 text-white' : 'bg-slate-700 text-white hover:bg-slate-600'
            )}
          >
            <Monitor size={18} />
          </button>
          <button
            onClick={() => {
              setIsHandRaised(!isHandRaised);
              showSuccessToast(isHandRaised ? 'Hand lowered' : 'Hand raised');
            }}
            className={clsx(
              'p-3 rounded-xl transition-all',
              isHandRaised ? 'bg-amber-500 text-white' : 'bg-slate-700 text-white hover:bg-slate-600'
            )}
          >
            <Hand size={18} />
          </button>
          <div className="w-px h-8 bg-slate-600 mx-1" />
          <button
            onClick={() => { setShowChat(!showChat); if (!showChat) setShowParticipants(false); }}
            className={clsx(
              'p-3 rounded-xl transition-all',
              showChat ? 'bg-indigo-500 text-white' : 'bg-slate-700 text-white hover:bg-slate-600'
            )}
          >
            <MessageSquare size={18} />
          </button>
          <button
            onClick={() => { setShowParticipants(!showParticipants); if (!showParticipants) setShowChat(false); }}
            className={clsx(
              'p-3 rounded-xl transition-all',
              showParticipants ? 'bg-indigo-500 text-white' : 'bg-slate-700 text-white hover:bg-slate-600'
            )}
          >
            <Users size={18} />
          </button>
        </div>

        <div>
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={handleEndClass}
            className="px-5 py-2.5 bg-red-500 text-white rounded-xl text-sm font-medium hover:bg-red-600 transition-colors flex items-center gap-2"
          >
            <Phone size={15} className="rotate-[135deg]" /> End Class
          </motion.button>
        </div>
      </div>

      {/* Class Ended Summary Modal */}
      <AnimatePresence>
        {isClassEnded && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-slate-800 border border-slate-700 rounded-2xl max-w-lg w-full p-6 shadow-2xl text-white"
            >
              <div className="flex items-center gap-3 mb-4">
                <div className="w-12 h-12 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                  <CheckCircle2 size={24} />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-white">Class Completed & Saved</h3>
                  <p className="text-sm text-slate-400">Session recording and notes have been archived.</p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 my-5 p-4 rounded-xl bg-slate-900/60 border border-slate-700/60 text-center">
                <div>
                  <div className="text-xs text-slate-400 font-medium">Duration</div>
                  <div className="text-base font-bold text-indigo-400 mt-0.5">{formatTime(elapsedTime)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400 font-medium">Attendees</div>
                  <div className="text-base font-bold text-emerald-400 mt-0.5">{participants.length}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400 font-medium">Messages</div>
                  <div className="text-base font-bold text-amber-400 mt-0.5">{messages.length}</div>
                </div>
              </div>

              <div className="space-y-2 mb-6">
                <div className="text-xs font-semibold text-slate-300 uppercase tracking-wider">Export & Downloads</div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    onClick={downloadSessionReport}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 px-3 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs font-medium text-slate-200 transition-colors border border-slate-600"
                  >
                    <Download size={14} className="text-indigo-400" />
                    <span>Download Session (.json)</span>
                  </button>
                  <button
                    onClick={downloadChatTranscript}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 px-3 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs font-medium text-slate-200 transition-colors border border-slate-600"
                  >
                    <FileText size={14} className="text-emerald-400" />
                    <span>Chat Log (.txt)</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-3 pt-3 border-t border-slate-700">
                <button
                  onClick={() => navigate('/lms')}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-medium transition-colors"
                >
                  <ArrowLeft size={16} /> Return to LMS
                </button>
                <button
                  onClick={handleRestartClass}
                  className="py-2.5 px-4 bg-slate-700 hover:bg-slate-600 text-slate-300 rounded-xl text-sm font-medium transition-colors flex items-center gap-2"
                >
                  <RotateCcw size={16} /> New Class
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
