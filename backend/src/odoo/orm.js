// A small Odoo-compatible ORM over the og_* tables.
//
// It speaks the same calls the Odoo web client makes (fields_get,
// fields_view_get, search_read, read, name_search, create, write, unlink,
// default_get, read_group, onchange), with the same value shapes: many2one as
// [id, display_name], x2many as id lists, line edits as commands
// ([0,0,vals] create, [1,id,vals] update, [2,id] delete, [4,id] link,
// [3,id] unlink, [5] clear, [6,0,ids] replace).
const { Op } = require('sequelize');
const R = require('./registry');
const { toWhere } = require('./domain');

const httpError = (status, message) => Object.assign(new Error(message), { statusCode: status });
const cg = () => require('../models');

// ── Display names ────────────────────────────────────────────────────────────
// Learnt per model from the upstream records' own display_name, so a port or
// vessel reads exactly as the instance shows it.
const TEMPLATES = ['{name}', '[{code}] {name}', '{code}', '{name} ({code})', '{code} - {name}', '{code}: {name}', '[{short_name}] {name}', '{display_name}'];
const fill = (t, r) => t.replace(/\{(\w+)\}/g, (_, k) => (r[k] === null || r[k] === undefined || r[k] === false ? '' : String(Array.isArray(r[k]) ? r[k][1] : r[k]))).trim();
const PATTERN = {};
const patternOf = (m) => {
  if (PATTERN[m]) return PATTERN[m];
  const rows = (R.MASTER_DATA && R.MASTER_DATA.records && R.MASTER_DATA.records[m]) || [];
  const withName = rows.filter((r) => r.display_name);
  let best = null;
  for (const t of TEMPLATES.slice(0, -1)) {
    if (!withName.length) break;
    const hits = withName.filter((r) => fill(t, r) === r.display_name).length;
    if (hits / withName.length >= 0.9) { best = t; break; }
  }
  if (!best) {
    const f = R.fieldsOf(m);
    best = f.name ? '{name}' : f.code ? '{code}' : (Object.entries(f).find(([, x]) => x.type === 'char' && x.store !== false) || [])[0] ? `{${Object.entries(f).find(([, x]) => x.type === 'char' && x.store !== false)[0]}}` : '';
  }
  PATTERN[m] = best;
  return best;
};
// Today as Odoo's context_today: the server's calendar date, not UTC's.
// ponytail: server time zone; use the user's tz (ctx.tz) if users span zones.
const today = () => new Date().toLocaleDateString('en-CA');

// Models whose name_get upstream is code, not a field pattern.
const DISPLAY = {};
const registerDisplay = (m, fn) => { DISPLAY[m] = fn; };
const displayOf = (m, r) => (DISPLAY[m] && DISPLAY[m](r)) || r.x_display || fill(patternOf(m), r) || `${m},${r.id}`;

const external = (m) => {
  const e = R.EXTERNAL[m];
  return e ? { ...e, Model: cg()[e.model] } : null;
};

const partner = () => require('./partner');

/** [[id, name]] for ids of any model (own, external or reference). */
const nameGet = async (m, ids) => {
  const list = [...new Set((ids || []).filter((x) => x !== null && x !== undefined && x !== false && x !== ''))].map(String);
  if (!list.length || !m) return [];
  if (m === 'res.partner.category' || (m === 'res.partner.type' && R.isOwn(m))) return partner().categoryNames(list);
  if (R.isOwn(m)) {
    const rows = await R.MODELS[m].findAll({ where: { id: { [Op.in]: list } }, raw: true });
    return rows.map((r) => [r.id, displayOf(m, r)]);
  }
  const e = external(m);
  if (e) {
    const rows = await e.Model.findAll({ where: { id: { [Op.in]: list } }, attributes: e.attrs, raw: true });
    return rows.map((r) => [r.id, e.label(r)]);
  }
  if (m === 'ir.actions.report') return require('./print').reportNames(list);
  const rows = await R.OgRef.findAll({ where: { model: m, ref_id: { [Op.in]: list } }, raw: true });
  return rows.map((r) => [isNaN(Number(r.ref_id)) ? r.ref_id : Number(r.ref_id), r.name]);
};

// Odoo's active_test: archived records stay out of searches unless the
// domain mentions `active` or the context sets active_test=False.
const activeDomain = (m, domain, context) => {
  const d = domain || [];
  if (!R.isOwn(m) || !R.fieldsOf(m).active || !R.MODELS[m].rawAttributes.active) return d;
  if (context && context.active_test === false) return d;
  if (d.some((t) => Array.isArray(t) && (t[0] === 'active' || String(t[0]).endsWith('.active')))) return d;
  return [...d, ['active', '=', true]];
};

// Filtering records by a related name also matches archived ones, as in Odoo.
const nameSearchIds = async (m, op, value, limit = 2000) => (await nameSearch(m, value, [], op, limit, { active_test: false })).map(([id]) => id);

const nameSearch = async (m, name = '', domain = [], operator = 'ilike', limit = 80, context = null) => {
  const like = { [Op.like]: operator === '=' ? name : `%${name || ''}%` };
  if (m === 'res.partner.category') return (await partner().categorySearch(name)).slice(0, limit || undefined);
  if (R.isOwn(m)) {
    const f = R.fieldsOf(m);
    // Only real columns: upstream marks display_name stored on some models
    // (transport.mode, cargo.type...) but it is computed, not in the table.
    const attrs = R.MODELS[m].rawAttributes;
    const cols = ['name', 'code', 'short_name', 'display_name'].filter((c) => f[c] && f[c].store !== false && attrs[c]);
    let where = await whereFor(m, activeDomain(m, domain, context));
    if (name) where = { [Op.and]: [where, { [Op.or]: [...cols.map((c) => ({ [c]: like })), { x_display: like }] }] };
    const rows = await R.MODELS[m].findAll({ where, limit: limit || undefined, order: [['id', 'ASC']], raw: true });
    return rows.map((r) => [r.id, displayOf(m, r)]);
  }
  const e = external(m);
  if (e) {
    const where = { [Op.and]: [
      name ? { [Op.or]: e.search.map((c) => ({ [c]: like })) } : {},
      m === 'res.partner' && !(context && context.active_test === false) ? partner().ACTIVE : {},
    ] };
    const rows = await e.Model.findAll({ where, attributes: e.attrs, limit: limit || undefined, raw: true });
    return rows.map((r) => [r.id, e.label(r)]);
  }
  const rows = await R.OgRef.findAll({ where: { model: m, ...(name ? { name: like } : {}) }, limit: limit || undefined, raw: true });
  return rows.map((r) => [isNaN(Number(r.ref_id)) ? r.ref_id : Number(r.ref_id), r.name]);
};

// ── Search ───────────────────────────────────────────────────────────────────
const inverseIds = async (f, childIds) => {
  if (!R.isOwn(f.relation) || !f.relation_field) return [];
  const where = childIds ? { id: { [Op.in]: childIds } } : {};
  const rows = await R.MODELS[f.relation].findAll({ where, attributes: [f.relation_field], raw: true });
  return [...new Set(rows.map((r) => r[f.relation_field]).filter(Boolean))];
};

// Forms evaluate view domains with many2one values as [id, name]; Odoo's
// client passes the bare id ([('transport_mode_id', '=', transport_mode_id)]).
const m2oIds = (m, domain) => (domain || []).map((t) => {
  if (!Array.isArray(t) || t.length !== 3 || !Array.isArray(t[2]) || t[2].length !== 2 || typeof t[2][1] !== 'string') return t;
  const f = R.fieldsOf(m)[t[0]];
  return f && f.type === 'many2one' ? [t[0], t[1], t[2][0]] : t;
});

const whereFor = async (m, domain) => toWhere(m2oIds(m, domain), {
  model: m,
  fieldsOf: R.fieldsOf,
  nameSearchIds,
  inverseIds,
  resolveIds: async (rel, d) => {
    if (R.isOwn(rel)) return (await R.MODELS[rel].findAll({ where: await whereFor(rel, d), attributes: ['id'], raw: true })).map((r) => r.id);
    const [[field, op, value]] = d;
    if (field === 'name' || field === 'display_name') return nameSearchIds(rel, op, value);
    if (R.isRef(rel)) {
      const rows = await R.OgRef.findAll({ where: { model: rel }, raw: true });
      return rows.filter((r) => {
        const x = (r.data || {})[field];
        return op === '=' ? x == value : op === 'in' ? (value || []).includes(x) : String(x || '').toLowerCase().includes(String(value).toLowerCase()); // eslint-disable-line eqeqeq
      }).map((r) => r.ref_id);
    }
    return [];
  },
});

const orderFor = (m, order) => {
  const f = R.fieldsOf(m);
  const parts = String(order || 'id desc').split(',').map((s) => s.trim().split(/\s+/)).filter(([c]) => c === 'id' || (f[c] && f[c].store !== false && f[c].type !== 'one2many') || c === 'create_date' || c === 'write_date');
  return parts.length ? parts.map(([c, d]) => [c, /desc/i.test(d || '') ? 'DESC' : 'ASC']) : [['id', 'DESC']];
};

// Report models Odoo backs with a SQL view (Invoice Analysis...): their rows
// are rebuilt from the source tables before a query. One rebuild at a time.
const SOURCES = {};
const BUILDING = {};
const registerSource = (m, fn) => { SOURCES[m] = fn; };
const refresh = (m) => {
  if (!SOURCES[m]) return null;
  BUILDING[m] = BUILDING[m] || SOURCES[m]().finally(() => { delete BUILDING[m]; });
  return BUILDING[m];
};

const search = async (m, domain = [], {
  offset = 0, limit = null, order = null, context = null,
} = {}) => {
  if (m === 'res.partner') return partner().search(domain, { offset, limit, context });
  if (!R.isOwn(m)) throw httpError(400, `${m} is not searchable here`);
  await refresh(m);
  const rows = await R.MODELS[m].findAll({
    where: await whereFor(m, activeDomain(m, domain, context)), attributes: ['id'], order: orderFor(m, order),
    offset: offset || 0, ...(limit ? { limit } : {}), raw: true,
  });
  return rows.map((r) => r.id);
};
const searchCount = async (m, domain = [], context = null) => {
  if (m === 'res.partner') return partner().searchCount(domain, context);
  await refresh(m);
  return R.MODELS[m].count({ where: await whereFor(m, activeDomain(m, domain, context)) });
};

// A one2many's records, within the field's own domain, as Odoo reads them:
// invoice_line_ids leaves out tax and receivable lines; package_ids and
// container_ids share one table.
const childIds = async (f, id) => {
  const own = [[f.relation_field, '=', id]];
  if (Array.isArray(f.domain) && f.domain.length) {
    try { return await search(f.relation, [...own, ...f.domain], { order: 'id asc' }); } catch (e) { /* a leaf on a field this clone does not store */ }
  }
  return search(f.relation, own, { order: 'id asc' });
};

// ── Read ─────────────────────────────────────────────────────────────────────
// Non-stored values the views test: counters and related fields.
const COMPUTES = {};
const registerCompute = (m, field, fn) => { COMPUTES[`${m}.${field}`] = fn; };

const relatedValue = async (m, rec, related) => {
  let model = m;
  let cur = rec;
  const pathParts = related.split('.');
  for (let i = 0; i < pathParts.length; i += 1) {
    const key = pathParts[i];
    const f = R.fieldsOf(model)[key];
    let raw = cur ? cur[key] : null;
    // A hop that is not a column: its own computation or related path
    // (product.uom_id = product_tmpl_id.uom_id).
    if (cur && f && (raw === undefined || f.store === false) && R.isOwn(model)) {
      if (COMPUTES[`${model}.${key}`]) raw = await COMPUTES[`${model}.${key}`](cur);
      else if (f.related) raw = (await relatedValue(model, cur, f.related)).raw;
    }
    if (i === pathParts.length - 1) return { f, raw };
    if (!f || !f.relation || !raw) return { f: null, raw: null };
    const id = Array.isArray(raw) ? raw[0] : raw;
    if (f.relation === 'res.partner') [cur] = await partner().read([id], ['name', 'country_id', 'state_id', 'email', 'phone', 'mobile', 'street', 'street2', 'city', 'zip', 'vat', 'property_payment_term_id']);
    else if (R.isOwn(f.relation)) cur = await R.MODELS[f.relation].findByPk(id, { raw: true });
    else if (R.isRef(f.relation)) {
      const r = await R.OgRef.findOne({ where: { model: f.relation, ref_id: String(id) }, raw: true });
      cur = r ? { ...(r.data || {}), id: r.ref_id, name: r.name } : null;
    } else {
      const e = external(f.relation);
      const r = e ? await e.Model.findByPk(id, { raw: true }) : null;
      cur = r ? { ...r, name: r.companyName || r.name, street: r.streetName, street2: r.street2, zip: r.zip } : null;
    }
    model = f.relation;
  }
  return { f: null, raw: null };
};

const read = async (m, ids, fields = null) => {
  if (m === 'res.partner') return partner().read(ids, fields);
  if (!R.isOwn(m)) throw httpError(400, `${m} cannot be read here`);
  const all = R.fieldsOf(m);
  const want = (fields && fields.length ? fields : Object.keys(all)).filter((k) => all[k] || k === 'id' || k === 'display_name');
  const rows = await R.MODELS[m].findAll({ where: { id: { [Op.in]: ids } }, raw: true });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ordered = ids.map((id) => byId.get(Number(id))).filter(Boolean);

  // Batch the many2one names per target model.
  const m2oNames = new Map();
  for (const k of want) {
    const f = all[k];
    if (!f || f.type !== 'many2one') continue;
    const vals = ordered.map((r) => r[k]).filter(Boolean);
    for (const [id, name] of await nameGet(f.relation, vals)) m2oNames.set(`${f.relation}:${id}`, name);
  }

  const out = [];
  for (const r of ordered) {
    const rec = { id: r.id };
    for (const k of want) {
      if (k === 'id') continue;
      if (k === 'display_name') { rec.display_name = displayOf(m, r); continue; }
      const f = all[k];
      if (COMPUTES[`${m}.${k}`]) { rec[k] = await COMPUTES[`${m}.${k}`](r); continue; }
      if (f.type === 'one2many') {
        rec[k] = R.isOwn(f.relation) && f.relation_field ? await childIds(f, r.id) : [];
        continue;
      }
      if (f.store === false) {
        if (f.related) {
          const { f: rf, raw } = await relatedValue(m, r, f.related);
          if (rf && rf.type === 'many2one' && raw) {
            const id = Array.isArray(raw) ? raw[0] : raw;
            const [nm] = await nameGet(rf.relation, [id]);
            rec[k] = nm || false;
          } else rec[k] = raw === undefined || raw === null ? false : raw;
        } else if (/_count$/.test(k) && f.type === 'integer') {
          const o2m = all[k.replace(/_count$/, '_ids')];
          rec[k] = o2m && o2m.type === 'one2many' && R.isOwn(o2m.relation) && o2m.relation_field
            ? (await childIds(o2m, r.id)).length
            // Stat-button counters: as many as the button opens (smart.js).
            : await require('./smart').count(m, k, r);
        } else rec[k] = f.type === 'many2many' || f.type === 'one2many' ? [] : f.type === 'boolean' ? false : (['integer', 'float', 'monetary'].includes(f.type) ? 0 : false);
        continue;
      }
      let v = r[k];
      if (f.type === 'many2one') {
        if (!v) { rec[k] = false; continue; }
        const id = R.isOwn(f.relation) || (R.isRef(f.relation) && !isNaN(Number(v))) ? Number(v) : v;
        rec[k] = [id, m2oNames.get(`${f.relation}:${id}`) || m2oNames.get(`${f.relation}:${v}`) || String(v)];
        continue;
      }
      if (f.type === 'many2many') { rec[k] = Array.isArray(v) ? v : (typeof v === 'string' ? JSON.parse(v || '[]') : []); continue; }
      if (f.type === 'monetary' || f.type === 'float') v = v === null || v === undefined ? 0 : Number(v);
      if (f.type === 'integer') v = v === null || v === undefined ? 0 : Number(v);
      if (f.type === 'boolean') v = !!v;
      if (f.type === 'datetime' && v) v = new Date(v).toISOString().replace('T', ' ').slice(0, 19);
      rec[k] = v === null || v === undefined ? false : v;
    }
    out.push(rec);
  }
  return out;
};

const searchRead = async (m, domain, fields, opts = {}) => read(m, await search(m, domain, opts), fields);

// ── Write ────────────────────────────────────────────────────────────────────
const toColumn = (f, v) => {
  if (v === false || v === undefined || v === null) return f.type === 'boolean' ? false : null;
  if (f.type === 'many2one') return Array.isArray(v) ? String(v[0]) : String(v);
  if (f.type === 'datetime' && typeof v === 'string') return new Date(v.includes('T') ? v : `${v.replace(' ', 'T')}Z`);
  // Odoo stores a float with digits rounded to its scale (conversion rates: 3 decimals).
  if (f.type === 'float' && Array.isArray(f.digits) && f.digits[1] != null) return roundTo(v, f.digits[1]);
  return v;
};
const roundTo = (v, scale) => { const k = 10 ** scale; return Math.round((Number(v) || 0) * k) / k; };

/** Split vals into column values and x2many commands. */
const prepare = (m, vals) => {
  const all = R.fieldsOf(m);
  const cols = {};
  const lines = [];
  for (const [k, v] of Object.entries(vals || {})) {
    const f = all[k];
    if (!f || R.SYSTEM_FIELDS.has(k)) continue;
    if (f.type === 'one2many') { lines.push([k, f, v]); continue; }
    if (f.type === 'many2many') { lines.push([k, f, v]); continue; }
    if (f.store === false || f.readonly_compute) continue;
    cols[k] = toColumn(f, v);
  }
  return { cols, lines };
};

const applyLines = async (m, id, lines, ctx) => {
  const rec = await R.MODELS[m].findByPk(id);
  for (const [k, f, cmds] of lines) {
    if (f.type === 'many2many') {
      let cur = Array.isArray(rec[k]) ? [...rec[k]] : [];
      for (const c of (Array.isArray(cmds) ? cmds : [])) {
        if (!Array.isArray(c)) continue;
        if (c[0] === 6) cur = [...(c[2] || [])];
        else if (c[0] === 4) cur = [...new Set([...cur, c[1]])];
        else if (c[0] === 3) cur = cur.filter((x) => x != c[1]); // eslint-disable-line eqeqeq
        else if (c[0] === 5) cur = [];
      }
      await rec.update({ [k]: cur });
      continue;
    }
    if (!R.isOwn(f.relation) || !f.relation_field) continue;
    for (const c of (Array.isArray(cmds) ? cmds : [])) {
      if (!Array.isArray(c)) continue;
      if (c[0] === 0) await create(f.relation, { ...(c[2] || {}), [f.relation_field]: id }, ctx);
      else if (c[0] === 1) await write(f.relation, [c[1]], c[2] || {}, ctx);
      else if (c[0] === 2) await unlink(f.relation, [c[1]], ctx);
      else if (c[0] === 3) await R.MODELS[f.relation].update({ [f.relation_field]: null }, { where: { id: c[1] } });
      else if (c[0] === 4) await R.MODELS[f.relation].update({ [f.relation_field]: String(id) }, { where: { id: c[1] } });
      else if (c[0] === 5 || c[0] === 6) {
        const old = await childIds(f, id);
        if (old.length) await R.MODELS[f.relation].update({ [f.relation_field]: null }, { where: { id: { [Op.in]: old } } });
        if (c[0] === 6) await R.MODELS[f.relation].update({ [f.relation_field]: String(id) }, { where: { id: { [Op.in]: c[2] || [] } } });
      }
    }
  }
};

const hooks = () => require('./methods');

const create = async (m, vals, ctx = {}) => {
  if (m === 'res.partner') return partner().create(vals);
  if (!R.isOwn(m)) throw httpError(400, `${m} cannot be created here`);
  const defaults = await defaultGet(m, Object.keys(R.fieldsOf(m)), ctx);
  // false clears a default (Odoo); null/undefined - empty columns copied from
  // another record by server code - mean "not given", so defaults apply.
  let merged = { ...defaults, ...Object.fromEntries(Object.entries(vals || {}).filter(([, v]) => v !== null && v !== undefined)) };
  if (hooks().beforeCreate) merged = (await hooks().beforeCreate(m, merged, ctx)) || merged;
  const { cols, lines } = prepare(m, merged);
  const missing = Object.entries(R.fieldsOf(m)).filter(([k, f]) => f.required && f.store !== false && f.type !== 'one2many' && !f.related
    && (cols[k] === null || cols[k] === undefined || cols[k] === '') && !lines.some(([n]) => n === k)).map(([, f]) => f.string);
  if (missing.length) throw httpError(422, `The following fields are invalid: ${missing.join(', ')}`);
  cols.create_uid = ctx.uid || null;
  cols.write_uid = ctx.uid || null;
  const rec = await R.MODELS[m].create(cols);
  try {
    await applyLines(m, rec.id, lines, ctx);
    if (hooks().afterWrite) await hooks().afterWrite(m, [rec.id], merged, ctx, true);
  } catch (e) {
    // A refused line (negative weight, leg without locations...) refuses the
    // whole record, as Odoo's transaction does: nothing half-saved stays.
    // ponytail: undo by deletion, not a DB transaction; write() is not undone.
    await purge(m, [rec.id]).catch(() => {});
    throw e;
  }
  return rec.id;
};
// Duplicate (Odoo copy): the stored values, with Odoo's defaults for what a
// copy does not keep: no one2many lines (except where Odoo copies them), the
// state back to its default, and reference numbers given anew by create.
// ponytail: copy flags are not in the instance's fields_get, so the
// exceptions are listed here; add a model when its copy needs others.
const RENUMBER = {
  'freight.house.shipment': ['booking_nomination_no', 'name'], 'freight.master.shipment': ['name'], 'shipment.quote': ['name'],
  'crm.prospect.opportunity': ['name'], 'account.move': ['name', 'payment_reference', 'payment_state'],
  'nvocc.pre.booking': ['name', 'cro_no', 'gate_pass_no'], 'nvocc.service.job': ['name', 'gate_pass_no'], 'nvocc.master.service.job': ['name'],
  'nvocc.manifest': ['name'], 'maintenance.request': ['name'], 'maintenance.repair.request': ['name'],
};
const COPY_LINES = { 'account.move': ['invoice_line_ids'] };
const MAGIC = /^(id|create_uid|create_date|write_uid|write_date|__last_update|display_name|message_main_attachment_id|x_etl_.*)$/;
const lineVals = async (m, id, skip) => {
  const [r] = await read(m, [id]);
  const out = {};
  for (const [k, f] of Object.entries(R.fieldsOf(m))) {
    if (MAGIC.test(k) || skip.includes(k) || f.store === false || f.related || !(k in r)) continue;
    if (f.type === 'one2many') {
      if ((COPY_LINES[m] || []).includes(k) && R.isOwn(f.relation)) {
        out[k] = [];
        for (const cid of r[k]) out[k].push([0, 0, await lineVals(f.relation, cid, [f.relation_field])]);
      }
      continue;
    }
    if (f.type === 'many2one') out[k] = r[k] ? r[k][0] : false;
    else if (f.type === 'many2many') out[k] = [[6, 0, r[k]]];
    else out[k] = r[k];
  }
  return out;
};
const copy = async (m, id, dflt = {}, ctx = {}) => {
  if (!R.isOwn(m)) throw httpError(400, `${m} cannot be duplicated here`);
  if (!(await R.MODELS[m].findByPk(id, { attributes: ['id'], raw: true }))) throw httpError(404, 'Record not found.');
  const vals = await lineVals(m, id, RENUMBER[m] || []);
  const f = R.fieldsOf(m);
  if (f.state && f.state.store !== false) delete vals.state;
  return create(m, { ...vals, ...(dflt || {}) }, ctx);
};

// Removes records and their lines without the unlink checks (a record that
// failed to be created).
const purge = async (m, ids) => {
  for (const [, f] of Object.entries(R.fieldsOf(m))) {
    if (f.type === 'one2many' && R.isOwn(f.relation) && f.relation_field) {
      const child = await R.MODELS[f.relation].findAll({ where: { [f.relation_field]: { [Op.in]: ids.map(String) } }, attributes: ['id'], raw: true });
      if (child.length) await purge(f.relation, child.map((c) => c.id));
    }
  }
  await R.MODELS[m].destroy({ where: { id: { [Op.in]: ids } } });
};

const write = async (m, ids, vals, ctx = {}) => {
  if (m === 'res.partner') return partner().write(ids, vals);
  if (!R.isOwn(m)) throw httpError(400, `${m} cannot be written here`);
  let v = vals;
  if (hooks().beforeWrite) v = (await hooks().beforeWrite(m, ids, vals, ctx)) || vals;
  const { cols, lines } = prepare(m, v);
  cols.write_uid = ctx.uid || null;
  for (const id of ids) {
    await R.MODELS[m].update(cols, { where: { id } });
    await applyLines(m, id, lines, ctx);
  }
  if (hooks().afterWrite) await hooks().afterWrite(m, ids, v, ctx, false);
  return true;
};

// Documents of their own: a record they refer to may go, they stay.
const DOCUMENTS = new Set(['freight.house.shipment', 'freight.master.shipment', 'freight.service.job', 'shipment.quote', 'rate.request', 'account.move', 'account.asset']);
const staysBehind = (child, parent) => DOCUMENTS.has(child) || (child === 'mawb.stock.line' && parent !== 'mawb.stock');
const unlink = async (m, ids, ctx = {}) => {
  if (m === 'res.partner') return partner().unlink(ids);
  if (hooks().beforeUnlink) await hooks().beforeUnlink(m, ids, ctx);
  // Lines go with their parent (ondelete cascade upstream).
  for (const [, f] of Object.entries(R.fieldsOf(m))) {
    if (f.type === 'one2many' && R.isOwn(f.relation) && f.relation_field) {
      const child = await R.MODELS[f.relation].findAll({ where: { [f.relation_field]: { [Op.in]: ids.map(String) } }, attributes: ['id'], raw: true });
      if (!child.length) continue;
      const lineIds = child.map((c) => c.id);
      // Journal items belong to their entry: a charge or job only links to them.
      if (f.relation === 'account.move.line' && m !== 'account.move') {
        if (await require('./accounting').postedOf(lineIds)) throw httpError(422, 'You cannot delete an item linked to a posted entry.');
        await R.MODELS[f.relation].update({ [f.relation_field]: null }, { where: { id: { [Op.in]: lineIds } } });
        continue;
      }
      if (staysBehind(f.relation, m)) {
        await R.MODELS[f.relation].update({ [f.relation_field]: null }, { where: { id: { [Op.in]: lineIds } } });
        continue;
      }
      await unlink(f.relation, lineIds, ctx);
    }
  }
  await R.MODELS[m].destroy({ where: { id: { [Op.in]: ids } } });
  return true;
};

// ── Defaults ─────────────────────────────────────────────────────────────────
const defaultGet = async (m, fields, ctx = {}) => {
  const up = (R.MASTER_DATA && R.MASTER_DATA.defaults && R.MASTER_DATA.defaults[m]) || {};
  const all = R.fieldsOf(m);
  const out = {};
  for (const k of fields || Object.keys(all)) {
    const f = all[k];
    if (!f) continue;
    if (k in up) {
      const v = up[k];
      // Upstream user/company ids mean "the current one" here.
      if (f.type === 'many2one' && f.relation === 'res.users') out[k] = ctx.uid || false;
      else if (f.type === 'many2one' && f.relation === 'res.partner') continue;
      // An upstream default date is "today" on the day it was read.
      else if (f.type === 'date' && v) out[k] = today();
      else out[k] = v;
    } else if (f.type === 'date' && f.required) out[k] = today();
  }
  if (hooks().defaults) Object.assign(out, await hooks().defaults(m, ctx));
  // Odoo: context keys default_<field> win (default_move_type on Bills...).
  for (const [k, v] of Object.entries(ctx || {})) if (k.startsWith('default_') && all[k.slice(8)] && (!fields || fields.includes(k.slice(8)))) out[k.slice(8)] = v;
  return out;
};

// ── Group by (list grouping and search panel counts) ─────────────────────────
// read_group as Odoo: one level (lazy) or every groupby (lazy=false), dates
// by day / week / month (default) / quarter / year, with the sums of the
// numeric measures asked for.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const iso = (d) => d.toISOString().slice(0, 10);
const dateGroup = (gran, key) => {
  // key as MySQL formats it (see FMT); returns [label, start, end).
  if (gran === 'year') { const y = Number(key); return [String(y), `${y}-01-01`, `${y + 1}-01-01`]; }
  if (gran === 'quarter') { const [y, q] = key.split('-Q').map(Number); return [`Q${q} ${y}`, iso(new Date(Date.UTC(y, (q - 1) * 3, 1))), iso(new Date(Date.UTC(y, q * 3, 1)))]; }
  if (gran === 'day') { const d = new Date(`${key}T00:00:00Z`); return [`${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)} ${d.getUTCFullYear()}`, key, iso(new Date(d.getTime() + 86400000))]; }
  if (gran === 'week') {
    const [y, w] = key.split('-').map(Number);
    const jan4 = new Date(Date.UTC(y, 0, 4));
    const mon = new Date(jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * 86400000 + (w - 1) * 7 * 86400000);
    return [`W${w} ${y}`, iso(mon), iso(new Date(mon.getTime() + 7 * 86400000))];
  }
  const [y, mo] = key.split('-').map(Number);
  return [`${MONTHS[mo - 1]} ${y}`, `${key}-01`, iso(new Date(Date.UTC(y, mo, 1)))];
};
const FMT = { day: '%Y-%m-%d', week: '%x-%v', month: '%Y-%m', year: '%Y' };
// The date as MySQL would format it with FMT (and quarters as YYYY-Qn).
const dateKey = (gran, v) => {
  const s = v instanceof Date ? v.toISOString() : String(v);
  const [y, mo] = [s.slice(0, 4), Number(s.slice(5, 7))];
  if (gran === 'year') return y;
  if (gran === 'quarter') return `${y}-Q${Math.ceil(mo / 3)}`;
  if (gran === 'day') return s.slice(0, 10);
  if (gran !== 'week') return s.slice(0, 7);
  const d = new Date(`${s.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7)); // that week's Thursday
  const w = 1 + Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 604800000);
  return `${d.getUTCFullYear()}-${String(w).padStart(2, '0')}`;
};
// Groups SQL cannot make here: tags (a record counts under each of its tags)
// and contacts (they live in CargoFlo's organizations). Each group's domain
// lists its records, so opening a group always shows what it counted.
// ponytail: reads every matching record; group in SQL if a tagged list grows past some thousands.
const groupInMemory = async (m, domainIn, specs, sums, context) => {
  const recs = await read(m, await search(m, domainIn || [], { context }), [...new Set([...specs.map((x) => x.name), ...sums])]);
  const groups = new Map();
  for (const r of recs) {
    let paths = [[]];
    for (const x of specs) {
      let v = r[x.name];
      if (x.gran) v = v ? dateKey(x.gran, v) : false;
      const vals = x.f.type === 'many2many' ? (v && v.length ? v : [false]) : [v === undefined || v === null || v === '' ? false : v];
      paths = paths.flatMap((p) => vals.map((y) => [...p, y]));
    }
    for (const p of paths) {
      const key = JSON.stringify(p.map((y) => (Array.isArray(y) ? y[0] : y)));
      if (!groups.has(key)) groups.set(key, { p, recs: [] });
      groups.get(key).recs.push(r);
    }
  }
  const names = new Map();
  for (const x of specs) {
    if (x.f.type !== 'many2many') continue;
    const ids = [...new Set(recs.flatMap((r) => r[x.name] || []))];
    for (const [id, nm] of await nameGet(x.f.relation, ids)) names.set(`${x.name}:${id}`, nm);
  }
  return [...groups.values()].map(({ p, recs: rs }) => {
    const g = { __count: rs.length, __domain: [['id', 'in', rs.map((r) => r.id)]] };
    specs.forEach((x, i) => {
      g[x.g] = p[i] === false ? false : x.gran ? dateGroup(x.gran, p[i])[0] : x.f.type === 'many2many' ? [p[i], names.get(`${x.name}:${p[i]}`) || String(p[i])] : p[i];
    });
    if (specs.length === 1) g[`${specs[0].name}_count`] = g.__count;
    for (const k of sums) g[k] = rs.reduce((t, r) => t + (Number(r[k]) || 0), 0);
    if (specs[0] && specs[0].gran) g.__key = String(p[0]);
    return g;
  });
};

const groupInSql = async (m, domainIn, domain, specs, sums) => {
  const Model = R.MODELS[m];
  const Sq = Model.sequelize;
  await refresh(m);
  const attributes = [
    ...specs.map((x) => [x.gran === 'quarter' ? Sq.fn('CONCAT', Sq.fn('YEAR', Sq.col(x.name)), '-Q', Sq.fn('QUARTER', Sq.col(x.name)))
      : x.gran ? Sq.fn('DATE_FORMAT', Sq.col(x.name), FMT[x.gran] || FMT.month) : Sq.col(x.name), x.alias]),
    [Sq.fn('COUNT', '*'), '__count'],
    ...sums.map((k) => [Sq.fn('SUM', Sq.col(k)), k]),
  ];
  const rows = await Model.findAll({ where: await whereFor(m, domain), attributes, group: specs.length ? specs.map((x) => x.alias) : undefined, raw: true });
  const names = new Map();
  for (const x of specs) {
    if (x.f.type !== 'many2one') continue;
    for (const [id, nm] of await nameGet(x.f.relation, [...new Set(rows.map((r) => r[x.alias]).filter(Boolean))])) names.set(`${x.name}:${id}`, nm);
  }
  return rows.map((r) => {
    const g = { __count: Number(r.__count), __domain: specs.length ? [] : [...(domainIn || [])] };
    for (const x of specs) {
      const v = r[x.alias];
      if (x.gran) {
        if (v === null) { g[x.g] = false; g.__domain.push([x.name, '=', false]); continue; }
        const [label, from, to] = dateGroup(x.gran, String(v));
        g[x.g] = label;
        g.__domain.push([x.name, '>=', from], [x.name, '<', to]);
        continue;
      }
      const id = v === null ? false : (x.f.type === 'many2one' && !isNaN(Number(v)) ? Number(v) : v);
      g[x.g] = x.f.type === 'many2one' ? (v ? [id, names.get(`${x.name}:${v}`) || String(v)] : false) : (x.f.type === 'boolean' ? !!Number(v) : id);
      g.__domain.push([x.name, '=', x.f.type === 'boolean' ? !!Number(v) : id]);
    }
    if (specs.length === 1) g[`${specs[0].name}_count`] = g.__count;
    for (const k of sums) g[k] = Number(r[k]) || 0;
    return g;
  });
};

const readGroup = async (m, domainIn, groupby, context = null, measures = [], lazy = true) => {
  const domain = activeDomain(m, domainIn, context);
  const all = R.fieldsOf(m);
  const gbs = (Array.isArray(groupby) ? groupby : [groupby]).filter(Boolean);
  const specs = (lazy ? gbs.slice(0, 1) : gbs).map((g, i) => {
    const [name, gran] = String(g).split(':');
    const f = all[name];
    return { g, name, f, alias: `__g${i}`, gran: f && ['date', 'datetime'].includes(f.type) ? (gran || 'month') : null };
  });
  // No groupby: one row with the totals of the whole domain (Odoo).
  if (specs.some((x) => !x.f || (x.f.store === false && m !== 'res.partner') || x.f.type === 'one2many')) return [];
  const inMemory = m === 'res.partner' || specs.some((x) => x.f.type === 'many2many');
  const sums = [...new Set((measures || []).map((x) => String(x).split(':')[0]).filter((k) => all[k] && all[k].store !== false && ['integer', 'float', 'monetary'].includes(all[k].type)))];
  const out = inMemory ? await groupInMemory(m, domainIn, specs, sums, context) : await groupInSql(m, domainIn, domain, specs, sums);
  // Odoo's order: selections as declared, the rest by value (empty last).
  const x0 = specs[0];
  if (!x0) return out;
  const sel = x0.f.type === 'selection' ? (x0.f.selection || []).map(([k]) => k) : null;
  const keyOf = (g) => { const v = g[x0.g]; return Array.isArray(v) ? v[1] : v; };
  out.sort((a, b) => {
    const [va, vb] = [keyOf(a), keyOf(b)];
    if (va === false || va === null) return 1;
    if (vb === false || vb === null) return -1;
    if (sel) return sel.indexOf(va) - sel.indexOf(vb);
    if (x0.gran) return String(a.__key || a.__domain[0][2]).localeCompare(String(b.__key || b.__domain[0][2]));
    return String(va).localeCompare(String(vb), undefined, { numeric: true });
  });
  return out;
};

module.exports = {
  search, searchCount, read, searchRead, nameGet, nameSearch, create, write, unlink, copy, defaultGet, readGroup,
  registerCompute, registerDisplay, displayOf, httpError, whereFor, today, registerSource, relatedValue,
};
