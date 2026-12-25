// Event logistics functions added after the feature comparison of 2026-12:
// onboarding form and vendor bill upload (public token pages), profitability
// and job cost sheets, supplementary quotes, bulk update, BL upload, schedule
// import, e-mail templates and servers, bank account setup, support tickets.
const crypto = require('crypto');
const { Op } = require('sequelize');
const R = require('./registry');
const { button, hook, BUTTONS } = require('./methods');
const { registerCompute } = require('./orm');
const mailer = require('./mailer');
const {
  row, rows, act, sameFields, download, err, HM, MM, QM, QL,
} = require('./dpw-ops');

const M = (m) => R.MODELS[m];
const F = (m) => R.fieldsOf(m) || {};
const orm = () => require('./orm');
const n = (v) => Number(v) || 0;
const r2 = (x) => Math.round(n(x) * 100) / 100;
const S = (v) => { const x = Array.isArray(v) ? v[0] : v; return x === null || x === undefined || x === false || x === '' ? null : String(x); };
const list = (v) => (Array.isArray(v) ? v : (typeof v === 'string' && v ? JSON.parse(v) : []));
const notify = (message) => ({ type: 'cf.notify', message });
const ask = (title, method, input) => ({ type: 'cf.input', title, method, input });
const only = (m, vals) => Object.fromEntries(Object.entries(vals).filter(([k, v]) => F(m)[k] && v !== undefined));
const nameOf = async (m, id) => { if (!S(id)) return ''; const [x] = await orm().nameGet(m, [/^\d+$/.test(S(id)) ? Number(S(id)) : S(id)]); return x ? x[1] : ''; };
const partnerOf = async (id) => (S(id) ? (await require('./partner').read([S(id)]))[0] : null);
const log = async (m, id, body, ctx = {}) => require('./chatter').post(m, [Number(id)], { body }, ctx);
const token = () => crypto.randomBytes(24).toString('hex');
const site = () => String(process.env.CLIENT_URL || 'http://localhost:3000').split(',')[0].trim().replace(/\/+$/, '');
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const sheet = (filename, aoa) => {
  const XLSX = require('xlsx');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Sheet1');
  return download(filename, XLSX_MIME, XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }));
};
const readSheet = (b64) => {
  const XLSX = require('xlsx');
  let wb;
  try { wb = XLSX.read(Buffer.from(String(b64 || '').replace(/^data:[^,]*,/, ''), 'base64'), { type: 'buffer', cellDates: true }); } catch (e) { throw err(422, 'This file is not a readable spreadsheet.'); }
  const ws = wb.Sheets[wb.SheetNames[0]];
  const out = ws ? XLSX.utils.sheet_to_json(ws, { defval: '', raw: true }) : [];
  if (!out.length) throw err(422, 'The spreadsheet has no rows under its header line.');
  if (out.length > 2000) throw err(422, 'Import at most 2000 rows at a time.');
  return out;
};
const pad = (x) => String(x).padStart(2, '0');
/** A cell as "YYYY-MM-DD HH:MM:SS"; null when empty. */
const cellTime = (v, where) => {
  if (v === '' || v === null || v === undefined) return null;
  if (v instanceof Date) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())} ${pad(v.getHours())}:${pad(v.getMinutes())}:00`;
  const m = String(v).trim().match(/^(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d):(\d\d))?/);
  if (!m || Number.isNaN(Date.parse(`${m[1]}-${m[2]}-${m[3]}`))) throw err(422, `${where}: "${v}" is not a date (use YYYY-MM-DD or YYYY-MM-DD HH:MM).`);
  return `${m[1]}-${m[2]}-${m[3]} ${m[4] || '00'}:${m[5] || '00'}:00`;
};

// ── E-mail templates and servers ─────────────────────────────────────────────
const MT = 'mail.template';
const TEMPLATES = {
  onboarding: { model: 'res.partner', name: 'Onboarding Form: Send by e-mail', subject: '{{company}} - Onboarding form', body_html: '<p>Dear {{name}},</p><p>Please complete your onboarding form:</p><p><a href="{{url}}">{{url}}</a></p><p>Regards,<br/>{{company}}</p>' },
  vendor_bill: { model: 'vendor.invoice.request', name: 'Vendor Bill Request: Send by e-mail', subject: '{{company}} - Please submit your invoice for {{reference}}', body_html: '<p>Dear {{name}},</p><p>Please submit your invoice for shipment {{reference}}:</p><p><a href="{{url}}">{{url}}</a></p><p>Regards,<br/>{{company}}</p>' },
  proforma: { model: 'pro.forma.invoice', name: 'Pro Forma Invoice: Send by e-mail', subject: '{{company}} - Pro forma invoice {{reference}}', body_html: '<p>Dear {{name}},</p><p>Please find attached pro forma invoice {{reference}} of {{amount}}.</p><p>Regards,<br/>{{company}}</p>' },
  rate_request: { model: 'rate.request', name: 'Rate Request: Send by e-mail', subject: '{{company}} - Rate request {{reference}}', body_html: '<p>Dear {{name}},</p><p>Please send us your rates for {{reference}}:</p><p><a href="{{url}}">{{url}}</a></p><p>Regards,<br/>{{company}}</p>' },
  job_cost: { model: HM, name: 'Job Cost Sheet: Send by e-mail', subject: 'Job Cost Sheet {{reference}}', body_html: '<p>Please find attached the job cost sheet of {{reference}}.</p>' },
};
const html = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fill = (text, vars, safe) => String(text || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (safe ? html(vars[k]) : String(vars[k] ?? '')));
const companyName = async (id) => { const c = await require('./accounting').company(S(id)); return c ? c.name : 'CargoFlo'; };
const sendTemplate = async (key, { to, vars, attachments }) => {
  const t = (await M(MT).findOne({ where: { name: TEMPLATES[key].name }, raw: true })) || TEMPLATES[key];
  const body = fill(t.body_html, vars, true);
  await mailer.send({ to, subject: fill(t.subject, vars).replace(/[\r\n]+/g, ' '), html: body, text: body.replace(/<br\/?>|<\/p>/g, '\n').replace(/<[^>]+>/g, ''), attachments });
};
// The template form's Preview is a window action upstream; here it is a file.
for (const v of Object.values(R.viewsOf(MT) || {})) if (v && v.arch) v.arch = v.arch.replace(/name="106"([^>]*?)type="action"/, 'name="cf_preview"$1type="object"');
const varsOfRecord = async (m, id) => {
  const [r] = await orm().read(m, [/^\d+$/.test(String(id)) ? Number(id) : id]);
  if (!r) throw err(404, 'Record not found');
  const partner = await partnerOf(r.partner_id || r.client_id || r.agent_id || (m === 'res.partner' ? r.id : null));
  const vars = {};
  for (const [k, v] of Object.entries(r)) vars[k] = Array.isArray(v) ? (typeof v[1] === 'string' ? v[1] : '') : (v === false ? '' : v);
  return { vars: { ...vars, name: (partner && partner.name) || vars.name || '', reference: vars.booking_nomination_no || vars.display_name || vars.name || '', company: await companyName(r.company_id) }, email: partner && partner.email };
};
button(MT, 'cf_preview', async (ids) => {
  const t = await row(MT, ids[0]);
  if (!t) throw err(404, 'Template not found');
  let vars = {};
  if (t.model && R.isOwn(t.model)) { const last = await M(t.model).findOne({ attributes: ['id'], order: [['id', 'DESC']], raw: true }); if (last) vars = (await varsOfRecord(t.model, last.id)).vars; }
  return download('template-preview.html', 'text/html', Buffer.from(`<!doctype html><meta charset="utf-8"><title>${html(fill(t.subject, vars))}</title><h3>${html(fill(t.subject, vars))}</h3>${fill(t.body_html, vars, true)}`, 'utf8').toString('base64'));
});
// "Context Action": the template shows in the Action menu of its documents.
button(MT, 'create_action', async (ids) => { await M(MT).update({ ref_ir_act_window: String(ids[0]) }, { where: { id: ids[0] } }); return notify('The template now shows in the Action menu of its documents.'); });
button(MT, 'unlink_action', async (ids) => { await M(MT).update({ ref_ir_act_window: null }, { where: { id: ids[0] } }); return true; });
/** Action-menu entries of a model that come from its e-mail templates. */
const templateBindings = async (m) => (await M(MT).findAll({ where: { model: m, ref_ir_act_window: { [Op.ne]: null } }, raw: true })).map((t) => ({ name: `Send Mail (${t.name})`, method: 'cf_mail_template', context: { template_id: t.id } }));
const sendFromTemplate = (m) => async (ids, kw, ctx) => {
  const t = await row(MT, (ctx || {}).template_id);
  if (!t || t.model !== m) throw err(422, 'Choose the e-mail template from the Action menu.');
  if (kw.value === undefined) { const { email } = await varsOfRecord(m, ids[0]); return ask(t.name, 'cf_mail_template', { kind: 'text', label: 'Send to (e-mail addresses, comma separated)', value: email || '' }); }
  const to = mailer.addresses(kw.value);
  for (const id of ids) {
    const { vars } = await varsOfRecord(m, id);
    const body = fill(t.body_html, vars, true);
    await mailer.send({ to: to.join(','), subject: fill(t.subject, vars).replace(/[\r\n]+/g, ' '), html: body });
  }
  return notify(`Sent to ${to.join(', ')}.`);
};
for (const m of [...R.OWN.filter((x) => (R.viewsOf(x) || {}).form), 'res.partner']) button(m, 'cf_mail_template', sendFromTemplate(m));

const modelOfRef = async (id) => { const r = S(id) ? await R.OgRef.findOne({ where: { model: 'ir.model', ref_id: S(id) }, raw: true }) : null; return r ? ((typeof r.data === 'string' ? JSON.parse(r.data) : r.data) || {}).model : null; };
const guardVals = async (m, vals) => {
  if (m === mailer.MS && 'smtp_pass' in vals) {
    if (vals.smtp_pass === mailer.MASK) delete vals.smtp_pass;
    else if (vals.smtp_pass) vals.smtp_pass = `enc:${mailer.encrypt(vals.smtp_pass)}`;
  }
  if (m === MT && vals.model_id) vals.model = await modelOfRef(vals.model_id);
  return vals;
};
hook('beforeCreate', async (m, vals, ctx = {}) => {
  if (m === mailer.MS) { if (vals.active === undefined) vals.active = true; if (!vals.smtp_port) vals.smtp_port = 25; if (!vals.smtp_encryption) vals.smtp_encryption = 'none'; if (!vals.sequence) vals.sequence = 10; }
  if (m === 'vendor.invoice.request' && !vals.access_token) vals.access_token = token();
  if (m === 'support.ticket') { vals.state = 'new'; vals.user_id = ctx.uid || null; if (!vals.priority) vals.priority = '1'; }
  return guardVals(m, vals);
});
hook('beforeWrite', async (m, ids, vals) => guardVals(m, vals));
hook('afterWrite', async (m, ids) => {
  if (m !== mailer.MS) return;
  for (const s of await M(m).findAll({ where: { id: { [Op.in]: ids } }, raw: true })) {
    if (s.smtp_pass === mailer.MASK) continue;
    await mailer.saveSecret(s.id, s.smtp_pass ? s.smtp_pass.replace(/^enc:/, '') : null);
    if (s.smtp_pass) await M(m).update({ smtp_pass: mailer.MASK }, { where: { id: s.id } });
  }
});
hook('beforeUnlink', async (m, ids) => { if (m === mailer.MS) for (const id of ids) await mailer.saveSecret(id, null); });
hook('defaults', async (m, ctx = {}) => {
  if (m === mailer.MS) return { active: true, smtp_port: 587, smtp_encryption: 'starttls', sequence: 10 };
  if (m === 'support.ticket') return { state: 'new', priority: '1', ...(ctx.uid ? { user_id: ctx.uid } : {}) };
  return {};
});
button(mailer.MS, 'test_smtp_connection', async (ids) => {
  const s = await row(mailer.MS, ids[0]);
  if (!s) throw err(404, 'Mail server not found');
  try { await (await mailer.transportOf(s)).verify(); } catch (e) { throw err(422, `Connection Test Failed! ${e.message}`); }
  return notify('Connection Test Succeeded! Everything seems properly set up!');
});

// ── Onboarding: send the form, receive it, review it ─────────────────────────
const PO = 'partner.onboarding';
const LINK_DAYS = 30;
const onboardingUrl = (r) => `${site()}/onboarding/${r.access_token}`;
const received = (r) => !!r.on_customer_signature_date;
for (const k of ['access_url']) registerCompute(PO, k, (r) => (r.access_token ? onboardingUrl(r) : false));
const latestOnboarding = async (pid) => M(PO).findOne({ where: { partner_id: String(pid) }, order: [['id', 'DESC']], raw: true });
/** partner id -> { state, count } for the contact form's status bar. */
const onboardingOf = async (ids) => {
  const out = new Map();
  for (const r of await M(PO).findAll({ where: { partner_id: { [Op.in]: ids.map(String) } }, order: [['id', 'ASC']], raw: true })) out.set(String(r.partner_id), { state: received(r) ? 'received' : 'sent', date: String(received(r) ? r.on_customer_signature_date : (r.date || '')).slice(0, 10), count: ((out.get(String(r.partner_id)) || {}).count || 0) + 1 });
  return out;
};
button('res.partner', 'action_send_customer_onboard_form', async (ids, kw, ctx = {}) => {
  if (!ids.length) throw err(422, 'Select the contacts to onboard.');
  const co = await require('./accounting').company();
  const withMail = await mailer.ready();
  const mailed = []; const links = [];
  let last = null;
  for (const id of ids) {
    const p = await partnerOf(id);
    if (!p) throw err(404, 'Contact not found');
    last = await latestOnboarding(p.id);
    if (!last || received(last) || Date.now() - new Date(last.date || last.create_date).getTime() > LINK_DAYS * 864e5) {
      const nid = await orm().create(PO, only(PO, {
        name: p.name, partner_id: p.id, date: orm().today(), access_token: token(),
        on_customer_company_name: p.name, on_customer_contact_name: p.contact_person || undefined, on_customer_email: p.email || undefined, on_customer_phone: p.phone || undefined, on_trn_no: p.vat || undefined,
        on_customer_address: [p.street, p.street2, p.city, p.zip].filter(Boolean).join(', ') || undefined,
        on_company_name: co && co.name, on_company_email: (co && co.email) || undefined, on_company_phone: (co && co.phone) || undefined,
      }), ctx);
      last = await row(PO, nid);
    }
    if (withMail && p.email) { await sendTemplate('onboarding', { to: p.email, vars: { name: p.contact_person || p.name, company: co ? co.name : 'CargoFlo', url: onboardingUrl(last) } }); mailed.push(p.email); } else links.push(p.name);
  }
  if (ids.length > 1) return notify(`${mailed.length} form(s) e-mailed.${links.length ? ` Not e-mailed (no address, or e-mail is not set up): ${links.join(', ')} - open the contact to copy its link.` : ''}`);
  return mailed.length ? notify(`Onboarding form sent to ${mailed[0]}.`) : act(PO, last.id, { name: 'Onboarding Form (copy the link: it was not e-mailed)' });
});
button('res.partner', 'action_view_onboarding_portal', async (ids) => {
  const r = await latestOnboarding(ids[0]);
  if (!r) throw err(422, 'No onboarding form was sent to this contact yet.');
  return act(PO, r.id, { name: 'Onboarding Form' });
});
// The reviewed form's details, onto the contact.
if (R.viewsOf(PO).form && !/cf_apply/.test(R.viewsOf(PO).form.arch)) R.viewsOf(PO).form.arch = R.viewsOf(PO).form.arch.replace('<sheet', '<header><button string="Update Contact From Form" name="cf_apply_to_contact" type="object" class="btn-primary" confirm="Copy the received details onto the contact?" modifiers="{&quot;invisible&quot;: [[&quot;on_accept_terms&quot;, &quot;!=&quot;, true]]}"/></header><sheet');
button(PO, 'cf_apply_to_contact', async (ids, kw, ctx) => {
  const r = await row(PO, ids[0]);
  if (!r || !received(r)) throw err(422, 'The form has not been received yet.');
  await require('./partner').write([r.partner_id], Object.fromEntries(Object.entries({ street: r.on_customer_address, email: r.on_customer_email, phone: r.on_customer_phone, vat: r.on_trn_no }).filter(([, v]) => v)));
  const acc = r.on_customer_iban || r.on_customer_account_number;
  if (acc && !(await M('res.partner.bank').count({ where: { partner_id: String(r.partner_id), acc_number: acc } }))) await orm().create('res.partner.bank', only('res.partner.bank', { acc_number: acc, acc_holder_name: r.on_customer_company_name, partner_id: r.partner_id, active: true }), ctx);
  return notify('The contact is updated.');
});

// ── Vendor bill request: upload page, checks, approval ───────────────────────
const VR = 'vendor.invoice.request';
const VI = 'vendor.invoice';
const VL = 'vendor.invoice.line';
const CC = 'house.shipment.charge.cost';
const vendorUrl = async (r) => {
  let t = r.access_token;
  if (!t) { t = token(); await M(VR).update({ access_token: t }, { where: { id: r.id } }); }
  return `${site()}/vendor/bill/${t}`;
};
const lastBill = (id) => M(VI).findOne({ where: { request_id: String(id) }, order: [['id', 'DESC']], raw: true });
const billLines = async (id) => { const b = await lastBill(id); return b ? rows(VL, { invoice_id: String(b.id) }) : []; };
const quotedOf = async (l) => { const c = await row(CC, l.charge_id); return c ? { total: r2(n(c.quantity) * n(c.amount_rate)), rate: n(c.amount_rate), quantity: n(c.quantity) } : null; };
const issueOf = async (l) => {
  const q = await quotedOf(l);
  if (!q) return 'Not on the request';
  return Math.abs(q.total - n(l.total)) > 0.01 ? `Requested ${q.total.toFixed(2)}, billed ${n(l.total).toFixed(2)}` : '';
};
registerCompute(VR, 'url', vendorUrl);
registerCompute(VR, 'review_line_ids', async (r) => (await billLines(r.id)).map((l) => l.id));
registerCompute(VR, 'rate_total', async (r) => r2((await billLines(r.id)).reduce((s, l) => s + n(l.total), 0)));
registerCompute(VR, 'approval_alerts', async (r) => { const out = []; for (const l of await billLines(r.id)) { const i = await issueOf(l); if (i) out.push(`${l.description || 'Line'}: ${i}`); } return out.join('\n') || false; });
const duplicateBill = async (r) => { const b = await lastBill(r.id); return b && b.bill_number ? M('account.move').findOne({ where: { move_type: 'in_invoice', partner_id: String(r.agent_id), ref: b.bill_number, state: { [Op.ne]: 'cancel' } }, raw: true }) : null; };
registerCompute(VR, 'approval_errors', async (r) => { const d = r.status === 'approval_pending' ? await duplicateBill(r) : null; return d ? `Bill number already entered for this vendor: ${d.name && d.name !== '/' ? d.name : `draft bill ${d.id}`}` : false; });
registerCompute(VR, 'can_approve', async (r) => r.status === 'approval_pending' && !(await duplicateBill(r)));
registerCompute(VR, 'bill_count', (r) => list(r.bill_ids).length);
registerCompute(VI, 'total', async (r) => r2((await rows(VL, { invoice_id: String(r.id) })).reduce((s, l) => s + n(l.total) + n(l.tax_amount), 0)));
registerCompute(VL, 'quoted_total', async (l) => ((await quotedOf(l)) || {}).total || 0);
registerCompute(VL, 'issue', async (l) => (await issueOf(l)) || false);
registerCompute(VL, 'matched', async (l) => !(await issueOf(l)));
registerCompute(VL, 'match_status', async (l) => ((await issueOf(l)) ? 'not_matched' : 'matched'));

const VF = (R.viewsOf(VR) || {}).form;
if (VF && !/cf_send_link/.test(VF.arch)) VF.arch = VF.arch.replace(/<header>/, '<header><button string="Send Link by Email" name="cf_send_link" type="object" modifiers="{&quot;invisible&quot;: [[&quot;status&quot;, &quot;not in&quot;, [&quot;pending&quot;, &quot;rejected&quot;]]]}"/>');
button(VR, 'cf_send_link', async (ids, kw, ctx) => {
  const r = await row(VR, ids[0]);
  if (!r) throw err(404, 'Request not found');
  if (kw.value === undefined) return ask('Send the upload link to the vendor', 'cf_send_link', { kind: 'text', label: 'Send to (e-mail addresses, comma separated)', value: r.email || '' });
  const to = mailer.addresses(kw.value);
  await sendTemplate('vendor_bill', { to: to.join(','), vars: { name: await nameOf('res.partner', r.agent_id), company: await companyName(r.company_id), reference: await nameOf(HM, r.house_shipment_id), url: await vendorUrl(r) } });
  await log(VR, r.id, `Upload link sent to ${to.join(', ')}`, ctx);
  return notify(`Sent to ${to.join(', ')}.`);
});
// Approve: the submitted bill becomes a draft vendor bill (posted at once when
// the company does not require vendor bill approval), linked to the charges.
button(VR, 'action_approve', async (ids, kw, ctx = {}) => {
  const acc = require('./accounting');
  const made = [];
  for (const id of ids) {
    const r = await row(VR, id);
    if (!r || r.status !== 'approval_pending') throw err(422, 'Only a request the vendor has submitted can be approved.');
    const dup = await duplicateBill(r);
    if (dup) throw err(422, 'This bill number is already entered for this vendor.');
    const bill = await lastBill(id);
    const lines = bill ? await rows(VL, { invoice_id: String(bill.id) }) : [];
    if (!lines.length) throw err(422, 'The vendor has not submitted any bill lines.');
    const groups = new Map();
    const chargeIds = [];
    for (const l of lines) {
      const c = await row(CC, l.charge_id);
      if (c && c.status === 'fully_billed') throw err(422, `Already billed: ${c.charge_description || c.id}`);
      const base = c ? acc.chargeLine(CC, c) : { house_shipment_id: r.house_shipment_id };
      if (c) chargeIds.push(c.id);
      const cur = S(l.currency_id) || S(r.currency_id);
      groups.set(cur, [...(groups.get(cur) || []), [0, 0, { ...base, name: l.description || base.name || 'Charge', quantity: n(l.quantity) || 1, price_unit: n(l.rate) }]]);
    }
    const bills = [];
    for (const [cur, invoice_line_ids] of groups) bills.push(await orm().create('account.move', { move_type: 'in_invoice', partner_id: r.agent_id, currency_id: cur, company_id: r.company_id, ref: bill.bill_number, invoice_date: bill.bill_date || orm().today(), invoice_line_ids }, { ...ctx, default_move_type: 'in_invoice' }));
    if (chargeIds.length) await acc.refreshCharges(CC, chargeIds);
    const co = await row('res.company', r.company_id);
    if (co && co.vendor_bill_approval_not_required) await acc.post(bills);
    await orm().write(VR, [id], { status: 'approved', bill_ids: [[6, 0, bills]], reviewed_by: ctx.uid || false, reviewed_on: new Date().toISOString().slice(0, 19).replace('T', ' ') }, ctx);
    await M(VI).update({ status: 'approved' }, { where: { id: bill.id } });
    made.push(...bills);
  }
  return acc.openMoves('Vendor Bills', made, 'in_invoice');
});

// ── Public pages (token links) ───────────────────────────────────────────────
const PUBLIC_FORM = ['on_customer_company_name', 'on_customer_address', 'on_customer_contact_name', 'on_customer_email', 'on_customer_phone', 'on_finance_contact_name', 'on_finance_email', 'on_trn_no', 'on_customer_bank_name', 'on_customer_bank_address', 'on_customer_iban', 'on_customer_swift_code', 'on_customer_account_number', 'on_customer_authorized_signatory', 'on_customer_designation'];
const REQUIRED_FORM = ['on_customer_company_name', 'on_customer_address', 'on_customer_contact_name', 'on_customer_email', 'on_customer_phone', 'on_customer_authorized_signatory'];
const byToken = async (m, t) => {
  if (!/^[a-f0-9]{48}$/.test(String(t || ''))) throw err(404, 'This link is not valid.');
  const r = await M(m).findOne({ where: { access_token: String(t) }, raw: true });
  if (!r) throw err(404, 'This link is not valid.');
  return r;
};
const openForm = async (t) => {
  const r = await byToken(PO, t);
  if (!received(r) && Date.now() - new Date(r.date || r.create_date).getTime() > LINK_DAYS * 864e5) throw err(410, 'This link has expired. Ask for a new onboarding form.');
  return r;
};
// The file's own first bytes decide its type, not the name the sender gives.
const fileOf = (f) => {
  if (!f || !f.content) return null;
  const b = Buffer.from(String(f.content).replace(/^data:[^,]*,/, ''), 'base64');
  if (b.length > 7 * 1024 * 1024) throw err(413, 'The file is larger than 7 MB.');
  const head = b.subarray(0, 4).toString('hex');
  const kind = head === '25504446' ? ['application/pdf', 'pdf'] : head === '89504e47' ? ['image/png', 'png'] : head.startsWith('ffd8ff') ? ['image/jpeg', 'jpg'] : null;
  if (!kind) throw err(422, 'Attach a PDF, PNG or JPEG file.');
  return { mimetype: kind[0], name: `${String(f.name || 'invoice').replace(/\.[^.]*$/, '').replace(/[^\w .-]+/g, '_').slice(0, 100) || 'invoice'}.${kind[1]}`, datas: b.toString('base64'), hash: crypto.createHash('sha256').update(b).digest('hex') };
};
const text = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const publicApi = {
  onboarding: {
    get: async (t) => {
      const r = await openForm(t);
      return { company: r.on_company_name || await companyName(), received: received(r), values: received(r) ? {} : Object.fromEntries(PUBLIC_FORM.map((k) => [k, r[k] || ''])), required: REQUIRED_FORM };
    },
    post: async (t, body) => {
      const r = await openForm(t);
      if (received(r)) throw err(409, 'This form was already submitted.');
      const v = Object.fromEntries(PUBLIC_FORM.map((k) => [k, text((body.values || {})[k])]));
      const missing = REQUIRED_FORM.filter((k) => !v[k]).map((k) => F(PO)[k].string);
      if (missing.length) throw err(422, `Fill in: ${missing.join(', ')}`);
      for (const k of ['on_customer_email', 'on_finance_email']) if (v[k]) mailer.addresses(v[k]);
      if (body.accept !== true) throw err(422, 'Accept the terms to submit the form.');
      const sig = String(body.signature || '').replace(/^data:image\/png;base64,/, '');
      if (!sig || sig.length > 400000 || Buffer.from(sig, 'base64').subarray(0, 4).toString('hex') !== '89504e47') throw err(422, 'Sign the form.');
      // Only the first submission counts, also when two arrive together.
      const [done] = await M(PO).update({ ...v, on_customer_digital_signature: sig, on_accept_terms: true, on_customer_signature_date: orm().today(), on_sign_customer_copmany_name: v.on_customer_company_name }, { where: { id: r.id, on_customer_signature_date: null } });
      if (!done) throw err(409, 'This form was already submitted.');
      return { received: true };
    },
  },
  'vendor-bill': {
    get: async (t) => {
      const r = await byToken(VR, t);
      const lines = [];
      for (const id of list(r.charge_ids)) { const c = await row(CC, id); if (c) lines.push({ charge_id: c.id, description: c.charge_description || await nameOf('product.product', c.product_id), quantity: n(c.quantity) || 1, currency: await nameOf('res.currency', c.amount_currency_id) }); }
      return { company: await companyName(r.company_id), vendor: await nameOf('res.partner', r.agent_id), request: r.name || `#${r.id}`, shipment: await nameOf(HM, r.house_shipment_id), status: r.status, reject_reason: r.status === 'rejected' ? r.reject_reason || '' : '', lines };
    },
    post: async (t, body) => {
      const r = await byToken(VR, t);
      if (!['pending', 'rejected'].includes(r.status)) throw err(409, 'This request was already submitted.');
      const number = text(body.bill_number, 64);
      const date = String(body.bill_date || '');
      if (!number) throw err(422, 'Enter your invoice number.');
      if (!/^\d{4}-\d\d-\d\d$/.test(date) || Number.isNaN(Date.parse(date))) throw err(422, 'Enter your invoice date.');
      const file = fileOf(body.file);
      if (!file) throw err(422, 'Attach your invoice.');
      const allowed = new Set(list(r.charge_ids).map(String));
      const lines = [];
      for (const l of (Array.isArray(body.lines) ? body.lines : []).slice(0, 200)) {
        const q = Number(l.quantity); const rate = Number(l.rate); const tax = Number(l.tax_amount) || 0;
        if (l.rate === '' || l.rate === null || l.rate === undefined) continue;
        if (!(q > 0) || !(rate >= 0) || !(tax >= 0) || q * rate > 1e12) throw err(422, 'Enter a valid quantity, rate and tax on each line.');
        const own = l.charge_id && allowed.has(String(l.charge_id)) ? await row(CC, l.charge_id) : null;
        if (l.charge_id && !own) throw err(422, 'A line does not belong to this request.');
        const description = own ? own.charge_description || await nameOf('product.product', own.product_id) : text(l.description, 200);
        if (!description) throw err(422, 'Describe each additional line.');
        lines.push(only(VL, { source: own ? 'erp' : 'manual', description, charge_id: own ? own.id : false, matched_charge_id: own ? own.id : false, product_id: own ? S(own.product_id) : false, measurement_basis_id: own ? S(own.measurement_basis_id) : false, currency_id: (own && S(own.amount_currency_id)) || S(r.currency_id), quantity: q, rate, total: r2(q * rate), tax_amount: r2(tax) }));
      }
      if (!lines.length) throw err(422, 'Enter the rate of at least one charge.');
      const [mine] = await M(VR).update({ status: 'approval_pending', reject_reason: null }, { where: { id: r.id, status: { [Op.in]: ['pending', 'rejected'] } } });
      if (!mine) throw err(409, 'This request was already submitted.');
      try {
        const chatter = require('./chatter');
        const attachment_id = await chatter.call('ir.attachment', 'create', [{ res_model: VR, res_id: r.id, name: file.name, mimetype: file.mimetype, datas: file.datas }], {}, { userName: 'Vendor' }, async () => true);
        await orm().create(VI, only(VI, { request_id: r.id, agent_id: r.agent_id, company_id: r.company_id, status: 'approval_pending', state: 'submitted', submitted_on: new Date().toISOString().slice(0, 19).replace('T', ' '), bill_number: number, bill_date: date, currency_id: r.currency_id, attachment_id, file_hash: file.hash, tax_total: r2(lines.reduce((s, l) => s + l.tax_amount, 0)), line_ids: lines.map((l) => [0, 0, l]) }), {});
        await log(VR, r.id, `Vendor submitted invoice ${number} (${lines.length} line(s))`, { userName: 'Vendor' });
      } catch (e) { await M(VR).update({ status: r.status, reject_reason: r.reject_reason }, { where: { id: r.id } }); throw e; }
      return { status: 'approval_pending' };
    },
  },
};

// ── Profitability, job cost sheets, pro forma by e-mail ──────────────────────
button(MM, 'action_view_profitability', async (ids) => ({ type: 'cf.report', kind: 'master_profitability', params: { res_id: ids[0] } }));
const costSheet = async (m, id) => require('./docgen').render(m === MM ? 9005 : 9004, id);
button(HM, 'action_send_jobcost_sheet', async (ids) => ask('Send Job Cost Sheet', 'cf_send_jobcost', { kind: 'text', label: `Send ${ids.length > 1 ? `${ids.length} job cost sheets` : 'the job cost sheet'} to (e-mail addresses, comma separated)` }));
button(HM, 'cf_send_jobcost', async (ids, kw, ctx) => {
  const to = mailer.addresses(kw.value);
  const docs = [];
  for (const id of ids) docs.push(await costSheet(HM, id));
  const names = docs.map((d) => d.data.ref).join(', ');
  await sendTemplate('job_cost', { to: to.join(','), vars: { reference: names }, attachments: docs.map((d) => ({ filename: `Job_Cost_Sheet_${d.data.ref.replace(/[^\w.-]+/g, '_')}.pdf`, content: d.pdf })) });
  for (const id of ids) await log(HM, id, `Job cost sheet sent to ${to.join(', ')}`, ctx);
  return notify(`Sent to ${to.join(', ')}.`);
});
const PF = 'pro.forma.invoice';
const markSent = BUTTONS[PF] && BUTTONS[PF].action_send_by_email;
button(PF, 'action_send_by_email', async (ids) => {
  const p = await row(PF, ids[0]);
  if (!p) throw err(404, 'Pro forma invoice not found');
  const c = await partnerOf(p.partner_id);
  return ask('Send Pro Forma Invoice', 'cf_send_proforma', { kind: 'text', label: 'Send to (e-mail addresses, comma separated)', value: (c && c.email) || '' });
});
button(PF, 'cf_send_proforma', async (ids, kw, ctx) => {
  const to = mailer.addresses(kw.value);
  for (const id of ids) {
    const p = await row(PF, id);
    const got = await BUTTONS[PF].preview_pro_forma_invoice([id], {}, ctx);
    await sendTemplate('proforma', { to: to.join(','), vars: { name: await nameOf('res.partner', p.partner_id), company: await companyName(p.company_id), reference: p.name || '', amount: `${await nameOf('res.currency', p.currency_id)} ${n(p.amount_total).toFixed(2)}` }, attachments: [{ filename: got.download.filename, content: Buffer.from(got.download.content, 'base64') }] });
    if (p.state === 'to_approve') await markSent([id], {}, ctx);
    await log(PF, id, `Pro forma invoice sent to ${to.join(', ')}`, ctx).catch(() => {});
  }
  return notify(`Sent to ${to.join(', ')}.`);
});

// ── Quotes: supplementary quote, previous quote, direct shipments ────────────
button(QM, 'action_create_supplementary_quote', async (ids, kw, ctx) => {
  if (ids.length !== 1) throw err(422, 'Select one quote.');
  const q = await row(QM, ids[0]);
  if (!q) throw err(404, 'Quote not found');
  if (q.is_supplementary) throw err(422, 'This quote is already a supplementary quote: create it from the main quote.');
  if (['draft', 'cancel', 'reject', 'expire'].includes(q.state)) throw err(422, 'A supplementary quote needs a main quote that is under way (not draft, cancelled, rejected or expired).');
  const no = Math.max(n(q.supplementary_last_no), await M(QM).count({ where: { original_quote_id: String(q.id) } })) + 1;
  const vals = { ...sameFields(QM, QM, q), state: 'draft', name: `${q.name}-S${no}`, date: orm().today(), is_supplementary: true, original_quote_id: q.id, cancelled_quote_id: false, supplementary_last_no: 0 };
  delete vals.quote_expiry_date;
  // Cargo and routing come along; the extra charges are entered fresh.
  for (const [f, def] of Object.entries(F(QM))) {
    if (def.type !== 'one2many' || !['shipment.quote.cargo.lines', 'shipment.quote.container.lines', 'freight.quote.route'].includes(def.relation) || !def.relation_field || !R.isOwn(def.relation)) continue;
    vals[f] = (await rows(def.relation, { [def.relation_field]: String(q.id) })).map((x) => { const v = sameFields(def.relation, def.relation, x); delete v[def.relation_field]; return [0, 0, v]; });
  }
  const id = await orm().create(QM, only(QM, vals), ctx);
  await M(QM).update({ supplementary_last_no: no }, { where: { id: q.id } });
  return act(QM, id, { name: 'Supplementary Quote' });
});
button(QM, 'action_open_parent_shipment_quote', async (ids) => {
  const q = await row(QM, ids[0]);
  if (!q || !S(q.cancelled_quote_id)) throw err(422, 'This quote does not replace an earlier quote.');
  return act(QM, Number(q.cancelled_quote_id), { name: 'Previous Quote' });
});

// ── House shipments: MBL number, duplicate, print, BL upload, bulk update ────
button(HM, 'cf_sync_mbl', async (ids, kw, ctx) => {
  const hs = await rows(HM, { id: { [Op.in]: ids } });
  const todo = hs.filter((h) => h.etl_carrier_reference_number);
  for (const h of todo) await orm().write(HM, [h.id], { carrier_booking_reference_number: h.etl_carrier_reference_number }, ctx);
  return notify(`MBL number set on ${todo.length} shipment(s)${hs.length > todo.length ? `; ${hs.length - todo.length} have no imported carrier reference and were left as they are` : ''}.`);
});
button(HM, 'action_open_duplicate_bulk_shipment_wizard', async () => ask('Duplicate Shipment', 'cf_duplicate_shipments', { kind: 'text', label: 'Copies of each selected shipment (1 to 20)', value: '1' }));
button(HM, 'cf_duplicate_shipments', async (ids, kw, ctx) => {
  const times = Number(kw.value);
  if (!Number.isInteger(times) || times < 1 || times > 20) throw err(422, 'Enter a number from 1 to 20.');
  const made = [];
  for (const id of ids) for (let i = 0; i < times; i += 1) made.push(await orm().copy(HM, id, {}, ctx));
  return { type: 'ir.actions.act_window', name: 'Duplicated Shipments', res_model: HM, views: [[false, 'list'], [false, 'form']], domain: [['id', 'in', made]] };
});
button(HM, 'action_house_report_multi_download', async (ids) => {
  if (ids.length > 25) throw err(422, 'Print at most 25 shipments at a time.');
  const print = require('./print');
  const files = [];
  for (const id of ids) {
    const h = await row(HM, id);
    const code = String(((await row('transport.mode', h.transport_mode_id)) || {}).code || '').toUpperCase();
    const want = code === 'AIR' ? /^HAWB/i : /^Bill Of Lading/i;
    const t = print.templatesFor(HM).find((x) => want.test(x.name));
    if (!t) throw err(422, 'No bill of lading layout is loaded.');
    const { name, pdf } = await print.renderPdf(t.id, id, {});
    files.push({ filename: `${`${h.hbl_number || h.booking_nomination_no || h.name || id} ${name}`.replace(/[^\w.-]+/g, '_').slice(0, 120)}.pdf`, mime: 'application/pdf', content: Buffer.from(pdf).toString('base64'), encoding: 'base64' });
  }
  return { type: 'cf.downloads', files };
});
for (const m of [CC, 'house.shipment.charge.revenue', 'service.job.charge.cost', 'service.job.charge.revenue', 'master.shipment.charge.cost', 'master.shipment.charge.revenue']) {
  if (R.isOwn(m)) button(m, 'cf_duplicate', async (ids, kw, ctx) => { for (const id of ids) await orm().copy(m, id, {}, ctx); return notify(`${ids.length} charge(s) duplicated.`); });
}

// Take back master charges that were passed on to the houses.
for (const [side, method] of [['revenue', 'action_unadjust_revenue_charges'], ['cost', 'action_unadjust_cost_charges']]) {
  const mm = `master.shipment.charge.${side}`; const hm = `house.shipment.charge.${side}`; const link = `master_shipment_${side}_charge_id`;
  if (R.isOwn(mm) && F(hm)[link]) {
    button(mm, method, async (ids, kw, ctx) => {
      const kids = await rows(hm, { [link]: { [Op.in]: ids.map(String) } });
      if (!kids.length) throw err(422, 'These charges are not adjusted to the house shipments.');
      if (kids.some((k) => k.status && k.status !== 'no')) throw err(422, 'Some of the house charges are already invoiced or billed: cancel those documents first.');
      await orm().unlink(hm, kids.map((k) => k.id), ctx);
      await M(mm).update({ status: 'no' }, { where: { id: { [Op.in]: ids }, status: 'adjusted' } });
      return notify(`${kids.length} house charge(s) removed.`);
    });
  }
}

const BU = 'house.bl.upload';
button(HM, 'cf_bl_upload', async (ids) => ({ type: 'ir.actions.act_window', name: 'BL Upload', res_model: BU, target: 'new', views: [[false, 'form']], context: ids.length === 1 ? { default_shipment_id: ids[0] } : {} }));
button(BU, 'action_upload_bl', async (ids, kw, ctx) => {
  const w = await row(BU, ids[0]);
  const file = fileOf({ name: w.bl_file_name || `BL ${w.hbl_number || ''}`, content: w.bl_file });
  if (!file) throw err(422, 'Choose the bill of lading file.');
  const number = text(w.hbl_number, 64);
  let h = S(w.shipment_id) ? await row(HM, w.shipment_id) : null;
  if (!h && !number) throw err(422, 'Enter the BL number, or choose the house shipment.');
  if (!h) {
    const same = await rows(HM, { hbl_number: number });
    if (same.length > 1) throw err(422, `${same.length} shipments have BL number ${number}: choose the house shipment.`);
    [h] = same;
  }
  let created = false;
  if (!h) {
    const need = { client_id: 'Customer', transport_mode_id: 'Transport Mode', shipment_type_id: 'Shipment Type', cargo_type_id: 'Cargo Type' };
    const missing = Object.entries(need).filter(([k]) => !S(w[k])).map(([, l]) => l);
    if (missing.length) throw err(422, `No shipment has BL number ${number}. To create one, choose: ${missing.join(', ')}.`);
    const id = await orm().create(HM, only(HM, { ...await orm().defaultGet(HM, null, ctx), client_id: S(w.client_id), transport_mode_id: Number(w.transport_mode_id), shipment_type_id: Number(w.shipment_type_id), cargo_type_id: Number(w.cargo_type_id), hbl_number: number, shipment_date: orm().today() }), ctx);
    h = await row(HM, id); created = true;
  } else if (number && !h.hbl_number) await orm().write(HM, [h.id], { hbl_number: number }, ctx);
  const DM = 'freight.house.shipment.document';
  const type = await M('freight.document.type').findOne({ where: { name: { [Op.like]: '%bill of lading%' } }, raw: true }).catch(() => null);
  await orm().create(DM, only(DM, { name: `Bill Of Lading ${number || h.hbl_number || ''}`.trim(), shipment_id: h.id, document_type_id: type ? type.id : undefined, document_file: file.datas, document_file_name: file.name, datetime: new Date().toISOString().slice(0, 19).replace('T', ' ') }), ctx);
  await M(BU).destroy({ where: { id: w.id } });
  return act(HM, h.id, { name: created ? 'House Shipment (created from the BL)' : 'House Shipment' });
});

// Bulk update: chosen fields on many shipments, from the screen or a sheet.
const LINE_MODEL = { parties: 'freight.house.shipment.party', container_lines: 'freight.house.shipment.package', package_groups: 'freight.house.shipment.package', package_lines: 'freight.house.shipment.package', commodity_lines: 'freight.house.package.commodity' };
const lineOf = (category) => {
  const m = category === 'parties' ? Object.keys(R.MODELS).find((x) => F(x).partner_type_id && F(x).party_address_id && Object.values(F(x)).some((f) => f.type === 'many2one' && f.relation === HM)) : LINE_MODEL[category];
  const link = m && R.isOwn(m) ? Object.entries(F(m)).find(([, f]) => f.type === 'many2one' && f.relation === HM && f.store !== false) : null;
  return link ? { m, link: link[0], extra: category === 'container_lines' ? { package_mode: 'container' } : /^package/.test(category) ? { package_mode: 'package' } : {} } : null;
};
const bulkFields = async () => {
  const out = new Map();
  for (const b of await M('bulk.update.field').findAll({ where: { active: true }, order: [['sequence', 'ASC'], ['id', 'ASC']], raw: true })) {
    const line = LINE_MODEL[b.category] ? lineOf(b.category) : null;
    if (LINE_MODEL[b.category] && !line) continue;
    const f = F(line ? line.m : HM)[b.field_name];
    if (!f || f.store === false || f.readonly === true || f.type === 'one2many') continue;
    const key = `${b.category}.${b.field_name}`;
    if (!out.has(key)) out.set(key, { key, name: b.field_name, string: b.name || f.string, category: b.category, line: !!line, suggested: !!b.is_suggested, required: !!b.required, type: f.type, relation: f.relation, selection: f.selection });
  }
  return [...out.values()];
};
const bulkApply = async (ids, values, ctx) => {
  const all = new Map((await bulkFields()).map((f) => [f.key, f]));
  const head = {}; const perLine = {};
  for (const [k, v] of Object.entries(values || {})) {
    const f = all.get(k);
    if (!f) throw err(422, `This field cannot be bulk updated: ${k}`);
    if (f.required && (v === false || v === '' || v === null)) throw err(422, `${f.string} cannot be emptied.`);
    if (f.line) (perLine[f.category] = perLine[f.category] || {})[f.name] = v; else head[f.name] = v;
  }
  if (!Object.keys(head).length && !Object.keys(perLine).length) throw err(422, 'Choose at least one field to update.');
  let added = 0;
  if (Object.keys(head).length) await orm().write(HM, ids, head, ctx);
  for (const [cat, v] of Object.entries(perLine)) { const l = lineOf(cat); for (const id of ids) { await orm().create(l.m, only(l.m, { ...l.extra, ...v, [l.link]: id }), ctx); added += 1; } }
  return added;
};
const bulkLog = async (ids, names, added, source, file, ctx) => orm().create('bulk.update.history', only('bulk.update.history', { name: `Bulk Update ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`, user_id: ctx.uid || false, date: new Date().toISOString().slice(0, 19).replace('T', ' '), source, excel_filename: file || false, shipment_ids: [[6, 0, ids]], shipment_count: ids.length, field_names: names.join(', '), new_line_count: added }), ctx);
button(HM, 'action_open_bulk_shipment_update_wizard', async (ids) => {
  if (!ids.length) throw err(422, 'Select the shipments to update.');
  return { type: 'cf.bulk', title: `Bulk Update (${ids.length} shipment${ids.length > 1 ? 's' : ''})`, method: 'cf_bulk_update', categories: (F('bulk.update.field').category || {}).selection || [], fields: await bulkFields() };
});
button(HM, 'cf_bulk_update', async (ids, kw, ctx) => {
  const v = kw.value || {};
  const values = v.values || {};
  const all = new Map((await bulkFields()).map((f) => [f.key, f]));
  if (v.mode === 'template') {
    const fs = (v.keys || []).map((k) => all.get(k)).filter((f) => f && !f.line && !['many2many', 'binary'].includes(f.type));
    if (!fs.length) throw err(422, 'Choose the shipment fields (not lines) to put in the sheet.');
    const recs = await orm().read(HM, ids, ['booking_nomination_no', ...fs.map((f) => f.name)]);
    return sheet('bulk-update.xlsx', [['Job Number', ...fs.map((f) => f.string)], ...recs.map((r) => [r.booking_nomination_no || r.id, ...fs.map((f) => { const x = r[f.name]; return x === false || x === null ? '' : Array.isArray(x) ? x[1] : x; })])]);
  }
  if (v.mode === 'excel') {
    const data = readSheet(v.file);
    const heads = new Map([...all.values()].filter((f) => !f.line).map((f) => [f.string, f]).reverse());
    const cols = Object.keys(data[0]).filter((k) => k !== 'Job Number');
    const unknown = cols.filter((c) => !heads.has(c));
    if (!('Job Number' in data[0]) || unknown.length || !cols.length) throw err(422, unknown.length ? `Unknown column(s): ${unknown.join(', ')}` : 'The sheet needs a "Job Number" column and at least one field.');
    // Every row is checked before the first one is written.
    const todo = [];
    for (const [i, x] of data.entries()) {
      const at = `Row ${i + 2}`;
      const [h] = await rows(HM, { booking_nomination_no: String(x['Job Number']).trim() });
      if (!h) throw err(422, `${at}: no shipment ${x['Job Number']}`);
      const vals = {};
      for (const c of cols) {
        const f = heads.get(c); const cell = x[c];
        if (cell === '' || cell === null) continue;
        if (f.type === 'many2one') {
          const hits = await orm().nameSearch(f.relation, String(cell), [], '=', 5, {});
          const same = hits.filter(([, nm]) => nm === String(cell));
          const pick = same.length ? same : hits;
          if (pick.length !== 1) throw err(422, `${at}, ${c}: "${cell}" ${pick.length ? 'matches several records' : 'was not found'}`);
          [[vals[f.key]]] = pick;
        } else if (f.type === 'selection') {
          const o = (f.selection || []).find(([k, l]) => l === cell || k === cell);
          if (!o) throw err(422, `${at}, ${c}: "${cell}" is not one of ${(f.selection || []).map((s) => s[1]).join(', ')}`);
          [vals[f.key]] = o;
        } else if (f.type === 'date') vals[f.key] = cellTime(cell, `${at}, ${c}`).slice(0, 10);
        else if (f.type === 'datetime') vals[f.key] = cellTime(cell, `${at}, ${c}`);
        else if (f.type === 'boolean') vals[f.key] = ['true', '1', 'yes'].includes(String(cell).toLowerCase());
        else if (['integer', 'float', 'monetary'].includes(f.type)) { if (!Number.isFinite(Number(cell))) throw err(422, `${at}, ${c}: "${cell}" is not a number`); vals[f.key] = Number(cell); } else vals[f.key] = String(cell);
      }
      if (Object.keys(vals).length) todo.push([h.id, vals]);
    }
    if (!todo.length) throw err(422, 'The sheet has no values to write.');
    for (const [id, vals] of todo) await bulkApply([id], vals, ctx);
    await bulkLog(todo.map(([id]) => id), cols, 0, 'excel', text(v.filename, 200), ctx);
    return notify(`${todo.length} shipment(s) updated from the sheet.`);
  }
  const added = await bulkApply(ids, values, ctx);
  await bulkLog(ids, Object.keys(values).map((k) => all.get(k).string), added, 'manual', null, ctx);
  return notify(`${ids.length} shipment(s) updated${added ? `, ${added} line(s) added` : ''}.`);
});

// ── Sailing schedules: import ────────────────────────────────────────────────
const FS = 'freight.schedule';
const SCH = [['Carrier', 'carrier_id'], ['Vessel', 'vessel_id'], ['Voyage Number', 'voyage_number'], ['Origin Port', 'origin_port_id'], ['Destination Port', 'destination_port_id'], ['ETD', 'estimated_departure_date'], ['ETA', 'estimated_arrival_date'], ['SI Cut Off', 'si_cutoff'], ['Vessel Cut Off', 'vessel_cut_off'], ['VGM Cut Off', 'vgm_cut_off'], ['Service Name', 'service_name']];
button(FS, 'cf_schedule_template', async () => sheet('schedule-import.xlsx', [SCH.map(([l]) => l), ['', '', 'V001', '', '', '2027-01-15 08:00', '2027-02-05 18:00', '', '', '', '']]));
button(FS, 'cf_import_schedules', async () => ask('Import Schedules', 'cf_import_schedules_file', { kind: 'file', label: 'Spreadsheet with the columns of the template (.xlsx or .csv)', accept: '.xlsx,.xls,.csv' }));
button(FS, 'cf_import_inttra', async () => { throw err(422, 'The INTTRA schedule feed is not connected on this server (it needs an INTTRA account). Use Upload Spreadsheet instead.'); });
button(FS, 'cf_import_schedules_file', async (ids, kw, ctx) => {
  const data = readSheet(kw.value);
  const find = async (m, v, at) => {
    const s = String(v).trim();
    const hit = await M(m).findAll({ where: { [Op.or]: ['code', 'scac_code', 'iata_code', 'imo_number', 'name'].filter((k) => F(m)[k] && F(m)[k].store !== false).map((k) => ({ [k]: s })) }, attributes: ['id'], limit: 2, raw: true });
    if (hit.length !== 1) throw err(422, `${at}: "${s}" ${hit.length ? 'matches several records' : 'was not found'} (use its code or exact name)`);
    return hit[0].id;
  };
  const sea = await M('transport.mode').findOne({ where: { mode_type: 'sea', code: 'SEA' }, raw: true }) || await M('transport.mode').findOne({ where: { mode_type: 'sea' }, raw: true });
  const todo = [];
  let skipped = 0;
  for (const [i, x] of data.entries()) {
    const at = `Row ${i + 2}`;
    const v = { source: 'manual', transport_mode_id: sea ? sea.id : undefined, transport_mode_type: 'sea' };
    for (const [l, k] of SCH) {
      const cell = x[l];
      if (cell === '' || cell === undefined) continue;
      if (F(FS)[k].type === 'many2one') v[k] = await find(F(FS)[k].relation, cell, `${at}, ${l}`);
      else v[k] = F(FS)[k].type === 'datetime' ? cellTime(cell, `${at}, ${l}`) : String(cell);
    }
    const missing = ['Carrier', 'Origin Port', 'Destination Port', 'ETD', 'ETA'].filter((l) => !v[SCH.find((s) => s[0] === l)[1]]);
    if (missing.length) throw err(422, `${at}: fill in ${missing.join(', ')}`);
    if (v.estimated_arrival_date < v.estimated_departure_date) throw err(422, `${at}: ETA is before ETD`);
    v.transit_time = Math.round((Date.parse(v.estimated_arrival_date.replace(' ', 'T')) - Date.parse(v.estimated_departure_date.replace(' ', 'T'))) / 864e5);
    const old = await orm().search(FS, [['carrier_id', '=', v.carrier_id], ['voyage_number', '=', v.voyage_number || false], ['origin_port_id', '=', v.origin_port_id], ['destination_port_id', '=', v.destination_port_id], ['estimated_departure_date', '=', v.estimated_departure_date]], { limit: 1 });
    if (old.length) skipped += 1; else todo.push(v);
  }
  for (const v of todo) await orm().create(FS, only(FS, v), ctx);
  return notify(`${todo.length} schedule(s) imported${skipped ? `, ${skipped} already there` : ''}.`);
});

// ── Accounting: Add a Bank Account ───────────────────────────────────────────
button('account.setup.bank.manual.config', 'validate', async (ids, kw, ctx) => {
  const w = await row('account.setup.bank.manual.config', ids[0]);
  const number = text(w && w.acc_number, 64);
  if (!number) throw err(422, 'Enter the account number.');
  const co = await require('./accounting').company();
  if ((await rows('res.partner.bank', { company_id: String(co.id) })).some((b) => String(b.acc_number || '').replace(/\W/g, '').toUpperCase() === number.replace(/\W/g, '').toUpperCase())) throw err(422, 'This bank account is already set up.');
  let j = S(w.linked_journal_id) ? await row('account.journal', w.linked_journal_id) : null;
  if (j && S(j.bank_account_id)) throw err(422, `Journal ${j.name} already has a bank account.`);
  if (!j) {
    const banks = (await rows('account.journal', { type: 'bank' }));
    const model = banks.find((b) => S(b.company_id) === String(co.id)) || banks[0];
    const like = model ? await row('account.account', model.default_account_id) : null;
    if (!like) throw err(422, 'There is no bank journal to take the account type from: create the journal first.');
    const codes = new Set((await M('account.account').findAll({ attributes: ['code'], raw: true })).map((a) => String(a.code)));
    let code = String(co.bank_account_code_prefix || '') && !codes.has(`${co.bank_account_code_prefix}01`) ? `${co.bank_account_code_prefix}01` : String(like.code);
    while (codes.has(code)) code = String(BigInt(code.replace(/\D/g, '') || '1') + 1n).padStart(code.length, '0');
    const name = text(w.new_journal_name, 100) || number;
    const aid = await orm().create('account.account', only('account.account', { ...sameFields('account.account', 'account.account', like), code, name, company_id: co.id, user_type_id: Number(like.user_type_id) }), ctx);
    const used = new Set((await rows('account.journal', { company_id: String(co.id) })).map((x) => x.code));
    let i = 1; while (used.has(`BNK${i}`)) i += 1;
    j = await row('account.journal', await orm().create('account.journal', only('account.journal', { ...(model ? sameFields('account.journal', 'account.journal', model) : {}), name, code: `BNK${i}`, type: 'bank', active: true, company_id: co.id, currency_id: S(w.currency_id) || false, default_account_id: aid, bank_account_id: false }), ctx));
  }
  const bid = await orm().create('res.partner.bank', only('res.partner.bank', { acc_number: number, sanitized_acc_number: number.replace(/\W/g, '').toUpperCase(), acc_holder_name: co.name, bank_id: S(w.bank_id) || false, currency_id: S(w.currency_id) || false, company_id: co.id, partner_id: S(co.partner_id) || false, active: true }), ctx);
  await orm().write('account.journal', [j.id], { bank_account_id: bid }, ctx);
  return act('account.journal', j.id, { name: 'Bank Journal' });
});
if (R.isOwn('payment.acquirer')) for (const b of ['button_immediate_install', 'action_view_payment_transactions']) button('payment.acquirer', b, async () => { throw err(422, 'Online card payments are not connected on this server: the provider needs a merchant account.'); });

// ── Support tickets ──────────────────────────────────────────────────────────
button('support.ticket', 'action_start', async (ids, kw, ctx) => orm().write('support.ticket', ids, { state: 'in_progress' }, ctx));
button('support.ticket', 'action_solve', async (ids, kw, ctx) => orm().write('support.ticket', ids, { state: 'solved' }, ctx));

// ── Menus and screens ────────────────────────────────────────────────────────
const fld = (k, more = '') => `<field name="${k}"${more} modifiers="{}"/>`;
const has = (...ks) => ks.filter((k) => F('res.company')[k]).map((k) => fld(k)).join('');
R.U.views = R.U.views || {};
R.U.views[900254] = {
  model: 'res.company', type: 'form', name: 'accounting.settings', fields: F('res.company'),
  arch: `<form string="Accounting Settings" create="false" delete="false" duplicate="false"><sheet><group><group string="Fiscal Period">${has('fiscalyear_last_day', 'fiscalyear_last_month', 'period_lock_date', 'fiscalyear_lock_date', 'tax_lock_date')}</group><group string="Taxes and Currency">${has('currency_id', 'account_sale_tax_id', 'account_purchase_tax_id', 'tax_calculation_rounding_method', 'income_currency_exchange_account_id', 'expense_currency_exchange_account_id')}</group></group>
    <group><group string="Default Accounts">${has('transfer_account_id', 'account_journal_suspense_account_id', 'account_journal_payment_debit_account_id', 'account_journal_payment_credit_account_id', 'default_cash_difference_income_account_id', 'default_cash_difference_expense_account_id')}</group><group string="Bank, Bills and Invoices">${has('bank_account_code_prefix', 'cash_account_code_prefix', 'vendor_bill_approval_not_required', 'invoice_is_email')}</group></group></sheet></form>`,
};
const setAction = (a) => { const i = R.U.actions.findIndex((x) => x.id === a.id); if (i >= 0) R.U.actions[i] = { ...R.U.actions[i], ...a }; else R.U.actions.push({ domain: false, context: '{}', limit: 80, target: 'current', search_view_id: false, ...a }); };
setAction({ id: 254, name: 'Settings', res_model: 'res.company', target: 'current', context: '{}', res_id: Number((R.MASTER_DATA || {}).current_company) || 1, views: [[900254, 'form']] });
setAction({ id: 900245, name: 'Add a Bank Account', res_model: 'account.setup.bank.manual.config', views: [[false, 'form']], target: 'new' });
setAction({ id: 900300, name: 'Support Tickets', res_model: 'support.ticket', views: [[false, 'tree'], [false, 'form']] });
const setMenu = (path, vals) => { for (const m of R.U.menus) if (m.complete_name === path) Object.assign(m, vals); };
setMenu('Accounting/Configuration/Banks/Add a Bank Account', { action: 'ir.actions.act_window,900245' });
const settings = R.U.menus.find((m) => m.complete_name === 'Settings');
for (const m of [
  { id: 900001, complete_name: 'Dashboard/Onboarding Dashboard', action: false, sequence: 1, parent_id: [252, 'Dashboard'] },
  { id: 900002, complete_name: 'Settings/Support Tickets', action: 'ir.actions.act_window,900300', sequence: 90, parent_id: settings ? [settings.id, 'Settings'] : false },
]) if (!R.U.menus.some((x) => x.id === m.id)) R.U.menus.push(m);

/** Own starting records of the added screens (into empty tables only). */
const seedGaps = async () => {
  // ir.model: the documents an e-mail template can belong to.
  const known = new Set((await R.OgRef.findAll({ where: { model: 'ir.model' }, raw: true })).map((r) => ((typeof r.data === 'string' ? JSON.parse(r.data) : r.data) || {}).model));
  let next = known.size ? Math.max(...(await R.OgRef.findAll({ where: { model: 'ir.model' }, attributes: ['ref_id'], raw: true })).map((r) => Number(r.ref_id))) + 1 : 1;
  const add = ['res.partner', ...R.OWN].filter((m) => !known.has(m) && (R.viewsOf(m) || {}).form).sort();
  if (add.length) await R.OgRef.bulkCreate(add.map((m) => { const a = R.U.actions.find((x) => x.res_model === m); const ref_id = String(next); next += 1; return { model: 'ir.model', ref_id, name: m === 'res.partner' ? 'Contact' : (a && a.name) || m, data: { model: m } }; }));
  if (!(await M(MT).count())) {
    for (const t of Object.values(TEMPLATES)) {
      const ref = (await R.OgRef.findAll({ where: { model: 'ir.model' }, raw: true })).find((r) => ((typeof r.data === 'string' ? JSON.parse(r.data) : r.data) || {}).model === t.model);
      await M(MT).create({ name: t.name, subject: t.subject, body_html: t.body_html, model: t.model, model_id: ref ? ref.ref_id : null, auto_delete: true });
    }
  }
  const PA = 'payment.acquirer';
  if (!(await M(PA).count())) {
    const co = await require('./accounting').company();
    await M(PA).bulkCreate(['Wire Transfer', 'Credit Card (Stripe)', 'PayPal', 'Adyen', 'Authorize.Net', 'Mollie'].map((name, i) => ({ name, provider: i ? 'none' : 'transfer', state: 'disabled', sequence: i + 1, company_id: co ? String(co.id) : null })));
  }
};

module.exports = { sendTemplate, companyName, byToken, log, site, token, vendorUrl, onboardingUrl, onboardingOf, templateBindings, publicApi, seedGaps };
