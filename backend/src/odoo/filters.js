// Favorites > "Save current search" (Odoo ir.filters): saved searches of a
// list, the user's own or shared with all users (user_id empty), one of them
// optionally applied by default. Same calls as Odoo: get_filters(model,
// action_id), create_or_replace(vals), unlink(ids).
const { DataTypes, Op } = require('sequelize');
const { sequelize } = require('../config/database');
const R = require('./registry');

const Filter = sequelize.define(R.CONF.table === 'og' ? 'OgIrFilter' : 'DwIrFilter', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  name: { type: DataTypes.STRING(255), allowNull: false },
  model_id: { type: 'VARCHAR(128) CHARACTER SET ascii COLLATE ascii_general_ci', allowNull: false },
  action_id: { type: DataTypes.STRING(64), allowNull: true },
  user_id: { type: DataTypes.STRING(40), allowNull: true },
  user_name: { type: DataTypes.STRING(255), allowNull: true },
  domain: { type: DataTypes.TEXT, allowNull: false },
  context: { type: DataTypes.TEXT, allowNull: false },
  sort: { type: DataTypes.TEXT, allowNull: true },
  is_default: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
}, { tableName: `${R.CONF.table}_ir_filters`, timestamps: false, indexes: [{ fields: ['model_id', 'user_id'] }] });
let READY = null;
const ready = () => { READY = READY || Filter.sync(); return READY; };
const err = (status, message) => Object.assign(new Error(message), { statusCode: status });
const json = (v, d) => { try { return JSON.parse(v); } catch (e) { return d; } };
const asOdoo = (f) => ({
  id: f.id, name: f.name, model_id: f.model_id, action_id: f.action_id || false, is_default: !!f.is_default,
  user_id: f.user_id ? [f.user_id, f.user_name || ''] : false, domain: json(f.domain, []), context: json(f.context, {}), sort: json(f.sort || '[]', []),
});
// A user's filters of a list: their own and the shared ones, for this action or any.
const mine = (model, actionId, uid) => ({
  model_id: model,
  [Op.and]: [
    { [Op.or]: [{ user_id: String(uid || '') }, { user_id: null }] },
    { [Op.or]: [{ action_id: actionId ? String(actionId) : null }, { action_id: null }] },
  ],
});

const api = {
  get_filters: async (args, kw, ctx) => {
    const [model, actionId] = [kw.model || args[0], kw.action_id ?? args[1]];
    return (await Filter.findAll({ where: mine(model, actionId, ctx.uid), order: [['name', 'ASC']], raw: true })).map(asOdoo);
  },
  create_or_replace: async (args, kw, ctx) => {
    const v = kw.vals || args[0] || {};
    const name = String(v.name || '').trim();
    if (!name) throw err(422, 'A name for your favorite filter is required.');
    if (!v.model_id) throw err(422, 'model_id is required');
    const shared = v.user_id === false;
    const owner = shared ? null : String(ctx.uid || '');
    const actionId = v.action_id ? String(v.action_id) : null;
    const scope = { model_id: v.model_id, action_id: actionId, user_id: owner };
    if (v.is_default) {
      // One default per list: a shared default cannot replace another user's.
      if (shared && await Filter.findOne({ where: { ...scope, is_default: true, name: { [Op.ne]: name } } })) throw err(422, 'There is already a shared filter set as default for this list, delete or change it before setting a new default');
      await Filter.update({ is_default: false }, { where: { ...scope, is_default: true } });
    }
    const vals = {
      ...scope, name, user_name: shared ? null : (ctx.userName || null), is_default: !!v.is_default,
      domain: JSON.stringify(Array.isArray(v.domain) ? v.domain : json(v.domain || '[]', [])),
      context: JSON.stringify(v.context && typeof v.context === 'object' ? v.context : json(v.context || '{}', {})),
      sort: JSON.stringify(Array.isArray(v.sort) ? v.sort : json(v.sort || '[]', [])),
    };
    const same = await Filter.findOne({ where: { ...scope, name } });
    if (same) { await same.update(vals); return same.id; }
    return (await Filter.create(vals)).id;
  },
  // Users remove their own filters; shared ones only an administrator.
  unlink: async (args, kw, ctx) => {
    const ids = (args[0] || []).map(Number);
    const rows = await Filter.findAll({ where: { id: { [Op.in]: ids } }, raw: true });
    const bad = rows.filter((f) => (f.user_id ? String(f.user_id) !== String(ctx.uid) : !ctx.isAdmin));
    if (bad.length) throw err(403, `You cannot delete the filter "${bad[0].name}".`);
    await Filter.destroy({ where: { id: { [Op.in]: rows.map((f) => f.id) } } });
    return true;
  },
};

/** ir.filters call; the list's model must be readable by the user. */
const call = async (method, args, kw, ctx, allowed) => {
  await ready();
  if (!api[method]) throw err(400, `ir.filters.${method} is not available`);
  const model = method === 'create_or_replace' ? ((kw.vals || args[0] || {}).model_id) : method === 'get_filters' ? (kw.model || args[0]) : null;
  if (model && ((!R.isOwn(model) && model !== 'res.partner') || !(await allowed(model, 'read')))) throw err(403, `You are not allowed to read ${model}`);
  return api[method](args, kw, ctx);
};

module.exports = { call };
