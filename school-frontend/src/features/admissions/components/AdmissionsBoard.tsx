import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Columns3, Download, List, Plus, UserCheck, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuthStore } from '../../auth/store';
import { api } from '../../../lib/axios';
import {
  applicantName, applicationUrl, documentKinds, downloadFile, errorMessage, phonePattern, statusLabels,
  useAdmissionsStore, validateFile,
} from '../store';
import type { AdmissionDocument, AdmissionsOptions, AdmissionStatus, Application, DocumentKind } from '../store';
import { AdmissionAssistant } from './AdmissionAssistant';
import { ApplicationForm, buttonClass, Choices, documentAccept, Field, Input, inputClass, secondaryClass, today } from './ApplicationForm';
import { DocumentPreview, DocumentVerification } from './DocumentVerification';
import { OfferLetterGenerator } from './OfferLetterGenerator';

const stages: AdmissionStatus[] = ['inquiry', 'submitted', 'under_review', 'interview_scheduled', 'approved', 'enrolled', 'rejected', 'waitlisted', 'withdrawn'];
const tabs = ['Pipeline', 'Application Form', 'Document Verification', 'Offer Generator'] as const;
const boardStage = (status: AdmissionStatus) => status === 'shortlisted' ? 'under_review' : status;
const panel = 'space-y-4 rounded-xl border border-slate-200 bg-white p-5';
const unique = (items: string[]) => [...new Set(items.filter(Boolean))];
const dateOnly = (value: string | null | undefined) => value?.slice(0, 10) || '';

function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  return <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4">
    <section className="max-h-[90dvh] w-full max-w-2xl overflow-auto rounded-2xl bg-white p-5 shadow-xl">
      <header className="mb-4 flex items-center justify-between gap-4">
        <h2 className="text-xl font-semibold">{title}</h2><button type="button" className={secondaryClass} onClick={close} aria-label="Close"><X size={16} /></button>
      </header>
      {children}
    </section>
  </div>;
}

function InquiryForm({ options, close }: { options: AdmissionsOptions; close: () => void }) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    const form = Object.fromEntries(new FormData(event.currentTarget));
    const [firstName, ...names] = String(form.name).trim().split(/\s+/);
    try {
      await api.post('/admissions/applications', { ...form, firstName, lastName: names.join(' '), status: 'inquiry' });
      toast.success('Inquiry created');
      close();
      void useAdmissionsStore.getState().refresh();
    } catch (reason) { toast.error(errorMessage(reason)); }
    finally { pending.current = false; setBusy(false); }
  }
  return <Dialog title="New Inquiry" close={() => { if (!pending.current) close(); }}>
    <form className="space-y-4" onSubmit={submit}>
      <fieldset className="grid gap-4 sm:grid-cols-2" disabled={busy}>
        <Input label="Applicant name *" name="name" maxLength={201} required autoFocus />
        <Choices label="Class of interest" name="className" values={options.classes.map(item => item.name)} />
        <Input label="Guardian name *" name="parentName" maxLength={200} required />
        <Input label="Guardian phone *" name="parentPhone" type="tel" pattern={phonePattern} required />
        <Input label="Guardian email" name="parentEmail" type="email" maxLength={200} />
        <Choices label="Source" name="source" values={options.sources || []} defaultValue="Website" />
      </fieldset>
      <div className="flex gap-2">
        <button className={buttonClass} disabled={busy}>{busy ? 'Saving…' : 'Add Lead'}</button>
        <button type="button" className={secondaryClass} disabled={busy} onClick={close}>Cancel</button>
      </div>
    </form>
  </Dialog>;
}

type DrawerAction = 'edit' | 'status' | 'interview' | 'enroll' | 'delete';

function ApplicantDrawer({ app, options, close, onUpdate, initialAction }: {
  app: Application; options: AdmissionsOptions; close: () => void; onUpdate: (app: Application) => void; initialAction?: DrawerAction;
}) {
  const [action, setAction] = useState<DrawerAction | undefined>(initialAction);
  const [status, setStatus] = useState<AdmissionStatus>(app.status);
  const [className, setClassName] = useState(app.applying_class_name || '');
  const [sectionName, setSectionName] = useState(app.applying_section_name || '');
  const [documents, setDocuments] = useState<AdmissionDocument[]>([]);
  const [preview, setPreview] = useState<AdmissionDocument>();
  const [docError, setDocError] = useState('');
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [docRevision, setDocRevision] = useState(0);
  const [accountEmail, setAccountEmail] = useState('');
  const [studentAccount, setStudentAccount] = useState<{ id: string; email: string }>();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const stageBusy = useAdmissionsStore(state => state.busy[app.id]);
  const url = applicationUrl(app.id);
  const readOnly = app.status === 'enrolled' || Boolean(app.admitted_student_id);
  const next = options.transitions?.[app.status] || [];
  const canInterview = next.includes('interview_scheduled') || app.status === 'interview_scheduled';
  const classId = options.classes.find(item => item.name === className)?.id;
  const sectionOptions = options.sections.filter(item => item.class_id === classId).map(item => item.name);
  const isBusy = busy || stageBusy;

  useEffect(() => {
    const controller = new AbortController();
    setLoadingDocs(true);
    setDocError('');
    api.get<{ data: AdmissionDocument[] }>(`${url}/documents`, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setDocuments(data.data); })
      .catch(reason => { if (!controller.signal.aborted) setDocError(errorMessage(reason)); })
      .finally(() => { if (!controller.signal.aborted) setLoadingDocs(false); });
    return () => controller.abort();
  }, [url, docRevision]);

  async function run(work: () => Promise<unknown>, message: string, refresh = true) {
    if (pending.current || stageBusy) return;
    pending.current = true;
    setBusy(true);
    try {
      await work();
      toast.success(message);
      if (refresh) await useAdmissionsStore.getState().refresh();
      return true;
    } catch (reason) {
      toast.error(errorMessage(reason));
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    if (action === 'status') {
      if (await run(() => useAdmissionsStore.getState().stage(app, status, {
        reviewNotes: String(data.reviewNotes || ''), decisionRemarks: String(data.decisionRemarks || ''),
      }), 'Application stage updated', false)) setAction(undefined);
      return;
    }
    const operations = {
      edit: () => api.put(url, data),
      interview: () => api.post(`${url}/interview`, data),
      enroll: () => api.post(`${url}/enroll`, { ...data, studentUserId: studentAccount?.id }),
      delete: () => api.delete(url),
    };
    if (!action) return;
    const messages = { edit: 'Application saved', interview: 'Interview scheduled', enroll: 'Student enrolled', delete: 'Application removed' };
    if (await run(async () => {
      const response = await operations[action]();
      if (action !== 'delete') onUpdate(action === 'enroll' ? response.data.data.application : response.data.data);
    }, messages[action])) {
      if (action === 'delete') close();
      else setAction(undefined);
    }
  }

  return <>
    <div className="fixed inset-0 z-40 bg-slate-900/35" onClick={() => { if (!isBusy) close(); }} />
    <aside role="dialog" aria-modal="true" aria-label="Applicant details" className="fixed inset-y-0 right-0 z-[45] w-full max-w-xl space-y-5 overflow-y-auto bg-white p-6 shadow-2xl">
      <header className="flex items-start justify-between">
        <div><h2 className="text-2xl font-bold">{applicantName(app)}</h2><p className="text-sm text-slate-600">{app.application_number} · {statusLabels[app.status]}</p></div>
        <button className={secondaryClass} onClick={close} disabled={isBusy} aria-label="Close"><X size={16} /></button>
      </header>
      <dl className="grid grid-cols-2 gap-4 rounded-xl bg-slate-50 p-4 text-sm">
        {Object.entries({
          Class: [app.applying_class_name, app.applying_section_name].filter(Boolean).join(' · '),
          'Academic year': app.academic_year, Guardian: app.parent_name, Phone: app.parent_phone, Email: app.parent_email,
          Source: app.source || 'Website', 'Date of birth': dateOnly(app.date_of_birth), Gender: app.gender,
          Interview: dateOnly(app.interview_date), 'Last updated': dateOnly(app.updated_at),
          Assignee: options.assignees?.find(user => user.id === app.assigned_to)?.name,
          'Review notes': app.review_notes, 'Decision remarks': app.decision_remarks, 'Interview notes': app.interview_notes,
        }).map(([key, value]) => <div key={key}><dt className="text-slate-500">{key}</dt><dd className="break-words font-medium">{value || '—'}</dd></div>)}
      </dl>
      {app.admitted_student_id && <a className="text-sm font-medium text-indigo-700 underline" href={`/students/${app.admitted_student_id}/edit`}>Open student record</a>}
      {!readOnly && <div className="flex flex-wrap gap-2">
        <button className={secondaryClass} disabled={isBusy} onClick={() => { setClassName(app.applying_class_name || ''); setSectionName(app.applying_section_name || ''); setAction('edit'); }}>Edit</button>
        <button className={secondaryClass} disabled={isBusy} onClick={() => { setStatus(app.status); setAction('status'); }}>Move to Stage</button>
        {canInterview && <button className={secondaryClass} disabled={isBusy} onClick={() => setAction('interview')}>{app.interview_date ? 'Reschedule interview' : 'Schedule interview'}</button>}
        {app.status === 'approved' && <button className={buttonClass} disabled={isBusy} onClick={() => setAction('enroll')}>Enroll Student</button>}
        <button className={`${secondaryClass} text-red-700`} disabled={isBusy} onClick={() => setAction('delete')}>Delete</button>
        {app.parent_email && app.status !== 'inquiry' && <button className={secondaryClass} disabled={isBusy} onClick={() =>
          void run(() => api.post(`${url}/confirmation`, {}), 'Confirmation sent', false)
        }>Send confirmation</button>}
      </div>}
      {action && !readOnly && <form className={panel} onSubmit={submit} key={action}>
        <h3 className="font-semibold">{{ edit: 'Edit applicant', status: 'Stage and review', interview: 'Schedule interview', enroll: 'Enroll student', delete: 'Delete application' }[action]}</h3>
        <fieldset disabled={isBusy} className="grid gap-3 sm:grid-cols-2">
          {action === 'edit' && <>
            <Input label="First name *" name="firstName" defaultValue={app.first_name} maxLength={100} required />
            <Input label="Last name" name="lastName" defaultValue={app.last_name} maxLength={100} />
            <Input label="Date of birth" name="dateOfBirth" type="date" min="1900-01-01" max={today()} defaultValue={dateOnly(app.date_of_birth)} required={app.status !== 'inquiry'} />
            <Choices label="Gender" name="gender" values={unique(['male', 'female', 'other', app.gender || ''])} defaultValue={app.gender || ''} required={app.status !== 'inquiry'} />
            <Choices label="Class" name="className" values={unique([...options.classes.map(item => item.name), app.applying_class_name || ''])} value={className}
              onChange={event => { setClassName(event.target.value); setSectionName(''); }} required={app.status !== 'inquiry'} />
            <Choices label="Section" name="sectionName" values={unique([...sectionOptions, sectionName])} value={sectionName} onChange={event => setSectionName(event.target.value)} />
            <Choices label="Academic year" name="academicYear" values={unique([...options.years.map(item => item.name), app.academic_year || ''])} defaultValue={app.academic_year || ''} />
            <Choices label="Source" name="source" values={options.sources || []} defaultValue={app.source || 'Website'} />
            <Input label="Guardian name *" name="parentName" defaultValue={app.parent_name || ''} maxLength={200} required />
            <Choices label="Relationship" name="parentRelationship" values={unique(['Parent', 'Father', 'Mother', 'Guardian', 'Other', app.parent_relationship || ''])}
              defaultValue={app.parent_relationship || 'Parent'} />
            <Input label="Guardian phone *" name="parentPhone" type="tel" pattern={phonePattern} defaultValue={app.parent_phone || ''} required />
            <Input label="Guardian email" name="parentEmail" type="email" defaultValue={app.parent_email || ''} maxLength={200} />
            <Input label="Applicant phone" name="phone" type="tel" pattern={phonePattern} defaultValue={app.phone || ''} />
            <Input label="Applicant email" name="email" type="email" defaultValue={app.email || ''} maxLength={200} />
            <Input label="Previous school" name="previousSchool" defaultValue={app.previous_school || ''} maxLength={300} />
            <Input label="Previous grade" name="previousGrade" defaultValue={app.previous_grade || ''} maxLength={100} />
            <Field label="Assignee"><select className={inputClass} name="assignedTo" defaultValue={app.assigned_to || ''}>
              <option value="">Unassigned</option>{options.assignees?.map(user => <option key={user.id} value={user.id}>{user.name}</option>)}
            </select></Field>
            <Field label="Address"><textarea className={inputClass} name="address" defaultValue={app.address || ''} maxLength={3000} /></Field>
            <Field label="Application notes"><textarea className={inputClass} name="notes" defaultValue={app.notes || ''} maxLength={3000} /></Field>
          </>}
          {action === 'status' && <>
            <Field label="Stage"><select className={inputClass} value={status} onChange={event => setStatus(event.target.value as AdmissionStatus)}>
              {[app.status, ...next.filter(item => item !== 'interview_scheduled' || app.interview_date)].map(item => <option key={item} value={item}>{statusLabels[item]}</option>)}
            </select></Field>
            <Field label="Review notes"><textarea name="reviewNotes" className={inputClass} maxLength={3000} defaultValue={app.review_notes || ''} /></Field>
            <Field label="Decision remarks"><textarea name="decisionRemarks" className={inputClass} maxLength={3000} defaultValue={app.decision_remarks || ''} /></Field>
          </>}
          {action === 'interview' && <>
            <Input label="Interview date *" name="interviewDate" type="date" min={today()} defaultValue={dateOnly(app.interview_date)} required />
            <Field label="Interview notes"><textarea name="interviewNotes" className={inputClass} maxLength={3000} defaultValue={app.interview_notes || ''} /></Field>
          </>}
          {action === 'enroll' && <>
            <Input label="Admission number (optional)" name="customAdmissionNumber" maxLength={50} />
            <Choices label="Section" name="section" empty="Use preferred or available section" values={unique([
              ...options.sections.filter(section => section.class_id === options.classes.find(item => item.name === app.applying_class_name)?.id).map(item => item.name),
              app.applying_section_name || '',
            ])} defaultValue={app.applying_section_name || ''} />
            <Input label="Roll number (optional)" name="rollNumber" maxLength={20} />
            <Input label="Existing student account email (optional)" type="email" value={accountEmail} maxLength={200}
              onChange={event => { setAccountEmail(event.target.value); setStudentAccount(undefined); }} />
            <div className="self-end">
              <button type="button" className={secondaryClass} disabled={isBusy || !accountEmail.trim()} onClick={() => void run(async () => {
                const { data } = await api.get<{ data: { id: string; email: string } | null }>('/admissions/student-accounts', { params: { email: accountEmail.trim() } });
                if (!data.data) throw new Error('No unlinked student account found for that email.');
                setStudentAccount(data.data);
              }, 'Student account selected', false)}>Find account</button>
              {studentAccount && <p className="mt-1 break-all text-xs text-emerald-700">Selected: {studentAccount.email}</p>}
            </div>
          </>}
          {action === 'delete' && <p className="sm:col-span-2">Delete {app.application_number} and its uploaded admission documents? This cannot be undone.</p>}
        </fieldset>
        <div className="flex gap-2">
          <button className={buttonClass} disabled={isBusy || (action === 'enroll' && Boolean(accountEmail.trim()) && !studentAccount)}>
            {action === 'delete' ? 'Delete permanently' : action === 'enroll' ? 'Confirm enrollment' : 'Save'}
          </button>
          <button type="button" className={secondaryClass} disabled={isBusy} onClick={() => setAction(undefined)}>Cancel</button>
        </div>
      </form>}
      <section className={panel}>
        <h3 className="font-semibold">Documents</h3>
        {loadingDocs ? <p>Loading documents…</p> : docError ? <p role="alert" className="text-red-700">{docError}{' '}
          <button className={secondaryClass} onClick={() => setDocRevision(value => value + 1)}>Retry</button>
        </p> : !documents.length ? <p className="text-sm text-slate-600">No documents uploaded yet.</p> : documents.map(doc => <div key={doc.id} className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm">{documentKinds[doc.kind]} · {doc.status}</span>
          <div className="flex gap-2">
            <button className={secondaryClass} onClick={() => setPreview(doc)}>View</button>
            <button className={secondaryClass} onClick={() => downloadFile(`${url}/documents/${doc.id}`, doc.file_name).catch(reason => toast.error(errorMessage(reason)))}>Download</button>
          </div>
        </div>)}
        {!readOnly && <form className="space-y-2 border-t pt-3" onSubmit={async event => {
          event.preventDefault();
          const form = event.currentTarget;
          const data = new FormData(form);
          const kind = data.get('kind') as DocumentKind;
          const file = data.get('file');
          try {
            if (!(file instanceof File)) throw new Error('Select a document to upload.');
            validateFile(kind, file);
            if (await run(() => api.post(`${url}/documents`, data, { headers: { 'Content-Type': 'multipart/form-data' } }), 'Document uploaded')) {
              form.reset();
              setDocRevision(value => value + 1);
            }
          } catch (reason) { toast.error(errorMessage(reason)); }
        }}>
          <fieldset disabled={isBusy} className="space-y-2">
            <Field label="Upload or replace document"><select className={inputClass} name="kind">
              {Object.entries(documentKinds).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
            </select></Field>
            <Input label="File" name="file" type="file" accept={documentAccept('birthCert')} required />
            <button className={secondaryClass}>Upload</button>
          </fieldset>
        </form>}
      </section>
    </aside>
    {preview && <DocumentPreview key={preview.id} document={preview} close={() => setPreview(undefined)} />}
  </>;
}

export function AdmissionsBoard() {
  const tenant = useAuthStore(state => state.user?.tenantId) || '';
  const store = useAdmissionsStore();
  const { options, applications, loading, summary, query, error, totalPages } = store;
  const [tab, setTab] = useState<(typeof tabs)[number]>('Pipeline');
  const [view, setView] = useState<'board' | 'list'>('board');
  const [inquiry, setInquiry] = useState(false);
  const [selection, setSelection] = useState<{ app: Application; action?: DrawerAction }>();
  const [search, setSearch] = useState(query.search);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    setSelection(undefined);
    setSearch('');
    void useAdmissionsStore.getState().initialize(tenant);
  }, [tenant]);
  useEffect(() => {
    if (search === query.search) return;
    const timer = window.setTimeout(() => useAdmissionsStore.getState().changeQuery({ search }), 250);
    return () => clearTimeout(timer);
  }, [search, query.search]);

  const selected = selection && (applications.find(app => app.id === selection.app.id) || selection.app);
  const total = Number(summary?.total_applications || 0);
  const enrolled = Number(summary?.enrolled_count || 0);
  const nextActions: Partial<Record<AdmissionStatus, AdmissionStatus>> = {
    inquiry: 'submitted', submitted: 'under_review', under_review: 'interview_scheduled', shortlisted: 'interview_scheduled',
    interview_scheduled: 'approved', approved: 'enrolled',
  };
  function moveNext(app: Application) {
    const next = nextActions[app.status];
    if (!next) return;
    if (next === 'enrolled' || next === 'interview_scheduled') {
      setSelection({ app, action: next === 'enrolled' ? 'enroll' : 'interview' });
    } else {
      void store.stage(app, next).then(() => toast.success('Application stage updated')).catch(reason => toast.error(errorMessage(reason)));
    }
  }

  return <main className="space-y-5 p-4 sm:p-6">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div><h1 className="flex items-center gap-2 text-2xl font-bold"><UserCheck size={24} />Admissions Management</h1>
        <p className="text-sm text-slate-600">{options?.years.find(year => year.is_current)?.name || 'Manage inquiries, applications, and enrollment'}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {options?.schoolCode && <a href={`/apply/${encodeURIComponent(options.schoolCode)}`} target="_blank" rel="noreferrer" className={secondaryClass}>Public application form</a>}
        <button className={buttonClass} disabled={!options} onClick={() => setInquiry(true)}><Plus size={15} className="mr-1 inline" />New Inquiry</button>
      </div>
    </header>
    <nav className="flex flex-wrap gap-2 border-b pb-3" aria-label="Admissions sections">
      {tabs.map(item => <button key={item} className={tab === item ? buttonClass : secondaryClass} aria-pressed={tab === item} onClick={() => setTab(item)}>{item}</button>)}
    </nav>
    {!options && (error ? <p role="alert" className="text-red-700">{error}{' '}<button className={secondaryClass} onClick={() => void store.initialize(tenant)}>Retry</button></p> : <p>Loading admissions…</p>)}
    {options && tab === 'Pipeline' && <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ['Total Applicants', total, `${summary?.this_week || 0} in the last 7 days`],
          ['Offers Extended', Number(summary?.offers_count || 0), 'Approved applications or saved offers'],
          ['Enrolled', enrolled, 'Student records created'],
          ['Conversion Rate', `${total ? Math.round(enrolled * 100 / total) : 0}%`, 'Enrolled / total applicants'],
        ].map(([label, value, description]) => <section key={label} className={panel}><h2 className="text-sm font-medium text-slate-600">{label}</h2>
          <p className="text-2xl font-bold">{summary ? value : '—'}</p><p className="text-xs text-slate-500">{description}</p>
        </section>)}
      </div>
      <section className={panel}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Input label="Search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Applicant, guardian, or reference" />
          <Choices label="Source" empty="All sources" value={query.source} values={options.sources || []} onChange={event => store.changeQuery({ source: event.target.value })} />
          <Choices label="Class" empty="All classes" value={query.className} values={options.classes.map(item => item.name)} onChange={event => store.changeQuery({ className: event.target.value })} />
          <Choices label="Academic year" empty="All years" value={query.academicYear} values={options.years.map(item => item.name)} onChange={event => store.changeQuery({ academicYear: event.target.value })} />
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={secondaryClass} aria-pressed={view === 'board'} onClick={() => setView('board')}><Columns3 className="mr-1 inline" size={16} />Kanban</button>
          <button className={secondaryClass} aria-pressed={view === 'list'} onClick={() => setView('list')}><List className="mr-1 inline" size={16} />List</button>
          <button className={secondaryClass} disabled={exporting} onClick={async () => {
            setExporting(true);
            const filters = new URLSearchParams({ source: query.source, search, className: query.className, academicYear: query.academicYear });
            try { await downloadFile(`/admissions/export?${filters}`, 'admissions.csv'); }
            catch (reason) { toast.error(errorMessage(reason)); }
            finally { setExporting(false); }
          }}><Download className="mr-1 inline" size={16} />Export</button>
          {loading && <span role="status" className="self-center text-sm text-slate-500">Loading applications…</span>}
        </div>
        {error && <p role="alert" className="text-red-700">{error}{' '}<button className={secondaryClass} onClick={() => void store.refresh()}>Retry</button></p>}
        {!loading && !error && !applications.length && <p className="text-sm text-slate-500">No applicants match your filters.</p>}
        {view === 'board' ? <div className="flex gap-3 overflow-x-auto pb-4">
          {stages.map(stage => {
            const rows = applications.filter(app => boardStage(app.status) === stage);
            return <section key={stage} className="w-56 shrink-0 space-y-2 rounded-lg bg-slate-100 p-3">
              <h3 className="font-semibold">{statusLabels[stage]} <span className="text-sm font-normal text-slate-600">{rows.length}</span></h3>
              {!rows.length && <p className="text-xs text-slate-500">No applicants</p>}
              {rows.map(app => <article key={app.id} className="space-y-2 rounded-lg border bg-white p-3">
                <button className="block text-left font-semibold text-indigo-800" onClick={() => setSelection({ app })}>{applicantName(app)}</button>
                <p className="text-xs text-slate-500">{app.application_number}</p>
                <p className="text-sm">{app.applying_class_name || 'Unassigned'} · {app.parent_name || '—'}</p>
                <p className="text-xs text-slate-600">{app.source || 'Website'} · {app.document_count || 0} docs</p>
                {nextActions[app.status] && <button className={secondaryClass} disabled={store.busy[app.id]} onClick={() => moveNext(app)}>
                  {app.status === 'approved' ? 'Enroll student' : ['under_review', 'shortlisted'].includes(app.status) ? 'Schedule interview' :
                    `Move to ${statusLabels[nextActions[app.status]!]}`}
                </button>}
              </article>)}
            </section>;
          })}
        </div> : <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="bg-slate-50"><tr>{['Reference', 'Applicant', 'Class', 'Guardian', 'Source', 'Stage', 'Actions'].map(label => <th key={label} className="p-2">{label}</th>)}</tr></thead>
            <tbody className="divide-y">{applications.map(app => <tr key={app.id} className="hover:bg-slate-50">
              <td className="p-2">{app.application_number}</td><td className="p-2"><button className="font-medium text-indigo-800 underline" onClick={() => setSelection({ app })}>{applicantName(app)}</button></td>
              <td className="p-2">{app.applying_class_name || '—'}</td><td className="p-2">{app.parent_name || '—'}</td><td className="p-2">{app.source || 'Website'}</td>
              <td className="p-2">{statusLabels[app.status]}</td><td className="space-x-2 p-2">
                <button className={secondaryClass} onClick={() => setSelection({ app })}>View</button>
                {app.status !== 'enrolled' && !app.admitted_student_id && <button className={secondaryClass} onClick={() => setSelection({ app, action: 'edit' })}>Edit</button>}
              </td>
            </tr>)}</tbody>
          </table>
        </div>}
        {totalPages > 1 && <div className="flex items-center gap-3 text-sm">
          <button className={secondaryClass} disabled={query.page <= 1 || loading} onClick={() => store.changeQuery({ page: query.page - 1 })}>Previous</button>
          <span>Page {query.page} of {totalPages}</span>
          <button className={secondaryClass} disabled={query.page >= totalPages || loading} onClick={() => store.changeQuery({ page: query.page + 1 })}>Next</button>
        </div>}
      </section>
    </>}
    {options && tab === 'Application Form' && <ApplicationForm options={options} />}
    {options && tab === 'Document Verification' && <DocumentVerification />}
    {options && tab === 'Offer Generator' && <OfferLetterGenerator />}
    {options && inquiry && <InquiryForm options={options} close={() => setInquiry(false)} />}
    {options && selected && <ApplicantDrawer key={`${selected.id}:${selection?.action || ''}`} app={selected} options={options}
      initialAction={selection?.action} close={() => setSelection(undefined)}
      onUpdate={app => setSelection(previous => previous?.app.id === app.id ? { ...previous, app } : previous)} />}
    {options && <AdmissionAssistant key={tenant} />}
  </main>;
}
