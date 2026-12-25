// Stat buttons the clone has no explicit handler for (action_open_moves,
// action_view_house_shipment_revenue_charges, action_shipment_documents...):
// they open the records linked to the form, and their counters count them.
// The link is chosen by matching the button's counter field, label, context
// and method name against the model's x2many/many2one fields and the models
// that point back at it.
// ponytail: name matching instead of the instance's Python; an explicit
// button() in buttons.js/accounting.js always wins over this.
const { Op } = require('sequelize');
const R = require('./registry');

const STOP = new Set(['action', 'open', 'view', 'show', 'get', 'button', 'see', 'all', 'the', 'of', 'for', 'list', 'from', 'x', 'id', 'count', 'info', 'state', 'on', 'related', 're']);
const stem = (w) => w.replace(/ies$/, 'y').replace(/(ses|xes)$/, (s) => s.slice(0, -2)).replace(/s$/, '');
const tokens = (s) => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(stem).filter((w) => w && !STOP.has(w));
// Words the instance uses for journal entries.
const SYNONYMS = {
  'account.move': ['invoice', 'bill', 'move', 'credit', 'debit', 'note', 'entry', 'journal'],
  'account.move.line': ['invoice', 'bill', 'move', 'credit', 'debit', 'note'],
};

const isSmartName = (n) => /^(action_(open|view|show)_|button_open_|open_)|_documents?$|^action_shipment_(quote|documents)$|^action_shipment_sevice_quote$/.test(n)
  && !/wizard|template|layout|reject|tab$|_uri$|pricelist_rules|commercial_entity/.test(n);

// The <button> nodes of a model's views, by method name (cached).
const BTN = new Map();
const buttonsOf = (m) => {
  if (BTN.has(m)) return BTN.get(m);
  const out = {};
  for (const v of Object.values(R.viewsOf(m) || {})) {
    for (const b of String(v.arch || '').matchAll(/<button\b([^>]*?)(\/>|>([\s\S]*?)<\/button>)/g)) {
      const attrs = b[1];
      const name = (attrs.match(/\bname="([^"]+)"/) || [])[1];
      if (!name || (attrs.match(/\btype="([^"]+)"/) || [])[1] !== 'object') continue;
      const inner = b[3] || '';
      (out[name] = out[name] || []).push({
        counter: (inner.match(/<field\b[^>]*\bname="([^"]+)"/) || [])[1] || null,
        label: (inner.match(/\bstring="([^"]+)"/) || attrs.match(/\b(?:string|title)="([^"]+)"/) || [])[1] || '',
        context: (attrs.match(/\bcontext="([^"]+)"/) || [])[1] || '',
        stat: /oe_stat_button/.test(attrs),
      });
    }
  }
  BTN.set(m, out);
  return out;
};

const pyCtx = (s) => {
  const out = {};
  for (const [, k, v] of String(s || '').matchAll(/'(\w+)'\s*:\s*'([^']*)'/g)) out[k] = v;
  return out;
};

// Report and wizard models are popups, never what a stat button lists.
const searchable = (t) => (R.isOwn(t) || t === 'res.partner') && !/(^wiz|wizard|report)/.test(t);

// Every way records of another model hang off model m.
const CANDS = new Map();
const candidatesOf = (m) => {
  if (CANDS.has(m)) return CANDS.get(m);
  const out = [];
  for (const [k, f] of Object.entries(R.fieldsOf(m))) {
    if (!f.relation || /^(mail\.|ir\.)/.test(f.relation) || /^(message_|activity_|website_message)/.test(k) || !searchable(f.relation)) continue;
    if (f.type === 'one2many' && f.relation_field) out.push({ kind: 'o2m', field: k, target: f.relation, fk: f.relation_field, string: f.string });
    else if (f.type === 'many2many' && f.store !== false) out.push({ kind: 'm2m', field: k, target: f.relation, string: f.string });
    else if (f.type === 'many2one' && f.store !== false) out.push({ kind: 'm2o', field: k, target: f.relation, string: f.string });
  }
  for (const x of R.OWN.filter(searchable)) {
    for (const [k, f] of Object.entries(R.fieldsOf(x))) {
      if (f.relation !== m || f.store === false) continue;
      if (f.type === 'many2one') out.push({ kind: 'back', field: k, target: x, fk: k, string: f.string });
      if (f.type === 'many2many') out.push({ kind: 'backm2m', field: k, target: x, fk: k, string: f.string });
    }
  }
  // A many2many kept on both sides (shipment.move_ids / move.house_shipment_ids)
  // is read from the side the clone maintains: the target's.
  const back = new Set(out.filter((c) => c.kind === 'backm2m').map((c) => c.target));
  const list = out.filter((c) => !(c.kind === 'm2m' && back.has(c.target)));
  CANDS.set(m, list);
  return list;
};

/** The link a button stands for, or null when nothing matches well. */
const linkFor = (m, method, ctx = {}) => {
  const btns = buttonsOf(m)[method] || [];
  const b = btns.find((x) => Object.entries(pyCtx(x.context)).every(([k, v]) => ctx[k] === undefined || ctx[k] === v)) || btns[0] || {};
  // The counter field names the link best; method and label next.
  const weight = new Map();
  for (const t of tokens(b.label)) weight.set(t, 1);
  for (const t of [...tokens(method), ...tokens(b.counter)]) weight.set(t, 2);
  const q = new Set(weight.keys());
  if (!q.size) return null;
  // Words of the method beyond the model's own name must be matched
  // (action_open_parent_shipment_quote on shipment.quote needs "parent").
  const own = new Set(tokens(m));
  const distinct = tokens(method).filter((t) => !own.has(t));
  let best = null;
  for (const c of candidatesOf(m)) {
    const ct = new Set([...tokens(c.field), ...tokens(c.target), ...tokens(c.string)]);
    const syn = new Set(SYNONYMS[c.target] || []);
    if (distinct.length && !distinct.some((t) => ct.has(t) || syn.has(t))) continue;
    let score = 0;
    for (const t of q) score += (ct.has(t) || syn.has(t)) ? weight.get(t) : 0;
    // Own x2many fields are the usual source; back links the fallback; links
    // to the same model (revisions, parents) only when nothing else fits.
    const child = c.target.startsWith(`${m}.`) && /\.line$/.test(c.target) && !q.has('line');
    const rank = score * 10 + ({ o2m: 3, m2m: 3, m2o: 2, back: 1, backm2m: 2 }[c.kind]) - tokens(c.target).length * 0.1 - (c.target === m || child ? 5 : 0);
    if (score && (!best || rank > best.rank)) best = { ...c, rank, score };
  }
  if (!best || best.score < Math.min(2, Math.max(1, Math.ceil(q.size / 2)))) return null;
  // Lines (journal items, pro-forma lines...) stand for their document unless
  // the button is about lines.
  let via = null;
  if (/\.line$/.test(best.target) && !q.has('line') && !q.has('item')) {
    const parent = best.target.replace(/\.line$/, '');
    const fk = Object.entries(R.fieldsOf(best.target)).find(([, f]) => f.type === 'many2one' && f.relation === parent && f.store !== false);
    if (fk && R.isOwn(parent)) via = { model: parent, fk: fk[0] };
  }
  return { ...best, via, origTarget: best.target, target: via ? via.model : best.target, label: b.label, buttonCtx: pyCtx(b.context) };
};

/** Ids of the linked records of one source record. */
const linkedIds = async (m, link, rec) => {
  if (link.via) {
    const lineIds = await linkedIds(m, { ...link, via: null, target: link.origTarget }, rec);
    if (!lineIds.length) return [];
    const rows = await R.MODELS[link.origTarget].findAll({ where: { id: { [Op.in]: lineIds } }, attributes: [link.via.fk], raw: true });
    return [...new Set(rows.map((r) => Number(r[link.via.fk])).filter(Boolean))];
  }
  const T = R.MODELS[link.target];
  if (link.kind === 'm2o') return rec[link.field] ? [rec[link.field]] : [];
  if (link.kind === 'm2m') {
    const v = rec[link.field];
    return Array.isArray(v) ? v : (typeof v === 'string' ? JSON.parse(v || '[]') : []);
  }
  if (!T) return [];
  if (link.kind === 'backm2m') {
    const S = T.sequelize;
    const rows = await T.findAll({ where: S.where(S.fn('JSON_CONTAINS', S.col(link.fk), S.literal(`'${JSON.stringify(Number.isFinite(Number(rec.id)) ? Number(rec.id) : String(rec.id)).replace(/'/g, "''")}'`)), 1), attributes: ['id'], raw: true });
    return rows.map((r) => r.id);
  }
  const rows = await T.findAll({ where: { [link.fk]: String(rec.id) }, attributes: ['id'], raw: true });
  return rows.map((r) => r.id);
};

const extraDomain = (link, ctx) => {
  const d = [];
  const mt = ctx.move_type || ctx.default_move_type || (link.buttonCtx || {}).move_type;
  if (link.target === 'account.move' && mt) d.push(['move_type', '=', mt]);
  return d;
};

const sourceRow = async (m, id) => {
  if (R.isOwn(m)) return R.MODELS[m].findByPk(id, { raw: true });
  return { id };
};

const actionFor = (target) => R.U.actions.find((a) => a.res_model === target && !a.domain) || R.U.actions.find((a) => a.res_model === target);

const resolve = async (m, method, ids, kwargs = {}, ctx = {}) => {
  if (method === 'action_open_on_new_tab') return { type: 'cf.newtab' };
  if (!isSmartName(method)) return null;
  const link = linkFor(m, method, ctx);
  if (!link) return null;
  const rec = ids.length ? await sourceRow(m, ids[0]) : { id: 0 };
  if (!rec) return null;
  const found = await linkedIds(m, link, rec);
  const act = actionFor(link.target);
  const base = {
    type: 'ir.actions.act_window',
    id: act ? act.id : `m:${link.target}`,
    name: link.label || (act && act.name) || R.fieldsOf(m)[link.field]?.string || link.target,
    res_model: link.target,
    context: { ...(act && typeof act.context === 'object' ? act.context : {}), ...(link.buttonCtx || {}), ...(ctx.move_type ? { default_move_type: ctx.move_type } : {}) },
  };
  if (link.kind === 'm2o' && found.length) return { ...base, res_id: Number.isFinite(Number(found[0])) ? Number(found[0]) : found[0], views: [[false, 'form']] };
  const more = extraDomain(link, ctx);
  // Records pointing back at this one: the link itself, so records created
  // from the list are linked (default_<link>) and show up (Odoo's actions).
  if (!link.via && ['o2m', 'back'].includes(link.kind) && link.fk && rec.id && R.isOwn(link.target)) {
    const rid = Number.isFinite(Number(rec.id)) ? Number(rec.id) : rec.id;
    return { ...base, context: { ...base.context, [`default_${link.fk}`]: rid }, domain: [[link.fk, '=', rid], ...more] };
  }
  let domain = [['id', 'in', found.map((x) => (Number.isFinite(Number(x)) ? Number(x) : x))]];
  if (more.length && found.length) {
    const keep = await R.MODELS[link.target].findAll({ where: { id: { [Op.in]: found }, move_type: more[0][2] }, attributes: ['id'], raw: true });
    domain = [['id', 'in', keep.map((r) => r.id)]];
  }
  return { ...base, domain };
};

/** A stat button's counter: the number of records the button opens. */
const COUNTERS = new Map();
const counterLink = (m, field) => {
  const key = `${m}.${field}`;
  if (COUNTERS.has(key)) return COUNTERS.get(key);
  let found = null;
  for (const [method, list] of Object.entries(buttonsOf(m))) {
    const b = list.find((x) => x.counter === field);
    if (b && isSmartName(method)) { found = { method, ctx: pyCtx(b.context) }; break; }
  }
  const link = found ? linkFor(m, found.method, found.ctx) : null;
  const out = link && link.kind !== 'm2o' ? { link, ctx: found.ctx } : null;
  COUNTERS.set(key, out);
  return out;
};
const count = async (m, field, rec) => {
  const c = counterLink(m, field);
  if (!c) return 0;
  const found = await linkedIds(m, c.link, rec);
  const more = extraDomain(c.link, c.ctx);
  if (!more.length || !found.length) return found.length;
  return R.MODELS[c.link.target].count({ where: { id: { [Op.in]: found }, move_type: more[0][2] } });
};

module.exports = { resolve, count, linkFor, isSmartName };

if (require.main === module) {
  // node src/odoo/smart.js  (ODOO_INSTANCE=dpw): prints the resolved links.
  for (const [m, list] of Object.entries({ 'freight.house.shipment': ['action_open_moves', 'action_open_pro_forma_invoice', 'action_view_house_shipment_revenue_charges', 'action_view_house_shipment_cost_charges', 'action_open_shipment_master', 'action_shipment_quote', 'action_shipment_documents', 'action_open_invoice_requests'] })) {
    for (const n of list) { const l = linkFor(m, n, n === 'action_open_moves' ? { move_type: 'in_invoice' } : {}); console.log(`${m}.${n} -> ${l ? `${l.kind} ${l.field} ${l.target}` : 'none'}`); }
  }
  process.exit(0);
}
