// Printed documents of the clones: the instance's own Stimulsoft templates
// (<prefix>-print.json[.gz]) filled with the record's data.
//
// Agency: JSON built by its own print specs (product.json.specification +
// properties). A spec property is either a field of the record (nested
// through another spec for links) or a Python snippet; snippets run unchanged
// in py/spec_runner.py against a snapshot of the record and its links.
//
// CargoFlo: the spec properties are not readable with the extracting
// account, so the data follows the layout's own dictionary (its data
// sources, columns and relations), each column filled from the same-named
// field. Product-based templates pick the layout of the first freight
// product whose match_domain the record satisfies, as upstream does.
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const { spawn } = require('child_process');
const R = require('./registry');

const orm = () => require('./orm');
const PRINT_FILE = path.join(__dirname, R.CONF.dir, `${R.CONF.prefix}-print.json`);
let PRINT = null;
const print = () => {
  if (!PRINT) {
    if (fs.existsSync(PRINT_FILE)) PRINT = JSON.parse(fs.readFileSync(PRINT_FILE, 'utf8'));
    else if (fs.existsSync(`${PRINT_FILE}.gz`)) PRINT = JSON.parse(zlib.gunzipSync(fs.readFileSync(`${PRINT_FILE}.gz`)).toString('utf8'));
    else PRINT = { templates: [], reports: [] };
    PRINT.products = PRINT.products || [];
  }
  return PRINT;
};
// Layout text: plain (mrt) or base64 as extracted (mrt_file).
const mrtOf = (x) => (x && (x.mrt || (x.mrt_file ? Buffer.from(x.mrt_file, 'base64').toString('utf8') : ''))) || '';
const recs = (m) => (R.MASTER_DATA && R.MASTER_DATA.records && R.MASTER_DATA.records[m]) || [];
const SPECS = () => recs('product.json.specification');
const PROPS = () => recs('product.json.specification.property');
const idOf = (v) => (Array.isArray(v) ? v[0] : v);

// ── Snapshot: the record and its links as plain JSON ─────────────────────────
const partnerOf = async (id) => {
  const { Organization } = require('../models');
  const o = id ? await Organization.findByPk(id, { raw: true }) : null;
  if (!o) return null;
  return {
    _model: 'res.partner', id: o.id, name: o.companyName || o.name, display_name: o.companyName || o.name,
    street: o.streetName || '', street2: o.street2 || '', city: o.city || '', zip: o.zip || '',
    country_id: o.country ? { _model: 'res.country', id: o.country, name: o.country, display_name: o.country } : null,
    state_id: o.state ? { _model: 'res.country.state', id: o.state, name: o.state } : null,
    phone: o.phone || '', mobile: o.mobile || '', email: o.email || '', vat: o.vat || '', ref: o.customerCode || '', website: o.website || '',
  };
};
const refOf = async (model, id) => {
  const r = id ? await R.OgRef.findOne({ where: { model, ref_id: String(id) }, raw: true }) : null;
  if (!r) return null;
  const data = typeof r.data === 'string' ? JSON.parse(r.data) : (r.data || {});
  return { ...data, _model: model, id: isNaN(Number(r.ref_id)) ? r.ref_id : Number(r.ref_id), name: data.name || r.name, display_name: r.name };
};
const companyOf = async () => {
  if (R.isOwn('res.company')) {
    const [cid] = await orm().search('res.company', [], { limit: 1, order: 'id asc' });
    return cid ? snapshot('res.company', cid, 1) : null;
  }
  const c = await R.OgRef.findOne({ where: { model: 'res.company' }, raw: true });
  if (!c) return null;
  const d = typeof c.data === 'string' ? JSON.parse(c.data) : (c.data || {});
  const country = d.country_id ? await refOf('res.country', d.country_id) : null;
  const state = d.state_id ? await refOf('res.country.state', d.state_id) : null;
  return { ...d, _model: 'res.company', id: Number(c.ref_id), name: d.name || c.name, display_name: c.name, country_id: country, state_id: state, currency_id: d.currency_id ? await refOf('res.currency', d.currency_id) : null };
};

const snapshot = async (model, id, depth = 2, seen = new Set()) => {
  if (!id) return null;
  if (model === 'res.partner') return partnerOf(id);
  if (model === 'res.company' && !R.isOwn(model)) return companyOf();
  if (!R.isOwn(model)) return R.isRef(model) ? refOf(model, id) : { _model: model, id, name: String(id), display_name: String(id) };
  const key = `${model}:${id}`;
  const [row] = await orm().read(model, [Number(id)]);
  if (!row) return null;
  const fields = R.fieldsOf(model);
  // Field types let the runner hand snippets dates and empty recordsets.
  const out = { _model: model, _types: Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.type])) };
  for (const [k, v] of Object.entries(row)) {
    const f = fields[k];
    if (!f || !f.relation) { out[k] = v; continue; }
    if (f.type === 'many2one') {
      const rid = idOf(v);
      if (!rid) { out[k] = null; continue; }
      out[k] = depth > 0 && !seen.has(`${f.relation}:${rid}`)
        ? await snapshot(f.relation, rid, depth - 1, new Set([...seen, key]))
        : { _model: f.relation, id: rid, name: Array.isArray(v) ? v[1] : String(rid), display_name: Array.isArray(v) ? v[1] : String(rid) };
    } else {
      const ids = Array.isArray(v) ? v.slice(0, 300) : [];
      out[k] = depth > 0 ? (await Promise.all(ids.map((x) => snapshot(f.relation, x, depth - 1, new Set([...seen, key]))))).filter(Boolean) : ids.map((x) => ({ _model: f.relation, id: x }));
    }
  }
  return out;
};

// env.ref('module.xml_id') targets the snippets use, matched by name:
// freight_base.org_type_shipper -> res.partner.type "Shipper".
const xmlidsFor = (codes) => {
  const ids = new Set();
  for (const c of codes) for (const m of String(c).matchAll(/env\.ref\(\s*['"]([\w.]+)['"]/g)) ids.add(m[1]);
  const types = recs('res.partner.type');
  const out = {};
  for (const x of ids) {
    const tail = x.split('.').pop().replace(/^(org_type_|res_partner_type_|type_)/, '').replace(/_/g, ' ').toLowerCase();
    const hit = types.find((t) => String(t.name || '').toLowerCase() === tail) || types.find((t) => String(t.name || '').toLowerCase().replace(/\s+/g, '') === tail.replace(/\s+/g, ''));
    if (hit) out[x] = { _model: 'res.partner.type', id: hit.id, name: hit.name, display_name: hit.display_name || hit.name };
  }
  return out;
};

const runPython = (payload) => new Promise((resolve) => {
  const py = spawn(process.env.PYTHON || 'python', ['-I', path.join(__dirname, 'py/spec_runner.py')], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  let errOut = '';
  const timer = setTimeout(() => py.kill(), 20000);
  py.stdout.on('data', (d) => { out += d; });
  py.stderr.on('data', (d) => { errOut += d; });
  py.on('close', () => {
    clearTimeout(timer);
    try { resolve(JSON.parse(out || '{}')); } catch (e) { resolve({ __errors__: { runner: errOut.slice(0, 500) || e.message } }); }
  });
  py.on('error', (e) => { clearTimeout(timer); resolve({ __errors__: { runner: e.message } }); });
  py.stdin.end(JSON.stringify(payload));
});

// ── Spec -> JSON ─────────────────────────────────────────────────────────────
const buildSpec = async (specId, model, id, ctx, depth = 0, snapCache = new Map()) => {
  const spec = SPECS().find((s) => s.id === specId);
  if (!spec || !id || depth > 4) return {};
  const props = PROPS().filter((p) => idOf(p.specification_id) === specId).sort((a, b) => a.id - b.id);
  const key = `${model}:${id}`;
  if (!snapCache.has(key)) snapCache.set(key, await snapshot(model, id, 2));
  const snap = snapCache.get(key) || {};
  const empty = (ttype) => (spec.empty_string_for_non_bool && ttype !== 'boolean' ? '' : false);

  const py = props.filter((p) => p.property_type !== 'field' && String(p.python_code || '').split('\n').some((l) => l.trim() && !l.trim().startsWith('#')));
  const pyOut = py.length ? await runPython({
    record: snap,
    env: { user: { _model: 'res.users', id: ctx.uid || 0, name: ctx.userName || '', company_id: await companyOf() }, xmlids: xmlidsFor(py.map((p) => p.python_code)), refs: { 'res.partner.type': recs('res.partner.type').map((t) => ({ ...t, _model: 'res.partner.type' })) } },
    snippets: py.map((p) => ({ name: p.name, code: p.python_code })),
  }) : {};

  const nested = async (p, value) => {
    const sub = idOf(p.property_specification_id);
    const subSpec = SPECS().find((s) => s.id === sub);
    if (!sub || !subSpec) return value;
    const build = (v) => (v && v.id ? buildSpec(sub, v._model || subSpec.model_name, v.id, ctx, depth + 1, snapCache) : {});
    if (Array.isArray(value)) return Promise.all(value.map(build));
    return value ? build(value) : (['one2many', 'many2many'].includes(p.ttype) ? [] : {});
  };

  const out = {};
  for (const p of props) {
    let v;
    if (p.property_type === 'field') {
      v = snap[p.ir_model_field_name || p.name];
      if (p.property_specification_id) v = await nested(p, v);
      else if (v && typeof v === 'object' && !Array.isArray(v)) v = v.display_name || v.name || '';
      else if (Array.isArray(v)) v = v.map((x) => (x && typeof x === 'object' ? (x.display_name || x.name) : x));
    } else {
      v = pyOut[p.name];
      if (p.property_specification_id && v && typeof v === 'object') v = await nested(p, v);
    }
    out[p.name] = v === false || v === null || v === undefined ? empty(p.ttype) : v;
  }
  if (pyOut.__errors__ && depth === 0) out.__print_errors__ = pyOut.__errors__;
  return out;
};

// ── Layout dictionary -> JSON (no readable spec properties) ──────────────────
// Sources are named by path (root, root_client_address_id, ...); a relation
// names the parent column that holds the child. Each column takes the
// same-named field of the record; links recurse into their own source.
// Texts also name sources and columns the saved dictionary lacks
// ({root_vessel_id.name}, {root.document_label}): upstream builds the
// dictionary from the data, so those are added from the expressions, each
// hung under its longest existing parent source.
const sourceTree = (mrtText) => {
  const D = JSON.parse(mrtText).Dictionary || {};
  const tree = { root: { cols: [], kids: {} } };
  for (const s of Object.values(D.DataSources || {})) {
    tree[s.Name] = { cols: Object.values(s.Columns || {}).map((c) => c.Name).filter((c) => c !== 'relationId'), kids: {} };
  }
  for (const r of Object.values(D.Relations || {})) {
    const p = tree[r.ParentSource];
    const key = r.ParentColumns && r.ParentColumns[0];
    // Only a link by relationId is a nested table; the others join two lists.
    if (p && key && tree[r.ChildSource] && (r.ChildColumns || {})[0] === 'relationId') p.kids[key] = r.ChildSource;
  }
  const used = new Map();
  for (const [, src, col] of mrtText.matchAll(/\b(root(?:_\w+?)?)\.([A-Za-z_]\w*)/g)) {
    if (!used.has(src)) used.set(src, new Set());
    used.get(src).add(col);
  }
  for (const src of [...used.keys()].sort((a, b) => a.length - b.length)) {
    if (!tree[src]) {
      const parent = Object.keys(tree).filter((p) => src.startsWith(`${p}_`)).sort((a, b) => b.length - a.length)[0] || 'root';
      tree[src] = { cols: [], kids: {} };
      tree[parent].kids[src.slice(parent.length + 1)] = src;
    }
    for (const c of used.get(src)) if (!tree[src].cols.includes(c) && c !== 'relationId') tree[src].cols.push(c);
  }
  return tree;
};
// A text that prints a linked record itself ({root.vessel_id}) would print its
// row number: it gets a column of its own holding the record's name.
const nameTexts = (mrtText) => {
  const mrt = JSON.parse(mrtText);
  const D = mrt.Dictionary || {};
  let pages = JSON.stringify(mrt.Pages || {});
  for (const r of Object.values(D.Relations || {})) {
    if ((r.ChildColumns || {})[0] !== 'relationId' || !r.ParentColumns || !/^\w+$/.test(`${r.ParentSource}${r.ParentColumns[0]}`)) continue;
    pages = pages.replace(new RegExp(`(?<![\\w.])${r.ParentSource}\\.${r.ParentColumns[0]}(?![\\w.])`, 'g'), `${r.ParentSource}.${r.ParentColumns[0]}__text`);
  }
  mrt.Pages = JSON.parse(pages);
  return JSON.stringify(mrt);
};
const fieldsOrNone = (m) => { try { return R.fieldsOf(m) || {}; } catch (e) { return {}; } };
const dmy = (v, time) => {
  const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}:\d{2}))?/);
  return m ? `${m[3]}/${m[2]}/${m[1]}${time && m[4] ? ` ${m[4]}` : ''}` : (v || '');
};
// Keys the upstream Python computes (company_address, consignee...) fall back
// to the obvious field. ponytail: name heuristics, not the hidden snippets.
const keyIn = (snap, key) => [key, `${key}_id`, key.replace(/_name$/, '_id'), key.replace(/_name$/, ''), key.replace(/_address$/, '_id'), key.replace(/_address$/, '_address_id'), /^company/.test(key) ? 'company_id' : null]
  .find((k) => k && snap[k] !== undefined);
const shown = (f, v) => {
  if (v === null || v === undefined || v === false) return f && f.type === 'boolean' ? false : '';
  // A deleted user or contact has no name left: print nothing, not its id.
  if (Array.isArray(v) && v.length === 2 && v[0] === v[1] && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(v[1])) return '';
  if (Array.isArray(v)) return v.length === 2 && typeof v[1] === 'string' && !(f && /2many/.test(f.type)) ? v[1] : v.map((x) => (x && typeof x === 'object' ? (x.display_name || x.name || '') : x)).filter(Boolean).join(', ');
  if (typeof v === 'object') return v.display_name || v.name || '';
  if (f && f.type === 'selection') return ((f.selection || []).find(([k]) => k === v) || [v, v])[1];
  if (f && (f.type === 'date' || f.type === 'datetime')) return dmy(v, f.type === 'datetime');
  return v;
};
const fillNode = async (tree, name, model, id, fallback, depth, cache) => {
  const node = tree[name];
  if (!node || depth > 6) return {};
  const key = `${model}:${id}`;
  if (id && !cache.has(key)) cache.set(key, await snapshot(model, id, 0).catch(() => null));
  const snap = (id && cache.get(key)) || fallback || {};
  const fields = model ? fieldsOrNone(model) : {};
  const out = {};
  for (const col of node.cols) {
    if (node.kids[col]) continue;
    const k = keyIn(snap, col.replace(/__text$/, ''));
    out[col] = shown(fields[k], k ? snap[k] : null);
  }
  for (const [col, child] of Object.entries(node.kids)) {
    const k = keyIn(snap, col);
    const v = k ? snap[k] : null;
    const rel = (fields[k] && fields[k].relation) || null;
    const one = (x) => {
      if (x && typeof x === 'object' && !Array.isArray(x)) return fillNode(tree, child, x._model || rel, x.id, x, depth + 1, cache);
      if (Array.isArray(x) && x.length === 2 && typeof x[1] === 'string') return fillNode(tree, child, rel, x[0], { name: x[1], display_name: x[1] }, depth + 1, cache);
      return x ? fillNode(tree, child, rel, x, null, depth + 1, cache) : {};
    };
    // Empty links still carry every column (blank), so each source exists.
    const blank = () => fillNode(tree, child, null, null, {}, depth + 1, cache);
    if (fields[k] && /2many/.test(fields[k].type)) out[col] = v && v.length ? await Promise.all(v.slice(0, 300).map(one)) : [await blank()];
    else out[col] = v ? await one(v) : await blank();
  }
  return out;
};
const fillFromLayout = async (mrtText, model, id, ctx) => {
  const out = await fillNode(sourceTree(mrtText), 'root', model, Number(id), null, 0, new Map());
  // Print stamps upstream's snippets add on every document.
  const now = new Date().toISOString().replace('T', ' ');
  const stamp = { printed_by: ctx.userName || '', printed_date: dmy(now), printed_datetime: dmy(now, true) };
  for (const [k, v] of Object.entries(stamp)) if (k in out) out[k] = v;
  return R.INSTANCE === 'dpw' ? require('./print-blocks').addBlocks(model, id, out) : out;
};

// Product-based templates: the layout of the first freight product (by
// sequence) whose match_domain the record satisfies; else the template's own.
const pyDomain = (s) => {
  try { return JSON.parse(String(s || '[]').replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false').replace(/\bNone\b/g, 'null').replace(/'/g, '"')); } catch (e) { return null; }
};
const layoutFor = async (t, resId) => {
  if (t.freight_product_based_format) {
    const variants = print().products.filter((p) => idOf(p.report_id) === t.id && (p.mrt || p.mrt_file))
      .sort((a, b) => (a.sequence || 0) - (b.sequence || 0) || a.id - b.id);
    for (const v of variants) {
      const prod = recs('freight.product').find((x) => x.id === idOf(v.product_id));
      const dom = prod && pyDomain(prod.match_domain);
      if (!dom) continue;
      try {
        if ((await orm().search(t.model_name, [['id', '=', Number(resId)], ...dom], { limit: 1 })).length) return { mrt: mrtOf(v), product: prod.name };
      } catch (e) { /* a domain the clone cannot evaluate: try the next product */ }
    }
  }
  const own = mrtOf(t);
  if (own) return { mrt: own, product: null };
  throw Object.assign(new Error(`${t.name} has no layout for this record: none of its freight products (mode / cargo type / company) match it`), { statusCode: 422 });
};

// The instance's layouts, then the documents it has none for (docgen.js).
// Names of the report actions (name_get on ir.actions.report): the
// Stimulsoft ones from the print data, plus the QWeb ones the instance's
// document types point to (read from the instance on 2026-12-17).
const QWEB_REPORTS = R.INSTANCE === 'dpw' ? {
  386: 'CAN', 387: 'Draft House Bill', 388: 'House Bill', 389: 'Packing List', 390: 'Shipping Instruction', 391: 'Transport Instruction', 392: 'Freight Manifest', 393: 'Cargo Manifest', 394: 'Nomination Form', 395: 'Line Order Delivery', 396: 'Clearance',
} : {};
const reportNames = (ids) => ids.map((id) => {
  const r = (print().reports || []).find((x) => String(x.id) === String(id));
  const n = r ? r.name : QWEB_REPORTS[id];
  return n ? [Number(id), n] : null;
}).filter(Boolean);

const templatesFor = (model) => [
  ...print().templates.filter((t) => t.model_name === model).map((t) => ({ id: t.id, name: t.name, output_type: t.output_type, report_id: Array.isArray(t.report_id) ? t.report_id[0] : (t.report_id || null) })),
  ...require('./docgen').extraFor(model).map((d) => ({ id: d.id, name: d.name, output_type: 'pdf' })),
];

// Papers that belong to one way of transport: a job offers its own.
const ONLY = [[/\bM?H?AWB\b|air ?way ?bill/i, ['air']], [/\b[HM]?BL\b|bill of lading|house bill|master bill|sea ?way ?bill/i, ['sea', 'rail']], [/\bCMR\b/i, ['land']]];
const templatesOf = async (model, id) => {
  const all = templatesFor(model);
  if (!R.fieldsOf(model).mode_type || !(await require('./plus-core').settings()).print_by_mode) return all;
  const [r] = await orm().read(model, [id], ['mode_type', 'is_rail_transport_mode']);
  const mode = r && (r.is_rail_transport_mode ? 'rail' : r.mode_type);
  if (!['air', 'sea', 'rail', 'land'].includes(mode)) return all;
  return all.filter((t) => ONLY.every(([re, modes]) => !re.test(t.name) || modes.includes(mode)));
};

const render = async (templateId, resId, ctx) => {
  const extra = require('./docgen').byId(templateId);
  if (extra) { const d = await require('./docgen').render(templateId, resId); return { id: extra.id, name: d.name, output_type: 'pdf', product: null, fromSpec: false, mrt: null, data: d.data }; }
  const t = print().templates.find((x) => x.id === Number(templateId));
  if (!t) throw Object.assign(new Error('Print template not found'), { statusCode: 404 });
  if (!R.isOwn(t.model_name)) throw Object.assign(new Error(`${t.name} prints from ${t.model_name}, which the clone does not hold`), { statusCode: 400 });
  if (!resId || !(await orm().search(t.model_name, [['id', '=', Number(resId)]], { limit: 1 })).length) throw Object.assign(new Error(`${t.model_name} ${resId} not found`), { statusCode: 404 });
  const specId = idOf(t.json_spec_id);
  const hasProps = specId && PROPS().some((p) => idOf(p.specification_id) === specId);
  const lay = await layoutFor(t, resId);
  if (!hasProps) lay.mrt = nameTexts(lay.mrt);
  if (R.INSTANCE === 'dpw') lay.mrt = await require('./print-blocks').ownPages(lay.mrt, t.model_name, resId);
  const data = hasProps ? await buildSpec(specId, t.model_name, resId, ctx) : await fillFromLayout(lay.mrt, t.model_name, resId, ctx || {});
  return { id: t.id, name: t.name, output_type: t.output_type, product: lay.product, fromSpec: !!hasProps, mrt: lay.mrt, data };
};

// ── Render with the Stimulsoft engine (the same engine upstream uses) ────────
// Without STIMULSOFT_LICENSE_KEY the engine runs in trial mode and stamps a
// watermark; set the company's key in the backend .env to remove it.
let STI = null;
const sti = () => {
  if (!STI) {
    STI = require('stimulsoft-reports-js');
    if (process.env.STIMULSOFT_LICENSE_KEY) STI.Base.StiLicense.key = process.env.STIMULSOFT_LICENSE_KEY;
  }
  return STI;
};

// The template's data sources are JSON paths flattened with '_' (root,
// root_company_address, root_routes_ids...). A path with no data would leave
// its source undefined and every text bound to it a parser error, so each
// missing one gets a single blank row, as an empty list prints upstream.
const ensureSources = (mrt, data) => {
  const sources = Object.values((mrt.Dictionary && mrt.Dictionary.DataSources) || {})
    .map((s) => String(s.NameInSource || s.Name || '').split('.').pop())
    .filter((n) => n.startsWith('root_'));
  for (const full of sources) {
    let node = data;
    let rest = full.slice(5);
    while (rest) {
      const cur = Array.isArray(node) ? (node[0] || (node[0] = {})) : node;
      const key = Object.keys(cur).filter((k) => rest === k || rest.startsWith(`${k}_`)).sort((a, b) => b.length - a.length)[0];
      if (!key) { cur[rest] = [{}]; break; }
      if (rest === key) {
        if (cur[key] === '' || cur[key] === false || cur[key] === null || (Array.isArray(cur[key]) && !cur[key].length)) cur[key] = [{}];
        else if (typeof cur[key] !== 'object') cur[key] = [{ value: cur[key] }];
        break;
      }
      if (cur[key] === '' || cur[key] === false || cur[key] === null) cur[key] = {};
      node = cur[key];
      rest = rest.slice(key.length + 1);
    }
  }
  return data;
};

/** A filled template as PDF bytes. */
const renderPdf = async (templateId, resId, ctx) => {
  if (require('./docgen').byId(templateId)) return require('./docgen').render(templateId, resId);
  const doc = await render(templateId, resId, ctx);
  const S = sti();
  const report = new S.Report.StiReport();
  report.load(doc.mrt);
  const mrt = JSON.parse(doc.mrt);
  const dbs = Object.values((mrt.Dictionary && mrt.Dictionary.Databases) || {});
  const name = (dbs[0] && dbs[0].Name) || 'data';
  report.dictionary.databases.clear();
  const ds = new S.System.Data.DataSet(name);
  const { __print_errors__: _skip, ...data } = doc.data;
  ds.readJson(JSON.stringify(ensureSources(mrt, data)));
  report.regData(name, name, ds);
  // Sources the texts use but the saved dictionary lacks come from the data.
  if (!doc.fromSpec) report.dictionary.synchronize();
  await new Promise((resolve) => report.renderAsync(resolve));
  const bytes = await new Promise((resolve) => report.exportDocumentAsync((d) => resolve(d), S.Report.StiExportFormat.Pdf));
  return { name: doc.name, pdf: Buffer.from(bytes), errors: doc.data.__print_errors__ || null };
};

const modelOf = (templateId) => (require('./docgen').byId(templateId) || {}).model || (print().templates.find((x) => x.id === Number(templateId)) || {}).model_name || null;

module.exports = { templatesFor, templatesOf, reportNames, render, renderPdf, buildSpec, snapshot, modelOf };
