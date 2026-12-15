// What a fresh Odoo 15 database holds before an instance's own masters are
// loaded: one company, currencies, the standard account types, the generic
// chart of accounts (l10n_generic_coa) with its journals, a 15% sales and
// purchase tax and the common payment terms. Seeded only into an instance
// whose accounting is clone records and that has no <prefix>-masters.json
// yet; seed.js replaces these rows when the extracted masters arrive.
// ponytail: no exchange rates (none are invented); charges carry their own
// conversion rate, other foreign amounts post at 1 until rates are entered.
const R = require('./registry');

const COMPANY = 1;
const ACC = {};
const accounts = [
  ['101000', 'Current Assets', 5], ['101401', 'Bank', 3], ['101402', 'Bank Suspense Account', 5], ['101403', 'Outstanding Receipts', 5, true],
  ['101404', 'Outstanding Payments', 5, true], ['101501', 'Cash', 3], ['101701', 'Liquidity Transfer', 5, true], ['121000', 'Account Receivable', 1, true],
  ['131000', 'Tax Paid', 5], ['132000', 'Tax Receivable', 5], ['141000', 'Prepayments', 7], ['151000', 'Fixed Asset', 8], ['191000', 'Non-current assets', 6],
  ['201000', 'Current Liabilities', 9], ['211000', 'Account Payable', 2, true], ['251000', 'Tax Received', 9], ['252000', 'Tax Payable', 9],
  ['291000', 'Non-current Liabilities', 10], ['301000', 'Capital', 11], ['302000', 'Dividends', 11], ['400000', 'Product Sales', 14],
  ['441000', 'Foreign Exchange Gain', 13], ['442000', 'Cash Difference Gain', 13], ['450000', 'Other Income', 13], ['500000', 'Cost of Goods Sold', 17],
  ['600000', 'Expenses', 16], ['641000', 'Foreign Exchange Loss', 16], ['642000', 'Cash Difference Loss', 16], ['999999', 'Undistributed Profits/Losses', 12],
];
const TYPES = [
  ['Receivable', 'receivable', 'asset', true], ['Payable', 'payable', 'liability', true], ['Bank and Cash', 'liquidity', 'asset', true],
  ['Credit Card', 'liquidity', 'liability', true], ['Current Assets', 'other', 'asset', true], ['Non-current Assets', 'other', 'asset', true],
  ['Prepayments', 'other', 'asset', true], ['Fixed Assets', 'other', 'asset', true], ['Current Liabilities', 'other', 'liability', true],
  ['Non-current Liabilities', 'other', 'liability', true], ['Equity', 'other', 'equity', true], ['Current Year Earnings', 'other', 'equity', true],
  ['Other Income', 'other', 'income', false], ['Income', 'other', 'income', false], ['Depreciation', 'other', 'expense', false],
  ['Expenses', 'other', 'expense', false], ['Cost of Revenue', 'other', 'expense', false], ['Off-Balance Sheet', 'other', 'off_balance', false],
];
accounts.forEach(([code], i) => { ACC[code] = String(i + 1); });

const data = () => ({
  'res.currency': [
    ['USD', '$', 'before', 'Dollars'], ['EUR', '€', 'after', 'Euros'], ['AED', 'AED', 'after', 'Dirham'], ['GBP', '£', 'before', 'Pounds'],
    ['INR', '₹', 'before', 'Rupees'], ['SGD', '$', 'before', 'Dollars'], ['CNY', '¥', 'before', 'Yuan'], ['SAR', 'SR', 'after', 'Riyals'],
  ].map(([name, symbol, position, unit], i) => ({ id: i + 1, name, symbol, position, currency_unit_label: unit, rounding: 0.01, decimal_places: 2, active: true })),
  'res.company': [{
    id: COMPANY, name: 'DP World Event Logistics', currency_id: '1', sequence: 10,
    account_journal_payment_debit_account_id: ACC['101403'], account_journal_payment_credit_account_id: ACC['101404'], account_journal_suspense_account_id: ACC['101402'],
    income_currency_exchange_account_id: ACC['441000'], expense_currency_exchange_account_id: ACC['641000'], transfer_account_id: ACC['101701'], currency_exchange_journal_id: '4',
  }],
  'account.account.type': TYPES.map(([name, type, group, initial], i) => ({ id: i + 1, name, type, internal_group: group, include_initial_balance: initial })),
  'account.account': accounts.map(([code, name, type, reconcile], i) => ({
    id: i + 1, code, name, user_type_id: String(type), internal_type: TYPES[type - 1][1], internal_group: TYPES[type - 1][2],
    reconcile: !!reconcile || [1, 2].includes(type), deprecated: false, company_id: String(COMPANY), currency_id: null,
  })),
  'account.journal': [
    [1, 'Customer Invoices', 'INV', 'sale', '400000', 5], [2, 'Vendor Bills', 'BILL', 'purchase', '600000', 6], [3, 'Miscellaneous Operations', 'MISC', 'general', null, 9],
    [4, 'Exchange Difference', 'EXCH', 'general', null, 9], [5, 'Bank', 'BNK1', 'bank', '101401', 10], [6, 'Cash', 'CSH1', 'cash', '101501', 10],
  ].map(([id, name, code, type, acc, seq]) => ({
    id, name, code, type, sequence: seq, default_account_id: acc ? ACC[acc] : null, suspense_account_id: ['bank', 'cash'].includes(type) ? ACC['101402'] : null,
    refund_sequence: ['sale', 'purchase'].includes(type), active: true, company_id: String(COMPANY), invoice_reference_type: 'invoice', invoice_reference_model: 'odoo',
    show_on_dashboard: true,
  })),
  'account.tax.group': [{ id: 1, name: 'Tax 15%', sequence: 10 }],
  'account.tax': [[1, 'sale', '251000'], [2, 'purchase', '131000']].map(([id, use]) => ({
    id, name: '15%', description: '15%', type_tax_use: use, amount_type: 'percent', amount: 15, price_include: false, include_base_amount: false, active: true, sequence: 1, tax_group_id: '1', company_id: String(COMPANY),
  })),
  'account.tax.repartition.line': [[1, '251000'], [2, '131000']].flatMap(([tax, acc], t) => ['invoice_tax_id', 'refund_tax_id'].flatMap((key, k) => [
    { id: t * 4 + k * 2 + 1, factor_percent: 100, repartition_type: 'base', [key]: String(tax), sequence: 1, company_id: String(COMPANY) },
    { id: t * 4 + k * 2 + 2, factor_percent: 100, repartition_type: 'tax', account_id: ACC[acc], [key]: String(tax), sequence: 2, company_id: String(COMPANY) },
  ])),
  'account.payment.term': [[1, 'Immediate Payment', 0], [2, '15 Days', 15], [3, '30 Days', 30], [4, '45 Days', 45], [5, '60 Days', 60]].map(([id, name]) => ({ id, name, active: true, sequence: id, company_id: String(COMPANY) })),
  'account.payment.term.line': [0, 15, 30, 45, 60].map((days, i) => ({ id: i + 1, payment_id: String(i + 1), value: 'balance', days, option: 'day_after_invoice_date', sequence: 500 })),
  'uom.category': ['Unit', 'Weight', 'Working Time', 'Length / Distance', 'Volume'].map((name, i) => ({ id: i + 1, name })),
  'uom.uom': [
    ['Units', 1, 1, 'reference'], ['Dozens', 1, 1 / 12, 'bigger'], ['kg', 2, 1, 'reference'], ['g', 2, 1000, 'smaller'], ['t', 2, 0.001, 'bigger'],
    ['lb', 2, 2.20462, 'smaller'], ['Hours', 3, 8, 'smaller'], ['Days', 3, 1, 'reference'], ['m', 4, 1, 'reference'], ['km', 4, 0.001, 'bigger'],
    ['cm', 4, 100, 'smaller'], ['L', 5, 1, 'reference'], ['m³', 5, 0.001, 'bigger'],
  ].map(([name, cat, factor, type], i) => ({ id: i + 1, name, category_id: String(cat), factor, rounding: 0.01, uom_type: type, active: true })),
  'product.category': [{ id: 1, name: 'All', complete_name: 'All' }, { id: 2, name: 'Saleable', complete_name: 'All / Saleable', parent_id: '1' }],
});

const MARK = { model: '_starter' };

/** Seed the starter set into its empty tables; returns the models seeded. */
const seed = async () => {
  if (!R.isOwn('account.move')) return [];
  const done = [];
  for (const [m, rows] of Object.entries(data())) {
    const Model = R.MODELS[m];
    if (!Model || await Model.count()) continue;
    const cols = Model.rawAttributes;
    await Model.bulkCreate(rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => cols[k]))), { validate: false });
    done.push(m);
  }
  if (!done.length) return done;
  const row = await R.OgRef.findOne({ where: MARK });
  const prev = row ? ((typeof row.data === 'string' ? JSON.parse(row.data) : row.data) || {}).models || [] : [];
  if (row) await row.update({ data: { models: [...new Set([...prev, ...done])] } });
  else await R.OgRef.create({ ...MARK, ref_id: '1', name: 'Odoo 15 starter data', data: { models: done } });
  return done;
};

/** Drop the starter rows so the instance's extracted masters can load. */
const clear = async () => {
  const row = await R.OgRef.findOne({ where: MARK });
  if (!row) return [];
  const { models = [] } = typeof row.data === 'string' ? JSON.parse(row.data) : (row.data || {});
  for (const m of models) if (R.MODELS[m]) await R.MODELS[m].destroy({ where: {}, truncate: true });
  await row.destroy();
  return models;
};

module.exports = { seed, clear, data };
