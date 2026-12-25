// QA run of the CargoFlo clone against the freight-forwarding test brief.
// 24 shipment scenarios, each taken through enquiry -> quote -> approval ->
// booking -> job file and legs -> cargo -> documents -> customs -> charges ->
// milestones -> invoices / bills -> payment -> profit -> ledger -> reports ->
// roles, through the same /api/odoo-dpw calls the screens make.
// Records are kept; every name starts with E2E-QA-.
// Writes docs/qa/dpw-qa-results.json and docs/qa/dpw-qa-report.md.
//   node scripts/qa-dpw-scenarios.js              every scenario
//   node scripts/qa-dpw-scenarios.js --only 1,4   some scenarios
process.env.ODOO_INSTANCE = 'dpw';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
process.env.NODE_ENV = 'qa'; // no SQL echo from the role-user setup
const jwt = require('jsonwebtoken');

const BASE = process.env.CARGOFLO_API || 'http://[::1]:5000/api';
const OUT = path.join(__dirname, '..', '..', 'docs', 'qa');
const oi = process.argv.indexOf('--only');
const ONLY = oi > 0 ? process.argv[oi + 1].split(',').map(Number) : null;
const HM = 'freight.house.shipment';
const MM = 'freight.master.shipment';
const REV = 'house.shipment.charge.revenue';
const COST = 'house.shipment.charge.cost';

// ── Defect catalog: [severity, screen, title, steps to reproduce] ─────────────
const DEF = {
  NEW_STATE: ['Critical', 'Sales & CRM > Quotes > New', 'New quote opens with no status, so Customer and every "editable in Draft" field is locked', 'Quotes > Create: Quotation Number, Customer, Date, Transport Mode... have no input; only Sales Agent, Company, Tags, Pricing Team and Transit Days can be typed. The form gets no default status (Odoo starts it in Draft), and the view makes Customer read-only outside Draft. A quote cannot be keyed on screen at all. Same root cause leaves new house / master shipments and opportunities with no status.'],
  DEF_CO: ['High', 'Quotes / Opportunity / House / Master Shipment > New', 'New records do not default Company, Responsible and Sales Agent', 'Click New on a quote or house shipment and save: "The following fields are invalid: Company, Sales Agent". Odoo fills these with the current company and user; here they must be picked by hand every time.'],
  MD_REEFER: ['Medium', 'Configuration > Container Types (master data)', 'Reefer containers are never flagged refrigerated', 'In the CargoFlo masters 40RE / 20RE have no container category and the category "Refrigerated ISO containers" has Is Refrigerated unticked, so a 40RE line never shows as reefer. Same data as the live instance: fix the masters (category + flag).'],
  MD_OOG: ['Medium', 'Configuration > Container Types (master data)', 'Flat racks are never flagged out-of-gauge', 'In the CargoFlo masters 40FR is filed under "Dry storage container" and "Flat rack container" has Is OOG unticked, so OOG checks never trigger. Same data as the live instance.'],
  ENQ_QUOTE: ['High', 'Sales & CRM > Opportunity', '"Create Quote" on an opportunity is not available', 'Open an opportunity and click Create Quote: "action_create_quotation is not available in this build yet".'],
  Q_NUM: ['High', 'Sales & CRM > Quotes', 'Quotes get no quote number', 'Create a quote and save it: the quote number stays empty or "New".'],
  Q_LINE: ['High', 'Quotes > Charges', 'Quote charge lines do not compute Total Sell, Total Cost or Margin', 'Add a charge line (qty 2, sell 100, cost 80) and save: totals and margin stay 0.'],
  Q_TOT: ['High', 'Quotes > Totals', 'Quote estimated revenue / cost / profit are not computed', 'Save a quote with charge lines: Estimated Revenue, Cost and Profit stay empty.'],
  Q_WT: ['Medium', 'Quotes > Cargo', 'Quote chargeable weight / W-M not computed', 'Enter gross weight and volume on a quote: Chargeable stays 0.'],
  Q_WF: ['High', 'Quotes', 'Quote approval workflow buttons are not available', 'On a draft quote click Send for Approval, Approve or Publish Quote: "not available in this build yet". Only Change Status moves the quote.'],
  Q_CONV: ['Critical', 'Quotes', '"Convert To Shipment" does not create the booking', 'Approve a quote and click Convert To Shipment: "action_create_shipment is not available". The operator must re-key the whole job in Operations.'],
  H_NUM: ['Critical', 'Operations > House Shipment', 'House shipments get no job / booking number', 'Create a house shipment and save: Booking/Nomination No. (the job number) stays empty.'],
  H_LEG: ['Medium', 'House Shipment > Routes', 'Route legs are not numbered', 'Add several route legs: Leg No. stays empty instead of 1, 2, 3...'],
  P_VOL: ['High', 'House Shipment > Packages', 'Package volume and volumetric weight are not computed from the dimensions', 'Add a package line 4 x 100x80x60 cm: Volume and Volumetric Weight stay 0 (expected 1.92 m3, 320 kg at 1:6000).'],
  H_WT: ['High', 'House Shipment > Cargo totals', 'Gross weight / volume / package count are not rolled up from the cargo lines', 'Tick Auto Update Weight/Volume, add packages or containers: the header totals stay 0.'],
  H_CHW: ['High', 'House Shipment > Cargo totals', 'Chargeable weight (air 1:6000) and W/M (sea) are not computed', 'Add air packages whose volumetric weight exceeds gross: Chargeable stays 0 instead of max(gross, volumetric).'],
  H_TEU: ['Medium', 'House Shipment > Containers', 'TEU total is not computed from the containers', 'Add 2 x 40HC: TEU stays 0 instead of 4.'],
  DOC_STATE: ['High', 'House Shipment > Change Status', 'Document status (HBL / HAWB / HLR generated) cannot be reached', 'Use Change Status to move the job to the document-generated state.'],
  DOC_PRINT: ['High', 'House Shipment > Print', 'No B/L, HAWB, CMR or packing list print templates', 'Open a house shipment and look for Print > Bill of Lading / HAWB / CMR / Packing List: none exist (the instance print templates were never extracted).'],
  MS_CREATE: ['High', 'House Shipment', '"Create Master Shipment" is not available', 'On a booked house click Create Master Shipment: "not available in this build yet".'],
  MS_ATTACH: ['High', 'Master Shipment', '"Attach Houses" is not available', 'On a master shipment click Attach Houses: "not available in this build yet".'],
  MS_ROLL: ['Medium', 'Master Shipment', 'Master shipment totals are not rolled up from its houses', 'Attach two houses to a master: house count, weight and volume on the master stay 0.'],
  MAWB: ['High', 'Master Shipment > MAWB', 'MAWB number cannot be fetched from the MAWB stock', 'On an air master click Fetch MAWB Stocks: "not available"; picking a stock line by hand does not mark it used.'],
  CUS_SAVE: ['High', 'House Shipment > Customs', 'Customs declaration details are not saved', 'Fill customs declaration number/date and add a customs document: values are lost on reload.'],
  EV_STATE: ['Medium', 'House Shipment > Milestones', 'Milestones do not move the shipment status', 'Add milestone "Departed from Origin Port" with an actual date: status stays Booked/Generated instead of In Transit; same for Arrived and Delivered.'],
  EV_FETCH: ['Medium', 'House Shipment', '"Fetch Milestones" fails', 'Click Fetch Milestones on a house shipment with route legs.'],
  CH_ONCH: ['High', 'House Shipment > Charges', 'Choosing a charge currency does not fill the exchange rate', 'Add a revenue charge in EUR: Conversion Rate is not filled from the currency rates.'],
  CH_TOT: ['Critical', 'House Shipment > Charges', 'Charge totals are not computed when charges are entered', 'Add a charge qty 2 x 100 USD: Total (charge currency) and Total (company currency) stay 0 until Update Exchange Rate is pressed per charge.'],
  CH_RATE: ['High', 'House Shipment > Charges > Update Exchange Rate', 'Update Exchange Rate ignores the working company\'s rates', 'Company 16 rate AED 3.6725/USD; press Update Exchange Rate on an AED charge: conversion uses another company\'s rate.'],
  H_ROLL: ['Critical', 'House Shipment > Profitability', 'Job estimated revenue, cost and margin are not computed', 'Enter revenue and cost charges on a job: Estimated Revenue / Cost / Margin and charge totals on the job stay 0.'],
  H_RECV: ['High', 'House Shipment > Profitability', 'Received revenue is not updated after the customer pays', 'Invoice the job and register the full payment: Received Revenue stays 0.'],
  INV_MAKE: ['Critical', 'House Shipment > Charges > Create Invoice', 'Customer invoice cannot be created from the job charges', 'Select the revenue charges and run Create Invoice.'],
  INV_AMT: ['Critical', 'Accounting > Customer Invoice', 'Invoice amounts or VAT do not match the job charges', 'Create the invoice from the charges and compare untaxed / VAT / total.'],
  CUR_SPLIT: ['Medium', 'House Shipment > Charges > Create Invoice', 'A job billed in several currencies produces one invoice per currency', 'Bill a job with AED and USD charges: two invoices are created; there is no option to bill all charges in one invoice currency.'],
  BILL_MAKE: ['Critical', 'House Shipment > Charges > Create Vendor Bill', 'Vendor bills cannot be created from the job costs', 'Select the cost charges and run Create Vendor Bill.'],
  BILL_AMT: ['Critical', 'Accounting > Vendor Bill', 'Vendor bill amounts or VAT do not match the job costs', 'Create the bills from the cost charges and compare.'],
  GL: ['Critical', 'Accounting > Journal Items', 'Invoice / bill journal entries post to the wrong ledgers or do not balance', 'Post the invoice and open its Journal Items.'],
  PAY: ['High', 'Accounting > Register Payment', 'Customer payment cannot be registered against the job invoice', 'Open the posted invoice, Register Payment for the full amount.'],
  REP_DASH: ['High', 'Dashboard > Shipment Dashboard', 'Shipment Dashboard "Profit by Customer" shows 0 for invoiced jobs', 'Open Dashboard > Shipment Dashboard after invoicing a job: revenue / cost / margin for the customer are 0.'],
  REP_PROFIT: ['High', 'Operations > Reporting > Shipment Profit Report', 'Shipment Profit Report PDF / XLSX buttons are not available', 'Open the report, set dates, click XLSX or PDF: "not available in this build yet".'],
  REP_INVAN: ['Medium', 'Accounting > Reporting > Invoice Analysis', 'Invoice Analysis does not list posted invoices', 'Post a customer invoice and open Invoice Analysis: the invoice is not there.'],
  ACL_OPS: ['High', 'Roles: Operations / Operation Manager', 'Operation Manager cannot edit CargoFlo shipments', 'Log in as a user in group Operations / Operation Manager and edit a house shipment: "You are not allowed to write". CargoFlo freight models are guarded by the Agency configuration permission (nvocc.config), where this group has read only.'],
  ACL_BILL: ['High', 'Roles: Invoicing / Billing', 'Billing user cannot open CargoFlo shipments', 'Log in as a user in group Invoicing / Billing and open a house shipment: access denied (nvocc.config read missing).'],
  ACL_BILL_W: ['High', 'Roles: Invoicing / Billing', 'Billing user can edit operational shipment data', 'Log in as Invoicing / Billing and edit a house shipment field.'],
  ACL_SALES: ['High', 'Roles: Sales & CRM / Salesman', 'Salesman cannot open CargoFlo quotes', 'Log in as a user in group Sales & CRM / Salesman and open Sales > Quotes: access denied (quotes are guarded by nvocc.config).'],
  VAL_REQ: ['High', 'House Shipment', 'A house shipment saves without a customer', 'Create a house shipment with no Customer: it saves.'],
  VAL_NEG: ['Medium', 'House Shipment > Packages', 'Negative weights / volumes are accepted', 'Enter -500 kg gross weight on a package: it saves.'],
  VAL_DATE: ['Medium', 'House Shipment', 'ETA earlier than ETD is accepted', 'Set ETD after ETA on a house shipment: it saves.'],
  VAL_BADDATE: ['Medium', 'House Shipment', 'An impossible date is accepted', 'Send shipment date 2026-13-45: it saves.'],
  VAL_QTY: ['Medium', 'Quotes > Charges', 'Negative charge quantity is accepted', 'Enter quantity -2 on a quote charge line: it saves.'],
  VAL_DG: ['High', 'House Shipment > Dangerous Goods', 'Dangerous goods shipment saves without UN number or class', 'Tick Is Hazardous on a house shipment, leave UN number and class empty, save: it saves.'],
  VAL_REEFER: ['High', 'House Shipment > Containers', 'Reefer container saves without a set temperature', 'Add a 40RE container without temperature: it saves.'],
  VAL_OOG: ['Low', 'House Shipment > Containers', 'Out-of-gauge (flat rack) container gives no warning without over-dimensions', 'Add a 40FR container with no over length / width / height: no warning.'],
  CANCEL_INV: ['High', 'House Shipment > Change Status', 'A shipment in transit with a posted invoice can be cancelled without any check', 'Post an invoice for an in-transit job, Change Status to Cancelled: accepted with no warning, invoice left open.'],
  AMEND_LOG: ['Medium', 'House Shipment > Chatter', 'Amendments to a booking are not logged', 'Change vessel / voyage / ETA on an in-transit job: no change history is recorded on the job.'],
  SPLIT: ['Medium', 'Quotes', 'Quote does not show the shipments booked from it', 'Book two partial shipments against one quote: the quote shipment count stays 0.'],
  MASTER_NEW: ['High', 'Operations > Master Shipment', 'Master shipment cannot be created', 'Operations > Master Shipment > New, fill carrier, ports, save.'],
};
const SEV = ['Critical', 'High', 'Medium', 'Low'];

// ── Small helpers ─────────────────────────────────────────────────────────────
const p2 = (x) => String(x).padStart(2, '0');
const dt = (n, h = 10) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(h)}:00:00`; };
const date = (n) => dt(n).slice(0, 10);
const r2 = (x) => Math.round(x * 100) / 100;
const r3 = (x) => Math.round(x * 1000) / 1000;
const sum = (a, f) => a.reduce((s, x) => s + (Number(typeof f === 'function' ? f(x) : x[f]) || 0), 0);
const near = (a, b, tol = 0.02) => Math.abs((Number(a) || 0) - (Number(b) || 0)) <= tol;
const idOf = (v) => (Array.isArray(v) ? v[0] : v);
const fmt = (v) => (v === undefined || v === null || v === false ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

let H; // admin headers
const rpc = async (model, method, args = [], kwargs = {}, hdr = H) => {
  const r = await fetch(`${BASE}/odoo-dpw/call`, { method: 'POST', headers: hdr, body: JSON.stringify({ model, method, args, kwargs }) });
  const j = await r.json().catch(() => ({}));
  if (!j.success) throw Object.assign(new Error(j.message || `HTTP ${r.status}`), { status: r.status });
  return j.result;
};
const tryRpc = async (...a) => { try { return { ok: true, res: await rpc(...a) }; } catch (e) { return { ok: false, err: e.message, status: e.status }; } };
const getJSON = async (p, hdr = H) => { const r = await fetch(`${BASE}${p}`, { headers: hdr }); return r.json().catch(() => ({})); };
const read1 = async (m, id, f) => (await rpc(m, 'read', [[id], f]))[0];
const readMany = async (m, ids, f) => (ids && ids.length ? rpc(m, 'read', [ids, f]) : []);
const searchRead = async (m, domain, fields, extra = {}) => (await rpc(m, 'search_read', [], { domain, fields, ...extra })).records;
const memo = new Map();
const once = async (k, fn) => { if (!memo.has(k)) memo.set(k, await fn()); return memo.get(k); };
const firstId = async (m, domain, soft = false) => {
  const r = (await searchRead(m, domain, ['id'], { limit: 1 }))[0];
  if (!r && !soft) throw new Error(`No ${m} matching ${JSON.stringify(domain)}`);
  return r ? r.id : false;
};
const fieldsOf = (m) => once(`f:${m}`, () => rpc(m, 'fields_get'));
const actionIds = (a) => (a && a.res_id ? [a.res_id] : (a && a.domain && a.domain[0] ? a.domain[0][2] : []));
let UID;
// New-record defaults, then what the operator has to pick by hand when they are missing.
const newVals = async (m) => {
  const d = await rpc(m, 'default_get', [null]);
  const f = await fieldsOf(m);
  const miss = ['company_id', 'user_id', 'sales_agent_id'].filter((k) => f[k] && f[k].required && !d[k]);
  if (!memo.has(`dc${m}`)) {
    memo.set(`dc${m}`, 1);
    check('Defaults', `New ${m} prefills company / responsible / sales agent`, 'prefilled', miss.length ? `empty: ${miss.join(', ')}` : 'prefilled', !miss.length, 'DEF_CO');
  }
  for (const k of miss) d[k] = k === 'company_id' ? CID : UID;
  if (f.state && f.state.type === 'selection' && !memo.has(`ds${m}`)) {
    memo.set(`ds${m}`, 1);
    const first = (f.state.selection || [[]])[0][0];
    check('Defaults', `New ${m} starts in its first status (${first})`, first, d.state || 'no status', d.state === first, 'NEW_STATE');
  }
  return d;
};

// ── Run record ────────────────────────────────────────────────────────────────
const RESULTS = { setup: { steps: [], checks: [] }, scenarios: [] };
let cur = RESULTS.setup;
let TAG = '';
const step = (t) => cur.steps.push(`${TAG}${t}`);
const check = (area, label, expected, actual, pass, defect) => {
  let key = null;
  if (!pass) {
    if (Array.isArray(defect)) { key = `X${crypto.createHash('md5').update(defect[2]).digest('hex').slice(0, 6)}`; DEF[key] = defect; } else key = defect || 'UNSPEC';
  }
  cur.checks.push({ area, label: `${TAG}${label}`, expected: fmt(expected), actual: fmt(actual), pass: !!pass, defect: key });
  return !!pass;
};
DEF.UNSPEC = ['High', 'various', 'Unexpected failure', 'See the check.'];
const phase = async (name, fn) => {
  try { return await fn(); } catch (e) {
    check(name, `${name} step completes`, 'no error', e.message.slice(0, 300), false, ['High', name, `${name}: server error "${e.message.slice(0, 90)}"`, `Repeat the ${name} step of the scenario.`]);
    return null;
  }
};

// ── Masters ───────────────────────────────────────────────────────────────────
let CID; let CUR_CO;
const MS = {
  mode: (k) => once(`mode${k}`, () => firstId('transport.mode', [['name', '=', { SEA: 'Sea Freight', AIR: 'Air Freight', ROA: 'Road Freight' }[k]]])),
  stype: (c) => once(`st${c}`, () => firstId('shipment.type', [['code', '=', c]])),
  cargo: (c, m) => once(`cg${c}${m}`, async () => firstId('cargo.type', [['code', '=', c], ['transport_mode_id', '=', await MS.mode(m)]])),
  service: (c) => once(`sv${c}`, () => firstId('freight.service.mode', [['code', '=', c]])),
  loc: (c) => once(`loc${c}`, () => firstId('freight.un.location', [['loc_code', '=', c]])),
  port: (c, m) => once(`pt${c}${m}`, async () => (c ? firstId('freight.port', [['code', '=', c], ['transport_mode_id', '=', await MS.mode(m)]], true) : false)),
  carrier: (n) => once(`ca${n}`, async () => (n === 'FEEDER'
    ? (await firstId('freight.carrier', [['name', 'ilike', 'MEDITERRANEAN']], true)) || firstId('freight.carrier', [['name', 'ilike', 'MSC']])
    : firstId('freight.carrier', [['name', '=', n]]))),
  ctype: (c) => once(`ct${c}`, () => firstId('freight.container.type', [['code', '=', c]])),
  uom: (n) => once(`uom${n}`, () => firstId('uom.uom', [['name', '=', n]])),
  pkgType: () => once('pkg', async () => (await firstId('uom.uom', [['name', 'ilike', 'pallet']], true)) || MS.uom('Units')),
  tempUom: () => once('temp', async () => (await firstId('uom.uom', [['name', 'ilike', '°C']], true)) || (await firstId('uom.uom', [['name', 'ilike', 'celsius']], true))),
  basis: (n) => once(`mb${n}`, () => firstId('freight.measurement.basis', [['name', '=', n]])),
  product: (n) => once(`pr${n}`, async () => firstId('product.product', [['product_tmpl_id', '=', await firstId('product.template', [['name', '=', n]])]])),
  cur: (n) => once(`cur${n}`, () => firstId('res.currency', [['name', '=', n]])),
  event: (c) => once(`ev${c}`, () => firstId('freight.event.type', [['code', '=', c]])),
  incoterm: (c) => once(`inc${c}`, () => firstId('account.incoterms', [['code', '=', c]], true)),
  haz: () => once('haz3', () => firstId('haz.sub.class.code', [['name', 'ilike', 'Class 3']])),
  tax: (side, kind) => once(`tax${side}${kind}`, () => firstId('account.tax', [
    ['name', '=', side === 'rev' ? (kind === 'S' ? 'VAT 5% (Dubai)' : 'VAT 0%') : (kind === 'S' ? 'VAT 5%' : 'VAT 0%')],
    ['type_tax_use', '=', side === 'rev' ? 'sale' : 'purchase'], ['company_id', '=', CID]])),
};
const PCT = (k) => (k === 'S' ? 0.05 : 0);
// Company-currency units per unit of the currency, from the working company's rates.
const conv = (n) => once(`conv${n}`, async () => {
  if (n === CUR_CO) return 1;
  const r = (await searchRead('res.currency.rate', [['currency_id', '=', await MS.cur(n)], ['company_id', '=', CID]], ['rate', 'name'], { order: 'name desc', limit: 1 }))[0];
  if (!r) throw new Error(`No ${n} rate for company ${CID}`);
  // The conversion-rate fields hold 3 decimals (digits 16,3), as on the live instance (EUR 454 x 1.088 = 493.95).
  return r3(1 / Number(r.rate));
});

const PARTY = {
  CUST: 'E2E-QA-Gulf Trading LLC', CUST2: 'E2E-QA-Desert Retail FZE', CUST3: 'E2E-QA-Pharma Distribution LLC',
  CNEE_IN: 'E2E-QA-Mumbai Imports Pvt Ltd', CNEE_GB: 'E2E-QA-London Retail Ltd', CNEE_SA: 'E2E-QA-Riyadh Distribution Co',
  CNEE_OM: 'E2E-QA-Muscat Traders LLC', CNEE_NL: 'E2E-QA-Rotterdam Wholesale BV', CNEE_DE: 'E2E-QA-Hamburg Retail GmbH',
  CNEE_SG: 'E2E-QA-Singapore Distributors Pte Ltd', CNEE_CN: 'E2E-QA-Shanghai Buyers Co',
  SHPR_DE: 'E2E-QA-Hamburg Exports GmbH', SHPR_CN: 'E2E-QA-Shanghai Manufacturing Co', SHPR_FR: 'E2E-QA-Paris Fashion SAS', SHPR_SA: 'E2E-QA-Riyadh Petrochem Co',
  OCEAN: 'E2E-QA-Ocean Line LLC', FEEDER: 'E2E-QA-Feeder Line LLC', AIR: 'E2E-QA-Air Cargo LLC', TRUCK: 'E2E-QA-Trucking LLC',
  KSA: 'E2E-QA-KSA Transport Co', OMAN: 'E2E-QA-Oman Transport LLC', EU: 'E2E-QA-EU Haulage GmbH', BROKER: 'E2E-QA-Customs Broker LLC', WH: 'E2E-QA-CFS Warehouse LLC',
};
const partner = (key) => once(`pa${key}`, async () => {
  const name = PARTY[key];
  const hit = (await rpc('res.partner', 'name_search', [name], { limit: 10 })).find(([, n]) => String(n).endsWith(name));
  if (hit) return hit[0];
  const r = await rpc('res.partner', 'create', [{ name, is_company: true }]);
  return idOf(r && r.id ? r.id : r);
});

// ── Scenario data ─────────────────────────────────────────────────────────────
// legs: [route_type, mode, from, to, {carrier, voyage, flight, vehicle, driver}]
// rev/cost: [product, qty, rate, currency, measurement basis, VAT Z(0%)/S(5%), vendor]
const SCENARIOS = [
  { no: 1, group: 'A', name: 'Sea – FCL export', client: 'CUST', shipper: 'CUST', consignee: 'CNEE_IN', mode: 'SEA', type: 'EXP', cargo: 'FCL', service: 'D2P', incoterm: 'CFR',
    origin: 'AEDXB', dest: 'INNSA', pol: 'AEJEA', pod: 'INNSA', carrier: 'Maersk Line', doc: 'hbl_generated', customs: 'Export declaration',
    legs: [['pickup', 'ROA', 'AEDXB', 'AEJEA', { vehicle: 'DXB-K-48213', driver: 'E2E-QA-Driver 1' }], ['main_carriage', 'SEA', 'AEJEA', 'INNSA', { carrier: 'Maersk Line', voyage: '612W' }]],
    containers: [{ type: '40HC', qty: 2, kg: 24000, cbm: 110 }],
    rev: [['Main Carriage', 2, 1800, 'USD', 'Container Count', 'Z'], ['Pickup', 1, 1500, 'AED', 'Shipment', 'Z'], ['Documentation', 1, 150, 'USD', 'Shipment', 'Z'], ['Customs Clearance', 1, 350, 'AED', 'Shipment', 'S']],
    cost: [['Main Carriage', 2, 1350, 'USD', 'Container Count', 'Z', 'OCEAN'], ['Pickup', 1, 1100, 'AED', 'Shipment', 'S', 'TRUCK'], ['Customs Clearance', 1, 200, 'AED', 'Shipment', 'S', 'BROKER']],
    events: ['BKNGCONFM', 'CNPKUPTK', 'DPRORG', 'ARVDEST', 'CRGDLV'] },
  { no: 2, group: 'A', name: 'Sea – FCL import', client: 'CUST', shipper: 'SHPR_DE', consignee: 'CUST', mode: 'SEA', type: 'IMP', cargo: 'FCL', service: 'P2D', incoterm: 'FOB',
    origin: 'DEHAM', dest: 'AEDXB', pol: 'DEHAM', pod: 'AEJEA', carrier: 'Maersk Line', doc: 'hbl_generated', customs: 'Import declaration (bill of entry)',
    legs: [['main_carriage', 'SEA', 'DEHAM', 'AEJEA', { carrier: 'Maersk Line', voyage: '614E' }], ['delivery', 'ROA', 'AEJEA', 'AEDXB', { vehicle: 'DXB-K-11029', driver: 'E2E-QA-Driver 4' }]],
    containers: [{ type: '20GP', qty: 1, kg: 18000, cbm: 28 }],
    rev: [['Main Carriage', 1, 2100, 'USD', 'Container Count', 'Z'], ['Delivery', 1, 900, 'AED', 'Shipment', 'Z'], ['Customs Clearance', 1, 450, 'AED', 'Shipment', 'S'], ['Others', 1, 600, 'AED', 'Shipment', 'S']],
    cost: [['Main Carriage', 1, 1700, 'USD', 'Container Count', 'Z', 'OCEAN'], ['Delivery', 1, 650, 'AED', 'Shipment', 'S', 'TRUCK'], ['Customs Clearance', 1, 250, 'AED', 'Shipment', 'S', 'BROKER'], ['Others', 1, 480, 'AED', 'Shipment', 'S', 'OCEAN']],
    events: ['BKNGCONFM', 'DPRORG', 'ARVDEST', 'DSGVS', 'CUSREL', 'CRGDLV'] },
  { no: 3, group: 'A', name: 'Sea – LCL / consolidation', mode: 'SEA', type: 'EXP', cargo: 'LCL', service: 'P2P', incoterm: 'CFR',
    origin: 'AEJEA', dest: 'SGSIN', pol: 'AEJEA', pod: 'SGSIN', carrier: 'Maersk Line', doc: 'hbl_generated',
    legs: [['main_carriage', 'SEA', 'AEJEA', 'SGSIN', { carrier: 'Maersk Line', voyage: '616E' }]],
    events: ['BKNGCONFM', 'CRGARVCFS', 'DPRORG', 'ARVDEST', 'CRGDLV'],
    master: { carrier: 'Maersk Line', cost: [['Main Carriage', 1, 1600, 'USD', 'Container Count', 'Z', 'OCEAN']] },
    houses: [
      { client: 'CUST', shipper: 'CUST', consignee: 'CNEE_SG', packages: [{ qty: 10, l: 120, w: 100, h: 150, kg: 4500 }],
        rev: [['Main Carriage', 18, 45, 'USD', 'W/M', 'Z'], ['Documentation', 1, 75, 'USD', 'Shipment', 'Z']], cost: [['Warehousing / Storage', 18, 8, 'USD', 'W/M', 'Z', 'WH']] },
      { client: 'CUST2', shipper: 'CUST2', consignee: 'CNEE_SG', packages: [{ qty: 6, l: 120, w: 80, h: 120, kg: 2000 }],
        // W/M keyed to 2 decimals: charge quantities hold 2 decimals, as on the live instance.
        rev: [['Main Carriage', 6.91, 45, 'USD', 'W/M', 'Z'], ['Documentation', 1, 75, 'USD', 'Shipment', 'Z']], cost: [['Warehousing / Storage', 6.91, 8, 'USD', 'W/M', 'Z', 'WH']] },
    ] },
  { no: 4, group: 'A', name: 'Air – export (MAWB + HAWB)', client: 'CUST', shipper: 'CUST', consignee: 'CNEE_GB', mode: 'AIR', type: 'EXP', cargo: 'LSE', service: 'D2P', incoterm: 'CPT',
    origin: 'AESHJ', dest: 'GBLHR', pol: 'AEDXB', pod: 'GBLHR', carrier: 'Emirates', doc: 'hawb_generated', customs: 'Export declaration',
    legs: [['pickup', 'ROA', 'AESHJ', 'AEDXB', { vehicle: 'SHJ-3-22871', driver: 'E2E-QA-Driver 5' }], ['main_carriage', 'AIR', 'AEDXB', 'GBLHR', { carrier: 'Emirates', flight: 'EK0003' }]],
    packages: [{ qty: 4, l: 100, w: 80, h: 60, kg: 120 }],
    rev: [['Main Carriage', 320, 4.5, 'USD', 'Chargeable', 'Z'], ['Pickup', 1, 450, 'AED', 'Shipment', 'Z'], ['Documentation', 1, 35, 'USD', 'Shipment', 'Z'], ['Customs Clearance', 1, 250, 'AED', 'Shipment', 'S']],
    cost: [['Main Carriage', 320, 3.4, 'USD', 'Chargeable', 'Z', 'AIR'], ['Pickup', 1, 300, 'AED', 'Shipment', 'S', 'TRUCK'], ['Customs Clearance', 1, 150, 'AED', 'Shipment', 'S', 'BROKER']],
    master: { carrier: 'Emirates', mawb: true },
    events: ['BKNGCONFM', 'DPRTK', 'DPRORG', 'ARVDEST', 'CRGDLV'] },
  { no: 5, group: 'A', name: 'Air – import', client: 'CUST', shipper: 'SHPR_FR', consignee: 'CUST', mode: 'AIR', type: 'IMP', cargo: 'LSE', service: 'P2D', incoterm: 'FCA',
    origin: 'FRCDG', dest: 'AEJEA', pol: 'FRCDG', pod: 'AEDXB', carrier: 'Emirates', doc: 'hawb_generated', customs: 'Import declaration (bill of entry)',
    legs: [['main_carriage', 'AIR', 'FRCDG', 'AEDXB', { carrier: 'Emirates', flight: 'EK0074' }], ['delivery', 'ROA', 'AEDXB', 'AEJEA', { vehicle: 'DXB-K-30111', driver: 'E2E-QA-Driver 6' }]],
    packages: [{ qty: 2, l: 120, w: 80, h: 100, kg: 450 }],
    rev: [['Main Carriage', 450, 3.8, 'USD', 'Chargeable', 'Z'], ['Customs Clearance', 1, 300, 'AED', 'Shipment', 'S'], ['Delivery', 1, 350, 'AED', 'Shipment', 'Z']],
    cost: [['Main Carriage', 450, 3.0, 'USD', 'Chargeable', 'Z', 'AIR'], ['Customs Clearance', 1, 150, 'AED', 'Shipment', 'S', 'BROKER'], ['Delivery', 1, 250, 'AED', 'Shipment', 'S', 'TRUCK']],
    events: ['BKNGCONFM', 'DPRORG', 'ARVDEST', 'CUSREL', 'CRGDLV'] },
  { no: 6, group: 'A', name: 'Road – FTL domestic', client: 'CUST', shipper: 'CUST', consignee: 'CUST2', mode: 'ROA', type: 'DOM', cargo: 'FTL', service: 'D2D',
    origin: 'AEJEA', dest: 'AEAUH', pol: 'AEJEA', pod: 'AEAUH', doc: 'hlr_generated',
    legs: [['main_carriage', 'ROA', 'AEJEA', 'AEAUH', { vehicle: 'DXB-T-77120', driver: 'E2E-QA-Driver 2' }]],
    packages: [{ qty: 18, l: 120, w: 100, h: 160, kg: 22000 }],
    rev: [['Trucking', 1, 1800, 'AED', 'Shipment', 'S']], cost: [['Trucking', 1, 1350, 'AED', 'Shipment', 'S', 'TRUCK']],
    events: ['BKNGCONFM', 'DPRTK', 'CRGDLV'] },
  { no: 7, group: 'A', name: 'Road – LTL / groupage', mode: 'ROA', type: 'DOM', cargo: 'LTL', service: 'D2D', dest: 'AEAUH', pod: 'AEAUH', doc: 'hlr_generated',
    events: ['BKNGCONFM', 'DPRTK', 'CRGDLV'],
    master: { cost: [['Trucking', 1, 1100, 'AED', 'Shipment', 'S', 'TRUCK']] },
    houses: [
      { client: 'CUST', shipper: 'CUST', consignee: 'CUST2', origin: 'AEDXB', pol: 'AEDXB', legs: [['main_carriage', 'ROA', 'AEDXB', 'AEAUH', { vehicle: 'DXB-T-90210', driver: 'E2E-QA-Driver 7' }]],
        packages: [{ qty: 4, l: 120, w: 100, h: 100, kg: 1800 }], rev: [['Trucking', 4, 220, 'AED', 'Unit', 'S']], cost: [] },
      { client: 'CUST2', shipper: 'CUST2', consignee: 'CUST', origin: 'AESHJ', pol: 'AESHJ', legs: [['main_carriage', 'ROA', 'AESHJ', 'AEAUH', { vehicle: 'DXB-T-90210', driver: 'E2E-QA-Driver 7' }]],
        packages: [{ qty: 2, l: 120, w: 100, h: 100, kg: 900 }], rev: [['Trucking', 2, 220, 'AED', 'Unit', 'S']], cost: [] },
    ] },
  { no: 8, group: 'A', name: 'Road – cross-border UAE → KSA', client: 'CUST', shipper: 'CUST', consignee: 'CNEE_SA', mode: 'ROA', type: 'EXP', cargo: 'FTL', service: 'D2D', incoterm: 'DAP',
    origin: 'AEJEA', dest: 'SARUH', pol: 'AEJEA', pod: 'SARUH', doc: 'hlr_generated', customs: 'UAE export + KSA import declaration', customs2: 'KSA import declaration (FASAH)',
    legs: [['main_carriage', 'ROA', 'AEJEA', 'SARUH', { vehicle: 'DXB-T-55018', driver: 'E2E-QA-Driver 3' }]],
    packages: [{ qty: 20, l: 120, w: 100, h: 150, kg: 16000 }],
    rev: [['Trucking', 1, 5200, 'AED', 'Shipment', 'Z'], ['Customs Clearance', 1, 350, 'AED', 'Shipment', 'S'], ['Others', 1, 320, 'USD', 'Shipment', 'Z']],
    cost: [['Trucking', 1, 4100, 'AED', 'Shipment', 'Z', 'KSA'], ['Customs Clearance', 1, 200, 'AED', 'Shipment', 'S', 'BROKER'], ['Others', 1, 250, 'USD', 'Shipment', 'Z', 'KSA']],
    events: ['BKNGCONFM', 'DPRTK', 'CUSREL', 'CUSREL', 'CRGDLV'] },
  { no: 9, group: 'B', name: 'Road + Sea (truck to port, then ocean)', client: 'CUST', shipper: 'CUST', consignee: 'CNEE_NL', mode: 'SEA', type: 'EXP', cargo: 'FCL', service: 'D2P', incoterm: 'CFR',
    origin: 'AEAUH', dest: 'NLRTM', pol: 'AEJEA', pod: 'NLRTM', carrier: 'Maersk Line', doc: 'hbl_generated', customs: 'Export declaration',
    legs: [['pre_carriage', 'ROA', 'AEAUH', 'AEJEA', { vehicle: 'AUH-1-44120', driver: 'E2E-QA-Driver 8' }], ['main_carriage', 'SEA', 'AEJEA', 'NLRTM', { carrier: 'Maersk Line', voyage: '618W' }]],
    containers: [{ type: '40HC', qty: 1, kg: 15000, cbm: 60 }],
    rev: [['Pre Carriage', 1, 1200, 'AED', 'Container Count', 'Z'], ['Main Carriage', 1, 2600, 'USD', 'Container Count', 'Z']],
    cost: [['Pre Carriage', 1, 900, 'AED', 'Container Count', 'S', 'TRUCK'], ['Main Carriage', 1, 2000, 'USD', 'Container Count', 'Z', 'OCEAN']],
    events: ['BKNGCONFM', 'CNPKUPTK', 'DPRORG', 'ARVDEST', 'CRGDLV'] },
  { no: 10, group: 'B', name: 'Sea + Road (ocean, then truck delivery)', client: 'CUST', shipper: 'SHPR_CN', consignee: 'CUST', mode: 'SEA', type: 'IMP', cargo: 'FCL', service: 'P2D', incoterm: 'FOB',
    origin: 'CNSHA', dest: 'AEAUH', pol: 'CNSHA', pod: 'AEJEA', carrier: 'Maersk Line', doc: 'hbl_generated', customs: 'Import declaration (bill of entry)',
    legs: [['main_carriage', 'SEA', 'CNSHA', 'AEJEA', { carrier: 'Maersk Line', voyage: '620E' }], ['on_carriage', 'ROA', 'AEJEA', 'AEAUH', { vehicle: 'AUH-1-50551', driver: 'E2E-QA-Driver 9' }]],
    containers: [{ type: '20GP', qty: 2, kg: 30000, cbm: 56 }],
    rev: [['Main Carriage', 2, 1500, 'USD', 'Container Count', 'Z'], ['On Carriage', 2, 750, 'AED', 'Container Count', 'Z'], ['Customs Clearance', 1, 450, 'AED', 'Shipment', 'S']],
    cost: [['Main Carriage', 2, 1150, 'USD', 'Container Count', 'Z', 'OCEAN'], ['On Carriage', 2, 550, 'AED', 'Container Count', 'S', 'TRUCK'], ['Customs Clearance', 1, 250, 'AED', 'Shipment', 'S', 'BROKER']],
    events: ['BKNGCONFM', 'DPRORG', 'ARVDEST', 'CUSREL', 'CRGDLV'] },
  { no: 11, group: 'B', name: 'Road + Air', client: 'CUST3', shipper: 'CUST3', consignee: 'CNEE_GB', mode: 'AIR', type: 'EXP', cargo: 'LSE', service: 'D2P', incoterm: 'CPT',
    origin: 'AEAUH', dest: 'GBLHR', pol: 'AEDXB', pod: 'GBLHR', carrier: 'Emirates', doc: 'hawb_generated', customs: 'Export declaration',
    legs: [['pre_carriage', 'ROA', 'AEAUH', 'AEDXB', { vehicle: 'AUH-1-61230', driver: 'E2E-QA-Driver 10' }], ['main_carriage', 'AIR', 'AEDXB', 'GBLHR', { carrier: 'Emirates', flight: 'EK0001' }]],
    packages: [{ qty: 10, l: 60, w: 50, h: 40, kg: 150 }],
    rev: [['Pre Carriage', 1, 500, 'AED', 'Shipment', 'Z'], ['Main Carriage', 200, 4.2, 'USD', 'Chargeable', 'Z']],
    cost: [['Pre Carriage', 1, 350, 'AED', 'Shipment', 'S', 'TRUCK'], ['Main Carriage', 200, 3.1, 'USD', 'Chargeable', 'Z', 'AIR']],
    events: ['BKNGCONFM', 'DPRTK', 'DPRORG', 'ARVDEST', 'CRGDLV'] },
  { no: 12, group: 'B', name: 'Air + Road', client: 'CUST', shipper: 'SHPR_FR', consignee: 'CNEE_OM', mode: 'AIR', type: 'CTD', cargo: 'LSE', service: 'P2D', incoterm: 'DAP',
    origin: 'FRCDG', dest: 'OMMCT', pol: 'FRCDG', pod: 'AEDXB', carrier: 'Emirates', doc: 'hawb_generated', customs: 'Transit declaration',
    legs: [['main_carriage', 'AIR', 'FRCDG', 'AEDXB', { carrier: 'Emirates', flight: 'EK0076' }], ['on_carriage', 'ROA', 'AEDXB', 'OMMCT', { vehicle: 'DXB-T-60412', driver: 'E2E-QA-Driver 11' }]],
    packages: [{ qty: 3, l: 120, w: 100, h: 120, kg: 900 }],
    rev: [['Main Carriage', 900, 3.6, 'USD', 'Chargeable', 'Z'], ['On Carriage', 1, 1900, 'AED', 'Shipment', 'Z'], ['Customs Clearance', 1, 600, 'AED', 'Shipment', 'S']],
    cost: [['Main Carriage', 900, 2.9, 'USD', 'Chargeable', 'Z', 'AIR'], ['On Carriage', 1, 1400, 'AED', 'Shipment', 'Z', 'OMAN'], ['Customs Clearance', 1, 300, 'AED', 'Shipment', 'S', 'BROKER']],
    events: ['BKNGCONFM', 'DPRORG', 'ARVDEST', 'DPRTK', 'CUSREL', 'CRGDLV'] },
  { no: 13, group: 'B', name: 'Sea + Air (sea-air via Dubai)', client: 'CUST', shipper: 'SHPR_CN', consignee: 'CNEE_GB', mode: 'SEA', type: 'CTD', cargo: 'LCL', service: 'P2P', incoterm: 'CPT',
    origin: 'CNSHA', dest: 'GBLHR', pol: 'CNSHA', pod: 'AEJEA', carrier: 'Maersk Line', doc: 'hbl_generated', customs: 'Transit (sea-air) declaration',
    legs: [['main_carriage', 'SEA', 'CNSHA', 'AEJEA', { carrier: 'Maersk Line', voyage: '622E' }], ['transshipment', 'ROA', 'AEJEA', 'AEDXB', { vehicle: 'DXB-K-70021', driver: 'E2E-QA-Driver 12' }], ['on_carriage', 'AIR', 'AEDXB', 'GBLHR', { carrier: 'Emirates', flight: 'EK0005' }]],
    packages: [{ qty: 20, l: 60, w: 50, h: 40, kg: 300 }],
    rev: [['Main Carriage', 2.4, 60, 'USD', 'W/M', 'Z'], ['Others', 1, 400, 'AED', 'Shipment', 'Z'], ['On Carriage', 400, 2.8, 'USD', 'Chargeable', 'Z']],
    cost: [['Main Carriage', 2.4, 40, 'USD', 'W/M', 'Z', 'OCEAN'], ['Others', 1, 250, 'AED', 'Shipment', 'S', 'WH'], ['On Carriage', 400, 2.1, 'USD', 'Chargeable', 'Z', 'AIR']],
    events: ['BKNGCONFM', 'DPRORG', 'DSGVSTRN', 'DPRTRN', 'ARVDEST', 'CRGDLV'] },
  { no: 14, group: 'B', name: 'Road + Sea + Road (door to door)', client: 'CUST', shipper: 'CUST', consignee: 'CNEE_DE', mode: 'SEA', type: 'EXP', cargo: 'FCL', service: 'D2D', incoterm: 'DAP',
    origin: 'AEDXB', dest: 'DEHAM', pol: 'AEJEA', pod: 'NLRTM', carrier: 'Maersk Line', doc: 'hbl_generated', customs: 'UAE export declaration', customs2: 'EU import declaration (NL)',
    legs: [['pickup', 'ROA', 'AEDXB', 'AEJEA', { vehicle: 'DXB-K-81100', driver: 'E2E-QA-Driver 13' }], ['main_carriage', 'SEA', 'AEJEA', 'NLRTM', { carrier: 'Maersk Line', voyage: '622W' }], ['delivery', 'ROA', 'NLRTM', 'DEHAM', { vehicle: 'HH-QA-4471', driver: 'E2E-QA-Driver 14' }]],
    containers: [{ type: '40GP', qty: 1, kg: 20000, cbm: 58 }],
    rev: [['Pickup', 1, 1300, 'AED', 'Shipment', 'Z'], ['Main Carriage', 1, 2400, 'USD', 'Container Count', 'Z'], ['Delivery', 1, 950, 'EUR', 'Shipment', 'Z']],
    cost: [['Pickup', 1, 950, 'AED', 'Shipment', 'S', 'TRUCK'], ['Main Carriage', 1, 1850, 'USD', 'Container Count', 'Z', 'OCEAN'], ['Delivery', 1, 720, 'EUR', 'Shipment', 'Z', 'EU']],
    events: ['BKNGCONFM', 'CNPKUPTK', 'DPRORG', 'ARVDEST', 'CUSREL', 'DPRTK', 'CRGDLV'] },
  { no: 15, group: 'C', name: 'Road → Sea → Road → Air (one job)', client: 'CUST', shipper: 'SHPR_SA', consignee: 'CNEE_GB', mode: 'SEA', type: 'CTD', cargo: 'LCL', service: 'D2P', incoterm: 'CPT',
    origin: 'SARUH', dest: 'GBLHR', pol: 'SADMM', pod: 'AEJEA', carrier: 'Maersk Line', doc: 'hbl_generated', customs: 'Transit declaration',
    legs: [['pickup', 'ROA', 'SARUH', 'SADMM', { vehicle: 'RUH-QA-1185', driver: 'E2E-QA-Driver 15' }], ['main_carriage', 'SEA', 'SADMM', 'AEJEA', { carrier: 'Maersk Line', voyage: '301N' }],
      ['transshipment', 'ROA', 'AEJEA', 'AEDXB', { vehicle: 'DXB-K-70022', driver: 'E2E-QA-Driver 16' }], ['on_carriage', 'AIR', 'AEDXB', 'GBLHR', { carrier: 'Emirates', flight: 'EK0007' }]],
    packages: [{ qty: 8, l: 120, w: 100, h: 110, kg: 2400 }],
    rev: [['Pickup', 1, 2600, 'AED', 'Shipment', 'Z'], ['Main Carriage', 10.56, 55, 'USD', 'W/M', 'Z'], ['Others', 1, 450, 'AED', 'Shipment', 'Z'], ['On Carriage', 2400, 2.6, 'USD', 'Chargeable', 'Z']],
    cost: [['Pickup', 1, 2000, 'AED', 'Shipment', 'Z', 'KSA'], ['Main Carriage', 10.56, 38, 'USD', 'W/M', 'Z', 'OCEAN'], ['Others', 1, 300, 'AED', 'Shipment', 'S', 'TRUCK'], ['On Carriage', 2400, 2.0, 'USD', 'Chargeable', 'Z', 'AIR']],
    events: ['BKNGCONFM', 'DPRTK', 'DPRORG', 'DSGVSTRN', 'DPRTRN', 'ARVDEST', 'CRGDLV'] },
  { no: 16, group: 'C', name: 'Road → Air → Sea → Road (one job)', client: 'CUST', shipper: 'CUST', consignee: 'CNEE_DE', mode: 'SEA', type: 'EXP', cargo: 'LCL', service: 'D2D', incoterm: 'DAP',
    origin: 'AESHJ', dest: 'DEHAM', pol: 'SGSIN', pod: 'NLRTM', carrier: 'Maersk Line', doc: 'hbl_generated', customs: 'UAE export declaration', customs2: 'EU import declaration (NL)',
    legs: [['pickup', 'ROA', 'AESHJ', 'AEDXB', { vehicle: 'SHJ-3-10002', driver: 'E2E-QA-Driver 17' }], ['pre_carriage', 'AIR', 'AEDXB', 'SGSIN', { carrier: 'Emirates', flight: 'EK0354' }],
      ['main_carriage', 'SEA', 'SGSIN', 'NLRTM', { carrier: 'Maersk Line', voyage: '711W' }], ['delivery', 'ROA', 'NLRTM', 'DEHAM', { vehicle: 'HH-QA-5520', driver: 'E2E-QA-Driver 18' }]],
    packages: [{ qty: 5, l: 100, w: 100, h: 100, kg: 1500 }],
    rev: [['Pickup', 1, 400, 'AED', 'Shipment', 'Z'], ['Pre Carriage', 1500, 2.2, 'USD', 'Chargeable', 'Z'], ['Main Carriage', 5, 70, 'USD', 'W/M', 'Z'], ['Delivery', 1, 480, 'EUR', 'Shipment', 'Z']],
    cost: [['Pickup', 1, 280, 'AED', 'Shipment', 'S', 'TRUCK'], ['Pre Carriage', 1500, 1.7, 'USD', 'Chargeable', 'Z', 'AIR'], ['Main Carriage', 5, 50, 'USD', 'W/M', 'Z', 'OCEAN'], ['Delivery', 1, 360, 'EUR', 'Shipment', 'Z', 'EU']],
    events: ['BKNGCONFM', 'DPRTK', 'DPRORG', 'DSGVSTRN', 'DPRTRN', 'ARVDEST', 'CRGDLV'] },
  { no: 17, group: 'C', name: 'Multimodal with transshipment and carrier change', client: 'CUST', shipper: 'CUST', consignee: 'CNEE_CN', mode: 'SEA', type: 'EXP', cargo: 'FCL', service: 'D2P', incoterm: 'CFR',
    origin: 'AEDXB', dest: 'CNSHA', pol: 'AEJEA', pod: 'CNSHA', carrier: 'Maersk Line', doc: 'hbl_generated', customs: 'Export declaration',
    legs: [['pickup', 'ROA', 'AEDXB', 'AEJEA', { vehicle: 'DXB-K-48214', driver: 'E2E-QA-Driver 19' }], ['main_carriage', 'SEA', 'AEJEA', 'SGSIN', { carrier: 'Maersk Line', voyage: '624E' }],
      ['transshipment', 'SEA', 'SGSIN', 'CNSHA', { carrier: 'FEEDER', voyage: 'FE118N' }]],
    containers: [{ type: '40HC', qty: 1, kg: 14000, cbm: 62 }],
    rev: [['Pickup', 1, 1300, 'AED', 'Shipment', 'Z'], ['Main Carriage', 1, 1900, 'USD', 'Container Count', 'Z'], ['Others', 1, 300, 'USD', 'Shipment', 'Z']],
    cost: [['Pickup', 1, 950, 'AED', 'Shipment', 'S', 'TRUCK'], ['Main Carriage', 1, 1450, 'USD', 'Container Count', 'Z', 'OCEAN'], ['Others', 1, 220, 'USD', 'Shipment', 'Z', 'FEEDER']],
    events: ['BKNGCONFM', 'CNPKUPTK', 'DPRORG', 'DSGVSTRN', 'DPRTRN', 'ARVDEST', 'CRGDLV'],
    extra: async (ctx) => {
      const legs = await readMany('freight.house.shipment.route', (await read1(HM, ctx.hid, ['route_ids'])).route_ids, ['route_type', 'carrier_id', 'voyage_number']);
      const carriers = legs.filter((l) => l.carrier_id).map((l) => idOf(l.carrier_id));
      check('Legs', 'Carrier change kept per leg (Maersk main, feeder on transshipment)', '2 different carriers', legs.map((l) => `${l.route_type}:${l.carrier_id ? l.carrier_id[1] : '—'}/${l.voyage_number || '—'}`).join(', '), new Set(carriers).size === 2, 'H_LEG');
    } },
  { no: 18, group: 'D', name: 'Dangerous goods in each mode', variants: [
    { tag: 'Sea', client: 'CUST', shipper: 'CUST', consignee: 'CNEE_IN', mode: 'SEA', type: 'EXP', cargo: 'FCL', service: 'P2P', incoterm: 'CFR', origin: 'AEJEA', dest: 'INNSA', pol: 'AEJEA', pod: 'INNSA', carrier: 'Maersk Line', doc: 'hbl_generated',
      dg: { un: '1263', psn: 'PAINT', flash: 23 }, legs: [['main_carriage', 'SEA', 'AEJEA', 'INNSA', { carrier: 'Maersk Line', voyage: '626W' }]], containers: [{ type: '20GP', qty: 1, kg: 12000, cbm: 25 }],
      rev: [['Main Carriage', 1, 1600, 'USD', 'Container Count', 'Z'], ['Others', 1, 350, 'USD', 'Shipment', 'Z']], cost: [['Main Carriage', 1, 1200, 'USD', 'Container Count', 'Z', 'OCEAN'], ['Others', 1, 200, 'USD', 'Shipment', 'Z', 'OCEAN']],
      events: ['BKNGCONFM', 'DPRORG', 'ARVDEST', 'CRGDLV'] },
    { tag: 'Air', client: 'CUST3', shipper: 'CUST3', consignee: 'CNEE_GB', mode: 'AIR', type: 'EXP', cargo: 'LSE', service: 'P2P', incoterm: 'CPT', origin: 'AEDXB', dest: 'GBLHR', pol: 'AEDXB', pod: 'GBLHR', carrier: 'Emirates', doc: 'hawb_generated',
      dg: { un: '1266', psn: 'PERFUMERY PRODUCTS', flash: 21 }, legs: [['main_carriage', 'AIR', 'AEDXB', 'GBLHR', { carrier: 'Emirates', flight: 'EK0009' }]], packages: [{ qty: 2, l: 60, w: 40, h: 40, kg: 60 }],
      rev: [['Main Carriage', 60, 6.5, 'USD', 'Chargeable', 'Z'], ['Others', 1, 120, 'USD', 'Shipment', 'Z']], cost: [['Main Carriage', 60, 4.8, 'USD', 'Chargeable', 'Z', 'AIR'], ['Others', 1, 80, 'USD', 'Shipment', 'Z', 'AIR']],
      events: ['BKNGCONFM', 'DPRORG', 'ARVDEST', 'CRGDLV'] },
    { tag: 'Road', client: 'CUST', shipper: 'CUST', consignee: 'CUST2', mode: 'ROA', type: 'DOM', cargo: 'FTL', service: 'D2D', origin: 'AEJEA', dest: 'AEAUH', pol: 'AEJEA', pod: 'AEAUH', doc: 'hlr_generated',
      dg: { un: '1203', psn: 'GASOLINE', flash: -43 }, legs: [['main_carriage', 'ROA', 'AEJEA', 'AEAUH', { vehicle: 'DXB-T-ADR01', driver: 'E2E-QA-ADR Driver' }]], packages: [{ qty: 10, l: 120, w: 100, h: 120, kg: 8000 }],
      rev: [['Trucking', 1, 2400, 'AED', 'Shipment', 'S'], ['Others', 1, 500, 'AED', 'Shipment', 'S']], cost: [['Trucking', 1, 1800, 'AED', 'Shipment', 'S', 'TRUCK']],
      events: ['BKNGCONFM', 'DPRTK', 'CRGDLV'] },
  ],
  extra: async (ctx) => {
    if (ctx.tag !== 'Sea') return;
    const d = await houseDefaults();
    const bad = await tryRpc(HM, 'create', [{ ...d, client_id: await partner('CUST'), shipment_date: date(0), service_mode_id: await MS.service('P2P'), hbl_number_type: d.hbl_number_type || ctx.hblType, transport_mode_id: await MS.mode('SEA'), is_hazardous: true, booking_nomination_no: 'E2E-QA-18-DG-NO-UN' }]);
    check('Validation', 'Hazardous job without UN number / class is rejected', 'rejected with a message', bad.ok ? 'saved' : bad.err, !bad.ok, 'VAL_DG');
  } },
  { no: 19, group: 'D', name: 'Reefer / temperature-controlled cargo', client: 'CUST', shipper: 'CNEE_NL', consignee: 'CUST', mode: 'SEA', type: 'IMP', cargo: 'FCL', service: 'P2D', incoterm: 'FOB',
    origin: 'NLRTM', dest: 'AEJEA', pol: 'NLRTM', pod: 'AEJEA', carrier: 'Maersk Line', doc: 'hbl_generated', customs: 'Import declaration (bill of entry)',
    reefer: { temp: -18, max: -15 }, legs: [['main_carriage', 'SEA', 'NLRTM', 'AEJEA', { carrier: 'Maersk Line', voyage: '628E' }]], containers: [{ type: '40RE', qty: 1, kg: 22000, cbm: 58 }],
    rev: [['Main Carriage', 1, 3200, 'USD', 'Container Count', 'Z'], ['Others', 3, 85, 'USD', 'Unit', 'Z'], ['Customs Clearance', 1, 450, 'AED', 'Shipment', 'S']],
    cost: [['Main Carriage', 1, 2500, 'USD', 'Container Count', 'Z', 'OCEAN'], ['Others', 3, 60, 'USD', 'Unit', 'Z', 'OCEAN'], ['Customs Clearance', 1, 250, 'AED', 'Shipment', 'S', 'BROKER']],
    events: ['BKNGCONFM', 'DPRORG', 'ARVDEST', 'CUSREL', 'CRGDLV'],
    extra: async (ctx) => {
      const c = (await readMany('freight.house.shipment.package', (await read1(HM, ctx.hid, ['container_ids'])).container_ids, ['is_refrigerated', 'container_temperature', 'max_temperature']))[0] || {};
      check('Reefer', 'Reefer container recognised and set temperature kept', 'refrigerated, -18 / -15', `${c.is_refrigerated ? 'refrigerated' : 'not refrigerated'}, ${c.container_temperature} / ${c.max_temperature}`, c.is_refrigerated && near(c.container_temperature, -18) && near(c.max_temperature, -15), 'MD_REEFER');
      const bad = await tryRpc(HM, 'write', [[ctx.hid], { container_ids: [[0, 0, await containerVals({ type: '40RE', qty: 1, kg: 1000, cbm: 10 }, {})]] }]);
      check('Validation', 'Reefer container without set temperature is rejected', 'rejected with a message', bad.ok ? 'saved' : bad.err, !bad.ok, 'VAL_REEFER');
    } },
  { no: 20, group: 'D', name: 'Oversized / out-of-gauge cargo', client: 'CUST', shipper: 'CUST', consignee: 'CNEE_DE', mode: 'SEA', type: 'EXP', cargo: 'FCL', service: 'P2P', incoterm: 'CFR',
    origin: 'AEJEA', dest: 'DEHAM', pol: 'AEJEA', pod: 'DEHAM', carrier: 'Maersk Line', doc: 'hbl_generated', customs: 'Export declaration',
    oog: { oh: 60, ow: 35, ol: 0 }, legs: [['main_carriage', 'SEA', 'AEJEA', 'DEHAM', { carrier: 'Maersk Line', voyage: '630W' }]], containers: [{ type: '40FR', qty: 1, kg: 28000, cbm: 40 }],
    rev: [['Main Carriage', 1, 4800, 'USD', 'Container Count', 'Z'], ['Others', 1, 900, 'USD', 'Shipment', 'Z']], cost: [['Main Carriage', 1, 3700, 'USD', 'Container Count', 'Z', 'OCEAN'], ['Others', 1, 650, 'USD', 'Shipment', 'Z', 'OCEAN']],
    events: ['BKNGCONFM', 'DPRORG', 'ARVDEST', 'CRGDLV'],
    extra: async (ctx) => {
      const c = (await readMany('freight.house.shipment.package', (await read1(HM, ctx.hid, ['container_ids'])).container_ids, ['is_oog_container', 'over_height', 'over_width']))[0] || {};
      check('OOG', 'Flat rack recognised as out-of-gauge, over-dimensions kept', 'OOG, over height 60, over width 35', `${c.is_oog_container ? 'OOG' : 'not OOG'}, ${c.over_height} / ${c.over_width}`, c.is_oog_container && near(c.over_height, 60) && near(c.over_width, 35), 'MD_OOG');
      // As on the instance, the container line warns while it is entered.
      const fr = await containerVals({ type: '40FR', qty: 1, kg: 1000, cbm: 10 }, {});
      const oc = await tryRpc('freight.house.shipment.package', 'onchange', [{ ...fr, shipment_id: ctx.hid, over_lenght: 0, over_width: 0, over_height: 0 }, 'container_type_id', {}]);
      const warn = oc.ok && oc.res && oc.res.warning;
      check('Validation', 'Flat rack without over-dimensions is flagged', 'warning on entry', warn ? `warned: ${warn.message}` : (oc.ok ? 'no warning' : oc.err), !!warn, 'VAL_OOG');
    } },
  { no: 21, group: 'D', name: 'Split shipment (one booking, partial deliveries)', client: 'CUST', shipper: 'CUST', consignee: 'CNEE_IN', mode: 'SEA', type: 'EXP', cargo: 'FCL', service: 'P2P', incoterm: 'CFR',
    origin: 'AEJEA', dest: 'INNSA', pol: 'AEJEA', pod: 'INNSA', carrier: 'Maersk Line', doc: 'hbl_generated', oneQuote: true,
    legs: [['main_carriage', 'SEA', 'AEJEA', 'INNSA', { carrier: 'Maersk Line', voyage: '632W' }]], containers: [{ type: '40HC', qty: 4, kg: 48000, cbm: 220 }],
    rev: [['Main Carriage', 4, 1800, 'USD', 'Container Count', 'Z']], cost: [['Main Carriage', 4, 1350, 'USD', 'Container Count', 'Z', 'OCEAN']],
    events: ['BKNGCONFM', 'DPRORG', 'ARVDEST', 'CRGDLV'],
    houses: [
      { containers: [{ type: '40HC', qty: 2, kg: 24000, cbm: 110 }], rev: [['Main Carriage', 2, 1800, 'USD', 'Container Count', 'Z']], cost: [['Main Carriage', 2, 1350, 'USD', 'Container Count', 'Z', 'OCEAN']] },
      { containers: [{ type: '40HC', qty: 2, kg: 24000, cbm: 110 }], rev: [['Main Carriage', 2, 1800, 'USD', 'Container Count', 'Z']], cost: [['Main Carriage', 2, 1350, 'USD', 'Container Count', 'Z', 'OCEAN']] },
    ],
    extraAll: async (ctx) => {
      const q = await read1('shipment.quote', ctx.qid, ['freight_shipment_ids', 'freight_shipment_count']);
      check('Split', 'Quote shows both partial shipments', '2 shipments', `${(q.freight_shipment_ids || []).length} linked, count ${q.freight_shipment_count}`, (q.freight_shipment_ids || []).length === 2 && Number(q.freight_shipment_count) === 2, 'SPLIT');
      const cts = [];
      for (const hid of ctx.hids) cts.push(...await readMany('freight.house.shipment.package', (await read1(HM, hid, ['container_ids'])).container_ids, ['quantity']));
      check('Split', 'Partial shipments add up to the booked 4 x 40HC', 4, sum(cts, 'quantity'), sum(cts, 'quantity') === 4, ['High', 'House Shipment', 'Partial shipments lose containers', 'Split a 4-container booking into two jobs.']);
    } },
  { no: 22, group: 'D', name: 'Multi-currency billing (AED, USD, EUR)', client: 'CUST', shipper: 'SHPR_DE', consignee: 'CUST', mode: 'SEA', type: 'IMP', cargo: 'FCL', service: 'P2D', incoterm: 'FOB',
    origin: 'DEHAM', dest: 'AEDXB', pol: 'DEHAM', pod: 'AEJEA', carrier: 'Maersk Line', doc: 'hbl_generated', customs: 'Import declaration (bill of entry)',
    legs: [['main_carriage', 'SEA', 'DEHAM', 'AEJEA', { carrier: 'Maersk Line', voyage: '634E' }], ['delivery', 'ROA', 'AEJEA', 'AEDXB', { vehicle: 'DXB-K-11030', driver: 'E2E-QA-Driver 20' }]],
    containers: [{ type: '40HC', qty: 1, kg: 16000, cbm: 70 }],
    rev: [['Main Carriage', 1, 2200, 'EUR', 'Container Count', 'Z'], ['Others', 1, 300, 'USD', 'Shipment', 'Z'], ['Delivery', 1, 900, 'AED', 'Shipment', 'Z'], ['Customs Clearance', 1, 450, 'AED', 'Shipment', 'S']],
    cost: [['Main Carriage', 1, 1650, 'EUR', 'Container Count', 'Z', 'OCEAN'], ['Delivery', 1, 650, 'AED', 'Shipment', 'S', 'TRUCK'], ['Customs Clearance', 1, 250, 'AED', 'Shipment', 'S', 'BROKER']],
    events: ['BKNGCONFM', 'DPRORG', 'ARVDEST', 'CUSREL', 'CRGDLV'] },
  { no: 23, group: 'D', name: 'Cancelled or amended booking mid-transit', client: 'CUST', shipper: 'CUST', consignee: 'CNEE_IN', mode: 'SEA', type: 'EXP', cargo: 'FCL', service: 'P2P', incoterm: 'CFR',
    origin: 'AEJEA', dest: 'INNSA', pol: 'AEJEA', pod: 'INNSA', carrier: 'Maersk Line', doc: 'hbl_generated',
    legs: [['main_carriage', 'SEA', 'AEJEA', 'INNSA', { carrier: 'Maersk Line', voyage: '636W' }]], containers: [{ type: '20GP', qty: 1, kg: 15000, cbm: 26 }],
    rev: [['Main Carriage', 1, 1400, 'USD', 'Container Count', 'Z']], cost: [['Main Carriage', 1, 1050, 'USD', 'Container Count', 'Z', 'OCEAN']],
    events: ['BKNGCONFM', 'DPRORG'], noDelivery: true,
    extra: async (ctx) => {
      const h0 = await read1(HM, ctx.hid, ['route_ids', 'eta_time']);
      const leg = h0.route_ids[0];
      step('Amended mid-transit: vessel voyage 636W -> 638W (roll-over), ETA +4 days');
      const am = await tryRpc('freight.house.shipment.route', 'write', [[leg], { voyage_number: '638W', eta_time: dt(12) }]);
      await tryRpc(HM, 'write', [[ctx.hid], { eta_time: dt(12) }]);
      const l2 = await read1('freight.house.shipment.route', leg, ['voyage_number', 'eta_time']);
      check('Amend', 'Voyage and ETA amended mid-transit', '638W / new ETA', `${l2.voyage_number} / ${l2.eta_time}`, am.ok && l2.voyage_number === '638W', ['High', 'House Shipment > Routes', 'Leg cannot be amended mid-transit', 'Change the voyage on an in-transit job.']);
      const msgs = await tryRpc('mail.message', 'search_count', [[['model', '=', HM], ['res_id', '=', ctx.hid]]]);
      check('Amend', 'Amendment logged on the job (who / when / old -> new)', 'change history entry', msgs.ok ? `${msgs.res} messages` : msgs.err, msgs.ok && msgs.res > 0, 'AMEND_LOG');
      step('Cancel requested while in transit, with a posted invoice');
      const c = await tryRpc(HM, 'cf_set_state', [[ctx.hid]], { value: 'cancelled' });
      const st = (await read1(HM, ctx.hid, ['state'])).state;
      check('Cancel', 'Cancelling an in-transit, invoiced job is blocked or needs credit note', 'rejected with a message', c.ok ? `accepted, state ${st}` : c.err, !c.ok, 'CANCEL_INV');
      const d = await houseDefaults();
      const fresh = await rpc(HM, 'create', [{ ...d, client_id: await partner('CUST'), shipment_date: date(0), service_mode_id: await MS.service('P2P'), hbl_number_type: d.hbl_number_type || ctx.hblType, transport_mode_id: await MS.mode('SEA'), shipment_type_id: await MS.stype('EXP'), state: 'booked' }]);
      const c2 = await tryRpc(HM, 'cf_set_state', [[idOf(fresh)]], { value: 'cancelled' });
      check('Cancel', 'A booking not yet shipped can be cancelled', 'cancelled', c2.ok ? (await read1(HM, idOf(fresh), ['state'])).state : c2.err, c2.ok, ['High', 'House Shipment > Change Status', 'Booked job cannot be cancelled', 'Change Status to Cancelled on a booked job.']);
    } },
  { no: 24, group: 'D', name: 'Missing or wrong data (validations)', custom: true },
];

// ── Value builders ────────────────────────────────────────────────────────────
const houseDefaults = () => once('hdef', () => newVals(HM));
const cargoExp = (h) => {
  const pk = (h.packages || []).map((p) => ({ ...p, cbm: r3((p.l * p.w * p.h * p.qty) / 1e6), vol: r2((p.l * p.w * p.h * p.qty) / 6000) }));
  const ct = h.containers || [];
  const gross = sum(pk, 'kg') + sum(ct, 'kg');
  const cbm = r3(sum(pk, 'cbm') + sum(ct, 'cbm'));
  const volumetric = r2(sum(pk, 'vol'));
  return { pk, gross, cbm, volumetric, teu: sum(ct, (c) => c.qty * (/^40/.test(c.type) ? 2 : 1)), pieces: sum(pk, 'qty') + sum(ct, 'qty'), chargeableKg: Math.max(gross, volumetric), wm: r3(Math.max(cbm, gross / 1000)) };
};
const legVals = async (legs, n0 = 2) => Promise.all(legs.map(async ([type, mode, from, to, x = {}], i) => ({
  name: `${type.replace('_', ' ')} ${from}-${to}`, route_type: type, transport_mode_id: await MS.mode(mode), from_location_id: await MS.loc(from), to_location_id: await MS.loc(to),
  carrier_id: x.carrier ? await MS.carrier(x.carrier) : false, voyage_number: x.voyage || false, flight_number: x.flight || false,
  carrier_vehicle_number: x.vehicle || false, carrier_driver_name: x.driver || false, etd_time: dt(n0 + i * 3), eta_time: dt(n0 + i * 3 + 2),
})));
const containerVals = async (c, h) => {
  const kg = await MS.uom('kg');
  const v = { package_mode: 'container', container_type_id: await MS.ctype(c.type), quantity: c.qty, weight_unit: c.kg, weight_unit_uom_id: kg, volume_unit: c.cbm, volume_unit_uom_id: await MS.uom('m³'), weight_volume_unit_uom_id: kg, description: `${h.dg ? h.dg.psn : 'General cargo'} ${c.qty}x${c.type}` };
  if (h.reefer) Object.assign(v, { container_temperature: h.reefer.temp, max_temperature: h.reefer.max, container_temperature_uom_id: await MS.tempUom(), max_temperature_uom_id: await MS.tempUom() });
  if (h.oog) Object.assign(v, { over_height: h.oog.oh, over_width: h.oog.ow, over_lenght: h.oog.ol, over_height_uom_id: await MS.uom('cm'), over_width_uom_id: await MS.uom('cm'), over_lenght_uom_id: await MS.uom('cm') });
  if (h.dg) Object.assign(v, await dgVals(h, c.kg));
  return v;
};
const packageVals = async (p, h) => {
  const kg = await MS.uom('kg');
  const v = { package_mode: 'package', package_type_id: await MS.pkgType(), quantity: p.qty, length: p.l, width: p.w, height: p.h, dimension_uom_id: await MS.uom('cm'), weight_unit: p.kg, weight_unit_uom_id: kg, volume_unit_uom_id: await MS.uom('m³'), weight_volume_unit_uom_id: kg, description: h.dg ? h.dg.psn : 'General cargo' };
  if (h.dg) Object.assign(v, await dgVals(h, p.kg));
  return v;
};
const dgVals = async (h, kg) => {
  const u = await MS.uom('kg');
  return { is_hazardous: true, haz_class_id: await MS.haz(), hazardous_cargo_ids: [[0, 0, { package_mode: 'package', weight_unit_uom_id: u, volume_unit_uom_id: await MS.uom('m³'), weight_volume_unit_uom_id: u, is_hazardous: true, haz_class_id: await MS.haz(), un_code: h.dg.un, proper_shipping_name: h.dg.psn, flash_point: h.dg.flash, weight_unit: kg }]] };
};
const chargeVals = async (c, partnerId, side) => {
  const [prod, qty, rate, cur, basis, vat] = c;
  return { product_id: await MS.product(prod), charge_description: prod, quantity: qty, measurement_basis_id: await MS.basis(basis), amount_currency_id: await MS.cur(cur), amount_conversion_rate: await conv(cur), amount_rate: rate, partner_id: partnerId, tax_ids: [[6, 0, [await MS.tax(side, vat)]]], status: 'no' };
};
const qline = async (r, c, clientId) => {
  const b = r || c;
  return {
    product_id: await MS.product(b[0]), service_name: b[0], uom_id: await MS.uom('Units'), quantity: b[1], measurement_basis_id: await MS.basis(b[4]),
    sell_currency_id: await MS.cur((r || c)[3]), sell_amount_rate: r ? r[2] : 0, sell_conversion_rate: await conv((r || c)[3]), debtor_partner_id: r ? clientId : false, tax_ids: [[6, 0, r ? [await MS.tax('rev', r[5])] : []]],
    cost_currency_id: await MS.cur((c || r)[3]), cost_amount_rate: c ? c[2] : 0, cost_conversion_rate: await conv((c || r)[3]), creditor_partner_id: c ? await partner(c[6]) : false, supplier_tax_ids: [[6, 0, c ? [await MS.tax('cost', c[5])] : []]],
  };
};

// ── Lifecycle ─────────────────────────────────────────────────────────────────
const TOKENS = {};
const EXP_STATES = { departure: ['DPRORG', 'DPRTK'], arrival: ['ARVDEST'], delivery: ['CRGDLV'] };

async function quotePhase(sc, h, clientId, oppId) {
  const qf = await fieldsOf('shipment.quote');
  const d = await newVals('shipment.quote');
  const exp = cargoExp(h);
  const costs = [...(h.cost || [])];
  const lines = [];
  for (const r of h.rev || []) {
    const i = costs.findIndex((c) => c[0] === r[0] && c[1] === r[1]);
    lines.push(await qline(r, i >= 0 ? costs.splice(i, 1)[0] : null, clientId));
  }
  for (const c of costs) lines.push(await qline(null, c, clientId));
  const vals = {
    ...d, client_id: clientId, opportunity_id: oppId || false, transport_mode_id: await MS.mode(h.mode), shipment_type_id: await MS.stype(h.type), cargo_type_id: await MS.cargo(h.cargo, h.mode),
    service_mode_id: await MS.service(h.service), origin_un_location_id: await MS.loc(h.origin), destination_un_location_id: await MS.loc(h.dest),
    port_of_loading_id: await MS.port(h.pol, h.mode), port_of_discharge_id: await MS.port(h.pod, h.mode), carrier_id: h.carrier ? await MS.carrier(h.carrier) : false,
    incoterm_id: h.incoterm ? await MS.incoterm(h.incoterm) : false, is_dangerous_good: !!h.dg, haz_class_id: h.dg ? await MS.haz() : false, haz_un_number: h.dg ? h.dg.un : false,
    dangerous_good_note: h.dg ? `UN${h.dg.un} ${h.dg.psn}, class 3, flash point ${h.dg.flash} °C` : false,
    is_temperature_control: !!h.reefer, temperature_details: h.reefer ? `Set ${h.reefer.temp} °C, max ${h.reefer.max} °C` : false,
    gross_weight_unit: exp.gross, gross_weight_unit_uom_id: await MS.uom('kg'), volume_unit: exp.cbm, volume_unit_uom_id: await MS.uom('m³'), pack_unit: exp.pieces, auto_update_weight_volume: true,
    route_ids: (await legVals(h.legs)).map((l) => [0, 0, l]), quotation_line_ids: lines.map((l) => [0, 0, l]),
    // One quote booked as several shipments (split).
    shipment_count: sc.oneQuote && (sc.houses || []).length > 1 ? 'multiple' : 'single',
  };
  for (const k of Object.keys(vals)) if (!qf[k]) delete vals[k];
  let q = await tryRpc('shipment.quote', 'create', [vals]);
  let typed = null;
  if (!q.ok && /Quotation Number|name/i.test(q.err)) {
    typed = `E2E-QA-Q-${sc.no}${sc.tag ? `-${sc.tag}` : ''}`;
    step(`Quote save refused (${q.err}); quote number typed by hand: ${typed}`);
    q = await tryRpc('shipment.quote', 'create', [{ ...vals, name: typed }]);
  }
  if (!q.ok) throw new Error(`Quote could not be saved: ${q.err}`);
  const qid = idOf(q.res);
  const r = await read1('shipment.quote', qid, ['name', 'state', 'route_ids', 'quotation_line_ids', 'chargeable_kg', 'chargeable_volume', 'estimated_total_revenue', 'estimated_total_cost', 'estimated_profit']);
  step(`Quote saved: ${r.name || '(no number)'} — ${h.legs.length} legs, ${lines.length} charge lines`);
  check('Quotation', 'Quote number assigned', 'e.g. QT/2026/00001', typed ? `none (save refused, typed ${typed})` : r.name, !typed && r.name && !/^(New|\/)?$/.test(String(r.name).trim()), 'Q_NUM');
  const ql = await readMany('shipment.quote.line', r.quotation_line_ids, ['service_name', 'quantity', 'sell_amount_rate', 'sell_conversion_rate', 'cost_amount_rate', 'cost_conversion_rate', 'total_sell_amount', 'total_cost_amount', 'estimated_margin']);
  const bad = ql.filter((l) => !(near(l.total_sell_amount, l.quantity * l.sell_amount_rate) || near(l.total_sell_amount, l.quantity * l.sell_amount_rate * l.sell_conversion_rate)) || !(near(l.total_cost_amount, l.quantity * l.cost_amount_rate) || near(l.total_cost_amount, l.quantity * l.cost_amount_rate * (l.cost_conversion_rate || 1))));
  check('Quotation', 'Charge line totals = quantity x rate', 'all lines', bad.length ? bad.map((l) => `${l.service_name}: sell ${l.total_sell_amount}, cost ${l.total_cost_amount}`).join('; ') : 'all lines', !bad.length, 'Q_LINE');
  const expRev = r2(sum(h.rev || [], (c) => c[1] * c[2] * memo.get(`conv${c[3]}`)));
  const expCost = r2(sum(h.cost || [], (c) => c[1] * c[2] * memo.get(`conv${c[3]}`)));
  check('Quotation', 'Quote estimated revenue / cost / profit (company currency)', `${expRev} / ${expCost} / ${r2(expRev - expCost)}`, `${r.estimated_total_revenue} / ${r.estimated_total_cost} / ${r.estimated_profit}`, near(r.estimated_total_revenue, expRev, 0.5) && near(r.estimated_total_cost, expCost, 0.5), 'Q_TOT');
  if (h.mode === 'AIR') check('Quotation', 'Quote chargeable weight = max(gross, volume x 166.67)', r2(Math.max(exp.gross, exp.cbm * 1e6 / 6000)), r.chargeable_kg, near(r.chargeable_kg, Math.max(exp.gross, (exp.cbm * 1e6) / 6000), 1), 'Q_WT');
  if (h.mode === 'SEA' && h.cargo === 'LCL') check('Quotation', 'Quote W/M = max(CBM, tonnes)', exp.wm, r.chargeable_volume, near(r.chargeable_volume, exp.wm, 0.01), 'Q_WT');
  const legs = await readMany('freight.quote.route', r.route_ids, ['leg_number']);
  check('Quotation', 'Quote route legs numbered 1..n', h.legs.map((_, i) => i + 1).join(','), legs.map((l) => l.leg_number).join(','), legs.length === h.legs.length && legs.every((l, i) => Number(l.leg_number) === i + 1), 'H_LEG');

  // Approval: Send for Approval -> Approve -> Publish, then the customer accepts.
  const wf = [];
  for (const m of ['action_send_quote_internal_approval', 'approve_quote_internal_team', 'action_option_publish_confirm_wizard']) wf.push([m, await tryRpc('shipment.quote', m, [[qid]])]);
  step(`Approval buttons: ${wf.map(([m, x]) => `${m} ${x.ok ? 'ok' : `refused (${x.err})`}`).join('; ')}`);
  check('Quotation', 'Send for Approval / Approve / Publish Quote work', 'quote approved and sent', wf.filter(([, x]) => !x.ok).map(([m]) => m).join(', ') || 'all ok', wf.every(([, x]) => x.ok), 'Q_WF');
  const cs = await tryRpc('shipment.quote', 'cf_set_state', [[qid]], { value: 'accept' });
  const st = (await read1('shipment.quote', qid, ['state'])).state;
  step(`Customer acceptance recorded with Change Status -> accept (${cs.ok ? st : cs.err})`);
  check('Quotation', 'Quote reaches Accepted', 'accept', st, st === 'accept', 'Q_WF');
  return qid;
}

async function housePhase(sc, h, clientId, qid) {
  const hf = await fieldsOf(HM);
  const qlink = Object.entries(hf).find(([, f]) => f.type === 'many2one' && f.relation === 'shipment.quote');
  let hid = null;
  if (qid && !h.noConvert) {
    const cv = await tryRpc('shipment.quote', 'action_create_shipment', [[qid]]);
    const q = await read1('shipment.quote', qid, ['freight_shipment_ids']);
    hid = cv.ok && q.freight_shipment_ids && q.freight_shipment_ids.length ? q.freight_shipment_ids[q.freight_shipment_ids.length - 1] : null;
    step(`Convert To Shipment: ${cv.ok ? (hid ? `house ${hid} created` : 'no house created') : `refused (${cv.err})`}`);
    check('Booking', 'Convert To Shipment creates the booking from the quote', 'house shipment linked to quote', hid ? `house ${hid}` : (cv.err || 'none'), !!hid, 'Q_CONV');
  }
  const d = await houseDefaults();
  const exp = cargoExp(h);
  const legs = await legVals(h.legs);
  const mainLeg = legs.find((l) => l.route_type === 'main_carriage') || legs[0];
  const vals = {
    client_id: clientId, shipment_date: date(0), service_mode_id: await MS.service(h.service), hbl_number_type: d.hbl_number_type || (hf.hbl_number_type.selection || [[false]])[0][0],
    transport_mode_id: await MS.mode(h.mode), shipment_type_id: await MS.stype(h.type), cargo_type_id: await MS.cargo(h.cargo, h.mode),
    origin_un_location_id: await MS.loc(h.origin), destination_un_location_id: await MS.loc(h.dest), origin_port_un_location_id: await MS.port(h.pol, h.mode), destination_port_un_location_id: await MS.port(h.pod, h.mode),
    shipper_id: await partner(h.shipper), consignee_id: await partner(h.consignee), inco_term_id: h.incoterm ? await MS.incoterm(h.incoterm) : false,
    etd_time: mainLeg.etd_time, eta_time: legs[legs.length - 1].eta_time, is_hazardous: !!h.dg, haz_class_id: h.dg ? await MS.haz() : false, haz_un_number: h.dg ? h.dg.un : false,
    haz_remark: h.dg ? `UN${h.dg.un} ${h.dg.psn}` : false, auto_update_weight_volume: true, state: 'booked',
    route_ids: legs.map((l) => [0, 0, l]),
    container_ids: await Promise.all((h.containers || []).map(async (c) => [0, 0, await containerVals(c, h)])),
    package_ids: await Promise.all((h.packages || []).map(async (p) => [0, 0, await packageVals(p, h)])),
    ...(qlink && qid ? { [qlink[0]]: qid } : {}),
  };
  if (!hid) {
    const c = await rpc(HM, 'create', [{ ...d, ...vals }]);
    hid = idOf(c);
    step(`House shipment keyed in by hand under Operations > House Shipment (id ${hid})${qlink && qid ? `, linked to the quote via ${qlink[0]}` : ''}`);
  } else {
    // Converted job: complete what the quote does not carry (parties, cargo, ETD/ETA); keep its legs.
    const cur = await read1(HM, hid, ['route_ids']);
    const rest = { ...vals };
    if ((cur.route_ids || []).length) delete rest.route_ids;
    await rpc(HM, 'write', [[hid], rest]);
    step(`Converted job completed with shipper / consignee, cargo lines and dates${(cur.route_ids || []).length ? `; ${cur.route_ids.length} legs came from the quote` : ''}`);
  }
  const r = await read1(HM, hid, ['booking_nomination_no', 'name', 'route_ids', 'package_ids', 'container_ids', 'gross_weight_unit', 'volume_unit', 'chargeable_kg', 'chargeable_volume', 'teu_total', 'packages_count', 'containers_count', 'pack_unit', 'state']);
  check('Job file', 'Job / booking number assigned', 'e.g. HBL-SEA-EXP/2026/00001', r.booking_nomination_no, r.booking_nomination_no && !/^(New|\/)?$/.test(String(r.booking_nomination_no).trim()), 'H_NUM');
  const lr = await readMany('freight.house.shipment.route', r.route_ids, ['leg_number', 'route_type', 'transport_mode_id', 'from_location_id', 'to_location_id']);
  check('Legs', 'Every leg stored under the one job, in order, with its mode', h.legs.map((l) => `${l[0]}:${l[1]} ${l[2]}-${l[3]}`).join(' | '),
    lr.map((l) => `${l.route_type}:${(l.transport_mode_id || [])[1] || '—'} ${((l.from_location_id || [])[1] || '').slice(0, 12)}-${((l.to_location_id || [])[1] || '').slice(0, 12)}`).join(' | '),
    lr.length === h.legs.length && lr.every((l, i) => l.route_type === h.legs[i][0]), ['Critical', 'House Shipment > Routes', 'Route legs are lost or out of order', 'Add the legs and reload the job.']);
  check('Legs', 'Leg numbers 1..n', h.legs.map((_, i) => i + 1).join(','), lr.map((l) => l.leg_number).join(','), lr.every((l, i) => Number(l.leg_number) === i + 1), 'H_LEG');
  const pk = await readMany('freight.house.shipment.package', [...(r.package_ids || []), ...(r.container_ids || [])], ['package_mode', 'quantity', 'volume_unit', 'volumetric_weight', 'weight_unit']);
  const pks = pk.filter((p) => p.package_mode === 'package');
  if (exp.pk.length) {
    check('Weights', 'Package volume from L x W x H x qty', exp.pk.map((p) => p.cbm).join(', '), pks.map((p) => p.volume_unit).join(', '), pks.length === exp.pk.length && pks.every((p, i) => near(p.volume_unit, exp.pk[i].cbm, 0.01)), 'P_VOL');
    if (h.mode === 'AIR' || h.legs.some((l) => l[1] === 'AIR')) check('Weights', 'Volumetric weight at 1:6000 (cm)', exp.pk.map((p) => p.vol).join(', '), pks.map((p) => p.volumetric_weight).join(', '), pks.every((p, i) => near(p.volumetric_weight, exp.pk[i].vol, 0.5)), 'P_VOL');
  }
  check('Weights', 'Job gross weight / volume rolled up from cargo lines', `${exp.gross} kg / ${exp.cbm} m3`, `${r.gross_weight_unit} kg / ${r.volume_unit} m3`, near(r.gross_weight_unit, exp.gross, 0.5) && near(r.volume_unit, exp.cbm, 0.01), 'H_WT');
  if (h.mode === 'AIR') check('Weights', 'Chargeable weight = max(gross, volumetric)', exp.chargeableKg, r.chargeable_kg, near(r.chargeable_kg, exp.chargeableKg, 0.5), 'H_CHW');
  if (h.mode === 'SEA' && h.cargo === 'LCL') check('Weights', 'Chargeable W/M = max(CBM, tonnes)', exp.wm, r.chargeable_volume, near(r.chargeable_volume, exp.wm, 0.01), 'H_CHW');
  if ((h.containers || []).length) check('Weights', 'TEU from containers (20\' = 1, 40\' = 2)', exp.teu, r.teu_total, Number(r.teu_total) === exp.teu, 'H_TEU');
  return hid;
}

async function masterPhase(sc, hids) {
  const m = sc.master;
  const first = await read1(HM, hids[0], ['transport_mode_id', 'shipment_type_id', 'cargo_type_id', 'origin_port_un_location_id', 'destination_port_un_location_id', 'etd_time', 'eta_time']);
  const cm = await tryRpc(HM, 'action_create_master_shipment', [[hids[hids.length - 1]]]);
  let mid = cm.ok && cm.res && cm.res.res_id ? cm.res.res_id : null;
  check('Master', '"Create Master Shipment" from the house', 'master created and house attached', mid ? `master ${mid}` : cm.err, !!mid, 'MS_CREATE');
  if (!mid) {
    const d = await newVals(MM);
    const mc = await tryRpc(MM, 'create', [{ ...d, shipment_date: date(0), transport_mode_id: idOf(first.transport_mode_id), shipment_type_id: idOf(first.shipment_type_id), cargo_type_id: idOf(first.cargo_type_id),
      origin_port_un_location_id: idOf(first.origin_port_un_location_id) || false, destination_port_un_location_id: idOf(first.destination_port_un_location_id) || false,
      shipping_line_id: m.carrier ? await MS.carrier(m.carrier) : false, voyage_number: sc.legs && sc.legs[0] && sc.legs[0][4] ? (sc.legs[0][4].voyage || false) : false, state: 'booked' }]);
    check('Master', 'Master shipment created under Operations > Master Shipment', 'saved', mc.ok ? `master ${idOf(mc.res)}` : mc.err, mc.ok, 'MASTER_NEW');
    if (!mc.ok) return null;
    mid = idOf(mc.res);
    step(`Master shipment keyed in by hand (id ${mid})`);
  }
  const at = await tryRpc(MM, 'action_attach_house_shipments', [[mid]]);
  check('Master', '"Attach Houses" on the master', 'houses attached', at.ok ? 'ok' : at.err, at.ok, 'MS_ATTACH');
  for (const hid of hids) await rpc(HM, 'write', [[hid], { parent_id: mid }]);
  step(`Houses ${hids.join(', ')} attached by setting the master on each house`);
  const houses = await readMany(HM, hids, ['gross_weight_unit']);
  const mr = await read1(MM, mid, ['name', 'house_shipment_ids', 'house_shipment_count', 'gross_weight_unit']);
  const expGross = sum(sc.houses || [sc], (x) => cargoExp({ ...sc, ...x }).gross);
  check('Master', 'Master shows its houses and consolidated weight', `${hids.length} houses, ${expGross} kg`, `${(mr.house_shipment_ids || []).length} linked, count ${mr.house_shipment_count}, ${mr.gross_weight_unit} kg (houses hold ${sum(houses, 'gross_weight_unit')})`,
    Number(mr.house_shipment_count) === hids.length && near(mr.gross_weight_unit, expGross, 0.5), 'MS_ROLL');
  if (m.mawb) {
    const airline = await MS.carrier(m.carrier);
    // Kept QA data uses numbers up run by run: open a new stock when every one is taken.
    const stocks = await searchRead('mawb.stock', [['airline_id', '=', airline]], ['id', 'line_ids', 'state']);
    const freeIn = async (s) => (await readMany('mawb.stock.line', s.line_ids, ['master_shipment_id'])).some((l) => !l.master_shipment_id);
    let stock = null;
    for (const s of stocks) if (await freeIn(s)) { stock = s; break; }
    if (!stock) {
      const serial = String(1000000 + (Date.now() % 9000000)).slice(0, 7);
      const sc2 = await tryRpc('mawb.stock', 'create', [{ home_airport_id: await MS.port('AEDXB', 'AIR'), awb_serial_no: serial, airline_id: airline, count: 5, state: 'draft' }]);
      await tryRpc('mawb.stock', 'action_save_mawb_stock', [[idOf(sc2.res)]]);
      stock = sc2.ok ? await read1('mawb.stock', idOf(sc2.res), ['id', 'line_ids', 'state']) : null;
      step(`No ${m.carrier} MAWB stock with free numbers; created one with 5 numbers (${stock ? `${(stock.line_ids || []).length} lines generated` : sc2.err})`);
      check('MAWB', 'New MAWB stock generates its MAWB numbers', '5 numbers', stock ? (stock.line_ids || []).length : sc2.err, stock && (stock.line_ids || []).length === 5, ['High', 'Administration > MAWB Stocks', 'MAWB stock does not generate MAWB numbers', 'Create a MAWB stock with count 5 and save: no numbers are generated.']);
    }
    const fm = await tryRpc(MM, 'fetch_mawb_stocks', [[mid]]);
    const lines = stock ? await readMany('mawb.stock.line', stock.line_ids, ['mawb_number', 'status', 'master_shipment_id']) : [];
    const free = lines.find((l) => !l.master_shipment_id || idOf(l.master_shipment_id) === mid);
    let ok2 = false; let detail = fm.err || 'no free MAWB number';
    if (free) {
      await tryRpc(MM, 'write', [[mid], { mawb_stock_line_id: free.id }]);
      const after = await read1('mawb.stock.line', free.id, ['status', 'master_shipment_id', 'mawb_number']);
      ok2 = fm.ok && idOf(after.master_shipment_id) === mid && after.status === 'used';
      detail = `Fetch MAWB Stocks: ${fm.ok ? 'ok' : fm.err}; picked ${after.mawb_number || free.id}: status ${free.status} -> ${after.status}, linked master ${idOf(after.master_shipment_id) || '—'}`;
      step(`MAWB ${after.mawb_number || free.id} assigned to the master`);
    }
    check('MAWB', 'MAWB taken from stock and marked used on the master', 'MAWB number assigned, stock line used', detail, ok2, 'MAWB');
  }
  return mid;
}

// Consolidation cost on the master, billed there and shared out to the houses (after the house jobs are checked).
async function masterCostPhase(sc, hids, mid) {
  const m = sc.master;
  if (mid && m.cost && m.cost.length) {
    const vals = await Promise.all(m.cost.map(async (c) => [0, 0, await chargeVals(c, await partner(c[6]), 'cost')]));
    const w = await tryRpc(MM, 'write', [[mid], { cost_charge_ids: vals }]);
    const mr2 = await read1(MM, mid, ['cost_charge_ids', 'estimated_cost', 'cost_charge_amount']);
    const expC = r2(sum(m.cost, (c) => c[1] * c[2] * memo.get(`conv${c[3]}`)));
    check('Master', 'Consolidation cost on the master', `${expC} estimated cost`, w.ok ? `${mr2.estimated_cost} estimated, ${mr2.cost_charge_amount} charges` : w.err, w.ok && near(mr2.estimated_cost, expC, 0.5), 'H_ROLL');
    if (w.ok) {
      const b = await tryRpc('master.shipment.charge.cost', 'action_create_vendor_bill', [mr2.cost_charge_ids]);
      for (const bid of actionIds(b.res)) await tryRpc('account.move', 'action_post', [[bid]]);
      check('Master', 'Vendor bill from the master cost', 'bill posted', b.ok ? `bill ${actionIds(b.res).join(',')}` : b.err, b.ok, 'BILL_MAKE');
      const before = await readMany(HM, hids, ['estimated_cost']);
      const adj = await tryRpc('master.shipment.charge.cost', 'action_adjust_costs_with_houses', [mr2.cost_charge_ids]);
      const hr = await readMany(HM, hids, ['estimated_cost']);
      const added = r2(sum(hr, 'estimated_cost') - sum(before, 'estimated_cost'));
      step(`"Adjust to House" on the master cost: ${adj.ok ? `houses' cost ${before.map((x) => x.estimated_cost).join(', ')} -> ${hr.map((x) => x.estimated_cost).join(', ')}` : adj.err}`);
      check('Master', 'Master cost apportioned to its houses ("Adjust to House")', `houses carry ${expC} more in total`, adj.ok ? `${added} added` : adj.err, adj.ok && near(added, expC, 0.5), ['Medium', 'Master Shipment > Costs', 'Consolidation (master) costs are not apportioned to house jobs', 'Add a cost on a master with two houses, press Adjust to House: house job costs do not include it.']);
    }
  }
  return mid;
}

async function lifecycle(sc) {
  TAG = sc.tag ? `[${sc.tag}] ` : '';
  const hf = await fieldsOf(HM);
  sc.hblType = (hf.hbl_number_type.selection || [[false]])[0][0];
  const houses = (sc.houses || [{}]).map((x) => ({ ...sc, ...x }));
  const hids = [];
  let masterId = null;
  const ctxAll = { hids, tag: sc.tag, hblType: sc.hblType };
  let sharedQid = null;
  for (const [hi, h] of houses.entries()) {
    const HT = houses.length > 1 ? `House ${hi + 1}: ` : '';
    TAG = `${sc.tag ? `[${sc.tag}] ` : ''}${HT}`;
    const clientId = await partner(h.client);
    step(`Customer ${PARTY[h.client]}; ${h.legs.map((l) => `${l[1]} ${l[2]}→${l[3]}`).join(' / ')}`);
    // 1 Enquiry
    const oppId = await phase('Enquiry', async () => {
      if (sc.oneQuote && hi > 0) return null;
      const of = await fieldsOf('crm.prospect.opportunity');
      const d = await newVals('crm.prospect.opportunity');
      const v = { ...d, name: `E2E-QA-${sc.no} ${sc.name}`, date: date(0) };
      for (const k of ['customer_id', 'partner_id', 'client_id']) if (of[k] && of[k].relation === 'res.partner') v[k] = clientId;
      if (of.transport_mode_id) v.transport_mode_id = await MS.mode(h.mode);
      if (!v.stage_id && of.stage_id) v.stage_id = await firstId('crm.prospect.opportunity.stage', []);
      const o = idOf(await rpc('crm.prospect.opportunity', 'create', [v]));
      step(`Enquiry logged as opportunity ${o}`);
      const cq = await tryRpc('crm.prospect.opportunity', 'action_create_quotation', [[o]]);
      check('Enquiry', 'Create Quote from the opportunity', 'quote opened, prefilled from the enquiry', cq.ok ? 'ok' : cq.err, cq.ok, 'ENQ_QUOTE');
      return o;
    });
    // 2 Quotation + approval
    let qid = sc.oneQuote && hi > 0 ? sharedQid : null;
    if (!qid) qid = await phase('Quotation', () => quotePhase(sc, sc.oneQuote ? { ...sc } : h, clientId, oppId));
    sharedQid = sharedQid || qid;
    ctxAll.qid = sharedQid;
    // 3 Booking / job file / legs / cargo
    const hid = await phase('Booking', () => housePhase(sc, h, clientId, qid));
    if (!hid) continue;
    hids.push(hid);
    // Consolidation is booked before the cargo moves: master right after the last house is booked.
    if (sc.master && hi === houses.length - 1) {
      const t = TAG;
      TAG = sc.tag ? `[${sc.tag}] ` : '';
      masterId = await phase('Master', () => masterPhase(sc, hids));
      TAG = t;
    }
    const ctx = { hid, qid, tag: sc.tag, hblType: sc.hblType };
    // 4 Documents
    await phase('Documents', async () => {
      const seq = ['confirmed', h.doc];
      for (const s of seq) await tryRpc(HM, 'cf_set_state', [[hid]], { value: s });
      const st = (await read1(HM, hid, ['state'])).state;
      step(`Change Status: booked → confirmed → ${h.doc} (now ${st})`);
      check('Documents', `Job moved to ${h.doc}`, h.doc, st, st === h.doc, 'DOC_STATE');
      const tp = await getJSON('/odoo-dpw/print/templates?model=freight.house.shipment');
      const list = tp.result || [];
      const names = list.map((t) => t.name);
      // The live print menu (33 Stimulsoft templates, dpw-print.json) has no
      // CMR / lorry receipt, packing list or FCR / through B/L: the clone
      // matches it, so those are recorded as absent upstream, not as defects.
      const need = [[h.mode === 'AIR' ? 'House Air Waybill (HAWB)' : h.mode === 'ROA' ? 'CMR / House Lorry Receipt' : 'House Bill of Lading', h.mode === 'AIR' ? /hawb|air ?way ?bill/i : h.mode === 'ROA' ? /cmr|lorry|consignment/i : /bill of lading|\bb\/?l\b|hbl/i, h.mode === 'ROA'], ['Packing list', /packing/i, true]];
      if (h.legs.length > 1) need.push(['Leg documents for multimodal legs (FCR / through B/L)', /fcr|through|multimodal|fiata/i, true]);
      for (const [label, re, notOnLive] of need) {
        const hit = list.find((t) => re.test(t.name));
        if (!hit && notOnLive) { check('Documents', `${label}: not on the live print menu either`, 'same as live', names.join(', '), true); continue; }
        let got = 'no template';
        let ok = false;
        if (hit) {
          const r = await fetch(`${BASE}/odoo-dpw/print/${hit.id}?res_id=${hid}`, { headers: H });
          const buf = Buffer.from(await r.arrayBuffer());
          ok = r.ok && /pdf/.test(r.headers.get('content-type') || '') && buf.slice(0, 4).toString() === '%PDF';
          got = ok ? `"${hit.name}" printed, ${Math.round(buf.length / 1024)} KB PDF` : `"${hit.name}": HTTP ${r.status} ${buf.toString('utf8').slice(0, 160)}`;
        }
        step(`Print ${label}: ${got}`);
        check('Documents', `${label} prints as PDF`, 'PDF from the instance template', got, ok, 'DOC_PRINT');
      }
    });
    // 5 Customs
    if (h.customs) await phase('Customs', async () => {
      const cl = await firstId('freight.custom.location', [], true);
      const be = await firstId('custom.master.be.type', [], true);
      const docs = [[0, 0, { name: h.customs, declaration_number: `E2E-QA-${sc.no}-DEC1`, declaration_date: date(1), customs_clearance_datetime: dt(1, 15), note: 'Cleared' }]];
      if (h.customs2) docs.push([0, 0, { name: h.customs2, declaration_number: `E2E-QA-${sc.no}-DEC2`, declaration_date: date(6), customs_clearance_datetime: dt(6, 15), note: 'Cleared' }]);
      await rpc(HM, 'write', [[hid], { has_customs: true, customs_declaration_number: `E2E-QA-${sc.no}-DEC1`, customs_declaration_date: date(1), customs_location_id: cl, customs_be_type_id: be, customs_document_ids: docs }]);
      const r = await read1(HM, hid, ['has_customs', 'customs_declaration_number', 'customs_document_ids']);
      step(`Customs: ${docs.length} declaration(s) recorded (${h.customs}${h.customs2 ? `; ${h.customs2}` : ''})`);
      check('Customs', 'Customs declaration and documents saved on the job', `${docs.length} document(s), DEC1`, `${(r.customs_document_ids || []).length} document(s), ${r.customs_declaration_number}`, r.has_customs && (r.customs_document_ids || []).length === docs.length, 'CUS_SAVE');
    });
    // 6 Charges (estimates from the quote, per leg vendor)
    const ch = await phase('Charges', async () => {
      const nonBase = (h.rev || []).find((c) => c[3] !== CUR_CO);
      if (nonBase) {
        const oc = await tryRpc(REV, 'onchange', [{ amount_currency_id: await MS.cur(nonBase[3]), quantity: 1, amount_rate: 100, house_shipment_id: hid }, 'amount_currency_id']);
        const v = oc.ok ? (oc.res.value || {}).amount_conversion_rate : null;
        check('Charges', `Picking ${nonBase[3]} on a charge fills the exchange rate`, r3(await conv(nonBase[3])), v, near(v, await conv(nonBase[3]), 0.0005), 'CH_ONCH');
      }
      let had = await read1(HM, hid, ['revenue_charge_ids', 'cost_charge_ids', 'estimated_revenue']);
      let share = 0;
      for (const c of h.rev || []) share += c[1] * c[2] * await conv(c[3]);
      share = r2(share);
      if ((had.revenue_charge_ids || []).length && !near(had.estimated_revenue, share, 0.5)) {
        // Split booking: the quote charges are for the whole lot; key this shipment's share.
        await rpc(HM, 'write', [[hid], { revenue_charge_ids: had.revenue_charge_ids.map((x) => [2, x]), cost_charge_ids: (had.cost_charge_ids || []).map((x) => [2, x]) }]);
        step(`Quote charges (${had.estimated_revenue}) cover the whole quote; replaced with this shipment's share`);
        had = { revenue_charge_ids: [], cost_charge_ids: [] };
      }
      if ((had.revenue_charge_ids || []).length || (had.cost_charge_ids || []).length) {
        step(`${had.revenue_charge_ids.length} revenue and ${had.cost_charge_ids.length} cost charges came from the quote on conversion`);
        check('Charges', 'Convert To Shipment copies the quote charges', `${(h.rev || []).length} revenue / ${(h.cost || []).length} cost`, `${had.revenue_charge_ids.length} / ${had.cost_charge_ids.length}`,
          had.revenue_charge_ids.length === (h.rev || []).length && had.cost_charge_ids.length === (h.cost || []).length, 'Q_CONV');
      } else {
        const rev = await Promise.all((h.rev || []).map(async (c) => [0, 0, await chargeVals(c, clientId, 'rev')]));
        const cost = await Promise.all((h.cost || []).map(async (c) => [0, 0, await chargeVals(c, await partner(c[6]), 'cost')]));
        await rpc(HM, 'write', [[hid], { revenue_charge_ids: rev, cost_charge_ids: cost }]);
        step(`${rev.length} revenue and ${cost.length} cost charges entered (cost per leg vendor: ${[...new Set((h.cost || []).map((c) => PARTY[c[6]]))].join(', ') || '—'})`);
      }
      const r = await read1(HM, hid, ['revenue_charge_ids', 'cost_charge_ids']);
      const all = [...await readMany(REV, r.revenue_charge_ids, ['charge_description', 'quantity', 'amount_rate', 'amount_conversion_rate', 'total_currency_amount', 'total_amount']), ...await readMany(COST, r.cost_charge_ids, ['charge_description', 'quantity', 'amount_rate', 'amount_conversion_rate', 'total_currency_amount', 'total_amount'])];
      const bad = all.filter((c) => !near(c.total_currency_amount, c.quantity * c.amount_rate) || !near(c.total_amount, c.quantity * c.amount_rate * c.amount_conversion_rate, 0.05));
      check('Charges', 'Each charge total = qty x rate, converted to company currency', 'all charges', bad.length ? `${bad.length}/${all.length} wrong, e.g. ${bad[0].charge_description}: ${bad[0].total_currency_amount} / ${bad[0].total_amount}` : 'all charges', !bad.length, 'CH_TOT');
      if (bad.length) {
        await tryRpc(REV, 'action_update_exchange_rate', [r.revenue_charge_ids]);
        if (r.cost_charge_ids.length) await tryRpc(COST, 'action_update_exchange_rate', [r.cost_charge_ids]);
        step('Workaround: Update Exchange Rate pressed on every charge to get totals');
        if (nonBase) {
          const after = (await readMany(REV, r.revenue_charge_ids, ['amount_currency_id', 'amount_conversion_rate'])).find((c) => idOf(c.amount_currency_id) === memo.get(`cur${nonBase[3]}`));
          check('Charges', `Update Exchange Rate uses the company's ${nonBase[3]} rate`, r3(await conv(nonBase[3])), after && r3(after.amount_conversion_rate), after && near(after.amount_conversion_rate, await conv(nonBase[3]), 0.0005), 'CH_RATE');
          // Put the company rate back so the money checks below test invoicing, not the rate bug.
          for (const [m, ids, list] of [[REV, r.revenue_charge_ids, h.rev], [COST, r.cost_charge_ids, h.cost]]) {
            const rows = await readMany(m, ids, ['quantity', 'amount_rate', 'amount_currency_id']);
            for (const [i, row] of rows.entries()) { const cv = await conv(list[i][3]); await rpc(m, 'write', [[row.id], { amount_conversion_rate: cv, total_amount: r2(row.quantity * row.amount_rate * cv) }]); }
          }
        }
      }
      const expRev = r2(sum(h.rev || [], (c) => c[1] * c[2] * memo.get(`conv${c[3]}`)));
      const expCost = r2(sum(h.cost || [], (c) => c[1] * c[2] * memo.get(`conv${c[3]}`)));
      const p = await read1(HM, hid, ['estimated_revenue', 'estimated_cost', 'estimated_margin', 'revenue_charge_amount', 'cost_charge_amount']);
      check('Profit', 'Job estimated revenue / cost / margin from all leg charges', `${expRev} / ${expCost} / ${r2(expRev - expCost)}`, `${p.estimated_revenue} / ${p.estimated_cost} / ${p.estimated_margin}`, near(p.estimated_revenue, expRev, 0.5) && near(p.estimated_cost, expCost, 0.5) && near(p.estimated_margin, expRev - expCost, 0.5), 'H_ROLL');
      return { rev: r.revenue_charge_ids, cost: r.cost_charge_ids, expRev, expCost };
    });
    // 7 Milestones
    await phase('Milestones', async () => {
      const seen = {};
      for (const [i, code] of h.events.entries()) {
        await rpc(HM, 'write', [[hid], { event_ids: [[0, 0, { event_type_id: await MS.event(code), location: i ? h.dest : h.origin, description: `E2E-QA ${code}`, estimated_datetime: dt(1 + i * 2, 8), actual_datetime: dt(1 + i * 2, 12), public_visible: true }]] }]);
        const st = (await read1(HM, hid, ['state'])).state;
        for (const [k, codes] of Object.entries(EXP_STATES)) if (codes.includes(code) && !seen[k]) seen[k] = st;
      }
      const ev = (await read1(HM, hid, ['event_ids'])).event_ids || [];
      step(`Milestones recorded leg by leg: ${h.events.join(' → ')}`);
      check('Milestones', 'All milestones stored on the job', h.events.length, ev.length, ev.length === h.events.length, ['High', 'House Shipment > Milestones', 'Milestones are not saved', 'Add milestones to a job and reload.']);
      if (seen.departure) check('Milestones', 'Departure milestone puts the job In Transit', 'in_transit', seen.departure, seen.departure === 'in_transit', 'EV_STATE');
      if (seen.arrival) check('Milestones', 'Arrival milestone puts the job Arrived', 'arrived', seen.arrival, seen.arrival === 'arrived', 'EV_STATE');
      if (seen.delivery) check('Milestones', 'Delivery milestone completes the job', 'completed', seen.delivery, seen.delivery === 'completed', 'EV_STATE');
      const fm = await tryRpc(HM, 'action_update_milestones_for_shipment', [[hid]]);
      check('Milestones', 'Fetch Milestones (from the route legs)', 'milestones built', fm.ok ? (fm.res && fm.res.message) || 'ok' : fm.err, fm.ok, 'EV_FETCH');
      await tryRpc(HM, 'cf_set_state', [[hid]], { value: h.noDelivery ? 'in_transit' : 'completed' });
      step(`Workaround: status set with Change Status to ${h.noDelivery ? 'in_transit' : 'completed'}`);
    });
    // 8 Invoices, bills, payment, ledger
    if (ch) await phase('Billing', async () => {
      const byCur = {};
      for (const c of h.rev) { const g = (byCur[c[3]] = byCur[c[3]] || { untaxed: 0, tax: 0 }); g.untaxed += c[1] * c[2]; g.tax += c[1] * c[2] * PCT(c[5]); }
      const inv = await tryRpc(REV, 'action_create_customer_invoice', [ch.rev]);
      const invIds = inv.ok ? actionIds(inv.res) : [];
      check('Invoice', 'Customer invoice created from the job charges', 'draft invoice(s)', inv.ok ? `${invIds.length} invoice(s)` : inv.err, inv.ok && invIds.length > 0, 'INV_MAKE');
      // Live CargoFlo invoices each charge currency separately (94 invoiced charge lines read 2026-12-16: none mixed).
      if (Object.keys(byCur).length > 1) check('Invoice', 'Charges in several currencies: one invoice per charge currency, as on the live instance', `${Object.keys(byCur).length} invoices (${Object.keys(byCur).join(', ')})`, `${invIds.length} invoices`, invIds.length === Object.keys(byCur).length, 'CUR_SPLIT');
      let coTotal = 0;
      const invs = [];
      for (const id of invIds) {
        const post = await tryRpc('account.move', 'action_post', [[id]]);
        const m = await read1('account.move', id, ['name', 'state', 'currency_id', 'amount_untaxed', 'amount_tax', 'amount_total', 'amount_total_signed']);
        invs.push(m);
        const cn = m.currency_id && m.currency_id[1];
        const e = byCur[cn] || { untaxed: NaN, tax: NaN };
        coTotal += Number(m.amount_total_signed) || 0;
        check('Invoice', `Invoice ${m.name} (${cn}) untaxed / VAT / total`, `${r2(e.untaxed)} / ${r2(e.tax)} / ${r2(e.untaxed + e.tax)}`, `${m.amount_untaxed} / ${m.amount_tax} / ${m.amount_total}${post.ok ? '' : ` (post: ${post.err})`}`,
          post.ok && m.state === 'posted' && near(m.amount_untaxed, e.untaxed) && near(m.amount_tax, e.tax) && near(m.amount_total, e.untaxed + e.tax), 'INV_AMT');
      }
      const expCo = r2(sum(Object.entries(byCur), ([c, g]) => (g.untaxed + g.tax) * memo.get(`conv${c}`)));
      if (invIds.length) check('Invoice', 'Invoices in company currency (USD) incl. VAT and conversion', expCo, r2(coTotal), near(coTotal, expCo, 0.1 * invIds.length), 'INV_AMT');
      step(`Invoices posted: ${invs.map((m) => `${m.name} ${m.currency_id && m.currency_id[1]} ${m.amount_total}`).join('; ') || 'none'}`);
      // Ledger of the first invoice
      if (invIds[0]) {
        const lines = await searchRead('account.move.line', [['move_id', '=', invIds[0]]], ['account_id', 'debit', 'credit', 'tax_line_id', 'exclude_from_invoice_tab']);
        const accs = await readMany('account.account', [...new Set(lines.map((l) => idOf(l.account_id)))], ['code', 'name', 'internal_type', 'internal_group']);
        const A = (l) => accs.find((a) => a.id === idOf(l.account_id)) || {};
        const bal = r2(sum(lines, (l) => l.debit - l.credit));
        const recv = lines.filter((l) => A(l).internal_type === 'receivable');
        const inc = lines.filter((l) => !l.exclude_from_invoice_tab && !l.tax_line_id);
        const vat = lines.filter((l) => l.tax_line_id);
        check('Ledger', 'Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced', 'balanced; receivable + income (+ VAT)', `${lines.map((l) => `${A(l).code} ${l.debit ? `Dr ${l.debit}` : `Cr ${l.credit}`}`).join(', ')}; balance ${bal}`,
          bal === 0 && recv.length === 1 && recv[0].debit > 0 && inc.length > 0 && inc.every((l) => A(l).internal_group === 'income') && vat.every((l) => A(l).internal_group === 'liability'), 'GL');
      }
      // Vendor bills
      if (ch.cost.length) {
        const bl = await tryRpc(COST, 'action_create_vendor_bill', [ch.cost]);
        const bids = bl.ok ? actionIds(bl.res) : [];
        const groups = new Set(h.cost.map((c) => `${c[6]}|${c[3]}`));
        check('Bills', 'Vendor bills created per vendor and currency from the leg costs', `${groups.size} bill(s)`, bl.ok ? `${bids.length} bill(s)` : bl.err, bl.ok && bids.length === groups.size, 'BILL_MAKE');
        let coBills = 0; let firstBill = null;
        for (const id of bids) {
          const post = await tryRpc('account.move', 'action_post', [[id]]);
          const m = await read1('account.move', id, ['name', 'state', 'amount_total_signed', 'amount_untaxed_signed']);
          firstBill = firstBill || id;
          coBills += Math.abs(Number(m.amount_total_signed) || 0);
          if (!post.ok) check('Bills', `Bill ${m.name} posts`, 'posted', post.err, false, 'BILL_AMT');
        }
        const expB = r2(sum(h.cost, (c) => c[1] * c[2] * (1 + PCT(c[5])) * memo.get(`conv${c[3]}`)));
        if (bids.length) check('Bills', 'Bills total in company currency incl. input VAT', expB, r2(coBills), near(coBills, expB, 0.1 * bids.length), 'BILL_AMT');
        if (firstBill) {
          const lines = await searchRead('account.move.line', [['move_id', '=', firstBill]], ['account_id', 'debit', 'credit', 'tax_line_id', 'exclude_from_invoice_tab']);
          const accs = await readMany('account.account', [...new Set(lines.map((l) => idOf(l.account_id)))], ['code', 'internal_type', 'internal_group']);
          const A = (l) => accs.find((a) => a.id === idOf(l.account_id)) || {};
          const bal = r2(sum(lines, (l) => l.debit - l.credit));
          const pay = lines.filter((l) => A(l).internal_type === 'payable');
          const exp = lines.filter((l) => !l.exclude_from_invoice_tab && !l.tax_line_id);
          check('Ledger', 'Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced', 'balanced; payable + expense', `${lines.map((l) => `${A(l).code} ${l.debit ? `Dr ${l.debit}` : `Cr ${l.credit}`}`).join(', ')}; balance ${bal}`,
            bal === 0 && pay.length === 1 && pay[0].credit > 0 && exp.length > 0 && exp.every((l) => A(l).internal_group === 'expense'), 'GL');
        }
        const actualMargin = r2(sum(invs, (m) => Number(m.amount_total_signed) || 0) - sum(h.rev, (c) => c[1] * c[2] * PCT(c[5]) * memo.get(`conv${c[3]}`)) - (coBills - sum(h.cost, (c) => c[1] * c[2] * PCT(c[5]) * memo.get(`conv${c[3]}`))));
        check('Profit', 'Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs', r2(ch.expRev - ch.expCost), actualMargin, near(actualMargin, ch.expRev - ch.expCost, 0.2), ['Critical', 'Accounting', 'Booked revenue and cost do not reproduce the job profit', 'Invoice and bill a job, compare ledger totals with the charges.']);
      }
      // Customer pays the first invoice in full
      if (invIds[0]) {
        const act = await rpc('account.move', 'action_register_payment', [[invIds[0]]]);
        const d = await rpc('account.payment.register', 'default_get', [['amount', 'line_ids', 'journal_id', 'payment_date', 'partner_id', 'payment_type', 'partner_type', 'currency_id', 'communication', 'company_id']], { context: act.context });
        const wiz = await rpc('account.payment.register', 'create', [{ ...d, line_ids: [[6, 0, d.line_ids]] }], { context: act.context });
        const pr = await tryRpc('account.payment.register', 'action_create_payments', [[wiz]], { context: act.context });
        const m = await read1('account.move', invIds[0], ['payment_state', 'amount_residual', 'amount_untaxed_signed']);
        step(`Customer paid invoice ${invs[0] && invs[0].name} in full (${m.payment_state})`);
        check('Payment', 'Full payment registered against the invoice', 'paid / in_payment, residual 0', `${m.payment_state}, residual ${m.amount_residual}`, pr.ok && ['paid', 'in_payment'].includes(m.payment_state) && near(m.amount_residual, 0), 'PAY');
        const hr = await read1(HM, hid, ['received_revenue']);
        check('Profit', 'Job received revenue after payment', `${r2(Math.abs(m.amount_untaxed_signed))} (paid invoice, ex VAT)`, hr.received_revenue, near(hr.received_revenue, Math.abs(m.amount_untaxed_signed), 0.5), 'H_RECV');
        ctx.invIds = invIds;
      }
    });
    // 9 Reports
    await phase('Reports', async () => {
      const dash = await getJSON('/odoo-dpw/report/shipment_dashboard');
      const t = ((dash.result || {}).tables || []).find((x) => /Profit by Customer/i.test(x.title));
      const row = t && t.rows.find((x) => JSON.stringify(x).includes(PARTY[h.client]));
      const vals = row ? (Array.isArray(row) ? row : Object.values(row)).flat() : [];
      const nums = vals.filter((v) => typeof v === 'number');
      check('Reports', 'Shipment Dashboard shows the customer\'s revenue and margin', 'revenue > 0', row ? JSON.stringify(vals).slice(0, 160) : (dash.message || 'customer not listed'), nums.length > 1 && nums.slice(1).some((v) => v > 0), 'REP_DASH');
      const w = await tryRpc('shipment.profit.report', 'create', [{ from_date: date(-30), to_date: date(60), report_format: false }]);
      const x = w.ok ? await tryRpc('shipment.profit.report', 'print_xlsx_report', [[idOf(w.res)]]) : w;
      check('Reports', 'Shipment Profit Report (XLSX) for the period', 'file with the job', x.ok ? 'ok' : x.err, x.ok, 'REP_PROFIT');
      if (ctx.invIds && ctx.invIds[0]) {
        const ia = await tryRpc('account.invoice.report', 'search_count', [[['move_id', '=', ctx.invIds[0]]]]);
        check('Reports', 'Invoice Analysis lists the invoice', '≥ 1 row', ia.ok ? ia.res : ia.err, ia.ok && ia.res > 0, 'REP_INVAN');
      }
    });
    // 10 Roles
    await phase('Roles', async () => {
      const w = async (who) => tryRpc(HM, 'write', [[hid], { customer_remarks: `E2E-QA edit by ${who}` }], {}, TOKENS[who]);
      const ops = await w('ops');
      check('Roles', 'Operation Manager can edit the job', 'allowed', ops.ok ? 'allowed' : ops.err, ops.ok, 'ACL_OPS');
      const br = await tryRpc(HM, 'read', [[hid], ['state']], {}, TOKENS.billing);
      check('Roles', 'Billing user can open the job (to invoice it)', 'allowed', br.ok ? 'allowed' : br.err, br.ok, 'ACL_BILL');
      const bw = await w('billing');
      check('Roles', 'Billing user cannot change operational data', 'denied', bw.ok ? 'allowed' : 'denied', !bw.ok, 'ACL_BILL_W');
      if (qid) { const sr = await tryRpc('shipment.quote', 'read', [[qid], ['state']], {}, TOKENS.sales); check('Roles', 'Salesman can open the quote', 'allowed', sr.ok ? 'allowed' : sr.err, sr.ok, 'ACL_SALES'); }
    });
    if (sc.extra) await phase('Scenario checks', () => sc.extra(ctx));
  }
  TAG = sc.tag ? `[${sc.tag}] ` : '';
  if (masterId) await phase('Master costs', () => masterCostPhase(sc, hids, masterId));
  if (sc.extraAll) await phase('Scenario checks', () => sc.extraAll(ctxAll));
  TAG = '';
}

async function validations() {
  const d = await houseDefaults();
  const hf = await fieldsOf(HM);
  const base = async () => ({ ...d, client_id: await partner('CUST'), shipment_date: date(0), service_mode_id: await MS.service('P2P'), hbl_number_type: d.hbl_number_type || (hf.hbl_number_type.selection || [[false]])[0][0], transport_mode_id: await MS.mode('SEA'), shipment_type_id: await MS.stype('EXP'), cargo_type_id: await MS.cargo('LCL', 'SEA') });
  const cases = [
    ['House shipment with no customer is rejected', async () => { const v = await base(); delete v.client_id; return v; }, 'VAL_REQ'],
    ['Package with negative gross weight is rejected', async () => ({ ...await base(), package_ids: [[0, 0, { ...await packageVals({ qty: 1, l: 100, w: 100, h: 100, kg: -500 }, {}) }]] }), 'VAL_NEG'],
    ['Package with negative quantity / dimensions is rejected', async () => ({ ...await base(), package_ids: [[0, 0, { ...await packageVals({ qty: -3, l: -100, w: 100, h: 100, kg: 500 }, {}) }]] }), 'VAL_NEG'],
    ['ETA earlier than ETD is rejected', async () => ({ ...await base(), etd_time: dt(10), eta_time: dt(2) }), 'VAL_DATE'],
    ['Impossible date (2026-13-45) is rejected', async () => ({ ...await base(), shipment_date: '2026-13-45' }), 'VAL_BADDATE'],
    ['Leg arriving before it departs is rejected', async () => ({ ...await base(), route_ids: [[0, 0, { route_type: 'main_carriage', transport_mode_id: await MS.mode('SEA'), from_location_id: await MS.loc('AEJEA'), to_location_id: await MS.loc('INNSA'), etd_time: dt(9), eta_time: dt(3) }]] }), 'VAL_DATE'],
  ];
  const housesBefore = await rpc(HM, 'search_count', [[]], { context: { active_test: false } });
  for (const [label, mk, key] of cases) {
    const r = await tryRpc(HM, 'create', [await mk()]);
    step(`${label.replace(' is rejected', '')}: ${r.ok ? `saved as id ${idOf(r.res)}` : `refused: ${r.err}`}`);
    check('Validation', label, 'rejected with a clear message', r.ok ? `saved (id ${idOf(r.res)})` : r.err, !r.ok, key);
  }
  const blankLeg = await tryRpc(HM, 'create', [{ ...await base(), route_ids: [[0, 0, { route_type: 'main_carriage' }]] }]);
  check('Validation', 'Leg without from / to location is rejected', 'rejected', blankLeg.ok ? 'saved' : blankLeg.err, !blankLeg.ok, ['High', 'House Shipment > Routes', 'Route leg saves without locations', 'Add a leg with no From / To and save.']);
  const q = await tryRpc('shipment.quote', 'create', [{ ...await newVals('shipment.quote'), name: 'E2E-QA-Q-NEG', client_id: await partner('CUST'), quotation_line_ids: [[0, 0, await qline(['Main Carriage', -2, 100, 'USD', 'Container Count', 'Z'], null, await partner('CUST'))]] }]);
  check('Validation', 'Quote charge with negative quantity is rejected', 'rejected', q.ok ? `saved (quote ${idOf(q.res)})` : q.err, !q.ok, 'VAL_QTY');
  const ch = await tryRpc(HM, 'create', [{ ...await base(), revenue_charge_ids: [[0, 0, { product_id: await MS.product('Main Carriage'), charge_description: 'Main Carriage', quantity: 1, amount_rate: 100, amount_currency_id: await MS.cur('USD'), amount_conversion_rate: 1, tax_ids: [[6, 0, []]], status: 'no' }]] }]);
  check('Validation', 'Revenue charge without customer / measurement basis is rejected', 'rejected (both are required)', ch.ok ? 'saved' : ch.err, !ch.ok, ['High', 'House Shipment > Charges', 'Charges save without their required customer and measurement basis', 'Add a revenue charge leaving Customer and Measurement Basis empty.']);
  const housesAfter = await rpc(HM, 'search_count', [[]], { context: { active_test: false } });
  check('Validation', 'A refused house leaves nothing behind', `${housesBefore} houses`, `${housesAfter} houses`, housesAfter === housesBefore, ['High', 'House Shipment', 'A house refused for an invalid line is still saved (without its lines)', 'Save a house whose package has a negative weight; the error shows, but the house appears in the list.']);
}

// ── Setup: login, masters, parties, role users ────────────────────────────────
async function setup() {
  const login = await (await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@cargoflo.com', password: 'Admin@123' }) })).json();
  H = { Authorization: `Bearer ${login.data.accessToken}`, 'Content-Type': 'application/json' };
  UID = (login.data.user && login.data.user.id) || jwt.decode(login.data.accessToken).id;
  const d = await rpc('account.move', 'default_get', [['company_id']], { context: { default_move_type: 'out_invoice' } });
  CID = idOf(d.company_id);
  const co = await read1('res.company', CID, ['name', 'currency_id']);
  CUR_CO = co.currency_id[1];
  step(`Working company ${co.name} (id ${CID}), currency ${CUR_CO}`);
  for (const c of ['AED', 'EUR', 'USD']) await conv(c);
  step(`Exchange rates (company ${CID}): 1 AED = ${r3(memo.get('convAED'))} USD, 1 EUR = ${r3(memo.get('convEUR'))} USD`);
  for (const k of Object.keys(PARTY)) await partner(k);
  const c = await read1('res.partner', await partner('CUST'), ['name']);
  check('Masters', 'Customers and vendors created in Contacts and found again', `${Object.keys(PARTY).length} parties`, `${Object.keys(PARTY).length} parties, e.g. ${c.name}`, !!c.name, ['High', 'Contacts', 'Customer / vendor cannot be created', 'Contacts > New.']);
  for (const [k, m] of [['taxes', () => Promise.all([MS.tax('rev', 'S'), MS.tax('rev', 'Z'), MS.tax('cost', 'S'), MS.tax('cost', 'Z')])], ['charge products', () => Promise.all(['Main Carriage', 'Pickup', 'Delivery', 'Pre Carriage', 'On Carriage', 'Documentation', 'Customs Clearance', 'Trucking', 'Others', 'Warehousing / Storage'].map(MS.product))]]) {
    const r = await m().then(() => 'found').catch((e) => e.message);
    check('Masters', `Real CargoFlo ${k} available`, 'found', r, r === 'found', ['High', 'Masters', `Masters missing: ${k}`, 'Check the extracted masters.']);
  }
  // Role users: one per group, tokens signed with the app's own secret.
  const B = path.join(__dirname, '..', 'src', 'models');
  const { User, UserGroup, PermissionGroup } = require(B);
  for (const [who, group] of [['ops', 'Operations / Operation Manager'], ['billing', 'Invoicing / Billing'], ['sales', 'Sales & CRM / Salesman']]) {
    const email = `e2e-qa-${who}@cargoflo.test`;
    let u = await User.findOne({ where: { email } });
    if (!u) u = await User.create({ name: `E2E-QA ${group}`, email, password: crypto.randomBytes(24).toString('hex'), role: 'user', status: 'active' });
    const g = await PermissionGroup.findOne({ where: { fullName: group } });
    if (g && !(await UserGroup.findOne({ where: { userId: u.id, groupId: g.id } }))) await UserGroup.create({ userId: u.id, groupId: g.id });
    TOKENS[who] = { Authorization: `Bearer ${jwt.sign({ id: u.id, email, role: 'user' }, process.env.JWT_SECRET, { expiresIn: '3h' })}`, 'Content-Type': 'application/json' };
    step(`Role user ${email} in group "${group}"`);
  }
}

// ── Report ────────────────────────────────────────────────────────────────────
const esc = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
function statusOf(s) {
  const fails = s.checks.filter((c) => !c.pass);
  if (!fails.length) return 'PASS';
  if (fails.some((c) => (DEF[c.defect] || DEF.UNSPEC)[0] === 'Critical') || fails.length > s.checks.length / 2) return 'FAIL';
  return 'PARTIAL';
}
function describe(sc) {
  if (sc.custom) return ['Negative tests on House Shipment, Routes, Quote and Charges with blank, negative and impossible values.'];
  const parts = [];
  for (const v of sc.variants || [sc]) {
    const hs = (v.houses || [{}]).map((x) => ({ ...sc, ...v, ...x }));
    for (const [i, h] of hs.entries()) {
      const e = cargoExp(h);
      const pre = `${v.tag ? `${v.tag}: ` : ''}${hs.length > 1 ? `House ${i + 1}: ` : ''}`;
      parts.push(`${pre}Customer ${PARTY[h.client]}; shipper ${PARTY[h.shipper]}, consignee ${PARTY[h.consignee]}; ${h.mode} ${h.type} ${h.cargo}, ${h.service}${h.incoterm ? `, ${h.incoterm}` : ''}.`);
      parts.push(`${pre}Legs: ${h.legs.map((l, j) => `${j + 1}. ${l[0]} ${l[1]} ${l[2]}→${l[3]}${l[4] && l[4].carrier ? ` (${l[4].carrier === 'FEEDER' ? 'feeder carrier' : l[4].carrier}${l[4].voyage ? ` ${l[4].voyage}` : ''}${l[4].flight ? ` ${l[4].flight}` : ''})` : ''}${l[4] && l[4].vehicle ? ` (truck ${l[4].vehicle})` : ''}`).join('; ')}.`);
      parts.push(`${pre}Cargo: ${[...(h.containers || []).map((c) => `${c.qty} x ${c.type}, ${c.kg} kg, ${c.cbm} m3`), ...(h.packages || []).map((p) => `${p.qty} pcs ${p.l}x${p.w}x${p.h} cm, ${p.kg} kg`)].join('; ')} → expected ${e.gross} kg, ${e.cbm} m3${e.volumetric ? `, volumetric ${e.volumetric} kg, chargeable ${e.chargeableKg} kg` : ''}${h.cargo === 'LCL' ? `, W/M ${e.wm}` : ''}${e.teu ? `, ${e.teu} TEU` : ''}.${h.dg ? ` DG UN${h.dg.un} ${h.dg.psn}, class 3, flash ${h.dg.flash} °C.` : ''}${h.reefer ? ` Reefer set ${h.reefer.temp} °C.` : ''}${h.oog ? ` OOG over height ${h.oog.oh} cm, over width ${h.oog.ow} cm.` : ''}`);
      parts.push(`${pre}Revenue: ${(h.rev || []).map((c) => `${c[0]} ${c[1]} x ${c[2]} ${c[3]} (VAT ${c[5] === 'S' ? '5%' : '0%'})`).join('; ')}.`);
      if ((h.cost || []).length) parts.push(`${pre}Cost: ${h.cost.map((c) => `${c[0]} ${c[1]} x ${c[2]} ${c[3]} from ${PARTY[c[6]]}`).join('; ')}.`);
    }
    if (v.master && v.master.cost) parts.push(`Master cost: ${v.master.cost.map((c) => `${c[0]} ${c[1]} x ${c[2]} ${c[3]} from ${PARTY[c[6]]}`).join('; ')}.`);
  }
  return parts;
}
function writeReport() {
  const all = RESULTS.scenarios;
  const used = new Map();
  for (const s of [RESULTS.setup, ...all]) for (const c of s.checks.filter((x) => !x.pass)) { if (!used.has(c.defect)) used.set(c.defect, new Set()); used.get(c.defect).add(s.no === undefined ? 'Setup' : s.no); }
  const keys = [...used.keys()].sort((a, b) => SEV.indexOf((DEF[a] || DEF.UNSPEC)[0]) - SEV.indexOf((DEF[b] || DEF.UNSPEC)[0]) || used.get(b).size - used.get(a).size);
  const ID = new Map(keys.map((k, i) => [k, `QA-${String(i + 1).padStart(2, '0')}`]));
  const L = [];
  const total = all.reduce((s, x) => s + x.checks.length, 0);
  const passed = all.reduce((s, x) => s + x.checks.filter((c) => c.pass).length, 0);
  L.push('# CargoFlo clone – freight forwarding QA report', '');
  L.push(`Run ${RESULTS.ranAt} on the CargoFlo Event Logistics clone (CargoFlo › Event Logistics ERP), working company ${RESULTS.company}.`, '');
  L.push('**Method.** Each scenario is entered as an operator would, through the same server calls the screens make (`scripts/qa-dpw-scenarios.js`). Scenarios 1, 4 and 15 were also driven on screen (see "On-screen walkthrough"). Where a button is missing, the operator workaround is used so the rest of the lifecycle is still tested, and the gap is logged.', '');
  L.push(`**Test data.** Every record name starts with \`E2E-QA-\` and is kept. VAT rule used: international transport and directly linked services are zero-rated (VAT 0%); domestic transport, customs clearance and local services are standard-rated (VAT 5%). Rates: ${RESULTS.rates}.`, '');
  L.push(`**Result.** ${all.length} scenarios, ${passed}/${total} checks passed: ${['PASS', 'PARTIAL', 'FAIL'].map((st) => `${all.filter((s) => statusOf(s) === st).length} ${st}`).join(', ')}. ${keys.length} distinct defects.`, '');
  L.push('## Summary', '', '| # | Scenario | Status | Checks passed | Defects |', '|---|---|---|---|---|');
  for (const s of all) L.push(`| ${s.no} | ${esc(s.name)} | **${statusOf(s)}** | ${s.checks.filter((c) => c.pass).length}/${s.checks.length} | ${[...new Set(s.checks.filter((c) => !c.pass).map((c) => ID.get(c.defect)))].join(', ') || '—'} |`);
  L.push('', '## Top issues to fix first', '');
  for (const k of keys.filter((x) => ['Critical', 'High'].includes((DEF[x] || DEF.UNSPEC)[0]))) {
    const [sev, screen, title, repro] = DEF[k] || DEF.UNSPEC;
    L.push(`- **${ID.get(k)} (${sev}) ${title}** — ${screen}. Scenarios: ${[...used.get(k)].join(', ')}. Reproduce: ${repro}`);
  }
  L.push('', '## All defects', '', '| ID | Severity | Screen | Defect | Scenarios | Steps to reproduce |', '|---|---|---|---|---|---|');
  for (const k of keys) { const [sev, screen, title, repro] = DEF[k] || DEF.UNSPEC; L.push(`| ${ID.get(k)} | ${sev} | ${esc(screen)} | ${esc(title)} | ${[...used.get(k)].join(', ')} | ${esc(repro)} |`); }
  L.push('', '## Missing features', '');
  for (const f of RESULTS.missing) L.push(`- ${f}`);
  const ui = path.join(OUT, 'dpw-qa-ui.md');
  if (fs.existsSync(ui)) L.push('', fs.readFileSync(ui, 'utf8').trim());
  L.push('', '## Setup', '', ...RESULTS.setup.steps.map((s) => `- ${s}`), '');
  if (RESULTS.setup.checks.length) { L.push('| Check | Expected | Actual | Result |', '|---|---|---|---|'); for (const c of RESULTS.setup.checks) L.push(`| ${esc(c.label)} | ${esc(c.expected)} | ${esc(c.actual)} | ${c.pass ? 'PASS' : `FAIL ${ID.get(c.defect)}`} |`); }
  L.push('', '## Scenario details');
  for (const s of all) {
    L.push('', `### ${s.no}. ${s.name} — ${statusOf(s)}`, '', '**Test data**', '', ...s.data.map((x) => `- ${x}`), '', '**Steps performed**', '', ...s.steps.map((x, i) => `${i + 1}. ${x}`), '', '**Expected vs actual**', '');
    L.push('| Area | Check | Expected | Actual | Result |', '|---|---|---|---|---|');
    for (const c of s.checks) L.push(`| ${c.area} | ${esc(c.label)} | ${esc(c.expected)} | ${esc(c.actual).slice(0, 400)} | ${c.pass ? 'PASS' : `FAIL ${ID.get(c.defect)}`} |`);
    const ds = [...new Set(s.checks.filter((c) => !c.pass).map((c) => c.defect))];
    L.push('', `**Defects:** ${ds.length ? ds.map((k) => `${ID.get(k)} (${(DEF[k] || DEF.UNSPEC)[0]}) ${(DEF[k] || DEF.UNSPEC)[2]}`).join('; ') : 'none'}`);
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'dpw-qa-report.md'), `${L.join('\n')}\n`);
  fs.writeFileSync(path.join(OUT, 'dpw-qa-results.json'), JSON.stringify({ ...RESULTS, defects: Object.fromEntries(keys.map((k) => [ID.get(k), { key: k, def: DEF[k] || DEF.UNSPEC, scenarios: [...used.get(k)] }])) }, null, 1));
  return { total, passed, defects: keys.length, statuses: all.map((s) => `${s.no}:${statusOf(s)}`).join(' ') };
}

RESULTS.missing = [
  'Carrier data from CargoesFlow (CargoFlo\'s tracking platform): Submit / Sync to CargoesFlow need CargoFlo\'s CargoesFlow API access and credentials, which this server does not have. They say so when clicked. Fetch Milestones builds the milestones from the job\'s route legs (and master to houses), and Track opens the job\'s CargoesFlow link when one is set.',
  'Sending e-mail (documents, Opportunity Detail Report) needs the SMTP settings (SMTP_HOST / SMTP_USER / SMTP_PASS); until they are set those buttons say so.',
  'E-mail (onboarding forms, vendor bill links, pro forma invoices, job cost sheets) needs a working Outgoing Mail Server record or SMTP settings; without one the buttons say so. Import Schedules reads a spreadsheet: the INTTRA schedule feed needs an INTTRA account.',
  'Print layouts render with the Stimulsoft engine in trial mode (watermark) until a Stimulsoft license key (STIMULSOFT_LICENSE_KEY) is set.',
  'Not on the instance either, so not cloned: warehousing operations and fleet management (only the Warehouse/Depot and truck masters exist there), EDI e-invoicing, online card payments, Azure Key Vault, incoming mail fetching.',
  'Buttons the instance itself hides (invisible): Rate Request, Send for Pricing Approval, Rate Request Summary, Generate ReExport Shipment.',
  'Python "Auto Action Code" on ETL templates runs on the instance\'s server; the clone imports the data without it.',
];

(async () => {
  RESULTS.ranAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
  await phase('Setup', setup);
  RESULTS.company = `${CID}`;
  RESULTS.rates = `1 AED = ${r3(memo.get('convAED') || 0)} USD, 1 EUR = ${r3(memo.get('convEUR') || 0)} USD (company ${CID} rates)`;
  for (const sc of SCENARIOS) {
    if (ONLY && !ONLY.includes(sc.no)) continue;
    cur = { no: sc.no, name: sc.name, data: describe(sc), steps: [], checks: [] };
    RESULTS.scenarios.push(cur);
    const t0 = Date.now();
    if (sc.custom) await phase('Validations', validations);
    else for (const v of sc.variants || [sc]) await lifecycle(sc.variants ? { ...sc, ...v, variants: undefined, extra: sc.extra } : sc);
    console.log(`${sc.no}. ${sc.name}: ${statusOf(cur)} ${cur.checks.filter((c) => c.pass).length}/${cur.checks.length} (${Math.round((Date.now() - t0) / 1000)}s)`);
    for (const c of cur.checks.filter((x) => !x.pass)) console.log(`   FAIL [${c.defect}] ${c.label}: ${c.actual.slice(0, 140)}`);
  }
  const s = writeReport();
  console.log(`\n${s.passed}/${s.total} checks passed, ${s.defects} defects. ${s.statuses}`);
  try { await require('../src/config/database').sequelize.close(); } catch (e) { /* closed */ }
  process.exit(0);
})().catch((e) => { console.error('SCRIPT ERROR', e.stack || e.message); process.exit(1); });
