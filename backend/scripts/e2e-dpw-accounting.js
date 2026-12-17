// Accounting of the DP World clone, end to end through the main backend's
// /api/odoo-dpw proxy: customer invoice -> post -> partial and full payment,
// vendor bill approval, credit note, journal entry, the accounting reports.
// Rows it creates are removed at the end (ids above the starting high-water
// mark). Needs the main backend and the dpw service running:
//   node scripts/e2e-dpw-accounting.js
process.env.ODOO_INSTANCE = 'dpw';
const BASE = process.env.CARGOFLO_API || 'http://[::1]:5000/api';
const TABLES = ['account.partial.reconcile', 'account.full.reconcile', 'account.move.line', 'account.payment', 'account.move', 'account.payment.register', 'account.move.reversal', 'account.tax.repartition.line', 'account.tax'];

(async () => {
  const { sequelize } = require('../src/config/database');
  const R = require('../src/odoo/registry');
  const { Op } = require('sequelize');
  const mark = {};
  for (const t of TABLES) mark[t] = (await R.MODELS[t].max('id')) || 0;

  const login = await (await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@cargoflo.com', password: 'Admin@123' }) })).json();
  const H = { Authorization: `Bearer ${login.data.accessToken}`, 'Content-Type': 'application/json' };
  const call = async (model, method, args = [], kwargs = {}) => {
    const j = await (await fetch(`${BASE}/odoo-dpw/call`, { method: 'POST', headers: H, body: JSON.stringify({ model, method, args, kwargs }) })).json();
    return j.success ? j.result : { ERR: j.message };
  };
  const report = async (kind, q = '') => (await (await fetch(`${BASE}/odoo-dpw/report/${kind}${q}`, { headers: H })).json());
  const read1 = async (m, id, f) => (await call(m, 'read', [[id], f]))[0];
  let failed = 0;
  const ok = (label, cond, detail = '') => { if (!cond) failed += 1; console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`); };
  const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.01;

  try {
    const fx = await require('./lib/dpw-fixture')(call);
    const { acc, saleTax, buyTax } = fx;
    const [partner] = await call('res.partner', 'name_search', [''], { limit: 1 });
    // Kept QA data has taxed moves too: the tax check measures this run's change.
    const salesTax0 = Number((await report('tax_report')).result.rows[0].cells[2]) || 0;
    ok('masters present (chart, taxes, a partner)', acc.receivable && acc.expense && acc.liability && Number(saleTax) > 0 && Number(buyTax) > 0 && partner, JSON.stringify({ company: fx.cid, acc, saleTax, buyTax }));

    // Customer invoice: 2 x 100 + 15% = 230.
    const inv = await call('account.move', 'create', [{ move_type: 'out_invoice', partner_id: partner[0], invoice_line_ids: [[0, 0, { name: 'Ocean Freight', quantity: 2, price_unit: 100, tax_ids: [[6, 0, [saleTax]]] }]] }], { context: { default_move_type: 'out_invoice' } });
    let r = await read1('account.move', inv, ['state', 'amount_untaxed', 'amount_tax', 'amount_total', 'name', 'tax_totals_json', 'journal_id']);
    ok('invoice draft totals 200 + 30 = 230', r.state === 'draft' && near(r.amount_untaxed, 200) && near(r.amount_tax, 30) && near(r.amount_total, 230), JSON.stringify([r.amount_untaxed, r.amount_tax, r.amount_total, r.journal_id]));
    ok('tax totals widget data', /Untaxed Amount/.test(r.tax_totals_json || ''));
    const tabs = await read1('account.move', inv, ['invoice_line_ids', 'line_ids']);
    ok('Invoice Lines tab holds only the product line (tax and receivable lines under Journal Items)', tabs.invoice_line_ids.length === 1 && tabs.line_ids.length === 3, `${tabs.invoice_line_ids.length}/${tabs.line_ids.length}`);
    let res = await call('account.move', 'action_post', [[inv]]);
    r = await read1('account.move', inv, ['state', 'name', 'payment_state', 'amount_residual', 'invoice_date_due']);
    ok('invoice posted with INV sequence', !res.ERR && r.state === 'posted' && /^INV\/\d{4}\/\d{5}$/.test(r.name) && r.payment_state === 'not_paid' && near(r.amount_residual, 230), res.ERR || `${r.name} residual ${r.amount_residual}`);
    const lines = (await call('account.move.line', 'search_read', [], { domain: [['move_id', '=', inv]], fields: ['debit', 'credit', 'account_id'] })).records;
    ok('journal items balance (3 lines)', lines.length === 3 && near(lines.reduce((s, l) => s + l.debit - l.credit, 0), 0), lines.map((l) => `${l.account_id && l.account_id[1]} ${l.debit}/${l.credit}`).join('; '));

    // Register Payment wizard, twice: 100 then the rest.
    const act = await call('account.move', 'action_register_payment', [[inv]]);
    ok('Register Payment opens the wizard', act.res_model === 'account.payment.register' && act.target === 'new');
    for (const amount of [100, 130]) {
      const d = await call('account.payment.register', 'default_get', [['amount', 'line_ids', 'journal_id', 'payment_date', 'partner_id', 'payment_type', 'partner_type', 'currency_id', 'communication', 'company_id']], { context: act.context });
      const wiz = await call('account.payment.register', 'create', [{ ...d, line_ids: [[6, 0, d.line_ids]], amount }], { context: act.context });
      res = await call('account.payment.register', 'action_create_payments', [[wiz]], { context: act.context });
      r = await read1('account.move', inv, ['payment_state', 'amount_residual']);
      ok(`payment ${amount} registered`, res === true && near(r.amount_residual, amount === 100 ? 130 : 0) && r.payment_state === (amount === 100 ? 'partial' : 'in_payment'), res.ERR || `${r.payment_state} residual ${r.amount_residual} (default amount ${d.amount})`);
    }
    r = await read1('account.move', inv, ['invoice_payments_widget']);
    ok('payments widget lists 2 payments', (JSON.parse(r.invoice_payments_widget || 'false') || { content: [] }).content.length === 2);
    const pays = (await call('account.payment', 'search_read', [], { domain: [['id', '>', mark['account.payment']]], fields: ['name', 'state', 'amount', 'reconciled_invoices_count', 'partner_type'] })).records;
    ok('payments posted and linked to the invoice', pays.length === 2 && pays.every((p) => p.state === 'posted' && p.reconciled_invoices_count === 1 && /^BNK1\//.test(p.name)), JSON.stringify(pays.map((p) => [p.name, p.state, p.reconciled_invoices_count])));

    // Vendor bill: Send by Email (to approve) -> Approve (posts).
    const bill = await call('account.move', 'create', [{ move_type: 'in_invoice', partner_id: partner[0], invoice_date: new Date().toISOString().slice(0, 10), invoice_line_ids: [[0, 0, { name: 'Trucking', quantity: 1, price_unit: 80, tax_ids: [[6, 0, [buyTax]]] }]] }], { context: { default_move_type: 'in_invoice' } });
    res = await call('account.move', 'action_send_vendor_bill_email', [[bill]]);
    r = await read1('account.move', bill, ['state']);
    ok('vendor bill sent for approval', res === true && r.state === 'sent', res.ERR || r.state);
    res = await call('account.move', 'action_approve_vendor_bill', [[bill]]);
    r = await read1('account.move', bill, ['state', 'name', 'amount_total']);
    ok('vendor bill approved = posted, BILL sequence, 92', r.state === 'posted' && /^BILL\/\d{4}\/\d{2}\/\d{4}$/.test(r.name) && near(r.amount_total, 92), res.ERR || `${r.name} ${r.amount_total}`);
    res = await call('account.move', 'button_draft', [[bill]]);
    r = await read1('account.move', bill, ['state', 'name']);
    ok('bill reset to draft keeps its number', r.state === 'draft' && /^BILL/.test(r.name), res.ERR || r.state);
    await call('account.move', 'action_post', [[bill]]);
    res = await call('account.move', 'unlink', [[bill]]);
    ok('posted bill cannot be deleted', !!res.ERR, res.ERR);

    // Credit note that cancels a second invoice (Reverse > Full refund).
    const inv2 = await call('account.move', 'create', [{ move_type: 'out_invoice', partner_id: partner[0], invoice_line_ids: [[0, 0, { name: 'Handling', quantity: 1, price_unit: 50, tax_ids: [[6, 0, [saleTax]]] }]] }], { context: { default_move_type: 'out_invoice' } });
    await call('account.move', 'action_post', [[inv2]]);
    const rev = await call('account.move', 'action_reverse', [[inv2]]);
    const rd = await call('account.move.reversal', 'default_get', [['move_ids', 'date', 'refund_method', 'journal_id', 'date_mode', 'reason']], { context: rev.context });
    const rw = await call('account.move.reversal', 'create', [{ ...rd, move_ids: [[6, 0, rd.move_ids]], refund_method: 'cancel', reason: 'e2e' }], { context: rev.context });
    res = await call('account.move.reversal', 'reverse_moves', [[rw]], { context: rev.context });
    const cn = res && res.res_id;
    r = await read1('account.move', inv2, ['payment_state', 'amount_residual']);
    const c = cn ? await read1('account.move', cn, ['move_type', 'state', 'name', 'amount_total', 'payment_state']) : {};
    ok('full refund: credit note posted, invoice reversed', c.move_type === 'out_refund' && c.state === 'posted' && /^RINV\//.test(c.name) && r.payment_state === 'reversed', res.ERR || JSON.stringify([c.name, c.state, r.payment_state, r.amount_residual]));

    // Journal entry.
    const bad = await call('account.move', 'create', [{ move_type: 'entry', line_ids: [[0, 0, { name: 'x', account_id: acc.expense, debit: 10 }]] }]);
    res = await call('account.move', 'action_post', [[bad]]);
    ok('unbalanced entry refused', !!res.ERR, res.ERR);
    await sequelize.query(`DELETE FROM ${R.tableOf('account.move.line')} WHERE move_id = '${bad}'`);
    await R.MODELS['account.move'].destroy({ where: { id: bad } });
    const je = await call('account.move', 'create', [{ move_type: 'entry', ref: 'Accrual', line_ids: [[0, 0, { name: 'Accrual', account_id: acc.expense, debit: 40 }], [0, 0, { name: 'Accrual', account_id: acc.liability, credit: 40 }]] }]);
    res = await call('account.move', 'action_post', [[je]]);
    r = await read1('account.move', je, ['state', 'name', 'amount_total']);
    ok('journal entry posted in the first general journal', r.state === 'posted' && /^[A-Z0-9]+\/\d{4}\/\d{2}\/\d{4}$/.test(r.name) && near(r.amount_total, 40), res.ERR || r.name);

    // Reports from the posted items.
    const gl = (await report('general_ledger')).result;
    const glTot = gl.rows.find((x) => x.total).cells;
    ok('General Ledger balances', near(glTot[3], glTot[4]) && glTot[3] > 0, `debit ${glTot[3]} credit ${glTot[4]}`);
    const tb = (await report('trial_balance')).result;
    const tbTot = tb.rows.find((x) => x.total).cells;
    ok('Trial Balance end debit = credit', near(tbTot[5], tbTot[6]), `${tbTot[5]} / ${tbTot[6]}`);
    const pl = (await report('profit_loss')).result;
    ok('Profit & Loss has income and net profit', pl.rows[0].cells[1] >= 200 && pl.rows.some((x) => x.total), `income ${pl.rows[0].cells[1]}, net ${pl.rows[2].cells[1]}`);
    const bs = (await report('balance_sheet')).result;
    ok('Balance Sheet: assets = liabilities + equity', near(bs.rows[0].cells[1], bs.rows[3].cells[1]), `${bs.rows[0].cells[1]} vs ${bs.rows[3].cells[1]}`);
    const ap = (await report('aged_payable')).result;
    ok('Aged Payable shows the open bill', ap.rows.find((x) => x.total).cells[7] >= 92, `total ${ap.rows.find((x) => x.total).cells[7]}`);
    const pled = (await report('partner_ledger')).result;
    ok('Partner Ledger lists the partner', pled.rows.some((x) => x.cells[0] === partner[1]));
    const tax = (await report('tax_report')).result;
    ok('Tax Report sales tax +30 (refund nets 7.50)', near(tax.rows[0].cells[2] - salesTax0, 30), `sales tax ${salesTax0} -> ${tax.rows[0].cells[2]}, purchases ${tax.rows[1].cells[2]}`);
    for (const k of ['aged_receivable', 'customer_statement', 'vendor_statement', 'outstanding_customer', 'outstanding_vendor', 'depreciation_schedule', 'quote_dashboard', 'shipment_dashboard', 'carrier_booking_dashboard', 'sales_dashboard', 'sales_by_customer', 'sales_by_carrier', 'custom_duty']) {
      const j = await report(k);
      ok(`report ${k}`, j.success && j.result && (j.result.rows || j.result.tables), j.message);
    }
    const x = (await report('general_ledger', '?format=xlsx')).result;
    ok('XLSX export', x && x.encoding === 'base64' && x.content.length > 100, x && x.filename);
  } finally {
    for (const t of TABLES) await R.MODELS[t].destroy({ where: { id: { [Op.gt]: mark[t] } } });
    await sequelize.close();
  }
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('SCRIPT ERROR', e.stack || e.message); process.exit(1); });
