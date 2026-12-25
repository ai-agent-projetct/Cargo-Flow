import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight, ArrowRight, Banknote, BarChart3, Calendar, ChevronDown, ChevronLeft, ChevronRight, Clock, ExternalLink,
  LayoutGrid, LineChart as LineIcon, List, PieChart as PieIcon, Plane, Ship, Star, Table, Truck,
} from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import toast from 'react-hot-toast';
import {
  rpc, parseArch, children, displayCell, fmtNumber,
} from './runtime';

// The kanban, pivot, graph and calendar bodies of a window action. They share
// the list's search bar: each gets the search's domain and group-bys.

const errMsg = (e) => e.response?.data?.message || e.message || 'Something went wrong';
const NUMERIC = ['integer', 'float', 'monetary'];

// ── View switcher ────────────────────────────────────────────────────────────
const VIEWS = {
  list: [List, 'List'], kanban: [LayoutGrid, 'Kanban'], calendar: [Calendar, 'Calendar'], pivot: [Table, 'Pivot'], graph: [BarChart3, 'Graph'],
};
/** The modes of an action this client can show, in the action's own order. */
export const modesOf = (action, fv) => {
  const out = ((action && action.views) || []).map(([, t]) => (t === 'tree' ? 'list' : t)).filter((t) => VIEWS[t] && fv && fv[t === 'list' ? 'tree' : t]);
  return out.length ? [...new Set(out)] : ['list'];
};
export const ViewSwitcher = ({ modes, current, onChange }) => (modes.length < 2 ? null : (
  <div className="flex border border-slate-300 rounded overflow-hidden">
    {modes.map((m) => {
      const [Icon, label] = VIEWS[m];
      return (
        <button key={m} type="button" title={label} aria-label={label} aria-pressed={m === current} onClick={() => onChange(m)}
          className={`px-2 py-1 ${m === current ? 'bg-slate-200 text-slate-900' : 'bg-white text-slate-500 hover:bg-slate-50'}`}><Icon size={15} /></button>
      );
    })}
  </div>
));

/** Every field of the model (a card or a pivot can use ones its arch omits). */
const useModelFields = (model, known) => {
  const [all, setAll] = useState(null);
  useEffect(() => {
    let live = true;
    rpc(model, 'fields_get', []).then((f) => live && setAll(f)).catch(() => live && setAll(known || {}));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]);
  return all;
};

const groupLabel = (fields, gb, v) => {
  if (v === false || v === null || v === undefined || v === '') return 'None';
  const f = fields[gb.split(':')[0]];
  if (f && ['date', 'datetime'].includes(f.type)) return String(v); // already "December 2026"
  if (f && f.type === 'boolean') return v ? 'Yes' : 'No';
  return displayCell(f, v) || String(v);
};

// ── Card expressions ─────────────────────────────────────────────────────────
const TOKEN = /\s*(?:(\d+(?:\.\d+)?)|('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")|(===|!==|==|!=|<=|>=|&&|\|\||[()[\],.!<>+-])|([A-Za-z_$][\w$]*))/y;
const WORDS = new Map([['True', true], ['true', true], ['False', false], ['false', false], ['None', null], ['null', null], ['undefined', undefined]]);
/* eslint-disable eqeqeq */
const COMPARE = {
  '==': (a, b) => a == b, '===': (a, b) => a == b, '!=': (a, b) => a != b, '!==': (a, b) => a != b, '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '>=': (a, b) => a >= b,
};
/* eslint-enable eqeqeq */

/** A QWeb expression ("record.name.value and not x") read by hand: no eval. */
export const qEval = (src, scope) => {
  const s = String(src || '');
  const toks = [];
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(s); m; m = TOKEN.exec(s)) {
    if (m[1]) toks.push({ t: 'n', v: Number(m[1]) });
    else if (m[2]) toks.push({ t: 's', v: m[2].slice(1, -1).replace(/\\(.)/g, '$1') });
    else toks.push(m[3] ? { t: 'o', v: m[3] } : { t: 'i', v: m[4] });
    if (TOKEN.lastIndex >= s.length) break;
  }
  let p = 0;
  const is = (v) => toks[p] && 'oi'.includes(toks[p].t) && toks[p].v === v;
  const list = (end) => { const out = []; while (p < toks.length && !is(end)) { out.push(or()); if (is(',')) p += 1; } p += 1; return out; };
  const primary = () => {
    const k = toks[p];
    p += 1;
    if (!k) return undefined;
    if (k.t === 'n' || k.t === 's') return k.v;
    if (k.v === '(') { const v = or(); p += 1; return v; }
    if (k.v === '[') return list(']');
    if (k.v === '-') return -primary();
    if (k.t === 'i') return WORDS.has(k.v) ? WORDS.get(k.v) : scope[k.v];
    return undefined;
  };
  const postfix = () => {
    let v = primary();
    for (;;) {
      if (is('.')) { p += 1; const key = toks[p] && toks[p].v; p += 1; v = v === null || v === undefined ? undefined : v[key]; }
      else if (is('(')) { p += 1; const args = list(')'); v = typeof v === 'function' ? v(...args) : undefined; }
      else return v;
    }
  };
  const add = () => { let a = postfix(); while (is('+') || is('-')) { const o = toks[p].v; p += 1; const b = postfix(); a = o === '+' ? a + b : a - b; } return a; };
  const compare = () => {
    const a = add();
    if (is('in')) { p += 1; return (add() || []).includes(a); }
    if (is('not') && toks[p + 1] && toks[p + 1].v === 'in') { p += 2; return !(add() || []).includes(a); }
    if (toks[p] && toks[p].t === 'o' && COMPARE[toks[p].v]) { const f = COMPARE[toks[p].v]; p += 1; return f(a, add()); }
    return a;
  };
  const not = () => { if (is('not') || is('!')) { p += 1; return !not(); } return compare(); };
  const and = () => { let a = not(); while (is('and') || is('&&')) { p += 1; const b = not(); a = a && b; } return a; };
  function or() { let a = and(); while (is('or') || is('||')) { p += 1; const b = and(); a = a || b; } return a; }
  try { return or(); } catch (e) { return undefined; }
};
const fill = (text, scope) => String(text || '').replace(/\{\{(.+?)\}\}|#\{(.+?)\}/g, (_, a, b) => qEval(a || b, scope) || '');

// ── Card markup ──────────────────────────────────────────────────────────────
const ICONS = {
  ship: Ship, plane: Plane, road: Truck, truck: Truck, 'arrow-right': ArrowRight, 'external-link': ExternalLink, money: Banknote, calendar: Calendar, 'clock-o': Clock, star: Star,
};
const TAGS = ['div', 'span', 'strong', 'b', 'em', 'i', 'small', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'ul', 'li', 'br', 'table', 'thead', 'tbody', 'tr', 'th', 'td'];
const CARD_CSS = `
.cfk .row{display:flex;flex-wrap:wrap;margin:0 -4px}.cfk .row>*{padding:0 4px}
.cfk [class^="col"],.cfk [class*=" col"]{flex:0 0 100%;max-width:100%}.cfk .col{flex:1 0 0%}
.cfk .col-2{flex-basis:16.66%}.cfk .col-3{flex-basis:25%}.cfk .col-4{flex-basis:33.33%}.cfk .col-6{flex-basis:50%}.cfk .col-8{flex-basis:66.66%}.cfk .col-9{flex-basis:75%}.cfk .col-10{flex-basis:83.33%}
.cfk .d-flex{display:flex}.cfk .justify-content-between{justify-content:space-between}.cfk .align-items-center{align-items:center}
.cfk .text-info{color:#017e84}.cfk .text-muted{color:#6c757d}.cfk .text-right{text-align:right}.cfk .float-right{float:right}
.cfk .font-weight-bold,.cfk strong,.cfk .o_kanban_record_title{font-weight:600}.cfk small{font-size:85%}
.cfk h3{font-size:15px;font-weight:600}.cfk h4{font-size:13px;font-weight:500;margin:6px 0}.cfk h4 svg{display:inline;margin:0 4px}
.cfk .table{width:100%;border-collapse:collapse;margin:4px 0}.cfk .table th,.cfk .table td{padding:2px 4px;border-top:1px solid #dee2e6;text-align:left;font-size:11.5px;vertical-align:top}
.cfk .table-primary>th{background:#d6e4f0}.cfk .table-info{background:#d8eef1}.cfk .table-success{background:#dcefe1}
.cfk .o_kanban_image{float:left;margin-right:8px}`;

const styleOf = (text) => Object.fromEntries(String(text || '').split(';').map((x) => x.split(':')).filter((x) => x.length === 2)
  .map(([k, v]) => [k.trim().replace(/-(\w)/g, (_, c) => c.toUpperCase()), v.trim()]));
const plain = (html) => String(html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').trim();

const FieldCell = ({ node, rec, fields, names }) => {
  const name = node.getAttribute('name');
  const f = fields[name];
  const v = rec[name];
  const klass = node.getAttribute('class') || '';
  switch (node.getAttribute('widget')) {
    case 'many2many_tags':
      // Contacts keep one list of party types behind both tag fields: show it once.
      if (name === 'category_id' && rec.category_ids) return null;
      return (
      <span className="inline-flex flex-wrap gap-1">
        {(v || []).filter((id) => names[`${f && f.relation}:${id}`]).map((id) => <span key={id} className="px-1.5 rounded-full bg-slate-200 text-[11px]">{names[`${f.relation}:${id}`]}</span>)}
      </span>
    );
    case 'priority': return <span className="text-amber-500">{'★'.repeat(Number(v) || 0)}</span>;
    case 'label_selection': return <span className="px-1.5 rounded bg-slate-200 text-[11px]">{displayCell(f, v)}</span>;
    case 'image': return null;
    default: return <span className={klass}>{f && f.type === 'html' ? plain(v) : displayCell(f, v)}</span>;
  }
};

const renderNodes = (nodes, parent, ctx) => {
  const scope = Object.create(parent); // t-set reaches the following siblings
  let taken = false; // a branch of the current t-if chain was drawn
  const out = [];
  [...nodes].forEach((n, i) => {
    if (n.nodeType === 3) { if (n.nodeValue.trim()) out.push(n.nodeValue.replace(/\s+/g, ' ')); else if (out.length && nodes.length > 1 && !ctx.table) out.push(' '); return; }
    if (n.nodeType !== 1) return;
    const has = (a) => n.hasAttribute(a);
    if (has('t-if')) { taken = !!qEval(n.getAttribute('t-if'), scope); if (!taken) return; }
    else if (has('t-elif')) { if (taken) return; taken = !!qEval(n.getAttribute('t-elif'), scope); if (!taken) return; }
    else if (has('t-else')) { if (taken) return; }
    if (has('t-set')) { scope[n.getAttribute('t-set')] = has('t-value') ? qEval(n.getAttribute('t-value'), scope) : n.textContent.trim(); return; }
    out.push(renderNode(n, scope, ctx, i));
  });
  return out;
};

function renderNode(n, scope, ctx, key) {
  const attr = (a) => (n.hasAttribute(`t-att-${a}`) ? qEval(n.getAttribute(`t-att-${a}`), scope) : n.hasAttribute(`t-attf-${a}`) ? fill(n.getAttribute(`t-attf-${a}`), scope) : n.getAttribute(a));
  const tag = n.tagName.toLowerCase();
  const text = ['t-esc', 't-out', 't-raw'].find((a) => n.hasAttribute(a));
  if (tag === 'field') return <FieldCell key={key} node={n} rec={ctx.rec} fields={ctx.fields} names={ctx.names} />;
  if (tag === 'img') return null; // the clone keeps no pictures of these records
  const klass = [n.getAttribute('class'), n.hasAttribute('t-attf-class') || n.hasAttribute('t-att-class') ? attr('class') : ''].filter(Boolean).join(' ');
  const icon = klass.split(/\s+/).map((c) => ICONS[c.replace(/^fa-/, '')]).find(Boolean);
  const Icon = icon;
  const table = ['table', 'thead', 'tbody', 'tr'].includes(tag);
  const inner = text ? plain(qEval(n.getAttribute(text), scope)) : renderNodes(n.childNodes, scope, { ...ctx, table });
  if (tag === 't') return <React.Fragment key={key}>{inner}</React.Fragment>;
  const title = attr('title') || undefined;
  if (tag === 'button' || (tag === 'a' && n.getAttribute('type'))) {
    const press = (e) => {
      e.stopPropagation();
      if (n.getAttribute('type') === 'object') ctx.onButton(n.getAttribute('name'), ctx.rec.id);
      else ctx.onOpen(ctx.rec.id);
    };
    return <button key={key} type="button" title={title} aria-label={title} className={klass} onClick={press}>{Icon ? <Icon size={14} /> : null}{inner}</button>;
  }
  if (Icon) return <Icon key={key} size={/fa-2x/.test(klass) ? 20 : 14} />;
  const El = TAGS.includes(tag) ? tag : 'div';
  if (El === 'br') return <br key={key} />;
  if (El === 'table') return <table key={key} className={klass}><tbody>{inner}</tbody></table>;
  return <El key={key} className={klass || undefined} title={title} style={styleOf(attr('style'))}>{inner}</El>;
}

const Card = ({ rec, template, fields, names, onOpen, onButton }) => {
  const record = {};
  for (const [k, v] of Object.entries(rec)) {
    const f = fields[k];
    record[k] = { raw_value: f && f.type === 'many2one' ? (Array.isArray(v) ? v[0] : false) : v, value: f ? displayCell(f, v) : v };
  }
  const scope = {
    record, widget: { isHtmlEmpty: (h) => !plain(h) }, kanban_image: () => '', read_only_mode: true,
  };
  return (
    <div role="button" tabIndex={0} className="bg-white border border-slate-200 rounded p-2 text-[12.5px] text-slate-700 cursor-pointer hover:shadow-md"
      onClick={() => onOpen(rec.id)} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(rec.id); }}>
      {renderNodes(template.childNodes, scope, { rec, fields, names, onOpen, onButton })}
    </div>
  );
};

// ── Kanban ───────────────────────────────────────────────────────────────────
const PAGE = 40;
export const KanbanBody = ({ model, view, domain, groupby, context, tick, onOpen, onButton }) => {
  const root = useMemo(() => parseArch(view.arch), [view.arch]);
  const template = useMemo(() => [...root.getElementsByTagName('t')].find((t) => t.getAttribute('t-name') === 'kanban-box'), [root]);
  const fields = useModelFields(model, view.fields);
  const gb = groupby[0] || root.getAttribute('default_group_by') || null;
  const [cols, setCols] = useState(null);
  const [names, setNames] = useState({});
  const wanted = useMemo(() => {
    const s = new Set([...root.getElementsByTagName('field')].map((n) => n.getAttribute('name')));
    for (const m of view.arch.matchAll(/record\.(\w+)\./g)) s.add(m[1]);
    return [...s];
  }, [root, view.arch]);
  const page = (dom, offset) => rpc(model, 'search_read', [], {
    domain: dom, fields: wanted.filter((n) => fields[n]), offset, limit: PAGE, order: root.getAttribute('default_order') || null, context,
  });
  // Tags come as ids: read their names once per page of cards.
  const nameTags = async (records) => {
    const by = {};
    for (const n of root.getElementsByTagName('field')) {
      const f = fields[n.getAttribute('name')];
      if (n.getAttribute('widget') === 'many2many_tags' && f && f.relation) for (const r of records) for (const id of r[n.getAttribute('name')] || []) (by[f.relation] = by[f.relation] || new Set()).add(id);
    }
    const got = {};
    for (const [rel, ids] of Object.entries(by)) for (const [id, nm] of await rpc(rel, 'name_get', [[...ids]])) got[`${rel}:${id}`] = nm;
    if (Object.keys(got).length) setNames((x) => ({ ...x, ...got }));
  };

  useEffect(() => {
    if (!fields) return undefined;
    let live = true;
    (async () => {
      try {
        let groups = [{ label: null, domain: [], count: null }];
        const f = gb && fields[gb.split(':')[0]];
        if (f) {
          const got = (await rpc(model, 'read_group', [domain, [], [gb]], { lazy: true, context })).map((g) => ({ value: g[gb], label: groupLabel(fields, gb, g[gb]), domain: g.__domain, count: g.__count }));
          // A selection shows a column for each of its values, empty ones too.
          groups = f.type === 'selection'
            ? [...f.selection.map(([k, label]) => got.find((g) => g.value === k) || { value: k, label, domain: [], count: 0 }), ...got.filter((g) => !f.selection.some(([k]) => k === g.value))]
            : got;
        }
        const read = await Promise.all(groups.map((g) => (g.count === 0 ? { records: [], length: 0 } : page([...domain, ...g.domain], 0))));
        if (!live) return;
        setCols(groups.map((g, i) => ({ ...g, count: read[i].length, records: read[i].records })));
        await nameTags(read.flatMap((r) => r.records));
      } catch (e) { if (live) { setCols([]); toast.error(errMsg(e)); } }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fields, model, gb, tick, JSON.stringify(domain)]);

  const more = async (i) => {
    const c = cols[i];
    try {
      const r = await page([...domain, ...c.domain], c.records.length);
      setCols((all) => all.map((x, j) => (j === i ? { ...x, records: [...x.records, ...r.records] } : x)));
      await nameTags(r.records);
    } catch (e) { toast.error(errMsg(e)); }
  };

  if (!cols || !fields) return <div className="p-6 text-[13px] text-slate-400">Loading…</div>;
  if (!template) return <div className="p-6 text-[13px] text-slate-400">This view has no card layout.</div>;
  const cards = (c) => c.records.map((r) => <Card key={r.id} rec={r} template={template} fields={fields} names={names} onOpen={onOpen} onButton={onButton} />);
  const rest = (c, i) => c.records.length < c.count && (
    <button type="button" className="text-[12.5px] text-primary-600 hover:underline py-1" onClick={() => more(i)}>Load more… ({c.count - c.records.length} remaining)</button>
  );
  const grouped = cols.length !== 1 || cols[0].label !== null;
  return (
    <div className="cfk bg-slate-50 overflow-x-auto">
      <style>{CARD_CSS}</style>
      {grouped ? (
        <div className="flex gap-3 p-3 items-start min-h-[60vh]">
          {cols.map((c, i) => (
            <section key={`${c.label}-${i}`} className="w-[310px] shrink-0">
              <div className="font-semibold text-[14px] text-slate-800 pb-2">{c.label} <span className="text-slate-500 font-normal">({c.count})</span></div>
              <div className="flex flex-col gap-2">{cards(c)}{rest(c, i)}</div>
            </section>
          ))}
          {!cols.length && <div className="p-6 text-[13px] text-slate-400">No records available!</div>}
        </div>
      ) : (
        <div className="p-3">
          <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>{cards(cols[0])}</div>
          {!cols[0].count && <div className="p-6 text-center text-[13px] text-slate-400">No records available!</div>}
          {rest(cols[0], 0)}
        </div>
      )}
    </div>
  );
};

// ── Pivot and graph ──────────────────────────────────────────────────────────
const archParts = (root) => {
  const nodes = children(root).filter((n) => n.tagName === 'field' && n.getAttribute('invisible') !== '1');
  const gb = (n) => n.getAttribute('name') + (n.getAttribute('interval') ? `:${n.getAttribute('interval')}` : '');
  return {
    rows: nodes.filter((n) => !['measure', 'col'].includes(n.getAttribute('type'))).map(gb),
    cols: nodes.filter((n) => n.getAttribute('type') === 'col').map(gb),
    measures: nodes.filter((n) => n.getAttribute('type') === 'measure').map((n) => n.getAttribute('name')),
  };
};
const keyOf = (v) => JSON.stringify(Array.isArray(v) ? v[0] : v);
const measureLabel = (fields, m) => (m === '__count' ? 'Count' : (fields[m] && fields[m].string) || m);
const measureText = (fields, m, v) => (m === '__count' || (fields[m] && fields[m].type === 'integer') ? String(v || 0) : fmtNumber(v || 0));
const canGroup = (fields, gb) => { const f = fields[gb.split(':')[0]]; return f && f.store !== false && !['one2many', 'many2many'].includes(f.type); };

const MeasureMenu = ({ fields, chosen, onToggle }) => {
  const [open, setOpen] = useState(false);
  const all = ['__count', ...Object.keys(fields).filter((k) => k !== 'id' && fields[k].store !== false && NUMERIC.includes(fields[k].type)).sort((a, b) => measureLabel(fields, a).localeCompare(measureLabel(fields, b)))];
  return (
    <div className="relative">
      <button type="button" className="px-3 py-1 rounded bg-primary-600 text-white text-[13px] inline-flex items-center gap-1" aria-expanded={open} onClick={() => setOpen(!open)}>Measures <ChevronDown size={12} /></button>
      {open && (
        <div className="absolute z-40 mt-1 bg-white border shadow-lg rounded py-1 min-w-[230px] max-h-[320px] overflow-y-auto">
          {all.map((m) => (
            <label key={m} className="flex items-center gap-2 px-3 py-1 text-[13px] hover:bg-slate-100"><input type="checkbox" checked={chosen.includes(m)} onChange={() => onToggle(m)} /> {measureLabel(fields, m)}</label>
          ))}
        </div>
      )}
    </div>
  );
};

// ponytail: all row group-bys are nested, only the first column group-by is used; add column nesting when a view needs it.
export const PivotBody = ({ model, view, domain, groupby, context, tick, onDrill }) => {
  const root = useMemo(() => parseArch(view.arch), [view.arch]);
  const arch = useMemo(() => archParts(root), [root]);
  const fields = useModelFields(model, view.fields);
  const [measures, setMeasures] = useState(() => (arch.measures.length ? [...arch.measures, ...(root.getAttribute('display_quantity') ? ['__count'] : [])] : ['__count']));
  const [flip, setFlip] = useState(false);
  const [data, setData] = useState(null);
  const base = groupby.length ? groupby : arch.rows;
  const rowG = (flip ? arch.cols : base).filter((g) => fields && canGroup(fields, g));
  const colG = (flip ? base : arch.cols).filter((g) => fields && canGroup(fields, g)).slice(0, 1);

  useEffect(() => {
    if (!fields) return undefined;
    let live = true;
    const read = (gbs) => rpc(model, 'read_group', [domain, measures.filter((m) => m !== '__count'), gbs], { lazy: false, context });
    (async () => {
      try {
        const levels = rowG.map((_, i) => rowG.slice(0, i + 1));
        const [total, byCol, ...rest] = await Promise.all([read([]), colG.length ? read(colG) : [], ...levels.map(read), ...(colG.length ? levels.map((l) => read([...l, ...colG])) : [])]);
        const cells = new Map();
        const put = (path, col, g) => cells.set(`${path}|${col}`, g);
        put('', '', total[0] || { __domain: [] });
        for (const g of byCol) put('', keyOf(g[colG[0]]), g);
        const rows = [];
        levels.forEach((l, i) => {
          for (const g of rest[i]) { const path = l.map((x) => keyOf(g[x])).join('/'); put(path, '', g); rows.push({ path, depth: i + 1, label: groupLabel(fields, l[i], g[l[i]]) }); }
          for (const g of rest[levels.length + i] || []) put(l.map((x) => keyOf(g[x])).join('/'), keyOf(g[colG[0]]), g);
        });
        // Children right under their parent, each level in the server's order.
        const tree = (parent, depth) => rows.filter((r) => r.depth === depth && (depth === 1 || r.path.startsWith(`${parent}/`))).flatMap((r) => [r, ...tree(r.path, depth + 1)]);
        if (live) setData({ cells, rows: tree('', 1), cols: byCol.map((g) => ({ key: keyOf(g[colG[0]]), label: groupLabel(fields, colG[0], g[colG[0]]) })) });
      } catch (e) { if (live) { setData({ cells: new Map(), rows: [], cols: [] }); toast.error(errMsg(e)); } }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fields, model, tick, flip, measures.join(), JSON.stringify([domain, groupby])]);

  if (!fields || !data) return <div className="p-6 text-[13px] text-slate-400">Loading…</div>;
  const toggle = (m) => setMeasures((s) => (s.includes(m) ? (s.length > 1 ? s.filter((x) => x !== m) : s) : [...s, m]));
  const colKeys = [...data.cols.map((c) => c.key), ''];
  const line = (path, label, depth) => (
    <tr key={path || 'total'} className={`border-b ${depth ? '' : 'font-semibold bg-slate-50'}`}>
      <th scope="row" className="text-left px-2 py-1.5 whitespace-nowrap font-medium" style={{ paddingLeft: 8 + depth * 18 }}>{label}</th>
      {colKeys.flatMap((c) => measures.map((m) => {
        const g = data.cells.get(`${path}|${c}`);
        return (
          <td key={`${c}${m}`} className="px-2 py-1.5 text-right tabular-nums border-l">
            {g && g.__count > 0 && <button type="button" className="hover:underline" title="Show these records" onClick={() => onDrill([...domain, ...(path || c ? g.__domain : [])])}>{measureText(fields, m, g[m])}</button>}
          </td>
        );
      }))}
    </tr>
  );
  return (
    <div className="p-3">
      <div className="flex gap-2 mb-3">
        <MeasureMenu fields={fields} chosen={measures} onToggle={toggle} />
        <button type="button" title="Flip axis" aria-label="Flip axis" className="px-2 py-1 rounded border border-slate-300" onClick={() => setFlip(!flip)}><ArrowLeftRight size={14} /></button>
      </div>
      <div className="overflow-x-auto">
        <table className="text-[13px] border">
          <thead>
            <tr className="border-b bg-slate-50">
              <th rowSpan={2} />
              {data.cols.map((c) => <th key={c.key} colSpan={measures.length} className="px-2 py-1.5 border-l text-left">{c.label}</th>)}
              <th colSpan={measures.length} className="px-2 py-1.5 border-l text-left">Total</th>
            </tr>
            <tr className="border-b">{colKeys.flatMap((c) => measures.map((m) => <th key={`${c}${m}`} className="px-2 py-1 border-l text-right font-medium text-slate-600">{measureLabel(fields, m)}</th>))}</tr>
          </thead>
          <tbody>{line('', 'Total', 0)}{data.rows.map((r) => line(r.path, r.label, r.depth))}</tbody>
        </table>
      </div>
    </div>
  );
};

const COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#4a3aa7', '#e34948'];
export const GraphBody = ({ model, view, domain, groupby, context, tick }) => {
  const root = useMemo(() => parseArch(view.arch), [view.arch]);
  const arch = useMemo(() => archParts(root), [root]);
  const fields = useModelFields(model, view.fields);
  const [type, setType] = useState(root.getAttribute('type') || 'bar');
  const [measure, setMeasure] = useState(arch.measures[0] || '__count');
  const [data, setData] = useState(null);
  const gb = (groupby.length ? groupby : arch.rows).filter((g) => fields && canGroup(fields, g))[0];
  useEffect(() => {
    if (!fields) return undefined;
    let live = true;
    rpc(model, 'read_group', [domain, measure === '__count' ? [] : [measure], gb ? [gb] : []], { lazy: false, context })
      .then((gs) => live && setData(gs.map((g) => ({ name: gb ? groupLabel(fields, gb, g[gb]) : 'Total', value: Number(g[measure]) || 0 }))))
      .catch((e) => { if (live) { setData([]); toast.error(errMsg(e)); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fields, model, tick, measure, gb, JSON.stringify(domain)]);
  if (!fields || !data) return <div className="p-6 text-[13px] text-slate-400">Loading…</div>;
  const text = (v) => measureText(fields, measure, v);
  const label = measureLabel(fields, measure);
  const axes = [<CartesianGrid key="g" vertical={false} stroke="#e2e8f0" />, <XAxis key="x" dataKey="name" tick={{ fontSize: 12 }} />, <YAxis key="y" tick={{ fontSize: 12 }} width={80} tickFormatter={(v) => v.toLocaleString('en-US')} />, <Tooltip key="t" formatter={(v) => [text(v), label]} />];
  const charts = {
    bar: <BarChart data={data}>{axes}<Bar dataKey="value" name={label} fill={COLORS[0]} maxBarSize={48} radius={[4, 4, 0, 0]} /></BarChart>,
    line: <LineChart data={data}>{axes}<Line dataKey="value" name={label} stroke={COLORS[0]} strokeWidth={2} /></LineChart>,
    pie: <PieChart><Pie data={data} dataKey="value" nameKey="name" outerRadius="75%" label={(d) => d.name}>{data.map((d, i) => <Cell key={d.name} fill={COLORS[i % COLORS.length]} stroke="#fff" />)}</Pie><Tooltip formatter={text} /></PieChart>,
  };
  return (
    <div className="p-3">
      <div className="flex gap-2 mb-3">
        <MeasureMenu fields={fields} chosen={[measure]} onToggle={setMeasure} />
        {[['bar', BarChart3, 'Bar chart'], ['line', LineIcon, 'Line chart'], ['pie', PieIcon, 'Pie chart']].map(([k, Icon, name]) => (
          <button key={k} type="button" title={name} aria-label={name} aria-pressed={type === k} className={`px-2 py-1 rounded border border-slate-300 ${type === k ? 'bg-slate-200' : ''}`} onClick={() => setType(k)}><Icon size={14} /></button>
        ))}
      </div>
      <div className="text-[13px] text-slate-600 mb-1">{label}</div>
      {data.length ? <ResponsiveContainer width="100%" height={420}>{charts[type] || charts.bar}</ResponsiveContainer> : <div className="p-10 text-center text-[13px] text-slate-400">No records available!</div>}
    </div>
  );
};

// ── Calendar ─────────────────────────────────────────────────────────────────
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayOf = (field, v) => (field && field.type === 'datetime' ? iso(new Date(`${String(v).replace(' ', 'T').replace(/(\.\d+)?Z?$/, '')}Z`)) : String(v).slice(0, 10));
// ponytail: month scale only; add day / week when someone plans by the hour.
export const CalendarBody = ({ model, view, domain, context, tick, onOpen }) => {
  const root = useMemo(() => parseArch(view.arch), [view.arch]);
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [events, setEvents] = useState(null);
  const fields = view.fields || {};
  const from = root.getAttribute('date_start');
  const to = root.getAttribute('date_stop') || from;
  const shown = children(root).filter((n) => n.tagName === 'field').map((n) => n.getAttribute('name')).filter((n) => n !== from && n !== to);
  const first = new Date(month.getFullYear(), month.getMonth(), 1 - month.getDay());
  const days = Array.from({ length: 42 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + i));
  useEffect(() => {
    let live = true;
    // One day wider than the grid: datetimes are stored in UTC.
    const end = new Date(first.getFullYear(), first.getMonth(), first.getDate() + 43);
    const start = new Date(first.getFullYear(), first.getMonth(), first.getDate() - 1);
    rpc(model, 'search_read', [], { domain: [...domain, [from, '<', iso(end)], [to, '>=', iso(start)]], fields: ['display_name', from, to, ...shown], context, count: false })
      .then((r) => live && setEvents(r)).catch((e) => { if (live) { setEvents([]); toast.error(errMsg(e)); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, tick, month, JSON.stringify(domain)]);
  const move = (n) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const today = iso(new Date());
  return (
    <div className="p-3">
      <div className="flex items-center gap-2 mb-3">
        <button type="button" aria-label="Previous month" className="p-1 rounded border border-slate-300" onClick={() => move(-1)}><ChevronLeft size={16} /></button>
        <button type="button" className="px-3 py-1 rounded border border-slate-300 text-[13px]" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); }}>Today</button>
        <button type="button" aria-label="Next month" className="p-1 rounded border border-slate-300" onClick={() => move(1)}><ChevronRight size={16} /></button>
        <span className="text-[16px] font-semibold text-slate-800">{month.toLocaleString('en-US', { month: 'long', year: 'numeric' })}</span>
      </div>
      <div className="grid grid-cols-7 border-l border-t text-[12px]">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="border-r border-b bg-slate-50 px-2 py-1 font-semibold text-slate-600">{d}</div>)}
        {days.map((d) => {
          const key = iso(d);
          const mine = (events || []).filter((e) => e[from] && dayOf(fields[from], e[from]) <= key && dayOf(fields[to], e[to] || e[from]) >= key);
          return (
            <div key={key} className={`border-r border-b min-h-[104px] max-h-[180px] overflow-y-auto p-1 min-w-0 ${d.getMonth() === month.getMonth() ? '' : 'bg-slate-50 text-slate-400'}`}>
              <div className={`text-right ${key === today ? 'font-bold text-primary-600' : ''}`}>{d.getDate()}</div>
              {mine.map((e) => {
                const label = shown.map((n) => displayCell(fields[n], e[n])).filter(Boolean).join(', ') || e.display_name;
                return <button key={e.id} type="button" title={label} className="block w-full text-left truncate rounded bg-primary-100 text-slate-800 px-1 mb-0.5 hover:bg-primary-200" onClick={() => onOpen(e.id)}>{label}</button>;
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
};
