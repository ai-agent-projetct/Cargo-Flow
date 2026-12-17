// DP World report wizards (Operations / Sales & CRM / Accounting / ETL >
// Reporting): each button reads its wizard's filters, gathers the rows from
// the clone's records and returns an XLSX (or PDF / CSV) download. The ETL
// "Schedule Download" queues the file on the instance; here it is built at
// once. Columns follow each report's title and filters (the instance builds
// them in Python, so the exact column set is the clone's reading of it).
const { Op } = require('sequelize');
const R = require('./registry');
const { button } = require('./methods');
const D = require('./dpw-ops');

const { HM, QM, QL, OPP, download, pdfTable, err, rateOf } = D;
const M = (m) => R.MODELS[m];
const F = (m) => R.fieldsOf(m) || {};
const own = (m) => R.isOwn(m) && M(m);
const orm = () => require('./orm');
const n = (v) => Number(v) || 0;
const r2 = (x) => Math.round(n(x) * 100) / 100;
const idOf = (v) => (Array.isArray(v) ? v[0] : v);
const label = (v) => (Array.isArray(v) ? v[1] : (v === false || v == null ? '' : v));
const list = (v) => (Array.isArray(v) ? v.map(idOf) : (typeof v === 'string' && v ? JSON.parse(v) : []));
const day = (v) => (v ? String(v instanceof Date ? v.toISOString() : v).slice(0, 10) : '');
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const wizard = async (m, ids) => {
  const [w] = await orm().read(m, [ids[0]]);
  if (!w) throw err(404, 'Report options not found.');
  return w;
};
const sr = async (m, domain, fields) => (own(m) ? orm().searchRead(m, domain, fields.filter((f) => F(m)[f])) : []);
// From / To from the wizard, or from its period choice.
const period = (w, fromK = 'from_date', toK = 'to_date') => {
  const t = new Date();
  const ymd = (d) => d.toLocaleDateString('en-CA');
  const p = w.period_filter;
  const q = Math.floor(t.getMonth() / 3);
  const P = {
    today: [t, t],
    this_month: [new Date(t.getFullYear(), t.getMonth(), 1), new Date(t.getFullYear(), t.getMonth() + 1, 0)],
    last_month: [new Date(t.getFullYear(), t.getMonth() - 1, 1), new Date(t.getFullYear(), t.getMonth(), 0)],
    this_quarter: [new Date(t.getFullYear(), q * 3, 1), new Date(t.getFullYear(), q * 3 + 3, 0)],
    last_quarter: [new Date(t.getFullYear(), q * 3 - 3, 1), new Date(t.getFullYear(), q * 3, 0)],
    this_year: [new Date(t.getFullYear(), 0, 1), new Date(t.getFullYear(), 11, 31)],
    last_year: [new Date(t.getFullYear() - 1, 0, 1), new Date(t.getFullYear() - 1, 11, 31)],
  };
  if (p && P[p]) return [ymd(P[p][0]), ymd(P[p][1])];
  const a = day(w[fromK]);
  const b = day(w[toK]);
  if (!a || !b) throw err(422, 'Enter the From and To dates.');
  if (a > b) throw err(422, 'The From date must be before the To date.');
  return [a, b];
};
const inRange = (field, [a, b]) => [[field, '>=', a], [field, '<=', b]];
const anyOf = (field, ids) => (list(ids).length ? [[field, 'in', list(ids)]] : []);

// ── Output ───────────────────────────────────────────────────────────────────
const xlsx = (title, sub, cols, rows, totals) => {
  const XLSX = require('xlsx');
  const aoa = [[title], [sub], [], cols.map((c) => c[1]), ...rows.map((r) => cols.map((c) => r[c[0]] ?? '')), ...(totals ? [cols.map((c, i) => (i === 0 ? 'Total' : (totals[c[0]] ?? '')))] : [])];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = cols.map((c) => ({ wch: Math.max(10, String(c[1]).length + 2) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, title.replace(/[^\w ]/g, '').slice(0, 31) || 'Report');
  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
};
const sumOf = (rows, keys) => Object.fromEntries(keys.map((k) => [k, r2(rows.reduce((s, r) => s + n(r[k]), 0))]));
const file = (title) => title.replace(/[^\w]+/g, '_');
const out = (fmt, title, sub, cols, rows, totalKeys = []) => {
  const totals = totalKeys.length ? sumOf(rows, totalKeys) : null;
  if (fmt === 'pdf') return download(`${file(title)}.pdf`, 'application/pdf', pdfTable(cols.map((c) => c[1]), [...rows.map((r) => cols.map((c) => r[c[0]] ?? '')), ...(totals ? [cols.map((c, i) => (i === 0 ? 'Total' : (totals[c[0]] ?? '')))] : [])], `${title} - ${sub}`));
  if (fmt === 'csv') {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [cols.map((c) => q(c[1])).join(','), ...rows.map((r) => cols.map((c) => q(r[c[0]])).join(','))].join('\r\n');
    return download(`${file(title)}.csv`, 'text/csv', Buffer.from(csv).toString('base64'));
  }
  return download(`${file(title)}.xlsx`, XLSX_MIME, xlsx(title, sub, cols, rows, totals));
};

// ── House shipments ──────────────────────────────────────────────────────────
const JOB_F = ['booking_nomination_no', 'name', 'hbl_number', 'shipment_date', 'client_id', 'shipper_id', 'consignee_id', 'transport_mode_id', 'shipment_type_id', 'cargo_type_id', 'origin_un_location_id', 'destination_un_location_id',
  'origin_port_un_location_id', 'destination_port_un_location_id', 'shipping_line_id', 'vessel_id', 'voyage_number', 'pack_unit', 'gross_weight_unit', 'volume_unit', 'chargeable_kg', 'teu_total', 'state',
  'estimated_revenue', 'estimated_cost', 'estimated_margin', 'received_revenue', 'paid_cost', 'sales_agent_id', 'user_id', 'company_id', 'container_ids', 'cost_charge_ids', 'revenue_charge_ids', 'cargo_type_id', 'packaging_mode'];
const stateLabel = (m, v) => ((F(m).state && F(m).state.selection) || []).reduce((a, [k, l]) => (k === v ? l : a), v || '');
const jobRow = (j) => ({
  job: j.booking_nomination_no || j.name, hbl: j.hbl_number || '', date: day(j.shipment_date), customer: label(j.client_id), shipper: label(j.shipper_id), consignee: label(j.consignee_id),
  mode: label(j.transport_mode_id), type: label(j.shipment_type_id), cargo: label(j.cargo_type_id), origin: label(j.origin_port_un_location_id) || label(j.origin_un_location_id), dest: label(j.destination_port_un_location_id) || label(j.destination_un_location_id),
  carrier: label(j.shipping_line_id), vessel: [label(j.vessel_id), j.voyage_number].filter(Boolean).join(' / '), pkgs: n(j.pack_unit), kg: r2(j.gross_weight_unit), cbm: Math.round(n(j.volume_unit) * 1000) / 1000, chw: r2(j.chargeable_kg), teu: n(j.teu_total),
  status: stateLabel(HM, j.state), rev: r2(j.estimated_revenue), cost: r2(j.estimated_cost), margin: r2(j.estimated_margin), recv: r2(j.received_revenue), paid: r2(j.paid_cost), agent: label(j.sales_agent_id) || label(j.user_id),
});
const JOB_COLS = [['job', 'Job No'], ['date', 'Date'], ['customer', 'Customer'], ['shipper', 'Shipper'], ['consignee', 'Consignee'], ['mode', 'Mode'], ['type', 'Shipment Type'], ['cargo', 'Cargo Type'], ['origin', 'Origin'], ['dest', 'Destination'],
  ['carrier', 'Carrier'], ['pkgs', 'Packages'], ['kg', 'Gross Weight (kg)'], ['cbm', 'Volume (m3)'], ['teu', 'TEU'], ['status', 'Status'], ['rev', 'Est. Revenue'], ['cost', 'Est. Cost'], ['margin', 'Est. Margin']];
const JOB_SUM = ['pkgs', 'kg', 'cbm', 'teu', 'rev', 'cost', 'margin'];
const jobs = (dom) => sr(HM, [['state', '!=', 'cancelled'], ...dom], JOB_F);
const group = (rows, key, init, add) => {
  const g = new Map();
  for (const r of rows) { const k = r[key] || '(none)'; if (!g.has(k)) g.set(k, init(k)); add(g.get(k), r); }
  return [...g.values()];
};

if (own('shipper.shipment.report')) {
  button('shipper.shipment.report', 'print_xlsx_report', async (ids) => {
    const w = await wizard('shipper.shipment.report', ids);
    const p = period(w);
    const rows = (await jobs([...inRange('shipment_date', p), ...anyOf('shipper_id', w.shipper_ids), ...(idOf(w.company_id) ? [['company_id', '=', idOf(w.company_id)]] : [])])).map(jobRow);
    return out('xlsx', 'Shipper Wise Shipment Report', `${p[0]} to ${p[1]}`, JOB_COLS, rows, JOB_SUM);
  });
}
if (own('customer.wise.shipment.report')) {
  button('customer.wise.shipment.report', 'print_xlsx_report', async (ids) => {
    const w = await wizard('customer.wise.shipment.report', ids);
    const p = period(w);
    const rows = (await jobs([...inRange('shipment_date', p), ...anyOf('client_id', w.customer_ids), ...(idOf(w.company_id) ? [['company_id', '=', idOf(w.company_id)]] : [])])).map(jobRow);
    return out('xlsx', 'Customer Wise Shipment Report', `${p[0]} to ${p[1]}`, JOB_COLS, rows, JOB_SUM);
  });
}
if (own('customer.volume.report')) {
  button('customer.volume.report', 'print_xlsx_report', async (ids) => {
    const w = await wizard('customer.volume.report', ids);
    const p = period(w);
    const rows = group((await jobs([...inRange('shipment_date', p), ...anyOf('client_id', w.partner_ids)])).map(jobRow), 'customer',
      (k) => ({ customer: k, jobs: 0, teu: 0, pkgs: 0, kg: 0, cbm: 0, chw: 0, rev: 0, margin: 0 }),
      (g, r) => { g.jobs += 1; for (const k of ['teu', 'pkgs', 'kg', 'cbm', 'chw', 'rev', 'margin']) g[k] = r2(g[k] + n(r[k])); });
    return out('xlsx', 'Customer Volume Report', `${p[0]} to ${p[1]}`, [['customer', 'Customer'], ['jobs', 'Shipments'], ['teu', 'TEU'], ['pkgs', 'Packages'], ['kg', 'Gross Weight (kg)'], ['cbm', 'Volume (m3)'], ['chw', 'Chargeable (kg)'], ['rev', 'Est. Revenue'], ['margin', 'Est. Margin']], rows, ['jobs', 'teu', 'pkgs', 'kg', 'cbm', 'chw', 'rev', 'margin']);
  });
}
if (own('customer.status.report')) {
  button('customer.status.report', 'print_report_xlsx', async (ids) => {
    const w = await wizard('customer.status.report', ids);
    const p = period(w);
    const sts = (F(HM).state && F(HM).state.selection) || [];
    const all = await sr(HM, [...inRange('shipment_date', p), ...anyOf('client_id', w.customer_ids)], ['client_id', 'state']);
    const rows = group(all, 'client_id', (k) => ({ customer: label(all.find((j) => j.client_id === k).client_id) || '(none)', total: 0 }), (g, j) => { g[j.state] = (g[j.state] || 0) + 1; g.total += 1; });
    const cols = [['customer', 'Customer'], ...sts.filter(([k]) => rows.some((r) => r[k])).map(([k, l]) => [k, l]), ['total', 'Total']];
    return out('xlsx', 'Customer Status Report', `${p[0]} to ${p[1]}`, cols, rows, cols.slice(1).map((c) => c[0]));
  });
}

// ── Invoices and bills ───────────────────────────────────────────────────────
const ML_F = ['move_id', 'date', 'partner_id', 'product_id', 'name', 'quantity', 'price_unit', 'price_subtotal', 'price_total', 'currency_id', 'balance', 'house_shipment_id', 'master_shipment_id', 'service_job_id', 'company_id', 'parent_state', 'move_type'];
if (own('invoice.charge.report')) {
  const build = async (ids) => {
    const w = await wizard('invoice.charge.report', ids);
    const p = period(w);
    const ls = await sr('account.move.line', [['move_id.move_type', 'in', ['out_invoice', 'out_refund']], ['parent_state', '=', 'posted'], ['exclude_from_invoice_tab', '=', false], ...inRange('date', p), ...anyOf('product_id', w.charge_ids), ...anyOf('company_id', w.company_ids)], ML_F);
    const rows = ls.map((l) => ({ inv: label(l.move_id), date: day(l.date), customer: label(l.partner_id), job: label(l.house_shipment_id) || label(l.master_shipment_id) || label(l.service_job_id), charge: label(l.product_id), desc: l.name || '', qty: n(l.quantity), price: r2(l.price_unit), sub: r2(l.price_subtotal), total: r2(l.price_total), cur: label(l.currency_id), co: r2(Math.abs(n(l.balance))) }));
    return [p, rows];
  };
  const cols = [['inv', 'Invoice'], ['date', 'Date'], ['customer', 'Customer'], ['job', 'Job'], ['charge', 'Charge'], ['desc', 'Description'], ['qty', 'Qty'], ['price', 'Unit Price'], ['sub', 'Subtotal'], ['total', 'Total'], ['cur', 'Currency'], ['co', 'Company Currency']];
  button('invoice.charge.report', 'print_xlsx', async (ids) => { const [p, rows] = await build(ids); return out('xlsx', 'Invoice Charge Wise Report', `${p[0]} to ${p[1]}`, cols, rows, ['co']); });
  button('invoice.charge.report', 'print_csv', async (ids) => { const [p, rows] = await build(ids); return out('csv', 'Invoice Charge Wise Report', `${p[0]} to ${p[1]}`, cols, rows); });
}
if (own('invoice.vendor.bill.report')) {
  button('invoice.vendor.bill.report', 'action_xlsx', async (ids) => {
    const w = await wizard('invoice.vendor.bill.report', ids);
    const p = period(w);
    const jobsF = list(w.shipment_ids);
    let rows;
    if (w.report_type === 'proforma') {
      const pf = await sr('pro.forma.invoice', [['state', '!=', 'cancel'], ...anyOf('partner_id', w.customer_ids), ...(jobsF.length ? [['house_shipment_id', 'in', jobsF]] : [])], ['name', 'date', 'invoice_date', 'create_date', 'partner_id', 'house_shipment_id', 'currency_id', 'amount_untaxed', 'amount_tax', 'amount_total', 'state']);
      const dateOf = (x) => day(x.invoice_date || x.date || x.create_date);
      rows = pf.filter((x) => dateOf(x) >= p[0] && dateOf(x) <= p[1]).map((x) => ({ doc: x.name, date: dateOf(x), partner: label(x.partner_id), job: label(x.house_shipment_id), cur: label(x.currency_id), untaxed: r2(x.amount_untaxed), tax: r2(x.amount_tax), total: r2(x.amount_total), state: x.state }));
    } else {
      const mv = await sr('account.move', [['move_type', 'in', ['in_invoice', 'in_refund']], ['state', '!=', 'cancel'], ...inRange('invoice_date', p), ...anyOf('partner_id', w.vendor_ids), ...(jobsF.length ? [['house_shipment_ids', 'in', jobsF]] : [])], ['name', 'invoice_date', 'partner_id', 'ref', 'currency_id', 'amount_untaxed', 'amount_tax', 'amount_total', 'amount_residual', 'state', 'house_shipment_ids']);
      rows = mv.map((x) => ({ doc: x.name, date: day(x.invoice_date), partner: label(x.partner_id), job: x.ref || '', cur: label(x.currency_id), untaxed: r2(x.amount_untaxed), tax: r2(x.amount_tax), total: r2(x.amount_total), due: r2(x.amount_residual), state: x.state }));
    }
    const title = w.report_type === 'proforma' ? 'Pro-Forma Invoice Report' : 'Vendor Bill Report';
    return out('xlsx', title, `${p[0]} to ${p[1]}`, [['doc', 'Number'], ['date', 'Date'], ['partner', w.report_type === 'proforma' ? 'Customer' : 'Vendor'], ['job', w.report_type === 'proforma' ? 'Job' : 'Reference'], ['cur', 'Currency'], ['untaxed', 'Untaxed'], ['tax', 'Tax'], ['total', 'Total'], ...(w.report_type === 'proforma' ? [] : [['due', 'Amount Due']]), ['state', 'Status']], rows, ['untaxed', 'tax', 'total', 'due']);
  });
}

// ── Charges: estimated vs actual, quotation charges, cost analysis ───────────
const jobFilter = (w) => [...(idOf(w.transport_mode_id) ? [['transport_mode_id', '=', idOf(w.transport_mode_id)]] : []), ...(idOf(w.shipment_type_id) ? [['shipment_type_id', '=', idOf(w.shipment_type_id)]] : []), ...(idOf(w.cargo_type_id) ? [['cargo_type_id', '=', idOf(w.cargo_type_id)]] : [])];
const CH_F = ['product_id', 'charge_description', 'amount_currency_id', 'total_currency_amount', 'total_amount', 'invoiced_amount', 'actual_invoiced_amount', 'actual_billed_amount', 'total_bill_amount', 'status', 'partner_id'];
if (own('chargewise.estimated.actual.report')) {
  button('chargewise.estimated.actual.report', 'generate_report_xlsx', async (ids) => {
    const w = await wizard('chargewise.estimated.actual.report', ids);
    const p = period(w);
    const rows = [];
    const sources = [[HM, 'house_shipment_id', 'house.shipment.charge.revenue', 'house.shipment.charge.cost', 'shipment_date']];
    if (w.service_job) sources.push(['freight.service.job', 'service_job_id', 'service.job.charge.revenue', 'service.job.charge.cost', 'date']);
    for (const [jm, link, rm, cm, df] of sources) {
      const js = await sr(jm, [...inRange(df, p), ...(jm === HM ? jobFilter(w) : [])], ['booking_nomination_no', 'name', df, 'client_id']);
      for (const j of js) {
        const rev = await sr(rm, [[link, '=', j.id]], CH_F);
        const cost = await sr(cm, [[link, '=', j.id]], CH_F);
        const byP = new Map();
        const at = (c) => { const k = label(c.product_id) || c.charge_description || ''; if (!byP.has(k)) byP.set(k, { job: j.booking_nomination_no || j.name, date: day(j[df]), customer: label(j.client_id), charge: k, er: 0, ar: 0, ec: 0, ac: 0 }); return byP.get(k); };
        for (const c of rev) { const r = at(c); r.er = r2(r.er + n(c.total_amount)); r.ar = r2(r.ar + n(c.actual_invoiced_amount || c.invoiced_amount)); }
        for (const c of cost) { const r = at(c); r.ec = r2(r.ec + n(c.total_amount)); r.ac = r2(r.ac + n(c.actual_billed_amount || c.total_bill_amount)); }
        for (const r of byP.values()) rows.push({ ...r, em: r2(r.er - r.ec), am: r2(r.ar - r.ac) });
      }
    }
    return out('xlsx', 'Charge Wise Shipment Estimated VS Actual', `${p[0]} to ${p[1]}`, [['job', 'Job No'], ['date', 'Date'], ['customer', 'Customer'], ['charge', 'Charge'], ['er', 'Estimated Revenue'], ['ar', 'Actual Revenue'], ['ec', 'Estimated Cost'], ['ac', 'Actual Cost'], ['em', 'Estimated Margin'], ['am', 'Actual Margin']], rows, ['er', 'ar', 'ec', 'ac', 'em', 'am']);
  });
}
if (own('charges.wise.quotation.report.wizard')) {
  button('charges.wise.quotation.report.wizard', 'action_generate_report', async (ids) => {
    const w = await wizard('charges.wise.quotation.report.wizard', ids);
    const p = period(w);
    const qs = await sr(QM, [...inRange('date', p), ...jobFilter(w), ...(w.is_service_job ? [['quote_for', '=', 'job']] : [])], ['name', 'date', 'client_id', 'state', 'transport_mode_id', 'quote_for']);
    const rows = [];
    for (const q of qs) {
      for (const l of await sr(QL, [['quotation_id', '=', q.id]], ['product_id', 'service_name', 'quantity', 'measurement_basis_id', 'cost_currency_id', 'cost_amount_rate', 'sell_currency_id', 'sell_amount_rate', 'total_cost_amount', 'total_sell_amount', 'estimated_margin'])) {
        rows.push({ quote: q.name, date: day(q.date), customer: label(q.client_id), status: stateLabel(QM, q.state), mode: label(q.transport_mode_id), charge: label(l.product_id) || l.service_name, basis: label(l.measurement_basis_id), qty: n(l.quantity), cost: `${r2(l.cost_amount_rate)} ${label(l.cost_currency_id)}`, sell: `${r2(l.sell_amount_rate)} ${label(l.sell_currency_id)}`, tc: r2(l.total_cost_amount), ts: r2(l.total_sell_amount), margin: r2(l.estimated_margin) });
      }
    }
    return out('xlsx', 'Charges Wise Quotation Report', `${p[0]} to ${p[1]}`, [['quote', 'Quote'], ['date', 'Date'], ['customer', 'Customer'], ['status', 'Status'], ['mode', 'Mode'], ['charge', 'Charge'], ['basis', 'Basis'], ['qty', 'Qty'], ['cost', 'Cost Rate'], ['sell', 'Sell Rate'], ['tc', 'Total Cost'], ['ts', 'Total Sell'], ['margin', 'Margin']], rows, ['tc', 'ts', 'margin']);
  });
}
const bucket = (d, g) => {
  const x = new Date(`${d}T00:00:00`);
  if (g === 'year') return String(x.getFullYear());
  if (g === 'quarter') return `${x.getFullYear()}-Q${Math.floor(x.getMonth() / 3) + 1}`;
  if (g === 'week') { const t = new Date(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate())); const dn = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - dn); const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1)); return `${t.getUTCFullYear()}-W${String(Math.ceil(((t - y0) / 864e5 + 1) / 7)).padStart(2, '0')}`; }
  return d.slice(0, 7);
};
if (own('charge.wise.cost.report')) {
  button('charge.wise.cost.report', 'action_prepare_report', async (ids) => {
    const w = await wizard('charge.wise.cost.report', ids);
    const p = period(w, 'start_date', 'end_date');
    const g = w.group_condition_date || 'month';
    const prods = list(w.product_ids);
    const rows = new Map();
    const add = (when, charge, amt, job) => { const k = `${bucket(when, g)}|${charge}`; if (!rows.has(k)) rows.set(k, { period: bucket(when, g), charge, jobs: new Set(), amount: 0 }); const r = rows.get(k); r.amount = r2(r.amount + amt); if (job) r.jobs.add(job); };
    if (w.report_date_type === 'bill_date') {
      for (const l of await sr('account.move.line', [['move_id.move_type', 'in', ['in_invoice', 'in_refund']], ['parent_state', '=', 'posted'], ['exclude_from_invoice_tab', '=', false], ...inRange('date', p), ...anyOf('product_id', prods), ...(w.shipment_linked ? [['house_shipment_id', '!=', false]] : [])], ML_F)) {
        add(day(l.date), label(l.product_id) || l.name, Math.abs(n(l.balance)), label(l.house_shipment_id));
      }
    } else {
      for (const j of await sr(HM, [...inRange('shipment_date', p), ['state', '!=', 'cancelled']], ['booking_nomination_no', 'name', 'shipment_date'])) {
        for (const c of await sr('house.shipment.charge.cost', [['house_shipment_id', '=', j.id], ...anyOf('product_id', prods)], ['product_id', 'charge_description', 'total_amount'])) add(day(j.shipment_date), label(c.product_id) || c.charge_description, n(c.total_amount), j.booking_nomination_no || j.name);
      }
    }
    const data = [...rows.values()].sort((a, b) => a.period.localeCompare(b.period) || a.charge.localeCompare(b.charge)).map((r) => ({ ...r, jobs: r.jobs.size }));
    const res = out('xlsx', 'Charge Wise Cost Analysis', `${p[0]} to ${p[1]} by ${g}`, [['period', g[0].toUpperCase() + g.slice(1)], ['charge', 'Charge'], ['jobs', 'Shipments'], ['amount', 'Cost (company currency)']], data, ['jobs', 'amount']);
    await M('charge.wise.cost.report').update(Object.fromEntries(Object.entries({ report_datas: res.download.content, report_file_name: res.download.filename, mimetype: XLSX_MIME }).filter(([k]) => M('charge.wise.cost.report').rawAttributes[k])), { where: { id: ids[0] } });
    return res;
  });
}

// ── Sales & CRM ──────────────────────────────────────────────────────────────
if (own('wiz.sales.agent.report')) {
  const build = async (ids) => {
    const w = await wizard('wiz.sales.agent.report', ids);
    const p = period(w);
    const qs = await sr(QM, [...inRange('date', p), ...anyOf('user_id', w.sales_agent_ids), ...(w.quote_status ? [['state', '=', w.quote_status]] : [])], ['name', 'date', 'user_id', 'client_id', 'state', 'transport_mode_id', 'estimated_total_revenue', 'estimated_total_cost', 'estimated_profit']);
    const rows = qs.map((q) => ({ agent: label(q.user_id), quote: q.name, date: day(q.date), customer: label(q.client_id), mode: label(q.transport_mode_id), status: stateLabel(QM, q.state), rev: r2(q.estimated_total_revenue), cost: r2(q.estimated_total_cost), profit: r2(q.estimated_profit) }))
      .sort((a, b) => String(a.agent).localeCompare(String(b.agent)) || a.date.localeCompare(b.date));
    return [p, rows, w.remarks];
  };
  const cols = [['agent', 'Sales Agent'], ['quote', 'Quote'], ['date', 'Date'], ['customer', 'Customer'], ['mode', 'Mode'], ['status', 'Status'], ['rev', 'Est. Revenue'], ['cost', 'Est. Cost'], ['profit', 'Est. Profit']];
  button('wiz.sales.agent.report', 'print_xls', async (ids) => { const [p, rows] = await build(ids); return out('xlsx', 'Sales Agent Report', `${p[0]} to ${p[1]}`, cols, rows, ['rev', 'cost', 'profit']); });
  button('wiz.sales.agent.report', 'print_pdf', async (ids) => { const [p, rows] = await build(ids); return out('pdf', 'Sales Agent Report', `${p[0]} to ${p[1]}`, cols, rows, ['rev', 'cost', 'profit']); });
}
if (own('customer.visit.report') && own('customer.visit.lines')) {
  const build = async (ids) => {
    const w = await wizard('customer.visit.report', ids);
    const p = period(w);
    let vs = await sr('customer.visit.lines', [...inRange('date_of_visit', p), ...anyOf('visited_by_id', w.sales_agent_ids)], ['name', 'serial_no', 'date_of_visit', 'time_of_visit', 'visited_by_id', 'opportunity_id', 'purpose_of_visit', 'communication_mode', 'next_visit', 'next_followup_date', 'assign_to_id', 'notes']);
    const opps = new Map((await sr(OPP, [['id', 'in', [...new Set(vs.map((v) => idOf(v.opportunity_id)).filter(Boolean))]]], ['customer_id', 'partner_id', 'name'])).map((o) => [o.id, o]));
    const cust = list(w.customer_ids);
    if (cust.length) vs = vs.filter((v) => { const o = opps.get(idOf(v.opportunity_id)); return o && cust.includes(idOf(o.customer_id) || idOf(o.partner_id)); });
    const hhmm = (f) => `${String(Math.floor(n(f))).padStart(2, '0')}:${String(Math.round((n(f) % 1) * 60)).padStart(2, '0')}`;
    const rows = vs.map((v) => { const o = opps.get(idOf(v.opportunity_id)) || {}; return { date: day(v.date_of_visit), time: hhmm(v.time_of_visit), by: label(v.visited_by_id), customer: label(o.customer_id) || label(o.partner_id), opp: label(v.opportunity_id), purpose: v.purpose_of_visit || '', mode: v.communication_mode || '', next: day(v.next_followup_date), assign: label(v.assign_to_id), notes: v.notes || '' }; });
    return [p, rows];
  };
  const cols = [['date', 'Date'], ['time', 'Time'], ['by', 'Visited By'], ['customer', 'Customer'], ['opp', 'Opportunity'], ['purpose', 'Purpose'], ['mode', 'Mode'], ['next', 'Next Follow-up'], ['assign', 'Assigned To'], ['notes', 'Notes']];
  button('customer.visit.report', 'print_report_xlsx', async (ids) => { const [p, rows] = await build(ids); return out('xlsx', 'Customer Visit Report', `${p[0]} to ${p[1]}`, cols, rows); });
  button('customer.visit.report', 'print_report_pdf', async (ids) => { const [p, rows] = await build(ids); return out('pdf', 'Customer Visit Report', `${p[0]} to ${p[1]}`, cols, rows); });
}
if (own('opportunity.detail.report')) {
  const build = async (ids) => {
    const w = await wizard('opportunity.detail.report', ids);
    const p = period(w);
    const os = await sr(OPP, [...inRange('date', p), ...anyOf('stage_id', w.stage_ids), ...anyOf('company_id', w.company_ids)], ['name', 'date', 'user_id', 'stage_id', 'customer_id', 'partner_id', 'opportunity_type', 'opportunity_source', 'transport_mode_id', 'shipment_type_id', 'cargo_type_id', 'origin_un_location_id', 'destination_un_location_id', 'shipment_due_date', 'quotation_ids', 'company_id']);
    const rows = os.map((o) => ({ name: o.name, date: day(o.date), user: label(o.user_id), stage: label(o.stage_id), customer: label(o.customer_id) || label(o.partner_id), type: o.opportunity_type || '', source: o.opportunity_source || '', mode: label(o.transport_mode_id), stype: label(o.shipment_type_id), cargo: label(o.cargo_type_id), origin: label(o.origin_un_location_id), dest: label(o.destination_un_location_id), due: day(o.shipment_due_date), quotes: list(o.quotation_ids).length, co: label(o.company_id) }));
    return [p, rows];
  };
  const cols = [['name', 'Opportunity'], ['date', 'Date'], ['user', 'Salesperson'], ['stage', 'Stage'], ['customer', 'Customer'], ['type', 'Type'], ['source', 'Source'], ['mode', 'Mode'], ['stype', 'Shipment Type'], ['cargo', 'Cargo Type'], ['origin', 'Origin'], ['dest', 'Destination'], ['due', 'Shipment Due'], ['quotes', 'Quotes'], ['co', 'Company']];
  button('opportunity.detail.report', 'print_xlsx', async (ids) => { const [p, rows] = await build(ids); return out('xlsx', 'Opportunity Detail Report', `${p[0]} to ${p[1]}`, cols, rows, ['quotes']); });
  button('opportunity.detail.report', 'send_by_email', async () => ({ type: 'cf.input', title: 'Send Report by Email', method: 'cf_send_report', input: { kind: 'text', label: 'Send to (e-mail addresses, comma separated)' } }));
  button('opportunity.detail.report', 'cf_send_report', async (ids, kw) => {
    const to = String(kw.value || '').split(/[,;\s]+/).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
    if (!to.length) throw err(422, 'Enter at least one valid e-mail address.');
    if (!process.env.SMTP_USER || !process.env.SMTP_PASS) throw err(422, 'E-mail is not set up on this server (SMTP_HOST / SMTP_USER / SMTP_PASS in the backend .env).');
    const [p, rows] = await build(ids);
    const x = out('xlsx', 'Opportunity Detail Report', `${p[0]} to ${p[1]}`, cols, rows, ['quotes']);
    const res = await require('../utils/emailService').sendEmail({ to: to.join(','), subject: `Opportunity Detail Report ${p[0]} to ${p[1]}`, text: `Attached: ${rows.length} opportunities.`, attachments: [{ filename: x.download.filename, content: Buffer.from(x.download.content, 'base64') }] });
    if (!res.success) throw err(502, `The e-mail could not be sent: ${res.error}`);
    return { type: 'cf.notify', message: `Sent to ${to.join(', ')}.` };
  });
}

// ── Sales targets ────────────────────────────────────────────────────────────
if (own('crm.sale.target') && own('crm.sale.target.line')) {
  const ST = 'crm.sale.target';
  const STL = 'crm.sale.target.line';
  button(ST, 'action_generate_monthly_target', async (ids, kw, ctx) => {
    const t = (await orm().read(ST, [ids[0]]))[0];
    if (!t || !t.date_from || !t.date_to) throw err(422, 'Enter the target period (From / To).');
    const months = [];
    for (let d = new Date(`${day(t.date_from).slice(0, 7)}-01T00:00:00`); d.toLocaleDateString('en-CA') <= day(t.date_to); d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) months.push(new Date(d));
    const old = await orm().search(STL, [['sale_target_id', '=', t.id]]);
    if (old.length) await orm().unlink(STL, old, ctx);
    const per = r2(n(t.target_value) / (months.length || 1));
    for (const m of months) {
      const a = m.toLocaleDateString('en-CA');
      const end = new Date(m.getFullYear(), m.getMonth() + 1, 0).toLocaleDateString('en-CA');
      await orm().create(STL, { sale_target_id: t.id, period: m.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }), date_from: a < day(t.date_from) ? day(t.date_from) : a, date_to: end > day(t.date_to) ? day(t.date_to) : end, target_parameter: t.target_parameter, target_value: per, target_currency_id: idOf(t.target_currency_id) || false, user_id: idOf(t.user_id) || false }, ctx);
    }
    return { type: 'cf.notify', message: `${months.length} monthly target line(s) generated.` };
  });
  // Actual per month from the salesperson's jobs (weight, volume, revenue,
  // margin, TEU) or quotes (count), in the target filters.
  button(ST, 'action_recompute_actual_values', async (ids) => {
    const t = (await orm().read(ST, [ids[0]]))[0];
    const lines = await sr(STL, [['sale_target_id', '=', t.id]], ['date_from', 'date_to', 'target_parameter', 'user_id']);
    if (!lines.length) throw err(422, 'Generate the monthly target lines first.');
    const filt = [...(idOf(t.transport_mode_id) ? [['transport_mode_id', '=', idOf(t.transport_mode_id)]] : []), ...(idOf(t.shipment_type_id) ? [['shipment_type_id', '=', idOf(t.shipment_type_id)]] : []), ...(idOf(t.cargo_type_id) ? [['cargo_type_id', '=', idOf(t.cargo_type_id)]] : [])];
    const user = idOf(t.user_id);
    for (const l of lines) {
      const p = [day(l.date_from), day(l.date_to)];
      let v = 0;
      if (t.target_parameter === 'quotation') v = (await orm().search(QM, [...inRange('date', p), ...filt, ...(user ? [['user_id', '=', user]] : [])])).length;
      else {
        const js = await sr(HM, [...inRange('shipment_date', p), ['state', '!=', 'cancelled'], ...filt, ...(user ? ['|', ['sales_agent_id', '=', user], ['user_id', '=', user]] : [])], ['gross_weight_unit', 'volume_unit', 'estimated_revenue', 'estimated_margin', 'teu_total']);
        const k = { weight: 'gross_weight_unit', volume: 'volume_unit', gross_revenue: 'estimated_revenue', gross_margin: 'estimated_margin', teu: 'teu_total' }[t.target_parameter];
        v = r2(js.reduce((s, j) => s + n(j[k]), 0));
      }
      await M(STL).update({ actual_value: v }, { where: { id: l.id } });
    }
    return { type: 'cf.notify', message: 'Actual values recomputed.' };
  });
  button(ST, 'action_download', async (ids) => {
    const t = (await orm().read(ST, [ids[0]]))[0];
    const rows = (await sr(STL, [['sale_target_id', '=', t.id]], ['period', 'date_from', 'date_to', 'target_parameter', 'target_value', 'actual_value', 'user_id'])).map((l) => ({ period: l.period, from: day(l.date_from), to: day(l.date_to), param: l.target_parameter, target: r2(l.target_value), actual: r2(l.actual_value), pct: n(l.target_value) ? `${Math.round((n(l.actual_value) / n(l.target_value)) * 1000) / 10}%` : '', user: label(l.user_id) }));
    return out('xlsx', `Sales Target ${t.name || ''}`.trim(), `${day(t.date_from)} to ${day(t.date_to)}`, [['period', 'Period'], ['from', 'From'], ['to', 'To'], ['user', 'Salesperson'], ['param', 'Parameter'], ['target', 'Target'], ['actual', 'Actual'], ['pct', 'Achieved']], rows, ['target', 'actual']);
  });
}

// ── ETL > Reporting > Schedule Download ──────────────────────────────────────
const etlJobs = async (w, p) => jobs([
  ...inRange('shipment_date', p), ...anyOf('transport_mode_id', w.transport_mode_ids), ...anyOf('shipment_type_id', w.shipment_type_ids), ...anyOf('origin_un_location_id', w.origin_un_location_ids),
  ...anyOf('destination_un_location_id', w.destination_un_location_ids), ...anyOf('shipping_line_id', w.shipping_line_ids), ...anyOf('client_id', w.partner_ids), ...anyOf('sales_agent_id', w.sales_agent_id), ...anyOf('id', w.hbl_number),
]);
const invoicedBy = async (jobIds, sale) => {
  const by = new Map();
  if (!jobIds.length) return by;
  for (const l of await sr('account.move.line', [['house_shipment_id', 'in', jobIds], ['parent_state', '=', 'posted'], ['exclude_from_invoice_tab', '=', false], ['move_id.move_type', 'in', sale ? ['out_invoice', 'out_refund'] : ['in_invoice', 'in_refund']]], ['house_shipment_id', 'balance'])) {
    const k = idOf(l.house_shipment_id);
    by.set(k, r2((by.get(k) || 0) + Math.abs(n(l.balance))));
  }
  return by;
};
const ETL = {
  'operation.carrier.shipment.report': async (w, p) => {
    const js = await etlJobs(w, p);
    const inv = await invoicedBy(js.map((j) => j.id), true);
    if (w.report_type === 'summary') {
      const rows = group(js.map((j) => ({ ...jobRow(j), inv: inv.get(j.id) || 0 })), 'carrier', (k) => ({ carrier: k, jobs: 0, teu: 0, kg: 0, inv: 0 }), (g, r) => { g.jobs += 1; g.teu += n(r.teu); g.kg = r2(g.kg + r.kg); g.inv = r2(g.inv + r.inv); });
      return ['Carrier Wise Invoice / TEUs Report', [['carrier', 'Carrier'], ['jobs', 'Shipments'], ['teu', 'TEU'], ['kg', 'Gross Weight (kg)'], ['inv', 'Invoiced']], rows, ['jobs', 'teu', 'kg', 'inv']];
    }
    return ['Carrier Wise Invoice / TEUs Report', [['carrier', 'Carrier'], ['job', 'Job No'], ['date', 'Date'], ['customer', 'Customer'], ['origin', 'Origin'], ['dest', 'Destination'], ['vessel', 'Vessel / Voyage'], ['teu', 'TEU'], ['kg', 'Gross Weight (kg)'], ['inv', 'Invoiced']], js.map((j) => ({ ...jobRow(j), inv: inv.get(j.id) || 0 })).sort((a, b) => String(a.carrier).localeCompare(String(b.carrier))), ['teu', 'kg', 'inv']];
  },
  'customer.wise.billing.report': async (w, p) => {
    const mv = await sr('account.move', [['move_type', 'in', ['out_invoice', 'out_refund']], ['state', '=', 'posted'], ...inRange('invoice_date', p), ...anyOf('partner_id', w.partner_ids)], ['name', 'invoice_date', 'partner_id', 'move_type', 'currency_id', 'amount_untaxed', 'amount_tax', 'amount_total', 'amount_total_signed', 'amount_residual_signed']);
    if (w.report_type === 'detail') return ['Customer Wise Billing Report', [['customer', 'Customer'], ['inv', 'Invoice'], ['date', 'Date'], ['cur', 'Currency'], ['untaxed', 'Untaxed'], ['tax', 'Tax'], ['total', 'Total'], ['co', 'Company Currency'], ['due', 'Due (company)']], mv.map((x) => ({ customer: label(x.partner_id), inv: x.name, date: day(x.invoice_date), cur: label(x.currency_id), untaxed: r2(x.amount_untaxed), tax: r2(x.amount_tax), total: r2(x.amount_total), co: r2(x.amount_total_signed), due: r2(x.amount_residual_signed) })), ['co', 'due']];
    const rows = group(mv, 'partner_id', (k) => ({ customer: label(mv.find((x) => x.partner_id === k).partner_id), count: 0, co: 0, due: 0 }), (g, x) => { g.count += 1; g.co = r2(g.co + n(x.amount_total_signed)); g.due = r2(g.due + n(x.amount_residual_signed)); });
    return ['Customer Wise Billing Report', [['customer', 'Customer'], ['count', 'Invoices'], ['co', 'Billed (company currency)'], ['due', 'Outstanding']], rows, ['count', 'co', 'due']];
  },
  'salesperson.teus.etl.report': async (w, p) => {
    const rows = group((await etlJobs(w, p)).map(jobRow), 'agent', (k) => ({ agent: k, jobs: 0, teu: 0, rev: 0, cost: 0, margin: 0 }), (g, r) => { g.jobs += 1; g.teu += n(r.teu); for (const k of ['rev', 'cost', 'margin']) g[k] = r2(g[k] + r[k]); });
    for (const r of rows) r.pct = r.rev ? `${Math.round((r.margin / r.rev) * 1000) / 10}%` : '';
    return ['Salesperson Wise TEUs and Profitability Report', [['agent', 'Salesperson'], ['jobs', 'Shipments'], ['teu', 'TEU'], ['rev', 'Est. Revenue'], ['cost', 'Est. Cost'], ['margin', 'Est. Margin'], ['pct', 'Margin %']], rows, ['jobs', 'teu', 'rev', 'cost', 'margin']];
  },
  'shipment.profitability.report': async (w, p) => {
    const js = await etlJobs(w, p);
    const inv = await invoicedBy(js.map((j) => j.id), true);
    const bill = await invoicedBy(js.map((j) => j.id), false);
    const rows = js.map((j) => { const r = jobRow(j); const ar = inv.get(j.id) || 0; const ac = bill.get(j.id) || 0; return { ...r, ar, ac, am: r2(ar - ac) }; });
    return ['Shipment Profitability Report', [['job', 'Job No'], ['date', 'Date'], ['customer', 'Customer'], ['mode', 'Mode'], ['type', 'Shipment Type'], ['origin', 'Origin'], ['dest', 'Destination'], ['teu', 'TEU'], ['rev', 'Est. Revenue'], ['cost', 'Est. Cost'], ['margin', 'Est. Margin'], ['ar', 'Invoiced Revenue'], ['ac', 'Billed Cost'], ['am', 'Actual Margin']], rows, ['teu', 'rev', 'cost', 'margin', 'ar', 'ac', 'am']];
  },
  'operation.tradeline.shipment.report': async (w, p) => {
    const js = await etlJobs(w, p);
    const inv = await invoicedBy(js.map((j) => j.id), true);
    const rows = group(js.map((j) => ({ ...jobRow(j), lane: `${jobRow(j).origin} > ${jobRow(j).dest}`, inv: inv.get(j.id) || 0 })), 'lane', (k) => ({ lane: k, carriers: new Set(), jobs: 0, teu: 0, inv: 0 }), (g, r) => { g.jobs += 1; g.teu += n(r.teu); g.inv = r2(g.inv + r.inv); if (r.carrier) g.carriers.add(r.carrier); });
    return ['Tradeline Wise Carrier / TEUs / Invoice Report', [['lane', 'Tradelane'], ['carriers', 'Carriers'], ['jobs', 'Shipments'], ['teu', 'TEU'], ['inv', 'Invoiced']], rows.map((r) => ({ ...r, carriers: [...r.carriers].join(', ') })), ['jobs', 'teu', 'inv']];
  },
  'shipment.without.container.number.report': async (w, p) => {
    const js = (await etlJobs(w, p)).filter((j) => j.packaging_mode === 'container' || list(j.container_ids).length);
    const rows = [];
    for (const j of js) {
      const missing = await sr('freight.house.shipment.package', [['shipment_id', '=', j.id], ['package_mode', '=', 'container'], ['container_number', '=', false]], ['container_type_id', 'quantity']);
      if (missing.length || !list(j.container_ids).length) rows.push({ ...jobRow(j), missing: missing.length ? missing.map((x) => `${n(x.quantity) || 1}x ${label(x.container_type_id)}`).join(', ') : 'no container lines' });
    }
    return ['Shipment Without Container Number', [['job', 'Job No'], ['date', 'Date'], ['customer', 'Customer'], ['mode', 'Mode'], ['origin', 'Origin'], ['dest', 'Destination'], ['status', 'Status'], ['missing', 'Containers without number']], rows];
  },
  'shipment.without.cost.charges.report': async (w, p) => {
    const rows = (await etlJobs(w, p)).filter((j) => !list(j.cost_charge_ids).length).map(jobRow);
    return ['Shipment Without Cost Charges', [['job', 'Job No'], ['date', 'Date'], ['customer', 'Customer'], ['mode', 'Mode'], ['origin', 'Origin'], ['dest', 'Destination'], ['status', 'Status'], ['rev', 'Est. Revenue']], rows, ['rev']];
  },
  'shipment.without.revenue.charges.report': async (w, p) => {
    const rows = (await etlJobs(w, p)).filter((j) => !list(j.revenue_charge_ids).length).map(jobRow);
    return ['Shipment Without Revenue Charges', [['job', 'Job No'], ['date', 'Date'], ['customer', 'Customer'], ['mode', 'Mode'], ['origin', 'Origin'], ['dest', 'Destination'], ['status', 'Status'], ['cost', 'Est. Cost']], rows, ['cost']];
  },
  // Posted invoices and bills with no line linked to a job.
  'accounting.without.shipment.report': async (w, p) => {
    const mv = await sr('account.move', [['move_type', 'in', ['out_invoice', 'out_refund', 'in_invoice', 'in_refund']], ['state', '=', 'posted'], ...inRange('invoice_date', p), ...anyOf('partner_id', w.partner_ids)], ['name', 'move_type', 'invoice_date', 'partner_id', 'ref', 'currency_id', 'amount_total', 'amount_total_signed']);
    const linked = new Set((mv.length ? await sr('account.move.line', [['move_id', 'in', mv.map((x) => x.id)], '|', '|', ['house_shipment_id', '!=', false], ['master_shipment_id', '!=', false], ['service_job_id', '!=', false]], ['move_id']) : []).map((l) => idOf(l.move_id)));
    const T = { out_invoice: 'Invoice', out_refund: 'Credit Note', in_invoice: 'Vendor Bill', in_refund: 'Vendor Refund' };
    const rows = mv.filter((x) => !linked.has(x.id)).map((x) => ({ doc: x.name, type: T[x.move_type], date: day(x.invoice_date), partner: label(x.partner_id), ref: x.ref || '', cur: label(x.currency_id), total: r2(x.amount_total), co: r2(Math.abs(n(x.amount_total_signed))) }));
    return ['Accounting-Entry Without Shipment', [['doc', 'Number'], ['type', 'Type'], ['date', 'Date'], ['partner', 'Partner'], ['ref', 'Reference'], ['cur', 'Currency'], ['total', 'Total'], ['co', 'Total (company)']], rows, ['co']];
  },
  'account.aged.partner.report.etl': async (w, p, ctx) => {
    const pay = (ctx && ctx.aged_report_type) === 'payable';
    const mv = await sr('account.move', [['move_type', 'in', pay ? ['in_invoice', 'in_refund'] : ['out_invoice', 'out_refund']], ['state', '=', 'posted'], ['amount_residual', '!=', 0], ['invoice_date', '<=', p[1]], ...anyOf('partner_id', w.partner_ids)], ['partner_id', 'invoice_date', 'invoice_date_due', 'amount_residual_signed']);
    const asOf = new Date(`${p[1]}T00:00:00`);
    const B = [['b0', 'Not due'], ['b1', '1-30'], ['b2', '31-60'], ['b3', '61-90'], ['b4', '91-120'], ['b5', 'Older']];
    const rows = group(mv, 'partner_id', (k) => ({ partner: label(mv.find((x) => x.partner_id === k).partner_id), b0: 0, b1: 0, b2: 0, b3: 0, b4: 0, b5: 0, total: 0 }), (g, x) => {
      const age = Math.floor((asOf - new Date(`${day(x.invoice_date_due || x.invoice_date)}T00:00:00`)) / 864e5);
      const k = age <= 0 ? 'b0' : age <= 30 ? 'b1' : age <= 60 ? 'b2' : age <= 90 ? 'b3' : age <= 120 ? 'b4' : 'b5';
      const a = Math.abs(n(x.amount_residual_signed)) * Math.sign(n(x.amount_residual_signed) || 1) * (pay ? -1 : 1);
      g[k] = r2(g[k] + a); g.total = r2(g.total + a);
    });
    return [pay ? 'Aged Payable' : 'Aged Receivable', [['partner', 'Partner'], ...B, ['total', 'Total']], rows, ['b0', 'b1', 'b2', 'b3', 'b4', 'b5', 'total']];
  },
  'carrier.invoice.outstanding.statement.report': async (w, p) => {
    const mv = await sr('account.move', [['move_type', '=', 'in_invoice'], ['state', '=', 'posted'], ['amount_residual', '>', 0], ...inRange('invoice_date', p), ...anyOf('partner_id', w.partner_ids)], ['name', 'ref', 'invoice_date', 'invoice_date_due', 'partner_id', 'currency_id', 'amount_total', 'amount_residual', 'amount_residual_signed']);
    const asOf = new Date();
    const rows = mv.map((x) => ({ vendor: label(x.partner_id), bill: x.name, ref: x.ref || '', date: day(x.invoice_date), due: day(x.invoice_date_due), days: Math.max(0, Math.floor((asOf - new Date(`${day(x.invoice_date_due || x.invoice_date)}T00:00:00`)) / 864e5)), cur: label(x.currency_id), total: r2(x.amount_total), open: r2(x.amount_residual), co: r2(Math.abs(n(x.amount_residual_signed))) }));
    return ['Pending Carrier Invoice Report (Outstanding)', [['vendor', 'Carrier / Vendor'], ['bill', 'Bill'], ['ref', 'Vendor Ref'], ['date', 'Date'], ['due', 'Due Date'], ['days', 'Days Overdue'], ['cur', 'Currency'], ['total', 'Total'], ['open', 'Outstanding'], ['co', 'Outstanding (company)']], rows, ['co']];
  },
};
for (const wm of ['etl.report.downloader.wizard', 'etl.account.downloader.wizard']) {
  if (!own(wm)) continue;
  button(wm, 'action_schedule_download_report', async (ids, kw, ctx) => {
    const w = await wizard(wm, ids);
    let key = ctx && ctx.model;
    if (!key && idOf(w.report_id) && own('ir.model')) key = ((await M('ir.model').findByPk(idOf(w.report_id), { raw: true })) || {}).model;
    if (!ETL[key]) throw err(422, 'Open this report from its ETL > Reporting menu.');
    const p = period(w, 'date_from', 'date_to');
    const [title, cols, rows, totals] = await ETL[key](w, p, ctx);
    return out('xlsx', title, `${p[0]} to ${p[1]}${w.report_type ? ` (${w.report_type})` : ''}`, cols, rows, totals || []);
  });
}

module.exports = { ETL, period };
