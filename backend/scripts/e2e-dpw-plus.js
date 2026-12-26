// The advanced features of the event logistics ERP: workflow bar, alerts, air
// waybills and CASS, transshipment, sharing, CFS, credit control, WIP,
// inter-branch and non-job entries, local tax, e-invoices, connections,
// webhooks, the open API, document reader, privacy and the customer portal.
//   node scripts/e2e-dpw-plus.js   (main backend on :5000)
// Works in a company of its own; other systems and the mail server are inside
// this script. Everything made is removed.
process.env.ODOO_INSTANCE = 'dpw';
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const http = require('http');
const net = require('net');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const XLSX = require('xlsx');
const { Op } = require('sequelize');

const BASE = process.env.CARGOFLO_API || 'http://[::1]:5000/api';
const HM = 'freight.house.shipment'; const MM = 'freight.master.shipment'; const QM = 'shipment.quote'; const OPP = 'crm.prospect.opportunity'; const MOVE = 'account.move'; const AW = 'air.waybill'; const ED = 'einvoice.document'; const HE = 'freight.house.shipment.event';
const inbox = [];
const sink = net.createServer((s) => {
  let data = false; let buf = ''; let mail = '';
  s.write('220 sink\r\n'); s.on('error', () => {});
  s.on('data', (d) => { buf += d.toString('latin1'); for (let i = buf.indexOf('\r\n'); i >= 0; i = buf.indexOf('\r\n')) { const line = buf.slice(0, i); buf = buf.slice(i + 2); if (data) { if (line === '.') { inbox.push(mail); mail = ''; data = false; s.write('250 ok\r\n'); } else mail += `${line}\n`; } else if (/^DATA/i.test(line)) { data = true; s.write('354 go\r\n'); } else if (/^QUIT/i.test(line)) { s.end('221 bye\r\n'); } else s.write('250 ok\r\n'); } });
});
// The other systems: they note what arrives and answer as told.
const got = []; let answer = [200, '{}'];
const other = http.createServer((q, s) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { got.push({ url: q.url, headers: q.headers, body: b }); s.writeHead(answer[0], { 'content-type': 'application/json' }); s.end(answer[1]); }); });

(async () => {
  await new Promise((r) => { sink.listen(0, '127.0.0.1', r); });
  await new Promise((r) => { other.listen(0, '127.0.0.1', r); });
  const THEM = `http://127.0.0.1:${other.address().port}`;
  const { User, UserGroup, PermissionGroup, Organization } = require('../src/models');
  const { sequelize } = require('../src/config/database');
  sequelize.options.logging = false;
  const { MODELS } = require('../src/odoo/registry');
  require('../src/odoo/methods'); // loads the modules in the server's order
  const login = await (await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@cargoflo.com', password: 'Admin@123' }) })).json();
  const token = { admin: login.data.accessToken };
  const web = async (who, path, body, method) => { const r = await fetch(`${BASE}${path}`, { signal: AbortSignal.timeout(60000), method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(who ? { Authorization: `Bearer ${token[who] || who}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
  const as = (who) => async (model, method, args = [], kwargs = {}) => { const j = await web(who, '/odoo-dpw/call', { model, method, args, kwargs }); return j.success ? j.result : { ERR: j.message || 'failed', status: j.status }; };
  const call = as('admin');
  const read1 = async (m, id, f) => { const r = await call(m, 'read', [[id], f]); return (Array.isArray(r) && r[0]) || {}; };
  const first = async (m, domain) => { const r = await call(m, 'search', [domain], { limit: 1 }); return Array.isArray(r) && r.length ? r[0] : false; };
  const report = async (kind, q = '') => { const r = await web('admin', `/odoo-dpw/report/${kind}?x=1${q}`); return r.result || { ERR: r.message, rows: [], tables: [] }; };
  let failed = 0; let passed = 0;
  const ok = (label, cond, detail = '') => { if (cond) passed += 1; else failed += 1; console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${!cond ? `  ${typeof detail === 'string' ? detail : (JSON.stringify(detail) || '').slice(0, 700)}` : ''}`); return !!cond; };
  const need = (label, cond, detail) => { if (!ok(label, cond, detail)) throw new Error(`cannot go on after: ${label}`); };
  const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.02;
  const says = (r, re) => r && r.ERR && re.test(r.ERR);
  const trash = [];
  const keep = (m, id) => { if (id && !id.ERR && !trash.some(([a, b]) => a === m && b === id)) trash.push([m, id]); return id; };
  const make = async (m, v) => { const id = await call(m, 'create', [v]); if (!id || id.ERR) throw new Error(`create ${m}: ${JSON.stringify(id)}`); return keep(m, id); };
  const stamp = Date.now();
  const iso = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
  const today = iso(0);
  const users = {};
  let CO = null; let CO2 = null; let settings = null;
  const since = {};
  for (const m of ['integration.message', 'audit.log']) if (MODELS[m]) since[m] = (await MODELS[m].max('id')) || 0;

  try {
    // A company of its own, in India.
    const IN = await first('res.country', [['code', '=', 'IN']]); const AE = await first('res.country', [['code', '=', 'AE']]);
    const cur = await first('res.currency', [['name', '=', 'USD']]);
    const p0 = await make('res.partner', { name: `E2E Plus HQ ${stamp}`, is_company: true });
    const company = (name, more) => make('res.company', { name, partner_id: p0, currency_id: cur, country_id: IN, street: '1 Port Road', city: 'Chennai', zip: '600001', ...more });
    CO = await company(`E2E Plus ${stamp}`, { vat: '33AAACE1234F1Z5', iata_agent_code: '1234567' });
    CO2 = await company(`E2E Branch ${stamp}`, {});
    const accts = {};
    for (const c of [CO, CO2]) for (const [k, code, type] of [['rec', '1100', 1], ['pay', '2100', 2], ['bank', '1000', 3], ['ca', '1300', 5], ['cl', '2300', 9], ['inc', '4000', 13], ['exp', '5000', 17]]) accts[`${k}${c === CO ? '' : '2'}`] = await make('account.account', { name: `E2E ${k}`, code: `${code}${c}`, user_type_id: type, company_id: c, reconcile: type < 3 });
    const j = {};
    for (const c of [CO, CO2]) for (const [k, type, a] of [['sale', 'sale', 'inc'], ['buy', 'purchase', 'exp'], ['gen', 'general', null], ['bank', 'bank', 'bank']]) j[`${k}${c === CO ? '' : '2'}`] = await make('account.journal', { name: `E2E ${k}`, code: `${k.slice(0, 2).toUpperCase()}${c}`, type, company_id: c, ...(a ? { default_account_id: accts[`${a}${c === CO ? '' : '2'}`] } : {}) });
    settings = await read1('advanced.settings', 1);
    const set = (v) => call('advanced.settings', 'write', [[1], v]);
    const party = (name, more = {}) => make('res.partner', { name: `${name} ${stamp}`, is_company: true, street: '5 Hall Street', city: 'Chennai', zip: '600002', country_id: IN, email: `${name.replace(/\W/g, '')}@example.test`.toLowerCase(), property_account_receivable_id: accts.rec, property_account_payable_id: accts.pay, ...more });
    const client = await party('E2E Plus Client', { vat: '29AAACE1234F1Z3' });
    const agent = await party('E2E Plus Consignee', { country_id: AE, city: 'Dubai' });
    const vendor = await party('E2E Plus Vendor', { vat: '33AAACV1234F1Z5' });
    const product = await first('product.product', []);
    const air = await first('transport.mode', [['name', '=', 'Air Freight']]);
    const port = async (code, mode) => first('freight.port', [['code', '=', code], ...(mode ? [['transport_mode_id', '=', mode]] : [])]);
    const [DXB, SIN] = [await port('DXB', air), await port('SIN', air)];
    const LHR = await port('LHR', air) || await first('freight.port', [['transport_mode_id', '=', air], ['id', 'not in', [DXB, SIN]]]);
    const uid = ((await call(QM, 'default_get', [null])).user_id || [])[0] || await first('res.users', []);
    const hd = await call(HM, 'default_get', [null]);
    const job = (v = {}) => ({ ...hd, client_id: client, shipper_id: client, consignee_id: agent, company_id: CO, user_id: uid, sales_agent_id: uid, shipment_date: today, service_mode_id: hd.service_mode_id || 1, transport_mode_id: air, shipment_type_id: 1, hbl_number_type: 'free_hand', origin_port_un_location_id: DXB, destination_port_un_location_id: SIN, state: 'created', gross_weight_unit: 200, pack_unit: 4, volume_unit: 1, commodity: 'Exhibition stands', etd_time: `${today} 10:00:00`, eta_time: `${iso(5)} 10:00:00`, ...v });
    for (const role of ['Operations Executive', 'Finance Executive', 'Finance Manager', 'Customer Portal User']) {
      const email = `e2e-plus-${role.toLowerCase().replace(/ /g, '-')}-${stamp}@example.test`;
      const g = await PermissionGroup.findOne({ where: { fullName: `Role / ${role}` } });
      const admin = await User.findOne({ where: { email: 'admin@cargoflo.com' }, raw: true });
      users[role] = await User.create({ name: `E2E ${role}`, email, password: crypto.randomBytes(24).toString('hex'), role: 'user', status: 'active', companyId: admin.companyId });
      await UserGroup.create({ userId: users[role].id, groupId: g.id });
      token[role] = jwt.sign({ id: users[role].id, email, role: 'user' }, process.env.JWT_SECRET, { expiresIn: '1h' });
    }
    const [ops, fin, finM] = ['Operations Executive', 'Finance Executive', 'Finance Manager'].map(as);
    let r;

    // ── CRM: stages follow each other, outcome, customer from a lead ─────────
    const prospect = await make('crm.prospect', { name: `E2E Plus Prospect ${stamp}`, street1: 'Hall 1', street2: 'Expo', country_id: AE, company_id: CO });
    const lead = await make('crm.prospect.lead', { name: `E2E Plus Lead ${stamp}`, date: today, prospect_id: prospect, user_id: uid, stage_id: 1, company_id: CO });
    r = await call('crm.prospect.lead', 'cf_set_stage', [[lead]], { value: 6 });
    ok('a lead does not jump from Unverified to Closed', says(r, /does not follow/), r);
    r = await call('crm.prospect.lead', 'cf_create_customer', [[lead]]);
    const made = r && r.res_id; if (made) keep('res.partner', made);
    ok('a customer is made from the lead', !!made, r);
    const opp = await make(OPP, { name: `E2E Plus Opportunity ${stamp}`, date: today, lead_id: lead, prospect_id: prospect, partner_id: client, user_id: uid, company_id: CO, stage_id: 2 });
    ok('losing an opportunity needs a reason', says(await call(OPP, 'cf_lost_because', [[opp]], { value: ' ' }), /why/i));
    r = await call(OPP, 'cf_won', [[opp]]);
    ok('an opportunity is won', r === true && (await read1(OPP, opp, ['outcome'])).outcome === 'won', r);

    // ── Tariff bands and carrier charges ─────────────────────────────────────
    const airline = await make('freight.carrier', { name: `E2E Air ${stamp}`, transport_mode_id: air, airline_prefix: '999' });
    await call('freight.carrier', 'write', [[airline], { partner_id: vendor }]);
    const cc = await make('carrier.charge', { name: 'Fuel surcharge', carrier_id: airline, product_id: product, side: 'cost', basis: 'gross', rate: 0.5, min_amount: 20, currency_id: cur });
    ok('carrier charge kept', !!cc);

    // ── House and master by air, the stock, the waybills ─────────────────────
    const house = await make(HM, job({ hbl_number: `E2EH${String(stamp).slice(-8)}` }));
    need('air shipment', !!house);
    const pend = await read1(HM, house, ['billing_stage', 'co2_kg', 'mode_type']);
    ok('emissions are estimated from the distance', Number(pend.co2_kg) > 0, pend);
    ok('billing stage: nothing charged yet', pend.billing_stage === 'none', pend);
    const md = await call(MM, 'default_get', [null]);
    const master = await make(MM, { ...md, company_id: CO, user_id: uid, sales_agent_id: uid, shipment_date: today, transport_mode_id: air, shipment_type_id: 1, shipping_line_id: airline, origin_port_un_location_id: DXB, destination_port_un_location_id: SIN, etd_time: `${today} 10:00:00`, eta_time: `${iso(5)} 10:00:00`, awb_consignee_id: agent, state: 'draft' });
    r = await call(HM, 'write', [[house], { parent_id: master }]);
    ok('house joins the master', r === true, r);
    const mc = await call('master.shipment.charge.cost', 'search_read', [[['master_shipment_id', '=', master]]], { fields: ['carrier_charge_id', 'total_amount'], count: false });
    ok('the carrier\'s own charge is on the master', Array.isArray(mc) && mc.some((c) => c.carrier_charge_id && near(c.total_amount, 100)), mc);
    ok('a wrong check digit is refused', says(await call(MM, 'write', [[master], { awb_number: '999-12345678' }]), /check digit/));
    const stock = await make('mawb.stock', { home_airport_id: DXB, awb_serial_no: String(stamp).slice(-7), airline_id: airline, count: 5, state: 'draft' });
    await call('mawb.stock', 'action_save_mawb_stock', [[stock]]);
    const numbers = await call('mawb.stock.line', 'search_read', [[['mawb_stock_id', '=', stock]]], { fields: ['mawb_number', 'status'], order: 'id asc', count: false });
    need('stock of 5 numbers with check digits', Array.isArray(numbers) && numbers.length === 5 && numbers.every((x) => { const d = x.mawb_number.replace(/\D/g, ''); return Number(d.slice(3, 10)) % 7 === Number(d[10]); }), numbers);
    await call('mawb.stock', 'write', [[stock], { give_company_id: CO2, give_count: 2 }]);
    r = await call('mawb.stock', 'cf_allocate', [[stock]]);
    ok('two numbers go to the branch', !r.ERR, r);
    r = await call('mawb.stock', 'cf_void_number', [[stock]], { value: `${numbers[4].mawb_number} Damaged form` });
    ok('one number is voided with a reason', r === true, r);
    ok('a number of another branch is refused', says(await call(MM, 'write', [[master], { mawb_stock_line_id: numbers[0].id }]), /allocated/));
    r = await call(MM, 'fetch_mawb_stocks', [[master]]);
    const awb = (await read1(MM, master, ['awb_number'])).awb_number;
    ok('Get MAWB takes the first free number', !r.ERR && awb && awb.replace(/\D/g, '') === numbers[2].mawb_number.replace(/\D/g, ''), { r, awb });
    r = await report('awb_stock');
    ok('stock report: 5 numbers, 1 free, 2 allocated, 1 used, 1 void', r.rows.some((x) => x.open.res_id === stock && x.cells.slice(1, 6).join() === '5,1,2,1,1'), r.rows.find((x) => x.open && x.open.res_id === stock) || r);
    r = await call(HM, 'cf_air_waybill', [[house]]); const hawb = keep(AW, r.res_id);
    r = await call(MM, 'cf_air_waybill', [[master]]); const mawb = keep(AW, r.res_id);
    need('air waybills are filled from the job', hawb && mawb, r);
    ok('an incomplete waybill is not issued', says(await call(AW, 'cf_issue', [[mawb]]), /Flight number/));
    r = await call(AW, 'write', [[mawb], { flight: 'ek354', flight_date: today, rate: 3, total: 600, chargeable_weight: 200, gross_weight: 200, pieces: 4, issue_place: 'DUBAI' }]);
    r = await call(AW, 'cf_issue', [[mawb]]);
    ok('master waybill is issued', r === true, r);
    ok('an issued waybill cannot be changed', says(await call(AW, 'write', [[mawb], { pieces: 9 }]), /issued/));
    ok('eAWB needs a connection', says(await call(AW, 'cf_send_eawb', [[mawb]]), /connection|house air waybills/i));
    r = await call(AW, 'write', [[hawb], { rate: 0, total: 0, issue_place: 'DUBAI', gross_weight: 200, chargeable_weight: 200, pieces: 4 }]);
    r = await call(AW, 'cf_issue', [[hawb]]);
    ok('house waybill is issued', r === true, r);
    const pdf = await fetch(`${BASE}/odoo-dpw/print/9012?res_id=${mawb}`, { headers: { Authorization: `Bearer ${token.admin}` } });
    ok('air waybill prints', pdf.status === 200 && Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString() === '%PDF-');
    const con = (kind, more = {}) => make('integration.connector', { name: `E2E ${kind}`, kind, company_id: CO, url: `${THEM}/${kind}`, auth: 'bearer', secret: 'top-secret-key', content: 'json', active: true, ...more });
    const eawb = await con('eawb', { content: 'text' });
    ok('the key of a connection is never sent back', (await read1('integration.connector', eawb, ['secret'])).secret === '********');
    answer = [401, '{}'];
    await call('integration.connector', 'cf_test', [[eawb]]);
    ok('a refused key shows as an error', (await read1('integration.connector', eawb, ['state'])).state === 'error');
    answer = [200, '{}'];
    await call('integration.connector', 'cf_test', [[eawb]]);
    ok('a good connection shows as reached, with the key', (await read1('integration.connector', eawb, ['state'])).state === 'ok' && got.at(-1).headers.authorization === 'Bearer top-secret-key', got.at(-1));
    r = await call(AW, 'cf_send_eawb', [[mawb]]);
    ok('FWB and FHL go to the gateway', !r.ERR && got.some((g) => /^FWB/.test(g.body)) && got.some((g) => /FHL/.test(g.body)), { r, got: got.slice(-2) });
    ok('waybill is sent', (await read1(AW, mawb, ['eawb_state'])).eawb_state === 'sent', await read1(AW, mawb, ['eawb_state', 'eawb_reply']));

    // ── CASS ─────────────────────────────────────────────────────────────────
    const sheet = (rows) => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'S'); return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }); };
    const cass = await make('cass.statement', { name: `E2E CASS ${stamp}`, airline_id: airline, company_id: CO, date_from: iso(-20), date_to: today, tolerance: 1, file_name: 'cass.xlsx', file: sheet([['AWB', 'Date', 'Origin', 'Destination', 'Weight', 'Net amount', 'Currency'], [awb, today, 'DXB', 'SIN', 200, 150, 'USD'], ['999-00000011', today, 'DXB', 'SIN', 10, 30, 'USD'], [awb, today, 'DXB', 'SIN', 200, 150, 'USD']]) });
    r = await call('cass.statement', 'cf_load', [[cass]]);
    const cl = await call('cass.statement.line', 'search_read', [[['statement_id', '=', cass]]], { fields: ['awb_number', 'status', 'difference', 'our_amount'], order: 'id asc', count: false });
    ok('CASS lines: difference, unknown, duplicate', Array.isArray(cl) && ['difference', 'unknown', 'duplicate'].every((s) => cl.some((l) => l.status === s)), { r, cl });

    // ── Workflow bar, print list, alerts, pending actions ────────────────────
    r = await web('admin', `/odoo-dpw/workflow?model=${AW}&res_id=${mawb}`);
    ok('the bar shows booking, house BL, master and waybills', r.success && ['Booking', 'House BL', 'Master', 'Air Waybill'].every((l) => r.result.some((s) => s.label === l)), r);
    r = await web('admin', `/odoo-dpw/print/templates?model=${HM}&res_id=${house}`);
    const names = (r.result || []).map((t) => t.name).join('|');
    ok('an air job offers the air waybill, no bill of lading', /HAWB/.test(names) && !/HBL|Bill Of Lading|CMR/i.test(names), names);
    const al = await call('milestone.alert', 'search_read', [[['shipment_id', '=', house]]], { fields: ['name', 'due_date', 'state'], count: false });
    ok('milestones of the job are planned by the rules', Array.isArray(al) && al.length >= 3, al);
    r = await report('pending_actions');
    ok('pending actions open', r.dashboard && r.tables.length > 3, r);
    for (const k of ['milestone_performance', 'cargo_emissions', 'cass_exceptions', 'wip_report', 'cash_flow', 'ops_vs_accounts', 'interbranch_balances', 'credit_control', 'security_check', 'schedule3_bs', 'schedule3_pl', 'gstr1', 'gstr3b', 'withholding_report']) { r = await report(k); ok(`report ${k} opens`, !r.ERR && r.title, r); }

    // ── Transshipment, sharing with the branch ───────────────────────────────
    await call(HM, 'write', [[house], { transit_port_id: LHR }]);
    r = await call(HM, 'cf_transit_legs', [[house]]);
    const legs = await call('freight.house.shipment.route', 'search_read', [[['shipment_id', '=', house]]], { fields: ['route_type'], count: false });
    ok('transit makes two legs', !r.ERR && Array.isArray(legs) && legs.some((l) => l.route_type === 'transshipment'), { r, legs });
    r = await call(HM, 'cf_share_with', [[house]], { value: [CO2] });
    let shared = await first(HM, [['shared_source_id', '=', house]]); keep(HM, shared);
    if (!shared) { r = await call(HM, 'cf_share_with', [[house]], { value: CO2 }); shared = keep(HM, await first(HM, [['shared_source_id', '=', house]])); }
    const sh = shared ? await read1(HM, shared, ['company_id', 'shipment_type_id']) : {};
    ok('the job is shared with the branch as an import', shared && sh.company_id[0] === CO2 && sh.shipment_type_id[0] === 2, { r, sh });
    await call(HM, 'write', [[house], { commodity: 'Exhibition stands and lights' }]);
    ok('changes reach the shared job', shared && (await read1(HM, shared, ['commodity'])).commodity === 'Exhibition stands and lights');
    ok('house names the job of the bar', (await web('admin', `/odoo-dpw/workflow?model=${HM}&res_id=${house}`)).result.length >= 3);

    // ── Credit control ───────────────────────────────────────────────────────
    await Organization.update({ isCredit: true, showCreditLimit: true, approvedCreditLimit: 100, approvedCreditDays: 10 }, { where: { id: client } });
    const inv = async (partner, amount, more = {}, line = {}) => make(MOVE, { move_type: 'out_invoice', partner_id: partner, company_id: CO, journal_id: j.sale, currency_id: cur, invoice_date: today, date: today, invoice_line_ids: [[0, 0, { name: 'Freight', account_id: accts.inc, quantity: 1, price_unit: amount, tax_ids: [[6, 0, []]], ...line }]], ...more });
    const i1 = await inv(client, 500, {}, { house_shipment_id: house });
    r = await call(MOVE, 'action_post', [[i1]]);
    need('invoice of the job is posted', (await read1(MOVE, i1, ['state'])).state === 'posted', r);
    ok('billing stage follows', ['part', 'invoiced', 'none'].includes((await read1(HM, house, ['billing_stage'])).billing_stage));
    const h2 = await make(HM, job());
    r = await call(HM, 'cf_set_state', [[h2]], { value: 'booked' });
    ok('booking over the credit limit is stopped', says(r, /booking is stopped/), r);
    r = await fin(HM, 'cf_credit_release', [[h2]], { value: 'x' });
    ok('a finance executive may not release it', r.status === 403, r);
    r = await call(HM, 'cf_credit_release', [[h2]], { value: 'Payment promised' });
    ok('released with a reason', !r.ERR, r);
    r = await call(HM, 'cf_set_state', [[h2]], { value: 'booked' });
    ok('then it is booked', !r.ERR && (await read1(HM, h2, ['state'])).state === 'booked', r);
    r = await call(HM, 'cf_set_state', [[h2]], { value: 'completed' });
    ok('completing without an invoice asks why', r.type === 'cf.input', r);
    await Organization.update({ approvedCreditLimit: null, approvedCreditDays: null, isCredit: false }, { where: { id: client } });

    // ── Work in progress ─────────────────────────────────────────────────────
    await set({ wip_accounting: true });
    const h3 = await make(HM, job());
    const i2 = await inv(client, 300, {}, { house_shipment_id: h3 });
    await call(MOVE, 'action_post', [[i2]]);
    const held = async () => { const ls = await MODELS['account.move.line'].findAll({ where: { house_shipment_id: String(h3), account_id: String(accts.inc), parent_state: 'posted' }, raw: true }); return ls.reduce((s, l) => s - Number(l.balance), 0); };
    ok('revenue of an open job waits in WIP', near(await held(), 0), await held());
    r = await report('wip_report'); ok('WIP report lists it', JSON.stringify(r.rows).includes('300'), r.rows);
    await call(HM, 'cf_complete_job', [[h3]], { value: 'Done' });
    ok('completing the job brings it to income', (await read1(HM, h3, ['state'])).state === 'completed' && near(await held(), 300), await held());
    await set({ wip_accounting: false });

    // ── Closed jobs ──────────────────────────────────────────────────────────
    await call(HM, 'cf_close_job', [[h3]], { value: 'Test close' });
    need('job is closed', (await read1(HM, h3, ['state'])).state === 'job_close');
    ok('a closed job does not change state', says(await call(HM, 'cf_set_state', [[h3]], { value: 'booked' }), /closed/));
    ok('an operations executive may not open it again', (await ops(HM, 'cf_reopen', [[h3]], { value: 'x' })).status === 403);
    r = await call(HM, 'cf_reopen', [[h3]], { value: 'Late vendor bill' });
    ok('opened again with a reason', r === true && (await read1(HM, h3, ['state'])).state === 'completed', r);

    // ── Deleting a record keeps the documents linked to it ───────────────────
    const m2 = await make(MM, { ...md, company_id: CO, user_id: uid, sales_agent_id: uid, shipment_date: today, transport_mode_id: air, shipment_type_id: 1, shipping_line_id: airline, origin_port_un_location_id: DXB, destination_port_un_location_id: SIN, state: 'draft', mawb_stock_line_id: numbers[3].id });
    const h4 = await make(HM, job({ parent_id: m2 }));
    r = await call(MM, 'unlink', [[m2]]);
    ok('deleting a master keeps its house and its number', r === true && !!await first(HM, [['id', '=', h4]]) && !!await first('mawb.stock.line', [['id', '=', numbers[3].id]]), r);

    // ── Non-job voucher, inter-branch, cash flow ─────────────────────────────
    const nv = await make('nonjob.voucher', { kind: 'payment', date: today, journal_id: j.bank, company_id: CO, currency_id: cur, reference: 'Rent', line_ids: [[0, 0, { account_id: accts.exp, name: 'Office rent', amount: 120 }]] });
    r = await call('nonjob.voucher', 'cf_post', [[nv]]);
    ok('payment without a job is posted', r === true && (await read1('nonjob.voucher', nv, ['state', 'total'])).state === 'posted', r);
    const ib = await make('interbranch.entry', { date: today, from_company_id: CO, to_company_id: CO2, from_account_id: accts.exp, to_account_id: accts.exp2, amount: 80, reference: 'Shared office' });
    r = await call('interbranch.entry', 'cf_post', [[ib]]);
    ok('inter-branch entry makes one entry in each company', r === true, r);
    r = await report('cash_flow', `&company_id=${CO}&date_from=${today}&date_to=${today}`);
    ok('cash flow shows the 120 paid', JSON.stringify(r.rows).includes('-120'), r.rows);

    // ── GST, withholding tax, Schedule III ───────────────────────────────────
    await call('res.company', 'write', [[CO], { einvoice_country: 'IN', tax_state_code: '33' }]);
    r = await read1('res.company', CO, ['street', 'city', 'vat', 'country_id']);
    ok('company address and tax number are kept', r.street === '1 Port Road' && r.city === 'Chennai' && r.vat === '33AAACE1234F1Z5' && (r.country_id || [])[0] === IN, r);
    ok('GST taxes are made for the company', !!await first('account.tax', [['company_id', '=', CO], ['name', '=', 'IGST 18%']]));
    const g1 = await inv(client, 1000);
    ok('a customer of another state is an inter-state supply', (await read1(MOVE, g1, ['gst_supply'])).gst_supply === 'inter');
    r = await call(MOVE, 'cf_apply_gst', [[g1]]);
    r = await call(MOVE, 'action_post', [[g1]]);
    let mv = await read1(MOVE, g1, ['state', 'amount_tax', 'amount_total', 'name']);
    need('IGST 18 % on 1,000', mv.state === 'posted' && near(mv.amount_tax, 180), { r, mv });
    const g2 = await inv(agent, 700);
    const cgst = await first('account.tax', [['company_id', '=', CO], ['name', '=', 'GST 18%'], ['type_tax_use', '=', 'sale']]);
    const ln = (await call('account.move.line', 'search', [[['move_id', '=', g2], ['name', '=', 'Freight']]]))[0];
    await call(MOVE, 'write', [[g2], { invoice_line_ids: [[1, ln, { tax_ids: [[6, 0, [cgst]]] }]] }]);
    ok('GST on an export is refused', says(await call(MOVE, 'action_post', [[g2]]), /zero rated/));
    await call(MOVE, 'cf_apply_gst', [[g2]]); r = await call(MOVE, 'action_post', [[g2]]);
    ok('export is zero rated', near((await read1(MOVE, g2, ['amount_tax'])).amount_tax, 0) && (await read1(MOVE, g2, ['state'])).state === 'posted', r);
    r = await report('gstr1', `&date_from=${today}&date_to=${today}`);
    ok('GSTR-1: 1,000 to registered customers with IGST 180, 700 exported', r.rows.some((x) => /B2B/.test(x.cells[0]) && x.cells[5] >= 1000 && near(x.cells[6], 180)) && r.rows.some((x) => /Exports/.test(x.cells[0]) && near(x.cells[5], 700)), r.rows.map((x) => x.cells));
    r = await report('gstr3b', `&date_from=${today}&date_to=${today}`);
    ok('GSTR-3B: tax payable 180', r.rows.some((x) => x.total && near(x.cells[2], 180)), r.rows.map((x) => x.cells));
    const wt = await make('withholding.tax', { name: `E2E WHT ${stamp}`, code: '194X', country: 'IN', rate: 10, rate_no_id: 20, threshold_single: 0, threshold_year: 0, active: true });
    const bill = await make(MOVE, { move_type: 'in_invoice', partner_id: vendor, company_id: CO, journal_id: j.buy, currency_id: cur, invoice_date: today, date: today, ref: `E2E-${stamp}`, withholding_tax_id: wt, invoice_line_ids: [[0, 0, { name: 'Consulting', account_id: accts.exp, quantity: 1, price_unit: 1000, tax_ids: [[6, 0, []]] }]] });
    r = await call(MOVE, 'action_post', [[bill]]);
    mv = await read1(MOVE, bill, ['state', 'withholding_amount', 'withholding_move_id', 'amount_residual']);
    ok('100 is withheld from a bill of 1,000: 900 stays open', near(mv.withholding_amount, 100) && mv.withholding_move_id && near(mv.amount_residual, 900), { r, mv });
    r = await report('withholding_report', `&date_from=${today}&date_to=${today}`);
    ok('withholding report shows it', r.rows.some((x) => /194X/.test(x.cells[0]) && near(x.cells[5], 100)), r.rows.map((x) => x.cells));
    r = await call(MOVE, 'button_draft', [[bill]]);
    ok('back to draft takes the withholding back', near((await read1(MOVE, bill, ['withholding_amount'])).withholding_amount, 0), r);
    r = await report('schedule3_bs', `&company_id=${CO}`);
    const tot = r.rows.filter((x) => x.total).map((x) => x.cells);
    ok('Schedule III balance sheet balances', tot.length === 2 && near(tot[0][1], tot[1][1]) && Math.abs(tot[0][1]) > 0, tot);
    r = await report('schedule3_pl', `&company_id=${CO}`);
    ok('Schedule III profit and loss has the result', r.rows.some((x) => x.cells[0] === 'Profit for the period' && x.cells[1] > 0), r.rows.map((x) => x.cells));

    // ── E-invoices ───────────────────────────────────────────────────────────
    r = await call(MOVE, 'cf_einvoice', [[g1]]); const ei = keep(ED, r.res_id);
    let e = await read1(ED, ei);
    need('India: document is ready with its hash', e.state === 'ready' && /^[0-9a-f]{64}$/.test(e.hash), { r, state: e.state, problems: e.problems });
    const doc = JSON.parse(e.payload);
    ok('India: values', doc.Version === '1.1' && near(doc.ValDtls.TotInvVal, 1180) && near(doc.ItemList[0].IgstAmt, 180), doc.ValDtls);
    ok('a connection is needed to submit', says(await call(ED, 'cf_submit', [[ei]]), /No e-invoice connection/));
    await con('einvoice', { country: 'IN' });
    answer = [200, JSON.stringify({ success: true, result: { AckNo: 11223344, Irn: 'a'.repeat(64), SignedQRCode: 'signed.qr.code' } })];
    r = await call(ED, 'cf_submit', [[ei]]); e = await read1(ED, ei);
    ok('the portal clears it: number and QR code', e.state === 'cleared' && e.reference === 'a'.repeat(64) && e.qr_text === 'signed.qr.code', { r, state: e.state, resp: e.response });
    answer = [200, '{}'];
    ok('a cleared e-invoice cannot be deleted', says(await call(ED, 'unlink', [[ei]]), /cannot be deleted/));
    const ep = await fetch(`${BASE}/odoo-dpw/print/9013?res_id=${ei}`, { headers: { Authorization: `Bearer ${token.admin}` } });
    ok('e-invoice prints with its QR code', ep.status === 200 && Buffer.from(await ep.arrayBuffer()).subarray(0, 5).toString() === '%PDF-');
    const tax0 = await inv(client, 200); await call(MOVE, 'cf_apply_gst', [[tax0]]); await call(MOVE, 'action_post', [[tax0]]);
    let prev = null;
    for (const [code, vat, legal, mark] of [['SA', '300000000000003', '1010101010', /<cbc:ProfileID>reporting:1.0/], ['MY', 'C1234567890', '', /<Invoice/], ['PH', '123456789', '', /CompInvoiceId/], ['MX', 'EKU9003173C9', '601', /cfdi:Comprobante/], ['BR', '11222333000181', '3550308', /<DPS/], ['CL', '76123456-7', '', /<DTE/], ['CO', '900123456', '', /<Invoice/], ['PE', '20123456789', '', /<Invoice/]]) {
      await call('res.company', 'write', [[CO], { einvoice_country: code, vat, legal_id: legal }]);
      r = await call(MOVE, 'cf_einvoice', [[tax0]]); const id = keep(ED, r.res_id); e = id ? await read1(ED, id) : {};
      if (code === 'SA') { const q = Buffer.from(e.qr_text || '', 'base64'); ok('SA: QR code holds seller, tax number and total', q[0] === 1 && q.includes('300000000000003') && q.includes('236.00'), e.qr_text); prev = e.hash; }
      ok(`${code}: document is ready`, e.state === 'ready' && mark.test(e.payload), { r, state: e.state, problems: e.problems });
      await call(ED, 'unlink', [[id]]);
    }
    ok('SA: hash is SHA-256 in base64', /^[A-Za-z0-9+/]{43}=$/.test(prev || ''), prev);
    await MODELS['res.company'].update({ einvoice_country: null }, { where: { id: CO } });

    // ── Webhooks and the open API ────────────────────────────────────────────
    const hookId = await make('webhook.subscription', { name: 'E2E hook', url: `${THEM}/hook`, on_shipment: true, on_milestone: true, secret: 'hook-secret', active: true });
    ok('plain http to another host is refused', says(await call('webhook.subscription', 'create', [{ name: 'x', url: 'http://example.test/x' }]), /https/));
    got.length = 0;
    const key = async (v) => { const id = await make('api.client', { name: 'E2E system', active: true, ...v }); r = await call('api.client', 'cf_new_key', [[id]]); return (JSON.stringify(r).match(/cf_[0-9a-f]{48}/) || [])[0]; };
    const k = await key({ partner_id: client, can_read_shipments: true, can_write_events: true, can_book: true });
    need('API key is made', !!k, r);
    ok('no key, no data', (await web(null, '/odoo-dpw/v1/shipments')).status === 401);
    ok('a login token is not an API key', (await web('admin', '/odoo-dpw/v1/shipments')).status === 401);
    r = await web(k, '/odoo-dpw/v1/shipments');
    ok('the API lists the customer\'s own shipments', r.status === 200 && r.count >= 3 && r.data.every((x) => x.reference), r);
    ok('invoices need their own right', (await web(k, '/odoo-dpw/v1/invoices')).status === 403);
    r = await web(k, '/odoo-dpw/v1/bookings', { mode: 'air', origin: 'DXB', destination: 'NOWHERE' });
    ok('a wrong port is refused', r.status === 422, r);
    const b = { mode: 'air', origin: 'DXB', destination: 'SIN', customer_reference: `E2E-${stamp}`, goods: 'Lamps', pieces: 2, gross_weight_kg: 50, etd: `${iso(3)}T10:00:00Z` };
    r = await web(k, '/odoo-dpw/v1/bookings', b); const bk = r.shipment && keep(HM, r.shipment.id);
    ok('the API books a shipment', r.status === 201 && bk, r);
    r = await web(k, '/odoo-dpw/v1/bookings', b);
    ok('the same reference is not booked twice', r.status === 200 && r.shipment && r.shipment.id === bk, r);
    const ev = (await MODELS['freight.event.type'].findOne({ where: { code: 'DEP' }, raw: true }));
    r = await web(k, `/odoo-dpw/v1/shipments/${bk}/events`, { code: 'DEP', location: 'Dubai', actual: `${today}T08:00:00Z` });
    ok('the API writes a milestone', r.status === 201 && ev && !!await first(HE, [['shipment_id', '=', bk]]), r);
    const foreign = await make(HM, job({ client_id: agent }));
    ok('another customer\'s shipment is not found', (await web(k, `/odoo-dpw/v1/shipments/${foreign}`)).status === 404);
    await new Promise((x) => { setTimeout(x, 1500); });
    const sig = got.find((g) => g.url === '/hook');
    ok('webhooks are signed', sig && sig.headers['x-cargoflo-signature'] === `sha256=${crypto.createHmac('sha256', 'hook-secret').update(`${sig.headers['x-cargoflo-timestamp']}.${sig.body}`).digest('hex')}`, sig || got.slice(0, 2));
    await call('webhook.subscription', 'write', [[hookId], { active: false }]);
    await con('tms');
    got.length = 0; r = await call(HM, 'cf_send_tms', [[house]]);
    ok('a transport order goes to the TMS', got.some((g) => /transport_order/.test(g.body)), { r, got });
    r = await call(HM, 'cf_send_wms', [[house]]);
    ok('without a WMS the order comes as a file', r.type === 'cf.download', r);

    // ── Document reader ──────────────────────────────────────────────────────
    const scan = await make('document.scan', { name: `VB-${stamp}`, kind: 'vendor_invoice', partner_id: vendor, file_name: 'bill.xlsx', file: sheet([['Description', 'Qty', 'Unit price', 'Amount'], ['Trucking', 2, 50, 100], ['Handling', 1, 30, 30]]) });
    r = await call('document.scan', 'cf_read', [[scan]]);
    ok('vendor invoice is read from Excel', r === true && (await read1('document.scan', scan, ['line_ids'])).line_ids.length === 2, r);
    ok('operations may not make a bill of it', (await ops('document.scan', 'cf_make', [[scan]])).status === 403);
    r = await call('document.scan', 'cf_make', [[scan]]); const vb = keep(MOVE, r.res_id);
    ok('it becomes a draft bill of 130', vb && near((await read1(MOVE, vb, ['amount_untaxed'])).amount_untaxed, 130), r);
    const pl = await make('document.scan', { kind: 'packing_list', shipment_id: h2, file_name: 'pl.csv', file: Buffer.from('Description,Packages,Weight kg,Volume cbm\nBooth panels,10,250,2.5\nLights,4,40,0.5\n').toString('base64') });
    await call('document.scan', 'cf_read', [[pl]]); r = await call('document.scan', 'cf_make', [[pl]]);
    const pk = await call('freight.house.shipment.package', 'search_read', [[['shipment_id', '=', h2]]], { fields: ['quantity', 'weight_unit'], count: false });
    ok('packing list becomes cargo lines', Array.isArray(pk) && pk.length === 2 && pk.some((x) => near(x.weight_unit, 250)), { r, pk });

    // ── Scheduled report ─────────────────────────────────────────────────────
    await make('ir.mail_server', { name: 'E2E sink', smtp_host: '127.0.0.1', smtp_port: sink.address().port, smtp_encryption: 'none', sequence: -1000 });
    const sch = await make('report.schedule', { name: `E2E report ${stamp}`, kind: 'trial_balance', format: 'pdf', frequency: 'daily', hour: 6, period: 'this_month', company_id: CO, recipients: 'boss@example.test', active: false });
    r = await call('report.schedule', 'cf_send_now', [[sch]]);
    ok('a report is e-mailed as PDF', !r.ERR && inbox.length === 1 && /\.pdf/i.test(inbox[0]), r);
    ok('a wrong address is refused', says(await call('report.schedule', 'write', [[sch], { recipients: 'nobody' }]), /e-mail/i));

    // ── Customer portal ──────────────────────────────────────────────────────
    const gid = (await PermissionGroup.findOne({ where: { fullName: 'Role / Customer Portal User' }, raw: true })).id;
    await web('admin', `/access/users/${users['Customer Portal User'].id}/groups`, { groupIds: [gid], portalPartnerId: client }, 'PUT');
    const P = 'Customer Portal User';
    r = await web(P, `/odoo-dpw/portal/shipment/${house}`);
    ok('portal: the shipment with papers and invoice', r.success && r.data.documents.some((d) => /HAWB/.test(d.name)) && r.data.invoices.length === 1 && !/cost|margin|profit/i.test(JSON.stringify(r.data)), r);
    ok('portal: another customer\'s shipment is not found', (await web(P, `/odoo-dpw/portal/shipment/${foreign}`)).status === 404);
    r = await web(P, `/odoo-dpw/portal/document/invoice/${i1}/pdf`);
    ok('portal: the invoice as PDF', r.success && Buffer.from(r.data.content, 'base64').subarray(0, 5).toString() === '%PDF-', { status: r.status, m: r.message });
    ok('portal: a vendor bill or internal paper is not given', (await web(P, `/odoo-dpw/portal/document/invoice/${vb}/pdf`)).status === 404 && (await web(P, `/odoo-dpw/portal/document/shipment/${house}/9004`)).status === 404);
    r = await web(P, '/odoo-dpw/portal/emissions');
    ok('portal: emissions by transport', r.success && r.data.some((x) => x.mode === 'air' && x.kg > 0), r);

    // ── Weight bands, road rates ─────────────────────────────────────────────
    const basis = async (name) => first('freight.measurement.basis', [['name', '=', name]]);
    const qd = await call(QM, 'default_get', [null]);
    const quote = (v) => make(QM, { ...qd, client_id: client, company_id: CO, user_id: uid, state: 'draft', shipment_type_id: 1, gross_weight_unit: 120, volume_unit: 0.1, ...v });
    const tariff = await make('tariff.buy', { tariff_name: `E2E bands ${stamp}`, currency_id: cur, company_id: CO, vendor_id: vendor, transport_mode_id: air, origin_port_id: DXB, destination_port_id: SIN, active: true });
    const wb = await basis('Weight');
    for (const [a, b, p, min] of [[0, 45, 5, 60], [45, 100, 4, 0], [100, 300, 3, 0], [300, 0, 2, 0]]) await make('tariff.buy.line', { buy_tariff_id: tariff, charge_type_id: product, unit_price: p, currency_id: cur, measurement_basis_id: wb, slab_start_value: a, slab_end_value: b, min_charge: min, is_active_charge: true, active: true });
    const q1 = await quote({ transport_mode_id: air, port_of_loading_id: DXB, port_of_discharge_id: SIN });
    r = await call(QM, 'action_tariff_services_wizard', [[q1]], { context: { tariff_type: 'buy_tariff' } });
    let ql = await call('shipment.quote.line', 'search_read', [[['quotation_id', '=', q1]]], { fields: ['quantity', 'cost_amount_rate', 'service_name', 'sell_amount_rate'], count: false });
    ok('120 kg takes the band 100 to 300: 120 x 3', Array.isArray(ql) && ql.some((l) => near(l.quantity, 120) && near(l.cost_amount_rate, 3)) && !ql.some((l) => near(l.cost_amount_rate, 4)), { r, ql });
    const eur1 = await make('res.currency.rate', { name: iso(-40), rate: 0.5, currency_id: await first('res.currency', [['name', '=', 'EUR']]), company_id: CO });
    r = await call(QM, 'cf_set_quote_currency', [[q1]], { value: String(await first('res.currency', [['name', '=', 'EUR']])) });
    const bandLine = (await call('shipment.quote.line', 'search', [[['quotation_id', '=', q1]]]))[0];
    await call('shipment.quote.line', 'write', [[bandLine], { sell_amount_rate: 4 }]);
    const paper = (await require('../src/odoo/print').render(14, q1, {})).data;
    ok('the printed quote shows its total in both currencies: 480 and 240 EUR', !r.ERR && paper.quote_currency_flag === true && near(paper.total_amount_usd.total_amount_without_tax, 480) && paper.total_amount_usd.total_amount_without_tax_quote_currency === '240.00 EUR' && near(paper.quotation_line_ids_details[0].sell_amount, 480), { r, t: paper.total_amount_usd, eur1 });
    // A shipment's posted invoice on paper: its lines, tax, total and words, on the page of its own mode only.
    const [posted] = await call('account.move.line', 'search_read', [[['house_shipment_id', '!=', false], ['price_subtotal', '>', 0], ['parent_state', '=', 'posted'], ['move_id.move_type', '=', 'out_invoice']]], { fields: ['move_id', 'house_shipment_id'], limit: 1, count: false });
    if (posted) {
      const [bm] = await call(MOVE, 'read', [[posted.move_id[0]], ['amount_total', 'house_shipment_ids']]);
      const inv = await require('../src/odoo/print').render(7, bm.id, {});
      const sub = [].concat(inv.data.Sub_total)[0].Sub_total;
      ok('the printed invoice adds up to its total, with the amount in words, on one page', near(sub.reduce((t, x) => t + x.Value[0].total, 0), bm.amount_total) && inv.data.invoice_line_ids.every((h) => h.lines.length && h.lines[0].name) && inv.data.amount_in_words.every((w) => w.total_amount_in_words) && [].concat(inv.data.house_shipment_ids).every((h) => typeof h.id !== 'object') && Object.keys(JSON.parse(inv.mrt).Pages).length === 1, { sub, bm });
      const hit = async (d) => (await call(MOVE, 'search', [[['id', '=', bm.id], d]])).length;
      const hid = bm.house_shipment_ids[0]; const mode = (await call(HM, 'read', [[hid], ['mode_type']]))[0].mode_type;
      ok('a list link is found by whole id, by path and when empty', await hit(['house_shipment_ids', 'in', [hid]]) === 1 && await hit(['house_shipment_ids', 'in', [Number(`${hid}0`)]]) === 0 && await hit(['house_shipment_ids', '!=', false]) === 1 && await hit(['house_shipment_ids', '=', false]) === 0 && await hit(['house_shipment_ids.mode_type', '=', mode]) === 1 && await hit(['house_shipment_ids.mode_type', '=', 'none']) === 0, { hid, mode });
    }
    const road = await first('transport.mode', [['name', 'ilike', 'Road']]);
    await make('road.rate', { name: `E2E road ${stamp}`, basis: 'km', cost_rate: 1, sell_rate: 1.5, currency_id: cur, stop_rate: 40, active: true, origin_country_id: AE, destination_country_id: IN });
    const q2 = await quote({ transport_mode_id: road, origin_country_id: AE, destination_country_id: IN, distance_km: 200, extra_stops: 1 });
    r = await call(QM, 'cf_road_rates', [[q2]]);
    ql = await call('shipment.quote.line', 'search_read', [[['quotation_id', '=', q2]]], { fields: ['quantity', 'cost_amount_rate', 'service_name', 'sell_amount_rate'], count: false });
    ok('road quote: 200 km x 1.5 and one stop at 40', Array.isArray(ql) && ql.some((l) => near(l.quantity * l.sell_amount_rate, 300)) && ql.some((l) => near(l.quantity * l.sell_amount_rate, 40)), { r, ql });

    // ── CFS rent, dangerous goods, milestones of master and house ────────────
    const cft = await make('cfs.tariff', { name: `E2E CFS ${stamp}`, customer_id: client, currency_id: cur, free_days: 3, active: true });
    await make('cfs.tariff.line', { tariff_id: cft, kind: 'rent', product_id: product, from_day: 1, to_day: 5, basis: 'cbm', rate: 2 });
    await make('cfs.tariff.line', { tariff_id: cft, kind: 'rent', product_id: product, from_day: 6, to_day: 0, basis: 'cbm', rate: 4 });
    const h5 = await make(HM, job({ shipment_type_id: 2, volume_unit: 2, cargo_received_date: iso(-9) }));
    r = await call(HM, 'cf_cfs_apply', [[h5]], { value: today });
    const rent = await call('house.shipment.charge.revenue', 'search_read', [[['house_shipment_id', '=', h5]]], { fields: ['quantity', 'amount_rate', 'cfs_line_id'], count: false });
    ok('10 days, 3 free: 5 days at 2 and 2 days at 4 for 2 m3 = 36', Array.isArray(rent) && near(rent.filter((x) => x.cfs_line_id).reduce((s, x) => s + x.quantity * x.amount_rate, 0), 36), { r, rent });
    const pd = await call('freight.house.shipment.package', 'default_get', [null]);
    const hz = await call('haz.sub.class.code', 'search', [[]], { limit: 2 });
    const pkg = await make('freight.house.shipment.package', { ...pd, shipment_id: h5, package_mode: 'package', quantity: 2, is_hazardous: true, un_code: '1263', haz_class_id: hz[0] });
    const { package_mode: _a, ...units } = Object.fromEntries(Object.entries(pd).filter(([k]) => /uom_id$/.test(k)));
    await make('freight.house.package.hazardous', { ...units, package_mode: 'package', shipment_id: h5, package_group_id: pkg, un_code: '1950', haz_class_id: hz[1], proper_shipping_name: 'AEROSOLS' });
    r = await call(HM, 'cf_air_waybill', [[h5]]); const dgw = keep(AW, r.res_id);
    const dgr = dgw ? await read1(AW, dgw, ['handling', 'shc_ids']) : {};
    ok('both dangerous goods classes are on the waybill', /UN1263/.test(dgr.handling) && /UN1950/.test(dgr.handling) && (dgr.shc_ids || []).length > 0, { r, dgr });
    const dep = await MODELS['freight.event.type'].findOne({ where: { code: 'DEP' }, raw: true });
    await make('freight.master.shipment.event', { shipment_id: master, event_type_id: dep.id, actual_datetime: `${today} 09:00:00`, location: 'Dubai', public_visible: true });
    r = await call(HE, 'search_read', [[['shipment_id', '=', house], ['event_type_id', '=', dep.id]]], { fields: ['actual_datetime'], count: false });
    ok('a milestone of the master reaches its house', Array.isArray(r) && r.length === 1 && r[0].actual_datetime, r);
    r = await call(MM, 'cf_book_carrier', [[master]]);
    ok('carrier booking comes as a file without a connection', r.type === 'cf.download' && /booking_request/.test(r.download.content), r);
    r = await call(HM, 'cf_send_fiata', [[house]]);
    ok('FIATA bill of lading as a file', r.type === 'cf.download' && /fiata/.test(r.download.content), r);
    for (const k of ['cfs_loading_plan']) { r = await report(k, `&res_id=${master}`); ok(`report ${k} opens`, r.title, r); }

    // ── Controls that are off until switched on ──────────────────────────────
    await set({ bill_needs_paper: true, reexport_needs_invoice: true });
    const b2 = await make(MOVE, { move_type: 'in_invoice', partner_id: vendor, company_id: CO, journal_id: j.buy, currency_id: cur, invoice_date: today, date: today, ref: `E2E-P-${stamp}`, invoice_line_ids: [[0, 0, { name: 'Handling', account_id: accts.exp, quantity: 1, price_unit: 10, tax_ids: [[6, 0, []]] }]] });
    r = await call(MOVE, 'action_post', [[b2]]);
    ok('a bill without its paper is not posted', r.ERR && (await read1(MOVE, b2, ['state'])).state !== 'posted', r);
    ok('no re-export before the import job is invoiced', says(await call(HM, 'action_gen_reexport_shipment', [[h5]]), /customer invoice/));
    await set({ bill_needs_paper: false, reexport_needs_invoice: false });

    // ── Year-end exchange transfer ───────────────────────────────────────────
    const eur = await first('res.currency', [['name', '=', 'EUR']]);
    for (const [d, rate] of [[iso(-30), 0.5], [today, 0.4]]) await make('res.currency.rate', { name: d, rate, currency_id: eur, company_id: CO });
    const fx = await inv(client, 100, { currency_id: eur, invoice_date: iso(-5), date: iso(-5) });
    await call(MOVE, 'action_post', [[fx]]);
    const et = await make('exchange.transfer', { name: `E2E FX ${stamp}`, date: today, company_id: CO });
    ok('posting comes after working out', says(await call('exchange.transfer', 'cf_post', [[et]]), /Compute/));
    r = await call('exchange.transfer', 'cf_compute', [[et]]);
    ok('EUR 100 booked at 2, now 2.5: 50 gain', near((await read1('exchange.transfer', et, ['total'])).total, 50), { r, t: await read1('exchange.transfer', et) });
    ok('a finance executive may not post it', (await fin('exchange.transfer', 'cf_post', [[et]])).status === 403);
    r = await call('exchange.transfer', 'cf_post', [[et]]);
    const x = await read1('exchange.transfer', et, ['state', 'move_id', 'reverse_move_id']);
    ok('posted with its reversal; the invoice stays open at EUR 100', r === true && x.move_id && x.reverse_move_id && near((await read1(MOVE, fx, ['amount_residual'])).amount_residual, 100), { r, x });

    // ── Privacy ──────────────────────────────────────────────────────────────
    const person = await party('E2E Private Person', { phone: '12345' });
    const pr = await make('privacy.request', { partner_id: person, kind: 'erase', law: 'gdpr', date: today });
    ok('answer is due in 30 days', (await read1('privacy.request', pr, ['due_date'])).due_date === iso(30));
    r = await call('privacy.request', 'cf_export_data', [[pr]]);
    ok('personal data is exported', r.type === 'cf.download' && /Private Person/.test(r.download.content), r);
    ok('erasing needs the word', says(await call('privacy.request', 'cf_erase_now', [[pr]], { value: 'yes' }), /ERASE/));
    r = await call('privacy.request', 'cf_erase_now', [[pr]], { value: 'ERASE' });
    const gone = await Organization.findByPk(person, { raw: true });
    ok('name, e-mail and phone are gone', r === true && gone && !/Private/.test(gone.companyName) && !gone.email && !gone.phone, { r, n: gone && gone.companyName });
    ok('sales and operations cannot open privacy or connections', (await ops('privacy.request', 'search_read', [[]])).status === 403 && (await fin('integration.connector', 'search_read', [[]])).status === 403);
    ok('system fields cannot be written by a user', (await finM(MOVE, 'write', [[vb], { withholding_amount: 55 }])) !== undefined && !Number((await read1(MOVE, vb, ['withholding_amount'])).withholding_amount));

    // ── Branch chooser ───────────────────────────────────────────────────────
    r = await call(HM, 'search_count', [[]], { context: { cf_company: CO2 } });
    ok('lists narrow to the chosen branch', r >= 1 && r < await call(HM, 'search_count', [[]]), r);
  } catch (e) { failed += 1; console.log('FAIL  stopped:', e.stack); } finally {
    const D = (m, where) => (MODELS[m] ? MODELS[m].destroy({ where }) : null);
    if (settings) await MODELS['advanced.settings'].update({ wip_accounting: settings.wip_accounting, alert_email: settings.alert_email, bill_needs_paper: settings.bill_needs_paper, reexport_needs_invoice: settings.reexport_needs_invoice, credit_check: settings.credit_check }, { where: { id: 1 } });
    // The test companies' own books and taxes go from the tables.
    const cos = [CO, CO2].filter(Boolean).map(String);
    if (cos.length) {
      const own = { company_id: { [Op.in]: cos } };
      const moves = (await MODELS[MOVE].findAll({ where: own, attributes: ['id'], raw: true })).map((x) => String(x.id));
      const lines = (await MODELS['account.move.line'].findAll({ where: { move_id: { [Op.in]: moves } }, attributes: ['id'], raw: true })).map((x) => String(x.id));
      await D('account.partial.reconcile', { [Op.or]: [{ debit_move_id: { [Op.in]: lines } }, { credit_move_id: { [Op.in]: lines } }] });
      await D('account.move.line', { move_id: { [Op.in]: moves } });
      await D(ED, own); await D(MOVE, own); await D('nonjob.voucher.line', { voucher_id: { [Op.in]: (await MODELS['nonjob.voucher'].findAll({ where: own, raw: true })).map((x) => String(x.id)) } }); await D('nonjob.voucher', own); await D('exchange.transfer.line', { transfer_id: { [Op.in]: (await MODELS['exchange.transfer'].findAll({ where: own, raw: true })).map((x) => String(x.id)) } }); await D('exchange.transfer', own); await D('interbranch.entry', { from_company_id: { [Op.in]: cos } });
      const taxes = (await MODELS['account.tax'].findAll({ where: own, attributes: ['id'], raw: true })).map((x) => String(x.id));
      await D('account.tax.repartition.line', { [Op.or]: [{ invoice_tax_id: { [Op.in]: taxes } }, { refund_tax_id: { [Op.in]: taxes } }] });
      await D('account.tax', own); await D('account.journal', own); await D('account.account', own);
    }
    for (const [, id] of trash.filter(([m]) => m === HM)) { await D('milestone.alert', { shipment_id: String(id) }); }
    for (const [, id] of trash.filter(([m]) => m === AW)) await D(AW, { id });
    const gone = new Set([MOVE, ED, AW, 'nonjob.voucher', 'interbranch.entry', 'exchange.transfer', 'account.journal', 'account.account', 'privacy.request']);
    for (const [, id] of trash.filter(([m]) => m === 'privacy.request')) await D('privacy.request', { id });
    for (const [m, id] of trash.filter(([x]) => !gone.has(x)).reverse()) { const r = await call(m, 'unlink', [[id]]); if (r && r.ERR && !/not found|does not exist/i.test(r.ERR)) console.log(`left over: ${m} ${id}: ${r.ERR}`); }
    await Organization.destroy({ where: { id: trash.filter(([m]) => m === 'res.partner').map(([, id]) => id) }, force: true });
    await D('integration.message', { id: { [Op.gt]: since['integration.message'] } });
    for (const u of Object.values(users)) { await UserGroup.destroy({ where: { userId: u.id } }); await u.destroy({ force: true }).catch((e) => console.log(`left over: user ${u.email}: ${e.message}`)); }
    await sequelize.close(); sink.close(); other.close();
  }
  console.log(failed ? `\n${failed} FAILED, ${passed} passed` : `\nAll ${passed} passed`);
  process.exit(failed ? 1 : 0);
})();
