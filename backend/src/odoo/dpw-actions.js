// CargoFlo form buttons the first pass left out: tracking (milestones from
// the route legs, voyage / flight lookup), consolidation helpers (fetch
// packages, containers and transport from the houses, assign containers),
// quote tools (revise, service job, tariffs, grouping, sailing schedules),
// document download / e-mail, previews, CRM status and the "Open on new tab"
// and charge "..." buttons. Behaviour is read from the instance's views and
// field links; where the instance talks to an outside service (CargoesFlow)
// the button says it is not connected instead of pretending.
const { Op } = require('sequelize');
const R = require('./registry');
const { button } = require('./methods');
const D = require('./dpw-ops');

const { HM, MM, QM, QL, OPP, row, rows, save, act, sameFields, rateOf, download, pdfTable, err } = D;
const M = (m) => R.MODELS[m];
const F = (m) => R.fieldsOf(m) || {};
const own = (m) => R.isOwn(m) && M(m);
const orm = () => require('./orm');
const n = (v) => Number(v) || 0;
const r2 = (x) => Math.round(n(x) * 100) / 100;
const idOf = (v) => (Array.isArray(v) ? v[0] : v);
const S = (v) => (v === null || v === undefined || v === false || v === '' ? null : String(idOf(v)));
const list = (v) => (Array.isArray(v) ? v : (typeof v === 'string' && v ? JSON.parse(v) : []));
const input = (title, method, inp) => ({ type: 'cf.input', title, method, input: inp });
const notify = (message) => ({ type: 'cf.notify', message });
// Values the target model has a stored column for.
const only = (m, vals) => Object.fromEntries(Object.entries(vals).filter(([k, v]) => F(m)[k] && F(m)[k].store !== false && v !== undefined));
const nameOf = async (m, id) => {
  // Contacts are CargoFlo organizations, not clone rows.
  // Contacts and models whose name lives elsewhere (product.product): name_get.
  if (m === 'res.partner' || (own(m) && !M(m).rawAttributes.name)) { if (!S(id)) return ''; const [p] = await orm().nameGet(m, [/^\d+$/.test(S(id)) ? Number(S(id)) : S(id)]); return p ? p[1] : ''; }
  const r = await row(m, id);
  return r ? (r.name || r.code || `#${r.id}`) : '';
};
// A charge's default measurement basis (product.product has it as a related field).
const basisOf = async (pid) => { const [p] = await orm().read('product.product', [Number(pid)], ['measurement_basis_id']); return p ? S(p.measurement_basis_id) : null; };
const need = (r, what) => { if (!r) throw err(404, `${what} not found.`); return r; };
const day = (v) => (v ? String(v instanceof Date ? v.toISOString() : v).slice(0, 10) : '');

// ── Open on new tab, charge "..." ────────────────────────────────────────────
for (const m of [HM, MM, 'freight.service.job', QM, 'house.shipment.charge.revenue', 'house.shipment.charge.cost', 'master.shipment.charge.revenue', 'master.shipment.charge.cost']) {
  if (!own(m)) continue;
  button(m, 'action_open_on_new_tab', async (ids) => ({ type: 'cf.tab', model: m, id: ids[0] }));
}
for (const m of ['house.shipment.charge.revenue', 'house.shipment.charge.cost', 'master.shipment.charge.revenue', 'master.shipment.charge.cost', 'service.job.charge.revenue', 'service.job.charge.cost']) {
  if (own(m)) button(m, 'action_option_from_view', async (ids) => act(m, ids[0], { name: 'Charge', target: 'new' }));
}

// ── Milestones from the route legs (+ the master's, on its houses) ───────────
// The instance fills milestones from CargoesFlow (CargoFlo's tracking
// service). This server has no CargoesFlow access, so Fetch Milestones
// builds them from the job's own legs: departure at each leg's origin
// (ETD / ATD), arrival at its destination (ETA / ATA), with the instance's
// event codes, and copies the master's milestones onto its houses.
const DEP = { sea: ['DPRORG', 'DPRTRN'], air: ['DEP', 'DEP'], land: ['DPRTK', 'DPRTK'], rail: ['DPRRL', 'DPRRL'] };
const ARR = { sea: ['DSGVSTRN', 'ARVDEST'], air: ['ARR', 'ARR'], land: [null, 'CRGDLV'], rail: ['ARVRL', 'ARVRL'] };
const evType = async (code) => {
  if (!code) return null;
  const all = await M('freight.event.type').findAll({ where: { code }, order: [['id', 'ASC']], raw: true });
  return all.find((e) => !/\(/.test(e.name || '')) || all[0] || null;
};
const legEvents = async (legModel, parentId) => {
  const legs = (await rows(legModel, { shipment_id: String(parentId) })).sort((a, b) => n(a.leg_number) - n(b.leg_number) || a.id - b.id);
  const out = [];
  for (const [i, l] of legs.entries()) {
    const mode = l.is_rail_transport_mode ? 'rail' : (l.transport_mode_type || 'sea');
    const first = i === 0;
    const last = i === legs.length - 1;
    const via = [l.voyage_number && `voyage ${l.voyage_number}`, l.flight_number && `flight ${l.flight_number}`, S(l.vessel_id) && await nameOf('freight.vessel', l.vessel_id)].filter(Boolean).join(', ');
    const dep = (DEP[mode] || DEP.sea)[first ? 0 : 1];
    const arr = (ARR[mode] || ARR.sea)[last ? 1 : 0];
    if (l.etd_time || l.atd_time) out.push({ code: dep, location: await nameOf('freight.un.location', l.from_location_id), estimated_datetime: l.etd_time || null, actual_datetime: l.atd_time || null, description: `Route leg ${l.leg_number || i + 1}${via ? ` (${via})` : ''}: departure` });
    if (arr && (l.eta_time || l.ata_time)) out.push({ code: arr, location: await nameOf('freight.un.location', l.to_location_id), estimated_datetime: l.eta_time || null, actual_datetime: l.ata_time || null, description: `Route leg ${l.leg_number || i + 1}${via ? ` (${via})` : ''}: arrival` });
  }
  return out;
};
// Adds or completes one milestone; true when something changed.
const putEvent = async (evModel, parentId, e, extra = {}) => {
  const t = await evType(e.code);
  if (!t) return false;
  const same = (await rows(evModel, { shipment_id: String(parentId), event_type_id: String(t.id) })).find((x) => (x.location || '') === (e.location || ''));
  if (same) {
    const v = {};
    if (!same.estimated_datetime && e.estimated_datetime) v.estimated_datetime = e.estimated_datetime;
    if (!same.actual_datetime && e.actual_datetime) v.actual_datetime = e.actual_datetime;
    if (!Object.keys(v).length) return false;
    await orm().write(evModel, [same.id], v);
    return true;
  }
  await orm().create(evModel, only(evModel, { shipment_id: Number(parentId), event_type_id: t.id, location: e.location, description: e.description, estimated_datetime: e.estimated_datetime, actual_datetime: e.actual_datetime, public_visible: true, ...extra }));
  return true;
};
const masterToHouses = async (masterId) => {
  let k = 0;
  const evs = await rows('freight.master.shipment.event', { shipment_id: String(masterId) });
  for (const h of await rows(HM, { parent_id: String(masterId) })) {
    for (const me of evs) {
      const got = (await rows('freight.house.shipment.event', { shipment_id: String(h.id), master_shipment_event_id: String(me.id) }))[0];
      if (got) {
        const v = {};
        for (const f of ['estimated_datetime', 'actual_datetime', 'location', 'description']) if (me[f] && String(me[f]) !== String(got[f] || '')) v[f] = me[f];
        if (Object.keys(v).length) { await orm().write('freight.house.shipment.event', [got.id], v); k += 1; }
        continue;
      }
      await orm().create('freight.house.shipment.event', only('freight.house.shipment.event', { shipment_id: h.id, master_shipment_id: Number(masterId), master_shipment_event_id: me.id, event_type_id: S(me.event_type_id) && Number(me.event_type_id), location: me.location, description: me.description, estimated_datetime: me.estimated_datetime, actual_datetime: me.actual_datetime, public_visible: me.public_visible !== false }));
      k += 1;
    }
  }
  return k;
};
const NOT_CONNECTED = 'CargoesFlow (carrier tracking) is not connected on this server';
if (own(HM)) {
  button(HM, 'action_update_milestones_for_shipment', async (ids) => {
    let k = 0;
    for (const id of ids) {
      const h = need(await row(HM, id), 'House shipment');
      for (const e of await legEvents('freight.house.shipment.route', id)) if (await putEvent('freight.house.shipment.event', id, e)) k += 1;
      if (S(h.parent_id)) k += await masterToHouses(h.parent_id);
    }
    return notify(k ? `${k} milestone(s) added or updated from the route legs and the master shipment. ${NOT_CONNECTED}: carrier events are not pulled.` : `Milestones are up to date with the route legs. ${NOT_CONNECTED}: carrier events are not pulled.`);
  });
}
if (own(MM)) {
  button(MM, 'action_update_milestones_for_shipment', async (ids) => {
    let k = 0;
    for (const id of ids) {
      need(await row(MM, id), 'Master shipment');
      for (const e of await legEvents('freight.master.shipment.route', id)) if (await putEvent('freight.master.shipment.event', id, e)) k += 1;
      k += await masterToHouses(id);
    }
    return notify(`${k} milestone(s) added or updated on the master and its houses. ${NOT_CONNECTED}: carrier events are not pulled.`);
  });
}
// Create / sync the CargoesFlow shipment: needs CargoFlo's CargoesFlow API.
for (const m of [HM, MM]) {
  if (!own(m)) continue;
  for (const b of ['action_submit_cargoflow_shipment', 'action_sync_cargoflow_shipment']) {
    button(m, b, async () => { throw err(422, `${NOT_CONNECTED}. Ask CargoFlo for CargoesFlow API access; until then use Fetch Milestones (built from the route legs) or enter milestones by hand.`); });
  }
  button(m, 'action_track_air_shipment', async (ids) => {
    const r = need(await row(m, ids[0]), 'Shipment');
    if (r.shipment_tracking_url) return { type: 'cf.url', url: r.shipment_tracking_url, newTab: true };
    throw err(422, `This shipment has no tracking link yet: the instance gets it from CargoesFlow when the shipment is created there. ${NOT_CONNECTED}.`);
  });
}

// ── Search Voyage Number / Search Flight (sailing and flight schedules) ──────
const schedules = async (m, r, air) => {
  const sm = air ? 'freight.air.schedule' : 'freight.schedule';
  if (!own(sm)) return [];
  const where = {};
  if (air) { if (!S(r.shipping_line_id)) throw err(422, 'Choose the airline (Shipping Line) first.'); where.carrier_id = S(r.shipping_line_id); } else { if (!S(r.vessel_id)) throw err(422, 'Choose the vessel first.'); where.vessel_id = S(r.vessel_id); }
  const all = await rows(sm, where);
  const port = (a, b) => !S(a) || !S(b) || S(a) === S(b);
  return all.filter((s) => (air ? s.flight_number : s.voyage_number) && port(s.origin_port_id, r.origin_port_un_location_id) && port(s.destination_port_id, r.destination_port_un_location_id));
};
const legNumbers = async (m, id, air) => {
  const legs = await rows(m === HM ? 'freight.house.shipment.route' : 'freight.master.shipment.route', { shipment_id: String(id) });
  return [...new Set(legs.map((l) => (air ? l.flight_number : l.voyage_number)).filter(Boolean))];
};
for (const m of [HM, MM]) {
  if (!own(m)) continue;
  for (const [b, air] of [['action_fetch_voyage_number', false], ['action_fetch_flight_number', true]]) {
    button(m, b, async (ids, kw, ctx) => {
      const r = need(await row(m, ids[0]), 'Shipment');
      const found = await schedules(m, r, air);
      const opts = found.map((s) => [air ? s.flight_number : s.voyage_number, `${air ? s.flight_number : s.voyage_number}  ETD ${day(s.estimated_departure_date) || '?'} / ETA ${day(s.estimated_arrival_date) || '?'}`]);
      for (const x of await legNumbers(m, r.id, air)) if (!opts.some(([k]) => k === x)) opts.push([x, `${x}  (route leg)`]);
      if (!opts.length) throw err(422, air ? 'No flight schedule for this airline and route. Add one under Configuration > Air Schedules, or type the flight number.' : 'No sailing schedule for this vessel and route. Add one under Configuration > Sailing Schedules, or type the voyage number.');
      if (opts.length === 1) return orm().write(m, [r.id], { voyage_number: opts[0][0] }, ctx);
      return input(air ? 'Search Flight' : 'Search Voyage Number', 'cf_set_voyage', { kind: 'select', label: air ? 'Flight' : 'Voyage', options: opts });
    });
  }
  button(m, 'cf_set_voyage', async (ids, kw, ctx) => {
    if (!String(kw.value || '').trim()) throw err(422, 'Choose a voyage.');
    return orm().write(m, ids, { voyage_number: String(kw.value).trim() }, ctx);
  });
}

// ── Upload message, templates, upload of container / package lists ──────────
for (const m of [HM, MM, QM]) {
  if (own(m) && F(m).upload_file_message) button(m, 'action_clear_upload_file_message', async (ids, kw, ctx) => orm().write(m, ids, { upload_file_message: false }, ctx));
}
const CONTAINER_COLS = ['Container Type', 'Container Number', 'Seal Number', 'Quantity', 'Gross Weight (kg)', 'Volume (m3)', 'Net Weight (kg)', 'Description'];
const PACKAGE_COLS = ['Package Type', 'Quantity', 'Length (cm)', 'Width (cm)', 'Height (cm)', 'Gross Weight (kg)', 'Volume (m3)', 'Description', 'Marks & Numbers'];
const sheet = (name, cols, body) => {
  const XLSX = require('xlsx');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([cols, ...body]), name.slice(0, 31));
  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
};
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const pkgModel = (m) => (m === HM ? 'freight.house.shipment.package' : 'freight.master.shipment.package');
const cnModel = 'freight.master.shipment.container.number';
for (const m of [HM, MM]) {
  if (!own(m)) continue;
  button(m, 'action_download_container_numbers_template', async (ids) => {
    const r = need(await row(m, ids[0]), 'Shipment');
    const body = [];
    for (const p of await rows(pkgModel(m), { shipment_id: String(r.id), package_mode: 'container' })) {
      const cn = S(p.container_number) ? await row(cnModel, p.container_number) : null;
      body.push([await nameOf('freight.container.type', p.container_type_id), cn ? (cn.container_number || cn.name) : '', p.seal_number || (cn && cn.seal_number) || '', n(p.quantity) || 1, n(p.weight_unit), n(p.volume_unit), n(p.net_weight), p.description || '']);
    }
    return download(`Container_Details_${r.name || r.id}.xlsx`, XLSX_MIME, sheet('Containers', CONTAINER_COLS, body));
  });
}
if (own(HM)) {
  button(HM, 'action_download_lcl_package_template', async (ids) => {
    const r = need(await row(HM, ids[0]), 'House shipment');
    const body = [];
    for (const p of await rows(pkgModel(HM), { shipment_id: String(r.id), package_mode: 'package' })) body.push([await nameOf('uom.uom', p.package_type_id), n(p.quantity) || 1, n(p.length), n(p.width), n(p.height), n(p.weight_unit), n(p.volume_unit), p.description || '', p.marksnnums || '']);
    return download(`Package_Details_${r.name || r.id}.xlsx`, XLSX_MIME, sheet('Packages', PACKAGE_COLS, body));
  });
}
// Uploading a filled template (Container / Package Details file) adds its
// lines to the job; the result goes to the upload message, file cleared.
const byName = async (m, name) => {
  if (!name || !own(m)) return null;
  const s = String(name).trim();
  // No name column (product.product: the name is on its template): name_search,
  // exact name first ("[CODE] Name" as name_get writes it is accepted).
  if (!M(m).rawAttributes.name) {
    const bare = s.replace(/^\[[^\]]*\]\s*/, '');
    const found = await orm().nameSearch(m, bare, [], 'ilike', 10);
    const hit = found.find(([, nm]) => [s.toLowerCase(), bare.toLowerCase()].includes(String(nm).toLowerCase().replace(/^\[[^\]]*\]\s*/, '')) || String(nm).toLowerCase() === s.toLowerCase()) || (found.length === 1 ? found[0] : null);
    return hit ? row(m, hit[0]) : null;
  }
  return M(m).findOne({ where: { [Op.or]: [{ name: s }, ...(M(m).rawAttributes.code ? [{ code: s }] : [])] }, raw: true });
};
const readSheet = (b64) => {
  const XLSX = require('xlsx');
  const wb = XLSX.read(Buffer.from(String(b64).replace(/^data:[^,]*,/, ''), 'base64'), { type: 'buffer' });
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
};
const importLines = async (m, id, b64, mode) => {
  let made = 0;
  const bad = [];
  let data;
  try { data = readSheet(b64); } catch (e) { return 'The file could not be read: upload the .xlsx template from the download button.'; }
  for (const [i, x] of data.entries()) {
    const ln = i + 2;
    if (mode === 'container') {
      const t = await byName('freight.container.type', x['Container Type']);
      if (!t) { bad.push(`row ${ln}: unknown container type "${x['Container Type']}"`); continue; }
      let cn = null;
      if (m === MM && String(x['Container Number'] || '').trim()) {
        cn = await orm().create(cnModel, only(cnModel, { shipment_id: id, container_type_id: t.id, container_number: String(x['Container Number']).trim(), name: String(x['Container Number']).trim(), seal_number: x['Seal Number'] || false, status: 'unused' }));
      }
      await orm().create(pkgModel(m), only(pkgModel(m), { shipment_id: id, package_mode: 'container', container_type_id: t.id, quantity: n(x.Quantity) || 1, seal_number: x['Seal Number'] || false, weight_unit: n(x['Gross Weight (kg)']), volume_unit: n(x['Volume (m3)']), net_weight: n(x['Net Weight (kg)']), description: x.Description || false, container_number: cn || undefined }));
    } else {
      const t = await byName('uom.uom', x['Package Type']);
      await orm().create(pkgModel(m), only(pkgModel(m), { shipment_id: id, package_mode: 'package', package_type_id: t ? t.id : undefined, quantity: n(x.Quantity) || 1, length: n(x['Length (cm)']), width: n(x['Width (cm)']), height: n(x['Height (cm)']), weight_unit: n(x['Gross Weight (kg)']), volume_unit: n(x['Volume (m3)']), description: x.Description || false, marksnnums: x['Marks & Numbers'] || false }));
    }
    made += 1;
  }
  return `${made} ${mode === 'container' ? 'container' : 'package'} line(s) imported.${bad.length ? ` Skipped: ${bad.slice(0, 5).join('; ')}${bad.length > 5 ? '…' : ''}` : ''}`;
};
require('./methods').hook('afterWrite', async (m, ids, vals) => {
  if (![HM, MM].includes(m) || !vals) return;
  for (const [field, mode] of [['container_number_list_file', 'container'], ['lcl_package_data_file', 'package']]) {
    if (!vals[field] || !F(m)[field]) continue;
    for (const id of ids) {
      const msg = await importLines(m, Number(id), vals[field], mode);
      await save(m, id, { [field]: null, upload_file_message: msg });
    }
  }
});

// ── Delete All Packages, Fetch from Quote ────────────────────────────────────
for (const m of [HM, MM]) {
  if (!own(m)) continue;
  button(m, 'action_remove_all_packages', async (ids, kw, ctx) => {
    const r = need(await row(m, ids[0]), 'Shipment');
    if (['completed', 'cancelled'].includes(r.state)) throw err(422, 'A completed or cancelled job cannot be changed.');
    const pk = await rows(pkgModel(m), { shipment_id: String(r.id) });
    if (pk.length) await orm().unlink(pkgModel(m), pk.map((p) => p.id), ctx);
    return true;
  });
}
if (own(HM) && own(QM)) {
  button(HM, 'action_shipment_quote', async (ids) => {
    const h = need(await row(HM, ids[0]), 'House shipment');
    if (!S(h.shipment_quote_id)) throw err(422, 'This job was not booked from a quote.');
    return act(QM, Number(h.shipment_quote_id), { name: 'Quote' });
  });
  // Fills what the job is still missing from its quote: routing, cargo and
  // the charges not on the job yet (by charge product).
  button(HM, 'action_fetch_from_quote', async (ids, kw, ctx) => {
    const h = need(await row(HM, ids[0]), 'House shipment');
    const q = S(h.shipment_quote_id) ? await row(QM, h.shipment_quote_id) : null;
    if (!q) throw err(422, 'This job was not booked from a quote.');
    const v = await D.quoteHouseVals(q, ctx);
    const out = {};
    const has = async (m2, extra = {}) => (await rows(m2, { shipment_id: String(h.id), ...extra })).length > 0;
    if (!(await has('freight.house.shipment.route'))) out.route_ids = v.route_ids;
    if (!(await has('freight.house.shipment.package', { package_mode: 'package' }))) out.package_ids = v.package_ids;
    if (!(await has('freight.house.shipment.package', { package_mode: 'container' }))) out.container_ids = v.container_ids;
    for (const [f, cm] of [['revenue_charge_ids', 'house.shipment.charge.revenue'], ['cost_charge_ids', 'house.shipment.charge.cost']]) {
      const got = new Set((await rows(cm, { house_shipment_id: String(h.id) })).map((c) => S(c.product_id)));
      const add = (v[f] || []).filter(([, , c]) => !got.has(S(c.product_id)));
      if (add.length) out[f] = add;
    }
    for (const k of Object.keys(out)) if (!out[k] || !out[k].length) delete out[k];
    if (Object.keys(out).length) await orm().write(HM, [h.id], out, ctx);
    return notify(Object.keys(out).length ? `Fetched from quote ${q.name}: ${Object.keys(out).map((k) => k.replace(/_ids$/, '').replace(/_/g, ' ')).join(', ')}.` : `The job already has everything quote ${q.name} carries.`);
  });
}

// ── Attach / Detach (house list inside the master's wizards) ─────────────────
if (own(HM) && own(MM)) {
  button(HM, 'action_attach_shipment_house', async (ids, kw, ctx) => {
    const mid = (ctx && (ctx.active_model === MM ? ctx.active_id : (ctx.default_master_shipment_id || ctx.master_shipment_id))) || null;
    if (!mid || !(await row(MM, mid))) throw err(422, 'Open this from a master shipment (Attach Houses).');
    for (const id of ids) {
      const h = await row(HM, id);
      if (h && S(h.parent_id) && S(h.parent_id) !== String(mid)) throw err(422, `${h.booking_nomination_no || h.name} is attached to another master.`);
    }
    return orm().write(HM, ids, { parent_id: Number(mid) }, ctx);
  });
  button(HM, 'action_detach_shipment_house', async (ids, kw, ctx) => orm().write(HM, ids, { parent_id: false }, ctx));
}

// ── Master: fetch from houses, assign containers, MAWB stock ─────────────────
const housesOf = async (mid) => {
  const hs = await rows(HM, { parent_id: String(mid) });
  if (!hs.length) throw err(422, 'Attach the house shipments first.');
  return hs;
};
if (own(MM)) {
  button(MM, 'action_fetch_transportation_details_from_house', async (ids, kw, ctx) => {
    const mr = need(await row(MM, ids[0]), 'Master shipment');
    const hs = await housesOf(mr.id);
    const vals = {};
    for (const k of ['vessel_id', 'voyage_number', 'shipping_line_id', 'feeder_vessel_id', 'feeder_voyage_number', 'carrier_vessel_cut_off_datetime']) {
      const src = hs.find((h) => S(h[k]));
      if (F(MM)[k] && !S(mr[k]) && src) vals[k] = F(MM)[k].type === 'many2one' ? Number(src[k]) : src[k];
    }
    const TD = 'freight.shipment.transportation.details';
    let k = 0;
    if (own(TD)) {
      for (const h of hs) {
        for (const t of await rows(TD, { house_shipment_id: String(h.id) })) {
          if (S(t.master_shipment_id)) continue;
          await orm().create(TD, only(TD, { ...sameFields(TD, TD, t), house_shipment_id: undefined, master_shipment_id: mr.id }));
          k += 1;
        }
      }
    }
    if (!(await rows('freight.master.shipment.route', { shipment_id: String(mr.id) })).length) {
      const legs = await rows('freight.house.shipment.route', { shipment_id: String(hs[0].id) });
      if (legs.length) vals.route_ids = legs.map((l) => [0, 0, sameFields('freight.house.shipment.route', 'freight.master.shipment.route', l)]);
    }
    if (Object.keys(vals).length) await orm().write(MM, [mr.id], vals, ctx);
    return notify(`Transport details fetched from the houses${vals.route_ids ? ` (${vals.route_ids.length} route leg(s))` : ''}${k ? `, ${k} transportation line(s)` : ''}.`);
  });
  const fetchPk = (mode) => async (ids, kw, ctx) => {
    const mr = need(await row(MM, ids[0]), 'Master shipment');
    const MP = 'freight.master.shipment.package';
    const linked = new Set((await rows(MP, { shipment_id: String(mr.id) })).map((p) => S(p.house_shipment_pack_id)).filter(Boolean));
    let k = 0;
    for (const h of await housesOf(mr.id)) {
      for (const p of await rows('freight.house.shipment.package', { shipment_id: String(h.id), package_mode: mode })) {
        if (linked.has(String(p.id))) continue;
        const mp = await orm().create(MP, only(MP, { ...sameFields('freight.house.shipment.package', MP, p), shipment_id: mr.id, package_mode: mode, house_shipment_id: h.id, house_shipment_pack_id: p.id, shipment_number: h.booking_nomination_no || h.name }), ctx);
        await save('freight.house.shipment.package', p.id, { master_shipment_pack_id: mp });
        k += 1;
      }
    }
    return notify(k ? `${k} ${mode === 'container' ? 'container' : 'package'} line(s) fetched from the houses.` : 'Every house line is already on the master.');
  };
  button(MM, 'action_fetch_containers_from_house', fetchPk('container'));
  button(MM, 'action_fetch_packages_from_house_shipment', fetchPk('package'));
  // Gives each container line a free container number of its type (from the
  // master's Container Numbers) and passes it to the house lines behind it.
  button(MM, 'action_assign_container', async (ids) => {
    const mr = need(await row(MM, ids[0]), 'Master shipment');
    const MP = 'freight.master.shipment.package';
    const lines = (await rows(MP, { shipment_id: String(mr.id), package_mode: 'container' })).filter((p) => !S(p.container_number));
    const free = (await rows(cnModel, { shipment_id: String(mr.id) })).filter((c) => (c.status || 'unused') === 'unused');
    let k = 0;
    for (const p of lines) {
      const i = free.findIndex((c) => !S(c.container_type_id) || S(c.container_type_id) === S(p.container_type_id));
      if (i < 0) continue;
      const [c] = free.splice(i, 1);
      await save(MP, p.id, { container_number: c.id });
      await save(cnModel, c.id, { status: 'used' });
      if (S(p.house_shipment_pack_id)) await save('freight.house.shipment.package', p.house_shipment_pack_id, { container_number: c.id });
      k += 1;
    }
    if (!k) throw err(422, lines.length ? 'No unused container number of the right type: add them under Container Numbers first.' : 'Every container line already has a container number.');
    return notify(`${k} container number(s) assigned.`);
  });
  button(MM, 'add_mawb_stocks', async (ids) => {
    const mr = need(await row(MM, ids[0]), 'Master shipment');
    return act('mawb.stock', null, { name: 'MAWB Stock', target: 'new', context: S(mr.shipping_line_id) ? { default_airline_id: Number(mr.shipping_line_id) } : {} });
  });
}

// ── Adjust to House (revenue): the master's revenue shared to its houses ─────
if (own('master.shipment.charge.revenue') && own('house.shipment.charge.revenue')) {
  button('master.shipment.charge.revenue', 'action_adjust_revenue_with_houses', async (ids, kw, ctx) => {
    const HR = 'house.shipment.charge.revenue';
    for (const c of await rows('master.shipment.charge.revenue', { id: { [Op.in]: ids.map(String) } })) {
      const mr = await row(MM, c.master_shipment_id);
      const houses = mr ? await rows(HM, { parent_id: String(mr.id) }) : [];
      if (!houses.length) throw err(422, 'Attach the house shipments to the master before adjusting revenue to them.');
      const basis = String((await row('freight.measurement.basis', c.measurement_basis_id) || {}).name || '').toLowerCase();
      const key = /weight/.test(basis) ? 'chargeable_kg' : /volume|w\/m|chargeable/.test(basis) ? (mr.mode_type === 'air' ? 'chargeable_kg' : 'chargeable_volume') : /container|teu/.test(basis) ? 'teu_total' : null;
      const w = houses.map((h) => (key ? n(h[key]) : 1));
      const total = w.reduce((s, x) => s + x, 0);
      const old = await rows(HR, { master_shipment_revenue_charge_id: String(c.id) });
      if (old.some((o) => o.status && o.status !== 'no')) throw err(422, 'Some house revenue lines of this charge are already invoiced.');
      if (old.length) await orm().unlink(HR, old.map((o) => o.id), ctx);
      const tc = r2(n(c.total_currency_amount) || n(c.quantity) * n(c.amount_rate));
      let left = tc;
      for (const [i, h] of houses.entries()) {
        const part = i === houses.length - 1 ? left : r2(tc * (total ? w[i] / total : 1 / houses.length));
        left = r2(left - part);
        await orm().create(HR, only(HR, {
          house_shipment_id: h.id, master_shipment_id: mr.id, master_shipment_revenue_charge_id: c.id, product_id: S(c.product_id), charge_description: c.charge_description, partner_id: S(h.client_id) || S(c.partner_id),
          measurement_basis_id: S(c.measurement_basis_id), quantity: 1, amount_rate: part, amount_currency_id: S(c.amount_currency_id), amount_conversion_rate: c.amount_conversion_rate, tax_ids: [[6, 0, list(c.tax_ids)]], status: 'no',
        }), ctx);
      }
      await save('master.shipment.charge.revenue', c.id, { status: 'adjusted' });
    }
    return true;
  });
}

// ── Quote tools ──────────────────────────────────────────────────────────────
const quoteLines = (qid) => rows(QL, { quotation_id: String(qid) });
if (own(QM)) {
  // Revise Quote (expired / rejected / cancelled): a new draft copy with its
  // charges, cargo and routing.
  button(QM, 'action_create_revised_quote', async (ids, kw, ctx) => {
    const q = need(await row(QM, ids[0]), 'Quote');
    if (!['expire', 'reject', 'cancel'].includes(q.state)) throw err(422, 'Only an expired, rejected or cancelled quote can be revised.');
    // As on the instance: the next quote number, linked to the quote it
    // replaces through cancelled_quote_id (its "Revised In" list).
    const vals = { ...sameFields(QM, QM, q), state: 'draft', name: '/', date: orm().today(), cancelled_quote_id: q.id, original_quote_id: false };
    for (const k of ['quote_expiry_date']) delete vals[k];
    // Its charge, cargo, container and routing lines come along.
    const KIDS = [QL, 'shipment.quote.cargo.lines', 'shipment.quote.container.lines', 'freight.quote.route'];
    for (const [f, def] of Object.entries(F(QM))) {
      if (def.type !== 'one2many' || !KIDS.includes(def.relation) || !def.relation_field || !own(def.relation)) continue;
      vals[f] = (await rows(def.relation, { [def.relation_field]: String(q.id) })).map((x) => { const v = sameFields(def.relation, def.relation, x); delete v[def.relation_field]; return [0, 0, v]; });
    }
    const nid = await orm().create(QM, only(QM, vals), ctx);
    return act(QM, nid, { name: 'Revised Quote' });
  });
  // Convert To Service Job (quotes for a job): a service job with the charges.
  if (own('freight.service.job')) {
    button(QM, 'action_create_service_job', async (ids, kw, ctx) => {
      const SJ = 'freight.service.job';
      const q = need(await row(QM, ids[0]), 'Quote');
      if (q.state !== 'accept') throw err(422, 'Convert To Service Job is only possible on an accepted quote.');
      if (q.shipment_count === 'single' && (await rows(SJ, { service_job_quote_id: String(q.id) })).some((j) => j.state !== 'cancelled')) throw err(422, 'This quote is already converted to a service job.');
      const lines = await quoteLines(q.id);
      const base = (l) => ({ quote_line_id: l.id, product_id: S(l.product_id), charge_description: l.service_name, quantity: l.quantity, measurement_basis_id: S(l.measurement_basis_id), status: 'no' });
      const vals = {
        ...await orm().defaultGet(SJ, null, ctx), ...sameFields(QM, SJ, q), service_job_quote_id: q.id, service_job_type_id: S(q.service_job_type_id) && Number(q.service_job_type_id), date: orm().today(), state: 'created',
        revenue_charge_ids: lines.filter((l) => n(l.sell_amount_rate)).map((l) => [0, 0, only('service.job.charge.revenue', { ...base(l), amount_currency_id: S(l.sell_currency_id), amount_conversion_rate: l.sell_conversion_rate, amount_rate: l.sell_amount_rate, partner_id: S(l.debtor_partner_id) || S(q.client_id), tax_ids: [[6, 0, list(l.tax_ids)]] })]),
        cost_charge_ids: lines.filter((l) => n(l.cost_amount_rate)).map((l) => [0, 0, only('service.job.charge.cost', { ...base(l), amount_currency_id: S(l.cost_currency_id), amount_conversion_rate: l.cost_conversion_rate, amount_rate: l.cost_amount_rate, partner_id: S(l.creditor_partner_id), tax_ids: [[6, 0, list(l.supplier_tax_ids)]] })]),
      };
      const id = await orm().create(SJ, only(SJ, vals), ctx);
      return act(SJ, id, { name: 'Service Job' });
    });
    button('freight.service.job', 'action_shipment_sevice_quote', async (ids) => {
      const j = need(await row('freight.service.job', ids[0]), 'Service job');
      if (!S(j.service_job_quote_id)) throw err(422, 'This service job was not created from a quote.');
      return act(QM, Number(j.service_job_quote_id), { name: 'Quote' });
    });
  }
  button(QM, 'action_remove_all_services', async (ids, kw, ctx) => {
    const ls = await quoteLines(ids[0]);
    if (ls.length) await orm().unlink(QL, ls.map((l) => l.id), ctx);
    return true;
  });
  // Group Similar Charges: lines with the same charge, basis, currencies,
  // rates and parties become one line with the quantities added up.
  const groupLines = async (m2, link, id, keyOf, qtyField, ctx) => {
    const ls = await rows(m2, { [link]: String(id) });
    const seen = new Map();
    const drop = [];
    for (const l of ls) {
      const key = keyOf(l);
      if (!seen.has(key)) { seen.set(key, l); continue; }
      const keep = seen.get(key);
      keep[qtyField] = n(keep[qtyField]) + n(l[qtyField]);
      await orm().write(m2, [keep.id], { [qtyField]: keep[qtyField] }, ctx);
      drop.push(l.id);
    }
    if (drop.length) await orm().unlink(m2, drop, ctx);
    return notify(drop.length ? `${drop.length} line(s) merged into similar charges.` : 'No similar charges to group.');
  };
  button(QM, 'action_group_similar_charges', (ids, kw, ctx) => groupLines(QL, 'quotation_id', ids[0], (l) => [l.product_id, l.measurement_basis_id, l.container_type_id, l.sell_currency_id, l.sell_amount_rate, l.cost_currency_id, l.cost_amount_rate, l.debtor_partner_id, l.creditor_partner_id, JSON.stringify(list(l.tax_ids)), JSON.stringify(list(l.supplier_tax_ids))].map(String).join('|'), 'quantity', ctx));
  if (own('pro.forma.invoice.line')) {
    button('pro.forma.invoice', 'action_group_similar_charges', (ids, kw, ctx) => groupLines('pro.forma.invoice.line', 'pro_forma_invoice_id', ids[0], (l) => [l.product_id, l.price_unit, l.currency_id, JSON.stringify(list(l.tax_ids)), l.house_shipment_charge_revenue_id ? '' : l.name].map(String).join('|'), 'quantity', ctx));
  }
  // Quote Currency (multimodal): pick the currency the quote is shown in.
  button(QM, 'action_set_quote_currency', async (ids) => {
    const curs = await M('res.currency').findAll({ where: { active: { [Op.not]: false } }, order: [['name', 'ASC']], raw: true });
    return input('Quote Currency', 'cf_set_quote_currency', { kind: 'select', label: 'Currency', options: curs.map((c) => [c.id, c.name]) });
  });
  button(QM, 'cf_set_quote_currency', async (ids, kw, ctx) => {
    const q = need(await row(QM, ids[0]), 'Quote');
    const rate = await rateOf(kw.value, S(q.company_id));
    if (!rate) throw err(422, 'No exchange rate for that currency in this company.');
    const off = (await quoteLines(q.id)).filter((l) => S(l.sell_currency_id) === S(kw.value) && n(l.sell_conversion_rate) && Math.abs(n(l.sell_conversion_rate) - rate) > 0.0001);
    await orm().write(QM, ids, only(QM, { quote_currency_id: Number(kw.value), quote_exchange_rate: rate, estimated_total_quote_currency_revenue: r2(n(q.estimated_total_revenue || q.estimated_revenue) / rate) }), ctx);
    return off.length ? notify(`Quote currency set. ${off.length} charge(s) in this currency use another exchange rate than ${rate}: check them before printing.`) : true;
  });
  button(QM, 'action_rate_request_summary', async (ids) => ({ type: 'ir.actions.act_window', name: 'Rate Requests', res_model: 'rate.request', views: [[false, 'list'], [false, 'form']], domain: [['quote_id', '=', ids[0]]], context: { default_quote_id: ids[0] } }));
  // Import Sailing Schedule: link the schedules that run the quote's route.
  button(QM, 'action_import_sailing_schedule', async (ids) => {
    const q = need(await row(QM, ids[0]), 'Quote');
    const dom = [['transport_mode_type', '=', 'sea']];
    if (S(q.port_of_loading_id)) dom.push(['origin_port_id', '=', Number(q.port_of_loading_id)]);
    if (S(q.port_of_discharge_id)) dom.push(['destination_port_id', '=', Number(q.port_of_discharge_id)]);
    return input('Import Sailing Schedule', 'cf_link_schedules', { kind: 'records', model: 'freight.schedule', domain: dom, label: 'Sailing schedules' });
  });
  button(QM, 'cf_link_schedules', async (ids, kw, ctx) => {
    const pick = (Array.isArray(kw.value) ? kw.value : []).map(Number).filter(Boolean);
    if (!pick.length) throw err(422, 'Choose at least one schedule.');
    const q = await row(QM, ids[0]);
    return orm().write(QM, ids, { schedule_ids: [[6, 0, [...new Set([...list(q.schedule_ids).map(Number), ...pick])]]] }, ctx);
  });
  button(QM, 'action_open_download_template_wizard', async (ids) => {
    const q = need(await row(QM, ids[0]), 'Quote');
    const cols = ['Charge', 'Description', 'Measurement Basis', 'Quantity', 'Cost Currency', 'Cost Rate', 'Vendor', 'Sell Currency', 'Sell Rate', 'Customer'];
    const body = [];
    for (const l of await quoteLines(q.id)) {
      body.push([await nameOf('product.product', l.product_id), l.service_name || '', await nameOf('freight.measurement.basis', l.measurement_basis_id), n(l.quantity), await nameOf('res.currency', l.cost_currency_id), n(l.cost_amount_rate), await nameOf('res.partner', l.creditor_partner_id), await nameOf('res.currency', l.sell_currency_id), n(l.sell_amount_rate), await nameOf('res.partner', l.debtor_partner_id)]);
    }
    return download(`Quote_Charges_${q.name || q.id}.xlsx`, XLSX_MIME, sheet('Charges', cols, body));
  });
  // Fetch Buy / Sell Tariff, Fetch Charge Master (Buy & Sell): the active
  // tariffs that fit the quote (mode, cargo type, shipment type, ports,
  // customer / carrier when the tariff names one) become quote lines; a
  // charge already on the quote gets the tariff rate instead of a new line.
  const fits = (t, q, pairs) => pairs.every(([a, b]) => !S(t[a]) || !S(q[b]) || S(t[a]) === S(q[b]));
  const listOf = (v) => (Array.isArray(v) ? v : (typeof v === 'string' && v ? JSON.parse(v) : []));
  /** Containers of a quote, or of a job passed as one, by type. */
  const boxesOf = async (q) => {
    const src = q.is_job ? (await rows(q.is_job === MM ? 'freight.master.shipment.package' : 'freight.house.shipment.package', { shipment_id: String(q.id), package_mode: 'container' })).map((b) => [S(b.container_type_id), n(b.quantity) || 1])
      : (await rows('shipment.quote.container.lines', { quotation_id: String(q.id) })).map((b) => [S(b.container_type_id), n(b.count) || 1]);
    const by = new Map();
    for (const [type, count] of src) if (type) by.set(type, (by.get(type) || 0) + count);
    return [...by].map(([type, count]) => ({ type, count }));
  };
  const tariffRows = async (kind, q) => {
    const TM = `tariff.${kind}`;
    const TL = `tariff.${kind}.line`;
    if (!own(TM) || !own(TL)) return [];
    const pairs = [['transport_mode_id', 'transport_mode_id'], ['cargo_type_id', 'cargo_type_id'], ['shipment_type_id', 'shipment_type_id'], ['origin_port_id', 'port_of_loading_id'], ['destination_port_id', 'port_of_discharge_id'], ['carrier_id', 'carrier_id'], ...(kind === 'sell' ? [['customer_id', 'client_id']] : [])];
    const today = orm().today();
    const out = [];
    const kg = n(q.chargeable_kg) || Math.max(n(q.gross_weight_unit), n(q.weight_volume_unit));
    const boxes = await boxesOf(q);
    for (const t of (await rows(TM, {})).filter((x) => x.active !== false && fits(x, q, pairs))) {
      for (const l of await rows(TL, { [`${kind}_tariff_id`]: String(t.id) })) {
        if (l.active === false || l.is_active_charge === false) continue;
        if ((l.date_from && day(l.date_from) > today) || (l.date_to && day(l.date_to) < today)) continue;
        // A weight band applies when the job's chargeable weight falls in it, and
        // is priced per kg; without a band the line applies as before.
        const banded = n(l.slab_start_value) || n(l.slab_end_value);
        if (banded && !(kg && kg >= n(l.slab_start_value) && (!n(l.slab_end_value) || kg < n(l.slab_end_value)))) continue;
        const quantity = banded ? kg : 1;
        const low = n(l.min_charge) && quantity * n(l.unit_price) < n(l.min_charge);
        const priced = { ...l, quantity: low ? 1 : quantity, unit_price: low ? n(l.min_charge) : l.unit_price, banded: !!banded || !!low };
        const types = listOf(l.container_type_ids).map(String);
        if (!types.length) out.push({ t, l: priced });
        else for (const b of boxes) if (types.includes(b.type)) out.push({ t, l: { ...priced, container_type_id: b.type, quantity: b.count, banded: true } });
      }
    }
    return out;
  };
  button(QM, 'action_tariff_services_wizard', async (ids, kw, ctx) => {
    const q = need(await row(QM, ids[0]), 'Quote');
    if (!['draft', 'renegotiate'].includes(q.state)) throw err(422, 'Charges can only be fetched on a draft quote.');
    const type = (ctx && ctx.tariff_type) || 'charge_master';
    const kinds = type === 'buy_tariff' ? ['buy'] : type === 'sell_tariff' ? ['sell'] : ['buy', 'sell'];
    const lines = await quoteLines(q.id);
    let added = 0;
    let updated = 0;
    for (const kind of kinds) {
      for (const { t, l } of await tariffRows(kind, q)) {
        const prod = S(l.charge_type_id);
        if (!prod) continue;
        const cur = S(l.currency_id) || S(t.currency_id);
        const rate = (await rateOf(cur, S(q.company_id))) || 1;
        const side = kind === 'sell'
          ? { sell_currency_id: cur && Number(cur), sell_amount_rate: n(l.unit_price), sell_conversion_rate: rate, debtor_partner_id: S(q.client_id) && Number(q.client_id) }
          : { cost_currency_id: cur && Number(cur), cost_amount_rate: n(l.unit_price), cost_conversion_rate: rate, creditor_partner_id: S(t.vendor_id) && Number(t.vendor_id) };
        const same = lines.find((x) => S(x.product_id) === prod && S(x.measurement_basis_id) === S(l.measurement_basis_id) && (!S(l.container_type_id) || S(x.container_type_id) === S(l.container_type_id)));
        if (l.banded) side.quantity = l.quantity;
        if (same) { await orm().write(QL, [same.id], only(QL, side), ctx); Object.assign(same, side); updated += 1; continue; }
        const vals = only(QL, { quotation_id: q.id, product_id: Number(prod), service_name: await nameOf('product.product', prod), quantity: 1, measurement_basis_id: S(l.measurement_basis_id) && Number(l.measurement_basis_id), container_type_id: S(l.container_type_id) && Number(l.container_type_id), ...side });
        const nid = await D.addCharge(QL, vals, ctx);
        lines.push({ id: nid, ...vals, product_id: prod, measurement_basis_id: S(l.measurement_basis_id), container_type_id: S(l.container_type_id) });
        added += 1;
      }
    }
    if (!added && !updated) throw err(422, `No active ${kinds.join(' / ')} tariff fits this quote (transport mode, cargo type, shipment type, ports${kinds.includes('sell') ? ', customer' : ''}).`);
    return notify(`${added} charge(s) added, ${updated} updated from the ${kinds.join(' and ')} tariffs.`);
  });

  // ── Charge list buttons (list js_class shipment_charge_additional_button /
  // service_job_charge_additional_button). The instance calls them on the
  // charge model with the list's job (the action's active_id) as argument.
  const SJM = 'freight.service.job';
  const CHARGE_LISTS = {
    'house.shipment.charge.revenue': { job: HM, link: 'house_shipment_id', side: 'revenue' },
    'house.shipment.charge.cost': { job: HM, link: 'house_shipment_id', side: 'cost' },
    'master.shipment.charge.revenue': { job: MM, link: 'master_shipment_id', side: 'revenue' },
    'master.shipment.charge.cost': { job: MM, link: 'master_shipment_id', side: 'cost' },
    'service.job.charge.revenue': { job: SJM, link: 'service_job_id', side: 'revenue' },
    'service.job.charge.cost': { job: SJM, link: 'service_job_id', side: 'cost' },
  };
  const partnerByName = async (name) => {
    const s = String(name || '').trim();
    if (!s) return null;
    const found = await orm().nameSearch('res.partner', s, [], 'ilike', 5);
    const exact = found.find(([, nm]) => String(nm).toLowerCase() === s.toLowerCase()) || found[0];
    return exact ? exact[0] : null;
  };
  for (const [cm, c] of Object.entries(CHARGE_LISTS)) {
    if (!own(cm) || !own(c.job)) continue;
    const rev = c.side === 'revenue';
    const party = rev ? 'Customer' : 'Vendor';
    const COLS = ['Charge', 'Description', 'Measurement Basis', 'Quantity', 'Currency', 'Rate', party];
    const jobOf = async (ids, ctx) => need(await row(c.job, ids[0] || (ctx && ctx.active_id)), 'Job');
    const jobName = (j) => j.booking_nomination_no || j.name || j.id;
    const lineVals = async (j, v) => {
      const cur = S(v.amount_currency_id);
      return only(cm, { [c.link]: j.id, status: 'no', quantity: 1, ...v, amount_conversion_rate: v.amount_conversion_rate || (cur && (await rateOf(cur, S(j.company_id)))) || 1 });
    };
    // Fetch From Quote (house / service job): the quote's charges of this
    // side that the job does not have yet (by charge).
    if (c.job !== MM) {
      button(cm, rev ? 'update_revenue_charge_ids' : 'update_cost_charge_ids', async (ids, kw, ctx) => {
        const j = await jobOf(ids, ctx);
        const q = await row(QM, c.job === HM ? j.shipment_quote_id : j.service_job_quote_id);
        if (!q) throw err(422, c.job === HM ? 'This job was not booked from a quote.' : 'This service job was not created from a quote.');
        const got = new Set((await rows(cm, { [c.link]: String(j.id) })).map((x) => S(x.product_id)));
        let added = 0;
        if (c.job === HM) {
          // The same lines Convert To Shipment makes.
          const v = await D.quoteHouseVals(q, ctx);
          const add = (v[rev ? 'revenue_charge_ids' : 'cost_charge_ids'] || []).filter(([, , x]) => !got.has(S(x.product_id)));
          if (add.length) await orm().write(HM, [j.id], { [rev ? 'revenue_charge_ids' : 'cost_charge_ids']: add }, ctx);
          added = add.length;
        } else {
          for (const l of await quoteLines(q.id)) {
            if (!n(rev ? l.sell_amount_rate : l.cost_amount_rate) || got.has(S(l.product_id))) continue;
            await orm().create(cm, await lineVals(j, {
              quote_line_id: l.id, product_id: S(l.product_id), charge_description: l.service_name, quantity: l.quantity, measurement_basis_id: S(l.measurement_basis_id),
              ...(rev ? { amount_currency_id: S(l.sell_currency_id), amount_conversion_rate: l.sell_conversion_rate, amount_rate: l.sell_amount_rate, partner_id: S(l.debtor_partner_id) || S(q.client_id), tax_ids: [[6, 0, list(l.tax_ids)]] }
                : { amount_currency_id: S(l.cost_currency_id), amount_conversion_rate: l.cost_conversion_rate, amount_rate: l.cost_amount_rate, partner_id: S(l.creditor_partner_id), tax_ids: [[6, 0, list(l.supplier_tax_ids)]] }),
            }), ctx);
            got.add(S(l.product_id));
            added += 1;
          }
        }
        return notify(added ? `${added} ${c.side} charge(s) fetched from quote ${q.name}.` : `The job already has every ${c.side} charge of quote ${q.name}.`);
      });
    }
    // Download Charges (Excel) / Upload Charges (Excel): the same columns both ways.
    button(cm, 'action_charges_download', async (ids, kw, ctx) => {
      const j = await jobOf(ids, ctx);
      const body = [];
      for (const x of await rows(cm, { [c.link]: String(j.id) })) {
        body.push([await nameOf('product.product', x.product_id), x.charge_description || '', await nameOf('freight.measurement.basis', x.measurement_basis_id), n(x.quantity), await nameOf('res.currency', x.amount_currency_id), n(x.amount_rate), await nameOf('res.partner', x.partner_id)]);
      }
      return download(`${rev ? 'Revenue' : 'Cost'}_Charges_${jobName(j)}.xlsx`, XLSX_MIME, sheet('Charges', COLS, body));
    });
    button(cm, 'action_charges_upload', async (ids, kw, ctx) => {
      await jobOf(ids, ctx);
      return input('Upload Charges (Excel)', 'cf_charges_upload', { kind: 'file', accept: '.xlsx', label: `Charges file (.xlsx with the columns ${COLS.join(', ')})` });
    });
    button(cm, 'cf_charges_upload', async (ids, kw, ctx) => {
      const j = await jobOf(ids, ctx);
      let data;
      try { data = readSheet(kw.value); } catch (e) { throw err(422, 'The file could not be read: upload an .xlsx file made with Download Charges (Excel).'); }
      let made = 0;
      const bad = [];
      for (const [i, x] of data.entries()) {
        const ln = i + 2;
        if (!String(x.Charge || '').trim()) continue;
        const p = await byName('product.product', x.Charge);
        if (!p) { bad.push(`row ${ln}: unknown charge "${x.Charge}"`); continue; }
        const mb = await byName('freight.measurement.basis', x['Measurement Basis']) || ((await basisOf(p.id)) ? { id: await basisOf(p.id) } : null);
        const cur = await byName('res.currency', x.Currency) || (S(j.currency_id) ? { id: j.currency_id } : null);
        const who = await partnerByName(x[party]);
        if (String(x[party] || '').trim() && !who) { bad.push(`row ${ln}: unknown ${party.toLowerCase()} "${x[party]}"`); continue; }
        try {
          await orm().create(cm, await lineVals(j, {
            product_id: p.id, charge_description: String(x.Description || '').trim() || await nameOf('product.product', p.id), measurement_basis_id: mb && mb.id, quantity: n(x.Quantity) || 1,
            amount_currency_id: cur && cur.id, amount_rate: n(x.Rate), partner_id: who || (rev ? S(j.client_id) : undefined),
          }), ctx);
          made += 1;
        } catch (e) { bad.push(`row ${ln}: ${e.message}`); }
      }
      return notify(`${made} charge(s) imported.${bad.length ? ` Skipped: ${bad.slice(0, 5).join('; ')}${bad.length > 5 ? '…' : ''}` : ''}`);
    });
    // Fetch Buy / Sell Tariff: the side's active tariffs that fit the job;
    // a charge already on the job gets the tariff rate. Fetch from
    // Charge-Master: pick charges from the charge master (rate to fill in).
    button(cm, 'action_tariff_services_wizard', async (ids, kw, ctx) => {
      const j = await jobOf(ids, ctx);
      if ((ctx && ctx.tariff_type) === 'charge_master') {
        return input('Fetch from Charge-Master', 'cf_add_master_charges', { kind: 'records', model: 'product.product', domain: [], label: 'Charges' });
      }
      const kind = rev ? 'sell' : 'buy';
      const asQuote = { ...j, port_of_loading_id: j.origin_port_un_location_id, port_of_discharge_id: j.destination_port_un_location_id, carrier_id: j.shipping_line_id, is_job: c.job };
      const have = await rows(cm, { [c.link]: String(j.id) });
      let added = 0;
      let updated = 0;
      for (const { t, l } of await tariffRows(kind, asQuote)) {
        const prod = S(l.charge_type_id);
        if (!prod) continue;
        const cur = S(l.currency_id) || S(t.currency_id);
        const side = { amount_currency_id: cur, amount_rate: n(l.unit_price), amount_conversion_rate: (cur && (await rateOf(cur, S(j.company_id)))) || 1 };
        if (l.banded) side.quantity = l.quantity;
        const same = have.find((x) => S(x.product_id) === prod && S(x.measurement_basis_id) === S(l.measurement_basis_id) && (!S(l.container_type_id) || !S(x.container_type_id) || S(x.container_type_id) === S(l.container_type_id)));
        if (same) { await orm().write(cm, [same.id], only(cm, side), ctx); updated += 1; continue; }
        const vals = await lineVals(j, { product_id: prod, charge_description: await nameOf('product.product', prod), measurement_basis_id: S(l.measurement_basis_id), ...(S(l.container_type_id) ? { container_type_id: S(l.container_type_id) } : {}), ...side, partner_id: rev ? S(j.client_id) : S(t.vendor_id) });
        await orm().create(cm, vals, ctx);
        have.push({ ...vals, product_id: prod, measurement_basis_id: S(l.measurement_basis_id) });
        added += 1;
      }
      if (!added && !updated) throw err(422, `No active ${kind} tariff fits this job (transport mode, cargo type, shipment type, ports${rev ? ', customer' : ''}).`);
      return notify(`${added} charge(s) added, ${updated} updated from the ${kind} tariffs.`);
    });
    button(cm, 'cf_add_master_charges', async (ids, kw, ctx) => {
      const j = await jobOf(ids, ctx);
      const pick = (Array.isArray(kw.value) ? kw.value : []).map(Number).filter(Boolean);
      if (!pick.length) throw err(422, 'Choose at least one charge.');
      const cur = S(j.currency_id) || S((await row('res.company', j.company_id) || {}).currency_id);
      let made = 0;
      for (const pid of pick) {
        const p = await row('product.product', pid);
        if (!p) continue;
        await orm().create(cm, await lineVals(j, { product_id: p.id, charge_description: await nameOf('product.product', p.id), measurement_basis_id: await basisOf(p.id), amount_currency_id: cur, amount_rate: 0, partner_id: rev ? S(j.client_id) : undefined }), ctx);
        made += 1;
      }
      return notify(`${made} charge(s) added from the charge master: fill in their rates.`);
    });
  }
  // Vendor Bill Request (house cost charges): one request per vendor for the
  // selected charges, opened for the operator.
  if (own('vendor.invoice.request') && own('house.shipment.charge.cost')) {
    const VR = 'vendor.invoice.request';
    button('house.shipment.charge.cost', 'action_vendor_invoice_request_from_charges', async (ids, kw, ctx) => {
      const cs = await rows('house.shipment.charge.cost', { id: { [Op.in]: (ids || []).map(String) } });
      if (!cs.length) throw err(422, 'Select the cost charges to request a vendor bill for.');
      const hs = [...new Set(cs.map((x) => S(x.house_shipment_id)))];
      if (hs.length > 1) throw err(422, 'Select cost charges of one house shipment.');
      const noVendor = cs.filter((x) => !S(x.partner_id));
      if (noVendor.length) throw err(422, `Set the vendor on: ${noVendor.map((x) => x.charge_description || x.id).join(', ')}.`);
      const open = new Set();
      for (const r of await rows(VR, { house_shipment_id: hs[0] })) if (r.status !== 'rejected') for (const cid of list(r.charge_ids)) open.add(String(cid));
      const dup = cs.filter((x) => open.has(String(x.id)));
      if (dup.length) throw err(422, `A vendor bill is already requested for: ${dup.map((x) => x.charge_description || x.id).join(', ')}.`);
      const h = await row(HM, hs[0]);
      const byVendor = new Map();
      for (const x of cs) byVendor.set(S(x.partner_id), [...(byVendor.get(S(x.partner_id)) || []), x]);
      const made = [];
      for (const [v, xs] of byVendor) {
        const [p] = await require('./partner').read([/^\d+$/.test(v) ? Number(v) : v], ['email']);
        made.push(await orm().create(VR, only(VR, {
          agent_id: v, house_shipment_id: Number(hs[0]), charge_ids: [[6, 0, xs.map((x) => x.id)]], status: 'pending', request_date: orm().today(),
          company_id: h && S(h.company_id), currency_id: S(xs[0].amount_currency_id), email: (p && p.email) || false,
        }), ctx));
      }
      return made.length === 1 ? act(VR, made[0], { name: 'Vendor Bill Request' })
        : { type: 'ir.actions.act_window', name: 'Vendor Bill Requests', res_model: VR, views: [[false, 'list'], [false, 'form']], domain: [['id', 'in', made]] };
    });
  }
}
if (own(QL)) {
  button(QL, 'action_open_duplicate_charge_wizard', async (ids, kw, ctx) => {
    for (const l of await rows(QL, { id: { [Op.in]: ids.map(String) } })) await orm().create(QL, only(QL, { ...sameFields(QL, QL, l), quotation_id: Number(l.quotation_id) }), ctx);
    return true;
  });
}

// ── Tariffs: Fetch Charge Master, Remove All, charges template ───────────────
for (const kind of ['sell', 'buy']) {
  const TM = `tariff.${kind}`;
  const TL = `tariff.${kind}.line`;
  if (!own(TM) || !own(TL)) continue;
  const link = `${kind}_tariff_id`;
  // Every charge product of the tariff's mode not on it yet, rate 0 to fill in.
  button(TM, 'action_import_charges', async (ids, kw, ctx) => {
    const t = need(await row(TM, ids[0]), 'Tariff');
    const got = new Set((await rows(TL, { [link]: String(t.id) })).map((l) => S(l.charge_type_id)));
    // charge_type / measurement basis live on the product template.
    const tmpl = new Map((await M('product.template').findAll({ where: { charge_type: { [Op.ne]: null }, active: { [Op.not]: false } }, raw: true })).map((x) => [String(x.id), x]));
    const prods = (await M('product.product').findAll({ where: { product_tmpl_id: { [Op.in]: [...tmpl.keys()] }, active: { [Op.not]: false } }, raw: true })).filter((p) => !got.has(String(p.id)));
    for (const p of prods) await orm().create(TL, only(TL, { [link]: t.id, charge_type_id: p.id, unit_price: 0, currency_id: S(t.currency_id) && Number(t.currency_id), measurement_basis_id: S(tmpl.get(String(p.product_tmpl_id)).measurement_basis_id) && Number(tmpl.get(String(p.product_tmpl_id)).measurement_basis_id), transport_mode_id: S(t.transport_mode_id) && Number(t.transport_mode_id), is_active_charge: true }), ctx);
    return notify(`${prods.length} charge(s) added from the charge master.`);
  });
  button(TM, 'action_remove_charges', async (ids, kw, ctx) => {
    const ls = await rows(TL, { [link]: String(ids[0]) });
    if (ls.length) await orm().unlink(TL, ls.map((l) => l.id), ctx);
    return true;
  });
  button(TM, 'action_excel_download_charges_template', async (ids) => {
    const t = need(await row(TM, ids[0]), 'Tariff');
    const body = [];
    for (const l of await rows(TL, { [link]: String(t.id) })) body.push([await nameOf('product.product', l.charge_type_id), await nameOf('freight.measurement.basis', l.measurement_basis_id), await nameOf('res.currency', l.currency_id), n(l.unit_price), day(l.date_from), day(l.date_to), n(l.slab_start_value), n(l.slab_end_value)]);
    return download(`${kind === 'sell' ? 'Sell' : 'Buy'}_Tariff_Charges.xlsx`, XLSX_MIME, sheet('Charges', ['Charge', 'Measurement Basis', 'Currency', 'Unit Price', 'Date From', 'Date To', 'Slab Start', 'Slab End'], body));
  });
  button(TM, 'download_error_message_file', async (ids) => {
    const t = need(await row(TM, ids[0]), 'Tariff');
    const text = String(t.import_error_message || '').replace(/<[^>]+>/g, '\n').replace(/\n+/g, '\n').trim();
    if (!text) throw err(422, 'There are no import errors on this tariff.');
    return download('Tariff_Import_Errors.txt', 'text/plain', Buffer.from(text).toString('base64'));
  });
}

// ── Previews (PDF): quote, pro-forma, invoice, payment receipt ───────────────
const preview = async (model, id, prefer) => {
  const print = require('./print');
  const ts = print.templatesFor(model);
  const t = ts.find((x) => prefer && prefer.test(x.name)) || ts[0];
  if (t) {
    const { name, pdf } = await print.renderPdf(t.id, id, {});
    return download(`${name.replace(/[^\w.-]+/g, '_')}.pdf`, 'application/pdf', pdf.toString('base64'));
  }
  return null;
};
if (own(QM)) button(QM, 'preview_shipment_quote', async (ids) => (await preview(QM, ids[0], /^Quotation \(MRT\)$/i)) || (() => { throw err(422, 'No quotation layout is loaded.'); })());
if (own('pro.forma.invoice')) {
  button('pro.forma.invoice', 'preview_pro_forma_invoice', async (ids) => {
    const got = await preview('pro.forma.invoice', ids[0]);
    if (got) return got;
    const p = need(await row('pro.forma.invoice', ids[0]), 'Pro-forma invoice');
    const cur = await nameOf('res.currency', p.currency_id);
    const body = [];
    for (const l of await rows('pro.forma.invoice.line', { pro_forma_invoice_id: String(p.id) })) body.push([l.name || await nameOf('product.product', l.product_id), n(l.quantity), n(l.price_unit).toFixed(2), n(l.price_subtotal).toFixed(2), n(l.price_tax).toFixed(2)]);
    body.push(['', '', '', '', ''], ['Untaxed', '', '', n(p.amount_untaxed).toFixed(2), ''], ['Tax', '', '', '', n(p.amount_tax).toFixed(2)], [`Total ${cur}`, '', '', n(p.amount_total).toFixed(2), '']);
    const head = `PRO-FORMA INVOICE ${p.name || ''}   Customer: ${await nameOf('res.partner', p.partner_id)}   Job: ${await nameOf(HM, p.house_shipment_id)}`;
    return download(`Pro_Forma_${p.name || p.id}.pdf`, 'application/pdf', pdfTable(['Charge', 'Qty', 'Unit Price', 'Subtotal', 'Tax'], body, head));
  });
}
if (own('account.move')) {
  button('account.move', 'preview_invoice', async (ids) => (await preview('account.move', ids[0], /invoice/i)) || (() => { throw err(422, 'No invoice layout is loaded.'); })());
  button('account.move', 'button_set_checked', async (ids, kw, ctx) => (F('account.move').to_check ? orm().write('account.move', ids, { to_check: false }, ctx) : true));
  button('account.move', 'action_print_payment_receipt', async (ids) => {
    const mv = need(await row('account.move', ids[0]), 'Entry');
    const pay = own('account.payment') ? (await rows('account.payment', { move_id: String(mv.id) }))[0] : null;
    if (pay) { const got = await preview('account.payment', pay.id, /receipt/i); if (got) return got; }
    const body = [['Number', mv.name || ''], ['Date', day(mv.date)], ['Partner', await nameOf('res.partner', mv.partner_id)], ['Amount', `${n(pay ? pay.amount : mv.amount_total).toFixed(2)} ${await nameOf('res.currency', mv.currency_id)}`], ['Memo', mv.ref || (pay && pay.ref) || '']];
    return download(`Payment_Receipt_${String(mv.name || mv.id).replace(/\W+/g, '_')}.pdf`, 'application/pdf', pdfTable(['Payment Receipt', ''], body, 'PAYMENT RECEIPT'));
  });
  // Add/Update Charges: the job's charges not invoiced yet, onto this draft.
  for (const [b, jobField, jm] of [['add_charges_from_house_shipment', 'charge_house_shipment_ids', HM], ['add_charges_from_master_shipment', 'charge_master_shipment_ids', MM]]) {
    button('account.move', b, async (ids, kw, ctx) => {
      const mv = need(await row('account.move', ids[0]), 'Invoice');
      if (mv.state !== 'draft') throw err(422, 'Charges can only be added to a draft invoice or bill.');
      const sale = /^out_/.test(mv.move_type);
      const jobs = list(mv[jobField]).map(Number);
      if (!jobs.length) throw err(422, `Choose the ${jm === HM ? 'house' : 'master'} shipment(s) in "${(F('account.move')[jobField] || {}).string || jobField}" first.`);
      const cm = jm === HM ? (sale ? 'house.shipment.charge.revenue' : 'house.shipment.charge.cost') : (sale ? 'master.shipment.charge.revenue' : 'master.shipment.charge.cost');
      const lf = { 'house.shipment.charge.revenue': 'house_shipment_charge_revenue_id', 'house.shipment.charge.cost': 'house_shipment_charge_cost_id', 'master.shipment.charge.cost': 'master_shipment_charge_cost_id', 'master.shipment.charge.revenue': 'master_shipment_charge_revenue_id' }[cm];
      const docF = jm === HM ? 'house_shipment_id' : 'master_shipment_id';
      if (!own(cm) || !F('account.move.line')[lf]) throw err(422, 'These charges cannot be invoiced from here.');
      const have = new Set((await rows('account.move.line', { move_id: String(mv.id) })).map((l) => S(l[lf])).filter(Boolean));
      const add = [];
      for (const c of await rows(cm, { [docF]: { [Op.in]: jobs.map(String) } })) {
        if (have.has(String(c.id)) || ['fully_invoiced', 'fully_billed'].includes(c.status)) continue;
        if (S(mv.partner_id) && S(c.partner_id) && S(c.partner_id) !== S(mv.partner_id)) continue;
        if (S(c.amount_currency_id) && S(mv.currency_id) && S(c.amount_currency_id) !== S(mv.currency_id)) continue;
        add.push([0, 0, only('account.move.line', { product_id: S(c.product_id) && Number(c.product_id), name: c.charge_description || '', quantity: n(c.quantity) || 1, price_unit: n(c.amount_rate), tax_ids: [[6, 0, list(c.tax_ids)]], currency_exchange_rate: n(c.amount_conversion_rate), [lf]: c.id, [docF]: Number(c[docF]) })]);
      }
      if (!add.length) throw err(422, 'No open charges of this partner and currency on the chosen shipment(s).');
      await orm().write('account.move', [mv.id], { invoice_line_ids: add }, ctx);
      return notify(`${add.length} charge(s) added.`);
    });
  }
}

// ── Documents: download, e-mail, history ─────────────────────────────────────
const DOCS = { 'freight.house.shipment.document': HM, 'freight.master.shipment.document': MM, 'freight.service.job.document': 'freight.service.job', 'freight.quote.document': QM };
for (const [dm, parent] of Object.entries(DOCS)) {
  if (!own(dm)) continue;
  const parentField = Object.entries(F(dm)).find(([, f]) => f.type === 'many2one' && f.relation === parent);
  button(dm, 'action_download_report', async (ids) => {
    const d = need(await row(dm, ids[0]), 'Document');
    if (!d.document_file) throw err(422, 'No file is attached to this document yet.');
    return download(d.document_file_name || `${d.name || 'document'}`, 'application/octet-stream', String(d.document_file).replace(/^data:[^,]*,/, ''));
  });
  button(dm, 'action_send_by_email', async (ids) => input('Send Document', 'cf_send_document', { kind: 'text', label: 'Send to (e-mail addresses, comma separated)' }));
  button(dm, 'cf_send_document', async (ids, kw, ctx) => {
    const to = String(kw.value || '').split(/[,;\s]+/).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
    if (!to.length) throw err(422, 'Enter at least one valid e-mail address.');
    if (!(await require('./mailer').ready())) throw err(422, require('./mailer').NOT_SET);
    const d = need(await row(dm, ids[0]), 'Document');
    await require('./mailer').send({ to: to.join(','), subject: d.name || 'Document', text: `Please find ${d.name || 'the document'} attached.`, attachments: d.document_file ? [{ filename: d.document_file_name || 'document', content: Buffer.from(String(d.document_file).replace(/^data:[^,]*,/, ''), 'base64') }] : [] });
    if (parentField && S(d[parentField[0]])) await require('./chatter').post(parent, [Number(d[parentField[0]])], { body: `Document "${d.name}" sent to ${to.join(', ')}` }, ctx);
    return notify(`Sent to ${to.join(', ')}.`);
  });
  button(dm, 'action_doc_version_history', async (ids) => {
    const d = need(await row(dm, ids[0]), 'Document');
    const dom = [];
    if (parentField && S(d[parentField[0]])) dom.push([parentField[0], '=', Number(d[parentField[0]])]);
    if (S(d.document_type_id)) dom.push(['document_type_id', '=', Number(d.document_type_id)]); else dom.push(['name', '=', d.name || '']);
    return { type: 'ir.actions.act_window', name: 'Document History', res_model: dm, views: [[false, 'list'], [false, 'form']], domain: dom };
  });
}
for (const m of ['freight.house.package.commodity', 'freight.master.package.commodity']) {
  if (own(m)) button(m, 'action_commodity_save', async () => ({ type: 'ir.actions.act_window_close' }));
}

// ── CRM: Change Status, Create Lead / Opportunity ────────────────────────────
for (const [m, stageModel] of [[OPP, 'crm.prospect.opportunity.stage'], ['crm.prospect.lead', 'crm.prospect.lead.stage']]) {
  if (!own(m) || !own(stageModel)) continue;
  button(m, 'action_change_status', async (ids) => {
    const r = await row(m, ids[0]);
    const st = await M(stageModel).findAll({ order: [['sequence', 'ASC'], ['id', 'ASC']], raw: true });
    return input('Change Status', 'cf_set_stage', { kind: 'select', label: 'Stage', options: st.filter((s) => !r || String(s.id) !== S(r.stage_id)).map((s) => [s.id, s.name]) });
  });
  button(m, 'cf_set_stage', async (ids, kw, ctx) => {
    if (!(await row(stageModel, kw.value))) throw err(422, 'Choose a stage.');
    return orm().write(m, ids, { stage_id: Number(kw.value) }, ctx);
  });
}
if (own('crm.prospect.lead') && own(OPP)) {
  button('crm.prospect.lead', 'action_create_opportunity', async (ids, kw, ctx) => {
    const l = need(await row('crm.prospect.lead', ids[0]), 'Lead');
    const ctxv = Object.fromEntries(Object.entries(sameFields('crm.prospect.lead', OPP, l)).filter(([k]) => !['company_id', 'user_id', 'stage_id'].includes(k)).map(([k, v]) => [`default_${k}`, v]));
    await save('crm.prospect.lead', l.id, { is_create_opportunity: true });
    return act(OPP, null, { name: 'Opportunity', context: { ...ctxv, default_lead_id: l.id, default_prospect_id: S(l.prospect_id) && Number(l.prospect_id), default_is_create_from_lead: true } });
  });
}
if (own('crm.prospect') && own('crm.prospect.lead')) {
  button('crm.prospect', 'action_create_lead', async (ids) => {
    const p = need(await row('crm.prospect', ids[0]), 'Prospect');
    const ctxv = Object.fromEntries(Object.entries(sameFields('crm.prospect', 'crm.prospect.lead', p)).filter(([k]) => !['company_id', 'user_id', 'stage_id'].includes(k)).map(([k, v]) => [`default_${k}`, v]));
    return act('crm.prospect.lead', null, { name: 'Lead', context: { ...ctxv, default_prospect_id: p.id } });
  });
}

// ── Settings / platform screens ──────────────────────────────────────────────
if (own('res.lang')) {
  button('res.lang', 'action_archive', async (ids) => {
    const langs = await M('res.lang').findAll({ where: { active: true }, raw: true });
    if (langs.filter((l) => !ids.includes(l.id)).length < 1) throw err(422, 'You cannot archive all the active languages.');
    if (langs.some((l) => ids.includes(l.id) && l.code === 'en_US')) throw err(422, 'You cannot archive the language in which Odoo was setup as it is used by automated processes.');
    await M('res.lang').update({ active: false }, { where: { id: { [Op.in]: ids } } });
    return true;
  });
}
if (own('resource.calendar') && M('resource.calendar').rawAttributes.two_weeks_calendar) {
  button('resource.calendar', 'switch_calendar_type', async (ids) => {
    for (const c of await M('resource.calendar').findAll({ where: { id: { [Op.in]: ids } }, raw: true })) await M('resource.calendar').update({ two_weeks_calendar: !c.two_weeks_calendar }, { where: { id: c.id } });
    return true;
  });
} else if (own('resource.calendar')) {
  button('resource.calendar', 'switch_calendar_type', async () => { throw err(422, 'Two-week calendars are not stored by this build.'); });
}
if (own('phone.blacklist')) {
  button('phone.blacklist', 'action_add', async (ids) => { await M('phone.blacklist').update({ active: true }, { where: { id: { [Op.in]: ids } } }); return true; });
  button('phone.blacklist', 'phone_action_blacklist_remove', async (ids) => { await M('phone.blacklist').update({ active: false }, { where: { id: { [Op.in]: ids } } }); return true; });
}
if (own('product.product')) {
  // Print Labels: one label per product (name, internal reference, barcode, price).
  button('product.product', 'action_open_label_layout', async (ids) => {
    const ps = await orm().read('product.product', ids, ['display_name', 'default_code', 'barcode', 'list_price', 'uom_id'].filter((k) => k === 'display_name' || F('product.product')[k]));
    return download('Product Labels.pdf', 'application/pdf', pdfTable(['Product', 'Reference', 'Barcode', 'Price', 'Unit'], ps.map((p) => [p.display_name, p.default_code || '', p.barcode || '', n(p.list_price).toFixed(2), Array.isArray(p.uom_id) ? p.uom_id[1] : '']), 'Product Labels'));
  });
  button('product.product', 'open_pricelist_rules', async (ids) => ({ type: 'ir.actions.act_window', id: 'm:product.pricelist.item', name: 'Price Rules', res_model: 'product.pricelist.item', domain: [['product_id', 'in', ids]], views: [[false, 'list'], [false, 'form']], context: { default_product_id: ids[0], default_applied_on: '0_product_variant' } }));
}
// Foreign tax ID on a fiscal position: copy the company's taxes for that country.
if (own('account.fiscal.position') && own('account.tax')) {
  button('account.fiscal.position', 'action_create_foreign_taxes', async (ids, kw, ctx) => {
    const fp = await row('account.fiscal.position', ids[0]);
    if (!fp.country_id) throw err(422, 'Set the country of the fiscal position first.');
    const taxes = await M('account.tax').findAll({ where: { active: { [Op.not]: false }, ...(fp.company_id ? { company_id: String(fp.company_id) } : {}) }, raw: true });
    const have = new Set(taxes.filter((t) => String(t.country_id) === String(fp.country_id)).map((t) => `${t.type_tax_use}|${t.amount}|${t.amount_type}`));
    const country = await nameOf('res.country', fp.country_id);
    let made = 0;
    for (const t of taxes.filter((x) => String(x.country_id) !== String(fp.country_id))) {
      const key = `${t.type_tax_use}|${t.amount}|${t.amount_type}`;
      if (have.has(key)) continue;
      have.add(key);
      await orm().create('account.tax', only('account.tax', { name: `${t.name} (${country})`, type_tax_use: t.type_tax_use, amount_type: t.amount_type, amount: t.amount, company_id: S(t.company_id) && Number(t.company_id), country_id: Number(fp.country_id), description: t.description, tax_group_id: S(t.tax_group_id) && Number(t.tax_group_id) }), ctx);
      made += 1;
    }
    return notify(made ? `${made} tax(es) created for ${country}.` : `The taxes for ${country} exist already.`);
  });
}
// Report designer helpers: the fields a layout can use, and sample data.
const fieldList = (model, technical) => {
  const XLSX = require('xlsx');
  const f = F(model);
  const aoa = [technical ? ['Variable', 'Type', 'Relation', 'Label'] : ['Label', 'Variable']];
  for (const [k, d] of Object.entries(f).sort((a, b) => a[0].localeCompare(b[0]))) {
    if (/^(__|x_etl)/.test(k)) continue;
    aoa.push(technical ? [k, d.type, d.relation || '', d.string || ''] : [d.string || k, `{{ ${k} }}`]);
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Variables');
  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
};
if (own('docx.template')) {
  for (const [b, tech] of [['download_usable_variable', false], ['download_usable_variable_technical', true]]) {
    button('docx.template', b, async (ids) => {
      const t = await row('docx.template', ids[0]);
      if (!t.model_name || !R.fieldsOf(t.model_name)) throw err(422, 'Choose the model of the template first.');
      return download(`${t.model_name}${tech ? '_technical' : ''}_variables.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', fieldList(t.model_name, tech));
    });
  }
}
const specJson = async (specId) => {
  const SP = 'product.json.specification';
  const spec = own(SP) ? await M(SP).findByPk(Number(idOf(specId)), { raw: true }) : null;
  if (!spec) throw err(404, 'JSON specification not found.');
  const PP = 'product.json.specification.property';
  const props = own(PP) ? await M(PP).findAll({ where: { specification_id: String(spec.id) }, order: [['id', 'ASC']], raw: true }) : [];
  const subs = new Map();
  for (const p of props) if (p.property_specification_id && !subs.has(String(p.property_specification_id))) subs.set(String(p.property_specification_id), await nameOf(SP, p.property_specification_id));
  return {
    name: spec.name, model: spec.model_name, json_type: spec.json_type,
    properties: props.map((p) => ({ name: p.name, type: p.property_type, ...(p.ir_model_field_name ? { field: p.ir_model_field_name } : {}), ...(p.property_specification_id ? { specification: subs.get(String(p.property_specification_id)) } : {}) })),
  };
};
const jsonDl = (name, obj) => download(name, 'application/json', Buffer.from(JSON.stringify(obj, null, 2)).toString('base64'));
if (own('product.json.specification')) {
  button('product.json.specification', 'action_download_json_spec', async (ids) => { const s = await specJson(ids[0]); return jsonDl(`${s.name}.json`, s); });
  button('product.json.specification', 'action_export_spec_json', async (ids) => { const s = await specJson(ids[0]); return jsonDl(`${s.name}.json`, s); });
}
if (own('stimulsoft.mrt.report')) {
  button('stimulsoft.mrt.report', 'action_download_spec', async (ids) => {
    const t = await row('stimulsoft.mrt.report', ids[0]);
    if (!t.json_spec_id) throw err(422, 'This layout has no JSON specification.');
    const s = await specJson(t.json_spec_id);
    return jsonDl(`${s.name}.json`, s);
  });
  // Sample data: the layout's data for the latest record of its model.
  button('stimulsoft.mrt.report', 'action_download_json_sample', async (ids, kw, ctx) => {
    const t = await row('stimulsoft.mrt.report', ids[0]);
    if (!t.model_name || !own(t.model_name)) throw err(422, 'The model of this layout is not part of the clone.');
    const [rid] = await orm().search(t.model_name, [], { limit: 1, order: 'id desc' });
    if (!rid) throw err(422, `There is no ${t.model_name} record to take sample data from.`);
    const doc = await require('./print').render(t.id, rid, ctx);
    return jsonDl(`${t.name} sample.json`, doc.data || {});
  });
}
// Incoming mail server: Test & Confirm opens a connection to the server.
if (own('fetchmail.server')) {
  const FS = 'fetchmail.server';
  button(FS, 'button_confirm_login', async (ids) => {
    const s = await row(FS, ids[0]);
    if (!s.server || !s.port) throw err(422, 'Enter the server name and port first.');
    await new Promise((resolve, reject) => {
      const mod = s.is_ssl ? require('tls') : require('net');
      const sock = mod.connect({ host: s.server, port: Number(s.port), servername: s.server, rejectUnauthorized: false }, () => { sock.end(); resolve(); });
      sock.setTimeout(8000, () => { sock.destroy(); reject(err(422, `Connection test failed: ${s.server}:${s.port} did not answer.`)); });
      sock.on('error', (e) => reject(err(422, `Connection test failed: ${e.message}`)));
    });
    await M(FS).update({ state: 'done' }, { where: { id: s.id } });
    return notify(`Connected to ${s.server}:${s.port}. The server is confirmed.`);
  });
  button(FS, 'set_draft', async (ids) => { await M(FS).update({ state: 'draft' }, { where: { id: { [Op.in]: ids } } }); return true; });
  button(FS, 'fetch_mail', async () => { throw err(422, 'Fetching incoming mail is not part of the clone: it has no IMAP/POP mail reader. The server settings are kept.'); });
  button(FS, 'open_microsoft_outlook_uri', async () => { throw err(422, 'Outlook sign-in needs a Microsoft app registered for this server; it is not set up.'); });
}
// Shown by the instance only when those services are switched on; they are
// not on this server, so each says so instead of failing silently.
const off = (what) => async () => { throw err(422, `${what} is not set up on this server.`); };
for (const b of ['button_cancel_posted_moves', 'button_abandon_cancel_posted_posted_moves', 'button_process_edi_web_services', 'action_retry_edi_documents_error']) button('account.move', b, off('Electronic invoicing (EDI)'));
for (const b of ['button_cancel_posted_payments', 'button_abandon_cancel_posted_payments', 'action_process_edi_web_services', 'action_retry_edi_documents_error']) button('account.payment', b, off('Electronic invoicing (EDI)'));
for (const b of ['payment_action_capture', 'payment_action_void']) button('account.move', b, off('Online card payment (payment acquirer)'));
if (own('azure.key.vault.migrate.wizard')) button('azure.key.vault.migrate.wizard', 'action_migrate', off('Azure Key Vault'));

module.exports = { legEvents, masterToHouses, putEvent };
