// Smoke test for the SearatesERP Agency clone API (/api/odoo).
// Run against a running backend: node scripts/e2e-odoo.js
const BASE = process.env.CARGOFLO_API || 'http://[::1]:5000/api';
let T = '';
let failed = 0;
const call = async (method, path, body) => {
  const r = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(T ? { Authorization: `Bearer ${T}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null;
  try { j = await r.json(); } catch { /* empty */ }
  return { code: r.status, j };
};
const kw = async (model, method, args = [], kwargs = {}) => {
  const r = await call('POST', '/odoo/call', { model, method, args, kwargs });
  if (r.code !== 200) return { ERR: `${r.code} ${r.j && r.j.message}` };
  return r.j.result;
};
const ok = (label, cond, detail = '') => {
  if (!cond) failed += 1;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
};

(async () => {
  T = (await call('POST', '/auth/login', { email: 'admin@cargoflo.com', password: 'Admin@123' })).j.data.accessToken;

  const menus = (await call('GET', '/odoo/menus')).j.result;
  ok('menus served with actions', menus.length > 30, `${menus.length} entries`);
  ok('Sea Export menu opens nvocc.service.job filtered to export', menus.some((m) => m.path === 'Operations/Jobs/Sea Export' && m.action.res_model === 'nvocc.service.job' && /shipment_type_id/.test(m.action.domain)));

  const views = await kw('nvocc.service.job', 'load_views', [[[false, 'tree'], [false, 'form'], [false, 'search']]]);
  ok('job form/list/search views load', views.fields_views && views.fields_views.form && views.fields_views.tree && views.fields_views.search);

  const ports = await kw('freight.port', 'search_read', [[], ['name', 'display_name']], { limit: 5 });
  ok('master ports seeded', ports.length === 597 || ports.length > 100, `${ports.length} ports`);
  const ns = await kw('freight.port', 'name_search', [], { name: 'JEA', limit: 5 });
  ok('name_search on ports', Array.isArray(ns) && ns.length > 0, JSON.stringify(ns[0]));
  const st = await kw('shipment.type', 'search_read', [[], ['name', 'display_name']]);
  ok('shipment types keep upstream ids', st.records.some((s) => s.id === 1), st.records.map((s) => `${s.id}:${s.display_name}`).join(' '));

  const defaults = await kw('nvocc.pre.booking', 'default_get', [['state', 'company_id', 'user_id', 'date', 'source']]);
  ok('pre-booking defaults from upstream', defaults.state === 'draft', JSON.stringify(defaults));

  // Create a pre-booking with a container line through x2many commands.
  const ctype = (await kw('freight.container.type', 'name_search', [], { name: '20', limit: 1 }))[0];
  const cargo = (await kw('cargo.type', 'search_read', [[], ['name']])).records[0];
  const pol = ns[0];
  const id = await kw('nvocc.pre.booking', 'create', [{
    date: new Date().toISOString().slice(0, 10), shipment_type_id: 1, cargo_type_id: cargo && cargo.id, port_of_loading_id: pol && pol[0],
    pre_booking_container_line_ids: ctype ? [[0, 0, { container_type_id: ctype[0], quantity: 2 }]] : [],
  }]);
  ok('pre-booking created with numbering', typeof id === 'number', JSON.stringify(id));
  const [pb] = await kw('nvocc.pre.booking', 'read', [[id], ['name', 'cro_no', 'state', 'port_of_loading_id', 'pre_booking_container_line_ids', 'display_name']]);
  ok('read returns upstream shapes', pb && /^PB-SEA-EXP-/.test(pb.name) && Array.isArray(pb.port_of_loading_id) && pb.pre_booking_container_line_ids.length === 1, JSON.stringify(pb));
  ok('write updates', (await kw('nvocc.pre.booking', 'write', [[id], { remarks: 'e2e' }])) === true);
  const found = await kw('nvocc.pre.booking', 'search_read', [[['remarks', '=', 'e2e']], ['name']]);
  ok('domain search', found.length >= 1);
  const grouped = await kw('nvocc.pre.booking', 'read_group', [[], ['state'], ['state']]);
  ok('read_group by state', Array.isArray(grouped) && grouped.some((g) => g.state === 'draft'), JSON.stringify(grouped).slice(0, 120));
  ok('unlink', (await kw('nvocc.pre.booking', 'unlink', [[id]])) === true);

  // --- Buttons: booking -> CRO -> approval -> export job ----------------------
  const pbId = await kw('nvocc.pre.booking', 'create', [{
    date: new Date().toISOString().slice(0, 10), shipment_type_id: 1, cargo_type_id: cargo && cargo.id, port_of_loading_id: pol && pol[0], allow_approval: true,
    pre_booking_container_line_ids: ctype ? [[0, 0, { container_type_id: ctype[0], count: 2 }]] : [],
  }]);
  const ask = await kw('nvocc.pre.booking', 'action_change_status', [[pbId]]);
  ok('Change Status opens the status wizard', ask && ask.res_model === 'wizard.nvocc.pre.booking.status' && ask.target === 'new');
  for (const [m, kwargs] of [['cf_set_state', { value: 'cro_generated' }], ['action_send_booking_internal_approval', {}], ['approve_booking_internal_team', {}]]) {
    const r = await kw('nvocc.pre.booking', m, [[pbId]], kwargs);
    ok(`booking ${m}`, !(r && r.ERR), JSON.stringify(r).slice(0, 80));
  }
  const [pb2] = await kw('nvocc.pre.booking', 'read', [[pbId], ['state']]);
  ok('booking approved', pb2.state === 'accept', pb2.state);
  const act = await kw('nvocc.pre.booking', 'action_create_export_job', [[pbId]]);
  ok('Convert To Export Job opens the new job', act && act.res_model === 'nvocc.service.job' && act.res_id, JSON.stringify(act).slice(0, 120));
  const [job] = await kw('nvocc.service.job', 'read', [[act.res_id], ['name', 'state', 'container_ids', 'pre_booking_id', 'shipment_type_id']]);
  ok('export job numbered with booked containers', /^SEA-E-/.test(job.name) && job.container_ids.length === 2 && job.pre_booking_id[0] === pbId, `${job.name} ${job.container_ids.length} boxes`);
  const edi = await kw('nvocc.service.job', 'action_export_edi', [[job.id]]);
  ok('Export EDI downloads XML', edi.type === 'cf.download' && edi.download.content.includes(job.name));

  // --- Charges compute, then invoice from CargoFlo Accounting -----------------
  const product = (await kw('product.product', 'name_search', [], { name: 'Freight', limit: 1 }))[0] || (await kw('product.product', 'name_search', [], { name: '', limit: 1 }))[0];
  const usd = (await kw('res.currency', 'name_search', [], { name: 'USD', limit: 1 }))[0];
  const cust = (await call('GET', '/organizations?limit=1')).j;
  const custId = cust && cust.data && (Array.isArray(cust.data) ? cust.data[0] : (cust.data.organizations || cust.data.rows || [])[0]);
  await kw('nvocc.service.job', 'write', [[job.id], {
    customer_id: custId && custId.id,
    revenue_line_ids: [[0, 0, { product_id: product && product[0], charge_description: 'OCEAN FREIGHT', quantity: 2, amount_rate: 100, amount_currency_id: usd && usd[0], amount_conversion_rate: 3.6725, partner_id: custId && custId.id }]],
  }]);
  let [jr] = await kw('nvocc.service.job', 'read', [[job.id], ['estimated_revenue', 'revenue_line_ids', 'teu_total']]);
  // amount_conversion_rate is digits (16,3): Odoo stores 3.6725 as 3.673 -> 2 x 100 x 3.673.
  ok('charge totals roll up to the job', Math.abs(jr.estimated_revenue - 734.6) < 0.01, `est ${jr.estimated_revenue} TEU ${jr.teu_total}`);
  let r2 = await call('POST', '/accounting/moves?menu=invoices', { partner: custId && (custId.companyName || custId.name), partnerId: custId && custId.id, currency: 'AED', invoiceDate: new Date().toISOString().slice(0, 10) });
  const inv = r2.j.data;
  r2 = await call('POST', `/accounting/moves/${inv.id}/pull-charges`, { kind: 'service_job', refs: [job.name] });
  const pulled = (r2.j.data && r2.j.data.lines || []).filter((l) => String(l.chargeLineId || '').startsWith('og:'));
  ok('invoice pulls the clone job charges', pulled.length === 1, `${r2.code} ${r2.j.message}`);
  r2 = await call('POST', `/accounting/moves/${inv.id}/confirm`, { overrideCreditLimit: true });
  ok('invoice posts', r2.code === 200, `${r2.code} ${r2.j.message}`);
  const [chg] = await kw('nvocc.revenue.charge', 'read', [jr.revenue_line_ids, ['status', 'actual_invoiced_amount']]);
  ok('charge marked fully invoiced', chg.status === 'fully_invoiced', JSON.stringify(chg));
  [jr] = await kw('nvocc.service.job', 'read', [[job.id], ['received_revenue', 'due_revenue', 'invoice_count', 'state']]);
  ok('job received revenue and invoice count follow', jr.received_revenue > 0 && jr.invoice_count === 1, JSON.stringify(jr));

  // --- Import job -> manifest -> index -> D/O ---------------------------------
  const impId = await kw('nvocc.service.job', 'create', [{ shipment_type_id: 2, cargo_type_id: cargo && cargo.id, shipment_date: new Date().toISOString().slice(0, 10), hbl_number: `E2E${Date.now()}` }]);
  const vessel = (await kw('freight.vessel', 'name_search', [], { name: '', limit: 1 }))[0];
  const manId = await kw('nvocc.manifest', 'create', [{ shipment_type_id: 2, vessel_id: vessel && vessel[0], voyage_number: 'E2E', igm_no: '9999', starting_index: 7, country_id: 1, voyage_id: ((await kw('freight.voyage', 'name_search', [], { name: '', limit: 1 }))[0] || [])[0], last_port_call_id: pol && pol[0] }]);
  ok('manifest created', typeof manId === 'number', JSON.stringify(manId).slice(0, 120));
  if (typeof manId === 'number') {
    await kw('nvocc.manifest', 'cf_attach', [[manId]], { value: [impId] });
    await kw('nvocc.manifest', 'action_update_job_index', [[manId]]);
    const [imp] = await kw('nvocc.service.job', 'read', [[impId], ['index_number', 'igm_number', 'job_manifest_id']]);
    ok('manifest attach + index', imp.index_number === '007' && imp.igm_number === '9999', JSON.stringify(imp));
  }
  await kw('nvocc.service.job', 'action_request_for_direct_do', [[impId]]);
  await kw('nvocc.service.job', 'action_do_generate', [[impId]]);
  const [impDo] = await kw('nvocc.service.job', 'read', [[impId], ['state', 'do_number', 'do_validity']]);
  ok('D/O generated', impDo.state === 'd_o_generated' && /^DO-/.test(impDo.do_number), JSON.stringify(impDo));

  // --- Contacts: upstream partner screens over CargoFlo organizations ---------
  const pv = await kw('res.partner', 'load_views', [], { views: [[false, 'tree'], [false, 'form'], [false, 'search']] });
  ok('contact views load', pv.fields_views && pv.fields_views.form && pv.fields_views.tree);
  const pid = await kw('res.partner', 'create', [{ name: `E2E Line ${Date.now()}`, is_company: true, email: 'ops@e2e.test', category_ids: [[6, 0, [25]]] }]);
  ok('contact created as an organization', typeof pid === 'string', JSON.stringify(pid));
  const principals = await kw('res.partner', 'search_read', [[['category_ids', 'in', 25]], ['display_name', 'category_ids']]);
  ok('Principal menu domain finds it', principals.records.some((p) => p.id === pid), `${principals.length} principals`);
  await kw('res.partner', 'write', [[pid], { city: 'Dubai', phone: '+971 4 000 0000' }]);
  const [pr] = await kw('res.partner', 'read', [[pid], ['city', 'phone', 'is_company', 'category_ids']]);
  ok('contact edits saved', pr.city === 'Dubai' && pr.category_ids.includes(25), JSON.stringify(pr));
  // --- Upstream popups: Change Status wizard, invoice from charges, WeBOC ----
  const pb3 = await kw('nvocc.pre.booking', 'create', [{ date: new Date().toISOString().slice(0, 10), shipment_type_id: 1, cargo_type_id: cargo && cargo.id }]);
  const wa = await kw('nvocc.pre.booking', 'action_change_status', [[pb3]]);
  ok('Change Status opens the upstream wizard', wa.res_model === 'wizard.nvocc.pre.booking.status' && wa.target === 'new');
  const wid = await kw('wizard.nvocc.pre.booking.status', 'create', [{ pre_booking_id: pb3, state: 'cancel', remark: 'e2e' }]);
  await kw('wizard.nvocc.pre.booking.status', 'action_change_status', [[wid]]);
  const [pb3r] = await kw('nvocc.pre.booking', 'read', [[pb3], ['state']]);
  ok('wizard changes the booking status', pb3r.state === 'cancel', pb3r.state);
  // Invoice a fresh revenue charge through Action > Create Invoice.
  await kw('nvocc.service.job', 'write', [[job.id], { revenue_line_ids: [[0, 0, { product_id: product && product[0], charge_description: 'BL FEE', quantity: 1, amount_rate: 50, amount_currency_id: usd && usd[0], amount_conversion_rate: 3.6725, partner_id: custId && custId.id }]] }]);
  const [jr2] = await kw('nvocc.service.job', 'read', [[job.id], ['revenue_line_ids']]);
  const newCharge = jr2.revenue_line_ids[jr2.revenue_line_ids.length - 1];
  const bindings = (await call('GET', '/odoo/bindings?model=nvocc.revenue.charge')).j.result;
  ok('charge list offers Action > Create Invoice', bindings.some((b) => b.method === 'action_create_customer_invoice'));
  const ia = await kw('nvocc.revenue.charge', 'action_create_customer_invoice', [[newCharge]]);
  ok('Create Invoice opens the upstream invoice wizard', ia.res_model === 'service.job.charge.invoice.wizard', JSON.stringify(ia).slice(0, 100));
  const iw = await kw('service.job.charge.invoice.wizard', 'create', [{ service_job_id: job.id, charge_ids: [[6, 0, [newCharge]]], billing_type: 'out_invoice', partner_mode: 'all', amount_conversion_rate: 1 }]);
  const gen = await kw('service.job.charge.invoice.wizard', 'action_generate_invoices', [[iw]]);
  ok('wizard drafts the invoice in Accounting', gen && gen.type === 'cf.url' && /invoices\//.test(gen.url), JSON.stringify(gen).slice(0, 120));
  if (typeof manId === 'number') {
    const ww = await kw('generate.manifest.weboc.wizard', 'create', [{ manifest_id: manId, from_index: '001', to_index: '999' }]);
    const csvOut = await kw('generate.manifest.weboc.wizard', 'action_generate_csv', [[ww]]);
    ok('Generate WeBOC wizard downloads the CSV', csvOut && csvOut.type === 'cf.download' && /weboc_/.test(csvOut.download.filename), JSON.stringify(csvOut).slice(0, 100));
  }

  // Archive the test contact so runs do not pile up in the contact list.
  ok('contact archived', (await kw('res.partner', 'unlink', [[pid]])) === true);
  console.log(`\n${failed ? `${failed} FAILED` : 'ALL PASS'}`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(1); });
