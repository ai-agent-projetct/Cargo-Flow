// Chatter and form/list widgets of the CargoFlo clone through the API: Send
// message / Log note, followers, activities (schedule, edit, mark done,
// cancel, list column), attachments (upload, download, delete), document
// line upload, invoice section / note lines, stored related fields, report
// names, and the house list "Containers" / "Trucks" counters.
//   node scripts/e2e-dpw-chatter.js   (backend on :5000, DPW service on :5101)
const BASE = process.env.API || 'http://[::1]:5000/api';
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  ${info}` : ''}`); };

(async () => {
  const login = await (await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@cargoflo.com', password: 'Admin@123' }) })).json();
  const H = { Authorization: `Bearer ${login.data.accessToken}`, 'Content-Type': 'application/json' };
  const call = async (model, method, args = [], kwargs = {}) => {
    const r = await (await fetch(`${BASE}/odoo-dpw/call`, { method: 'POST', headers: H, body: JSON.stringify({ model, method, args, kwargs }) })).json();
    if (!r.success) throw new Error(`${model}.${method}: ${r.message}`);
    return r.result;
  };
  const HM = 'freight.house.shipment';
  const [house] = await call(HM, 'search_read', [], { domain: [], fields: ['id', 'display_name', 'country_id', 'company_id'], limit: 1, order: 'id desc', count: false });
  const id = house.id;
  const res = [['res_model', '=', HM], ['res_id', '=', id]];

  // Stored related: country follows the company (UAE for the CargoFlo companies).
  check('house country_id follows its company', Array.isArray(house.country_id) && !!house.country_id[1], JSON.stringify(house.country_id));
  const [doc] = await call('freight.house.shipment.document', 'search_read', [], { domain: [['report_action_id', '!=', false]], fields: ['report_action_id', 'document_mode'], limit: 1, count: false });
  check('document line report has its name', !!doc && Array.isArray(doc.report_action_id) && !/^\d+$/.test(doc.report_action_id[1]), doc && JSON.stringify(doc.report_action_id));
  const [counts] = await call(HM, 'read', [[id], ['list_containers_count', 'truck_count']]);
  check('house Containers / Trucks counters read', Number.isInteger(counts.list_containers_count) && Number.isInteger(counts.truck_count), JSON.stringify(counts));
  // Upload on a document line (the list's Upload button writes file + name).
  const [line] = await call('freight.house.shipment.document', 'search_read', [], { domain: [['report_action_id', '=', false]], fields: ['document_file_name'], limit: 1, count: false });
  const pdf = Buffer.from('%PDF-1.4 e2e upload').toString('base64');
  await call('freight.house.shipment.document', 'write', [[line.id], { document_file: pdf, document_file_name: 'e2e-upload.pdf' }]);
  const [up] = await call('freight.house.shipment.document', 'read', [[line.id], ['document_file', 'document_file_name']]);
  check('document line upload stored', up.document_file_name === 'e2e-upload.pdf' && Buffer.from(String(up.document_file), 'base64').toString() === '%PDF-1.4 e2e upload');
  await call('freight.house.shipment.document', 'write', [[line.id], { document_file: false, document_file_name: line.document_file_name || false }]);

  // Invoice section / note lines (section_and_note_one2many) leave the totals alone.
  const partner = (await call('res.partner', 'name_search', [], { name: '', limit: 1 }))[0];
  const invId = await call('account.move', 'create', [{ move_type: 'out_invoice', partner_id: partner[0], invoice_line_ids: [[0, 0, { name: 'E2E Freight', quantity: 1, price_unit: 100 }]] }], { context: { default_move_type: 'out_invoice' } });
  const [inv] = await call('account.move', 'read', [[invId], ['amount_total', 'invoice_line_ids']]);
  await call('account.move', 'write', [[inv.id], { invoice_line_ids: [[0, 0, { display_type: 'line_section', name: 'E2E Section' }], [0, 0, { display_type: 'line_note', name: 'E2E Note' }]] }]);
  const [invAfter] = await call('account.move', 'read', [[inv.id], ['amount_total', 'invoice_line_ids']]);
  const added = invAfter.invoice_line_ids.filter((x) => !inv.invoice_line_ids.includes(x));
  const kinds = await call('account.move.line', 'read', [added, ['display_type', 'name', 'price_subtotal']]);
  check('section and note lines saved, totals unchanged', kinds.length === 2 && kinds.some((k) => k.display_type === 'line_section') && kinds.some((k) => k.display_type === 'line_note') && Math.abs(invAfter.amount_total - inv.amount_total) < 0.001, `${inv.amount_total} -> ${invAfter.amount_total}`);
  await call('account.move', 'unlink', [[invId]]);

  // Log note and Send message.
  const n0 = await call('mail.message', 'search_count', [[['model', '=', HM], ['res_id', '=', id]]]);
  await call(HM, 'message_post', [[id]], { body: 'E2E chatter note' });
  await call(HM, 'message_post', [[id]], { body: 'E2E chatter message', message_type: 'email', subtype_xmlid: 'mail.mt_comment' });
  const msgs = await call('mail.message', 'search_read', [[['model', '=', HM], ['res_id', '=', id]]], { limit: 5 });
  check('Log note and Send message posted', (await call('mail.message', 'search_count', [[['model', '=', HM], ['res_id', '=', id]]])) === n0 + 2);
  check('message kinds kept (note / message)', msgs.some((m) => m.body === 'E2E chatter note' && m.message_type === 'comment') && msgs.some((m) => m.body === 'E2E chatter message' && m.message_type === 'email'));

  // Followers: the author follows after posting; unfollow / follow again.
  let fols = await call('mail.followers', 'search_read', [res]);
  check('author follows the document after posting', fols.length >= 1, `${fols.length} follower(s)`);
  await call('mail.followers', 'unlink', [[fols[0].id]]);
  const after = await call('mail.followers', 'search_read', [res]);
  check('unfollow removes the follower', after.length === fols.length - 1);
  await call('mail.followers', 'create', [{ res_model: HM, res_id: id }]);
  fols = await call('mail.followers', 'search_read', [res]);
  check('follow adds it back', fols.length === after.length + 1);

  // Activities.
  const types = await call('mail.activity.type', 'search_read', [[['res_model', '=', HM]]]);
  check('activity types of the instance', ['Email', 'Call', 'Meeting', 'To Do', 'Upload Document'].every((n) => types.some((t) => t.name === n)) && !types.some((t) => t.name === 'Quote Approval'), types.map((t) => t.name).join(', '));
  const qTypes = await call('mail.activity.type', 'search_read', [[['res_model', '=', 'shipment.quote']]]);
  check('Quote Approval offered on quotes only', qTypes.some((t) => t.name === 'Quote Approval'));
  const call2 = types.find((t) => t.name === 'Call');
  const aid = await call('mail.activity', 'create', [{ res_model: HM, res_id: id, activity_type_id: call2.id, summary: 'E2E call the shipper' }]);
  let acts = await call('mail.activity', 'search_read', [res]);
  const a = acts.find((x) => x.id === aid);
  const due = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  check('Call scheduled with its default delay (2 days)', !!a && a.date_deadline === due && a.state === 'planned', a && `${a.date_deadline} ${a.state}`);
  const page = await call('mail.activity', 'search_read', [[['res_model', '=', HM], ['res_id', 'in', [id, id - 1]]]]);
  check('list column reads a page of rows\' activities', page.some((x) => x.id === aid));
  await call('mail.activity', 'write', [[aid], { date_deadline: '2020-01-01' }]);
  acts = await call('mail.activity', 'search_read', [res]);
  check('past due date reads overdue', acts.find((x) => x.id === aid).state === 'overdue');
  await call('mail.activity', 'action_feedback', [[aid]], { feedback: 'E2E spoke to them' });
  acts = await call('mail.activity', 'search_read', [res]);
  const doneMsg = (await call('mail.message', 'search_read', [[['model', '=', HM], ['res_id', '=', id]]], { limit: 1 }))[0];
  check('Mark Done removes the activity and logs it', !acts.some((x) => x.id === aid) && /Call done/.test(doneMsg.body) && /E2E spoke to them/.test(doneMsg.body), doneMsg.body.slice(0, 80));
  const bid = await call('mail.activity', 'create', [{ res_model: HM, res_id: id, activity_type_id: 4, summary: '<b>x</b>' }]);
  await call('mail.activity', 'action_feedback', [[bid]], { feedback: '<script>alert(1)</script>' });
  const esc = (await call('mail.message', 'search_read', [[['model', '=', HM], ['res_id', '=', id]]], { limit: 1 }))[0];
  check('activity text is escaped in the log', !/<script>|<b>x<\/b>/.test(esc.body) && /&lt;script&gt;/.test(esc.body));
  const cid = await call('mail.activity', 'create', [{ res_model: HM, res_id: id, activity_type_id: 4, summary: 'E2E cancel me' }]);
  await call('mail.activity', 'unlink', [[cid]]);
  check('Cancel removes the activity', !(await call('mail.activity', 'search_read', [res])).some((x) => x.id === cid));

  // Attachments.
  const content = Buffer.from('E2E attachment body').toString('base64');
  const att = await call('ir.attachment', 'create', [{ res_model: HM, res_id: id, name: 'e2e.txt', mimetype: 'text/plain', datas: content }]);
  const list = await call('ir.attachment', 'search_read', [res]);
  check('attachment listed (without its content)', list.some((x) => x.id === att && x.name === 'e2e.txt' && x.datas === undefined));
  const [full] = await call('ir.attachment', 'read', [[att]]);
  check('attachment downloads intact', Buffer.from(full.datas, 'base64').toString() === 'E2E attachment body');
  await call('ir.attachment', 'unlink', [[att]]);
  check('attachment deleted', !(await call('ir.attachment', 'search_read', [res])).some((x) => x.id === att));

  // Charge list control buttons (Fetch From Quote, Excel download / upload,
  // Fetch Tariff, Fetch from Charge-Master, Vendor Bill Request).
  const XLSX = require('xlsx');
  const RC = 'house.shipment.charge.revenue';
  const CC = 'house.shipment.charge.cost';
  let qh = null;
  for (const h of await call(HM, 'search_read', [], { domain: [['shipment_quote_id', '!=', false]], fields: ['id'], limit: 2000, count: false })) {
    const ids = await call(RC, 'search', [[['house_shipment_id', '=', h.id], ['quote_line_id', '!=', false]]]);
    if (ids.length && !(await call('account.move.line', 'search_count', [[['house_shipment_charge_revenue_id', 'in', ids]]]))) { qh = h; break; }
  }
  // A charge on a posted invoice stays, and so do the invoice's lines.
  const [billed] = await call('account.move.line', 'search_read', [], { domain: [['house_shipment_charge_revenue_id', '!=', false], ['parent_state', '=', 'posted']], fields: ['id', 'house_shipment_charge_revenue_id'], limit: 1, count: false });
  if (billed) {
    let no = '';
    try { await call(RC, 'unlink', [[billed.house_shipment_charge_revenue_id[0]]]); } catch (e) { no = e.message; }
    check('a charge on a posted invoice cannot be deleted', /posted entry/.test(no) && await call('account.move.line', 'search_count', [[['id', '=', billed.id]]]) === 1, no);
  }
  if (!qh) check('a house booked from a quote, with charges', false);
  else {
    const revOf = async () => call(RC, 'search_read', [], { domain: [['house_shipment_id', '=', qh.id]], fields: ['id', 'quote_line_id', 'partner_id', 'product_id'], count: false });
    const rev0 = await revOf();
    const fromQ = rev0.find((x) => x.quote_line_id);
    if (fromQ) {
      await call(RC, 'unlink', [[fromQ.id]]);
      const r = await call(RC, 'update_revenue_charge_ids', [[qh.id]], { context: { active_id: qh.id } });
      check('Fetch From Quote puts back the missing quote charge', (await revOf()).length === rev0.length && r.type === 'cf.notify', r.message);
    }
    const dl = await call(RC, 'action_charges_download', [[qh.id]], { context: { active_id: qh.id, excel_type: 'download' } });
    const wb = XLSX.read(Buffer.from(dl.download.content, 'base64'), { type: 'buffer' });
    const sheetRows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
    check('Download Charges (Excel) lists the charges with their customer', dl.type === 'cf.download' && sheetRows.length === rev0.length && sheetRows.every((x) => x.Charge && x.Customer), `${sheetRows.length} rows, ${JSON.stringify(sheetRows[0] || {}).slice(0, 120)}`);
    const ask = await call(RC, 'action_charges_upload', [[qh.id]], { context: { active_id: qh.id } });
    check('Upload Charges (Excel) asks for the file', ask.type === 'cf.input' && ask.input.kind === 'file');
    const before = (await revOf()).map((x) => x.id);
    const up = await call(RC, ask.method, [[qh.id]], { value: dl.download.content, context: { active_id: qh.id } });
    const added = (await revOf()).filter((x) => !before.includes(x.id));
    check('uploading the downloaded file adds its charges', added.length === sheetRows.length, up.message);
    if (added.length) await call(RC, 'unlink', [added.map((x) => x.id)]);
    let tariff;
    try { tariff = (await call(RC, 'action_tariff_services_wizard', [[qh.id]], { context: { active_id: qh.id, tariff_type: 'sell_tariff' } })).message; } catch (e) { tariff = e.message; }
    check('Fetch Sell Tariff answers (charges added or no fitting tariff)', /from the sell tariffs|No active sell tariff fits/.test(tariff), tariff);
    const cm = await call(RC, 'action_tariff_services_wizard', [[qh.id]], { context: { active_id: qh.id, tariff_type: 'charge_master' } });
    const prods = await call('product.product', 'search_read', [], { domain: cm.input.domain, fields: ['id'], limit: 1, count: false });
    const before2 = (await revOf()).map((x) => x.id);
    await call(RC, cm.method, [[qh.id]], { value: [prods[0].id], context: { active_id: qh.id } });
    const added2 = (await revOf()).filter((x) => !before2.includes(x.id));
    check('Fetch from Charge-Master adds the picked charge', cm.type === 'cf.input' && added2.length === 1);
    if (added2.length) await call(RC, 'unlink', [added2.map((x) => x.id)]);
    const costs = await call(CC, 'search_read', [], { domain: [['house_shipment_id', '=', qh.id], ['partner_id', '!=', false]], fields: ['id', 'partner_id'], limit: 2, count: false });
    if (costs.length) {
      const pick = costs.filter((x) => String(x.partner_id[0]) === String(costs[0].partner_id[0])).map((x) => x.id);
      const old = await call('vendor.invoice.request', 'search_read', [], { domain: [['house_shipment_id', '=', qh.id]], fields: ['id', 'charge_ids', 'status'], count: false });
      for (const o of old) if (o.charge_ids.some((x) => pick.includes(x))) await call('vendor.invoice.request', 'unlink', [[o.id]]);
      const a = await call(CC, 'action_vendor_invoice_request_from_charges', [pick]);
      const [req] = await call('vendor.invoice.request', 'read', [[a.res_id], ['charge_ids', 'status', 'agent_id']]);
      check('Vendor Bill Request creates the request for the selected charges', a.res_model === 'vendor.invoice.request' && req.status === 'pending' && pick.every((x) => req.charge_ids.includes(x)));
      let again = '';
      try { await call(CC, 'action_vendor_invoice_request_from_charges', [pick]); } catch (e) { again = e.message; }
      check('a second request for the same charges is refused', /already requested/.test(again), again);
      await call('vendor.invoice.request', 'unlink', [[a.res_id]]);
    }
  }

  // Form / list Action menu: Duplicate, Archive / Unarchive, Export.
  const TT = 'tariff.buy';
  const [tpl] = await call(TT, 'search_read', [], { fields: ['tariff_name', 'transport_mode_id', 'currency_id'], limit: 1, count: false });
  const tid = await call(TT, 'copy', [tpl.id]);
  const [dup] = await call(TT, 'read', [[tid], ['tariff_name', 'transport_mode_id', 'line_ids']]);
  check('Duplicate copies the record (not its lines)', tid !== tpl.id && dup.tariff_name === tpl.tariff_name && String(dup.transport_mode_id && dup.transport_mode_id[0]) === String(tpl.transport_mode_id && tpl.transport_mode_id[0]) && !dup.line_ids.length);
  const r = await call(TT, 'action_import_charges', [[tid]]);
  const tl = await call('tariff.buy.line', 'search_read', [], { domain: [['buy_tariff_id', '=', tid]], fields: ['measurement_basis_id'], count: false });
  check('tariff Add charges fills the charges with their measurement basis', tl.length > 0 && tl.every((l) => l.measurement_basis_id), r.message);
  await call(TT, 'action_archive', [[tid]]);
  const hidden = !(await call(TT, 'search', [[['id', '=', tid]]])).length;
  const shown = (await call(TT, 'search', [[['id', '=', tid], ['active', '=', false]]])).length === 1;
  await call(TT, 'action_unarchive', [[tid]]);
  check('Archive hides the record, Unarchive brings it back', hidden && shown && (await call(TT, 'search', [[['id', '=', tid]]])).length === 1);
  await call(TT, 'unlink', [[tid]]);
  const [h0] = await call(HM, 'search_read', [], { fields: ['booking_nomination_no', 'state'], limit: 1, order: 'id desc', count: false });
  const hid = await call(HM, 'copy', [h0.id]);
  const [h1] = await call(HM, 'read', [[hid], ['booking_nomination_no']]);
  check('a duplicated house gets its own booking number', h1.booking_nomination_no && h1.booking_nomination_no !== h0.booking_nomination_no, `${h0.booking_nomination_no} -> ${h1.booking_nomination_no}`);
  await call(HM, 'unlink', [[hid]]);
  const ports = await call('freight.port', 'search_read', [], { fields: ['id', 'name', 'country_id'], limit: 2, count: false });
  const ex = await call('freight.port', 'cf_export', [ports.map((p) => p.id), ['name', 'country_id']], { format: 'xlsx' });
  const exRows = XLSX.utils.sheet_to_json(XLSX.read(Buffer.from(ex.download.content, 'base64'), { type: 'buffer' }).Sheets.Sheet1, { header: 1 });
  check('Export writes the chosen fields of the selected records, as shown', exRows.length === 3 && exRows[1][0] === ports[0].name && exRows[1][1] === (ports[0].country_id ? ports[0].country_id[1] : undefined), JSON.stringify(exRows[0]));

  // A posted entry keeps its journal items (Odoo: reset to draft first).
  const lk = await call('account.move', 'create', [{ move_type: 'out_invoice', partner_id: partner[0], invoice_line_ids: [[0, 0, { name: 'E2E lock', quantity: 1, price_unit: 10 }]] }], { context: { default_move_type: 'out_invoice' } });
  await call('account.move', 'action_post', [[lk]]);
  const [lkm] = await call('account.move', 'read', [[lk], ['invoice_line_ids']]);
  let lkDel = '';
  let lkWrite = '';
  try { await call('account.move.line', 'unlink', [[lkm.invoice_line_ids[0]]]); } catch (e) { lkDel = e.message; }
  try { await call('account.move.line', 'write', [[lkm.invoice_line_ids[0]], { price_unit: 7 }]); } catch (e) { lkWrite = e.message; }
  check('items of a posted entry cannot be deleted or re-priced', /posted entry/.test(lkDel) && /posted entry/.test(lkWrite), `${lkDel} / ${lkWrite}`);
  await call('account.move', 'button_draft', [[lk]]);
  await call('account.move', 'button_cancel', [[lk]]);

  // Favorites: save the current search, default, list, replace, delete.
  const favName = `E2E favorite ${Date.now()}`;
  const fid = await call('ir.filters', 'create_or_replace', [{ name: favName, model_id: 'tariff.sell', action_id: 464, is_default: true, domain: [['active', '=', true]], context: { group_by: ['transport_mode_id'] } }]);
  let favs = await call('ir.filters', 'get_filters', ['tariff.sell', 464]);
  const fav = favs.find((f) => f.id === fid);
  check('Save current search keeps the domain, group by and default', fav && fav.is_default && JSON.stringify(fav.domain) === '[["active","=",true]]' && fav.context.group_by[0] === 'transport_mode_id');
  const fid2 = await call('ir.filters', 'create_or_replace', [{ name: favName, model_id: 'tariff.sell', action_id: 464, is_default: false, domain: [], context: {} }]);
  favs = await call('ir.filters', 'get_filters', ['tariff.sell', 464]);
  check('saving under the same name replaces the favorite', fid2 === fid && favs.filter((f) => f.name === favName).length === 1 && !favs.find((f) => f.id === fid).is_default);
  await call('ir.filters', 'unlink', [[fid]]);
  check('a favorite can be deleted', !(await call('ir.filters', 'get_filters', ['tariff.sell', 464])).some((f) => f.id === fid));

  check('favorites are readable on contacts', Array.isArray(await call('ir.filters', 'get_filters', ['res.partner', 420])));

  // Grouping: tags count a contact under each tag, and a group's domain lists what it counted.
  const partners = await call('res.partner', 'search_count', [[]]);
  for (const gb of ['category_ids', 'country_id', 'company_type']) {
    const groups = await call('res.partner', 'read_group', [[], [], [gb]]);
    const g = groups[0];
    const n = g && await call('res.partner', 'search_count', [g.__domain]);
    check(`contacts group by ${gb}`, g && n === g.__count && groups.reduce((t, x) => t + x.__count, 0) >= partners, `${groups.length} groups, ${g && g.__count} / ${n}`);
  }
  const byType = await call('res.partner', 'read_group', [[], [], ['category_ids']]);
  check('party type groups carry their names', byType.every((g) => !g.category_ids || !/^\d+$/.test(g.category_ids[1])), byType.map((g) => (g.category_ids || [0, 'None'])[1]).join(', '));
  // A type picked in the contact form (its id from the dropdown) is saved.
  const [[typeId, typeName]] = await call('res.partner.type', 'name_search', ['Consignee']);
  const contact = await call('res.partner', 'create', [{ name: `E2E party type ${Date.now()}`, category_ids: [[6, 0, [typeId]]] }]);
  const [saved] = await call('res.partner', 'read', [[contact], ['name', 'category_ids']]);
  check('a party type picked in the form is saved', saved.category_ids.includes(typeId), `${typeName} ${typeId} / ${JSON.stringify(saved.category_ids)}`);
  const inList = async (ctx) => (await call('res.partner', 'search', [[['name', 'ilike', saved.name]]], ctx ? { context: ctx } : {})).includes(contact);
  const inDropdown = async () => (await call('res.partner', 'name_search', [saved.name])).some(([id]) => id === contact);
  check('a new contact is listed and offered', await inList() && await inDropdown());
  await call('res.partner', 'unlink', [[contact]]);
  check('a deleted contact leaves lists and dropdowns', !(await inList()) && !(await inDropdown()));
  check('a deleted contact is kept as archived', await inList({ active_test: false }));
  const houses = await call('freight.house.shipment', 'search_count', [[]]);
  const [total] = await call('freight.house.shipment', 'read_group', [[], [], []], { lazy: false });
  check('read_group without a group-by returns the total', total && total.__count === houses, `${total && total.__count} / ${houses}`);

  // Access: a chatter call must name its document.
  let refused = false;
  try { await call('mail.activity', 'search_read', [[]]); } catch (e) { refused = true; }
  check('activities without a document are refused', refused);

  const failed = results.filter((x) => !x).length;
  console.log(failed ? `${failed} FAILED` : 'ALL PASS');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('SCRIPT ERROR', e.message); process.exit(1); });
