// /api/odoo - the CargoFlo Agency clone, speaking Odoo's web-client
// protocol (call_kw) so the upstream views render unchanged.
const express = require('express');
const { authenticate: auth } = require('../middleware/auth');
const { attachPermissions } = require('../middleware/permissions');
const permissions = require('../services/permissionService');
const R = require('../odoo/registry');
const orm = require('../odoo/orm');

const router = express.Router();

// Public shipment tracking (no sign-in), by booking, HBL or container number:
// status, route, dates and the milestones marked customer-visible. No party
// names, cargo values or charges. Limited per address to slow guessing.
const TRACK_HITS = new Map();
router.get('/track/:ref', async (req, res, next) => {
  try {
    const HM = 'freight.house.shipment';
    if (!R.isOwn(HM)) return res.status(404).json({ success: false, message: 'Tracking is not part of this clone' });
    const ip = req.ip || 'x';
    const now = Date.now();
    const hits = (TRACK_HITS.get(ip) || []).filter((t) => now - t < 60000);
    if (hits.length >= 30) return res.status(429).json({ success: false, message: 'Too many tracking requests: try again in a minute.' });
    TRACK_HITS.set(ip, [...hits, now]);
    if (TRACK_HITS.size > 5000) TRACK_HITS.clear();
    const ref = String(req.params.ref || '').trim();
    if (ref.length < 4 || ref.length > 64) return res.status(400).json({ success: false, message: 'Enter a booking, HBL or container number.' });
    let ids = await orm.search(HM, ['|', ['booking_nomination_no', '=', ref], ['hbl_number', '=', ref]], { limit: 1 });
    if (!ids.length && R.isOwn('freight.house.shipment.package')) {
      const pk = await orm.searchRead('freight.house.shipment.package', [['container_number.container_number', '=', ref]], ['shipment_id'], { limit: 1 });
      if (pk[0] && pk[0].shipment_id) ids = [pk[0].shipment_id[0]];
    }
    if (!ids.length) return res.status(404).json({ success: false, message: 'No shipment found with this number.' });
    const f = R.fieldsOf(HM);
    const want = ['booking_nomination_no', 'hbl_number', 'state', 'transport_mode_id', 'origin_un_location_id', 'destination_un_location_id', 'origin_port_un_location_id', 'destination_port_un_location_id', 'etd_time', 'eta_time', 'atd_time', 'ata_time', 'vessel_id', 'voyage_number', 'shipping_line_id', 'container_ids', 'event_ids', 'shipment_tracking_url'];
    const [h] = await orm.read(HM, ids, want.filter((k) => f[k]));
    const lbl = (v) => (Array.isArray(v) ? v[1] : (v || ''));
    const sel = (f.state && f.state.selection) || [];
    const ev = h.event_ids && h.event_ids.length ? await orm.read('freight.house.shipment.event', h.event_ids, ['event_type_id', 'location', 'estimated_datetime', 'actual_datetime', 'description', 'public_visible']) : [];
    const cont = h.container_ids && h.container_ids.length ? await orm.read('freight.house.shipment.package', h.container_ids, ['container_type_id', 'container_number']) : [];
    const milestones = ev.filter((e) => e.public_visible)
      .map((e) => ({ event: lbl(e.event_type_id), location: e.location || '', datetime: e.actual_datetime || e.estimated_datetime || '', completed: !!e.actual_datetime, description: e.description || '' }))
      .sort((a, b) => String(a.datetime).localeCompare(String(b.datetime)));
    return res.json({
      success: true,
      data: {
        job_number: h.booking_nomination_no, hbl_number: h.hbl_number || '', status: (sel.find((s) => s[0] === h.state) || [h.state, h.state])[1], mode: lbl(h.transport_mode_id),
        origin: lbl(h.origin_port_un_location_id) || lbl(h.origin_un_location_id), destination: lbl(h.destination_port_un_location_id) || lbl(h.destination_un_location_id),
        etd: h.etd_time || '', eta: h.eta_time || '', atd: h.atd_time || '', ata: h.ata_time || '', carrier: lbl(h.shipping_line_id), vessel: [lbl(h.vessel_id), h.voyage_number].filter(Boolean).join(' / '),
        containers: cont.map((c) => [lbl(c.container_number), lbl(c.container_type_id)].filter(Boolean).join(' ')).filter(Boolean),
        carrier_tracking_url: h.shipment_tracking_url || '', milestones,
      },
    });
  } catch (e) { return next(e); }
});

// Public token pages: the vendor's bill upload and the customer's onboarding
// form. The link's token is the only key; answers carry just what the page shows.
const PUBLIC_HITS = new Map();
const publicPage = (step) => async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (R.INSTANCE !== 'dpw') return res.status(404).json({ success: false, message: 'Page not found' });
    const now = Date.now();
    const hits = (PUBLIC_HITS.get(req.ip) || []).filter((t) => now - t < 60000);
    if (hits.length >= 30) return res.status(429).json({ success: false, message: 'Too many requests: try again in a minute.' });
    if (PUBLIC_HITS.size > 5000) PUBLIC_HITS.clear();
    PUBLIC_HITS.set(req.ip, [...hits, now]);
    const api = require('../odoo/dpw-gaps').publicApi;
    const page = Object.prototype.hasOwnProperty.call(api, req.params.page) ? api[req.params.page] : null;
    if (!page) return res.status(404).json({ success: false, message: 'Page not found' });
    return res.json({ success: true, data: await page[step](req.params.token, req.body || {}) });
  } catch (e) {
    if (e.statusCode && e.statusCode < 500) return res.status(e.statusCode).json({ success: false, message: e.message });
    return next(e);
  }
};
router.get('/public/:page/:token', publicPage('get'));
router.post('/public/:page/:token', publicPage('post'));

// The open API for other systems: its own keys, not a user's login.
if (R.INSTANCE === 'dpw') { require('../odoo/methods'); router.use('/v1', require('../odoo/plus-links').publicRouter()); }

router.use(auth, attachPermissions);

// Portal logins (customers, vendors): their own records through this list, and
// nothing else below.
const portalOf = (req) => {
  const partner = (req.user.otherPermissions || {}).portalPartnerId;
  if (R.INSTANCE !== 'dpw' || !['portal.customer', 'portal.vendor'].some((m) => permissions.can(req.permissions, m, 'read'))) throw Object.assign(new Error('This login has no portal access.'), { statusCode: 403 });
  if (!partner) throw Object.assign(new Error('This login is not linked to a contact yet. Ask your forwarder to link it.'), { statusCode: 409 });
  return partner;
};
const portalRoute = (fn) => async (req, res, next) => {
  try { return res.json({ success: true, data: await fn(req, portalOf(req)) }); } catch (e) {
    if (e.statusCode && e.statusCode < 500) return res.status(e.statusCode).json({ success: false, message: e.message });
    return next(e);
  }
};
router.get('/portal', portalRoute((req, partner) => require('../odoo/dpw-flow').portal(partner, (m) => permissions.can(req.permissions, m, 'read'))));
router.post('/portal/quote/:id', portalRoute((req, partner) => {
  if (!permissions.can(req.permissions, 'portal.customer', 'write')) throw Object.assign(new Error('This login cannot answer quotes.'), { statusCode: 403 });
  return require('../odoo/dpw-flow').decide(partner, req.params.id, req.body || {}, ctxOf(req));
}));
// A shipment, its papers and its invoices, for the customer it belongs to.
const forCustomer = (fn) => portalRoute((req, partner) => {
  if (!permissions.can(req.permissions, 'portal.customer', 'read')) throw Object.assign(new Error('This login has no customer access.'), { statusCode: 403 });
  return fn(partner, req);
});
router.get('/portal/shipment/:id', forCustomer((partner, req) => require('../odoo/plus-portal').shipment(partner, req.params.id)));
router.get('/portal/emissions', forCustomer((partner) => require('../odoo/plus-portal').emissions(partner)));
router.get('/portal/document/:kind/:id/:doc', forCustomer((partner, req) => require('../odoo/plus-portal').document(partner, req.params.kind, req.params.id, req.params.doc, ctxOf(req))));
router.use((req, res, next) => {
  const p = req.permissions || {};
  if (!p.superuser && (p.portal || !(p.groups || []).length)) return res.status(403).json({ success: false, message: 'This login has no access to the ERP.' });
  return next();
});

// Which CargoFlo ACL model guards each upstream model.
const ACL_OF = (m) => {
  if (m === 'res.partner') return 'organization';
  // CargoFlo freight documents use CargoFlo's freight rights (house / master
  // shipment, quote, charge lines, CRM), not the Agency configuration right.
  if (R.INSTANCE === 'dpw') {
    if (m === 'audit.log') return m;
    const { ACL } = require('../odoo/plus-models');
    if (Object.prototype.hasOwnProperty.call(ACL, m)) return ACL[m];
    if (/customs\.document$/.test(m)) return 'customs.document';
    if (/^crm\.prospect\.(lead|opportunity)\.stage$|^lead\.source$/.test(m)) return 'crm.stage';
    if (m === 'crm.prospect.team') return 'crm.team';
    if (/^crm\.sale\.target/.test(m)) return 'crm.sale.target';
    if (m === 'shipment.quote.template') return m;
    if (/^tariff\.(buy|sell)/.test(m)) return 'charges.tariff';
    if (/^(house|master)\.shipment\.charge|^service\.job\.charge/.test(m)) return 'charge.line';
    if (/^freight\.house\.|^freight\.service\.job|^shipment\.profit\.report/.test(m)) return 'house.shipment';
    if (/^freight\.master\.shipment/.test(m)) return 'master.shipment';
    if (/^shipment\.quote|^freight\.quote\.|^quote\./.test(m)) return 'quotation';
    if (/^crm\.prospect\.opportunity/.test(m)) return 'crm.prospect.opportunity';
    if (/^crm\.prospect\.lead/.test(m)) return 'crm.prospect.lead';
    if (m === 'crm.prospect') return 'crm.prospect';
    if (/^rate\.request/.test(m)) return 'rate.request';
    if (/^pro\.forma\.invoice/.test(m)) return 'pro.forma.invoice';
    if (m === 'pdc.payment') return 'pdc.payment';
    if (m === 'house.bl.upload') return 'house.shipment';
    if (m === 'partner.onboarding') return 'organization';
    if (m === 'support.ticket') return 'cf.any';
    // Mail servers, templates and card providers: administrators only.
    if (['ir.mail_server', 'mail.template', 'payment.acquirer'].includes(m)) return 'cf.admin';
  }
  if (/^nvocc\.pre\.booking/.test(m) || m === 'wizard.cro.customer.summary.report') return 'nvocc.pre.booking';
  if (/^nvocc\.manifest/.test(m)) return 'nvocc.manifest';
  if (/^(nvocc\.|wizard\.(operation|freight|principal)|detention|security\.deposit|received\.|refunded\.)/.test(m)) return 'nvocc.service.job';
  if (/^container\.(activity|registry|upload)/.test(m)) return 'nvocc.container';
  if (/^charges\.tariff|^slab\.line/.test(m)) return 'charges.tariff';
  if (/^edi\./.test(m)) return 'edi.template';
  if (/^maintenance\.repair/.test(m)) return 'maintenance.repair.request';
  if (/^maintenance\./.test(m)) return 'maintenance.request';
  if (/^account\.|^wiz|^invoice\./.test(m)) return 'invoice';
  return 'nvocc.config';
};
const READS = new Set(['fields_get', 'fields_view_get', 'load_views', 'search_read', 'read', 'name_search', 'name_get', 'search_count', 'search', 'read_group', 'default_get', 'onchange', 'web_search_read', 'check_duplicate', 'cf_export']);
const WRITES = { create: 'create', write: 'write', unlink: 'delete', copy: 'create' };

// CargoFlo masters (ports, carriers, charge codes...) are readable by anyone
// who works a freight document, so their pickers fill.
const CONFIG = new Set(['nvocc.config', 'crm.stage', 'crm.team', 'crm.sale.target', 'shipment.quote.template', 'charges.tariff']);
// Report wizards store only the choices of the person running them.
const REPORT_WIZARD = /(\.report|\.report\.wizard)$|^wiz/;
const DPW_WORK = ['house.shipment', 'master.shipment', 'quotation', 'charge.line', 'invoice', 'crm.prospect.opportunity'];
const allowed = async (req, model, action) => {
  const ctx = req.permissions || await permissions.forUser(req.user);
  const acl = ACL_OF(model);
  if (acl === 'cf.any' && action !== 'delete') return true;
  if (await permissions.can(ctx, acl, action)) return true;
  if (R.INSTANCE !== 'dpw') return false;
  // Vendor bill requests are finance's work as much as operations'.
  if (model === 'vendor.invoice.request' && permissions.can(ctx, 'invoice', action)) return true;
  // Before these had rights of their own they followed nvocc.config.
  if (CONFIG.has(acl) && !ctx.role && permissions.can(ctx, 'nvocc.config', action)) return true;
  if (REPORT_WIZARD.test(model) && action !== 'delete') return ['charge.line', 'invoice'].some((k) => permissions.can(ctx, k, 'read'));
  if (!CONFIG.has(acl) || action !== 'read') return false;
  for (const k of DPW_WORK) if (await permissions.can(ctx, k, 'read')) return true;
  return false;
};

// Steps that need more than the right to write the document: [model, buttons,
// state they lead to, right].
const GATES = [
  ['shipment.quote', ['approve_quote_internal_team', 'reject_quote_internal_team'], 'approved', 'quotation.approval', 'approve quotes'],
  ['shipment.quote', ['cf_approve_pricing', 'cf_reject_pricing'], null, 'pricing.approval', 'approve pricing'],
  ['crm.prospect.opportunity', ['cf_approve_pricing', 'cf_reject_pricing'], null, 'pricing.approval', 'approve pricing'],
  ['vendor.invoice.request', ['action_approve', 'action_open_reject_wizard', 'cf_reject'], null, 'finance.approval', 'approve vendor bills'],
  ['account.move', ['action_approve_vendor_bill', 'action_reject_vendor_bill'], null, 'finance.approval', 'approve vendor bills'],
  ['pro.forma.invoice', ['action_approve_pro_forma', 'action_approve_all_proforma'], null, 'finance.approval', 'approve pro forma invoices'],
  ['account.bank.statement', ['button_validate', 'button_validate_or_action'], null, 'finance.approval', 'validate bank statements'],
  ['accounting.lock.dates', ['action_save_lock_date'], null, 'finance.approval', 'lock accounting periods'],
  ...['freight.house.shipment', 'freight.master.shipment', 'freight.service.job'].map((m) => [m, ['cf_close_job'], 'job_close', 'job.closure', 'close jobs']),
  ...['freight.house.shipment', 'freight.master.shipment', 'freight.service.job'].map((m) => [m, ['cf_reopen_job', 'cf_reopen'], null, 'job.revoke', 'open a closed job again']),
  ['freight.house.shipment', ['cf_credit_override', 'cf_credit_release'], null, 'credit.override', 'allow a booking over the credit limit'],
  ['freight.house.shipment', ['action_gen_reexport_shipment'], null, 'reexport', 'create re-export shipments'],
  ['exchange.transfer', ['cf_post', 'cf_cancel'], null, 'finance.approval', 'post exchange transfers'],
];
const CUSTOMS_KEYS = /^(has_customs|customs_|boe_)/;
// Turning one document into the next takes the right to create the next one,
// and only to read the first.
const CONVERTS = {
  'shipment.quote': { action_create_shipment: 'freight.house.shipment', action_quote_multi_carrier_shipment: 'freight.house.shipment', action_create_direct_shipment: 'freight.house.shipment', action_create_service_job: 'freight.service.job' },
  'freight.house.shipment': { action_create_master_shipment: 'freight.master.shipment', action_gen_reexport_shipment: 'freight.house.shipment' },
};
const converts = async (req, model, method) => {
  const to = R.INSTANCE === 'dpw' && (CONVERTS[model] || {})[method];
  return !!to && (await allowed(req, model, 'read')) && allowed(req, to, 'create');
};
/** Why this call is refused, or null. */
const refused = async (req, model, method, args, kwargs) => {
  if (R.INSTANCE !== 'dpw') return null;
  const p = req.permissions;
  if (p.superuser) return null;
  const vals = method === 'create' ? (args[0] || kwargs.vals || {}) : method === 'write' ? (args[1] || kwargs.vals || {}) : {};
  const state = method === 'cf_set_state' ? kwargs.value : vals.state;
  for (const [m, methods, to, right, what] of GATES) {
    if (m === model && (methods.includes(method) || (to && state === to)) && !permissions.can(p, right, 'write')) return `You are not allowed to ${what}.`;
  }
  // The rates of a request decide the cost of a quote: pricing's own approval.
  if (['shipment.quote', 'crm.prospect.opportunity'].includes(model) && ('rate_request_approved' in vals || 'pricing_state' in vals)) return 'Use Approve Pricing.';
  if (!p.role) return null;
  if ((CONVERTS[model] || {})[method] && !(await converts(req, model, method))) return 'You are not allowed to create this document.';
  if (/^(freight\.|house\.|master\.|service\.job|pro\.forma)/.test(model) && /create.*(invoice|bill)/.test(method) && !permissions.can(p, /pro_forma/.test(method) ? 'pro.forma.invoice' : 'invoice', 'create')) return 'You are not allowed to create invoices or bills.';
  // Lines saved with their document need the right to the lines themselves.
  for (const k of Object.keys(vals)) {
    const f = R.fieldsOf(model)[k];
    if (f && f.type === 'one2many' && R.isOwn(f.relation) && Array.isArray(vals[k]) && vals[k].some((c) => Array.isArray(c) && [0, 1, 2].includes(c[0])) && !(await allowed(req, f.relation, 'write'))) return `You are not allowed to change ${f.string || k}.`;
  }
  return null;
};
// Buttons that only open linked records or a report.
const OPENS = new Set(['action_view_profitability', 'cf_reconciliation', 'action_rate_request_summary', 'action_shipment_quote']);
const opensOnly = (method) => OPENS.has(method) || (/^(action|button)_(open|view)_|^action_(shipment|service_job)_documents$/.test(method) && !/wizard|session|reject|template|onboarding_portal/.test(method));
/** The customs desk edits the customs tab of a shipment, not the rest. */
const customsOnly = (req, model, method, args, kwargs) => method === 'write' && model === 'freight.house.shipment' && permissions.can(req.permissions, 'customs.document', 'write')
  && Object.keys(args[1] || kwargs.vals || {}).length > 0 && Object.keys(args[1] || kwargs.vals || {}).every((k) => CUSTOMS_KEYS.test(k));

const ctxOf = (req, extra = {}) => ({ uid: req.user && req.user.id, userName: req.user && (req.user.name || req.user.email), ...extra });

// A one2many the form shows without an inline list uses the line model's own
// list view, as the Odoo web client loads it.
const withSubviews = (v) => {
  if (!v || !v.fields) return v;
  let fields = null;
  for (const [k, f] of Object.entries(v.fields)) {
    if (!f || f.type !== 'one2many' || (f.views && f.views.tree) || !R.isOwn(f.relation)) continue;
    const t = (R.viewsOf(f.relation) || {}).tree;
    if (!t) continue;
    fields = fields || { ...v.fields };
    fields[k] = { ...f, views: { ...(f.views || {}), tree: { arch: t.arch, fields: t.fields } } };
  }
  return fields ? { ...v, fields } : v;
};
const views = (m, types) => {
  const v = R.viewsOf(m);
  const out = {};
  for (const t of types) if (v[t]) out[t] = withSubviews({ arch: v[t].arch, fields: v[t].fields, view_id: v[t].view_id, name: v[t].name });
  return out;
};

// Clone records have integer ids; contacts (CargoFlo organizations) UUIDs.
const idList = (a) => (Array.isArray(a) ? a : []).map((x) => (Number.isFinite(Number(x)) ? Number(x) : x));

const DISPATCH = {
  fields_get: (m) => R.fieldsOf(m),
  fields_view_get: (m, args, kw) => {
    const vt = kw.view_type || args[1] || 'form';
    const alt = require('../odoo/methods').viewById && require('../odoo/methods').viewById(kw.view_id || args[0]);
    return alt || views(m, [vt])[vt] || null;
  },
  // A menu's action can name specific views; fall back to the defaults.
  load_views: (m, args, kw) => {
    const { viewById } = require('../odoo/methods');
    const out = {};
    for (const [vid, type] of (kw.views || args[0] || [])) {
      const t = type === 'list' ? 'tree' : type;
      const byId = vid ? viewById(vid) : null;
      out[t] = byId && byId.model === m ? byId : views(m, [t])[t];
    }
    return { fields: R.fieldsOf(m), fields_views: out };
  },
  search_read: (m, args, kw, ctx) => (async () => {
    const domain = kw.domain || args[0] || [];
    const fields = kw.fields || args[1] || null;
    const context = kw.context || {};
    const opts = { offset: kw.offset || 0, limit: kw.limit || null, order: kw.order || null, context };
    const ids = await orm.search(m, domain, opts);
    const records = await orm.read(m, ids, fields);
    return kw.count !== false ? { length: await orm.searchCount(m, domain, context), records } : records;
  })(),
  read: (m, args, kw) => orm.read(m, idList(args[0]), kw.fields || args[1] || null),
  search: (m, args, kw) => orm.search(m, args[0] || kw.domain || [], { offset: kw.offset, limit: kw.limit, order: kw.order, context: kw.context }),
  search_count: (m, args, kw) => orm.searchCount(m, args[0] || kw.domain || [], kw.context),
  name_search: (m, args, kw) => orm.nameSearch(m, kw.name ?? args[0] ?? '', kw.args || args[1] || [], kw.operator || 'ilike', kw.limit ?? 8, kw.context),
  name_get: (m, args) => orm.nameGet(m, args[0] || []),
  default_get: (m, args, kw, ctx) => orm.defaultGet(m, args[0] || kw.fields_list || null, ctx),
  read_group: (m, args, kw) => orm.readGroup(m, kw.domain || args[0] || [], kw.groupby || args[2] || [], kw.context, kw.fields || args[1] || [], kw.lazy !== false),
  create: (m, args, kw, ctx) => orm.create(m, args[0] || kw.vals || {}, ctx),
  write: (m, args, kw, ctx) => orm.write(m, idList(args[0]), args[1] || kw.vals || {}, ctx),
  unlink: (m, args, kw, ctx) => orm.unlink(m, idList(args[0]), ctx),
  onchange: (m, args, kw, ctx) => require('../odoo/methods').onchange(m, args[0] || {}, args[1], ctx),
  message_post: (m, args, kw, ctx) => require('../odoo/chatter').post(m, idList(args[0]), { body: kw.body ?? args[1], message_type: kw.message_type, subtype_xmlid: kw.subtype_xmlid }, ctx),
  copy: (m, args, kw, ctx) => orm.copy(m, Number(Array.isArray(args[0]) ? args[0][0] : args[0]), kw.default || args[1] || {}, ctx),
  // List Action > Export: the chosen fields of the selected records, as shown
  // (names for links, labels for selections), in .xlsx or .csv.
  cf_export: (m, args, kw) => (async () => {
    const XLSX = require('xlsx');
    const all = R.fieldsOf(m) || {};
    const fields = (kw.fields || args[1] || []).filter((k) => all[k]);
    if (!fields.length) throw orm.httpError(422, 'Choose the fields to export.');
    const recs = await orm.read(m, idList(args[0]), fields);
    const shown = async (f, v) => {
      if (f.type === 'many2one') return v ? v[1] : '';
      if (f.type === 'many2many' || f.type === 'one2many') return v && v.length && f.relation ? (await orm.nameGet(f.relation, v)).map((x) => x[1]).join(', ') : '';
      if (f.type === 'selection') { const o = (f.selection || []).find(([k]) => k === v); return o ? o[1] : (v || ''); }
      if (f.type === 'boolean') return v ? 'True' : 'False';
      return v === false || v === null || v === undefined ? '' : v;
    };
    const body = [];
    for (const r of recs) { const line = []; for (const k of fields) line.push(await shown(all[k], r[k])); body.push(line); }
    const ws = XLSX.utils.aoa_to_sheet([fields.map((k) => all[k].string || k), ...body]);
    const csv = (kw.format || args[2]) === 'csv';
    if (csv) return { type: 'cf.download', download: { filename: `${m}.csv`, mime: 'text/csv', encoding: 'base64', content: Buffer.from(XLSX.utils.sheet_to_csv(ws), 'utf8').toString('base64') } };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    return { type: 'cf.download', download: { filename: `${m}.xlsx`, mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', encoding: 'base64', content: XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) } };
  })(),
};

/** Fields only the buttons set are dropped from what a user saves. */
const unlock = (model, vals) => {
  if (!vals || typeof vals !== 'object') return;
  if (Array.isArray(vals)) { vals.forEach((v) => unlock(model, v)); return; }
  for (const k of require('../odoo/plus-models').LOCKED[model] || []) delete vals[k];
  const fields = R.fieldsOf(model) || {};
  for (const [k, v] of Object.entries(vals)) if (Array.isArray(v) && fields[k] && fields[k].type === 'one2many') v.forEach((c) => Array.isArray(c) && unlock(fields[k].relation, c[2]));
};
// The branch and financial year chosen at the top of the screen narrow the
// lists of documents to it.
const BY_BRANCH = new Set(['shipment.quote', 'freight.house.shipment', 'freight.master.shipment', 'freight.service.job', 'pro.forma.invoice', 'account.move', 'account.move.line', 'account.payment', 'nonjob.voucher', 'air.waybill', 'einvoice.document', 'cass.statement']);
const BY_YEAR = new Set(['account.move', 'account.move.line', 'account.payment', 'nonjob.voucher']);
const inBranch = (model, method, args, kwargs) => {
  const at = { search_read: 0, web_search_read: 0, search: 0, search_count: 0, read_group: 0 }[method];
  const { cf_company: company, cf_year: year } = kwargs.context || {};
  if (at === undefined || !BY_BRANCH.has(model) || !(company || year)) return;
  const f = R.fieldsOf(model);
  const more = [];
  if (Number(company) && f.company_id) more.push('|', ['company_id', '=', Number(company)], ['company_id', '=', false]);
  if (/^\d{4}-\d\d-\d\d_\d{4}-\d\d-\d\d$/.test(year || '') && BY_YEAR.has(model) && f.date) more.push(['date', '>=', year.slice(0, 10)], ['date', '<=', year.slice(11)]);
  if (kwargs.domain) kwargs.domain = [...more, ...kwargs.domain]; else args[at] = [...more, ...(args[at] || [])];
};
router.post('/call', async (req, res, next) => {
  const { model, method, args = [], kwargs = {} } = req.body || {};
  try {
    if (!model || !method) return res.status(400).json({ success: false, message: 'model and method are required' });
    // Chatter messages: readable by whoever can read the document.
    if (model === 'mail.message') {
      const chatter = require('../odoo/chatter');
      const doc = chatter.modelOfDomain(kwargs.domain || args[0]);
      if (!chatter.api[method]) return res.status(400).json({ success: false, message: `mail.message.${method} is not available` });
      if (method !== 'read' && (!doc || !R.isOwn(doc))) return res.status(400).json({ success: false, message: 'Filter messages by model and res_id' });
      if (doc && !(await allowed(req, doc, 'read'))) return res.status(403).json({ success: false, message: `You are not allowed to read ${doc}` });
      return res.json({ success: true, result: await chatter.api[method](args, kwargs) });
    }
    // Favorites (saved searches): per user, on lists the user can read.
    if (model === 'ir.filters') {
      const ctx = ctxOf(req, { ...(kwargs.context || {}), isAdmin: !!(req.user && ['super_admin', 'admin'].includes(req.user.role)) });
      return res.json({ success: true, result: await require('../odoo/filters').call(method, args, kwargs, ctx, (m, need) => allowed(req, m, need)) });
    }
    // Activities, attachments and followers of a document: access follows it.
    if (require('../odoo/chatter').CHATTER_MODELS.has(model)) {
      const ctx = ctxOf(req, kwargs.context || {});
      return res.json({ success: true, result: await require('../odoo/chatter').call(model, method, args, kwargs, ctx, (doc, need) => allowed(req, doc, need)) });
    }
    // res.partner is served from CargoFlo's organizations (odoo/partner.js).
    if (!R.isOwn(model) && model !== 'res.partner' && !['name_search', 'name_get'].includes(method)) {
      return res.status(404).json({ success: false, message: `Model ${model} is not part of the ${R.INSTANCE === 'dpw' ? 'CargoFlo' : 'Agency'} clone` });
    }
    const action = READS.has(method) || opensOnly(method) ? 'read' : (WRITES[method] || 'write');
    if (!['name_search', 'name_get'].includes(method) && !(await allowed(req, model, action)) && !customsOnly(req, model, method, args, kwargs) && !(await converts(req, model, method))) {
      return res.status(403).json({ success: false, message: `You are not allowed to ${action} ${model}` });
    }
    // Approving a vendor's bill creates it: that takes the invoicing right.
    if (model === 'vendor.invoice.request' && method === 'action_approve' && !(await allowed(req, 'account.move', 'create'))) return res.status(403).json({ success: false, message: 'You are not allowed to create vendor bills' });
    // The document reader makes a bill, or cargo lines of a shipment.
    if (model === 'document.scan' && method === 'cf_make') {
      const [scan] = await orm.read(model, idList(args[0]), ['kind']);
      const [to, right] = scan && scan.kind === 'packing_list' ? ['freight.house.shipment', 'write'] : ['account.move', 'create'];
      if (!(await allowed(req, to, right))) return res.status(403).json({ success: false, message: 'You are not allowed to create this document.' });
    }
    const no = await refused(req, model, method, args, kwargs);
    if (no) return res.status(403).json({ success: false, message: no });
    const ctx = ctxOf(req, kwargs.context || {});
    if (R.INSTANCE === 'dpw') {
      if (method === 'create' || method === 'write') unlock(model, method === 'create' ? args[0] || kwargs.vals : args[1] || kwargs.vals);
      inBranch(model, method, args, kwargs);
    }
    let result;
    if (model === 'res.partner' && method === 'check_duplicate') result = await require('../odoo/partner').checkDuplicate(args[0] || null, args[1], args[2]);
    else if (DISPATCH[method]) result = await DISPATCH[method](model, args, kwargs, ctx);
    else result = await require('../odoo/methods').callButton(model, method, idList(Array.isArray(args[0]) ? args[0] : (args[0] == null || args[0] === false ? [] : [args[0]])), kwargs, ctx);
    return res.json({ success: true, result });
  } catch (e) {
    if (e.statusCode && e.statusCode < 500) return res.status(e.statusCode).json({ success: false, message: e.message });
    return next(e);
  }
});

// Printed documents: the instance's Stimulsoft templates for a model, and one
// template filled with a record's data.
router.get('/print/templates', (req, res, next) => {
    const model = String(req.query.model || '');
  const id = Number(req.query.res_id) || 0;
  Promise.resolve(id && R.INSTANCE === 'dpw' && R.isOwn(model) ? allowed(req, model, 'read').then((ok) => (ok ? require('../odoo/print').templatesOf(model, id) : [])) : require('../odoo/print').templatesFor(model))
    .then((result) => res.json({ success: true, result })).catch(next);
});
// The documents of the job a record belongs to, for the bar above each form.
router.get('/workflow', async (req, res, next) => {
  try {
    const model = String(req.query.model || '');
    if (R.INSTANCE !== 'dpw' || !R.isOwn(model) || !(await allowed(req, model, 'read'))) return res.json({ success: true, result: [] });
    const core = require('../odoo/plus-core');
    if (!(await core.settings()).workflow_bar) return res.json({ success: true, result: [] });
    const out = [];
    for (const s of await core.workflow(model, Number(req.query.res_id) || 0)) if (await allowed(req, s.model, 'read')) out.push(s);
    return res.json({ success: true, result: out });
  } catch (e) { return next(e); }
});
router.get('/print/:templateId', async (req, res, next) => {
  try {
    const printing = require('../odoo/print');
    const model = printing.modelOf(req.params.templateId);
    if (!model) return res.status(404).json({ success: false, message: 'Print template not found' });
    if (!(await allowed(req, model, 'read'))) return res.status(403).json({ success: false, message: `You are not allowed to read ${model}` });
    if (req.query.format === 'json') {
      return res.json({ success: true, result: await printing.render(req.params.templateId, Number(req.query.res_id), ctxOf(req)) });
    }
    const out = await printing.renderPdf(req.params.templateId, Number(req.query.res_id), ctxOf(req));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${out.name.replace(/[^\w.-]+/g, '_')}.pdf"`);
    return res.end(out.pdf);
  } catch (e) {
    if (e.statusCode && e.statusCode < 500) return res.status(e.statusCode).json({ success: false, message: e.message });
    return next(e);
  }
});

// Report and dashboard screens of the instance's client-action menus
// (instances whose accounting is clone records). ?format=xlsx exports.
router.get('/report/:kind', async (req, res, next) => {
  try {
    if (!R.isOwn('account.move')) return res.status(404).json({ success: false, message: 'Reports are not part of this clone' });
    const fr = require('../odoo/finreports');
    const k = fr.KINDS[req.params.kind];
    if (!k) return res.status(404).json({ success: false, message: 'Report not found' });
    if (!(await allowed(req, k.model, 'read'))) return res.status(403).json({ success: false, message: 'You are not allowed to view this report' });
    const rep = await fr.run(req.params.kind, { ...req.query, viewer: { user: req.user.id, may: (m) => allowed(req, m, 'read') } });
    return res.json({ success: true, result: req.query.format === 'xlsx' ? fr.toSheet(rep) : rep });
  } catch (e) {
    if (e.statusCode && e.statusCode < 500) return res.status(e.statusCode).json({ success: false, message: e.message });
    return next(e);
  }
});

// List "Action" menu: upstream server actions bound to a model, where the
// clone implements the method they call.
// Bound actions whose code calls no method of the model by name.
const BOUND = { 633: 'cf_sync_mbl', 422: 'cf_duplicate', 424: 'cf_duplicate', 434: 'cf_duplicate', 436: 'cf_duplicate', 576: 'cf_duplicate', 577: 'cf_duplicate' };
router.get('/bindings', async (req, res, next) => {
  try {
  const { BUTTONS } = require('../odoo/methods');
  const model = String(req.query.model || '');
  const out = R.U.serverActions
    .filter((s) => s.model_name === model)
    .map((s) => ({ name: s.name, method: (R.INSTANCE === 'dpw' && s.binding_model_id && BOUND[s.id]) || (String(s.code || '').match(s.binding_model_id ? /(?:records?|model)\.(\w+)\(/ : /(?:records|model)\.(\w+)\(/) || [])[1] }))
    .filter((s) => s.method && BUTTONS[model] && BUTTONS[model][s.method]);
  if (R.INSTANCE === 'dpw') out.push(...await require('../odoo/dpw-gaps').templateBindings(model));
  return res.json({ success: true, result: out });
  } catch (e) { return next(e); }
});

// A window action by id (smart buttons and type="action" buttons open these).
router.get('/action/:id', (req, res) => {
  // m:<model> - a stat button's target that has no window action upstream.
  const model = String(req.params.id).startsWith('m:') ? req.params.id.slice(2) : null;
  if (model) {
    if (!R.isOwn(model) && model !== 'res.partner') return res.status(404).json({ success: false, message: 'This action is not part of the clone' });
    const v = R.viewsOf(model);
    return res.json({ success: true, result: { type: 'ir.actions.act_window', id: req.params.id, name: (R.U.models[model] && R.U.models[model].description) || model, res_model: model, views: [...(v.tree ? [[false, 'tree']] : []), [false, 'form']], domain: false, context: '{}' } });
  }
  // By id, or by the XML id a type="action" button names.
  const a = R.U.actions.find((x) => x.id === Number(req.params.id) || (x.xml_id && x.xml_id === req.params.id));
  if (!a || !(R.isOwn(a.res_model) || a.res_model === 'res.partner')) return res.status(404).json({ success: false, message: 'This screen is not part of the clone (it belongs to a platform module the clone leaves out).' });
  return res.json({ success: true, result: { type: 'ir.actions.act_window', ...a } });
});

// The instance's menu tree with each entry's window action, filtered to the
// apps the clone covers.
router.get('/menus', async (req, res, next) => {
  try {
  const methods = require('../odoo/methods');
  const actions = new Map(R.U.actions.map((a) => [a.id, a]));
  // A menu's own name can hold a slash ("Warehouse/Depot"): the parent chain,
  // not the slashes, says where it sits.
  const byId = new Map(R.U.menus.map((m) => [m.id, m]));
  const partsOf = (m) => {
    const parent = m.parent_id && byId.get(m.parent_id[0]);
    if (!parent) return m.parent_id ? [...m.parent_id[1].split('/'), m.complete_name.slice(m.parent_id[1].length + 1)] : [m.complete_name];
    return [...partsOf(parent), m.complete_name.slice(parent.complete_name.length + 1)];
  };
  const menus = R.U.menus
    .filter((m) => methods.MENU_ROOTS.some((root) => m.complete_name === root || m.complete_name.startsWith(`${root}/`)))
    .map((m) => {
      const [kind, id] = String(m.action).split(',');
      const act = kind === 'ir.actions.act_window' ? actions.get(Number(id)) : null;
      return {
        id: m.id, name: partsOf(m).pop(), path: m.complete_name, parts: partsOf(m), sequence: m.sequence,
        parent: m.parent_id ? m.parent_id[1] : null,
        action: act && (R.isOwn(act.res_model) || act.res_model === 'res.partner') ? {
          id: act.id, name: act.name, res_model: act.res_model, domain: act.domain, context: act.context,
          views: act.views, search_view_id: act.search_view_id, limit: act.limit, help: act.help,
          target: act.target, ...(act.res_id ? { res_id: act.res_id } : {}),
        } : null,
        report: methods.MENU_REPORTS[m.complete_name] || null,
        // CargoFlo's own screen for its users.
        link: R.INSTANCE === 'dpw' && act && act.res_model === 'res.users' ? '/admin/users' : null,
      };
    })
    .filter((m) => m.action || m.report || m.link);
  if ((req.permissions || {}).superuser) return res.json({ success: true, result: menus });
  // Only the screens this user may open; a job role sees setup screens only
  // when it may set things up.
  const { KINDS } = require('../odoo/finreports');
  const can = new Map();
  const may = async (m) => { if (!can.has(m)) can.set(m, await allowed(req, m, 'read')); return can.get(m); };
  const setup = !req.permissions.role || permissions.can(req.permissions, 'nvocc.config', 'read');
  const mine = [];
  const money = !req.permissions.role || permissions.can(req.permissions, 'invoice', 'read');
  for (const m of menus) {
    if (!money && /^Accounting\b/.test(m.path)) continue;
    if (m.link ? permissions.can(req.permissions, 'app.settings', 'read') : m.report ? await may((KINDS[m.report] || {}).model || 'account.move') : (await may(m.action.res_model) && (setup || CONFIG.has(ACL_OF(m.action.res_model)) === false || !/^(Administration|Settings|ETL|Apps|Website)\b/.test(m.path)))) mine.push(m);
  }
  return res.json({ success: true, result: mine });
  } catch (e) { return next(e); }
});

// Load the instance's behaviour (computed fields, buttons, hooks) at start-up,
// not on the first write: reads made before any save would otherwise miss
// the computed values (list totals, smart-button counters).
require('../odoo/methods');

module.exports = router;
