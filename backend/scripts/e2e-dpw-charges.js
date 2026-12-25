// Shipment charges -> pro-forma / customer invoice / vendor bill in the
// event logistics ERP, through the /api/odoo-dpw proxy, as the charge list's Action
// menu runs them. A fixture shipment with charges is inserted and everything
// created is removed at the end. node scripts/e2e-dpw-charges.js
process.env.ODOO_INSTANCE = 'dpw';
const BASE = process.env.CARGOFLO_API || 'http://[::1]:5000/api';
const TABLES = ['account.partial.reconcile', 'account.full.reconcile', 'account.move.line', 'account.payment', 'account.move', 'pro.forma.invoice.line', 'pro.forma.invoice',
  'house.shipment.charge.revenue', 'house.shipment.charge.cost', 'freight.house.shipment', 'product.product', 'product.template', 'account.tax.repartition.line', 'account.tax'];

(async () => {
  const { sequelize } = require('../src/config/database');
  const R = require('../src/odoo/registry');
  const { Op } = require('sequelize');
  const M = (m) => R.MODELS[m];
  const mark = {};
  for (const t of TABLES) mark[t] = (await M(t).max('id')) || 0;

  const login = await (await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@cargoflo.com', password: 'Admin@123' }) })).json();
  const H = { Authorization: `Bearer ${login.data.accessToken}`, 'Content-Type': 'application/json' };
  const call = async (model, method, args = [], kwargs = {}) => {
    const j = await (await fetch(`${BASE}/odoo-dpw/call`, { method: 'POST', headers: H, body: JSON.stringify({ model, method, args, kwargs }) })).json();
    return j.success ? j.result : { ERR: j.message };
  };
  const read1 = async (m, id, f) => (await call(m, 'read', [[id], f]))[0];
  let failed = 0;
  const ok = (label, cond, detail = '') => { if (!cond) failed += 1; console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`); };
  const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.01;

  try {
    const [customer, vendor] = await call('res.partner', 'name_search', [''], { limit: 2 });
    const fx = await require('./lib/dpw-fixture')(call);
    const tax = fx.saleTax;
    const co = String(fx.cid);
    const cur = String(fx.cur);
    const tmpl = await M('product.template').create({ name: 'Ocean Freight', detailed_type: 'service', categ_id: '1', uom_id: '1', uom_po_id: '1', company_id: co, active: true, sale_ok: true, purchase_ok: true });
    const prod = await M('product.product').create({ product_tmpl_id: String(tmpl.id), active: true, x_display: 'Ocean Freight' });
    const ship = await M('freight.house.shipment').create({ name: 'E2E-HBL-0001', client_id: String(customer[0]), company_id: co, shipment_date: new Date().toISOString().slice(0, 10), state: 'booked' });
    const charge = (vals) => ({ product_id: String(prod.id), quantity: 2, amount_rate: 500, amount_currency_id: cur, currency_id: cur, amount_conversion_rate: 1, house_shipment_id: String(ship.id), tax_ids: [tax], property_account_id: String(fx.acc.income), status: 'no', ...vals });
    const rev1 = await M('house.shipment.charge.revenue').create(charge({ charge_description: 'Ocean Freight', partner_id: String(customer[0]) }));
    const rev2 = await M('house.shipment.charge.revenue').create(charge({ charge_description: 'THC Origin', partner_id: String(customer[0]), amount_rate: 100, quantity: 1 }));
    const cost = await M('house.shipment.charge.cost').create(charge({ charge_description: 'Carrier Freight', partner_id: String(vendor ? vendor[0] : customer[0]), amount_rate: 300, property_account_id: String(fx.acc.expense) }));

    const bind = async (m) => (await (await fetch(`${BASE}/odoo-dpw/bindings?model=${m}`, { headers: H })).json()).result.map((b) => b.method);
    const rb = await bind('house.shipment.charge.revenue');
    ok('revenue charge Action menu', rb.includes('action_create_customer_invoice') && rb.includes('action_create_pro_forma_invoice'), rb.join(', '));
    const cb = await bind('house.shipment.charge.cost');
    ok('cost charge Action menu', cb.includes('action_create_vendor_bill'), cb.join(', '));

    // Pro-forma: create -> send -> approve -> create invoice.
    let res = await call('house.shipment.charge.revenue', 'action_create_pro_forma_invoice', [[rev1.id]]);
    const pf = res.res_id;
    let p = pf ? await read1('pro.forma.invoice', pf, ['name', 'state', 'amount_untaxed', 'amount_tax', 'amount_total', 'partner_id', 'house_shipment_id']) : {};
    ok('pro-forma from charge: 1000 + 150', p.state === 'to_approve' && near(p.amount_untaxed, 1000) && near(p.amount_total, 1150) && /^PF\//.test(p.name), res.ERR || JSON.stringify(p));
    let c = await read1('house.shipment.charge.revenue', rev1.id, ['status']);
    ok('charge status = pro forma', c.status === 'pro_forma', c.status);
    res = await call('house.shipment.charge.revenue', 'action_create_pro_forma_invoice', [[rev1.id]]);
    ok('charge on a pro-forma cannot go on another', !!res.ERR, res.ERR);
    res = await call('pro.forma.invoice', 'action_send_by_email', [[pf]]);
    ok('Send by Email asks for the address', res.type === 'cf.input' && res.method === 'cf_send_proforma', res.ERR);
    res = await call('pro.forma.invoice', 'action_create_invoice', [[pf]]);
    ok('unapproved pro-forma cannot be invoiced', !!res.ERR, res.ERR);
    await call('pro.forma.invoice', 'action_approve_pro_forma', [[pf]]);
    res = await call('pro.forma.invoice', 'action_create_invoice', [[pf]]);
    const inv1 = res.res_id;
    p = await read1('pro.forma.invoice', pf, ['state']);
    let mv = inv1 ? await read1('account.move', inv1, ['move_type', 'state', 'amount_total', 'invoice_origin', 'house_shipment_ids']) : {};
    ok('pro-forma -> invoice 1150, origin PF', mv.move_type === 'out_invoice' && near(mv.amount_total, 1150) && /^PF\//.test(mv.invoice_origin) && p.state === 'invoiced', res.ERR || JSON.stringify(mv));
    ok('invoice linked to the shipment', (mv.house_shipment_ids || []).includes(ship.id), JSON.stringify(mv.house_shipment_ids));
    c = await read1('house.shipment.charge.revenue', rev1.id, ['status']);
    ok('charge status = fully invoiced', c.status === 'fully_invoiced', c.status);

    // Direct customer invoice from a charge.
    res = await call('house.shipment.charge.revenue', 'action_create_customer_invoice', [[rev2.id]]);
    const inv2 = res.res_id;
    mv = inv2 ? await read1('account.move', inv2, ['amount_untaxed', 'partner_id']) : {};
    ok('Create Invoice from charge: 100', near(mv.amount_untaxed, 100), res.ERR || JSON.stringify(mv));
    res = await call('house.shipment.charge.revenue', 'action_create_customer_invoice', [[rev2.id]]);
    ok('already invoiced charge refused', !!res.ERR, res.ERR);
    await call('account.move', 'button_cancel', [[inv2]]);
    c = await read1('house.shipment.charge.revenue', rev2.id, ['status']);
    ok('cancelling the invoice frees the charge', c.status === 'no', c.status);

    // Vendor bill from a cost charge, then post via approval.
    res = await call('house.shipment.charge.cost', 'action_create_vendor_bill', [[cost.id]]);
    const bill = res.res_id;
    mv = bill ? await read1('account.move', bill, ['move_type', 'amount_untaxed', 'state']) : {};
    ok('Create Vendor Bill from cost: 600', mv.move_type === 'in_invoice' && near(mv.amount_untaxed, 600) && mv.state === 'draft', res.ERR || JSON.stringify(mv));
    c = await read1('house.shipment.charge.cost', cost.id, ['status']);
    ok('cost status = fully billed', c.status === 'fully_billed', c.status);
    await call('account.move', 'action_send_vendor_bill_email', [[bill]]);
    await call('account.move', 'action_approve_vendor_bill', [[bill]]);
    mv = await read1('account.move', bill, ['state']);
    ok('vendor bill approved', mv.state === 'posted', mv.state);

    // Change Status and the charge exchange-rate refresh.
    res = await call('freight.house.shipment', 'action_change_status', [[ship.id]]);
    ok('Change Status asks for the new state', res.type === 'cf.input' && res.input.options.some(([k]) => k === 'confirmed'), res.ERR);
    res = await call('freight.house.shipment', 'cf_set_state', [[ship.id]], { value: 'confirmed' });
    const s = await read1('freight.house.shipment', ship.id, ['state']);
    ok('shipment status changed', s.state === 'confirmed', res.ERR || s.state);
    res = await call('house.shipment.charge.revenue', 'action_update_exchange_rate', [[rev2.id]]);
    c = await read1('house.shipment.charge.revenue', rev2.id, ['amount_conversion_rate', 'total_amount']);
    ok('charge exchange rate refreshed (company currency = 1)', near(c.amount_conversion_rate, 1) && near(c.total_amount, 100), res.ERR || JSON.stringify(c));

    // The shipment's Invoices / Bills stat buttons (action_open_moves with the
    // button's move_type context, as the form sends it).
    for (const [mt, want] of [['out_invoice', [inv1, inv2]], ['in_invoice', [bill]]]) {
      res = await call('freight.house.shipment', 'action_open_moves', [[ship.id]], { context: { move_type: mt } });
      const ids = res && res.domain ? res.domain[0][2] : (res && res.res_id ? [res.res_id] : []);
      ok(`shipment ${mt} stat button`, want.every((x) => ids.includes(x)) && ids.length === want.length, res.ERR || JSON.stringify(ids));
    }
  } finally {
    for (const t of TABLES) await M(t).destroy({ where: { id: { [Op.gt]: mark[t] } } });
    await sequelize.close();
  }
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('SCRIPT ERROR', e.stack || e.message); process.exit(1); });
