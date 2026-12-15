// Workflow buttons of the DP World clone that need no upstream wizard:
// Change Status, PDC cheque marks, MAWB stock lock, vendor invoice request
// approval, and refreshing a charge's exchange rate.
// ponytail: Change Status picks the new state directly; the instance's own
// status wizard (reason, remarks) replaces it once its wizards are extracted.
const { Op } = require('sequelize');
const R = require('./registry');
const { button } = require('./methods');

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

// Charges: take today's rate of the charge currency into company currency.
for (const m of ['house.shipment.charge.revenue', 'house.shipment.charge.cost', 'service.job.charge.revenue', 'service.job.charge.cost', 'master.shipment.charge.cost']) {
  if (!own(m)) continue;
  button(m, 'action_update_exchange_rate', async (ids) => {
    const company = await M('res.company').findOne({ order: [['id', 'ASC']], raw: true });
    for (const c of await M(m).findAll({ where: { id: { [Op.in]: ids } }, raw: true })) {
      const cur = String(c.amount_currency_id || c.currency_id || '');
      let conv = 1;
      if (company && cur && cur !== String(company.currency_id)) {
        const rate = M('res.currency.rate') && await M('res.currency.rate').findOne({ where: { currency_id: cur, name: { [Op.lte]: new Date().toISOString().slice(0, 10) } }, order: [['name', 'DESC']], raw: true });
        if (!rate || !(Number(rate.rate) > 0)) {
          const row = M('res.currency') ? await M('res.currency').findByPk(cur, { raw: true }) : null;
          throw err(422, `No exchange rate for ${row ? row.name : 'the charge currency'}. Add one under Accounting > Configuration > Currencies.`);
        }
        conv = 1 / Number(rate.rate);
      }
      const qty = Number(c.quantity) || 0;
      const total = qty * (Number(c.amount_rate) || 0);
      await M(m).update({ amount_conversion_rate: conv, total_currency_amount: total, total_amount: Math.round(total * conv * 100) / 100 }, { where: { id: c.id } });
    }
    return true;
  });
}
