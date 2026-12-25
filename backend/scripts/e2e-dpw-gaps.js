// End-to-end check of the functions in src/odoo/dpw-gaps.js: dashboards,
// onboarding and vendor bill pages, e-mail, bulk update, BL upload, schedule
// import, supplementary quote, bank account, support ticket.
//   node scripts/e2e-dpw-gaps.js   (main backend on :5000)
// E-mail goes to a mail server inside this script, never to a real one.
process.env.ODOO_INSTANCE = 'dpw';
const net = require('net');
const XLSX = require('xlsx');

const BASE = process.env.CARGOFLO_API || 'http://[::1]:5000/api';
const inbox = [];
const sink = net.createServer((s) => {
  let data = false; let buf = ''; let mail = '';
  s.write('220 sink\r\n');
  s.on('error', () => {});
  s.on('data', (d) => {
    buf += d.toString('latin1');
    for (let i = buf.indexOf('\r\n'); i >= 0; i = buf.indexOf('\r\n')) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (data) { if (line === '.') { inbox.push(mail); mail = ''; data = false; s.write('250 ok\r\n'); } else mail += `${line}\n`; } else if (/^DATA/i.test(line)) { data = true; s.write('354 go\r\n'); } else if (/^QUIT/i.test(line)) { s.end('221 bye\r\n'); } else s.write('250 ok\r\n');
    }
  });
});

(async () => {
  await new Promise((r) => { sink.listen(0, '127.0.0.1', r); });
  const login = await (await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@cargoflo.com', password: 'Admin@123' }) })).json();
  const H = { Authorization: `Bearer ${login.data.accessToken}`, 'Content-Type': 'application/json' };
  const call = async (model, method, args = [], kwargs = {}) => {
    const j = await (await fetch(`${BASE}/odoo-dpw/call`, { method: 'POST', headers: H, body: JSON.stringify({ model, method, args, kwargs }) })).json();
    return j.success ? j.result : { ERR: j.message };
  };
  const get = async (path) => (await fetch(`${BASE}/odoo-dpw/${path}`, { headers: H })).json();
  // Public pages: no sign-in header.
  const pub = async (path, body) => { const r = await fetch(`${BASE}/odoo-dpw/public/${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}); return { status: r.status, ...(await r.json()) }; };
  const read1 = async (m, id, f) => (await call(m, 'read', [[id], f]))[0];
  let failed = 0;
  const ok = (label, cond, detail = '') => { if (!cond) failed += 1; console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${!cond && detail ? `  ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}` : ''}`); };
  const isXlsx = (r) => r && r.type === 'cf.download' && Buffer.from(r.download.content, 'base64').subarray(0, 2).toString() === 'PK';
  const trash = []; // [model, id], removed last first
  const keep = (m, id) => { if (id && !id.ERR) trash.push([m, id]); return id; };
  const HM = 'freight.house.shipment'; const QM = 'shipment.quote'; const CC = 'house.shipment.charge.cost';
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const PDF = Buffer.from('%PDF-1.4 test').toString('base64');
  const stamp = Date.now();

  try {
    // Menus.
    const menus = (await get('menus')).result;
    const named = (n) => menus.find((m) => m.name === n);
    for (const n of ['UN/LOCODE Locations', 'Warehouse/Depot', 'Invoice / Vendor Bill Report', 'Carrier Wise Invoice / TEUs Report', 'Tradeline Wise Carrier / TEUs / Invoice Report', 'Onboarding Dashboard', 'Users', 'Email Templates', 'Outgoing Mail Servers', 'Add a Bank Account', 'Payment Acquirers', 'Support Tickets']) ok(`menu ${n}`, named(n) && Array.isArray(named(n).parts) && named(n).parts[named(n).parts.length - 1] === n, named(n) || 'missing');
    const set = (await get('action/254')).result;
    ok('Accounting Settings opens the company', set && set.res_model === 'res.company' && !!(await read1('res.company', set.res_id, ['name'])).name, set);

    // Dashboards.
    for (const [k, words] of [['onboarding_dashboard', ['received']], ['quote_dashboard', ['user', 'lane']], ['shipment_dashboard', ['teu', 'volume', 'carrier', 'margin']], ['carrier_booking_dashboard', ['vessel', 'transporter', 'user']], ['sales_dashboard', ['target', 'gross margin', 'teu']]]) {
      const r = await get(`report/${k}`);
      const s = JSON.stringify(r.result || r).toLowerCase();
      ok(`dashboard ${k}`, r.success && words.every((w) => s.includes(w)), r.message || words.filter((w) => !s.includes(w)).join());
      const m = await get(`report/${k}?date_from=2001-01-01&date_to=2001-01-31`);
      ok(`dashboard ${k} for one period`, m.success, m.message);
    }
    const sd = (await get('report/shipment_dashboard')).result;
    const view = sd.tables.flatMap((t) => t.rows).find((r) => r.open && r.open.domain);
    const seen = view && await call(view.open.model, 'search', [view.open.domain], {});
    ok('dashboard View opens its records', Array.isArray(seen) && seen.length > 0, seen || 'no row to open');
    const [mid] = await call('freight.master.shipment', 'search', [[]], { limit: 1, order: 'id desc' });
    const mp = await call('freight.master.shipment', 'action_view_profitability', [[mid]]);
    const mr = mp.type === 'cf.report' ? await get(`report/${mp.kind}?res_id=${mp.params.res_id}`) : mp;
    ok('Master View Profitability', mr.success, mr);

    // Mail server: password never leaves, connection test, then our own inbox.
    const MS = 'ir.mail_server';
    const srv = keep(MS, await call(MS, 'create', [{ name: 'E2E sink', smtp_host: '127.0.0.1', smtp_port: sink.address().port, smtp_encryption: 'none', sequence: -1000, smtp_pass: 'not-a-secret-1' }]));
    const sr = await read1(MS, srv, ['smtp_pass']);
    ok('mail password is not returned', sr && sr.smtp_pass === '********', sr);
    const t1 = await call(MS, 'test_smtp_connection', [[srv]]);
    ok('Test Connection', t1.type === 'cf.notify', t1);
    if (t1.type !== 'cf.notify') throw new Error('the test mail server is not reachable: nothing will be mailed');

    // Onboarding: send, fill in, receive, apply.
    const partner = keep('res.partner', await call('res.partner', 'create', [{ name: `E2E Vendor ${stamp}`, email: 'vendor@example.test' }]));
    let r = await call('res.partner', 'action_send_customer_onboard_form', [[partner]]);
    ok('onboarding form is e-mailed', r.type === 'cf.notify' && inbox.length === 1 && /vendor@example\.test/.test(inbox[0]), r);
    const [form] = await call('partner.onboarding', 'search_read', [[['partner_id', '=', partner]]], { fields: ['access_url'], count: false });
    keep('partner.onboarding', form && form.id);
    const tok = String(form && form.access_url).split('/').pop();
    r = await pub(`onboarding/${tok}`);
    ok('onboarding page opens without sign-in', r.success && r.data.values.on_customer_email === 'vendor@example.test' && !r.data.received, r);
    ok('a wrong token is refused', (await pub(`onboarding/${'0'.repeat(48)}`)).status === 404);
    const values = { ...(r.data || {}).values, on_customer_address: '1 Test Street', on_customer_contact_name: 'Test Contact', on_customer_phone: '+971 4 000 0000', on_customer_authorized_signatory: 'Test Contact', on_customer_iban: `E2E${stamp}` };
    const sig = `data:image/png;base64,${PNG}`;
    ok('unsigned form is refused', (await pub(`onboarding/${tok}`, { values, accept: true })).status === 422);
    r = await pub(`onboarding/${tok}`, { values, accept: true, signature: sig });
    ok('onboarding form is received', r.success, r);
    ok('it can be sent once only', (await pub(`onboarding/${tok}`, { values, accept: true, signature: sig })).status === 409);
    r = await call('partner.onboarding', 'cf_apply_to_contact', [[form.id]]);
    const banks = await call('res.partner.bank', 'search', [[['acc_number', '=', values.on_customer_iban]]]);
    (Array.isArray(banks) ? banks : []).forEach((b) => keep('res.partner.bank', b));
    ok('details go onto the contact', r.type === 'cf.notify' && banks.length === 1, r);

    // A shipment to work on.
    const [src] = await call(HM, 'search', [[]], { limit: 1, order: 'id desc' });
    const h = keep(HM, await call(HM, 'copy', [src]));
    ok('test shipment', Number.isInteger(h), h);
    const fx = await require('./lib/dpw-fixture')(call);
    const [any] = await call(CC, 'search_read', [], { domain: [['product_id', '!=', false]], fields: ['product_id'], limit: 1, count: false });
    const basisModel = (await call(CC, 'fields_get', [])).measurement_basis_id.relation;
    const [basis] = await call(basisModel, 'search', [[]], { limit: 1 });
    const charge = keep(CC, await call(CC, 'create', [{ house_shipment_id: h, product_id: any && any.product_id[0], charge_description: 'E2E Trucking', measurement_basis_id: basis, partner_id: partner, quantity: 2, amount_rate: 150, amount_currency_id: fx.cur, amount_conversion_rate: 1, property_account_id: fx.acc.expense, status: 'no' }]));

    ok('test cost charge', Number.isInteger(charge), charge);

    // Vendor bill request.
    const VR = 'vendor.invoice.request';
    r = await call(CC, 'action_vendor_invoice_request_from_charges', [[charge]]);
    const req = keep(VR, r.res_id);
    ok('Vendor Bill Request is created', !!req, r);
    const { url } = (await read1(VR, req, ['url'])) || {};
    const vt = String(url).split('/').pop();
    let n = inbox.length;
    r = await call(VR, 'cf_send_link', [[req]]);
    ok('Send Link asks with the vendor address', r.type === 'cf.input' && r.input.value === 'vendor@example.test', r);
    r = await call(VR, 'cf_send_link', [[req]], { value: 'vendor@example.test' });
    ok('upload link is e-mailed', r.type === 'cf.notify' && inbox.length === n + 1, r);
    r = await pub(`vendor-bill/${vt}`);
    ok('vendor page shows the charge, not our rate', r.success && r.data.lines.length === 1 && !/150/.test(JSON.stringify(r.data.lines)), r);
    const bill = { bill_number: `E2E-${stamp}`, bill_date: '2026-12-01', file: { name: 'bill.pdf', content: PDF }, lines: [{ charge_id: charge, quantity: 2, rate: 150 }] };
    ok('a file that is not a PDF or image is refused', (await pub(`vendor-bill/${vt}`, { ...bill, file: { name: 'x.pdf', content: Buffer.from('MZ program').toString('base64') } })).status === 422);
    ok("another request's charge is refused", (await pub(`vendor-bill/${vt}`, { ...bill, lines: [{ charge_id: 1, quantity: 1, rate: 1 }] })).status === 422);
    r = await pub(`vendor-bill/${vt}`, bill);
    ok('vendor submits the bill', r.success && r.data.status === 'approval_pending', r);
    r = await call(VR, 'action_approve', [[req]]);
    const vr = await read1(VR, req, ['status', 'bill_ids']);
    const mv = vr && vr.bill_ids && vr.bill_ids[0] ? await read1('account.move', vr.bill_ids[0], ['move_type', 'amount_untaxed', 'ref', 'state']) : {};
    if (vr && vr.bill_ids) vr.bill_ids.forEach((b) => keep('account.move', b));
    ok('approval makes the vendor bill of 300', vr && vr.status === 'approved' && mv.move_type === 'in_invoice' && Number(mv.amount_untaxed) === 300 && mv.ref === bill.bill_number, r.ERR || { vr, mv });

    // Pro forma: Send by Email mails the PDF and marks it sent.
    const RC = 'house.shipment.charge.revenue';
    const rev = keep(RC, await call(RC, 'create', [{ house_shipment_id: h, product_id: any && any.product_id[0], charge_description: 'E2E Freight', measurement_basis_id: basis, partner_id: partner, quantity: 1, amount_rate: 500, amount_currency_id: fx.cur, amount_conversion_rate: 1, property_account_id: fx.acc.income, status: 'no' }]));
    const PF = 'pro.forma.invoice';
    r = await call(RC, 'action_create_pro_forma_invoice', [[rev]]);
    const pf = keep(PF, r.res_id);
    n = inbox.length;
    const pa0 = await call(PF, 'action_send_by_email', [[pf]]);
    r = await call(PF, 'cf_send_proforma', [[pf]], { value: 'buyer@example.test' });
    ok('pro forma Send by Email', pa0.type === 'cf.input' && r.type === 'cf.notify' && inbox.length === n + 1 && /application\/pdf/.test(inbox[n]) && (await read1(PF, pf, ['state'])).state === 'sent', r);

    // Job cost sheet: PDF and e-mail.
    for (const [m, id, t] of [[HM, h, 9004], ['freight.master.shipment', mid, 9005]]) {
      const p = await fetch(`${BASE}/odoo-dpw/print/${t}?res_id=${id}`, { headers: H });
      ok(`Job Cost Sheet (PDF) ${m}`, p.ok && Buffer.from(await p.arrayBuffer()).subarray(0, 5).toString() === '%PDF-', String(p.status));
    }
    const binds = (await get(`bindings?model=${HM}`)).result.map((b) => b.method);
    for (const b of ['action_send_jobcost_sheet', 'cf_sync_mbl', 'action_open_bulk_shipment_update_wizard']) ok(`House Action menu has ${b}`, binds.includes(b), binds.join());
    n = inbox.length;
    r = await call(HM, 'cf_send_jobcost', [[h]], { value: 'accounts@example.test' });
    ok('Send Job Cost Sheet attaches the PDF', r.type === 'cf.notify' && inbox.length === n + 1 && /application\/pdf/.test(inbox[n]), r);

    // MBL number, bulk update, BL upload.
    await call(HM, 'write', [[h], { etl_carrier_reference_number: 'E2EMBL1', hbl_number: `E2EBL${stamp}` }]);
    r = await call(HM, 'cf_sync_mbl', [[h]]);
    ok('Sycn MBL number', (await read1(HM, h, ['carrier_booking_reference_number'])).carrier_booking_reference_number === 'E2EMBL1', r);
    const w = await call(HM, 'action_open_bulk_shipment_update_wizard', [[h]]);
    const field = (w.fields || []).find((f) => !f.line && f.type === 'char' && f.name !== 'hbl_number');
    ok('Bulk Update offers fields', w.type === 'cf.bulk' && !!field, w);
    if (field) {
      r = await call(HM, 'cf_bulk_update', [[h]], { value: { values: { [field.key]: 'E2E BULK' } } });
      ok('Bulk Update writes', (await read1(HM, h, [field.name]))[field.name] === 'E2E BULK', r);
      r = await call(HM, 'cf_bulk_update', [[h]], { value: { mode: 'template', keys: [field.key] } });
      ok('Bulk Update template', isXlsx(r), r);
      if (isXlsx(r)) {
        const wb = XLSX.read(r.download.content, { type: 'base64' });
        const ws = wb.Sheets[wb.SheetNames[0]]; ws.B2 = { t: 's', v: 'E2E SHEET' };
        r = await call(HM, 'cf_bulk_update', [[h]], { value: { mode: 'excel', file: XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }), filename: 'e2e.xlsx' } });
        ok('Bulk Update from Excel', (await read1(HM, h, [field.name]))[field.name] === 'E2E SHEET', r);
      }
    }
    r = await call(HM, 'cf_bl_upload', [[]]);
    const up = r.res_model === 'house.bl.upload' ? await call('house.bl.upload', 'create', [{ hbl_number: `E2EBL${stamp}`, bl_file: PDF, bl_file_name: 'bl.pdf' }]) : null;
    r = up ? await call('house.bl.upload', 'action_upload_bl', [[up]]) : r;
    const docs = await call('freight.house.shipment.document', 'search', [[['shipment_id', '=', h], ['document_file_name', '=', 'bl.pdf']]]);
    ok('BL Upload files the BL on its shipment', r.res_id === h && docs.length === 1, r);
    r = await call(HM, 'action_house_report_multi_download', [[h]]);
    ok('print several bills of lading', r.type === 'cf.downloads' && r.files.length === 1, r);

    // Supplementary quote.
    const [q] = await call(QM, 'search', [[['state', 'not in', ['draft', 'cancel', 'reject', 'expire']], ['is_supplementary', '=', false]]], { limit: 1 });
    r = q ? await call(QM, 'action_create_supplementary_quote', [[q]]) : { ERR: 'no quote under way' };
    keep(QM, r.res_id);
    const sq = r.res_id && await read1(QM, r.res_id, ['name', 'is_supplementary', 'original_quote_id']);
    ok('Supplementary Quote', sq && sq.is_supplementary && sq.original_quote_id[0] === q && /-S\d+$/.test(sq.name), sq || r);

    // Sailing schedules.
    const FS = 'freight.schedule';
    ok('schedule template', isXlsx(await call(FS, 'cf_schedule_template', [[]])));
    const [s0] = await call(FS, 'search_read', [], { domain: [['carrier_id', '!=', false], ['origin_port_id', '!=', false], ['destination_port_id', '!=', false]], fields: ['carrier_id', 'origin_port_id', 'destination_port_id'], limit: 1, count: false });
    const code = async (m, id) => { const x = await read1(m, id, []); return x.scac_code || x.code || x.name; };
    const F = await call(FS, 'fields_get', []);
    const pick = async (k) => { const m = F[k].relation; const id = s0 ? s0[k][0] : (await call(m, 'search', [[]], { limit: 1 }))[0]; return code(m, id); };
    const line = { Carrier: await pick('carrier_id'), 'Voyage Number': `E2E${stamp}`, 'Origin Port': await pick('origin_port_id'), 'Destination Port': await pick('destination_port_id'), ETD: '2027-01-15 08:00', ETA: '2027-02-05 18:00' };
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([line]), 'S');
    r = await call(FS, 'cf_import_schedules_file', [[]], { value: XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) });
    const made = await call(FS, 'search', [[['voyage_number', '=', `E2E${stamp}`]]]);
    (Array.isArray(made) ? made : []).forEach((x) => keep(FS, x));
    ok('Import Schedules', made.length === 1, r);

    // E-mail template in the Action menu.
    const [mt] = await call('mail.template', 'search', [[['model', '=', HM]]], { limit: 1 });
    await call('mail.template', 'create_action', [[mt]]);
    const tb = (await get(`bindings?model=${HM}`)).result.find((b) => b.method === 'cf_mail_template');
    n = inbox.length;
    r = tb ? await call(HM, 'cf_mail_template', [[h]], { value: 'a@example.test', context: tb.context }) : {};
    ok('e-mail template from the Action menu', r.type === 'cf.notify' && inbox.length === n + 1, r);
    await call('mail.template', 'unlink_action', [[mt]]);

    // Bank account, acquirer, support ticket.
    const BW = 'account.setup.bank.manual.config';
    const bw = keep(BW, await call(BW, 'create', [{ acc_number: `E2EACC${stamp}`, new_journal_name: `E2E Bank ${stamp}` }]));
    r = await call(BW, 'validate', [[bw]]);
    const j = r.res_id && await read1('account.journal', r.res_id, ['type', 'bank_account_id', 'default_account_id']);
    if (j) { keep('account.account', j.default_account_id[0]); keep('res.partner.bank', j.bank_account_id && j.bank_account_id[0]); keep('account.journal', r.res_id); }
    ok('Add a Bank Account makes the journal', j && j.type === 'bank' && !!j.bank_account_id, r);
    const [pa] = await call('payment.acquirer', 'search', [[]], { limit: 1 });
    r = await call('payment.acquirer', 'button_immediate_install', [[pa]]);
    ok('Payment Acquirers says it is not connected', /merchant account/.test(r.ERR || ''), r);
    const tk = keep('support.ticket', await call('support.ticket', 'create', [{ name: 'E2E ticket', description: 'x' }]));
    await call('support.ticket', 'action_solve', [[tk]]);
    ok('Support Ticket', (await read1('support.ticket', tk, ['state'])).state === 'solved', tk);

    // Contacts: Add Custom Filter operators.
    const c1 = await call('res.partner', 'search', [[['name', 'ilike', `E2E Vendor ${stamp}`]]]);
    const c2 = await call('res.partner', 'search', [['|', ['name', '=', `E2E Vendor ${stamp}`], ['email', '=', 'nobody@example.test']]]);
    const c3 = await call('res.partner', 'search', [[['name', 'ilike', String(stamp)], ['name', 'not ilike', 'Vendor']]]);
    ok('contact filters: or, does not contain', c1.length === 1 && c2.length === 1 && c3.length === 0, { c1, c2, c3 });
  } catch (e) { failed += 1; console.log('FAIL  stopped:', e.stack); } finally {
    // A posted entry cannot be deleted through the API: this script's own bills
    // go from the tables, by id.
    const { sequelize } = require('../src/config/database');
    const { MODELS } = require('../src/odoo/registry');
    for (const [, id] of trash.filter(([m]) => m === 'account.move')) {
      await MODELS['account.move.line'].destroy({ where: { move_id: id } });
      await MODELS['account.move'].destroy({ where: { id } });
    }
    await sequelize.close();
    for (const [m, id] of trash.filter(([x]) => x !== 'account.move').reverse()) { const r = await call(m, 'unlink', [[id]]); if (r && r.ERR) console.log(`left over: ${m} ${id}: ${r.ERR}`); }
    sink.close();
  }
  console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
  process.exit(failed ? 1 : 0);
})();
