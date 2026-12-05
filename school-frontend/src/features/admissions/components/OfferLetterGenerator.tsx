import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { api } from '../../../lib/axios';
import { applicantName, applicationUrl, downloadFile, errorMessage, statusLabels, useAdmissionsStore } from '../store';
import type { Application } from '../store';
import { buttonClass, Field, inputClass, secondaryClass } from './ApplicationForm';

interface Fee { id: string; name: string; amount_paise: string; due_date: string | null }
interface Offer {
  reference: string;
  sent_at: string | null;
  snapshot: { school: string; student: string; parent: string; className: string; year: string; email: string | null; fees: Fee[]; totalPaise: number };
}
const money = (paise: number) => (paise / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });
const eligible = ['submitted', 'under_review', 'shortlisted', 'interview_scheduled', 'waitlisted', 'approved'];

export function OfferLetterGenerator() {
  const [search, setSearch] = useState('');
  const [apps, setApps] = useState<Application[]>([]);
  const [app, setApp] = useState<Application>();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [fees, setFees] = useState<Fee[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searchError, setSearchError] = useState('');
  const [revision, setRevision] = useState(0);
  const id = app?.id;
  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      api.get<{ data: Application[] }>('/admissions/applications', { params: { search, limit: 100 }, signal: controller.signal })
        .then(({ data }) => { if (!controller.signal.aborted) { setApps(data.data); setSearchError(''); } })
        .catch(reason => { if (!controller.signal.aborted) setSearchError(errorMessage(reason)); });
    }, 200);
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [search, revision]);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setOffer(null);
    setFees([]);
    api.get<{ data: { offer: Offer | null; fees: Fee[] } }>(`${applicationUrl(id)}/offer`, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) { setOffer(data.data.offer); setFees(data.data.fees); } })
      .catch(reason => { if (!controller.signal.aborted) setError(errorMessage(reason)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, revision]);

  async function generate() {
    if (!id || busy) return;
    setBusy(true);
    try {
      const { data } = await api.post<{ data: { offer: Offer; application: Application } }>(`${applicationUrl(id)}/offer`, {});
      setApp(data.data.application);
      setOffer(data.data.offer);
      setFees(data.data.offer.snapshot.fees);
      toast.success('Offer saved');
      void useAdmissionsStore.getState().refresh();
    } catch (reason) { toast.error(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  async function send() {
    if (!id || busy) return;
    setBusy(true);
    try {
      const { data } = await api.post<{ data: Offer }>(`${applicationUrl(id)}/offer/send`, {});
      setOffer(data.data);
      toast.success('Offer emailed');
    } catch (reason) { toast.error(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  return <section className="mx-auto max-w-3xl space-y-4 rounded-xl border bg-white p-6">
    <h2 className="text-xl font-bold">Offer Generator</h2>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Find an applicant"><input className={inputClass} value={search} onChange={event => setSearch(event.target.value)} placeholder="Name or reference" /></Field>
      <Field label="Applicant"><select className={inputClass} value={id || ''} disabled={busy} onChange={event => {
        const next = apps.find(row => row.id === event.target.value);
        setLoading(Boolean(next));
        setApp(next);
      }}>
        <option value="">Choose an applicant</option>
        {app && !apps.some(row => row.id === app.id) && <option value={app.id}>{applicantName(app)}</option>}
        {apps.filter(row => eligible.includes(row.status) || row.offer_reference || row.id === id)
          .map(row => <option key={row.id} value={row.id}>{applicantName(row)} · {row.application_number}</option>)}
      </select></Field>
    </div>
    {searchError && <p role="alert" className="text-red-700">{searchError} <button className={secondaryClass} onClick={() => setRevision(value => value + 1)}>Retry</button></p>}
    {app && (loading ? <p>Loading offer…</p> : error ? <p role="alert" className="text-red-700">{error} <button className={secondaryClass} onClick={() => setRevision(value => value + 1)}>Retry</button></p> : <>
      <div className="space-y-3 rounded-xl border bg-slate-50 p-5">
        <h3 className="text-lg font-semibold">Admission Offer</h3>
        <p>{offer?.snapshot.student || applicantName(app)} · {offer?.snapshot.className || app.applying_class_name || 'Unassigned'}</p>
        <p>Academic year: {offer?.snapshot.year || app.academic_year || 'Unassigned'} · {statusLabels[app.status]}</p>
        {offer && <p>Reference: {offer.reference}</p>}
        {fees.length ? <>
          <ul className="divide-y">{fees.map(fee => <li key={fee.id} className="flex justify-between gap-3 py-2">
            <span>{fee.name}{fee.due_date && <small className="block">Due {fee.due_date}</small>}</span><span>{money(Number(fee.amount_paise))}</span>
          </li>)}</ul>
          <p className="text-right font-semibold">Total: {money(fees.reduce((sum, fee) => sum + Number(fee.amount_paise), 0))}</p>
        </> : <p className="text-sm text-slate-600">No active fees are configured for this class and academic year.</p>}
        {offer?.sent_at && <p className="text-emerald-700">Sent to {offer.snapshot.email} on {offer.sent_at.slice(0, 10)}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {eligible.includes(app.status) && !offer?.sent_at && <button className={buttonClass} disabled={busy} onClick={generate}>{offer ? 'Update offer' : 'Generate offer'}</button>}
        {offer && <button className={secondaryClass} disabled={busy} onClick={() =>
          downloadFile(`${applicationUrl(app.id)}/offer/pdf`, `${offer.reference}.pdf`).catch(reason => toast.error(errorMessage(reason)))
        }>Download PDF</button>}
        {offer && !offer.sent_at && app.status === 'approved' && <button className={secondaryClass} disabled={busy || !offer.snapshot.email} onClick={send}>Email offer</button>}
      </div>
      {offer && !offer.snapshot.email && <p className="text-sm text-slate-600">Add a guardian email in the pipeline, then update the offer to send it.</p>}
    </>)}
  </section>;
}
