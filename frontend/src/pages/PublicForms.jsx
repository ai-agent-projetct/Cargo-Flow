import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { publicPageAPI } from '../services/api';

// Pages opened from an e-mailed link, with no sign-in: a customer's or
// vendor's onboarding form, and a vendor's bill upload. The token in the URL
// is the credential and opens one record; the server sends only what is shown.

const errMsg = (e) => e.response?.data?.message || 'Something went wrong. Try again.';
const input = 'w-full border border-slate-300 rounded-lg px-3 py-2 text-[14px] bg-white focus:border-primary-600 focus:ring-1 focus:ring-primary-600 outline-none';
const button = 'px-5 py-2.5 rounded-lg bg-primary-600 text-white text-[14px] font-semibold disabled:opacity-50';

const usePage = (page) => {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => { publicPageAPI.get(page, token).then((r) => setData(r.data.data)).catch((e) => setError(errMsg(e))); }, [page, token]);
  const submit = async (body) => {
    setBusy(true); setProblem('');
    try { await publicPageAPI.submit(page, token, body); if (body.save) setSaved(true); else { setDone(true); window.scrollTo(0, 0); } } catch (e) { setProblem(errMsg(e)); } finally { setBusy(false); }
  };
  return { data, error, busy, done, saved, problem, setProblem, submit };
};
const Shell = ({ company, title, children }) => (
  <div className="min-h-screen bg-slate-50 py-8 px-4 text-slate-800">
    <main className="max-w-3xl mx-auto bg-white border border-slate-200 rounded-xl shadow-sm p-6 sm:p-8">
      {company && <div className="text-[14px] font-semibold text-primary-700">{company}</div>}
      <h1 className="text-[24px] font-bold tracking-tight text-slate-900 mb-5">{title}</h1>
      {children}
    </main>
  </div>
);
const Field = ({ label, required, children }) => <label className="block text-[13px] font-semibold text-slate-700">{label}{required && <span className="text-red-600"> *</span>}<span className="block mt-1 font-normal">{children}</span></label>;
const Problem = ({ text }) => (text ? <p role="alert" className="my-4 p-3 rounded-lg bg-red-50 text-red-700 text-[14px]">{text}</p> : null);

// Sign with a finger or mouse, or place the typed signatory name.
const Signature = ({ name, onChange }) => {
  const ref = useRef(null);
  const pen = useRef(false);
  const at = (e) => { const r = ref.current.getBoundingClientRect(); return [(e.clientX - r.left) * (ref.current.width / r.width), (e.clientY - r.top) * (ref.current.height / r.height)]; };
  const down = (e) => { pen.current = true; ref.current.setPointerCapture(e.pointerId); const c = ref.current.getContext('2d'); c.lineWidth = 2; c.lineCap = 'round'; c.strokeStyle = '#0f172a'; c.beginPath(); c.moveTo(...at(e)); };
  const move = (e) => { if (!pen.current) return; const c = ref.current.getContext('2d'); c.lineTo(...at(e)); c.stroke(); };
  const up = () => { if (pen.current) { pen.current = false; onChange(ref.current.toDataURL('image/png')); } };
  const clear = () => { ref.current.getContext('2d').clearRect(0, 0, 600, 160); onChange(''); };
  const typed = () => { clear(); const c = ref.current.getContext('2d'); c.font = 'italic 42px Georgia, serif'; c.fillStyle = '#0f172a'; c.fillText(name, 20, 95, 560); onChange(ref.current.toDataURL('image/png')); };
  return (
    <div>
      <canvas ref={ref} width={600} height={160} aria-label="Signature" className="w-full max-w-[600px] border border-slate-300 rounded-lg bg-white" style={{ touchAction: 'none' }} onPointerDown={down} onPointerMove={move} onPointerUp={up} />
      <div className="flex gap-4 mt-1 text-[13px]"><button type="button" className="text-primary-600" onClick={clear}>Clear</button><button type="button" disabled={!name} className="text-primary-600 disabled:opacity-40" onClick={typed}>Use my typed name</button></div>
    </div>
  );
};

const SECTIONS = [
  ['Company', [['on_customer_company_name', 'Company name'], ['on_customer_address', 'Address'], ['on_trn_no', 'TRN / VAT number']]],
  ['Contact', [['on_customer_contact_name', 'Contact name'], ['on_customer_email', 'E-mail', 'email'], ['on_customer_phone', 'Phone', 'tel'], ['on_finance_contact_name', 'Finance contact'], ['on_finance_email', 'Finance e-mail', 'email']]],
  ['Bank details', [['on_customer_bank_name', 'Bank name'], ['on_customer_bank_address', 'Bank address'], ['on_customer_account_number', 'Account number'], ['on_customer_iban', 'IBAN'], ['on_customer_swift_code', 'SWIFT code']]],
  ['Signatory', [['on_customer_authorized_signatory', 'Authorised signatory'], ['on_customer_designation', 'Designation']]],
];
export const OnboardingPage = () => {
  const { data, error, busy, done, problem, submit } = usePage('onboarding');
  const [v, setV] = useState({});
  const [accept, setAccept] = useState(false);
  const [signature, setSignature] = useState('');
  useEffect(() => { if (data) setV(data.values); }, [data]);
  if (error) return <Shell title="Onboarding form"><Problem text={error} /></Shell>;
  if (!data) return <Shell title="Onboarding form"><p>Loading…</p></Shell>;
  if (done || data.received) return <Shell company={data.company} title="Thank you"><p>Your onboarding form was received. You can close this page.</p></Shell>;
  return (
    <Shell company={data.company} title="Onboarding form">
      <form onSubmit={(e) => { e.preventDefault(); submit({ values: v, accept, signature }); }}>
        {SECTIONS.map(([title, fields]) => (
          <fieldset key={title} className="mb-6">
            <legend className="text-[16px] font-semibold text-slate-900 mb-2">{title}</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {fields.map(([k, label, type]) => <Field key={k} label={label} required={data.required.includes(k)}><input type={type || 'text'} maxLength={500} required={data.required.includes(k)} className={input} value={v[k] || ''} onChange={(e) => setV((s) => ({ ...s, [k]: e.target.value }))} /></Field>)}
            </div>
          </fieldset>
        ))}
        <div className="mb-4"><div className="text-[13px] font-semibold text-slate-700 mb-1">Signature <span className="text-red-600">*</span></div><Signature name={v.on_customer_authorized_signatory || ''} onChange={setSignature} /></div>
        <label className="flex items-start gap-2 text-[14px]"><input type="checkbox" className="mt-1" checked={accept} onChange={(e) => setAccept(e.target.checked)} /> I confirm these details are correct and accept the terms and conditions.</label>
        <Problem text={problem} />
        <button type="submit" className={`${button} mt-4`} disabled={busy || !accept || !signature}>{busy ? 'Sending…' : 'Submit form'}</button>
      </form>
    </Shell>
  );
};

export const VendorBillPage = () => {
  const { data, error, busy, done, problem, setProblem, submit } = usePage('vendor-bill');
  const [lines, setLines] = useState([]);
  const [head, setHead] = useState({ bill_number: '', bill_date: '' });
  const [file, setFile] = useState(null);
  useEffect(() => { if (data) setLines(data.lines.map((l) => ({ ...l, rate: '', tax_amount: '' }))); }, [data]);
  const set = (i, k) => (e) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: e.target.value } : l)));
  const pick = useCallback((f) => {
    setFile(null); setProblem('');
    if (!f) return;
    if (f.size > 7 * 1024 * 1024) { setProblem('The file is larger than 7 MB.'); return; }
    const fr = new FileReader();
    fr.onload = () => setFile({ name: f.name, content: String(fr.result).split(',')[1] || '' });
    fr.readAsDataURL(f);
  }, [setProblem]);
  if (error) return <Shell title="Submit your invoice"><Problem text={error} /></Shell>;
  if (!data) return <Shell title="Submit your invoice"><p>Loading…</p></Shell>;
  if (done || !['pending', 'rejected'].includes(data.status)) return <Shell company={data.company} title="Thank you"><p>Your invoice for {data.shipment || data.request} was received{data.status === 'approved' && !done ? ' and approved' : ' and is under review'}.</p></Shell>;
  // One total per currency: amounts in different currencies do not add up.
  const totals = {};
  for (const l of lines) if (l.rate !== '') totals[l.currency || ''] = (totals[l.currency || ''] || 0) + (Number(l.quantity) || 0) * (Number(l.rate) || 0) + (Number(l.tax_amount) || 0);
  return (
    <Shell company={data.company} title="Submit your invoice">
      <p className="mb-4 text-[14px]">{data.vendor}{data.shipment ? ` · Shipment ${data.shipment}` : ''}</p>
      {data.reject_reason && <Problem text={`Your last invoice was rejected: ${data.reject_reason}`} />}
      <form onSubmit={(e) => { e.preventDefault(); submit({ ...head, file, lines: lines.map(({ charge_id, description, quantity, rate, tax_amount }) => ({ charge_id, description, quantity, rate, tax_amount })) }); }}>
        <div className="grid gap-3 sm:grid-cols-3 mb-5">
          <Field label="Invoice number" required><input className={input} required maxLength={64} value={head.bill_number} onChange={(e) => setHead({ ...head, bill_number: e.target.value })} /></Field>
          <Field label="Invoice date" required><input type="date" className={input} required value={head.bill_date} onChange={(e) => setHead({ ...head, bill_date: e.target.value })} /></Field>
          <Field label="Invoice file (PDF, PNG or JPEG)" required><input type="file" required accept=".pdf,.png,.jpg,.jpeg" className="text-[13px]" onChange={(e) => pick(e.target.files[0])} /></Field>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[14px]">
            <thead><tr className="border-b border-slate-300 text-left"><th className="py-2 pr-2">Charge</th><th className="px-2 w-24">Quantity</th><th className="px-2 w-32">Rate</th><th className="px-2 w-28">Tax</th><th className="pl-2">Currency</th></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.charge_id || `new${i}`} className="border-b border-slate-100">
                  <td className="py-2 pr-2">{l.charge_id ? l.description : <input className={input} aria-label="Description" value={l.description} onChange={set(i, 'description')} />}</td>
                  <td className="px-2"><input type="number" min="0" step="any" className={input} aria-label={`Quantity of ${l.description || 'line'}`} value={l.quantity} onChange={set(i, 'quantity')} /></td>
                  <td className="px-2"><input type="number" min="0" step="any" className={input} aria-label={`Rate of ${l.description || 'line'}`} value={l.rate} onChange={set(i, 'rate')} /></td>
                  <td className="px-2"><input type="number" min="0" step="any" className={input} aria-label={`Tax of ${l.description || 'line'}`} value={l.tax_amount} onChange={set(i, 'tax_amount')} /></td>
                  <td className="pl-2">{l.currency}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between py-3 text-[14px]">
          <button type="button" className="text-primary-600" onClick={() => setLines((ls) => [...ls, { description: '', quantity: 1, rate: '', tax_amount: '', currency: (data.lines[0] || {}).currency || '' }])}>Add a charge</button>
          <span className="font-semibold">Total {Object.entries(totals).map(([c, t]) => `${t.toFixed(2)} ${c}`).join(' + ') || '0.00'}</span>
        </div>
        <Problem text={problem} />
        <button type="submit" className={button} disabled={busy || !file}>{busy ? 'Sending…' : 'Submit invoice'}</button>
      </form>
    </Shell>
  );
};

export const VendorRatePage = () => {
  const { data, error, busy, done, saved, problem, submit } = usePage('vendor-rate');
  const [lines, setLines] = useState([]);
  const [valid, setValid] = useState('');
  useEffect(() => { if (data) { setLines(data.lines); setValid(data.validity_date || ''); } }, [data]);
  const set = (i, k) => (e) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: e.target.value } : l)));
  if (error) return <Shell title="Your rates"><Problem text={error} /></Shell>;
  if (!data) return <Shell title="Your rates"><p>Loading…</p></Shell>;
  if (done || !data.open) return <Shell company={data.company} title={done ? 'Thank you' : 'Request closed'}><p>{done ? `Your answer to ${data.request} was received.` : `Request ${data.request} is closed: it was already answered or cancelled.`}</p></Shell>;
  const total = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.rate) || 0), 0);
  const facts = [['Mode', data.mode], ['Cargo', data.cargo], ['From', data.from], ['To', data.to], ['Shipment due', data.due]].filter(([, v]) => v);
  return (
    <Shell company={data.company} title={data.renegotiate ? 'New offer requested' : 'Your rates'}>
      <p className="mb-3 text-[14px]">{data.vendor} · Request {data.request}</p>
      <dl className="flex flex-wrap gap-x-8 gap-y-2 mb-5 text-[14px]">{facts.map(([k, v]) => <div key={k}><dt className="text-[12px] text-slate-500">{k}</dt><dd className="font-semibold">{v}</dd></div>)}</dl>
      {data.renegotiate && <p className="mb-4 p-3 rounded-lg bg-amber-50 text-amber-900 text-[14px]">We ask for the target rates below. Enter your new rates, or keep your first offer.</p>}
      <form onSubmit={(e) => { e.preventDefault(); submit({ validity_date: valid, lines: lines.map(({ id, rate, remarks }) => ({ id, rate, remarks })) }); }}>
        <div className="overflow-x-auto">
          <table className="w-full text-[14px]">
            <thead><tr className="border-b border-slate-300 text-left"><th className="py-2 pr-2">Charge</th><th className="px-2">Per</th><th className="px-2 text-right">Quantity</th>{data.renegotiate && <th className="px-2 text-right">Target</th>}<th className="px-2 w-36">Rate ({data.currency})</th><th className="pl-2">Remarks</th></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.id} className="border-b border-slate-100">
                  <td className="py-2 pr-2">{l.description}</td>
                  <td className="px-2">{l.basis}</td>
                  <td className="px-2 text-right tabular-nums">{l.quantity}</td>
                  {data.renegotiate && <td className="px-2 text-right tabular-nums">{l.counter_rate ? l.counter_rate.toFixed(2) : ''}</td>}
                  <td className="px-2"><input type="number" min="0" step="any" className={input} aria-label={`Rate of ${l.description}`} value={l.rate} onChange={set(i, 'rate')} /></td>
                  <td className="pl-2"><input className={input} maxLength={500} aria-label={`Remarks on ${l.description}`} value={l.remarks} onChange={set(i, 'remarks')} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="py-3 text-right text-[14px] font-semibold tabular-nums">Total {total.toFixed(2)} {data.currency}</p>
        <div className="max-w-[220px]"><Field label="Valid until" required><input type="date" required className={input} value={valid} onChange={(e) => setValid(e.target.value)} /></Field></div>
        <Problem text={problem} />
        <div className="flex flex-wrap gap-3 mt-4">
          <button type="submit" className={button} disabled={busy}>{busy ? 'Sending…' : 'Send rates'}</button>
          <button type="button" className="px-5 py-2.5 rounded-lg border border-slate-300 text-[14px] font-semibold" disabled={busy} onClick={() => submit({ save: true, validity_date: valid, lines: lines.map(({ id, rate, remarks }) => ({ id, rate, remarks })) })}>Save for later</button>
          {saved && <p role="status" className="self-center text-[14px] text-emerald-700">Saved. Your rates are sent only when you press Send rates.</p>}
          {data.renegotiate && <button type="button" className="px-5 py-2.5 rounded-lg border border-slate-300 text-[14px] font-semibold" disabled={busy} onClick={() => submit({ decline: true })}>Keep my first offer</button>}
        </div>
      </form>
    </Shell>
  );
};
