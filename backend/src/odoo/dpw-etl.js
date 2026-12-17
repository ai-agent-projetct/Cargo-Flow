// ETL > Importer: DP World's Excel data import, on the instance's own import
// templates (etl.model.mapper, 58 of them, with their 620 column mappings).
//   Download Template File -> fill it -> Process & Validate File-Data (splits
//   the sheets into chunks) -> Process Data (checks every row, logs problems)
//   -> Process Import (creates / updates the records) -> Revoke / Reset.
// Plus the discrepancy log, Create Mapping Data, ETL Operation batches.
// The mappings point at ir.model.fields ids; dpw-etl-fields.json gives each id
// its model and field (read from the instance on 2026-12-17).
const { Op } = require('sequelize');
const R = require('./registry');
const { button } = require('./methods');
const { registerCompute } = require('./orm');

const orm = () => require('./orm');
const M = (m) => R.MODELS[m];
const F = (m) => R.fieldsOf(m) || {};
const own = (m) => R.isOwn(m) && M(m);
const err = (status, message) => Object.assign(new Error(message), { statusCode: status });
const idOf = (v) => (Array.isArray(v) ? v[0] : v);
const list = (v) => { if (Array.isArray(v)) return v; try { return v ? JSON.parse(v) : []; } catch (e) { return []; } };
const FIELDS = require('../odoo-instances/dpw/dpw-etl-fields.json');
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const download = (filename, content) => ({ type: 'cf.download', download: { filename, mime: XLSX_MIME, encoding: 'base64', content } });
const notify = (message) => ({ type: 'cf.notify', message });

const IMP = 'etl.data.importer';
const MAP = 'etl.model.mapper';
const FM = 'etl.field.mapper';
const PROC = 'etl.data.processor';
const CHUNK = 'etl.data.chunk';
const MSG = 'etl.data.importer.message';
const DISC = 'etl.data.discrepancy';
if (!own(IMP) || !own(MAP) || !own(FM)) return;

// ── Templates ────────────────────────────────────────────────────────────────
const raw = async (m, where, order = [['id', 'ASC']]) => (own(m) ? M(m).findAll({ where, order, raw: true }) : []);
const one = async (m, id) => (own(m) && id ? M(m).findByPk(idOf(id), { raw: true }) : null);
const columnsOf = async (mapperId) => (await raw(FM, { model_mapper_id: String(mapperId) }, [['sequence', 'ASC'], ['id', 'ASC']]))
  .map((c) => ({ ...c, target: FIELDS[c.field_id] || null, ident: FIELDS[c.identification_field_id] || null }))
  .filter((c) => c.target && c.target[1] !== 'x_etl_other_data' && c.target[1] !== 'x_etl_code_executed');
const modelOf = async (mp) => ((await columnsOf(mp.id))[0] || { target: [null] }).target[0];
// The template and its child templates (one sheet each), parent first.
const family = async (mp) => {
  const out = [mp];
  for (const c of await raw(MAP, { parent_id: String(mp.id), active: { [Op.not]: false } })) out.push(...(await family(c)));
  return out;
};
const sheetName = (s) => String(s).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);

const label = (v) => (Array.isArray(v) ? v[1] : (v === false || v == null ? '' : v));
const template = async (mp, withData) => {
  const XLSX = require('xlsx');
  const wb = XLSX.utils.book_new();
  for (const m of await family(mp)) {
    const cols = await columnsOf(m.id);
    const aoa = [cols.map((c) => c.field_label || c.target[1])];
    const model = cols[0] && cols[0].target[0];
    if (withData && model && own(model)) {
      const recs = await orm().searchRead(model, [], cols.map((c) => c.target[1]).filter((k) => F(model)[k]), { limit: 5000 });
      for (const r of recs) aoa.push(cols.map((c) => { const v = r[c.target[1]]; return Array.isArray(v) && typeof v[0] === 'number' && v.length === 2 && typeof v[1] === 'string' ? v[1] : (Array.isArray(v) ? v.join(',') : label(v)); }));
    }
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = aoa[0].map((h) => ({ wch: Math.max(12, String(h).length + 2) }));
    XLSX.utils.book_append_sheet(wb, ws, sheetName(m.name || `Sheet${wb.SheetNames.length + 1}`));
  }
  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
};
button(MAP, 'download_template_file', async (ids) => {
  const mp = await one(MAP, ids[0]);
  return download(`${mp.name}.xlsx`, await template(mp, !!mp.download_with_data));
});
button(MAP, 'clear_mapper_cache', async () => true);
button(IMP, 'action_download_template_file', async (ids) => {
  const imp = await one(IMP, ids[0]);
  const mp = await one(MAP, imp.model_mapper_id);
  if (!mp) throw err(422, 'Choose the ETL model template first.');
  return download(`${mp.name}.xlsx`, await template(mp, !!mp.download_with_data));
});

// ── Status, as the instance computes it ──────────────────────────────────────
const chunksOf = (id) => raw(CHUNK, { importer_id: String(id) }, [['sheet_index', 'ASC'], ['chunk_index', 'ASC']]);
const procsOf = (id) => raw(PROC, { importer_id: String(id) }, [['sequence', 'ASC'], ['id', 'ASC']]);
const stateOf = async (r) => {
  const ch = await chunksOf(r.id);
  if (!ch.length) return 'to_process';
  const pr = await procsOf(r.id);
  if (pr.length && pr.every((p) => p.is_processed)) return pr.some((p) => p.state === 'fail') && !pr.some((p) => p.state === 'done' || p.state === 'partial_fail') ? 'fail' : 'done';
  if (r.is_import_started) return 'importing';
  if (ch.every((c) => c.state !== 'to_process')) return 'in_process';
  return r.is_chunk_processing_started ? 'chunk_processed' : 'chunk_created';
};
registerCompute(IMP, 'state', stateOf);
registerCompute(IMP, 'is_all_chunks_done', async (r) => { const ch = await chunksOf(r.id); return !!ch.length && ch.every((c) => c.state !== 'to_process'); });
registerCompute(IMP, 'generated_record_ids', async (r) => { const ids = (await procsOf(r.id)).flatMap((p) => list(p.generated_record_ids)); return ids.length ? JSON.stringify(ids) : false; });

// ── Process & Validate File-Data: read the workbook into chunks ──────────────
const readBook = (b64) => {
  const XLSX = require('xlsx');
  if (!b64) throw err(422, 'Upload the Excel file to import first.');
  let wb;
  try { wb = XLSX.read(Buffer.from(String(b64), 'base64'), { type: 'buffer', cellDates: true }); } catch (e) { throw err(422, 'The file could not be read as an Excel workbook.'); }
  return wb.SheetNames.map((n) => ({ name: n, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null }) }));
};
button(IMP, 'action_process_excel_file', async (ids, kw, ctx) => {
  const imp = await one(IMP, ids[0]);
  const mp = await one(MAP, imp.model_mapper_id);
  if (!mp) throw err(422, 'Choose the ETL model template first.');
  if (await stateOf(imp) !== 'to_process') throw err(422, 'This file was processed already: Reset it first.');
  const sheets = readBook(imp.import_file);
  const fam = await family(mp);
  const size = Number(imp.chunk_size) > 0 ? Number(imp.chunk_size) : 500;
  let made = 0;
  for (const [i, m] of fam.entries()) {
    const sh = sheets.find((s) => s.name.trim().toLowerCase() === sheetName(m.name).trim().toLowerCase()) || (i === 0 ? sheets[0] : sheets[i]);
    if (!sh || !sh.rows.length) { if (i === 0) throw err(422, `The sheet for "${m.name}" is missing or empty.`); continue; }
    const head = sh.rows[0].map((h) => (h == null ? '' : String(h).trim()));
    const cols = await columnsOf(m.id);
    const missing = cols.filter((c) => c.is_required && !head.includes(c.field_label)).map((c) => c.field_label);
    if (missing.length) throw err(422, `Sheet "${sh.name}": required column(s) missing: ${missing.join(', ')}. Download the template to see the expected columns.`);
    const body = sh.rows.slice(1).map((r, k) => ({ n: k + 2, r })).filter(({ r }) => r.some((v) => v !== null && v !== ''));
    for (let s = 0, c = 0; s < body.length; s += size, c += 1) {
      const part = body.slice(s, s + size);
      await orm().create(CHUNK, {
        name: `${m.name} #${c + 1}`, importer_id: imp.id, model_mapper_id: m.id, company_id: imp.company_id || false, chunk_size: size, initial_chunk_size: size, chunk_index: c + 1,
        sheet_index: i, sheet_name: sh.name, chunk_start_row: part[0].n, chunk_end_row: part[part.length - 1].n, chunk_data: JSON.stringify(part), chunk_columns: JSON.stringify(head), state: 'to_process',
      }, ctx);
      made += 1;
    }
  }
  if (!made) throw err(422, 'The file has no data rows.');
  await M(IMP).update({ process_data: 'validated', import_date: orm().today() }, { where: { id: imp.id } });
  return notify(`${made} chunk(s) created. Next: Process Data.`);
});

// ── Values: one cell to a field value ────────────────────────────────────────
const SKIP = Symbol('skip');
const findBy = async (model, field, value) => {
  if (!own(model) && model !== 'res.partner') return [];
  const f = F(model);
  const key = field && f[field] ? field : (f.name ? 'name' : null);
  let ids = key ? await orm().search(model, [[key, '=', value]], { limit: 3 }) : [];
  if (!ids.length && f.code && key !== 'code') ids = await orm().search(model, [['code', '=', value]], { limit: 3 });
  if (!ids.length) ids = (await orm().nameSearch(model, String(value), [], '=ilike', 3)).map((x) => x[0]);
  return ids;
};
const cellValue = async (c, v, ctx) => {
  const [model, name] = c.target;
  const f = F(model)[name];
  if (v === null || v === undefined || v === '') return c.default_value ? c.default_value : SKIP;
  if (!f) return SKIP;
  const s = v instanceof Date ? v.toISOString() : String(v).trim();
  switch (f.type) {
    case 'boolean': return /^(1|true|yes|y|x)$/i.test(s);
    case 'integer': { const x = Number(s); if (!Number.isFinite(x)) throw new Error(`"${s}" is not a whole number`); return Math.round(x); }
    case 'float': case 'monetary': { const x = Number(s.replace(/,/g, '')); if (!Number.isFinite(x)) throw new Error(`"${s}" is not a number`); return x; }
    case 'date': { const d = v instanceof Date ? v : new Date(s); if (Number.isNaN(d.getTime())) throw new Error(`"${s}" is not a date`); return d.toISOString().slice(0, 10); }
    case 'datetime': { const d = v instanceof Date ? v : new Date(s); if (Number.isNaN(d.getTime())) throw new Error(`"${s}" is not a date/time`); return d.toISOString().slice(0, 19).replace('T', ' '); }
    case 'selection': {
      const sel = f.selection || [];
      const hit = sel.find(([k, l]) => k === s || String(l).toLowerCase() === s.toLowerCase());
      if (!hit) throw new Error(`"${s}" is not one of: ${sel.map((x) => x[1]).join(', ')}`);
      return hit[0];
    }
    case 'many2one': case 'many2many': {
      const rel = f.relation;
      const out = [];
      for (const part of (f.type === 'many2many' ? s.split(/\s*[,;]\s*/) : [s]).filter(Boolean)) {
        let found = await findBy(rel, c.ident && c.ident[0] === rel ? c.ident[1] : null, part);
        if (!found.length && c.create_if_not_exists && own(rel)) found = [await orm().create(rel, { [F(rel).name ? 'name' : (c.ident && c.ident[1]) || 'name']: part }, ctx)];
        if (!found.length) throw new Error(`${R.U.models[rel] ? R.U.models[rel].description || rel : rel} "${part}" was not found`);
        out.push(found[0]);
      }
      return f.type === 'many2one' ? out[0] : [[6, 0, out]];
    }
    default: return s;
  }
};
// A row to { vals, errors }, each error naming its column.
const rowVals = async (cols, head, row, ctx) => {
  const vals = {};
  const errors = [];
  for (const c of cols) {
    const k = head.indexOf(c.field_label);
    const v = k < 0 ? null : row[k];
    if ((v === null || v === '') && c.is_required && !c.default_value) { errors.push({ column: c.field_label, data: '', msg: `${c.field_label} is required` }); continue; }
    try {
      const x = await cellValue(c, v, ctx);
      if (x !== SKIP) vals[c.target[1]] = x;
    } catch (e) { errors.push({ column: c.field_label, data: v == null ? '' : String(v), msg: e.message }); }
  }
  return { vals, errors };
};
const identity = async (m, cols, vals) => {
  const model = cols[0].target[0];
  const keys = [...list(m.record_identifier_field_ids).map((id) => (FIELDS[id] ? FIELDS[id][1] : 'x_etl_identifier')), ...cols.filter((c) => c.is_identifier_field).map((c) => c.target[1])]
    .filter((k, i, a) => a.indexOf(k) === i && vals[k] !== undefined && vals[k] !== null && vals[k] !== '' && M(model) && (M(model).rawAttributes[k] || k === 'name'));
  if (!keys.length) return [];
  return orm().search(model, keys.map((k) => [k, '=', vals[k]]), { limit: 5 });
};

// ── Process Data: check every row, log problems, queue the rows ──────────────
const logMsg = (imp, proc, chunk, sheet, n, e, rawRow, ctx) => orm().create(MSG, {
  name: e.msg, row_number: n, sheet_index: String(sheet), column_name: e.column || '', data: e.data || '', raw_data: JSON.stringify(rawRow).slice(0, 4000),
  data_importer_id: imp.id, data_processor_id: proc || false, chunk_id: chunk || false, company_id: imp.company_id || false, is_runtime_error: !!e.runtime,
}, ctx);
button(IMP, 'action_generate_chunks_data', async (ids, kw, ctx) => {
  const imp = await one(IMP, ids[0]);
  const chunks = (await chunksOf(imp.id)).filter((c) => c.state === 'to_process');
  if (!chunks.length) throw err(422, 'There is nothing left to process.');
  await M(IMP).update({ is_chunk_processing_started: true }, { where: { id: imp.id } });
  const procs = new Map((await procsOf(imp.id)).map((p) => [`${p.sheet_index}`, p]));
  let bad = 0;
  let total = 0;
  for (const ch of chunks) {
    const m = await one(MAP, ch.model_mapper_id);
    const cols = await columnsOf(m.id);
    const head = list(ch.chunk_columns);
    if (!procs.has(`${ch.sheet_index}`)) {
      const pid = await orm().create(PROC, { name: `${m.name} (${ch.sheet_name})`, sequence: Number(ch.sheet_index) + 1, sheet_index: ch.sheet_index, sheet_name: ch.sheet_name, importer_id: imp.id, model_mapper_id: m.id, state: 'to_do', process_data: '[]', company_id: imp.company_id || false, total_count: 0 }, ctx);
      procs.set(`${ch.sheet_index}`, await one(PROC, pid));
    }
    const proc = procs.get(`${ch.sheet_index}`);
    const queue = list(proc.process_data);
    for (const { n, r } of list(ch.chunk_data)) {
      total += 1;
      // Checking only: related records are looked up, nothing is created yet.
      const { errors } = await rowVals(cols.map((c) => ({ ...c, create_if_not_exists: false })), head, r, ctx);
      const soft = errors.filter((e) => !/was not found$/.test(e.msg) || !cols.find((c) => c.field_label === e.column && c.create_if_not_exists));
      for (const e of soft) await logMsg(imp, proc.id, ch.id, ch.sheet_index, n, e, r, ctx);
      if (soft.length) bad += 1;
      queue.push({ n, r, ok: !soft.length });
    }
    proc.process_data = JSON.stringify(queue);
    await M(PROC).update({ process_data: proc.process_data, total_count: queue.length }, { where: { id: proc.id } });
    await M(CHUNK).update({ state: 'processed', is_chunk_processing_started: true }, { where: { id: ch.id } });
  }
  return notify(`${total} row(s) checked${bad ? `, ${bad} with problems (see Discrepancy Log)` : ', no problems'}. Next: Process Import.`);
});

// ── Process Import: create / update the records ──────────────────────────────
const importProc = async (imp, proc, ctx) => {
  const m = await one(MAP, proc.model_mapper_id);
  const cols = await columnsOf(m.id);
  const model = cols[0] && cols[0].target[0];
  const ch = (await raw(CHUNK, { importer_id: String(imp.id), sheet_index: proc.sheet_index }))[0];
  const head = ch ? list(ch.chunk_columns) : [];
  const op = imp.discrepancy_operation || m.operation || 'skip_row';
  const made = list(proc.generated_record_ids);
  let ok = 0; let skip = 0; let fail = 0;
  const skipped = new Set((await raw(MSG, { data_processor_id: String(proc.id), is_skipped: true })).map((x) => x.row_number));
  await M(PROC).update({ state: 'in_process', process_start_datetime: new Date() }, { where: { id: proc.id } });
  for (const { n, r } of list(proc.process_data)) {
    if (skipped.has(n)) { skip += 1; continue; }
    if (!model || (!own(model) && model !== 'res.partner')) { fail += 1; await logMsg(imp, proc.id, false, proc.sheet_index, n, { msg: `${model || 'This template'} is not part of the clone`, runtime: true }, r, ctx); continue; }
    try {
      const { vals, errors } = await rowVals(cols, head, r, ctx);
      if (errors.length) { fail += 1; for (const e of errors) await logMsg(imp, proc.id, false, proc.sheet_index, n, { ...e, runtime: true }, r, ctx); continue; }
      const found = await identity(m, cols, vals);
      if (found.length && op === 'skip_row') { skip += 1; continue; }
      if (found.length && op === 'update_existing') { await orm().write(model, [found[0]], vals, ctx); ok += 1; continue; }
      made.push(await orm().create(model, vals, ctx));
      ok += 1;
    } catch (e) { fail += 1; await logMsg(imp, proc.id, false, proc.sheet_index, n, { msg: e.message, runtime: true }, r, ctx); }
  }
  const state = fail && !ok ? 'fail' : (fail ? 'partial_fail' : 'done');
  await M(PROC).update({ state, is_processed: true, generated_record_ids: JSON.stringify(made), import_success_count: ok, import_skip_count: skip, import_fail_count: fail, process_date: orm().today(), process_end_datetime: new Date() }, { where: { id: proc.id } });
  return { ok, skip, fail };
};
button(IMP, 'action_start_data_processing', async (ids, kw, ctx) => {
  const imp = await one(IMP, ids[0]);
  if (await stateOf(imp) !== 'in_process') throw err(422, 'Process the data first.');
  await M(IMP).update({ is_import_started: true, process_date: orm().today() }, { where: { id: imp.id } });
  const t = { ok: 0, skip: 0, fail: 0 };
  for (const p of await procsOf(imp.id)) { const x = await importProc(imp, p, ctx); t.ok += x.ok; t.skip += x.skip; t.fail += x.fail; }
  return notify(`Imported ${t.ok}, skipped ${t.skip}, failed ${t.fail}.`);
});
button(PROC, 'process_data_import', async (ids, kw, ctx) => { const p = await one(PROC, ids[0]); const x = await importProc(await one(IMP, p.importer_id), p, ctx); return notify(`Imported ${x.ok}, skipped ${x.skip}, failed ${x.fail}.`); });

// ── Revoke / Reset ───────────────────────────────────────────────────────────
const revokeProc = async (p, ctx) => {
  const m = await one(MAP, p.model_mapper_id);
  const model = m && (await modelOf(m));
  const ids = list(p.generated_record_ids).map(Number).filter(Boolean);
  let n = 0;
  if (model && ids.length) {
    const live = await orm().search(model, [['id', 'in', ids]]);
    for (const id of live.reverse()) {
      try { await orm().unlink(model, [id], ctx); n += 1; } catch (e) {
        if (F(model).active) { await orm().write(model, [id], { active: false }, ctx); n += 1; }
      }
    }
  }
  await M(PROC).update({ is_revoked: true, revoked_count: n }, { where: { id: p.id } });
  return n;
};
button(IMP, 'revoke_imported_data', async (ids, kw, ctx) => {
  let n = 0;
  for (const id of ids) {
    for (const p of (await procsOf(id)).reverse()) n += await revokeProc(p, ctx);
    await M(IMP).update({ is_revoked: true }, { where: { id } });
  }
  return notify(`${n} imported record(s) removed or archived.`);
});
button(PROC, 'revoke_imported_data', async (ids, kw, ctx) => { let n = 0; for (const id of ids) n += await revokeProc(await one(PROC, id), ctx); return notify(`${n} imported record(s) removed or archived.`); });
const reset = async (id) => {
  for (const m of [MSG, DISC]) if (own(m)) await M(m).destroy({ where: { [m === MSG ? 'data_importer_id' : 'importer_id']: String(id) } });
  await M(PROC).destroy({ where: { importer_id: String(id) } });
  await M(CHUNK).destroy({ where: { importer_id: String(id) } });
  await M(IMP).update({ is_chunk_processing_started: false, is_import_started: false, is_revoked: false, process_data: null, is_action_executed: false }, { where: { id } });
};
button(IMP, 'action_button_reset', async (ids) => { for (const id of ids) await reset(id); return true; });
button(PROC, 'action_reset_data_processor', async (ids) => {
  await M(PROC).update({ state: 'to_do', is_processed: false, import_success_count: 0, import_skip_count: 0, import_fail_count: 0, generated_record_ids: null }, { where: { id: { [Op.in]: ids } } });
  await M(MSG).destroy({ where: { data_processor_id: { [Op.in]: ids.map(String) }, is_runtime_error: true } });
  return true;
});
const noPython = async () => { throw err(422, 'Auto Action Code is Python that the instance runs on its server; the clone does not execute it. The import itself does not need it.'); };
button(IMP, 'action_execute_python_code', noPython);
button(PROC, 'action_re_execute_python_code', noPython);
button(CHUNK, 'action_generate_chunk_data', async () => true);

// Upload zip file: the workbook inside the zip becomes the import file.
button(IMP, 'upload_files', async (ids) => {
  const imp = await one(IMP, ids[0]);
  if (!imp.zip_file) throw err(422, 'Choose the zip file first.');
  const { CFB } = require('xlsx');
  let z;
  try { z = CFB.read(Buffer.from(String(imp.zip_file), 'base64'), { type: 'buffer' }); } catch (e) { throw err(422, 'The file is not a zip archive.'); }
  const k = z.FullPaths.findIndex((p) => /\.(xlsx|xls)$/i.test(p));
  if (k < 0) throw err(422, 'The zip has no Excel file inside.');
  await M(IMP).update({ import_file: Buffer.from(z.FileIndex[k].content).toString('base64'), import_filename: z.FullPaths[k].split('/').pop(), is_file_uploaded: true }, { where: { id: imp.id } });
  return notify(`${z.FullPaths[k].split('/').pop()} loaded from the zip.`);
});

// ── Discrepancy report and log ───────────────────────────────────────────────
const msgBook = async (where, title) => {
  const XLSX = require('xlsx');
  const ms = await raw(MSG, where, [['data_importer_id', 'ASC'], ['sheet_index', 'ASC'], ['row_number', 'ASC']]);
  const aoa = [['Sheet', 'Row', 'Column', 'Value', 'Problem', 'Runtime', 'Skipped']];
  for (const m of ms) aoa.push([m.sheet_index, m.row_number, m.column_name, m.data, m.name, m.is_runtime_error ? 'Yes' : '', m.is_skipped ? 'Yes' : '']);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), sheetName(title));
  return { b64: XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }), n: ms.length };
};
button(IMP, 'action_generate_discrepancy_excel_report', async (ids) => {
  const { b64 } = await msgBook({ data_importer_id: String(ids[0]) }, 'Discrepancy');
  await M(IMP).update({ discrepancy_excel_report_file: b64 }, { where: { id: ids[0] } });
  return download(`Discrepancy Report ${ids[0]}.xlsx`, b64);
});
const openList = (m, name, domain) => ({ type: 'ir.actions.act_window', id: `m:${m}`, name, res_model: m, domain, views: [[false, 'list'], [false, 'form']] });
button(IMP, 'action_open_messages', async (ids) => openList(MSG, 'Discrepancy Log(s)', [['data_importer_id', 'in', ids]]));
button(IMP, 'action_open_chunks', async (ids) => openList(CHUNK, 'Chunks', [['importer_id', 'in', ids]]));
button(IMP, 'action_open_data_processor', async (ids) => openList(PROC, 'Data Processor', [['importer_id', 'in', ids]]));
button(IMP, 'action_open_data_discrepancy', async (ids) => openList(DISC, 'Discrepancy Action', [['importer_id', 'in', ids]]));
button(IMP, 'action_open_records', async (ids) => {
  const imp = await one(IMP, ids[0]);
  const model = await modelOf(await one(MAP, imp.model_mapper_id));
  const recs = (await procsOf(imp.id)).filter((p) => String(p.model_mapper_id) === String(imp.model_mapper_id)).flatMap((p) => list(p.generated_record_ids));
  return openList(model, 'Records', [['id', 'in', recs.map(Number)]]);
});
button(MSG, 'action_mark_skipped', async (ids) => { await M(MSG).update({ is_skipped: true }, { where: { id: { [Op.in]: ids } } }); return true; });
button(MSG, 'action_mark_not_skipped', async (ids) => { await M(MSG).update({ is_skipped: false }, { where: { id: { [Op.in]: ids } } }); return true; });

// A log line becomes a discrepancy to settle by hand: create, update, link, skip.
if (own(DISC)) {
  button(MSG, 'action_generate_discrepancy', async (ids, kw, ctx) => {
    for (const id of ids) {
      const m = await one(MSG, id);
      const p = await one(PROC, m.data_processor_id);
      const mp = p && (await one(MAP, p.model_mapper_id));
      await orm().create(DISC, { importer_id: m.data_importer_id, data_processor_id: m.data_processor_id || false, import_message_id: m.id, raw_data: m.raw_data, data: m.raw_data, res_model: mp ? await modelOf(mp) : false, operation: 'skip_row', state: 'to_do', error_message: m.name, company_id: m.company_id || false }, ctx);
    }
    return openList(DISC, 'Discrepancy Action', [['import_message_id', 'in', ids]]);
  });
  const discRow = async (d, ctx) => {
    const p = await one(PROC, d.data_processor_id);
    const mp = await one(MAP, p.model_mapper_id);
    const cols = await columnsOf(mp.id);
    const ch = (await raw(CHUNK, { importer_id: String(p.importer_id), sheet_index: p.sheet_index }))[0];
    return { mp, cols, ...(await rowVals(cols, ch ? list(ch.chunk_columns) : [], list(d.raw_data), ctx)) };
  };
  button(DISC, 'action_validate_data', async (ids, kw, ctx) => {
    for (const id of ids) {
      const d = await one(DISC, id);
      const { mp, cols, vals, errors } = await discRow(d, ctx);
      const found = errors.length ? [] : await identity(mp, cols, vals);
      await M(DISC).update({ state: errors.length ? 'fail' : 'to_process', error_message: errors.length ? errors.map((e) => `${e.column}: ${e.msg}`).join('; ').slice(0, 250) : null, possible_ids: found.length ? JSON.stringify(found) : null }, { where: { id } });
    }
    return true;
  });
  const setOp = (op) => async (ids) => { await M(DISC).update({ operation: op, state: 'to_process' }, { where: { id: { [Op.in]: ids } } }); return true; };
  button(DISC, 'action_create_new', setOp('create_new'));
  button(DISC, 'action_update_existing', setOp('update_existing'));
  button(DISC, 'action_skip_row', setOp('skip_row'));
  button(DISC, 'action_link_existing', async (ids, kw, ctx) => {
    for (const id of ids) {
      const d = await one(DISC, id);
      const { mp, cols, vals } = await discRow(d, ctx);
      const found = list(d.possible_ids).length ? list(d.possible_ids) : await identity(mp, cols, vals);
      if (!found.length) throw err(422, 'No existing record matches this row: use Create New or Skip Row.');
      await M(DISC).update({ operation: 'update_existing', state: 'done', generated_record_ids: JSON.stringify([found[0]]) }, { where: { id } });
    }
    return true;
  });
  button(DISC, 'action_process_discrepancy', async (ids, kw, ctx) => {
    for (const id of ids) {
      const d = await one(DISC, id);
      if (d.operation === 'skip_row') { await M(DISC).update({ state: 'done' }, { where: { id } }); continue; }
      const { mp, cols, vals, errors } = await discRow(d, ctx);
      if (errors.length) { await M(DISC).update({ state: 'fail', error_message: errors.map((e) => `${e.column}: ${e.msg}`).join('; ').slice(0, 250) }, { where: { id } }); continue; }
      const model = cols[0].target[0];
      try {
        const found = d.operation === 'update_existing' ? (list(d.possible_ids).length ? list(d.possible_ids) : await identity(mp, cols, vals)) : [];
        let rid;
        if (found.length) { await orm().write(model, [found[0]], vals, ctx); rid = found[0]; } else rid = await orm().create(model, vals, ctx);
        await M(DISC).update({ state: 'done', generated_record_ids: JSON.stringify([rid]), error_message: null }, { where: { id } });
      } catch (e) { await M(DISC).update({ state: 'fail', error_message: e.message.slice(0, 250) }, { where: { id } }); }
    }
    return true;
  });
}
if (own('etl.master.data.discrepancy')) {
  button('etl.master.data.discrepancy', 'action_resolve_discrepancy', async (ids) => { await M('etl.master.data.discrepancy').update({ state: 'done' }, { where: { id: { [Op.in]: ids } } }); return true; });
}

// ── ETL Operation: a batch of import steps ───────────────────────────────────
if (own('etl.data.operation')) {
  const OPN = 'etl.data.operation';
  const steps = (id) => raw(IMP, { operation_id: String(id) }, [['sequence', 'ASC'], ['id', 'ASC']]);
  button(OPN, 'revoke_imported_data', async (ids, kw, ctx) => {
    let n = 0;
    for (const id of ids) for (const s of (await steps(id)).reverse()) { for (const p of (await procsOf(s.id)).reverse()) n += await revokeProc(p, ctx); await M(IMP).update({ is_revoked: true }, { where: { id: s.id } }); }
    return notify(`${n} imported record(s) removed or archived.`);
  });
  button(OPN, 'action_generate_grand_discrepancy_excel_report', async (ids) => {
    const st = await steps(ids[0]);
    const { b64 } = await msgBook({ data_importer_id: { [Op.in]: st.map((s) => String(s.id)) } }, 'Grand Discrepancy');
    await M(OPN).update({ discrepancy_excel_report_file: b64 }, { where: { id: ids[0] } });
    return download(`Grand Discrepancy Report ${ids[0]}.xlsx`, b64);
  });
}

// ── Create Mapping Data: scan a customer's own file against a template ───────
const MC = 'etl.data.mapping.create';
if (own(MC)) {
  const headOf = (w) => {
    const [sh] = readBook(w.import_file);
    const k = Math.max(0, Number(w.header_row_index) || 0);
    return { head: (sh.rows[k] || []).map((h) => (h == null ? '' : String(h).trim())), rows: sh.rows.slice(k + 1).filter((r) => r.some((v) => v !== null && v !== '')) };
  };
  button(MC, 'action_scan_file', async (ids) => {
    const w = await one(MC, ids[0]);
    if (!w.model_mapper_id) throw err(422, 'Choose the ETL model template first.');
    const { head } = headOf(w);
    if (!head.filter(Boolean).length) throw err(422, 'No column names were found on the header row.');
    await M(MC).update({ sheet_columns: JSON.stringify(head.filter(Boolean)), state: 'scanned' }, { where: { id: w.id } });
    return true;
  });
  button(MC, 'action_open_create_child_mapper_wizard', async (ids) => {
    const w = await one(MC, ids[0]);
    return { type: 'ir.actions.act_window', name: 'Add Child Mapping', res_model: MC, target: 'new', views: [[false, 'form']], context: { default_parent_id: w.id, default_import_file: w.import_file, default_import_filename: w.import_filename, default_header_row_index: w.header_row_index, default_company_id: w.company_id } };
  });
  const mapping = async (w) => {
    const cols = await columnsOf(w.model_mapper_id);
    const sheet = list(w.sheet_columns);
    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    return cols.map((c) => ({ c, col: sheet.find((h) => norm(h) === norm(c.field_label)) || sheet.find((h) => norm(h) === norm(c.target[1])) || '' }));
  };
  button(MC, 'action_download_mapping', async (ids) => {
    const XLSX = require('xlsx');
    const w = await one(MC, ids[0]);
    if (w.state !== 'scanned') throw err(422, 'Scan the file first.');
    const aoa = [['Template Column', 'Field', 'Type', 'Required', 'Your File Column']];
    for (const { c, col } of await mapping(w)) aoa.push([c.field_label, c.target[1], c.field_ttype, c.is_required ? 'Yes' : '', col]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Mapping');
    const b64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
    await M(MC).update({ mapping_file: b64 }, { where: { id: w.id } });
    return download('Mapping.xlsx', b64);
  });
  // Values in the file's related-record columns that the clone does not have.
  button(MC, 'action_create_master_data', async (ids, kw, ctx) => {
    const w = await one(MC, ids[0]);
    if (w.state !== 'scanned') throw err(422, 'Scan the file first.');
    const { head, rows } = headOf(w);
    if (own('etl.create.master.data')) await M('etl.create.master.data').destroy({ where: { mapping_id: String(w.id) } });
    let n = 0;
    for (const { c, col } of await mapping(w)) {
      const f = F(c.target[0])[c.target[1]];
      if (!col || !f || !['many2one', 'many2many'].includes(f.type) || !own(f.relation)) continue;
      const k = head.indexOf(col);
      const values = [...new Set(rows.flatMap((r) => String(r[k] ?? '').split(f.type === 'many2many' ? /\s*[,;]\s*/ : /\n/)).map((s) => s.trim()).filter(Boolean))];
      const missing = [];
      for (const v of values) if (!(await findBy(f.relation, c.ident && c.ident[1], v)).length) missing.push(v);
      if (!missing.length) continue;
      await orm().create('etl.create.master.data', { mapping_id: w.id, field_mapper_id: c.id, excel_field: col, sheet_rows: JSON.stringify(missing), has_records: false, master_data_mapping: f.relation }, ctx);
      n += 1;
    }
    return notify(n ? `${n} column(s) have values missing from the master data: see the list below.` : 'Every related value in the file already exists.');
  });
  button(MC, 'action_download_mapping_data', async (ids) => {
    const XLSX = require('xlsx');
    const md = own('etl.create.master.data') ? await raw('etl.create.master.data', { mapping_id: String(ids[0]) }) : [];
    const aoa = [['Column', 'Master', 'Missing Value']];
    for (const r of md) for (const v of list(r.sheet_rows)) aoa.push([r.excel_field, r.master_data_mapping, v]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Master Data');
    const b64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
    await M(MC).update({ mapping_data_file: b64 }, { where: { id: ids[0] } });
    return download('Master Data Mapping.xlsx', b64);
  });
}
if (own('etl.create.master.data')) {
  const CM = 'etl.create.master.data';
  button(CM, 'create_records', async (ids, kw, ctx) => {
    let n = 0;
    for (const id of ids) {
      const r = await one(CM, id);
      const model = r.master_data_mapping;
      if (!own(model)) throw err(422, `${model} is not part of the clone.`);
      const made = list(r.record_ids);
      for (const v of list(r.sheet_rows)) {
        if ((await findBy(model, null, v)).length) continue;
        made.push(await orm().create(model, { [F(model).name ? 'name' : 'code']: v, ...(F(model).code && F(model).name ? { code: String(v).slice(0, 16) } : {}) }, ctx));
        n += 1;
      }
      await M(CM).update({ record_ids: JSON.stringify(made), has_records: !!made.length }, { where: { id } });
    }
    return notify(`${n} master record(s) created.`);
  });
  button(CM, 'revoke_records', async (ids, kw, ctx) => {
    let n = 0;
    for (const id of ids) {
      const r = await one(CM, id);
      const live = await orm().search(r.master_data_mapping, [['id', 'in', list(r.record_ids).map(Number)]]);
      if (live.length) { await orm().unlink(r.master_data_mapping, live, ctx); n += live.length; }
      await M(CM).update({ record_ids: null, has_records: false }, { where: { id } });
    }
    return notify(`${n} master record(s) removed.`);
  });
}

module.exports = { columnsOf, template, stateOf };
