import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ChevronRight, ChevronDown, Download } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../../services/api';
import { apiBase, saveDownload, fmtNumber } from './runtime';

// Accounting report and dashboard screens of the clone's client-action menus
// (General Ledger, Trial Balance, P&L, ...), computed by the backend
// (/report/:kind). Rows fold like Odoo's account reports; a journal item row
// opens its entry.

const errMsg = (e) => e.response?.data?.message || e.message || 'Something went wrong';
const show = (col, v) => {
  if (v === '' || v === null || v === undefined) return '';
  if (col.type === 'money') return fmtNumber(v, 2);
  return String(v);
};
const numeric = (col) => col.type === 'money' || col.type === 'int';

const Row = ({ row, columns, depth, onOpenMove }) => {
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
      </tr>
      {open && kids.map((c, i) => <Row key={i} row={c} columns={columns} depth={depth + 1} onOpenMove={onOpenMove} />)}
    </>
  );
};

const Table = ({ columns, rows, onOpenMove }) => (
  <table className="w-full text-[13px] bg-white">
    <thead>
      <tr className="border-b-2 border-slate-300">
        {columns.map((c, i) => <th key={i} className={`py-1.5 px-2 font-semibold whitespace-nowrap ${numeric(c) ? 'text-right' : 'text-left'}`}>{c.label}</th>)}
      </tr>
    </thead>
    <tbody>{rows.map((r, i) => <Row key={i} row={r} columns={columns} depth={0} onOpenMove={onOpenMove} />)}</tbody>
  </table>
);

const ReportView = ({ base }) => {
  const { kind } = useParams();
  const navigate = useNavigate();
  const [opts, setOpts] = useState({ date_from: '', date_to: '', posted: '1' });
  const [rep, setRep] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setRep(null);
    setOpts({ date_from: '', date_to: '', posted: '1' });
  }, [kind]);
  useEffect(() => {
    setBusy(true);
    const params = Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== ''));
    api.get(`${apiBase()}/report/${kind}`, { params })
      .then((r) => setRep(r.data.result))
      .catch((e) => toast.error(errMsg(e)))
      .finally(() => setBusy(false));
  }, [kind, opts]);

  const exportXlsx = async () => {
    try {
      const params = Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== ''));
      const r = await api.get(`${apiBase()}/report/${kind}`, { params: { ...params, format: 'xlsx' } });
      saveDownload(r.data.result);
    } catch (e) { toast.error(errMsg(e)); }
  };
  const openMove = (id) => navigate(`${base}/action/m:account.move/${id}`);
  const set = (k) => (e) => setOpts((o) => ({ ...o, [k]: e.target.type === 'checkbox' ? (e.target.checked ? '1' : '0') : e.target.value }));

  if (!rep) return <div className="p-6 text-[13px] text-slate-400">Loading…</div>;
  return (
    <div className="p-4">
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <h2 className="text-[18px] text-slate-700 mr-4">{rep.title}</h2>
        {!rep.dashboard && (
          <>
            <label className="text-[13px] text-slate-600 inline-flex items-center gap-1">From
              <input type="date" className="border border-slate-300 rounded px-1 py-0.5" value={opts.date_from || rep.options.date_from || ''} onChange={set('date_from')} />
            </label>
            <label className="text-[13px] text-slate-600 inline-flex items-center gap-1">To
              <input type="date" className="border border-slate-300 rounded px-1 py-0.5" value={opts.date_to || rep.options.date_to || ''} onChange={set('date_to')} />
            </label>
            <label className="text-[13px] text-slate-600 inline-flex items-center gap-1">
              <input type="checkbox" checked={opts.posted !== '0'} onChange={set('posted')} /> Posted entries only
            </label>
          </>
        )}
        <button type="button" onClick={exportXlsx} className="ml-auto inline-flex items-center gap-1 px-3 py-1 rounded border border-slate-300 bg-white text-[13px] hover:bg-slate-50">
          <Download size={13} /> XLSX
        </button>
        {busy && <span className="text-[12px] text-slate-400">Updating…</span>}
      </div>
      {rep.dashboard ? (
        <>
          {rep.kpis.length > 0 && (
            <div className="flex gap-3 mb-4">
              {rep.kpis.map((k) => (
                <div key={k.label} className="bg-white border border-slate-200 rounded px-4 py-2">
                  <div className="text-[12px] text-slate-500">{k.label}</div>
                  <div className="text-[22px] font-semibold text-primary-600">{k.value}</div>
                </div>
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {rep.tables.map((t) => (
              <div key={t.title} className="bg-white border border-slate-200 rounded">
                <div className="px-3 py-2 border-b text-[14px] font-semibold text-slate-700">{t.title}</div>
                {t.rows.length ? <Table columns={t.columns} rows={t.rows} onOpenMove={openMove} /> : <div className="p-3 text-[13px] text-slate-400">No data</div>}
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="border border-slate-200 rounded overflow-x-auto">
          {rep.rows.length > 1 || rep.rows.some((r) => !r.total)
            ? <Table columns={rep.columns} rows={rep.rows} onOpenMove={openMove} />
            : <div className="p-6 bg-white text-[13px] text-slate-400">No journal items for these options.</div>}
        </div>
      )}
    </div>
  );
};

export default ReportView;
