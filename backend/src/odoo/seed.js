// Tables and reference data for the Agency clone.
//
// Tables: CREATE TABLE IF NOT EXISTS per model, then any upstream field the
// table lacks is added as a column. Reference data: the instance's own master
// records (agency-masters.json), loaded once into empty tables with their
// upstream ids, so action domains such as shipment_type_id = 1 mean exactly
// what they mean upstream.
const R = require('./registry');

// InnoDB keeps a row's short columns within 8126 bytes. Links to the clone's
// own records are integers in 40 characters: 20 are plenty and make room.
// Strict mode refuses the change rather than cut a value.
const narrowLinks = async (sequelize, m, cols) => {
  const links = Object.entries(R.fieldsOf(m)).filter(([k, f]) => f.type === 'many2one' && R.isOwn(f.relation) && cols[k] && /VARCHAR\(40\)/i.test(cols[k].type)).map(([k]) => k);
  if (!links.length) return;
  console.log(`  ${m}: making room in the table (${links.length} link columns)`);
  await sequelize.query(`ALTER TABLE \`${R.tableOf(m)}\` ${links.map((k) => `MODIFY \`${k}\` VARCHAR(20) CHARACTER SET ascii COLLATE ascii_general_ci NULL`).join(', ')}`);
};

const ensureOdooTables = async (sequelize) => {
  const qi = sequelize.getQueryInterface();
  const tables = new Set((await qi.showAllTables()).map((t) => t.tableName || t));
  for (const [m, Model] of Object.entries(R.MODELS)) {
    // A table that is there gets its new columns before sync adds their indexes.
    const there = tables.has(R.tableOf(m));
    if (!there) await Model.sync();
    const cols = await qi.describeTable(R.tableOf(m));
    for (const [name, attr] of Object.entries(Model.rawAttributes)) {
      if (cols[name]) continue;
      const add = () => qi.addColumn(R.tableOf(m), name, { type: attr.type, allowNull: true });
      await add().catch(async (e) => {
        if (!/Row size too large/i.test(`${e.message} ${(e.parent || {}).sqlMessage}`)) throw e;
        await narrowLinks(sequelize, m, cols);
        await add();
      });
    }
    if (there) await Model.sync();
  }
  await R.OgRef.sync();
  console.log(`  Agency clone tables ready (${Object.keys(R.MODELS).length} models)`);
};

const toRow = (m, rec) => {
  const fields = R.fieldsOf(m);
  const row = { id: rec.id, x_display: rec.display_name || null };
  for (const [k, f] of R.storedFields(m)) {
    if (!(k in rec)) continue;
    let v = rec[k];
    if (v === false) v = f.type === 'boolean' ? false : null;
    else if (f.type === 'many2one') v = Array.isArray(v) ? String(v[0]) : (v == null ? null : String(v));
    else if (f.type === 'datetime' && v) v = new Date(`${String(v).replace(' ', 'T')}Z`);
    row[k] = v;
  }
  void fields;
  return row;
};

const seedOdooMasters = async () => {
  const data = R.MASTER_DATA;
  const starter = require('./starter');
  if (!data || !data.records) {
    const seeded = await starter.seed();
    console.log(`  ${R.INSTANCE} clone: no ${R.CONF.prefix}-masters.json yet${seeded.length ? ` - Odoo starter data seeded (${seeded.length} models)` : ' - reference data not loaded'}`);
    return;
  }
  // The extracted masters replace the starter set seeded before they existed.
  const cleared = await starter.clear();
  if (cleared.length) console.log(`  ${R.INSTANCE} clone: starter data replaced by the instance masters (${cleared.join(', ')})`);
  let own = 0;
  let refs = 0;
  // Very large reference lists (UN locations, ports, cities) sit in a separate
  // gzipped <prefix>-masters-bulk.json.gz, read only here so the service does
  // not keep them in memory.
  const bulkFile = require('path').join(__dirname, R.CONF.dir, `${R.CONF.prefix}-masters-bulk.json.gz`);
  const bulk = require('fs').existsSync(bulkFile) ? JSON.parse(require('zlib').gunzipSync(require('fs').readFileSync(bulkFile)).toString('utf8')).records || {} : {};
  for (const [m, rows] of [...Object.entries(data.records), ...Object.entries(bulk)]) {
    if (!Array.isArray(rows) || !rows.length) continue;
    if (R.isOwn(m)) {
      const Model = R.MODELS[m];
      if (await Model.count()) continue;
      for (let i = 0; i < rows.length; i += 500) {
        await Model.bulkCreate(rows.slice(i, i + 500).map((r) => toRow(m, r)), { validate: false });
      }
      own += rows.length;
    } else if (!R.isExternal(m)) {
      if (await R.OgRef.count({ where: { model: m } })) continue;
      const shaped = rows.map((r) => {
        const d = {};
        for (const [k, v] of Object.entries(r)) d[k] = Array.isArray(v) && v.length === 2 && typeof v[1] === 'string' ? v[0] : v;
        return { model: m, ref_id: String(r.id), name: r.display_name || r.name || String(r.id), data: d };
      });
      for (let i = 0; i < shaped.length; i += 500) await R.OgRef.bulkCreate(shaped.slice(i, i + 500));
      refs += rows.length;
    }
  }
  console.log(`  Agency clone masters: ${own} records, ${refs} reference rows`);

  if (R.INSTANCE === 'dpw') { require('./methods'); await require('./dpw-gaps').seedGaps(); await require('./plus-core').seedPlus(); }

  // The company record carries the logo and address the printed documents use.
  if (R.COMPANY) {
    const c = R.COMPANY;
    const row = await R.OgRef.findOne({ where: { model: 'res.company', ref_id: String(c.id) } });
    const flat = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, Array.isArray(v) && v.length === 2 && typeof v[1] === 'string' ? v[0] : v]));
    if (row) {
      const data = typeof row.data === 'string' ? JSON.parse(row.data) : (row.data || {});
      if (!data.logo && flat.logo) await row.update({ data: { ...data, ...flat } });
    } else {
      await R.OgRef.create({ model: 'res.company', ref_id: String(c.id), name: c.name, data: flat });
    }
  }
};

module.exports = { ensureOdooTables, seedOdooMasters };
