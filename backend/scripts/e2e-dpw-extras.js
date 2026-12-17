// Smoke test for the DP World clone's added functions: CMR / Packing List /
// FCR printouts, report wizards, ETL import round trip, accounting and quote
// buttons.   node scripts/e2e-dpw-extras.js   (main backend on :5000)
const BASE = process.env.CARGOFLO_API || 'http://[::1]:5000/api';
const XLSX = require('xlsx');

(async () => {
  const login = await (await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@cargoflo.com', password: 'Admin@123' }) })).json();
  const H = { Authorization: `Bearer ${login.data.accessToken}`, 'Content-Type': 'application/json' };
  const call = async (model, method, args = [], kwargs = {}) => {
    const j = await (await fetch(`${BASE}/odoo-dpw/call`, { method: 'POST', headers: H, body: JSON.stringify({ model, method, args, kwargs }) })).json();
    return j.success ? j.result : { ERR: j.message };
  };
  let failed = 0;
  const ok = (label, cond, detail = '') => { if (!cond) failed += 1; console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`); };
  const isFile = (r, ext) => r && r.type === 'cf.download' && r.download && r.download.filename.endsWith(ext) && r.download.content.length > 100;
  const y = new Date().getFullYear();
  const from = `${y - 2}-01-01`;
  const to = `${y}-12-31`;

  // Printouts the instance has no layout for.
  const [hid] = await call('freight.house.shipment', 'search', [[]], { limit: 1, order: 'id desc' });
  const tpl = (await (await fetch(`${BASE}/odoo-dpw/print/templates?model=freight.house.shipment`, { headers: H })).json()).result || [];
  for (const id of [9001, 9002, 9003]) {
    const t = tpl.find((x) => x.id === id);
    const r = await fetch(`${BASE}/odoo-dpw/print/${id}?res_id=${hid}`, { headers: H });
    const b = Buffer.from(await r.arrayBuffer());
    ok(`print ${t ? t.name : id}`, !!t && r.ok && b.slice(0, 5).toString() === '%PDF-', `${b.length} bytes`);
  }

  // Report wizards.
  const W = [
    ['shipper.shipment.report', 'print_xlsx_report', {}], ['customer.wise.shipment.report', 'print_xlsx_report', {}], ['customer.volume.report', 'print_xlsx_report', {}],
    ['customer.status.report', 'print_report_xlsx', {}], ['invoice.charge.report', 'print_xlsx', {}], ['invoice.charge.report', 'print_csv', {}],
    ['invoice.vendor.bill.report', 'action_xlsx', { report_type: 'vendor_bill', report_basis: 'document' }], ['invoice.vendor.bill.report', 'action_xlsx', { report_type: 'proforma', report_basis: 'document' }],
    ['chargewise.estimated.actual.report', 'generate_report_xlsx', {}], ['charges.wise.quotation.report.wizard', 'action_generate_report', {}],
    ['wiz.sales.agent.report', 'print_xls', { quote_status: 'draft' }], ['wiz.sales.agent.report', 'print_pdf', { quote_status: 'draft' }], ['customer.visit.report', 'print_report_xlsx', {}], ['customer.visit.report', 'print_report_pdf', {}],
    ['opportunity.detail.report', 'print_xlsx', {}], ['charge.wise.cost.report', 'action_prepare_report', { period_filter: 'custom', start_date: from, end_date: to, report_date_type: 'shipment_date', group_condition_date: 'month' }],
  ];
  for (const [m, b, extra] of W) {
    const wid = await call(m, 'create', [{ from_date: from, to_date: to, ...extra }]);
    const r = wid.ERR ? wid : await call(m, b, [[wid]]);
    ok(`report ${m}.${b}`, isFile(r, b.includes('pdf') ? '.pdf' : (b.includes('csv') ? '.csv' : '.xlsx')), r && r.ERR);
  }
  for (const key of ['operation.carrier.shipment.report', 'customer.wise.billing.report', 'salesperson.teus.etl.report', 'shipment.profitability.report', 'operation.tradeline.shipment.report', 'shipment.without.container.number.report', 'shipment.without.cost.charges.report', 'shipment.without.revenue.charges.report', 'accounting.without.shipment.report']) {
    const wid = await call('etl.report.downloader.wizard', 'create', [{ period_filter: 'custom', date_from: from, date_to: to, report_type: 'detail' }]);
    const r = await call('etl.report.downloader.wizard', 'action_schedule_download_report', [[wid]], { context: { model: key } });
    ok(`ETL report ${key}`, isFile(r, '.xlsx'), r && r.ERR);
  }
  for (const [key, ctx] of [['account.aged.partner.report.etl', { aged_report_type: 'receivable' }], ['account.aged.partner.report.etl', { aged_report_type: 'payable' }], ['carrier.invoice.outstanding.statement.report', {}]]) {
    const wid = await call('etl.account.downloader.wizard', 'create', [{ period_filter: 'custom', date_from: from, date_to: to }]);
    const r = await call('etl.account.downloader.wizard', 'action_schedule_download_report', [[wid]], { context: { model: key, ...ctx } });
    ok(`ETL account report ${key} ${ctx.aged_report_type || ''}`, isFile(r, '.xlsx'), r && r.ERR);
  }

  // ETL import round trip on the "HAZ Class" template.
  const [mapper] = await call('etl.model.mapper', 'search', [[['name', '=', 'HAZ Class']]], { limit: 1 });
  const t = await call('etl.model.mapper', 'download_template_file', [[mapper]]);
  ok('ETL template download', isFile(t, '.xlsx'), t && t.ERR);
  const wb = XLSX.read(Buffer.from(t.download.content, 'base64'), { type: 'buffer' });
  const head = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 })[0];
  const stamp = `E2E-QA-${Date.now()}`;
  const [cls] = await call('haz.sub.class.code', 'search', [[]], { limit: 1 });
  const clsName = cls ? (await call('haz.sub.class.code', 'read', [[cls], ['display_name']]))[0].display_name : '';
  const rowv = head.map((h) => (/identifier/i.test(h) ? stamp : (/^name$/i.test(h) ? `${stamp} name` : (/class/i.test(h) ? clsName : ''))));
  const out = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(out, XLSX.utils.aoa_to_sheet([head, rowv]), wb.SheetNames[0]);
  const imp = await call('etl.data.importer', 'create', [{ model_mapper_id: mapper, import_file: XLSX.write(out, { type: 'base64', bookType: 'xlsx' }), import_filename: 'haz.xlsx', chunk_size: 100, discrepancy_operation: 'skip_row' }]);
  const st = async () => (await call('etl.data.importer', 'read', [[imp], ['state']]))[0].state;
  const s1 = await call('etl.data.importer', 'action_process_excel_file', [[imp]]);
  ok('ETL process & validate file', s1 && !s1.ERR && (await st()) === 'chunk_created', s1 && (s1.ERR || s1.message));
  const s2 = await call('etl.data.importer', 'action_generate_chunks_data', [[imp]]);
  ok('ETL process data', s2 && !s2.ERR && (await st()) === 'in_process', s2 && (s2.ERR || s2.message));
  const s3 = await call('etl.data.importer', 'action_start_data_processing', [[imp]]);
  const made = await call('haz.sub.class', 'search', [[['name', '=', `${stamp} name`]]]);
  ok('ETL import creates the record', s3 && !s3.ERR && made.length === 1 && (await st()) === 'done', s3 && (s3.ERR || s3.message));
  const s4 = await call('etl.data.importer', 'revoke_imported_data', [[imp]]);
  const gone = await call('haz.sub.class', 'search', [[['name', '=', `${stamp} name`]]]);
  ok('ETL revoke removes it', s4 && !s4.ERR && gone.length === 0, s4 && (s4.ERR || s4.message));

  // Accounting and quote buttons.
  const [bill] = await call('account.move', 'search', [[['move_type', '=', 'in_invoice'], ['state', '=', 'posted']]], { limit: 1 });
  if (bill) { const r = await call('account.move', 'action_debit_reverse', [[bill]]); ok('Add Credit Note opens the reversal', r && r.res_model === 'account.move.reversal', r && r.ERR); }
  let [cq] = await call('shipment.quote', 'search', [[['state', 'in', ['cancel', 'expire', 'reject']]]], { limit: 1 });
  if (!cq) {
    // No cancelled quote yet: cancel one of the QA run's own test quotes.
    const [tq] = await call('shipment.quote', 'search', [[['state', '=', 'draft'], ['client_id.name', 'ilike', 'E2E-QA']]], { limit: 1, order: 'id desc' });
    if (tq && !(await call('shipment.quote', 'write', [[tq], { state: 'cancel' }])).ERR) cq = tq;
  }
  ok('a cancelled quote to revise', !!cq);
  if (cq) {
    const r = await call('shipment.quote', 'action_create_revised_quote', [[cq]]);
    const nq = r && r.res_id ? (await call('shipment.quote', 'read', [[r.res_id], ['name', 'cancelled_quote_id', 'state']]))[0] : null;
    ok('Revise Quote links the new quote', nq && nq.cancelled_quote_id && nq.cancelled_quote_id[0] === cq && nq.state === 'draft', nq ? nq.name : (r && r.ERR));
  }
  const xa = await fetch(`${BASE}/odoo-dpw/action/account.action_move_line_select`, { headers: H });
  ok('type="action" button by XML id', xa.ok);
  const ja = await fetch(`${BASE}/odoo-dpw/action/87`, { headers: H });
  ok('Country > Cities action', ja.ok);

  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('SCRIPT ERROR', e.message); process.exit(2); });
