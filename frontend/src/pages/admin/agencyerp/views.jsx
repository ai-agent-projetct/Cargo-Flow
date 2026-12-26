import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronLeft, ChevronRight, Search, Filter, Layers, X, Plus, Trash2, ChevronDown, Eye, GripVertical, Paperclip, Users, Clock, Settings,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  rpc, pyEval, parseArch, children, modifiersOf, pyExpr, displayCell, toWriteValue, saveDownload, apiBase,
} from './runtime';
import { FieldWidget } from './fields';
import {
  CalendarBody, GraphBody, KanbanBody, PivotBody, ViewSwitcher, modesOf,
} from './multiview';
import api from '../../../services/api';
import { useAuth } from '../../../context/AuthContext';

// Form, list and search views of the Agency clone. Each one walks the
// upstream view XML (fields_view_get) and renders it with Odoo's layout
// rules: header buttons and statusbar, button box, title, group columns,
// notebook pages, x2many sub-lists, list columns with optional/invisible
// columns and decorations, search fields, filters and group-bys.

const errMsg = (e) => e.response?.data?.message || e.message || 'Something went wrong';
const cls = (node) => (node.getAttribute('class') || '');
// Clone records have integer ids; contacts (CargoFlo organizations) UUIDs.
const recordId = (id) => (Number.isFinite(Number(id)) ? Number(id) : id);

// ── Form ─────────────────────────────────────────────────────────────────────
const O2MList = ({ name, field, viewField, values, mode, setRows, rows, parentValues, onOpenRow }) => {
  const tree = viewField?.views?.tree;
  const arch = useMemo(() => (tree ? parseArch(tree.arch) : null), [tree]);
  const subFields = tree?.fields || {};
  const cols = arch ? children(arch).filter((n) => n.tagName === 'field' && !modifiersOf(n, {}).columnInvisible && n.getAttribute('invisible') !== '1' && n.getAttribute('optional') !== 'hide') : [];
  const editable = arch && arch.getAttribute('editable');
  const edit = mode === 'edit' && !modifiersOf({ getAttribute: () => null }, values).readonly;
  if (!arch) return <span className="text-[12px] text-slate-400">{(values[name] || []).length} line(s)</span>;
  const live = (rows || []).filter((r) => r.op !== 'delete');
  const setCell = (idx, fname, v) => setRows(name, rows.map((r, i) => (i === idx ? { ...r, values: { ...r.values, [fname]: v }, op: r.op === 'keep' ? 'update' : r.op } : r)));
  const sums = cols.filter((c) => c.getAttribute('sum'));
  // <control><create string context/></control>: "Add a line", "Add a section", "Add a note".
  const control = children(arch).find((n) => n.tagName === 'control');
  const creates = control ? children(control).filter((n) => n.tagName === 'create').map((n) => {
    const m = /'default_display_type'\s*:\s*'(\w+)'/.exec(n.getAttribute('context') || '');
    return { label: n.getAttribute('string') || 'Add a line', values: m ? { display_type: m[1] } : {} };
  }) : [{ label: 'Add a line', values: {} }];
  const nameCol = cols.find((c) => c.getAttribute('name') === 'name');
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-slate-300">
            {cols.map((c) => {
              const f = subFields[c.getAttribute('name')] || {};
              return <th key={c.getAttribute('name')} className={`px-2 py-1.5 font-semibold text-slate-700 whitespace-nowrap ${['integer', 'float', 'monetary'].includes(f.type) ? 'text-right' : 'text-left'}`}>{c.getAttribute('string') || f.string}</th>;
            })}
            {edit && <th className="w-6" />}
          </tr>
        </thead>
        <tbody>
          {rows && rows.map((r, idx) => (r.op === 'delete' ? null : (r.values.display_type === 'line_section' || r.values.display_type === 'line_note') ? (
            // Section / note lines span the row (section_and_note_one2many).
            <tr key={r.key} className={`border-b border-slate-100 ${r.values.display_type === 'line_section' ? 'bg-slate-100 font-bold' : 'italic'}`}>
              <td colSpan={cols.length} className="px-2 py-1">
                {edit && nameCol
                  ? <input className="w-full bg-transparent outline-none border-b border-slate-300" placeholder={r.values.display_type === 'line_section' ? 'Section' : 'Note'} value={r.values.name || ''} onChange={(e) => setCell(idx, 'name', e.target.value)} />
                  : <span className="whitespace-pre-wrap">{r.values.name || ''}</span>}
              </td>
              {edit && (
                <td className="px-1">
                  <button type="button" title="Delete" onClick={() => setRows(name, rows.map((x, i) => (i === idx ? { ...x, op: 'delete' } : x)))}>
                    <Trash2 size={13} className="text-slate-400 hover:text-red-600" />
                  </button>
                </td>
              )}
            </tr>
          ) : (
            <tr key={r.key} className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer" onClick={() => !(edit && editable) && onOpenRow(name, idx)}>
              {cols.map((c) => {
                const fname = c.getAttribute('name');
                const f = subFields[fname];
                const mods = modifiersOf(c, { ...r.values, parent: parentValues });
                return (
                  <td key={fname} className={`px-2 py-1 ${f && ['integer', 'float', 'monetary'].includes(f.type) ? 'text-right tabular-nums' : ''}`} onClick={(e) => edit && editable && e.stopPropagation()}>
                    {edit && editable && !mods.readonly
                      ? <FieldWidget field={f} node={c} value={r.values[fname]} record={r.values} onChange={(v) => setCell(idx, fname, v)} readonly={false} />
                      : (mods.invisible ? null : displayCell(f, r.values[fname]))}
                  </td>
                );
              })}
              {edit && (
                <td className="px-1" onClick={(e) => e.stopPropagation()}>
                  <button type="button" title="Delete" onClick={() => setRows(name, rows.map((x, i) => (i === idx ? { ...x, op: x.op === 'create' ? 'delete' : 'delete' } : x)))}>
                    <Trash2 size={13} className="text-slate-400 hover:text-red-600" />
                  </button>
                </td>
              )}
            </tr>
          )))}
          {sums.length > 0 && (
            <tr className="font-semibold">
              {cols.map((c) => {
                const fname = c.getAttribute('name');
                return <td key={fname} className="px-2 py-1 text-right tabular-nums">{c.getAttribute('sum') ? displayCell(subFields[fname], live.reduce((s, r) => s + (Number(r.values[fname]) || 0), 0)) : ''}</td>;
              })}
            </tr>
          )}
        </tbody>
      </table>
      {edit && (
        <div className="mt-1 flex gap-4">
          {creates.map((c) => (
            <button key={c.label} type="button" className="text-[13px] text-primary-600 hover:underline"
              onClick={() => (editable || c.values.display_type ? setRows(name, [...rows, { key: `new${Date.now()}`, op: 'create', values: { ...c.values } }]) : onOpenRow(name, -1))}>
              {c.label}
            </button>
          ))}
        </div>
      )}
      {!edit && field && null}
    </div>
  );
};

// An arch switch (create / edit / delete / duplicate / archive) left on.
const archOn = (root, attr) => !['0', 'false', 'False'].includes(root.getAttribute(attr));

// Control-panel buttons of a list js_class (freight_management_charges,
// fm_service_job_charges, dpwdigital vendor_invoice_request templates).
const listControls = (jsClass, model) => {
  if (jsClass === 'house_bl_upload_list') return [{ label: 'BL Upload', method: 'cf_bl_upload', free: true }];
  if (jsClass === 'fm_inttra_sailing_schedule.fetch_schedules') {
    return [{ label: 'Import Schedules', menu: [
      { label: 'Upload Spreadsheet', method: 'cf_import_schedules', free: true },
      { label: 'Download Template', method: 'cf_schedule_template', free: true },
      { label: 'Fetch from INTTRA', method: 'cf_import_inttra', free: true },
    ] }];
  }
  if (jsClass !== 'shipment_charge_additional_button' && jsClass !== 'service_job_charge_additional_button') return [];
  const cost = /\.cost$/.test(model);
  const fromQuote = jsClass === 'service_job_charge_additional_button' || /^house\./.test(model);
  return [
    ...(fromQuote ? [{ label: 'Fetch From Quote', method: cost ? 'update_cost_charge_ids' : 'update_revenue_charge_ids' }] : []),
    ...(model === 'house.shipment.charge.cost' ? [{ label: 'Vendor Bill Request', method: 'action_vendor_invoice_request_from_charges', selection: true }] : []),
    { label: 'Fetch Tariff', menu: [
      cost ? { label: 'Fetch Buy Tariff', method: 'action_tariff_services_wizard', context: { tariff_type: 'buy_tariff' } }
        : { label: 'Fetch Sell Tariff', method: 'action_tariff_services_wizard', context: { tariff_type: 'sell_tariff' } },
      { label: 'Fetch from Charge-Master', method: 'action_tariff_services_wizard', context: { tariff_type: 'charge_master' } },
    ] },
    { label: 'Excel', menu: [
      { label: 'Download Charges (Excel)', method: 'action_charges_download', context: { excel_type: 'download' } },
      { label: 'Upload Charges (Excel)', method: 'action_charges_upload', context: { excel_type: 'upload' } },
    ] },
  ];
};

// Checks the instance's client runs before a save (CargoFlo modules:
// supplementary quote, air charge PP/CC, quote line rates).
const saveChecks = (model, v, dirty, inDialog) => {
  if (v.is_supplementary && dirty && !window.confirm('Are you sure you want to change the data in the Supplementary Quote?')) return false;
  if ('air_charge_type' in v && v.mode_type === 'air' && !v.air_charge_type
    && !window.confirm('You have not selected Payment Terms. Do you want to proceed?\nNote: If you select Cancel, the data will not be saved.')) return false;
  if (inDialog && model === 'shipment.quote.line') {
    const cost = parseFloat(v.cost_amount_rate) || 0;
    const sell = parseFloat(v.sell_amount_rate) || 0;
    if (cost < 0 || sell < 0) { window.alert('Invalid Rate\n\nCost Rate Per Unit and Sell Rate Per Unit must be greater than or equal to zero. Negative values are not allowed.'); return false; }
    if (cost === 0 && sell === 0 && !window.confirm('Cost/Sell Rate Per Unit Amount is Zero. Kindly recheck')) return false;
  }
  return true;
};

/** A sub-record opened from a one2many, in a dialog. */
const LineDialog = ({ model, values, onClose, onSave, readonly, parentCompany }) => {
  const [fv, setFv] = useState(null);
  const [vals, setVals] = useState(values);
  useEffect(() => { rpc(model, 'fields_view_get', [], { view_type: 'form' }).then(setFv).catch((e) => toast.error(errMsg(e))); }, [model]);
  const setLineValue = async (k, v) => {
    const next = { ...vals, [k]: v };
    setVals(next);
    const f = fv && fv.fields && fv.fields[k];
    if (!f || ['char', 'text', 'html', 'binary'].includes(f.type)) return;
    try {
      const res = await rpc(model, 'onchange', [{ company_id: parentCompany || false, ...next }, k]);
      if (res && res.value && Object.keys(res.value).length) setVals((s) => ({ ...s, ...res.value }));
      if (res && res.warning) toast(`${res.warning.title ? `${res.warning.title}: ` : ''}${res.warning.message}`, { icon: '⚠️', duration: 6000 });
    } catch (e) { /* onchange is best effort */ }
  };
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center pt-16 px-4">
      <div className="bg-white rounded shadow-xl w-full max-w-5xl max-h-[80vh] overflow-y-auto">
        <div className="flex items-center justify-between px-4 py-2 border-b">
          <h3 className="text-base font-semibold">{fv ? (parseArch(fv.arch).getAttribute('string') || 'Line') : 'Line'}</h3>
          <button type="button" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="p-4">
          {fv ? <ArchBody fv={fv} values={vals} mode={readonly ? 'readonly' : 'edit'} setValue={setLineValue} model={model} /> : 'Loading…'}
        </div>
        <div className="flex justify-end gap-2 px-4 py-2 border-t">
          {!readonly && <button type="button" className="px-3 py-1 rounded bg-primary-600 text-white text-[13px]" onClick={() => saveChecks(model, vals, true, true) && onSave(vals)}>Save &amp; Close</button>}
          {!readonly && !values.id && (
            <button type="button" className="px-3 py-1 rounded border text-[13px]"
              onClick={() => { if (saveChecks(model, vals, true, true)) { onSave(vals, true); setVals({}); } }}>Save &amp; New</button>
          )}
          <button type="button" className="px-3 py-1 rounded border text-[13px]" onClick={onClose}>{readonly ? 'Close' : 'Discard'}</button>
        </div>
      </div>
    </div>
  );
};

/** Renders a form view's XML. Shared by the main form, line dialogs and wizards. */
const ArchBody = ({
  fv, values, mode, setValue, model, onButton, rows = {}, setRows = () => {}, onOpenRow = () => {}, parentValues,
}) => {
  const root = useMemo(() => parseArch(fv.arch), [fv.arch]);
  const fields = fv.fields || {};
  const [pages, setPages] = useState({});
  const rec = parentValues ? { ...values, parent: parentValues } : values;

  const label = (fname, node) => (node && node.getAttribute('string')) || (fields[fname] && fields[fname].string) || fname;

  const fieldEl = (node, key) => {
    const fname = node.getAttribute('name');
    const f = fields[fname];
    const mods = modifiersOf(node, rec);
    if (mods.invisible || !f) return null;
    if (f.type === 'one2many' || (f.type === 'many2many' && !['many2many_tags', 'many2many_checkboxes'].includes(node.getAttribute('widget')) && f.views && f.views.tree)) {
      return <O2MList key={key} name={fname} field={f} viewField={f} values={values} mode={mods.readonly ? 'readonly' : mode} rows={rows[fname]} setRows={setRows} parentValues={values} onOpenRow={onOpenRow} />;
    }
    const domain = pyEval(node.getAttribute('domain') || f.domain || '[]', { ...rec, parent: parentValues }) || [];
    return (
      // fields_view_get already folds the field's own readonly into modifiers.
      <FieldWidget key={key} field={f} node={node} value={values[fname]} record={values} readonly={mode !== 'edit' || mods.readonly}
        onChange={(v) => setValue(fname, v)} setValue={setValue} domain={Array.isArray(domain) ? domain.filter((t) => !Array.isArray(t) || t[2] !== null) : []} />
    );
  };

  // Odoo's inner group: label/widget pairs flowing into `col` columns.
  const innerGroup = (node, key, style) => {
    const col = Number(node.getAttribute('col') || 2);
    const rowsOut = [];
    let cur = [];
    let width = 0;
    const push = (cell, span) => {
      if (width + span > col && cur.length) { rowsOut.push(cur); cur = []; width = 0; }
      cur.push(cell);
      width += span;
    };
    children(node).forEach((ch, i) => {
      const mods = modifiersOf(ch, rec);
      if (mods.invisible) return;
      if (ch.tagName === 'newline') { if (cur.length) rowsOut.push(cur); cur = []; width = 0; return; }
      if (ch.tagName === 'separator') {
        if (cur.length) rowsOut.push(cur);
        rowsOut.push([<td key={`s${i}`} colSpan={col} className="pt-3 pb-1"><div className="text-[13px] font-bold text-slate-800 border-b border-slate-300 pb-0.5">{ch.getAttribute('string')}</div></td>]);
        cur = []; width = 0;
        return;
      }
      if (ch.tagName === 'field') {
        const fname = ch.getAttribute('name');
        const f = fields[fname];
        if (!f) return;
        const span = Number(ch.getAttribute('colspan') || (ch.getAttribute('nolabel') === '1' ? 1 : 2));
        const req = modifiersOf(ch, rec).required || f.required;
        const isX2m = f.type === 'one2many' || (f.type === 'many2many' && !['many2many_tags', 'many2many_checkboxes'].includes(ch.getAttribute('widget')));
        if (ch.getAttribute('nolabel') === '1' || isX2m) {
          push(<td key={`f${i}`} colSpan={isX2m ? col : span} className="py-1 pr-3 align-top">{isX2m && ch.getAttribute('nolabel') !== '1' && <div className="text-[13px] font-semibold mb-1">{label(fname, ch)}</div>}{fieldEl(ch, `w${i}`)}</td>, isX2m ? col : span);
        } else {
          push(<td key={`l${i}`} className={`py-1 pr-3 align-top w-[1%] whitespace-nowrap text-[13px] font-semibold ${req && mode === 'edit' ? 'text-slate-900' : 'text-slate-800'}`}>{label(fname, ch)}{req && mode === 'edit' ? '' : ''}</td>, 1);
          push(<td key={`w${i}`} colSpan={Math.max(1, span - 1)} className={`py-1 pr-6 align-top ${req && mode === 'edit' ? 'bg-primary-50' : ''}`}>{fieldEl(ch, `x${i}`)}</td>, Math.max(1, span - 1));
        }
        return;
      }
      if (ch.tagName === 'label') {
        push(<td key={`lb${i}`} className="py-1 pr-3 align-top whitespace-nowrap text-[13px] font-semibold">{ch.getAttribute('string') || label(ch.getAttribute('for'))}</td>, 1);
        return;
      }
      push(<td key={`o${i}`} colSpan={Number(ch.getAttribute('colspan') || 1)} className="py-1 pr-3 align-top">{node2(ch, `n${i}`)}</td>, Number(ch.getAttribute('colspan') || 1));
    });
    if (cur.length) rowsOut.push(cur);
    return (
      <div key={key} className="min-w-0" style={style}>
        {node.getAttribute('string') && <div className="text-[13px] font-bold text-slate-800 border-b border-slate-300 pb-0.5 mb-1 uppercase tracking-wide">{node.getAttribute('string')}</div>}
        <table className="w-full"><tbody>{rowsOut.map((r, i) => <tr key={i}>{r}</tr>)}</tbody></table>
      </div>
    );
  };

  // Children in document order, text included ("<field/> %", "<td>Due Amount</td>").
  const mixed = (node, key) => [...node.childNodes].map((c, i) => (c.nodeType === 3
    ? (c.textContent.trim() ? <span key={`t${i}`} className="text-[13px]">{c.textContent}</span> : null)
    : node2(c, `${key}.${i}`)));

  const node2 = (node, key) => {
    if (!node || node.nodeType !== 1) return null;
    const tag = node.tagName;
    if (modifiersOf(node, rec).invisible) return null;
    const kids = () => children(node).map((c, i) => node2(c, `${key}.${i}`));
    switch (tag) {
      case 'form': case 'sheet': return <div key={key}>{kids()}</div>;
      case 'header': case 'footer': return null; // rendered by the caller
      case 'field': return fieldEl(node, key);
      case 'group': {
        const subs = children(node);
        if (subs.some((c) => c.tagName === 'group')) {
          const col = Number(node.getAttribute('col') || 2);
          return (
            <div key={key} className="mb-2">
              {node.getAttribute('string') && <div className="text-[13px] font-bold border-b border-slate-300 pb-0.5 mb-1 uppercase tracking-wide">{node.getAttribute('string')}</div>}
              <div className="grid gap-x-8" style={{ gridTemplateColumns: `repeat(${col}, minmax(0, 1fr))` }}>
                {subs.filter((c) => !modifiersOf(c, rec).invisible).map((c, i) => (c.tagName === 'group' ? innerGroup(c, `${key}.${i}`, { gridColumn: `span ${Math.min(col, Number(c.getAttribute('colspan') || 1))}` }) : <div key={`${key}.${i}`} style={{ gridColumn: '1 / -1' }}>{node2(c, `${key}.${i}`)}</div>))}
              </div>
            </div>
          );
        }
        return innerGroup(node, key);
      }
      case 'notebook': {
        const pgs = children(node).filter((p) => p.tagName === 'page' && !modifiersOf(p, rec).invisible);
        const active = pages[key] ?? 0;
        const idx = Math.min(active, pgs.length - 1);
        return (
          <div key={key} className="mt-4">
            <div className="flex flex-wrap border-b border-slate-300">
              {pgs.map((p, i) => (
                <button key={i} type="button" onClick={() => setPages((s) => ({ ...s, [key]: i }))}
                  className={`px-4 py-1.5 text-[13px] -mb-px border ${i === idx ? 'border-slate-300 border-b-white bg-white font-semibold text-slate-900 rounded-t' : 'border-transparent text-primary-600 hover:text-primary-600'}`}>
                  {p.getAttribute('string')}
                </button>
              ))}
            </div>
            <div className="pt-3">{pgs[idx] ? children(pgs[idx]).map((c, i) => node2(c, `${key}.p${idx}.${i}`)) : null}</div>
          </div>
        );
      }
      case 'separator': return <div key={key} className="mt-3 mb-1 text-[13px] font-bold border-b border-slate-300 pb-0.5 uppercase">{node.getAttribute('string')}</div>;
      case 'newline': return <div key={key} className="w-full" />;
      case 'label': return <label key={key} className="text-[13px] font-semibold mr-2">{node.getAttribute('string') || label(node.getAttribute('for'))}</label>;
      case 'button': {
        if (cls(node).includes('oe_stat_button')) return null;
        return (
          <button key={key} type="button" onClick={() => onButton && onButton(node)}
            className={`text-[13px] px-2 py-0.5 rounded ${/oe_highlight|btn-primary/.test(cls(node)) ? 'bg-primary-600 text-white' : 'text-primary-600 hover:underline'}`}>
            {node.getAttribute('string') || node.getAttribute('title') || ''}
          </button>
        );
      }
      case 'widget': return null;
      case 'h1': case 'h2': case 'h3': case 'h4': {
        const H = tag;
        return <H key={key} className={tag === 'h1' ? 'text-2xl font-semibold text-slate-900 my-1' : 'text-lg font-semibold my-1'}>{kids()}{node.childNodes.length === 1 && node.firstChild.nodeType === 3 ? node.textContent : null}</H>;
      }
      case 'div': {
        const c = cls(node);
        if (c.includes('oe_button_box') || c.includes('oe_chatter')) return null;
        if (c.includes('oe_title')) return <div key={key} className="mb-3">{kids()}</div>;
        return <div key={key} className={c.includes('o_row') ? 'flex items-center gap-2' : ''}>{mixed(node, key)}</div>;
      }
      case 'span': case 'strong': case 'b': case 'i': case 'p': case 'code': {
        const text = [...node.childNodes].filter((t) => t.nodeType === 3).map((t) => t.textContent).join('').trim();
        return <span key={key} className={`text-[13px] ${tag === 'strong' || tag === 'b' ? 'font-semibold' : ''}`}>{text}{kids()}</span>;
      }
      case 'table': {
        const t = cls(node);
        const rowsIn = children(node).flatMap((c) => (['tbody', 'thead'].includes(c.tagName) ? children(c) : [c]));
        return <table key={key} className={`text-[13px] ${t.includes('table') ? 'w-full border-collapse my-2' : ''}`}><tbody>{rowsIn.map((c, i) => node2(c, `${key}.${i}`))}</tbody></table>;
      }
      case 'tr': return <tr key={key}>{kids()}</tr>;
      case 'td': case 'th': {
        // Bootstrap 4 table colours, as the instance's sheet tables use them.
        const t = cls(node);
        const bg = t.includes('table-success') ? 'bg-[#c3e6cb]' : t.includes('table-danger') ? 'bg-[#f5c6cb]' : t.includes('table-info') ? 'bg-[#bee5eb]' : '';
        return <td key={key} className={`px-3 py-1.5 border border-slate-200 ${bg} ${tag === 'th' ? 'font-semibold' : ''}`}>{mixed(node, key)}</td>;
      }
      case 'ul': return <ul key={key} className="list-disc ml-5 text-[13px]">{kids()}</ul>;
      case 'li': return <li key={key}>{node.textContent}</li>;
      case 'hr': return <hr key={key} className="my-2" />;
      default: return null;
    }
  };
  void model;
  return node2(root, 'r');
};

/** many2one defaults arrive as ids; show their names. */
export const withNames = async (fields, vals) => {
  const out = { ...vals };
  for (const [k, v] of Object.entries(out)) {
    const f = fields[k];
    if (f && f.type === 'many2one' && v && !Array.isArray(v)) {
      const [pair] = await rpc(f.relation, 'name_get', [[v]]).catch(() => [[v, String(v)]]);
      out[k] = pair || [v, String(v)];
    }
  }
  return out;
};

/** Chatter as in Odoo 15: Send message / Log note, activities, attachments,
 * followers, and the change log (who, when, field old -> new). */
const Chatter = ({ model, id, stamp }) => {
  const { user } = useAuth();
  const [msgs, setMsgs] = useState([]);
  const [acts, setActs] = useState([]);
  const [atts, setAtts] = useState([]);
  const [fols, setFols] = useState([]);
  const [types, setTypes] = useState([]);
  const [composer, setComposer] = useState(null);
  const [note, setNote] = useState('');
  const [showAtts, setShowAtts] = useState(false);
  const [showFols, setShowFols] = useState(false);
  const [actDlg, setActDlg] = useState(null);
  const [done, setDone] = useState(null);
  const res = useMemo(() => [['res_model', '=', model], ['res_id', '=', id]], [model, id]);
  const load = useCallback(async () => {
    const safe = async (p, d) => { try { return await p; } catch (e) { return d; } };
    const [m, a, t, f] = await Promise.all([
      safe(rpc('mail.message', 'search_read', [[['model', '=', model], ['res_id', '=', id]]], { limit: 200 }), []),
      safe(rpc('mail.activity', 'search_read', [res]), []),
      safe(rpc('ir.attachment', 'search_read', [res]), []),
      safe(rpc('mail.followers', 'search_read', [res]), []),
    ]);
    setMsgs(m); setActs(a); setAtts(t); setFols(f);
  }, [model, id, res]);
  useEffect(() => { load(); }, [load, stamp]);
  const me = fols.find((f) => user && String(f.partner_id[0]) === String(user.id));
  const run = async (fn) => { try { await fn(); await load(); } catch (e) { toast.error(errMsg(e)); } };
  const post = () => run(async () => {
    await rpc(model, 'message_post', [[id]], { body: note, ...(composer === 'message' ? { message_type: 'email', subtype_xmlid: 'mail.mt_comment' } : {}) });
    setNote(''); setComposer(null);
  });
  const attach = (file) => file && run(async () => {
    const b64 = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1]); fr.onerror = no; fr.readAsDataURL(file); });
    await rpc('ir.attachment', 'create', [{ res_model: model, res_id: id, name: file.name, mimetype: file.type, datas: b64 }]);
    setShowAtts(true);
  });
  const download = (a) => run(async () => { const [r] = await rpc('ir.attachment', 'read', [[a.id]]); saveDownload({ filename: r.name, mime: r.mimetype, content: r.datas, encoding: 'base64' }); });
  const openActivity = async (a) => {
    let ts = types;
    if (!ts.length) { try { ts = await rpc('mail.activity.type', 'search_read', [[['res_model', '=', model]]]); setTypes(ts); } catch (e) { ts = []; } }
    const t = a ? null : ts[0];
    const due = (d) => new Date(Date.now() + (d || 0) * 86400000).toISOString().slice(0, 10);
    setActDlg(a ? { id: a.id, activity_type_id: a.activity_type_id[0], summary: a.summary || '', date_deadline: a.date_deadline, note: a.note || '' }
      : { activity_type_id: t ? t.id : 4, summary: '', date_deadline: due(t && t.delay_count), note: '' });
  };
  const saveActivity = (markDone) => run(async () => {
    const v = { activity_type_id: Number(actDlg.activity_type_id), summary: actDlg.summary, date_deadline: actDlg.date_deadline, note: actDlg.note };
    let aid = actDlg.id;
    if (aid) await rpc('mail.activity', 'write', [[aid], v]);
    else aid = await rpc('mail.activity', 'create', [{ ...v, res_model: model, res_id: id, user_id: user && user.id }]);
    if (markDone) await rpc('mail.activity', 'action_feedback', [[aid]], { feedback: '' });
    setActDlg(null);
  });
  const stateCls = { overdue: 'text-red-600', today: 'text-amber-600', planned: 'text-emerald-700' };
  const dueText = (a) => {
    const days = Math.round((new Date(`${a.date_deadline}T00:00:00`) - new Date(new Date().toDateString())) / 86400000);
    return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days === -1 ? 'Yesterday' : days > 0 ? `Due in ${days} days` : `${-days} days overdue`;
  };
  const btn = 'px-3 py-1 rounded text-[13px]';
  return (
    <div className="mt-4 bg-white border px-4 py-3">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <button type="button" className={`${btn} ${composer === 'message' ? 'bg-primary-600 text-white' : 'border border-slate-300'}`} onClick={() => setComposer(composer === 'message' ? null : 'message')}>Send message</button>
        <button type="button" className={`${btn} ${composer === 'note' ? 'bg-primary-600 text-white' : 'border border-slate-300'}`} onClick={() => setComposer(composer === 'note' ? null : 'note')}>Log note</button>
        <button type="button" className={`${btn} border border-slate-300`} onClick={() => openActivity(null)}>Schedule activity</button>
        <span className="flex-1" />
        <button type="button" title="Attachments" className="inline-flex items-center gap-1 text-[13px] text-slate-600" onClick={() => setShowAtts(!showAtts)}><Paperclip size={14} />{atts.length}</button>
        <button type="button" className={`text-[13px] ${me ? 'text-emerald-700' : 'text-slate-600'}`}
          onClick={() => run(async () => { if (me) await rpc('mail.followers', 'unlink', [[me.id]]); else await rpc('mail.followers', 'create', [{ res_model: model, res_id: id }]); })}>
          {me ? 'Following' : 'Follow'}
        </button>
        <div className="relative">
          <button type="button" title="Followers" className="inline-flex items-center gap-1 text-[13px] text-slate-600" onClick={() => setShowFols(!showFols)}><Users size={14} />{fols.length}</button>
          {showFols && (
            <div className="absolute right-0 z-30 mt-1 bg-white border shadow-lg rounded py-1 min-w-[200px] text-[13px]">
              {fols.length === 0 && <div className="px-3 py-1.5 text-slate-400">No followers</div>}
              {fols.map((f) => (
                <div key={f.id} className="flex items-center justify-between px-3 py-1.5 hover:bg-slate-100">
                  <span>{f.name || f.partner_id[1]}</span>
                  <button type="button" title="Remove" onClick={() => run(() => rpc('mail.followers', 'unlink', [[f.id]]))}><X size={12} /></button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {composer && (
        <div className="mb-3">
          {composer === 'message' && <div className="text-[12px] text-slate-500 mb-1">To: Followers of this document</div>}
          <textarea className="w-full border rounded p-2 text-[13px]" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={composer === 'message' ? 'Send a message to followers…' : 'Log an internal note…'} />
          <button type="button" disabled={!note.trim()} className="mt-1 px-3 py-1 rounded bg-primary-600 text-white text-[13px] disabled:opacity-50" onClick={post}>{composer === 'message' ? 'Send' : 'Log'}</button>
        </div>
      )}
      {showAtts && (
        <div className="mb-3 flex flex-wrap gap-2 items-center">
          {atts.map((a) => (
            <span key={a.id} className="inline-flex items-center gap-2 border rounded px-2 py-1 text-[12px]">
              <button type="button" className="text-primary-600 hover:underline" onClick={() => download(a)}>{a.name}</button>
              <button type="button" title="Delete" onClick={() => run(() => rpc('ir.attachment', 'unlink', [[a.id]]))}><X size={12} /></button>
            </span>
          ))}
          <label className="cursor-pointer px-2 py-1 rounded border border-dashed border-slate-400 text-[12px] text-slate-600 hover:bg-slate-100">
            Attach files
            <input type="file" className="hidden" onChange={(e) => attach(e.target.files[0])} />
          </label>
        </div>
      )}
      {acts.length > 0 && (
        <div className="mb-3">
          <div className="text-[12px] font-semibold text-slate-600 border-b pb-1 mb-1">Planned activities</div>
          {acts.map((a) => (
            <div key={a.id} className="py-1.5 text-[13px] flex flex-wrap items-center gap-2">
              <span className={`font-semibold ${stateCls[a.state] || ''}`}>{dueText(a)}:</span>
              <span className="font-semibold">{a.summary || a.activity_type_id[1]}</span>
              <span className="text-slate-500">for {a.user_id ? a.user_id[1] : '—'}</span>
              <button type="button" className="text-primary-600 text-[12px]" onClick={() => setDone({ id: a.id, feedback: '' })}>Mark Done</button>
              <button type="button" className="text-primary-600 text-[12px]" onClick={() => openActivity(a)}>Edit</button>
              <button type="button" className="text-primary-600 text-[12px]" onClick={() => run(() => rpc('mail.activity', 'unlink', [[a.id]]))}>Cancel</button>
              {done && done.id === a.id && (
                <span className="w-full flex gap-2 items-center">
                  <input className="flex-1 border rounded px-2 py-1 text-[13px]" placeholder="Write Feedback" value={done.feedback} onChange={(e) => setDone({ ...done, feedback: e.target.value })} />
                  <button type="button" className="px-3 py-1 rounded bg-primary-600 text-white text-[12px]" onClick={() => run(async () => { await rpc('mail.activity', 'action_feedback', [[a.id]], { feedback: done.feedback }); setDone(null); })}>Done</button>
                  <button type="button" className="text-[12px]" onClick={() => setDone(null)}>Discard</button>
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      {actDlg && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center pt-16 px-4">
          <div className="bg-white rounded shadow-xl w-full max-w-2xl">
            <div className="flex items-center justify-between px-4 py-2 border-b"><h3 className="text-base">Schedule Activity</h3><button type="button" onClick={() => setActDlg(null)}><X size={16} /></button></div>
            <div className="p-4 grid grid-cols-2 gap-3 text-[13px]">
              <label className="flex flex-col gap-1">Activity Type
                <select className="border rounded px-2 py-1" value={actDlg.activity_type_id} onChange={(e) => {
                  // As in Odoo, a new activity's due date follows the type's delay.
                  const t = types.find((x) => String(x.id) === e.target.value);
                  setActDlg({ ...actDlg, activity_type_id: e.target.value, ...(!actDlg.id && t ? { date_deadline: new Date(Date.now() + (t.delay_count || 0) * 86400000).toISOString().slice(0, 10) } : {}) });
                }}>
                  {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1">Due Date
                <input type="date" className="border rounded px-2 py-1" value={actDlg.date_deadline} onChange={(e) => setActDlg({ ...actDlg, date_deadline: e.target.value })} />
              </label>
              <label className="flex flex-col gap-1">Summary
                <input className="border rounded px-2 py-1" placeholder="e.g. Discuss proposal" value={actDlg.summary} onChange={(e) => setActDlg({ ...actDlg, summary: e.target.value })} />
              </label>
              <label className="flex flex-col gap-1">Assigned to
                <input className="border rounded px-2 py-1 bg-slate-50" readOnly value={(user && (user.name || user.email)) || ''} />
              </label>
              <label className="col-span-2 flex flex-col gap-1">Note
                <textarea className="border rounded px-2 py-1" rows={3} placeholder="Log a note..." value={actDlg.note} onChange={(e) => setActDlg({ ...actDlg, note: e.target.value })} />
              </label>
            </div>
            <div className="flex gap-2 px-4 py-2 border-t">
              <button type="button" className="px-3 py-1 rounded bg-primary-600 text-white text-[13px]" onClick={() => saveActivity(false)}>{actDlg.id ? 'Save' : 'Schedule'}</button>
              {!actDlg.id && <button type="button" className="px-3 py-1 rounded border border-slate-300 text-[13px]" onClick={() => saveActivity(true)}>Mark as Done</button>}
              <button type="button" className="px-3 py-1 rounded border border-slate-300 text-[13px]" onClick={() => setActDlg(null)}>Discard</button>
            </div>
          </div>
        </div>
      )}
      {msgs.length === 0 && <div className="text-[12px] text-slate-400">No messages yet.</div>}
      {msgs.map((m) => (
        <div key={m.id} className={`py-2 border-t first:border-t-0 text-[13px] ${m.message_type === 'comment' ? 'bg-slate-50 px-2' : ''}`}>
          <div className="text-[12px] text-slate-500"><span className="font-semibold text-slate-700">{m.author_name || 'System'}</span> · {m.date}{m.message_type === 'comment' ? ' · Note' : ''}</div>
          {/* Server-built bodies (activity done) are HTML escaped on the server; user text stays text. */}
          {m.body && (m.message_type === 'notification' && /^<p>/.test(m.body)
            ? <div dangerouslySetInnerHTML={{ __html: m.body }} />
            : <div className="whitespace-pre-wrap">{m.body}</div>)}
          {(m.tracking_values || []).map((t, i) => (
            <div key={i} className="text-[12px]"><span className="text-slate-500">{t.label}:</span> {t.old || '—'} <span className="text-slate-400">→</span> <span className="font-medium">{t.new || '—'}</span></div>
          ))}
        </div>
      ))}
    </div>
  );
};

/** The full record view: control panel, header, sheet, chatter. */
export const FormView = ({
  model, id, fv, actionContext = {}, onBack, onOpenAction, onCreated, title, crumbs = null,
}) => {
  const [record, setRecord] = useState(null);
  const [changes, setChanges] = useState({});
  const [rows, setRowsState] = useState({});
  const [mode, setMode] = useState(id ? 'readonly' : 'edit');
  const [busy, setBusy] = useState(false);
  const [lineDlg, setLineDlg] = useState(null);
  const [ask, setAsk] = useState(null);
  const root = useMemo(() => parseArch(fv.arch), [fv.arch]);
  const fields = useMemo(() => fv.fields || {}, [fv.fields]);
  const values = useMemo(() => ({ ...(record || {}), ...changes }), [record, changes]);

  const loadRows = useCallback(async (rec) => {
    const out = {};
    for (const [fname, f] of Object.entries(fields)) {
      if (f.type !== 'one2many' && !(f.type === 'many2many' && f.views && f.views.tree)) continue;
      const ids = Array.isArray(rec[fname]) ? rec[fname] : [];
      const sub = f.views && f.views.tree;
      const subFields = sub ? Object.keys(sub.fields || {}) : ['display_name'];
      const data = ids.length ? await rpc(f.relation, 'read', [ids, subFields]) : [];
      out[fname] = data.map((d) => ({ key: `r${d.id}`, id: d.id, op: 'keep', values: d }));
    }
    setRowsState(out);
  }, [fields]);

  const load = useCallback(async () => {
    try {
      if (id) {
        const [rec] = await rpc(model, 'read', [[recordId(id)], [...Object.keys(fields), 'display_name']]);
        setRecord(rec || {});
        await loadRows(rec || {});
      } else {
        const defaultsFromCtx = Object.fromEntries(Object.entries(actionContext).filter(([k]) => k.startsWith('default_')).map(([k, v]) => [k.slice(8), v]));
        const d = await rpc(model, 'default_get', [Object.keys(fields)], { context: actionContext });
        const merged = await withNames(fields, { ...d, ...defaultsFromCtx });
        setRecord({});
        setChanges(merged);
        setRowsState(Object.fromEntries(Object.entries(fields).filter(([, f]) => f.type === 'one2many').map(([k]) => [k, []])));
      }
    } catch (e) { toast.error(errMsg(e)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, id]);
  useEffect(() => { setChanges({}); setMode(id ? 'readonly' : 'edit'); load(); }, [load, id]);

  const setValue = async (k, v) => {
    setChanges((c) => ({ ...c, [k]: v }));
    const node = root.querySelector(`field[name="${k}"]`);
    if (node && node.getAttribute('on_change') === '1') {
      try {
        const res = await rpc(model, 'onchange', [{ ...values, [k]: v }, k]);
        if (res && res.value && Object.keys(res.value).length) setChanges((c) => ({ ...c, ...res.value }));
        if (res && res.warning) toast(`${res.warning.title ? `${res.warning.title}: ` : ''}${res.warning.message}`, { icon: '⚠️', duration: 6000 });
      } catch (e) { /* onchange is best effort */ }
    }
  };
  const setRows = (k, list) => { setRowsState((r) => ({ ...r, [k]: list })); setChanges((c) => ({ ...c, [`__rows_${k}`]: Date.now() })); };

  const buildVals = () => {
    const out = {};
    for (const [k, v] of Object.entries(changes)) {
      if (k.startsWith('__rows_')) continue;
      const f = fields[k];
      if (!f || f.type === 'one2many') continue;
      if (f.type === 'many2many' && rows[k]) continue;
      out[k] = f.type === 'many2many' ? [[6, 0, v || []]] : toWriteValue(f, v);
    }
    for (const [k, list] of Object.entries(rows)) {
      const f = fields[k];
      if (!f) continue;
      const cmds = [];
      for (const r of list) {
        const vals = Object.fromEntries(Object.entries(r.values).filter(([fk]) => fk !== 'id' && fk !== 'display_name').map(([fk, fv2]) => [fk, toWriteValue((f.views?.tree?.fields || {})[fk], fv2)]));
        if (r.op === 'create') cmds.push([0, 0, vals]);
        else if (r.op === 'update') cmds.push([1, r.id, vals]);
        else if (r.op === 'delete' && r.id) cmds.push([2, r.id]);
      }
      if (cmds.length) out[k] = cmds;
    }
    return out;
  };

  const save = async () => {
    if (!saveChecks(model, values, Object.keys(changes).length > 0 || !id, false)) return false;
    // js_class="partner_form" (freight_base): warn about a contact with the same name and e-mail.
    if (root.getAttribute('js_class') === 'partner_form') {
      let dup = false;
      try { dup = await rpc(model, 'check_duplicate', [id ? recordId(id) : false, values.name || false, values.email || false]); } catch (e) { dup = false; }
      if (dup && !window.confirm('Warning\n\nRecord(s) with the same name and email address already exist. Are you sure you want to save this record?')) return false;
    }
    setBusy(true);
    try {
      const vals = buildVals();
      if (id) {
        if (Object.keys(vals).length) await rpc(model, 'write', [[recordId(id)], vals]);
        setChanges({});
        setMode('readonly');
        await load();
      } else {
        const newId = await rpc(model, 'create', [vals], { context: actionContext });
        toast.success('Record created');
        onCreated(newId);
      }
      return true;
    } catch (e) {
      toast.error(errMsg(e));
      return false;
    } finally { setBusy(false); }
  };

  const discard = () => { if (!id) { onBack(); return; } setChanges({}); setMode('readonly'); load(); };

  const onButton = async (node) => {
    const type = node.getAttribute('type');
    const name = node.getAttribute('name');
    if (node.getAttribute('confirm') && !window.confirm(node.getAttribute('confirm'))) return;
    if (mode === 'edit' && Object.keys(changes).length && !(await save())) return;
    const recId = recordId(id);
    if (!recId) return;
    const ctx = { ...actionContext, ...(pyEval(node.getAttribute('context') || '{}', { ...values, active_id: recId, active_ids: [recId], id: recId }) || {}) };
    try {
      if (type === 'object') {
        const res = await rpc(model, name, [[recId]], { context: ctx });
        await handleResult(res, recId, ctx);
      } else if (type === 'action') {
        // name is the action's id, or its XML id (e.g. account.action_move_line_select).
        onOpenAction({ type: 'ir.actions.act_window', id: /^\d+$/.test(name) ? Number(name) : name, context: ctx }, { active_id: recId, active_model: model });
      }
    } catch (e) { toast.error(errMsg(e)); }
  };

  // What a button returned: an action to open, a question to ask, a file.
  const handleResult = async (res, recId, ctx) => {
    if (!res || typeof res !== 'object' || !res.type) { await load(); return; }
    if (['cf.input', 'cf.bulk'].includes(res.type)) { setAsk({ ...res, recId, ctx }); return; }
    if (res.type === 'cf.download') {
      saveDownload(res.download);
      await load();
      return;
    }
    if (res.type === 'cf.url') { if (res.newTab) window.open(res.url, '_blank', 'noopener'); else window.location.assign(res.url); return; }
    if (res.type === 'cf.notify') { toast.success(res.message); await load(); return; }
    onOpenAction(res, { active_id: recId, active_model: model });
  };
  const answer = async (value) => {
    const q = ask;
    setAsk(null);
    try {
      const res = await rpc(model, q.method, [[q.recId]], { value, context: q.ctx });
      await handleResult(res, q.recId, q.ctx);
    } catch (e) { toast.error(errMsg(e)); }
  };

  const openRow = (fname, idx) => {
    const f = fields[fname];
    const list = rows[fname] || [];
    setLineDlg({ fname, idx, model: f.relation, values: idx >= 0 ? list[idx].values : {} });
  };
  const saveRow = (vals, again) => {
    const { fname, idx } = lineDlg;
    const list = rows[fname] || [];
    if (idx >= 0) setRows(fname, list.map((r, i) => (i === idx ? { ...r, values: vals, op: r.op === 'keep' ? 'update' : r.op } : r)));
    else setRows(fname, [...list, { key: `new${Date.now()}`, op: 'create', values: vals }]);
    if (!again) setLineDlg(null);
  };

  const [formMenu, setFormMenu] = useState(false);
  // Actions the instance binds to the model (Send Job Cost Sheet...).
  const [bound, setBound] = useState([]);
  useEffect(() => {
    api.get(`${apiBase()}/bindings`, { params: { model } }).then((r) => setBound(r.data.result || [])).catch(() => setBound([]));
  }, [model]);
  if (!record) return <div className="p-6 text-[13px] text-slate-400">Loading…</div>;

  const header = children(root).find((n) => n.tagName === 'header');
  const sheet = children(root).find((n) => n.tagName === 'sheet') || root;
  const box = sheet.querySelector ? [...sheet.querySelectorAll('div')].find((d) => cls(d).includes('oe_button_box')) : null;
  const statusNode = header ? children(header).find((n) => n.tagName === 'field' && n.getAttribute('widget') === 'statusbar') : null;
  const statusField = statusNode ? fields[statusNode.getAttribute('name')] : null;
  const visibleStates = statusNode ? (statusNode.getAttribute('statusbar_visible') || '').split(',').filter(Boolean) : [];
  const curState = statusNode ? values[statusNode.getAttribute('name')] : null;
  const recName = values.display_name || values.name || (id ? `#${id}` : 'New');
  // The form's Action menu, as the instance shows it: Archive / Unarchive when
  // the form has the active field, Duplicate and Delete unless the arch says no.
  const formAct = (fn) => async () => { try { await fn(); } catch (e) { toast.error(errMsg(e)); } };
  const formActs = [
    ...('active' in fields && archOn(root, 'archive') ? [values.active === false
      ? ['Unarchive', formAct(async () => { await rpc(model, 'action_unarchive', [[recordId(id)]]); await load(); })]
      : ['Archive', formAct(async () => { if (!window.confirm('Are you sure that you want to archive this record?')) return; await rpc(model, 'action_archive', [[recordId(id)]]); await load(); })]] : []),
    ...(archOn(root, 'duplicate') && archOn(root, 'create') ? [['Duplicate', formAct(async () => { const nid = await rpc(model, 'copy', [recordId(id)]); toast.success('Record duplicated.'); onCreated(nid); })]] : []),
    ...(archOn(root, 'delete') ? [['Delete', formAct(async () => { if (!window.confirm('Are you sure you want to delete this record?')) return; await rpc(model, 'unlink', [[recordId(id)]]); onBack(); })]] : []),
    ...bound.map((b) => [b.name, formAct(async () => {
      const ctx = { ...actionContext, ...(b.context || {}) };
      await handleResult(await rpc(model, b.method, [[recordId(id)]], { context: ctx }), recordId(id), ctx);
    })]),
  ];

  return (
    <div className="bg-slate-50 min-h-full">
      {/* control panel */}
      <div className="flex items-center justify-between px-5 pt-3 pb-1 bg-white">
        <div className="text-[17px] font-semibold tracking-tight text-slate-900">
          {crumbs}
          <button type="button" className="text-primary-600 hover:underline" onClick={onBack}>{title}</button>
          <span className="text-slate-500"> / </span>
          <span>{recName}</span>
        </div>
      </div>
      <div className="flex items-center gap-2 px-5 pt-1 pb-3 bg-white border-b border-slate-200">
        {mode === 'readonly'
          ? (archOn(root, 'edit') && <button type="button" className="px-3 py-1 rounded bg-primary-600 text-white text-[13px]" onClick={() => setMode('edit')}>Edit</button>)
          : (
            <>
              <button type="button" disabled={busy} className="px-3 py-1 rounded bg-primary-600 text-white text-[13px] disabled:opacity-50" onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
              <button type="button" className="px-3 py-1 rounded border border-slate-300 text-[13px]" onClick={discard}>Discard</button>
            </>
          )}
        {mode === 'readonly' && id && archOn(root, 'create') && (
          <button type="button" className="px-3 py-1 rounded border border-slate-300 text-[13px]" onClick={() => onCreated(null)}>Create</button>
        )}
        {mode === 'readonly' && id && <PrintMenu model={model} id={id} />}
        {mode === 'readonly' && id && formActs.length > 0 && (
          <div className="relative">
            <button type="button" className="px-3 py-1 rounded border border-slate-300 text-[13px] inline-flex items-center gap-1" onClick={() => setFormMenu(!formMenu)}>
              <Settings size={12} /> Action <ChevronDown size={12} />
            </button>
            {formMenu && (
              <div className="absolute z-40 mt-1 bg-white border shadow-lg rounded py-1 min-w-[160px]">
                {formActs.map(([label, fn]) => <button key={label} type="button" className="block w-full text-left px-3 py-1.5 text-[13px] hover:bg-slate-100" onClick={() => { setFormMenu(false); fn(); }}>{label}</button>)}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="max-w-[1400px] mx-auto p-4">
        {id && <WorkflowBar model={model} id={recordId(id)} stamp={record && record.write_date} />}
        {/* header: buttons + statusbar */}
        {header && (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-b-0 border-slate-200 rounded-t-xl px-4 py-2.5">
            <div className="flex flex-wrap gap-1.5">
              {children(header).filter((n) => n.tagName === 'button' && !modifiersOf(n, values).invisible && id).map((b, i) => (
                <button key={i} type="button" disabled={busy} onClick={() => onButton(b)}
                  className={`px-2.5 py-1 rounded text-[13px] ${/oe_highlight|btn-primary/.test(cls(b)) ? 'bg-primary-600 text-white hover:bg-primary-700' : 'bg-slate-100 text-slate-800 hover:bg-slate-200'}`}>
                  {b.getAttribute('string')}
                </button>
              ))}
            </div>
            {statusField && (
              <div className="flex text-[12px]">
                {(statusField.selection || []).filter(([k]) => !visibleStates.length || visibleStates.includes(k) || k === curState).map(([k, l], i, arr) => (
                  <span key={k} className={`px-3 py-1 border ${i ? '-ml-px' : ''} ${i === 0 ? 'rounded-l' : ''} ${i === arr.length - 1 ? 'rounded-r' : ''} ${k === curState ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-slate-500 border-slate-300'}`}>{l}</span>
                ))}
              </div>
            )}
          </div>
        )}
        {/* sheet */}
        <div className={`bg-white border border-slate-200 shadow-sm px-8 py-5 rounded-b-xl ${header ? '' : 'rounded-t-xl'}`}>
          {box && id && (
            <div className="flex flex-wrap justify-end -mx-8 -mt-5 mb-4 border-b">
              {children(box).filter((b) => b.tagName === 'button' && !modifiersOf(b, values).invisible).map((b, i) => {
                const statField = children(b).find((n) => n.tagName === 'field');
                const fname = statField && statField.getAttribute('name');
                const text = (statField && statField.getAttribute('string')) || b.getAttribute('string') || [...b.childNodes].map((n) => n.textContent).join(' ').trim();
                return (
                  <button key={i} type="button" onClick={() => onButton(b)} className="flex items-center gap-2 px-4 py-2 border-l text-left hover:bg-slate-50 min-w-[130px]">
                    <span className="leading-tight">
                      {fname && <span className="block text-[14px] font-semibold text-primary-600">{displayCell(fields[fname], values[fname]) || 0}</span>}
                      <span className="block text-[12px] text-slate-600">{text}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          <ArchBody fv={fv} values={values} mode={mode} setValue={setValue} model={model} onButton={onButton} rows={rows} setRows={setRows} onOpenRow={openRow} />
        </div>
        {id && (
          <div className="mt-4 bg-white border border-slate-200 rounded-xl px-4 py-3 text-[12px] text-slate-500">
            {record.create_date ? `Created ${record.create_date}` : ''}{record.write_date ? ` · Last updated ${record.write_date}` : ''}
          </div>
        )}
        {id && /oe_chatter/.test(fv.arch || '') && <Chatter model={model} id={recordId(id)} stamp={record && record.write_date} />}
      </div>
      {lineDlg && <LineDialog model={lineDlg.model} values={lineDlg.values} readonly={mode !== 'edit'} parentCompany={Array.isArray(values.company_id) ? values.company_id[0] : values.company_id} onClose={() => setLineDlg(null)} onSave={saveRow} />}
      {ask && <AskDialog ask={ask} onCancel={() => setAsk(null)} onOk={answer} />}
    </div>
  );
};

/** The documents of the job this record belongs to, one click away. */
const WorkflowBar = ({ model, id, stamp }) => {
  const [steps, setSteps] = useState([]);
  useEffect(() => {
    if (apiBase() !== '/odoo-dpw' || !Number(id)) { setSteps([]); return undefined; }
    let on = true;
    api.get(`${apiBase()}/workflow`, { params: { model, res_id: id } }).then((r) => on && setSteps(r.data.result || [])).catch(() => on && setSteps([]));
    return () => { on = false; };
  }, [model, id, stamp]);
  if (!steps.length) return null;
  const base = window.location.pathname.split('/action/')[0];
  return (
    <nav aria-label="Documents of this job" className="flex flex-wrap items-stretch gap-x-5 gap-y-2 mb-3 px-4 py-2.5 bg-white border border-slate-200 rounded-xl">
      {steps.map((s) => (
        <div key={s.label} className="min-w-0">
          <div className="text-[12px] text-slate-500">{s.label}</div>
          {s.items.slice(0, 4).map((d) => (d.current
            ? <span key={d.id} aria-current="page" className="block text-[13px] font-semibold text-slate-900">{d.name}</span>
            : <Link key={d.id} to={`${base}/action/m:${s.model}/${d.id}`} title={d.state || ''} className="block text-[13px] font-medium text-primary-700 hover:underline">{d.name}{d.state ? <span className="font-normal text-slate-500"> · {d.state}</span> : null}</Link>
          ))}
          {s.items.length > 4 && <span className="text-[12px] text-slate-500">and {s.items.length - 4} more</span>}
        </div>
      ))}
    </nav>
  );
};

/** Print: the instance's Stimulsoft documents for this model, as PDF. */
const PrintMenu = ({ model, id }) => {
  const [list, setList] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null);
  useEffect(() => {
    api.get(`${apiBase()}/print/templates`, { params: { model, res_id: id } }).then((r) => setList(r.data.result || [])).catch(() => setList([]));
  }, [model, id]);
  if (!list || !list.length) return null;
  const run = async (t) => {
    setBusy(t.id);
    const win = window.open('', '_blank');
    try {
      const res = await api.get(`${apiBase()}/print/${t.id}`, { params: { res_id: id }, responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      if (win) win.location.href = url; else window.open(url, '_blank');
    } catch (e) {
      if (win) win.close();
      // The reason (e.g. no layout for this mode / cargo type) comes back as a JSON blob.
      let msg = null;
      try { msg = JSON.parse(await e.response.data.text()).message; } catch (x) { /* not JSON */ }
      toast.error(msg || 'Could not print this document');
    } finally { setBusy(null); setOpen(false); }
  };
  return (
    <div className="relative">
      <button type="button" className="px-3 py-1 rounded border border-slate-300 text-[13px] inline-flex items-center gap-1" onClick={() => setOpen(!open)}>
        Print <ChevronDown size={12} />
      </button>
      {open && (
        <div className="absolute z-40 mt-1 bg-white border shadow-lg rounded py-1 min-w-[220px]">
          {list.map((t) => (
            <button key={t.id} type="button" disabled={!!busy} onClick={() => run(t)} className="block w-full text-left px-3 py-1.5 text-[13px] hover:bg-slate-100 disabled:opacity-50">
              {busy === t.id ? 'Preparing…' : t.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

/** List Action > Export: pick the fields (the list's columns to start with) and the format. */
const ExportDialog = ({ model, ids, fields, initial, onClose }) => {
  const all = Object.entries(fields).filter(([k, f]) => f.store !== false && k !== 'id' && !/^x_etl_/.test(k)).sort((a, b) => String(a[1].string).localeCompare(String(b[1].string)));
  const [pick, setPick] = useState(() => initial.filter((k) => fields[k]));
  const [fmt, setFmt] = useState('xlsx');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { const r = await rpc(model, 'cf_export', [ids, pick], { format: fmt }); saveDownload(r.download); onClose(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center pt-16 px-4">
      <div className="bg-white rounded shadow-xl w-full max-w-3xl">
        <div className="px-4 py-2 border-b text-base">Export Data</div>
        <div className="p-4 text-[13px]">
          <div className="flex gap-4 mb-2">
            <label className="inline-flex items-center gap-1"><input type="radio" checked={fmt === 'xlsx'} onChange={() => setFmt('xlsx')} /> XLSX</label>
            <label className="inline-flex items-center gap-1"><input type="radio" checked={fmt === 'csv'} onChange={() => setFmt('csv')} /> CSV</label>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="font-semibold mb-1">Available fields</div>
              <input className="w-full border-b border-slate-300 py-1 mb-1" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
              <div className="h-72 overflow-y-auto border rounded">
                {all.filter(([k, f]) => !pick.includes(k) && String(f.string || k).toLowerCase().includes(q.toLowerCase())).map(([k, f]) => (
                  <button key={k} type="button" className="block w-full text-left px-2 py-1 hover:bg-slate-100" onClick={() => setPick([...pick, k])}>{f.string || k}</button>
                ))}
              </div>
            </div>
            <div>
              <div className="font-semibold mb-1">Fields to export</div>
              <div className="h-80 overflow-y-auto border rounded">
                {pick.map((k) => (
                  <div key={k} className="flex items-center justify-between px-2 py-1 hover:bg-slate-50">
                    {(fields[k] && fields[k].string) || k}
                    <button type="button" title="Remove" onClick={() => setPick(pick.filter((x) => x !== k))}><X size={12} /></button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
        <div className="flex gap-2 px-4 py-2 border-t">
          <button type="button" className="px-3 py-1 rounded bg-primary-600 text-white text-[13px] disabled:opacity-40" disabled={!pick.length || busy} onClick={go}>{busy ? 'Exporting…' : 'Export'}</button>
          <button type="button" className="px-3 py-1 rounded border text-[13px]" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
};

/** Bulk Update: pick fields, give each a value; or do it from a spreadsheet. */
const BulkDialog = ({ ask, onCancel, onOk }) => {
  const [picked, setPicked] = useState([]);
  const [vals, setVals] = useState({});
  const [find, setFind] = useState('');
  const byKey = useMemo(() => new Map(ask.fields.map((f) => [f.key, f])), [ask.fields]);
  const catName = (c) => (ask.categories.find(([k]) => k === c) || [c, c])[1];
  const hits = ask.fields.filter((f) => !picked.includes(f.key) && f.string.toLowerCase().includes(find.toLowerCase()));
  const cats = [...new Set(hits.map((f) => f.category))];
  const add = (k) => { setPicked((p) => [...p, k]); setFind(''); };
  const update = () => onOk({ values: Object.fromEntries(picked.map((k) => {
    const f = byKey.get(k);
    return [k, f.type === 'many2many' ? [[6, 0, vals[k] || []]] : f.type === 'boolean' ? !!vals[k] : toWriteValue(f, vals[k])];
  })) });
  const empty = picked.filter((k) => byKey.get(k).type !== 'boolean' && (vals[k] === undefined || vals[k] === false || vals[k] === ''));
  const upload = (file) => {
    if (!file) return;
    const fr = new FileReader();
    fr.onload = () => onOk({ mode: 'excel', file: String(fr.result).split(',')[1] || '', filename: file.name });
    fr.readAsDataURL(file);
  };
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center pt-12 px-4">
      <div className="bg-white rounded shadow-xl w-full max-w-4xl max-h-[85vh] overflow-y-auto" role="dialog" aria-label={ask.title}>
        <div className="flex items-center justify-between px-4 py-2 border-b"><h3 className="text-base">{ask.title}</h3><button type="button" aria-label="Close" onClick={onCancel}><X size={16} /></button></div>
        <div className="p-4 grid grid-cols-1 md:grid-cols-[260px_1fr] gap-4 text-[13px]">
          <div>
            <input className="w-full border rounded px-2 py-1 mb-2" placeholder="Search fields" aria-label="Search fields" value={find} onChange={(e) => setFind(e.target.value)} />
            <div className="max-h-[50vh] overflow-y-auto border rounded">
              {cats.map((c) => (
                <React.Fragment key={c}>
                  <div className="px-2 pt-2 pb-1 text-[12px] font-semibold text-slate-500">{catName(c)}</div>
                  {hits.filter((f) => f.category === c).map((f) => <button key={f.key} type="button" className="block w-full text-left px-3 py-1 hover:bg-slate-100" onClick={() => add(f.key)}>{f.string}</button>)}
                </React.Fragment>
              ))}
              {!hits.length && <p className="p-2 text-slate-400">No other field.</p>}
            </div>
          </div>
          <div>
            {!picked.length && <p className="text-slate-500">Pick the fields to change from the list. The value you give goes on every selected shipment; line fields add a new line to each.</p>}
            {picked.map((k) => {
              const f = byKey.get(k);
              return (
                <div key={k} className="grid grid-cols-[180px_1fr_24px] gap-2 items-center py-1">
                  <span className="font-semibold">{f.string}{f.line ? <span className="block text-[12px] font-normal text-slate-500">{catName(f.category)}</span> : null}</span>
                  <FieldWidget field={{ ...f, name: f.name }} node={null} value={vals[k]} record={{}} readonly={false} onChange={(v) => setVals((s) => ({ ...s, [k]: v }))} setValue={() => {}} domain={[]} />
                  <button type="button" aria-label={`Remove ${f.string}`} onClick={() => setPicked((p) => p.filter((x) => x !== k))}><X size={14} /></button>
                </div>
              );
            })}
            {empty.length > 0 && <p className="mt-2 text-amber-700">These fields will be emptied: {empty.map((k) => byKey.get(k).string).join(', ')}</p>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 px-4 py-2 border-t">
          <button type="button" className="px-3 py-1 rounded bg-primary-600 text-white text-[13px] disabled:opacity-40" disabled={!picked.length} onClick={update}>Update</button>
          <button type="button" className="px-3 py-1 rounded border text-[13px] disabled:opacity-40" disabled={!picked.length} onClick={() => onOk({ mode: 'template', keys: picked })}>Download Excel Template</button>
          <label className="cursor-pointer px-3 py-1 rounded border text-[13px]">Upload Excel<input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => upload(e.target.files[0])} /></label>
          <button type="button" className="px-3 py-1 rounded border text-[13px]" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
};

/** A button's question: pick a value, type a reason, or choose records. */
export const AskDialog = (props) => (props.ask.type === 'cf.bulk' ? <BulkDialog {...props} /> : <AskOne {...props} />);
const AskOne = ({ ask, onCancel, onOk }) => {
  const { kind, options = [], label, model: m, domain = [] } = ask.input || {};
  const [value, setValue] = useState(kind === 'records' ? [] : (options[0] ? options[0][0] : ((ask.input && ask.input.value) || '')));
  const [recs, setRecs] = useState(null);
  useEffect(() => {
    if (kind !== 'records') return;
    rpc(m, 'search_read', [], { domain, fields: ['display_name'], limit: 500, count: false }).then(setRecs).catch(() => setRecs([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center pt-24 px-4">
      <div className="bg-white rounded shadow-xl w-full max-w-lg">
        <div className="px-4 py-2 border-b text-base">{ask.title}</div>
        <div className="p-4 text-[13px]">
          {ask.input && ask.input.message && <div className="mb-3 max-h-60 overflow-y-auto whitespace-pre-line rounded border border-amber-200 bg-amber-50 p-2 text-amber-900">{ask.input.message}</div>}
          {kind === 'select' && (
            <select className="w-full border-b border-slate-300 py-1" value={value} onChange={(e) => setValue(e.target.value)}>
              {options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          )}
          {kind === 'text' && (<><div className="font-semibold mb-1">{label}</div><textarea rows={3} className="w-full border rounded p-1" value={value} onChange={(e) => setValue(e.target.value)} /></>)}
          {kind === 'file' && (
            <><div className="font-semibold mb-1">{label}</div>
              <input type="file" accept={(ask.input && ask.input.accept) || undefined} onChange={(e) => {
                const f = e.target.files && e.target.files[0];
                if (!f) { setValue(''); return; }
                const fr = new FileReader();
                fr.onload = () => setValue(String(fr.result).split(',')[1] || '');
                fr.readAsDataURL(f);
              }} /></>
          )}
          {kind === 'records' && label && <div className="font-semibold mb-1">{label}</div>}
          {kind === 'records' && (
            <div className="max-h-72 overflow-y-auto border rounded">
              {!recs && <p className="p-2 text-slate-400">Loading…</p>}
              {recs && !recs.length && <p className="p-2 text-slate-400">No records to choose.</p>}
              {(recs || []).map((r) => (
                <label key={r.id} className="flex items-center gap-2 px-2 py-1 hover:bg-slate-50">
                  <input type="checkbox" checked={value.includes(r.id)} onChange={() => setValue((v) => (v.includes(r.id) ? v.filter((x) => x !== r.id) : [...v, r.id]))} />
                  {r.display_name}
                </label>
              ))}
            </div>
          )}
        </div>
        <div className="flex gap-2 px-4 py-2 border-t">
          <button type="button" className="px-3 py-1 rounded bg-primary-600 text-white text-[13px] disabled:opacity-40" disabled={kind === 'text' || kind === 'file' ? !String(value).trim() : (kind === 'records' && !value.length)} onClick={() => onOk(value)}>Confirm</button>
          <button type="button" className="px-3 py-1 rounded border text-[13px]" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
};

// ── Search ───────────────────────────────────────────────────────────────────
const searchModel = (archStr) => {
  const root = parseArch(archStr);
  const fieldsS = [];
  const filters = [];
  const groupBys = [];
  let group = 0;
  const walk = (node, inGroupBy) => {
    for (const n of children(node)) {
      if (n.tagName === 'field') fieldsS.push({ name: n.getAttribute('name'), string: n.getAttribute('string'), filter_domain: n.getAttribute('filter_domain'), operator: n.getAttribute('operator') });
      else if (n.tagName === 'separator') group += 1;
      else if (n.tagName === 'filter') {
        const ctx = pyEval(n.getAttribute('context') || '{}') || {};
        const f = { name: n.getAttribute('name'), string: n.getAttribute('string'), domain: n.getAttribute('domain'), group, context: ctx };
        if (ctx.group_by || inGroupBy) groupBys.push({ ...f, field: ctx.group_by });
        else filters.push(f);
      } else if (n.tagName === 'group') { group += 1; walk(n, true); group += 1; }
    }
  };
  walk(root, false);
  return { fields: fieldsS, filters, groupBys };
};

// Add Custom Filter: a condition per field, as in the Odoo filter menu.
const OPS = {
  text: [['ilike', 'contains'], ['not ilike', "doesn't contain"], ['=', 'is equal to'], ['!=', 'is not equal to'], ['set', 'is set'], ['unset', 'is not set']],
  link: [['ilike', 'contains'], ['not ilike', "doesn't contain"], ['set', 'is set'], ['unset', 'is not set']],
  number: [['=', 'is equal to'], ['!=', 'is not equal to'], ['>', 'greater than'], ['<', 'less than'], ['>=', 'greater than or equal to'], ['<=', 'less than or equal to'], ['set', 'is set'], ['unset', 'is not set']],
  date: [['=', 'is equal to'], ['!=', 'is not equal to'], ['>', 'is after'], ['<', 'is before'], ['>=', 'is after or equal to'], ['<=', 'is before or equal to'], ['between', 'is between'], ['set', 'is set'], ['unset', 'is not set']],
  boolean: [['true', 'is Yes'], ['false', 'is No']],
  selection: [['=', 'is'], ['!=', 'is not'], ['set', 'is set'], ['unset', 'is not set']],
};
const kindOf = (f) => ({ many2one: 'link', many2many: 'link', integer: 'number', float: 'number', monetary: 'number', date: 'date', datetime: 'date', boolean: 'boolean', selection: 'selection' }[f.type] || 'text');
const noValue = (op) => ['set', 'unset', 'true', 'false'].includes(op);
// Contacts are CargoFlo organizations: the fields they can be searched by.
const PARTNER_FIELDS = ['name', 'email', 'phone', 'city', 'vat', 'ref', 'mobile', 'street', 'zip', 'website', 'category_ids'];
/** One condition as a single domain expression. */
export const conditionDomain = (name, f, op, v, v2) => {
  if (op === 'set') return [[name, '!=', false]];
  if (op === 'unset') return [[name, '=', false]];
  if (op === 'true' || op === 'false') return [[name, '=', op === 'true']];
  if (kindOf(f) === 'number') return [[name, op, Number(v)]];
  if (kindOf(f) !== 'date') return [[name, op, v]];
  // A day in a date-time field runs from midnight to midnight, local time.
  const utc = (d, end) => (f.type === 'date' ? d : new Date(`${d}T${end ? '23:59:59' : '00:00:00'}`).toISOString().slice(0, 19).replace('T', ' '));
  if (op === 'between') return ['&', [name, '>=', utc(v)], [name, '<=', utc(v2, true)]];
  if (f.type === 'date') return [[name, op, v]];
  if (op === '=') return ['&', [name, '>=', utc(v)], [name, '<=', utc(v, true)]];
  if (op === '!=') return ['|', [name, '<', utc(v)], [name, '>', utc(v, true)]];
  return [[name, op, utc(v, op === '>' || op === '<=')]];
};
const CustomFilter = ({ fields, onAdd }) => {
  const names = Object.keys(fields).sort((a, b) => fields[a].string.localeCompare(fields[b].string));
  const fresh = (name) => ({ name, op: OPS[kindOf(fields[name])][0][0], v: fields[name].type === 'selection' ? ((fields[name].selection || [])[0] || [''])[0] : '', v2: '' });
  const [conds, setConds] = useState(() => [fresh(names[0])]);
  const set = (i, x) => setConds((cs) => cs.map((c, j) => (j === i ? { ...c, ...x } : c)));
  const ready = conds.every((c) => noValue(c.op) || (String(c.v).trim() !== '' && (c.op !== 'between' || c.v2)));
  const box = 'w-full border rounded px-1.5 py-1 bg-white';
  const apply = () => {
    const parts = conds.map((c) => conditionDomain(c.name, fields[c.name], c.op, c.v, c.v2));
    const text = conds.map((c) => {
      const f = fields[c.name];
      const shown = f.type === 'selection' ? ((f.selection || []).find(([k]) => k === c.v) || [c.v, c.v])[1] : c.v;
      return `${f.string} ${OPS[kindOf(f)].find(([k]) => k === c.op)[1]}${noValue(c.op) ? '' : ` "${shown}"${c.op === 'between' ? ` and "${c.v2}"` : ''}`}`;
    }).join(' or ');
    onAdd({ name: `custom${Date.now()}`, group: `custom${Date.now()}`, string: text, domain: [...Array(parts.length - 1).fill('|'), ...parts.flat()] });
  };
  return (
    <div className="px-3 py-2 w-[290px] flex flex-col gap-1.5">
      {conds.map((c, i) => {
        const f = fields[c.name];
        const k = kindOf(f);
        const type = k === 'date' ? 'date' : k === 'number' ? 'number' : 'text';
        return (
          <div key={i} className="flex flex-col gap-1">
            {i > 0 && <div className="flex justify-between text-slate-500"><span>or</span><button type="button" aria-label="Remove condition" onClick={() => setConds((cs) => cs.filter((_, j) => j !== i))}><X size={12} /></button></div>}
            <select className={box} aria-label="Field" value={c.name} onChange={(e) => setConds((cs) => cs.map((x, j) => (j === i ? fresh(e.target.value) : x)))}>{names.map((x) => <option key={x} value={x}>{fields[x].string}</option>)}</select>
            <select className={box} aria-label="Condition" value={c.op} onChange={(e) => set(i, { op: e.target.value })}>{OPS[k].map(([o, l]) => <option key={o} value={o}>{l}</option>)}</select>
            {!noValue(c.op) && (k === 'selection'
              ? <select className={box} aria-label="Value" value={c.v} onChange={(e) => set(i, { v: e.target.value })}>{(f.selection || []).map(([o, l]) => <option key={o} value={o}>{l}</option>)}</select>
              : <input type={type} step="any" className={box} aria-label="Value" value={c.v} onChange={(e) => set(i, { v: e.target.value })} />)}
            {c.op === 'between' && <input type="date" className={box} aria-label="To" value={c.v2} onChange={(e) => set(i, { v2: e.target.value })} />}
          </div>
        );
      })}
      <div className="flex gap-2 mt-1">
        <button type="button" disabled={!ready} className="px-3 py-0.5 rounded bg-primary-600 text-white disabled:opacity-40" onClick={apply}>Apply</button>
        <button type="button" className="px-2 py-0.5 text-primary-600" onClick={() => setConds((cs) => [...cs, fresh(names[0])])}>Add a condition</button>
      </div>
    </div>
  );
};

export const SearchBar = ({ arch, fields, actionContext, onChange, model, actionId, title }) => {
  const sm = useMemo(() => searchModel(arch), [arch]);
  // Favorites: saved searches (ir.filters), the user's and the shared ones.
  const [favs, setFavs] = useState([]);
  const [saveForm, setSaveForm] = useState(null);
  const loadFavs = useCallback(async (applyDefault) => {
    if (!model) return;
    try {
      const fs = await rpc('ir.filters', 'get_filters', [model, actionId || false]);
      setFavs(fs);
      const d = applyDefault && fs.find((f) => f.is_default);
      if (d) setFacets([{ kind: 'favorite', fav: d }]);
    } catch (e) { setFavs([]); }
  }, [model, actionId]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { loadFavs(true); }, [loadFavs]);
  const [text, setText] = useState('');
  const [facets, setFacets] = useState(() => {
    const out = [];
    for (const [k, v] of Object.entries(actionContext || {})) {
      if (!k.startsWith('search_default_') || !v) continue;
      const name = k.slice(15);
      const flt = sm.filters.find((f) => f.name === name);
      const gb = sm.groupBys.find((f) => f.name === name);
      const fld = sm.fields.find((f) => f.name === name);
      if (flt) out.push({ kind: 'filter', items: [flt] });
      else if (gb) out.push({ kind: 'groupby', items: [gb] });
      else if (fld) out.push({ kind: 'field', field: fld, values: [v] });
    }
    return out;
  });
  const [menu, setMenu] = useState(null);
  // Fields for Add Custom Filter / Group, read when a menu first opens.
  const [custom, setCustom] = useState(false);
  const [allFields, setAllFields] = useState(null);
  const openMenu = (m) => {
    setCustom(false);
    setMenu(menu === m ? null : m);
    if (allFields || !model) return;
    rpc(model, 'fields_get', []).then((fs) => setAllFields(Object.fromEntries(Object.entries(fs || {}).filter(([k, f]) => f && f.string && (model === 'res.partner'
      ? PARTNER_FIELDS.includes(k) : f.store !== false && !['one2many', 'binary', 'reference'].includes(f.type) && !/^(message|activity|website)_|^x_etl/.test(k)))))).catch(() => setAllFields({}));
  };
  const groupFields = Object.entries(allFields || {}).filter(([, f]) => ['many2one', 'selection', 'char', 'date', 'datetime', 'boolean'].includes(f.type)).sort((a, b) => a[1].string.localeCompare(b[1].string));

  const domainOf = (fcs) => {
    const domain = [];
    for (const fc of fcs) {
      if (fc.kind === 'favorite') { domain.push(...(fc.fav.domain || [])); continue; }
      if (fc.kind === 'field') {
        const parts = fc.values.map((v) => {
          if (fc.field.filter_domain) return pyEval(fc.field.filter_domain, { self: v, raw_value: v }) || [];
          const f = fields[fc.field.name];
          return [[fc.field.name, f && ['selection', 'boolean', 'integer'].includes(f.type) ? '=' : (fc.field.operator || 'ilike'), v]];
        });
        domain.push(...Array(Math.max(0, parts.length - 1)).fill('|'), ...parts.flat());
      } else if (fc.kind === 'filter') {
        const parts = fc.items.map((f) => (Array.isArray(f.domain) ? f.domain : pyEval(f.domain || '[]', {}) || [])).filter((d, i) => Array.isArray(fc.items[i].domain) || !JSON.stringify(d).includes('null'));
        if (parts.length) domain.push(...Array(parts.length - 1).fill('|'), ...parts.flat());
      }
    }
    return domain;
  };
  const groupbyOf = (fcs) => fcs.flatMap((f) => (f.kind === 'favorite' ? [].concat((f.fav.context || {}).group_by || [])
    : f.kind === 'groupby' ? f.items.map((i) => i.field || i.context.group_by) : [])).filter(Boolean);
  useEffect(() => {
    onChange({ domain: domainOf(facets), groupby: groupbyOf(facets) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(facets)]);
  const saveFav = async () => {
    try {
      const gb = groupbyOf(facets);
      await rpc('ir.filters', 'create_or_replace', [{
        name: saveForm.name, model_id: model, action_id: actionId || false, is_default: saveForm.isDefault,
        user_id: saveForm.shared ? false : undefined, domain: domainOf(facets), context: gb.length ? { group_by: gb } : {}, sort: [],
      }]);
      const fs = await rpc('ir.filters', 'get_filters', [model, actionId || false]);
      setFavs(fs);
      const made = fs.find((f) => f.name === saveForm.name.trim());
      if (made) setFacets([{ kind: 'favorite', fav: made }]);
      setSaveForm(null);
      setMenu(null);
    } catch (e) { toast.error(errMsg(e)); }
  };
  const dropFav = async (f) => {
    if (!window.confirm('Are you sure that you want to remove this filter?')) return;
    try {
      await rpc('ir.filters', 'unlink', [[f.id]]);
      setFacets((fs) => fs.filter((x) => !(x.kind === 'favorite' && x.fav.id === f.id)));
      loadFavs(false);
    } catch (e) { toast.error(errMsg(e)); }
  };

  const addField = (fld) => {
    if (!text.trim()) return;
    setFacets((fs) => {
      const i = fs.findIndex((x) => x.kind === 'field' && x.field.name === fld.name);
      if (i >= 0) return fs.map((x, j) => (j === i ? { ...x, values: [...x.values, text.trim()] } : x));
      return [...fs, { kind: 'field', field: fld, values: [text.trim()] }];
    });
    setText('');
  };
  const toggle = (kind, item) => setFacets((fs) => {
    const key = kind === 'filter' ? item.group : 'gb';
    const i = fs.findIndex((x) => x.kind === kind && (kind === 'groupby' || x.items[0].group === key));
    if (i < 0) return [...fs, { kind, items: [item] }];
    const has = fs[i].items.some((x) => x.name === item.name);
    const items = has ? fs[i].items.filter((x) => x.name !== item.name) : [...fs[i].items, item];
    return items.length ? fs.map((x, j) => (j === i ? { ...x, items } : x)) : fs.filter((_, j) => j !== i);
  });
  const active = (kind, item) => facets.some((x) => x.kind === kind && x.items.some((y) => y.name === item.name));
  const label = (f) => f.string || (fields[f.name] && fields[f.name].string) || f.name;

  return (
    <div className="flex flex-col gap-1 w-full max-w-2xl">
      <div className="relative flex flex-wrap items-center gap-1 border border-slate-300 rounded-lg bg-white px-1.5 py-0.5 min-h-[36px] focus-within:border-primary-600 focus-within:shadow">
        <Search size={14} className="text-slate-400 mx-1" />
        {facets.map((fc, i) => (
          <span key={i} className="inline-flex items-center gap-1 bg-slate-100 rounded text-[12px] pl-1 pr-0.5">
            <span className="bg-primary-600 text-white rounded px-1">{fc.kind === 'favorite' ? '★' : fc.kind === 'groupby' ? <Layers size={10} /> : fc.kind === 'filter' ? <Filter size={10} /> : label(fc.field)}</span>
            {fc.kind === 'favorite' ? fc.fav.name : fc.kind === 'field' ? fc.values.join(' or ') : fc.items.map((x) => x.string).join(fc.kind === 'groupby' ? ' > ' : ' or ')}
            <button type="button" onClick={() => setFacets((fs) => fs.filter((_, j) => j !== i))}><X size={10} /></button>
          </span>
        ))}
        <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && sm.fields[0]) addField(sm.fields[0]); if (e.key === 'Backspace' && !text) setFacets((fs) => fs.slice(0, -1)); }}
          placeholder="Search..." className="flex-1 min-w-[120px] outline-none text-[13px] py-0.5" />
        {text && (
          <ul className="absolute z-30 left-0 right-0 top-full mt-0.5 bg-white border shadow-lg rounded text-[13px]">
            {sm.fields.map((f) => (
              <li key={f.name}><button type="button" className="w-full text-left px-3 py-1 hover:bg-slate-100" onClick={() => addField(f)}>Search <b>{label(f)}</b> for: <i>{text}</i></button></li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex gap-3 text-[13px] relative">
        {(sm.filters.length > 0 || model) && (
          <button type="button" className="inline-flex items-center gap-1 text-slate-700" onClick={() => openMenu('f')}><Filter size={12} /> Filters <ChevronDown size={12} /></button>
        )}
        {(sm.groupBys.length > 0 || model) && (
          <button type="button" className="inline-flex items-center gap-1 text-slate-700" onClick={() => openMenu('g')}><Layers size={12} /> Group By <ChevronDown size={12} /></button>
        )}
        {model && (
          <button type="button" className="inline-flex items-center gap-1 text-slate-700" onClick={() => setMenu(menu === 'v' ? null : 'v')}>★ Favorites <ChevronDown size={12} /></button>
        )}
        {menu === 'v' && (
          <div className="absolute z-30 top-6 left-0 bg-white border shadow-lg rounded py-1 min-w-[260px]">
            {favs.map((f) => (
              <div key={f.id} className="flex items-center hover:bg-slate-100">
                <button type="button" className="flex-1 text-left px-3 py-1 flex items-center gap-2"
                  onClick={() => setFacets((fs) => (fs.some((x) => x.kind === 'favorite' && x.fav.id === f.id) ? fs.filter((x) => !(x.kind === 'favorite' && x.fav.id === f.id)) : [{ kind: 'favorite', fav: f }]))}>
                  <span className="w-3">{facets.some((x) => x.kind === 'favorite' && x.fav.id === f.id) ? '✓' : ''}</span>{f.name}
                </button>
                <button type="button" title="Delete item" className="px-2 text-slate-400 hover:text-red-600" onClick={() => dropFav(f)}><Trash2 size={12} /></button>
              </div>
            ))}
            {favs.length > 0 && <hr className="my-1" />}
            <button type="button" className="w-full text-left px-3 py-1 hover:bg-slate-100" onClick={() => setSaveForm(saveForm ? null : { name: title || '', isDefault: false, shared: false })}>Save current search</button>
            {saveForm && (
              <div className="px-3 py-2 flex flex-col gap-1">
                <input autoFocus className="border-b border-slate-300 py-0.5 outline-none" value={saveForm.name} onChange={(e) => setSaveForm({ ...saveForm, name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter' && saveForm.name.trim()) saveFav(); }} />
                <label className="inline-flex items-center gap-1"><input type="checkbox" checked={saveForm.isDefault} onChange={(e) => setSaveForm({ ...saveForm, isDefault: e.target.checked })} /> Use by default</label>
                <label className="inline-flex items-center gap-1"><input type="checkbox" checked={saveForm.shared} onChange={(e) => setSaveForm({ ...saveForm, shared: e.target.checked })} /> Share with all users</label>
                <button type="button" disabled={!saveForm.name.trim()} className="self-start mt-1 px-3 py-0.5 rounded bg-primary-600 text-white disabled:opacity-40" onClick={saveFav}>Save</button>
              </div>
            )}
          </div>
        )}
        {(menu === 'f' || menu === 'g') && (
          <div className="absolute z-30 top-6 left-0 bg-white border shadow-lg rounded py-1 min-w-[220px]">
            {(menu === 'f' ? sm.filters : sm.groupBys).map((f, i, arr) => (
              <React.Fragment key={f.name || i}>
                {i > 0 && arr[i - 1].group !== f.group && <hr className="my-1" />}
                <button type="button" className="w-full text-left px-3 py-1 hover:bg-slate-100 flex items-center gap-2" onClick={() => toggle(menu === 'f' ? 'filter' : 'groupby', f)}>
                  <span className="w-3">{active(menu === 'f' ? 'filter' : 'groupby', f) ? '✓' : ''}</span>{f.string}
                </button>
              </React.Fragment>
            ))}
            {model && allFields && Object.keys(allFields).length > 0 && (
              <>
                {(menu === 'f' ? sm.filters : sm.groupBys).length > 0 && <hr className="my-1" />}
                <button type="button" aria-expanded={custom} className="w-full text-left px-3 py-1 hover:bg-slate-100 inline-flex items-center gap-1" onClick={() => setCustom(!custom)}>{menu === 'f' ? 'Add Custom Filter' : 'Add Custom Group'} <ChevronDown size={12} /></button>
                {custom && menu === 'f' && <CustomFilter fields={allFields} onAdd={(it) => { setFacets((fs) => [...fs, { kind: 'filter', items: [it] }]); setMenu(null); }} />}
                {custom && menu === 'g' && (
                  <div className="px-3 py-2">
                    <select className="w-[230px] border rounded px-1.5 py-1 bg-white" aria-label="Group by field" value="" onChange={(e) => { const k = e.target.value; if (!active('groupby', { name: `custom_${k}` })) toggle('groupby', { name: `custom_${k}`, string: allFields[k].string, field: k }); setMenu(null); }}>
                      <option value="" disabled>Choose a field</option>
                      {groupFields.map(([k, f]) => <option key={k} value={k}>{f.string}</option>)}
                    </select>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

// ── List ─────────────────────────────────────────────────────────────────────
export const ListView = ({
  model, tv, sv, action, actionContext, baseDomain, onOpen, onCreate, title, onOpenAction, crumbs = null, noCreate = false, views = null,
}) => {
  // The action's views: it opens on its first one, then on the last one used.
  const modes = useMemo(() => (views ? modesOf(action, views) : ['list']), [views, action]);
  const modeKey = `cf.view.${model}.${action && action.id}`;
  const [mode, setModeState] = useState(() => { const m = sessionStorage.getItem(modeKey); return modes.includes(m) ? m : modes[0]; });
  const setMode = (m) => { sessionStorage.setItem(modeKey, m); setSelected([]); setModeState(m); };
  const root = useMemo(() => parseArch(tv.arch), [tv.arch]);
  // Upstream "Action" menu: server actions bound to the model (e.g. charge
  // lines > Create Invoice), run on the selected rows.
  const [selected, setSelected] = useState([]);
  const [bindings, setBindings] = useState([]);
  const [actMenu, setActMenu] = useState(false);
  // The list's standard actions (instance: Export, Archive / Unarchive when
  // the model has active, Delete unless the arch says delete="false").
  const [modelFields, setModelFields] = useState(null);
  const [exportDlg, setExportDlg] = useState(false);
  const openActMenu = () => {
    if (!modelFields) rpc(model, 'fields_get', []).then(setModelFields).catch(() => setModelFields({}));
    setActMenu(!actMenu);
  };
  const bulk = (fn) => async () => { try { await fn(); setSelected([]); setTick((t) => t + 1); } catch (e) { toast.error(errMsg(e)); } };
  const listActs = [
    ['Export', () => setExportDlg(true)],
    ...(modelFields && modelFields.active && modelFields.active.store !== false && archOn(root, 'archive') ? [
      ['Archive', bulk(async () => { if (window.confirm('Are you sure that you want to archive all the selected records?')) await rpc(model, 'action_archive', [selected]); })],
      ['Unarchive', bulk(() => rpc(model, 'action_unarchive', [selected]))],
    ] : []),
    ...(archOn(root, 'delete') ? [['Delete', bulk(async () => { if (window.confirm(selected.length > 1 ? 'Are you sure you want to delete these records?' : 'Are you sure you want to delete this record?')) await rpc(model, 'unlink', [selected]); })]] : []),
  ];
  useEffect(() => {
    api.get(`${apiBase()}/bindings`, { params: { model } }).then((r) => setBindings(r.data.result || [])).catch(() => setBindings([]));
  }, [model]);
  const runBinding = async (b) => {
    setActMenu(false);
    try {
      const ctx = { ...(actionContext || {}), ...(b.context || {}) };
      const res = await rpc(model, b.method, [selected], { context: ctx });
      if (!res || !res.type) toast.success(b.name);
      afterCall(res, selected, ctx);
    } catch (e) { toast.error(errMsg(e)); }
  };
  // The list js_class's control buttons (CargoFlo charge lists): they run a
  // method of the list's model on the action's job (active_id) or on the
  // selected rows, and may ask a question, return a file or open a screen.
  const ctlButtons = listControls(root.getAttribute('js_class'), model);
  const [ctlMenu, setCtlMenu] = useState(null);
  const [listAsk, setListAsk] = useState(null);
  const afterCall = (res, recIds, ctx) => {
    if (res && ['cf.input', 'cf.bulk'].includes(res.type)) { setListAsk({ ...res, recIds, ctx }); return; }
    if (res && res.type === 'cf.download') saveDownload(res.download);
    else if (res && res.type === 'cf.notify') toast.success(res.message);
    else if (res && res.type === 'cf.url') { if (res.newTab) window.open(res.url, '_blank', 'noopener'); else window.location.assign(res.url); }
    else if (res && res.type && onOpenAction) onOpenAction(res, { active_ids: recIds, active_model: model });
    setTick((t) => t + 1);
  };
  const runControl = async (b) => {
    setCtlMenu(null);
    const jobId = actionContext && actionContext.active_id;
    // `free` buttons (uploads) work without a record, on the selection if any.
    const recIds = b.free || b.selection ? selected : (jobId ? [jobId] : []);
    if (!recIds.length && !b.free) { toast.error(b.selection ? 'Select the records first.' : 'Open this list from its job to use this button.'); return; }
    const ctx = { ...(actionContext || {}), ...(b.context || {}) };
    try { afterCall(await rpc(model, b.method, [recIds], { context: ctx }), recIds, ctx); } catch (e) { toast.error(errMsg(e)); }
  };
  const answerList = async (value) => {
    const q = listAsk;
    setListAsk(null);
    try { afterCall(await rpc(model, q.method, [q.recIds], { value, context: q.ctx }), q.recIds, q.ctx); } catch (e) { toast.error(errMsg(e)); }
  };
  const cardButton = async (method, id) => {
    try { afterCall(await rpc(model, method, [[id]], { context: actionContext }), [id], actionContext); } catch (e) { toast.error(errMsg(e)); }
  };
  // A pivot cell opens the records it counts.
  const drill = (dom) => onOpenAction && onOpenAction({ type: 'ir.actions.act_window', id: `m:${model}`, res_model: model, name: title, views: [[false, 'tree'], [false, 'form']], domain: dom }, {});
  const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const fields = tv.fields || {};
  const cols = children(root).filter((n) => n.tagName === 'field' && n.getAttribute('invisible') !== '1' && !modifiersOf(n, {}).columnInvisible);
  const [shown, setShown] = useState(() => new Set(cols.filter((c) => c.getAttribute('optional') !== 'hide').map((c) => c.getAttribute('name'))));
  const [search, setSearch] = useState({ domain: [], groupby: [] });
  const [data, setData] = useState({ records: [], length: 0 });
  const [groups, setGroups] = useState(null);
  const [open, setOpen] = useState({});
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [optMenu, setOptMenu] = useState(false);
  const limit = (action && action.limit) || 80;
  // Every field of the arch is read: the hidden ones (document_mode...) decide
  // what each row shows, as in Odoo.
  const fnames = [...new Set(children(root).filter((n) => n.tagName === 'field').map((n) => n.getAttribute('name')))];
  const [tick, setTick] = useState(0);
  const domain = useMemo(() => [...(baseDomain || []), ...search.domain], [baseDomain, search.domain]);
  const order = root.getAttribute('default_order') || null;

  useEffect(() => {
    if (mode !== 'list') return undefined;
    let live = true;
    (async () => {
      setLoading(true);
      try {
        if (search.groupby.length) {
          const g = await rpc(model, 'read_group', [domain, fnames, search.groupby], { lazy: true });
          if (live) { setGroups(g); setOpen({}); }
        } else {
          const res = await rpc(model, 'search_read', [], { domain, fields: fnames, offset, limit, order, context: actionContext });
          if (live) { setGroups(null); setData(res); }
        }
      } catch (e) { toast.error(errMsg(e)); }
      if (live) setLoading(false);
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, JSON.stringify(domain), JSON.stringify(search.groupby), offset, tick, mode]);

  // list_activity: each row's next activity (clock coloured by state + summary).
  const [rowActs, setRowActs] = useState({});
  useEffect(() => {
    if (!cols.some((c) => c.getAttribute('widget') === 'list_activity') || !data.records.length) return;
    rpc('mail.activity', 'search_read', [[['res_model', '=', model], ['res_id', 'in', data.records.map((r) => r.id)]]])
      .then((acts) => { const by = {}; for (const a of acts) if (!by[a.res_id]) by[a.res_id] = a; setRowActs(by); })
      .catch(() => setRowActs({}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, model]);

  // many2many_tags columns show the tag names, as the instance's list does.
  const [tagNames, setTagNames] = useState({});
  useEffect(() => {
    const tagCols = cols.filter((c) => c.getAttribute('widget') === 'many2many_tags' && fields[c.getAttribute('name')] && fields[c.getAttribute('name')].relation);
    if (!tagCols.length) return;
    const recs = [...data.records, ...Object.values(open).filter(Boolean).flat()];
    const want = {};
    for (const c of tagCols) {
      const rel = fields[c.getAttribute('name')].relation;
      for (const r of recs) for (const id of (r[c.getAttribute('name')] || [])) if (!tagNames[`${rel}:${id}`]) (want[rel] = want[rel] || new Set()).add(id);
    }
    if (!Object.keys(want).length) return;
    (async () => {
      const got = {};
      for (const [rel, ids] of Object.entries(want)) {
        try { for (const [id, name] of await rpc(rel, 'name_get', [[...ids]])) got[`${rel}:${id}`] = name; } catch { /* names stay hidden */ }
      }
      setTagNames((t) => ({ ...t, ...got }));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, open]);

  const expand = async (i) => {
    if (open[i]) { setOpen((o) => ({ ...o, [i]: null })); return; }
    const recs = await rpc(model, 'search_read', [], { domain: [...domain, ...groups[i].__domain], fields: fnames, limit: 200, order, count: false });
    setOpen((o) => ({ ...o, [i]: recs }));
  };

  const decor = (rec) => {
    const map = { 'decoration-danger': 'text-red-600', 'decoration-success': 'text-emerald-700', 'decoration-warning': 'text-amber-600', 'decoration-info': 'text-sky-700', 'decoration-muted': 'text-slate-400', 'decoration-bf': 'font-bold', 'decoration-it': 'italic' };
    return Object.entries(map).filter(([a]) => root.getAttribute(a) && pyExpr(root.getAttribute(a), rec)).map(([, c]) => c).join(' ');
  };
  const visible = cols.filter((c) => shown.has(c.getAttribute('name')));
  const optionOf = (c, key) => (String(c.getAttribute('options') || '').match(new RegExp(`'${key}'\\s*:\\s*'([^']+)'`)) || [])[1];
  // drag_and_drop / binary: upload a file into the row, or download it.
  const upload = async (r, c, file) => {
    if (!file) return;
    try {
      const b64 = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1]); fr.onerror = no; fr.readAsDataURL(file); });
      const vals = { [c.getAttribute('name')]: b64 };
      if (c.getAttribute('filename')) vals[c.getAttribute('filename')] = file.name;
      await rpc(model, 'write', [[r.id], vals]);
      toast.success(`${file.name} uploaded`);
      setTick((t) => t + 1);
    } catch (e) { toast.error(errMsg(e)); }
  };
  // web_preview: the document type's report, printed for the row's record.
  const preview = async (r, c) => {
    const resField = optionOf(c, 'res_id') || 'res_id';
    const target = r[resField];
    const resId = Array.isArray(target) ? target[0] : target;
    const rep = r[c.getAttribute('name')];
    const norm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    // The tab opens on the click itself; a later window.open is blocked as a popup.
    const win = window.open('', '_blank');
    try {
      const list = (await api.get(`${apiBase()}/print/templates`, { params: { model: (fields[resField] || {}).relation } })).data.result || [];
      const t = list.find((x) => Array.isArray(rep) && x.report_id === rep[0]) || list.find((x) => norm(x.name) === norm(Array.isArray(rep) ? rep[1] : ''));
      if (!t) { if (win) win.close(); toast.error(`No layout for "${Array.isArray(rep) ? rep[1] : ''}" in this build`); return; }
      const res = await api.get(`${apiBase()}/print/${t.id}`, { params: { res_id: resId }, responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      if (win) win.location.href = url; else window.open(url, '_blank');
    } catch (e) {
      if (win) win.close();
      let msg = null;
      try { msg = JSON.parse(await e.response.data.text()).message; } catch (x) { /* not JSON */ }
      toast.error(msg || errMsg(e));
    }
  };
  // widget="handle": drag a row to a new place; sequences follow the new order.
  const handleCol = cols.find((c) => c.getAttribute('widget') === 'handle');
  const [dragId, setDragId] = useState(null);
  const reorder = async (overId) => {
    if (!handleCol || !dragId || dragId === overId) return;
    const ids = data.records.map((x) => x.id).filter((x) => x !== dragId);
    ids.splice(ids.indexOf(overId) + (data.records.findIndex((x) => x.id === dragId) < data.records.findIndex((x) => x.id === overId) ? 1 : 0), 0, dragId);
    const seq = handleCol.getAttribute('name');
    const base = Math.min(...data.records.map((x) => Number(x[seq]) || 0));
    try {
      for (let i = 0; i < ids.length; i += 1) {
        const rec = data.records.find((x) => x.id === ids[i]);
        if (Number(rec[seq]) !== base + i) await rpc(model, 'write', [[ids[i]], { [seq]: base + i }]);
      }
      setTick((t) => t + 1);
    } catch (e) { toast.error(errMsg(e)); }
    setDragId(null);
  };
  const row = (r) => (
    <tr key={r.id} className={`border-b border-slate-100 hover:bg-slate-50 cursor-pointer ${decor(r)}`} onClick={() => onOpen(r.id, data.records.map((x) => x.id))}
      onDragOver={handleCol ? (e) => e.preventDefault() : undefined} onDrop={handleCol ? (e) => { e.preventDefault(); reorder(r.id); } : undefined}>
      <td className="px-2 w-6" onClick={(e) => e.stopPropagation()}>
        <input type="checkbox" checked={selected.includes(r.id)} onChange={() => toggle(r.id)} />
      </td>
      {visible.map((c) => {
        const fname = c.getAttribute('name');
        const f = fields[fname];
        const w = c.getAttribute('widget');
        let v = displayCell(f, r[fname]);
        if ((w === 'badge' || w === 'label_selection') && v) v = <span className="px-2 py-0.5 rounded-full bg-slate-100 text-[12px]">{v}</span>;
        if (w === 'boolean_toggle') v = <span className={`inline-block w-6 h-3 rounded-full ${r[fname] ? 'bg-primary-600' : 'bg-slate-300'}`} />;
        if (w === 'many2many_tags' && f && f.type === 'many2many') {
          v = (r[fname] || []).map((id) => <span key={id} className="mr-1 px-2 py-0.5 rounded-full bg-slate-100 text-[12px]">{tagNames[`${f.relation}:${id}`] || ''}</span>);
        }
        const stop = (e) => e.stopPropagation();
        if (w === 'do_action' && optionOf(c, 'action') && onOpenAction) {
          v = <button type="button" className="text-primary-600 hover:underline" onClick={(e) => { stop(e); onOpenAction({ type: 'ir.actions.act_window', id: optionOf(c, 'action') }, { active_id: r.id, active_model: model }); }}>{v}</button>;
        }
        if (f && f.type === 'binary') {
          const fnm = c.getAttribute('filename') && r[c.getAttribute('filename')];
          v = (
            <span className="inline-flex items-center gap-2" onClick={stop} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); upload(r, c, e.dataTransfer.files[0]); }}>
              {r[fname] && <button type="button" className="text-primary-600 hover:underline" onClick={() => saveDownload({ filename: fnm || 'document', content: r[fname], encoding: 'base64' })}>{fnm || 'Download'}</button>}
              <label className="cursor-pointer px-2 py-0.5 rounded border border-dashed border-slate-400 text-[12px] text-slate-600 hover:bg-slate-100">
                {r[fname] ? 'Replace' : 'Upload'}
                <input type="file" className="hidden" onChange={(e) => upload(r, c, e.target.files[0])} />
              </label>
            </span>
          );
        }
        if (w === 'web_preview') {
          v = r[fname] ? <button type="button" title="Preview" className="text-primary-600" onClick={(e) => { stop(e); preview(r, c); }}><Eye size={14} /></button> : null;
        }
        if (w === 'handle') {
          v = <span draggable onDragStart={(e) => { stop(e); setDragId(r.id); }} onClick={stop} className="cursor-move text-slate-400"><GripVertical size={14} /></span>;
        }
        if (w === 'progressbar') {
          const pct = Math.max(0, Math.min(100, Number(r[fname]) || 0));
          v = <span className="inline-flex items-center gap-2"><span className="inline-block w-24 h-2 bg-slate-200 rounded"><span className="block h-2 bg-primary-600 rounded" style={{ width: `${pct}%` }} /></span>{`${Math.round(pct)}%`}</span>;
        }
        if (w === 'float_time' && r[fname] !== false && r[fname] != null) {
          const h = Math.floor(Number(r[fname]) || 0);
          v = `${String(h).padStart(2, '0')}:${String(Math.round(((Number(r[fname]) || 0) - h) * 60)).padStart(2, '0')}`;
        }
        if (w === 'remaining_days' && r[fname]) {
          const days = Math.round((new Date(`${String(r[fname]).slice(0, 10)}T00:00:00`) - new Date(new Date().toDateString())) / 86400000);
          const txt = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days === -1 ? 'Yesterday' : days > 0 ? `In ${days} days` : `${-days} days ago`;
          v = <span className={days < 0 ? 'text-red-600 font-semibold' : days === 0 ? 'text-amber-600 font-semibold' : ''}>{txt}</span>;
        }
        if (w === 'many2one_avatar_user' && Array.isArray(r[fname])) {
          v = <span className="inline-flex items-center gap-1.5"><span className="w-5 h-5 rounded-full bg-primary-600 text-white text-[10px] flex items-center justify-center">{String(r[fname][1] || '?')[0]}</span>{r[fname][1]}</span>;
        }
        if (w === 'list_activity') {
          const a = rowActs[r.id];
          v = a ? <span className={`inline-flex items-center gap-1 ${{ overdue: 'text-red-600', today: 'text-amber-600', planned: 'text-emerald-700' }[a.state] || ''}`}><Clock size={13} />{a.summary || a.activity_type_id[1]}</span> : <Clock size={13} className="text-slate-300" />;
        }
        if (modifiersOf(c, r).invisible) v = null;
        return <td key={fname} className={`px-2 py-1.5 whitespace-nowrap ${f && ['integer', 'float', 'monetary'].includes(f.type) ? 'text-right tabular-nums' : ''}`}>{v}</td>;
      })}
    </tr>
  );
  const sumOf = (recs, c) => recs.reduce((s, r) => s + (Number(r[c.getAttribute('name')]) || 0), 0);
  const hasSums = visible.some((c) => c.getAttribute('sum'));

  return (
    <div className="bg-white min-h-full">
      {listAsk && <AskDialog ask={listAsk} onCancel={() => setListAsk(null)} onOk={answerList} />}
      {exportDlg && <ExportDialog model={model} ids={selected} fields={modelFields || {}} initial={cols.map((c) => c.getAttribute('name'))} onClose={() => setExportDlg(false)} />}
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-3 border-b border-slate-200">
        <div>
          <div className="text-[20px] font-semibold tracking-tight text-slate-900 mb-1.5">{crumbs}{title}</div>
          <div className="flex items-center gap-2">
            {!noCreate && !['pivot', 'graph'].includes(mode) && root.getAttribute('create') !== 'false' && root.getAttribute('create') !== '0' && (
              <button type="button" className="px-3 py-1 rounded bg-primary-600 text-white text-[13px]" onClick={onCreate}>Create</button>
            )}
            {ctlButtons.map((b, i) => (b.menu ? (
              <div key={b.label} className="relative">
                <button type="button" className="px-3 py-1 rounded bg-primary-600 text-white text-[13px] inline-flex items-center gap-1" onClick={() => setCtlMenu(ctlMenu === i ? null : i)}>
                  {b.label} <ChevronDown size={12} />
                </button>
                {ctlMenu === i && (
                  <div className="absolute z-40 mt-1 bg-white border shadow-lg rounded py-1 min-w-[220px]">
                    {b.menu.map((x) => <button key={x.label} type="button" className="block w-full text-left px-3 py-1.5 text-[13px] hover:bg-slate-100" onClick={() => runControl(x)}>{x.label}</button>)}
                  </div>
                )}
              </div>
            ) : (
              <button key={b.label} type="button" className="px-3 py-1 rounded bg-primary-600 text-white text-[13px]" onClick={() => runControl(b)}>{b.label}</button>
            )))}
            {/* Supplementary quote lists have no Action menu (CargoFlo). */}
            {selected.length > 0 && !(actionContext && actionContext.supplementary_quote) && (
              <div className="relative">
                <button type="button" className="px-3 py-1 rounded border border-slate-300 text-[13px] inline-flex items-center gap-1" onClick={openActMenu}>
                  <Settings size={12} /> Action <ChevronDown size={12} />
                </button>
                {actMenu && (
                  <div className="absolute z-40 mt-1 bg-white border shadow-lg rounded py-1 min-w-[200px]">
                    {listActs.map(([label, fn]) => <button key={label} type="button" className="block w-full text-left px-3 py-1.5 text-[13px] hover:bg-slate-100" onClick={() => { setActMenu(false); fn(); }}>{label}</button>)}
                    {bindings.map((b) => <button key={b.method} type="button" className="block w-full text-left px-3 py-1.5 text-[13px] hover:bg-slate-100" onClick={() => runBinding(b)}>{b.name}</button>)}
                  </div>
                )}
              </div>
            )}
            {selected.length > 0 && <span className="text-[12px] text-slate-500">{selected.length} selected</span>}
          </div>
        </div>
        {sv && <SearchBar arch={sv.arch} fields={{ ...(sv.fields || {}), ...fields }} actionContext={actionContext} model={model} actionId={action && action.id} title={title} onChange={(s) => { setOffset(0); setSearch(s); }} />}
        <div className="flex items-center gap-2 text-[13px] text-slate-600">
          {mode === 'list' && !groups && <span>{data.length ? `${offset + 1}-${Math.min(offset + limit, data.length)}` : 0} / {data.length}</span>}
          {mode === 'list' && !groups && (
            <>
              <button type="button" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - limit))} className="disabled:opacity-30"><ChevronLeft size={16} /></button>
              <button type="button" disabled={offset + limit >= data.length} onClick={() => setOffset(offset + limit)} className="disabled:opacity-30"><ChevronRight size={16} /></button>
            </>
          )}
          <ViewSwitcher modes={modes} current={mode} onChange={setMode} />
        </div>
      </div>
      {mode === 'kanban' && <KanbanBody model={model} view={views.kanban} domain={domain} groupby={search.groupby} context={actionContext} tick={tick} onOpen={onOpen} onButton={cardButton} />}
      {mode === 'pivot' && <PivotBody model={model} view={views.pivot} domain={domain} groupby={search.groupby} context={actionContext} tick={tick} onDrill={drill} />}
      {mode === 'graph' && <GraphBody model={model} view={views.graph} domain={domain} groupby={search.groupby} context={actionContext} tick={tick} />}
      {mode === 'calendar' && <CalendarBody model={model} view={views.calendar} domain={domain} context={actionContext} tick={tick} onOpen={onOpen} />}
      <div className={mode === 'list' ? 'overflow-x-auto' : 'hidden'}>
        <table className="w-full text-[13px]">
          <thead className="bg-slate-50">
            <tr className="border-b border-slate-200">
              <th className="px-2 w-6">
                <input type="checkbox" checked={!!data.records.length && data.records.every((r) => selected.includes(r.id))}
                  onChange={(e) => setSelected(e.target.checked ? data.records.map((r) => r.id) : [])} />
              </th>
              {visible.map((c) => {
                const f = fields[c.getAttribute('name')] || {};
                return <th key={c.getAttribute('name')} className={`px-2 py-2.5 text-[12px] font-semibold text-slate-600 whitespace-nowrap ${['integer', 'float', 'monetary'].includes(f.type) && c.getAttribute('widget') !== 'handle' ? 'text-right' : 'text-left'}`}>{c.getAttribute('widget') === 'handle' ? '' : (c.getAttribute('string') || f.string)}</th>;
              })}
              <th className="w-6 relative">
                {cols.some((c) => c.getAttribute('optional')) && (
                  <button type="button" onClick={() => setOptMenu(!optMenu)} title="Optional columns"><ChevronDown size={14} /></button>
                )}
                {optMenu && (
                  <div className="absolute right-0 z-30 bg-white border shadow-lg rounded py-1 text-left min-w-[200px]">
                    {cols.filter((c) => c.getAttribute('optional')).map((c) => {
                      const n = c.getAttribute('name');
                      return (
                        <label key={n} className="flex items-center gap-2 px-3 py-1 font-normal hover:bg-slate-100">
                          <input type="checkbox" checked={shown.has(n)} onChange={() => setShown((s) => { const x = new Set(s); if (x.has(n)) x.delete(n); else x.add(n); return x; })} />
                          {c.getAttribute('string') || (fields[n] || {}).string}
                        </label>
                      );
                    })}
                  </div>
                )}
              </th>
            </tr>
          </thead>
          <tbody>
            {loading && <tr><td colSpan={visible.length + 2} className="px-3 py-6 text-center text-slate-400">Loading…</td></tr>}
            {!loading && groups && groups.map((g, i) => {
              const gf = search.groupby[0].split(':')[0];
              const label = displayCell(fields[gf] || (sv && sv.fields && sv.fields[gf]), g[gf]) || 'None';
              return (
                <React.Fragment key={i}>
                  <tr className="bg-slate-50 border-b cursor-pointer font-semibold" onClick={() => expand(i)}>
                    <td colSpan={visible.length + 2} className="px-2 py-1.5">{open[i] ? '▾' : '▸'} {label} ({g.__count})</td>
                  </tr>
                  {open[i] && open[i].map(row)}
                </React.Fragment>
              );
            })}
            {!loading && !groups && data.records.map(row)}
            {!loading && !groups && !data.records.length && (
              <tr><td colSpan={visible.length + 2} className="px-3 py-10 text-center text-slate-400">No records available!</td></tr>
            )}
            {!loading && !groups && hasSums && data.records.length > 0 && (
              <tr className="font-semibold border-t-2">
                <td />
                {visible.map((c) => <td key={c.getAttribute('name')} className="px-2 py-1.5 text-right tabular-nums">{c.getAttribute('sum') ? displayCell(fields[c.getAttribute('name')], sumOf(data.records, c)) : ''}</td>)}
                <td />
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <button type="button" className="hidden" onClick={onCreate}><Plus size={1} /></button>
    </div>
  );
};

export { ArchBody };
