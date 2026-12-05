import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ArrowUpDown, ClipboardList, Plus, Search, X } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import toast from 'react-hot-toast';
import { api } from '../../../lib/axios';
import {
  assignmentError, httpLink, useAssignmentAccess, useAssignmentCourses, useAssignmentDetails,
  useAssignments, useRefreshAssignments, type AssignmentCourse, type AssignmentRow, type AssignmentSubmission,
} from '../assignmentsApi';

const pageSize = 5;
const filters = ['All', 'Active', 'Past Due', 'Draft'] as const;
const columns = [
  ['title', 'Title & Subject'], ['className', 'Class'], ['dueDate', 'Due Date'],
  ['submissions', 'Submissions'], ['status', 'Status'],
] as const;
const inputClass = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-amber-500';
const buttonClass = 'rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50';
const primaryClass = 'rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50';

function displayStatus(assignment: AssignmentRow) {
  if (assignment.status === 'draft') return 'Draft';
  if (assignment.status === 'closed' || (assignment.due_date && Date.parse(assignment.due_date) < Date.now())) return 'Past Due';
  return 'Active';
}

function Dialog({ title, onClose, busy = false, children }: {
  title: string; onClose: () => void; busy?: boolean; children: ReactNode;
}) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) onClose();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <section role="dialog" aria-modal="true" aria-label={title}
        className="max-h-[90vh] w-full max-w-2xl overflow-auto rounded-xl border border-slate-200 bg-white shadow-xl">
        <header className="flex items-center justify-between border-b border-slate-200 bg-slate-50 p-4">
          <h2 className="text-lg font-semibold text-slate-800">{title}</h2>
          <button type="button" aria-label="Close dialog" disabled={busy} onClick={onClose} className={buttonClass}><X size={16} /></button>
        </header>
        {children}
      </section>
    </div>
  );
}

function AssignmentForm({ assignment, initialCourseId, onClose }: {
  assignment?: AssignmentRow; initialCourseId?: string | null; onClose: () => void;
}) {
  const courses = useAssignmentCourses(true);
  const [courseId, setCourseId] = useState(assignment?.course_id ?? initialCourseId ?? '');
  const [error, setError] = useState('');
  const refresh = useRefreshAssignments();
  const selected = courses.data?.find(course => course.id === courseId);
  const save = useMutation({
    mutationFn: async (values: Record<string, string | number>) => assignment
      ? api.put(`/lms/assignments/${assignment.id}`, values)
      : api.post('/lms/assignments', values),
    onSuccess: () => {
      void refresh();
      toast.success(assignment ? 'Assignment updated successfully' : 'Assignment created successfully');
      onClose();
    },
    onError: error => setError(assignmentError(error, 'Could not save assignment.')),
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const title = String(form.get('title') ?? '').trim();
    const date = String(form.get('dueDate') ?? '');
    const maxMarks = Number(form.get('maxMarks'));
    if (!title || !selected || !date || !form.get('maxMarks')) {
      setError('Fill required fields: assignment title, course, due date and total marks.');
      return;
    }
    const originalDate = assignment?.due_date;
    const dueDate = originalDate?.slice(0, 10) === date ? originalDate : date;
    setError('');
    save.mutate({
      title, courseId, dueDate, maxMarks, status: String(form.get('status')),
      description: String(form.get('description') ?? ''), attachmentUrl: String(form.get('attachmentUrl') ?? ''),
    });
  }

  const courseLabel = (course: AssignmentCourse) =>
    [course.title, course.subject_name, course.class_name || 'All Classes', course.course_code].filter(Boolean).join(' · ');

  return (
    <Dialog title={assignment ? 'Edit Assignment' : 'Create New Assignment'} busy={save.isPending} onClose={onClose}>
      <form onSubmit={onSubmit} className="space-y-4 p-5">
        <fieldset disabled={save.isPending} className="space-y-4">
          <label className="block text-sm font-medium">Assignment Title *
            <input className={inputClass} name="title" required maxLength={200} defaultValue={assignment?.title} placeholder="e.g. History Essay" autoFocus />
          </label>
          <label className="block text-sm font-medium">Course (Subject / Class) *
            <select className={inputClass} required value={courseId} onChange={event => setCourseId(event.target.value)}>
              <option value="">Select a course</option>
              {courses.data?.map(course => <option key={course.id} value={course.id}>{courseLabel(course)}</option>)}
            </select>
          </label>
          {courses.isPending && <p className="text-sm text-slate-500">Loading courses…</p>}
          {courses.isError && <p role="alert" className="text-sm text-red-700">{assignmentError(courses.error, 'Could not load courses.')} <button type="button" className="underline" onClick={() => void courses.refetch()}>Retry</button></p>}
          {courses.data?.length === 0 && <p className="text-sm text-slate-500">There are no LMS courses available.</p>}
          {selected && <p className="text-sm text-slate-500">Subject: {selected.subject_name || selected.title} · Class: {selected.class_name || 'All Classes'}</p>}
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm font-medium">Due Date *
              <input className={inputClass} type="date" name="dueDate" required defaultValue={assignment?.due_date?.slice(0, 10)} />
            </label>
            <label className="text-sm font-medium">Total Marks *
              <input className={inputClass} type="number" name="maxMarks" required min="0.01" max="9999.99" step="0.01" defaultValue={assignment?.max_marks ?? 100} />
            </label>
            <label className="text-sm font-medium">Status
              <select className={inputClass} name="status" defaultValue={assignment?.status ?? 'published'}>
                <option value="published">Published</option><option value="draft">Draft</option><option value="closed">Closed</option>
              </select>
            </label>
          </div>
          <label className="block text-sm font-medium">Description
            <textarea className={inputClass} rows={3} name="description" maxLength={10000} defaultValue={assignment?.description ?? ''} />
          </label>
          <label className="block text-sm font-medium">Attachment URL
            <input className={inputClass} type="url" name="attachmentUrl" maxLength={2048} defaultValue={assignment?.attachment_url ?? ''} placeholder="https://…" />
          </label>
        </fieldset>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className={buttonClass} disabled={save.isPending} onClick={onClose}>Cancel</button>
          <button className={primaryClass} disabled={save.isPending || !courses.data?.length}>
            {save.isPending ? 'Saving…' : assignment ? 'Save Changes' : 'Create Assignment'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function DeleteAssignment({ assignment, onClose }: { assignment: AssignmentRow; onClose: () => void }) {
  const refresh = useRefreshAssignments();
  const remove = useMutation({
    mutationFn: () => api.delete(`/lms/assignments/${assignment.id}`),
    onSuccess: () => {
      void refresh();
      toast.success('Assignment deleted successfully');
      onClose();
    },
  });
  return (
    <Dialog title="Delete Assignment?" busy={remove.isPending} onClose={onClose}>
      <div className="space-y-4 p-5">
        <p>Delete <strong>{assignment.title}</strong> and its submissions? This action cannot be undone.</p>
        {remove.isError && <p role="alert" className="text-sm text-red-700">{assignmentError(remove.error, 'Could not delete assignment.')}</p>}
        <div className="flex justify-end gap-2">
          <button className={buttonClass} disabled={remove.isPending} onClick={onClose}>No, cancel</button>
          <button className="rounded-lg bg-red-600 px-4 py-2 text-sm text-white disabled:opacity-50" disabled={remove.isPending} onClick={() => remove.mutate()}>
            {remove.isPending ? 'Deleting…' : 'Yes, delete'}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function GradeSubmission({ submission, maxMarks }: { submission: AssignmentSubmission; maxMarks: number }) {
  const refresh = useRefreshAssignments();
  const grade = useMutation({
    mutationFn: (payload: { marksObtained: number; feedback: string }) => api.post(`/lms/submissions/${submission.id}/grade`, payload),
    onSuccess: () => {
      void refresh();
      toast.success('Submission graded successfully');
    },
  });
  const attachment = httpLink(submission.attachment_url);
  return (
    <article className="space-y-2 rounded-lg border border-slate-200 p-3">
      <h3 className="font-semibold">{submission.first_name} {submission.last_name} <span className="text-sm font-normal capitalize text-slate-500">· {submission.status}</span></h3>
      <p className="text-xs text-slate-500">{[submission.admission_number, submission.class_name, submission.section, submission.roll_number].filter(Boolean).join(' · ')}</p>
      {submission.submitted_at && <p className="text-xs text-slate-500">Submitted: {new Date(submission.submitted_at).toLocaleString()}</p>}
      {submission.graded_at && <p className="text-xs text-slate-500">Graded: {new Date(submission.graded_at).toLocaleString()}</p>}
      {submission.submission_text && <p className="whitespace-pre-wrap break-words text-sm">{submission.submission_text}</p>}
      {attachment && <a href={attachment} target="_blank" rel="noreferrer" className="text-sm text-indigo-700 underline">Open submission attachment</a>}
      <form onSubmit={event => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        grade.mutate({ marksObtained: Number(values.get('marks')), feedback: String(values.get('feedback') ?? '') });
      }}>
        <fieldset disabled={grade.isPending} className="flex flex-wrap items-end gap-2">
          <label className="text-sm font-medium">Marks out of {maxMarks}
            <input className={inputClass} name="marks" type="number" required min={0} max={maxMarks} step="0.01" defaultValue={submission.marks_obtained ?? ''} />
          </label>
          <label className="min-w-[12rem] flex-1 text-sm font-medium">Feedback
            <input className={inputClass} name="feedback" maxLength={10000} defaultValue={submission.feedback ?? ''} />
          </label>
          <button className={primaryClass}>{grade.isPending ? 'Saving…' : 'Save Grade'}</button>
        </fieldset>
        {grade.isError && <p role="alert" className="mt-2 text-sm text-red-700">{assignmentError(grade.error, 'Could not save grade.')}</p>}
      </form>
    </article>
  );
}

function AssignmentDetails({ assignment, onClose }: { assignment: AssignmentRow; onClose: () => void }) {
  const details = useAssignmentDetails(assignment.id);
  const data = details.data;
  const attachment = httpLink(data?.attachment_url);
  return (
    <Dialog title={assignment.title} onClose={onClose}>
      <div className="space-y-3 p-5">
        {details.isPending && <p>Loading submissions…</p>}
        {details.isError && <p role="alert">{assignmentError(details.error, 'Could not load submissions.')} <button className={buttonClass} onClick={() => void details.refetch()}>Retry</button></p>}
        {data && <>
          <p className="text-sm text-slate-600">{data.course_title} · {data.class_name || 'All Classes'} · Due {data.due_date?.slice(0, 10) || '—'}</p>
          {data.description && <p className="whitespace-pre-wrap break-words text-sm">{data.description}</p>}
          {attachment && <a href={attachment} target="_blank" rel="noreferrer" className="text-sm text-indigo-700 underline">Open assignment attachment</a>}
          <h3 className="font-semibold">Submissions ({data.submissions.length})</h3>
          {data.submissions.length === 0 && <p className="text-sm text-slate-500">No submissions yet.</p>}
          {data.submissions.map(submission => <GradeSubmission key={`${submission.id}:${submission.submitted_at}:${submission.graded_at}`} submission={submission} maxMarks={Number(data.max_marks ?? 100)} />)}
        </>}
      </div>
    </Dialog>
  );
}

export const Assignments = () => {
  const { user, canManage, isStudent } = useAssignmentAccess();
  const assignments = useAssignments('all', canManage);
  const [params] = useSearchParams();
  const courseId = params.get('courseId');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<(typeof filters)[number]>('All');
  const [sort, setSort] = useState<{ key: (typeof columns)[number][0]; descending: boolean }>();
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<
    { kind: 'create' } | { kind: 'edit' | 'delete' | 'detail'; assignment: AssignmentRow } | null
  >(null);

  const keyword = search.trim().toLowerCase();
  const rows = (assignments.data ?? []).map(assignment => ({
    assignment, title: assignment.title, subject: assignment.subject_name || assignment.course_title || 'General',
    className: assignment.class_name || 'All Classes', dueDate: assignment.due_date?.slice(0, 10) || '—',
    status: displayStatus(assignment), submissions: assignment.submission_count,
  })).filter(row => (!courseId || row.assignment.course_id === courseId)
    && (status === 'All' || row.status === status)
    && [row.title, row.subject, row.assignment.course_title].some(value => value.toLowerCase().includes(keyword)));
  if (sort) {
    rows.sort((a, b) => {
      const left = a[sort.key];
      const right = b[sort.key];
      const comparison = typeof left === 'number' ? left - Number(right) : left.localeCompare(String(right), undefined, { sensitivity: 'base' });
      return sort.descending ? -comparison : comparison;
    });
  }
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const start = (currentPage - 1) * pageSize;
  const close = () => setDialog(null);

  if (!user) return null;
  if (!canManage) return (
    <div className="p-4">
      <h1 className="text-xl font-semibold">Assignments</h1>
      {isStudent ? <Link to="/portal/student?section=tasks" className="text-indigo-700 underline">Open your assignments in the Student Portal</Link>
        : <p className="text-slate-500">You do not have access to manage assignments.</p>}
    </div>
  );

  return (
    <div className="flex w-full flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold text-slate-800"><ClipboardList className="text-amber-500" /> Assignments Management</h1>
          <p className="mt-1 text-sm text-slate-500">Manage and track student assignments and submissions.</p>
        </div>
        <button className={`${primaryClass} flex items-center gap-2`} onClick={() => setDialog({ kind: 'create' })}><Plus size={16} /> Create Assignment</button>
      </header>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
        <label className="relative min-w-[15rem] flex-1">
          <Search className="absolute left-3 top-2.5 text-slate-400" size={16} />
          <input className={`${inputClass} pl-9`} placeholder="Search assignments by title or subject..." aria-label="Search assignments by title or subject"
            value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} />
        </label>
        {filters.map(filter => <button key={filter} aria-pressed={status === filter}
          className={clsx(buttonClass, status === filter && 'border-amber-200 bg-amber-50 text-amber-700')}
          onClick={() => { setStatus(filter); setPage(1); }}>{filter}</button>)}
        {courseId && <Link to="/academics/assignments" className="text-sm text-indigo-700 underline" onClick={() => setPage(1)}>Clear course filter</Link>}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                {columns.map(([key, label]) => <th key={key} scope="col" className="px-4 py-3"
                  aria-sort={sort?.key === key ? (sort.descending ? 'descending' : 'ascending') : 'none'}>
                  <button className={clsx('inline-flex items-center gap-1', sort?.key === key && 'text-amber-700')}
                    onClick={() => { setSort({ key, descending: sort?.key === key && !sort.descending }); setPage(1); }}>
                    {label}<ArrowUpDown size={12} />
                  </button>
                </th>)}
                <th scope="col" className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.slice(start, start + pageSize).map(row => {
                const { assignment, submissions } = row;
                const total = assignment.total_students || 0;
                const progress = total > 0 ? Math.min(100, submissions * 100 / total) : 0;
                return (
                  <tr key={assignment.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3"><div className="font-medium">{row.title}</div><div className="text-xs text-slate-500">{row.subject}</div></td>
                    <td className="px-4 py-3">{row.className}</td>
                    <td className="px-4 py-3">{row.dueDate}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <progress aria-label="Submission progress" value={progress} max={100} className="h-2 w-16 accent-amber-500" />
                        <span>{submissions}/{total}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3"><span className={clsx('rounded-full px-2 py-1 text-xs font-medium',
                      row.status === 'Active' ? 'bg-green-50 text-green-700' : row.status === 'Past Due' ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-700')}>{row.status}</span></td>
                    <td className="space-x-2 px-4 py-3 text-right">
                      <button className={buttonClass} onClick={() => setDialog({ kind: 'detail', assignment })}>Submissions</button>
                      <button className={`${buttonClass} text-amber-700`} onClick={() => setDialog({ kind: 'edit', assignment })}>Edit</button>
                      <button className={`${buttonClass} text-red-700`} onClick={() => setDialog({ kind: 'delete', assignment })}>Delete</button>
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && <tr><td colSpan={6} className="p-12 text-center text-slate-500">
                {assignments.isPending ? 'Loading assignments…' : assignments.isError
                  ? <div role="alert">{assignmentError(assignments.error, 'Could not load assignments.')} <button className={buttonClass} onClick={() => void assignments.refetch()}>Retry</button></div>
                  : <><p className="font-medium text-slate-700">No assignments found</p><p>Try adjusting your filters or create a new assignment.</p></>}
              </td></tr>}
            </tbody>
          </table>
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t bg-slate-50 px-4 py-3 text-sm text-slate-600">
          <span>Showing {rows.length ? start + 1 : 0} to {Math.min(start + pageSize, rows.length)} of {rows.length} results</span>
          <div className="flex flex-wrap gap-1">
            <button className={buttonClass} disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button>
            {Array.from({ length: totalPages }, (_, index) => index + 1).map(number => <button key={number}
              className={clsx(buttonClass, number === currentPage && 'border-amber-500 text-amber-700')}
              aria-current={number === currentPage ? 'page' : undefined} onClick={() => setPage(number)}>{number}</button>)}
            <button className={buttonClass} disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)}>Next</button>
          </div>
        </footer>
      </div>
      {dialog?.kind === 'create' && <AssignmentForm initialCourseId={courseId} onClose={close} />}
      {dialog?.kind === 'edit' && <AssignmentForm assignment={dialog.assignment} onClose={close} />}
      {dialog?.kind === 'delete' && <DeleteAssignment assignment={dialog.assignment} onClose={close} />}
      {dialog?.kind === 'detail' && <AssignmentDetails assignment={dialog.assignment} onClose={close} />}
    </div>
  );
};
