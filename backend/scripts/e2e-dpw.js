// Smoke test for the DP World Event Logistics SearatesERP clone, through the
// main backend's /api/odoo-dpw proxy: node scripts/e2e-dpw.js
const BASE = process.env.CARGOFLO_API || 'http://[::1]:5000/api';
(async () => {
  const login = await (await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@cargoflo.com', password: 'Admin@123' }) })).json();
  const H = { Authorization: `Bearer ${login.data.accessToken}`, 'Content-Type': 'application/json' };
  const call = async (model, method, args = [], kwargs = {}) => {
    const j = await (await fetch(`${BASE}/odoo-dpw/call`, { method: 'POST', headers: H, body: JSON.stringify({ model, method, args, kwargs }) })).json();
    return j.success ? j.result : { ERR: j.message };
  };
  let failed = 0;
  const ok = (label, cond, detail = '') => { if (!cond) failed += 1; console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`); };

  const menus = (await (await fetch(`${BASE}/odoo-dpw/menus`, { headers: H })).json()).result || [];
  const apps = [...new Set(menus.map((m) => m.path.split('/')[0]))];
  ok('menus served', menus.length > 100, `${menus.length} entries, apps: ${apps.join(', ')}`);
  for (const model of ['freight.house.shipment', 'shipment.quote', 'crm.prospect.lead', 'freight.master.shipment', 'freight.service.job']) {
    const v = await call(model, 'load_views', [], { views: [[false, 'tree'], [false, 'form'], [false, 'search']] });
    ok(`${model} views load`, v && v.fields_views && v.fields_views.form && v.fields_views.tree, v && v.ERR);
    const list = await call(model, 'search_read', [], { domain: [], fields: ['display_name'], limit: 1 });
    ok(`${model} searchable`, list && Array.isArray(list.records), list && list.ERR);
  }
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('SCRIPT ERROR', e.message); process.exit(1); });
