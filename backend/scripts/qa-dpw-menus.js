// Section sweep for the CargoFlo clone: opens every menu the way the web
// client does (action, list, form of the first record, new-record defaults and
// onchange, the report behind report menus) and lists what fails, by section.
//   node scripts/qa-dpw-menus.js            (main backend on :5000)
const BASE = process.env.CARGOFLO_API || 'http://[::1]:5000/api';

// Python literal (action domain/context) to JSON, for the simple cases.
const py = (s, dflt) => {
  if (s == null || s === false) return dflt;
  if (typeof s !== 'string') return s;
  try {
    return JSON.parse(s.replace(/\(/g, '[').replace(/\)/g, ']').replace(/'/g, '"').replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false').replace(/\bNone\b/g, 'null').replace(/,\s*([\]}])/g, '$1'));
  } catch (e) { return dflt; }
};

(async () => {
  const login = await (await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@cargoflo.com', password: 'Admin@123' }) })).json();
  const H = { Authorization: `Bearer ${login.data.accessToken}`, 'Content-Type': 'application/json' };
  const call = async (model, method, args = [], kwargs = {}) => {
    const j = await (await fetch(`${BASE}/odoo-dpw/call`, { method: 'POST', headers: H, body: JSON.stringify({ model, method, args, kwargs }) })).json();
    if (!j.success) throw new Error(j.message || 'failed');
    return j.result;
  };
  const menus = (await (await fetch(`${BASE}/odoo-dpw/menus`, { headers: H })).json()).result || [];
  const parents = new Set(menus.map((m) => m.parent).filter(Boolean));
  const fails = [];
  let checked = 0;
  const bad = (m, what, e) => fails.push(`${m.path}  [${what}]  ${String(e && e.message ? e.message : e).slice(0, 160)}`);

  for (const m of menus) {
    if (parents.has(m.path)) continue;
    if (m.report) {
      checked += 1;
      const r = await fetch(`${BASE}/odoo-dpw/report/${m.report}`, { headers: H });
      if (!r.ok) bad(m, `report ${m.report}`, `HTTP ${r.status}`);
      continue;
    }
    if (m.link) continue; // opens an existing CargoFlo page (Users)
    if (!m.action) { bad(m, 'menu', 'no action in the clone'); continue; }
    checked += 1;
    const a = m.action;
    const ctx = py(a.context, {});
    const kinds = [...new Set([...(a.views || []).map((v) => v[1]), 'search'])].map((t) => [false, t === 'list' ? 'tree' : t]);
    let fv;
    try { fv = await call(a.res_model, 'load_views', [], { views: kinds, context: ctx }); } catch (e) { bad(m, 'load_views', e); continue; }
    const tree = fv.fields_views.tree || fv.fields_views.list;
    const form = fv.fields_views.form;
    const listFields = tree ? Object.keys(tree.fields || {}) : ['display_name'];
    let rows = [];
    try { rows = (await call(a.res_model, 'search_read', [], { domain: py(a.domain, []), fields: listFields, limit: 5, context: ctx })).records || []; } catch (e) { bad(m, 'list', e); }
    if (form) {
      const ff = Object.keys(form.fields || {});
      if (rows[0]) { try { await call(a.res_model, 'read', [[rows[0].id], ff], { context: ctx }); } catch (e) { bad(m, 'open record', e); } }
      try {
        const d = await call(a.res_model, 'default_get', [ff], { context: ctx });
        await call(a.res_model, 'onchange', [d, false, {}], { context: ctx });
      } catch (e) { bad(m, 'new record', e); }
    }
  }
  const bySection = {};
  for (const f of fails) (bySection[f.split('/')[0]] = bySection[f.split('/')[0]] || []).push(f);
  for (const [s, l] of Object.entries(bySection)) { console.log(`\n== ${s} (${l.length})`); l.forEach((x) => console.log(`  ${x}`)); }
  console.log(`\n${checked} menus opened, ${fails.length} problems`);
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error('SCRIPT ERROR', e.message); process.exit(2); });
