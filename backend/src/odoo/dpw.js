// Workflow buttons of the DP World clone that need no upstream wizard:
// Change Status, PDC cheque marks, MAWB stock lock and vendor invoice
// request approval.
// ponytail: Change Status picks the new state directly; the instance's own
// status wizard (reason, remarks) replaces it once its wizards are extracted.
const R = require('./registry');
const { button, hook } = require('./methods');

const orm = () => require('./orm');
const M = (m) => R.MODELS[m];
const err = (status, message) => Object.assign(new Error(message), { statusCode: status });
const input = (title, method, inp) => ({ type: 'cf.input', title, method, input: inp });
const states = (m, field) => (R.fieldsOf(m)[field] || {}).selection || [];
const own = (m) => R.isOwn(m) && M(m);
const setter = (m, vals) => (ids, kw, ctx) => orm().write(m, ids, vals, ctx);

// Change Status: choose any other state of the record.
for (const m of ['shipment.quote', 'freight.house.shipment', 'freight.master.shipment', 'freight.service.job']) {
  if (!own(m)) continue;
  button(m, 'action_change_status', async (ids) => {
    const r = ids.length ? await M(m).findByPk(ids[0], { raw: true }) : null;
    return input('Change Status', 'cf_set_state', { kind: 'select', options: states(m, 'state').filter(([k]) => !r || k !== r.state) });
  });
  button(m, 'cf_set_state', async (ids, kw, ctx) => {
    if (!states(m, 'state').some(([k]) => k === kw.value)) throw err(422, 'Choose a valid status.');
    return orm().write(m, ids, { state: kw.value }, ctx);
  });
}

// Post-dated cheques.
if (own('pdc.payment')) {
  for (const [method, state] of [['action_mark_deposited', 'deposited'], ['action_mark_done', 'done'], ['action_mark_returned', 'returned'], ['action_mark_bounced', 'bounced']]) {
    button('pdc.payment', method, setter('pdc.payment', { state }));
  }
}

// MAWB number stock.
if (own('mawb.stock')) {
  button('mawb.stock', 'action_mark_locked', setter('mawb.stock', { state: 'locked' }));
  button('mawb.stock', 'action_mark_draft', setter('mawb.stock', { state: 'draft' }));
  button('mawb.stock', 'action_save_mawb_stock', async () => true);
}

// Vendor invoice requests: approve, or reject with a reason.
if (own('vendor.invoice.request')) {
  button('vendor.invoice.request', 'action_approve', setter('vendor.invoice.request', { status: 'approved' }));
  button('vendor.invoice.request', 'action_open_reject_wizard', async () => input('Reject Request', 'cf_reject', { kind: 'text', label: 'Reject Reason' }));
  button('vendor.invoice.request', 'cf_reject', async (ids, kw, ctx) => {
    if (!String(kw.value || '').trim()) throw err(422, 'Enter the reject reason.');
    return orm().write('vendor.invoice.request', ids, { status: 'rejected', reject_reason: String(kw.value).trim() }, ctx);
  });
}

// Picking a location fills its country (origin_un_location_id ->
// origin_country_id...): the port pickers' domains filter on it.
hook('onchange', async (m, values) => {
  const all = R.fieldsOf(m) || {};
  const out = {};
  for (const [k, f] of Object.entries(all)) {
    if (f.type !== 'many2one' || f.relation !== 'freight.un.location' || !values[k]) continue;
    const c = k.replace(/_(un_)?location_id$/, '_country_id');
    if (c === k || !all[c] || all[c].relation !== 'res.country' || all[c].related) continue;
    const loc = await M('freight.un.location').findByPk(Array.isArray(values[k]) ? values[k][0] : values[k], { attributes: ['country_id'], raw: true });
    if (loc && loc.country_id) out[c] = Number(loc.country_id);
  }
  return out;
});

// Numbering, roll-ups, quote and consolidation flow, save checks, reports
// (Update Exchange Rate on charges, company-scoped, lives there too).
require('./dpw-ops');
// Tracking, consolidation helpers, quote tools, documents, previews, CRM.
require('./dpw-actions');
require('./dpw-reports');
require('./dpw-etl');

// Window actions that the instance's buttons open (type="action") but that no
// menu leads to, read from the instance on 2026-12-17.
for (const a of require('../odoo-instances/dpw/dpw-extra-actions.json')) {
  if (!R.U.actions.some((x) => x.id === a.id)) R.U.actions.push(a);
}
