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

const post = async (m, ids, kw, ctx) => {
  const body = String(kw.body || '').trim();
  if (!body) throw Object.assign(new Error('Write the note first.'), { statusCode: 422 });
  const made = [];
  for (const id of ids) made.push((await log(m, id, ctx, { message_type: 'comment', body: body.slice(0, 20000) })).id);
  return made.length === 1 ? made[0] : made;
};

module.exports = { api, post, tracked, modelOfDomain, ready };
