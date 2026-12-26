// Advanced features, part 5: local tax rules. India (GST by place of supply,
// GST returns, withholding tax, Schedule III statements) and the electronic
// invoice of each country: the document, its checks, hash and QR code. The
// tax office's own approval needs the company's credentials (a connector).
const crypto = require('crypto');
const { Op } = require('sequelize');
const R = require('./registry');
const { button, hook } = require('./methods');
const { row, err, act } = require('./dpw-ops');
const acc = require('./accounting');
const fin = require('./finreports');
const flow = require('./dpw-flow');
const docgen = require('./docgen');
const core = require('./plus-core');
const qr = require('./qr');
const { entry, undo, accountFor } = require('./plus-finance');
const { addPage } = require('./plus-ops');

const { notify, ask, nameOf, btn, before, keyOf, n, r2, S } = flow.ui;
const { day, col, byIds } = core;
const M = (m) => R.MODELS[m];
const F = (m) => R.fieldsOf(m) || {};
const orm = () => require('./orm');
const MOVE = 'account.move';
const WT = 'withholding.tax';
const ED = 'einvoice.document';
const { text, money } = col;
const list = (v) => (Array.isArray(v) ? v : (typeof v === 'string' && v ? JSON.parse(v) : []));

addPage(MOVE, 'Local Tax', [
  ['GST', ['gst_supply'], [['move_type', 'not in', ['out_invoice', 'out_refund', 'in_invoice', 'in_refund']]]],
  ['Withholding tax', ['withholding_tax_id', 'withholding_amount', 'withholding_move_id'], [['move_type', '!=', 'in_invoice']]],
]);

// ── India: GST ───────────────────────────────────────────────────────────────
const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const partyOf = async (id) => {
  if (!S(id)) return {};
  const [p] = await orm().read('res.partner', [keyOf(S(id))], ['name', 'street', 'street2', 'city', 'zip', 'state_id', 'country_id', 'vat', 'email', 'phone']);
  const c = p && p.country_id ? await row('res.country', p.country_id[0]) : null;
  return p ? { ...p, country: (c && c.code) || '', state: p.state_id ? p.state_id[1] : '', vat: String(p.vat || '').toUpperCase().replace(/\s/g, '') } : {};
};
const sellerOf = async (id) => { const c = await core.companyCard((await acc.company(id)).id); const k = S(c.country_id) ? await row('res.country', c.country_id) : null; return { ...c, vat: String(c.vat || '').toUpperCase().replace(/\s/g, ''), country: c.einvoice_country || (k && k.code) || '', state: S(c.state_id) ? await nameOf('res.country.state', c.state_id) : '' }; };
const isIndian = (c) => c.einvoice_country === 'IN';
/** Place of supply: the registered recipient's state, else where they live. */
const supplyOf = (seller, p) => {
  if (!isIndian(seller)) return 'foreign';
  if (p.country && p.country !== 'IN') return 'export';
  const from = String(seller.tax_state_code || seller.vat.slice(0, 2));
  const to = GSTIN.test(p.vat || '') ? p.vat.slice(0, 2) : null;
  if (to) return to === from ? 'intra' : 'inter';
  return p.state && seller.state && p.state !== seller.state ? 'inter' : 'intra';
};
const flat = async (ids) => { const out = []; for (const t of await byIds('account.tax', list(ids))) { if (t.amount_type === 'group') out.push(...await flat(t.children_tax_ids)); else out.push(t); } return out; };
const kindOf = (t) => (String(t.name).match(/\b(IGST|CGST|SGST|UTGST)\b/i) || [''])[0].toUpperCase();
const goodsLines = async (id) => (await acc.linesOf(id)).filter((l) => !l.exclude_from_invoice_tab && !l.display_type);
const isDoc = (t) => ['out_invoice', 'out_refund', 'in_invoice', 'in_refund'].includes(t);
const seedGst = async (companyId) => {
  const T = M('account.tax');
  if (await T.count({ where: { company_id: String(companyId), name: 'IGST 18%' } })) return;
  const grp = await M('account.tax.group').findOne({ order: [['id', 'ASC']], raw: true });
  for (const use of ['sale', 'purchase']) {
    const acct = await accountFor(companyId, null, use === 'sale' ? 'GST Payable' : 'GST Input Credit', use === 'sale' ? 'liability' : 'asset');
    const make = async (name, amount, more = {}) => {
      const t = await T.create({ name, amount, amount_type: 'percent', type_tax_use: more.child ? 'none' : use, active: true, company_id: String(companyId), sequence: 1, tax_group_id: grp ? String(grp.id) : null, description: name, ...more, child: undefined });
      for (const k of ['invoice_tax_id', 'refund_tax_id']) for (const type of ['base', 'tax']) await M('account.tax.repartition.line').create({ [k]: String(t.id), repartition_type: type, factor_percent: 100, account_id: type === 'tax' ? acct : null, sequence: type === 'tax' ? 2 : 1, company_id: String(companyId) });
      return t.id;
    };
    for (const rate of [18, 5]) {
      const kids = [await make(`CGST ${rate / 2}%`, rate / 2, { child: true }), await make(`SGST ${rate / 2}%`, rate / 2, { child: true })];
      await make(`GST ${rate}%`, 0, { amount_type: 'group', children_tax_ids: JSON.stringify(kids) });
      await make(`IGST ${rate}%`, rate);
    }
    await make('IGST 0% Export (zero rated)', 0);
  }
};
hook('afterWrite', async (m, ids, v) => { if (m === 'res.company' && v.einvoice_country === 'IN') for (const id of ids) await seedGst(id); });
const setSupply = async (id) => {
  const m = await row(MOVE, id);
  if (!m || !isDoc(m.move_type) || !S(m.partner_id)) return null;
  const supply = supplyOf(await sellerOf(m.company_id), await partyOf(m.partner_id));
  if (supply !== m.gst_supply && !(supply === 'foreign' && !m.gst_supply)) await M(MOVE).update({ gst_supply: supply }, { where: { id } });
  return supply;
};
hook('afterWrite', async (m, ids, v, ctx, created) => { if (m === MOVE && (created || 'partner_id' in v || 'company_id' in v)) for (const id of ids) await setSupply(id); });
button(MOVE, 'cf_apply_gst', async (ids, kw, ctx) => {
  for (const id of ids) {
    const mv = await row(MOVE, id);
    if (mv.state === 'posted') throw err(422, 'Reset the document to draft first.');
    const supply = await setSupply(id);
    if (!supply || supply === 'foreign') throw err(422, 'GST applies to companies set to India under Tax and Accounts.');
    await seedGst(mv.company_id);
    const use = /^out_/.test(mv.move_type) ? 'sale' : 'purchase';
    const taxes = await M('account.tax').findAll({ where: { company_id: S(mv.company_id), type_tax_use: use, active: { [Op.not]: false } }, raw: true });
    const lines = [];
    for (const l of await goodsLines(id)) {
      const rate = (await flat(l.tax_ids)).filter(kindOf).reduce((s, t) => s + n(t.amount), 0) || 18;
      const name = supply === 'export' ? 'IGST 0% Export (zero rated)' : `${supply === 'inter' ? 'IGST' : 'GST'} ${rate}%`;
      const t = taxes.find((x) => x.name === name);
      if (!t) throw err(422, `The tax "${name}" does not exist for this company.`);
      lines.push([1, l.id, { tax_ids: [[6, 0, [t.id]]] }]);
    }
    await orm().write(MOVE, [id], { invoice_line_ids: lines }, ctx);
  }
  return true;
});
flow.ui.carry(MOVE, ['gst_supply']);
before(MOVE, 'button_draft', btn('Apply GST', 'cf_apply_gst', ['|', ['state', '!=', 'draft'], ['gst_supply', 'not in', ['intra', 'inter', 'export']]], '') + btn('E-Invoice', 'cf_einvoice', ['|', ['state', '!=', 'posted'], ['move_type', 'not in', ['out_invoice', 'out_refund']]], ''));
acc.LISTEN.check.push(async (move) => {
  if (!isDoc(move.move_type)) return;
  const supply = await setSupply(move.id);
  if (!supply || supply === 'foreign') return;
  for (const l of await goodsLines(move.id)) {
    const kinds = new Set((await flat(l.tax_ids)).filter((t) => n(t.amount)).map(kindOf).filter(Boolean));
    const wrong = supply === 'intra' ? kinds.has('IGST') : supply === 'inter' ? kinds.has('CGST') || kinds.has('SGST') : kinds.size;
    if (wrong) throw err(422, `${l.name || 'A line'} has the wrong GST: ${{ intra: 'a supply within the state takes CGST and SGST', inter: 'a supply between states takes IGST', export: 'an export is zero rated' }[supply]}. Press Apply GST.`);
  }
});
/** Taxable value and tax by kind of each posted document of the period. */
const gstDocs = async ({ from, to, types }) => {
  const cos = new Set((await M('res.company').findAll({ where: { einvoice_country: 'IN' }, raw: true })).map((c) => String(c.id)));
  const ms = (await M(MOVE).findAll({ where: { state: 'posted', move_type: { [Op.in]: types }, date: { [Op.between]: [from, to] } }, order: [['date', 'ASC'], ['id', 'ASC']], raw: true })).filter((m) => cos.has(S(m.company_id)));
  const out = [];
  for (const m of ms) {
    const p = await partyOf(m.partner_id);
    const rate = await acc.toCompany(S(m.currency_id), day(m.date), await acc.companyCurrency(m.company_id), m.company_id);
    const sign = /_refund$/.test(m.move_type) ? -1 : 1;
    const d = { m, p, taxable: 0, IGST: 0, CGST: 0, SGST: 0, rates: new Set() };
    for (const l of await goodsLines(m.id)) {
      const sub = n(l.price_subtotal) * rate * sign;
      d.taxable += sub;
      let r = 0;
      for (const t of await flat(l.tax_ids)) { const k = kindOf(t) === 'UTGST' ? 'SGST' : kindOf(t); if (k) { d[k] += (sub * n(t.amount)) / 100; r += n(t.amount); } }
      d.rates.add(r);
    }
    out.push(d);
  }
  return out;
};
const T4 = ['taxable', 'IGST', 'CGST', 'SGST'];
const sumDocs = (ds) => T4.map((k) => r2(ds.reduce((s, d) => s + d[k], 0)));
const NO_IN = 'No company is set to India (Companies > Tax and Accounts), or nothing is posted in this period.';
const gstr1 = async ({ from, to }) => {
  const ds = await gstDocs({ from, to, types: ['out_invoice', 'out_refund'] });
  const groups = [['4 - Registered customers (B2B)', (d) => d.m.move_type === 'out_invoice' && d.m.gst_supply !== 'export' && GSTIN.test(d.p.vat || '')], ['5/7 - Unregistered customers (B2C)', (d) => d.m.move_type === 'out_invoice' && d.m.gst_supply !== 'export' && !GSTIN.test(d.p.vat || '')], ['6 - Exports, zero rated', (d) => d.m.move_type === 'out_invoice' && d.m.gst_supply === 'export'], ['9 - Credit notes', (d) => d.m.move_type === 'out_refund']];
  const place = (d) => (GSTIN.test(d.p.vat || '') ? d.p.vat.slice(0, 2) : d.m.gst_supply === 'export' ? '96' : d.p.state || '');
  return { title: 'GST Sales (GSTR-1)', empty: NO_IN, columns: [text('Document'), text('Customer'), text('GSTIN'), text('Place of supply'), text('Rate %'), ...T4.map((k) => money(k === 'taxable' ? 'Taxable value' : k))],
    rows: ds.length ? groups.map(([label, test]) => { const g = ds.filter(test); return { bold: true, cells: [label, '', '', '', '', ...sumDocs(g)], children: g.map((d) => ({ cells: [`${day(d.m.date)} ${d.m.name}`, d.p.name || '', d.p.vat || '', place(d), [...d.rates].join(', '), ...T4.map((k) => r2(d[k]))], move_id: d.m.id })) }; }) : [] };
};
const gstr3b = async ({ from, to }) => {
  const sales = await gstDocs({ from, to, types: ['out_invoice', 'out_refund'] });
  const buys = await gstDocs({ from, to, types: ['in_invoice', 'in_refund'] });
  const taxed = sales.filter((d) => d.m.gst_supply !== 'export' && (d.IGST || d.CGST || d.SGST));
  const zero = sales.filter((d) => d.m.gst_supply === 'export');
  const nil = sales.filter((d) => !taxed.includes(d) && !zero.includes(d));
  const itc = buys.filter((d) => d.IGST || d.CGST || d.SGST);
  const o = sumDocs(taxed); const i = sumDocs(itc);
  const R1 = (label, v, more = {}) => ({ cells: [label, ...v], ...more });
  return { title: 'GST Summary (GSTR-3B)', empty: NO_IN, columns: [text(''), ...T4.map((k) => money(k === 'taxable' ? 'Taxable value' : k))], rows: sales.length + buys.length ? [R1('3.1 (a) Outward taxable supplies', o), R1('3.1 (b) Outward supplies, zero rated', sumDocs(zero)), R1('3.1 (c) Other outward supplies, nil rated or exempt', sumDocs(nil)), R1('4 Input tax credit', i), R1('Tax payable less credit', ['', r2(o[1] - i[1]), r2(o[2] - i[2]), r2(o[3] - i[3])], { bold: true, total: true })] : [] };
};

// ── Withholding tax on vendor bills ──────────────────────────────────────────
core.SEEDS.push(async () => {
  if (await M(WT).count()) return;
  // Starting values only: the accountant confirms sections and rates.
  await M(WT).bulkCreate([['Contractors, company', '194C', 2, 20, 30000, 100000], ['Contractors, individual', '194C', 1, 20, 30000, 100000], ['Professional services', '194J', 10, 20, 0, 50000], ['Technical services', '194J', 2, 20, 0, 50000], ['Rent of building', '194I', 10, 20, 0, 0], ['Commission', '194H', 2, 20, 0, 20000]]
    .map(([name, code, rate, rate_no_id, threshold_single, threshold_year]) => ({ name, code, country: 'IN', rate, rate_no_id, threshold_single, threshold_year, active: true })));
});
/** Rate and amount to withhold from a bill, in its company's currency. */
const withhold = async (mv) => {
  const t = S(mv.withholding_tax_id) && await row(WT, mv.withholding_tax_id);
  if (!t) return null;
  const rate = await acc.toCompany(S(mv.currency_id), day(mv.date), await acc.companyCurrency(mv.company_id), mv.company_id);
  const base = r2(n(mv.amount_untaxed) * rate);
  const y = day(mv.date); const start = t.country === 'IN' && y.slice(5) < '04-01' ? `${Number(y.slice(0, 4)) - 1}-04-01` : t.country === 'IN' ? `${y.slice(0, 4)}-04-01` : `${y.slice(0, 4)}-01-01`;
  const before_ = await M(MOVE).findAll({ where: { partner_id: S(mv.partner_id), move_type: 'in_invoice', state: 'posted', withholding_tax_id: String(t.id), company_id: S(mv.company_id), date: { [Op.between]: [start, y] }, id: { [Op.ne]: mv.id } }, raw: true });
  const year = before_.reduce((s, m) => s + Math.abs(n(m.amount_untaxed_signed)), 0) + base;
  if ((n(t.threshold_single) || n(t.threshold_year)) && !(n(t.threshold_single) && base > n(t.threshold_single)) && !(n(t.threshold_year) && year > n(t.threshold_year))) return { t, base, rate: 0, amount: 0 };
  const p = await partyOf(mv.partner_id);
  const pct = p.vat || !n(t.rate_no_id) ? n(t.rate) : n(t.rate_no_id);
  return { t, base, rate: pct, amount: r2((base * pct) / 100) };
};
acc.LISTEN.posted.push(async (id) => {
  const mv = await row(MOVE, id);
  if (mv.move_type !== 'in_invoice' || S(mv.withholding_move_id)) return;
  const w = await withhold(mv);
  if (!w || !w.amount) return;
  const lines = await acc.linesOf(id);
  const pay = lines.find((l) => l.exclude_from_invoice_tab && !l.tax_line_id && n(l.amount_residual));
  if (!pay) return;
  const due = S(w.t.account_id) || await accountFor(mv.company_id, null, 'Withholding Tax Payable', 'liability');
  const move = await entry({ company_id: mv.company_id, date: day(mv.date), ref: `${w.t.code || w.t.name} on ${mv.name}`, lines: [{ account_id: S(pay.account_id), partner_id: keyOf(S(mv.partner_id)), name: `Withholding tax ${mv.name}`, amount: w.amount }, { account_id: due, partner_id: keyOf(S(mv.partner_id)), name: `${w.t.code || ''} ${w.rate}% of ${w.base}`, amount: -w.amount }] });
  await M(MOVE).update({ withholding_amount: w.amount, withholding_move_id: String(move) }, { where: { id } });
  const debit = (await acc.linesOf(move)).find((l) => S(l.account_id) === S(pay.account_id));
  await acc.reconcilePair(debit, await M('account.move.line').findByPk(pay.id, { raw: true }));
});
acc.LISTEN.opened.push(async (id) => {
  const mv = await row(MOVE, id);
  if (!mv || !S(mv.withholding_move_id)) return;
  await M(MOVE).update({ withholding_amount: 0, withholding_move_id: null }, { where: { id } });
  await undo(mv.withholding_move_id);
});
const withholdingReport = async ({ from, to }) => {
  const ms = await M(MOVE).findAll({ where: { withholding_amount: { [Op.gt]: 0 }, state: 'posted', date: { [Op.between]: [from, to] } }, order: [['date', 'ASC']], raw: true });
  const taxes = new Map((await M(WT).findAll({ raw: true })).map((t) => [String(t.id), t]));
  const by = new Map();
  for (const m of ms) { const k = S(m.withholding_tax_id); if (!by.has(k)) by.set(k, []); by.get(k).push(m); }
  const out = [];
  for (const [k, g] of by) {
    const kids = [];
    for (const m of g) { const p = await partyOf(m.partner_id); const base = Math.abs(n(m.amount_untaxed_signed)); kids.push({ cells: [`${day(m.date)} ${m.name}`, p.name || '', p.vat || '', r2(base), base ? r2((n(m.withholding_amount) / base) * 100) : '', r2(m.withholding_amount)], move_id: m.id }); }
    const t = taxes.get(k) || {};
    out.push({ bold: true, cells: [`${t.code || ''} ${t.name || ''}`.trim(), '', '', r2(kids.reduce((s, x) => s + x.cells[3], 0)), '', r2(kids.reduce((s, x) => s + x.cells[5], 0))], children: kids });
  }
  return { title: 'Withholding Tax Report', noPosted: true, empty: 'No tax was withheld in this period.', columns: [text('Section / Bill'), text('Vendor'), text('Tax number'), money('Amount'), text('Rate %'), money('Tax withheld')], rows: out };
};

// ── Schedule III ─────────────────────────────────────────────────────────────
const HEADS = [
  ['share_capital', 'Share capital', 'Equity', -1], ['reserves', 'Reserves and surplus', 'Equity', -1],
  ['lt_borrowings', 'Long-term borrowings', 'Non-current liabilities', -1], ['deferred_tax', 'Deferred tax liabilities (net)', 'Non-current liabilities', -1], ['other_lt', 'Other long-term liabilities', 'Non-current liabilities', -1], ['lt_provisions', 'Long-term provisions', 'Non-current liabilities', -1],
  ['st_borrowings', 'Short-term borrowings', 'Current liabilities', -1], ['trade_payables', 'Trade payables', 'Current liabilities', -1], ['other_cl', 'Other current liabilities', 'Current liabilities', -1], ['st_provisions', 'Short-term provisions', 'Current liabilities', -1],
  ['ppe', 'Property, plant and equipment', 'Non-current assets', 1], ['intangibles', 'Intangible assets', 'Non-current assets', 1], ['nc_investments', 'Non-current investments', 'Non-current assets', 1], ['lt_loans', 'Long-term loans and advances', 'Non-current assets', 1], ['other_nca', 'Other non-current assets', 'Non-current assets', 1],
  ['inventories', 'Inventories', 'Current assets', 1], ['trade_receivables', 'Trade receivables', 'Current assets', 1], ['cash', 'Cash and cash equivalents', 'Current assets', 1], ['st_loans', 'Short-term loans and advances', 'Current assets', 1], ['other_ca', 'Other current assets', 'Current assets', 1],
  ['revenue', 'Revenue from operations', 'Income', -1], ['other_income', 'Other income', 'Income', -1],
  ['operating', 'Cost of services', 'Expenses', 1], ['employee', 'Employee benefits expense', 'Expenses', 1], ['finance', 'Finance costs', 'Expenses', 1], ['depreciation', 'Depreciation and amortisation expense', 'Expenses', 1], ['other_expenses', 'Other expenses', 'Expenses', 1], ['tax', 'Tax expense', 'Tax', 1],
];
F('account.account').schedule3_head.selection = HEADS.map(([k, l, g]) => [k, `${g}: ${l}`]);
const BY_TYPE = { 1: 'trade_receivables', 2: 'trade_payables', 3: 'cash', 4: 'st_borrowings', 5: 'other_ca', 6: 'other_nca', 7: 'st_loans', 8: 'ppe', 9: 'other_cl', 10: 'other_lt', 11: 'reserves', 12: 'reserves', 13: 'revenue', 14: 'other_income', 15: 'other_expenses', 16: 'depreciation', 17: 'operating' };
const headOf = (a) => a.schedule3_head || BY_TYPE[a.user_type_id] || ({ asset: 'other_ca', liability: 'other_cl', equity: 'reserves', income: 'other_income' }[a.internal_group] || 'other_expenses');
const PLG = ['Income', 'Expenses', 'Tax'];
const lastYear = (d) => (d ? `${Number(d.slice(0, 4)) - 1}${d.slice(4) === '-02-29' ? '-02-28' : d.slice(4)}` : null);
const heads = async (periods, posted) => {
  const accounts = await fin.accounts();
  const by = new Map();
  for (const [i, p] of periods.entries()) for (const l of await fin.lines({ ...p, posted })) {
    const a = accounts.get(S(l.account_id)); if (!a) continue;
    const k = headOf(a); const e = by.get(k) || new Map(); const v = e.get(String(a.id)) || [0, 0];
    v[i] += n(l.balance); e.set(String(a.id), v); by.set(k, e);
  }
  const line = ([k, label, , sign]) => { const kids = [...(by.get(k) || new Map())].map(([id, v]) => ({ cells: [fin.acctLabel(accounts.get(id)), r2(sign * v[0]), r2(sign * v[1])], open: { model: 'account.move.line', domain: [['account_id', '=', Number(id)], ['parent_state', '=', 'posted']], name: fin.acctLabel(accounts.get(id)) } })).filter((c) => c.cells[1] || c.cells[2]); return { k, cells: [label, r2(kids.reduce((s, c) => s + c.cells[1], 0)), r2(kids.reduce((s, c) => s + c.cells[2], 0))], children: kids }; };
  return HEADS.map((h) => ({ ...line(h), group: h[2] }));
};
const total = (label, ls) => ({ cells: [label, r2(ls.reduce((s, l) => s + l.cells[1], 0)), r2(ls.reduce((s, l) => s + l.cells[2], 0))], bold: true, total: true });
const s3cols = (a, b) => [text('Particulars'), money(a || 'This year'), money(b || 'Previous year')];
const schedule3bs = async ({ to, posted }) => {
  const prev = lastYear(to);
  const hs = await heads([{ to }, { to: prev }], posted);
  const of = (g) => hs.filter((h) => h.group === g);
  // The result not yet closed to equity belongs to reserves and surplus.
  const pl = hs.filter((h) => PLG.includes(h.group));
  const res = [1, 2].map((i) => r2(pl.reduce((s, h) => s + (h.group === 'Income' ? 1 : -1) * h.cells[i], 0)));
  const rs = hs.find((h) => h.k === 'reserves');
  if (res[0] || res[1]) { rs.children.push({ cells: ['Result of the years not yet closed', ...res] }); rs.cells[1] = r2(rs.cells[1] + res[0]); rs.cells[2] = r2(rs.cells[2] + res[1]); }
  const block = (g) => [{ cells: [g, '', ''], bold: true }, ...of(g)];
  return { title: 'Schedule III Balance Sheet', columns: s3cols(`As at ${to}`, `As at ${prev}`), rows: [...block('Equity'), ...block('Non-current liabilities'), ...block('Current liabilities'), total('TOTAL EQUITY AND LIABILITIES', [...of('Equity'), ...of('Non-current liabilities'), ...of('Current liabilities')]), ...block('Non-current assets'), ...block('Current assets'), total('TOTAL ASSETS', [...of('Non-current assets'), ...of('Current assets')])] };
};
const schedule3pl = async ({ from, to, posted }) => {
  const hs = await heads([{ from, to }, { from: lastYear(from), to: lastYear(to) }], posted);
  const of = (g) => hs.filter((h) => h.group === g);
  const inc = total('Total income', of('Income')); const exp = total('Total expenses', of('Expenses'));
  const less = (label, a, b) => ({ cells: [label, r2(a.cells[1] - b.cells[1]), r2(a.cells[2] - b.cells[2])], bold: true, total: true });
  const pbt = less('Profit before tax', inc, exp);
  return { title: 'Schedule III Profit and Loss', columns: s3cols(`${from} to ${to}`, `${lastYear(from)} to ${lastYear(to)}`), rows: [...of('Income'), inc, ...of('Expenses'), exp, pbt, ...of('Tax'), less('Profit for the period', pbt, total('', of('Tax')))] };
};

// ── Electronic invoices ──────────────────────────────────────────────────────
const X = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const sha = (alg, s, enc = 'hex') => crypto.createHash(alg).update(s).digest(enc);
const dmy = (d) => d.split('-').reverse().join('/');
const FIRST_HASH = Buffer.from(sha('sha256', '0')).toString('base64');
/** What every country needs of an invoice. */
const invoiceData = async (mv) => {
  const seller = await sellerOf(mv.company_id);
  const buyer = await partyOf(mv.partner_id);
  const currency = await nameOf('res.currency', mv.currency_id);
  const home = await acc.companyCurrency(mv.company_id);
  const rate = await acc.toCompany(S(mv.currency_id), day(mv.date), home, mv.company_id);
  const lines = [];
  for (const [i, l] of (await goodsLines(mv.id)).entries()) {
    const taxes = await flat(l.tax_ids); const sub = r2(l.price_subtotal);
    const pct = taxes.reduce((s, t) => s + n(t.amount), 0);
    lines.push({ no: i + 1, name: String(l.name || 'Freight service').replace(/\n/g, ' ').slice(0, 300), qty: n(l.quantity) || 1, price: n(l.price_unit), sub, pct, tax: r2((sub * pct) / 100), taxes });
  }
  const orig = S(mv.reversed_entry_id) ? await row(MOVE, mv.reversed_entry_id) : null;
  return { mv, seller, buyer, currency, homeName: await nameOf('res.currency', home), rate, lines, credit: mv.move_type === 'out_refund', date: day(mv.invoice_date) || day(mv.date), untaxed: r2(mv.amount_untaxed), tax: r2(mv.amount_tax), total: r2(mv.amount_total), orig };
};
const irn = (d) => {
  const by = (l, k) => r2(l.taxes.filter((t) => kindOf(t) === k || (k === 'SGST' && kindOf(t) === 'UTGST')).reduce((s, t) => s + (l.sub * d.rate * n(t.amount)) / 100, 0));
  const out = d.mv.gst_supply === 'export';
  const v = (x) => r2(x * d.rate);
  const items = d.lines.map((l) => ({ SlNo: String(l.no), PrdDesc: l.name, IsServc: 'Y', HsnCd: '996511', Qty: l.qty, Unit: 'OTH', UnitPrice: v(l.price), TotAmt: v(l.sub), Discount: 0, AssAmt: v(l.sub), GstRt: l.pct, IgstAmt: by(l, 'IGST'), CgstAmt: by(l, 'CGST'), SgstAmt: by(l, 'SGST'), TotItemVal: v(l.sub + l.tax) }));
  const sum = (k) => r2(items.reduce((s, x) => s + x[k], 0));
  const addr = (p, code) => ({ LglNm: p.name, Addr1: String(p.street || '').slice(0, 100), Loc: p.city || '', Pin: out && code === '96' ? 999999 : Number(p.zip) || 0, Stcd: code });
  const j = {
    Version: '1.1', TranDtls: { TaxSch: 'GST', SupTyp: out ? 'EXPWOP' : 'B2B', RegRev: 'N', IgstOnIntra: 'N' }, DocDtls: { Typ: d.credit ? 'CRN' : 'INV', No: d.mv.name, Dt: dmy(d.date) },
    SellerDtls: { Gstin: d.seller.vat, ...addr(d.seller, d.seller.tax_state_code || d.seller.vat.slice(0, 2)) }, BuyerDtls: { Gstin: out ? 'URP' : d.buyer.vat, ...addr(d.buyer, out ? '96' : String(d.buyer.vat || '').slice(0, 2)), Pos: out ? '96' : String(d.buyer.vat || '').slice(0, 2) },
    ItemList: items, ValDtls: { AssVal: sum('AssAmt'), IgstVal: sum('IgstAmt'), CgstVal: sum('CgstAmt'), SgstVal: sum('SgstAmt'), TotInvVal: sum('TotItemVal') }, ...(out ? { ExpDtls: { ForCur: d.currency, CntCode: d.buyer.country } } : {}),
    ...(d.orig ? { RefDtls: { PrecDocDtls: [{ InvNo: d.orig.name, InvDt: dmy(day(d.orig.date)) }] } } : {}),
  };
  const y = Number(d.date.slice(0, 4)); const fy = d.date.slice(5) < '04-01' ? `${y - 1}-${String(y).slice(2)}` : `${y}-${String(y + 1).slice(2)}`;
  const p = [];
  if (!GSTIN.test(d.seller.vat)) p.push('The company needs a valid GSTIN (Tax ID).');
  if (!out && !GSTIN.test(d.buyer.vat || '')) p.push('The customer needs a valid GSTIN: invoices to unregistered customers are not reported.');
  if (String(d.mv.name).length > 16) p.push('The document number is longer than 16 characters.');
  for (const [w, q] of [['Seller', d.seller], ['Buyer', d.buyer]]) { if (!q.street || !q.city) p.push(`${w} address and city are needed.`); if (!(out && w === 'Buyer') && !/^\d{6}$/.test(q.zip || '')) p.push(`${w} PIN code: 6 digits.`); }
  return { payload: JSON.stringify(j, null, 2), hash: sha('sha256', `${d.seller.vat}${fy}${j.DocDtls.Typ}${d.mv.name}`), problems: p, reference: null };
};
/** UBL 2.1 invoice, with what each country adds to it. */
const ubl = (d, o) => {
  const c = X(d.currency); const amt = (tag, v, cur = c) => `<cbc:${tag} currencyID="${cur}">${n(v).toFixed(2)}</cbc:${tag}>`;
  const party = (tag, p, id) => `<cac:${tag}><cac:Party><cac:PartyIdentification><cbc:ID schemeID="${o.scheme}">${X(id)}</cbc:ID></cac:PartyIdentification><cac:PostalAddress><cbc:StreetName>${X(p.street)}</cbc:StreetName><cbc:CityName>${X(p.city)}</cbc:CityName><cbc:PostalZone>${X(p.zip)}</cbc:PostalZone><cbc:CountrySubentity>${X(p.state)}</cbc:CountrySubentity><cac:Country><cbc:IdentificationCode>${X(p.country)}</cbc:IdentificationCode></cac:Country></cac:PostalAddress><cac:PartyTaxScheme><cbc:CompanyID>${X(p.vat)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme><cac:PartyLegalEntity><cbc:RegistrationName>${X(p.name)}</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:${tag}>`;
  const cat = (pct) => (pct ? 'S' : 'Z');
  const rates = new Map(); for (const l of d.lines) { const e = rates.get(l.pct) || [0, 0]; rates.set(l.pct, [e[0] + l.sub, e[1] + l.tax]); }
  const taxCat = (tag, pct) => `<cac:${tag}><cbc:ID>${cat(pct)}</cbc:ID><cbc:Percent>${n(pct).toFixed(2)}</cbc:Percent>${pct ? '' : '<cbc:TaxExemptionReasonCode>VATEX-SA-34-1</cbc:TaxExemptionReasonCode>'.replace('VATEX-SA-34-1', o.exempt || 'ZERO')}<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:${tag}>`;
  const ref = (id, extra) => `<cac:AdditionalDocumentReference><cbc:ID>${id}</cbc:ID>${extra}</cac:AdditionalDocumentReference>`;
  return `<?xml version="1.0" encoding="UTF-8"?><Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">${o.profile ? `<cbc:ProfileID>${o.profile}</cbc:ProfileID>` : ''}<cbc:ID>${X(d.mv.name)}</cbc:ID><cbc:UUID>${o.uuid}</cbc:UUID><cbc:IssueDate>${d.date}</cbc:IssueDate><cbc:IssueTime>${o.time}</cbc:IssueTime><cbc:InvoiceTypeCode${o.typeAttr || ''}>${o.type}</cbc:InvoiceTypeCode><cbc:DocumentCurrencyCode>${c}</cbc:DocumentCurrencyCode><cbc:TaxCurrencyCode>${X(d.homeName)}</cbc:TaxCurrencyCode>${d.orig ? `<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${X(d.orig.name)}</cbc:ID></cac:InvoiceDocumentReference></cac:BillingReference>` : ''}${o.counter ? ref('ICV', `<cbc:UUID>${o.counter}</cbc:UUID>`) + ref('PIH', `<cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${o.previous}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment>`) : ''}${party('AccountingSupplierParty', d.seller, d.seller.legal_id || d.seller.company_registry || d.seller.vat)}${party('AccountingCustomerParty', d.buyer, d.buyer.vat)}<cac:Delivery><cbc:ActualDeliveryDate>${d.date}</cbc:ActualDeliveryDate></cac:Delivery><cac:PaymentMeans><cbc:PaymentMeansCode>30</cbc:PaymentMeansCode>${d.credit ? '<cbc:InstructionNote>Correction</cbc:InstructionNote>' : ''}</cac:PaymentMeans><cac:TaxTotal>${amt('TaxAmount', d.tax * d.rate, X(d.homeName))}</cac:TaxTotal><cac:TaxTotal>${amt('TaxAmount', d.tax)}${[...rates].map(([pct, [b, t]]) => `<cac:TaxSubtotal>${amt('TaxableAmount', b)}${amt('TaxAmount', t)}${taxCat('TaxCategory', pct)}</cac:TaxSubtotal>`).join('')}</cac:TaxTotal><cac:LegalMonetaryTotal>${amt('LineExtensionAmount', d.untaxed)}${amt('TaxExclusiveAmount', d.untaxed)}${amt('TaxInclusiveAmount', d.total)}${amt('PayableAmount', d.total)}</cac:LegalMonetaryTotal>${d.lines.map((l) => `<cac:InvoiceLine><cbc:ID>${l.no}</cbc:ID><cbc:InvoicedQuantity unitCode="C62">${l.qty}</cbc:InvoicedQuantity>${amt('LineExtensionAmount', l.sub)}<cac:TaxTotal>${amt('TaxAmount', l.tax)}${amt('RoundingAmount', l.sub + l.tax)}</cac:TaxTotal><cac:Item><cbc:Name>${X(l.name)}</cbc:Name>${taxCat('ClassifiedTaxCategory', l.pct).replace(/<cbc:TaxExemptionReasonCode>.*?<\/cbc:TaxExemptionReasonCode>/, '')}</cac:Item><cac:Price>${amt('PriceAmount', l.price)}</cac:Price></cac:InvoiceLine>`).join('')}</Invoice>`;
};
/** The Saudi QR code: tag, length, value for each field, in base64. */
const tlv = (vals) => Buffer.concat(vals.map((v, i) => { const b = Buffer.from(String(v), 'utf8'); return Buffer.concat([Buffer.from([i + 1, b.length]), b]); })).toString('base64');
const common = (d, id, what) => { const p = []; if (!id.test(d.seller.vat || '')) p.push(`The company's tax number: ${what}.`); if (!d.buyer.name || !d.buyer.street || !d.buyer.city || !d.buyer.country) p.push('The customer needs a name, address, city and country.'); if (!d.seller.street || !d.seller.city) p.push('The company needs an address and city.'); return p; };
const BUILD = {
  IN: irn,
  SA: (d, e) => {
    const p = common(d, /^3\d{13}3$/, '15 digits, starting and ending with 3');
    if (d.buyer.country === 'SA' && !/^3\d{13}3$/.test(d.buyer.vat || '')) p.push('The customer needs a VAT number of 15 digits.');
    const b2b = !!d.buyer.vat;
    const payload = ubl(d, { uuid: e.uuid, time: e.time, profile: 'reporting:1.0', type: d.credit ? 381 : 388, typeAttr: ` name="${b2b ? '0100000' : '0200000'}"`, scheme: 'CRN', counter: e.counter, previous: e.previous_hash, exempt: 'VATEX-SA-34-1' });
    const hash = sha('sha256', payload.replace(/^<\?xml.*?\?>/, ''), 'base64');
    return { payload, hash, problems: p, qr_text: tlv([d.seller.name, d.seller.vat, `${d.date}T${e.time}`, d.total.toFixed(2), r2(d.tax * d.rate).toFixed(2), hash]) };
  },
  MY: (d, e) => { const payload = ubl(d, { uuid: e.uuid, time: `${e.time}Z`, type: d.credit ? '02' : '01', typeAttr: ' listVersionID="1.0"', scheme: 'TIN' }); return { payload, hash: sha('sha256', payload), problems: common(d, /^[A-Z]{1,2}\d{9,12}$/, 'a TIN such as C1234567890') }; },
  CO: (d, e) => { const cufe = sha('sha384', [d.mv.name, d.date, e.time, d.untaxed.toFixed(2), '01', d.tax.toFixed(2), '04', '0.00', '03', '0.00', d.total.toFixed(2), d.seller.vat, d.buyer.vat || '222222222222', d.seller.legal_id || '', '2'].join('')); return { payload: ubl(d, { uuid: cufe, time: e.time, profile: 'DIAN 2.1', type: d.credit ? '91' : '01', scheme: '31' }), hash: cufe, qr_text: `NumFac: ${d.mv.name}\nFecFac: ${d.date}\nNitFac: ${d.seller.vat}\nDocAdq: ${d.buyer.vat || ''}\nValFac: ${d.untaxed.toFixed(2)}\nValIva: ${d.tax.toFixed(2)}\nValTolFac: ${d.total.toFixed(2)}\nCUFE: ${cufe}`, problems: common(d, /^\d{9,10}$/, 'the NIT, 9 or 10 digits') }; },
  PE: (d, e) => { const payload = ubl(d, { uuid: e.uuid, time: e.time, type: d.credit ? '07' : '01', typeAttr: ' listID="0101"', scheme: '6' }); return { payload, hash: sha('sha256', payload, 'base64'), qr_text: [d.seller.vat, d.credit ? '07' : '01', ...String(d.mv.name).split(/[-/](?=[^-/]*$)/), d.tax.toFixed(2), d.total.toFixed(2), d.date, '6', d.buyer.vat || ''].join('|'), problems: common(d, /^(10|20)\d{9}$/, 'the RUC, 11 digits') }; },
  PH: (d, e) => { const payload = JSON.stringify({ CompInvoiceId: d.mv.name, EisUniqueId: e.uuid, DocType: d.credit ? '02' : '01', IssueDtm: `${d.date} ${e.time}`, SellerInfo: { Tin: d.seller.vat, RegNm: d.seller.name, RegAddr: d.seller.street }, BuyerInfo: { Tin: d.buyer.vat || '', RegNm: d.buyer.name, RegAddr: d.buyer.street }, ItemList: d.lines.map((l) => ({ Nm: l.name, Qty: l.qty, UnitCost: l.price, SalesAmt: l.sub, VatAmt: l.tax })), VATableSales: r2(d.lines.filter((l) => l.pct).reduce((s, l) => s + l.sub, 0)), ZeroRtSales: r2(d.lines.filter((l) => !l.pct).reduce((s, l) => s + l.sub, 0)), VATAmt: d.tax, TotSalesAmt: d.untaxed, TotAmtDue: d.total, Curr: d.currency, ExchRt: d.rate }, null, 2); return { payload, hash: sha('sha256', payload), problems: common(d, /^\d{9}(\d{3,5})?$/, 'the TIN, 9 to 14 digits without dashes') }; },
  MX: (d) => { const p = common(d, /^[A-Z&Ñ]{3,4}\d{6}[A-Z0-9]{3}$/, 'the RFC'); if (!/^\d{3}$/.test(d.seller.legal_id || '')) p.push('Enter the tax regime (3 digits, such as 601) as Legal ID of the company.'); const home = d.buyer.country === 'MX'; const tax = (l) => (l.pct ? `<cfdi:Impuestos><cfdi:Traslados><cfdi:Traslado Base="${l.sub.toFixed(2)}" Impuesto="002" TipoFactor="Tasa" TasaOCuota="${(l.pct / 100).toFixed(6)}" Importe="${l.tax.toFixed(2)}"/></cfdi:Traslados></cfdi:Impuestos>` : ''); const payload = `<?xml version="1.0" encoding="UTF-8"?><cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Version="4.0" Folio="${X(d.mv.name)}" Fecha="${d.date}T12:00:00" SubTotal="${d.untaxed.toFixed(2)}" Moneda="${X(d.currency)}" TipoCambio="${d.rate}" Total="${d.total.toFixed(2)}" TipoDeComprobante="${d.credit ? 'E' : 'I'}" Exportacion="01" MetodoPago="PPD" FormaPago="99" LugarExpedicion="${X(d.seller.zip)}"><cfdi:Emisor Rfc="${X(d.seller.vat)}" Nombre="${X(d.seller.name)}" RegimenFiscal="${X(d.seller.legal_id)}"/><cfdi:Receptor Rfc="${home ? X(d.buyer.vat) : 'XEXX010101000'}" Nombre="${X(d.buyer.name)}" DomicilioFiscalReceptor="${X(home ? d.buyer.zip : d.seller.zip)}" RegimenFiscalReceptor="${home ? '601' : '616'}" UsoCFDI="${home ? 'G03' : 'S01'}"/><cfdi:Conceptos>${d.lines.map((l) => `<cfdi:Concepto ClaveProdServ="78101800" Cantidad="${l.qty}" ClaveUnidad="E48" Descripcion="${X(l.name)}" ValorUnitario="${l.price.toFixed(2)}" Importe="${l.sub.toFixed(2)}" ObjetoImp="${l.pct ? '02' : '01'}">${tax(l)}</cfdi:Concepto>`).join('')}</cfdi:Conceptos>${d.tax ? `<cfdi:Impuestos TotalImpuestosTrasladados="${d.tax.toFixed(2)}"/>` : ''}</cfdi:Comprobante>`; return { payload, hash: sha('sha256', payload), problems: p }; },
  BR: (d) => { const p = common(d, /^\d{14}$/, 'the CNPJ, 14 digits'); if (!/^\d{7}$/.test(d.seller.legal_id || '')) p.push('Enter the IBGE city code (7 digits) as Legal ID of the company.'); const payload = `<?xml version="1.0" encoding="UTF-8"?><DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.00"><infDPS Id="DPS${X(d.seller.legal_id)}2${X(d.seller.vat)}"><dhEmi>${d.date}T12:00:00-03:00</dhEmi><nDPS>${String(d.mv.name).replace(/\D/g, '').slice(-15)}</nDPS><dCompet>${d.date}</dCompet><cLocEmi>${X(d.seller.legal_id)}</cLocEmi><prest><CNPJ>${X(d.seller.vat)}</CNPJ><xNome>${X(d.seller.name)}</xNome></prest><toma>${d.buyer.vat ? `<CNPJ>${X(d.buyer.vat)}</CNPJ>` : ''}<xNome>${X(d.buyer.name)}</xNome></toma><serv><cServ><cTribNac>330101</cTribNac><xDescServ>${X(d.lines.map((l) => l.name).join('; ').slice(0, 1000))}</xDescServ></cServ></serv><valores><vServPrest><vServ>${r2(d.untaxed * d.rate).toFixed(2)}</vServ></vServPrest></valores></infDPS></DPS>`; return { payload, hash: sha('sha256', payload), problems: p }; },
  CL: (d) => { const v = (x) => Math.round(x * d.rate); const no = String(d.mv.name).replace(/\D/g, '').slice(-10); const type = d.credit ? 61 : d.buyer.country === 'CL' ? 33 : 110; const payload = `<?xml version="1.0" encoding="ISO-8859-1"?><DTE xmlns="http://www.sii.cl/SiiDte" version="1.0"><Documento ID="F${no}T${type}"><Encabezado><IdDoc><TipoDTE>${type}</TipoDTE><Folio>${no}</Folio><FchEmis>${d.date}</FchEmis></IdDoc><Emisor><RUTEmisor>${X(d.seller.vat)}</RUTEmisor><RznSoc>${X(d.seller.name)}</RznSoc><GiroEmis>Freight forwarding</GiroEmis><DirOrigen>${X(d.seller.street)}</DirOrigen><CmnaOrigen>${X(d.seller.city)}</CmnaOrigen></Emisor><Receptor><RUTRecep>${X(d.buyer.vat || '55555555-5')}</RUTRecep><RznSocRecep>${X(d.buyer.name)}</RznSocRecep><DirRecep>${X(d.buyer.street)}</DirRecep><CmnaRecep>${X(d.buyer.city)}</CmnaRecep></Receptor><Totales><MntNeto>${v(d.untaxed)}</MntNeto><TasaIVA>19</TasaIVA><IVA>${v(d.tax)}</IVA><MntTotal>${v(d.untaxed) + v(d.tax)}</MntTotal></Totales></Encabezado>${d.lines.map((l) => `<Detalle><NroLinDet>${l.no}</NroLinDet><NmbItem>${X(l.name.slice(0, 80))}</NmbItem><QtyItem>${l.qty}</QtyItem><PrcItem>${v(l.price)}</PrcItem><MontoItem>${v(l.sub)}</MontoItem></Detalle>`).join('')}</Documento></DTE>`; return { payload, hash: sha('sha256', payload), problems: common(d, /^\d{7,8}-[\dK]$/, 'the RUT, such as 76123456-7') }; },
};
button(MOVE, 'cf_einvoice', async (ids, kw, ctx) => {
  const mv = await row(MOVE, ids[0]);
  if (mv.state !== 'posted' || !['out_invoice', 'out_refund'].includes(mv.move_type)) throw err(422, 'Only a posted customer invoice or credit note becomes an e-invoice.');
  const c = await acc.company(mv.company_id);
  if (!BUILD[c.einvoice_country]) throw err(422, `Choose the e-invoicing country of ${c.name} under Companies > Tax and Accounts.`);
  const old = await M(ED).findOne({ where: { move_id: String(mv.id), state: { [Op.ne]: 'cancelled' } }, raw: true });
  const id = old ? old.id : await orm().create(ED, { name: mv.name, move_id: mv.id, company_id: c.id, partner_id: keyOf(S(mv.partner_id)), country: c.einvoice_country, date: day(mv.invoice_date) || day(mv.date), total: mv.amount_total, tax: mv.amount_tax, state: 'draft' }, ctx);
  if (!old || ['draft', 'invalid'].includes(old.state)) await build(id);
  return act(ED, id, { name: 'E-Invoice' });
});
let chain = Promise.resolve();
const build = (id) => {
  // One at a time: every document carries the hash of the one before it.
  const run = chain.then(async () => {
    const e = await row(ED, id);
    if (!['draft', 'invalid', 'ready', 'rejected'].includes(e.state)) throw err(422, `This document is already ${e.state}.`);
    const last = await M(ED).findOne({ where: { company_id: S(e.company_id), country: e.country, counter: { [Op.ne]: null }, id: { [Op.ne]: e.id } }, order: [['counter', 'DESC']], raw: true });
    const v = { uuid: e.uuid || crypto.randomUUID(), counter: e.counter || (last ? n(last.counter) : 0) + 1, previous_hash: e.counter ? e.previous_hash : (last && last.hash) || FIRST_HASH, time: new Date().toISOString().slice(11, 19) };
    const out = BUILD[e.country](await invoiceData(await row(MOVE, e.move_id)), v);
    delete v.time;
    // A document with problems takes no place in the chain.
    if (out.problems.length) { delete v.counter; delete v.previous_hash; }
    await M(ED).update({ ...v, payload: out.payload, hash: out.hash, qr_text: out.qr_text || null, problems: out.problems.join('\n') || null, state: out.problems.length ? 'invalid' : 'ready' }, { where: { id: e.id } });
    return out.problems;
  });
  chain = run.catch(() => {});
  return run;
};
button(ED, 'cf_build', async (ids) => { const p = await build(ids[0]); return notify(p.length ? `To correct:\n${p.join('\n')}` : 'The document is ready.'); });
button(ED, 'cf_submit', async (ids) => {
  const e = await row(ED, ids[0]);
  if (e.state !== 'ready') throw err(422, 'Build the document without problems first.');
  const links = require('./plus-links');
  const c = await links.connectorFor('einvoice', { country: e.country, company: S(e.company_id) });
  if (!c) throw err(422, `No e-invoice connection is set up for ${new Map(F(ED).country.selection).get(e.country)}. Add one under Administration > Integration > Connectors with your tax office or provider account. "Download" gives the file to upload by hand.`);
  await M(ED).update({ state: 'submitted', response: null }, { where: { id: e.id } });
  await links.queue(c, { name: `E-invoice ${e.name}`, payload: e.payload, model: ED, id: e.id });
  await links.deliver();
  return true;
});
/** Reads the tax office's answer: the number it gave and the QR code. */
const takeAnswer = async (id, answer) => {
  let j = null; try { j = JSON.parse(answer); } catch { /* not JSON */ }
  const all = {}; const walk = (o) => { for (const [k, v] of Object.entries(o || {})) { if (v && typeof v === 'object') walk(v); else if (!(k.toLowerCase() in all)) all[k.toLowerCase()] = v; } };
  if (j && typeof j === 'object') walk(j);
  const pick = (...ks) => ks.map((k) => all[k]).find((v) => v !== undefined && v !== null && v !== '');
  const ref = j ? pick('irn', 'uuid', 'folio', 'cufe', 'chnfse', 'reference', 'id') : (String(answer).match(/^[\w-]{10,100}$/) || [])[0];
  const bad = j && (/reject|error|invalid|fail/i.test(String(pick('status', 'clearancestatus', 'reportingstatus', 'result') || '')) || String(pick('status', 'success')) === '0' || pick('success') === false || (pick('errormessage', 'error_message') && !ref));
  if (!ref && !bad) return false;
  await M(ED).update({ state: bad ? 'rejected' : 'cleared', ...(bad ? {} : { reference: String(ref).slice(0, 250), ack: String(pick('ackno', 'acknowledgement') ?? '').slice(0, 250) || null }), ...(pick('signedqrcode', 'qrcode', 'qr') ? { qr_text: String(pick('signedqrcode', 'qrcode', 'qr')) } : {}), response: String(answer).slice(0, 60000) }, { where: { id } });
  return true;
};
button(ED, 'cf_answer', async () => ask('Answer of the Tax Office', 'cf_answer_text', { kind: 'text', label: 'Answer (JSON) or the number given', message: 'For a document you uploaded by hand: paste the answer, or only the reference number (IRN, UUID, folio).' }));
button(ED, 'cf_answer_text', async (ids, kw) => { const e = await row(ED, ids[0]); if (!['ready', 'submitted'].includes(e.state)) throw err(422, 'Build the document first.'); if (!(await takeAnswer(e.id, String(kw.value || '').trim()))) throw err(422, 'No reference number was found in this text.'); return true; });
button(ED, 'cf_download', async (ids) => { const e = await row(ED, ids[0]); if (!e.payload) throw err(422, 'Build the document first.'); const xml = e.payload.startsWith('<'); return { type: 'cf.download', download: { filename: `${String(e.name).replace(/[^\w-]+/g, '_')}.${xml ? 'xml' : 'json'}`, mime: xml ? 'application/xml' : 'application/json', content: e.payload } }; });
hook('beforeUnlink', async (m, ids) => { if (m === ED) for (const e of await byIds(ED, ids)) if (['submitted', 'cleared'].includes(e.state)) throw err(422, 'A submitted e-invoice cannot be deleted.'); });

const drawEinvoice = ({ e, d, code, ref }) => {
  const pg = new docgen.Page();
  pg.text(30, 26, d.credit ? 'TAX CREDIT NOTE' : 'TAX INVOICE', 15, true).text(300, 30, d.mv.name, 11, true);
  if (code) { const s = Math.min(3, 130 / code.length); code.forEach((line, y) => { let run = 0; for (let x = 0; x <= line.length; x += 1) { if (line[x]) run += 1; else if (run) { pg.ops.push(`${(435 + (x - run) * s).toFixed(2)} ${(842 - 22 - (y + 1) * s).toFixed(2)} ${(run * s).toFixed(2)} ${s.toFixed(2)} re f`); run = 0; } } }); }
  const who = (p) => [p.name, p.street, [p.zip, p.city, p.state, p.country].filter(Boolean).join(' '), p.vat && `Tax no. ${p.vat}`].filter(Boolean).join('\n');
  pg.field(30, 60, 195, 80, 'Seller', who(d.seller)).field(225, 60, 195, 80, 'Buyer', who(d.buyer));
  pg.field(30, 140, 130, 30, 'Date', d.date).field(160, 140, 130, 30, 'Currency', d.currency).field(290, 140, 130, 30, 'Status', new Map(F(ED).state.selection).get(e.state));
  pg.field(30, 170, 535, 34, 'Reference of the tax office', e.reference || 'Not cleared yet', 7).field(30, 204, 535, 28, 'Document hash', e.hash || '', 7);
  let y = 245; const cols = [[30, '#'], [50, 'Description'], [300, 'Qty'], [345, 'Price'], [405, 'Amount'], [460, 'Tax %'], [505, 'Tax']];
  pg.box(30, y, 535, 14); cols.forEach(([x, c]) => pg.text(x + 2, y + 3, c, 7, true)); y += 17;
  for (const l of d.lines.slice(0, 36)) { [l.no, l.name.slice(0, 62), l.qty, l.price.toFixed(2), l.sub.toFixed(2), l.pct, l.tax.toFixed(2)].forEach((v, i) => pg.text(cols[i][0] + 2, y, String(v), 7)); y += 12; }
  if (d.lines.length > 36) { pg.text(52, y, `and ${d.lines.length - 36} more line(s)`, 7); y += 12; }
  y += 8; [['Untaxed', d.untaxed], ['Tax', d.tax], ['Total', d.total]].forEach(([l, v]) => { pg.text(405, y, l, 8, true).text(490, y, `${v.toFixed(2)} ${d.currency}`, 8, l === 'Total'); y += 13; });
  docgen.footer(pg, { ref, companyName: d.seller.name }, 'E-Invoice');
  return [pg];
};
docgen.addDoc({ id: 9013, name: 'E-Invoice', model: ED, load: async (id) => { const e = await row(ED, id); if (!e) throw err(404, 'E-invoice not found.'); const t = e.qr_text || e.reference; return { e, d: await invoiceData(await row(MOVE, e.move_id)), code: t ? qr(t) : null, ref: e.name }; }, draw: drawEinvoice });

Object.assign(fin.KINDS, { gstr1: { model: MOVE, run: gstr1 }, gstr3b: { model: MOVE, run: gstr3b }, withholding_report: { model: MOVE, run: withholdingReport }, schedule3_bs: { model: MOVE, run: schedule3bs }, schedule3_pl: { model: MOVE, run: schedule3pl } });
for (const k of ['schedule3_bs', 'schedule3_pl']) fin.SCOPED.add(k);

module.exports = { takeAnswer, supplyOf, withhold, tlv, GSTIN };
