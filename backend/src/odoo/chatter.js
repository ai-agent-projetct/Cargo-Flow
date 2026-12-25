// Chatter of the clone documents (forms with an oe_chatter block): a change
// log written on every save (who, when, field: old -> new), "Record created",
// and notes logged by users. Read through the Odoo API as mail.message
// (search_read / search_count / read with model / res_id domains), and
// written with message_post on the document.
// ponytail: every edited stored field is logged (Odoo logs only fields
// declared with tracking=True, which fields_get does not expose); no
// followers, e-mail or attachments.
const { DataTypes, Op } = require('sequelize');
const { sequelize } = require('../config/database');
const R = require('./registry');

const orm = () => require('./orm');
const Msg = sequelize.define(R.CONF.table === 'og' ? 'OgMailMessage' : 'DwMailMessage', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  model: { type: 'VARCHAR(128) CHARACTER SET ascii COLLATE ascii_general_ci', allowNull: false },
  res_id: { type: DataTypes.INTEGER, allowNull: false },
  message_type: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'notification' },
  body: { type: DataTypes.TEXT, allowNull: true },
  tracking: { type: DataTypes.JSON, allowNull: true },
  author_id: { type: DataTypes.STRING(40), allowNull: true },
  author_name: { type: DataTypes.STRING(255), allowNull: true },
  date: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
}, { tableName: `${R.CONF.table}_mail_message`, timestamps: false, indexes: [{ fields: ['model', 'res_id'] }] });
let READY = null;
const ready = () => { READY = READY || Msg.sync(); return READY; };

const TRACKED = new Map();
const tracked = (m) => {
  if (!TRACKED.has(m)) {
    const form = R.isOwn(m) && (R.viewsOf(m) || {}).form;
    TRACKED.set(m, !!(form && /oe_chatter/.test(form.arch || '')));
  }
  return TRACKED.get(m);
};
const SKIP_TYPES = new Set(['one2many', 'many2many', 'binary', 'html']);
const loggable = (m, k) => {
  const f = R.fieldsOf(m)[k];
  return f && f.store !== false && !SKIP_TYPES.has(f.type) && !R.SYSTEM_FIELDS.has(k) && !f.related && !(f.depends || []).length;
};
// Values as the form shows them: many2one names, selection labels.
const shown = (f, v) => {
  if (v === false || v === null || v === undefined || v === '') return '';
  if (f.type === 'many2one') return Array.isArray(v) ? v[1] : String(v);
  if (f.type === 'selection') return ((f.selection || []).find(([k]) => k === v) || [v, v])[1];
  if (f.type === 'boolean') return v ? 'Yes' : 'No';
  return String(v);
};

const log = (m, resId, ctx, vals) => ready().then(() => Msg.create({ model: m, res_id: Number(resId), author_id: ctx && ctx.uid ? String(ctx.uid) : null, author_name: (ctx && ctx.userName) || 'System', ...vals }));

// Old values are read before the write and compared after it.
const BEFORE = new Map();
const { hook } = require('./methods');
hook('beforeWrite', async (m, ids, v) => {
  if (!tracked(m)) return v;
  const keys = Object.keys(v).filter((k) => loggable(m, k));
  if (keys.length) for (const r of await orm().read(m, ids, keys)) BEFORE.set(`${m}:${r.id}`, r);
  return v;
});
hook('afterWrite', async (m, ids, v, ctx, created) => {
  if (!tracked(m)) return;
  for (const id of ids) {
    if (created) { await log(m, id, ctx, { message_type: 'notification', body: 'Record created' }); continue; }
    const old = BEFORE.get(`${m}:${id}`);
    BEFORE.delete(`${m}:${id}`);
    if (!old) continue;
    const keys = Object.keys(old).filter((k) => k !== 'id');
    const [now] = await orm().read(m, [id], keys);
    const fields = R.fieldsOf(m);
    const changes = keys
      .map((k) => ({ field: k, label: fields[k].string || k, old: shown(fields[k], old[k]), new: shown(fields[k], now && now[k]) }))
      .filter((c) => c.old !== c.new);
    if (changes.length) await log(m, id, ctx, { message_type: 'notification', tracking: changes });
  }
});

// ── mail.message through the Odoo API ────────────────────────────────────────
const whereOf = (domain) => {
  const where = {};
  for (const t of domain || []) {
    if (!Array.isArray(t)) continue;
    const [k, op, val] = t;
    if (!['model', 'res_id', 'message_type', 'id'].includes(k)) continue;
    if (op === '=') where[k] = val;
    else if (op === 'in') where[k] = { [Op.in]: val || [] };
    else if (op === '!=') where[k] = { [Op.ne]: val };
  }
  return where;
};
const asOdoo = (r) => ({
  id: r.id, model: r.model, res_id: r.res_id, message_type: r.message_type, body: r.body || '', date: new Date(r.date).toISOString().replace('T', ' ').slice(0, 19),
  author_id: r.author_id ? [isNaN(Number(r.author_id)) ? r.author_id : Number(r.author_id), r.author_name] : false, author_name: r.author_name,
  tracking_values: typeof r.tracking === 'string' ? JSON.parse(r.tracking) : (r.tracking || []),
});
const modelOfDomain = (domain) => ((domain || []).find((t) => Array.isArray(t) && t[0] === 'model' && t[1] === '=') || [])[2];

const api = {
  search_read: async (args, kw) => {
    await ready();
    const rows = await Msg.findAll({ where: whereOf(kw.domain || args[0]), order: [['date', 'DESC'], ['id', 'DESC']], offset: kw.offset || 0, ...(kw.limit ? { limit: kw.limit } : {}), raw: true });
    return rows.map(asOdoo);
  },
  search_count: async (args, kw) => { await ready(); return Msg.count({ where: whereOf(kw.domain || args[0]) }); },
  read: async (args) => { await ready(); return (await Msg.findAll({ where: { id: { [Op.in]: (args[0] || []).map(Number) } }, raw: true })).map(asOdoo); },
};

// ── Followers, activities, attachments ───────────────────────────────────────
const Follower = sequelize.define(R.CONF.table === 'og' ? 'OgMailFollower' : 'DwMailFollower', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  res_model: { type: 'VARCHAR(128) CHARACTER SET ascii COLLATE ascii_general_ci', allowNull: false },
  res_id: { type: DataTypes.INTEGER, allowNull: false },
  user_id: { type: DataTypes.STRING(40), allowNull: false },
  name: { type: DataTypes.STRING(255), allowNull: true },
}, { tableName: `${R.CONF.table}_mail_follower`, timestamps: false, indexes: [{ fields: ['res_model', 'res_id'] }] });
const Activity = sequelize.define(R.CONF.table === 'og' ? 'OgMailActivity' : 'DwMailActivity', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  res_model: { type: 'VARCHAR(128) CHARACTER SET ascii COLLATE ascii_general_ci', allowNull: false },
  res_id: { type: DataTypes.INTEGER, allowNull: false },
  activity_type_id: { type: DataTypes.INTEGER, allowNull: false },
  summary: { type: DataTypes.STRING(255), allowNull: true },
  note: { type: DataTypes.TEXT, allowNull: true },
  date_deadline: { type: DataTypes.DATEONLY, allowNull: false },
  user_id: { type: DataTypes.STRING(40), allowNull: true },
  user_name: { type: DataTypes.STRING(255), allowNull: true },
  create_name: { type: DataTypes.STRING(255), allowNull: true },
}, { tableName: `${R.CONF.table}_mail_activity`, timestamps: false, indexes: [{ fields: ['res_model', 'res_id'] }] });
const Attachment = sequelize.define(R.CONF.table === 'og' ? 'OgAttachment' : 'DwAttachment', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  res_model: { type: 'VARCHAR(128) CHARACTER SET ascii COLLATE ascii_general_ci', allowNull: false },
  res_id: { type: DataTypes.INTEGER, allowNull: false },
  name: { type: DataTypes.STRING(255), allowNull: false },
  mimetype: { type: DataTypes.STRING(128), allowNull: true },
  file_size: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  datas: { type: DataTypes.TEXT('long'), allowNull: true },
  create_name: { type: DataTypes.STRING(255), allowNull: true },
  create_date: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
}, { tableName: `${R.CONF.table}_attachment`, timestamps: false, indexes: [{ fields: ['res_model', 'res_id'] }] });
let MORE = null;
const moreReady = () => { MORE = MORE || Promise.all([ready(), Follower.sync(), Activity.sync(), Attachment.sync()]); return MORE; };

// The instance's activity types (mail.activity.type, read on 2026-12-17);
// other instances get Odoo's defaults.
const ACTIVITY_TYPES = [
  { id: 1, name: 'Email', icon: 'fa-envelope', delay: 0, res_model: false },
  { id: 2, name: 'Call', icon: 'fa-phone', delay: 2, res_model: false },
  { id: 3, name: 'Meeting', icon: 'fa-users', delay: 0, res_model: false },
  ...(R.INSTANCE === 'dpw' ? [
    { id: 7, name: 'Quote Approval', icon: false, delay: 0, res_model: 'shipment.quote' },
    { id: 8, name: 'Report Download', icon: 'fa-download', delay: 10, res_model: false },
  ] : []),
  { id: 4, name: 'To Do', icon: 'fa-tasks', delay: 5, res_model: false },
  { id: 5, name: 'Upload Document', icon: 'fa-upload', delay: 5, res_model: false },
];
const typeOf = (id) => ACTIVITY_TYPES.find((t) => t.id === Number(id));

const err = (status, message) => Object.assign(new Error(message), { statusCode: status });
const domainVal = (domain, k) => ((domain || []).find((t) => Array.isArray(t) && t[0] === k && t[1] === '=') || [])[2];
const today = () => new Date().toISOString().slice(0, 10);
const userRef = async (uid) => {
  if (!uid) return null;
  const [u] = await require('./orm').nameGet('res.users', [uid]);
  return u || [uid, String(uid)];
};
const follow = async (m, resId, uid, name) => {
  if (!uid) return;
  await moreReady();
  const has = await Follower.findOne({ where: { res_model: m, res_id: Number(resId), user_id: String(uid) } });
  if (!has) await Follower.create({ res_model: m, res_id: Number(resId), user_id: String(uid), name: name || null });
};

// One document a chatter call is about, and the access it needs.
const docOf = async (model, method, args, kw) => {
  const domain = kw.domain || args[0];
  if (method === 'create') { const v = args[0] || kw.vals || {}; return { m: v.res_model, id: v.res_id, need: 'write' }; }
  if (['search_read', 'search_count'].includes(method)) return { m: domainVal(domain, 'res_model'), id: domainVal(domain, 'res_id') ?? resIds(domain), need: 'read' };
  const Model = { 'mail.activity': Activity, 'ir.attachment': Attachment, 'mail.followers': Follower }[model];
  const row = Model && (args[0] || [])[0] ? await Model.findByPk(Number(args[0][0]), { raw: true }) : null;
  if (!row) throw err(404, 'Record not found');
  return { m: row.res_model, id: row.res_id, need: method === 'read' ? 'read' : 'write' };
};

const activityOut = (a) => {
  const t = typeOf(a.activity_type_id) || { name: 'To Do', icon: 'fa-tasks' };
  const d = String(a.date_deadline).slice(0, 10);
  return {
    id: a.id, res_model: a.res_model, res_id: a.res_id, activity_type_id: [t.id, t.name], icon: t.icon, summary: a.summary || false, note: a.note || false,
    date_deadline: d, user_id: a.user_id ? [isNaN(Number(a.user_id)) ? a.user_id : Number(a.user_id), a.user_name] : false,
    state: d < today() ? 'overdue' : d === today() ? 'today' : 'planned', create_name: a.create_name,
  };
};

const more = {
  'mail.activity.type': {
    search_read: async (args, kw) => {
      const m = domainVal(kw.domain || args[0], 'res_model');
      return ACTIVITY_TYPES.filter((t) => !t.res_model || !m || t.res_model === m).map((t) => ({ id: t.id, name: t.name, icon: t.icon, delay_count: t.delay, delay_unit: 'days', res_model: t.res_model }));
    },
  },
  'mail.activity': {
    search_read: async (args, kw) => (await Activity.findAll({ where: whereOfRes(kw.domain || args[0]), order: [['date_deadline', 'ASC'], ['id', 'ASC']], raw: true })).map(activityOut),
    search_count: async (args, kw) => Activity.count({ where: whereOfRes(kw.domain || args[0]) }),
    create: async (args, kw, ctx) => {
      const v = args[0] || kw.vals || {};
      const t = typeOf(Array.isArray(v.activity_type_id) ? v.activity_type_id[0] : v.activity_type_id);
      if (!t) throw err(422, 'Choose an activity type.');
      const deadline = v.date_deadline || new Date(Date.now() + t.delay * 86400000).toISOString().slice(0, 10);
      const uid = Array.isArray(v.user_id) ? v.user_id[0] : (v.user_id || (ctx && ctx.uid));
      const u = await userRef(uid);
      const a = await Activity.create({
        res_model: v.res_model, res_id: Number(v.res_id), activity_type_id: t.id, summary: v.summary || null, note: v.note || null,
        date_deadline: deadline, user_id: u ? String(u[0]) : null, user_name: u ? u[1] : null, create_name: (ctx && ctx.userName) || null,
      });
      return a.id;
    },
    write: async (args) => {
      const [ids, v] = args;
      const upd = {};
      for (const k of ['summary', 'note', 'date_deadline']) if (k in v) upd[k] = v[k] || null;
      if ('activity_type_id' in v) upd.activity_type_id = Number(Array.isArray(v.activity_type_id) ? v.activity_type_id[0] : v.activity_type_id);
      if ('user_id' in v) { const u = await userRef(Array.isArray(v.user_id) ? v.user_id[0] : v.user_id); upd.user_id = u ? String(u[0]) : null; upd.user_name = u ? u[1] : null; }
      await Activity.update(upd, { where: { id: { [Op.in]: ids.map(Number) } } });
      return true;
    },
    // Mark Done: the activity becomes a message on the document, as in Odoo.
    action_feedback: async (args, kw, ctx) => {
      const ids = (args[0] || []).map(Number);
      for (const a of await Activity.findAll({ where: { id: { [Op.in]: ids } }, raw: true })) {
        const t = typeOf(a.activity_type_id) || { name: 'Activity' };
        const parts = [`<p><b>${esc(t.name)} done</b>${a.user_name && a.user_name !== (ctx && ctx.userName) ? ` (originally assigned to ${esc(a.user_name)})` : ''}${a.summary ? `: ${esc(a.summary)}` : ''}</p>`];
        if (a.note) parts.push(`<div>${esc(a.note)}</div>`);
        if (kw.feedback) parts.push(`<div><b>Feedback:</b> ${esc(kw.feedback)}</div>`);
        await log(a.res_model, a.res_id, ctx, { message_type: 'notification', body: parts.join('') });
        await Activity.destroy({ where: { id: a.id } });
      }
      return true;
    },
    unlink: async (args) => { await Activity.destroy({ where: { id: { [Op.in]: (args[0] || []).map(Number) } } }); return true; },
  },
  'ir.attachment': {
    search_read: async (args, kw) => {
      const rows = await Attachment.findAll({ where: whereOfRes(kw.domain || args[0]), attributes: { exclude: ['datas'] }, order: [['id', 'DESC']], raw: true });
      return rows.map((r) => ({ ...r, create_date: new Date(r.create_date).toISOString().replace('T', ' ').slice(0, 19) }));
    },
    search_count: async (args, kw) => Attachment.count({ where: whereOfRes(kw.domain || args[0]) }),
    read: async (args) => (await Attachment.findAll({ where: { id: { [Op.in]: (args[0] || []).map(Number) } }, raw: true })).map((r) => ({ id: r.id, name: r.name, mimetype: r.mimetype, datas: r.datas, file_size: r.file_size })),
    create: async (args, kw, ctx) => {
      const v = args[0] || kw.vals || {};
      if (!v.name || !v.datas) throw err(422, 'Choose a file to attach.');
      const size = Math.floor(String(v.datas).length * 0.75);
      if (size > 25 * 1024 * 1024) throw err(413, 'The file is larger than 25 MB.');
      const a = await Attachment.create({ res_model: v.res_model, res_id: Number(v.res_id), name: String(v.name).slice(0, 255), mimetype: v.mimetype || null, datas: v.datas, file_size: size, create_name: (ctx && ctx.userName) || null });
      return a.id;
    },
    unlink: async (args) => { await Attachment.destroy({ where: { id: { [Op.in]: (args[0] || []).map(Number) } } }); return true; },
  },
  'mail.followers': {
    search_read: async (args, kw) => (await Follower.findAll({ where: whereOfRes(kw.domain || args[0]), raw: true })).map((f) => ({ id: f.id, res_model: f.res_model, res_id: f.res_id, partner_id: [f.user_id, f.name], name: f.name, is_self: false })),
    create: async (args, kw, ctx) => { const v = args[0] || kw.vals || {}; await follow(v.res_model, v.res_id, v.user_id || (ctx && ctx.uid), v.name || (ctx && ctx.userName)); return true; },
    unlink: async (args) => { await Follower.destroy({ where: { id: { [Op.in]: (args[0] || []).map(Number) } } }); return true; },
  },
};
function esc(x) { return String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
// ['res_id', 'in', [...]]: the activities of a page of list rows.
function resIds(domain) {
  const t = (domain || []).find((x) => Array.isArray(x) && x[0] === 'res_id' && x[1] === 'in' && Array.isArray(x[2]));
  return t ? t[2].map(Number).filter(Number.isFinite).slice(0, 500) : undefined;
}
function whereOfRes(domain) {
  const where = {};
  const m = domainVal(domain, 'res_model');
  const id = domainVal(domain, 'res_id');
  const ids = resIds(domain);
  if (m) where.res_model = m;
  if (id !== undefined) where.res_id = Number(id);
  else if (ids) where.res_id = { [Op.in]: ids };
  if (!m || (id === undefined && !ids)) throw err(400, 'Filter by res_model and res_id');
  return where;
}

/** A call on mail.activity / ir.attachment / mail.followers / mail.activity.type. */
const call = async (model, method, args, kw, ctx, allowed) => {
  await moreReady();
  const h = more[model] && more[model][method];
  if (!h) throw err(400, `${model}.${method} is not available`);
  if (model !== 'mail.activity.type') {
    const d = await docOf(model, method, args, kw);
    if (!d.m || !R.isOwn(d.m) || !d.id) throw err(400, 'Give the document (res_model, res_id)');
    if (!(await allowed(d.m, d.need))) throw err(403, `You are not allowed to ${d.need} ${d.m}`);
  }
  return h(args, kw, ctx);
};

// Log note (internal) or Send message (to the followers by e-mail when the
// server has SMTP settings). The author follows the document from then on.
const post = async (m, ids, kw, ctx) => {
  const body = String(kw.body || '').trim();
  if (!body) throw Object.assign(new Error('Write the note first.'), { statusCode: 422 });
  const isMessage = kw.message_type === 'email' || kw.subtype_xmlid === 'mail.mt_comment';
  const made = [];
  for (const id of ids) {
    made.push((await log(m, id, ctx, { message_type: isMessage ? 'email' : 'comment', body: body.slice(0, 20000) })).id);
    await follow(m, id, ctx && ctx.uid, ctx && ctx.userName);
    if (isMessage && await require('./mailer').ready()) {
      const fs = await Follower.findAll({ where: { res_model: m, res_id: Number(id) }, raw: true });
      const others = fs.filter((f) => String(f.user_id) !== String(ctx && ctx.uid)).map((f) => f.user_id);
      const users = others.length ? await require('../models').User.findAll({ where: { id: { [Op.in]: others } }, attributes: ['email'], raw: true }).catch(() => []) : [];
      const to = users.map((u) => u.email).filter(Boolean);
      if (to.length) {
        const [[, docName] = []] = await require('./orm').nameGet(m, [id]).catch(() => [[]]);
        await require('./mailer').send({ to: to.join(','), subject: `${docName || m} - message from ${(ctx && ctx.userName) || 'CargoFlo'}`, html: `<p>${esc(body).replace(/\n/g, '<br/>')}</p>` }).catch((e) => console.error('Follower e-mail:', e.message));
      }
    }
  }
  return made.length === 1 ? made[0] : made;
};

// The creator follows a new document, as in Odoo.
hook('afterWrite', async (m, ids, v, ctx, created) => {
  if (!created || !tracked(m) || !ctx || !ctx.uid) return;
  for (const id of ids) await follow(m, id, ctx.uid, ctx.userName);
});

module.exports = { api, post, call, tracked, modelOfDomain, ready, CHATTER_MODELS: new Set(Object.keys(more)) };
