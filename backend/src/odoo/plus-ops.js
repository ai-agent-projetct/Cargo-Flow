// Advanced features, part 2: the sales funnel's allowed steps and outcome,
// transshipment and second-leg jobs, jobs shared between branches, milestones
// in step between house and master, prepaid / collect per charge, charge
// quantities, CFS plans and ground rent, road quotes and cargo emissions.
const { Op } = require('sequelize');
const R = require('./registry');
const { button, hook, BUTTONS } = require('./methods');
const { registerCompute } = require('./orm');
const {
  row, rows, act, rateOf, err, addCharge, HM, MM, QM, QL, OPP,
} = require('./dpw-ops');
const { masterToHouses } = require('./dpw-actions');
const flow = require('./dpw-flow');
const gaps = require('./dpw-gaps');
const fin = require('./finreports');
const docgen = require('./docgen');
const core = require('./plus-core');
const { fld } = require('./gap-models').build;

const {
  notify, ask, namesOf, nameOf, keyOf, btn, before, editForm, n, r2, S, only,
} = flow.ui;
const { settings, day, col } = core;
const M = (m) => R.MODELS[m];
const F = (m) => R.fieldsOf(m) || {};
const orm = () => require('./orm');
const idOf = (v) => keyOf(S(v));

// ── More on existing forms ───────────────────────────────────────────────────
/** A page at the end of a form's tabs: groups of [title, field names, invisible]. */
const addPage = (m, title, groups, extra = '') => editForm(m, (a) => {
  const v = R.viewsOf(m).form;
  const inner = groups.map(([t, names, invisible]) => `<group string="${t}"${invisible ? ` modifiers="${flow.ui.attr({ invisible })}"` : ''}>${names.map((k) => { v.fields[k] = F(m)[k]; return fld(k, '', F(m)[k].readonly ? { readonly: true } : {}); }).join('')}</group>`).join('');
  const at = a.lastIndexOf('</notebook>');
  const page = `<page string="${title}"><group>${inner}</group>${extra}</page>`;
  if (at >= 0) return a.slice(0, at) + page + a.slice(at);
  return a.replace('</sheet>', `<notebook>${page}</notebook></sheet>`);
});
/** Columns at the end of a list, on its own and inside its document. */
const addColumns = (m, names, parents = []) => {
  const put = (v) => {
    if (!v || !v.arch) return;
    for (const k of names) if (!v.arch.includes(`name="${k}"`)) { v.arch = v.arch.replace(/<\/tree>\s*$/, `<field name="${k}" optional="show"/></tree>`); v.fields = { ...v.fields, [k]: F(m)[k] }; }
  };
  put((R.viewsOf(m) || {}).tree);
  for (const [pm, f] of parents) { const o = ((R.viewsOf(pm).form || {}).fields || {})[f]; if (o && o.views) put(o.views.tree); }
};
const addToForm = (m, names) => editForm(m, (a) => { const v = R.viewsOf(m).form; for (const k of names) v.fields[k] = F(m)[k]; return a.replace('</sheet>', `<group>${names.map((k) => fld(k, F(m)[k].type === 'many2many' ? 'widget="many2many_tags"' : '')).join('')}</group></sheet>`); });

addPage(HM, 'Transit and Bills', [
  ['Transshipment', ['transit_port_id', 'transit_source_id', 'shared_source_id']],
  ['Bills of a direct shipment', ['mbl_no', 'mawb_no', 'mlr_no'].filter((k) => F(HM)[k]), [['is_direct_shipment', '=', false]]],
  ['Billing and emissions', ['billing_stage', 'distance_km', 'co2_kg']],
]);
addPage(MM, 'Transit and Bills', [['Transshipment', ['transit_port_id', 'awb_consignee_id']], ['Carrier bill', ['awb_number']]]);
addPage(QM, 'Transit and Road', [
  ['Transshipment', ['transit_port_id']],
  ['Road freight', ['truck_type', 'trucks', 'distance_km', 'loading_metres', 'extra_stops', 'waiting_hours', 'border_crossings'], [['mode_type', '!=', 'land']]],
], '<button string="Get Road Rates" name="cf_road_rates" type="object" class="btn-primary"/>');
addColumns(QL, ['payment_term'], [[QM, 'quotation_line_ids']]);
for (const s of ['revenue', 'cost']) addColumns(`house.shipment.charge.${s}`, ['charge_type']);
addColumns('freight.house.shipment.package', ['length', 'width', 'height'], [['freight.house.shipment.package', 'package_group_ids']]);
addColumns('tariff.buy.line', ['slab_start_value', 'slab_end_value', 'min_charge', 'container_type_ids'], [['tariff.buy', 'line_ids']]);
addColumns('tariff.sell.line', ['slab_start_value', 'slab_end_value', 'min_charge', 'container_type_ids'], [['tariff.sell', 'line_ids']]);
// Notes and reminders on tariffs: the message area every document has.
for (const m of ['tariff.buy', 'tariff.sell', 'rate.request']) editForm(m, (a) => (/oe_chatter/.test(a) ? a : a.replace(/<\/form>\s*$/, '<div class="oe_chatter"><field name="message_ids"/></div></form>')));

// ── Leads and opportunities ──────────────────────────────────────────────────
const LEAD = 'crm.prospect.lead';
// From one stage to the next ones allowed, by the stage names of the lists.
const STEPS = {
  [LEAD]: { Unverified: ['Qualified', 'Disqualified', 'Future Prospect'], Qualified: ['Open', 'Disqualified', 'Future Prospect'], Open: ['Active', 'Closed', 'Disqualified', 'Future Prospect'], Active: ['Closed', 'Disqualified', 'Future Prospect'], Closed: ['Open'], Disqualified: ['Unverified'], 'Future Prospect': ['Unverified', 'Qualified', 'Open'] },
  [OPP]: { Open: ['Active', 'On Hold', 'Closed'], Active: ['Created', 'On Hold', 'Closed'], Created: ['Active', 'On Hold', 'Closed'], 'On Hold': ['Open', 'Active', 'Closed'], Closed: ['Active'] },
};
const stagesOf = (m) => M(`${m}.stage`).findAll({ order: [['sequence', 'ASC'], ['id', 'ASC']], raw: true });
const same = (a, b) => String(a || '').toLowerCase().trim() === String(b || '').toLowerCase().trim();
const nextStages = async (m, r) => {
  const all = await stagesOf(m);
  const cur = all.find((s) => String(s.id) === S(r.stage_id));
  const to = cur && Object.entries(STEPS[m]).find(([k]) => same(k, cur.name));
  // A stage the company added itself has no fixed steps.
  return all.filter((s) => s !== cur && (!to || to[1].some((k) => same(k, s.name)) || !Object.keys(STEPS[m]).some((k) => same(k, s.name))));
};
for (const m of [LEAD, OPP]) {
  const set = BUTTONS[m].cf_set_stage;
  button(m, 'action_change_status', async (ids) => {
    const r = await row(m, ids[0]);
    return ask('Change Status', 'cf_set_stage', { kind: 'select', label: 'Next stage', options: (await nextStages(m, r)).map((s) => [s.id, s.name]) });
  });
  button(m, 'cf_set_stage', async (ids, kw, ctx) => {
    for (const id of ids) {
      const r = await row(m, id);
      const to = (await nextStages(m, r)).find((s) => String(s.id) === String(kw.value));
      if (!to) throw err(422, `This stage does not follow "${await nameOf(`${m}.stage`, r.stage_id)}". Choose one of the next stages.`);
      if (m === OPP && same(to.name, 'Closed')) return ask('How did the opportunity end?', 'cf_outcome', { kind: 'select', label: 'Outcome', options: [['won', 'Won'], ['lost', 'Lost']] });
    }
    return set(ids, kw, ctx);
  });
}
const closedStage = async () => (await stagesOf(OPP)).find((s) => same(s.name, 'Closed'));
const endOpp = async (id, outcome, reason, ctx) => {
  const c = await closedStage();
  await orm().write(OPP, [id], { outcome, outcome_reason: reason || null, outcome_date: orm().today(), ...(c ? { stage_id: c.id } : {}) }, ctx);
};
button(OPP, 'cf_won', async (ids, kw, ctx) => { for (const id of ids) await endOpp(id, 'won', null, ctx); return true; });
button(OPP, 'cf_lost', async () => ask('Mark as Lost', 'cf_lost_because', { kind: 'text', label: 'Lost because' }));
button(OPP, 'cf_lost_because', async (ids, kw, ctx) => {
  const why = String(kw.value || '').trim();
  if (!why) throw err(422, 'Say why the opportunity was lost.');
  for (const id of ids) await endOpp(id, 'lost', why.slice(0, 1000), ctx);
  return true;
});
button(OPP, 'cf_outcome', async (ids, kw, ctx) => (kw.value === 'won' ? BUTTONS[OPP].cf_won(ids, kw, ctx) : BUTTONS[OPP].cf_lost(ids, kw, ctx)));
hook('beforeWrite', async (m, ids, v) => {
  // A closed opportunity opened again has no outcome any more.
  if (m === OPP && 'stage_id' in v && !('outcome' in v)) { const c = await closedStage(); if (c && String(c.id) !== S(v.stage_id)) return { ...v, outcome: null, outcome_reason: null, outcome_date: null }; }
  return v;
});
before(OPP, 'action_create_quotation', btn('Won', 'cf_won', ['|', ['id', '=', false], ['outcome', '!=', false]], 'btn-success') + btn('Lost', 'cf_lost', ['|', ['id', '=', false], ['outcome', '!=', false]], 'btn-danger'));
flow.ui.carry(OPP, ['outcome']);
editForm(OPP, (a) => { const v = R.viewsOf(OPP).form; const names = ['outcome', 'outcome_date', 'outcome_reason']; for (const k of names) v.fields[k] = F(OPP)[k]; return a.replace('</sheet>', `<group string="Outcome">${names.map((k) => fld(k, '', { readonly: true, invisible: [['outcome', '=', false]] })).join('')}</group></sheet>`); });
// A quote that became a shipment wins its opportunity.
hook('afterWrite', async (m, ids, vals, ctx, created) => {
  if (m !== HM || !created) return;
  for (const h of await core.byIds(HM, ids)) {
    const q = S(h.shipment_quote_id) ? await row(QM, h.shipment_quote_id) : null;
    const o = q && S(q.opportunity_id) ? await row(OPP, q.opportunity_id) : null;
    if (o && !o.outcome) await endOpp(o.id, 'won', null, ctx);
  }
});
// A new customer straight from a lead.
button(LEAD, 'cf_create_customer', async (ids, kw, ctx) => {
  const l = await row(LEAD, ids[0]);
  const p = S(l.prospect_id) ? await row('crm.prospect', l.prospect_id) : null;
  if (p && S(p.related_partner_id)) return act('res.partner', idOf(p.related_partner_id), { name: 'Customer' });
  const name = (p && p.name) || l.contact_name || l.name;
  const partner = require('./partner');
  if (await partner.checkDuplicate(null, name, (p && p.email) || l.email)) throw err(422, `A contact named ${name} with this e-mail exists already. Link it on the prospect.`);
  const src = { street: (p && p.street1) || l.street, street2: (p && p.street2) || l.street2, zip: (p && p.zip) || l.zip, phone: (p && p.phone_no) || l.phone_no, mobile: (p && p.mobile) || l.mobile, email: (p && p.email) || l.email, state_id: S((p || l).state_id) && idOf((p || l).state_id), country_id: S((p || l).country_id) && idOf((p || l).country_id) };
  const id = await orm().create('res.partner', { name, is_company: true, ...Object.fromEntries(Object.entries(src).filter(([, v]) => v)) }, ctx);
  const pid = p ? p.id : await orm().create('crm.prospect', only('crm.prospect', { name, email: l.email, mobile: l.mobile, phone_no: l.phone_no, contact_name: l.contact_name }), ctx);
  await M('crm.prospect').update({ related_partner_id: String(id) }, { where: { id: pid } });
  if (!p) await orm().write(LEAD, [l.id], { prospect_id: pid }, ctx);
  await gaps.log(LEAD, l.id, `Customer ${name} created from this lead`, ctx);
  return act('res.partner', id, { name: 'Customer' });
});
before(LEAD, 'action_create_opportunity', btn('Create Customer', 'cf_create_customer', [['id', '=', false]], ''));

// ── Completing a job nobody invoiced ─────────────────────────────────────────
{
  const set = BUTTONS[HM].cf_set_state;
  const missing = async (id) => {
    const h = await row(HM, id);
    const stage = (await core.stages([id])).get(String(id));
    return !h || !['none', 'pending'].includes(stage) ? null : stage === 'none' ? 'no revenue charge is entered' : 'no customer invoice is made (Invoice pending)';
  };
  button(HM, 'cf_set_state', async (ids, kw, ctx) => {
    if (kw.value === 'completed' && (await settings()).completion_check) {
      const why = [];
      for (const id of ids) { const x = await missing(id); if (x) why.push(`${await nameOf(HM, id)}: ${x}`); }
      if (why.length) return ask('Complete the shipment?', 'cf_complete_job', { kind: 'text', message: why.join('\n'), label: 'Complete anyway because' });
    }
    return set(ids, kw, ctx);
  });
  button(HM, 'cf_complete_job', async (ids, kw, ctx) => {
    const why = String(kw.value || '').trim().slice(0, 1000);
    for (const id of ids) {
      const x = await missing(id);
      if (x && !why) throw err(422, 'Say why the shipment is completed without an invoice.');
      await set([id], { value: 'completed' }, ctx);
      if (x) await gaps.log(HM, id, `Completed although ${x}. Reason: ${why}`, ctx);
    }
    return true;
  });
}

// ── Transshipment ────────────────────────────────────────────────────────────
const ROUTE = 'freight.house.shipment.route';
const portPlace = async (port) => { const p = port && await row('freight.port', port); const c = p && S(p.country_id) && await row('res.country', p.country_id); const code = p && String(p.code || '').trim().toUpperCase(); const u = code ? await M('freight.un.location').findOne({ where: { loc_code: code.length === 3 && c ? `${c.code}${code}` : code }, raw: true }) || await M('freight.un.location').findOne({ where: { name: p.name }, raw: true }) : null; return u ? u.id : null; };
button(HM, 'cf_transit_legs', async (ids, kw, ctx) => {
  const h = await row(HM, ids[0]);
  if (!S(h.transit_port_id)) throw err(422, 'Enter the transit port first (Transit and Bills).');
  const legs = await rows(ROUTE, { shipment_id: String(h.id) });
  if (legs.some((l) => l.route_type === 'transshipment')) throw err(422, 'The transit leg is planned already: change it under Routing.');
  const via = await portPlace(h.transit_port_id);
  const from = (S(h.origin_un_location_id) && idOf(h.origin_un_location_id)) || await portPlace(h.origin_port_un_location_id);
  const to = (S(h.destination_un_location_id) && idOf(h.destination_un_location_id)) || await portPlace(h.destination_port_un_location_id);
  if (!from || !via || !to) throw err(422, `No location is known for the ${!from ? 'origin' : !via ? 'transit' : 'destination'} port. Enter it on the shipment, or plan the legs under Routing.`);
  const last = Math.max(0, ...legs.map((l) => n(l.leg_number)));
  const main = legs.find((l) => l.route_type === 'main_carriage');
  const mode = { transport_mode_id: S(h.transport_mode_id) && idOf(h.transport_mode_id), carrier_id: S(h.shipping_line_id) && idOf(h.shipping_line_id) };
  const t = await nameOf('freight.port', h.transit_port_id);
  if (main) await orm().write(ROUTE, [main.id], { to_location_id: via, eta_time: false, remarks: [main.remarks, `To transit port ${t}`].filter(Boolean).join('\n') }, ctx);
  else await orm().create(ROUTE, { shipment_id: h.id, leg_number: last + 1, route_type: 'main_carriage', is_main_carriage: true, ...mode, from_location_id: from, to_location_id: via, etd_time: h.etd_time, vessel_id: S(h.vessel_id) && idOf(h.vessel_id), voyage_number: h.voyage_number, remarks: `To transit port ${t}` }, ctx);
  await orm().create(ROUTE, { shipment_id: h.id, leg_number: last + (main ? 1 : 2), route_type: 'transshipment', ...mode, from_location_id: via, to_location_id: to, eta_time: h.eta_time, remarks: `From transit port ${t}` }, ctx);
  return notify('Two legs are planned over the transit port. Enter the schedule of each leg under Routing.');
});
const copyCargo = async (fromId) => {
  const PK = 'freight.house.shipment.package';
  const skip = new Set(['id', 'shipment_id', 'name', 'create_uid', 'create_date', 'write_uid', 'write_date', '__last_update', 'display_name', 'x_display', 'container_package_id', 'master_shipment_pack_id', 'mawb_stock_line_id']);
  return (await rows(PK, { shipment_id: String(fromId) })).map((p) => [0, 0, Object.fromEntries(Object.entries(p).filter(([k, v]) => F(PK)[k] && !skip.has(k) && !F(PK)[k].related && !['one2many', 'many2many'].includes(F(PK)[k].type) && v !== null).map(([k, v]) => [k, F(PK)[k].type === 'many2one' ? idOf(v) : v]))]);
};
const cargoVals = (cargo) => ({ package_ids: cargo.filter(([, , p]) => p.package_mode !== 'container'), container_ids: cargo.filter(([, , p]) => p.package_mode === 'container') });
const KEEP = ['client_id', 'client_address_id', 'transport_mode_id', 'cargo_type_id', 'service_mode_id', 'hbl_number_type', 'inco_term_id', 'commodity_id', 'commodity', 'is_hazardous', 'haz_un_number', 'haz_class_id', 'haz_remark', 'shipper_id', 'shipper_address_id', 'consignee_id', 'consignee_address_id', 'notify_party_1',
  'marks_and_no', 'goods_value_amount', 'goods_value_currency_id', 'gross_weight_unit', 'gross_weight_unit_uom_id', 'net_weight_unit', 'net_weight_unit_uom_id', 'volume_unit', 'volume_unit_uom_id', 'pack_unit', 'pack_unit_uom_id', 'auto_update_weight_volume', 'customer_ref_no', 'shipping_line_id', 'vessel_id', 'voyage_number'];
const PLACES = ['origin_country_id', 'origin_un_location_id', 'origin_port_un_location_id', 'destination_country_id', 'destination_un_location_id', 'destination_port_un_location_id', 'transit_port_id', 'etd_time', 'eta_time', 'atd_time', 'ata_time'];
const pickVals = (h, keys, empty) => Object.fromEntries(keys.filter((k) => F(HM)[k] && (empty || (h[k] !== null && h[k] !== undefined && h[k] !== ''))).map((k) => [k, F(HM)[k].type === 'many2one' ? idOf(h[k]) || false : h[k] ?? false]));
button(HM, 'cf_transit_job', async (ids, kw, ctx) => {
  const h = await row(HM, ids[0]);
  if (!S(h.transit_port_id)) throw err(422, 'Enter the transit port first (Transit and Bills).');
  const made = await M(HM).findOne({ where: { transit_source_id: String(h.id), state: { [Op.ne]: 'cancelled' } }, raw: true });
  if (made) return act(HM, made.id, { name: 'House Shipment' });
  const port = await row('freight.port', h.transit_port_id);
  const vals = { ...await orm().defaultGet(HM, null, ctx), ...pickVals(h, [...KEEP, ...PLACES.slice(3, 6)]), company_id: S(h.company_id) && idOf(h.company_id), shipment_type_id: S(h.shipment_type_id) && idOf(h.shipment_type_id), state: 'created', shipment_date: orm().today(), transit_source_id: h.id, origin_port_un_location_id: port.id, origin_country_id: S(port.country_id) && idOf(port.country_id), origin_un_location_id: await portPlace(port.id) || false, ...cargoVals(await copyCargo(h.id)) };
  for (const k of ['vessel_id', 'voyage_number', 'transit_port_id']) delete vals[k];
  const id = await orm().create(HM, vals, ctx);
  await gaps.log(HM, h.id, `Second leg job ${await nameOf(HM, id)} created from the transit port`, ctx);
  return act(HM, id, { name: 'House Shipment' });
});

// ── Sharing a job with another branch ────────────────────────────────────────
const sharedOf = (id) => M(HM).findAll({ where: { shared_source_id: String(id), state: { [Op.ne]: 'cancelled' } }, raw: true });
button(HM, 'cf_share', async (ids) => {
  const h = await row(HM, ids[0]);
  if (!['export', 'cross'].includes(h.shipment_type_key)) throw err(422, 'Only an export or cross trade job is shared with the branch at destination.');
  const others = (await M('res.company').findAll({ attributes: ['id', 'name'], order: [['name', 'ASC']], raw: true })).filter((c) => String(c.id) !== S(h.company_id));
  return ask('Share with Branch', 'cf_share_with', { kind: 'select', label: 'Branch at destination', options: others.map((c) => [c.id, c.name]) });
});
button(HM, 'cf_share_with', async (ids, kw, ctx) => {
  const h = await row(HM, ids[0]);
  const c = await row('res.company', kw.value);
  if (!c || String(c.id) === S(h.company_id)) throw err(422, 'Choose another branch.');
  const old = (await sharedOf(h.id))[0];
  if (old) throw err(422, `This job is already shared as ${old.booking_nomination_no || old.id}.`);
  const type = await M('shipment.type').findOne({ where: { name: 'Import' }, raw: true });
  const agent = S(c.overseas_agent_id) || S((await row('res.company', h.company_id) || {}).overseas_agent_id);
  const id = await orm().create(HM, { ...await orm().defaultGet(HM, null, ctx), ...pickVals(h, [...KEEP, ...PLACES]), company_id: c.id, shipment_type_id: type ? type.id : 2, state: 'created', shipment_date: orm().today(), shared_source_id: h.id, hbl_number: h.hbl_number || false, ...(agent && F(HM).carrier_agent_id ? { carrier_agent_id: idOf(agent) } : {}), ...cargoVals(await copyCargo(h.id)) }, ctx);
  await gaps.log(HM, h.id, `Shared with ${c.name} as import job ${await nameOf(HM, id)}`, ctx);
  await gaps.log(HM, id, `Shared by ${await nameOf('res.company', h.company_id)} from ${await nameOf(HM, h.id)}. Changes there are copied here.`, ctx);
  return act(HM, id, { name: 'House Shipment' });
});
// Changes on the sending job follow to the receiving one, until it is closed.
hook('afterWrite', async (m, ids, vals, ctx, created) => {
  const sharing = core.during('share');
  if (created || sharing) { if (m !== 'freight.house.shipment.package') return; }
  const PK = 'freight.house.shipment.package';
  const src = m === HM ? ids : m === PK && !sharing ? [...new Set((await core.byIds(PK, ids)).map((p) => Number(S(p.shipment_id))).filter(Boolean))] : [];
  if (!src.length) return;
  const keys = Object.keys(vals || {}).filter((k) => [...KEEP, ...PLACES, 'hbl_number'].includes(k));
  for (const id of src) {
    const copies = (await sharedOf(id)).filter((x) => !['completed', 'job_close'].includes(x.state));
    if (!copies.length) continue;
    await core.guard('share', async () => {
      const h = await row(HM, id);
      for (const x of copies) {
        if (m === HM && keys.length) await orm().write(HM, [x.id], pickVals(h, keys, true), ctx);
        if (m === PK) { await M(PK).destroy({ where: { shipment_id: String(x.id) } }); await orm().write(HM, [x.id], cargoVals(await copyCargo(id)), ctx); }
      }
    });
  }
});
flow.ui.carry(HM, ['shipment_type_key', 'transit_port_id', 'is_direct_shipment']);
before(HM, 'action_change_status', btn('Share with Branch', 'cf_share', ['|', ['id', '=', false], ['shipment_type_key', 'not in', ['export', 'cross']]], '')
  + btn('Plan Transit Legs', 'cf_transit_legs', ['|', ['id', '=', false], ['transit_port_id', '=', false]], '') + btn('Second Leg Job', 'cf_transit_job', ['|', ['id', '=', false], ['transit_port_id', '=', false]], '')
  + btn('CFS Charges', 'cf_cfs_charges', ['|', ['id', '=', false], ['shipment_type_key', '!=', 'import']], ''));

// ── Milestones of house and master in step ───────────────────────────────────
const HE = 'freight.house.shipment.event';
const ME = 'freight.master.shipment.event';
hook('afterWrite', async (m, ids) => {
  if (![HE, ME].includes(m) || core.during('step') || !(await settings()).milestone_sync) return;
  await core.guard('step', async () => {
    if (m === ME) for (const mid of new Set((await core.byIds(ME, ids)).map((e) => S(e.shipment_id)).filter(Boolean))) await masterToHouses(mid);
    // The master reaches a milestone once all its houses did.
    if (m === HE) for (const e of await core.byIds(HE, ids)) {
      const h = S(e.shipment_id) && e.actual_datetime ? await row(HM, e.shipment_id) : null;
      if (!h || !S(h.parent_id) || S(e.master_shipment_event_id)) continue;
      const houses = await flow.housesOf(h.parent_id);
      const done = await M(HE).findAll({ where: { shipment_id: { [Op.in]: houses.map((x) => String(x.id)) }, event_type_id: S(e.event_type_id), actual_datetime: { [Op.ne]: null } }, order: [['actual_datetime', 'DESC']], raw: true });
      if (new Set(done.map((x) => S(x.shipment_id))).size < houses.length) continue;
      const has = await M(ME).findOne({ where: { shipment_id: S(h.parent_id), event_type_id: S(e.event_type_id) }, raw: true });
      if (has && has.actual_datetime) continue;
      if (has) await orm().write(ME, [has.id], { actual_datetime: done[0].actual_datetime });
      else await orm().create(ME, { shipment_id: Number(h.parent_id), event_type_id: Number(e.event_type_id), location: e.location, actual_datetime: done[0].actual_datetime, public_visible: e.public_visible !== false });
    }
  });
});

// ── Charges: prepaid / collect and quantities ────────────────────────────────
const CHARGE = { 'house.shipment.charge.revenue': ['house_shipment_id', HM], 'house.shipment.charge.cost': ['house_shipment_id', HM], 'master.shipment.charge.revenue': ['master_shipment_id', MM], 'master.shipment.charge.cost': ['master_shipment_id', MM], [QL]: ['quotation_id', QM] };
const BASIS_QTY = [[/^shipment|per shipment|^bl\b/i, () => 1], [/chargeable/i, (j) => (j.mode_type === 'air' ? j.chargeable_kg : j.chargeable_volume)], [/w\/m/i, (j) => j.chargeable_volume], [/weight/i, (j) => j.gross_weight_unit], [/volume/i, (j) => j.volume_unit], [/teu/i, (j) => j.teu_total ?? j.total_teu], [/container/i, (j) => j.containers_count], [/unit/i, (j) => j.pack_unit]];
const unitsFor = async (basisId, job) => { const b = S(basisId) && await row('freight.measurement.basis', basisId); const f = b && BASIS_QTY.find(([re]) => re.test(b.name || '')); return f && job ? r2(f[1](job)) || 0 : 0; };
hook('beforeCreate', async (m, v) => {
  if (!CHARGE[m]) return v;
  const [link, jm] = CHARGE[m];
  if (!n(v.quantity)) { const u = await unitsFor(v.measurement_basis_id, S(v[link]) && await row(jm, S(v[link]))); if (u) v.quantity = u; }
  if (F(m).charge_type && !v.charge_type && S(v.quote_line_id)) { const q = await row(QL, S(v.quote_line_id)); if (q && q.payment_term) v.charge_type = q.payment_term; }
  return v;
});
hook('onchange', async (m, values, field) => {
  if (CHARGE[m] && field === 'measurement_basis_id') {
    const [link, jm] = CHARGE[m];
    const u = await unitsFor(values.measurement_basis_id, S(values[link]) && await row(jm, S(values[link])));
    return u ? { quantity: u } : {};
  }
  if ([HM, MM, ROUTE, 'freight.master.shipment.route'].includes(m) && ['etd_time', 'eta_time'].includes(field) && values[field] && day(values[field]) < orm().today()) {
    return { __warning: { title: 'Date in the past', message: `The ${field === 'etd_time' ? 'ETD' : 'ETA'} ${day(values[field])} is before today. Check it before you save.` } };
  }
  return {};
});
// Deleting the last cargo line of a quote clears the weights it had set.
hook('beforeUnlink', async (m, ids) => {
  if (m !== 'shipment.quote.cargo.lines') return;
  for (const q of new Set((await core.byIds(m, ids)).map((l) => S(l.quotation_id)).filter(Boolean))) {
    const left = await M(m).count({ where: { quotation_id: q, id: { [Op.notIn]: ids } } });
    if (!left) await M(QM).update({ gross_weight_unit: 0, volume_unit: 0, weight_volume_unit: 0, pack_unit: 0, chargeable_kg: 0, chargeable_volume: 0 }, { where: { id: q, auto_update_weight_volume: true } });
  }
});

// ── Charges set once per carrier ─────────────────────────────────────────────
const CC = 'carrier.charge';
const linesFor = async (carrierId, when) => (S(carrierId) ? (await M(CC).findAll({ where: { carrier_id: S(carrierId), active: { [Op.not]: false } }, raw: true })).filter((c) => (!c.date_from || day(c.date_from) <= when) && (!c.date_to || day(c.date_to) >= when)) : []);
const amountOf = (c, { kg, gross, freight }) => {
  const [q, rate] = c.basis === 'chargeable' ? [kg, n(c.rate)] : c.basis === 'gross' ? [gross, n(c.rate)] : c.basis === 'percent' ? [1, r2((freight * n(c.rate)) / 100)] : [1, n(c.rate)];
  return n(c.min_amount) && q * rate < n(c.min_amount) ? [1, n(c.min_amount)] : [q, rate];
};
const isFreight = async (pid) => /freight/i.test(await nameOf('product.product', pid));
const BASIS_OF = { chargeable: 'Chargeable', gross: 'Weight' };
const applyCarrierCharges = async (m, id, ctx) => {
  const quote = m === QM;
  const j = await row(m, id);
  if (!j || (quote ? !['draft', 'renegotiate'].includes(j.state) : ['completed', 'job_close', 'cancelled'].includes(j.state))) return;
  const wanted = await linesFor(quote ? j.carrier_id : j.shipping_line_id, day(j.etd_time) || day(j.date) || orm().today());
  // The carrier bills the master once, when there is one.
  const payable = quote || !S(j.shipping_line_id) ? null : S((await row('freight.carrier', j.shipping_line_id) || {}).partner_id);
  const onMaster = m === MM || (payable && S(j.parent_id));
  if (m === MM && !payable) return;
  const sides = quote ? [['both', QL]] : m === MM ? [['cost', 'master.shipment.charge.cost']] : [['sell', 'house.shipment.charge.revenue'], ['cost', 'house.shipment.charge.cost']];
  const basisId = new Map((await M('freight.measurement.basis').findAll({ raw: true })).map((b) => [b.name, b.id]));
  for (const [side, cm] of sides) {
    const link = quote ? 'quotation_id' : m === MM ? 'master_shipment_id' : 'house_shipment_id';
    const all = await rows(cm, { [link]: String(id) });
    const mine = all.filter((l) => S(l.carrier_charge_id));
    const use = wanted.filter((c) => quote || ((c.side === 'both' || c.side === side) && !(m === HM && side === 'cost' && onMaster)));
    const freightOf = async (k, q) => { let t = 0; for (const l of all) if (!S(l.carrier_charge_id) && await isFreight(l.product_id)) t += n(l[k]) * (n(l[q]) || 1); return t; };
    // Of another carrier, or no longer valid; invoiced lines stay.
    const stale = mine.filter((l) => !use.some((c) => String(c.id) === S(l.carrier_charge_id)) && (quote || l.status === 'no' || !l.status));
    if (stale.length) await orm().unlink(cm, stale.map((l) => l.id), ctx);
    for (const c of use) {
      const base = { kg: n(j.chargeable_kg) || n(j.gross_weight_unit), gross: n(j.gross_weight_unit) };
      const cur = idOf(c.currency_id);
      const ex = (await rateOf(S(cur), S(j.company_id))) || 1;
      const vals = {};
      if (quote) {
        const sell = amountOf(c, { ...base, freight: await freightOf('sell_amount_rate', 'quantity') });
        const cost = amountOf(c, { ...base, freight: await freightOf('cost_amount_rate', 'quantity') });
        vals.quantity = (c.side === 'cost' ? cost : sell)[0];
        if (c.side !== 'cost') Object.assign(vals, { sell_currency_id: cur, sell_amount_rate: sell[1], sell_conversion_rate: ex, ...(S(j.client_id) ? { debtor_partner_id: idOf(j.client_id) } : {}) });
        if (c.side !== 'sell') Object.assign(vals, { cost_currency_id: cur, cost_amount_rate: cost[1], cost_conversion_rate: ex });
      } else {
        const [q, rate] = amountOf(c, { ...base, freight: await freightOf('amount_rate', 'quantity') });
        Object.assign(vals, { quantity: q, amount_rate: rate, amount_currency_id: cur, amount_conversion_rate: ex });
      }
      if (!vals.quantity) continue;
      const got = mine.find((l) => S(l.carrier_charge_id) === String(c.id));
      if (got) { if ((got.status || 'no') === 'no' && Object.entries(vals).some(([k, x]) => (typeof x === 'number' ? Math.abs(n(got[k]) - x) > 0.0001 : String(got[k] ?? '') !== String(x ?? '')))) await orm().write(cm, [got.id], vals, ctx); continue; }
      // The quote brought it along already.
      if (!quote && all.some((l) => S(l.product_id) === S(c.product_id))) continue;
      const label = quote ? { service_name: c.name } : { charge_description: c.name, status: 'no', ...(side === 'sell' && S(j.client_id) ? { partner_id: idOf(j.client_id) } : {}) };
      const carrier = !quote && side === 'cost' ? await row('freight.carrier', c.carrier_id) : null;
      await addCharge(cm, only(cm, { [link]: Number(id), product_id: idOf(c.product_id), measurement_basis_id: basisId.get(BASIS_OF[c.basis] || 'Shipment'), ...label, ...(carrier && S(carrier.partner_id) ? { partner_id: idOf(carrier.partner_id) } : {}), ...vals, carrier_charge_id: c.id }), ctx);
    }
  }
};
hook('afterWrite', async (m, ids, vals, ctx, created) => {
  if (core.during('surcharge') || !(await M(CC).count())) return;
  const jobs = m === QM && (created || ['carrier_id', 'gross_weight_unit', 'chargeable_kg', 'weight_volume_unit', 'date'].some((k) => k in vals)) ? ids.map((i) => [QM, i])
    : m === MM && (created || ['shipping_line_id', 'gross_weight_unit', 'etd_time'].some((k) => k in vals)) ? ids.map((i) => [MM, i])
    : m === HM && (created || ['shipping_line_id', 'parent_id', 'gross_weight_unit', 'weight_volume_unit', 'etd_time'].some((k) => k in vals)) ? ids.map((i) => [HM, i])
      : [QL, 'house.shipment.charge.revenue', 'house.shipment.charge.cost', 'shipment.quote.cargo.lines', 'freight.house.shipment.package'].includes(m) ? [...new Set((await core.byIds(m, ids)).map((l) => S(l.quotation_id) || S(l.house_shipment_id) || S(l.shipment_id)).filter(Boolean))].map((i) => [[QL, 'shipment.quote.cargo.lines'].includes(m) ? QM : HM, Number(i)]) : [];
  // The master adds up its houses.
  if (!jobs.length) return;
  for (const h of await core.byIds(HM, jobs.filter(([jm]) => jm === HM).map(([, i]) => i))) if (S(h.parent_id)) jobs.push([MM, Number(h.parent_id)]);
  await core.guard('surcharge', async () => { for (const [jm, id] of jobs) await applyCarrierCharges(jm, id, ctx); });
});

// ── Road quotes ──────────────────────────────────────────────────────────────
const RR = 'road.rate';
button(QM, 'cf_road_rates', async (ids, kw, ctx) => {
  const q = await row(QM, ids[0]);
  if (q.mode_type !== 'land') throw err(422, 'Road rates are for quotes by road.');
  if (!['draft', 'renegotiate'].includes(q.state)) throw err(422, 'Rates can only be fetched on a draft quote.');
  const from = [S(q.origin_un_location_id), S(q.road_origin_un_location_id)].filter(Boolean);
  const to = [S(q.destination_un_location_id), S(q.road_destination_un_location_id)].filter(Boolean);
  const t = orm().today();
  const fits = (rr) => (S(rr.origin_id) ? from.includes(S(rr.origin_id)) : !S(rr.origin_country_id) || S(rr.origin_country_id) === S(q.origin_country_id))
    && (S(rr.destination_id) ? to.includes(S(rr.destination_id)) : !S(rr.destination_country_id) || S(rr.destination_country_id) === S(q.destination_country_id))
    && (!rr.truck_type || !q.truck_type || same(rr.truck_type, q.truck_type)) && (!rr.date_from || day(rr.date_from) <= t) && (!rr.date_to || day(rr.date_to) >= t);
  const score = (rr) => (S(rr.origin_id) ? 2 : 0) + (S(rr.destination_id) ? 2 : 0) + (rr.truck_type ? 1 : 0);
  const best = (await M(RR).findAll({ where: { active: { [Op.not]: false } }, raw: true })).filter(fits).sort((a, b) => score(b) - score(a) || n(a.sell_rate) - n(b.sell_rate))[0];
  if (!best) throw err(422, 'No road rate fits this route and truck type. Add one under Administration > Tariff > Road Rates.');
  const qty = { truck: n(q.trucks) || 1, km: n(q.distance_km), kg: n(q.gross_weight_unit), cbm: n(q.volume_unit), ldm: n(q.loading_metres) }[best.basis];
  if (!qty) throw err(422, { km: 'Enter the distance in km.', kg: 'Enter the gross weight.', cbm: 'Enter the volume.', ldm: 'Enter the loading metres.' }[best.basis]);
  const low = n(best.min_sell) && qty * n(best.sell_rate) < n(best.min_sell);
  const cur = idOf(best.currency_id);
  const ex = (await rateOf(S(cur), S(q.company_id))) || 1;
  const prod = await M('product.product').findOne({ where: { name: { [Op.like]: '%Road%' } }, raw: true }).catch(() => null) || (await orm().nameSearch('product.product', 'freight', [], 'ilike', 1))[0];
  const pid = prod ? (Array.isArray(prod) ? prod[0] : prod.id) : false;
  const old = await rows(QL, { quotation_id: String(q.id), road_rate_id: { [Op.ne]: null } });
  if (old.length) await orm().unlink(QL, old.map((l) => l.id), ctx);
  const add = (name, quantity, sell, cost) => quantity && (sell || cost) && addCharge(QL, only(QL, { quotation_id: q.id, product_id: pid, service_name: name, quantity, sell_currency_id: cur, sell_amount_rate: sell, sell_conversion_rate: ex, cost_currency_id: cur, cost_amount_rate: cost, cost_conversion_rate: ex, ...(S(q.client_id) ? { debtor_partner_id: idOf(q.client_id) } : {}), ...(S(best.vendor_id) ? { creditor_partner_id: idOf(best.vendor_id) } : {}), road_rate_id: best.id }), ctx);
  const unit = { truck: 'truck', km: 'km', kg: 'kg', cbm: 'm3', ldm: 'loading metre' }[best.basis];
  await add(`Road freight ${best.truck_type || ''} per ${unit}`.replace(/\s+/g, ' '), low ? 1 : qty, low ? n(best.min_sell) : n(best.sell_rate), low ? r2(qty * n(best.cost_rate)) : n(best.cost_rate));
  await add('Extra stops', n(q.extra_stops), n(best.stop_rate), 0);
  await add('Waiting time (hours)', n(q.waiting_hours), n(best.waiting_rate), 0);
  await add('Border crossings', n(q.border_crossings), n(best.border_rate), 0);
  if (n(best.transit_days) && F(QM).transit_time) await orm().write(QM, [q.id], { transit_time: n(best.transit_days) }, ctx);
  return notify(`Road rate "${best.name}" applied.`);
});

// ── CFS: loading plan, stuffing report, ground rent and delivery ─────────────
const PK = 'freight.house.shipment.package';
/** The packages of a master's houses, by container. */
const loadPlan = async (mid) => {
  const master = await row(MM, mid);
  if (!master) throw err(404, 'Master shipment not found.');
  const houses = await flow.housesOf(mid);
  const boxes = await rows('freight.master.shipment.package', { shipment_id: String(mid), package_mode: 'container' });
  const all = houses.length ? await rows(PK, { shipment_id: { [Op.in]: houses.map((h) => String(h.id)) } }) : [];
  const types = new Map((await core.byIds('freight.container.type', [...boxes, ...all].map((b) => S(b.container_type_id)).filter(Boolean))).map((t) => [String(t.id), t]));
  const nums = await namesOf('freight.master.shipment.container.number', [...boxes, ...all].map((p) => p.container_number));
  const dg = new Map();
  for (const h of houses) dg.set(String(h.id), await docgen.dgOf(h.id));
  const byBox = new Map();
  for (const b of boxes) byBox.set(S(b.container_number) || `m${b.id}`, { name: nums.get(S(b.container_number)) || 'Container without number', type: types.get(S(b.container_type_id)), lines: [] });
  for (const p of all) {
    if (p.package_mode === 'container' && all.some((x) => S(x.container_package_id) === String(p.id))) continue; // its contents are listed
    const inBox = S(p.container_number) || S((all.find((x) => String(x.id) === S(p.container_package_id)) || {}).container_number);
    const key = inBox || 'none';
    if (!byBox.has(key)) byBox.set(key, { name: inBox ? nums.get(inBox) || inBox : 'Not planned in a container', type: null, lines: [] });
    byBox.get(key).lines.push({ p, h: houses.find((h) => String(h.id) === S(p.shipment_id)) });
  }
  return { master, houses, dg, boxes: [...byBox.values()] };
};
const planRows = (d) => d.boxes.map((b) => {
  const by = new Map();
  for (const { p, h } of b.lines) { const e = by.get(h.id) || { h, qty: 0, kg: 0, cbm: 0 }; e.qty += n(p.quantity) || 1; e.kg += n(p.weight_unit); e.cbm += n(p.volume_unit); by.set(h.id, e); }
  const t = [...by.values()].reduce((s, e) => ({ qty: s.qty + e.qty, kg: s.kg + e.kg, cbm: s.cbm + e.cbm }), { qty: 0, kg: 0, cbm: 0 });
  const cap = b.type ? n(b.type.cubic_capacity) : 0;
  const max = b.type ? n(b.type.max_cargo_weight) : 0;
  return { ...b, houses: [...by.values()], t, fill: cap ? r2((t.cbm / cap) * 100) : 0, over: (max && t.kg > max) || (cap && t.cbm > cap) };
});
const loadingPlan = async ({ q }) => {
  const d = await loadPlan(q.res_id);
  const clients = await namesOf('res.partner', d.houses.map((h) => h.client_id));
  const { text, int, money, percent } = col;
  return {
    title: `Loading Plan ${d.master.name || ''}`.trim(), noPeriod: true, noPosted: true, empty: 'No package is entered on the houses of this master.',
    columns: [text('Container / House'), text('Customer'), int('Packages'), money('Weight (kg)'), money('Volume (m3)'), percent('Filled'), text('Note')],
    rows: planRows(d).map((b) => ({ bold: true, cells: [[b.name, b.type && (b.type.code || b.type.name)].filter(Boolean).join(' '), '', b.t.qty, b.t.kg, b.t.cbm, b.fill, b.over ? 'Over the limit of the container' : ''], children: b.houses.map((e) => ({ cells: [e.h.hbl_number || e.h.booking_nomination_no, clients.get(S(e.h.client_id)) || '', e.qty, e.kg, e.cbm, '', docgen.dgText(d.dg.get(String(e.h.id)) || [])], open: { model: HM, res_id: e.h.id } })) })),
  };
};
fin.KINDS.cfs_loading_plan = { model: MM, run: loadingPlan };
button(MM, 'cf_loading_plan', async (ids) => ({ type: 'cf.report', kind: 'cfs_loading_plan', params: { res_id: ids[0] } }));
before(MM, 'action_change_status', btn('Loading Plan', 'cf_loading_plan', [['id', '=', false]], ''));
const stuffing = (d) => {
  const pages = [];
  for (const b of planRows(d)) {
    const pg = new docgen.Page();
    pg.text(30, 24, 'STUFFING REPORT', 14, true).text(380, 28, `Master ${d.master.name || d.master.id}`, 9, true);
    pg.field(30, 50, 178, 34, 'Container', b.name).field(208, 50, 178, 34, 'Type', b.type ? b.type.name || b.type.code : '-').field(386, 50, 179, 34, 'Seal', (b.lines.find((l) => l.p.seal_number) || { p: {} }).p.seal_number || '');
    pg.field(30, 84, 178, 34, 'Stuffing date', day((b.lines.find((l) => l.p.stuffing_date) || { p: {} }).p.stuffing_date) || '').field(208, 84, 178, 34, 'Vessel / voyage', d.vessel).field(386, 84, 179, 34, 'Filled', `${b.fill} % of volume${b.over ? ' - OVER THE LIMIT' : ''}`);
    const cols = [[30, 'House'], [150, 'Marks & Nos'], [240, 'Description'], [390, 'Pkgs'], [430, 'Kg'], [495, 'm3']];
    let y = 128;
    pg.box(30, y, 535, 14); cols.forEach(([x, c]) => pg.text(x + 2, y + 3, c, 7, true)); y += 16;
    for (const { p, h } of b.lines.slice(0, 48)) { [h.hbl_number || h.booking_nomination_no, p.marksnnums, p.description, n(p.quantity) || 1, n(p.weight_unit).toFixed(2), n(p.volume_unit).toFixed(3)].forEach((v, i) => pg.text(cols[i][0] + 2, y, String(v || '').slice(0, [26, 20, 34, 8, 12, 12][i]), 7)); y += 12; }
    pg.line(30, y, 565, y).text(32, y + 3, 'TOTAL', 7, true).text(392, y + 3, String(b.t.qty), 7, true).text(432, y + 3, b.t.kg.toFixed(2), 7, true).text(497, y + 3, b.t.cbm.toFixed(3), 7, true);
    const dg = docgen.dgText(b.houses.flatMap((e) => d.dg.get(String(e.h.id)) || []));
    if (dg) pg.para(30, y + 20, 535, `Dangerous goods: ${dg}`, 7, 6);
    pg.text(30, 750, 'CFS supervisor', 7).line(30, 745, 200, 745).text(380, 750, 'Checked by', 7).line(380, 745, 565, 745);
    docgen.footer(pg, { ref: d.master.name || d.master.id, companyName: d.companyName }, 'Stuffing Report');
    pages.push(pg);
  }
  if (!pages.length) throw err(422, 'No container or package is entered on this master.');
  return pages;
};
docgen.addDoc({ id: 9011, name: 'Stuffing Report', model: MM, mode: 'sea', load: async (id) => { const d = await loadPlan(id); return { ...d, ref: d.master.name || String(id), vessel: [await nameOf('freight.vessel', d.master.vessel_id), d.master.voyage_number].filter(Boolean).join(' / '), companyName: await nameOf('res.company', d.master.company_id) }; }, draw: stuffing });

const CT = 'cfs.tariff';
const RC = 'house.shipment.charge.revenue';
button(HM, 'cf_cfs_charges', async () => ask('CFS Charges', 'cf_cfs_apply', { kind: 'text', label: 'Delivery date (YYYY-MM-DD)', message: 'Ground rent runs from the day the cargo was received in the CFS to the delivery date, less the free days of the tariff.' }));
/** Rent for the days in each band and the delivery band of the last day. */
const cfsLines = (tariffLines, days, h) => {
  const units = { cbm: n(h.volume_unit), ton: n(h.gross_weight_unit) / 1000, wm: Math.max(n(h.volume_unit), n(h.gross_weight_unit) / 1000), flat: 1 };
  const out = [];
  for (const l of tariffLines) {
    const a = n(l.from_day) || 1;
    const b = n(l.to_day) || Infinity;
    const k = l.kind === 'rent' ? Math.max(0, Math.min(days, b) - a + 1) : Math.max(days, 1) >= a && Math.max(days, 1) <= b ? 1 : 0;
    if (!k) continue;
    const q = r2(units[l.basis] * k);
    const low = n(l.min_amount) && q * n(l.rate) < n(l.min_amount);
    out.push({ line: l, days: k, quantity: low ? 1 : q, rate: low ? n(l.min_amount) : n(l.rate) });
  }
  return out;
};
button(HM, 'cf_cfs_apply', async (ids, kw, ctx) => {
  const h = await row(HM, ids[0]);
  const out = String(kw.value || '').trim();
  if (!/^\d{4}-\d\d-\d\d$/.test(out) || Number.isNaN(Date.parse(out))) throw err(422, 'Enter the delivery date as YYYY-MM-DD.');
  const pk = await rows(PK, { shipment_id: String(h.id) });
  const inDay = [...pk.map((p) => day(p.destuffing_date)).filter(Boolean), day(h.cargo_received_date)].filter(Boolean).sort()[0];
  if (!inDay) throw err(422, 'Enter the destuffing date on the packages, or the cargo received date, first.');
  if (out < inDay) throw err(422, `The delivery date is before the cargo was received (${inDay}).`);
  const tariffs = (await M(CT).findAll({ where: { active: { [Op.not]: false } }, raw: true })).filter((t) => (!S(t.customer_id) || S(t.customer_id) === S(h.client_id)) && (!S(t.location_id) || [S(h.destination_un_location_id), ...pk.map((p) => S(p.destuffing_cfs_id))].includes(S(t.location_id))) && (!t.date_from || day(t.date_from) <= out) && (!t.date_to || day(t.date_to) >= out))
    .sort((a, b) => (S(b.customer_id) ? 2 : 0) + (S(b.location_id) ? 1 : 0) - (S(a.customer_id) ? 2 : 0) - (S(a.location_id) ? 1 : 0));
  if (!tariffs.length) throw err(422, 'No CFS tariff fits this job. Add one under Administration > Tariff > CFS Tariffs.');
  const t = tariffs[0];
  const stay = Math.round((Date.parse(out) - Date.parse(inDay)) / 86400000) + 1;
  const days = Math.max(0, stay - n(t.free_days));
  const old = await rows(RC, { house_shipment_id: String(h.id), cfs_line_id: { [Op.ne]: null } });
  if (old.some((c) => c.status && c.status !== 'no')) throw err(422, 'The CFS charges of this job are already invoiced.');
  if (old.length) await orm().unlink(RC, old.map((c) => c.id), ctx);
  const cur = idOf(t.currency_id);
  const ex = (await rateOf(S(cur), S(h.company_id))) || 1;
  const lines = cfsLines(await rows('cfs.tariff.line', { tariff_id: String(t.id) }), days, h);
  for (const x of lines) await addCharge(RC, { house_shipment_id: h.id, product_id: idOf(x.line.product_id), charge_description: x.line.kind === 'rent' ? `Ground rent, ${x.days} day(s) from day ${n(x.line.from_day) || 1}` : 'CFS delivery', quantity: x.quantity, amount_rate: x.rate, amount_currency_id: cur, amount_conversion_rate: ex, partner_id: S(h.client_id) && idOf(h.client_id), status: 'no', cfs_line_id: x.line.id }, ctx);
  return notify(`${stay} day(s) in the CFS, ${Math.min(stay, n(t.free_days))} free: ${lines.length} charge(s) added from "${t.name}".`);
});

// ── Re-export needs an invoice, when switched on ─────────────────────────────
{
  const make = BUTTONS[HM].action_gen_reexport_shipment;
  if (make) button(HM, 'action_gen_reexport_shipment', async (ids, kw, ctx) => {
    if ((await settings()).reexport_needs_invoice) {
      const mids = (await M('account.move.line').findAll({ where: { house_shipment_id: String(ids[0]) }, attributes: ['move_id'], raw: true })).map((l) => l.move_id);
      if (!(await M('account.move').count({ where: { id: { [Op.in]: mids }, state: 'posted', move_type: 'out_invoice' } }))) throw err(422, 'Post a customer invoice on the import job before it is re-exported.');
    }
    return make(ids, kw, ctx);
  });
}

// ── Emissions ────────────────────────────────────────────────────────────────
// Kept as "longitude,latitude" or in the UN form "2515N 05516E".
const latLon = (text) => {
  const un = /^(\d{2})(\d{2})([NS])\s+(\d{3})(\d{2})([EW])$/.exec(String(text || '').trim());
  if (un) return [(+un[1] + un[2] / 60) * (un[3] === 'S' ? -1 : 1), (+un[4] + un[5] / 60) * (un[6] === 'W' ? -1 : 1)];
  const [lon, lat] = String(text || '').split(',').map(Number);
  return text && Number.isFinite(lat) && Number.isFinite(lon) ? [lat, lon] : null;
};
const point = async (portId) => {
  const p = S(portId) && await row('freight.port', portId);
  if (!p || latLon(p.coordinates)) return p ? latLon(p.coordinates) : null;
  // An airport without a position: the place with the same code in its country.
  const c = S(p.country_id) && await row('res.country', p.country_id);
  const code = String(p.code || '').trim();
  const same = c && /^[A-Z]{3}$/i.test(code) ? await M('freight.port').findAll({ where: { code: `${c.code}${code}`.toUpperCase() }, raw: true }) : [];
  return same.map((x) => latLon(x.coordinates)).find(Boolean) || null;
};
const km = ([a, b], [c, d]) => { const r = Math.PI / 180; const h = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2; return 2 * 6371 * Math.asin(Math.sqrt(h)); };
// ponytail: great-circle distance with a detour allowance per mode; a sailing
// distance table would replace it. An entered distance always wins.
const DETOUR = { sea: 1.4, air: 1.08, road: 1.25, rail: 1.2 };
const emission = async (h) => {
  if (n(h.cargoesflow_emission_value)) return { kg: r2(h.cargoesflow_emission_value), km: n(h.distance_km), source: 'carrier' };
  const mode = h.mode_type === 'land' ? (h.is_rail_transport_mode ? 'rail' : 'road') : h.mode_type || 'sea';
  let dist = n(h.distance_km);
  if (!dist) {
    const a = await point(h.origin_port_un_location_id);
    const b = await point(h.destination_port_un_location_id);
    const via = await point(h.transit_port_id);
    if (a && b) dist = (via ? km(a, via) + km(via, b) : km(a, b)) * DETOUR[mode];
  }
  const s = await settings();
  const tonnes = n(h.gross_weight_unit) / 1000;
  return { kg: r2((dist * tonnes * n(s[`co2_${mode}`])) / 1000), km: Math.round(dist), source: 'estimate', mode };
};
registerCompute(HM, 'co2_kg', async (h) => (await emission(h)).kg);
const emissions = async ({ range }) => {
  const hs = await M(HM).findAll({ where: { state: { [Op.ne]: 'cancelled' }, ...(range ? { shipment_date: { [Op.between]: range } } : {}) }, order: [['id', 'DESC']], limit: 2000, raw: true });
  const clients = await namesOf('res.partner', hs.map((h) => h.client_id));
  const out = [];
  const by = new Map();
  for (const h of hs) {
    const e = await emission(h);
    if (!e.kg) continue;
    out.push({ cells: [h.booking_nomination_no || h.id, clients.get(S(h.client_id)) || '', e.mode || h.mode_type || '', n(h.gross_weight_unit), e.km, e.kg, e.source], open: { model: HM, res_id: h.id } });
    const c = by.get(S(h.client_id)) || [0, 0]; by.set(S(h.client_id), [c[0] + 1, c[1] + e.kg]);
  }
  const { text, int, money } = col;
  return {
    title: 'Cargo Emissions', dashboard: true, period: true, kpis: [{ label: 'Emissions (kg CO2e)', value: r2(out.reduce((s, x) => s + x.cells[5], 0)), type: 'money' }, { label: 'Shipments measured', value: out.length }, { label: 'Without weight or distance', value: hs.length - out.length }],
    tables: [{ title: 'By customer', columns: [text('Customer'), int('Shipments'), money('kg CO2e')], rows: [...by].map(([k, [c, kg]]) => ({ cells: [clients.get(k) || 'No customer', c, r2(kg)] })).sort((a, b) => b.cells[2] - a.cells[2]) },
      { title: 'By shipment', columns: [text('Shipment'), text('Customer'), text('Mode'), money('Weight (kg)'), int('Distance (km)'), money('kg CO2e'), text('Source')], rows: out }],
  };
};
fin.KINDS.cargo_emissions = { model: HM, run: emissions };

module.exports = { addPage, addColumns, addToForm, emission, cfsLines, nextStages };
