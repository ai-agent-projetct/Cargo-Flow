// The steps that tie the event logistics documents into one business flow:
// vendor rate requests and their approval, re-export jobs, expected against
// actual amounts per job, closing a job with its open points reviewed, the
// audit log, the portal lists of customers and vendors, and stat buttons
// whose target the generic resolver (smart.js) cannot tell from the names.
const { Op } = require('sequelize');
const R = require('./registry');
const {
  button, hook, BUTTONS, MENU_REPORTS, nextNumber,
} = require('./methods');
const { registerCompute } = require('./orm');
const mailer = require('./mailer');
const {
  row, rows, act, rateOf, err, HM, MM, QM, QL, OPP,
} = require('./dpw-ops');
const gaps = require('./dpw-gaps');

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
const keyOf = (id) => (/^\d+$/.test(String(id)) ? Number(id) : id);
const namesOf = async (m, ids) => new Map((await orm().nameGet(m, [...new Set(ids.map(S).filter(Boolean))].map(keyOf))).map(([id, x]) => [String(id), x]));
const nameOf = async (m, id) => (S(id) ? (await namesOf(m, [id])).get(S(id)) || '' : '');
const open = (model, name, domain, context = {}) => ({ type: 'ir.actions.act_window', id: `m:${model}`, name, res_model: model, views: [[false, 'list'], [false, 'form']], domain, context });
const stateLabel = (m, k) => ((F(m).state || {}).selection || []).reduce((s, [a, b]) => (a === k ? b : s), k || '');
const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const JOB = 'freight.service.job';
const RR = 'rate.request';
const RL = 'rate.request.line';

// ── Form changes ─────────────────────────────────────────────────────────────
const attr = (o) => JSON.stringify(o).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const editForm = (m, fn) => { const v = (R.viewsOf(m) || {}).form; if (v) v.arch = fn(v.arch); };
const btn = (label, name, invisible, cls = 'oe_highlight') => `<button string="${label}" name="${name}" type="object" class="${cls}" modifiers="${attr(invisible ? { invisible } : {})}"/>`;
/** Replace when a button already in the form is hidden. */
const showWhen = (m, name, invisible) => editForm(m, (a) => a.replace(/<button\b[^>]*>/g, (t) => (t.includes(`name="${name}"`)
  ? t.replace(/\s(invisible|attrs|modifiers)="[^"]*"/g, '').replace(/\s*(\/?)>$/, ` modifiers="${attr({ invisible })}"$1>`) : t)));
/** Fields the form needs to decide what to show. */
const carry = (m, names) => editForm(m, (a) => {
  const v = R.viewsOf(m).form;
  for (const k of names) if (F(m)[k]) v.fields[k] = F(m)[k];
  return a.replace(/<sheet\b[^>]*>/, (t) => t + names.filter((k) => !a.includes(`name="${k}"`)).map((k) => `<field name="${k}" modifiers="${attr({ invisible: true, readonly: true })}"/>`).join(''));
});
const before = (m, name, extra) => editForm(m, (a) => a.replace(new RegExp(`<button\\b[^>]*name="${name}"`), (t) => extra + t));

// ── Rate requests ────────────────────────────────────────────────────────────
const OPEN_RATE = ['pending', 'renegotiate_pending'];
const IN = ['submitted', 'renegotiate_submitted', 'renegotiate_rejected'];
const rateUrl = async (r) => {
  let t = r.access_token;
  if (!t) { t = gaps.token(); await M(RR).update({ access_token: t }, { where: { id: r.id } }); }
  return `${gaps.site()}/vendor/rate/${t}`;
};
// A request made on an opportunity has no quote yet: its route and cargo come
// from the opportunity.
for (const k of ['transport_mode_id', 'shipment_type_id', 'cargo_type_id', 'port_of_loading_id', 'port_of_discharge_id', 'shipment_due_date']) {
  registerCompute(RR, k, async (r) => {
    const q = await row(QM, r.quote_id);
    const o = await row(OPP, r.opportunity_id);
    const v = S((q || {})[k]) || S((o || {})[k]);
    if (!v) return false;
    return F(RR)[k].type === 'many2one' ? [keyOf(v), await nameOf(F(RR)[k].relation, v)] : v;
  });
}
registerCompute(QM, 'rate_count', async (q) => M(RR).count({ where: { quote_id: String(q.id) } }));
registerCompute(OPP, 'rate_count', async (o) => M(RR).count({ where: { opportunity_id: String(o.id) } }));
const rateTotal = async (id) => {
  const lines = await rows(RL, { rate_id: String(id) });
  for (const l of lines) { const t = r2(n(l.quantity) * n(l.buy_rate)); if (t !== n(l.line_total)) await M(RL).update({ line_total: t }, { where: { id: l.id } }); }
  const total = r2(lines.reduce((s, l) => s + n(l.quantity) * n(l.buy_rate), 0));
  await M(RR).update({ rate_total: total }, { where: { id } });
  return total;
};
hook('beforeWrite', async (m, ids, v) => { if (m === RL) for (const k of ['buy_rate', 'counter_rate', 'quantity']) if (k in v && (!(Number(v[k]) >= 0) || v[k] === '')) throw err(422, 'Enter a rate of 0 or more.'); return v; });
hook('afterWrite', async (m, ids, v) => {
  if (m !== RL || !['buy_rate', 'quantity'].some((k) => k in (v || {}))) return;
  for (const id of new Set((await M(RL).findAll({ where: { id: { [Op.in]: ids } }, attributes: ['rate_id'], raw: true })).map((x) => x.rate_id).filter(Boolean))) await rateTotal(id);
});
const quoteRates = async (r, state) => { if (S(r.quote_id)) await M(QM).update({ quote_rate_request_state: state }, { where: { id: r.quote_id } }); };

const vendorDomain = async () => {
  const types = (await M('res.partner.type').findAll({ attributes: ['id', 'name'], raw: true })).filter((t) => /agent|vendor|transporter|carrier|supplier/i.test(t.name || '')).map((t) => Number(t.id));
  return types.length ? [['category_ids', 'in', types]] : [];
};
const SOURCE = { [QM]: 'quote_id', [OPP]: 'opportunity_id' };
const makeRequests = async (m, rec, products, ctx) => {
  const vendors = list(rec.agent_ids).map(String);
  const quoted = m === QM ? await rows(QL, { quotation_id: String(rec.id) }) : [];
  const basis = await M('freight.measurement.basis').findOne({ where: { name: 'Shipment' }, raw: true });
  const lines = quoted.length
    ? quoted.map((l) => ({ product_id: S(l.product_id), charge_description: l.service_name, measurement_basis_id: S(l.measurement_basis_id), quantity: n(l.quantity) || 1, source_quote_line_id: l.id }))
    : await Promise.all(products.map(async (p) => ({ product_id: Number(p), charge_description: await nameOf('product.product', p), measurement_basis_id: basis && basis.id, quantity: 1 })));
  const co = await require('./accounting').company(S(rec.company_id));
  const currency = S(rec.currency_id) || (co && S(co.currency_id));
  const made = [];
  for (const v of vendors) {
    const busy = await M(RR).findOne({ where: { [SOURCE[m]]: String(rec.id), agent_id: v, vendor_rate_status: { [Op.in]: OPEN_RATE }, quote_status: { [Op.ne]: 'cancel' } }, raw: true });
    if (busy) continue;
    const p = (await require('./partner').read([v]))[0];
    if (!p) throw err(422, 'Choose vendors from the list.');
    made.push(await orm().create(RR, only(RR, {
      name: await nextNumber(RR, 'name', `RR/${orm().today().slice(0, 4)}/`, 5), agent_id: v, email: p.email || false, quote_id: m === QM ? rec.id : false, opportunity_id: m === QM ? S(rec.opportunity_id) || false : rec.id,
      company_id: S(rec.company_id), currency_id: currency, request_date: orm().today(), requested_by: ctx.uid || false, quote_status: 'draft', vendor_rate_status: 'pending', rate_request_to: 'vendor', access_token: gaps.token(),
      rate_line_ids: lines.map((l) => [0, 0, { ...l, rate_agent_id: v, currency_id: currency, rate_received_by: 'email', source: 'manual', active: true }]),
    }), ctx));
  }
  if (!made.length) throw err(422, 'These vendors already have an open rate request here.');
  if (m === QM) await M(QM).update({ quote_rate_request_state: 'vendor_rate_requested' }, { where: { id: rec.id } });
  return open(RR, 'Rate Requests', [[SOURCE[m], '=', rec.id]]);
};
for (const m of [QM, OPP]) {
  const get = async (ids) => {
    const r = await row(m, ids[0]);
    if (!r) throw err(404, 'Save the record first.');
    if (m === QM && !['draft', 'renegotiate', 'pricing_approval'].includes(r.state)) throw err(422, 'Rates are requested while the quote is a draft or renegotiated.');
    return r;
  };
  button(m, 'action_rate_request', async (ids) => { await get(ids); return ask('Request rates from vendors', 'cf_rate_vendors', { kind: 'records', model: 'res.partner', domain: await vendorDomain(), label: 'Vendors' }); });
  button(m, 'cf_rate_vendors', async (ids, kw, ctx) => {
    const r = await get(ids);
    const picked = [...new Set((Array.isArray(kw.value) ? kw.value : []).map(String))];
    if (!picked.length) throw err(422, 'Choose at least one vendor.');
    if ((await require('./partner').read(picked)).length !== picked.length) throw err(422, 'Choose vendors from the list.');
    await orm().write(m, [r.id], { agent_ids: [[6, 0, picked]] }, ctx);
    if (m === QM && await M(QL).count({ where: { quotation_id: String(r.id) } })) return makeRequests(m, await row(m, r.id), [], ctx);
    return ask('Charges to be quoted', 'cf_rate_charges', { kind: 'records', model: 'product.product', domain: [], label: 'Charges' });
  });
  button(m, 'cf_rate_charges', async (ids, kw, ctx) => {
    const picked = (Array.isArray(kw.value) ? kw.value : []).map(Number).filter(Boolean);
    if (!picked.length) throw err(422, 'Choose at least one charge.');
    return makeRequests(m, await get(ids), picked, ctx);
  });
}
button(OPP, 'action_rate_request_summary', async (ids) => ({ type: 'cf.report', kind: 'rate_summary', params: { res_id: ids[0], source: 'opportunity' } }));
button(OPP, 'action_open_rate_requests', async (ids) => open(RR, 'Rate Requests', [['opportunity_id', '=', ids[0]]]));

const request = async (id, states, what) => {
  const r = await row(RR, id);
  if (!r) throw err(404, 'Rate request not found');
  if (r.quote_status === 'cancel') throw err(422, 'This rate request is cancelled.');
  if (states && !states.includes(r.vendor_rate_status)) throw err(422, what);
  return r;
};
button(RR, 'cf_send_rate_link', async (ids, kw, ctx) => {
  const r = await request(ids[0], OPEN_RATE, 'The vendor has already answered this request.');
  if (kw.value === undefined) return ask('Send the rate request to the vendor', 'cf_send_rate_link', { kind: 'text', label: 'Send to (e-mail addresses, comma separated)', value: r.email || '' });
  const to = mailer.addresses(kw.value);
  await gaps.sendTemplate('rate_request', { to: to.join(','), vars: { name: await nameOf('res.partner', r.agent_id), company: await gaps.companyName(r.company_id), reference: r.name, url: await rateUrl(r) } });
  await gaps.log(RR, r.id, `Rate request sent to ${to.join(', ')}`, ctx);
  return notify(`Sent to ${to.join(', ')}.`);
});
const received = async (r, by) => {
  const status = r.vendor_rate_status === 'renegotiate_pending' ? 'renegotiate_submitted' : 'submitted';
  // Counts once, also when two answers arrive together.
  const [done] = await M(RR).update({ vendor_rate_status: status, submitted_on: now() }, { where: { id: r.id, vendor_rate_status: r.vendor_rate_status } });
  if (!done) throw err(409, 'This request was already answered.');
  await M(RL).update({ rate_submitted_on: now(), rate_received_by: by }, { where: { rate_id: String(r.id) } });
  await rateTotal(r.id);
  await quoteRates(r, status === 'submitted' ? 'vendor_rate_submitted' : 'vendor_rate_renegotiate_submitted');
};
button(RR, 'cf_rates_received', async (ids, kw, ctx) => {
  const r = await request(ids[0], OPEN_RATE, 'The rates of this request are already in.');
  if (!(await rows(RL, { rate_id: String(r.id) })).some((l) => n(l.buy_rate) > 0)) throw err(422, 'Enter the cost rate of at least one charge first.');
  await received(r, 'manual');
  await gaps.log(RR, r.id, 'Rates entered by hand', ctx);
  return true;
});
button(RR, 'cf_renegotiate', async (ids, kw, ctx) => {
  const r = await request(ids[0], IN, 'Renegotiate once the vendor has sent rates.');
  if (r.is_rate_selected) throw err(422, 'This rate is already in use.');
  const lines = await rows(RL, { rate_id: String(r.id) });
  if (!lines.some((l) => n(l.counter_rate) > 0)) throw err(422, 'Enter a counter rate on at least one charge first.');
  await orm().write(RR, [r.id], { is_renegotiate: true, renegotiate_status: 'pending', vendor_rate_status: 'renegotiate_pending', quote_status: 'renegotiate' }, ctx);
  await M(RR).update({ vendor_draft: null }, { where: { id: r.id } });
  await quoteRates(r, 'vendor_rate_renegotiate_requested');
  return true;
});
button(RR, 'cf_cancel_rate', async (ids, kw, ctx) => {
  const r = await request(ids[0]);
  if (r.is_rate_selected) throw err(422, 'This rate is in use and cannot be cancelled.');
  await orm().write(RR, [r.id], { quote_status: 'cancel' }, ctx);
  if (S(r.quote_id) && !(await M(RR).count({ where: { quote_id: r.quote_id, quote_status: { [Op.ne]: 'cancel' } } }))) { const q = await row(QM, r.quote_id); if (q) await quoteRates(r, q.state); }
  return true;
});
// The chosen vendor's rates become the cost side of the quote.
const applyRate = async (r, quoteId, ctx) => {
  const q = await row(QM, quoteId);
  const rate = await rateOf(r.currency_id, S(q.company_id));
  if (!rate) throw err(422, 'No exchange rate for the currency of this rate request.');
  for (const l of await rows(RL, { rate_id: String(r.id) })) {
    const cost = { cost_amount_rate: n(l.buy_rate), cost_currency_id: S(r.currency_id), cost_conversion_rate: rate, creditor_partner_id: S(r.agent_id), rate_request_line_id: l.id };
    const own = S(l.source_quote_line_id) && await row(QL, l.source_quote_line_id);
    if (own && String(own.quotation_id) === String(q.id)) { await orm().write(QL, [own.id], cost, ctx); continue; }
    const p = await row('product.product', l.product_id);
    const cur = S(q.currency_id) || S(r.currency_id);
    const made = await orm().create(QL, only(QL, { ...cost, quotation_id: q.id, product_id: S(l.product_id), service_name: l.charge_description || await nameOf('product.product', l.product_id), quantity: n(l.quantity) || 1, uom_id: (p && S(p.uom_id)) || 1, measurement_basis_id: S(l.measurement_basis_id), sell_currency_id: cur, sell_conversion_rate: (await rateOf(cur, S(q.company_id))) || 1, sell_amount_rate: 0, company_id: S(q.company_id) }), ctx);
    if (!S(l.source_quote_line_id)) await M(RL).update({ source_quote_line_id: String(made) }, { where: { id: l.id } });
  }
};
button(RR, 'cf_select_rate', async (ids, kw, ctx) => {
  const r = await request(ids[0], IN, 'The vendor has not sent rates yet.');
  const q = S(r.quote_id) && await row(QM, r.quote_id);
  if (q && !['draft', 'renegotiate', 'pricing_approval'].includes(q.state)) throw err(422, 'The quote is no longer a draft: its costs cannot change.');
  if (q) await applyRate(r, q.id, ctx);
  const same = q ? { quote_id: r.quote_id } : { opportunity_id: r.opportunity_id };
  await M(RR).update({ is_rate_selected: false }, { where: same });
  await orm().write(RR, [r.id], { is_rate_selected: true, quote_status: 'done', ...(r.is_renegotiate ? { renegotiate_status: r.vendor_rate_status === 'renegotiate_rejected' ? 'rejected' : 'accepted' } : {}) }, ctx);
  if (q) { await M(QM).update({ current_rate_request_id: String(r.id), quote_rate_request_state: q.state }, { where: { id: q.id } }); await gaps.log(QM, q.id, `Costs taken from ${r.name}, ${await nameOf('res.partner', r.agent_id)}`, ctx); }
  if (S(r.opportunity_id)) await M(OPP).update({ current_rate_request_id: String(r.id), pricing_state: null, rate_request_approved: false }, { where: { id: r.opportunity_id } });
  return q ? act(QM, q.id, { name: 'Quotation' }) : act(OPP, Number(r.opportunity_id), { name: 'Opportunity' });
});
// A quote made from an opportunity starts with the rate chosen there.
hook('afterWrite', async (m, ids, v, ctx, created) => {
  if (m !== QM || !created) return;
  for (const id of ids) {
    const q = await row(QM, id);
    const o = q && S(q.opportunity_id) && await row(OPP, q.opportunity_id);
    const r = o && S(o.current_rate_request_id) && await row(RR, o.current_rate_request_id);
    if (!r || !r.is_rate_selected || S(r.quote_id) || await M(QL).count({ where: { quotation_id: String(id) } })) continue;
    await applyRate(r, id, ctx);
    await M(RR).update({ quote_id: String(id) }, { where: { id: r.id } });
    await M(QM).update({ current_rate_request_id: String(r.id) }, { where: { id } });
  }
});
button(RR, 'action_view_documents', async (ids, kw, ctx) => {
  const files = await require('./chatter').call('ir.attachment', 'search_read', [[['res_model', '=', RR], ['res_id', '=', ids[0]]]], { fields: ['name', 'mimetype', 'datas'] }, ctx, async () => true);
  const got = (Array.isArray(files) ? files : files.records || []).filter((f) => f.datas);
  if (!got.length) return notify('No document is attached to this rate request.');
  return { type: 'cf.downloads', files: got.map((f) => ({ filename: f.name, mime: f.mimetype || 'application/octet-stream', content: f.datas, encoding: 'base64' })) };
});

// Pricing approval: the chosen rates of an opportunity, or the costs and
// margin of a quote, before it goes on.
button(OPP, 'send_rate_request_for_approval', async (ids, kw, ctx) => {
  const o = await row(OPP, ids[0]);
  if (!o || !S(o.current_rate_request_id)) throw err(422, 'Choose a vendor rate first (Rate Requests > Use This Rate).');
  if (o.pricing_state === 'pending') throw err(422, 'This is already waiting for approval.');
  return orm().write(OPP, ids, { pricing_state: 'pending', rate_request_approved: false }, ctx);
});
button(QM, 'cf_send_pricing', async (ids, kw, ctx) => {
  const q = await row(QM, ids[0]);
  if (!q || !['draft', 'renegotiate'].includes(q.state)) throw err(422, 'Only a draft quote goes to pricing approval.');
  if (!(await M(QL).count({ where: { quotation_id: String(q.id) } }))) throw err(422, 'Add at least one charge line first.');
  return orm().write(QM, ids, { state: 'pricing_approval' }, ctx);
});
const pricingOf = async (m, id) => {
  const r = await row(m, id);
  if (!r || (m === QM ? r.state !== 'pricing_approval' : r.pricing_state !== 'pending')) throw err(422, 'Nothing is waiting for pricing approval here.');
  return r;
};
for (const m of [QM, OPP]) {
  button(m, 'cf_approve_pricing', async (ids, kw, ctx) => {
    for (const id of ids) {
      await pricingOf(m, id);
      await orm().write(m, [id], m === QM ? { state: 'draft', approving_user_id: ctx.uid || false } : { pricing_state: 'approved', rate_request_approved: true, rate_approver: ctx.uid || false }, ctx);
      await gaps.log(m, id, 'Pricing approved', ctx);
    }
    return true;
  });
  button(m, 'cf_reject_pricing', async (ids, kw, ctx) => {
    await pricingOf(m, ids[0]);
    if (kw.value === undefined) return ask('Reject Pricing', 'cf_reject_pricing', { kind: 'text', label: 'Reason' });
    const reason = String(kw.value).trim();
    if (!reason) throw err(422, 'Enter the reason.');
    await orm().write(m, [ids[0]], m === QM ? { state: 'renegotiate', approver_reject_reason: reason } : { pricing_state: 'rejected', rate_request_approved: false }, ctx);
    await gaps.log(m, ids[0], `Pricing rejected: ${reason}`, ctx);
    return true;
  });
}

// Forms.
const not = (f, states) => [[f, 'not in', states]];
showWhen(OPP, 'action_rate_request', [['id', '=', false]]);
showWhen(OPP, 'action_rate_request_summary', [['rate_count', '=', 0]]);
showWhen(OPP, 'action_open_rate_requests', [['rate_count', '=', 0]]);
showWhen(OPP, 'send_rate_request_for_approval', ['|', ['current_rate_request_id', '=', false], ['pricing_state', 'in', ['pending', 'approved']]]);
before(OPP, 'send_rate_request_for_approval', btn('Approve Pricing', 'cf_approve_pricing', [['pricing_state', '!=', 'pending']]) + btn('Reject Pricing', 'cf_reject_pricing', [['pricing_state', '!=', 'pending']], ''));
carry(OPP, ['current_rate_request_id', 'rate_count']);
if (F(OPP).pricing_state) editForm(OPP, (a) => { R.viewsOf(OPP).form.fields.pricing_state = F(OPP).pricing_state; return a.replace(/<field name="stage_id" widget="statusbar"/, (t) => `<span class="badge badge-pill badge-info align-self-center ml-2" modifiers="${attr({ invisible: [['pricing_state', '=', false]] })}">Pricing: <field name="pricing_state" modifiers="${attr({ readonly: true })}"/></span>${t}`); });
showWhen(QM, 'action_rate_request', ['|', ['id', '=', false], ['state', 'not in', ['draft', 'renegotiate', 'pricing_approval']]]);
before(QM, 'action_send_quote_internal_approval', btn('Send for Pricing Approval', 'cf_send_pricing', ['|', ['id', '=', false], ['state', 'not in', ['draft', 'renegotiate']]], '')
  + btn('Approve Pricing', 'cf_approve_pricing', [['state', '!=', 'pricing_approval']]) + btn('Reject Pricing', 'cf_reject_pricing', [['state', '!=', 'pricing_approval']], ''));
// Milestones are built from the route legs, so they do not wait for a sync with
// the tracking service.
for (const m of [HM, MM]) showWhen(m, 'action_update_milestones_for_shipment', ['|', ['id', '=', false], ['mode_type', 'not in', ['sea', 'air']]]);
const live = [['quote_status', 'in', ['done', 'cancel']]];
editForm(RR, (a) => {
  const v = R.viewsOf(RR).form;
  for (const k of ['vendor_rate_status', 'is_rate_selected', 'submitted_on', 'email']) v.fields[k] = F(RR)[k];
  return a.replace(/<sheet>/, `<header>${btn('Send Link by Email', 'cf_send_rate_link', ['|', ...live, ...not('vendor_rate_status', OPEN_RATE)])}${btn('Rates Received', 'cf_rates_received', ['|', ...live, ...not('vendor_rate_status', OPEN_RATE)], '')}${
    btn('Use This Rate', 'cf_select_rate', ['|', ...live, ...not('vendor_rate_status', IN)])}${btn('Renegotiate', 'cf_renegotiate', ['|', ...live, ...not('vendor_rate_status', IN)], '')}${btn('Cancel Request', 'cf_cancel_rate', live, '')
  }<field name="vendor_rate_status" widget="statusbar" modifiers="${attr({ readonly: true })}"/></header><sheet>`)
    .replace(/<field name="validity_date"/, `<field name="submitted_on" modifiers="${attr({ readonly: true })}"/><field name="email" modifiers="{}"/><field name="is_rate_selected" string="In Use" modifiers="${attr({ readonly: true })}"/><field name="validity_date"`);
});
// Rates that arrive by phone are typed in: the cost rate is open on the line.
{ const t = (R.viewsOf(RL) || {}).tree; if (t) t.arch = t.arch.replace(/<field name="buy_rate"[^>]*>/, '<field name="buy_rate" string="Cost Rate" modifiers="{}"/>'); }

// The vendor's page (token link).
gaps.publicApi['vendor-rate'] = {
  get: async (t) => {
    const r = await gaps.byToken(RR, t);
    const [rec] = await orm().read(RR, [r.id], ['transport_mode_id', 'cargo_type_id', 'port_of_loading_id', 'port_of_discharge_id', 'shipment_due_date', 'currency_id']);
    const lab = (v) => (Array.isArray(v) ? v[1] : v || '');
    const saved = JSON.parse(r.vendor_draft || '{}');
    const mine = new Map((saved.lines || []).map((l) => [String(l.id), l]));
    const basis = await namesOf('freight.measurement.basis', (await rows(RL, { rate_id: String(r.id) })).map((l) => l.measurement_basis_id));
    return {
      company: await gaps.companyName(r.company_id), vendor: await nameOf('res.partner', r.agent_id), request: r.name, open: r.quote_status !== 'cancel' && OPEN_RATE.includes(r.vendor_rate_status), renegotiate: r.vendor_rate_status === 'renegotiate_pending',
      mode: lab(rec.transport_mode_id), cargo: lab(rec.cargo_type_id), from: lab(rec.port_of_loading_id), to: lab(rec.port_of_discharge_id), due: lab(rec.shipment_due_date), currency: lab(rec.currency_id), validity_date: saved.validity_date || r.validity_date || '', saved: !!r.vendor_draft,
      lines: (await rows(RL, { rate_id: String(r.id) })).map((l) => ({ id: l.id, description: l.charge_description || '', basis: basis.get(S(l.measurement_basis_id)) || '', quantity: n(l.quantity), rate: n(l.buy_rate) || '', counter_rate: n(l.counter_rate) || null, remarks: l.remarks || '', ...(mine.get(String(l.id)) || {}) })),
    };
  },
  post: async (t, body) => {
    const r = await gaps.byToken(RR, t);
    if (r.quote_status === 'cancel' || !OPEN_RATE.includes(r.vendor_rate_status)) throw err(409, 'This request is closed.');
    if (body.decline === true && r.vendor_rate_status === 'renegotiate_pending') {
      const [done] = await M(RR).update({ vendor_rate_status: 'renegotiate_rejected', renegotiate_status: 'rejected', submitted_on: now(), vendor_draft: null }, { where: { id: r.id, vendor_rate_status: 'renegotiate_pending' } });
      if (!done) throw err(409, 'This request was already answered.');
      await quoteRates(r, 'vendor_rate_renegotiate_submitted');
      await gaps.log(RR, r.id, 'Vendor kept the first rates', { userName: 'Vendor' });
      return { status: 'renegotiate_rejected' };
    }
    // Saved to go on later: kept aside, so nobody here takes it for an answer.
    if (body.save === true) {
      const ids = new Set((await rows(RL, { rate_id: String(r.id) })).map((l) => String(l.id)));
      const lines = (Array.isArray(body.lines) ? body.lines : []).slice(0, 200).filter((l) => l && ids.has(String(l.id)))
        .map((l) => ({ id: Number(l.id), rate: Number(l.rate) >= 0 && l.rate !== '' && l.rate !== null ? Math.min(Number(l.rate), 1e9) : '', remarks: String(l.remarks || '').slice(0, 500) }));
      const until = /^\d{4}-\d\d-\d\d$/.test(String(body.validity_date || '')) ? body.validity_date : '';
      await M(RR).update({ vendor_draft: JSON.stringify({ validity_date: until, lines }) }, { where: { id: r.id } });
      return { status: 'saved' };
    }
    const date = String(body.validity_date || '');
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || Number.isNaN(Date.parse(date))) throw err(422, 'Enter until when the rates are valid.');
    if (date < orm().today()) throw err(422, 'The validity date is in the past.');
    const own = new Map((await rows(RL, { rate_id: String(r.id) })).map((l) => [String(l.id), l]));
    const put = [];
    for (const l of (Array.isArray(body.lines) ? body.lines : []).slice(0, 200)) {
      if (!own.has(String(l.id))) throw err(422, 'A line does not belong to this request.');
      if (l.rate === '' || l.rate === null || l.rate === undefined) continue;
      if (!(Number(l.rate) >= 0) || Number(l.rate) > 1e9) throw err(422, 'Enter a valid rate on each line.');
      put.push([Number(l.id), { buy_rate: Number(l.rate), remarks: String(l.remarks || '').trim().slice(0, 500) || null }]);
    }
    if (!put.some(([, v]) => v.buy_rate > 0)) throw err(422, 'Enter the rate of at least one charge.');
    await received(r, 'email');
    for (const [id, v] of put) await M(RL).update(v, { where: { id } });
    await M(RR).update({ validity_date: date, vendor_draft: null }, { where: { id: r.id } });
    const total = await rateTotal(r.id);
    await gaps.log(RR, r.id, `Vendor sent rates, total ${total.toFixed(2)}`, { userName: 'Vendor' });
    return { status: 'submitted' };
  },
};

// ── Expected against actual ──────────────────────────────────────────────────
// The charges of a job are what was agreed; the posted journal items linked to
// them are what was invoiced or billed (company currency, without VAT).
const SIDES = {
  [HM]: { fk: 'house_shipment_id', revenue: ['house.shipment.charge.revenue', 'house_shipment_charge_revenue_id'], cost: ['house.shipment.charge.cost', 'house_shipment_charge_cost_id'] },
  [MM]: { fk: 'master_shipment_id', revenue: ['master.shipment.charge.revenue', null], cost: ['master.shipment.charge.cost', 'master_shipment_charge_cost_id'] },
  [JOB]: { fk: 'service_job_id', revenue: ['service.job.charge.revenue', 'service_job_charge_revenue_id'], cost: ['service.job.charge.cost', 'service_job_charge_cost_id'] },
};
const billed = async (field, ids, sign) => {
  const out = new Map();
  if (!field || !ids.length) return out;
  for (const l of await M('account.move.line').findAll({ where: { [field]: { [Op.in]: ids.map(String) }, parent_state: { [Op.in]: ['posted', 'draft'] } }, attributes: [field, 'balance', 'parent_state'], raw: true })) {
    const k = String(l[field]);
    const v = out.get(k) || { posted: 0, draft: 0 };
    v[l.parent_state] += sign * n(l.balance);
    out.set(k, v);
  }
  return out;
};
const chargesOf = async (m, ids) => {
  const out = [];
  if (!ids.length) return out;
  const side = SIDES[m];
  for (const [kind, sign] of [['revenue', -1], ['cost', 1]]) {
    const [cm, field] = side[kind];
    let cs = await M(cm).findAll({ where: { [side.fk]: { [Op.in]: ids.map(String) } }, order: [['id', 'ASC']], raw: true });
    const link = `master_shipment_${kind}_charge_id`;
    if (m === MM && cs.length) {
      // Master charges passed on to the houses are counted there.
      const passed = new Set((await M(`house.shipment.charge.${kind}`).findAll({ where: { [link]: { [Op.in]: cs.map((c) => String(c.id)) } }, attributes: [link], raw: true })).map((x) => String(x[link])));
      cs = cs.filter((c) => !passed.has(String(c.id)));
    }
    const got = await billed(field, cs.map((c) => c.id), sign);
    // A house's share of a cost billed on its master.
    const shared = m === HM && kind === 'cost' ? cs.filter((c) => S(c[link]) && !got.has(String(c.id))) : [];
    if (shared.length) {
      const parents = [...new Set(shared.map((c) => String(c[link])))];
      const bill = await billed('master_shipment_charge_cost_id', parents, 1);
      const all = await M(cm).findAll({ where: { [link]: { [Op.in]: parents } }, attributes: [link, 'total_amount'], raw: true });
      for (const c of shared) {
        const b = bill.get(String(c[link]));
        const whole = all.filter((x) => String(x[link]) === String(c[link])).reduce((s, x) => s + n(x.total_amount), 0);
        if (b && whole) got.set(String(c.id), { posted: b.posted * n(c.total_amount) / whole, draft: b.draft * n(c.total_amount) / whole });
      }
    }
    for (const c of cs) {
      const g = got.get(String(c.id)) || { posted: 0, draft: 0 };
      const expected = r2(c.total_amount); const actual = r2(g.posted); const diff = r2(expected - actual);
      const word = kind === 'revenue' ? 'invoice' : 'bill';
      const status = Math.abs(diff) <= 0.05 ? 'Matched' : r2(g.draft) ? `Draft ${word} not posted` : !actual ? (kind === 'revenue' ? 'Not invoiced' : 'Not billed') : `${diff > 0 ? 'Less' : 'More'} ${kind === 'revenue' ? 'invoiced' : 'billed'} than expected`;
      out.push({ owner: String(c[side.fk]), kind, product: c.product_id, label: c.charge_description, partner: c.partner_id, expected, actual, diff, status });
    }
  }
  return out;
};
const housesOf = (id) => M(HM).findAll({ where: { parent_id: String(id), state: { [Op.ne]: 'cancelled' } }, order: [['id', 'ASC']], raw: true });
const jobCharges = async (m, id) => (m === MM ? [...await chargesOf(HM, (await housesOf(id)).map((h) => h.id)), ...await chargesOf(MM, [id])] : chargesOf(m, [id]));
/** What still has to be looked at before a job is closed. */
const openPoints = async (m, id) => {
  const cs = await jobCharges(m, id);
  const out = cs.filter((c) => c.status !== 'Matched').map((c) => `${c.kind === 'revenue' ? 'Revenue' : 'Cost'} ${c.label || 'charge'}: ${c.status.toLowerCase()} (expected ${c.expected.toFixed(2)}, actual ${c.actual.toFixed(2)})`);
  if (!cs.length) out.push('No charge is entered on this job');
  const houses = m === MM ? await housesOf(id) : m === HM ? [{ id }] : [];
  if (m === MM) for (const h of houses) if (!['completed', 'job_close'].includes(h.state)) out.push(`House shipment ${h.booking_nomination_no || h.id} is ${stateLabel(HM, h.state)}`);
  if (houses.length) for (const v of await M('vendor.invoice.request').findAll({ where: { house_shipment_id: { [Op.in]: houses.map((h) => String(h.id)) }, status: { [Op.in]: ['pending', 'approval_pending'] } }, raw: true })) out.push(`Vendor bill request ${v.name || v.id}: ${v.status === 'pending' ? 'waiting for the vendor' : 'waiting for approval'}`);
  return out;
};
for (const m of [HM, MM, JOB]) {
  const setState = BUTTONS[m].cf_set_state;
  const close = async (ids, ctx, reason) => {
    for (const id of ids) {
      const points = await openPoints(m, id);
      if (points.length && !reason) throw err(422, 'Say why the job is closed with open points.');
      await orm().write(m, [id], { state: 'job_close' }, ctx);
      await gaps.log(m, id, points.length ? `Job closed with ${points.length} open point(s). Reason: ${reason}\n${points.join('\n')}` : 'Job closed: revenue and costs match the invoices and bills.', ctx);
    }
    return true;
  };
  button(m, 'cf_set_state', async (ids, kw, ctx) => {
    if (kw.value !== 'job_close') return setState(ids, kw, ctx);
    const points = [];
    for (const id of ids) points.push(...await openPoints(m, id));
    if (!points.length) return close(ids, ctx);
    return ask('Close job: open points', 'cf_close_job', { kind: 'text', message: points.slice(0, 30).join('\n') + (points.length > 30 ? `\nand ${points.length - 30} more` : ''), label: 'Close anyway because' });
  });
  button(m, 'cf_close_job', async (ids, kw, ctx) => close(ids, ctx, String(kw.value || '').trim().slice(0, 1000)));
  button(m, 'cf_reconciliation', async (ids) => ({ type: 'cf.report', kind: 'job_reconciliation', params: { res_id: ids[0], source: m === HM ? 'house' : m === MM ? 'master' : 'service' } }));
  before(m, 'action_change_status', btn('Reconciliation', 'cf_reconciliation', [['id', '=', false]], ''));
}

// ── Re-export ────────────────────────────────────────────────────────────────
// Goods that arrived on an import job and leave again: a new re-export job
// with the same cargo, the route turned to start where the import ended.
const REX = 're_export_source_id';
if (F(HM)[REX]) {
  showWhen(HM, 'action_gen_reexport_shipment', ['|', '|', ['id', '=', false], ['shipment_type_key', '!=', 'import'], ['state', 'in', ['created', 'cancelled']]]);
  registerCompute(HM, 'reexport_job_count', (h) => M(HM).count({ where: { [REX]: String(h.id) } }));
  registerCompute(HM, 'import_job_count', (h) => (S(h[REX]) ? 1 : 0));
  for (const [name, key] of [['action_open_re_export_job', 'import'], ['action_open_import_job', 're_export']]) showWhen(HM, name, [['shipment_type_key', '!=', key]]);
  button(HM, 'action_gen_reexport_shipment', async (ids, kw, ctx) => {
    const h = await row(HM, ids[0]);
    if (!h || h.shipment_type_key !== 'import') throw err(422, 'Only an import job can be re-exported.');
    if (['created', 'cancelled'].includes(h.state)) throw err(422, 'Confirm the import job first.');
    const made = await M(HM).findOne({ where: { [REX]: String(h.id), state: { [Op.ne]: 'cancelled' } }, raw: true });
    if (made) throw err(422, `This job is already re-exported as ${made.booking_nomination_no || made.id}.`);
    const type = await M('shipment.type').findOne({ where: { name: 'Re-Export' }, raw: true });
    const keep = ['client_id', 'client_address_id', 'company_id', 'transport_mode_id', 'cargo_type_id', 'service_mode_id', 'hbl_number_type', 'inco_term_id', 'commodity_id', 'is_hazardous', 'haz_un_number', 'haz_class_id', 'haz_remark', 'goods_description', 'sales_agent_id', 'team_id'];
    const vals = Object.fromEntries(keep.filter((k) => F(HM)[k] && S(h[k])).map((k) => [k, F(HM)[k].type === 'many2one' ? keyOf(h[k]) : h[k]]));
    const from = { origin_un_location_id: h.destination_un_location_id, origin_port_un_location_id: h.destination_port_un_location_id, shipper_id: h.consignee_id };
    for (const [k, v] of Object.entries(from)) if (F(HM)[k] && S(v)) vals[k] = keyOf(v);
    const skip = new Set(['id', 'shipment_id', 'name', 'create_uid', 'create_date', 'write_uid', 'write_date', '__last_update', 'display_name', 'x_display']);
    const PK = 'freight.house.shipment.package';
    const cargo = (await rows(PK, { shipment_id: String(h.id) })).map((p) => [0, 0, Object.fromEntries(Object.entries(p).filter(([k, v]) => F(PK)[k] && !skip.has(k) && !F(PK)[k].related && !['one2many', 'many2many'].includes(F(PK)[k].type) && v !== null).map(([k, v]) => [k, F(PK)[k].type === 'many2one' ? keyOf(v) : v]))]);
    const id = await orm().create(HM, { ...await orm().defaultGet(HM, null, ctx), ...vals, shipment_type_id: type ? type.id : 5, state: 'created', shipment_date: orm().today(), [REX]: h.id,
      package_ids: cargo.filter(([, , p]) => p.package_mode !== 'container'), container_ids: cargo.filter(([, , p]) => p.package_mode === 'container') }, ctx);
    await M(HM).update({ is_reexported: true }, { where: { id: h.id } });
    await gaps.log(HM, h.id, `Re-export job ${await nameOf(HM, id)} created`, ctx);
    return act(HM, id, { name: 'House Shipment' });
  });
  button(HM, 'action_open_re_export_job', async (ids) => open(HM, 'Re-Export Jobs', [[REX, '=', ids[0]]]));
  button(HM, 'action_open_import_job', async (ids) => { const h = await row(HM, ids[0]); return open(HM, 'Import Job', [['id', 'in', S(h[REX]) ? [Number(h[REX])] : []]]); });
}

// ── Links between documents ──────────────────────────────────────────────────
button(QM, 'action_open_direct_shipments', async (ids) => open(HM, 'Direct Shipments', [['shipment_quote_id', '=', ids[0]], ['is_direct_shipment', '=', true]]));
button('crm.prospect', 'action_open_prospect_lead', async (ids) => open('crm.prospect.lead', 'Leads', [['prospect_id', '=', ids[0]]], { default_prospect_id: ids[0] }));
button('crm.prospect.lead', 'action_open_opportunity', async (ids) => open(OPP, 'Opportunities', [['lead_id', '=', ids[0]]], { default_lead_id: ids[0] }));
button('partner.onboarding', 'action_open_onboarding_form', async (ids) => { const r = await row('partner.onboarding', ids[0]); return { type: 'cf.url', url: gaps.onboardingUrl(r), newTab: true }; });
button(MM, 'action_open_proforma_invoices', async (ids) => open('pro.forma.invoice', 'Pro Forma Invoices', [['house_shipment_id', 'in', (await housesOf(ids[0])).map((h) => h.id)]]));
const MOVE = 'account.move';
const reversals = (title, type) => async (ids) => open(MOVE, title, [['reversed_entry_id', '=', ids[0]], ['move_type', '=', type]]);
const original = (title) => async (ids) => { const r = await row(MOVE, ids[0]); return open(MOVE, title, [['id', 'in', r && S(r.reversed_entry_id) ? [Number(r.reversed_entry_id)] : []]]); };
button(MOVE, 'action_open_credit_notes', reversals('Credit Notes', 'out_refund'));
button(MOVE, 'action_open_debit_notes', reversals('Debit Notes', 'in_refund'));
button(MOVE, 'action_open_invoices', original('Invoices'));
button(MOVE, 'action_open_bills', original('Bills'));

// ── Reports ──────────────────────────────────────────────────────────────────
const { KINDS } = require('./finreports');
const text = (label) => ({ label, type: 'text' });
const money = (label) => ({ label, type: 'money' });
const sum = (xs, k) => r2(xs.reduce((s, x) => s + x[k], 0));
const SOURCES = { house: HM, master: MM, service: JOB };
KINDS.job_reconciliation = {
  model: 'charge.line',
  run: async ({ q }) => {
    const m = SOURCES[q.source] || HM;
    const rec = await row(m, Number(q.res_id) || 0);
    if (!rec) throw err(404, 'Job not found');
    const cs = await jobCharges(m, rec.id);
    const who = await namesOf('res.partner', cs.map((c) => c.partner));
    const out = [];
    const total = {};
    for (const [kind, label] of [['revenue', 'Revenue: expected against invoiced'], ['cost', 'Cost: expected against billed']]) {
      const mine = cs.filter((c) => c.kind === kind);
      total[kind] = [sum(mine, 'expected'), sum(mine, 'actual')];
      out.push({ cells: [label, '', total[kind][0], total[kind][1], r2(total[kind][0] - total[kind][1]), ''], bold: true });
      for (const c of mine) out.push({ cells: [c.label || '', who.get(S(c.partner)) || '', c.expected, c.actual, c.diff, c.status] });
    }
    const p = [r2(total.revenue[0] - total.cost[0]), r2(total.revenue[1] - total.cost[1])];
    const pct = (a, b) => (b ? `${r2(a / b * 100).toFixed(2)} %` : '-');
    out.push({ cells: ['Profit', `Margin ${pct(p[0], total.revenue[0])} expected, ${pct(p[1], total.revenue[1])} actual`, p[0], p[1], r2(p[0] - p[1]), ''], bold: true, total: true });
    for (const x of await openPoints(m, rec.id)) out.push({ cells: ['Open point', x, '', '', '', ''] });
    return { title: `Reconciliation - ${rec.booking_nomination_no || rec.name || `#${rec.id}`}`, noPeriod: true, empty: 'No charge on this job yet.', columns: [text('Charge'), text('Customer / Vendor'), money('Expected'), money('Actual'), money('Difference'), text('Status')], rows: out };
  },
};
KINDS.reconciliation = {
  model: 'charge.line',
  run: async ({ from, to }) => {
    const hs = await M(HM).findAll({ where: { state: { [Op.ne]: 'cancelled' }, shipment_date: { [Op.gte]: from, [Op.lte]: `${to} 23:59:59` } }, attributes: ['id', 'booking_nomination_no', 'client_id', 'state'], order: [['id', 'DESC']], raw: true });
    const by = new Map();
    for (const c of await chargesOf(HM, hs.map((h) => h.id))) { if (!by.has(c.owner)) by.set(c.owner, []); by.get(c.owner).push(c); }
    const who = await namesOf('res.partner', hs.map((h) => h.client_id));
    const line = (label, customer, state, cs, more = {}) => {
      const [er, ar, ec, ac] = [['revenue', 'expected'], ['revenue', 'actual'], ['cost', 'expected'], ['cost', 'actual']].map(([k, f]) => sum(cs.filter((c) => c.kind === k), f));
      return { cells: [label, customer, state, er, ar, ec, ac, r2(er - ec), r2(ar - ac), cs.filter((c) => c.status !== 'Matched').length ? 'Open' : 'Matched'], ...more };
    };
    const out = hs.filter((h) => by.has(String(h.id))).map((h) => line(h.booking_nomination_no || `#${h.id}`, who.get(S(h.client_id)) || '', stateLabel(HM, h.state), by.get(String(h.id)), { open: { model: HM, res_id: h.id } }));
    if (out.length) out.push(line('Total', '', '', [...by.values()].flat(), { bold: true, total: true }));
    return { title: 'Job Reconciliation', noPosted: true, empty: 'No job with charges in this period.', columns: [text('Job'), text('Customer'), text('Status'), money('Expected Revenue'), money('Invoiced'), money('Expected Cost'), money('Billed'), money('Expected Profit'), money('Actual Profit'), text('Result')], rows: out };
  },
};
KINDS.rate_summary = {
  model: RR,
  run: async ({ q }) => {
    const rs = await M(RR).findAll({ where: { [q.source === 'quote' ? 'quote_id' : 'opportunity_id']: String(Number(q.res_id) || 0), quote_status: { [Op.ne]: 'cancel' } }, order: [['id', 'ASC']], raw: true });
    const who = await namesOf('res.partner', rs.map((r) => r.agent_id));
    const cur = await namesOf('res.currency', rs.map((r) => r.currency_id));
    const st = Object.fromEntries(F(RR).vendor_rate_status.selection);
    const all = rs.length ? await M(RL).findAll({ where: { rate_id: { [Op.in]: rs.map((r) => String(r.id)) } }, raw: true }) : [];
    return {
      title: 'Rate Request Summary', noPeriod: true, empty: 'No rate request yet.', columns: [text('Vendor / Charge'), text('Status'), text('Currency'), text('Valid Until'), money('Rate'), money('Total')],
      rows: rs.map((r) => ({ cells: [`${who.get(S(r.agent_id)) || ''} (${r.name})${r.is_rate_selected ? ' - in use' : ''}`, st[r.vendor_rate_status] || '', cur.get(S(r.currency_id)) || '', r.validity_date || '', '', r2(r.rate_total)], bold: !!r.is_rate_selected, open: { model: RR, res_id: r.id },
        children: all.filter((l) => String(l.rate_id) === String(r.id)).map((l) => ({ cells: [l.charge_description || '', l.remarks || '', '', '', n(l.buy_rate), r2(l.line_total)] })) })),
    };
  },
};
KINDS.audit_log = {
  model: 'audit.log',
  run: async ({ from, to }) => {
    const Msg = R.OgRef.sequelize.models.DwMailMessage;
    const found = await Msg.findAll({ where: { message_type: { [Op.ne]: 'email' }, date: { [Op.gte]: new Date(`${from}T00:00:00Z`), [Op.lte]: new Date(`${to}T23:59:59Z`) } }, order: [['date', 'DESC'], ['id', 'DESC']], limit: 1000, raw: true });
    const byModel = new Map();
    for (const x of found) { if (!byModel.has(x.model)) byModel.set(x.model, []); byModel.get(x.model).push(x.res_id); }
    const names = new Map();
    for (const [m, ids] of byModel) if (R.isOwn(m)) names.set(m, await namesOf(m, ids).catch(() => new Map()));
    // The screen's own name for a document, not its technical one.
    const title = (m) => (m === MOVE ? 'Invoice / Bill' : ((Object.values(R.U.actions).find((a) => a.res_model === m && a.name) || {}).name || (R.U.models[m] || {}).description || m));
    const plain = (s) => String(s || '').replace(/<[^>]+>/g, ' ').trim();
    return {
      title: 'Audit Log', noPosted: true, empty: 'No change in this period.', columns: [text('Date'), text('User'), text('Document'), text('Record'), text('Change')],
      rows: found.map((x) => ({ cells: [new Date(x.date).toISOString().slice(0, 16).replace('T', ' '), x.author_name || 'System', title(x.model), (names.get(x.model) || new Map()).get(String(x.res_id)) || `#${x.res_id}`,
        list(x.tracking).map((c) => `${c.label}: ${plain(c.old) || '(empty)'} > ${plain(c.new) || '(empty)'}`).join('; ') || plain(x.body)], open: { model: x.model, res_id: x.res_id } })),
    };
  },
};
for (const [id, parent, name, kind] of [[90001, 'Operations/Reporting', 'Job Reconciliation', 'reconciliation'], [90002, 'Administration', 'Audit Log', 'audit_log']]) {
  const p = R.U.menus.find((x) => x.complete_name === parent);
  const path = `${parent}/${name}`;
  if (p && !R.U.menus.some((x) => x.id === id)) R.U.menus.push({ id, complete_name: path, action: false, sequence: 900, parent_id: [p.id, parent], web_icon: false });
  MENU_REPORTS[path] = kind;
}

// ── Portal ───────────────────────────────────────────────────────────────────
// What a customer or vendor sees after signing in: their own records only, and
// only these columns (never costs, margins or other parties).
const portal = async (partnerId, can) => {
  const out = { partner: await nameOf('res.partner', partnerId) };
  const own = (field) => ({ [field]: String(partnerId) });
  const find = (m, where, order = 'id') => M(m).findAll({ where, order: [[order, 'DESC']], limit: 200, raw: true });
  const bills = async (types) => {
    const ms = await find(MOVE, { ...own('partner_id'), state: 'posted', move_type: { [Op.in]: types } });
    const cur = await namesOf('res.currency', ms.map((x) => x.currency_id));
    return ms.map((x) => ({ id: x.id, number: x.name, reference: x.ref || '', date: x.invoice_date || x.date, due: x.invoice_date_due || '', total: n(x.amount_total), open: n(x.amount_residual), currency: cur.get(S(x.currency_id)) || '', credit: /refund/.test(x.move_type) }));
  };
  if (can('portal.customer')) {
    const qs = await find(QM, { ...own('client_id'), state: { [Op.in]: ['sent', 'accept', 'reject', 'expire'] } });
    const hs = await find(HM, { ...own('client_id'), state: { [Op.ne]: 'cancelled' } });
    const ports = await namesOf('freight.port', [...qs.flatMap((x) => [x.port_of_loading_id, x.port_of_discharge_id])]);
    const lines = qs.length ? await M(QL).findAll({ where: { quotation_id: { [Op.in]: qs.map((x) => String(x.id)) } }, raw: true }) : [];
    const cur = await namesOf('res.currency', lines.map((l) => l.sell_currency_id));
    out.quotes = qs.map((x) => {
      const mine = lines.filter((l) => String(l.quotation_id) === String(x.id));
      const totals = {};
      for (const l of mine) { const c = cur.get(S(l.sell_currency_id)) || ''; totals[c] = r2((totals[c] || 0) + n(l.quantity) * n(l.sell_amount_rate)); }
      return { id: x.id, number: x.name, date: x.date, state: x.state, status: stateLabel(QM, x.state), from: ports.get(S(x.port_of_loading_id)) || '', to: ports.get(S(x.port_of_discharge_id)) || '', totals, lines: mine.map((l) => ({ description: l.service_name, quantity: n(l.quantity), rate: n(l.sell_amount_rate), currency: cur.get(S(l.sell_currency_id)) || '' })) };
    });
    const ref = async (k) => namesOf(F(HM)[k].relation, hs.map((h) => h[k]));
    const [pol, pod, mode] = [await ref('origin_port_un_location_id'), await ref('destination_port_un_location_id'), await ref('transport_mode_id')];
    out.shipments = hs.map((h) => ({ id: h.id, number: h.booking_nomination_no, bl: h.hbl_number || '', status: stateLabel(HM, h.state), mode: mode.get(S(h.transport_mode_id)) || '', from: pol.get(S(h.origin_port_un_location_id)) || '', to: pod.get(S(h.destination_port_un_location_id)) || '', etd: h.etd_time || '', eta: h.eta_time || '', atd: h.atd_time || '', ata: h.ata_time || '' }));
    out.invoices = await bills(['out_invoice', 'out_refund']);
    out.onboarding = (await find('partner.onboarding', own('partner_id'))).map((r) => ({ id: r.id, date: r.date, link: r.on_customer_signature_date ? null : new URL(gaps.onboardingUrl(r)).pathname }));
  }
  if (can('portal.vendor')) {
    out.rateRequests = await Promise.all((await find(RR, { ...own('agent_id'), quote_status: { [Op.ne]: 'cancel' } })).map(async (r) => ({ id: r.id, number: r.name, date: r.request_date, open: OPEN_RATE.includes(r.vendor_rate_status), status: Object.fromEntries(F(RR).vendor_rate_status.selection)[r.vendor_rate_status] || '', link: new URL(await rateUrl(r)).pathname })));
    const VR = 'vendor.invoice.request';
    out.billRequests = await Promise.all((await find(VR, own('agent_id'))).map(async (r) => ({ id: r.id, number: r.name || `#${r.id}`, shipment: await nameOf(HM, r.house_shipment_id), open: ['pending', 'rejected'].includes(r.status), status: Object.fromEntries(F(VR).status.selection)[r.status] || '', link: new URL(await gaps.vendorUrl(r)).pathname })));
    out.bills = await bills(['in_invoice', 'in_refund']);
  }
  return out;
};
const decide = async (partnerId, id, body, ctx) => {
  const q = await row(QM, Number(id) || 0);
  if (!q || String(q.client_id) !== String(partnerId)) throw err(404, 'Quote not found');
  if (!['accept', 'reject'].includes(body.decision)) throw err(422, 'Choose to accept or reject the quote.');
  const reason = String(body.reason || '').trim().slice(0, 500);
  if (body.decision === 'reject' && !reason) throw err(422, 'Tell us why you reject the quote.');
  if (q.state !== 'sent') throw err(409, 'This quote is no longer open.');
  await orm().write(QM, [q.id], { state: body.decision }, ctx);
  await gaps.log(QM, q.id, body.decision === 'accept' ? 'Accepted by the customer in the portal' : `Rejected by the customer in the portal: ${reason}`, ctx);
  return { state: body.decision };
};

module.exports = {
  portal, decide, openPoints, rateUrl, jobCharges, housesOf, ui: { attr, editForm, btn, showWhen, carry, before, notify, ask, open, only, keyOf, namesOf, nameOf, stateLabel, now, n, r2, S, list },
};
