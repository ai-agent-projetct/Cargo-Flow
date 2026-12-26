// Behaviour of the Agency clone: numbering, onchange recomputation, and the
// header/smart buttons of the upstream forms (type="object" methods).
const { Op } = require('sequelize');
const R = require('./registry');

const orm = () => require('./orm');
const err = (status, message) => Object.assign(new Error(message), { statusCode: status });
const yyyy = () => String(new Date().getFullYear());

// Apps of the instance the clone serves (menu complete_name prefixes).
const MENU_ROOTS = R.INSTANCE === 'agency' ? [
  'Booking', 'Operations', 'Maintenance', 'Repair', 'Schedules', 'Administration',
  // Accounting entries whose model is part of the clone (security deposits,
  // principal SOA, automatic transfers, cheque books); the rest are
  // CargoFlo's own accounting screens and are filtered out by model.
  'Contacts', 'Accounting',
  // Other instances: every app of the instance.
] : [...new Set((R.U.menus || []).map((m) => m.complete_name.split('/')[0]))];
const MENU_REPORTS = {};

const viewById = (id) => {
  // Action-specific views: in the main extract (dpw) or the masters (agency).
  const v = (R.U.views && R.U.views[id]) || (R.MASTER_DATA && R.MASTER_DATA.views && R.MASTER_DATA.views[id]);
  return v ? { arch: v.arch, fields: v.fields, view_id: Number(id), name: v.name, model: v.model, type: v.type } : null;
};

// ── Numbering ────────────────────────────────────────────────────────────────
const nextNumber = async (m, field, prefix, pad, suffix = '') => {
  const rows = await R.MODELS[m].findAll({ where: { [field]: { [Op.like]: `${prefix}%${suffix}` } }, attributes: [field], raw: true });
  const max = rows.reduce((mx, r) => {
    const mid = String(r[field]).slice(prefix.length, suffix ? -suffix.length : undefined);
    const n = parseInt(mid, 10);
    return Number.isFinite(n) && n > mx ? n : mx;
  }, 0);
  return `${prefix}${String(max + 1).padStart(pad, '0')}${suffix}`;
};

const refCode = async (model, id, field = 'code') => {
  if (!id) return null;
  if (R.isOwn(model)) {
    const r = await R.MODELS[model].findByPk(Array.isArray(id) ? id[0] : id, { raw: true });
    return r ? (r[field] || r.name) : null;
  }
  return null;
};

// Upstream defaults are placeholders ('/', 'New', 'New Pre Booking Number').
const placeholder = (x) => !x || /^(\/|New\b)/.test(String(x));

// Upstream formats, as seen on the instance's records.
const SEQUENCES = {
  'nvocc.pre.booking': async (v) => {
    const cargo = (await refCode('cargo.type', v.cargo_type_id)) || 'FCL';
    const exp = Number(v.shipment_type_id) === 2 ? 'IMP' : 'EXP';
    return {
      name: await nextNumber('nvocc.pre.booking', 'name', `PB-SEA-${exp}-${String(cargo).toUpperCase()}/${yyyy()}/`, 5),
      cro_no: placeholder(v.cro_no) ? await nextNumber('nvocc.pre.booking', 'cro_no', `${yyyy()}-`, 5) : v.cro_no,
      gate_pass_no: placeholder(v.gate_pass_no) ? await nextNumber('nvocc.pre.booking', 'gate_pass_no', `GP-${yyyy()}-`, 5) : v.gate_pass_no,
    };
  },
  'nvocc.service.job': async (v) => {
    const cargo = (await refCode('cargo.type', v.cargo_type_id)) || 'FCL';
    const dir = Number(v.shipment_type_id) === 2 ? 'I' : 'E';
    return {
      name: await nextNumber('nvocc.service.job', 'name', `SEA-${dir}-${String(cargo).toUpperCase()}-${yyyy()}-`, 5),
      gate_pass_no: placeholder(v.gate_pass_no) ? await nextNumber('nvocc.service.job', 'gate_pass_no', `GP-${yyyy()}-`, 5) : v.gate_pass_no,
    };
  },
  'nvocc.master.service.job': async () => ({ name: await nextNumber('nvocc.master.service.job', 'name', `CONS-${yyyy()}-`, 5) }),
  'nvocc.manifest': async (v) => ({
    name: await nextNumber('nvocc.manifest', 'name', `${Number(v.shipment_type_id) === 1 ? 'EXP' : 'IMP'}-MH-`, 5, `/${yyyy().slice(2)}`),
    year: yyyy(),
  }),
  'maintenance.request': async () => ({ request_number: await nextNumber('maintenance.request', 'request_number', `MR/${yyyy()}/`, 5) }),
  'maintenance.repair.request': async () => ({ repair_request_number: await nextNumber('maintenance.repair.request', 'repair_request_number', `RR/${yyyy()}/`, 5) }),
  'maintenance.repair.request.job': async () => ({ repair_job_number: await nextNumber('maintenance.repair.request.job', 'repair_job_number', `RJ/${yyyy()}/`, 5) }),
  'security.deposit': async () => ({ name: await nextNumber('security.deposit', 'name', `SD/${yyyy()}/`, 5) }),
};

// Behaviour modules (accounting.js...) register per-model hooks here.
const HOOKS = { beforeCreate: [], beforeWrite: [], afterWrite: [], beforeUnlink: [], defaults: [], onchange: [] };
const hook = (kind, fn) => HOOKS[kind].push(fn);

const beforeCreate = async (m, vals, ctx) => {
  if (SEQUENCES[m]) {
    const seq = await SEQUENCES[m](vals);
    for (const [k, v] of Object.entries(seq)) if (placeholder(vals[k])) vals[k] = v;
  }
  let v = vals;
  for (const fn of HOOKS.beforeCreate) v = (await fn(m, v, ctx)) || v;
  return v;
};

const beforeWrite = async (m, ids, vals, ctx) => {
  let v = vals;
  for (const fn of HOOKS.beforeWrite) v = (await fn(m, ids, v, ctx)) || v;
  return v;
};
// Stored computed fields follow every write (compute.js).
// Stored related fields (document_mode = document_type_id.document_mode...)
// follow their source on every create / write, as in Odoo. A value the
// caller sets itself is kept.
// ponytail: forward only; a change on the source record (the document type)
// does not flow back to rows already saved.
const RELATED = new Map();
const storedRelated = (m) => {
  if (!RELATED.has(m)) {
    const cols = (R.MODELS[m] && R.MODELS[m].rawAttributes) || {};
    RELATED.set(m, Object.entries(R.fieldsOf(m)).filter(([k, f]) => f.related && f.store !== false && cols[k] && f.type !== 'one2many' && f.type !== 'many2many'));
  }
  return RELATED.get(m);
};
const syncRelated = async (m, ids, vals, created) => {
  if (!R.isOwn(m)) return;
  const todo = storedRelated(m).filter(([k, f]) => !(k in vals) && (created || f.related.split('.')[0] in vals));
  if (!todo.length) return;
  for (const id of ids) {
    const row = await R.MODELS[m].findByPk(id, { raw: true });
    if (!row) continue;
    const upd = {};
    for (const [k, f] of todo) {
      let { raw } = await orm().relatedValue(m, row, f.related);
      if (Array.isArray(raw)) [raw] = raw;
      if (raw === undefined) continue;
      const v = f.type === 'boolean' ? !!raw : (raw === null || raw === false ? null : (f.type === 'many2one' ? String(raw) : raw));
      if (String(row[k] ?? '') !== String(v ?? '')) upd[k] = v;
    }
    if (Object.keys(upd).length) await R.MODELS[m].update(upd, { where: { id } });
  }
};

const afterWrite = async (m, ids, vals, ctx, created) => {
  await syncRelated(m, ids, vals || {}, created);
  await require('./compute').recompute(m, ids);
  for (const fn of HOOKS.afterWrite) await fn(m, ids, vals, ctx, created);
};
const beforeUnlink = async (m, ids, ctx) => { for (const fn of HOOKS.beforeUnlink) await fn(m, ids, ctx); };
const defaults = async (m, ctx) => {
  const out = {};
  for (const fn of HOOKS.defaults) Object.assign(out, (await fn(m, ctx)) || {});
  return out;
};

// ── onchange: recompute related fields from the changed links ────────────────
const onchange = async (m, values, field) => {
  const all = R.fieldsOf(m);
  const out = {};
  for (const [k, f] of Object.entries(all)) {
    if (!f.related) continue;
    const [root] = f.related.split('.');
    const rf = all[root];
    if (!rf || rf.type !== 'many2one' || !values[root]) continue;
    const id = Array.isArray(values[root]) ? values[root][0] : values[root];
    const rest = f.related.split('.').slice(1);
    if (!R.isOwn(rf.relation) || rest.length !== 1) continue;
    const [row] = await orm().read(rf.relation, [Number(id)], [rest[0]]);
    if (row) out[k] = row[rest[0]];
  }
  let warning = null;
  for (const fn of HOOKS.onchange) {
    const { __warning: w, ...v } = (await fn(m, values, field)) || {};
    Object.assign(out, v);
    if (w) warning = w;
  }
  return warning ? { value: out, warning } : { value: out };
};

// ── Buttons ──────────────────────────────────────────────────────────────────
const BUTTONS = {};
const button = (m, name, fn) => { BUTTONS[m] = BUTTONS[m] || {}; BUTTONS[m][name] = fn; };

const callButton = async (m, method, ids, kwargs, ctx) => {
  const fn = BUTTONS[m] && BUTTONS[m][method];
  if (!fn) {
    // Archive / Unarchive (Action menu) on any model with an active field.
    const af = (R.fieldsOf(m) || {}).active;
    if (af && af.store !== false && ['action_archive', 'action_unarchive', 'toggle_active'].includes(method)) {
      const orm = require('./orm');
      if (method !== 'toggle_active') return orm.write(m, ids, { active: method === 'action_unarchive' }, ctx);
      for (const r of await orm.read(m, ids, ['active'])) await orm.write(m, [r.id], { active: !r.active }, ctx);
      return true;
    }
    // Smart buttons (action_open_* / action_view_*): open the linked records.
    const smart = await require('./smart').resolve(m, method, ids, kwargs, ctx);
    if (smart) return smart;
    throw err(501, `"${method}" on ${m} is not available in this build yet`);
  }
  const result = await fn(ids, kwargs, ctx);
  return result === undefined ? true : result;
};

module.exports = {
  syncRelated,
  MENU_ROOTS, MENU_REPORTS, viewById, beforeCreate, beforeWrite, afterWrite, beforeUnlink, defaults, onchange,
  callButton, button, BUTTONS, nextNumber, hook, HOOKS,
};

// Registers the form buttons and report wizards (need `button` above, so
// they load last).
require('./buttons');
// Invoices, bills, payments and credit notes, when the instance's
// account.move is a clone model (CargoFlo).
if (R.INSTANCE === 'dpw') require('./dpw');
if (R.isOwn('account.move')) {
  require('./accounting');
  // Report and dashboard screens of the instance's client-action menus.
  require('./finreports');
}
// Onboarding, vendor bill upload, bulk update, imports, mail (after
// accounting: it extends some of its buttons).
if (R.INSTANCE === 'dpw') {
  require('./dpw-gaps');
  require('./dpw-flow');
  // The advanced features.
  for (const part of ['core', 'ops', 'air', 'finance', 'country', 'links']) require(`./plus-${part}`);
  require('./plus-core').finish();
}
require('./reports');
// Change log and notes of documents with a chatter (last: logs after roll-ups).
require('./chatter');
