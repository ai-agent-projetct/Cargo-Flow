// Advanced features, part 1: their settings and menus, the workflow bar,
// milestone rules and alerts, the pending actions dashboard and reports sent
// by e-mail on a schedule.
const { Op } = require('sequelize');
const R = require('./registry');
const { button, hook, MENU_REPORTS, nextNumber } = require('./methods');
const { registerCompute } = require('./orm');
const { row, err, pdfTable, HM, MM, QM, OPP } = require('./dpw-ops');
const flow = require('./dpw-flow');
const gaps = require('./dpw-gaps');
const mailer = require('./mailer');
const fin = require('./finreports');
const { MENUS, REPORTS, MODELS: OURS } = require('./plus-models');

const { notify, ask, namesOf, nameOf, keyOf, stateLabel, now, n, r2, S, list } = flow.ui;
const M = (m) => R.MODELS[m];
const F = (m) => R.fieldsOf(m) || {};
const orm = () => require('./orm');
const today = () => orm().today();
const addDays = (d, k) => { const x = new Date(`${String(d).slice(0, 10)}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + Number(k || 0)); return x.toISOString().slice(0, 10); };
const day = (v) => (v ? (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10) : null);
const OPEN_JOB = { [Op.notIn]: ['completed', 'job_close', 'cancelled'] };
const text = (label) => ({ label, type: 'text' });
const int = (label) => ({ label, type: 'int' });
const money = (label) => ({ label, type: 'money' });

// ── Settings ─────────────────────────────────────────────────────────────────
const SET = 'advanced.settings';
// Controls that would stop a step users do today start switched off.
const DEFAULTS = {
  name: 'Advanced Features', workflow_bar: true, print_by_mode: true, completion_check: true, milestone_sync: true, alert_email: false,
  wip_accounting: false, bill_needs_paper: false, credit_check: true, reexport_needs_invoice: false,
  co2_sea: 16, co2_air: 600, co2_road: 100, co2_rail: 25, privacy_days: 30,
};
// Marks what this request is doing, so that its own writes do not start the
// same work again; other requests at the same moment are not affected.
const doing = new (require('async_hooks').AsyncLocalStorage)();
const during = (name) => (doing.getStore() || []).includes(name);
const guard = (name, fn) => doing.run([...(doing.getStore() || []), name], fn);

let cache = null;
const settings = async () => { cache = cache || await M(SET).findByPk(1, { raw: true }) || DEFAULTS; return cache; };
hook('afterWrite', async (m) => { if (m === SET) cache = null; });
hook('beforeCreate', async (m, v) => { if (m === SET && await M(SET).count()) throw err(422, 'The settings exist already: change them instead.'); return v; });
// New records of these models start in their first state.
hook('beforeCreate', async (m, v) => (OURS[m] && F(m).state && !v.state ? { ...v, state: F(m).state.selection[0][0] } : v));
hook('beforeUnlink', async (m) => { if (m === SET) throw err(422, 'The settings cannot be deleted.'); });

// ── Menus and reports ────────────────────────────────────────────────────────
let nextId = 910000;
const menuAt = (path) => {
  const found = R.U.menus.find((x) => x.complete_name === path);
  if (found) return found;
  const cut = path.lastIndexOf('/');
  const parent = cut > 0 ? menuAt(path.slice(0, cut)) : null;
  nextId += 1;
  const made = { id: nextId, complete_name: path, action: false, sequence: 950, parent_id: parent ? [parent.id, parent.complete_name] : false, web_icon: false };
  R.U.menus.push(made);
  return made;
};
for (const [path, model, more = {}] of MENUS) {
  const m = menuAt(path);
  nextId += 1;
  R.U.actions.push({ id: nextId, name: path.split('/').pop(), res_model: model, views: [[false, 'tree'], [false, 'form']], domain: false, context: '{}', limit: 80, target: 'current', search_view_id: false, ...more });
  m.action = `ir.actions.act_window,${nextId}`;
}
for (const [path, kind] of REPORTS) { menuAt(path); MENU_REPORTS[path] = kind; }

// ── Workflow bar ─────────────────────────────────────────────────────────────
const MOVE = 'account.move';
const PF = 'pro.forma.invoice';
const PAY = 'account.payment';
const byIds = async (m, ids) => (ids.length ? M(m).findAll({ where: { id: { [Op.in]: [...new Set(ids.map(Number))] } }, order: [['id', 'ASC']], raw: true }) : []);
const linesOfJobs = async (ids) => (ids.length ? M('account.move.line').findAll({ where: { house_shipment_id: { [Op.in]: ids.map(String) } }, attributes: ['move_id'], raw: true }) : []);
/** Every document of the job a record belongs to, in the order of the flow. */
const workflow = async (m, id) => {
  const set = { quote: new Set(), house: new Set(), master: new Set(), move: new Set(), opp: new Set(), lead: new Set(), pf: new Set(), pay: new Set() };
  const r = await row(m, id);
  if (!r) return [];
  if (m === 'crm.prospect.lead') set.lead.add(r.id);
  if (m === OPP) set.opp.add(r.id);
  if (m === QM) set.quote.add(r.id);
  if (m === HM) set.house.add(r.id);
  if (m === MM) { set.master.add(r.id); for (const h of await flow.housesOf(r.id)) set.house.add(h.id); }
  if (m === PF) { set.pf.add(r.id); if (S(r.house_shipment_id)) set.house.add(Number(r.house_shipment_id)); }
  if (m === 'air.waybill') { if (S(r.house_shipment_id)) set.house.add(Number(r.house_shipment_id)); if (S(r.master_shipment_id)) set.master.add(Number(r.master_shipment_id)); if (r.kind === 'mawb') for (const h of await flow.housesOf(r.master_shipment_id)) set.house.add(h.id); }
  if (m === PAY) { set.pay.add(r.id); for (const x of (await orm().read(PAY, [r.id], ['reconciled_invoice_ids', 'reconciled_bill_ids'])).flatMap((p) => [...(p.reconciled_invoice_ids || []), ...(p.reconciled_bill_ids || [])])) set.move.add(x); }
  if (m === MOVE) set.move.add(r.id);
  if (['vendor.invoice.request', 'document.scan'].includes(m) && S(r.house_shipment_id || r.shipment_id)) set.house.add(Number(r.house_shipment_id || r.shipment_id));
  if (set.move.size) for (const l of await M('account.move.line').findAll({ where: { move_id: { [Op.in]: [...set.move].map(String) }, house_shipment_id: { [Op.ne]: null } }, attributes: ['house_shipment_id'], raw: true })) set.house.add(Number(l.house_shipment_id));
  // Down to the quote, then up again to everything made from it.
  for (const h of await byIds(HM, [...set.house])) { if (S(h.shipment_quote_id)) set.quote.add(Number(h.shipment_quote_id)); if (S(h.parent_id)) set.master.add(Number(h.parent_id)); }
  if (set.lead.size) for (const o of await M(OPP).findAll({ where: { lead_id: { [Op.in]: [...set.lead].map(String) } }, raw: true })) set.opp.add(o.id);
  if (set.opp.size) for (const q of await M(QM).findAll({ where: { opportunity_id: { [Op.in]: [...set.opp].map(String) } }, attributes: ['id'], raw: true })) set.quote.add(q.id);
  for (const q of await byIds(QM, [...set.quote])) if (S(q.opportunity_id)) set.opp.add(Number(q.opportunity_id));
  for (const o of await byIds(OPP, [...set.opp])) if (S(o.lead_id)) set.lead.add(Number(o.lead_id));
  if (set.quote.size && !set.house.size) for (const h of await M(HM).findAll({ where: { shipment_quote_id: { [Op.in]: [...set.quote].map(String) } }, raw: true })) { set.house.add(h.id); if (S(h.parent_id)) set.master.add(Number(h.parent_id)); }
  const houses = [...set.house];
  for (const l of await linesOfJobs(houses)) set.move.add(Number(l.move_id));
  if (houses.length) for (const p of await M(PF).findAll({ where: { house_shipment_id: { [Op.in]: houses.map(String) } }, attributes: ['id'], raw: true })) set.pf.add(p.id);
  const moves = (await byIds(MOVE, [...set.move])).filter((x) => x.state !== 'cancel');
  const step = (label, model, items) => ({ label, model, items: items.map(([x, name, state]) => ({ id: x.id, name: name || `#${x.id}`, state, current: model === m && x.id === Number(id) })) });
  const st = (model) => (x) => stateLabel(model, x.state);
  const paid = (x) => (x.state !== 'posted' ? stateLabel(MOVE, x.state) : { paid: 'Paid', partial: 'Partly paid', in_payment: 'In payment', reversed: 'Reversed' }[x.payment_state] || 'Unpaid');
  const hs = await byIds(HM, houses);
  const ms = await byIds(MM, [...set.master]);
  const isSale = (x) => /^out_/.test(x.move_type || '');
  const isBuy = (x) => /^in_/.test(x.move_type || '');
  const awb = houses.length || set.master.size ? await M('air.waybill').findAll({ where: { state: { [Op.ne]: 'cancelled' }, [Op.or]: [{ house_shipment_id: { [Op.in]: houses.map(String) } }, { master_shipment_id: { [Op.in]: [...set.master].map(String) } }] }, raw: true }) : [];
  return [
    step('Lead', 'crm.prospect.lead', (await byIds('crm.prospect.lead', [...set.lead])).map((x) => [x, x.name])),
    step('Opportunity', OPP, (await byIds(OPP, [...set.opp])).map((x) => [x, x.name])),
    step('Quote', QM, (await byIds(QM, [...set.quote])).map((x) => [x, x.name, st(QM)(x)])),
    step('Booking', HM, hs.map((x) => [x, x.booking_nomination_no, st(HM)(x)])),
    step('House BL', HM, hs.filter((x) => x.hbl_number).map((x) => [x, x.hbl_number])),
    step('Master', MM, ms.map((x) => [x, x.name || x.awb_number || x.carrier_booking_reference_number, st(MM)(x)])),
    step('Air Waybill', 'air.waybill', awb.map((x) => [x, x.name, st('air.waybill')(x)])),
    step('Pro Forma', PF, (await byIds(PF, [...set.pf])).map((x) => [x, x.name, st(PF)(x)])),
    step('Invoice', MOVE, moves.filter(isSale).map((x) => [x, x.name && x.name !== '/' ? x.name : 'Draft', paid(x)])),
    step('Vendor Bill', MOVE, moves.filter(isBuy).map((x) => [x, x.name && x.name !== '/' ? x.name : 'Draft', paid(x)])),
  ].filter((s) => s.items.length);
};

// ── Milestones ───────────────────────────────────────────────────────────────
const RULE = 'milestone.rule';
const ALERT = 'milestone.alert';
const EV = 'freight.house.shipment.event';
const stateOf = (a, remind) => {
  if (a.done_date) return a.done_date > a.due_date ? 'done_late' : 'done';
  const t = today();
  return a.due_date < t ? 'late' : addDays(a.due_date, -(remind || 0)) <= t ? 'soon' : 'planned';
};
/** Bring the milestone plan of some jobs up to date with the rules. */
const syncAlerts = async (houseIds, ctx) => {
  const rules = await M(RULE).findAll({ where: { active: { [Op.not]: false } }, raw: true });
  for (const id of houseIds) {
    const h = await row(HM, id);
    if (!h) continue;
    const have = new Map((await M(ALERT).findAll({ where: { shipment_id: String(id) }, raw: true })).map((a) => [String(a.rule_id), a]));
    if (h.state === 'cancelled') { await M(ALERT).destroy({ where: { shipment_id: String(id) } }); continue; }
    const events = await M(EV).findAll({ where: { shipment_id: String(id), actual_datetime: { [Op.ne]: null } }, raw: true });
    for (const r of rules) {
      const fits = (!S(r.transport_mode_id) || S(r.transport_mode_id) === S(h.transport_mode_id)) && (!S(r.shipment_type_id) || S(r.shipment_type_id) === S(h.shipment_type_id));
      const old = have.get(String(r.id));
      have.delete(String(r.id));
      if (!fits || !h[r.basis]) { if (old) await M(ALERT).destroy({ where: { id: old.id } }); continue; }
      const done = events.filter((e) => S(e.event_type_id) === S(r.event_type_id)).map((e) => day(e.actual_datetime)).sort()[0] || null;
      const v = { rule_id: String(r.id), shipment_id: String(id), name: r.name, due_date: addDays(day(h[r.basis]), r.days), done_date: done, owner_id: S(r.owner_id) || S(h.user_id) || S(h.sales_agent_id) };
      v.state = stateOf(v, r.remind_days);
      if (old) { if (old.due_date !== v.due_date) v.notified = false; await M(ALERT).update(v, { where: { id: old.id } }); } else await M(ALERT).create({ ...v, create_uid: (ctx || {}).uid || null });
    }
    if (have.size) await M(ALERT).destroy({ where: { id: { [Op.in]: [...have.values()].map((a) => a.id) } } });
  }
};
hook('afterWrite', async (m, ids, vals, ctx) => {
  if (m === HM && Object.keys(vals || {}).some((k) => ['shipment_date', 'etd_time', 'eta_time', 'state', 'user_id', 'transport_mode_id', 'shipment_type_id'].includes(k))) await syncAlerts(ids, ctx);
  if (m === EV) await syncAlerts([...new Set((await byIds(EV, ids)).map((e) => S(e.shipment_id)).filter(Boolean))], ctx);
  if (m === RULE) await syncAlerts((await M(HM).findAll({ where: { state: OPEN_JOB }, attributes: ['id'], raw: true })).map((h) => h.id), ctx);
});
hook('beforeUnlink', async (m, ids) => {
  if (m === HM) await M(ALERT).destroy({ where: { shipment_id: { [Op.in]: ids.map(String) } } });
  if (m === RULE) await M(ALERT).destroy({ where: { rule_id: { [Op.in]: ids.map(String) } } });
});
const mailOf = async (uid) => { const u = S(uid) ? await require('../models').User.findByPk(S(uid), { attributes: ['email', 'name'], raw: true }) : null; return u && u.email; };
/** Late milestones: a To Do for the owner once, and an e-mail when switched on. */
const alertLate = async () => {
  const open = (await M(HM).findAll({ where: { state: OPEN_JOB }, attributes: ['id'], raw: true })).map((h) => String(h.id));
  const rules = new Map((await M(RULE).findAll({ raw: true })).map((r) => [String(r.id), r]));
  const chatter = require('./chatter');
  const { alert_email: mail } = await settings();
  let told = 0;
  for (const a of await M(ALERT).findAll({ where: { done_date: null, shipment_id: { [Op.in]: open } }, raw: true })) {
    const state = stateOf(a, (rules.get(String(a.rule_id)) || {}).remind_days);
    if (state !== a.state) await M(ALERT).update({ state }, { where: { id: a.id } });
    // Old delays stay on the list; only fresh ones make a new task.
    if (state !== 'late' || a.notified || !a.owner_id || a.due_date < addDays(today(), -7)) continue;
    await chatter.call('mail.activity', 'create', [{ res_model: HM, res_id: Number(a.shipment_id), activity_type_id: 4, summary: `Late milestone: ${a.name}`, note: `Due on ${a.due_date}.`, user_id: a.owner_id, date_deadline: today() }], {}, { uid: a.owner_id, userName: 'Milestone alerts' }, () => true);
    if (mail) {
      const to = await mailOf(a.owner_id);
      const job = await nameOf(HM, a.shipment_id);
      if (to) await mailer.send({ to, subject: `Late milestone on ${job}: ${a.name}`, text: `${a.name} was due on ${a.due_date} for ${job}.` }).catch(() => null);
    }
    await M(ALERT).update({ notified: true }, { where: { id: a.id } });
    told += 1;
  }
  return told;
};
const onTime = async ({ range }) => {
  const where = range ? { due_date: { [Op.between]: range } } : {};
  const all = await M(ALERT).findAll({ where, raw: true });
  const by = new Map();
  for (const a of all) { const e = by.get(a.name) || { done: 0, done_late: 0, late: 0, open: 0 }; e[a.state === 'soon' || a.state === 'planned' ? 'open' : a.state] += 1; by.set(a.name, e); }
  const late = all.filter((a) => a.state === 'late').sort((a, b) => a.due_date.localeCompare(b.due_date));
  const jobs = await namesOf(HM, late.map((a) => a.shipment_id));
  const users = await namesOf('res.users', late.map((a) => a.owner_id));
  const measured = all.filter((a) => ['done', 'done_late', 'late'].includes(a.state)).length;
  return {
    title: 'On-time Milestones', dashboard: true, period: true,
    kpis: [{ label: 'On time', value: measured ? r2((all.filter((a) => a.state === 'done').length / measured) * 100) : 0, type: 'percent' }, { label: 'Late and open', value: late.length }, { label: 'Done late', value: all.filter((a) => a.state === 'done_late').length }],
    tables: [
      { title: 'By milestone', columns: [text('Milestone'), int('On time'), int('Done late'), int('Late'), int('Still to come')], rows: [...by].sort().map(([k, e]) => ({ cells: [k, e.done, e.done_late, e.late, e.open], open: { model: ALERT, domain: [['name', '=', k]], name: k } })) },
      { title: 'Late now', columns: [text('Shipment'), text('Milestone'), text('Due'), text('Owner')], rows: late.map((a) => ({ cells: [jobs.get(String(a.shipment_id)) || a.shipment_id, a.name, a.due_date, users.get(String(a.owner_id)) || ''], open: { model: HM, res_id: Number(a.shipment_id) } })) },
    ],
  };
};

// ── Pending actions ──────────────────────────────────────────────────────────
const ALL = async () => true;
const pending = async ({ q }) => {
  const { user = null, may = ALL } = q.viewer || {};
  const mine = q.mine === '1' && user;
  const t = today();
  const Activity = Object.values(R.OgRef.sequelize.models).find((x) => /MailActivity$/.test(x.name));
  await Activity.sync();
  const acts = [];
  for (const a of await Activity.findAll({ where: mine ? { user_id: String(user) } : {}, order: [['date_deadline', 'ASC']], raw: true })) if (await may(a.res_model)) acts.push(a);
  const labels = new Map();
  for (const m of [...new Set(acts.map((a) => a.res_model))]) if (R.isOwn(m)) labels.set(m, await namesOf(m, acts.filter((a) => a.res_model === m).map((a) => a.res_id)));
  const actRows = (test) => acts.filter((a) => test(String(a.date_deadline).slice(0, 10))).map((a) => ({ cells: [(labels.get(a.res_model) || new Map()).get(String(a.res_id)) || `${a.res_model} ${a.res_id}`, a.summary || '', a.user_name || '', String(a.date_deadline).slice(0, 10)], open: { model: a.res_model, res_id: a.res_id } }));
  const actCols = [text('Document'), text('Action'), text('Assigned to'), text('Due')];
  const tables = [
    { title: 'Overdue', columns: actCols, rows: actRows((d) => d < t), empty: 'Nothing is overdue.' },
    { title: 'Today', columns: actCols, rows: actRows((d) => d === t), empty: 'Nothing is due today.' },
    { title: 'Coming up', columns: actCols, rows: actRows((d) => d > t), empty: 'Nothing is planned.' },
  ];
  // Documents waiting for a decision or for the next step of the flow.
  const waiting = async (title, m, where, cells, cols, empty = 'Nothing is waiting.') => {
    if (!(await may(m))) return [];
    const rs = await M(m).findAll({ where: { ...where, ...(mine && F(m).user_id ? { user_id: String(user) } : {}) }, order: [['id', 'DESC']], limit: 200, raw: true });
    const names = await namesOf(m, rs.map((r) => r.id));
    const partners = await namesOf('res.partner', rs.map((r) => r.client_id || r.partner_id || r.vendor_id || r.agent_id));
    tables.push({ title, empty, columns: [text('Document'), text('Partner'), ...cols], rows: rs.map((r) => ({ cells: [names.get(String(r.id)) || r.id, partners.get(String(r.client_id || r.partner_id || r.vendor_id || r.agent_id)) || '', ...cells(r)], open: { model: m, res_id: r.id } })) });
    return rs;
  };
  const date = (k) => (r) => [day(r[k]) || ''];
  const approvals = [
    ...await waiting('Quotes to approve', QM, { state: { [Op.in]: ['to_approve', 'pricing_approval'] } }, (r) => [stateLabel(QM, r.state), ...date('date')(r)], [text('Status'), text('Date')]),
    ...await waiting('Vendor bills to approve', 'vendor.invoice.request', { status: 'approval_pending' }, date('request_date'), [text('Requested')]),
    ...await waiting('Pro forma invoices to approve', PF, { state: 'to_approve' }, () => [], []),
  ];
  await waiting('Rate requests waiting for a vendor', 'rate.request', { vendor_rate_status: { [Op.in]: ['pending', 'renegotiate_pending'] }, quote_status: { [Op.ne]: 'cancel' } }, (r) => [day(r.create_date), `${Math.max(0, Math.round((Date.now() - new Date(r.create_date)) / 86400000))} days`], [text('Sent'), text('Waiting')]);
  const accepted = await M(QM).findAll({ where: { state: 'accept' }, attributes: ['id'], raw: true });
  const used = new Set((await M(HM).findAll({ where: { shipment_quote_id: { [Op.in]: accepted.map((x) => String(x.id)) } }, attributes: ['shipment_quote_id'], raw: true })).map((x) => String(x.shipment_quote_id)));
  for (const j of await M('freight.service.job').findAll({ where: { service_job_quote_id: { [Op.in]: accepted.map((x) => String(x.id)) } }, attributes: ['service_job_quote_id'], raw: true })) used.add(String(j.service_job_quote_id));
  await waiting('Accepted quotes without a shipment', QM, { id: { [Op.in]: accepted.map((x) => x.id).filter((x) => !used.has(String(x))) } }, date('date'), [text('Date')], 'Every accepted quote became a shipment.');
  await waiting('Shipments without a master', HM, { parent_id: null, is_direct_shipment: { [Op.not]: true }, state: { [Op.notIn]: ['created', 'completed', 'job_close', 'cancelled'] } }, (r) => [stateLabel(HM, r.state), day(r.etd_time) || ''], [text('Status'), text('ETD')]);
  await waiting('Master shipments still in draft', MM, { state: 'draft' }, date('etd_time'), [text('ETD')]);
  if (await may(MOVE)) {
    const done = await M(HM).findAll({ where: { state: 'completed' }, order: [['id', 'DESC']], limit: 300, raw: true });
    const billed = await stages(done.map((h) => h.id));
    const rows = done.filter((h) => ['none', 'pending', 'part'].includes(billed.get(String(h.id))));
    const names = await namesOf(HM, rows.map((r) => r.id));
    tables.push({ title: 'Completed shipments to invoice', columns: [text('Shipment'), text('Billing')], rows: rows.map((h) => ({ cells: [names.get(String(h.id)), stateLabelOf(billed.get(String(h.id)))], open: { model: HM, res_id: h.id } })), empty: 'Every completed shipment is invoiced.' });
    const pfs = await M(PF).findAll({ where: { state: 'approved' }, attributes: ['id'], raw: true });
    const inv = new Set((await M(MOVE).findAll({ where: { pro_forma_invoice_id: { [Op.in]: pfs.map((x) => String(x.id)) }, state: { [Op.ne]: 'cancel' } }, attributes: ['pro_forma_invoice_id'], raw: true })).map((x) => String(x.pro_forma_invoice_id)));
    await waiting('Approved pro formas not invoiced', PF, { id: { [Op.in]: pfs.map((x) => x.id).filter((x) => !inv.has(String(x))) } }, () => [], []);
    const due = { state: 'posted', payment_state: { [Op.in]: ['not_paid', 'partial'] }, invoice_date_due: { [Op.lte]: t } };
    const amounts = (r) => [r.invoice_date_due || '', n(r.amount_residual)];
    await waiting('Customer invoices past due', MOVE, { ...due, move_type: 'out_invoice' }, amounts, [text('Due'), money('Open')], 'No customer invoice is past due.');
    await waiting('Vendor bills to pay', MOVE, { ...due, move_type: 'in_invoice' }, amounts, [text('Due'), money('Open')], 'No vendor bill is past due.');
  }
  return {
    title: 'Pending Actions', dashboard: true, mine: !!user,
    kpis: [{ label: 'Overdue', value: tables[0].rows.length }, { label: 'Today', value: tables[1].rows.length }, { label: 'Coming up', value: tables[2].rows.length }, { label: 'Pending approvals', value: approvals.length }],
    tables,
  };
};

// ── Billing stage of a job ───────────────────────────────────────────────────
const STAGE = [['none', 'No charges'], ['pending', 'Invoice pending'], ['part', 'Partly invoiced'], ['invoiced', 'Invoiced'], ['paid', 'Paid']];
const stateLabelOf = (k) => (STAGE.find(([a]) => a === k) || [k, k])[1];
const stages = async (ids) => {
  const out = new Map(ids.map((id) => [String(id), 'none']));
  if (!ids.length) return out;
  const by = new Map();
  for (const c of await M('house.shipment.charge.revenue').findAll({ where: { house_shipment_id: { [Op.in]: ids.map(String) } }, attributes: ['house_shipment_id', 'status', 'amount_residual'], raw: true })) by.set(String(c.house_shipment_id), [...(by.get(String(c.house_shipment_id)) || []), c]);
  for (const [id, cs] of by) {
    const full = cs.filter((c) => c.status === 'fully_invoiced');
    out.set(id, full.length === cs.length ? (cs.every((c) => n(c.amount_residual) <= 0.005) ? 'paid' : 'invoiced') : full.length || cs.some((c) => c.status === 'partial') ? 'part' : 'pending');
  }
  return out;
};
registerCompute(HM, 'billing_stage', async (h) => (await stages([h.id])).get(String(h.id)));

// ── Reports by e-mail ────────────────────────────────────────────────────────
const SCH = 'report.schedule';
const BLANK = new Set(['master_profitability', 'job_reconciliation', 'pending_actions']);
const span = (p) => {
  const t = today();
  const first = `${t.slice(0, 7)}-01`;
  return { yesterday: [addDays(t, -1), addDays(t, -1)], last_7: [addDays(t, -7), addDays(t, -1)], this_month: [first, t], last_month: [`${addDays(first, -1).slice(0, 7)}-01`, addDays(first, -1)], this_year: [`${t.slice(0, 4)}-01-01`, t] }[p || 'last_month'];
};
/** The next moment a schedule is due after `from`. */
const nextRun = (s, from = new Date()) => {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), Math.min(23, Math.max(0, n(s.hour)))));
  if (s.frequency === 'monthly') {
    const at = (y, mo) => new Date(Date.UTC(y, mo, Math.min(Math.max(1, n(s.month_day) || 1), new Date(Date.UTC(y, mo + 1, 0)).getUTCDate()), d.getUTCHours()));
    const x = at(d.getUTCFullYear(), d.getUTCMonth());
    return x > from ? x : at(d.getUTCFullYear(), d.getUTCMonth() + 1);
  }
  const step = s.frequency === 'weekly' ? (Number(s.weekday ?? 1) - d.getUTCDay() + 7) % 7 : 0;
  d.setUTCDate(d.getUTCDate() + step);
  if (d <= from) d.setUTCDate(d.getUTCDate() + (s.frequency === 'weekly' ? 7 : 1));
  return d;
};
const flat = (rep) => {
  const out = [];
  const cell = (c, v) => (v === null || v === undefined ? '' : c.type === 'money' || c.type === 'percent' ? (typeof v === 'number' ? v.toFixed(2) : String(v)) : String(v));
  const walk = (cols, rs, depth) => rs.forEach((r) => { out.push(cols.map((c, i) => `${i ? '' : '  '.repeat(depth)}${cell(c, r.cells[i])}`)); if (r.children) walk(cols, r.children, depth + 1); });
  return { of: (t) => { out.length = 0; walk(t.columns, t.rows, 0); return [...out]; } };
};
const reportFile = async (s) => {
  const [from, to] = span(s.period);
  const rep = await fin.run(s.kind, { date_from: from, date_to: to, ...(S(s.company_id) ? { company_id: S(s.company_id) } : {}), ...(S(s.partner_id) ? { partner_id: S(s.partner_id) } : {}) });
  if (s.format === 'xlsx') { const f = fin.toSheet(rep); return { ...f, title: rep.title, from, to }; }
  const tables = rep.dashboard ? rep.tables : [rep];
  const width = Math.max(...tables.map((t) => t.columns.length), 1);
  const body = tables.flatMap((t) => [...(rep.dashboard ? [[t.title.toUpperCase()], t.columns.map((c) => c.label)] : []), ...flat(rep).of(t), ...(rep.dashboard ? [['']] : [])]).map((r) => [...r, ...Array(width).fill('')].slice(0, width));
  const head = rep.dashboard ? [rep.title, ...Array(width - 1).fill('')] : rep.columns.map((c) => c.label);
  return { filename: `${rep.title.replace(/[^\w]+/g, '_')}.pdf`, mime: 'application/pdf', encoding: 'base64', content: pdfTable(head, body, `${rep.title}  ${from} to ${to}`), title: rep.title, from, to };
};
const sendReport = async (s) => {
  const to = mailer.addresses ? mailer.addresses(s.recipients) : String(s.recipients).split(/[,;]\s*/);
  const f = await reportFile(s);
  await mailer.send({ to, subject: `${s.name}: ${f.title} ${f.from} to ${f.to}`, text: `${f.title} for ${f.from} to ${f.to} is attached.`, attachments: [{ filename: f.filename, content: Buffer.from(f.content, 'base64'), contentType: f.mime }] });
};
const checkSchedule = (v) => {
  if ('recipients' in v && !String(v.recipients || '').split(/[,;]/).map((x) => x.trim()).filter(Boolean).every((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x))) throw err(422, 'Enter valid e-mail addresses, separated by commas.');
  if ('kind' in v && v.kind && !fin.KINDS[v.kind]) throw err(422, 'Choose a report.');
};
hook('beforeCreate', async (m, v) => { if (m === SCH) { checkSchedule(v); v.next_run = nextRun(v); if (v.active === undefined) v.active = true; } return v; });
hook('beforeWrite', async (m, ids, v) => {
  if (m === SCH) { checkSchedule(v); if (['frequency', 'weekday', 'month_day', 'hour'].some((k) => k in v)) v.next_run = nextRun({ ...(await row(SCH, ids[0])), ...v }); }
  return v;
});
button(SCH, 'cf_send_now', async (ids) => { for (const s of await byIds(SCH, ids)) { await sendReport(s); await M(SCH).update({ last_run: new Date(), last_result: 'Sent' }, { where: { id: s.id } }); } return notify('The report was sent.'); });
button(SCH, 'cf_preview', async (ids) => { const f = await reportFile(await row(SCH, ids[0])); return { type: 'cf.download', download: { filename: f.filename, mime: f.mime, encoding: 'base64', content: f.content } }; });
const sendDue = async () => {
  for (const s of await M(SCH).findAll({ where: { active: { [Op.not]: false }, next_run: { [Op.lte]: new Date() } }, raw: true })) {
    // The next date is set first: a report that fails is not sent again and again.
    await M(SCH).update({ next_run: nextRun(s), last_run: new Date() }, { where: { id: s.id } });
    const result = await sendReport(s).then(() => 'Sent', (e) => `Not sent: ${e.message}`.slice(0, 500));
    await M(SCH).update({ last_result: result }, { where: { id: s.id } });
  }
};

Object.assign(fin.KINDS, {
  pending_actions: { model: 'pending.actions', run: pending },
  milestone_performance: { model: ALERT, run: onTime },
});

// ── Background work ──────────────────────────────────────────────────────────
const JOBS = [alertLate, sendDue];
let busy = false;
const tick = async () => {
  if (busy) return;
  busy = true;
  try { for (const j of JOBS) await j().catch((e) => console.error(`Background job ${j.name}: ${e.message}`)); } finally { busy = false; }
};

// ── First records ────────────────────────────────────────────────────────────
const SEEDS = [];
const seedPlus = async () => {
  if (!(await M(SET).count())) await M(SET).create({ id: 1, ...DEFAULTS });
  if (!(await M(RULE).count())) {
    const ev = new Map((await M('freight.event.type').findAll({ attributes: ['id', 'code'], raw: true })).map((e) => [e.code, String(e.id)]));
    const rule = (name, code, mode, basis, days, remind_days) => ({ name, event_type_id: ev.get(code), transport_mode_id: mode, basis, days, remind_days, active: true });
    await M(RULE).bulkCreate([
      rule('Booking confirmed', 'BKNGCONFM', '1', 'shipment_date', 2, 1), rule('Departed from origin port', 'DPRORG', '1', 'etd_time', 1, 1), rule('Arrived at destination port', 'ARVDEST', '1', 'eta_time', 1, 2), rule('Cargo delivered', 'CRGDLV', '1', 'eta_time', 7, 2),
      rule('Flight booked', 'BKD', '2', 'shipment_date', 1, 1), rule('Flight departed', 'DEP', '2', 'etd_time', 0, 1), rule('Flight arrived', 'ARR', '2', 'eta_time', 0, 1), rule('Delivered', 'DLV', '2', 'eta_time', 3, 1),
    ].filter((r) => r.event_type_id));
  }
  for (const s of SEEDS) await s();
};
/** Once every report is known: the list a schedule can choose from. */
const finish = () => {
  F(SCH).kind.selection = Object.entries(MENU_REPORTS).filter(([, k]) => fin.KINDS[k] && !BLANK.has(k)).map(([p, k]) => [k, p.split('/').pop()]).filter(([k], i, a) => a.findIndex(([x]) => x === k) === i);
};

// A company's address and tax number are those of its contact.
const { ADDR } = require('./buttons');
const ADDRESS = ['street', 'street2', 'city', 'zip', 'state_id', 'country_id', 'vat', 'phone', 'email'];
const companyCard = async (id) => {
  const c = await row('res.company', id);
  if (!c) return null;
  const [a] = await orm().read('res.company', [c.id], ADDRESS.filter((k) => F('res.company')[k]));
  return { ...c, ...Object.fromEntries(Object.entries(a).filter(([k]) => k !== 'id').map(([k, v]) => [k, Array.isArray(v) ? String(v[0]) : v || ''])) };
};
hook('afterWrite', async (m, ids, vals, ctx) => {
  if (m !== 'res.company') return;
  const v = Object.fromEntries(ADDRESS.filter((k) => k in vals && F(m)[k] && F(m)[k].store === false).map((k) => [k, vals[k]]));
  if (!Object.keys(v).length) return;
  for (const c of await byIds(m, ids)) {
    const own = ADDR[String(c.id)];
    if (!own) { if (S(c.partner_id)) await orm().write('res.partner', [S(c.partner_id)], v, ctx); continue; }
    for (const [k, x] of Object.entries(v)) own[k] = F(m)[k].type === 'many2one' && S(x) ? (await orm().nameGet(F(m)[k].relation, [Array.isArray(x) ? x[0] : x]))[0] || false : x || false;
    const at = { model: 'cf.company.address', ref_id: String(c.id) };
    if (!(await R.OgRef.update({ data: own }, { where: at }))[0]) await R.OgRef.findOrCreate({ where: at, defaults: { ...at, name: c.name, data: own } });
  }
});
SEEDS.push(async () => { for (const r of await R.OgRef.findAll({ where: { model: 'cf.company.address' }, raw: true })) ADDR[r.ref_id] = typeof r.data === 'string' ? JSON.parse(r.data) : r.data; });

module.exports = {
  companyCard,
  during, guard, settings, workflow, syncAlerts, stages, stateLabelOf, nextRun, tick, JOBS, SEEDS, seedPlus, finish, addDays, day, byIds, mailOf, nextNumber, OPEN_JOB,
  col: { text, int, money, percent: (label) => ({ label, type: 'percent' }) }, gaps, ask, notify, now, keyOf, list,
};
