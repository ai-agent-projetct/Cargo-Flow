// Advanced features, part 3: air waybills (fill, check, issue, print), the
// electronic messages FWB and FHL, the airline's CASS statement against our
// own costs, and control of the air waybill numbers in stock.
const { Op } = require('sequelize');
const R = require('./registry');
const { button, hook, BUTTONS } = require('./methods');
const { row, rows, act, rateOf, companyOf, err, HM, MM } = require('./dpw-ops');
const flow = require('./dpw-flow');
const gaps = require('./dpw-gaps');
const fin = require('./finreports');
const docgen = require('./docgen');
const core = require('./plus-core');
const { addColumns } = require('./plus-ops');
const { fld } = require('./gap-models').build;

const { notify, ask, open, namesOf, nameOf, keyOf, btn, before, editForm, n, r2, S } = flow.ui;
const { day, col } = core;
const M = (m) => R.MODELS[m];
const F = (m) => R.fieldsOf(m) || {};
const orm = () => require('./orm');
const idOf = (v) => keyOf(S(v));
const AW = 'air.waybill';
const STOCK = 'mawb.stock';
const SL = 'mawb.stock.line';

// ── Air waybill numbers ──────────────────────────────────────────────────────
const digits = (v) => String(v || '').replace(/\D/g, '');
/** 3 digit airline prefix, 7 digit serial and its check digit (serial mod 7). */
const goodAwb = (v) => { const d = digits(v); return d.length === 11 && Number(d.slice(3, 10)) % 7 === Number(d[10]); };
const showAwb = (v) => { const d = digits(v); return d.length === 11 ? `${d.slice(0, 3)}-${d.slice(3)}` : String(v || ''); };
const stockLineOf = async (number) => { const d = digits(number); return d ? (await M(SL).findAll({ where: { mawb_number: { [Op.like]: `%${d.slice(-5)}` } }, raw: true })).find((l) => digits(l.mawb_number) === d || digits(l.mawb_number) === d.slice(3)) : null; };
/** May this job use this number of the stock? */
const checkAllocation = async (line, master) => {
  if (line.void_reason) throw err(422, `Air waybill ${line.mawb_number} is void: ${line.void_reason}`);
  if (S(line.allocated_company_id) && S(line.allocated_company_id) !== S(master.company_id)) throw err(422, `Air waybill ${line.mawb_number} is allocated to ${await nameOf('res.company', line.allocated_company_id)}.`);
  if (S(line.allocated_partner_id) && master.id) {
    const houses = await flow.housesOf(master.id);
    if (houses.length && !houses.some((h) => S(h.client_id) === S(line.allocated_partner_id))) throw err(422, `Air waybill ${line.mawb_number} is reserved for ${await nameOf('res.partner', line.allocated_partner_id)}.`);
  }
};
const checkMasterNumber = async (v, master) => {
  const at = S(v.mawb_stock_line_id) ? await row(SL, S(v.mawb_stock_line_id)) : null;
  if (at) await checkAllocation(at, master);
  if (v.awb_number) {
    if (!goodAwb(v.awb_number)) throw err(422, `${v.awb_number} is not a valid air waybill number: 11 digits, the last one is the check digit.`);
    v.awb_number = showAwb(v.awb_number);
    const line = await stockLineOf(v.awb_number);
    if (line && S(line.master_shipment_id) !== (master.id ? String(master.id) : null)) {
      await checkAllocation(line, master);
      if (line.status !== 'available') throw err(422, `Air waybill ${v.awb_number} is already used.`);
      v.mawb_stock_line_id = line.id;
    }
    const twin = await M(MM).findOne({ where: { awb_number: v.awb_number, state: { [Op.ne]: 'cancelled' }, ...(master.id ? { id: { [Op.ne]: master.id } } : {}) }, raw: true });
    if (twin) throw err(422, `Air waybill ${v.awb_number} is already on master ${twin.name || twin.id}.`);
  } else if (at && goodAwb(at.mawb_number)) v.awb_number = showAwb(at.mawb_number);
  return v;
};
hook('beforeCreate', async (m, v) => (m === MM && (v.awb_number || S(v.mawb_stock_line_id)) ? checkMasterNumber(v, { company_id: v.company_id }) : v));
hook('beforeWrite', async (m, ids, v) => {
  if (m === MM && (v.awb_number || S(v.mawb_stock_line_id))) return checkMasterNumber(v, { ...await row(MM, ids[0]), ...('company_id' in v ? { company_id: v.company_id } : {}) });
  if (m === HM && v.mawb_no) { if (!goodAwb(v.mawb_no)) throw err(422, `${v.mawb_no} is not a valid air waybill number: 11 digits, the last one is the check digit.`); return { ...v, mawb_no: showAwb(v.mawb_no) }; }
  return v;
});
// The day a number was used, and the trail of what happened to it.
hook('afterWrite', async (m, ids, vals, ctx) => {
  if (m !== MM || !('mawb_stock_line_id' in vals)) return;
  for (const id of ids) {
    const gone = await M(SL).findAll({ where: { used_on: { [Op.ne]: null }, status: 'available' }, raw: true });
    for (const l of gone) { await M(SL).update({ used_on: null }, { where: { id: l.id } }); await gaps.log(STOCK, l.mawb_stock_id, `${l.mawb_number} released`, ctx); }
    const l = S(vals.mawb_stock_line_id) ? await row(SL, S(vals.mawb_stock_line_id)) : null;
    if (l && !l.used_on) { await M(SL).update({ used_on: orm().today(), master_shipment_id: String(id) }, { where: { id: l.id } }); await gaps.log(STOCK, l.mawb_stock_id, `${l.mawb_number} used on ${await nameOf(MM, id)}`, ctx); }
  }
});
button(STOCK, 'cf_allocate', async (ids, kw, ctx) => {
  const s = await row(STOCK, ids[0]);
  const count = Math.floor(n(s.give_count));
  if (!S(s.give_company_id) && !S(s.give_partner_id)) throw err(422, 'Choose the branch or the customer that gets the numbers.');
  if (count < 1) throw err(422, 'Enter how many numbers to allocate.');
  const free = await M(SL).findAll({ where: { mawb_stock_id: String(s.id), status: 'available', allocated_company_id: null, allocated_partner_id: null, void_reason: null }, order: [['id', 'ASC']], limit: count, raw: true });
  if (free.length < count) throw err(422, `Only ${free.length} free number(s) are left in this stock.`);
  await M(SL).update({ allocated_company_id: S(s.give_company_id), allocated_partner_id: S(s.give_partner_id), allocated_on: orm().today() }, { where: { id: { [Op.in]: free.map((l) => l.id) } } });
  const who = [S(s.give_company_id) && await nameOf('res.company', s.give_company_id), S(s.give_partner_id) && await nameOf('res.partner', s.give_partner_id)].filter(Boolean).join(', ');
  await gaps.log(STOCK, s.id, `${free[0].mawb_number} to ${free[free.length - 1].mawb_number} (${count}) allocated to ${who}`, ctx);
  await M(STOCK).update({ give_company_id: null, give_partner_id: null, give_count: null }, { where: { id: s.id } });
  return true;
});
button(STOCK, 'cf_take_back', async (ids, kw, ctx) => {
  const [k] = await M(SL).update({ allocated_company_id: null, allocated_partner_id: null, allocated_on: null }, { where: { mawb_stock_id: String(ids[0]), status: 'available', [Op.or]: [{ allocated_company_id: { [Op.ne]: null } }, { allocated_partner_id: { [Op.ne]: null } }] } });
  if (k) await gaps.log(STOCK, ids[0], `${k} unused number(s) taken back`, ctx);
  return notify(`${k} unused number(s) taken back.`);
});
button(STOCK, 'cf_void', async () => ask('Void a Number', 'cf_void_number', { kind: 'text', label: 'Number and reason', message: 'Type the air waybill number, a space and the reason, for example: 176-12345675 damaged form' }));
button(STOCK, 'cf_void_number', async (ids, kw, ctx) => {
  const [, num, why] = String(kw.value || '').trim().match(/^([\d-]+)\s+(.+)$/) || [];
  if (!num) throw err(422, 'Type the number, a space and the reason.');
  const l = (await rows(SL, { mawb_stock_id: String(ids[0]) })).find((x) => digits(x.mawb_number) === digits(num));
  if (!l) throw err(422, `${num} is not in this stock.`);
  if (l.status !== 'available') throw err(422, `${num} is used and cannot be voided.`);
  await M(SL).update({ void_reason: why.slice(0, 250) }, { where: { id: l.id } });
  await gaps.log(STOCK, ids[0], `${l.mawb_number} voided: ${why}`, ctx);
  return true;
});
editForm(STOCK, (a) => {
  const v = R.viewsOf(STOCK).form;
  const names = ['give_company_id', 'give_partner_id', 'give_count'];
  for (const k of names) v.fields[k] = F(STOCK)[k];
  const group = `<group string="Allocate Numbers">${names.map((k) => fld(k)).join('')}<button name="cf_allocate" string="Allocate" type="object" class="btn-primary"/><button name="cf_take_back" string="Take Back Unused" type="object"/><button name="cf_void" string="Void a Number" type="object"/></group>`;
  return a.replace('</sheet>', `${group}</sheet>${/oe_chatter/.test(a) ? '' : '<div class="oe_chatter"><field name="message_ids"/></div>'}`);
});
addColumns(SL, ['allocated_company_id', 'allocated_partner_id', 'used_on', 'void_reason'], [[STOCK, 'line_ids']]);
// Get MAWB: the branch's own numbers and its customer's first.
{
  const fetch = BUTTONS[MM].fetch_mawb_stocks;
  button(MM, 'fetch_mawb_stocks', async (ids, kw, ctx) => {
    const m = await row(MM, ids[0]);
    if (m && !S(m.mawb_stock_line_id) && S(m.shipping_line_id)) {
      const stocks = (await rows(STOCK, { airline_id: S(m.shipping_line_id) })).map((s) => String(s.id));
      const clients = (await flow.housesOf(m.id)).map((h) => S(h.client_id)).filter(Boolean);
      const free = await M(SL).findAll({ where: { mawb_stock_id: { [Op.in]: stocks }, status: 'available', master_shipment_id: null, void_reason: null }, order: [['id', 'ASC']], raw: true });
      const fits = free.filter((l) => (!S(l.allocated_company_id) || S(l.allocated_company_id) === S(m.company_id)) && (!S(l.allocated_partner_id) || clients.includes(S(l.allocated_partner_id))));
      const best = fits.find((l) => S(l.allocated_partner_id)) || fits.find((l) => S(l.allocated_company_id)) || fits[0];
      if (best) return orm().write(MM, [m.id], { mawb_stock_line_id: best.id }, ctx);
      if (free.length) throw err(422, 'The free numbers of this airline are allocated to other branches or customers.');
    }
    return fetch(ids, kw, ctx);
  });
}
const awbStock = async () => {
  const stocks = await M(STOCK).findAll({ raw: true });
  const ls = await M(SL).findAll({ order: [['id', 'ASC']], raw: true });
  const airlines = await namesOf('freight.carrier', stocks.map((s) => s.airline_id));
  const cos = await namesOf('res.company', ls.map((l) => l.allocated_company_id));
  const ps = await namesOf('res.partner', ls.map((l) => l.allocated_partner_id));
  const ms = await namesOf(MM, ls.map((l) => l.master_shipment_id));
  const { text, int } = col;
  const stateOf = (l) => (l.void_reason ? 'Void' : l.status !== 'available' ? 'Used' : S(l.allocated_company_id) || S(l.allocated_partner_id) ? 'Allocated' : 'Free');
  const count = (xs, s) => xs.filter((l) => stateOf(l) === s).length;
  return {
    title: 'AWB Stock', noPeriod: true, noPosted: true, empty: 'No air waybill numbers are in stock.',
    columns: [text('Airline / Number'), int('Numbers'), int('Free'), int('Allocated'), int('Used'), int('Void'), text('Allocated to'), text('Used on'), text('Master')],
    rows: stocks.map((s) => {
      const mine = ls.filter((l) => S(l.mawb_stock_id) === String(s.id));
      return { bold: true, open: { model: STOCK, res_id: s.id }, cells: [`${airlines.get(S(s.airline_id)) || 'Airline'} ${s.from_no || ''} - ${s.to_no || ''}`, mine.length, count(mine, 'Free'), count(mine, 'Allocated'), count(mine, 'Used'), count(mine, 'Void'), '', '', ''],
        children: mine.map((l) => { const st = stateOf(l); return { cells: [l.mawb_number, '', st === 'Free' ? 1 : '', st === 'Allocated' ? 1 : '', st === 'Used' ? 1 : '', st === 'Void' ? 1 : '', [cos.get(S(l.allocated_company_id)), ps.get(S(l.allocated_partner_id)), l.void_reason].filter(Boolean).join(', '), day(l.used_on) || '', ms.get(S(l.master_shipment_id)) || ''] }; }) };
    }),
  };
};
fin.KINDS.awb_stock = { model: STOCK, run: awbStock };

// ── Filling a waybill from the job ───────────────────────────────────────────
const airport = async (id) => { const p = S(id) && await row('freight.port', id); return p ? String(p.code || '').trim().slice(-3).toUpperCase() : ''; };
const partyVals = async (side, id) => {
  if (!S(id)) return {};
  const [p] = await orm().read('res.partner', [idOf(id)], ['name', 'street', 'street2', 'city', 'zip', 'country_id']);
  if (!p) return {};
  const c = p.country_id ? await row('res.country', p.country_id[0]) : null;
  return { [`${side}_name`]: p.name, [`${side}_address`]: [p.street, p.street2].filter(Boolean).join('\n'), [`${side}_city`]: p.city || '', [`${side}_zip`]: p.zip || '', [`${side}_country`]: (c && c.code) || '' };
};
const companyParty = async (side, id) => {
  const c = S(id) ? await core.companyCard(id) : null;
  if (!c) return {};
  const country = S(c.country_id) ? await row('res.country', c.country_id) : null;
  return { [`${side}_name`]: c.name, [`${side}_address`]: [c.street, c.street2].filter(Boolean).join('\n'), [`${side}_city`]: c.city || '', [`${side}_zip`]: c.zip || '', [`${side}_country`]: (country && country.code) || '' };
};
/** The IATA special handling code of a dangerous goods class. */
const SHC_OF = { 1: 'REX', 2.1: 'RFG', 2.2: 'RNG', 2.3: 'RPG', 3: 'RFL', 4.1: 'RFS', 4.2: 'RSC', 4.3: 'RFW', 5.1: 'ROX', 5.2: 'ROP', 6.1: 'RPB', 6.2: 'RIS', 7: 'RRY', 8: 'RCM', 9: 'RMD' };
const shcOf = (cls) => { const c = (String(cls || '').match(/\d(?:\.\d)?/) || [''])[0]; return SHC_OF[c] || SHC_OF[c.slice(0, 1)]; };
// The usual codes; the list can be extended under Special Handling Codes.
const CODES = {
  dg: { CAO: 'Cargo aircraft only', REX: 'Explosives', RCX: 'Explosives 1.3C', RFG: 'Flammable gas', RNG: 'Non-flammable non-toxic gas', RCL: 'Cryogenic liquids', RPG: 'Toxic gas', RFL: 'Flammable liquid', RFS: 'Flammable solid', RSC: 'Spontaneously combustible', RFW: 'Dangerous when wet', ROX: 'Oxidizer', ROP: 'Organic peroxide', RPB: 'Toxic substance', RIS: 'Infectious substance', RRW: 'Radioactive, category I (white)', RRY: 'Radioactive, categories II and III (yellow)', RCM: 'Corrosive', RMD: 'Miscellaneous dangerous goods', ICE: 'Dry ice', MAG: 'Magnetized material' },
  other: { AVI: 'Live animals', BIG: 'Outsized', COL: 'Cool goods', CRT: 'Control room temperature +15 to +25 C', DIP: 'Diplomatic mail', EAP: 'e-freight with paper documents', EAT: 'Foodstuffs', EAW: 'e-freight without paper documents', ERT: 'Extended room temperature +2 to +25 C', FRO: 'Frozen goods', HEA: 'Heavy cargo, 150 kg and over per piece', HUM: 'Human remains in coffin', LHO: 'Living human organs or blood', NWP: 'Newspapers and magazines', PEF: 'Flowers', PEM: 'Meat', PEP: 'Fruit and vegetables', PER: 'Perishable cargo', PES: 'Fish and seafood', PIL: 'Pharmaceuticals', SPX: 'Secure for passenger and all-cargo aircraft', VAL: 'Valuable cargo', VUN: 'Vulnerable cargo', WET: 'Shipments of wet material not packed in watertight containers' },
};
core.SEEDS.push(async () => {
  const C = M('awb.handling.code');
  if (!(await C.count())) await C.bulkCreate(Object.entries(CODES).flatMap(([k, list]) => Object.entries(list).map(([code, name]) => ({ code, name, needs_dg: k === 'dg', active: true }))));
});
const fill = async (kind, jobId) => {
  const mawb = kind === 'mawb';
  const j = await row(mawb ? MM : HM, jobId);
  if (!j) throw err(404, 'Shipment not found.');
  if (j.mode_type !== 'air') throw err(422, 'An air waybill is for a shipment by air.');
  const master = mawb ? j : S(j.parent_id) ? await row(MM, j.parent_id) : null;
  const houses = mawb ? await flow.housesOf(j.id) : [j];
  const number = (master && master.awb_number) || (!mawb && j.mawb_no) || '';
  const legs = await rows(mawb ? 'freight.master.shipment.route' : 'freight.house.shipment.route', { shipment_id: String(j.id) });
  const main = legs.find((l) => l.flight_number) || legs.find((l) => l.route_type === 'main_carriage') || {};
  const co = await core.companyCard(j.company_id);
  const cm = mawb ? 'master.shipment.charge.cost' : 'house.shipment.charge.revenue';
  const charges = await rows(cm, { [mawb ? 'master_shipment_id' : 'house_shipment_id']: String(j.id) });
  const freight = []; const other = [];
  for (const c of charges) (/freight/i.test(`${c.charge_description || ''} ${await nameOf('product.product', c.product_id)}`) ? freight : other).push(c);
  const kg = n(j.chargeable_kg) || n(j.gross_weight_unit);
  const total = r2(freight.reduce((s, c) => s + n(c.total_amount), 0));
  const cost = (c) => `${c.charge_description || 'Charge'} ${r2(c.total_amount)}`;
  const dg = [];
  for (const h of houses) dg.push(...await docgen.dgOf(h.id));
  const codes = new Map((await M('awb.handling.code').findAll({ raw: true })).map((c) => [c.code, c.id]));
  const collect = charges.some((c) => c.charge_type === 'ccx');
  const issued = await nameOf('freight.un.location', j.origin_un_location_id);
  return {
    kind, [mawb ? 'master_shipment_id' : 'house_shipment_id']: j.id, ...(mawb || !master ? {} : { master_shipment_id: master.id }),
    name: mawb ? number || j.name : j.hbl_number || j.booking_nomination_no, mawb_number: showAwb(number), company_id: S(j.company_id) && idOf(j.company_id), airline_id: S((master || j).shipping_line_id) && idOf((master || j).shipping_line_id),
    ...(mawb ? await companyParty('shipper', j.company_id) : await partyVals('shipper', S(j.shipper_address_id) || S(j.shipper_id) || j.client_id)),
    ...await partyVals('consignee', mawb ? S(j.awb_consignee_id) || S((houses[0] || {}).consignee_id) : S(j.consignee_address_id) || j.consignee_id),
    agent_name: co ? co.name : '', agent_city: (co && co.city) || '', agent_iata: (co && co.iata_agent_code) || '',
    notify: mawb ? '' : j.notify_party_1 || '', origin: await airport(j.origin_port_un_location_id), destination: await airport(j.destination_port_un_location_id), via: await airport(j.transit_port_id),
    flight: String(main.flight_number || '').toUpperCase(), flight_date: day(main.etd_time) || day(j.etd_time) || null, currency: co && S(co.currency_id) ? await nameOf('res.currency', co.currency_id) : '',
    charge_term: collect ? 'ccx' : 'ppx', other_term: collect ? 'ccx' : 'ppx', declared_carriage: 'NVD', declared_customs: 'NCV', insurance: 'XXX',
    handling: dg.length ? `DANGEROUS GOODS AS PER ATTACHED DECLARATION: ${docgen.dgText(dg)}` : '', shc_ids: [[6, 0, [...new Set(dg.map((x) => codes.get(shcOf(x.cls))).filter(Boolean))]]],
    pieces: Math.round(n(j.packages_count) || n(j.pack_unit)), gross_weight: n(j.gross_weight_unit), rate_class: kg >= 45 ? 'q' : 'n', chargeable_weight: kg, rate: kg ? r2(total / kg) : 0, total, volume: n(j.volume_unit),
    goods: mawb && houses.length > 1 ? 'CONSOLIDATION AS PER ATTACHED LIST' : (houses[0] && (houses[0].commodity || houses[0].goods_description)) || j.commodity || '',
    other_charges: other.map(cost).join('\n'), other_agent: mawb ? 0 : r2(other.reduce((s, c) => s + n(c.total_amount), 0)), other_carrier: mawb ? r2(other.reduce((s, c) => s + n(c.total_amount), 0)) : 0,
    issue_date: orm().today(), issue_place: issued || (co && co.city) || '', signature: co ? co.name : '',
  };
};
const openWaybill = (kind) => async (ids, kw, ctx) => {
  const link = kind === 'mawb' ? 'master_shipment_id' : 'house_shipment_id';
  const old = await M(AW).findOne({ where: { kind, [link]: String(ids[0]), state: { [Op.ne]: 'cancelled' } }, raw: true });
  return act(AW, old ? old.id : await orm().create(AW, await fill(kind, ids[0]), ctx), { name: 'Air Waybill' });
};
button(HM, 'cf_air_waybill', openWaybill('hawb'));
button(MM, 'cf_air_waybill', openWaybill('mawb'));
button(MM, 'cf_house_waybills', async (ids, kw, ctx) => {
  const houses = await flow.housesOf(ids[0]);
  if (!houses.length) throw err(422, 'This master has no house shipment.');
  for (const h of houses) await openWaybill('hawb')([h.id], {}, ctx);
  return open(AW, 'House Air Waybills', [['house_shipment_id', 'in', houses.map((h) => h.id)]]);
});
const notAir = ['|', ['id', '=', false], ['mode_type', '!=', 'air']];
before(HM, 'action_change_status', btn('Air Waybill', 'cf_air_waybill', notAir, ''));
before(MM, 'action_change_status', btn('Air Waybill', 'cf_air_waybill', notAir, '') + btn('House Waybills', 'cf_house_waybills', notAir, ''));

// ── Checking and issuing ─────────────────────────────────────────────────────
const waybill = async (id) => {
  const [w] = await orm().read(AW, [Number(id)]);
  if (!w) throw err(404, 'Air waybill not found.');
  w.codes = w.shc_ids && w.shc_ids.length ? await orm().read('awb.handling.code', w.shc_ids, ['code', 'name', 'needs_dg']) : [];
  w.houses = w.kind === 'mawb' ? (w.master_shipment_id ? await flow.housesOf(idOf(w.master_shipment_id)) : []) : w.house_shipment_id ? [await row(HM, idOf(w.house_shipment_id))] : [];
  w.dg = [];
  for (const h of w.houses.filter(Boolean)) w.dg.push(...await docgen.dgOf(h.id));
  return w;
};
const LABEL = { shipper: 'Shipper', consignee: 'Consignee' };
const problemsOf = (w) => {
  const out = [];
  const need = (ok, text) => { if (!ok) out.push(text); };
  need(goodAwb(w.mawb_number), w.mawb_number ? `Air waybill number ${w.mawb_number}: 11 digits with a correct check digit are needed.` : 'Air waybill number is missing.');
  if (w.kind === 'hawb') need(/^[A-Z0-9-]{1,30}$/i.test(w.name || ''), 'House air waybill number: letters, digits and dashes only.');
  for (const s of ['shipper', 'consignee']) {
    for (const k of ['name', 'address', 'city']) need(String(w[`${s}_${k}`] || '').trim(), `${LABEL[s]} ${k} is missing.`);
    need(/^[A-Z]{2}$/i.test(w[`${s}_country`] || ''), `${LABEL[s]} country: the two letter country code is needed.`);
  }
  if (w.kind === 'mawb') { need(w.agent_name, 'Issuing agent is missing.'); need(/^\d{7}(\d{4})?$/.test(digits(w.agent_iata)), 'Agent IATA code: 7 digits, or 11 with the CASS address.'); }
  for (const [k, l] of [['origin', 'Airport of departure'], ['destination', 'Airport of destination']]) need(/^[A-Z]{3}$/i.test(w[k] || ''), `${l}: the three letter airport code is needed.`);
  need(!w.origin || w.origin !== w.destination, 'Departure and destination are the same airport.');
  if (w.via) need(/^[A-Z]{3}$/i.test(w.via), 'Transit airport: the three letter airport code is needed.');
  if (w.kind === 'mawb') { need(/^[A-Z0-9]{2}\d{1,4}[A-Z]?$/i.test(String(w.flight || '').replace(/\s/g, '')), 'Flight number, for example EK201.'); need(w.flight_date, 'Flight date is missing.'); }
  need(/^[A-Z]{3}$/i.test(w.currency || ''), 'Currency: the three letter code is needed.');
  need(n(w.pieces) > 0, 'Number of pieces is missing.');
  need(n(w.gross_weight) > 0, 'Gross weight is missing.');
  need(n(w.chargeable_weight) >= n(w.gross_weight), 'Chargeable weight is lower than the gross weight.');
  if (w.kind === 'mawb') { need(w.rate_class, 'Rate class is missing.'); need(n(w.total) > 0, 'Freight total is missing.'); }
  const due = w.rate_class === 'm' ? n(w.rate) : n(w.rate) * n(w.chargeable_weight);
  if (n(w.total) && n(w.rate)) need(Math.abs(due - n(w.total)) <= Math.max(1, 0.006 * n(w.chargeable_weight)), `Freight total ${r2(w.total)} is not rate x chargeable weight (${r2(due)}).`);
  if (w.rate_class === 'c') need(/^\d{4}$/.test(w.commodity_item || ''), 'Rate class C needs the 4 digit commodity item number.');
  need(String(w.goods || '').trim(), 'Nature and quantity of goods is missing.');
  const dgCode = w.codes.some((c) => c.needs_dg);
  if (w.dg.length) { need(dgCode, 'The cargo has dangerous goods: add a dangerous goods handling code.'); need(w.dg.every((x) => /^\d{4}$/.test(x.un) && x.cls), 'Every dangerous goods line needs a UN number and a class.'); }
  if (dgCode) need(w.dg.length, 'A dangerous goods handling code is set, but the shipment has no dangerous goods lines.');
  need(w.codes.length <= 9, 'At most nine special handling codes are allowed.');
  need(w.issue_date && w.issue_place && w.signature, 'Date, place and signature of issue are needed.');
  return out;
};
const review = async (id) => {
  const w = await waybill(id);
  const p = problemsOf(w);
  await M(AW).update({ problems: p.join('\n') || null, state: p.length ? 'draft' : w.state === 'draft' ? 'checked' : w.state }, { where: { id: w.id } });
  return { w, p };
};
button(AW, 'cf_check', async (ids) => { const { p } = await review(ids[0]); return p.length ? notify(`${p.length} point(s) to correct:\n${p.join('\n')}`) : notify('The air waybill is complete and may be issued.'); });
button(AW, 'cf_refill', async (ids, kw, ctx) => {
  const w = await row(AW, ids[0]);
  if (!['draft', 'checked'].includes(w.state)) throw err(422, 'An issued air waybill is not filled again. Cancel it first.');
  await orm().write(AW, [w.id], { ...await fill(w.kind, S(w.kind === 'mawb' ? w.master_shipment_id : w.house_shipment_id)), state: 'draft', problems: false }, ctx);
  return true;
});
button(AW, 'cf_issue', async (ids, kw, ctx) => {
  for (const id of ids) {
    const { w, p } = await review(id);
    if (['issued', 'cancelled'].includes(w.state)) throw err(422, `This air waybill is already ${w.state}.`);
    if (p.length) throw err(422, `Correct these points first:\n${p.join('\n')}`);
    if (w.kind === 'mawb') {
      const line = await stockLineOf(w.mawb_number);
      const master = await row(MM, idOf(w.master_shipment_id));
      if (line && S(line.master_shipment_id) !== String(master.id)) await orm().write(MM, [master.id], { mawb_stock_line_id: line.id }, ctx);
      if (line) await M(SL).update({ waybill_id: String(id), used_on: line.used_on || orm().today() }, { where: { id: line.id } });
      if (!master.awb_number) await orm().write(MM, [master.id], { awb_number: showAwb(w.mawb_number) }, ctx);
      for (const h of w.houses) await M(HM).update({ mawb_no: showAwb(w.mawb_number) }, { where: { id: h.id } });
    }
    await M(AW).update({ state: 'issued' }, { where: { id } });
    await gaps.log(w.kind === 'mawb' ? MM : HM, idOf(w.kind === 'mawb' ? w.master_shipment_id : w.house_shipment_id), `Air waybill ${w.kind === 'mawb' ? w.mawb_number : w.name} issued`, ctx);
  }
  return true;
});
button(AW, 'cf_draft', async (ids) => { for (const w of await core.byIds(AW, ids)) { if (['queued', 'sent', 'accepted'].includes(w.eawb_state)) throw err(422, 'This air waybill was sent to the airline. Ask the airline to cancel it first.'); await M(AW).update({ state: 'draft' }, { where: { id: w.id } }); } return true; });
hook('beforeCreate', async (m, v) => (m === AW ? { ...v, state: v.state || 'draft', eawb_state: v.eawb_state || 'none' } : v));
hook('beforeWrite', async (m, ids, v) => {
  if (m !== AW) return v;
  const touched = Object.keys(v).filter((k) => !/^(eawb_|state$|problems$)/.test(k));
  for (const w of await core.byIds(AW, ids)) if (touched.length && ['issued', 'cancelled'].includes(w.state)) throw err(422, 'An issued air waybill cannot be changed. Set it back to draft first.');
  for (const k of ['origin', 'destination', 'via', 'currency', 'shipper_country', 'consignee_country', 'flight']) if (typeof v[k] === 'string') v[k] = v[k].trim().toUpperCase();
  return touched.length && !v.state ? { ...v, state: 'draft' } : v;
});
hook('beforeUnlink', async (m, ids) => { if (m === AW) for (const w of await core.byIds(AW, ids)) if (w.state === 'issued') throw err(422, 'An issued air waybill cannot be deleted.'); });

// ── Printing: the usual air waybill layout ───────────────────────────────────
const CLASS = { m: 'M', n: 'N', q: 'Q', s: 'S', c: 'C' };
const drawAwb = (d) => {
  const { w } = d;
  const pg = new docgen.Page();
  const L = 30; const X = 297; const W2 = 267;
  const block = (s) => [w[`${s}_name`], w[`${s}_address`], [w[`${s}_zip`], w[`${s}_city`], w[`${s}_country`]].filter(Boolean).join(' ')].filter(Boolean).join('\n');
  const no = w.kind === 'mawb' ? w.mawb_number : w.name;
  pg.text(L, 22, w.kind === 'mawb' ? String(w.mawb_number || '') : `HAWB ${w.name || ''}`, 12, true).text(430, 22, String(no || ''), 12, true);
  if (w.kind === 'hawb') pg.text(230, 24, `MAWB ${w.mawb_number || '-'}`, 9);
  if (w.state !== 'issued') pg.text(230, 10, 'DRAFT - NOT ISSUED', 10, true);
  let y = 40;
  pg.field(L, y, W2, 60, "Shipper's name and address", block('shipper')).field(X, y, W2, 60, 'Not negotiable - Air Waybill issued by', d.issuer);
  pg.field(L, y + 60, W2, 60, "Consignee's name and address", block('consignee'));
  pg.field(X, y + 60, W2, 60, 'Conditions', 'The goods described herein are accepted in apparent good order and condition (except as noted) for carriage subject to the conditions of contract of the carrier.', 6);
  y += 120;
  pg.field(L, y, W2, 34, "Issuing carrier's agent name and city", [w.agent_name, w.agent_city].filter(Boolean).join(', ')).field(X, y, W2, 56, 'Accounting information / also notify', w.notify || '');
  pg.field(L, y + 34, 133, 22, "Agent's IATA code", w.agent_iata || '').field(L + 133, y + 34, 134, 22, 'Account no.', w.agent_account || '');
  y += 56;
  pg.field(L, y, W2, 24, 'Airport of departure and requested routing', [w.origin, w.via, w.destination].filter(Boolean).join(' - ')).field(X, y, W2, 24, 'Reference', d.ref);
  y += 24;
  const c1 = [['To', w.via || w.destination, 40], ['By first carrier', String(w.flight || '').slice(0, 2), 80], ['To', w.via ? w.destination : '', 40], ['Currency', w.currency, 45], ['WT/VAL', w.charge_term === 'ccx' ? 'COLL' : 'PPD', 45], ['Other', w.other_term === 'ccx' ? 'COLL' : 'PPD', 45], ['Declared value for carriage', w.declared_carriage, 120], ['Declared value for customs', w.declared_customs, 119]];
  let x = L;
  for (const [t, v, cw] of c1) { pg.field(x, y, cw, 26, t, String(v || ''), 8); x += cw; }
  y += 26;
  pg.field(L, y, 180, 26, 'Airport of destination', w.destination || '').field(L + 180, y, 180, 26, 'Requested flight / date', [w.flight, day(w.flight_date)].filter(Boolean).join(' / ')).field(L + 360, y, 174, 26, 'Amount of insurance', w.insurance || 'XXX');
  y += 26;
  pg.field(L, y, 534, 46, 'Handling information', [w.codes.map((c) => c.code).join(' '), w.handling].filter(Boolean).join('\n'), 7);
  y += 46;
  const cols = [[30, 'No. of pieces', w.pieces], [75, 'Gross weight', n(w.gross_weight).toFixed(1)], [135, 'kg', 'K'], [152, 'Rate class', CLASS[w.rate_class] || ''], [190, 'Commodity item', w.commodity_item || ''], [245, 'Chargeable weight', n(w.chargeable_weight).toFixed(1)], [310, 'Rate / charge', n(w.rate).toFixed(2)], [365, 'Total', n(w.total).toFixed(2)], [425, 'Nature and quantity of goods', '']];
  pg.box(L, y, 534, 170).line(L, y + 14, 564, y + 14).line(L, y + 150, 425, y + 150);
  for (const [cx, t, v] of cols) { pg.text(cx + 2, y + 3, t, 5.5); if (cx > L) pg.line(cx, y, cx, y + 170); if (v !== '') pg.text(cx + 2, y + 20, String(v), 8); }
  pg.para(427, y + 20, 135, [w.goods, n(w.volume) ? `VOL ${n(w.volume).toFixed(3)} MC` : ''].filter(Boolean).join('\n'), 7, 16);
  pg.text(32, y + 155, String(w.pieces || ''), 8, true).text(77, y + 155, n(w.gross_weight).toFixed(1), 8, true).text(367, y + 155, n(w.total).toFixed(2), 8, true);
  y += 170;
  const [ppd, coll] = w.charge_term === 'ccx' ? ['', n(w.total).toFixed(2)] : [n(w.total).toFixed(2), ''];
  const oth = (v) => (w.other_term === 'ccx' ? ['', n(v).toFixed(2)] : [n(v).toFixed(2), '']);
  const top = y;
  for (const [t, [a, b]] of [['Weight charge', [ppd, coll]], ['Total other charges due agent', oth(w.other_agent)], ['Total other charges due carrier', oth(w.other_carrier)]]) { pg.field(L, y, 110, 26, `Prepaid - ${t}`, a).field(L + 110, y, 110, 26, `Collect - ${t}`, b); y += 26; }
  const all = n(w.other_agent) + n(w.other_carrier);
  const pre = (w.charge_term === 'ccx' ? 0 : n(w.total)) + (w.other_term === 'ccx' ? 0 : all);
  pg.field(L, y, 110, 26, 'Total prepaid', pre ? pre.toFixed(2) : '').field(L + 110, y, 110, 26, 'Total collect', r2(n(w.total) + all - pre) ? (n(w.total) + all - pre).toFixed(2) : '');
  pg.field(L + 220, top, 314, 52, 'Other charges', w.other_charges || '', 7);
  pg.field(L + 220, top + 52, 314, 52, 'Shipper or agent certifies that the particulars on the face hereof are correct and that dangerous goods are properly described', w.signature || '');
  y = top + 104;
  pg.field(L, y, 534, 40, 'Executed on (date), at (place), signature of issuing carrier or its agent', [day(w.issue_date), w.issue_place, w.signature].filter(Boolean).join('   '));
  pg.text(430, y + 48, String(no || ''), 12, true);
  docgen.footer(pg, { ref: no || w.id, companyName: d.companyName }, w.kind === 'mawb' ? 'Master Air Waybill' : 'House Air Waybill');
  return [pg];
};
docgen.addDoc({ id: 9012, name: 'Air Waybill', model: AW, load: async (id) => { const w = await waybill(id); const issuer = w.kind === 'mawb' ? (w.airline_id ? w.airline_id[1] : '') : w.agent_name; return { w, issuer, ref: w.name || String(id), companyName: w.company_id ? w.company_id[1] : '' }; }, draw: drawAwb });

// ── Cargo-IMP messages ───────────────────────────────────────────────────────
const cim = (v, max = 35) => String(v || '').normalize('NFKD').toUpperCase().replace(/[^A-Z0-9 .\-\n]/g, ' ').replace(/[ \t]+/g, ' ').trim().slice(0, max).trim();
const num = (v, d = 1) => String(Number(n(v).toFixed(d)));
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const partyLines = (tag, w, s) => [tag, `/${cim(w[`${s}_name`])}`, `/${cim(String(w[`${s}_address`] || '').replace(/\n/g, ' '))}`, `/${cim(w[`${s}_city`], 17)}`, `/${cim(w[`${s}_country`], 2)}${w[`${s}_zip`] ? `/${cim(w[`${s}_zip`], 9)}` : ''}`];
/** Master air waybill message, FWB version 16. */
const fwb = (w) => {
  const cc = w.charge_term === 'ccx';
  const oc = w.other_term === 'ccx';
  const total = (t) => {
    const parts = [!cc === (t === 'PPD') && n(w.total) ? `WT${n(w.total).toFixed(2)}` : '', !oc === (t === 'PPD') && n(w.other_agent) ? `OA${n(w.other_agent).toFixed(2)}` : '', !oc === (t === 'PPD') && n(w.other_carrier) ? `OC${n(w.other_carrier).toFixed(2)}` : ''].filter(Boolean);
    const sum = (!cc === (t === 'PPD') ? n(w.total) : 0) + (!oc === (t === 'PPD') ? n(w.other_agent) + n(w.other_carrier) : 0);
    return parts.length ? [`${t}/${parts.join('/')}`, `/CT${sum.toFixed(2)}`] : [];
  };
  const by = cim(w.flight, 7).replace(/\s/g, '');
  const d = day(w.flight_date) || '';
  const i = day(w.issue_date) || '';
  const iata = digits(w.agent_iata);
  const goods = cim(String(w.goods || '').replace(/\n/g, ' '), 180);
  return [
    'FWB/16', `${showAwb(w.mawb_number)}${w.origin}${w.destination}/T${Math.round(n(w.pieces))}K${num(w.gross_weight)}${n(w.volume) ? `MC${num(w.volume, 2)}` : ''}`,
    `FLT/${by}/${d.slice(8)}`, `RTG/${w.via || w.destination}${by.slice(0, 2)}${w.via ? `/${w.destination}${by.slice(0, 2)}` : ''}`,
    ...partyLines('SHP', w, 'shipper'), ...partyLines('CNE', w, 'consignee'),
    `AGT//${iata.slice(0, 7)}${iata.length === 11 ? `/${iata.slice(7)}` : ''}`, `/${cim(w.agent_name)}`, `/${cim(w.agent_city || w.issue_place, 17)}`,
    ...(w.handling ? [`SSR/${cim(String(w.handling).replace(/\n/g, ' '), 65)}`] : []),
    `CVD/${w.currency}/${cc ? 'CC' : 'PP'}/${cc ? 'C' : 'P'}${oc ? 'C' : 'P'}/${w.declared_carriage || 'NVD'}/${w.declared_customs || 'NCV'}/${w.insurance || 'XXX'}`,
    `RTD/1/P${Math.round(n(w.pieces))}/K${num(w.gross_weight)}/C${CLASS[w.rate_class] || 'Q'}${w.commodity_item ? `/S${w.commodity_item}` : ''}/W${num(w.chargeable_weight)}/R${num(w.rate, 4)}/T${n(w.total).toFixed(2)}`,
    ...(goods.match(/.{1,20}/g) || []).slice(0, 9).map((g, k) => `/${k ? k + 1 : ''}${w.houses.length > 1 ? 'NC' : 'NG'}/${g.trim()}`),
    ...total('PPD'), ...total('COL'), `CER/${cim(w.signature, 20)}`,
    `ISU/${i.slice(8)}${MONTHS[Number(i.slice(5, 7)) - 1] || ''}${i.slice(2, 4)}/${cim(w.issue_place, 17)}/${cim(w.signature, 20)}`,
    ...(w.codes.length ? [`SPH${w.codes.slice(0, 9).map((c) => `/${c.code}`).join('')}`] : []),
  ].join('\n');
};
/** House list of a consolidation, FHL version 4: one message per house. */
const fhl = (w, h) => [
  'FHL/4', `MBI/${showAwb(w.mawb_number)}${w.origin}${w.destination}/T${Math.round(n(w.pieces))}K${num(w.gross_weight)}`,
  `HBS/${cim(h.name, 12).replace(/[^A-Z0-9]/g, '')}/${h.origin}${h.destination}/${Math.round(n(h.pieces))}/K${num(h.gross_weight)}//${cim(String(h.goods || '').replace(/\n/g, ' '), 15)}`,
  ...(h.codes.length ? [h.codes.slice(0, 9).map((c) => `/${c.code}`).join('')] : []),
  `TXT/${cim(String(h.goods || '').replace(/\n/g, ' '), 65)}`, ...partyLines('SHP', h, 'shipper'), ...partyLines('CNE', h, 'consignee'),
  `CVD/${h.currency}/${h.charge_term === 'ccx' ? 'CC' : 'PP'}/${h.declared_carriage || 'NVD'}/${h.declared_customs || 'NCV'}/${h.insurance || 'XXX'}`,
].join('\n');
const messagesOf = async (id) => {
  const w = await waybill(id);
  if (w.kind !== 'mawb') throw err(422, 'The electronic message is sent from the master air waybill: its house waybills go with it.');
  const out = [{ type: 'FWB', text: fwb(w) }];
  if (w.houses.length) {
    const hs = await M(AW).findAll({ where: { kind: 'hawb', house_shipment_id: { [Op.in]: w.houses.map((h) => String(h.id)) }, state: 'issued' }, raw: true });
    const missing = w.houses.filter((h) => !hs.some((x) => S(x.house_shipment_id) === String(h.id)));
    // A single house without its own waybill travels on the master alone.
    if (missing.length && w.houses.length > 1) throw err(422, `Issue the house air waybills first: ${missing.map((h) => h.hbl_number || h.booking_nomination_no).join(', ')}.`);
    for (const h of hs) out.push({ type: 'FHL', text: fhl(w, await waybill(h.id)) });
  }
  return { w, out };
};
button(AW, 'cf_show_message', async (ids) => {
  const { w, out } = await messagesOf(ids[0]);
  const all = out.map((x) => x.text).join('\n\n');
  await M(AW).update({ eawb_message: all }, { where: { id: w.id } });
  return { type: 'cf.download', download: { filename: `${digits(w.mawb_number)}_FWB.txt`, mime: 'text/plain', content: all } };
});
button(AW, 'cf_send_eawb', async (ids, kw, ctx) => {
  const { w, out } = await messagesOf(ids[0]);
  if (w.state !== 'issued') throw err(422, 'Issue the air waybill before it is sent.');
  if (['queued', 'sent', 'accepted'].includes(w.eawb_state)) throw err(422, `The message is already ${w.eawb_state}.`);
  const links = require('./plus-links');
  const c = await links.connectorFor('eawb', { carrier: w.airline_id && idOf(w.airline_id), company: w.company_id && idOf(w.company_id) });
  if (!c) throw err(422, 'No eAWB connection is set up. Add one under Administration > Integration > Connectors with the address and key of your cargo messaging provider. "Show Message" gives the message to send by hand.');
  await M(AW).update({ eawb_message: out.map((x) => x.text).join('\n\n'), eawb_state: 'queued', eawb_reply: null }, { where: { id: w.id } });
  for (const x of out) await links.queue(c, { name: `${x.type} ${w.mawb_number}`, payload: x.text, model: AW, id: w.id });
  await links.deliver();
  return true;
});
/** The airline's answer: FMA accepts, FNA rejects with the reason. */
const takeReply = async (id, text) => {
  const t = String(text || '').trim();
  const kind = (t.match(/^(FMA|FNA)\b/m) || [])[1];
  if (!kind) return false;
  const why = kind === 'FNA' ? (t.match(/^ACK\/(.*)$/m) || [])[1] || 'Rejected' : 'Accepted';
  await M(AW).update({ eawb_state: kind === 'FMA' ? 'accepted' : 'rejected', eawb_reply: `${why}\n${t}`.slice(0, 4000) }, { where: { id } });
  return true;
};
button(AW, 'cf_reply', async () => ask('Reply of the Airline', 'cf_reply_text', { kind: 'text', label: 'Paste the FMA or FNA message' }));
button(AW, 'cf_reply_text', async (ids, kw) => { if (!(await takeReply(ids[0], kw.value))) throw err(422, 'This is not an FMA or FNA message.'); return true; });

// ── CASS statement ───────────────────────────────────────────────────────────
const CS = 'cass.statement';
const CL = 'cass.statement.line';
const HEAD = { awb_number: /awb|waybill/i, awb_date: /date/i, origin: /orig|^from$/i, destination: /dest|^to$/i, weight: /weight|^kg/i, amount: /net|payable|amount|total/i, currency: /curr/i };
const cassRows = (base64) => {
  const XLSX = require('xlsx');
  let grid;
  try { const wb = XLSX.read(Buffer.from(String(base64).replace(/^data:[^,]*,/, ''), 'base64'), { type: 'buffer', cellDates: true, raw: false }); grid = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' }); } catch { throw err(422, 'The file cannot be read. Use Excel or CSV.'); }
  const at = grid.findIndex((r) => r.some((c) => HEAD.awb_number.test(c)) && r.some((c) => HEAD.amount.test(c)));
  if (at < 0) throw err(422, 'No heading row was found. The file needs at least the columns "AWB" and "Amount".');
  const cols = {};
  for (const [k, re] of Object.entries(HEAD)) { const i = grid[at].findIndex((c, x) => re.test(String(c).trim()) && !Object.values(cols).includes(x)); if (i >= 0) cols[k] = i; }
  const get = (r, k) => (k in cols ? r[cols[k]] : '');
  const amount = (v) => (typeof v === 'number' ? v : Number(String(v).replace(/[^\d.-]/g, '')) || 0);
  const date = (v) => { if (v instanceof Date) return v.toISOString().slice(0, 10); const s = String(v).trim(); return /^\d{4}-\d\d-\d\d/.test(s) ? s.slice(0, 10) : null; };
  return grid.slice(at + 1).filter((r) => digits(get(r, 'awb_number')).length >= 8).map((r) => ({ awb_number: showAwb(get(r, 'awb_number')), awb_date: date(get(r, 'awb_date')), origin: String(get(r, 'origin')).trim(), destination: String(get(r, 'destination')).trim(), weight: amount(get(r, 'weight')), amount: amount(get(r, 'amount')), currency: String(get(r, 'currency')).trim().toUpperCase() }));
};
button(CS, 'cf_load', async (ids) => {
  const s = await row(CS, ids[0]);
  if (s.state === 'done') throw err(422, 'This statement is closed.');
  if (!s.file) throw err(422, 'Attach the statement file first.');
  const got = cassRows(s.file);
  if (!got.length) throw err(422, 'No line with an air waybill number was found.');
  const cur = new Map((await M('res.currency').findAll({ raw: true })).map((c) => [c.name, String(c.id)]));
  const co = await row('res.company', s.company_id);
  await M(CL).destroy({ where: { statement_id: String(s.id) } });
  await M(CL).bulkCreate(got.map(({ currency, ...l }) => ({ ...l, statement_id: String(s.id), currency_id: cur.get(currency) || S(co && co.currency_id), status: 'new' })));
  await M(CS).update({ state: 'draft' }, { where: { id: s.id } });
  return BUTTONS[CS].cf_match(ids, {}, {});
});
const ourSide = async (master, house) => {
  const cost = master ? await rows('master.shipment.charge.cost', { master_shipment_id: String(master.id) }) : [];
  // Costs keyed on the houses that were not passed on from the master.
  const houses = master ? await flow.housesOf(master.id) : [house];
  const mine = houses.length ? (await rows('house.shipment.charge.cost', { house_shipment_id: { [Op.in]: houses.map((h) => String(h.id)) } })).filter((c) => !S(c.master_shipment_cost_charge_id)) : [];
  const airline = S((await row('freight.carrier', (master || house).shipping_line_id) || {}).partner_id);
  const use = [...cost, ...mine].filter((c) => !airline || !S(c.partner_id) || S(c.partner_id) === airline);
  return { amount: r2(use.reduce((s, c) => s + n(c.total_amount), 0)), weight: n((master || house).chargeable_kg) || n((master || house).gross_weight_unit) };
};
button(CS, 'cf_match', async (ids) => {
  const s = await row(CS, ids[0]);
  if (s.state === 'done') throw err(422, 'This statement is closed.');
  await M(CL).destroy({ where: { statement_id: String(s.id), status: 'not_billed' } });
  const ls = await rows(CL, { statement_id: String(s.id) });
  const masters = await M(MM).findAll({ where: { awb_number: { [Op.ne]: null }, state: { [Op.ne]: 'cancelled' } }, raw: true });
  const stock = new Map((await M(SL).findAll({ where: { master_shipment_id: { [Op.ne]: null } }, raw: true })).map((l) => [digits(l.mawb_number), S(l.master_shipment_id)]));
  const seen = new Set();
  const tol = n(s.tolerance);
  for (const l of ls) {
    const d = digits(l.awb_number);
    const master = masters.find((m) => digits(m.awb_number) === d) || (stock.get(d) ? await row(MM, stock.get(d)) : null);
    const house = master ? null : await M(HM).findOne({ where: { mawb_no: showAwb(d), state: { [Op.ne]: 'cancelled' } }, raw: true });
    const v = { master_shipment_id: master ? String(master.id) : null, house_shipment_id: house ? String(house.id) : null, our_amount: 0, our_weight: 0, status: 'unknown' };
    if (master || house) {
      const o = await ourSide(master, house);
      const rate = (S(l.currency_id) && await rateOf(S(l.currency_id), S(s.company_id))) || 1;
      v.our_amount = r2(o.amount / rate); v.our_weight = o.weight;
      v.status = Math.abs(n(l.amount) - v.our_amount) <= tol + 0.004 ? 'matched' : 'difference';
    }
    if (seen.has(d) || await M(CL).count({ where: { awb_number: l.awb_number, statement_id: { [Op.ne]: String(s.id) }, status: { [Op.in]: ['matched', 'difference'] } } })) v.status = 'duplicate';
    seen.add(d);
    v.difference = r2(n(l.amount) - v.our_amount);
    await M(CL).update(v, { where: { id: l.id } });
  }
  // Flown with this airline in the period, but not on the statement.
  if (S(s.airline_id) && s.date_from && s.date_to) for (const m of masters) {
    const on = day(m.etd_time) || day(m.shipment_date);
    if (S(m.shipping_line_id) !== S(s.airline_id) || !on || on < day(s.date_from) || on > day(s.date_to) || seen.has(digits(m.awb_number))) continue;
    if (S(s.company_id) && S(m.company_id) && S(m.company_id) !== S(s.company_id)) continue;
    const o = await ourSide(m, null);
    await M(CL).create({ statement_id: String(s.id), awb_number: m.awb_number, awb_date: on, amount: 0, our_amount: o.amount, our_weight: o.weight, difference: r2(-o.amount), master_shipment_id: String(m.id), status: 'not_billed' });
  }
  const all = await rows(CL, { statement_id: String(s.id) });
  const sum = (k) => r2(all.reduce((t, l) => t + n(l[k]), 0));
  await M(CS).update({ state: 'matched', total_billed: sum('amount'), total_ours: sum('our_amount'), total_diff: sum('difference'), exceptions: all.filter((l) => l.status !== 'matched').length }, { where: { id: s.id } });
  return true;
});
button(CS, 'cf_done', async (ids) => { const s = await row(CS, ids[0]); if (s.state !== 'matched') throw err(422, 'Match the statement first.'); await M(CS).update({ state: 'done' }, { where: { id: s.id } }); return true; });
const cassExceptions = async ({ range }) => {
  const ss = await M(CS).findAll({ where: range ? { date_to: { [Op.between]: range } } : {}, order: [['date_to', 'DESC']], raw: true });
  const ls = ss.length ? await rows(CL, { statement_id: { [Op.in]: ss.map((s) => String(s.id)) } }) : [];
  const airlines = await namesOf('freight.carrier', ss.map((s) => s.airline_id));
  const label = new Map(F(CL).status.selection);
  const { text, int, money } = col;
  const months = new Map();
  for (const s of ss) { const k = `${(day(s.date_to) || '').slice(0, 7)}|${S(s.airline_id)}`; const e = months.get(k) || [0, 0, 0, 0]; months.set(k, [e[0] + n(s.total_billed), e[1] + n(s.total_ours), e[2] + n(s.total_diff), e[3] + n(s.exceptions)]); }
  const bad = ls.filter((l) => l.status !== 'matched');
  return {
    title: 'CASS Exceptions', dashboard: true, period: true, kpis: [{ label: 'Statements', value: ss.length }, { label: 'Exceptions', value: bad.length }, { label: 'Difference', value: r2(ls.reduce((s, l) => s + n(l.difference), 0)), type: 'money' }],
    tables: [
      { title: 'By month', columns: [text('Month'), text('Airline'), money('Billed'), money('Our cost'), money('Difference'), int('Exceptions')], rows: [...months].map(([k, e]) => ({ cells: [k.split('|')[0] || 'No date', airlines.get(k.split('|')[1]) || '', ...e.slice(0, 3).map(r2), e[3]] })) },
      { title: 'Exceptions', columns: [text('AWB'), text('Statement'), text('Reason'), money('Billed'), money('Our cost'), money('Difference')], rows: bad.map((l) => ({ cells: [l.awb_number, (ss.find((s) => String(s.id) === S(l.statement_id)) || {}).name || '', label.get(l.status) || l.status, n(l.amount), n(l.our_amount), n(l.difference)], open: { model: CS, res_id: Number(l.statement_id) } })) },
    ],
  };
};
fin.KINDS.cass_exceptions = { model: CS, run: cassExceptions };

module.exports = { fill, goodAwb, showAwb, fwb, fhl, problemsOf, takeReply, cassRows };
