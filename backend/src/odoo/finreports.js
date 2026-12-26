// The client-action screens of the CargoFlo clone: accounting reports
// (General Ledger, Trial Balance, Profit & Loss, Balance Sheet, Partner
// Ledger, Aged Receivable/Payable, Tax Report, customer/vendor statements,
// Depreciation Schedule) computed from the clone's journal items, and the
// operations dashboards computed from its shipments and quotes.
// ponytail: layouts follow Odoo 15's account reports; the instance's own
// report templates were not reachable when this was written (staging 500s).
const { AsyncLocalStorage } = require('async_hooks');
const { Op } = require('sequelize');
const R = require('./registry');
const { MENU_REPORTS } = require('./methods');

const M = (m) => R.MODELS[m];
const num = (v) => Number(v) || 0;
const r2 = (x) => Math.round(num(x) * 100) / 100;
const today = () => require('./orm').today();
const orm = () => require('./orm');

// Menu path -> report kind.
Object.assign(MENU_REPORTS, {
  'Accounting/Reporting/Audit Reports/General Ledger': 'general_ledger',
  'Accounting/Reporting/Audit Reports/Trial Balance': 'trial_balance',
  'Accounting/Reporting/Audit Reports/Tax Report': 'tax_report',
  'Accounting/Reporting/Finance Reports/Profit & Loss': 'profit_loss',
  'Accounting/Reporting/Finance Reports/Balance Sheet': 'balance_sheet',
  'Accounting/Reporting/Partner Reports/Partner Ledger': 'partner_ledger',
  'Accounting/Reporting/Partner Reports/Aged Receivable': 'aged_receivable',
  'Accounting/Reporting/Partner Reports/Aged Payable': 'aged_payable',
  'Accounting/Reporting/Partner Reports/Customer Statement': 'customer_statement',
  'Accounting/Reporting/Partner Reports/Vendor Statement': 'vendor_statement',
  'Accounting/Reporting/Partner Reports/Outstanding Customer Statement': 'outstanding_customer',
  'Accounting/Reporting/Partner Reports/Outstanding Vendor Statement': 'outstanding_vendor',
  'Accounting/Reporting/Management/Depreciation Schedule': 'depreciation_schedule',
  'Dashboard/Onboarding Dashboard': 'onboarding_dashboard',
  'Dashboard/Quote Dashboard': 'quote_dashboard',
  'Dashboard/Shipment Dashboard': 'shipment_dashboard',
  'Dashboard/Carrier Booking Dashboard': 'carrier_booking_dashboard',
  'Sales & CRM/Sales Strategy/Dashboard': 'sales_dashboard',
  'Operations/Reporting/Sales Report by Customer': 'sales_by_customer',
  'Operations/Reporting/Sales Report by Shipping Lines': 'sales_by_carrier',
  'Operations/Reporting/Custom Duty Report': 'custom_duty',
});

// ── Data ─────────────────────────────────────────────────────────────────────
const accounts = async () => new Map((await M('account.account').findAll({ raw: true })).map((a) => [String(a.id), a]));
const accountTypes = async () => new Map((await M('account.account.type').findAll({ raw: true })).map((t) => [String(t.id), t]));
const groupOf = (a, types) => a.internal_group || (types.get(String(a.user_type_id)) || {}).internal_group || 'off_balance';

// The company, partner, account group and currency a report was asked for;
// every report reads its journal items through lines(), so they hold for all.
const SCOPE = new AsyncLocalStorage();
const lines = async ({ from, to, posted = true, extra = {} }) => {
  const q = SCOPE.getStore() || {};
  const where = { parent_state: posted ? 'posted' : { [Op.in]: ['posted', 'draft', 'sent'] }, display_type: { [Op.is]: null }, ...extra };
  if (from || to) where.date = { ...(from ? { [Op.gte]: from } : {}), ...(to ? { [Op.lte]: to } : {}) };
  if (q.company_id) where.company_id = String(q.company_id);
  if (q.partner_id) where.partner_id = String(q.partner_id);
  if (q.account_group && !where.account_id) where.account_id = { [Op.in]: (await M('account.account').findAll({ where: { user_type_id: String(q.account_group) }, attributes: ['id'], raw: true })).map((a) => String(a.id)) };
  const out = await M('account.move.line').findAll({ where, order: [['date', 'ASC'], ['id', 'ASC']], raw: true });
  return q.currency_id ? inCurrency(out, String(q.currency_id)) : out;
};
/** Items valued in one currency: their own amount when booked in it, the
 *  company amount at the rate of the entry's date otherwise. */
const inCurrency = async (ls, cur) => {
  const { toCompany, companyCurrency } = require('./accounting');
  const rates = new Map();
  const compCur = new Map();
  for (const l of ls) {
    if (String(l.currency_id) === cur) {
      const a = num(l.amount_currency);
      Object.assign(l, { balance: a, debit: a > 0 ? a : 0, credit: a < 0 ? -a : 0, amount_residual: num(l.amount_residual_currency) });
      continue;
    }
    const co = String(l.company_id || '');
    if (!compCur.has(co)) compCur.set(co, await companyCurrency(l.company_id));
    const key = `${co}|${l.date}`;
    if (!rates.has(key)) rates.set(key, await toCompany(cur, l.date, compCur.get(co), l.company_id));
    for (const k of ['balance', 'debit', 'credit', 'amount_residual']) l[k] = num(l[k]) / rates.get(key);
  }
  return ls;
};
const partnerNames = async (ids) => new Map((await orm().nameGet('res.partner', [...new Set(ids.filter(Boolean))])).map(([id, n]) => [String(id), n]));
const acctLabel = (a) => (a ? `${a.code || ''} ${a.name || ''}`.trim() : 'Undefined');
const sumBy = (ls, k) => r2(ls.reduce((s, l) => s + num(l[k]), 0));
const yearStart = (d) => `${String(d).slice(0, 4)}-01-01`;

const money = (label) => ({ label, type: 'money' });
const text = (label) => ({ label, type: 'text' });

// ── Accounting reports ───────────────────────────────────────────────────────
const generalLedger = async ({ from, to, posted }) => {
  const accs = await accounts();
  const types = await accountTypes();
  const all = await lines({ to, posted });
  const fy = yearStart(from || to);
  const partners = await partnerNames(all.map((l) => l.partner_id));
  const byAcc = new Map();
  for (const l of all) {
    const a = accs.get(String(l.account_id));
    const keepsOpening = ['asset', 'liability', 'equity'].includes(groupOf(a || {}, types));
    const before = from && l.date < from;
    if (before && !keepsOpening && l.date < fy) continue;
    const e = byAcc.get(String(l.account_id)) || { a, init: [], period: [] };
    (before ? e.init : e.period).push(l);
    byAcc.set(String(l.account_id), e);
  }
  const rows = [];
  let td = 0; let tc = 0;
  for (const e of [...byAcc.values()].sort((x, y) => String((x.a || {}).code).localeCompare(String((y.a || {}).code)))) {
    const ib = r2(sumBy(e.init, 'debit') - sumBy(e.init, 'credit'));
    let run = ib;
    const children = [{ cells: ['Initial Balance', '', '', ib > 0 ? ib : 0, ib < 0 ? -ib : 0, ib], italic: true }];
    for (const l of e.period) {
      run = r2(run + num(l.debit) - num(l.credit));
      children.push({ cells: [l.date, [l.move_name, l.name || l.ref].filter(Boolean).join(' - '), partners.get(String(l.partner_id)) || '', num(l.debit), num(l.credit), run], move_id: Number(l.move_id) });
    }
    const d = r2(sumBy(e.init, 'debit') + sumBy(e.period, 'debit'));
    const c = r2(sumBy(e.init, 'credit') + sumBy(e.period, 'credit'));
    td += d; tc += c;
    rows.push({ cells: [acctLabel(e.a), '', '', d, c, r2(d - c)], bold: true, children });
  }
  rows.push({ cells: ['Total', '', '', r2(td), r2(tc), r2(td - tc)], bold: true, total: true });
  return { title: 'General Ledger', columns: [text(''), text('Communication'), text('Partner'), money('Debit'), money('Credit'), money('Balance')], rows };
};

const trialBalance = async ({ from, to, posted }) => {
  const accs = await accounts();
  const types = await accountTypes();
  const all = await lines({ to, posted });
  const fy = yearStart(from || to);
  const byAcc = new Map();
  for (const l of all) {
    const a = accs.get(String(l.account_id)) || {};
    const before = from && l.date < from;
    if (before && !['asset', 'liability', 'equity'].includes(groupOf(a, types)) && l.date < fy) continue;
    const e = byAcc.get(String(l.account_id)) || { a, id: 0, ic: 0, pd: 0, pc: 0 };
    if (before) { e.id += num(l.debit); e.ic += num(l.credit); } else { e.pd += num(l.debit); e.pc += num(l.credit); }
    byAcc.set(String(l.account_id), e);
  }
  const rows = [];
  const t = [0, 0, 0, 0, 0, 0];
  for (const e of [...byAcc.values()].sort((x, y) => String(x.a.code).localeCompare(String(y.a.code)))) {
    const ib = e.id - e.ic;
    const eb = ib + e.pd - e.pc;
    const cells = [ib > 0 ? ib : 0, ib < 0 ? -ib : 0, e.pd, e.pc, eb > 0 ? eb : 0, eb < 0 ? -eb : 0].map(r2);
    cells.forEach((v, i) => { t[i] += v; });
    rows.push({ cells: [acctLabel(e.a), ...cells] });
  }
  rows.push({ cells: ['Total', ...t.map(r2)], bold: true, total: true });
  return {
    title: 'Trial Balance',
    columns: [text('Account'), money('Initial Balance Debit'), money('Initial Balance Credit'), money(`${from || 'Start'} - ${to} Debit`), money('Credit'), money('End Balance Debit'), money('End Balance Credit')],
    rows,
  };
};

// Accounts of some internal groups, by account type, signed for display.
const sectionRows = async (groups, ls, sign) => {
  const accs = await accounts();
  const types = await accountTypes();
  const byType = new Map();
  for (const l of ls) {
    const a = accs.get(String(l.account_id)) || {};
    if (!groups.includes(groupOf(a, types))) continue;
    const t = types.get(String(a.user_type_id));
    const key = t ? t.name : 'Other';
    const e = byType.get(key) || new Map();
    e.set(String(l.account_id), r2((e.get(String(l.account_id)) || 0) + sign * (num(l.debit) - num(l.credit))));
    byType.set(key, e);
  }
  let total = 0;
  const rows = [...byType.entries()].map(([name, m]) => {
    const sub = r2([...m.values()].reduce((s, v) => s + v, 0));
    total += sub;
    return { cells: [name, sub], bold: true, children: [...m.entries()].map(([aid, v]) => ({ cells: [acctLabel(accs.get(aid)), v] })) };
  });
  return { rows, total: r2(total) };
};

const profitLoss = async ({ from, to, posted }) => {
  const ls = await lines({ from: from || yearStart(to), to, posted });
  const inc = await sectionRows(['income'], ls, -1);
  const exp = await sectionRows(['expense'], ls, 1);
  return {
    title: 'Profit and Loss',
    columns: [text(''), money('Balance')],
    rows: [
      { cells: ['Income', inc.total], bold: true, children: inc.rows },
      { cells: ['Expenses', exp.total], bold: true, children: exp.rows },
      { cells: ['Net Profit', r2(inc.total - exp.total)], bold: true, total: true },
    ],
  };
};

const balanceSheet = async ({ to, posted }) => {
  const all = await lines({ to, posted });
  const fy = yearStart(to);
  const assets = await sectionRows(['asset'], all, 1);
  const liab = await sectionRows(['liability'], all, -1);
  const eq = await sectionRows(['equity'], all, -1);
  const cur = await sectionRows(['income', 'expense'], all.filter((l) => l.date >= fy), -1);
  const prev = await sectionRows(['income', 'expense'], all.filter((l) => l.date < fy), -1);
  const equity = r2(eq.total + cur.total + prev.total);
  return {
    title: 'Balance Sheet',
    columns: [text(''), money('Balance')],
    rows: [
      { cells: ['ASSETS', assets.total], bold: true, children: assets.rows },
      { cells: ['LIABILITIES', liab.total], bold: true, children: liab.rows },
      { cells: ['EQUITY', equity], bold: true, children: [...eq.rows, { cells: ['Current Year Unallocated Earnings', cur.total] }, { cells: ['Previous Years Unallocated Earnings', prev.total] }] },
      { cells: ['LIABILITIES + EQUITY', r2(liab.total + equity)], bold: true, total: true },
    ],
  };
};

const partnerAccounts = async (kind) => {
  const types = kind === 'receivable' ? ['receivable'] : kind === 'payable' ? ['payable'] : ['receivable', 'payable'];
  return (await M('account.account').findAll({ where: { internal_type: { [Op.in]: types } }, attributes: ['id'], raw: true })).map((a) => String(a.id));
};

const partnerLedger = async ({ from, to, posted, kind = 'both' }) => {
  const accIds = await partnerAccounts(kind);
  const all = (await lines({ to, posted, extra: { account_id: { [Op.in]: accIds } } })).filter((l) => l.partner_id);
  const names = await partnerNames(all.map((l) => l.partner_id));
  const accs = await accounts();
  const byP = new Map();
  for (const l of all) { const e = byP.get(String(l.partner_id)) || []; e.push(l); byP.set(String(l.partner_id), e); }
  const rows = [];
  let tot = [0, 0];
  for (const [pid, ls] of [...byP.entries()].sort((a, b) => String(names.get(a[0])).localeCompare(String(names.get(b[0]))))) {
    const init = from ? ls.filter((l) => l.date < from) : [];
    const per = from ? ls.filter((l) => l.date >= from) : ls;
    let run = r2(sumBy(init, 'debit') - sumBy(init, 'credit'));
    const children = [{ cells: ['Initial Balance', '', '', '', '', run > 0 ? run : 0, run < 0 ? -run : 0, run], italic: true }];
    for (const l of per) {
      run = r2(run + num(l.debit) - num(l.credit));
      children.push({ cells: [l.date, l.move_name || '', acctLabel(accs.get(String(l.account_id))), l.name || l.ref || '', l.date_maturity || '', num(l.debit), num(l.credit), run], move_id: Number(l.move_id) });
    }
    const d = sumBy(ls, 'debit'); const c = sumBy(ls, 'credit');
    tot = [tot[0] + d, tot[1] + c];
    rows.push({ cells: [names.get(pid) || pid, '', '', '', '', d, c, r2(d - c)], bold: true, children });
  }
  rows.push({ cells: ['Total', '', '', '', '', r2(tot[0]), r2(tot[1]), r2(tot[0] - tot[1])], bold: true, total: true });
  return { title: 'Partner Ledger', columns: [text(''), text('Entry'), text('Account'), text('Ref'), text('Due Date'), money('Debit'), money('Credit'), money('Balance')], rows };
};

const BUCKETS = ['Not due', '1-30', '31-60', '61-90', '91-120', 'Older'];
const bucketOf = (due, asOf) => {
  const days = Math.floor((new Date(`${asOf}T00:00:00Z`) - new Date(`${due || asOf}T00:00:00Z`)) / 86400000);
  if (days <= 0) return 0;
  return days <= 30 ? 1 : days <= 60 ? 2 : days <= 90 ? 3 : days <= 120 ? 4 : 5;
};
const aged = async ({ to, posted, kind }) => {
  const accIds = await partnerAccounts(kind);
  const sign = kind === 'receivable' ? 1 : -1;
  const open = (await lines({ to, posted, extra: { account_id: { [Op.in]: accIds } } })).filter((l) => Math.abs(num(l.amount_residual)) >= 0.005);
  const names = await partnerNames(open.map((l) => l.partner_id));
  const byP = new Map();
  for (const l of open) { const k = String(l.partner_id || ''); const e = byP.get(k) || []; e.push(l); byP.set(k, e); }
  const tot = Array(7).fill(0);
  const rows = [];
  for (const [pid, ls] of byP) {
    const b = Array(7).fill(0);
    const children = ls.map((l) => {
      const cells = Array(7).fill(0);
      const i = bucketOf(l.date_maturity, to);
      cells[i] = r2(sign * num(l.amount_residual)); cells[6] = cells[i];
      b[i] += cells[i]; b[6] += cells[i];
      return { cells: [`${l.move_name || ''}${l.date_maturity ? ` (due ${l.date_maturity})` : ''}`, ...cells], move_id: Number(l.move_id) };
    });
    b.forEach((v, i) => { tot[i] += v; });
    rows.push({ cells: [names.get(pid) || (pid ? pid : 'Unknown Partner'), ...b.map(r2)], bold: true, children });
  }
  rows.sort((a, b) => String(a.cells[0]).localeCompare(String(b.cells[0])));
  rows.push({ cells: ['Total', ...tot.map(r2)], bold: true, total: true });
  return { title: kind === 'receivable' ? 'Aged Receivable' : 'Aged Payable', columns: [text('Partner'), ...BUCKETS.map(money), money('Total')], rows };
};

const taxReport = async ({ from, to, posted }) => {
  const ls = (await lines({ from, to, posted })).filter((l) => l.tax_line_id);
  const taxes = new Map((await M('account.tax').findAll({ raw: true })).map((t) => [String(t.id), t]));
  const sections = { sale: new Map(), purchase: new Map() };
  for (const l of ls) {
    const t = taxes.get(String(l.tax_line_id)) || { name: 'Tax', type_tax_use: 'sale' };
    const sec = sections[t.type_tax_use === 'purchase' ? 'purchase' : 'sale'];
    const sign = t.type_tax_use === 'purchase' ? 1 : -1;
    const e = sec.get(String(l.tax_line_id)) || { name: t.name, base: 0, tax: 0 };
    e.base = r2(e.base + sign * Math.sign(num(l.balance) || 1) * Math.abs(num(l.tax_base_amount)) * Math.sign(sign * num(l.balance) || 1));
    e.tax = r2(e.tax + sign * num(l.balance));
    sec.set(String(l.tax_line_id), e);
  }
  const block = (label, m) => {
    const ch = [...m.values()].map((e) => ({ cells: [e.name, e.base, e.tax] }));
    return { cells: [label, r2(ch.reduce((s, c) => s + c.cells[1], 0)), r2(ch.reduce((s, c) => s + c.cells[2], 0))], bold: true, children: ch };
  };
  return { title: 'Tax Report', columns: [text(''), money('NET'), money('TAX')], rows: [block('Sales', sections.sale), block('Purchases', sections.purchase)] };
};

const statement = async ({ from, to, posted, kind, outstanding }) => {
  const accIds = await partnerAccounts(kind);
  const sign = kind === 'receivable' ? 1 : -1;
  let ls = (await lines({ from: outstanding ? null : from, to, posted, extra: { account_id: { [Op.in]: accIds } } })).filter((l) => l.partner_id);
  if (outstanding) ls = ls.filter((l) => Math.abs(num(l.amount_residual)) >= 0.005);
  const names = await partnerNames(ls.map((l) => l.partner_id));
  const byP = new Map();
  for (const l of ls) { const e = byP.get(String(l.partner_id)) || []; e.push(l); byP.set(String(l.partner_id), e); }
  const rows = [];
  for (const [pid, pl] of byP) {
    let run = 0;
    const children = pl.map((l) => {
      const amt = r2(sign * (outstanding ? num(l.amount_residual) : num(l.balance)));
      run = r2(run + amt);
      return { cells: [l.date, l.move_name || '', l.name || l.ref || '', l.date_maturity || '', amt, run], move_id: Number(l.move_id) };
    });
    rows.push({ cells: [names.get(pid) || pid, '', '', '', '', run], bold: true, children });
  }
  rows.sort((a, b) => String(a.cells[0]).localeCompare(String(b.cells[0])));
  const label = `${outstanding ? 'Outstanding ' : ''}${kind === 'receivable' ? 'Customer' : 'Vendor'} Statement`;
  return { title: label, columns: [text('Date'), text('Reference'), text('Description'), text('Due Date'), money(outstanding ? 'Open Amount' : 'Amount'), money('Balance')], rows };
};

const depreciation = async ({ to }) => {
  if (!M('account.asset')) return { title: 'Depreciation Schedule', columns: [], rows: [] };
  const assets = await M('account.asset').findAll({ where: { asset_type: 'asset', state: { [Op.in]: ['running', 'close', 'draft'] }, acquisition_date: { [Op.lte]: to } }, raw: true });
  const rows = assets.map((a) => {
    const orig = num(a.original_value);
    const book = a.book_value === null ? orig : num(a.book_value);
    return { cells: [a.name || '', a.acquisition_date || '', a.state || '', r2(orig), r2(orig - book), r2(book)] };
  });
  const t = rows.reduce((s, r) => [s[0] + r.cells[3], s[1] + r.cells[4], s[2] + r.cells[5]], [0, 0, 0]);
  rows.push({ cells: ['Total', '', '', ...t.map(r2)], bold: true, total: true });
  return { title: 'Depreciation Schedule', columns: [text('Asset'), text('Acquisition Date'), text('Status'), money('Original Value'), money('Depreciation'), money('Book Value')], rows };
};

// ── Dashboards ───────────────────────────────────────────────────────────────
// `range` is null (all time) or [from, to]. A row's `open` is the list its View
// button opens: { model, domain, name } or one record { model, res_id }.
const int = (label) => ({ label, type: 'int' });
const selLabel = (m, f, v) => ((R.fieldsOf(m)[f] || {}).selection || []).find(([k]) => k === v)?.[1] || v || 'Undefined';
const rangeWhere = (field, range) => (field && range ? { [field]: { [Op.between]: [range[0], `${range[1]} 23:59:59`] } } : {});
const rangeDomain = (field, range) => (field && range ? [[field, '>=', range[0]], [field, '<=', range[1]]] : []);
const keyOf = (f, v) => (v === null || v === undefined || v === '' ? false : (f.type === 'many2one' && /^\d+$/.test(String(v)) ? Number(v) : v));
const countBy = async (m, field, date, range) => {
  if (!M(m) || !R.fieldsOf(m)[field]) return [];
  const rows = await M(m).findAll({ where: rangeWhere(date, range), attributes: [field, [M(m).sequelize.fn('COUNT', '*'), 'n']], group: [field], raw: true });
  const f = R.fieldsOf(m)[field];
  const names = f.type === 'many2one' ? new Map((await orm().nameGet(f.relation, rows.map((r) => r[field]))).map(([id, n]) => [String(id), n])) : null;
  return rows.map((r) => {
    const label = names ? (names.get(String(r[field])) || 'Undefined') : selLabel(m, field, r[field]);
    return { cells: [label, Number(r.n)], open: { model: m, name: label, domain: [[field, '=', keyOf(f, r[field])], ...rangeDomain(date, range)] } };
  }).sort((a, b) => b.cells[1] - a.cells[1]);
};
/** The five largest named groups (records without a value are left out). */
const topFive = async (...a) => (await countBy(...a)).filter((r) => r.open.domain[0][2] !== false).slice(0, 5);
const byMonth = async (m, field, range) => {
  if (!M(m) || !R.fieldsOf(m)[field]) return [];
  const S = M(m).sequelize;
  const rows = await M(m).findAll({ attributes: [[S.fn('DATE_FORMAT', S.col(field), '%Y-%m'), 'mon'], [S.fn('COUNT', '*'), 'n']], where: { [field]: { [Op.ne]: null }, ...rangeWhere(field, range) }, group: ['mon'], order: [[S.literal('mon'), 'DESC']], limit: 12, raw: true });
  return rows.map((r) => ({ cells: [r.mon, Number(r.n)] }));
};
const sumsBy = async (m, field, cols, date, range) => {
  if (!M(m) || !R.fieldsOf(m)[field]) return [];
  const S = M(m).sequelize;
  const present = cols.filter((c) => R.fieldsOf(m)[c] && R.fieldsOf(m)[c].store !== false);
  const rows = await M(m).findAll({ where: rangeWhere(date, range), attributes: [field, [S.fn('COUNT', '*'), 'n'], ...present.map((c) => [S.fn('SUM', S.col(c)), c])], group: [field], raw: true });
  const f = R.fieldsOf(m)[field];
  const names = new Map((await orm().nameGet(f.relation, rows.map((r) => r[field]))).map(([id, n]) => [String(id), n]));
  return rows.map((r) => {
    const label = names.get(String(r[field])) || 'Undefined';
    return { cells: [label, Number(r.n), ...present.map((c) => r2(r[c]))], open: { model: m, name: label, domain: [[field, '=', keyOf(f, r[field])], ...rangeDomain(date, range)] } };
  }).sort((a, b) => (b.cells[2] || 0) - (a.cells[2] || 0));
};
const countTable = (title, label, rows) => ({ title, columns: [text(label), int('Count')], rows });
const dashboard = async (title, m, { state = 'state', mode = 'mode_type', date, partner, range = null, kpis = [], extra = [] }) => ({
  title,
  dashboard: true,
  period: !!date,
  kpis: [{ label: 'Total', value: M(m) ? await M(m).count({ where: rangeWhere(date, range) }) : 0 }, ...kpis],
  tables: [
    countTable('By Status', 'Status', await countBy(m, state, date, range)),
    countTable('By Mode', 'Mode', await countBy(m, mode, date, range)),
    ...(date ? [countTable('By Month', 'Month', await byMonth(m, date, range))] : []),
    ...(partner ? [countTable(`By ${(R.fieldsOf(m)[partner] || {}).string || 'Partner'}`, 'Name', await countBy(m, partner, date, range))] : []),
    ...extra,
  ],
});
const PROFIT = ['estimated_revenue', 'estimated_cost', 'estimated_margin', 'received_revenue', 'paid_cost'];
const profitTable = async (m, field, title, range) => ({ title, columns: [text('Name'), int('Shipments'), ...PROFIT.filter((c) => R.fieldsOf(m)[c]).map((c) => money(R.fieldsOf(m)[c].string))], rows: await sumsBy(m, field, PROFIT, 'shipment_date', range) });
const HM = 'freight.house.shipment';
const MM = 'freight.master.shipment';
const QM = 'shipment.quote';
const pct = (part, whole) => (num(whole) ? r2((num(part) / num(whole)) * 100) : 0);

// Origin -> destination of the quotes: the UN location, else the port.
const tradeLanes = async (range) => {
  const qs = await M(QM).findAll({ where: rangeWhere('date', range), attributes: ['id', 'origin_un_location_id', 'port_of_loading_id', 'destination_un_location_id', 'port_of_discharge_id'], raw: true });
  const ends = (q) => [['origin_un_location_id', 'port_of_loading_id'], ['destination_un_location_id', 'port_of_discharge_id']].map((pair) => pair.find((k) => q[k]));
  const lanes = new Map();
  for (const q of qs) {
    const [a, b] = ends(q);
    if (!a || !b) continue;
    const key = `${a}:${q[a]}>${b}:${q[b]}`;
    if (!lanes.has(key)) lanes.set(key, { a: [a, q[a]], b: [b, q[b]], n: 0 });
    lanes.get(key).n += 1;
  }
  const out = [];
  for (const l of [...lanes.values()].sort((x, y) => y.n - x.n).slice(0, 5)) {
    const names = [];
    for (const [k, id] of [l.a, l.b]) { const [x] = await orm().nameGet(R.fieldsOf(QM)[k].relation, [Number(id)]); names.push(x ? x[1] : id); }
    out.push({ cells: [names.join(' → '), l.n], open: { model: QM, name: names.join(' → '), domain: [[l.a[0], '=', Number(l.a[1])], [l.b[0], '=', Number(l.b[1])], ...rangeDomain('date', range)] } });
  }
  return out;
};
const shipmentKpis = async (range) => {
  const S = M(HM).sequelize;
  const sums = ['teu_total', 'estimated_revenue', 'estimated_cost', 'estimated_margin'];
  const where = rangeWhere('shipment_date', range);
  const t = await M(HM).findOne({ where, attributes: [...sums.map((c) => [S.fn('SUM', S.col(c)), c]), [S.fn('COUNT', S.fn('DISTINCT', S.col('shipping_line_id'))), 'carriers']], raw: true });
  // Volumes in cubic metres, whatever unit each shipment is kept in.
  const uoms = await M('uom.uom').findAll({ raw: true });
  const m3 = uoms.find((u) => u.name === 'm³');
  const factor = new Map(uoms.map((u) => [String(u.id), num(u.factor)]));
  const vols = await M(HM).findAll({ where, attributes: ['volume_unit_uom_id', [S.fn('SUM', S.col('volume_unit')), 'v']], group: ['volume_unit_uom_id'], raw: true });
  const volume = vols.reduce((s, x) => s + num(x.v) * (m3 && factor.get(String(x.volume_unit_uom_id)) ? num(m3.factor) / factor.get(String(x.volume_unit_uom_id)) : 1), 0);
  return [
    { label: 'TEU', value: r2(t.teu_total) }, { label: 'Carriers', value: num(t.carriers) }, { label: 'Volume (m³)', value: Math.round(volume * 1000) / 1000 },
    { label: 'Revenue', value: r2(t.estimated_revenue), type: 'money' }, { label: 'Cost', value: r2(t.estimated_cost), type: 'money' }, { label: 'Margin', value: r2(t.estimated_margin), type: 'money' },
    { label: 'Margin %', value: pct(t.estimated_margin, t.estimated_revenue), type: 'percent' },
  ];
};
// Bookings per transporter named on their routes.
const transporters = async (range) => {
  const RT = 'freight.master.shipment.route';
  const by = new Map();
  for (const r of await M(RT).findAll({ where: { transporter_name: { [Op.and]: [{ [Op.ne]: null }, { [Op.ne]: '' }] } }, attributes: ['transporter_name', 'shipment_id'], raw: true })) by.set(r.transporter_name, (by.get(r.transporter_name) || new Set()).add(Number(r.shipment_id)));
  const inPeriod = range ? new Set((await M(MM).findAll({ where: rangeWhere('shipment_date', range), attributes: ['id'], raw: true })).map((x) => x.id)) : null;
  return [...by].map(([name, ids]) => [name, [...ids].filter((i) => !inPeriod || inPeriod.has(i))]).filter(([, ids]) => ids.length)
    .sort((a, b) => b[1].length - a[1].length).slice(0, 5).map(([name, ids]) => ({ cells: [name, ids.length], open: { model: MM, name, domain: [['id', 'in', ids]] } }));
};
// Sales targets against what their agents did, one tab per parameter.
const targetTables = async (range) => {
  const ST = 'crm.sale.target';
  const actualOf = require('./dpw-reports').targetActual;
  if (!M(ST) || !actualOf) return [];
  const day = (v) => String(v).slice(0, 10);
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
  const targets = (await orm().read(ST, await orm().search(ST, []))).filter((t) => t.date_from && t.date_to && (!range || (day(t.date_from) <= range[1] && day(t.date_to) >= range[0])));
  const out = [];
  for (const [key, label] of [['weight', 'Weight'], ['volume', 'Volume'], ['gross_revenue', 'Gross Revenue'], ['gross_margin', 'Gross Margin'], ['teu', 'TEUs'], ['quotation', 'Quotation']]) {
    const rows = [];
    for (const t of targets.filter((x) => x.target_parameter === key)) {
      const full = [day(t.date_from), day(t.date_to)];
      const p = range ? [full[0] > range[0] ? full[0] : range[0], full[1] < range[1] ? full[1] : range[1]] : full;
      // A period that covers part of a target takes that share of it, by days.
      const target = r2(num(t.target_value) * (days(...p) / days(...full)));
      const actual = r2(await actualOf(t, p));
      rows.push({ cells: [t.user_id ? t.user_id[1] : 'All agents', `${p[0]} to ${p[1]}`, target, actual, pct(actual, target)], open: { model: ST, res_id: t.id, name: t.name } });
    }
    out.push({ title: label, tab: 'Target vs Actual', empty: 'No sales target covers this period. Add targets under Sales Strategy.', columns: [text('Agent'), text('Period'), money('Target'), money('Actual'), { label: 'Achieved', type: 'percent' }], rows });
  }
  return out;
};
// Contacts by onboarding step and party category.
const onboardingDashboard = async (range) => {
  const partner = require('./partner');
  const contacts = await partner.onboardingList();
  const cats = [['Customer', 'Customers'], ['Vendor', 'Vendors'], [null, 'Other Contacts']];
  const steps = [['draft', 'Draft'], ['sent', 'Onboarding Sent'], ['received', 'Onboarding Received']];
  const inRange = (c) => c.state === 'draft' || !range || (c.date >= range[0] && c.date <= range[1]);
  const inCat = (c, cat) => (cat ? c.types.includes(cat) : !c.types.includes('Customer') && !c.types.includes('Vendor'));
  const row = (cat, title, [state, label]) => { const ids = contacts.filter((c) => c.state === state && inCat(c, cat) && inRange(c)).map((c) => c.id); return { cells: [label, ids.length], open: { model: 'res.partner', name: `${title} - ${label}`, domain: [['id', 'in', ids]] } }; };
  return {
    title: 'Onboarding Dashboard',
    dashboard: true,
    period: true,
    kpis: steps.map(([state, label]) => ({ label, value: contacts.filter((c) => c.state === state && inRange(c)).length })),
    tables: cats.map(([cat, title]) => countTable(title, 'Status', steps.map((s) => row(cat, title, s)))),
  };
};
// One master job: its houses, then the master's own charges that were not
// passed on to them.
const masterProfitability = async (id) => {
  const m = await M(MM).findByPk(Number(id) || 0, { raw: true });
  if (!m) throw Object.assign(new Error('Master shipment not found'), { statusCode: 404 });
  const houses = await M(HM).findAll({ where: { parent_id: String(m.id) }, order: [['id', 'ASC']], raw: true });
  const names = await partnerNames(houses.map((h) => h.client_id));
  const line = (label, customer, v, open) => ({ cells: [label, customer, r2(v[0]), r2(v[1]), r2(v[0] - v[1]), pct(v[0] - v[1], v[0]), r2(v[2]), r2(v[3]), r2(v[2] - v[3])], ...(open ? { open } : {}) });
  const vals = houses.map((h) => [num(h.estimated_revenue), num(h.estimated_cost), num(h.received_revenue), num(h.paid_cost)]);
  const rows = houses.map((h, i) => line(h.booking_nomination_no || h.name || `#${h.id}`, names.get(String(h.client_id)) || '', vals[i], { model: HM, res_id: h.id }));
  const own = async (side) => {
    const cm = `master.shipment.charge.${side}`;
    const passed = new Set((await M(`house.shipment.charge.${side}`).findAll({ attributes: [`master_shipment_${side}_charge_id`], where: { [`master_shipment_${side}_charge_id`]: { [Op.ne]: null } }, raw: true })).map((x) => String(x[`master_shipment_${side}_charge_id`])));
    return (await M(cm).findAll({ where: { master_shipment_id: String(m.id) }, raw: true })).filter((c) => !passed.has(String(c.id)));
  };
  const [rev, cost] = [await own('revenue'), await own('cost')];
  const sum = (cs, k) => cs.reduce((s, c) => s + num(c[k]), 0);
  if (rev.length || cost.length) { const v = [sum(rev, 'total_amount'), sum(cost, 'total_amount'), num(m.received_revenue), num(m.paid_cost)]; vals.push(v); rows.push(line('Master charges', '', v, { model: MM, res_id: m.id })); }
  const total = vals.reduce((s, v) => s.map((x, i) => x + v[i]), [0, 0, 0, 0]);
  rows.push({ ...line('Total', '', total), bold: true, total: true });
  return { title: `Profitability - ${m.name || `Master #${m.id}`}`, noPeriod: true, empty: 'No house shipment or charge on this master yet.', columns: [text('Shipment'), text('Customer'), money('Estimated Revenue'), money('Estimated Cost'), money('Estimated Margin'), { label: 'Margin %', type: 'percent' }, money('Received Revenue'), money('Paid Cost'), money('Actual Margin')], rows };
};

// Charges whose product the company marks as custom duty, per shipment.
const customDuty = async ({ from, to }) => {
  const c = await M('res.company').findOne({ order: [['id', 'ASC']], raw: true });
  const products = c ? (Array.isArray(c.custom_duty_charge_ids) ? c.custom_duty_charge_ids : JSON.parse(c.custom_duty_charge_ids || '[]')).map(String) : [];
  const cm = 'house.shipment.charge.revenue';
  const charges = products.length && M(cm) ? await M(cm).findAll({ where: { product_id: { [Op.in]: products } }, raw: true }) : [];
  const ships = charges.length ? new Map((await M('freight.house.shipment').findAll({ where: { id: { [Op.in]: [...new Set(charges.map((x) => x.house_shipment_id).filter(Boolean))] } }, raw: true })).map((s) => [String(s.id), s])) : new Map();
  const names = await partnerNames([...ships.values()].map((s) => s.client_id));
  const rows = [];
  let total = 0;
  for (const ch of charges) {
    const s = ships.get(String(ch.house_shipment_id)) || {};
    const d = s.customs_declaration_date || s.shipment_date || '';
    if ((from && d && d < from) || (to && d && d > to)) continue;
    total += num(ch.total_amount);
    rows.push({ cells: [s.name || '', names.get(String(s.client_id)) || '', s.customs_declaration_number || '', d, ch.charge_description || ch.name || '', selLabel(cm, 'status', ch.status), r2(ch.total_amount)] });
  }
  rows.push({ cells: ['Total', '', '', '', '', '', r2(total)], bold: true, total: true });
  return { title: 'Custom Duty Report', columns: [text('Shipment'), text('Customer'), text('Declaration No.'), text('Declaration Date'), text('Charge'), text('Status'), money('Amount')], rows };
};

// ── Entry point ──────────────────────────────────────────────────────────────
const KINDS = {
  general_ledger: { model: 'account.move', run: generalLedger },
  trial_balance: { model: 'account.move', run: trialBalance },
  profit_loss: { model: 'account.move', run: profitLoss },
  balance_sheet: { model: 'account.move', run: balanceSheet },
  tax_report: { model: 'account.move', run: taxReport },
  partner_ledger: { model: 'account.move', run: (o) => partnerLedger(o) },
  aged_receivable: { model: 'account.move', run: (o) => aged({ ...o, kind: 'receivable' }) },
  aged_payable: { model: 'account.move', run: (o) => aged({ ...o, kind: 'payable' }) },
  customer_statement: { model: 'account.move', run: (o) => statement({ ...o, kind: 'receivable' }) },
  vendor_statement: { model: 'account.move', run: (o) => statement({ ...o, kind: 'payable' }) },
  outstanding_customer: { model: 'account.move', run: (o) => statement({ ...o, kind: 'receivable', outstanding: true }) },
  outstanding_vendor: { model: 'account.move', run: (o) => statement({ ...o, kind: 'payable', outstanding: true }) },
  depreciation_schedule: { model: 'account.move', run: depreciation },
  onboarding_dashboard: { model: 'partner.onboarding', run: ({ range }) => onboardingDashboard(range) },
  quote_dashboard: {
    model: QM,
    run: async ({ range }) => dashboard('Quote Dashboard', QM, {
      date: 'date', partner: 'client_id', range, extra: [countTable('Quotations per User', 'User', await countBy(QM, 'user_id', 'date', range)), countTable('Top 5 Trade Lanes', 'Trade Lane', await tradeLanes(range))],
    }),
  },
  shipment_dashboard: { model: HM, run: async ({ range }) => dashboard('Shipment Dashboard', HM, { date: 'shipment_date', partner: 'client_id', range, kpis: await shipmentKpis(range), extra: [await profitTable(HM, 'client_id', 'Profit by Customer', range)] }) },
  carrier_booking_dashboard: {
    model: MM,
    run: async ({ range }) => dashboard('Carrier Booking Dashboard', MM, {
      date: 'shipment_date', partner: 'shipping_line_id', range, extra: [
        countTable('Top 5 Carriers', 'Carrier', await topFive(MM, 'shipping_line_id', 'shipment_date', range)), countTable('Bookings per User', 'User', await countBy(MM, 'user_id', 'shipment_date', range)),
        countTable('Top 5 Vessels', 'Vessel', await topFive(MM, 'vessel_id', 'shipment_date', range)), countTable('Top 5 Transporters', 'Transporter', await transporters(range)),
      ],
    }),
  },
  sales_dashboard: {
    model: 'crm.prospect.opportunity',
    run: async ({ range }) => {
      const d = await dashboard('Dashboard - Target vs Actual', 'crm.prospect.opportunity', { state: 'opportunity_type', date: 'date', partner: 'customer_id', range });
      return { ...d, kpis: [{ ...d.kpis[0], label: 'Opportunities' }], tables: [...await targetTables(range), ...d.tables] };
    },
  },
  master_profitability: { model: MM, run: ({ q }) => masterProfitability(q.res_id) },
  sales_by_customer: { model: HM, run: async ({ range }) => ({ title: 'Sales Report by Customer', dashboard: true, period: true, kpis: [], tables: [await profitTable(HM, 'client_id', 'Customers', range)] }) },
  sales_by_carrier: { model: HM, run: async ({ range }) => ({ title: 'Sales Report by Shipping Lines', dashboard: true, period: true, kpis: [], tables: [await profitTable(HM, 'shipping_line_id', 'Shipping Lines', range)] }) },
  custom_duty: { model: 'freight.house.shipment', run: customDuty },
};

// Accounting reports that can be narrowed, and the choices they offer.
const SCOPED = new Set(['general_ledger', 'trial_balance', 'profit_loss', 'balance_sheet', 'tax_report', 'partner_ledger', 'aged_receivable', 'aged_payable', 'customer_statement', 'vendor_statement', 'outstanding_customer', 'outstanding_vendor']);
const filters = async (kind) => {
  const opts = async (m, where = {}) => (await M(m).findAll({ where, attributes: ['id', 'name'], order: [['name', 'ASC']], raw: true })).map((r) => [String(r.id), r.name]);
  return {
    company_id: ['Company', await opts('res.company')],
    currency_id: ['Currency', await opts('res.currency', { active: true })],
    ...(['general_ledger', 'trial_balance'].includes(kind) ? { account_group: ['Account group', await opts('account.account.type')] } : {}),
  };
};

const run = async (kind, q = {}) => {
  const k = KINDS[kind];
  if (!k) throw Object.assign(new Error('Unknown report'), { statusCode: 404 });
  const to = q.date_to || today();
  const from = q.date_from || (['balance_sheet', 'aged_receivable', 'aged_payable', 'outstanding_customer', 'outstanding_vendor', 'depreciation_schedule'].includes(kind) ? null : yearStart(to));
  for (const d of [q.date_from, q.date_to]) if (d && !/^\d{4}-\d\d-\d\d$/.test(d)) throw Object.assign(new Error('Enter the dates as YYYY-MM-DD.'), { statusCode: 422 });
  // Dashboards show all time until a period is chosen.
  const range = q.date_from || q.date_to ? [q.date_from || '1900-01-01', q.date_to || '2999-12-31'] : null;
  for (const f of ['company_id', 'account_group', 'currency_id']) if (q[f] && !/^\d+$/.test(q[f])) throw Object.assign(new Error('Choose a value from the list.'), { statusCode: 422 });
  const out = await SCOPE.run(q, () => k.run({ from, to, posted: q.posted !== '0', range, q }));
  if (SCOPED.has(kind)) out.filters = await filters(kind);
  return { kind, options: out.dashboard ? { date_from: q.date_from || '', date_to: q.date_to || '' } : { date_from: from, date_to: to, posted: q.posted !== '0' }, ...out };
};

/** Flatten a report for a spreadsheet. */
const toSheet = (rep) => {
  const XLSX = require('xlsx');
  const wb = XLSX.utils.book_new();
  const add = (name, columns, rows) => {
    const aoa = [columns.map((c) => c.label)];
    const walk = (rs, depth) => rs.forEach((r) => { aoa.push(r.cells.map((c, i) => (i === 0 ? `${'  '.repeat(depth)}${c}` : c))); if (r.children) walk(r.children, depth + 1); });
    walk(rows, 0);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), name.slice(0, 31));
  };
  if (rep.dashboard) rep.tables.forEach((t) => add(t.title, t.columns, t.rows));
  else add(rep.title, rep.columns, rep.rows);
  return { filename: `${rep.title.replace(/[^\w]+/g, '_')}.xlsx`, mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', content: XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }), encoding: 'base64' };
};

module.exports = { run, toSheet, KINDS, SCOPED, lines, accounts, accountTypes, groupOf, acctLabel, partnerNames };
