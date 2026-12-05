import { useEffect, useRef, useState } from 'react';
import type { FormEvent, InputHTMLAttributes, ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { api } from '../../../lib/axios';
import {
  documentKinds, errorMessage, phonePattern, publicAdmissionsApi, useAdmissionsStore, validateFile,
} from '../store';
import type { AdmissionsOptions, DocumentKind } from '../store';

export const inputClass = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900';
export const buttonClass = 'rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50';
export const secondaryClass = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50';
export const today = () => new Date().toISOString().slice(0, 10);

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block min-w-0 space-y-1 text-sm font-medium text-slate-700"><span className="block">{label}</span>{children}</label>;
}

export function Input({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return <Field label={label}><input className={inputClass} {...props} /></Field>;
}

export function Choices({ label, values, empty = 'Select…', ...props }: {
  label: string; values: readonly string[]; empty?: string;
} & React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <Field label={label}><select className={inputClass} {...props}>
    <option value="">{empty}</option>
    {values.map(value => <option key={value}>{value}</option>)}
  </select></Field>;
}

export const documentAccept = (kind: DocumentKind) => kind === 'reportCard' ? 'application/pdf' : 'application/pdf,image/jpeg,image/png';

interface Receipt {
  data: { application_number: string };
  confirmation: 'sent' | 'not_requested' | 'not_configured' | 'failed';
}

export function ApplicationForm({ options, schoolCode }: { options: AdmissionsOptions; schoolCode?: string }) {
  const [step, setStep] = useState(1);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Partial<Record<DocumentKind, File>>>({});
  const [receipt, setReceipt] = useState<Receipt>();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const submissionKey = useRef(crypto.randomUUID());
  const defaultYear = options.years.find(year => year.is_current)?.name || options.years[0]?.name || '';

  function change(event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) {
    const { name, value } = event.currentTarget;
    setFields(previous => ({ ...previous, [name]: value, ...(name === 'className' ? { sectionName: '' } : {}) }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === 1 && !fields.firstName?.trim()) return toast.error('Enter the applicant’s first name.');
    if (step === 2 && !fields.parentName?.trim()) return toast.error('Enter the guardian’s name.');
    if (step < 3) {
      setStep(step + 1);
      return;
    }
    if (!files.birthCert || !files.idProof) return toast.error('Birth certificate and identity proof are required.');
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const payload = new FormData();
      Object.entries({ academicYear: defaultYear, ...fields }).forEach(([key, value]) => payload.append(key, value.trim()));
      Object.entries(files).forEach(([key, file]) => { if (file) payload.append(key, file); });
      const endpoint = schoolCode ? `/admissions/public/${encodeURIComponent(schoolCode)}/applications` : '/admissions/applications';
      const { data } = await (schoolCode ? publicAdmissionsApi : api).post<Receipt>(endpoint, payload, {
        headers: { 'Content-Type': 'multipart/form-data', 'Idempotency-Key': submissionKey.current },
      });
      setReceipt(data);
      toast.success('Application submitted');
      if (!schoolCode) void useAdmissionsStore.getState().refresh();
    } catch (error) {
      toast.error(errorMessage(error, 'Unable to submit the application.'));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  if (receipt) return <section className="space-y-4 rounded-xl border bg-white p-6">
    <h2 className="text-xl font-bold">Application Submitted!</h2>
    <p>Reference: <strong>{receipt.data.application_number}</strong></p>
    {receipt.confirmation === 'sent' && <p>A confirmation email was sent to {fields.parentEmail}.</p>}
    {['failed', 'not_configured'].includes(receipt.confirmation) && <p>Your application was saved. A confirmation email could not be sent.</p>}
    <p>The admissions team will review the application and documents.</p>
    <button className={secondaryClass} onClick={() => {
      submissionKey.current = crypto.randomUUID();
      setReceipt(undefined); setFields({}); setFiles({}); setStep(1);
    }}>Start another application</button>
  </section>;

  const classId = options.classes.find(item => item.name === fields.className)?.id;
  const sections = options.sections.filter(item => item.class_id === classId).map(item => item.name);
  return <section className="mx-auto max-w-3xl rounded-xl border bg-white p-6">
    <h2 className="text-xl font-bold">Application Form</h2>
    <p className="mb-5 mt-2 text-sm text-slate-600">Step {step} of 3 · {['Student details', 'Guardian details', 'Documents'][step - 1]}</p>
    <form onSubmit={submit} className="space-y-5">
      <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
        {step === 1 && <>
          <Input label="First name *" name="firstName" value={fields.firstName || ''} onChange={change} maxLength={100} required />
          <Input label="Last name" name="lastName" value={fields.lastName || ''} onChange={change} maxLength={100} />
          <Input label="Date of birth *" name="dateOfBirth" type="date" min="1900-01-01" max={today()} value={fields.dateOfBirth || ''} onChange={change} required />
          <Choices label="Gender *" name="gender" values={['Male', 'Female', 'Other']} value={fields.gender || ''} onChange={change} required />
          <Choices label="Class *" name="className" values={options.classes.map(item => item.name)} value={fields.className || ''} onChange={change} required />
          <Choices label="Academic year *" name="academicYear" values={options.years.map(item => item.name)} value={fields.academicYear ?? defaultYear} onChange={change} required />
          {sections.length > 0 && <Choices label="Preferred section" name="sectionName" values={sections} value={fields.sectionName || ''} onChange={change} />}
          <Input label="Previous school" name="previousSchool" value={fields.previousSchool || ''} onChange={change} maxLength={300} />
          <Input label="Previous grade" name="previousGrade" value={fields.previousGrade || ''} onChange={change} maxLength={100} />
          {(!options.classes.length || !options.years.length) && <p className="text-sm text-amber-800">No classes or academic years are available. Contact the school to apply.</p>}
        </>}
        {step === 2 && <>
          <Input label="Guardian name *" name="parentName" value={fields.parentName || ''} onChange={change} maxLength={200} required />
          <Choices label="Relationship" name="parentRelationship" values={['Parent', 'Father', 'Mother', 'Guardian', 'Other']} value={fields.parentRelationship ?? 'Parent'} onChange={change} />
          <Input label="Guardian phone *" name="parentPhone" type="tel" pattern={phonePattern} value={fields.parentPhone || ''} onChange={change} required />
          <Input label="Guardian email" name="parentEmail" type="email" value={fields.parentEmail || ''} onChange={change} maxLength={200} />
          <Field label="Address"><textarea className={inputClass} name="address" value={fields.address || ''} onChange={change} maxLength={3000} /></Field>
        </>}
        {step === 3 && (Object.entries(documentKinds) as [DocumentKind, string][]).map(([kind, label]) => <Field
          key={kind} label={`${label}${kind === 'reportCard' ? ' · PDF up to 10 MB' : ' * · PDF, JPEG or PNG up to 5 MB'}`}>
          <input className={inputClass} type="file" accept={documentAccept(kind)} required={kind !== 'reportCard' && !files[kind]} onChange={event => {
            const file = event.currentTarget.files?.[0];
            try {
              if (file) validateFile(kind, file);
              setFiles(previous => ({ ...previous, [kind]: file }));
            } catch (error) {
              event.currentTarget.value = '';
              setFiles(previous => ({ ...previous, [kind]: undefined }));
              toast.error(errorMessage(error));
            }
          }} />
          {files[kind] && <span className="block break-all text-xs text-slate-500">{files[kind]?.name}{' '}
            <button type="button" className="text-indigo-700 underline" onClick={event => {
              const input = event.currentTarget.closest('label')?.querySelector('input');
              if (input) input.value = '';
              setFiles(previous => ({ ...previous, [kind]: undefined }));
            }}>Remove</button>
          </span>}
        </Field>)}
      </fieldset>
      <div className="flex gap-3">
        {step > 1 && <button type="button" className={secondaryClass} disabled={busy} onClick={() => setStep(step - 1)}>Back</button>}
        <button className={buttonClass} disabled={busy}>{step < 3 ? 'Continue' : busy ? 'Submitting…' : 'Submit Application'}</button>
      </div>
    </form>
  </section>;
}

export function PublicApplicationForm() {
  const { schoolCode = '' } = useParams();
  const [options, setOptions] = useState<AdmissionsOptions>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setOptions(undefined);
    setError('');
    publicAdmissionsApi.get<{ data: AdmissionsOptions }>(`/admissions/public/${encodeURIComponent(schoolCode)}/options`, { signal: controller.signal })
      .then(response => setOptions(response.data.data))
      .catch(reason => { if (!controller.signal.aborted) setError(errorMessage(reason)); });
    return () => controller.abort();
  }, [schoolCode]);
  return <main className="min-h-screen bg-slate-50 p-6">
    <h1 className="mb-6 text-center text-2xl font-bold">{options?.school || 'School admissions'}</h1>
    {error ? <p role="alert" className="text-center text-red-700">{error}</p> :
      options ? <ApplicationForm key={schoolCode} options={options} schoolCode={schoolCode} /> : <p className="text-center">Loading application form…</p>}
  </main>;
}
