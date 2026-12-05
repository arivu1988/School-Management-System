import { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { NavLink } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  Filter,
  Inbox,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../../../../lib/axios';
import { extractErrorMessage } from '../../../../lib/toast';
import { useAuthStore } from '../../../auth/store';

const PAGE_SIZES = [10, 25, 50];
const STATUSES = ['SUCCESS', 'WARNING', 'FAILURE'];

type SortColumn = 'action' | 'entity_type' | 'created_at';
type Tone = 'emerald' | 'blue' | 'rose' | 'amber' | 'violet' | 'indigo' | 'teal' | 'slate';

interface AuditEvent {
  id: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  user_email: string | null;
  user_role: string | null;
  created_at: string | null;
  status: string | null;
  details: unknown;
  old_value: unknown;
  new_value: unknown;
  ip_address: string | null;
  user_agent: string | null;
}

interface AuditPage {
  data: AuditEvent[];
  pagination: { total: number; totalPages: number };
}

interface AuditSummary {
  total_events?: number | string;
  success_count?: number | string;
  warning_count?: number | string;
  failure_count?: number | string;
  create_count?: number | string;
  update_count?: number | string;
  delete_count?: number | string;
  status_change_count?: number | string;
}

interface AuditStats {
  summary: AuditSummary;
  byEntity: Array<{ entity_type: string | null; count: number | string }>;
}

const toneStyles: Record<Tone, string> = {
  emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  blue: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  rose: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  amber: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  violet: 'bg-violet-50 text-violet-700 ring-violet-600/20',
  indigo: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
  teal: 'bg-teal-50 text-teal-700 ring-teal-600/20',
  slate: 'bg-slate-100 text-slate-600 ring-slate-500/20',
};

const actionTones: Record<string, Tone> = {
  CREATE: 'emerald',
  UPDATE: 'blue',
  DELETE: 'rose',
  STATE_CHANGE: 'amber',
  STATUS_CHANGE: 'amber',
  SECURITY_EVENT: 'violet',
  BULK_IMPORT: 'violet',
  IMPORT: 'violet',
  ISSUE: 'indigo',
  REPRINT: 'indigo',
  VERSION_CREATE: 'indigo',
  PUBLISH: 'teal',
  ARCHIVE: 'slate',
  TRANSFER: 'blue',
};

const entityGradients = [
  'from-amber-400 to-orange-500',
  'from-sky-400 to-blue-500',
  'from-violet-400 to-purple-500',
  'from-emerald-400 to-teal-500',
  'from-rose-400 to-pink-500',
  'from-cyan-400 to-sky-500',
];

const statusStyles: Record<string, string> = {
  SUCCESS: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  WARNING: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  FAILURE: 'bg-rose-50 text-rose-700 ring-rose-600/20',
};

const statusDots: Record<string, string> = {
  SUCCESS: 'bg-emerald-500',
  WARNING: 'bg-amber-500',
  FAILURE: 'bg-rose-500',
};

const inputClass =
  'h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none transition focus:border-amber-400 focus:ring-2 focus:ring-amber-100';
const labelClass = 'mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-500';

function formatNumber(value: unknown) {
  return Number(value ?? 0).toLocaleString();
}

function formatDate(value: string | null) {
  if (!value) return '—';
  const time = Date.parse(value);
  return Number.isFinite(time)
    ? new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    : '—';
}

function relativeTime(value: string | null) {
  if (!value) return '';
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return '';
  const seconds = Math.round((time - Date.now()) / 1000);
  const absolute = Math.abs(seconds);
  const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  if (absolute < 60) return formatter.format(seconds, 'second');
  if (absolute < 3600) return formatter.format(Math.round(seconds / 60), 'minute');
  if (absolute < 86400) return formatter.format(Math.round(seconds / 3600), 'hour');
  if (absolute < 2592000) return formatter.format(Math.round(seconds / 86400), 'day');
  if (absolute < 31536000) return formatter.format(Math.round(seconds / 2592000), 'month');
  return formatter.format(Math.round(seconds / 31536000), 'year');
}

function entityInitials(value: string | null) {
  const text = value || 'System';
  const words = text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : text.slice(0, 2)).toUpperCase();
}

function entityGradient(value: string | null) {
  let hash = 0;
  for (const char of value || 'System') hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return entityGradients[Math.abs(hash) % entityGradients.length];
}

function detailsSummary(details: unknown) {
  if (!details || typeof details !== 'object') return '';
  const keys = Object.keys(details as Record<string, unknown>);
  if (!keys.length) return '';
  return keys.slice(0, 3).join(' · ') + (keys.length > 3 ? ` +${keys.length - 3}` : '');
}

function pageList(current: number, total: number) {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);
  const pages = [1, ...Array.from(
    { length: Math.max(0, Math.min(total - 1, current + 1) - Math.max(2, current - 1) + 1) },
    (_, index) => Math.max(2, current - 1) + index
  ), total];
  return [...new Set(pages)];
}

function toIsoStart(date: string) {
  return new Date(`${date}T00:00:00`).toISOString();
}

function toIsoEnd(date: string) {
  return new Date(`${date}T23:59:59.999`).toISOString();
}

function StatusPill({ status }: { status: string | null }) {
  const key = (status || '').toUpperCase();
  const style = statusStyles[key] || toneStyles.slate;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ring-1 ring-inset ${style}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${statusDots[key] || 'bg-slate-400'}`} />
      {status || 'Unknown'}
    </span>
  );
}

function DetailField({ label, value, mono, sub }: { label: string; value: string; mono?: boolean; sub?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{label}</dt>
      <dd className={`mt-0.5 break-words text-slate-700 ${mono ? 'font-mono text-xs' : 'text-sm'}`}>{value}</dd>
      {sub ? <p className="text-[11px] text-slate-400">{sub}</p> : null}
    </div>
  );
}

function JsonBlock({ title, value }: { title: string; value: unknown }) {
  if (value === null || value === undefined) return null;
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  if (!text || text === '{}' || text === '[]') return null;
  return (
    <section>
      <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{title}</h3>
      <pre className="max-h-56 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-700">
        {text}
      </pre>
    </section>
  );
}

export function AuditLog() {
  const session = useAuthStore(state => state.session);
  const scope = [session?.tenantId, session?.id ?? session?.userScd];

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [action, setAction] = useState('');
  const [status, setStatus] = useState('');
  const [entityType, setEntityType] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const [sort, setSort] = useState<SortColumn>('created_at');
  const [direction, setDirection] = useState<'asc' | 'desc'>('desc');
  const [selected, setSelected] = useState<AuditEvent | null>(null);
  const [copied, setCopied] = useState<'id' | 'json' | null>(null);

  const closeRef = useRef<HTMLButtonElement>(null);
  const copyTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  useEffect(() => {
    if (!selected) return;
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [selected]);

  const invalidRange = Boolean(dateFrom && dateTo && dateFrom > dateTo);

  const filters = useQuery({
    queryKey: ['audit-filters', ...scope],
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const { data } = await api.get('/audit/filters', { signal });
      if (!Array.isArray(data.data?.actions) || !Array.isArray(data.data?.entityTypes)) {
        throw new Error('Invalid audit filter options.');
      }
      return data.data as { actions: string[]; entityTypes: string[] };
    },
  });

  const stats = useQuery({
    queryKey: ['audit-stats', ...scope],
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      const { data } = await api.get('/audit/stats', { signal });
      if (!data.data?.summary) throw new Error('Invalid audit statistics.');
      return data.data as AuditStats;
    },
  });

  const logs = useQuery({
    queryKey: ['audit-log', ...scope, page, pageSize, search, action, status, entityType, dateFrom, dateTo, sort, direction],
    enabled: !invalidRange,
    gcTime: 0,
    staleTime: 0,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const { data } = await api.get<AuditPage>('/audit/logs', {
        signal,
        params: {
          page,
          limit: pageSize,
          search: search || undefined,
          action: action || undefined,
          status: status || undefined,
          entityType: entityType || undefined,
          startDate: dateFrom ? toIsoStart(dateFrom) : undefined,
          endDate: dateTo ? toIsoEnd(dateTo) : undefined,
          sort,
          direction,
        },
      });
      if (!Array.isArray(data.data) || !Number.isInteger(data.pagination?.totalPages)) {
        throw new Error('Invalid audit log response.');
      }
      return data;
    },
  });

  const totalPages = logs.data?.pagination.totalPages;
  useEffect(() => {
    if (totalPages !== undefined && page > Math.max(1, totalPages)) {
      setPage(Math.max(1, totalPages));
    }
  }, [page, totalPages]);

  const rows = logs.data?.data ?? [];
  const total = logs.data?.pagination.total ?? 0;
  const summary = stats.data?.summary;
  const hasFilters = Boolean(search || action || status || entityType || dateFrom || dateTo);
  const activeFilterCount =
    [action, status, entityType, dateFrom, dateTo].filter(Boolean).length + (search ? 1 : 0);
  const isRefreshing = logs.isFetching || stats.isFetching || filters.isFetching;

  const statCards = useMemo(
    () => [
      {
        label: 'Total events',
        value: summary ? formatNumber(summary.total_events) : '—',
        hint: summary ? `${formatNumber(summary.success_count)} successful` : 'All recorded activity',
        icon: Activity,
        tone: 'bg-slate-100 text-slate-600',
      },
      {
        label: 'Created',
        value: summary ? formatNumber(summary.create_count) : '—',
        hint: 'New records added',
        icon: Plus,
        tone: 'bg-emerald-50 text-emerald-600',
      },
      {
        label: 'Updated',
        value: summary ? formatNumber(summary.update_count) : '—',
        hint: 'Existing records edited',
        icon: Pencil,
        tone: 'bg-blue-50 text-blue-600',
      },
      {
        label: 'State changes',
        value: summary ? formatNumber(summary.status_change_count) : '—',
        hint: 'Status transitions',
        icon: RefreshCw,
        tone: 'bg-amber-50 text-amber-600',
      },
      {
        label: 'Deleted',
        value: summary ? formatNumber(summary.delete_count) : '—',
        hint: 'Records removed',
        icon: Trash2,
        tone: 'bg-rose-50 text-rose-600',
      },
    ],
    [summary]
  );

  function requestSort(column: SortColumn) {
    setDirection(column === sort && direction === 'asc' ? 'desc' : 'asc');
    setSort(column);
    setPage(1);
  }

  function clearFilters() {
    setSearchInput('');
    setSearch('');
    setAction('');
    setStatus('');
    setEntityType('');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  }

  function refresh() {
    logs.refetch();
    stats.refetch();
    filters.refetch();
  }

  async function copyText(text: string, kind: 'id' | 'json') {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(null), 1600);
    } catch {
      setCopied(null);
    }
  }

  const pages = pageList(page, Math.max(1, totalPages ?? 0));

  return (
    <div className="space-y-5 p-1 sm:p-2 text-slate-800">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm text-slate-500">
            <NavLink to="/admin/academic-years" className="transition-colors hover:text-amber-600">
              School Admin
            </NavLink>
            <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
            <span className="font-medium text-slate-700">Audit Log</span>
          </nav>
          <div className="mt-3 flex items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-amber-100 text-amber-600">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-xl font-semibold text-slate-900">Audit Log</h1>
              <p className="text-sm text-slate-500">Track every recorded change across your school.</p>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={isRefreshing}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-sm transition hover:border-amber-300 hover:text-amber-700 disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {stats.isPending ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="h-[104px] animate-pulse rounded-2xl border border-slate-200 bg-white" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {statCards.map(card => (
            <div key={card.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{card.label}</p>
                  <p className="mt-1.5 text-2xl font-semibold tabular-nums text-slate-900">{card.value}</p>
                </div>
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${card.tone}`}>
                  <card.icon className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-1 truncate text-xs text-slate-400">
                {stats.isError ? 'Statistics unavailable' : card.hint}
              </p>
            </div>
          ))}
        </div>
      )}

      <section aria-label="Audit filters" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <label htmlFor="audit-search" className={labelClass}>Search</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="audit-search"
                type="search"
                value={searchInput}
                onChange={event => setSearchInput(event.target.value)}
                placeholder="Search by user, action, entity or details…"
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/60 pl-9 pr-9 text-sm text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-amber-400 focus:bg-white focus:ring-2 focus:ring-amber-100 [&::-webkit-search-cancel-button]:hidden"
              />
              {searchInput ? (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          </div>
          <div className="w-40">
            <label htmlFor="audit-action" className={labelClass}>Action</label>
            <select id="audit-action" value={action} onChange={event => { setAction(event.target.value); setPage(1); }} className={inputClass}>
              <option value="">All actions</option>
              {filters.data?.actions.map(value => (
                <option key={value} value={value}>{value.replace(/_/g, ' ')}</option>
              ))}
            </select>
          </div>
          <div className="w-36">
            <label htmlFor="audit-status" className={labelClass}>Status</label>
            <select id="audit-status" value={status} onChange={event => { setStatus(event.target.value); setPage(1); }} className={inputClass}>
              <option value="">All statuses</option>
              {STATUSES.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>
          <div className="w-44">
            <label htmlFor="audit-entity" className={labelClass}>Module</label>
            <select id="audit-entity" value={entityType} onChange={event => { setEntityType(event.target.value); setPage(1); }} className={inputClass}>
              <option value="">All modules</option>
              {filters.data?.entityTypes.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div className="w-40">
            <label htmlFor="audit-from" className={labelClass}>From</label>
            <input id="audit-from" type="date" value={dateFrom} max={dateTo || undefined} onChange={event => { setDateFrom(event.target.value); setPage(1); }} className={inputClass} />
          </div>
          <div className="w-40">
            <label htmlFor="audit-to" className={labelClass}>To</label>
            <input id="audit-to" type="date" value={dateTo} min={dateFrom || undefined} onChange={event => { setDateTo(event.target.value); setPage(1); }} className={inputClass} />
          </div>
          <button
            type="button"
            onClick={clearFilters}
            disabled={!hasFilters}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-600 transition hover:border-slate-300 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Filter className="h-4 w-4" />
            Clear filters
            {activeFilterCount > 0 ? (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-amber-100 px-1 text-[11px] font-semibold text-amber-700">
                {activeFilterCount}
              </span>
            ) : null}
          </button>
          {filters.isError ? (
            <p className="text-xs text-amber-600">Some filter options could not load.</p>
          ) : null}
        </div>
      </section>

      {invalidRange ? (
        <div role="alert" className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">Check the date range</p>
            <p className="mt-0.5 text-amber-700">The start date must be on or before the end date.</p>
          </div>
        </div>
      ) : logs.isError ? (
        <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-10 text-center">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white text-rose-500 shadow-sm">
            <AlertCircle className="h-6 w-6" />
          </span>
          <div>
            <p className="font-semibold text-rose-800">Unable to load audit entries</p>
            <p className="mt-1 max-w-md text-sm text-rose-700">{extractErrorMessage(logs.error, 'Please try again.')}</p>
          </div>
          <button
            type="button"
            onClick={() => logs.refetch()}
            className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-medium text-rose-700 shadow-sm ring-1 ring-rose-200 transition hover:bg-rose-100"
          >
            <RefreshCw className="h-4 w-4" /> Try again
          </button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" aria-busy={logs.isFetching}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-amber-500" />
              <h2 className="text-sm font-semibold text-slate-800">Activity</h2>
              {!logs.isPending ? (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  {total.toLocaleString()} {total === 1 ? 'event' : 'events'}
                </span>
              ) : null}
              {logs.isFetching && !logs.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" /> : null}
            </div>
            {summary ? (
              <div className="hidden items-center gap-3 text-[11px] text-slate-500 sm:flex">
                <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />{formatNumber(summary.success_count)} success</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-amber-500" />{formatNumber(summary.warning_count)} warnings</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-rose-500" />{formatNumber(summary.failure_count)} failed</span>
              </div>
            ) : (
              <span className="hidden text-xs text-slate-400 sm:block">Click a row to inspect the event</span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left">
              <thead className="bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th scope="col" aria-sort={sort === 'action' ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'} className="px-4 py-3">
                    <button type="button" onClick={() => requestSort('action')} className="group inline-flex items-center gap-1.5 hover:text-slate-800">
                      Action
                      <ArrowUpDown className={`h-3.5 w-3.5 ${sort === 'action' ? 'text-amber-500' : 'text-slate-300 group-hover:text-slate-400'}`} />
                    </button>
                  </th>
                  <th scope="col" aria-sort={sort === 'entity_type' ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'} className="px-4 py-3">
                    <button type="button" onClick={() => requestSort('entity_type')} className="group inline-flex items-center gap-1.5 hover:text-slate-800">
                      Details
                      <ArrowUpDown className={`h-3.5 w-3.5 ${sort === 'entity_type' ? 'text-amber-500' : 'text-slate-300 group-hover:text-slate-400'}`} />
                    </button>
                  </th>
                  <th scope="col" className="hidden px-4 py-3 lg:table-cell">Actor</th>
                  <th scope="col" className="hidden px-4 py-3 sm:table-cell">Status</th>
                  <th scope="col" aria-sort={sort === 'created_at' ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'} className="px-4 py-3">
                    <button type="button" onClick={() => requestSort('created_at')} className="group inline-flex items-center gap-1.5 hover:text-slate-800">
                      Date
                      <ArrowUpDown className={`h-3.5 w-3.5 ${sort === 'created_at' ? 'text-amber-500' : 'text-slate-300 group-hover:text-slate-400'}`} />
                    </button>
                  </th>
                  <th scope="col" className="px-3 py-3"><span className="sr-only">View</span></th>
                </tr>
              </thead>
              <tbody>
                {logs.isPending
                  ? Array.from({ length: 6 }).map((_, index) => (
                      <tr key={index} className="border-t border-slate-100">
                        <td className="px-4 py-4"><div className="h-5 w-20 animate-pulse rounded bg-slate-100" /></td>
                        <td className="px-4 py-4"><div className="h-4 w-52 animate-pulse rounded bg-slate-100" /></td>
                        <td className="hidden px-4 py-4 lg:table-cell"><div className="h-4 w-32 animate-pulse rounded bg-slate-100" /></td>
                        <td className="hidden px-4 py-4 sm:table-cell"><div className="h-5 w-16 animate-pulse rounded bg-slate-100" /></td>
                        <td className="px-4 py-4"><div className="h-4 w-28 animate-pulse rounded bg-slate-100" /></td>
                        <td className="px-3 py-4" />
                      </tr>
                    ))
                  : rows.map(row => {
                      const actionKey = (row.action || '').toUpperCase();
                      const tone = toneStyles[actionTones[actionKey] || 'slate'];
                      const preview = detailsSummary(row.details);
                      return (
                        <tr
                          key={row.id}
                          onClick={() => setSelected(row)}
                          className="cursor-pointer border-t border-slate-100 transition-colors hover:bg-amber-50/40"
                        >
                          <td className="px-4 py-3">
                            <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ring-1 ring-inset ${tone}`}>
                              {row.action.replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-gradient-to-br ${entityGradient(row.entity_type)} text-[11px] font-bold text-white shadow-sm`}>
                                {entityInitials(row.entity_type)}
                              </span>
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium text-slate-800">{row.entity_type || 'System'}</p>
                                <p className="truncate font-mono text-[11px] text-slate-400" title={row.entity_id || undefined}>
                                  {row.entity_id || 'No entity ID'}
                                </p>
                                {preview ? <p className="truncate text-[11px] text-slate-400">{preview}</p> : null}
                              </div>
                            </div>
                          </td>
                          <td className="hidden px-4 py-3 lg:table-cell">
                            <p className="max-w-[190px] truncate text-sm text-slate-700" title={row.user_email || row.user_role || undefined}>
                              {row.user_email || row.user_role || 'System'}
                            </p>
                            {row.user_email && row.user_role ? (
                              <p className="max-w-[190px] truncate text-[11px] text-slate-400">{row.user_role}</p>
                            ) : null}
                          </td>
                          <td className="hidden px-4 py-3 sm:table-cell"><StatusPill status={row.status} /></td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <p className="text-sm text-slate-700">{formatDate(row.created_at)}</p>
                            <p className="text-[11px] text-slate-400">{relativeTime(row.created_at)}</p>
                          </td>
                          <td className="px-3 py-3 text-right">
                            <button
                              type="button"
                              onClick={event => { event.stopPropagation(); setSelected(row); }}
                              aria-label={`View details for ${row.action} on ${row.entity_type || 'system'}`}
                              className="rounded-lg p-2 text-slate-400 transition hover:bg-amber-50 hover:text-amber-600"
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                {!logs.isPending && rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-16 text-center">
                      <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-slate-100 text-slate-400">
                        <Inbox className="h-6 w-6" />
                      </span>
                      <p className="mt-3 text-sm font-semibold text-slate-700">
                        {hasFilters ? 'No events match these filters' : 'No audit activity yet'}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {hasFilters ? 'Try a different search or clear the filters.' : 'Recorded changes will appear here automatically.'}
                      </p>
                      {hasFilters ? (
                        <button
                          type="button"
                          onClick={clearFilters}
                          className="mt-4 inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-sm transition hover:border-amber-300 hover:text-amber-700"
                        >
                          <Filter className="h-4 w-4" /> Clear filters
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          {!logs.isPending && rows.length > 0 ? (
            <div className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-3 text-[13px] text-slate-500">
                <span>
                  Showing <span className="font-medium text-slate-700">{(page - 1) * pageSize + 1}</span>
                  {' '}to <span className="font-medium text-slate-700">{(page - 1) * pageSize + rows.length}</span>
                  {' '}of <span className="font-medium text-slate-700">{total.toLocaleString()}</span>
                </span>
                <label className="flex items-center gap-1.5">
                  <span className="sr-only">Rows per page</span>
                  <select
                    value={pageSize}
                    onChange={event => { setPageSize(Number(event.target.value)); setPage(1); }}
                    className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-600 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100"
                  >
                    {PAGE_SIZES.map(size => <option key={size} value={size}>{size} / page</option>)}
                  </select>
                </label>
              </div>
              {(totalPages ?? 0) > 1 ? (
                <nav aria-label="Audit log pages" className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPage(page - 1)}
                    disabled={page === 1}
                    aria-label="Previous page"
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-600 transition hover:border-amber-300 hover:text-amber-700 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" /><span className="hidden sm:inline">Previous</span>
                  </button>
                  {pages.map((value, index) => (
                    <span key={value} className="flex items-center">
                      {index > 0 && value > pages[index - 1] + 1 ? <span className="px-1 text-slate-400">…</span> : null}
                      <button
                        type="button"
                        onClick={() => setPage(value)}
                        aria-current={page === value ? 'page' : undefined}
                        className={`inline-flex h-9 min-w-9 items-center justify-center rounded-lg border px-2 text-sm font-medium transition ${
                          page === value
                            ? 'border-amber-400 bg-amber-50 text-amber-700'
                            : 'border-slate-200 bg-white text-slate-600 hover:border-amber-300 hover:text-amber-700'
                        }`}
                      >
                        {value}
                      </button>
                    </span>
                  ))}
                  <button
                    type="button"
                    onClick={() => setPage(page + 1)}
                    disabled={page === totalPages}
                    aria-label="Next page"
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-600 transition hover:border-amber-300 hover:text-amber-700 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <span className="hidden sm:inline">Next</span><ChevronRight className="h-4 w-4" />
                  </button>
                </nav>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      {selected ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 backdrop-blur-sm sm:items-center sm:p-6"
          onMouseDown={event => { if (event.target === event.currentTarget) setSelected(null); }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="audit-detail-title"
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-2xl"
          >
            <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-100 bg-white/95 px-5 py-4 backdrop-blur">
              <div className="flex min-w-0 items-center gap-3">
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br ${entityGradient(selected.entity_type)} text-xs font-bold text-white shadow-sm`}>
                  {entityInitials(selected.entity_type)}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 id="audit-detail-title" className="text-base font-semibold text-slate-900">
                      {selected.action.replace(/_/g, ' ')}
                    </h2>
                    <StatusPill status={selected.status} />
                  </div>
                  <p className="truncate text-xs text-slate-500">
                    {selected.entity_type || 'System'} · {selected.entity_id || 'No entity ID'}
                  </p>
                </div>
              </div>
              <button
                ref={closeRef}
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close details"
                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-5 px-5 py-5">
              <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
                <DetailField label="Event ID" value={selected.id} mono />
                <DetailField label="Timestamp" value={formatDate(selected.created_at)} sub={relativeTime(selected.created_at)} />
                <DetailField label="Actor" value={selected.user_email || selected.user_role || 'System'} />
                <DetailField label="Role" value={selected.user_role || '—'} />
                <DetailField label="Entity" value={selected.entity_type || 'System'} />
                <DetailField label="Entity ID" value={selected.entity_id || '—'} mono />
                <DetailField label="IP address" value={selected.ip_address || '—'} mono />
                <DetailField label="User agent" value={selected.user_agent || '—'} />
              </dl>
              <JsonBlock title="Event details" value={selected.details} />
              <JsonBlock title="Previous value" value={selected.old_value} />
              <JsonBlock title="New value" value={selected.new_value} />
              {!selected.details && !selected.old_value && !selected.new_value ? (
                <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
                  No additional payload was recorded for this event.
                </p>
              ) : null}
            </div>

            <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-slate-100 bg-slate-50/80 px-5 py-3 backdrop-blur">
              <button
                type="button"
                onClick={() => copyText(selected.id, 'id')}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:border-amber-300 hover:text-amber-700"
              >
                {copied === 'id' ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                {copied === 'id' ? 'Copied' : 'Copy event ID'}
              </button>
              <button
                type="button"
                onClick={() => copyText(JSON.stringify(selected, null, 2), 'json')}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-slate-800"
              >
                {copied === 'json' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied === 'json' ? 'Copied' : 'Copy JSON'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
