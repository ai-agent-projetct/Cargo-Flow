// Printed documents the DP World instance has no layout for, drawn straight
// into a PDF (A4, Helvetica, ruled boxes): CMR / lorry receipt (road
// consignment note, CMR Convention boxes 1-24), Packing List, and FCR /
// multimodal transport document. They list in the house Print menu next to
// the instance's own Stimulsoft layouts (ids 9001+ never clash with them).
const R = require('./registry');

const orm = () => require('./orm');
const HM = 'freight.house.shipment';
const n = (v) => Number(v) || 0;
const label = (v) => (Array.isArray(v) ? v[1] : (v === false || v == null ? '' : String(v)));
const idOf = (v) => (Array.isArray(v) ? v[0] : v);
const day = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '');

const DOCS = [
  { id: 9001, name: 'CMR / Lorry Receipt', model: HM, draw: 'cmr' },
  { id: 9002, name: 'Packing List', model: HM, draw: 'packing' },
  { id: 9003, name: 'FCR / Multimodal Transport Document', model: HM, draw: 'fcr' },
];
const extraFor = (model) => (R.isOwn(model) ? DOCS.filter((d) => d.model === model) : []);
const byId = (id) => DOCS.find((d) => d.id === Number(id)) || null;

// ── A minimal PDF writer: boxes, lines and Helvetica text ────────────────────
const esc = (s) => String(s).replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, (c) => `\\${c}`);
const W = 595;
const H = 842;
class Page {
  constructor() { this.ops = []; }
  box(x, y, w, h) { this.ops.push(`${x} ${H - y - h} ${w} ${h} re S`); return this; }
  line(x1, y1, x2, y2) { this.ops.push(`${x1} ${H - y1} m ${x2} ${H - y2} l S`); return this; }
  text(x, y, s, size = 8, bold = false) { if (s !== '' && s != null) this.ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x} ${H - y - size} Td (${esc(s)}) Tj ET`); return this; }
  // Wrapped text inside a width; returns the height used.
  para(x, y, w, s, size = 8, maxLines = 99) {
    const per = Math.max(8, Math.floor(w / (size * 0.5)));
    const out = [];
    for (const raw of String(s || '').split(/\r?\n/)) {
      let rest = raw;
      while (rest.length > per) { const cut = rest.lastIndexOf(' ', per) > per / 2 ? rest.lastIndexOf(' ', per) : per; out.push(rest.slice(0, cut)); rest = rest.slice(cut).trimStart(); }
      out.push(rest);
    }
    out.slice(0, maxLines).forEach((l, i) => this.text(x, y + i * (size + 2), l, size));
    return Math.min(out.length, maxLines) * (size + 2);
  }
  // A ruled box with a small numbered caption and wrapped content.
  field(x, y, w, h, caption, value, size = 8) {
    this.box(x, y, w, h).text(x + 3, y + 2, caption, 6, true);
    this.para(x + 3, y + 11, w - 6, value, size, Math.max(1, Math.floor((h - 12) / (size + 2))));
    return this;
  }
}
const pdf = (pages) => {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
  const kids = [];
  for (const p of pages) {
    const stream = `0.6 w ${p.ops.join('\n')}`;
    objs.push(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`);
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${objs.length} 0 R >>`);
    kids.push(`${objs.length} 0 R`);
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
  return Buffer.from(out, 'latin1');
};

// ── The job's data ───────────────────────────────────────────────────────────
const readOne = async (m, id, want) => {
  const f = R.fieldsOf(m) || {};
  // Partner ids are not numeric (CargoFlo organizations).
  const [r] = await orm().read(m, [Number.isFinite(Number(id)) ? Number(id) : id], want.filter((k) => f[k]));
  return r || {};
};
const party = async (v) => {
  if (!idOf(v)) return '';
  const p = await readOne('res.partner', idOf(v), ['name', 'street', 'street2', 'city', 'zip', 'country_id', 'phone', 'email', 'vat']);
  return [p.name || label(v), [p.street, p.street2].filter(Boolean).join(', '), [p.zip, p.city, label(p.country_id)].filter(Boolean).join(' '), p.phone ? `Tel ${p.phone}` : '', p.vat ? `TRN ${p.vat}` : ''].filter(Boolean).join('\n');
};
const jobData = async (id) => {
  const h = await readOne(HM, id, ['name', 'booking_nomination_no', 'hbl_number', 'shipment_date', 'client_id', 'shipper_id', 'shipper_address_id', 'consignee_id', 'consignee_address_id', 'notify_party_1', 'company_id',
    'origin_un_location_id', 'destination_un_location_id', 'origin_port_un_location_id', 'destination_port_un_location_id', 'place_of_final_delivery_id', 'place_of_issue_id', 'pickup_address', 'delivery_address',
    'transport_mode_id', 'shipment_type_id', 'cargo_type_id', 'inco_term_id', 'vessel_id', 'voyage_number', 'shipping_line_id', 'pack_unit', 'gross_weight_unit', 'net_weight_unit', 'volume_unit', 'chargeable_kg',
    'commodity', 'marks_and_no', 'remarks', 'customer_ref_no', 'is_hazardous', 'haz_class_id', 'haz_un_number', 'haz_remark', 'goods_value_amount', 'goods_value_currency_id', 'payment_terms', 'route_ids', 'package_ids', 'container_ids', 'mode_type']);
  if (!h.id) throw Object.assign(new Error(`House shipment ${id} not found`), { statusCode: 404 });
  const PK = 'freight.house.shipment.package';
  const pk = await orm().read(PK, [...(h.package_ids || []), ...(h.container_ids || [])], ['package_mode', 'package_type_id', 'container_type_id', 'container_number', 'seal_number', 'quantity', 'description', 'marksnnums', 'length', 'width', 'height', 'weight_unit', 'net_weight', 'volume_unit', 'is_hazardous', 'un_code', 'haz_class_id', 'package_group']);
  const legs = (await orm().read('freight.house.shipment.route', h.route_ids || [], ['leg_number', 'transport_mode_type', 'from_location_id', 'to_location_id', 'carrier_id', 'carrier_vehicle_number', 'carrier_trailer_number', 'carrier_driver_name', 'transporter_name', 'transport_vehicle_number', 'vessel_id', 'voyage_number', 'flight_number', 'etd_time', 'eta_time']))
    .sort((a, b) => n(a.leg_number) - n(b.leg_number));
  const company = h.company_id ? await readOne('res.company', idOf(h.company_id), ['name', 'street', 'city', 'country_id', 'phone', 'email', 'vat']) : {};
  return {
    h, pk, legs,
    client: await party(h.client_id),
    shipper: await party(h.shipper_address_id || h.shipper_id) || await party(h.client_id),
    consignee: await party(h.consignee_address_id || h.consignee_id),
    company: [company.name, company.street, [company.city, label(company.country_id)].filter(Boolean).join(', '), company.phone && `Tel ${company.phone}`, company.vat && `TRN ${company.vat}`].filter(Boolean).join('\n'),
    companyName: company.name || '',
    ref: h.booking_nomination_no || h.name || `#${h.id}`,
  };
};
const goodsLine = (p) => [p.marksnnums || '', String(n(p.quantity) || 1), label(p.package_mode === 'container' ? p.container_type_id : p.package_type_id) || p.package_mode, [p.description, label(p.container_number) && `Cont. ${label(p.container_number)}`, p.seal_number && `Seal ${p.seal_number}`, p.is_hazardous && `DG UN${String(p.un_code || '').replace(/^UN/i, '')} ${label(p.haz_class_id)} ${p.package_group ? `PG ${String(p.package_group).slice(-1)}` : ''}`].filter(Boolean).join(' / '), n(p.weight_unit).toFixed(2), n(p.volume_unit).toFixed(3)];
const footer = (pg, d, title) => pg.line(30, 812, W - 30, 812).text(30, 816, `${title} - ${d.ref} - printed ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`, 6).text(W - 160, 816, d.companyName, 6);

// ── CMR (road consignment note) ──────────────────────────────────────────────
const cmr = (d) => {
  const { h, legs } = d;
  const road = legs.find((l) => l.transport_mode_type === 'land') || legs[0] || {};
  const pg = new Page();
  pg.text(30, 24, 'INTERNATIONAL CONSIGNMENT NOTE / LORRY RECEIPT', 12, true).text(30, 40, 'CMR - This carriage is subject to the Convention on the Contract for the International Carriage of Goods by Road (CMR).', 7);
  pg.text(W - 30 - `No. ${d.ref}`.length * 6, 24, `No. ${d.ref}`, 10, true);
  const L = 30; const M = 297; const w = 268; let y = 56;
  pg.field(L, y, w, 62, '1 Sender (name, address, country)', d.shipper).field(M, y, w, 62, '16 Carrier (name, address, country)', [label(road.carrier_id) || road.transporter_name, d.company].filter(Boolean).join('\n'));
  y += 62;
  pg.field(L, y, w, 62, '2 Consignee (name, address, country)', d.consignee).field(M, y, w, 62, '17 Successive carriers', legs.filter((l) => l !== road && l.transport_mode_type === 'land').map((l) => label(l.carrier_id) || l.transporter_name).filter(Boolean).join('\n'));
  y += 62;
  pg.field(L, y, w, 40, '3 Place of delivery of the goods (place, country)', [h.delivery_address, label(h.destination_un_location_id)].filter(Boolean).join('\n')).field(M, y, w, 40, '18 Carrier\'s reservations and observations', '');
  y += 40;
  pg.field(L, y, w, 40, '4 Place and date of taking over the goods', [h.pickup_address || label(h.origin_un_location_id), day(road.etd_time || h.shipment_date)].filter(Boolean).join('  ')).field(M, y, w, 40, '19 Special agreements', h.remarks || '');
  y += 40;
  pg.field(L, y, w, 34, '5 Documents attached', ['Commercial invoice', 'Packing list', h.is_hazardous ? 'DG declaration' : ''].filter(Boolean).join(', '));
  pg.field(M, y, w, 34, 'Vehicle / trailer / driver', [road.carrier_vehicle_number || road.transport_vehicle_number, road.carrier_trailer_number, road.carrier_driver_name].filter(Boolean).join(' / '));
  y += 40;
  const cols = [[L, 80, '6 Marks & Nos'], [110, 40, '7 No. of pkgs'], [150, 60, '8 Method of packing'], [210, 205, '9 Nature of the goods'], [415, 60, '11 Gross wt (kg)'], [475, 90, '12 Volume (m3)']];
  pg.box(L, y, W - 60, 200);
  for (const [x, cw, c] of cols) { pg.text(x + 2, y + 2, c, 6, true); if (x > L) pg.line(x, y, x, y + 200); }
  pg.line(L, y + 12, W - 30, y + 12);
  let ry = y + 16;
  for (const p of d.pk.slice(0, 14)) { goodsLine(p).forEach((v, i) => pg.text(cols[i][0] + 2, ry, String(v).slice(0, Math.floor(cols[i][1] / 4)), 7)); ry += 12; }
  if (!d.pk.length && h.commodity) pg.para(212, ry, 200, h.commodity, 7, 10);
  y += 200;
  pg.field(L, y, w, 30, 'Totals', `${h.pack_unit || d.pk.reduce((s, p) => s + (n(p.quantity) || 1), 0)} packages, ${n(h.gross_weight_unit).toFixed(2)} kg, ${n(h.volume_unit).toFixed(3)} m3`);
  pg.field(M, y, w, 30, 'Dangerous goods (ADR)', h.is_hazardous ? `UN${String(h.haz_un_number || '').replace(/^UN/i, '')} ${label(h.haz_class_id)} ${h.haz_remark || ''}` : 'Not dangerous goods');
  y += 30;
  pg.field(L, y, w, 40, '13 Sender\'s instructions', h.customer_ref_no ? `Customer ref. ${h.customer_ref_no}` : '').field(M, y, w, 40, '20 To be paid by', `Incoterm ${label(h.inco_term_id) || '-'}; freight ${h.payment_terms || '-'}`);
  y += 40;
  pg.field(L, y, w, 30, '14 Cash on delivery', '').field(M, y, w, 30, '15 Value of goods', h.goods_value_amount ? `${n(h.goods_value_amount).toFixed(2)} ${label(h.goods_value_currency_id)}` : '');
  y += 30;
  pg.field(L, y, W - 60, 24, '21 Established in / on', `${label(h.place_of_issue_id) || label(h.origin_un_location_id)}  ${day(h.shipment_date)}`);
  y += 24;
  const sw = (W - 60) / 3;
  pg.field(L, y, sw, 70, '22 Signature and stamp of the sender', '').field(L + sw, y, sw, 70, '23 Signature and stamp of the carrier', '').field(L + 2 * sw, y, sw, 70, '24 Goods received: signature and stamp of the consignee', 'Place / date:');
  footer(pg, d, 'CMR');
  return [pg];
};

// ── Packing list ─────────────────────────────────────────────────────────────
const packing = (d) => {
  const { h } = d;
  const pages = [];
  let pg = new Page();
  const head = (p) => {
    p.text(30, 24, 'PACKING LIST', 14, true).text(W - 30 - `Ref. ${d.ref}`.length * 6, 24, `Ref. ${d.ref}`, 10, true).text(W - 30 - `Ref. ${d.ref}`.length * 6, 40, `Date ${day(h.shipment_date)}`, 8);
    p.field(30, 56, 268, 62, 'Shipper / Exporter', d.shipper).field(297, 56, 268, 62, 'Consignee', d.consignee);
    p.field(30, 118, 178, 34, 'Port / place of loading', label(h.origin_port_un_location_id) || label(h.origin_un_location_id))
      .field(208, 118, 179, 34, 'Port / place of discharge', label(h.destination_port_un_location_id) || label(h.destination_un_location_id))
      .field(387, 118, 178, 34, 'Vessel / voyage / mode', [label(h.vessel_id), h.voyage_number, label(h.transport_mode_id)].filter(Boolean).join(' / '));
    return 160;
  };
  let y = head(pg);
  const cols = [[30, 30, 'No.'], [60, 70, 'Marks & Nos'], [130, 35, 'Qty'], [165, 60, 'Package'], [225, 150, 'Description'], [375, 70, 'L x W x H (cm)'], [445, 60, 'Gross kg'], [505, 60, 'Volume m3']];
  const rowHead = (p, yy) => { p.box(30, yy, W - 60, 14); for (const [x, , c] of cols) { p.text(x + 2, yy + 3, c, 7, true); if (x > 30) p.line(x, yy, x, yy + 14); } return yy + 14; };
  y = rowHead(pg, y);
  d.pk.forEach((p, i) => {
    if (y > 760) { footer(pg, d, 'Packing List'); pages.push(pg); pg = new Page(); y = rowHead(pg, head(pg)); }
    const vals = [i + 1, p.marksnnums || '', n(p.quantity) || 1, label(p.package_mode === 'container' ? p.container_type_id : p.package_type_id), [p.description, label(p.container_number), p.seal_number && `Seal ${p.seal_number}`].filter(Boolean).join(' / '), n(p.length) ? `${n(p.length)} x ${n(p.width)} x ${n(p.height)}` : '', n(p.weight_unit).toFixed(2), n(p.volume_unit).toFixed(3)];
    pg.box(30, y, W - 60, 13);
    vals.forEach((v, k) => { pg.text(cols[k][0] + 2, y + 3, String(v).slice(0, Math.floor(cols[k][1] / 4)), 7); if (k) pg.line(cols[k][0], y, cols[k][0], y + 13); });
    y += 13;
  });
  const tq = d.pk.reduce((s, p) => s + (n(p.quantity) || 1), 0);
  pg.box(30, y, W - 60, 14).text(32, y + 3, 'TOTAL', 7, true).text(132, y + 3, String(tq), 7, true)
    .text(447, y + 3, d.pk.reduce((s, p) => s + n(p.weight_unit), 0).toFixed(2), 7, true).text(507, y + 3, d.pk.reduce((s, p) => s + n(p.volume_unit), 0).toFixed(3), 7, true);
  y += 24;
  pg.text(30, y, `Net weight: ${n(h.net_weight_unit).toFixed(2)} kg    Gross weight: ${n(h.gross_weight_unit).toFixed(2)} kg    Volume: ${n(h.volume_unit).toFixed(3)} m3`, 8);
  if (h.marks_and_no) pg.para(30, y + 14, W - 60, `Marks & numbers: ${h.marks_and_no}`, 8, 4);
  pg.text(380, y + 60, 'For and on behalf of the shipper', 8).line(380, y + 100, W - 30, y + 100).text(380, y + 104, 'Authorised signature', 7);
  footer(pg, d, 'Packing List');
  pages.push(pg);
  return pages;
};

// ── FCR / multimodal transport document ──────────────────────────────────────
const fcr = (d) => {
  const { h, legs } = d;
  const pg = new Page();
  pg.text(30, 24, "FORWARDER'S CERTIFICATE OF RECEIPT / MULTIMODAL TRANSPORT DOCUMENT", 11, true);
  pg.text(30, 40, 'Non-negotiable unless consigned "to order". Goods received in apparent good order and condition, unless otherwise noted.', 7);
  const L = 30; const M = 297; const w = 268; let y = 56;
  pg.field(L, y, w, 62, 'Consignor', d.shipper).field(M, y, w, 62, 'FCR / MTD number', `${d.ref}${h.hbl_number ? `\nHBL ${h.hbl_number}` : ''}\nIssued ${day(h.shipment_date)}`);
  y += 62;
  pg.field(L, y, w, 62, 'Consignee', d.consignee).field(M, y, w, 62, 'Multimodal transport operator / forwarder', d.company);
  y += 62;
  pg.field(L, y, w, 40, 'Notify party', h.notify_party_1 || 'Same as consignee').field(M, y, w, 40, 'Place of receipt', h.pickup_address || label(h.origin_un_location_id));
  y += 40;
  pg.field(L, y, w, 34, 'Port of loading', label(h.origin_port_un_location_id)).field(M, y, w, 34, 'Port of discharge', label(h.destination_port_un_location_id));
  y += 34;
  pg.field(L, y, w, 34, 'Place of delivery', label(h.place_of_final_delivery_id) || h.delivery_address || label(h.destination_un_location_id)).field(M, y, w, 34, 'Incoterm / freight', `${label(h.inco_term_id) || '-'} / ${h.payment_terms || '-'}`);
  y += 40;
  pg.text(L, y, 'Routing', 8, true);
  y += 12;
  pg.box(L, y, W - 60, 12 + Math.max(1, legs.length) * 12);
  ['Leg', 'Mode', 'From', 'To', 'Carrier', 'Vessel / voyage / flight / vehicle', 'ETD', 'ETA'].forEach((c, i) => pg.text([32, 60, 100, 195, 290, 370, 470, 520][i], y + 2, c, 6, true));
  legs.forEach((l, i) => {
    const yy = y + 12 + i * 12;
    [l.leg_number || i + 1, l.transport_mode_type || '', label(l.from_location_id).slice(0, 22), label(l.to_location_id).slice(0, 22), label(l.carrier_id).slice(0, 18), [label(l.vessel_id), l.voyage_number, l.flight_number, l.carrier_vehicle_number].filter(Boolean).join(' ').slice(0, 26), day(l.etd_time), day(l.eta_time)]
      .forEach((v, k) => pg.text([32, 60, 100, 195, 290, 370, 470, 520][k], yy + 2, String(v), 7));
  });
  y += 24 + Math.max(1, legs.length) * 12;
  const cols = [[L, 80, 'Marks & Nos'], [110, 40, 'Pkgs'], [150, 60, 'Kind'], [210, 205, 'Description of goods'], [415, 60, 'Gross kg'], [475, 90, 'Volume m3']];
  pg.box(L, y, W - 60, 190);
  for (const [x, , c] of cols) { pg.text(x + 2, y + 2, c, 6, true); if (x > L) pg.line(x, y, x, y + 190); }
  pg.line(L, y + 12, W - 30, y + 12);
  let ry = y + 16;
  for (const p of d.pk.slice(0, 13)) { goodsLine(p).forEach((v, i) => pg.text(cols[i][0] + 2, ry, String(v).slice(0, Math.floor(cols[i][1] / 4)), 7)); ry += 12; }
  if (!d.pk.length && h.commodity) pg.para(212, ry, 200, h.commodity, 7, 10);
  y += 196;
  pg.field(L, y, W - 60, 28, 'Totals', `${h.pack_unit || d.pk.reduce((s, p) => s + (n(p.quantity) || 1), 0)} packages, gross ${n(h.gross_weight_unit).toFixed(2)} kg, ${n(h.volume_unit).toFixed(3)} m3${h.is_hazardous ? `; DG UN${String(h.haz_un_number || '').replace(/^UN/i, '')} ${label(h.haz_class_id)}` : ''}`);
  y += 34;
  pg.para(L, y, W - 60, 'Received the goods described above for forwarding to the consignee named above. Delivery against surrender of this document, duly endorsed where applicable, subject to the forwarder\'s standard trading conditions.', 7, 3);
  pg.field(M, y + 30, w, 60, `Place and date of issue: ${label(h.place_of_issue_id) || label(h.origin_un_location_id)} ${day(h.shipment_date)}`, `For ${d.companyName}\n\n\nAuthorised signature`);
  footer(pg, d, 'FCR');
  return [pg];
};

const DRAW = { cmr, packing, fcr };
const render = async (templateId, resId) => {
  const doc = byId(templateId);
  if (!doc) throw Object.assign(new Error('Print template not found'), { statusCode: 404 });
  const d = await jobData(resId);
  return { name: `${doc.name} ${d.ref}`, pdf: pdf(DRAW[doc.draw](d)), errors: null, data: d };
};

module.exports = { extraFor, byId, render, pdf, Page };
