// The whole business flow on the event logistics ERP, done by the people who
// do it: exhibition equipment from Dubai to Singapore, from the first contact
// to the closed job, each step signed in with its own job role; then what each
// role may not do, the customer and vendor portals, re-export and the audit log.
//   node scripts/e2e-dpw-journey.js   (main backend on :5000)
// E-mail goes to a mail server inside this script. Everything made is removed.
process.env.ODOO_INSTANCE = 'dpw';
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const net = require('net');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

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

const HM = 'freight.house.shipment'; const MM = 'freight.master.shipment'; const QM = 'shipment.quote'; const OPP = 'crm.prospect.opportunity'; const RR = 'rate.request'; const RL = 'rate.request.line';
const RC = 'house.shipment.charge.revenue'; const CC = 'house.shipment.charge.cost'; const MOVE = 'account.move'; const VR = 'vendor.invoice.request';
const ROLES = ['Super Admin', 'Company Admin', 'Sales Executive', 'Sales Manager', 'Pricing Executive', 'Pricing Manager', 'Operations Executive', 'Operations Manager', 'Documentation Executive', 'Customs Executive', 'Finance Executive', 'Finance Manager', 'Management', 'Vendor Portal User', 'Customer Portal User', 'Auditor'];

(async () => {
  await new Promise((r) => { sink.listen(0, '127.0.0.1', r); });
  const { User, UserGroup, PermissionGroup } = require('../src/models');
  const { sequelize } = require('../src/config/database');
  const { MODELS } = require('../src/odoo/registry');
  const login = await (await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@cargoflo.com', password: 'Admin@123' }) })).json();
  const token = { admin: login.data.accessToken };
  const http = async (who, path, body, method) => {
    const r = await fetch(`${BASE}${path}`, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(who ? { Authorization: `Bearer ${token[who]}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  const as = (who) => async (model, method, args = [], kwargs = {}) => { const j = await http(who, '/odoo-dpw/call', { model, method, args, kwargs }); return j.success ? j.result : { ERR: j.message || 'failed', status: j.status }; };
  const call = as('admin');
  const read1 = async (m, id, f) => (await call(m, 'read', [[id], f]))[0] || {};
  const first = async (m, domain) => { const r = await call(m, 'search', [domain], { limit: 1 }); return Array.isArray(r) && r.length ? r[0] : false; };
  let failed = 0;
  const ok = (label, cond, detail = '') => { if (!cond) failed += 1; console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${!cond ? `  ${typeof detail === 'string' ? detail : (JSON.stringify(detail) || '').slice(0, 500)}` : ''}`); return !!cond; };
  const need = (label, cond, detail) => { if (!ok(label, cond, detail)) throw new Error(`cannot go on after: ${label}`); };
  const denied = (label, r) => ok(`refused: ${label}`, r && r.status === 403, r);
  const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.02;
  const trash = [];
  const keep = (m, id) => { if (id && !id.ERR && !trash.some(([a, b]) => a === m && b === id)) trash.push([m, id]); return id; };
  const users = {};
  const stamp = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  const later = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);

  try {
    const admin = await User.findOne({ where: { email: 'admin@cargoflo.com' }, raw: true });
    for (const role of ROLES) {
      const email = `e2e-role-${role.toLowerCase().replace(/ /g, '-')}-${stamp}@example.test`;
      const g = await PermissionGroup.findOne({ where: { fullName: `Role / ${role}` } });
      if (!g) throw new Error(`role ${role} is missing`);
      const u = await User.create({ name: `E2E ${role}`, email, password: crypto.randomBytes(24).toString('hex'), role: 'user', status: 'active', companyId: admin.companyId });
      await UserGroup.create({ userId: u.id, groupId: g.id });
      users[role] = u;
      token[role] = jwt.sign({ id: u.id, email, role: 'user' }, process.env.JWT_SECRET, { expiresIn: '1h' });
    }
    ok('all 16 roles exist', true);
    const [sales, salesM, pricing, pricingM, ops, opsM, docs, customs, fin, finM, mgmt, auditor, compAdmin] = ['Sales Executive', 'Sales Manager', 'Pricing Executive', 'Pricing Manager', 'Operations Executive', 'Operations Manager', 'Documentation Executive', 'Customs Executive', 'Finance Executive', 'Finance Manager', 'Management', 'Auditor', 'Company Admin'].map(as);
    keep('ir.mail_server', await call('ir.mail_server', 'create', [{ name: 'E2E sink', smtp_host: '127.0.0.1', smtp_port: sink.address().port, smtp_encryption: 'none', sequence: -1000 }]));
    const tc = await call('ir.mail_server', 'test_smtp_connection', [[trash[0][1]]]);
    need('test mail server', tc.type === 'cf.notify', tc);

    // Masters.
    const me = await call(QM, 'default_get', [null]);
    const CO = Array.isArray(me.company_id) ? me.company_id[0] : me.company_id || await first('res.company', []);
    const co = await read1('res.company', CO, ['currency_id']);
    const cur = co.currency_id[0];
    const basis = await first('freight.measurement.basis', [['name', '=', 'Shipment']]);
    const unit = await first('uom.uom', [['name', '=', 'Units']]);
    const air = await first('transport.mode', [['name', '=', 'Air Freight']]);
    const exp = await first('shipment.type', [['code', '=', 'EXP']]);
    const imp = await first('shipment.type', [['code', '=', 'IMP']]);
    const cargo = await first('cargo.type', [['transport_mode_id', '=', air]]);
    const service = await first('freight.service.mode', [['code', '=', 'D2D']]) || await first('freight.service.mode', []);
    const pol = await first('freight.port', [['code', '=', 'DXB'], ['transport_mode_id', '=', air]]); const pod = await first('freight.port', [['code', '=', 'SIN'], ['transport_mode_id', '=', air]]);
    const products = (await call('product.product', 'search', [[]], { limit: 5, order: 'id asc' }));
    // [charge, cost, sell]
    const CH = [['Pickup', 200, 300], ['Freight', 1500, 1900], ['Customs clearance', 150, 250], ['Delivery', 300, 450], ['Handling', 100, 200]];

    // 1-2 Customer registration and onboarding.
    const customer = keep('res.partner', await sales('res.partner', 'create', [{ name: `E2E Expo Client ${stamp}`, email: 'client@example.test', is_company: true }]));
    need('1 sales registers the customer', !customer.ERR, customer);
    const vendors = [];
    for (const k of ['A', 'B']) vendors.push(keep('res.partner', await call('res.partner', 'create', [{ name: `E2E Vendor ${k} ${stamp}`, email: `vendor${k}@example.test`, is_company: true }])));
    let r = await sales('res.partner', 'action_send_customer_onboard_form', [[customer]]);
    const [form] = await call('partner.onboarding', 'search_read', [[['partner_id', '=', customer]]], { fields: ['id'], count: false });
    keep('partner.onboarding', form && form.id);
    ok('2 onboarding form is sent', !r.ERR && form && inbox.length === 1, r);

    // Portal logins get their contact through the group editor.
    const groupId = async (role) => (await PermissionGroup.findOne({ where: { fullName: `Role / ${role}` }, raw: true })).id;
    r = await http('admin', `/access/users/${users['Customer Portal User'].id}/groups`, { groupIds: [await groupId('Customer Portal User')], portalPartnerId: customer }, 'PUT');
    ok('customer login is linked to the contact', r.success, r);
    r = await http('admin', `/access/users/${users['Vendor Portal User'].id}/groups`, { groupIds: [await groupId('Vendor Portal User')], portalPartnerId: vendors[1] }, 'PUT');
    ok('vendor login is linked to the contact', r.success, r);
    r = await http('Customer Portal User', '/odoo-dpw/portal');
    ok('customer portal shows the onboarding form', r.success && r.data.onboarding.length === 1 && /^\/.+/.test(r.data.onboarding[0].link || ''), r);

    // 3-4 Lead and opportunity.
    const country = await first('res.country', [['code', '=', 'AE']]);
    r = await sales('crm.prospect', 'create', [{ name: `E2E Expo ${stamp}`, street1: 'x', company_id: CO }]);
    ok('missing mandatory fields are named', r.ERR && /street2|Street 2|Country/i.test(r.ERR), r);
    const prospect = keep('crm.prospect', await sales('crm.prospect', 'create', [{ name: `E2E Expo ${stamp}`, street1: 'Hall 1', street2: 'Expo Road', country_id: country, company_id: CO }]));
    need('3 prospect', !prospect.ERR, prospect);
    const uid = me.user_id && (Array.isArray(me.user_id) ? me.user_id[0] : me.user_id);
    const lead = keep('crm.prospect.lead', await sales('crm.prospect.lead', 'create', [{ name: `E2E Lead ${stamp}`, date: today, prospect_id: prospect, user_id: uid, stage_id: await first('crm.prospect.lead.stage', [['name', '=', 'Qualified']]), company_id: CO }]));
    need('3 lead', !lead.ERR, lead);
    const opp = keep(OPP, await sales(OPP, 'create', [{ name: `E2E Opportunity ${stamp}`, date: today, lead_id: lead, prospect_id: prospect, partner_id: customer, user_id: uid, company_id: CO, stage_id: await first('crm.prospect.opportunity.stage', [['name', '=', 'Created']]), transport_mode_id: air, shipment_type_id: exp, cargo_type_id: cargo, port_of_loading_id: pol, port_of_discharge_id: pod }]));
    need('4 opportunity', !opp.ERR, opp);
    r = await sales('crm.prospect.lead', 'action_open_opportunity', [[lead]]);
    const linked = r.domain && await call(OPP, 'search', [r.domain]);
    ok('lead opens its opportunity', Array.isArray(linked) && linked.includes(opp), r);

    // 5 Rate procurement on the opportunity.
    denied('sales asks vendors for rates', await as('Customs Executive')(OPP, 'action_rate_request', [[opp]]));
    r = await pricing(OPP, 'action_rate_request', [[opp]]);
    ok('5 Rate Request asks for vendors', r.type === 'cf.input' && r.method === 'cf_rate_vendors', r);
    r = await pricing(OPP, 'cf_rate_vendors', [[opp]], { value: vendors });
    ok('5 then for charges', r.type === 'cf.input' && r.method === 'cf_rate_charges', r);
    r = await pricing(OPP, 'cf_rate_charges', [[opp]], { value: products.slice(0, 5) });
    const reqs = await call(RR, 'search', [[['opportunity_id', '=', opp]]], { order: 'id asc' });
    if (Array.isArray(reqs)) for (const id of reqs) keep(RR, id);
    need('5 one request per vendor', !r.ERR && reqs.length === 2, r);
    r = await read1(RR, reqs[0], ['transport_mode_id', 'port_of_loading_id', 'rate_line_ids', 'name', 'access_token']);
    ok('5 request shows the route of the opportunity', r.transport_mode_id && r.transport_mode_id[0] === air && r.rate_line_ids.length === 5, r);
    let n = inbox.length;
    r = await pricing(RR, 'cf_send_rate_link', [[reqs[0]]], { value: 'vendorA@example.test' });
    ok('5 link is e-mailed', r.type === 'cf.notify' && inbox.length === n + 1, r);
    const tok = async (id) => (await read1(RR, id, ['access_token'])).access_token;
    const page = async (id, body) => http(null, `/odoo-dpw/public/vendor-rate/${await tok(id)}`, body);
    const quoteRates = async (id, factor) => { const p = await page(id); return page(id, { validity_date: later, lines: p.data.lines.map((l, i) => ({ id: l.id, rate: CH[i][1] * factor })) }); };
    r = await page(reqs[0]);
    ok('5 vendor page opens without sign-in', r.success && r.data.open && r.data.lines.length === 5, r);
    ok('5 a line of another request is refused', (await page(reqs[0], { validity_date: later, lines: [{ id: 999999999, rate: 1 }] })).status === 422);
    ok('5 an expired validity is refused', (await page(reqs[0], { validity_date: '2020-01-01', lines: [{ id: r.data.lines[0].id, rate: 1 }] })).status === 422);
    const line1 = (await page(reqs[0])).data.lines[0].id;
    r = await page(reqs[0], { save: true, lines: [{ id: line1, rate: 7, remarks: 'later' }, { id: 999999999, rate: 1 }] });
    const kept = await page(reqs[0]);
    ok('5 saved rates come back to the vendor and are not sent', r.success && kept.data.open && kept.data.saved && kept.data.lines[0].rate === 7 && !(await read1(RR, reqs[0], ['rate_total'])).rate_total, { r, kept });
    r = await quoteRates(reqs[0], 1.2);
    ok('5 vendor A sends rates', r.success, r);
    ok('5 rates are sent once', (await quoteRates(reqs[0], 1)).status === 409);
    r = await http('Vendor Portal User', '/odoo-dpw/portal');
    ok('5 vendor B sees the request in the portal, not A', r.success && r.data.rateRequests.length === 1 && r.data.rateRequests[0].open && !r.data.quotes, r);
    r = await quoteRates(reqs[1], 1.1);
    ok('5 vendor B sends rates', r.success, r);
    // Renegotiate with B down to the target cost.
    ok('5 renegotiate needs a counter rate', /counter rate/.test((await pricing(RR, 'cf_renegotiate', [[reqs[1]]])).ERR || ''));
    const bl = (await read1(RR, reqs[1], ['rate_line_ids'])).rate_line_ids;
    for (const [i, id] of bl.entries()) await pricing(RL, 'write', [[id], { counter_rate: CH[i][1] }]);
    r = await pricing(RR, 'cf_renegotiate', [[reqs[1]]]);
    ok('5 renegotiate', r === true, r);
    r = await quoteRates(reqs[1], 1);
    ok('5 vendor B agrees', r.success && near((await read1(RR, reqs[1], ['rate_total'])).rate_total, 2250), r);
    r = await http('admin', `/odoo-dpw/report/rate_summary?res_id=${opp}&source=opportunity`);
    ok('5 rate summary compares both', r.success && (r.result || r.data).rows.length === 2, r);
    r = await pricing(RR, 'cf_select_rate', [[reqs[1]]]);
    ok('5 rate of B is used', !r.ERR, r);
    r = await pricing(OPP, 'send_rate_request_for_approval', [[opp]]);
    ok('5 sent for pricing approval', !r.ERR, r);
    denied('pricing executive approves pricing', await pricing(OPP, 'cf_approve_pricing', [[opp]]));
    r = await pricingM(OPP, 'cf_approve_pricing', [[opp]]);
    ok('5 pricing manager approves', r === true && (await read1(OPP, opp, ['pricing_state'])).pricing_state === 'approved', r);

    // 6 Quotation from the opportunity: costs come from the chosen rate.
    r = await sales(OPP, 'action_create_quotation', [[opp]]);
    const d = await call(QM, 'default_get', [null]);
    const qv = { ...d, client_id: customer, opportunity_id: opp, company_id: CO, user_id: uid, transport_mode_id: air, shipment_type_id: exp, cargo_type_id: cargo, service_mode_id: service, port_of_loading_id: pol, port_of_discharge_id: pod };
    let quote = r && r.res_id;
    if (!quote) quote = await sales(QM, 'create', [qv]);
    keep(QM, quote);
    need('6 quotation', !quote.ERR, { r, quote });
    let ql = await call('shipment.quote.line', 'search_read', [[['quotation_id', '=', quote]]], { fields: ['service_name', 'cost_amount_rate', 'creditor_partner_id'], order: 'id asc', count: false });
    need('6 costs are carried from the chosen rate', Array.isArray(ql) && ql.length === 5 && ql.every((l, i) => near(l.cost_amount_rate, CH[i][1]) && l.creditor_partner_id[0] === vendors[1]), ql);
    await call(QM, 'write', [[quote], { quotation_line_ids: ql.map((l, i) => [1, l.id, { service_name: CH[i][0], sell_amount_rate: CH[i][2], sell_currency_id: cur, sell_conversion_rate: 1, debtor_partner_id: customer }]) }]);
    r = await read1(QM, quote, ['name', 'estimated_total_cost', 'estimated_total_revenue', 'estimated_profit', 'estimated_margin_percent']);
    ok('6 cost 2,250, sell 3,100, profit 850, margin 27.42 %', near(r.estimated_total_cost, 2250) && near(r.estimated_total_revenue, 3100) && near(r.estimated_profit, 850) && near(r.estimated_margin_percent, 27.42), r);
    r = await sales(QM, 'cf_send_pricing', [[quote]]);
    ok('6 quote to pricing approval', !r.ERR, r);
    denied('sales manager approves pricing', await salesM(QM, 'cf_approve_pricing', [[quote]]));
    r = await pricingM(QM, 'cf_reject_pricing', [[quote]], { value: 'Check the freight' });
    ok('6 pricing can be rejected with a reason', r === true && (await read1(QM, quote, ['state'])).state === 'renegotiate', r);
    await sales(QM, 'cf_send_pricing', [[quote]]);
    r = await pricingM(QM, 'cf_approve_pricing', [[quote]]);
    ok('6 pricing approved', r === true && (await read1(QM, quote, ['state'])).state === 'draft', r);

    // 7 Approval, publish, customer decision in the portal.
    r = await sales(QM, 'action_send_quote_internal_approval', [[quote]]);
    ok('7 sent for approval', !r.ERR, r);
    denied('sales executive approves the quote', await sales(QM, 'approve_quote_internal_team', [[quote]]));
    denied('sales executive approves by changing the status', await sales(QM, 'cf_set_state', [[quote]], { value: 'approved' }));
    denied('sales executive approves by writing the status', await sales(QM, 'write', [[quote], { state: 'approved' }]));
    r = await salesM(QM, 'approve_quote_internal_team', [[quote]]);
    ok('7 sales manager approves', !r.ERR, r);
    r = await sales(QM, 'action_option_publish_confirm_wizard', [[quote]]);
    ok('7 quote is published', !r.ERR && (await read1(QM, quote, ['state'])).state === 'sent', r);
    r = await http('Customer Portal User', '/odoo-dpw/portal');
    const pq = r.success && r.data.quotes[0];
    ok('7 customer sees the quote, no cost or margin', pq && pq.lines.length === 5 && !/cost|margin|profit|creditor/i.test(JSON.stringify(r.data)), r);
    ok('7 a rejection needs a reason', (await http('Customer Portal User', `/odoo-dpw/portal/quote/${quote}`, { decision: 'reject' })).status === 422);
    ok('7 the vendor login cannot answer quotes', (await http('Vendor Portal User', `/odoo-dpw/portal/quote/${quote}`, { decision: 'accept' })).status === 403);
    r = await http('Customer Portal User', `/odoo-dpw/portal/quote/${quote}`, { decision: 'accept' });
    ok('7 customer accepts', r.success && (await read1(QM, quote, ['state'])).state === 'accept', r);
    ok('7 only once', (await http('Customer Portal User', `/odoo-dpw/portal/quote/${quote}`, { decision: 'accept' })).status === 409);

    // 8 House shipment.
    denied('sales creates the shipment', await sales(QM, 'action_create_shipment', [[quote]]));
    r = await ops(QM, 'action_create_shipment', [[quote]]);
    let [house] = await call(HM, 'search', [[['shipment_quote_id', '=', quote]]]);
    if (!house && r && r.res_id) house = r.res_id;
    need('8 house shipment from the quote', !!house, r);
    keep(HM, house);
    const h = await read1(HM, house, ['shipment_quote_id', 'revenue_charge_ids', 'cost_charge_ids', 'state', 'booking_nomination_no']);
    ok('8 quote reference kept', h.shipment_quote_id && h.shipment_quote_id[0] === quote, h);
    let rev = await call(RC, 'search', [[['house_shipment_id', '=', house]]], { order: 'id asc' });
    let cost = await call(CC, 'search', [[['house_shipment_id', '=', house]]], { order: 'id asc' });
    if (!rev.length) {
      await ops(HM, 'action_fetch_from_quote', [[house]]);
      rev = await call(RC, 'search', [[['house_shipment_id', '=', house]]], { order: 'id asc' }); cost = await call(CC, 'search', [[['house_shipment_id', '=', house]]], { order: 'id asc' });
    }
    need('8 expected revenue and costs are on the job', rev.length === 5 && cost.length === 5, { rev, cost });
    rev.forEach((id) => keep(RC, id)); cost.forEach((id) => keep(CC, id));

    // 9-10 Master and carrier booking.
    r = await opsM(HM, 'action_create_master_shipment', [[house]]);
    const master = keep(MM, r.res_id || ((await read1(HM, house, ['parent_id'])).parent_id || [])[0]);
    need('9 master shipment', !!master, r);
    if (!(await read1(HM, house, ['parent_id'])).parent_id) await opsM(HM, 'write', [[house], { parent_id: master }]);
    ok('9 house is in the master', ((await read1(HM, house, ['parent_id'])).parent_id || [])[0] === master);
    r = await ops(MM, 'write', [[master], { carrier_booking_reference_number: `BK${stamp}`, etd_time: `${today} 10:00:00`, eta_time: `${later} 10:00:00`, voyage_number: 'EK354' }]);
    ok('10 carrier booking', !r.ERR && (await read1(MM, master, ['carrier_booking_reference_number'])).carrier_booking_reference_number === `BK${stamp}`, r);

    // 11 Documentation, customs.
    r = await docs(HM, 'write', [[house], { hbl_number: `E2EHBL${stamp}` }]);
    ok('11 documentation enters the bill of lading', !r.ERR, r);
    denied('documentation enters charges', await docs(CC, 'write', [[cost[0]], { quantity: 2 }]));
    denied('documentation enters charges through the job', await docs(HM, 'write', [[house], { cost_charge_ids: [[1, cost[0], { quantity: 2 }]] }]));
    r = await customs(HM, 'write', [[house], { boe_number: `BOE${stamp}` }]);
    ok('11 customs enters the bill of entry', !r.ERR, r);
    denied('customs changes the shipment', await customs(HM, 'write', [[house], { hbl_number: 'x' }]));

    // 12 Milestones.
    r = await ops(HM, 'action_update_milestones_for_shipment', [[house]]);
    ok('12 tracking milestones', !r.ERR, r);

    // 13 Vendor billing: the request, the vendor's page, the approval.
    r = await fin(CC, 'action_vendor_invoice_request_from_charges', [cost]);
    const vr = keep(VR, r.res_id);
    need('13 vendor bill request', !!vr, r);
    r = await http('Vendor Portal User', '/odoo-dpw/portal');
    const br = r.success && r.data.billRequests[0];
    need('13 vendor sees it in the portal', br && br.open && br.link, r);
    const vt = br.link.split('/').pop();
    const vp = await http(null, `/odoo-dpw/public/vendor-bill/${vt}`);
    r = await http(null, `/odoo-dpw/public/vendor-bill/${vt}`, { bill_number: `E2E-${stamp}`, bill_date: today, file: { name: 'bill.pdf', content: Buffer.from('%PDF-1.4 test').toString('base64') }, lines: vp.data.lines.map((l) => ({ charge_id: l.charge_id, quantity: 1, rate: CH[cost.indexOf(l.charge_id)][1] + (cost.indexOf(l.charge_id) === 1 ? 50 : 0) })) });
    ok('13 vendor submits, freight 50 above the agreed cost', r.success, r);
    denied('finance executive approves the bill', await fin(VR, 'action_approve', [[vr]]));
    r = await finM(VR, 'action_approve', [[vr]]);
    const bills = (await read1(VR, vr, ['bill_ids'])).bill_ids || [];
    bills.forEach((b) => keep(MOVE, b));
    need('13 finance manager approves, a bill is made', bills.length === 1, r);

    // 16a Closing too early lists what is open.
    r = await opsM(HM, 'cf_set_state', [[house]], { value: 'job_close' });
    ok('16 closing lists open points', r.type === 'cf.input' && /not invoiced/.test(r.input.message || ''), r);
    ok('16 closing with open points needs a reason', /why/.test((await opsM(HM, 'cf_close_job', [[house]], { value: ' ' })).ERR || ''));
    denied('operations executive closes the job', await ops(HM, 'cf_set_state', [[house]], { value: 'job_close' }));

    // 14 Customer billing.
    denied('operations makes the invoice', await ops(RC, 'action_create_customer_invoice', [rev]));
    r = await fin(RC, 'action_create_customer_invoice', [rev]);
    const invs = r.res_id ? [r.res_id] : ((r.domain || [])[0] || [])[2] || [];
    invs.forEach((i) => keep(MOVE, i));
    need('14 customer invoice', invs.length === 1, r);
    for (const id of [...bills, ...invs]) {
      const p = await finM(MOVE, 'action_post', [[id]]);
      const mv = await read1(MOVE, id, ['state', 'amount_untaxed', 'move_type']);
      ok(`14 ${mv.move_type === 'out_invoice' ? 'invoice of 3,100' : 'bill of 2,300'} is posted`, mv.state === 'posted' && near(mv.amount_untaxed, mv.move_type === 'out_invoice' ? 3100 : 2300), p.ERR ? p : mv);
    }
    r = await http('Customer Portal User', '/odoo-dpw/portal');
    ok('14 customer sees invoice and shipment', r.success && r.data.invoices.length === 1 && r.data.shipments.length === 1, r);

    // 15 Reconciliation.
    r = await http('Finance Manager', `/odoo-dpw/report/job_reconciliation?res_id=${house}&source=house`);
    const rows = r.success ? (r.result || r.data).rows : [];
    const profit = rows.find((x) => x.cells[0] === 'Profit');
    ok('15 profit 850 expected, 800 actual', profit && near(profit.cells[2], 850) && near(profit.cells[3], 800), rows.length ? rows.map((x) => x.cells) : r);
    ok('15 the freight difference is shown', rows.some((x) => /More billed/.test(x.cells[5]) && near(x.cells[4], -50)), rows.map((x) => x.cells));
    r = await http('Management', '/odoo-dpw/report/reconciliation');
    ok('15 reconciliation of all jobs', r.success && (r.result || r.data).rows.some((x) => x.open && x.open.res_id === house), r.message || 'job missing');

    // 16 Closure.
    r = await opsM(HM, 'cf_set_state', [[house]], { value: 'job_close' });
    ok('16 only the difference is left', r.type === 'cf.input' && /more billed/.test(r.input.message) && !/not invoiced/.test(r.input.message), r);
    r = await opsM(HM, 'cf_close_job', [[house]], { value: 'Vendor surcharge accepted' });
    ok('16 job is closed', r === true && (await read1(HM, house, ['state'])).state === 'job_close', r);

    // 17 Reports, audit log.
    r = await http('Management', '/odoo-dpw/report/shipment_dashboard');
    ok('17 management opens the dashboards', r.success, r);
    r = await http('Auditor', '/odoo-dpw/report/audit_log');
    ok('17 auditor sees the closure in the audit log', r.success && JSON.stringify((r.result || r.data).rows).includes('Vendor surcharge accepted'), r.message || 'entry missing');
    denied('management opens the audit log', await http('Management', '/odoo-dpw/report/audit_log'));

    // What the other roles may not do.
    denied('auditor changes a job', await auditor(HM, 'write', [[house], { hbl_number: 'x' }]));
    denied('management changes a quote', await mgmt(QM, 'write', [[quote], { name: 'x' }]));
    denied('sales opens invoices', await sales(MOVE, 'search_read', [[]], { fields: ['name'], limit: 1 }));
    denied('company admin changes a job', await compAdmin(HM, 'write', [[house], { hbl_number: 'x' }]));
    denied('customer login opens the ERP', await as('Customer Portal User')(HM, 'search_read', [[]], { fields: ['id'], limit: 1 }));
    denied('vendor login opens the ERP menus', await http('Vendor Portal User', '/odoo-dpw/menus'));
    for (const [role, want, no] of [['Sales Executive', /Quote/, /Audit Log/], ['Finance Executive', /Invoice/, /Audit Log/], ['Auditor', /Audit Log/, null]]) {
      const names = ((await http(role, '/odoo-dpw/menus')).result || []).map((m) => m.path || m.name).join('|');
      ok(`menus of ${role}`, want.test(names) && !(no && no.test(names)), names.slice(0, 300));
    }

    // Company Admin and full access.
    const sup = await groupId('Super Admin');
    denied('company admin gives full access', await http('Company Admin', `/access/users/${users.Auditor.id}/groups`, { groupIds: [sup] }, 'PUT'));
    denied('company admin changes the main administrator', await http('Company Admin', `/access/users/${admin.id}/groups`, { groupIds: [] }, 'PUT'));
    denied('company admin gives the admin role', await http('Company Admin', `/users/${users.Auditor.id}`, { role: 'admin' }, 'PUT'));
    r = await http('Company Admin', '/users');
    ok('company admin lists users', r.success, r);
    denied('sales lists users', await http('Sales Executive', '/users'));
    r = await http('Super Admin', '/odoo-dpw/menus');
    ok('super admin has every menu', r.success && r.result.length === (await http('admin', '/odoo-dpw/menus')).result.length, r);

    // Re-export of an import job.
    const hd = await call(HM, 'default_get', [null]);
    const base = { ...hd, client_id: customer, company_id: CO, shipment_date: today, service_mode_id: service, transport_mode_id: air, cargo_type_id: cargo, hbl_number_type: hd.hbl_number_type || 'manual', state: 'booked' };
    for (const k of ['user_id', 'sales_agent_id']) if (!base[k]) base[k] = uid;
    const inbound = keep(HM, await call(HM, 'create', [{ ...base, shipment_type_id: imp, origin_port_un_location_id: pod, destination_port_un_location_id: pol }]));
    need('import job', !inbound.ERR, inbound);
    r = await ops(HM, 'action_gen_reexport_shipment', [[inbound]]);
    const out = keep(HM, r.res_id);
    const o = out ? await read1(HM, out, ['shipment_type_id', 'origin_port_un_location_id', 'client_id']) : {};
    ok('re-export job starts where the import ended', out && /Re-Export/i.test(o.shipment_type_id[1]) && o.origin_port_un_location_id && o.origin_port_un_location_id[0] === pol && o.client_id[0] === customer, out ? o : r);
    ok('it is made once', /already re-exported/.test((await ops(HM, 'action_gen_reexport_shipment', [[inbound]])).ERR || ''));
    const via = async (id, b) => { const x = await ops(HM, b, [[id]]); return x.domain ? call(HM, 'search', [x.domain]) : x; };
    const l1 = await via(inbound, 'action_open_re_export_job'); const l2 = out ? await via(out, 'action_open_import_job') : [];
    ok('both jobs link to each other', l1[0] === out && l2[0] === inbound, { l1, l2 });
  } catch (e) { failed += 1; console.log('FAIL  stopped:', e.stack); } finally {
    // Posted entries cannot be deleted through the API: this script's own go
    // from the tables, by id.
    for (const [, id] of trash.filter(([m]) => m === MOVE)) {
      await MODELS['account.move.line'].destroy({ where: { move_id: id } });
      await MODELS[MOVE].destroy({ where: { id } });
    }
    for (const [m, id] of trash.filter(([x]) => x !== MOVE).reverse()) { const r = await call(m, 'unlink', [[id]]); if (r && r.ERR && !/not found|does not exist/i.test(r.ERR)) console.log(`left over: ${m} ${id}: ${r.ERR}`); }
    for (const u of Object.values(users)) { await UserGroup.destroy({ where: { userId: u.id } }); await u.destroy({ force: true }).catch((e) => console.log(`left over: user ${u.email}: ${e.message}`)); }
    await sequelize.close();
    sink.close();
  }
  console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
  process.exit(failed ? 1 : 0);
})();
