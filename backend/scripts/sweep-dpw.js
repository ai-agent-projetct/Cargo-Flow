// Tester sweep of the DP World SearatesERP clone: opens every menu the way the
// web client does (load_views, search_read, read, default_get) through the
// main backend's /api/odoo-dpw proxy, then audits every view button against
// what the clone implements. Prints one line per failure and a summary.
//   node scripts/sweep-dpw.js [--json out.json]
const fs = require('fs');
const path = require('path');

const BASE = process.env.CARGOFLO_API || 'http://[::1]:5000/api';
const U = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/odoo-instances/dpw/dpw-upstream.json'), 'utf8'));

// Python literal -> JS value for action domains/contexts (no uid/time here).
const py = (s, fallback) => {
  if (!s || s === false) return fallback;
  if (typeof s !== 'string') return s;
  try {
    return JSON.parse(s.replace(/\(/g, '[').replace(/\)/g, ']').replace(/'/g, '"').replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false').replace(/\bNone\b/g, 'null').replace(/,\s*([\]}])/g, '$1'));
  } catch (e) { return fallback; }
};

(async () => {
  const login = await (await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@cargoflo.com', password: 'Admin@123' }) })).json();
  const H = { Authorization: `Bearer ${login.data.accessToken}`, 'Content-Type': 'application/json' };
  const call = async (model, method, args = [], kwargs = {}) => {
    const r = await fetch(`${BASE}/odoo-dpw/call`, { method: 'POST', headers: H, body: JSON.stringify({ model, method, args, kwargs }) });
    const j = await r.json().catch(() => ({ message: `HTTP ${r.status}` }));
    if (!j.success) throw new Error(j.message || `HTTP ${r.status}`);
    return j.result;
  };
  const menus = (await (await fetch(`${BASE}/odoo-dpw/menus`, { headers: H })).json()).result || [];
  const fails = [];
  const fail = (where, what, msg) => { fails.push({ where, what, msg: String(msg).slice(0, 160) }); };
  let opened = 0;

  for (const m of menus.filter((x) => x.action)) {
    const a = m.action;
    const model = a.res_model;
    try {
      const v = await call(model, 'load_views', [], { views: [...(a.views || []), [false, 'search']] });
      for (const [t, view] of Object.entries(v.fields_views)) if (!view) fail(m.path, `view ${t}`, 'missing');
      const domain = py(a.domain, []);
      const ctx = py(a.context, {});
      const listFields = v.fields_views.tree ? Object.keys(v.fields_views.tree.fields || {}) : ['display_name'];
      const res = await call(model, 'search_read', [], { domain, fields: listFields, limit: 3, context: ctx });
      if (res.records.length && v.fields_views.form) {
        await call(model, 'read', [[res.records[0].id], Object.keys(v.fields_views.form.fields || {})]).catch((e) => fail(m.path, 'read form', e.message));
      }
      if (!(ctx && ctx.create === 0)) await call(model, 'default_get', [Object.keys(v.fields)], { context: ctx }).catch((e) => fail(m.path, 'default_get', e.message));
      opened += 1;
    } catch (e) { fail(m.path, 'open', e.message); }
  }

  // Button audit: every type="object" button in a served model's views.
  const served = new Set(menus.filter((x) => x.action).map((x) => x.action.res_model));
  const probe = async (model, method) => {
    try { await call(model, method, [[]]); return true; } catch (e) { return !/not available in this build/.test(e.message); }
  };
  const missingButtons = [];
  for (const model of served) {
    const entry = U.models[model];
    if (!entry) continue;
    const names = new Set();
    for (const view of Object.values(entry.views || {})) {
      for (const b of view.arch.matchAll(/<button\b[^>]*>/g)) {
        const tag = b[0];
        const name = (tag.match(/\bname="([^"]+)"/) || [])[1];
        const type = (tag.match(/\btype="([^"]+)"/) || [])[1];
        if (name && type === 'object') names.add(name);
      }
    }
    for (const n of names) if (!(await probe(model, n))) missingButtons.push(`${model}.${n}`);
  }

  for (const f of fails) console.log(`FAIL  ${f.where}  [${f.what}]  ${f.msg}`);
  console.log(`\nMenus opened: ${opened}/${menus.filter((x) => x.action).length}; failures: ${fails.length}`);
  console.log(`Unimplemented buttons on served models: ${missingButtons.length}`);
  const i = process.argv.indexOf('--json');
  if (i > 0) fs.writeFileSync(process.argv[i + 1], JSON.stringify({ fails, missingButtons }, null, 1));
  process.exit(0);
})().catch((e) => { console.error('SCRIPT ERROR', e.message); process.exit(1); });
