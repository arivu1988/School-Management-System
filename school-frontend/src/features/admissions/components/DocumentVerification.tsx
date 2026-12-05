import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { api } from '../../../lib/axios';
import { applicationUrl, documentKinds, downloadFile, errorMessage, getFile, useAdmissionsStore } from '../store';
import type { AdmissionDocument } from '../store';
import { buttonClass, Field, Input, inputClass, secondaryClass } from './ApplicationForm';

interface VerificationRow extends AdmissionDocument {
  application_number: string;
  first_name: string;
  last_name: string;
  applying_class_name: string | null;
  application_status: string;
}

export function DocumentPreview({ document, close }: { document: AdmissionDocument; close: () => void }) {
  const [file, setFile] = useState<{ url: string; type: string }>();
  const [error, setError] = useState('');
  const path = `${applicationUrl(document.application_id)}/documents/${document.id}`;
  useEffect(() => {
    let cancelled = false;
    let url = '';
    getFile(path).then(blob => {
      if (cancelled) return;
      url = URL.createObjectURL(blob);
      setFile({ url, type: blob.type });
    }).catch(reason => { if (!cancelled) setError(errorMessage(reason)); });
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [path]);
  return <div role="dialog" aria-modal="true" aria-label="Document preview" className="fixed inset-0 z-[60] grid place-items-center bg-slate-900/60 p-4" onClick={close}>
    <section className="w-full max-w-4xl space-y-3 rounded-xl bg-white p-4" onClick={event => event.stopPropagation()}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="break-all font-semibold">{document.file_name}</h3>
        <div className="flex gap-2">
          <button className={secondaryClass} onClick={() => downloadFile(path, document.file_name).catch(reason => toast.error(errorMessage(reason)))}>Download</button>
          <button className={secondaryClass} onClick={close}>Close</button>
        </div>
      </div>
      {error ? <p role="alert" className="text-red-700">{error}</p> : file ?
        file.type.startsWith('image/') ? <img className="mx-auto max-h-[70vh] max-w-full" src={file.url} alt={document.file_name} /> :
          <iframe className="h-[70vh] w-full" title={document.file_name} src={file.url} /> : <p>Loading document…</p>}
    </section>
  </div>;
}

export function DocumentVerification() {
  const [filter, setFilter] = useState('pending');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [rows, setRows] = useState<VerificationRow[]>([]);
  const [preview, setPreview] = useState<VerificationRow>();
  const [decision, setDecision] = useState<{ row: VerificationRow; status: 'verified' | 'rejected' }>();
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const timeout = window.setTimeout(() => {
      api.get<{ data: VerificationRow[]; pagination: { totalPages: number } }>('/admissions/documents', {
        params: { documentStatus: filter, search, page }, signal: controller.signal,
      }).then(({ data }) => {
        if (controller.signal.aborted) return;
        if (page > 1 && !data.data.length) { setPage(page - 1); return; }
        setRows(data.data);
        setPages(data.pagination.totalPages);
        setLoading(false);
      }).catch(reason => {
        if (!controller.signal.aborted) { setError(errorMessage(reason)); setLoading(false); }
      });
    }, 180);
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [filter, search, page, revision]);

  return <section className="space-y-4 rounded-xl border bg-white p-5">
    <h2 className="text-xl font-bold">Document Verification</h2>
    <div className="grid gap-3 sm:grid-cols-2">
      <Input label="Find an applicant" placeholder="Name or application reference" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} />
      <Field label="Document status"><select className={inputClass} value={filter} onChange={event => { setFilter(event.target.value); setPage(1); }}>
        <option value="">All documents</option><option value="pending">Pending</option><option value="verified">Verified</option><option value="rejected">Rejected</option>
      </select></Field>
    </div>
    {loading ? <p>Loading documents…</p> : error ? <div role="alert" className="text-red-700">{error}{' '}
      <button className={secondaryClass} onClick={() => setRevision(value => value + 1)}>Retry</button>
    </div> : !rows.length ? <p className="text-slate-500">No documents match your filters.</p> : rows.map(row => <article key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
      <div>
        <h3 className="font-semibold">{documentKinds[row.kind]} · {[row.first_name, row.last_name].filter(Boolean).join(' ')}</h3>
        <p className="text-sm text-slate-600">{row.application_number} · {row.applying_class_name || 'Unassigned'} · {row.status} · {row.created_at.slice(0, 10)}</p>
        {row.review_notes && <p className="text-sm text-slate-600">{row.review_notes}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button className={secondaryClass} onClick={() => setPreview(row)}>View document</button>
        {row.application_status !== 'enrolled' && <>
          <button className={secondaryClass} disabled={Boolean(decision) || row.status === 'verified'} onClick={() => setDecision({ row, status: 'verified' })}>Approve</button>
          <button className={secondaryClass} disabled={Boolean(decision) || row.status === 'rejected'} onClick={() => setDecision({ row, status: 'rejected' })}>Reject</button>
        </>}
      </div>
    </article>)}
    {pages > 1 && <div className="flex items-center gap-3">
      <button className={secondaryClass} disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>Previous</button>
      <span>Page {page} of {pages}</span>
      <button className={secondaryClass} disabled={page >= pages || loading} onClick={() => setPage(page + 1)}>Next</button>
    </div>}
    {preview && <DocumentPreview key={preview.id} document={preview} close={() => setPreview(undefined)} />}
    {decision && <div role="dialog" aria-modal="true" aria-label="Review document" className="fixed inset-0 z-[60] grid place-items-center bg-slate-900/60 p-4">
      <form className="w-full max-w-md space-y-3 rounded-xl bg-white p-5" onSubmit={async event => {
        event.preventDefault();
        if (busy) return;
        const reviewNotes = new FormData(event.currentTarget).get('reviewNotes');
        setBusy(true);
        try {
          await api.patch(`${applicationUrl(decision.row.application_id)}/documents/${decision.row.id}`, { status: decision.status, reviewNotes });
          toast.success(decision.status === 'verified' ? 'Document approved' : 'Document rejected');
          setDecision(undefined);
          setRevision(value => value + 1);
          void useAdmissionsStore.getState().refresh();
        } catch (reason) { toast.error(errorMessage(reason)); }
        finally { setBusy(false); }
      }}>
        <h3 className="font-semibold">{decision.status === 'verified' ? 'Approve' : 'Reject'} {documentKinds[decision.row.kind]}</h3>
        <Input name="reviewNotes" label="Review notes" maxLength={3000} />
        <div className="flex gap-2">
          <button className={buttonClass} disabled={busy}>Save decision</button>
          <button type="button" className={secondaryClass} disabled={busy} onClick={() => setDecision(undefined)}>Cancel</button>
        </div>
      </form>
    </div>}
  </section>;
}
