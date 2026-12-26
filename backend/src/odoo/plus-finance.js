// Advanced features, part 4: work in progress, exchange transfer at year end,
// cash flow, operations against accounting, inter-branch entries, receipts
// and payments without a job, credit control and checks before posting.
const { Op } = require('sequelize');
const R = require('./registry');
const { button, hook } = require('./methods');
const { row, rows, companyOf, err, HM, MM, QM } = require('./dpw-ops');
const acc = require('./accounting');
const fin = require('./finreports');
const flow = require('./dpw-flow');
const gaps = require('./dpw-gaps');
const core = require('./plus-core');
const { addPage, addToForm } = require('./plus-ops');

const { notify, ask, namesOf, nameOf, keyOf, btn, before, n, r2, S, now } = flow.ui;
const { settings, day, addDays, byIds, nextNumber, col } = core;
const M = (m) => R.MODELS[m];
const orm = () => require('./orm');
const idOf = (v) => keyOf(S(v));
const MOVE = 'account.move';
const LINE = 'account.move.line';
const { text, int, money, percent } = col;

addPage('res.company', 'Tax and Accounts', [
  ['Electronic invoicing', ['einvoice_country', 'tax_state_code', 'legal_id']],
  ['Accounts', ['wip_revenue_account_id', 'wip_cost_account_id', 'interbranch_account_id']],
  ['Air freight and agents', ['iata_agent_code', 'overseas_agent_id']],
]);
addToForm('account.account', ['schedule3_head']);

// ── Posting an entry ─────────────────────────────────────────────────────────
const TYPE = { asset: ['5', 'asset'], liability: ['9', 'liability'], income: ['14', 'income'], expense: ['15', 'expense'] };
/** The company's account for a purpose: set on the company, found by name, or made. */
const accountFor = async (companyId, field, name, type) => {
  const c = await acc.company(companyId);
  if (field && S(c[field])) return S(c[field]);
  const found = await M('account.account').findOne({ where: { name, company_id: String(c.id), deprecated: { [Op.not]: true } }, raw: true });
  let id = found && found.id;
  if (!id) {
    const [user_type_id, group] = TYPE[type];
    const codes = new Set((await M('account.account').findAll({ where: { company_id: String(c.id) }, attributes: ['code'], raw: true })).map((a) => String(a.code)));
    let code = { asset: 105900, liability: 209900, income: 450900, expense: 550900 }[type];
    while (codes.has(String(code))) code += 1;
    id = (await M('account.account').create({ code: String(code), name, user_type_id, internal_type: 'other', internal_group: group, company_id: String(c.id), reconcile: false, deprecated: false })).id;
  }
  if (field) await M('res.company').update({ [field]: String(id) }, { where: { id: c.id } });
  return String(id);
};
const generalJournal = async (companyId) => {
  const j = await acc.journalFor('entry', companyId);
  if (!j) throw err(422, `Set up a general journal for ${(await acc.company(companyId)).name} first.`);
  return j;
};
/** A posted journal entry in company currency; each line has a signed `amount`. */
const entry = async ({ company_id, date, ref, journal_id, lines, ...extra }) => {
  const c = await acc.company(company_id);
  const cur = idOf(c.currency_id);
  const use = lines.map((l) => ({ ...l, amount: r2(l.amount) })).filter((l) => l.amount);
  if (!use.length) return null;
  const id = await orm().create(MOVE, {
    move_type: 'entry', journal_id: Number(journal_id || (await generalJournal(c.id)).id), company_id: c.id, currency_id: cur, date, ref, ...extra,
    line_ids: use.map(({ amount, ...l }) => [0, 0, { ...l, account_id: Number(l.account_id), debit: amount > 0 ? amount : 0, credit: amount < 0 ? -amount : 0 }]),
  });
  await acc.post([id]);
  return id;
};
const undo = async (moveId) => { const m = S(moveId) && await row(MOVE, moveId); if (m && m.state === 'posted') { await acc.toDraft([m.id]); await acc.cancel([m.id]); } };

// ── Work in progress ─────────────────────────────────────────────────────────
// The invoices and bills of an open job wait in the WIP accounts. The held
// amount is always brought to what it should be, so any change corrects it.
const jobKeyOf = (l) => (S(l.house_shipment_id) ? `house:${S(l.house_shipment_id)}` : S(l.master_shipment_id) ? `master:${S(l.master_shipment_id)}` : null);
const isOpen = (j) => j && !['completed', 'job_close', 'cancelled'].includes(j.state);
const syncWip = async (key, on) => {
  const [kind, id] = key.split(':');
  const j = await row(kind === 'house' ? HM : MM, id);
  const accounts = await fin.accounts();
  const types = await fin.accountTypes();
  const link = kind === 'house' ? { house_shipment_id: id } : { master_shipment_id: id, house_shipment_id: null };
  const all = await M(LINE).findAll({ where: { ...link, parent_state: 'posted', display_type: { [Op.is]: null } }, raw: true });
  const heldIds = new Set((await M(MOVE).findAll({ where: { wip_job: key, state: 'posted' }, attributes: ['id'], raw: true })).map((m) => String(m.id)));
  const by = new Map();
  for (const l of all) {
    const g = fin.groupOf(accounts.get(S(l.account_id)) || {}, types);
    if (!['income', 'expense'].includes(g)) continue;
    const k = `${S(l.company_id)}|${S(l.account_id)}|${g}`;
    const e = by.get(k) || { due: 0, held: 0 };
    if (heldIds.has(S(l.move_id))) e.held -= n(l.balance); else e.due += n(l.balance);
    by.set(k, e);
  }
  const keep = on && isOpen(j);
  const perCompany = new Map();
  for (const [k, e] of by) {
    const [co, a, g] = k.split('|');
    const move = r2((keep ? e.due : 0) - e.held);
    if (!move) continue;
    const wip = g === 'income' ? await accountFor(co, 'wip_revenue_account_id', 'Deferred Job Revenue (WIP)', 'liability') : await accountFor(co, 'wip_cost_account_id', 'Work in Progress', 'asset');
    const label = keep ? 'Held until the job is complete' : 'Released from work in progress';
    if (!perCompany.has(co)) perCompany.set(co, []);
    perCompany.get(co).push({ account_id: a, name: label, amount: -move, ...(kind === 'house' ? { house_shipment_id: Number(id) } : { master_shipment_id: Number(id) }) }, { account_id: wip, name: label, amount: move });
  }
  await core.guard('wip', async () => { for (const [co, lines] of perCompany) await entry({ company_id: co, date: orm().today(), ref: `WIP ${(j && (j.booking_nomination_no || j.name)) || key}`, lines, wip_job: key }); });
};
const wipOfMove = async (id) => {
  if (core.during('wip')) return;
  const on = (await settings()).wip_accounting;
  const keys = new Set((await acc.linesOf(id)).map(jobKeyOf).filter(Boolean));
  // Switched off: only what was held before is still released.
  for (const k of keys) if (on || await M(MOVE).count({ where: { wip_job: k, state: 'posted' } })) await syncWip(k, on);
};
acc.LISTEN.posted.push(wipOfMove);
acc.LISTEN.opened.push(wipOfMove);
hook('afterWrite', async (m, ids, vals) => {
  if (![HM, MM].includes(m) || !('state' in vals)) return;
  const on = (await settings()).wip_accounting;
  for (const id of ids) { const k = `${m === HM ? 'house' : 'master'}:${id}`; if (on || await M(MOVE).count({ where: { wip_job: k, state: 'posted' } })) await syncWip(k, on); }
});
const wipReport = async () => {
  const moves = await M(MOVE).findAll({ where: { wip_job: { [Op.ne]: null }, state: 'posted' }, raw: true });
  const accounts = await fin.accounts();
  const types = await fin.accountTypes();
  const ls = moves.length ? await M(LINE).findAll({ where: { move_id: { [Op.in]: moves.map((m) => String(m.id)) } }, raw: true }) : [];
  const by = new Map();
  for (const l of ls) {
    const g = fin.groupOf(accounts.get(S(l.account_id)) || {}, types);
    const key = (moves.find((m) => String(m.id) === S(l.move_id)) || {}).wip_job;
    if (!['income', 'expense'].includes(g)) continue;
    const e = by.get(key) || { income: 0, expense: 0 };
    // Held revenue debits income, held cost credits expense.
    e[g] += g === 'income' ? n(l.balance) : -n(l.balance);
    by.set(key, e);
  }
  const out = [];
  for (const [key, e] of by) { if (!r2(e.income) && !r2(e.expense)) continue; const [kind, id] = key.split(':'); const m = kind === 'house' ? HM : MM; const j = await row(m, id); out.push({ cells: [(j && (j.booking_nomination_no || j.name)) || key, j ? flow.ui.stateLabel(m, j) : '', r2(e.income), r2(e.expense), r2(e.income - e.expense)], open: { model: m, res_id: Number(id) } }); }
  const t = (i) => r2(out.reduce((s, x) => s + x.cells[i], 0));
  return { title: 'Work in Progress', noPeriod: true, noPosted: true, empty: (await settings()).wip_accounting ? 'No open job holds revenue or cost.' : 'WIP accounting is switched off (Administration > Advanced Features).', columns: [text('Job'), text('Status'), money('Revenue held'), money('Cost held'), money('Margin held')], rows: out.length ? [...out, { cells: ['Total', '', t(2), t(3), t(4)], bold: true, total: true }] : [] };
};

// ── Exchange transfer ────────────────────────────────────────────────────────
const ET = 'exchange.transfer';
const EL = 'exchange.transfer.line';
button(ET, 'cf_compute', async (ids) => {
  const t = await row(ET, ids[0]);
  if (t.state === 'posted') throw err(422, 'This transfer is already posted.');
  const c = await acc.company(t.company_id);
  const own = S(c.currency_id);
  const date = day(t.date);
  const base = { company_id: String(c.id), parent_state: 'posted', date: { [Op.lte]: date }, currency_id: { [Op.and]: [{ [Op.ne]: own }, { [Op.ne]: null }] } };
  const accounts = await M('account.account').findAll({ where: { internal_type: { [Op.in]: ['receivable', 'payable', 'liquidity'] }, company_id: String(c.id) }, raw: true });
  const bank = accounts.filter((a) => a.internal_type === 'liquidity').map((a) => String(a.id));
  const party = accounts.filter((a) => a.internal_type !== 'liquidity').map((a) => String(a.id));
  // ponytail: open amounts are those of today, not re-read as of the date; run
  // it at the closing, before later payments are matched.
  const open = (await M(LINE).findAll({ where: { ...base, account_id: { [Op.in]: party } }, raw: true })).filter((l) => Math.abs(n(l.amount_residual_currency)) > 0.004).map((l) => ({ account_id: S(l.account_id), partner_id: S(l.partner_id), move_id: S(l.move_id), currency_id: S(l.currency_id), open_currency: n(l.amount_residual_currency), booked: n(l.amount_residual) }));
  const cash = new Map();
  for (const l of await M(LINE).findAll({ where: { ...base, account_id: { [Op.in]: bank } }, raw: true })) { const k = `${S(l.account_id)}|${S(l.currency_id)}`; const e = cash.get(k) || { account_id: S(l.account_id), currency_id: S(l.currency_id), open_currency: 0, booked: 0 }; e.open_currency += n(l.amount_currency); e.booked += n(l.balance); cash.set(k, e); }
  const lines = [];
  for (const l of [...open, ...cash.values()]) {
    const rate = await acc.toCompany(l.currency_id, date, own, c.id);
    const value = r2(l.open_currency * rate);
    const difference = r2(value - l.booked);
    if (difference) lines.push({ ...l, open_currency: r2(l.open_currency), booked: r2(l.booked), rate, value, difference, transfer_id: String(t.id) });
  }
  await M(EL).destroy({ where: { transfer_id: String(t.id) } });
  await M(EL).bulkCreate(lines);
  await M(ET).update({ state: 'computed', total: r2(lines.reduce((s, l) => s + l.difference, 0)) }, { where: { id: t.id } });
  return lines.length ? true : notify('No open amount in a foreign currency differs at the rate of this date.');
});
button(ET, 'cf_post', async (ids) => {
  const t = await row(ET, ids[0]);
  if (t.state !== 'computed') throw err(422, t.state === 'posted' ? 'This transfer is already posted.' : 'Compute the transfer first.');
  const lines = await rows(EL, { transfer_id: String(t.id) });
  if (!lines.length) throw err(422, 'There is no difference to post.');
  const c = await acc.company(t.company_id);
  const gain = S(c.income_currency_exchange_account_id) || await accountFor(c.id, null, 'Foreign Exchange Gain', 'income');
  const loss = S(c.expense_currency_exchange_account_id) || await accountFor(c.id, null, 'Foreign Exchange Loss', 'expense');
  const back = day(t.reverse_date) || addDays(day(t.date), 1);
  if (back <= day(t.date)) throw err(422, 'The reversal date must be after the date of the transfer.');
  const one = (sign) => lines.flatMap((l) => [{ account_id: S(l.account_id), partner_id: idOf(l.partner_id) || false, name: 'Exchange transfer', amount: sign * n(l.difference) }, { account_id: n(l.difference) > 0 ? gain : loss, name: 'Exchange transfer', amount: -sign * n(l.difference) }]);
  const move = await entry({ company_id: c.id, date: day(t.date), ref: t.name, lines: one(1) });
  const reverse = await entry({ company_id: c.id, date: back, ref: `Reversal of ${t.name}`, lines: one(-1) });
  // Both entries settle each other: no open item is left on the partner.
  const a = await acc.linesOf(move);
  const b = await acc.linesOf(reverse);
  const party = new Set((await M('account.account').findAll({ where: { internal_type: { [Op.in]: ['receivable', 'payable'] } }, attributes: ['id'], raw: true })).map((x) => String(x.id)));
  for (let i = 0; i < a.length; i += 1) if (b[i] && party.has(S(a[i].account_id)) && S(a[i].account_id) === S(b[i].account_id)) await acc.reconcilePair(n(a[i].balance) > 0 ? a[i] : b[i], n(a[i].balance) > 0 ? b[i] : a[i]);
  await M(ET).update({ state: 'posted', move_id: String(move), reverse_move_id: String(reverse), reverse_date: back }, { where: { id: t.id } });
  return true;
});
hook('beforeUnlink', async (m, ids) => { if ([ET, 'nonjob.voucher', 'interbranch.entry'].includes(m)) for (const x of await byIds(m, ids)) if (x.state === 'posted') throw err(422, 'A posted document cannot be deleted.'); });

// ── Receipts and payments without a job ──────────────────────────────────────
const NV = 'nonjob.voucher';
const NL = 'nonjob.voucher.line';
const sumVoucher = async (id) => { if (S(id)) await M(NV).update({ total: r2((await rows(NL, { voucher_id: S(id) })).reduce((s, l) => s + n(l.amount), 0)) }, { where: { id: S(id) } }); };
hook('beforeCreate', async (m, v) => {
  if (m === NV && (!v.name || v.name === '/')) v.name = await nextNumber(NV, 'name', v.kind === 'receipt' ? 'NJR-' : 'NJP-', 5);
  if (m === 'interbranch.entry' && (!v.name || v.name === '/')) v.name = await nextNumber(m, 'name', 'IBE-', 5);
  if (m === ET && (!v.name || v.name === '/')) v.name = await nextNumber(m, 'name', 'FXT-', 4);
  return v;
});
hook('afterWrite', async (m, ids) => { if (m === NV) for (const id of ids) await sumVoucher(id); if (m === NL) for (const v of new Set((await byIds(NL, ids)).map((l) => S(l.voucher_id)))) await sumVoucher(v); });
hook('beforeWrite', async (m, ids, v) => { if ([NV, 'interbranch.entry'].includes(m) && !('state' in v)) for (const x of await byIds(m, ids)) if (x.state !== 'draft') throw err(422, 'Only a draft can be changed.'); return v; });
button(NV, 'cf_post', async (ids) => {
  for (const v of await byIds(NV, ids)) {
    if (v.state !== 'draft') throw err(422, `${v.name} is already ${v.state}.`);
    const lines = await rows(NL, { voucher_id: String(v.id) });
    if (!lines.length || lines.some((l) => !S(l.account_id) || !n(l.amount))) throw err(422, 'Enter at least one line, each with an account and an amount.');
    const j = await row('account.journal', v.journal_id);
    if (!j || !['bank', 'cash'].includes(j.type)) throw err(422, 'Choose a bank or cash journal.');
    const co = S(v.company_id) || S(j.company_id);
    if (S(j.company_id) && co !== S(j.company_id)) throw err(422, 'The journal belongs to another company.');
    if (!S(j.default_account_id)) throw err(422, `Set the bank account on journal ${j.name}.`);
    const rate = await acc.toCompany(S(v.currency_id), day(v.date), await acc.companyCurrency(co), co);
    const sign = v.kind === 'receipt' ? 1 : -1;
    const use = lines.map((l) => ({ account_id: S(l.account_id), name: l.name || v.reference || v.name, partner_id: idOf(v.partner_id) || false, amount: r2(-sign * n(l.amount) * rate) }));
    const total = r2(-use.reduce((s, l) => s + l.amount, 0));
    if (sign * total <= 0) throw err(422, 'The total must be more than zero.');
    const move = await entry({ company_id: co, journal_id: j.id, date: day(v.date), ref: [v.name, v.reference].filter(Boolean).join(' '), lines: [...use, { account_id: S(j.default_account_id), name: v.reference || v.name, partner_id: idOf(v.partner_id) || false, amount: total }] });
    await M(NV).update({ state: 'posted', move_id: String(move), company_id: co }, { where: { id: v.id } });
  }
  return true;
});
button(NV, 'cf_cancel', async (ids) => { for (const v of await byIds(NV, ids)) { await undo(v.move_id); await M(NV).update({ state: 'cancelled' }, { where: { id: v.id } }); } return true; });

// ── Between branches ─────────────────────────────────────────────────────────
const IB = 'interbranch.entry';
button(IB, 'cf_post', async (ids) => {
  for (const e of await byIds(IB, ids)) {
    if (e.state !== 'draft') throw err(422, `${e.name} is already ${e.state}.`);
    if (S(e.from_company_id) === S(e.to_company_id)) throw err(422, 'Choose two different branches.');
    if (n(e.amount) <= 0) throw err(422, 'Enter the amount.');
    for (const [a, c] of [[e.from_account_id, e.from_company_id], [e.to_account_id, e.to_company_id]]) { const x = await row('account.account', a); if (!x || (S(x.company_id) && S(x.company_id) !== S(c))) throw err(422, `Choose an account of ${await nameOf('res.company', c)}.`); }
    const from = await acc.company(e.from_company_id);
    const to = await acc.company(e.to_company_id);
    const rate = await acc.toCompany(S(from.currency_id), day(e.date), S(to.currency_id), to.id);
    const ia = await accountFor(from.id, 'interbranch_account_id', 'Inter-branch Current Account', 'asset');
    const ib = await accountFor(to.id, 'interbranch_account_id', 'Inter-branch Current Account', 'asset');
    const ref = [e.name, e.reference].filter(Boolean).join(' ');
    const ship = S(e.shipment_id) ? { house_shipment_id: idOf(e.shipment_id) } : {};
    // The sending branch paid or earned it for the other: they owe each other.
    const a = await entry({ company_id: from.id, date: day(e.date), ref, lines: [{ account_id: ia, name: `Due from ${to.name}`, amount: n(e.amount) }, { account_id: S(e.from_account_id), name: ref, amount: -n(e.amount), ...ship }] });
    const b = await entry({ company_id: to.id, date: day(e.date), ref, lines: [{ account_id: S(e.to_account_id), name: ref, amount: n(e.amount) * rate, ...ship }, { account_id: ib, name: `Due to ${from.name}`, amount: -n(e.amount) * rate }] });
    await M(IB).update({ state: 'posted', from_move_id: String(a), to_move_id: String(b) }, { where: { id: e.id } });
  }
  return true;
});
button(IB, 'cf_cancel', async (ids) => { for (const e of await byIds(IB, ids)) { await undo(e.from_move_id); await undo(e.to_move_id); await M(IB).update({ state: 'cancelled' }, { where: { id: e.id } }); } return true; });
const interbranch = async ({ from, to }) => {
  const es = await M(IB).findAll({ where: { state: 'posted', date: { [Op.lte]: to } }, order: [['date', 'ASC']], raw: true });
  const cos = await namesOf('res.company', es.flatMap((e) => [e.from_company_id, e.to_company_id]));
  const pairs = new Map();
  for (const e of es) {
    const c = await acc.company(e.from_company_id);
    const cur = await nameOf('res.currency', c.currency_id);
    const k = `${S(e.from_company_id)}|${S(e.to_company_id)}|${cur}`;
    const x = pairs.get(k) || { open: 0, moved: 0, list: [] };
    if (from && day(e.date) < from) x.open += n(e.amount); else { x.moved += n(e.amount); x.list.push(e); }
    pairs.set(k, x);
  }
  return {
    title: 'Inter-branch Balances', noPosted: true, empty: 'No inter-branch entry is posted.',
    columns: [text('Due to'), text('Due from'), text('Currency'), money('Opening'), money('Entries'), money('Balance')],
    rows: [...pairs].map(([k, x]) => { const [a, b, cur] = k.split('|'); return { bold: true, cells: [cos.get(a), cos.get(b), cur, r2(x.open), r2(x.moved), r2(x.open + x.moved)], children: x.list.map((e) => ({ cells: [`${day(e.date)} ${e.name}`, e.reference || '', cur, '', n(e.amount), ''], open: { model: IB, res_id: e.id } })) }; }),
  };
};

// ── Cash flow (indirect) ─────────────────────────────────────────────────────
const cashFlow = async ({ from, to, posted }) => {
  const accounts = await fin.accounts();
  const all = await fin.lines({ to, posted });
  const typeOf = (l) => String((accounts.get(S(l.account_id)) || {}).user_type_id || '');
  const isCash = (l) => (accounts.get(S(l.account_id)) || {}).internal_type === 'liquidity' || typeOf(l) === '3';
  const opening = r2(all.filter((l) => l.date < from && isCash(l)).reduce((s, l) => s + n(l.balance), 0));
  const period = all.filter((l) => l.date >= from);
  const block = (test) => {
    const by = new Map();
    for (const l of period) if (!isCash(l) && test(typeOf(l))) by.set(S(l.account_id), (by.get(S(l.account_id)) || 0) - n(l.balance));
    const children = [...by].map(([a, v]) => ({ cells: [fin.acctLabel(accounts.get(a)), r2(v)] })).filter((c) => c.cells[1]);
    return { total: r2(children.reduce((s, c) => s + c.cells[1], 0)), children };
  };
  const PL = ['13', '14', '15', '16', '17'];
  const profit = block((t) => PL.includes(t));
  const dep = -block((t) => t === '16').total;
  const work = block((t) => ['1', '2', '4', '5', '7', '9'].includes(t));
  const invest = block((t) => ['6', '8'].includes(t));
  const finance = block((t) => ['10', '11', '12'].includes(t));
  const rest = block((t) => ![...PL, '1', '2', '4', '5', '6', '7', '8', '9', '10', '11', '12'].includes(t));
  const op = r2(profit.total + dep + work.total);
  const inv = r2(invest.total - dep);
  const change = r2(op + inv + finance.total + rest.total);
  const L = (label, v, more = {}) => ({ cells: [label, v], ...more });
  return {
    title: 'Cash Flow Statement', columns: [text(''), money('Amount')],
    rows: [
      L('Operating activities', op, { bold: true, children: [L('Profit for the period', profit.total), L('Depreciation added back', dep), ...work.children] }),
      L('Investing activities', inv, { bold: true, children: [...invest.children, ...(dep ? [L('Depreciation in fixed assets', -dep)] : [])] }),
      L('Financing activities', finance.total, { bold: true, children: finance.children }),
      ...(rest.children.length ? [L('Other', rest.total, { bold: true, children: rest.children })] : []),
      L('Change in cash', change, { bold: true, total: true }), L('Cash at the start', opening), L('Cash at the end', r2(opening + change), { bold: true, total: true }),
    ],
  };
};

// ── Operations against accounting ────────────────────────────────────────────
const opsVsAccounts = async ({ range }) => {
  const hs = await M(HM).findAll({ where: { state: { [Op.ne]: 'cancelled' }, ...(range ? { shipment_date: { [Op.between]: range } } : {}) }, order: [['id', 'DESC']], limit: 1000, raw: true });
  const accounts = await fin.accounts();
  const types = await fin.accountTypes();
  const ls = hs.length ? await M(LINE).findAll({ where: { house_shipment_id: { [Op.in]: hs.map((h) => String(h.id)) }, parent_state: 'posted', display_type: { [Op.is]: null } }, raw: true }) : [];
  const wip = new Set((await M(MOVE).findAll({ where: { wip_job: { [Op.ne]: null } }, attributes: ['id'], raw: true })).map((m) => String(m.id)));
  const real = new Map();
  for (const l of ls) { const g = fin.groupOf(accounts.get(S(l.account_id)) || {}, types); if (wip.has(S(l.move_id)) || !['income', 'expense'].includes(g)) continue; const e = real.get(S(l.house_shipment_id)) || { income: 0, expense: 0 }; e[g] += g === 'income' ? -n(l.balance) : n(l.balance); real.set(S(l.house_shipment_id), e); }
  const clients = await namesOf('res.partner', hs.map((h) => h.client_id));
  const out = hs.map((h) => { const a = real.get(String(h.id)) || { income: 0, expense: 0 }; const r = n(h.estimated_revenue); const c = n(h.estimated_cost); return { cells: [h.booking_nomination_no || h.id, clients.get(S(h.client_id)) || '', r2(r), r2(a.income), r2(a.income - r), r2(c), r2(a.expense), r2(a.expense - c), r2(r - c), r2(a.income - a.expense)], open: { model: HM, res_id: h.id } }; }).filter((x) => x.cells.slice(2).some((v) => v));
  const t = (i) => r2(out.reduce((s, x) => s + x.cells[i], 0));
  return {
    title: 'Operations versus Accounting', dashboard: true, period: true, kpis: [{ label: 'Revenue not in accounting', value: r2(t(2) - t(3)), type: 'money' }, { label: 'Cost not in accounting', value: r2(t(5) - t(6)), type: 'money' }, { label: 'Jobs that differ', value: out.filter((x) => x.cells[4] || x.cells[7]).length }],
    tables: [{ title: 'By job', columns: [text('Job'), text('Customer'), money('Revenue, operations'), money('Revenue, accounting'), money('Difference'), money('Cost, operations'), money('Cost, accounting'), money('Difference'), money('Margin, operations'), money('Margin, accounting')], rows: [...out, ...(out.length ? [{ cells: ['Total', '', ...[2, 3, 4, 5, 6, 7, 8, 9].map(t)], bold: true, total: true }] : [])] }],
  };
};

// ── Credit ───────────────────────────────────────────────────────────────────
const Org = () => require('../models').Organization;
/** What a customer owes, is about to owe and may owe. */
const creditOf = async (partnerId) => {
  const o = S(partnerId) && await Org().findByPk(S(partnerId), { raw: true });
  if (!o) return null;
  const limit = n(o.approvedCreditLimit);
  const days = n(o.approvedCreditDays);
  const inv = await M(MOVE).findAll({ where: { partner_id: S(partnerId), move_type: { [Op.in]: ['out_invoice', 'out_refund'] }, state: 'posted', payment_state: { [Op.in]: ['not_paid', 'partial', 'in_payment'] } }, raw: true });
  const open = r2(inv.reduce((s, m) => s + n(m.amount_residual_signed), 0));
  const jobs = await M(HM).findAll({ where: { client_id: S(partnerId), state: { [Op.notIn]: ['cancelled', 'created', 'job_close'] } }, attributes: ['id'], raw: true });
  const ch = jobs.length ? await M('house.shipment.charge.revenue').findAll({ where: { house_shipment_id: { [Op.in]: jobs.map((j) => String(j.id)) }, status: { [Op.or]: [{ [Op.notIn]: ['fully_invoiced'] }, { [Op.is]: null }] } }, raw: true }) : [];
  const uninvoiced = r2(ch.reduce((s, c) => s + Math.max(0, n(c.total_amount) - n(c.actual_invoiced_amount)), 0));
  const t = orm().today();
  const late = inv.filter((m) => m.move_type === 'out_invoice' && days && day(m.invoice_date) && addDays(day(m.invoice_date), days) < t);
  const used = r2(open + uninvoiced);
  const why = [limit && used > limit ? `credit used ${used} of ${r2(limit)}` : '', late.length ? `${late.length} invoice(s) unpaid after ${days} credit days, the oldest ${late.map((m) => day(m.invoice_date)).sort()[0]}` : ''].filter(Boolean);
  return { name: o.companyName, limit, days, open, uninvoiced, used, late, why };
};
hook('beforeWrite', async (m, ids, v) => {
  if (m !== HM || !v.state || ['created', 'cancelled'].includes(v.state) || !(await settings()).credit_check) return v;
  for (const id of ids) {
    const h = await row(HM, id);
    // Only the step that books the job is stopped, not jobs already moving.
    if (h.state !== 'created' || h.credit_override) continue;
    const c = await creditOf(v.client_id || h.client_id);
    if (c && c.limit) { const more = n(h.estimated_revenue); if (c.used + more > c.limit && !c.why.some((w) => /credit used/.test(w))) c.why.unshift(`credit used ${c.used} plus this job ${r2(more)} is over the limit ${r2(c.limit)}`); }
    if (c && c.why.length) throw err(422, `The booking is stopped for ${c.name}: ${c.why.join('; ')}. Someone with the right to override credit can release it (Release Credit Stop).`);
  }
  return v;
});
button(HM, 'cf_credit_override', async (ids) => { const h = await row(HM, ids[0]); const c = await creditOf(h.client_id); return ask('Release Credit Stop', 'cf_credit_release', { kind: 'text', label: 'Reason', message: c ? `${c.name}: ${c.why.join('; ') || `credit used ${c.used} of ${r2(c.limit)}`}` : 'This job has no customer.' }); });
button(HM, 'cf_credit_release', async (ids, kw, ctx) => {
  const why = String(kw.value || '').trim();
  if (!why) throw err(422, 'Give the reason.');
  const by = `${ctx.userName || 'User'} ${String(now()).slice(0, 16)}: ${why}`.slice(0, 1000);
  await M(HM).update({ credit_override: by }, { where: { id: ids[0] } });
  await gaps.log(HM, ids[0], `Credit stop released. ${by}`, ctx);
  return true;
});
// ── Opening a closed job again ───────────────────────────────────────────────
for (const m of [HM, MM, 'freight.service.job']) {
  button(m, 'cf_reopen_job', async (ids) => {
    if ((await row(m, ids[0])).state !== 'job_close') throw err(422, 'Only a closed job is opened again.');
    return ask('Reopen Closed Job', 'cf_reopen', { kind: 'text', label: 'Reason' });
  });
  button(m, 'cf_reopen', async (ids, kw, ctx) => {
    const why = String(kw.value || '').trim().slice(0, 1000);
    if (!why) throw err(422, 'Give the reason.');
    for (const j of await byIds(m, ids)) if (j.state !== 'job_close') throw err(422, 'Only a closed job is opened again.');
    await core.guard('reopen', () => orm().write(m, ids, { state: 'completed' }, ctx));
    for (const id of ids) await gaps.log(m, id, `Closed job opened again. Reason: ${why}`, ctx);
    return true;
  });
  before(m, 'action_change_status', btn('Reopen Closed Job', 'cf_reopen_job', [['state', '!=', 'job_close']], ''));
}
hook('beforeWrite', async (m, ids, v) => {
  if ([HM, MM, 'freight.service.job'].includes(m) && v.state && v.state !== 'job_close' && !core.during('reopen')) for (const j of await byIds(m, ids)) if (j.state === 'job_close') throw err(422, 'This job is closed. Use Reopen Closed Job.');
  return v;
});
flow.ui.carry(HM, ['credit_override']);
before(HM, 'action_change_status', btn('Release Credit Stop', 'cf_credit_override', ['|', ['state', '!=', 'created'], ['credit_override', '!=', false]], ''));
hook('onchange', async (m, values, field) => {
  if (![HM, QM].includes(m) || field !== 'client_id' || !S(values.client_id) || !(await settings()).credit_check) return {};
  const c = await creditOf(S(values.client_id));
  return c && c.why.length ? { __warning: { title: 'Credit', message: `${c.name}: ${c.why.join('; ')}.` } } : {};
});
const creditControl = async () => {
  const orgs = await Org().findAll({ where: { [Op.or]: [{ approvedCreditLimit: { [Op.gt]: 0 } }, { approvedCreditDays: { [Op.gt]: 0 } }] }, raw: true });
  const out = [];
  for (const o of orgs) { const c = await creditOf(o.id); out.push({ cells: [c.name, r2(c.limit), c.open, c.uninvoiced, c.used, c.limit ? r2(c.limit - c.used) : '', c.limit ? r2((c.used / c.limit) * 100) : '', c.days || '', c.late.length, c.why.length ? 'Stopped' : 'Open'], open: { model: 'res.partner', res_id: o.id } }); }
  return { title: 'Credit Control', noPeriod: true, noPosted: true, empty: 'No customer has a credit limit or credit days.', columns: [text('Customer'), money('Limit'), money('Unpaid invoices'), money('Not yet invoiced'), money('Used'), money('Free'), percent('Used %'), int('Credit days'), int('Late invoices'), text('Booking')], rows: out.sort((a, b) => (b.cells[6] || 0) - (a.cells[6] || 0)) };
};

// ── Before a vendor bill is posted ───────────────────────────────────────────
acc.LISTEN.check.push(async (move) => {
  if (move.move_type !== 'in_invoice' || !(await settings()).bill_needs_paper) return;
  const Att = Object.values(R.OgRef.sequelize.models).find((x) => x.name === 'DwAttachment');
  if (!(await Att.count({ where: { res_model: MOVE, res_id: move.id } }))) throw err(422, "Attach the vendor's invoice before the bill is posted.");
});

Object.assign(fin.KINDS, {
  wip_report: { model: MOVE, run: wipReport }, cash_flow: { model: MOVE, run: cashFlow }, ops_vs_accounts: { model: MOVE, run: opsVsAccounts },
  interbranch_balances: { model: IB, run: interbranch }, credit_control: { model: MOVE, run: creditControl },
});
fin.SCOPED.add('cash_flow');

module.exports = { entry, undo, accountFor, creditOf, companyOf };
