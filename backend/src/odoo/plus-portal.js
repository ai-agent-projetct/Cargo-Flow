// What a customer can open in the portal: one of their shipments with its
// papers, milestones and emissions, and their invoices.
const { Op } = require('sequelize');
const R = require('./registry');
const { row, err, HM } = require('./dpw-ops');

const M = (m) => R.MODELS[m];
const MOVE = 'account.move';
// Papers meant for the customer; job cost, manifests and the like stay inside.
const PAPERS = new Set([3, 11, 20, 21, 22, 27, 28, 30, 37, 9001, 9002, 9003]);
const FINAL_BL = new Set([3, 11, 20]);

const mine = async (partner, id) => {
  const h = await row(HM, Number(id) || 0);
  if (!h || String(h.client_id) !== String(partner) || h.state === 'cancelled') throw err(404, 'Shipment not found');
  return h;
};
const papers = async (h) => (await require('./print').templatesOf(HM, h.id)).filter((t) => PAPERS.has(t.id) && (!FINAL_BL.has(t.id) || h.hbl_number)).map((t) => ({ id: t.id, name: t.name }));
const shipment = async (partner, id) => {
  const h = await mine(partner, id);
  const moves = [...new Set((await M('account.move.line').findAll({ where: { house_shipment_id: String(h.id) }, attributes: ['move_id'], raw: true })).map((l) => Number(l.move_id)))];
  const inv = moves.length ? await M(MOVE).findAll({ where: { id: { [Op.in]: moves }, partner_id: String(partner), state: 'posted', move_type: { [Op.in]: ['out_invoice', 'out_refund'] } }, raw: true }) : [];
  return { ...await require('./plus-links').shipmentJson(h.id), documents: await papers(h), invoices: inv.map((m) => ({ id: m.id, number: m.name })) };
};
const emissions = async (partner) => {
  const { emission } = require('./plus-ops');
  const hs = await M(HM).findAll({ where: { client_id: String(partner), state: { [Op.ne]: 'cancelled' } }, order: [['id', 'DESC']], limit: 500, raw: true });
  const by = new Map();
  for (const h of hs) { const e = await emission(h); const k = h.mode_type || 'other'; const v = by.get(k) || { mode: k, shipments: 0, kg: 0, unknown: 0 }; v.shipments += 1; if (e.kg) v.kg += Number(e.kg); else v.unknown += 1; by.set(k, v); }
  return [...by.values()].map((v) => ({ ...v, kg: Math.round(v.kg) }));
};
const document = async (partner, kind, id, doc, ctx) => {
  const print = require('./print');
  let tpl; let rec;
  if (kind === 'shipment') {
    const h = await mine(partner, id);
    tpl = (await papers(h)).find((t) => t.id === Number(doc)); rec = h.id;
  } else if (kind === 'invoice') {
    const m = await row(MOVE, Number(id) || 0);
    if (!m || String(m.partner_id) !== String(partner) || m.state !== 'posted' || !['out_invoice', 'out_refund'].includes(m.move_type)) throw err(404, 'Invoice not found');
    [tpl] = print.templatesFor(MOVE); rec = m.id;
  }
  if (!tpl) throw err(404, 'Document not found');
  const out = await print.renderPdf(tpl.id, rec, ctx);
  return { name: `${out.name}.pdf`, content: Buffer.from(out.pdf).toString('base64') };
};
module.exports = { shipment, emissions, document };
