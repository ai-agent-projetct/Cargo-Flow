// Values of the cloned layouts that no field holds: totals, amounts in words,
// parties, containers, cost lines, air routing. The layout decides what is
// used: a key it does not have is dropped.
const { words } = require('./compute');

const orm = () => require('./orm');
const ops = () => require('./dpw-ops');
const HM = 'freight.house.shipment';
const MM = 'freight.master.shipment';
const n = (v) => Number(v) || 0;
const r2 = (v) => Math.round((n(v) + Number.EPSILON) * 100) / 100;
const idOf = (v) => (Array.isArray(v) ? v[0] : v);
const label = (v) => (Array.isArray(v) ? v[1] || '' : v || '');
const read1 = async (m, id, f) => (idOf(id) ? (await orm().read(m, [idOf(id)], f))[0] : null) || {};
const sum = (list, f) => r2(list.reduce((s, x) => s + n(f(x)), 0));

const party = async (id) => {
  const p = await read1('res.partner', id, ['name', 'street', 'street2', 'city', 'zip', 'state_id', 'country_id', 'phone', 'mobile', 'email', 'vat']);
  if (!p.name) return {};
  return { name: p.name, street: p.street || '', street2: p.street2 || '', city: p.city || '', zip: p.zip || '', state: label(p.state_id), state_id: label(p.state_id), country: label(p.country_id), phone: p.phone || '', mobile: p.mobile || '', email: p.email || '', vat: p.vat || '', fax: '', contact_person: '' };
};
const ownParty = async (company) => {
  const c = await require('./plus-core').companyCard(idOf(company));
  return c ? { name: c.name, street: c.street || '', street2: c.street2 || '', city: c.city || '', state: '', state_id: '', country: '', phone: c.phone || '', mobile: '', email: c.email || '', vat: c.vat || '', fax: '', contact_person: '' } : {};
};
// A party typed as text: the first line is the name.
const typed = (text) => { const [name, ...rest] = String(text || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean); return name ? { name, street: rest.join(', ') } : {}; };
/** "2 x 40HC, 1 x 20GP" of a house or a master. */
const boxes = async (m, ids) => {
  const by = new Map();
  for (const id of ids) {
    const list = await orm().searchRead(`${m}.package`, [['shipment_id', '=', id], ['package_mode', '=', 'container']], ['container_type_id', 'quantity']);
    for (const b of list) by.set(label(b.container_type_id) || 'Container', (by.get(label(b.container_type_id) || 'Container') || 0) + (n(b.quantity) || 1));
  }
  return { count: [...by.values()].reduce((s, x) => s + x, 0), text: [...by].map(([type, count]) => `${count} x ${type}`).join(', ') };
};

const quote = async (id) => {
  const { rows, rateOf } = ops();
  const q = await read1('shipment.quote', id, ['company_id', 'quote_currency_id', 'carrier_amount_ids', 'multi_carrier_quote', 'incoterm_id', 'transit_time', 'carrier_id', 'mode_type']);
  const ids = (await rows('shipment.quote.line', { quotation_id: String(id) })).map((l) => l.id);
  const lines = ids.length ? await orm().read('shipment.quote.line', ids, ['service_name', 'product_id', 'quantity', 'measurement_basis_id', 'sell_amount_rate', 'sell_currency_id', 'total_sell_amount', 'total_sell_amount_incl', 'carrier_id']) : [];
  const net = sum(lines, (l) => l.total_sell_amount);
  const gross = sum(lines, (l) => l.total_sell_amount_incl) || net;
  const code = label(q.quote_currency_id);
  const rate = code ? await rateOf(String(idOf(q.quote_currency_id)), String(idOf(q.company_id))) : null;
  const inQuote = rate ? r2(net / rate) : 0;
  const total = { total_amount_without_tax: net.toFixed(2), amount_in_word: words(net), total_amount_without_tax_quote_currency: rate ? `${inQuote.toFixed(2)} ${code}` : '', amount_in_word_quote_currency: rate ? words(inQuote) : '' };
  const offers = (q.carrier_amount_ids || []).length ? await orm().read('shipment.quote.carrier.charges', q.carrier_amount_ids, ['carrier_id', 'carrier_service_type_id', 'incoterm_id', 'transit_time', 'estimated_total_revenue', 'total_amount']) : [];
  return {
    quote_currency_flag: !!rate, quote_exchange_rate: rate || '', total_amount_usd: total, total_amount_inr: total,
    total_amount_with_tax: { total_amount_with_tax: gross.toFixed(2), amount_in_word: words(gross) },
    quotation_line_ids_details: lines.map((l) => ({
      service_name: l.service_name || label(l.product_id), quantity: l.quantity, measurement_basis_id: label(l.measurement_basis_id),
      sell_amount_rate: l.sell_amount_rate, sell_currency_name: label(l.sell_currency_id), sell_amount: r2(n(l.quantity) * n(l.sell_amount_rate)),
    })),
    shipping_line_label: q.mode_type === 'air' ? 'Airline' : 'Shipping Line', shipping_line: label(q.carrier_id),
    inco_carrier_charge: (offers.length ? offers : [{ carrier_id: q.carrier_id, incoterm_id: q.incoterm_id, transit_time: q.transit_time, estimated_total_revenue: gross }]).map((o) => {
      const amount = r2(o.estimated_total_revenue || o.total_amount);
      return { carrier_id: label(o.carrier_id), carrier_service_type_id: label(o.carrier_service_type_id), incoterm_id: label(o.incoterm_id), transit_time: o.transit_time || '', amount_total: amount.toFixed(2), amount_in_words: words(amount) };
    }),
  };
};

/** The company's own bank account for a currency, from its bank journals. */
const bankOf = async (company, currency) => {
  const out = { cf_bank_name: '', cf_bank_address: '', cf_bank_holder: '', cf_bank_account: '', cf_bank_iban: '', cf_bank_swift: '' };
  const js = await orm().searchRead('account.journal', [['type', '=', 'bank'], ['company_id', '=', idOf(company)], ['bank_account_id', '!=', false]], ['bank_account_id', 'currency_id']);
  const list = await Promise.all(js.map(async (j) => ({ ...(await read1('res.partner.bank', j.bank_account_id, ['acc_number', 'acc_holder_name', 'bank_id', 'bank_name', 'bank_bic', 'currency_id'])), journal: idOf(j.currency_id) })));
  const cur = idOf(currency);
  const b = list.find((x) => (x.journal || idOf(x.currency_id)) === cur) || list.find((x) => !x.journal && !idOf(x.currency_id));
  if (!b || !b.acc_number) return out;
  const bank = b.bank_id ? await read1('res.bank', b.bank_id, ['name', 'street', 'city', 'bic']) : {};
  const iban = /^[A-Z]{2}\d{2}[A-Z0-9 ]{10,}$/i.test(b.acc_number);
  return { cf_bank_name: b.bank_name || bank.name || label(b.bank_id), cf_bank_address: [bank.street, bank.city].filter(Boolean).join(', '), cf_bank_holder: b.acc_holder_name || label(company), cf_bank_account: iban ? '' : b.acc_number, cf_bank_iban: iban ? b.acc_number : '', cf_bank_swift: b.bank_bic || bank.bic || '' };
};
/** The lines of an invoice by shipment (or service job), in the currency of each charge. */
const moveLines = async (ids, houses, link) => {
  const { fieldsOf } = require('./registry');
  const f = ['name', 'product_id', 'quantity', 'price_unit', 'price_subtotal', 'price_total', 'product_uom_id', 'currency_id', 'tax_ids', 'display_type', 'sequence', 'house_shipment_id', 'service_job_id', 'house_shipment_charge_revenue_id', 'house_shipment_charge_cost_id'].filter((k) => fieldsOf('account.move.line')[k]);
  const lines = (ids || []).length ? await orm().read('account.move.line', ids, f) : [];
  const groups = new Map((houses.length ? houses : ['']).map((h) => [h, []]));
  for (const l of lines) {
    const text = ['line_section', 'line_note'].includes(l.display_type);
    const side = l.house_shipment_charge_revenue_id ? 'revenue' : 'cost';
    const c = await read1(`house.shipment.charge.${side}`, l[`house_shipment_charge_${side}_id`], ['amount_currency_id', 'amount_rate', 'measurement_basis_id']);
    const unit = n(c.amount_rate) || n(l.price_unit);
    const tax = (l.tax_ids || []).length ? (await orm().read('account.tax', l.tax_ids, ['name'])).map((t) => t.name).join(', ') : '';
    const h = groups.has(idOf(l[link])) ? idOf(l[link]) : [...groups.keys()][0];
    groups.get(h).push({
      name: l.name || '', product_id: label(l.product_id).replace(/^\[[^\]]*\]\s*/, '') || l.name || '', display_type: text ? l.display_type : '', sequence: l.sequence || 0, house_shipment_id: h, service_job_id: h,
      unit: label(c.measurement_basis_id) || label(l.product_uom_id), quantity: n(l.quantity), charge_rate_per_unit: unit, rate: unit, shipment_charge_currency_id: label(c.amount_currency_id) || label(l.currency_id),
      ex_change_rate: unit ? Number((n(l.price_unit) / unit).toFixed(6)) : 1, currency_exchange_rate: unit ? Number((n(l.price_unit) / unit).toFixed(6)) : 1, 'FCY Amt': r2(n(l.quantity) * unit), FCY_Amt: r2(n(l.quantity) * unit),
      tax_ids: tax, vat: r2(n(l.price_total) - n(l.price_subtotal)), price_subtotal: r2(l.price_subtotal), Amount: r2(l.price_total), total_amount: r2(l.price_total),
    });
  }
  return [...groups].map(([h, list]) => ({ h, list, subtotal: sum(list, (x) => x.price_subtotal), total_vat: sum(list, (x) => x.vat), total: sum(list, (x) => x.Amount) }));
};

const TITLE = { out_invoice: 'Tax Invoice', out_refund: 'Tax Credit Note', out_debit: 'Debit Note', in_invoice: 'Vendor Bill', in_refund: 'Vendor Credit Note' };
const move = async (id, out) => {
  const m = await read1('account.move', id, ['move_type', 'amount_total', 'amount_residual', 'narration', 'house_shipment_ids', 'invoice_payments_widget', 'invoice_line_ids', 'company_id', 'currency_id', 'service_job_ids']);
  let paid = m.invoice_payments_widget;
  try { if (typeof paid === 'string') paid = JSON.parse(paid); } catch (e) { paid = null; }
  // The layout for service jobs lists the invoice by job, the others by shipment.
  const byJob = 'charge_service_job_ids' in out;
  const houses = [...new Set((byJob ? m.service_job_ids : m.house_shipment_ids) || [])];
  const parts = await moveLines(m.invoice_line_ids, houses, byJob ? 'service_job_id' : 'house_shipment_id');
  const jobs = byJob ? (await Promise.all(houses.map((j) => read1('freight.service.job', j, ['id', 'name', 'display_name'])))).map((j) => ({ service_job_id: j.id, job_no: j.display_name || j.name || '' })) : [];
  const perHouse = parts.map((p) => ({ house_shipment_id: p.h, house_number: '', service_job_id: p.h, service_invoice: '', lines: p.list.length ? p.list : undefined }));
  return {
    ...await bankOf(m.company_id, m.currency_id), charge_service_job_ids: byJob ? (jobs.length ? jobs : [{ service_job_id: '' }]) : undefined, invoice_line_ids: perHouse, invoice_line_ids_1: perHouse,
    Sub_total: { subtotal_for_all_houses: sum(parts, (p) => p.subtotal), final_total_for_all_houses: sum(parts, (p) => p.total), Sub_total: parts.map((p) => ({ Id: p.h, Value: [{ subtotal: p.subtotal, total_vat: p.total_vat, total: p.total }] })) },
    report_header: TITLE[m.move_type] || 'Invoice', invoice_line_flage: true, amount_due: n(m.amount_residual).toFixed(3), remarks: String(m.narration || '').replace(/<[^>]+>/g, ' ').trim(),
    amount_in_words: parts.map((p) => ({ Id: p.h, total_amount_in_words: words(p.total), house_amtwords: { id: p.h } })),
    total_containers: houses.length && !byJob ? await Promise.all(houses.map(async (h) => ({ house_id: h, containers: (await boxes(HM, [h])).text }))) : [{ house_id: '', containers: '' }],
    invoice_payments_widget_data: ((paid && paid.content) || []).map((p) => ({ date: p.date || '', amount: n(p.amount).toFixed(2), currency: p.currency || '' })),
  };
};
const proforma = async (id) => {
  const p = await read1('pro.forma.invoice', id, ['amount_untaxed', 'amount_tax', 'amount_total', 'quotes_name', 'house_shipment_id', 'company_id', 'currency_id'].filter((k) => require('./registry').fieldsOf('pro.forma.invoice')[k]));
  return {
    ...await bankOf(p.company_id, p.currency_id), subtotal: n(p.amount_untaxed).toFixed(2), total_vat: n(p.amount_tax).toFixed(2), final_total: n(p.amount_total).toFixed(2), final_total_in_words: words(n(p.amount_total)), quotation_no: p.quotes_name || '', is_shipment: !!p.house_shipment_id };
};

/** Air waybill values, from the same source as the air waybill itself. */
const air = async (kind, id) => {
  const w = await require('./plus-air').fill(kind, id).catch(() => null);
  if (!w) return {};
  const collect = w.charge_term === 'ccx';
  const line = await read1('freight.carrier', w.airline_id, ['name', 'iata_code']);
  const carrier = line.iata_code || line.name || '';
  const other = n(w.other_agent) + n(w.other_carrier);
  const stops = [w.via, w.destination].filter(Boolean);
  const side = (s) => ({ street: String(w[`${s}_address`] || '').split('\n')[0] || '', street2: String(w[`${s}_address`] || '').split('\n').slice(1).join(' '), city: w[`${s}_city`] || '', state: '', country: w[`${s}_country`] || '', phone: '', mobile: '', email: '' });
  return {
    charge_type: collect ? 'CC' : 'PP', charge_terms: 'X', issuing_carrier_agent: { name: w.agent_name || '', city: w.agent_city || '' },
    route_data: stops.length ? stops.map((To, i) => ({ sequence: i + 1, To, By: carrier })) : undefined,
    total: r2(w.total).toFixed(2), total_other_charges: other.toFixed(2), prepaid_charges_total: collect ? '' : r2(w.total).toFixed(2),
    total_prepaid_other_charges: collect ? '' : r2(n(w.total) + other).toFixed(2), collect_charges_total: collect ? r2(n(w.total) + other).toFixed(2) : '',
    total_agent_carrier: { agent_sum: n(w.other_agent), carrier_sum: n(w.other_carrier) }, total_pieces_and_weight: { pieces: w.pieces, weight: w.gross_weight },
    shipper_id: w.shipper_name || '', consignee_id: w.consignee_name || '', shipper_address_id: side('shipper'), consignee_address_id: side('consignee'),
    hbl_description: w.goods || '', account_no: '', insurance_value_amount: '', insurance_value_currency_id: '',
  };
};
const costLines = async (id) => {
  const f = ['charge_description', 'product_id', 'amount_currency_id', 'amount_rate', 'quantity', 'amount_conversion_rate', 'total_amount'];
  const by = new Map();
  for (const [s, cm] of [['sale', 'house.shipment.charge.revenue'], ['cost', 'house.shipment.charge.cost']]) {
    for (const c of await orm().searchRead(cm, [['house_shipment_id', '=', id]], f)) {
      const key = String(idOf(c.product_id) || c.charge_description);
      const l = by.get(key) || by.set(key, { charge_desc: c.charge_description || label(c.product_id), sale_currency: '', sale_ex_rate: '', sale_fcy_amount: 0, sale_amount: 0, cost_currency: '', cost_ex_rate: '', cost_fcy_amount: 0, cost_amount: 0 }).get(key);
      l[`${s}_currency`] = label(c.amount_currency_id); l[`${s}_ex_rate`] = n(c.amount_conversion_rate) || 1;
      l[`${s}_fcy_amount`] = r2(l[`${s}_fcy_amount`] + n(c.quantity) * n(c.amount_rate)); l[`${s}_amount`] = r2(l[`${s}_amount`] + n(c.total_amount));
    }
  }
  return [...by.values()].map((l, i) => ({ index: i + 1, ...l }));
};
const house = async (id) => {
  const h = await read1(HM, id, ['notify_party_1', 'destination_agent', 'carrier_agent_id', 'consignee_address_id', 'consignee_id', 'payment_terms', 'no_of_origin_docs', 'pack_unit', 'mode_type']);
  const box = await boxes(HM, [id]);
  const lines = await costLines(id);
  const sale = sum(lines, (l) => l.sale_amount); const cost = sum(lines, (l) => l.cost_amount);
  const agent = h.destination_agent ? typed(h.destination_agent) : await party(h.carrier_agent_id);
  return {
    notify_address: h.notify_party_1 ? typed(h.notify_party_1) : {}, agent_at_destination: agent,
    freight_status: h.payment_terms ? (h.payment_terms === 'ccx' ? 'Freight Collect' : 'Freight Prepaid') : '',
    total_cntr_label: box.text, total_container_count: '', no_of_origin_docs_word: n(h.no_of_origin_docs) ? words(n(h.no_of_origin_docs)) : '', wizard_copies: 1,
    charge_lines: lines, total_cost: { tota_sale: sale, total_cost: cost }, p_sale: sale, p_cost: cost, p_gp: r2(sale - cost), no_of_pcs: n(h.pack_unit),
    ...(h.mode_type === 'air' ? await (async () => { const a = await air('hawb', id); delete a.shipper_id; delete a.consignee_id; delete a.shipper_address_id; delete a.consignee_address_id; return a; })() : {}),
  };
};
const master = async (id) => {
  const m = await read1(MM, id, ['company_id', 'is_direct_shipment', 'carrier_agent_id', 'awb_consignee_id', 'house_shipment_ids', 'mode_type']);
  const houses = await orm().searchRead(HM, [['parent_id', '=', Number(id)]], ['shipper_id', 'shipper_address_id', 'consignee_id', 'consignee_address_id', 'notify_party_1', 'hbl_number', 'booking_nomination_no', 'payment_terms', 'destination_agent']);
  const one = m.is_direct_shipment && houses[0];
  const agent = await party(m.awb_consignee_id || m.carrier_agent_id);
  const to = one ? await party(one.consignee_address_id || one.consignee_id) : agent.name ? agent : houses.length === 1 ? await party(houses[0].consignee_address_id || houses[0].consignee_id) : {};
  let box = await boxes(MM, [id]);
  if (!box.count) box = await boxes(HM, houses.map((h) => h.id));
  return {
    shipper: one ? await party(one.shipper_address_id || one.shipper_id) : await ownParty(m.company_id), consignee: to,
    notify_party: one && one.notify_party_1 ? typed(one.notify_party_1) : to, agent_at_destination: agent.name ? agent : typed((houses[0] || {}).destination_agent), delivery_agent: { name: agent.name || '' },
    all_house: houses.map((h) => ({ hbl_no: h.hbl_number || h.booking_nomination_no || '', shipper: label(h.shipper_id), consignee: label(h.consignee_id), payment_terms: h.payment_terms === 'ccx' ? 'Collect' : h.payment_terms ? 'Prepaid' : '' })),
    total_cntr: box.text, ...(m.mode_type === 'air' ? await air('mawb', id) : {}),
  };
};

const BLOCKS = { 'shipment.quote': quote, 'account.move': move, 'pro.forma.invoice': proforma, [HM]: house, [MM]: master };
/** The filled layout data with the computed blocks added; blanks keep their columns. */
const addBlocks = async (model, id, out) => {
  if (!BLOCKS[model]) return out;
  for (const [k, v] of Object.entries(await BLOCKS[model](Number(id), out))) {
    if (!(k in out) || v === undefined) continue;
    const blank = Array.isArray(out[k]) ? out[k][0] : out[k];
    const over = (x) => (x && typeof x === 'object' && blank && typeof blank === 'object' ? { ...blank, ...x } : x);
    if (Array.isArray(v)) out[k] = v.length ? v.map(over) : out[k];
    else out[k] = over(v);
  }
  return out;
};

/** The page of a layout made per way of transport (or per job type): only the record's own. */
const PAGE_OF = { air: 'AIR', sea: 'SEA', land: 'ROAD' };
const ownPages = async (mrtText, model, id) => {
  if (!['account.move', 'pro.forma.invoice'].includes(model)) return mrtText;
  const mrt = JSON.parse(mrtText);
  const names = Object.values(mrt.Pages || {}).map((p) => p.Name);
  let want = null;
  if (names.includes('SEA') && names.includes('AIR')) {
    const m = await read1(model, Number(id), ['house_shipment_ids']);
    want = PAGE_OF[(await read1(HM, (m.house_shipment_ids || [])[0], ['mode_type'])).mode_type] || 'SEA';
  } else if (names.includes('HOUSE_shipment')) want = (await read1(model, Number(id), ['house_shipment_id'])).house_shipment_id ? 'HOUSE_shipment' : 'SERVICE_JOB';
  if (!names.includes(want)) return mrtText;
  mrt.Pages = { 0: { ...Object.values(mrt.Pages).find((p) => p.Name === want), Enabled: true } };
  return JSON.stringify(mrt);
};

module.exports = { addBlocks, ownPages };
