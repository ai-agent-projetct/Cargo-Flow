// CargoFlo behaviour that lives in the instance's Python code, so the extract
// cannot carry it: job numbers, charge / cargo / profit roll-ups, quote
// approval and conversion, consolidation (master) and MAWB stock, milestone
// status, the checks the instance makes on save, and the profit report.
// Formulas follow the instance's own records (read 2026-12-16):
//   charge total = qty x rate, company amount = total x conversion rate;
//   quote line margin % = margin / sell; quote margin % = profit / cost;
//   job margin % = margin / revenue; air chargeable = max(gross, volumetric);
//   sea W/M = max(m3, tonnes); job number SEA-E-FCL-H-N-2026-01866, from a
//   quote ROA-SGP-2026-01041-01864; master SEA-E-FCL-M-2026-00058;
//   counters "$1.9k (1)".
const { Op } = require('sequelize');
const R = require('./registry');
const { button, hook, nextNumber } = require('./methods');
const { registerCompute } = require('./orm');

const M = (m) => R.MODELS[m];
const F = (m) => R.fieldsOf(m) || {};
const own = (m) => R.isOwn(m) && M(m);
const n = (v) => Number(v) || 0;
const r2 = (x) => Math.round(n(x) * 100) / 100;
const r3 = (x) => Math.round(n(x) * 1000) / 1000;
const idOf = (v) => (Array.isArray(v) ? v[0] : v);
const S = (v) => (v === null || v === undefined || v === false || v === '' ? null : String(idOf(v)));
const list = (v) => (Array.isArray(v) ? v : (typeof v === 'string' && v ? JSON.parse(v) : []));
const sum = (a, k) => a.reduce((s, x) => s + n(typeof k === 'function' ? k(x) : x[k]), 0);
const err = (status, message) => Object.assign(new Error(message), { statusCode: status });
const orm = () => require('./orm');
const acc = () => require('./accounting');
const yyyy = () => String(new Date().getFullYear());
const placeholder = (x) => !x || /^(\/|New\b)/i.test(String(x).trim());
const time = (x) => {
  if (!x) return NaN;
  if (x instanceof Date) return x.getTime();
  const s = String(x);
  return new Date(/^\d{4}-\d\d-\d\d \d/.test(s) ? `${s.replace(' ', 'T')}Z` : s).getTime();
};

const HM = 'freight.house.shipment';
const MM = 'freight.master.shipment';
const QM = 'shipment.quote';
const QL = 'shipment.quote.line';
const OPP = 'crm.prospect.opportunity';
const PKG = { 'freight.house.shipment.package': HM, 'freight.master.shipment.package': MM };
const ROUTES = { 'freight.house.shipment.route': 'shipment_id', 'freight.master.shipment.route': 'shipment_id', 'freight.quote.route': 'quote_id' };
const CHARGES = {
  'house.shipment.charge.revenue': ['house_shipment_id', HM],
  'house.shipment.charge.cost': ['house_shipment_id', HM],
  'master.shipment.charge.revenue': ['master_shipment_id', MM],
  'master.shipment.charge.cost': ['master_shipment_id', MM],
  'service.job.charge.revenue': ['service_job_id', 'freight.service.job'],
  'service.job.charge.cost': ['service_job_id', 'freight.service.job'],
};
// The instance prefixes quote numbers with its mail domain (sgp.cargoflo.com).
const QUOTE_PREFIX = 'SGP';
// shipment.type code -> the key the views test (shipment_type_key).
const TYPE_KEY = { EXP: 'export', IMP: 'import', REXP: 're_export', CTD: 'cross', DOM: 'domestic_export', DMS: 'domestic_export' };

// Records being deleted: roll-ups computed in beforeUnlink leave them out.
let GONE = { m: null, ids: [] };
const row = async (m, id) => (S(id) && own(m) ? M(m).findByPk(S(id), { raw: true }) : null);
const rows = async (m, where) => {
  if (!own(m)) return [];
  const all = await M(m).findAll({ where, order: [['id', 'ASC']], raw: true });
  return GONE.m === m ? all.filter((r) => !GONE.ids.includes(Number(r.id))) : all;
};
// Computed values go straight to the table (stored columns only).
const save = async (m, id, vals) => {
  const cols = M(m).rawAttributes;
  const v = Object.fromEntries(Object.entries(vals).filter(([k, x]) => F(m)[k] && cols[k] && x !== undefined));
  if (Object.keys(v).length) await M(m).update(v, { where: { id } });
};
const code = async (m, id) => { const r = await row(m, id); return r ? String(r.code || '').toUpperCase() : ''; };
const typeKey = async (id) => {
  const r = await row('shipment.type', id);
  return r ? (TYPE_KEY[String(r.code || '').toUpperCase()] || String(r.name || '').toLowerCase().replace(/\W+/g, '_')) : null;
};

// ── Currency ─────────────────────────────────────────────────────────────────
const companyOf = async (m, vals) => {
  if (S(vals.company_id)) return S(vals.company_id);
  const link = CHARGES[m];
  const parent = link ? await row(link[1], vals[link[0]]) : null;
  return parent ? S(parent.company_id) : null;
};
/** Company-currency units per unit of `cur` (the company's own rate); null when none is set. */
const rateOf = async (cur, companyId) => {
  const compCur = await acc().companyCurrency(companyId);
  if (!S(cur) || !compCur || S(cur) === compCur) return 1;
  const c = await acc().company(companyId);
  const rate = await M('res.currency.rate').findOne({ where: { currency_id: S(cur), name: { [Op.lte]: orm().today() }, ...(c ? { [Op.or]: [{ company_id: String(c.id) }, { company_id: null }] } : {}) }, order: [['name', 'DESC']], raw: true });
  // The conversion-rate fields keep 3 decimals (digits 16,3).
  return rate && n(rate.rate) > 0 ? r3(1 / n(rate.rate)) : null;
};
const symbolOf = async (companyId) => {
  const cur = await row('res.currency', await acc().companyCurrency(companyId));
  return cur ? (cur.symbol || cur.name || '') : '';
};
const human = (a) => {
  const x = Math.abs(a);
  const s = x >= 1e6 ? `${(x / 1e6).toFixed(1).replace(/\.0$/, '')}M` : x >= 1e3 ? `${(x / 1e3).toFixed(1).replace(/\.0$/, '')}k` : String(r2(x));
  return a < 0 ? `-${s}` : s;
};

// ── Numbering ────────────────────────────────────────────────────────────────
const serial = async (m, field) => {
  const vals = await M(m).findAll({ attributes: [field], where: { [field]: { [Op.regexp]: '-[0-9]{5}$' } }, raw: true });
  return String(vals.reduce((mx, r) => Math.max(mx, Number(String(r[field]).slice(-5)) || 0), 0) + 1).padStart(5, '0');
};
const jobParts = async (v) => [
  (await code('transport.mode', v.transport_mode_id)) || 'SEA',
  ((await code('shipment.type', v.shipment_type_id)) || 'E')[0],
  await code('cargo.type', v.cargo_type_id),
];

// ── Checks the instance makes on save ────────────────────────────────────────
const isReefer = async (typeId) => {
  const t = await row('freight.container.type', typeId);
  if (!t) return false;
  const cat = await row('freight.container.category', t.category_id);
  // ponytail: the instance's container categories carry no reefer flag
  // (40RE has no category), so the ISO type code decides as well.
  return !!(cat && cat.is_refrigerated) || /(RE|RF|RH|R\d)$/i.test(String(t.code || ''));
};
const checkHouse = (v) => {
  if (v.is_hazardous && (!String(v.haz_un_number || '').trim() || !S(v.haz_class_id))) throw err(422, 'Dangerous goods: enter the UN number and the hazard class before saving.');
  if (v.etd_time && v.eta_time && time(v.eta_time) < time(v.etd_time)) throw err(422, 'ETA cannot be earlier than ETD.');
};
const checkLeg = (v) => {
  if (v.etd_time && v.eta_time && time(v.eta_time) < time(v.etd_time)) throw err(422, 'Route leg: ETA cannot be earlier than ETD.');
};
const checkPackage = async (m, v) => {
  for (const k of ['quantity', 'weight_unit', 'volume_unit', 'length', 'width', 'height', 'net_weight_unit']) {
    if (n(v[k]) < 0) throw err(422, `${(F(m)[k] || {}).string || k} cannot be negative.`);
  }
  if (v.package_mode === 'container' && S(v.container_type_id) && await isReefer(v.container_type_id)
    && (v.container_temperature === undefined || v.container_temperature === null || v.container_temperature === false || v.container_temperature === '')) {
    throw err(422, 'Reefer container: enter the set temperature.');
  }
};
const checkQuoteLine = (v) => { if (n(v.quantity) < 0) throw err(422, 'Charge quantity cannot be negative.'); };
const merged = async (m, id, vals) => ({ ...(await row(m, id)), ...vals });

hook('beforeCreate', async (m, v) => {
  if (m === QM && placeholder(v.name)) v.name = await nextNumber(QM, 'name', `${QUOTE_PREFIX}-${yyyy()}-`, 5);
  if (m === OPP && placeholder(v.name)) v.name = await nextNumber(OPP, 'name', `OPOP/${yyyy()}/`, 5);
  if (m === HM) {
    checkHouse(v);
    if (placeholder(v.booking_nomination_no)) {
      const q = await row(QM, v.shipment_quote_id);
      const [mode, dir, cargo] = await jobParts(v);
      v.booking_nomination_no = q && !placeholder(q.name)
        ? `${mode}-${q.name}-${await serial(HM, 'booking_nomination_no')}`
        : [mode, dir, cargo, 'H', v.hbl_number_type === 'free_hand' ? 'F' : 'N', yyyy(), await serial(HM, 'booking_nomination_no')].filter(Boolean).join('-');
      v.name = v.booking_nomination_no;
    }
  }
  if (m === MM && placeholder(v.name)) {
    const [mode, dir, cargo] = await jobParts(v);
    v.name = [mode, dir, cargo, 'M', yyyy(), await serial(MM, 'name')].filter(Boolean).join('-');
  }
  if (PKG[m]) await checkPackage(m, v);
  if (ROUTES[m]) checkLeg(v);
  if (m === QL) checkQuoteLine(v);
  // The list's "Status" column (quote_rate_request_state) follows the quote's state.
  if (m === QM && !v.quote_rate_request_state) v.quote_rate_request_state = v.state || 'draft';
  return v;
});

hook('beforeWrite', async (m, ids, v) => {
  const touches = (keys) => keys.some((k) => k in v);
  for (const id of ids) {
    if (m === HM && touches(['is_hazardous', 'haz_un_number', 'haz_class_id', 'etd_time', 'eta_time'])) checkHouse(await merged(m, id, v));
    if (PKG[m] && touches(['quantity', 'weight_unit', 'volume_unit', 'length', 'width', 'height', 'net_weight_unit', 'container_type_id', 'container_temperature'])) await checkPackage(m, await merged(m, id, v));
    if (ROUTES[m] && touches(['etd_time', 'eta_time'])) checkLeg(await merged(m, id, v));
    if (m === QL && 'quantity' in v) checkQuoteLine(v);
    if (m === HM && v.state === 'cancelled') await checkCancel(id);
    if (m === MM && 'mawb_stock_line_id' in v) await linkMawb(id, v.mawb_stock_line_id);
  }
  if (m === QM && v.state && !('quote_rate_request_state' in v)) v.quote_rate_request_state = v.state;
  return v;
});

// A job with posted customer invoices is cancelled only after they are credited.
const movesOf = async (h) => {
  const ids = [];
  for (const [cm, lf] of [['house.shipment.charge.revenue', 'house_shipment_charge_revenue_id'], ['house.shipment.charge.cost', 'house_shipment_charge_cost_id']]) {
    const ch = await rows(cm, { house_shipment_id: String(h.id) });
    if (!ch.length || !own('account.move.line')) continue;
    const lines = await M('account.move.line').findAll({ where: { [lf]: { [Op.in]: ch.map((c) => String(c.id)) } }, attributes: ['move_id'], raw: true });
    ids.push(...lines.map((l) => l.move_id));
  }
  const uniq = [...new Set(ids.map(String))];
  return uniq.length ? M('account.move').findAll({ where: { id: { [Op.in]: uniq }, state: { [Op.ne]: 'cancel' } }, raw: true }) : [];
};
const checkCancel = async (id) => {
  const moves = (await movesOf({ id })).filter((mv) => mv.state === 'posted');
  const inv = moves.filter((mv) => mv.move_type === 'out_invoice');
  const credited = sum(moves.filter((mv) => mv.move_type === 'out_refund'), 'amount_total_signed');
  if (inv.length && r2(sum(inv, 'amount_total_signed') + credited) > 0) {
    throw err(422, `This job has posted customer invoices (${inv.map((x) => x.name).join(', ')}). Issue a credit note before cancelling it.`);
  }
};

// ── Roll-ups ─────────────────────────────────────────────────────────────────
const toCm = async (uomId) => {
  const u = await row('uom.uom', uomId);
  const nm = String(u ? u.name : 'cm').toLowerCase();
  return /^mm|millimet/.test(nm) ? 0.1 : /^m$|^meter|^metre/.test(nm) ? 100 : /inch|^in$/.test(nm) ? 2.54 : /^ft|feet|foot/.test(nm) ? 30.48 : 1;
};
const teuOf = async (typeId) => {
  const t = await row('freight.container.type', typeId);
  if (!t) return 0;
  return n(t.total_teu) || (/^4/.test(String(t.code || '')) ? 2 : 1);
};

const cargoTotals = async (pm, id, rec, air) => {
  const lines = await rows(pm, { shipment_id: String(id) });
  const pk = lines.filter((l) => l.package_mode === 'package');
  const ct = lines.filter((l) => l.package_mode === 'container');
  const out = { packages_count: sum(pk, 'quantity'), containers_count: sum(ct, 'quantity'), teu_total: sum(ct, 'no_of_teu') };
  // Also once the last package is removed: the totals go back to nothing.
  if (rec.auto_update_weight_volume && (lines.length || n(rec.packages_count) + n(rec.containers_count) > 0)) {
    // ponytail: weights in kg and volumes in m3 (the instance's default units).
    Object.assign(out, {
      gross_weight_unit: r2(sum(lines, 'weight_unit')),
      volume_unit: r3(sum(lines, 'volume_unit')),
      weight_volume_unit: r2(sum(lines, 'volumetric_weight') || (air ? sum(lines, 'volume_unit') * 1e6 / 6000 : 0)),
      pack_unit: out.packages_count + out.containers_count,
    });
  }
  const gross = n(out.gross_weight_unit ?? rec.gross_weight_unit);
  out.chargeable_kg = r2(Math.max(gross, n(out.weight_volume_unit ?? rec.weight_volume_unit)));
  out.chargeable_volume = r3(Math.max(n(out.volume_unit ?? rec.volume_unit), gross / 1000));
  return { out, lines };
};

const chargeTotals = async (pm, id, companyId) => {
  const [revM, costM, fld] = pm === HM ? ['house.shipment.charge.revenue', 'house.shipment.charge.cost', 'house_shipment_id'] : ['master.shipment.charge.revenue', 'master.shipment.charge.cost', 'master_shipment_id'];
  const rev = await rows(revM, { [fld]: String(id) });
  const cost = await rows(costM, { [fld]: String(id) });
  const er = r2(sum(rev, 'total_amount'));
  const ec = r2(sum(cost, 'total_amount'));
  const sym = await symbolOf(companyId);
  return {
    estimated_revenue: er, estimated_cost: ec, estimated_margin: r2(er - ec), estimated_margin_percentage: er ? ((er - ec) / er) * 100 : 0,
    revenue_charge_count: rev.length, revenue_charge_amount: er, revenue_charge_state_info: `${sym}${human(er)} (${rev.length})`,
    cost_charge_count: cost.length, cost_charge_amount: ec, cost_charge_state_info: `${sym}${human(ec)} (${cost.length})`,
  };
};

// Paid share of each invoice / bill line, in company currency, ex VAT.
const settled = async (lineField, chargeIds, sign) => {
  if (!chargeIds.length || !own('account.move.line')) return 0;
  const lines = await M('account.move.line').findAll({ where: { [lineField]: { [Op.in]: chargeIds.map(String) }, parent_state: 'posted' }, raw: true });
  const moves = new Map();
  let s = 0;
  for (const l of lines) {
    if (!moves.has(l.move_id)) moves.set(l.move_id, await M('account.move').findByPk(l.move_id, { raw: true }));
    const mv = moves.get(l.move_id);
    if (!mv || !n(mv.amount_total)) continue;
    s += sign * n(l.balance) * (1 - n(mv.amount_residual) / n(mv.amount_total));
  }
  return r2(s);
};
const settledOf = async (pm, id) => {
  const house = pm === HM;
  const rev = house ? await rows('house.shipment.charge.revenue', { house_shipment_id: String(id) }) : [];
  const cost = await rows(house ? 'house.shipment.charge.cost' : 'master.shipment.charge.cost', { [house ? 'house_shipment_id' : 'master_shipment_id']: String(id) });
  const received = await settled('house_shipment_charge_revenue_id', rev.map((c) => c.id), -1);
  const paid = await settled(house ? 'house_shipment_charge_cost_id' : 'master_shipment_charge_cost_id', cost.map((c) => c.id), 1);
  const er = r2(sum(rev, 'total_amount'));
  const ec = r2(sum(cost, 'total_amount'));
  return {
    received_revenue: received, paid_cost: paid, received_margin: r2(received - paid), received_margin_percentage: received ? ((received - paid) / received) * 100 : 0,
    due_revenue: r2(er - received), due_cost: r2(ec - paid),
  };
};

const shapeOf = async (rec) => {
  const out = {};
  const ct = await row('cargo.type', rec.cargo_type_id);
  if (ct) { out.cargo_is_package_group = !!ct.is_package_group; out.packaging_mode = ct.is_package_group ? 'package' : 'container'; }
  const tm = await row('transport.mode', rec.transport_mode_id);
  if (tm) out.mode_type = tm.mode_type;
  const key = await typeKey(rec.shipment_type_id);
  if (key) out.shipment_type_key = key;
  return out;
};

const houseRoll = async (id) => {
  const h = await row(HM, id);
  if (!h) return;
  const shape = await shapeOf(h);
  const { out } = await cargoTotals('freight.house.shipment.package', id, h, (shape.mode_type || h.mode_type) === 'air');
  await save(HM, h.id, { ...shape, ...out, ...await chargeTotals(HM, id, h.company_id), ...await settledOf(HM, id) });
  if (S(h.parent_id)) await masterRoll(h.parent_id);
  if (S(h.shipment_quote_id)) await quoteRoll(h.shipment_quote_id);
};

const masterRoll = async (id) => {
  const mr = await row(MM, id);
  if (!mr) return;
  const shape = await shapeOf(mr);
  const houses = await rows(HM, { parent_id: String(mr.id) });
  const { out, lines } = await cargoTotals('freight.master.shipment.package', id, mr, (shape.mode_type || mr.mode_type) === 'air');
  if (!lines.length) {
    // No cargo keyed on the master: it carries its houses' cargo.
    const gross = r2(sum(houses, 'gross_weight_unit'));
    const vw = r2(sum(houses, 'weight_volume_unit'));
    Object.assign(out, {
      gross_weight_unit: gross, volume_unit: r3(sum(houses, 'volume_unit')), weight_volume_unit: vw, chargeable_kg: r2(Math.max(gross, vw)),
      teu_total: sum(houses, 'teu_total'), packages_count: sum(houses, 'packages_count'), containers_count: sum(houses, 'containers_count'), pack_unit: sum(houses, 'pack_unit'),
    });
  }
  await save(MM, mr.id, { ...shape, ...out, house_shipment_count: houses.length, ...await chargeTotals(MM, id, mr.company_id) });
};

const quoteRoll = async (id) => {
  const q = await row(QM, id);
  if (!q) return;
  const shape = await shapeOf(q);
  const air = (shape.mode_type || q.mode_type) === 'air';
  const cargo = await rows('shipment.quote.cargo.lines', { quotation_id: String(q.id) });
  const boxes = await rows('shipment.quote.container.lines', { quotation_id: String(q.id) });
  const v = { ...shape, total_teu: sum(boxes, (b) => n(b.teu) || n(b.count)) };
  if (q.auto_update_weight_volume && cargo.length) {
    Object.assign(v, { gross_weight_unit: r2(sum(cargo, 'weight')), volume_unit: r3(sum(cargo, 'volume')), weight_volume_unit: r2(sum(cargo, 'volumetric_weight')), pack_unit: sum(cargo, 'count') });
  }
  const gross = n(v.gross_weight_unit ?? q.gross_weight_unit);
  const cbm = n(v.volume_unit ?? q.volume_unit);
  const vw = n(v.weight_volume_unit ?? q.weight_volume_unit) || (air ? cbm * 1e6 / 6000 : 0);
  Object.assign(v, { chargeable_kg: r2(Math.max(gross, vw)), chargeable_volume: r3(Math.max(cbm, gross / 1000)) });
  v.freight_shipment_count = (await rows(HM, { shipment_quote_id: String(q.id) })).filter((h) => h.state !== 'cancelled').length;
  await save(QM, q.id, v);
};

const taxPct = async (ids) => {
  const t = list(ids).map(String);
  if (!t.length || !own('account.tax')) return 0;
  return sum(await M('account.tax').findAll({ where: { id: { [Op.in]: t }, amount_type: 'percent' }, raw: true }), 'amount');
};
const quoteLineRoll = async (id) => {
  const l = await row(QL, id);
  if (!l) return;
  const q = n(l.quantity);
  const sell = r2(q * n(l.sell_amount_rate) * (n(l.sell_conversion_rate) || 1));
  const cost = r2(q * n(l.cost_amount_rate) * (n(l.cost_conversion_rate) || 1));
  await save(QL, l.id, {
    total_sell_amount: sell, total_cost_amount: cost, total_sell_amount_chargeable: sell, total_cost_amount_chargeable: cost,
    total_sell_amount_incl: r2(sell * (1 + (await taxPct(l.tax_ids)) / 100)), total_cost_amount_incl: r2(cost * (1 + (await taxPct(l.supplier_tax_ids)) / 100)),
    estimated_margin: r2(sell - cost), estimated_margin_percentage: sell ? ((sell - cost) / sell) * 100 : 0,
  });
};
const quoteTotals = async (r) => {
  const lines = await rows(QL, { quotation_id: String(r.id) });
  const rev = r2(sum(lines, 'total_sell_amount'));
  const cost = r2(sum(lines, 'total_cost_amount'));
  // Margin on sales, as on the quote lines, jobs and reports.
  return { rev, cost, profit: r2(rev - cost), pct: rev ? ((rev - cost) / rev) * 100 : 0 };
};
registerCompute(QM, 'quote_rate_request_state', (r) => r.quote_rate_request_state || r.state || false);
registerCompute(QM, 'estimated_total_revenue', async (r) => (await quoteTotals(r)).rev);
registerCompute(QM, 'estimated_total_cost', async (r) => (await quoteTotals(r)).cost);
registerCompute(QM, 'estimated_profit', async (r) => (await quoteTotals(r)).profit);
registerCompute(QM, 'estimated_margin_percent', async (r) => (await quoteTotals(r)).pct);

// A job without charges reads "$0 (0)" on the instance, not blank.
for (const jm of [HM, MM]) {
  for (const k of ['revenue_charge_state_info', 'cost_charge_state_info']) registerCompute(jm, k, async (r) => r[k] || `${await symbolOf(r.company_id)}0 (0)`);
}

// House list "Containers" / "Trucks": what their do_action links open.
registerCompute(HM, 'list_containers_count', (r) => R.MODELS['freight.house.shipment.package'].count({ where: { shipment_id: String(r.id), container_number: { [Op.and]: [{ [Op.ne]: null }, { [Op.ne]: '' }] } } }));
if (R.MODELS['freight.shipment.transportation.details']) registerCompute(HM, 'truck_count', (r) => R.MODELS['freight.shipment.transportation.details'].count({ where: { house_shipment_id: String(r.id) } }));
// Master smart buttons: the charges of its houses (not stored on the instance).
const houseCharges = async (r, side) => {
  const hs = await rows(HM, { parent_id: String(r.id) });
  let cnt = 0;
  let amt = 0;
  for (const h of hs) {
    const ch = await rows(`house.shipment.charge.${side}`, { house_shipment_id: String(h.id) });
    cnt += ch.length;
    amt += sum(ch, 'total_amount');
  }
  return { cnt, info: `${await symbolOf(r.company_id)}${human(r2(amt))} (${cnt})` };
};
registerCompute(MM, 'house_shipment_revenue_charges_count', async (r) => (await houseCharges(r, 'revenue')).cnt);
registerCompute(MM, 'house_shipment_cost_charges_count', async (r) => (await houseCharges(r, 'cost')).cnt);
registerCompute(MM, 'house_shipment_revenue_charge_state_info', async (r) => (await houseCharges(r, 'revenue')).info);
registerCompute(MM, 'house_shipment_cost_charge_state_info', async (r) => (await houseCharges(r, 'cost')).info);

// Each new quote / house / master / service job gets one document line per
// active document type of its model, as on the instance.
const DOC_LINES = {
  [HM]: ['833', 'freight.house.shipment.document'], [MM]: ['851', 'freight.master.shipment.document'],
  [QM]: ['920', 'freight.quote.document'], 'freight.service.job': ['1917', 'freight.service.job.document'],
};
const addDocLines = async (m, id) => {
  const [modelId, dm] = DOC_LINES[m];
  const parent = (R.fieldsOf(m).document_ids || {}).relation_field;
  if (!own(dm) || !own('freight.document.type') || !parent) return;
  if ((await rows(dm, { [parent]: String(id) })).length) return;
  const types = await M('freight.document.type').findAll({ where: { model_id: modelId, active: true }, order: [['sequence', 'ASC'], ['id', 'ASC']], raw: true });
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  for (const t of types) await orm().create(dm, { name: t.name, document_type_id: t.id, document_mode: t.document_mode, datetime: now, [parent]: id });
};
hook('afterWrite', async (m, ids, vals, ctx, created) => {
  if (created && DOC_LINES[m]) for (const id of ids) await addDocLines(m, id);
});

// Received / paid follow payments, so they are read live.
for (const k of ['received_revenue', 'paid_cost', 'received_margin', 'received_margin_percentage', 'due_revenue', 'due_cost']) {
  registerCompute(HM, k, async (r) => (await settledOf(HM, r.id))[k]);
}
const countMoves = (types) => async (r) => (await movesOf(r)).filter((mv) => types.includes(mv.move_type)).length;
registerCompute(HM, 'invoice_count', countMoves(['out_invoice']));
registerCompute(HM, 'vendor_bill_count', countMoves(['in_invoice']));
registerCompute(HM, 'credit_note_count', countMoves(['out_refund', 'in_refund']));

const chargeRoll = async (m, id) => {
  const c = await row(m, id);
  if (!c) return;
  const [fld, pm] = CHARGES[m];
  // The instance defaults the rate to 1: a foreign-currency charge saved
  // without touching it takes the company's rate.
  let conv = n(c.amount_conversion_rate);
  if (conv === 0 || conv === 1) conv = (await rateOf(c.amount_currency_id || c.currency_id, await companyOf(m, c))) || conv || 1;
  const tc = r2(n(c.quantity) * n(c.amount_rate));
  await save(m, c.id, { amount_conversion_rate: conv, total_currency_amount: tc, total_amount: r2(tc * conv) });
  if (pm === HM) await houseRoll(c[fld]);
  else if (pm === MM) await masterRoll(c[fld]);
};

const packageRoll = async (m, id) => {
  const p = await row(m, id);
  if (!p) return;
  const v = {};
  if (n(p.length) && n(p.width) && n(p.height)) {
    const k = await toCm(p.dimension_uom_id);
    const cm3 = n(p.length) * k * n(p.width) * k * n(p.height) * k * (n(p.quantity) || 1);
    Object.assign(v, { volume_unit: r3(cm3 / 1e6), volumetric_weight: r2(cm3 / 6000) });
  }
  if (p.package_mode === 'container' && S(p.container_type_id)) {
    v.no_of_teu = (n(p.quantity) || 1) * await teuOf(p.container_type_id);
    // Related flags (container_type_id.category_id.*), stored on the line.
    const cat = await row('freight.container.category', (await row('freight.container.type', p.container_type_id) || {}).category_id);
    Object.assign(v, { is_refrigerated: !!(cat && cat.is_refrigerated), is_oog_container: !!(cat && cat.is_oog_container) });
  }
  await save(m, p.id, v);
};

const legRoll = async (m, id) => {
  const r = await row(m, id);
  const pf = ROUTES[m];
  if (!r || !S(r[pf])) return;
  for (const [i, s] of (await rows(m, { [pf]: r[pf] })).entries()) if (!n(s.leg_number)) await save(m, s.id, { leg_number: i + 1 });
};

// Milestones move the job forward: departure -> In Transit, arrival -> Arrived, delivery -> Completed.
const FLOW = ['created', 'booked', 'confirmed', 'hlr_generated', 'hawb_generated', 'hbl_generated', 'nomination_generated', 'in_transit', 'arrived', 'completed'];
const EVENT_STATE = [[/^DPR|^DEP/, 'in_transit'], [/^ARVDEST|^ARR/, 'arrived'], [/^CRGDLV|^DLV|^POD/, 'completed']];
const eventRoll = async (id) => {
  const e = await row('freight.house.shipment.event', id);
  if (!e || !e.actual_datetime) return;
  const h = await row(HM, e.shipment_id);
  const c = await code('freight.event.type', e.event_type_id);
  const to = (EVENT_STATE.find(([re]) => re.test(c)) || [])[1];
  if (h && to && FLOW.includes(h.state) && FLOW.indexOf(to) > FLOW.indexOf(h.state)) await M(HM).update({ state: to }, { where: { id: h.id } });
};

hook('afterWrite', async (m, ids) => {
  for (const id of ids) {
    if (CHARGES[m]) await chargeRoll(m, id);
    else if (PKG[m]) { await packageRoll(m, id); const p = await row(m, id); if (p) await (PKG[m] === HM ? houseRoll : masterRoll)(p.shipment_id); }
    else if (ROUTES[m]) await legRoll(m, id);
    else if (m === HM) await houseRoll(id);
    else if (m === MM) await masterRoll(id);
    else if (m === QL) { await quoteLineRoll(id); const l = await row(QL, id); if (l) await quoteRoll(l.quotation_id); }
    else if (m === QM) await quoteRoll(id);
    else if (m === 'freight.house.shipment.event') await eventRoll(id);
    else if (m === 'mawb.stock') await mawbLines(id);
  }
});
// Moving a house to another master updates the one it left.
const LEFT = new Map();
hook('beforeWrite', async (m, ids, v) => {
  if (m === HM && 'parent_id' in v) for (const id of ids) { const h = await row(HM, id); if (h && S(h.parent_id)) LEFT.set(Number(id), h.parent_id); }
  return v;
});
hook('afterWrite', async (m, ids) => {
  if (m !== HM) return;
  for (const id of ids) { if (LEFT.has(Number(id))) { await masterRoll(LEFT.get(Number(id))); LEFT.delete(Number(id)); } }
});
hook('beforeUnlink', async (m, ids) => {
  const parents = [];
  for (const id of ids) {
    const r = await row(m, id);
    if (!r) continue;
    if (CHARGES[m]) parents.push([CHARGES[m][1], r[CHARGES[m][0]]]);
    if (PKG[m]) parents.push([PKG[m], r.shipment_id]);
    if (m === QL) parents.push([QM, r.quotation_id]);
    if (m === HM) parents.push([MM, r.parent_id], [QM, r.shipment_quote_id]);
  }
  GONE = { m, ids: ids.map(Number) };
  try {
    for (const [pm, pid] of parents) {
      if (!S(pid)) continue;
      if (pm === HM) await houseRoll(pid); else if (pm === MM) await masterRoll(pid); else if (pm === QM) await quoteRoll(pid);
    }
  } finally { GONE = { m: null, ids: [] }; }
});

// ── Onchange ─────────────────────────────────────────────────────────────────
hook('onchange', async (m, values, field) => {
  const out = {};
  if (CHARGES[m]) {
    let conv = n(values.amount_conversion_rate);
    // Without the job's company the rate is unknown: leave it to the save.
    const co = await companyOf(m, values);
    if (co && (field === 'amount_currency_id' || !conv)) conv = (await rateOf(values.amount_currency_id, co)) || 1;
    if (co && (field === 'amount_currency_id' || !n(values.amount_conversion_rate))) out.amount_conversion_rate = conv;
    conv = conv || 1;
    const tc = r2(n(values.quantity) * n(values.amount_rate));
    Object.assign(out, { total_currency_amount: tc, total_amount: r2(tc * conv) });
  }
  if (m === QL) {
    const co = S((await row(QM, values.quotation_id) || {}).company_id) || S(values.company_id);
    if (co && field === 'sell_currency_id' && S(values.sell_currency_id)) out.sell_conversion_rate = (await rateOf(values.sell_currency_id, co)) || 1;
    if (co && field === 'cost_currency_id' && S(values.cost_currency_id)) out.cost_conversion_rate = (await rateOf(values.cost_currency_id, co)) || 1;
    const q = n(values.quantity);
    const sell = r2(q * n(values.sell_amount_rate) * (n(out.sell_conversion_rate ?? values.sell_conversion_rate) || 1));
    const cost = r2(q * n(values.cost_amount_rate) * (n(out.cost_conversion_rate ?? values.cost_conversion_rate) || 1));
    Object.assign(out, { total_sell_amount: sell, total_cost_amount: cost, estimated_margin: r2(sell - cost), estimated_margin_percentage: sell ? ((sell - cost) / sell) * 100 : 0 });
  }
  if (PKG[m] && n(values.length) && n(values.width) && n(values.height)) {
    const k = await toCm(values.dimension_uom_id);
    const cm3 = n(values.length) * k * n(values.width) * k * n(values.height) * k * (n(values.quantity) || 1);
    Object.assign(out, { volume_unit: r3(cm3 / 1e6), volumetric_weight: r2(cm3 / 6000) });
  }
  if ([HM, MM, QM].includes(m) && ['cargo_type_id', 'transport_mode_id', 'shipment_type_id'].includes(field)) {
    for (const [k, x] of Object.entries(await shapeOf({ cargo_type_id: S(values.cargo_type_id), transport_mode_id: S(values.transport_mode_id), shipment_type_id: S(values.shipment_type_id) }))) if (F(m)[k]) out[k] = x;
  }
  // Invoice currency on a revenue charge: the charge converted into it
  // through the company rates (charge -> company -> invoice currency).
  if (CHARGES[m] && F(m).invoice_currency_id && S(values.invoice_currency_id) && ['invoice_currency_id', 'amount_currency_id', 'quantity', 'amount_rate'].includes(field)) {
    const co = await companyOf(m, values);
    const from = (await rateOf(values.amount_currency_id, co)) || 1;
    const to = (await rateOf(values.invoice_currency_id, co)) || 1;
    out.invoice_conversion_rate = Math.round((from / to) * 1e6) / 1e6;
    out.invoice_currency_amount = r2(n(values.quantity) * n(values.amount_rate) * out.invoice_conversion_rate);
  }
  // Out-of-gauge container without over-dimensions: warn, saving stays
  // allowed as on the instance.
  if (PKG[m] && values.package_mode === 'container' && S(values.container_type_id) && ['container_type_id', 'over_lenght', 'over_width', 'over_height'].includes(field)
    && !n(values.over_lenght) && !n(values.over_width) && !n(values.over_height)) {
    const t = await row('freight.container.type', values.container_type_id);
    const cat = t && await row('freight.container.category', t.category_id);
    if (cat && cat.is_oog_container) out.__warning = { title: 'Out-of-gauge container', message: `${t.code || t.name} is an out-of-gauge container: enter the over length, width or height of the cargo.` };
  }
  // Dangerous goods line: UN number (4 digits) and the packing group for the
  // classes that have one (not explosives, gases or radioactive, 1 / 2 / 7).
  if (PKG[m] && values.is_hazardous && ['is_hazardous', 'un_code', 'haz_class_id', 'package_group'].includes(field)) {
    const un = String(values.un_code || '').replace(/^UN\s*/i, '').trim();
    const cls = S(values.haz_class_id) ? await row('haz.sub.class.code', values.haz_class_id) : null;
    const clsNo = cls ? String(cls.code || cls.name || '').match(/\d/) : null;
    if (un && !/^\d{4}$/.test(un)) out.__warning = { title: 'Dangerous goods', message: `UN number "${values.un_code}" should be 4 digits (e.g. UN1203).` };
    else if (clsNo && !['1', '2', '7'].includes(clsNo[0]) && !values.package_group) out.__warning = { title: 'Dangerous goods', message: `Class ${cls.code || cls.name}: choose the packing group (I, II or III).` };
  }
  return out;
});

// ── Buttons ──────────────────────────────────────────────────────────────────
let quoteHouseVals = null;
const act = (model, resId, extra = {}) => ({ type: 'ir.actions.act_window', res_model: model, view_mode: 'form', views: [[false, 'form']], target: 'current', ...(resId ? { res_id: resId } : {}), ...extra });
const SKIP = new Set(['id', 'name', 'state', 'display_name', 'create_uid', 'create_date', 'write_uid', 'write_date', '__last_update', 'access_token', 'booking_nomination_no', 'parent_id']);
// Values of `from` for the fields `to` has with the same name and type.
const sameFields = (fromM, toM, rec) => {
  const out = {};
  const ff = F(fromM);
  for (const [k, f] of Object.entries(F(toM))) {
    const g = ff[k];
    if (SKIP.has(k) || !g || g.type !== f.type || f.relation !== g.relation || f.store === false || f.related || (f.depends || []).length) continue;
    if (['one2many', 'many2many', 'binary'].includes(f.type) || /^(message|activity|website)_/.test(k)) continue;
    const v = rec[k];
    if (v !== null && v !== undefined && v !== '') out[k] = f.type === 'many2one' ? Number(v) || v : v;
  }
  return out;
};

if (own(OPP) && own(QM)) {
  button(OPP, 'action_create_quotation', async (ids) => {
    const o = await row(OPP, ids[0]);
    if (!o) throw err(404, 'Opportunity not found.');
    const ctx = Object.fromEntries(Object.entries(sameFields(OPP, QM, o)).filter(([k]) => !['company_id', 'user_id'].includes(k)).map(([k, v]) => [`default_${k}`, v]));
    const client = S(o.customer_id) || S(o.partner_id);
    return act(QM, null, { name: 'Quotation', context: { ...ctx, default_opportunity_id: o.id, ...(client ? { default_client_id: client } : {}) } });
  });
}

if (own(QM)) {
  const need = (q, states, label) => { if (!q || !states.includes(q.state)) throw err(422, `${label} is only possible on a quote in ${states.join(' / ')} state.`); };
  button(QM, 'action_send_quote_internal_approval', async (ids, kw, ctx) => {
    for (const id of ids) {
      const q = await row(QM, id);
      need(q, ['draft', 'renegotiate'], 'Send for Approval');
      if (!(await rows(QL, { quotation_id: String(id) })).length) throw err(422, 'Add at least one charge line before sending the quote for approval.');
    }
    return orm().write(QM, ids, { state: 'to_approve' }, ctx);
  });
  button(QM, 'approve_quote_internal_team', async (ids, kw, ctx) => {
    for (const id of ids) need(await row(QM, id), ['to_approve'], 'Approve');
    return orm().write(QM, ids, { state: 'approved' }, ctx);
  });
  button(QM, 'reject_quote_internal_team', async (ids, kw, ctx) => {
    for (const id of ids) need(await row(QM, id), ['to_approve'], 'Reject');
    return orm().write(QM, ids, { state: 'renegotiate' }, ctx);
  });
  // ponytail: Publish marks the quote sent; the instance's e-mail wizard
  // (template, recipients) replaces it once its wizards are extracted.
  button(QM, 'action_option_publish_confirm_wizard', async (ids, kw, ctx) => {
    for (const id of ids) need(await row(QM, id), ['draft', 'approved', 'renegotiate'], 'Publish Quote');
    return orm().write(QM, ids, { state: 'sent' }, ctx);
  });

  const QUOTE_TO_HOUSE = {
    port_of_loading_id: 'origin_port_un_location_id', port_of_discharge_id: 'destination_port_un_location_id', incoterm_id: 'inco_term_id', carrier_id: 'shipping_line_id',
    is_dangerous_good: 'is_hazardous', dangerous_good_note: 'haz_remark',
    // Declared cargo; the job recomputes it once packages are added.
    gross_weight_unit: 'gross_weight_unit', gross_weight_unit_uom_id: 'gross_weight_unit_uom_id', volume_unit: 'volume_unit', volume_unit_uom_id: 'volume_unit_uom_id',
    net_weight_unit: 'net_weight_unit', weight_volume_unit: 'weight_volume_unit', pack_unit: 'pack_unit',
  };
  const convert = async (ids, kw, ctx, extra = {}) => {
    const q = await row(QM, ids[0]);
    need(q, ['accept'], 'Convert To Shipment');
    if (q.shipment_count === 'single' && (await rows(HM, { shipment_quote_id: String(q.id) })).some((h) => h.state !== 'cancelled')) throw err(422, 'This quote is already converted to a shipment.');
    const hid = await orm().create(HM, { ...await quoteHouseVals(q, ctx), ...extra }, ctx);
    return act(HM, hid, { name: 'House Shipment' });
  };
  quoteHouseVals = async (q, ctx) => {
    const vals = { ...await orm().defaultGet(HM, null, ctx), ...sameFields(QM, HM, q) };
    for (const [a, b] of Object.entries(QUOTE_TO_HOUSE)) if (q[a] !== null && q[a] !== undefined && F(HM)[b]) vals[b] = F(HM)[b].type === 'many2one' ? Number(q[a]) : q[a];
    Object.assign(vals, { shipment_quote_id: q.id, state: 'created', shipment_date: orm().today() });
    const legs = await rows('freight.quote.route', { quote_id: String(q.id) });
    vals.route_ids = legs.map((l) => [0, 0, sameFields('freight.quote.route', 'freight.house.shipment.route', l)]);
    const cargo = await rows('shipment.quote.cargo.lines', { quotation_id: String(q.id) });
    const boxes = await rows('shipment.quote.container.lines', { quotation_id: String(q.id) });
    vals.package_ids = cargo.map((c) => [0, 0, { package_mode: 'package', package_type_id: S(c.pack_type_id), quantity: n(c.count) || 1, length: c.length, width: c.width, height: c.height, dimension_uom_id: S(c.lwh_uom_id), weight_unit: c.weight, weight_unit_uom_id: S(c.weight_uom_id), volume_unit: c.volume, volume_unit_uom_id: S(c.volume_uom_id) }]);
    vals.container_ids = boxes.map((b) => [0, 0, { package_mode: 'container', container_type_id: S(b.container_type_id), quantity: n(b.count) || 1 }]);
    const lines = await rows(QL, { quotation_id: String(q.id) });
    // Each charge keeps its quote line (quote_line_id), as on the instance.
    const base = (l) => ({ quote_line_id: l.id, product_id: S(l.product_id), charge_description: l.service_name, quantity: l.quantity, measurement_basis_id: S(l.measurement_basis_id), status: 'no' });
    vals.revenue_charge_ids = lines.filter((l) => n(l.sell_amount_rate)).map((l) => [0, 0, { ...base(l), amount_currency_id: S(l.sell_currency_id), amount_conversion_rate: l.sell_conversion_rate, amount_rate: l.sell_amount_rate, partner_id: S(l.debtor_partner_id) || S(q.client_id), tax_ids: [[6, 0, list(l.tax_ids)]] }]);
    vals.cost_charge_ids = lines.filter((l) => n(l.cost_amount_rate)).map((l) => [0, 0, { ...base(l), amount_currency_id: S(l.cost_currency_id), amount_conversion_rate: l.cost_conversion_rate, amount_rate: l.cost_amount_rate, partner_id: S(l.creditor_partner_id), tax_ids: [[6, 0, list(l.supplier_tax_ids)]] }]);
    return vals;
  };
  button(QM, 'action_create_shipment', (ids, kw, ctx) => convert(ids, kw, ctx));
  button(QM, 'action_quote_multi_carrier_shipment', (ids, kw, ctx) => convert(ids, kw, ctx));
  // Convert To Direct Shipment: the same job, flagged direct (no master).
  button(QM, 'action_create_direct_shipment', (ids, kw, ctx) => convert(ids, kw, ctx, { is_direct_shipment: true }));
}

if (own(HM) && own(MM)) {
  button(HM, 'action_create_master_shipment', async (ids, kw, ctx) => {
    const h = await row(HM, ids[0]);
    if (!h) throw err(404, 'House shipment not found.');
    if (['cancelled', 'completed'].includes(h.state)) throw err(422, 'A cancelled or completed job cannot be consolidated.');
    if (S(h.parent_id)) throw err(422, 'This house shipment is already attached to a master shipment.');
    const vals = { ...await orm().defaultGet(MM, null, ctx), ...sameFields(HM, MM, h), state: 'draft', shipment_date: orm().today() };
    if (!S(vals.shipping_line_id)) {
      const legs = await rows('freight.house.shipment.route', { shipment_id: String(h.id) });
      const main = legs.find((l) => l.route_type === 'main_carriage' && S(l.carrier_id)) || legs.find((l) => S(l.carrier_id));
      if (main) vals.shipping_line_id = Number(main.carrier_id);
    }
    const mid = await orm().create(MM, vals, ctx);
    await orm().write(HM, [h.id], { parent_id: mid }, ctx);
    return act(MM, mid, { name: 'Master Shipment' });
  });
  // ponytail: one house per pick; the instance's multi-select wizard replaces
  // it once its wizards are extracted.
  button(MM, 'action_attach_house_shipments', async (ids) => {
    const mr = await row(MM, ids[0]);
    if (!mr) throw err(404, 'Master shipment not found.');
    const where = { parent_id: null, state: { [Op.notIn]: ['cancelled', 'completed', 'job_close'] } };
    for (const k of ['transport_mode_id', 'shipment_type_id', 'cargo_type_id']) if (S(mr[k])) where[k] = S(mr[k]);
    const free = await M(HM).findAll({ where, order: [['id', 'DESC']], limit: 200, raw: true });
    return { type: 'cf.input', title: 'Attach Houses', method: 'cf_attach_house', input: { kind: 'select', label: 'House Shipment', options: free.map((h) => [h.id, h.booking_nomination_no || `#${h.id}`]) } };
  });
  button(MM, 'cf_attach_house', async (ids, kw, ctx) => {
    const h = await row(HM, kw.value);
    if (!h) throw err(422, 'Choose a house shipment.');
    if (S(h.parent_id) && S(h.parent_id) !== String(ids[0])) throw err(422, 'That house shipment is attached to another master.');
    return orm().write(HM, [h.id], { parent_id: ids[0] }, ctx);
  });
}

// ── MAWB stock ───────────────────────────────────────────────────────────────
// IATA AWB: 3-digit airline prefix, 7-digit serial and a mod-7 check digit.
const mawbLines = async (id) => {
  const s = await row('mawb.stock', id);
  if (!s || !own('mawb.stock.line') || !n(s.count) || !/^\d{7}/.test(String(s.awb_serial_no || ''))) return;
  if ((await rows('mawb.stock.line', { mawb_stock_id: String(s.id) })).length) return;
  const carrier = await row('freight.carrier', s.airline_id);
  const prefix = String(s.airline_prefix || (carrier && carrier.airline_prefix) || '000');
  const first = Number(String(s.awb_serial_no).slice(0, 7));
  const nums = [];
  for (let i = 0; i < Math.min(n(s.count), 1000); i += 1) {
    const x = first + i;
    nums.push(`${prefix}-${String(x).padStart(7, '0')}${x % 7}`);
  }
  await M('mawb.stock.line').bulkCreate(nums.map((num, i) => ({ mawb_stock_id: String(s.id), sequence_no: i + 1, mawb_number: num, status: 'available' })).map((v) => Object.fromEntries(Object.entries(v).filter(([k]) => M('mawb.stock.line').rawAttributes[k]))));
  await save('mawb.stock', s.id, { from_no: nums[0], to_no: nums[nums.length - 1] });
};
const linkMawb = async (masterId, lineId) => {
  if (!own('mawb.stock.line')) return;
  const line = S(lineId) ? await row('mawb.stock.line', lineId) : null;
  if (line && S(line.master_shipment_id) && S(line.master_shipment_id) !== String(masterId)) throw err(422, `MAWB ${line.mawb_number} is already used on another master shipment.`);
  await M('mawb.stock.line').update({ master_shipment_id: null, status: 'available' }, { where: { master_shipment_id: String(masterId), ...(line ? { id: { [Op.ne]: line.id } } : {}) } });
  if (line) await M('mawb.stock.line').update({ master_shipment_id: String(masterId), status: 'used' }, { where: { id: line.id } });
};
if (own('mawb.stock')) button('mawb.stock', 'action_save_mawb_stock', async (ids) => { for (const id of ids) await mawbLines(id); return true; });
if (own(MM) && own('mawb.stock.line')) {
  button(MM, 'fetch_mawb_stocks', async (ids, kw, ctx) => {
    const mr = await row(MM, ids[0]);
    if (!mr) throw err(404, 'Master shipment not found.');
    if (S(mr.mawb_stock_line_id)) return true;
    const stocks = S(mr.shipping_line_id) ? await rows('mawb.stock', { airline_id: S(mr.shipping_line_id) }) : [];
    const free = stocks.length ? await M('mawb.stock.line').findOne({ where: { mawb_stock_id: { [Op.in]: stocks.map((s) => String(s.id)) }, master_shipment_id: null, status: 'available' }, order: [['id', 'ASC']], raw: true }) : null;
    const carrier = await row('freight.carrier', mr.shipping_line_id);
    if (!free) throw err(422, `No free MAWB number in stock for ${carrier ? carrier.name : 'the airline (set the Shipping Line first)'}. Add MAWB stock under Configuration.`);
    return orm().write(MM, [mr.id], { mawb_stock_line_id: free.id }, ctx);
  });
}

// ── Adjust to House: master costs shared out to the house jobs ───────────────
// Each master cost becomes one cost line per house, linked back to it
// (master_shipment_cost_charge_id), in the house's share of the charge's
// basis: weight -> chargeable kg, volume / W/M / chargeable -> chargeable
// volume (air: kg), containers / TEU -> TEU, otherwise equal shares. Pressing
// it again re-shares (earlier house lines of that charge are replaced).
// ponytail: share rules inferred from the basis names; the instance's own
// rule (in its Python) may weigh differently.
const shareKey = (basis, air) => {
  const b = String(basis || '').toLowerCase();
  if (/weight/.test(b)) return 'chargeable_kg';
  if (/volume|w\/m|chargeable/.test(b)) return air ? 'chargeable_kg' : 'chargeable_volume';
  if (/container|teu/.test(b)) return 'teu_total';
  return null;
};
if (own('master.shipment.charge.cost') && own('house.shipment.charge.cost')) {
  button('master.shipment.charge.cost', 'action_adjust_costs_with_houses', async (ids, kw, ctx) => {
    const HC = 'house.shipment.charge.cost';
    for (const c of await rows('master.shipment.charge.cost', { id: { [Op.in]: ids.map(String) } })) {
      const mr = await row(MM, c.master_shipment_id);
      const houses = mr ? await rows(HM, { parent_id: String(mr.id) }) : [];
      if (!houses.length) throw err(422, 'Attach the house shipments to the master before adjusting costs to them.');
      const basis = await row('freight.measurement.basis', c.measurement_basis_id);
      const key = shareKey(basis && basis.name, mr.mode_type === 'air');
      const weights = houses.map((h) => (key ? n(h[key]) : 1));
      const total = sum(weights, (x) => x) || houses.length;
      const old = await rows(HC, { master_shipment_cost_charge_id: String(c.id) });
      if (old.length) await orm().unlink(HC, old.map((o) => o.id), ctx);
      const tc = n(c.total_currency_amount) || n(c.quantity) * n(c.amount_rate);
      let left = r2(tc);
      for (const [i, h] of houses.entries()) {
        const part = i === houses.length - 1 ? left : r2(tc * ((key && total ? weights[i] : 1) / (key && total ? total : houses.length)));
        left = r2(left - part);
        await orm().create(HC, {
          house_shipment_id: h.id, master_shipment_cost_charge_id: c.id, product_id: S(c.product_id), charge_description: c.charge_description, partner_id: S(c.partner_id),
          measurement_basis_id: S(c.measurement_basis_id), quantity: 1, amount_rate: part, amount_currency_id: S(c.amount_currency_id), amount_conversion_rate: c.amount_conversion_rate, status: 'no',
        }, ctx);
      }
      // The instance marks the master cost Adjusted (read 2026-12-17).
      if (!['partial', 'fully_billed'].includes(c.status)) await save('master.shipment.charge.cost', c.id, { status: 'adjusted' });
    }
    return true;
  });
}

// ── Charges: refresh the company rate ────────────────────────────────────────
for (const m of Object.keys(CHARGES)) {
  if (!own(m)) continue;
  button(m, 'action_update_exchange_rate', async (ids) => {
    for (const c of await rows(m, { id: { [Op.in]: ids.map(String) } })) {
      const cur = c.amount_currency_id || c.currency_id;
      const conv = await rateOf(cur, await companyOf(m, c));
      if (conv === null) {
        const cr = await row('res.currency', cur);
        throw err(422, `No exchange rate for ${cr ? cr.name : 'the charge currency'}. Add one under Accounting > Configuration > Currencies.`);
      }
      await save(m, c.id, { amount_conversion_rate: conv });
      await chargeRoll(m, c.id);
    }
    return true;
  });
}

// ── Shipment Profit Report (Operations > Reporting) ──────────────────────────
const PR = 'shipment.profit.report';
const PR_COLS = [['job', 'Job No'], ['date', 'Date'], ['customer', 'Customer'], ['mode', 'Mode'], ['type', 'Shipment Type'], ['cargo', 'Cargo Type'], ['salesman', 'Salesman'], ['state', 'Status'],
  ['rev', 'Est. Revenue'], ['cost', 'Est. Cost'], ['margin', 'Est. Margin'], ['pct', 'Margin %'], ['recv', 'Received Revenue'], ['paid', 'Paid Cost']];
const label = (v) => (Array.isArray(v) ? v[1] : (v === false || v == null ? '' : v));
const profitRows = async (w) => {
  const ids2 = (v) => list(v).map(idOf);
  const dom = [['shipment_date', '>=', w.from_date], ['shipment_date', '<=', w.to_date]];
  for (const [k, f] of [['transport_mode_ids', 'transport_mode_id'], ['shipment_type_ids', 'shipment_type_id'], ['cargo_type_ids', 'cargo_type_id'], ['salesman_ids', 'user_id'], ['house_shipment_ids', 'id'], ['master_shipment_ids', 'parent_id'], ['quotation_ids', 'shipment_quote_id']]) {
    if (ids2(w[k]).length) dom.push([f, 'in', ids2(w[k])]);
  }
  for (const [k, f] of [['transport_mode_id', 'transport_mode_id'], ['shipment_type_id', 'shipment_type_id'], ['cargo_type_id', 'cargo_type_id']]) if (idOf(w[k])) dom.push([f, '=', idOf(w[k])]);
  const st = { active: ['created', 'booked', 'confirmed', 'hlr_generated', 'hawb_generated', 'hbl_generated', 'nomination_generated', 'in_transit', 'arrived'], complete: ['completed'], job_close: ['job_close'] }[w.status];
  if (st) dom.push(['state', 'in', st]);
  const ids = await orm().search(HM, dom, { order: 'shipment_date asc, id asc' });
  const recs = await orm().read(HM, ids, ['booking_nomination_no', 'shipment_date', 'client_id', 'transport_mode_id', 'shipment_type_id', 'cargo_type_id', 'user_id', 'state', 'estimated_revenue', 'estimated_cost', 'estimated_margin', 'received_revenue', 'paid_cost']);
  const states = Object.fromEntries(F(HM).state.selection);
  return recs.map((r) => ({
    job: r.booking_nomination_no, date: r.shipment_date, customer: label(r.client_id), mode: label(r.transport_mode_id), type: label(r.shipment_type_id), cargo: label(r.cargo_type_id),
    salesman: label(r.user_id), state: states[r.state] || r.state, rev: r2(r.estimated_revenue), cost: r2(r.estimated_cost), margin: r2(r.estimated_margin),
    pct: r.estimated_revenue ? r2((r.estimated_margin / r.estimated_revenue) * 100) : 0, recv: r2(r.received_revenue), paid: r2(r.paid_cost),
  }));
};
const TOTALS = ['rev', 'cost', 'margin', 'recv', 'paid'];
const wizardOf = async (ids) => {
  const w = (await orm().read(PR, [ids[0]]))[0];
  if (!w || !w.from_date || !w.to_date) throw err(422, 'Enter the From and To dates.');
  return w;
};
const title = (w) => `Shipment Profit Report ${w.from_date} to ${w.to_date}`;
const download = (filename, mime, content) => ({ type: 'cf.download', download: { filename, mime, encoding: 'base64', content } });
// A plain text-table PDF (landscape A4, Helvetica), no extra dependency.
const pdfTable = (head, body, heading) => {
  const esc = (s) => String(s).replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, (c) => `\\${c}`);
  const widths = head.map((h, i) => Math.min(28, Math.max(String(h).length, ...body.map((r) => String(r[i]).length))));
  const fmt = (r) => r.map((c, i) => String(c).slice(0, widths[i]).padEnd(widths[i])).join(' ');
  const all = [heading, `Printed ${new Date().toISOString().replace('T', ' ').slice(0, 16)}`, '', fmt(head), fmt(head.map((h, i) => '-'.repeat(widths[i]))), ...body.map(fmt)];
  const pages = [];
  for (let i = 0; i < all.length; i += 60) pages.push(all.slice(i, i + 60));
  const size = Math.max(4, Math.min(8, Math.floor(1500 / Math.max(...all.map((l) => l.length), 1))));
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', null, '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>'];
  const kids = [];
  for (const p of pages) {
    const stream = `BT /F1 ${size} Tf 30 565 Td ${size + 1} TL ${p.map((l) => `(${esc(l)}) Tj T*`).join(' ')} ET`;
    objs.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objs.length} 0 R >>`);
    kids.push(`${objs.length} 0 R`);
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
  return Buffer.from(out, 'latin1').toString('base64');
};
if (own(PR)) {
  button(PR, 'print_xlsx_report', async (ids) => {
    const XLSX = require('xlsx');
    const w = await wizardOf(ids);
    const rs = await profitRows(w);
    const tot = Object.fromEntries(TOTALS.map((k) => [k, r2(sum(rs, k))]));
    const ws = XLSX.utils.aoa_to_sheet([[title(w)], [], PR_COLS.map(([, h]) => h), ...rs.map((r) => PR_COLS.map(([k]) => r[k] ?? '')), PR_COLS.map(([k], i) => (i === 0 ? 'Total' : (tot[k] ?? '')))]);
    ws['!cols'] = PR_COLS.map(([, h]) => ({ wch: Math.max(12, h.length + 2) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Shipment Profit');
    return download('Shipment_Profit_Report.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }));
  });
  button(PR, 'print_pdf_report', async (ids) => {
    const w = await wizardOf(ids);
    const rs = await profitRows(w);
    const tot = Object.fromEntries(TOTALS.map((k) => [k, r2(sum(rs, k))]));
    const body = [...rs.map((r) => PR_COLS.map(([k]) => r[k] ?? '')), PR_COLS.map(([k], i) => (i === 0 ? 'Total' : (tot[k] ?? '')))];
    return download('Shipment_Profit_Report.pdf', 'application/pdf', pdfTable(PR_COLS.map(([, h]) => h), body, title(w)));
  });
}

/** A charge line made by the system: what the screen would have asked for. */
const addCharge = async (cm, vals, ctx) => {
  const v = { ...vals };
  const f = R.fieldsOf(cm);
  if (!S(v.measurement_basis_id)) v.measurement_basis_id = 1; // Shipment
  if (f.uom_id && !S(v.uom_id)) { const p = await row('product.product', v.product_id); const t = p && !S(p.uom_id) ? await row('product.template', p.product_tmpl_id) : null; v.uom_id = Number(S((p || {}).uom_id) || S((t || {}).uom_id) || 1); }
  if (cm === QL) for (const [side, other] of [['sell', 'cost'], ['cost', 'sell']]) if (!S(v[`${side}_currency_id`])) { v[`${side}_currency_id`] = v[`${other}_currency_id`]; v[`${side}_conversion_rate`] = v[`${other}_conversion_rate`]; }
  return orm().create(cm, v, ctx);
};
module.exports = {
  addCharge, houseRoll, masterRoll, quoteRoll, chargeRoll, pdfTable, download, row, rows, save, act, sameFields, rateOf, companyOf, err,
  quoteHouseVals: (...a) => quoteHouseVals(...a), addDocLines, DOC_LINES, HM, MM, QM, QL, OPP, PKG, CHARGES, ROUTES,
};
