import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { portalAPI } from '../../services/api';

// What a customer or vendor sees after signing in: their own documents, as the
// server lists them for the contact the login is linked to.
const errMsg = (e) => e.response?.data?.message || 'Something went wrong. Try again.';
const day = (v) => String(v || '').slice(0, 10);
const money = (v, c) => `${Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c || ''}`.trim();

const Section = ({ title, empty, head, rows }) => (
  <section className="mb-8">
    <h2 className="text-[16px] font-semibold text-slate-900 mb-2">{title}</h2>
    {!rows.length ? <p className="text-[14px] text-slate-500">{empty}</p> : (
      <div className="overflow-x-auto bg-white border border-slate-200 rounded-xl">
        <table className="w-full text-[14px]">
          <thead><tr className="border-b border-slate-200 text-left text-[13px] text-slate-600">{head.map((h) => <th key={h} className="px-4 py-2 font-semibold">{h}</th>)}</tr></thead>
          <tbody>{rows}</tbody>
        </table>
      </div>
    )}
  </section>
);
const Row = ({ cells }) => <tr className="border-b border-slate-100 last:border-0 align-top">{cells.map((c, i) => <td key={i} className="px-4 py-2.5">{c}</td>)}</tr>;
const Open = ({ to, children }) => <Link to={to} className="text-primary-700 font-semibold hover:underline">{children}</Link>;

const Quote = ({ q, onDone }) => {
  const [open, setOpen] = useState(q.state === 'sent');
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const answer = async (decision) => {
    setBusy(true);
    try {
      await portalAPI.answerQuote(q.id, { decision, reason });
      toast.success(decision === 'accept' ? 'Quote accepted.' : 'Quote rejected.');
      await onDone();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <article className="bg-white border border-slate-200 rounded-xl p-4 mb-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold text-slate-900">{q.number}</h3>
        <span className="text-[13px] text-slate-600">{q.status} · {day(q.date)}</span>
      </div>
      <p className="text-[14px] text-slate-600">{[q.from, q.to].filter(Boolean).join(' to ')}</p>
      <p className="text-[18px] font-bold tabular-nums mt-1">{Object.entries(q.totals).map(([c, t]) => money(t, c)).join(' + ') || '-'}</p>
      <button type="button" aria-expanded={open} className="text-[13px] text-primary-700 mt-1" onClick={() => setOpen(!open)}>{open ? 'Hide charges' : 'Show charges'}</button>
      {open && <ul className="mt-2 text-[14px] divide-y divide-slate-100">{q.lines.map((l, i) => <li key={i} className="flex justify-between gap-4 py-1.5"><span>{l.description}{l.quantity !== 1 ? ` × ${l.quantity}` : ''}</span><span className="tabular-nums">{money(l.quantity * l.rate, l.currency)}</span></li>)}</ul>}
      {q.state === 'sent' && !rejecting && (
        <div className="flex gap-3 mt-4">
          <button type="button" disabled={busy} className="px-4 py-2 rounded-lg bg-primary-600 text-white text-[14px] font-semibold disabled:opacity-50" onClick={() => answer('accept')}>Accept quote</button>
          <button type="button" disabled={busy} className="px-4 py-2 rounded-lg border border-slate-300 text-[14px] font-semibold" onClick={() => setRejecting(true)}>Reject</button>
        </div>
      )}
      {rejecting && (
        <div className="mt-4">
          <label className="block text-[13px] font-semibold text-slate-700">Why do you reject this quote?
            <textarea rows={2} maxLength={500} className="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2 font-normal" value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="flex gap-3 mt-2">
            <button type="button" disabled={busy || !reason.trim()} className="px-4 py-2 rounded-lg bg-red-600 text-white text-[14px] font-semibold disabled:opacity-50" onClick={() => answer('reject')}>Reject quote</button>
            <button type="button" className="px-4 py-2 text-[14px]" onClick={() => setRejecting(false)}>Cancel</button>
          </div>
        </div>
      )}
    </article>
  );
};

const invoiceRows = (list) => list.map((x) => <Row key={x.id} cells={[`${x.number}${x.credit ? ' (credit)' : ''}`, x.reference, day(x.date), day(x.due), money(x.total, x.currency), money(x.open, x.currency)]} />);

const PortalDocuments = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setData((await portalAPI.get()).data.data); } catch (e) { setError(errMsg(e)); }
  }, []);
  useEffect(() => { load(); }, [load]);
  if (error) return <p role="alert" className="p-4 rounded-lg bg-amber-50 text-amber-900 text-[14px]">{error}</p>;
  if (!data) return <p className="text-[14px] text-slate-500">Loading…</p>;
  const forms = (data.onboarding || []).filter((f) => f.link);
  return (
    <div className="max-w-5xl">
      <h1 className="text-[24px] font-bold tracking-tight text-slate-900 mb-6">{data.partner}</h1>
      {forms.map((f) => <p key={f.id} className="mb-6 p-4 rounded-xl bg-primary-50 text-[14px]">Your onboarding form is waiting. <Open to={f.link}>Fill in the form</Open></p>)}
      {data.quotes && (
        <section className="mb-8">
          <h2 className="text-[16px] font-semibold text-slate-900 mb-2">Quotes</h2>
          {data.quotes.length ? data.quotes.map((q) => <Quote key={`${q.id}${q.state}`} q={q} onDone={load} />) : <p className="text-[14px] text-slate-500">No quote was sent to you yet.</p>}
        </section>
      )}
      {data.shipments && <Section title="Shipments" empty="No shipment yet." head={['Job', 'Bill of lading', 'Mode', 'From', 'To', 'Departure', 'Arrival', 'Status']}
        rows={data.shipments.map((s) => <Row key={s.id} cells={[s.number, s.bl, s.mode, s.from, s.to, day(s.atd) || day(s.etd), day(s.ata) || day(s.eta), s.status]} />)} />}
      {data.invoices && <Section title="Invoices" empty="No invoice yet." head={['Invoice', 'Reference', 'Date', 'Due', 'Total', 'Open']} rows={invoiceRows(data.invoices)} />}
      {data.rateRequests && <Section title="Rate requests" empty="No rate request yet." head={['Request', 'Date', 'Status', '']}
        rows={data.rateRequests.map((r) => <Row key={r.id} cells={[r.number, day(r.date), r.status, r.open ? <Open to={r.link}>Enter rates</Open> : '']} />)} />}
      {data.billRequests && <Section title="Invoices to submit" empty="Nothing to submit." head={['Request', 'Shipment', 'Status', '']}
        rows={data.billRequests.map((r) => <Row key={r.id} cells={[r.number, r.shipment, r.status, r.open ? <Open to={r.link}>Submit invoice</Open> : '']} />)} />}
      {data.bills && <Section title="Your invoices with us" empty="No invoice booked yet." head={['Our number', 'Your number', 'Date', 'Due', 'Total', 'Open']} rows={invoiceRows(data.bills)} />}
    </div>
  );
};

export default PortalDocuments;
