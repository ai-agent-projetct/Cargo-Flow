// Invoicing for instances whose journal entries are clone records (CargoFlo):
// Odoo 15 account.move / account.move.line / account.payment behaviour on the
// dw_* tables, plus the instance's own flows around it (vendor-bill approval,
// pro-forma invoices, Create Invoice / Vendor Bill from shipment charges).
//
// Amounts: invoice lines carry quantity x price_unit less discount; taxes are
// percent / fixed / division / group (price-included handled); a draft
// invoice keeps one tax line per tax and one receivable/payable line.
// Payments post an outstanding/counterpart pair and are matched to invoices
// through account.partial.reconcile, from which residuals and payment_state
// follow, as in Odoo.
// ponytail: no tax cascading (include_base_amount), no cash rounding, no
// fiscal-position mapping, no cash-basis taxes; add when the instance's
// masters show they are used.
const { Op } = require('sequelize');
const R = require('./registry');
const { button, hook } = require('./methods');

const orm = () => require('./orm');
const M = (m) => R.MODELS[m];
const err = (status, message) => Object.assign(new Error(message), { statusCode: status });
const num = (v) => Number(v) || 0;
const r2 = (x) => Math.round((num(x) + Number.EPSILON * Math.sign(num(x))) * 100) / 100;
const zero = (x) => Math.abs(num(x)) < 0.005;
const today = () => require('./orm').today();
const idOf = (v) => (Array.isArray(v) ? v[0] : v);
const list = (v) => (Array.isArray(v) ? v : (typeof v === 'string' && v ? JSON.parse(v) : []));
const S = (v) => (v === null || v === undefined || v === false ? null : String(idOf(v)));
const dc = (bal) => ({ balance: bal, debit: bal > 0 ? bal : 0, credit: bal < 0 ? -bal : 0 });

const INVOICE_TYPES = ['out_invoice', 'out_refund', 'in_invoice', 'in_refund', 'out_receipt', 'in_receipt'];
const isInvoice = (t) => INVOICE_TYPES.includes(t);
const isSale = (t) => /^out_/.test(t || '');
// Sign of the product lines' balance (credit on customer invoices).
const lineSign = (t) => (['out_invoice', 'out_receipt', 'in_refund'].includes(t) ? -1 : 1);
const REVERSE = { out_invoice: 'out_refund', in_invoice: 'in_refund', out_refund: 'out_invoice', in_refund: 'in_invoice', out_receipt: 'out_refund', in_receipt: 'in_refund', entry: 'entry' };
const TYPE_LABEL = { out_invoice: 'Customer Invoice', out_refund: 'Credit Note', in_invoice: 'Vendor Bill', in_refund: 'Refund', out_receipt: 'Sales Receipt', in_receipt: 'Purchase Receipt', entry: 'Journal Entry' };
const editable = (state) => !state || state === 'draft' || state === 'sent';

// ── Company, currency, accounts, journals ────────────────────────────────────
// The working company: the one given, else the company the instance's user
// worked in when the masters were read, else the first.
const company = async (id) => (id ? M('res.company').findByPk(S(id), { raw: true }) : null)
  || (R.MASTER_DATA && R.MASTER_DATA.current_company ? M('res.company').findByPk(R.MASTER_DATA.current_company, { raw: true }) : null)
  || M('res.company').findOne({ order: [['id', 'ASC']], raw: true });
const companyCurrency = async (companyId) => { const c = await company(companyId); return c ? S(c.currency_id) : null; };
// Accounts, journals and rates belong to one company in a multi-company chart.
const ofCompany = async (companyId) => { const c = await company(companyId); return c ? { company_id: String(c.id) } : {}; };

/** Company-currency units per unit of `currencyId` on `date`. */
const toCompany = async (currencyId, date, compCur, companyId) => {
  if (!currencyId || !compCur || String(currencyId) === String(compCur) || !M('res.currency.rate')) return 1;
  const own = await ofCompany(companyId);
  const row = await M('res.currency.rate').findOne({ where: { currency_id: String(currencyId), name: { [Op.lte]: date || today() }, ...(own.company_id ? { [Op.or]: [{ company_id: own.company_id }, { company_id: null }] } : {}) }, order: [['name', 'DESC']], raw: true });
  return row && num(row.rate) > 0 ? 1 / num(row.rate) : 1;
};

const JOURNAL_ORDER = [['sequence', 'ASC'], ['type', 'ASC'], ['code', 'ASC']]; // account.journal _order
const accountOfType = async (type, companyId) => M('account.account').findOne({ where: { internal_type: type, deprecated: { [Op.not]: true }, ...(await ofCompany(companyId)) }, order: [['code', 'ASC']], raw: true });
const journalFor = async (moveType, companyId) => {
  const type = isSale(moveType) ? 'sale' : (/^in_/.test(moveType || '') ? 'purchase' : 'general');
  return M('account.journal').findOne({ where: { type, active: { [Op.not]: false }, ...(await ofCompany(companyId)) }, order: JOURNAL_ORDER, raw: true });
};
const bankJournal = async (companyId) => M('account.journal').findOne({ where: { type: { [Op.in]: ['bank', 'cash'] }, active: { [Op.not]: false }, ...(await ofCompany(companyId)) }, order: JOURNAL_ORDER, raw: true });

// ── Taxes ────────────────────────────────────────────────────────────────────
const flatTaxes = async (ids) => {
  const want = list(ids).map(String);
  if (!want.length) return [];
  const rows = await M('account.tax').findAll({ where: { id: { [Op.in]: want } }, order: [['sequence', 'ASC'], ['id', 'ASC']], raw: true });
  const out = [];
  for (const t of rows) {
    if (t.amount_type === 'group') out.push(...(await flatTaxes(t.children_tax_ids)));
    else out.push(t);
  }
  return out;
};

/** Untaxed amount, total and per-tax amounts of one invoice line. */
const lineTaxes = async (taxIds, priceUnit, qty, discount) => {
  const gross = priceUnit * qty * (1 - num(discount) / 100);
  const taxes = await flatTaxes(taxIds);
  const incl = taxes.filter((t) => t.price_include);
  const fixedIncl = incl.filter((t) => t.amount_type === 'fixed').reduce((s, t) => s + num(t.amount) * qty, 0);
  const pctIncl = incl.filter((t) => t.amount_type === 'percent').reduce((s, t) => s + num(t.amount), 0);
  const divIncl = incl.filter((t) => t.amount_type === 'division').reduce((s, t) => s + num(t.amount), 0);
  const untaxed = ((gross - fixedIncl) * (1 - divIncl / 100)) / (1 + pctIncl / 100);
  const out = taxes.map((t) => {
    let amount = 0;
    if (t.amount_type === 'percent') amount = untaxed * num(t.amount) / 100;
    else if (t.amount_type === 'fixed') amount = num(t.amount) * qty;
    else if (t.amount_type === 'division') amount = t.price_include ? gross * num(t.amount) / 100 : untaxed / (1 - num(t.amount) / 100) - untaxed;
    return { tax: t, amount: r2(amount), base: untaxed };
  });
  return { untaxed: r2(untaxed), total: r2(untaxed + out.reduce((s, x) => s + x.amount, 0)), taxes: out };
};

const taxAccount = async (tax, moveType) => {
  const key = /_refund$/.test(moveType) ? 'refund_tax_id' : 'invoice_tax_id';
  const rep = M('account.tax.repartition.line') && await M('account.tax.repartition.line').findOne({ where: { [key]: String(tax.id), repartition_type: 'tax', account_id: { [Op.ne]: null } }, order: [['sequence', 'ASC']], raw: true });
  return rep ? rep.account_id : null;
};

// ── Payment terms ────────────────────────────────────────────────────────────
const dueDate = async (termId, invoiceDate) => {
  const d0 = new Date(`${invoiceDate}T00:00:00Z`);
  if (!termId || !M('account.payment.term.line')) return invoiceDate;
  const lines = await M('account.payment.term.line').findAll({ where: { payment_id: String(termId) }, raw: true });
  let last = d0;
  for (const l of lines) {
    const d = new Date(d0);
    const days = num(l.days);
    if (l.option === 'after_invoice_month') { d.setUTCMonth(d.getUTCMonth() + 1, 0); d.setUTCDate(d.getUTCDate() + days); } else if (l.option === 'day_following_month') { d.setUTCMonth(d.getUTCMonth() + 1, Math.max(1, days)); } else if (l.option === 'day_current_month') { d.setUTCDate(Math.max(1, days)); } else d.setUTCDate(d.getUTCDate() + days);
    if (num(l.day_of_the_month) > 0) d.setUTCDate(num(l.day_of_the_month));
    if (d > last) last = d;
  }
  return last.toISOString().slice(0, 10);
};

// ── Recompute ────────────────────────────────────────────────────────────────
const linesOf = async (moveId) => M('account.move.line').findAll({ where: { move_id: String(moveId) }, order: [['sequence', 'ASC'], ['id', 'ASC']], raw: true });
const isTermLine = (l) => l.exclude_from_invoice_tab && !l.tax_line_id;
const productLines = (lines) => lines.filter((l) => !l.exclude_from_invoice_tab && !l.display_type);

/** Rebuild a draft move's amounts, tax lines and receivable/payable line. */
const recomputeMove = async (id) => {
  const Move = M('account.move');
  const Line = M('account.move.line');
  const move = await Move.findByPk(id, { raw: true });
  if (!move) return;
  const type = move.move_type || 'entry';
  const compCur = await companyCurrency(move.company_id);
  const cur = S(move.currency_id) || compCur;
  const date = move.invoice_date || move.date || today();
  const rate = await toCompany(cur, date, compCur, move.company_id);
  const common = {
    journal_id: move.journal_id, company_id: move.company_id, company_currency_id: compCur, currency_id: cur, partner_id: move.partner_id,
    date: move.date, move_name: move.name, parent_state: move.state || 'draft', move_type: type, ref: move.ref, invoice_date: move.invoice_date,
  };
  if (editable(move.state) && isInvoice(type)) {
    const sign = lineSign(type);
    const journal = move.journal_id ? await M('account.journal').findByPk(move.journal_id, { raw: true }) : null;
    const taxAgg = new Map();
    for (const l of productLines(await linesOf(id))) {
      const qty = l.quantity === null || l.quantity === undefined ? 1 : num(l.quantity);
      const { untaxed, total, taxes } = await lineTaxes(l.tax_ids, num(l.price_unit), qty, l.discount);
      // The instance's charge lines carry their own conversion rate.
      const factor = num(l.currency_exchange_rate) > 0 && cur !== compCur ? num(l.currency_exchange_rate) : rate;
      const amountCur = r2(sign * untaxed);
      await Line.update({
        ...common, quantity: qty, price_subtotal: untaxed, price_total: total, amount_currency: amountCur, ...dc(r2(amountCur * factor)),
        account_id: l.account_id || (journal && journal.default_account_id) || null, amount_residual: 0, amount_residual_currency: 0,
      }, { where: { id: l.id } });
      for (const t of taxes) {
        const a = taxAgg.get(String(t.tax.id)) || { tax: t.tax, amount: 0, base: 0, factor };
        a.amount += t.amount; a.base += t.base;
        taxAgg.set(String(t.tax.id), a);
      }
    }
    await Line.destroy({ where: { move_id: String(id), exclude_from_invoice_tab: true } });
    let seq = 1000;
    for (const a of taxAgg.values()) {
      const amountCur = r2(sign * a.amount);
      if (zero(amountCur)) continue;
      const fallback = (await Line.findOne({ where: { move_id: String(id) }, raw: true }) || {}).account_id;
      await Line.create({
        ...common, move_id: String(id), name: a.tax.name, tax_line_id: String(a.tax.id), tax_group_id: a.tax.tax_group_id, tax_base_amount: r2(a.base * a.factor),
        account_id: (await taxAccount(a.tax, type)) || fallback, amount_currency: amountCur, ...dc(r2(amountCur * a.factor)), quantity: 1, exclude_from_invoice_tab: true, sequence: seq += 1,
      });
    }
    const rest = await linesOf(id);
    const sumCur = r2(rest.reduce((s, l) => s + num(l.amount_currency), 0));
    const sumBal = r2(rest.reduce((s, l) => s + num(l.balance), 0));
    const acc = await accountOfType(isSale(type) ? 'receivable' : 'payable', move.company_id);
    if ((!zero(sumCur) || !zero(sumBal)) && acc) {
      const due = move.invoice_date ? await dueDate(move.invoice_payment_term_id, move.invoice_date) : (move.invoice_date_due || date);
      await Line.create({
        ...common, move_id: String(id), name: move.payment_reference || '', account_id: String(acc.id), amount_currency: -sumCur, ...dc(-sumBal),
        amount_residual: -sumBal, amount_residual_currency: -sumCur, date_maturity: due, quantity: 1, exclude_from_invoice_tab: true, sequence: 9999,
      });
      if (move.invoice_date) await Move.update({ invoice_date_due: due }, { where: { id } });
    }
  } else if (editable(move.state)) {
    // Journal entries (and payment entries): balances from debit/credit.
    for (const l of await linesOf(id)) {
      const bal = r2(num(l.debit) - num(l.credit)) || r2(l.balance);
      const amountCur = cur === compCur || !num(l.amount_currency) ? bal : r2(l.amount_currency);
      await Line.update({ ...common, ...dc(bal), amount_currency: amountCur, amount_residual: bal, amount_residual_currency: amountCur }, { where: { id: l.id } });
    }
    await refreshResiduals((await linesOf(id)).map((l) => l.id), false);
  } else {
    await Line.update({ parent_state: move.state, move_name: move.name }, { where: { move_id: String(id) } });
  }
  await totals(id);
};

const taxTotalsJson = (move, untaxed, tax, total, groups) => JSON.stringify({
  amount_total: total, amount_untaxed: untaxed, formatted_amount_total: total.toFixed(2), formatted_amount_untaxed: untaxed.toFixed(2),
  groups_by_subtotal: { 'Untaxed Amount': groups.map((g) => ({ tax_group_name: g.name, tax_group_amount: g.amount, tax_group_base_amount: g.base, formatted_tax_group_amount: g.amount.toFixed(2), formatted_tax_group_base_amount: g.base.toFixed(2) })) },
  subtotals: [{ name: 'Untaxed Amount', amount: untaxed, formatted_amount: untaxed.toFixed(2) }],
  allow_tax_edition: false,
});

/** Totals, residual, payment state and shipment links of a move. */
const totals = async (id) => {
  const Move = M('account.move');
  const move = await Move.findByPk(id, { raw: true });
  if (!move) return;
  const type = move.move_type || 'entry';
  const lines = await linesOf(id);
  const prod = productLines(lines);
  const taxL = lines.filter((l) => l.tax_line_id);
  const term = lines.filter((l) => isTermLine(l));
  const sum = (ls, k) => r2(ls.reduce((s, l) => s + num(l[k]), 0));
  const vals = {};
  if (isInvoice(type)) {
    const sign = lineSign(type);
    const untaxed = r2(prod.reduce((s, l) => s + num(l.price_subtotal), 0));
    const tax = r2(sign * sum(taxL, 'amount_currency'));
    const total = r2(untaxed + tax);
    const residual = editable(move.state) ? total : r2(Math.abs(sum(term, 'amount_residual_currency')));
    Object.assign(vals, {
      amount_untaxed: untaxed, amount_tax: tax, amount_total: total, amount_residual: residual,
      amount_untaxed_signed: -sum(prod, 'balance'), amount_tax_signed: -sum(taxL, 'balance'), amount_total_signed: r2(-sum(prod, 'balance') - sum(taxL, 'balance')),
      amount_total_in_currency_signed: r2(-sum(prod, 'amount_currency') - sum(taxL, 'amount_currency')),
      amount_residual_signed: editable(move.state) ? r2(-sum(prod, 'balance') - sum(taxL, 'balance')) : sum(term, 'amount_residual'),
    });
    vals.payment_state = await paymentState(move, residual, total, term);
  } else {
    const total = sum(lines, 'debit');
    Object.assign(vals, { amount_untaxed: total, amount_tax: 0, amount_total: total, amount_residual: 0, amount_total_signed: total, amount_untaxed_signed: total, amount_tax_signed: 0, amount_residual_signed: 0, amount_total_in_currency_signed: total, payment_state: 'not_paid' });
  }
  // Shipment / job links kept on the move from its lines.
  for (const [k, f] of Object.entries(R.fieldsOf('account.move'))) {
    if (f.type !== 'many2many' || f.store === false) continue;
    const lf = Object.entries(R.fieldsOf('account.move.line')).find(([, x]) => x.type === 'many2one' && x.relation === f.relation && x.store !== false);
    if (lf && /shipment|job/.test(f.relation)) vals[k] = [...new Set(lines.map((l) => Number(l[lf[0]])).filter(Boolean))];
  }
  const cols = Move.rawAttributes;
  await Move.update(Object.fromEntries(Object.entries(vals).filter(([k]) => cols[k])), { where: { id } });
};

/** The totals box under the invoice lines (widget account-tax-totals-field). */
const taxTotals = async (move) => {
  if (!isInvoice(move.move_type)) return 'false';
  const sign = lineSign(move.move_type);
  const groups = new Map();
  for (const l of (await linesOf(move.id)).filter((x) => x.tax_line_id)) {
    const g = groups.get(String(l.tax_group_id)) || { name: 'Taxes', amount: 0, base: 0 };
    g.amount = r2(g.amount + sign * num(l.amount_currency)); g.base = r2(g.base + Math.abs(num(l.tax_base_amount)));
    groups.set(String(l.tax_group_id), g);
  }
  for (const [gid, g] of groups) {
    const row = gid !== 'null' && M('account.tax.group') ? await M('account.tax.group').findByPk(gid, { raw: true }) : null;
    if (row) g.name = row.name;
  }
  return taxTotalsJson(move, num(move.amount_untaxed), num(move.amount_tax), num(move.amount_total), [...groups.values()]);
};

const paymentState = async (move, residual, total, term) => {
  if (move.state !== 'posted') return 'not_paid';
  if (!zero(residual) && !zero(total - residual)) return 'partial';
  if (!zero(residual)) return 'not_paid';
  const ids = term.map((l) => String(l.id));
  const partials = await M('account.partial.reconcile').findAll({ where: { [Op.or]: [{ debit_move_id: { [Op.in]: ids } }, { credit_move_id: { [Op.in]: ids } }] }, raw: true });
  const other = partials.map((p) => (ids.includes(String(p.debit_move_id)) ? p.credit_move_id : p.debit_move_id));
  const lines = other.length ? await M('account.move.line').findAll({ where: { id: { [Op.in]: other } }, raw: true }) : [];
  const moves = lines.length ? await M('account.move').findAll({ where: { id: { [Op.in]: [...new Set(lines.map((l) => l.move_id))] } }, raw: true }) : [];
  if (moves.length && moves.every((m) => String(m.reversed_entry_id) === String(move.id))) return 'reversed';
  const payments = moves.filter((m) => m.payment_id);
  if (!payments.length) return 'paid';
  const pays = await M('account.payment').findAll({ where: { id: { [Op.in]: payments.map((m) => m.payment_id) } }, raw: true });
  return pays.every((p) => p.is_matched) ? 'paid' : 'in_payment';
};

// ── Reconciliation ───────────────────────────────────────────────────────────
const reconcilable = async (accountId) => {
  if (!accountId) return false;
  const a = await M('account.account').findByPk(accountId, { raw: true });
  return !!a && (a.reconcile || ['receivable', 'payable'].includes(a.internal_type));
};

/** Residuals of lines from their partial reconciliations. */
const refreshResiduals = async (lineIds, withTotals = true) => {
  const P = M('account.partial.reconcile');
  const moves = new Set();
  for (const id of [...new Set(lineIds.map(String))]) {
    const l = await M('account.move.line').findByPk(id, { raw: true });
    if (!l) continue;
    if (!(await reconcilable(l.account_id))) {
      await M('account.move.line').update({ amount_residual: 0, amount_residual_currency: 0, reconciled: false }, { where: { id } });
      continue;
    }
    const asDebit = await P.findAll({ where: { debit_move_id: id }, raw: true });
    const asCredit = await P.findAll({ where: { credit_move_id: id }, raw: true });
    const res = r2(num(l.balance) - asDebit.reduce((s, p) => s + num(p.amount), 0) + asCredit.reduce((s, p) => s + num(p.amount), 0));
    const resCur = r2(num(l.amount_currency) - asDebit.reduce((s, p) => s + num(p.debit_amount_currency), 0) + asCredit.reduce((s, p) => s + num(p.credit_amount_currency), 0));
    await M('account.move.line').update({ amount_residual: res, amount_residual_currency: resCur, reconciled: zero(res) && (asDebit.length + asCredit.length) > 0 }, { where: { id } });
    moves.add(l.move_id);
  }
  if (withTotals) for (const mid of moves) await totals(mid);
};

/** Match a debit line with a credit line for up to `limit`. */
const reconcilePair = async (debit, credit, limit = Infinity) => {
  const d = await M('account.move.line').findByPk(debit.id || debit, { raw: true });
  const c = await M('account.move.line').findByPk(credit.id || credit, { raw: true });
  const amount = r2(Math.min(num(d.amount_residual), -num(c.amount_residual), limit));
  if (amount <= 0) return 0;
  const part = (l) => (zero(l.balance) ? amount : r2(amount * num(l.amount_currency) / num(l.balance)));
  await M('account.partial.reconcile').create({
    debit_move_id: String(d.id), credit_move_id: String(c.id), amount, debit_amount_currency: Math.abs(part(d)), credit_amount_currency: Math.abs(part(c)),
    debit_currency_id: d.currency_id, credit_currency_id: c.currency_id, company_id: d.company_id, max_date: [d.date, c.date].filter(Boolean).sort().pop() || today(),
  });
  await refreshResiduals([d.id, c.id]);
  const [d2, c2] = await Promise.all([d.id, c.id].map((x) => M('account.move.line').findByPk(x, { raw: true })));
  if (d2.reconciled && c2.reconciled && M('account.full.reconcile')) {
    const full = await M('account.full.reconcile').create({ name: '/' });
    await full.update({ name: `A${full.id}` });
    await M('account.move.line').update({ full_reconcile_id: String(full.id), matching_number: `A${full.id}` }, { where: { id: { [Op.in]: [d.id, c.id] } } });
  }
  return amount;
};

const unreconcile = async (lineIds) => {
  const ids = lineIds.map(String);
  if (!ids.length) return;
  const P = M('account.partial.reconcile');
  const partials = await P.findAll({ where: { [Op.or]: [{ debit_move_id: { [Op.in]: ids } }, { credit_move_id: { [Op.in]: ids } }] }, raw: true });
  if (!partials.length) return;
  const touched = [...new Set(partials.flatMap((p) => [p.debit_move_id, p.credit_move_id]))];
  await P.destroy({ where: { id: { [Op.in]: partials.map((p) => p.id) } } });
  await M('account.move.line').update({ full_reconcile_id: null, matching_number: null }, { where: { id: { [Op.in]: touched } } });
  await refreshResiduals(touched);
};

// ── Posting ──────────────────────────────────────────────────────────────────
const nameFor = async (move) => {
  const j = await M('account.journal').findByPk(move.journal_id, { raw: true });
  const d = new Date(`${move.date || today()}T00:00:00Z`);
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  let prefix = j.type === 'sale' ? `${j.code}/${y}/` : `${j.code}/${y}/${mo}/`;
  if (j.refund_sequence && /_refund$/.test(move.move_type)) prefix = `R${prefix}`;
  const last = await M('account.move').findOne({ where: { journal_id: String(j.id), sequence_prefix: prefix }, order: [['sequence_number', 'DESC']], raw: true });
  const n = (last ? num(last.sequence_number) : 0) + 1;
  return { name: `${prefix}${String(n).padStart(j.type === 'sale' ? 5 : 4, '0')}`, sequence_prefix: prefix, sequence_number: n };
};

// What other modules add around posting: check(move, lines) may refuse it,
// posted(id) and opened(id) (back to draft, cancelled) follow it.
const LISTEN = { check: [], posted: [], opened: [] };
const tell = async (kind, ...a) => { for (const fn of LISTEN[kind]) await fn(...a); };

const post = async (ids) => {
  const Move = M('account.move');
  for (const id of ids) {
    let move = await Move.findByPk(id, { raw: true });
    if (!move || move.state === 'posted') continue;
    if (move.state === 'cancel') throw err(422, 'You cannot post a cancelled entry.');
    if (!move.journal_id) throw err(422, 'The journal is required to post the entry.');
    const type = move.move_type || 'entry';
    if (isInvoice(type)) {
      if (!move.partner_id) throw err(422, `The field '${isSale(type) ? 'Customer' : 'Vendor'}' is required, please complete it to validate the ${TYPE_LABEL[type]}.`);
      if (!productLines(await linesOf(id)).length) throw err(422, 'You need to add a line before posting.');
      const d = move.invoice_date || today();
      await Move.update({ invoice_date: d, date: d }, { where: { id } });
    }
    await recomputeMove(id);
    const lines = await linesOf(id);
    if (lines.some((l) => !l.display_type && !l.account_id)) throw err(422, 'Every line needs an account. Set one on the line or a default account on the journal.');
    if (isInvoice(type) && !lines.some((l) => isTermLine(l))) {
      throw err(422, `No ${isSale(type) ? 'receivable' : 'payable'} account is configured. Add one in Accounting > Configuration (an account of type ${isSale(type) ? 'Receivable' : 'Payable'}).`);
    }
    if (!zero(lines.reduce((s, l) => s + num(l.balance), 0))) throw err(422, 'The entry is not balanced: total debit must equal total credit.');
    move = await Move.findByPk(id, { raw: true });
    await tell('check', move, lines);
    const seq = !move.name || move.name === '/' ? await nameFor(move) : {};
    await Move.update({ ...seq, state: 'posted', posted_before: true }, { where: { id } });
    await M('account.move.line').update({ parent_state: 'posted', move_name: seq.name || move.name }, { where: { move_id: String(id) } });
    await refreshResiduals(lines.map((l) => l.id), false);
    await totals(id);
    await syncCharges(id);
    await tell('posted', id);
  }
  return true;
};

const toDraft = async (ids) => {
  for (const id of ids) {
    const lines = await linesOf(id);
    await unreconcile(lines.map((l) => l.id));
    await M('account.move').update({ state: 'draft' }, { where: { id } });
    await recomputeMove(id);
    await syncCharges(id);
    await tell('opened', id);
  }
  return true;
};

const cancel = async (ids) => {
  for (const id of ids) {
    const m = await M('account.move').findByPk(id, { raw: true });
    if (m && m.state === 'posted') throw err(422, 'Only draft entries can be cancelled. Reset it to draft first.');
    await M('account.move').update({ state: 'cancel' }, { where: { id } });
    await M('account.move.line').update({ parent_state: 'cancel' }, { where: { move_id: String(id) } });
    await syncCharges(id);
    await tell('opened', id);
  }
  return true;
};

// ── Hooks: defaults, create/write, delete ────────────────────────────────────
hook('defaults', async (m, ctx = {}) => {
  if (m === 'account.move') {
    const type = ctx.default_move_type || 'entry';
    const c = await company();
    const j = ctx.default_move_type ? await journalFor(type, c && c.id) : null;
    return {
      move_type: type, state: 'draft', name: '/', date: today(), payment_state: 'not_paid', ...(j ? { journal_id: j.id, currency_id: S(j.currency_id) || (c && S(c.currency_id)) } : (c ? { currency_id: S(c.currency_id) } : {})), ...(c ? { company_id: c.id } : {}),
    };
  }
  if (m === 'account.move.line') return { quantity: 1, discount: 0 };
  if (m === 'account.payment') {
    const c = await company();
    const j = await bankJournal(c && c.id);
    return { payment_type: ctx.default_payment_type || 'inbound', partner_type: ctx.default_partner_type || 'customer', date: today(), state: 'draft', ...(j ? { journal_id: j.id } : {}), ...(c ? { currency_id: S((j && j.currency_id) || c.currency_id), company_id: c.id } : {}) };
  }
  if (m === 'account.payment.register') return registerDefaults(ctx);
  if (m === 'account.move.reversal') {
    const ids = (ctx.active_ids || (ctx.active_id ? [ctx.active_id] : [])).map(Number);
    const first = ids.length ? await M('account.move').findByPk(ids[0], { raw: true }) : null;
    return { move_ids: ids, move_type: first ? first.move_type : 'entry', residual: first ? num(first.amount_residual) : 0, date: today(), date_mode: 'custom', refund_method: 'refund', journal_id: first ? Number(first.journal_id) || false : false };
  }
  return {};
});

// Fields of a payment that live on its journal entry (_inherits).
const PAY_ON_MOVE = ['name', 'date', 'journal_id', 'ref', 'currency_id', 'partner_id'];

hook('beforeCreate', async (m, vals, ctx = {}) => {
  if (m === 'account.move') {
    if (!vals.journal_id) { const j = await journalFor(vals.move_type, vals.company_id); if (j) vals.journal_id = j.id; }
    if (!vals.name) vals.name = '/';
  }
  if (m === 'account.move.line' && vals.move_id) {
    const mv = await M('account.move').findByPk(idOf(vals.move_id), { raw: true });
    if (mv && !vals.currency_id) vals.currency_id = mv.currency_id;
    if (mv && !vals.account_id && isInvoice(mv.move_type) && !vals.display_type) {
      const j = mv.journal_id ? await M('account.journal').findByPk(mv.journal_id, { raw: true }) : null;
      if (j && j.default_account_id) vals.account_id = j.default_account_id;
    }
  }
  if (m === 'account.payment' && !vals.move_id) {
    const j = vals.journal_id ? await M('account.journal').findByPk(idOf(vals.journal_id), { raw: true }) : await bankJournal(vals.company_id);
    if (!j) throw err(422, 'Define a Bank or Cash journal before registering payments.');
    const c = await company(vals.company_id || j.company_id);
    const move = await M('account.move').create({
      move_type: 'entry', state: 'draft', name: '/', journal_id: String(j.id), date: vals.date || today(), ref: vals.ref || null, partner_id: S(vals.partner_id),
      currency_id: S(vals.currency_id) || S(j.currency_id) || (c && S(c.currency_id)), company_id: c ? String(c.id) : null, payment_state: 'not_paid',
    });
    vals.move_id = move.id;
  }
  return vals;
});

// Journal items of a posted entry: amounts, accounts and taxes stay as
// posted, and no item is removed (Odoo: reset the entry to draft first).
const LINE_LOCKED = ['debit', 'credit', 'balance', 'amount_currency', 'price_unit', 'quantity', 'discount', 'account_id', 'tax_ids', 'tax_line_id', 'tax_base_amount', 'currency_id', 'move_id', 'product_id', 'display_type', 'price_subtotal', 'price_total'];
const postedOf = async (lineIds) => {
  const ls = await M('account.move.line').findAll({ where: { id: { [Op.in]: lineIds } }, attributes: ['move_id'], raw: true });
  const mids = [...new Set(ls.map((l) => l.move_id).filter(Boolean))];
  return mids.length ? M('account.move').count({ where: { id: { [Op.in]: mids }, state: 'posted' } }) : 0;
};
hook('beforeWrite', async (m, ids, vals) => {
  if (m === 'account.move.line' && ids.length && Object.keys(vals).some((k) => LINE_LOCKED.includes(k)) && await postedOf(ids)) {
    throw err(422, 'You cannot modify a posted entry. Reset it to draft first.');
  }
  if (m === 'account.move' && ids.length) {
    const rows = await M('account.move').findAll({ where: { id: { [Op.in]: ids } }, raw: true });
    const locked = Object.keys(vals).filter((k) => !['ref', 'narration', 'is_move_sent', 'payment_reference', 'invoice_user_id', 'state', 'to_check'].includes(k));
    if (locked.length && rows.some((r) => r.state === 'posted')) throw err(422, 'You cannot modify a posted entry. Reset it to draft first.');
  }
  if (m === 'account.payment') {
    const moveVals = Object.fromEntries(Object.entries(vals).filter(([k]) => PAY_ON_MOVE.includes(k)).map(([k, v]) => [k, ['journal_id', 'currency_id', 'partner_id'].includes(k) ? S(v) : v]));
    if (Object.keys(moveVals).length) {
      const pays = await M('account.payment').findAll({ where: { id: { [Op.in]: ids } }, raw: true });
      await M('account.move').update(moveVals, { where: { id: { [Op.in]: pays.map((p) => p.move_id) } } });
    }
  }
  return vals;
});

hook('afterWrite', async (m, ids, vals = {}, ctx, created) => {
  if (m === 'account.move') for (const id of ids) await recomputeMove(id);
  if (m === 'account.move.line') {
    const rows = await M('account.move.line').findAll({ where: { id: { [Op.in]: ids } }, attributes: ['move_id'], raw: true });
    for (const mid of new Set(rows.map((r) => r.move_id))) {
      const mv = await M('account.move').findByPk(mid, { raw: true });
      if (mv && editable(mv.state)) await recomputeMove(mid);
    }
  }
  if (m === 'account.payment') for (const id of ids) await syncPayment(id, created ? vals : null);
  if (m === 'account.account') {
    for (const a of await M('account.account').findAll({ where: { id: { [Op.in]: ids } }, raw: true })) {
      const t = a.user_type_id ? await M('account.account.type').findByPk(a.user_type_id, { raw: true }) : null;
      if (t) await M('account.account').update({ internal_type: t.type, internal_group: t.internal_group, user_type_internal_group: t.internal_group }, { where: { id: a.id } });
    }
  }
});

hook('beforeUnlink', async (m, ids) => {
  if (m === 'account.move.line' && ids.length && await postedOf(ids)) throw err(422, 'You cannot delete an item linked to a posted entry.');
  if (m === 'account.move') {
    const rows = await M('account.move').findAll({ where: { id: { [Op.in]: ids } }, raw: true });
    if (rows.some((r) => r.posted_before || r.state === 'posted')) throw err(422, 'You cannot delete an entry which has been posted once.');
  }
  if (m === 'account.payment') {
    const rows = await M('account.payment').findAll({ where: { id: { [Op.in]: ids } }, raw: true });
    const moves = await M('account.move').findAll({ where: { id: { [Op.in]: rows.map((r) => r.move_id).filter(Boolean) } }, raw: true });
    if (moves.some((r) => r.state === 'posted')) throw err(422, 'You cannot delete a posted payment. Reset it to draft first.');
    await M('account.move.line').destroy({ where: { move_id: { [Op.in]: moves.map((x) => String(x.id)) } } });
    await M('account.move').destroy({ where: { id: { [Op.in]: moves.map((x) => x.id) } } });
  }
});

// Lines: product picked -> label, unit, price; quantities -> subtotal.
hook('onchange', async (m, values) => {
  if (m !== 'account.move.line' && m !== 'pro.forma.invoice.line') return {};
  const out = {};
  const pid = idOf(values.product_id);
  if (pid && !values.name && M('product.product')) {
    const p = await M('product.product').findByPk(pid, { raw: true });
    if (p) {
      out.name = orm().displayOf('product.product', p);
      if (!num(values.price_unit) && num(p.lst_price || p.list_price)) out.price_unit = num(p.lst_price || p.list_price);
      if (!values.product_uom_id && p.uom_id) out.product_uom_id = Number(p.uom_id);
    }
  }
  const { untaxed, total } = await lineTaxes(values.tax_ids, num(out.price_unit ?? values.price_unit), values.quantity === undefined ? 1 : num(values.quantity), values.discount);
  out.price_subtotal = untaxed;
  if (m === 'account.move.line') out.price_total = total;
  return out;
});

// ── Payments ─────────────────────────────────────────────────────────────────
const paymentAccounts = async (pay, move) => {
  const j = await M('account.journal').findByPk(move.journal_id, { raw: true });
  const c = await company(move.company_id);
  const inbound = pay.payment_type === 'inbound';
  const ml = pay.payment_method_line_id && M('account.payment.method.line') ? await M('account.payment.method.line').findByPk(pay.payment_method_line_id, { raw: true }) : null;
  const outstanding = S(pay.outstanding_account_id) || (ml && S(ml.payment_account_id))
    || (c && S(inbound ? c.account_journal_payment_debit_account_id : c.account_journal_payment_credit_account_id)) || (j && S(j.default_account_id));
  const dest = S(pay.destination_account_id) || S((await accountOfType(pay.partner_type === 'supplier' ? 'payable' : 'receivable', pay.company_id) || {}).id);
  return { outstanding, dest, matched: !!j && String(outstanding) === String(j.default_account_id) };
};

/** Keep a draft payment's journal entry in line with the payment. */
const syncPayment = async (payId, created, writeoff = null) => {
  const pay = await M('account.payment').findByPk(payId, { raw: true });
  if (!pay || !pay.move_id) return;
  if (created) {
    const moveVals = Object.fromEntries(Object.entries(created).filter(([k]) => PAY_ON_MOVE.includes(k) && k !== 'name').map(([k, v]) => [k, ['journal_id', 'currency_id', 'partner_id'].includes(k) ? S(v) : v]));
    await M('account.move').update({ ...moveVals, payment_id: String(payId) }, { where: { id: pay.move_id } });
  }
  const move = await M('account.move').findByPk(pay.move_id, { raw: true });
  const acc = await paymentAccounts(pay, move);
  await M('account.payment').update({ outstanding_account_id: acc.outstanding, destination_account_id: acc.dest, is_matched: acc.matched }, { where: { id: payId } });
  if (!editable(move.state)) return;
  const compCur = await companyCurrency(move.company_id);
  const cur = S(move.currency_id) || compCur;
  const factor = await toCompany(cur, move.date, compCur, move.company_id);
  const liqCur = r2((pay.payment_type === 'inbound' ? 1 : -1) * num(pay.amount));
  const woCur = writeoff ? r2((pay.payment_type === 'inbound' ? 1 : -1) * writeoff.amount) : 0;
  const base = { move_id: String(move.id), partner_id: S(pay.partner_id) || move.partner_id, payment_id: String(payId), currency_id: cur, date_maturity: move.date, quantity: 1 };
  const who = pay.partner_type === 'supplier' ? 'Vendor' : 'Customer';
  await M('account.move.line').destroy({ where: { move_id: String(move.id) } });
  await M('account.move.line').create({ ...base, name: move.ref || `${who} Payment`, account_id: acc.outstanding, amount_currency: liqCur, ...dc(r2(liqCur * factor)), sequence: 10 });
  if (woCur) await M('account.move.line').create({ ...base, name: writeoff.label || 'Write-Off', account_id: S(writeoff.account_id), amount_currency: woCur, ...dc(r2(woCur * factor)), sequence: 20 });
  await M('account.move.line').create({ ...base, name: move.ref || `${who} Payment`, account_id: acc.dest, amount_currency: -r2(liqCur + woCur), ...dc(-r2((liqCur + woCur) * factor)), sequence: 30 });
  await recomputeMove(move.id);
};

const counterpartLine = async (pay) => {
  const lines = await linesOf(pay.move_id);
  return lines.find((l) => String(l.account_id) === String(pay.destination_account_id)) || null;
};

const reconciledMoves = async (pay) => {
  const cl = await counterpartLine(pay);
  if (!cl) return [];
  const partials = await M('account.partial.reconcile').findAll({ where: { [Op.or]: [{ debit_move_id: String(cl.id) }, { credit_move_id: String(cl.id) }] }, raw: true });
  const other = partials.map((p) => (String(p.debit_move_id) === String(cl.id) ? p.credit_move_id : p.debit_move_id));
  if (!other.length) return [];
  const lines = await M('account.move.line').findAll({ where: { id: { [Op.in]: other } }, raw: true });
  return M('account.move').findAll({ where: { id: { [Op.in]: [...new Set(lines.map((l) => l.move_id))] } }, raw: true });
};

const { registerCompute, registerDisplay } = require('./orm');

// Odoo 15 account.move name_get (_get_move_display_name with show_ref).
const DRAFT_NAME = {
  out_invoice: 'Draft Invoice', out_refund: 'Draft Credit Note', in_invoice: 'Draft Bill', in_refund: 'Draft Vendor Credit Note',
  out_receipt: 'Draft Sales Receipt', in_receipt: 'Draft Purchase Receipt', entry: 'Draft Entry',
};
// Reset to Draft: posted or cancelled, unless the journal locks posted entries.
registerCompute('account.move', 'show_reset_to_draft_button', async (r) => {
  if (!['posted', 'cancel'].includes(r.state)) return false;
  const j = r.journal_id && R.MODELS['account.journal'] ? await R.MODELS['account.journal'].findByPk(r.journal_id, { raw: true }) : null;
  return !(j && j.restrict_mode_hash_table);
});
registerDisplay('account.move', (r) => {
  const named = r.name && r.name !== '/';
  const base = r.state === 'draft' ? `${DRAFT_NAME[r.move_type] || 'Draft Entry'}${named ? ` ${r.name}` : ` (* ${r.id})`}` : (named ? r.name : '/');
  const ref = r.ref ? ` (${String(r.ref).slice(0, 50)}${String(r.ref).length > 50 ? '...' : ''})` : '';
  return base + ref;
});
const payRow = async (r) => r;
registerCompute('account.payment', 'reconciled_invoice_ids', async (r) => (await reconciledMoves(await payRow(r))).filter((m) => isSale(m.move_type)).map((m) => m.id));
registerCompute('account.payment', 'reconciled_invoices_count', async (r) => (await reconciledMoves(r)).filter((m) => isSale(m.move_type)).length);
registerCompute('account.payment', 'reconciled_bill_ids', async (r) => (await reconciledMoves(r)).filter((m) => /^in_/.test(m.move_type)).map((m) => m.id));
registerCompute('account.payment', 'reconciled_bills_count', async (r) => (await reconciledMoves(r)).filter((m) => /^in_/.test(m.move_type)).length);
registerCompute('account.payment', 'is_reconciled', async (r) => { const cl = await counterpartLine(r); return !!cl && zero(cl.amount_residual); });
registerCompute('account.move', 'tax_totals_json', taxTotals);
registerCompute('account.move', 'invoice_payments_widget', async (r) => {
  if (!isInvoice(r.move_type) || r.state !== 'posted') return 'false';
  const term = (await linesOf(r.id)).filter((l) => isTermLine(l)).map((l) => String(l.id));
  if (!term.length) return 'false';
  const partials = await M('account.partial.reconcile').findAll({ where: { [Op.or]: [{ debit_move_id: { [Op.in]: term } }, { credit_move_id: { [Op.in]: term } }] }, raw: true });
  const content = [];
  for (const p of partials) {
    const otherId = term.includes(String(p.debit_move_id)) ? p.credit_move_id : p.debit_move_id;
    const ol = await M('account.move.line').findByPk(otherId, { raw: true });
    const om = ol ? await M('account.move').findByPk(ol.move_id, { raw: true }) : null;
    const j = om && om.journal_id ? await M('account.journal').findByPk(om.journal_id, { raw: true }) : null;
    content.push({ name: om ? om.name : '', journal_name: j ? j.name : '', amount: num(term.includes(String(p.debit_move_id)) ? p.debit_amount_currency : p.credit_amount_currency) || num(p.amount), date: p.max_date, move_id: om ? om.id : false, account_payment_id: om ? Number(om.payment_id) || false : false, ref: om ? om.ref : '', partial_id: p.id });
  }
  return content.length ? JSON.stringify({ title: 'Less Payment', outstanding: false, content }) : 'false';
});

/** Register Payment defaults from the selected invoices/bills. */
const registerDefaults = async (ctx) => {
  const ids = (ctx.active_ids || (ctx.active_id ? [ctx.active_id] : [])).map(Number).filter(Boolean);
  if (!ids.length) return {};
  const moves = await M('account.move').findAll({ where: { id: { [Op.in]: ids } }, raw: true });
  if (moves.some((m) => m.state !== 'posted')) throw err(422, 'You can only register payment for posted journal entries.');
  const lines = [];
  for (const m of moves) for (const l of await linesOf(m.id)) if (isTermLine(l) && !zero(l.amount_residual)) lines.push(l);
  if (!lines.length) throw err(422, "You can't register a payment because there is nothing left to pay on the selected journal items.");
  if (new Set(lines.map((l) => num(l.amount_residual) > 0)).size > 1) throw err(422, "You can't register payments for journal items being either all inbound, either all outbound.");
  const partners = new Set(moves.map((m) => String(m.partner_id)));
  const c = await company(moves[0] && moves[0].company_id);
  const j = await bankJournal(c && c.id);
  const amount = r2(Math.abs(lines.reduce((s, l) => s + num(l.amount_residual_currency), 0)));
  return {
    line_ids: lines.map((l) => l.id), amount, currency_id: Number(moves[0].currency_id) || moves[0].currency_id, payment_date: today(),
    communication: moves.map((m) => m.payment_reference || m.ref || m.name).filter(Boolean).join(' '),
    partner_id: partners.size === 1 ? (Number.isFinite(Number(moves[0].partner_id)) ? Number(moves[0].partner_id) : moves[0].partner_id) : false,
    payment_type: num(lines[0].amount_residual) > 0 ? 'inbound' : 'outbound', partner_type: isSale(moves[0].move_type) ? 'customer' : 'supplier',
    journal_id: j ? j.id : false, company_id: c ? c.id : false, payment_difference: 0, payment_difference_handling: 'open', can_edit_wizard: true, group_payment: true,
  };
};

hook('onchange', async (m, values) => {
  if (m !== 'account.payment.register') return {};
  const lines = list(values.line_ids).length ? await M('account.move.line').findAll({ where: { id: { [Op.in]: list(values.line_ids) } }, raw: true }) : [];
  const due = r2(Math.abs(lines.reduce((s, l) => s + num(l.amount_residual_currency), 0)));
  return { payment_difference: r2(due - num(values.amount)) };
});

button('account.payment.register', 'action_create_payments', async (ids, kw, ctx) => {
  const w = await M('account.payment.register').findByPk(ids[0], { raw: true });
  const lines = await M('account.move.line').findAll({ where: { id: { [Op.in]: list(w.line_ids) } }, order: [['date_maturity', 'ASC'], ['id', 'ASC']], raw: true });
  if (!lines.length) throw err(422, "You can't register a payment because there is nothing left to pay on the selected journal items.");
  if (num(w.amount) <= 0) throw err(422, 'The payment amount must be strictly positive.');
  const due = r2(Math.abs(lines.reduce((s, l) => s + num(l.amount_residual_currency), 0)));
  const diff = r2(due - num(w.amount));
  const writeoff = w.payment_difference_handling === 'reconcile' && !zero(diff) ? { amount: diff, account_id: w.writeoff_account_id, label: w.writeoff_label } : null;
  if (writeoff && !writeoff.account_id) throw err(422, 'Choose the account to post the difference in.');
  const partnerId = w.partner_id || lines[0].partner_id;
  const payId = await orm().create('account.payment', {
    payment_type: w.payment_type, partner_type: w.partner_type, partner_id: partnerId, amount: num(w.amount), currency_id: w.currency_id, journal_id: w.journal_id, date: w.payment_date || today(), ref: w.communication || null,
  }, ctx);
  if (writeoff) await syncPayment(payId, null, writeoff);
  const pay = await M('account.payment').findByPk(payId, { raw: true });
  await post([pay.move_id]);
  const cl = await counterpartLine(await M('account.payment').findByPk(payId, { raw: true }));
  for (const l of lines) {
    if (num(l.amount_residual) > 0) await reconcilePair(l, cl); else await reconcilePair(cl, l);
  }
  for (const mid of new Set(lines.map((l) => l.move_id))) await syncCharges(mid);
  if (ctx && ctx.dont_redirect_to_payments) return true;
  return { type: 'ir.actions.act_window', id: 'm:account.payment', name: 'Payments', res_model: 'account.payment', res_id: payId, views: [[false, 'form']] };
});

// ── Credit notes ─────────────────────────────────────────────────────────────
const COPY_SKIP = new Set(['id', 'move_id', 'balance', 'debit', 'credit', 'amount_currency', 'amount_residual', 'amount_residual_currency', 'reconciled', 'full_reconcile_id', 'matching_number',
  'create_uid', 'write_uid', 'create_date', 'write_date', 'parent_state', 'move_name', 'price_subtotal', 'price_total', 'x_display', 'move_type', 'date', 'invoice_date', 'exclude_from_invoice_tab', 'tax_line_id', 'payment_id']);
const copyLine = (l, swap) => {
  const out = {};
  for (const [k, v] of Object.entries(l)) if (!COPY_SKIP.has(k) && v !== null && v !== undefined) out[k] = v;
  if (out.tax_ids) out.tax_ids = [[6, 0, list(out.tax_ids)]];
  if (swap) { out.debit = num(l.credit); out.credit = num(l.debit); }
  return out;
};

const reverse = async (moveIds, { date, reason, journalId, method = 'refund' }, ctx) => {
  const made = [];
  for (const id of moveIds) {
    const mv = await M('account.move').findByPk(id, { raw: true });
    if (!mv) continue;
    if (mv.state !== 'posted' && isInvoice(mv.move_type)) throw err(422, 'You can only reverse posted moves.');
    const entry = !isInvoice(mv.move_type);
    const src = entry ? await linesOf(id) : productLines(await linesOf(id));
    const newId = await orm().create('account.move', {
      move_type: REVERSE[mv.move_type], partner_id: mv.partner_id, journal_id: journalId || mv.journal_id, currency_id: mv.currency_id, company_id: mv.company_id,
      date: date || today(), ...(entry ? {} : { invoice_date: date || today() }), ref: `Reversal of: ${mv.name}${reason ? `, ${reason}` : ''}`, reversed_entry_id: mv.id, invoice_origin: mv.invoice_origin,
      [entry ? 'line_ids' : 'invoice_line_ids']: src.map((l) => [0, 0, copyLine(l, entry)]),
    }, ctx);
    if (method === 'cancel' || method === 'modify' || entry) {
      await post([newId]);
      const a = (await linesOf(id)).filter((l) => isTermLine(l) || entry);
      const b = (await linesOf(newId)).filter((l) => isTermLine(l) || entry);
      for (const x of a) {
        for (const y of b) {
          if (String(x.account_id) !== String(y.account_id) || !(await reconcilable(x.account_id))) continue;
          if (num(x.amount_residual) > 0 && num(y.amount_residual) < 0) await reconcilePair(x, y);
          else if (num(x.amount_residual) < 0 && num(y.amount_residual) > 0) await reconcilePair(y, x);
        }
      }
    }
    made.push(newId);
    if (method === 'modify') {
      made.push(await orm().create('account.move', {
        move_type: mv.move_type, partner_id: mv.partner_id, journal_id: mv.journal_id, currency_id: mv.currency_id, company_id: mv.company_id, invoice_origin: mv.invoice_origin,
        invoice_line_ids: productLines(await linesOf(id)).map((l) => [0, 0, copyLine(l, false)]),
      }, ctx));
    }
  }
  return made;
};

button('account.move.reversal', 'reverse_moves', async (ids, kw, ctx) => {
  const w = await M('account.move.reversal').findByPk(ids[0], { raw: true });
  const made = await reverse(list(w.move_ids).map(Number), { date: w.date, reason: w.reason, journalId: w.journal_id, method: w.refund_method || 'refund' }, ctx);
  const act = R.U.actions.find((a) => a.res_model === 'account.move');
  const base = { type: 'ir.actions.act_window', id: act ? act.id : 'm:account.move', name: 'Reverse Moves', res_model: 'account.move' };
  return made.length === 1 ? { ...base, res_id: made[0], views: [[false, 'form']] } : { ...base, domain: [['id', 'in', made]] };
});

// ── account.move buttons ─────────────────────────────────────────────────────
const MOVE = 'account.move';
button(MOVE, 'action_post', (ids) => post(ids));
button(MOVE, 'button_draft', (ids) => toDraft(ids));
button(MOVE, 'button_cancel', (ids) => cancel(ids));
button(MOVE, 'action_invoice_sent', async (ids) => { await M(MOVE).update({ is_move_sent: true }, { where: { id: { [Op.in]: ids } } }); return true; });
button(MOVE, 'action_register_payment', async (ids) => ({
  type: 'ir.actions.act_window', name: 'Register Payment', res_model: 'account.payment.register', target: 'new', views: [[false, 'form']],
  context: { active_model: MOVE, active_ids: ids, active_id: ids[0], dont_redirect_to_payments: true },
}));
button(MOVE, 'action_reverse', async (ids) => ({
  type: 'ir.actions.act_window', name: 'Reverse', res_model: 'account.move.reversal', target: 'new', views: [[false, 'form']], context: { active_model: MOVE, active_ids: ids, active_id: ids[0] },
}));
// Vendor bills go through approval at CargoFlo: Send by Email -> Approve.
button(MOVE, 'action_send_vendor_bill_email', async (ids) => {
  for (const id of ids) {
    const mv = await M(MOVE).findByPk(id, { raw: true });
    if (mv.move_type !== 'in_invoice' || mv.state !== 'draft') throw err(422, 'Only draft vendor bills can be sent for approval.');
    if (!mv.partner_id) throw err(422, "The field 'Vendor' is required, please complete it to validate the Vendor Bill.");
    if (!productLines(await linesOf(id)).length) throw err(422, 'You need to add a line before posting.');
  }
  await M(MOVE).update({ state: 'sent' }, { where: { id: { [Op.in]: ids } } });
  await M('account.move.line').update({ parent_state: 'sent' }, { where: { move_id: { [Op.in]: ids.map(String) } } });
  return true;
});
button(MOVE, 'action_approve_vendor_bill', (ids) => post(ids));
button(MOVE, 'action_reject_vendor_bill', async (ids) => {
  await M(MOVE).update({ state: 'draft' }, { where: { id: { [Op.in]: ids } } });
  await M('account.move.line').update({ parent_state: 'draft' }, { where: { move_id: { [Op.in]: ids.map(String) } } });
  return true;
});
// Credit note / refund: settle it against the partner's open invoices/bills.
button(MOVE, 'action_adjust_invoice_against_credit', async (ids) => {
  for (const id of ids) {
    const cn = await M(MOVE).findByPk(id, { raw: true });
    if (cn.state !== 'posted') throw err(422, 'Post the credit note first.');
    const target = cn.move_type === 'out_refund' ? 'out_invoice' : 'in_invoice';
    const open = await M(MOVE).findAll({ where: { move_type: target, state: 'posted', partner_id: cn.partner_id, payment_state: { [Op.in]: ['not_paid', 'partial'] } }, order: [['invoice_date', 'ASC'], ['id', 'ASC']], raw: true });
    if (!open.length) throw err(422, 'There is no open document of this partner to adjust against.');
    for (const inv of open) {
      const a = (await linesOf(id)).find((l) => isTermLine(l) && !zero(l.amount_residual));
      if (!a) break;
      const b = (await linesOf(inv.id)).find((l) => isTermLine(l) && !zero(l.amount_residual));
      if (!b) continue;
      if (num(a.amount_residual) > 0) await reconcilePair(a, b); else await reconcilePair(b, a);
    }
  }
  return true;
});
// Remove one payment from an invoice (the payments widget's "Unreconcile").
button(MOVE, 'js_remove_outstanding_partial', async (ids, kw) => {
  const p = await M('account.partial.reconcile').findByPk(kw.partial_id || (kw.args || [])[0], { raw: true });
  if (p) await unreconcile([p.debit_move_id]);
  return true;
});

// ── account.payment buttons ──────────────────────────────────────────────────
const PAY = 'account.payment';
const payMoves = async (ids) => (await M(PAY).findAll({ where: { id: { [Op.in]: ids } }, raw: true })).map((p) => p.move_id);
button(PAY, 'action_post', async (ids) => {
  for (const p of await M(PAY).findAll({ where: { id: { [Op.in]: ids } }, raw: true })) {
    if (num(p.amount) <= 0) throw err(422, 'The payment amount must be strictly positive.');
    await syncPayment(p.id, null);
    await post([p.move_id]);
  }
  return true;
});
button(PAY, 'action_draft', async (ids) => toDraft(await payMoves(ids)));
button(PAY, 'action_cancel', async (ids) => cancel(await payMoves(ids)));
button(PAY, 'mark_as_sent', async (ids) => { await M(MOVE).update({ is_move_sent: true }, { where: { id: { [Op.in]: await payMoves(ids) } } }); return true; });
button(PAY, 'unmark_as_sent', async (ids) => { await M(MOVE).update({ is_move_sent: false }, { where: { id: { [Op.in]: await payMoves(ids) } } }); return true; });
const openMoves = (name, idsList, moveType) => {
  const act = R.U.actions.find((a) => a.res_model === MOVE);
  return idsList.length === 1
    ? { type: 'ir.actions.act_window', id: act ? act.id : 'm:account.move', name, res_model: MOVE, res_id: idsList[0], views: [[false, 'form']], context: moveType ? { default_move_type: moveType } : {} }
    : { type: 'ir.actions.act_window', id: act ? act.id : 'm:account.move', name, res_model: MOVE, domain: [['id', 'in', idsList]], context: moveType ? { default_move_type: moveType } : {} };
};
button(PAY, 'button_open_invoices', async (ids) => openMoves('Paid Invoices', (await reconciledMoves(await M(PAY).findByPk(ids[0], { raw: true }))).filter((m) => isSale(m.move_type)).map((m) => m.id), 'out_invoice'));
button(PAY, 'button_open_bills', async (ids) => openMoves('Paid Bills', (await reconciledMoves(await M(PAY).findByPk(ids[0], { raw: true }))).filter((m) => /^in_/.test(m.move_type)).map((m) => m.id), 'in_invoice'));
button(PAY, 'button_open_journal_entry', async (ids) => openMoves('Journal Entry', await payMoves(ids.slice(0, 1))));

// ── CargoFlo: charges -> pro-forma / invoice / vendor bill ───────────────────
// Charge models and the invoice-line field that links back to each.
const CHARGES = {
  'house.shipment.charge.revenue': { line: 'house_shipment_charge_revenue_id', doc: 'house_shipment_id', side: 'revenue' },
  'service.job.charge.revenue': { line: 'service_job_charge_revenue_id', doc: 'service_job_id', side: 'revenue' },
  'house.shipment.charge.cost': { line: 'house_shipment_charge_cost_id', doc: 'house_shipment_id', side: 'cost' },
  'service.job.charge.cost': { line: 'service_job_charge_cost_id', doc: 'service_job_id', side: 'cost' },
  'master.shipment.charge.cost': { line: 'master_shipment_charge_cost_id', doc: 'master_shipment_id', side: 'cost' },
};

const chargeLine = (cm, c) => ({
  product_id: c.product_id, name: c.charge_description || c.name || '', quantity: num(c.quantity) || 1, price_unit: num(c.amount_rate),
  product_uom_id: c.uom_id, tax_ids: [[6, 0, list(c.tax_ids)]], ...(c.property_account_id ? { account_id: c.property_account_id } : {}),
  currency_exchange_rate: num(c.amount_conversion_rate) || 0, [CHARGES[cm].line]: c.id, [CHARGES[cm].doc]: c[CHARGES[cm].doc],
});

const docPartner = async (cm, c) => {
  if (c.partner_id) return c.partner_id;
  const doc = CHARGES[cm].doc;
  const model = R.fieldsOf(cm)[doc] && R.fieldsOf(cm)[doc].relation;
  const row = model && c[doc] ? await M(model).findByPk(c[doc], { raw: true }) : null;
  return row ? (row.client_id || row.customer_id || row.partner_id || null) : null;
};

/** One draft invoice/bill per partner and currency from the selected charges. */
const chargesToMoves = async (cm, ids, moveType, ctx) => {
  const rows = await M(cm).findAll({ where: { id: { [Op.in]: ids } }, raw: true });
  if (!rows.length) throw err(422, 'Select the charges to invoice.');
  const done = rows.filter((c) => ['fully_invoiced', 'fully_billed'].includes(c.status));
  if (done.length) throw err(422, `Already ${moveType === 'out_invoice' ? 'invoiced' : 'billed'}: ${done.map((c) => c.charge_description || c.name).join(', ')}`);
  const groups = new Map();
  for (const c of rows) {
    const partner = await docPartner(cm, c);
    if (!partner) throw err(422, `Set the ${moveType === 'out_invoice' ? 'customer' : 'vendor'} on charge "${c.charge_description || c.name}".`);
    // A charge given an Invoice Currency is billed in it, converted at the
    // charge's invoice rate; the others in their own currency.
    const inv = c.invoice_currency_id && String(c.invoice_currency_id) !== String(c.amount_currency_id || c.currency_id) && num(c.invoice_conversion_rate) > 0;
    const cur = inv ? c.invoice_currency_id : (c.amount_currency_id || c.currency_id);
    const key = `${partner}|${cur}`;
    if (!groups.has(key)) groups.set(key, { partner, cur, lines: [] });
    const line = chargeLine(cm, c);
    if (inv) Object.assign(line, { price_unit: Math.round(num(c.amount_rate) * num(c.invoice_conversion_rate) * 1e4) / 1e4, currency_exchange_rate: Math.round((num(c.amount_conversion_rate) / num(c.invoice_conversion_rate)) * 1e6) / 1e6 || 0 });
    groups.get(key).lines.push(line);
  }
  const made = [];
  for (const g of groups.values()) {
    made.push(await orm().create(MOVE, { move_type: moveType, partner_id: g.partner, currency_id: g.cur, invoice_date: today(), invoice_line_ids: g.lines.map((l) => [0, 0, l]) }, { ...ctx, default_move_type: moveType }));
  }
  await refreshCharges(cm, ids);
  return openMoves(moveType === 'out_invoice' ? 'Invoices' : 'Vendor Bills', made, moveType);
};

/** Charge status and invoiced amounts from their invoice lines. */
const refreshCharges = async (cm, ids) => {
  const conf = CHARGES[cm];
  if (!conf || !ids.length) return;
  const fields = R.fieldsOf(cm);
  for (const id of ids) {
    const lines = await M('account.move.line').findAll({ where: { [conf.line]: String(id), parent_state: { [Op.ne]: 'cancel' } }, raw: true });
    const pf = conf.side === 'revenue' && M('pro.forma.invoice.line') && fields.pro_forma_invoice_line_ids ? await M('pro.forma.invoice.line').findAll({ where: { [conf.line]: String(id) }, raw: true }) : [];
    const pfOpen = [];
    for (const l of pf) { const p = await M('pro.forma.invoice').findByPk(l.pro_forma_invoice_id, { raw: true }); if (p && p.state !== 'cancel' && p.state !== 'invoiced') pfOpen.push(p); }
    const amt = r2(lines.reduce((s, l) => s + Math.abs(num(l.price_subtotal)), 0));
    const vals = {};
    if (conf.side === 'revenue') {
      vals.status = lines.length ? 'fully_invoiced' : (pfOpen.length ? 'pro_forma' : 'no');
      if (fields.invoiced_amount) vals.invoiced_amount = amt;
      if (fields.actual_invoiced_amount) vals.actual_invoiced_amount = r2(lines.reduce((s, l) => s + Math.abs(num(l.balance)), 0));
    } else {
      vals.status = lines.length ? 'fully_billed' : 'no';
      if (fields.actual_billed_amount) vals.actual_billed_amount = r2(lines.reduce((s, l) => s + Math.abs(num(l.balance)), 0));
      if (fields.total_bill_amount) vals.total_bill_amount = amt;
    }
    await M(cm).update(vals, { where: { id } });
  }
};

const syncCharges = async (moveId) => {
  const lines = await linesOf(moveId);
  for (const [cm, conf] of Object.entries(CHARGES)) {
    const ids = [...new Set(lines.map((l) => l[conf.line]).filter(Boolean))];
    if (ids.length) await refreshCharges(cm, ids);
  }
};
hook('afterWrite', async (m, ids) => { if (m === 'account.move' || m === 'account.move.line') for (const id of (m === 'account.move' ? ids : [])) await syncCharges(id); });

for (const [cm, conf] of Object.entries(CHARGES)) {
  if (!R.isOwn(cm)) continue;
  if (conf.side === 'revenue') button(cm, 'action_create_customer_invoice', (ids, kw, ctx) => chargesToMoves(cm, ids, 'out_invoice', ctx));
  else button(cm, 'action_create_vendor_bill', (ids, kw, ctx) => chargesToMoves(cm, ids, 'in_invoice', ctx));
}

// Pro-forma invoices (to approve -> sent -> approved -> invoiced).
const PF = 'pro.forma.invoice';
const pfTotals = async (id) => {
  const lines = await M('pro.forma.invoice.line').findAll({ where: { pro_forma_invoice_id: String(id) }, raw: true });
  let untaxed = 0;
  let tax = 0;
  for (const l of lines) {
    const t = await lineTaxes(l.tax_ids, num(l.price_unit), l.quantity === null ? 1 : num(l.quantity), 0);
    untaxed += t.untaxed; tax += t.total - t.untaxed;
    await M('pro.forma.invoice.line').update({ price_subtotal: t.untaxed, price_tax: r2(t.total - t.untaxed) }, { where: { id: l.id } });
  }
  await M(PF).update({ amount_untaxed: r2(untaxed), amount_tax: r2(tax), amount_total: r2(untaxed + tax) }, { where: { id } });
};
if (R.isOwn(PF)) {
  hook('afterWrite', async (m, ids) => {
    if (m === PF) for (const id of ids) await pfTotals(id);
    if (m === 'pro.forma.invoice.line') {
      const rows = await M('pro.forma.invoice.line').findAll({ where: { id: { [Op.in]: ids } }, attributes: ['pro_forma_invoice_id'], raw: true });
      for (const pid of new Set(rows.map((r) => r.pro_forma_invoice_id).filter(Boolean))) await pfTotals(pid);
    }
  });
  hook('beforeCreate', async (m, vals, ctx = {}) => {
    if (m === PF) {
      const c = await company();
      if (!vals.company_id && c) vals.company_id = c.id;
      if (!vals.currency_id && c) vals.currency_id = c.currency_id;
      if (!vals.user_id && ctx.uid) vals.user_id = ctx.uid;
    }
    if (m === PF && (!vals.name || vals.name === '/' || /^New/.test(vals.name))) {
      const y = new Date().getFullYear();
      const last = await M(PF).findOne({ where: { name: { [Op.like]: `PF/${y}/%` } }, order: [['id', 'DESC']], raw: true });
      const n = last ? (parseInt(String(last.name).split('/').pop(), 10) || 0) + 1 : 1;
      vals.name = `PF/${y}/${String(n).padStart(5, '0')}`;
      if (!vals.state) vals.state = 'to_approve';
    }
    return vals;
  });
  const pfCharges = async (ids) => {
    const lines = await M('pro.forma.invoice.line').findAll({ where: { pro_forma_invoice_id: { [Op.in]: ids.map(String) } }, raw: true });
    for (const [cm, conf] of Object.entries(CHARGES)) {
      if (conf.side !== 'revenue') continue;
      const cids = [...new Set(lines.map((l) => l[conf.line]).filter(Boolean))];
      if (cids.length) await refreshCharges(cm, cids);
    }
  };
  const setPf = (state) => async (ids) => { await M(PF).update({ state }, { where: { id: { [Op.in]: ids } } }); await pfCharges(ids); return true; };
  button(PF, 'action_send_by_email', setPf('sent'));
  button(PF, 'action_approve_pro_forma', setPf('approved'));
  button(PF, 'action_approve_all_proforma', setPf('approved'));
  button(PF, 'action_cancel_pro_forma', setPf('cancel'));
  button(PF, 'action_reset_to_draft', setPf('to_approve'));
  button(PF, 'action_create_invoice', async (ids, kw, ctx) => {
    const made = [];
    for (const p of await M(PF).findAll({ where: { id: { [Op.in]: ids } }, raw: true })) {
      if (p.state !== 'approved') throw err(422, 'Only approved pro-forma invoices can be invoiced.');
      const lines = await M('pro.forma.invoice.line').findAll({ where: { pro_forma_invoice_id: String(p.id) }, raw: true });
      made.push(await orm().create(MOVE, {
        move_type: 'out_invoice', partner_id: p.partner_id, currency_id: p.currency_id, invoice_date: today(), invoice_origin: p.name,
        invoice_line_ids: lines.map((l) => [0, 0, {
          product_id: l.product_id, name: l.service_name || '', quantity: l.quantity === null ? 1 : num(l.quantity), price_unit: num(l.price_unit), product_uom_id: l.product_uom_id,
          tax_ids: [[6, 0, list(l.tax_ids)]], ...(l.account_id ? { account_id: l.account_id } : {}), currency_exchange_rate: num(l.currency_exchange_rate),
          house_shipment_charge_revenue_id: l.house_shipment_charge_revenue_id, service_job_charge_revenue_id: l.service_job_charge_revenue_id, house_shipment_id: p.house_shipment_id, service_job_id: p.service_job_id,
        }]),
      }, { ...ctx, default_move_type: 'out_invoice' }));
      await M(PF).update({ state: 'invoiced' }, { where: { id: p.id } });
    }
    await pfCharges(ids);
    return openMoves('Invoices', made, 'out_invoice');
  });
  for (const [cm, conf] of Object.entries(CHARGES)) {
    if (conf.side !== 'revenue' || !R.isOwn(cm)) continue;
    button(cm, 'action_create_pro_forma_invoice', async (ids, kw, ctx) => {
      const rows = await M(cm).findAll({ where: { id: { [Op.in]: ids } }, raw: true });
      const groups = new Map();
      for (const c of rows) {
        if (['fully_invoiced', 'pro_forma'].includes(c.status)) throw err(422, `Charge "${c.charge_description || c.name}" is already on a pro-forma or invoice.`);
        const partner = await docPartner(cm, c);
        if (!partner) throw err(422, `Set the customer on charge "${c.charge_description || c.name}".`);
        const cur = c.amount_currency_id || c.currency_id;
        const key = `${partner}|${cur}`;
        if (!groups.has(key)) groups.set(key, { partner, cur, doc: c[conf.doc], lines: [] });
        groups.get(key).lines.push({
          product_id: c.product_id, service_name: c.charge_description || c.name || 'Charge', quantity: num(c.quantity) || 1, price_unit: num(c.amount_rate), product_uom_id: c.uom_id,
          tax_ids: [[6, 0, list(c.tax_ids)]], account_id: c.property_account_id || false, currency_exchange_rate: num(c.amount_conversion_rate), sell_currency_id: cur, [conf.line]: c.id,
        });
      }
      const made = [];
      for (const g of groups.values()) {
        made.push(await orm().create(PF, { partner_id: g.partner, currency_id: g.cur, [conf.doc]: g.doc, pro_forma_invoice_line_ids: g.lines.map((l) => [0, 0, l]) }, ctx));
      }
      await refreshCharges(cm, ids);
      const act = R.U.actions.find((a) => a.res_model === PF);
      const base = { type: 'ir.actions.act_window', id: act ? act.id : `m:${PF}`, name: 'Pro Forma Invoice', res_model: PF };
      return made.length === 1 ? { ...base, res_id: made[0], views: [[false, 'form']] } : { ...base, domain: [['id', 'in', made]] };
    });
  }
}

// ── Invoice Analysis (account.invoice.report) ────────────────────────────────
// Odoo's SQL view: one row per invoice product line (id = the line's id),
// subtotal in company currency signed as revenue, quantity negative on bills
// and credit notes.
// ponytail: rebuilt in full before each query and without partner country;
// make it incremental if invoice volume makes Invoice Analysis slow.
if (R.isOwn('account.invoice.report') && R.isOwn('account.move.line')) {
  orm().registerSource('account.invoice.report', async () => {
    const IR = M('account.invoice.report');
    const moves = await M('account.move').findAll({ where: { move_type: { [Op.in]: ['out_invoice', 'out_refund', 'in_invoice', 'in_refund'] } }, raw: true });
    const byId = new Map(moves.map((mv) => [String(mv.id), mv]));
    const lines = moves.length ? await M('account.move.line').findAll({ where: { move_id: { [Op.in]: [...byId.keys()] }, account_id: { [Op.ne]: null }, display_type: null, [Op.or]: [{ exclude_from_invoice_tab: false }, { exclude_from_invoice_tab: null }] }, raw: true }) : [];
    const tmpl = new Map();
    const categ = async (pid) => {
      if (!S(pid) || !R.isOwn('product.product')) return null;
      if (!tmpl.has(pid)) {
        const p = await M('product.product').findByPk(S(pid), { raw: true });
        const t = p && R.isOwn('product.template') ? await M('product.template').findByPk(S(p.product_tmpl_id), { raw: true }) : null;
        tmpl.set(pid, t ? S(t.categ_id) : null);
      }
      return tmpl.get(pid);
    };
    const rows = [];
    for (const l of lines) {
      const mv = byId.get(String(l.move_id));
      const sign = ['in_invoice', 'out_refund'].includes(mv.move_type) ? -1 : 1;
      rows.push({
        id: l.id, move_id: S(l.move_id), journal_id: S(l.journal_id || mv.journal_id), company_id: S(l.company_id || mv.company_id), company_currency_id: S(l.company_currency_id),
        partner_id: S(mv.partner_id), commercial_partner_id: S(mv.commercial_partner_id || mv.partner_id), invoice_user_id: S(mv.invoice_user_id), move_type: mv.move_type,
        state: mv.state, payment_state: mv.payment_state, fiscal_position_id: S(mv.fiscal_position_id), invoice_date: mv.invoice_date, invoice_date_due: mv.invoice_date_due,
        quantity: num(l.quantity) * sign, product_id: S(l.product_id), product_uom_id: S(l.product_uom_id), product_categ_id: await categ(l.product_id),
        account_id: S(l.account_id), analytic_account_id: S(l.analytic_account_id),
        price_subtotal: r2(-num(l.balance)), price_average: num(l.quantity) ? r2(-num(l.balance) / num(l.quantity)) : 0,
      });
    }
    const cols = IR.rawAttributes;
    await IR.sequelize.transaction(async (transaction) => {
      await IR.destroy({ where: {}, transaction });
      if (rows.length) await IR.bulkCreate(rows.map((x) => Object.fromEntries(Object.entries(x).filter(([k]) => cols[k]))), { transaction });
    });
  });
}

// ── Remaining accounting buttons ─────────────────────────────────────────────
// Add Credit Note (posted vendor bill): the reversal wizard, as Reverse.
button(MOVE, 'action_debit_reverse', async (ids) => ({
  type: 'ir.actions.act_window', name: 'Add Credit Note', res_model: 'account.move.reversal', target: 'new', views: [[false, 'form']], context: { active_model: MOVE, active_ids: ids, active_id: ids[0] },
}));
// "The currency is not active: activate it" link on a draft invoice.
button(MOVE, 'action_activate_currency', async (ids) => {
  const cur = [...new Set((await M(MOVE).findAll({ where: { id: { [Op.in]: ids } }, raw: true })).map((m) => m.currency_id).filter(Boolean))];
  if (cur.length) await M('res.currency').update({ active: true }, { where: { id: { [Op.in]: cur } } });
  return true;
});
// Fetch Invoice: copy the chosen invoice's lines into this draft.
button(MOVE, 'action_fetch_invoice', async (ids, kw, ctx) => {
  const mv = await M(MOVE).findByPk(ids[0], { raw: true });
  if (!mv || mv.state !== 'draft') throw err(422, 'Only a draft can fetch an invoice.');
  if (!mv.invoice_id) throw err(422, 'Choose the invoice to fetch first.');
  const src = productLines(await linesOf(mv.invoice_id));
  if (!src.length) throw err(422, 'The chosen invoice has no lines.');
  await orm().write(MOVE, [mv.id], { invoice_line_ids: src.map((l) => [0, 0, copyLine(l, false)]) }, ctx);
  return true;
});

// Payments: what is still open on the payment's receivable/payable line.
const openOf = async (pay) => { const cl = await counterpartLine(pay); return cl ? { cl, open: r2(Math.abs(num(cl.amount_residual_currency || cl.amount_residual))) } : { cl: null, open: 0 }; };
registerCompute(PAY, 'amount_available_for_refund', async (r) => (r.state === 'posted' ? (await openOf(r)).open : 0));
// Adjust to Invoice/Bill: settle the open amount against the partner's open
// invoices (customer payment) or bills (vendor payment), oldest first.
button(PAY, 'action_adjust_payment', async (ids) => {
  let done = 0;
  for (const id of ids) {
    const pay = await M(PAY).findByPk(id, { raw: true });
    const mv = await M(MOVE).findByPk(pay.move_id, { raw: true });
    if (!mv || mv.state !== 'posted') throw err(422, 'Confirm the payment first.');
    if (!(await openOf(pay)).open) throw err(422, 'Nothing is left to adjust on this payment.');
    const types = pay.partner_type === 'supplier' ? ['in_invoice', 'in_refund'] : ['out_invoice', 'out_refund'];
    const open = await M(MOVE).findAll({ where: { move_type: { [Op.in]: types }, state: 'posted', partner_id: mv.partner_id, payment_state: { [Op.in]: ['not_paid', 'partial'] } }, order: [['invoice_date_due', 'ASC'], ['invoice_date', 'ASC'], ['id', 'ASC']], raw: true });
    if (!open.length) throw err(422, `This ${pay.partner_type === 'supplier' ? 'vendor' : 'customer'} has no open ${pay.partner_type === 'supplier' ? 'bill' : 'invoice'} to adjust against.`);
    for (const inv of open) {
      const { cl } = await openOf(pay);
      if (!cl || zero(cl.amount_residual)) break;
      const t = (await linesOf(inv.id)).find((l) => isTermLine(l) && !zero(l.amount_residual) && String(l.account_id) === String(cl.account_id));
      if (!t || Math.sign(num(t.amount_residual)) === Math.sign(num(cl.amount_residual))) continue;
      if (num(t.amount_residual) > 0) await reconcilePair(t, cl); else await reconcilePair(cl, t);
      await syncCharges(inv.id);
      done += 1;
    }
  }
  return done ? { type: 'cf.notify', message: `Adjusted against ${done} document(s).` } : (() => { throw err(422, 'No open document matched the payment\'s account.'); })();
});
// Refund: pay the open amount back to the partner and settle it.
button(PAY, 'action_refund_wizard', async (ids, kw, ctx) => {
  const pay = await M(PAY).findByPk(ids[0], { raw: true });
  const { open } = await openOf(pay);
  if (!open) throw err(422, 'Nothing is available to refund on this payment.');
  return { type: 'cf.input', title: 'Refund', method: 'cf_refund_payment', input: { kind: 'text', label: `Amount to refund (up to ${open.toFixed(2)})`, default: open.toFixed(2) } };
});
button(PAY, 'cf_refund_payment', async (ids, kw, ctx) => {
  const pay = await M(PAY).findByPk(ids[0], { raw: true });
  const mv = await M(MOVE).findByPk(pay.move_id, { raw: true });
  const { open } = await openOf(pay);
  const amt = r2(kw.value);
  if (!(amt > 0) || amt > open + 0.005) throw err(422, `Enter an amount between 0 and ${open.toFixed(2)}.`);
  const refId = await orm().create(PAY, {
    payment_type: pay.payment_type === 'inbound' ? 'outbound' : 'inbound', partner_type: pay.partner_type, partner_id: mv.partner_id, amount: amt, currency_id: mv.currency_id, journal_id: mv.journal_id, date: today(), ref: `Refund of ${mv.name}`,
  }, ctx);
  const ref = await M(PAY).findByPk(refId, { raw: true });
  await post([ref.move_id]);
  const a = (await openOf(pay)).cl;
  const b = await counterpartLine(await M(PAY).findByPk(refId, { raw: true }));
  if (a && b) { if (num(a.amount_residual) > 0) await reconcilePair(a, b); else await reconcilePair(b, a); }
  return { type: 'ir.actions.act_window', id: 'm:account.payment', name: 'Refund', res_model: PAY, res_id: refId, views: [[false, 'form']] };
});

// Bank statements: New -> Processing (post) -> Validated, and back.
const STMT = 'account.bank.statement';
if (M(STMT)) {
  const setStmt = (from, to, msg) => async (ids) => {
    for (const s of await M(STMT).findAll({ where: { id: { [Op.in]: ids } }, raw: true })) {
      if (!from.includes(s.state)) throw err(422, msg);
      if (to === 'posted' && M('account.bank.statement.line')) {
        for (const l of await M('account.bank.statement.line').findAll({ where: { statement_id: String(s.id) }, raw: true })) if (l.move_id) await post([l.move_id]).catch(() => null);
      }
      await M(STMT).update({ state: to, ...(to === 'confirm' && M(STMT).rawAttributes.date_done ? { date_done: new Date() } : {}) }, { where: { id: s.id } });
    }
    return true;
  };
  button(STMT, 'button_post', setStmt(['open'], 'posted', 'Only a new statement can be posted.'));
  button(STMT, 'button_validate_or_action', setStmt(['posted'], 'confirm', 'Post the statement first.'));
  button(STMT, 'button_validate', setStmt(['posted'], 'confirm', 'Post the statement first.'));
  button(STMT, 'button_reopen', setStmt(['posted'], 'open', 'Only a processing statement can be reset.'));
  button(STMT, 'button_reprocess', setStmt(['confirm'], 'posted', 'Only a validated statement can be reset to processing.'));
  button(STMT, 'button_journal_entries', async (ids) => {
    const lines = M('account.bank.statement.line') ? await M('account.bank.statement.line').findAll({ where: { statement_id: { [Op.in]: ids.map(String) } }, raw: true }) : [];
    const moves = lines.map((l) => l.move_id).filter(Boolean);
    return { type: 'ir.actions.act_window', id: 'm:account.move.line', name: 'Journal Items', res_model: 'account.move.line', domain: [['move_id', 'in', moves.map(Number)]], views: [[false, 'list'], [false, 'form']] };
  });
}
if (M('account.bank.statement.line')) {
  button('account.bank.statement.line', 'button_undo_reconciliation', async (ids) => {
    for (const l of await M('account.bank.statement.line').findAll({ where: { id: { [Op.in]: ids } }, raw: true })) {
      if (l.move_id) await unreconcile((await linesOf(l.move_id)).map((x) => x.id));
      if (M('account.bank.statement.line').rawAttributes.is_reconciled) await M('account.bank.statement.line').update({ is_reconciled: false }, { where: { id: l.id } });
    }
    return true;
  });
}

// Assets: straight-line or declining board, then confirm.
const ASSET = 'account.asset';
if (M(ASSET)) {
  const addMonths = (d, k) => { const x = new Date(`${String(d).slice(0, 10)}T00:00:00`); x.setMonth(x.getMonth() + k); return x.toLocaleDateString('en-CA'); };
  const board = async (id, ctx) => {
    const a = await M(ASSET).findByPk(id, { raw: true });
    if (!a.journal_id || !a.account_depreciation_id || !a.account_depreciation_expense_id) throw err(422, 'Set the journal, the depreciation account and the expense account first.');
    const n = num(a.recognition_interval);
    if (n <= 0) throw err(422, 'The number of depreciations must be greater than 0.');
    const step = a.interval_period === 'years' ? 12 : 1;
    const base = r2(num(a.original_value) - num(a.non_depreciable_value));
    if (base <= 0) throw err(422, 'Enter the original value.');
    const old = await M(MOVE).findAll({ where: { depreciation_id: String(id), state: 'draft' }, raw: true }).catch(() => []);
    if (old.length) await orm().unlink(MOVE, old.map((m) => m.id), ctx);
    let left = base;
    const start = a.first_recognition_date || a.prorata_date || a.acquisition_date || today();
    for (let i = 0; i < n; i += 1) {
      const amt = i === n - 1 ? left : r2(a.method === 'decline' ? Math.max(left * (num(a.declining_factor) || 0.3), base / n) : base / n);
      left = r2(left - amt);
      await orm().create(MOVE, {
        move_type: 'entry', journal_id: a.journal_id, company_id: a.company_id, currency_id: a.currency_id, date: addMonths(start, i * step), ref: `${a.name} (${i + 1}/${n})`, depreciation_id: id,
        line_ids: [[0, 0, { name: a.name, account_id: a.account_depreciation_expense_id, debit: amt, credit: 0 }], [0, 0, { name: a.name, account_id: a.account_depreciation_id, debit: 0, credit: amt }]],
      }, ctx);
      if (left <= 0) break;
    }
    return true;
  };
  button(ASSET, 'button_compute_depreciation_board', (ids, kw, ctx) => board(ids[0], ctx));
  button(ASSET, 'button_confirm', async (ids, kw, ctx) => {
    for (const id of ids) {
      const a = await M(ASSET).findByPk(id, { raw: true });
      if (!(await M(MOVE).count({ where: { depreciation_id: String(id) } }).catch(() => 0))) await board(id, ctx);
      await M(ASSET).update({ state: 'running', book_value: num(a.original_value), residual_amount: r2(num(a.original_value) - num(a.non_depreciable_value)) }, { where: { id } });
    }
    return true;
  });
  button(ASSET, 'button_set_to_draft', async (ids) => { await M(ASSET).update({ state: 'draft' }, { where: { id: { [Op.in]: ids } } }); return true; });
}

// Lock date for journal entries: kept on the company, checked when posting.
if (M('accounting.lock.dates')) {
  button('accounting.lock.dates', 'action_save_lock_date', async (ids, kw, ctx) => {
    const w = await M('accounting.lock.dates').findByPk(ids[0], { raw: true });
    const co = (ctx && (ctx.allowed_company_ids || [])[0]) || (await M('res.company').findOne({ order: [['id', 'ASC']], raw: true }) || {}).id;
    if (co && M('res.company').rawAttributes.period_lock_date) await M('res.company').update({ period_lock_date: w.journal_entry_lock_date || null }, { where: { id: co } });
    return { type: 'cf.notify', message: w.journal_entry_lock_date ? `Journal entries are locked up to ${String(w.journal_entry_lock_date).slice(0, 10)}.` : 'The lock date was cleared.' };
  });
}
hook('beforeWrite', async (m, ids, vals) => {
  if (m !== MOVE || vals.state !== 'posted' || !M('res.company').rawAttributes.period_lock_date) return;
  for (const mv of await M(MOVE).findAll({ where: { id: { [Op.in]: ids } }, raw: true })) {
    const c = await company(mv.company_id);
    const lock = c && (c.fiscalyear_lock_date || c.period_lock_date);
    if (lock && String(mv.date).slice(0, 10) <= String(lock).slice(0, 10)) throw err(422, `You cannot add/modify entries prior to and inclusive of the lock date ${String(lock).slice(0, 10)}.`);
  }
});
// Chart of accounts "Setup" on the onboarding list: open the account.
button('account.account', 'action_read_account', async (ids) => ({ type: 'ir.actions.act_window', id: 'm:account.account', name: 'Account', res_model: 'account.account', res_id: ids[0], views: [[false, 'form']] }));
if (M('account.reconcile.model')) {
  button('account.reconcile.model', 'action_reconcile_stat', async (ids) => ({ type: 'ir.actions.act_window', id: 'm:account.move.line', name: 'Journal Items', res_model: 'account.move.line', domain: [['reconcile_model_id', 'in', ids]], views: [[false, 'list'], [false, 'form']] }));
}

module.exports = { LISTEN, journalFor, accountOfType, linesOf, recomputeMove, totals, post, toDraft, cancel, reconcilePair, unreconcile, reverse, lineTaxes, nameFor, refreshCharges, company, companyCurrency, toCompany, postedOf, chargeLine, openMoves };
