import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { ChevronRight, ChevronDown, Download } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../../services/api';
import { apiBase, saveDownload, fmtNumber, readBranch } from './runtime';

// Accounting report and dashboard screens of the clone's client-action menus
// (General Ledger, Trial Balance, P&L, ...), computed by the backend
// (/report/:kind). Rows fold like Odoo's account reports; a journal item row
// opens its entry.

const errMsg = (e) => e.response?.data?.message || e.message || 'Something went wrong';
const show = (col, v) => {
  if (v === '' || v === null || v === undefined) return '';
  if (col.type === 'money') return fmtNumber(v, 2);
  if (col.type === 'percent') return `${fmtNumber(v, 2)} %`;
  return String(v);
};
const numeric = (col) => ['money', 'int', 'percent'].includes(col.type);
const PAGE = 10;
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const PERIODS = [
  ['All time', () => ['', '']],
  ['This month', () => { const d = new Date(); return [iso(new Date(d.getFullYear(), d.getMonth(), 1)), iso(new Date(d.getFullYear(), d.getMonth() + 1, 0))]; }],
  ['Last month', () => { const d = new Date(); return [iso(new Date(d.getFullYear(), d.getMonth() - 1, 1)), iso(new Date(d.getFullYear(), d.getMonth(), 0))]; }],
  ['This year', () => { const y = new Date().getFullYear(); return [`${y}-01-01`, `${y}-12-31`]; }],
];

const Row = ({ row, columns, depth, onOpenMove, onView }) => {
  const kids = row.children || [];
  const [open, setOpen] = useState(depth === 0 && kids.length > 0 && kids.length <= 25);
  return (
    <>
      <tr
        className={`border-b border-slate-100 ${row.bold ? 'font-semibold' : ''} ${row.total ? 'bg-slate-50 border-t border-slate-300' : ''} ${row.move_id || kids.length ? 'cursor-pointer hover:bg-slate-50' : ''}`}
        onClick={() => { if (kids.length) setOpen(!open); else if (row.move_id) onOpenMove(row.move_id); }}
      >
        {row.cells.map((v, i) => (
          <td key={i} className={`py-1 px-2 whitespace-nowrap ${numeric(columns[i] || {}) ? 'text-right' : ''} ${row.italic ? 'italic text-slate-500' : ''}`} style={i === 0 ? { paddingLeft: 8 + depth * 18 } : undefined}>
            {i === 0 && kids.length > 0 && (open ? <ChevronDown size={12} className="inline mr-1" /> : <ChevronRight size={12} className="inline mr-1" />)}
            {show(columns[i] || {}, v)}
          </td>
        ))}
        {onView && <td className="py-1 px-2 text-right">{row.open && <button type="button" className="text-primary-600 hover:underline" onClick={(e) => { e.stopPropagation(); onView(row.open); }}>View</button>}</td>}
      </tr>
      {open && kids.map((c, i) => <Row key={i} row={c} columns={columns} depth={depth + 1} onOpenMove={onOpenMove} onView={onView} />)}
    </>
  );
};

/** A dashboard table, ten rows a page. */
const Paged = ({ table, onOpenMove, onView }) => {
  const [page, setPage] = useState(0);
  const last = Math.max(0, Math.ceil(table.rows.length / PAGE) - 1);
  const at = Math.min(page, last);
  if (!table.rows.length) return <div className="p-3 text-[13px] text-slate-400">{table.empty || 'No data'}</div>;
  return (
    <div className="overflow-x-auto">
      <Table columns={table.columns} rows={table.rows.slice(at * PAGE, (at + 1) * PAGE)} onOpenMove={onOpenMove} onView={table.rows.some((r) => r.open) ? onView : null} />
      {last > 0 && (
        <div className="flex items-center justify-end gap-2 px-2 py-1 text-[12px] text-slate-500">
          {at * PAGE + 1}-{Math.min((at + 1) * PAGE, table.rows.length)} / {table.rows.length}
          <button type="button" aria-label="Previous page" disabled={!at} className="px-1 disabled:opacity-30" onClick={() => setPage(at - 1)}>‹</button>
          <button type="button" aria-label="Next page" disabled={at === last} className="px-1 disabled:opacity-30" onClick={() => setPage(at + 1)}>›</button>
        </div>
      )}
    </div>
  );
};

/** Tables that share a tab strip (Target vs Actual, one per parameter). */
const Tabbed = ({ title, tables, ...on }) => {
  const [tab, setTab] = useState(0);
  return (
    <div className="bg-white border border-slate-200 rounded lg:col-span-2">
      <div className="px-3 py-2 border-b text-[14px] font-semibold text-slate-700">{title}</div>
      <div className="flex flex-wrap border-b border-slate-200 px-2" role="tablist">
        {tables.map((t, i) => <button key={t.title} type="button" role="tab" aria-selected={i === tab} className={`px-3 py-1.5 text-[13px] -mb-px border-b-2 ${i === tab ? 'border-primary-600 text-primary-700 font-semibold' : 'border-transparent text-slate-600'}`} onClick={() => setTab(i)}>{t.title}</button>)}
      </div>
      <Paged key={tab} table={tables[tab]} {...on} />
    </div>
  );
};

const Table = ({ columns, rows, onOpenMove, onView }) => (
  <table className="w-full text-[13px] bg-white">
    <thead>
      <tr className="border-b-2 border-slate-300">
        {columns.map((c, i) => <th key={i} className={`py-1.5 px-2 font-semibold whitespace-nowrap ${numeric(c) ? 'text-right' : 'text-left'}`}>{c.label}</th>)}
        {onView && <th className="py-1.5 px-2 text-right font-semibold">Action</th>}
      </tr>
    </thead>
    <tbody>{rows.map((r, i) => <Row key={i} row={r} columns={columns} depth={0} onOpenMove={onOpenMove} onView={onView} />)}</tbody>
  </table>
);

const ReportView = ({ base }) => {
  const { kind } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  // The branch and financial year of the app bar are where a report starts.
  const start = () => { const b = apiBase() === '/odoo-dpw' ? readBranch() : {}; const [a, z] = (b.year || '_').split('_'); return { date_from: a, date_to: z, posted: '1', company_id: b.company || '' }; };
  const [opts, setOpts] = useState(start);
  const [rep, setRep] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setRep(null);
    setOpts(start());
  }, [kind]);
  // Options that came with the link (the master shipment of a profitability view).
  const paramsOf = (o) => ({ ...Object.fromEntries(new URLSearchParams(location.search)), ...Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '')) });
  useEffect(() => {
    setBusy(true);
    const params = paramsOf(opts);
    api.get(`${apiBase()}/report/${kind}`, { params })
      .then((r) => setRep(r.data.result))
      .catch((e) => toast.error(errMsg(e)))
      .finally(() => setBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, opts, location.search]);

  const exportXlsx = async () => {
    try {
      const params = paramsOf(opts);
      const r = await api.get(`${apiBase()}/report/${kind}`, { params: { ...params, format: 'xlsx' } });
      saveDownload(r.data.result);
    } catch (e) { toast.error(errMsg(e)); }
  };
  const openMove = (id) => navigate(`${base}/action/m:account.move/${id}`);
  // A row's View button: the records it counts, or the one record it shows.
  const view = (o) => navigate(o.res_id ? `${base}/action/m:${o.model}/${o.res_id}` : `${base}/action/m:${o.model}?ctx=${encodeURIComponent(JSON.stringify({ domain: o.domain, name: o.name }))}`, { state: { crumbs: [{ label: rep.title, to: `${location.pathname}${location.search}` }] } });
  const set = (k) => (e) => setOpts((o) => ({ ...o, [k]: e.target.type === 'checkbox' ? (e.target.checked ? '1' : '0') : e.target.value }));

  if (!rep) return <div className="p-6 text-[13px] text-slate-400">Loading…</div>;
  return (
    <div className="p-4">
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <h2 className="text-[18px] text-slate-700 mr-4">{rep.title}</h2>
        {rep.dashboard && rep.period && PERIODS.map(([label, range]) => {
          const [a, b] = range();
          const on = opts.date_from === a && opts.date_to === b;
          return <button key={label} type="button" aria-pressed={on} className={`px-3 py-1 rounded border text-[13px] ${on ? 'bg-primary-600 border-primary-600 text-white' : 'border-slate-300 bg-white hover:bg-slate-50'}`} onClick={() => setOpts((o) => ({ ...o, date_from: a, date_to: b }))}>{label}</button>;
        })}
        {!rep.noPeriod && (!rep.dashboard || rep.period) && (
          <>
            <label className="text-[13px] text-slate-600 inline-flex items-center gap-1">From
              <input type="date" className="border border-slate-300 rounded px-1 py-0.5" value={opts.date_from || rep.options.date_from || ''} onChange={set('date_from')} />
            </label>
            <label className="text-[13px] text-slate-600 inline-flex items-center gap-1">To
              <input type="date" className="border border-slate-300 rounded px-1 py-0.5" value={opts.date_to || rep.options.date_to || ''} onChange={set('date_to')} />
            </label>
            {!rep.dashboard && !rep.noPosted && (
              <label className="text-[13px] text-slate-600 inline-flex items-center gap-1">
                <input type="checkbox" checked={opts.posted !== '0'} onChange={set('posted')} /> Posted entries only
              </label>
            )}
          </>
        )}
        {Object.entries(rep.filters || {}).map(([k, [label, options]]) => (
          <label key={k} className="text-[13px] text-slate-600 inline-flex items-center gap-1">{label}
            <select className="border border-slate-300 rounded px-1 py-0.5 max-w-[180px]" value={opts[k] || ''} onChange={set(k)}>
              <option value="">{k === 'currency_id' ? 'Company currency' : 'All'}</option>
              {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        ))}
        {rep.mine && (
          <label className="text-[13px] text-slate-600 inline-flex items-center gap-1">
            <input type="checkbox" checked={opts.mine === '1'} onChange={(e) => setOpts((o) => ({ ...o, mine: e.target.checked ? '1' : '' }))} /> Only mine
          </label>
        )}
        <button type="button" onClick={exportXlsx} className="ml-auto inline-flex items-center gap-1 px-3 py-1 rounded border border-slate-300 bg-white text-[13px] hover:bg-slate-50">
          <Download size={13} /> XLSX
        </button>
        {busy && <span className="text-[12px] text-slate-400">Updating…</span>}
      </div>
      {rep.dashboard ? (
        <>
          {rep.kpis.length > 0 && (
            <div className="flex flex-wrap gap-3 mb-4">
              {rep.kpis.map((k) => (
                <div key={k.label} className="bg-white border border-slate-200 rounded px-4 py-2">
                  <div className="text-[12px] text-slate-500">{k.label}</div>
                  <div className="text-[22px] font-semibold text-primary-600">{typeof k.value === 'number' ? (k.type ? show(k, k.value) : k.value.toLocaleString('en-US')) : k.value}</div>
                </div>
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {rep.tables.some((t) => t.tab) && <Tabbed key={kind} title={rep.tables.find((t) => t.tab).tab} tables={rep.tables.filter((t) => t.tab)} onOpenMove={openMove} onView={view} />}
            {rep.tables.filter((t) => !t.tab).map((t) => (
              <div key={t.title} className="bg-white border border-slate-200 rounded">
                <div className="px-3 py-2 border-b text-[14px] font-semibold text-slate-700">{t.title}</div>
                <Paged table={t} onOpenMove={openMove} onView={view} />
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="border border-slate-200 rounded overflow-x-auto">
          {rep.rows.length > 1 || rep.rows.some((r) => !r.total)
            ? <Table columns={rep.columns} rows={rep.rows} onOpenMove={openMove} onView={rep.rows.some((r) => r.open) ? view : null} />
            : <div className="p-6 bg-white text-[13px] text-slate-400">{rep.empty || 'No journal items for these options.'}</div>}
        </div>
      )}
    </div>
  );
};

export default ReportView;
