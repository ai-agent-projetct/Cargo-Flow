import React, { useEffect, useMemo, useState } from 'react';
import {
  Routes, Route, useNavigate, useParams, useLocation, Link,
} from 'react-router-dom';
import {
  BarChart2, Boxes, CalendarDays, ChevronDown, FileText, Landmark, LayoutGrid, LifeBuoy, Settings, Shield, Ship, Tag, Users, Warehouse, Wrench, X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../../services/api';
import {
  rpc, loadMenus, pyEval, parseArch, children, modifiersOf, saveDownload, apiBase, setApiBase, readBranch, saveBranch,
} from './runtime';
import { FormView, ListView, ArchBody, AskDialog, withNames } from './views';
import ReportView from './reports';

// CargoFlo "Agency" - the liner agency ERP. Menus,
// actions and views are the instance's own (backend/src/agency/upstream);
// this shell only routes between them the way the Odoo web client does.

// Route base of the clone being shown; set by the AgencyErp props.
let BASE = '/admin/agency-erp';
const APP_ORDER = ['Booking', 'Operations', 'Maintenance', 'Repair', 'Schedules', 'Contacts', 'Accounting', 'Configuration', 'Reporting', 'Administration'];

const errMsg = (e) => e.response?.data?.message || e.message || 'Something went wrong';
const ctxEval = (s, env = {}) => pyEval(s || '{}', { uid: 1, ...env }) || {};

const useViews = (action) => {
  const [fv, setFv] = useState(null);
  useEffect(() => {
    if (!action) return;
    setFv(null);
    const views = [...(action.views || [[false, 'tree'], [false, 'form']])];
    if (!views.some(([, t]) => t === 'form')) views.push([false, 'form']);
    views.push([action.search_view_id ? action.search_view_id[0] : false, 'search']);
    rpc(action.res_model, 'load_views', [], { views }).then((r) => setFv(r.fields_views)).catch((e) => toast.error(errMsg(e)));
  }, [action]);
  return fv;
};

/** A target="new" action: a wizard or a sub-record in a dialog. */
const WizardDialog = ({ action, onClose, onDone }) => {
  const [fv, setFv] = useState(null);
  const [values, setValues] = useState(null);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(null);
  const ctx = useMemo(() => (typeof action.context === 'string' ? ctxEval(action.context, action.env) : (action.context || {})), [action]);
  useEffect(() => {
    (async () => {
      try {
        const views = await rpc(action.res_model, 'load_views', [], { views: [[action.view_id ? (Array.isArray(action.view_id) ? action.view_id[0] : action.view_id) : false, 'form']] });
        const form = views.fields_views.form;
        setFv(form);
        if (action.res_id) {
          const [r] = await rpc(action.res_model, 'read', [[action.res_id], Object.keys(form.fields || {})]);
          setValues(r);
        } else {
          const d = await rpc(action.res_model, 'default_get', [Object.keys(form.fields || {})], { context: ctx });
          const fromCtx = Object.fromEntries(Object.entries(ctx).filter(([k]) => k.startsWith('default_')).map(([k, v]) => [k.slice(8), v]));
          setValues(await withNames(form.fields || {}, { ...d, ...fromCtx }));
        }
      } catch (e) { toast.error(errMsg(e)); onClose(); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action]);
  if (!fv || !values) return null;
  const root = parseArch(fv.arch);
  const footer = children(root).find((n) => n.tagName === 'footer');
  // Fields marked on_change ask the server for the values that follow.
  const setValue = async (k, v) => {
    setValues((s) => ({ ...s, [k]: v }));
    const node = root.querySelector(`field[name="${k}"]`);
    if (!node || node.getAttribute('on_change') !== '1') return;
    try {
      const res = await rpc(action.res_model, 'onchange', [{ ...values, [k]: v }, k], { context: ctx });
      if (res && res.value && Object.keys(res.value).length) setValues((s) => ({ ...s, ...res.value }));
    } catch (e) { /* onchange is best effort */ }
  };
  const run = async (b) => {
    if (b.getAttribute('special') === 'cancel') { onClose(); return; }
    setBusy(true);
    try {
      const vals = Object.fromEntries(Object.entries(values).filter(([k]) => fv.fields[k] && fv.fields[k].type !== 'one2many' && k !== 'id').map(([k, v]) => [k, Array.isArray(v) && fv.fields[k].type === 'many2one' ? v[0] : (fv.fields[k].type === 'many2many' ? [[6, 0, v || []]] : v)]));
      const id = action.res_id || await rpc(action.res_model, 'create', [vals], { context: ctx });
      if (action.res_id) await rpc(action.res_model, 'write', [[id], vals]);
      if (b.getAttribute('special') === 'save') { onDone(null); return; }
      const res = await rpc(action.res_model, b.getAttribute('name'), [[id]], { context: ctx });
      if (res && res.type === 'cf.input') { setAsk({ ...res, recId: id }); return; }
      if (res && res.download) { saveDownload(res.download); onClose(); return; }
      onDone(res && res.type ? res : null);
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  const answer = async (value) => {
    const q = ask;
    setAsk(null);
    try {
      const res = await rpc(action.res_model, q.method, [[q.recId]], { value, context: ctx });
      if (res && res.download) { saveDownload(res.download); onClose(); return; }
      onDone(res && res.type ? res : null);
    } catch (e) { toast.error(errMsg(e)); }
  };
  if (ask) return <AskDialog ask={ask} onCancel={() => setAsk(null)} onOk={answer} />;
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center pt-16 px-4">
      <div className="bg-white rounded shadow-xl w-full max-w-4xl max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between px-4 py-2 border-b">
          <h3 className="text-base">{action.name || root.getAttribute('string')}</h3>
          <button type="button" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="p-4"><ArchBody fv={fv} values={values} mode="edit" model={action.res_model} setValue={setValue} /></div>
        <div className="flex gap-2 px-4 py-2 border-t">
          {footer ? children(footer).filter((b) => b.tagName === 'button' && !modifiersOf(b, values).invisible).map((b, i) => (
            <button key={i} type="button" disabled={busy} onClick={() => run(b)}
              className={`px-3 py-1 rounded text-[13px] ${/oe_highlight|btn-primary/.test(b.getAttribute('class') || '') ? 'bg-primary-600 text-white' : 'border border-slate-300'}`}>
              {b.getAttribute('string')}
            </button>
          )) : <button type="button" className="px-3 py-1 rounded bg-primary-600 text-white text-[13px]" onClick={() => run({ getAttribute: (a) => (a === 'special' ? 'save' : null) })}>Save</button>}
        </div>
      </div>
    </div>
  );
};

/** A target="new" list action (Containers / Trucks of a house): the list in a dialog. */
const isListAction = (a) => !a.res_id && Array.isArray(a.views) && a.views.length > 0 && ['list', 'tree'].includes(a.views[0][1]);
const ListDialog = ({ action, onClose, onOpenAction }) => {
  const fv = useViews(action);
  if (!fv || !fv.tree) return null;
  const env = { uid: 1, active_id: action.env && action.env.active_id, active_ids: action.env && action.env.active_id ? [action.env.active_id] : [] };
  const ctx = typeof action.context === 'string' ? ctxEval(action.context, env) : (action.context || {});
  const domain = (typeof action.domain === 'string' ? pyEval(action.domain, env) : action.domain) || [];
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center pt-16 px-4">
      <div className="bg-white rounded shadow-xl w-full max-w-4xl max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between px-4 py-2 border-b">
          <h3 className="text-base">{action.name}</h3>
          <button type="button" onClick={onClose}><X size={16} /></button>
        </div>
        <ListView
          model={action.res_model}
          tv={fv.tree}
          sv={null}
          action={action}
          title=""
          noCreate
          actionContext={ctx}
          baseDomain={domain}
          onOpen={(id) => { onClose(); onOpenAction({ type: 'ir.actions.act_window', id: `m:${action.res_model}`, res_model: action.res_model, res_id: id, name: action.name, views: [[false, 'form']] }, action.env || {}); }}
          onCreate={() => {}}
          onOpenAction={onOpenAction}
        />
        <div className="flex gap-2 px-4 py-2 border-t">
          <button type="button" className="px-3 py-1 rounded border border-slate-300 text-[13px]" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
};

// Names of actions opened outside the menus (breadcrumb labels).
const ACTION_NAMES = {};

/** List + form of one window action, at /action/:actionId[/:recordId]. */
const ActionView = ({ actionsById, openAction }) => {
  const { actionId, recordId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [action, setAction] = useState(actionsById[actionId] || null);
  useEffect(() => {
    if (actionsById[actionId]) { setAction(actionsById[actionId]); return; }
    api.get(`${apiBase()}/action/${actionId}`).then((r) => { ACTION_NAMES[actionId] = r.data.result.name; setAction(r.data.result); }).catch((e) => toast.error(errMsg(e)));
  }, [actionId, actionsById]);
  const extra = useMemo(() => {
    try { return JSON.parse(new URLSearchParams(location.search).get('ctx') || '{}'); } catch (e) { return {}; }
  }, [location.search]);
  const fv = useViews(action);
  if (!action || !fv) return <div className="p-6 text-[13px] text-slate-400">Loading…</div>;
  if (extra.name && action.name !== extra.name) { ACTION_NAMES[actionId] = extra.name; }
  const title = extra.name || action.name;
  const env = { uid: 1, active_id: extra.active_id, active_ids: extra.active_id ? [extra.active_id] : [], context: extra };
  // Opened from a record's button: the action knows that record (Odoo's active_id).
  const actionContext = { ...(extra.active_id ? { active_id: extra.active_id, active_ids: [extra.active_id], ...(extra.active_model ? { active_model: extra.active_model } : {}) } : {}), ...ctxEval(action.context, env), ...(extra.context || {}) };
  // The action's own domain, plus one a button returned (records it found).
  const baseDomain = [...((typeof action.domain === 'string' ? pyEval(action.domain, env) : action.domain) || []), ...(extra.domain || [])];
  const base = `${BASE}/action/${actionId}`;
  const qs = location.search;
  // Opened from a button: stay in the app it came from, with its breadcrumbs.
  const keep = { state: location.state };
  const trail = (location.state && location.state.crumbs) || [];
  const crumbs = trail.length ? trail.map((c, i) => (
    <React.Fragment key={i}>
      <Link to={c.to} state={{ app: location.state.app, crumbs: trail.slice(0, i) }} className="text-primary-600 hover:underline">{c.label}</Link>
      <span className="text-slate-500"> / </span>
    </React.Fragment>
  )) : null;

  // A menu that opens a wizard (report options, lock dates): its dialog, with
  // the buttons in its footer. Closing goes back to the screen before it.
  if (action.target === 'new' && !recordId) {
    const leave = () => (location.key !== 'default' ? navigate(-1) : navigate(BASE));
    return <WizardDialog key={actionId} action={{ ...action, env }} onClose={leave} onDone={(next) => { if (next && next.type !== 'ir.actions.act_window_close') openAction(next); else { toast.success('Done.'); leave(); } }} />;
  }

  if (recordId) {
    return (
      <FormView
        key={recordId}
        model={action.res_model}
        id={recordId === 'new' ? null : recordId}
        fv={fv.form}
        title={title}
        crumbs={crumbs}
        actionContext={actionContext}
        onBack={() => navigate(`${base}${qs}`, keep)}
        onCreated={(newId) => navigate(newId ? `${base}/${newId}${qs}` : `${base}/new${qs}`, { replace: !!newId, ...keep })}
        onOpenAction={openAction}
      />
    );
  }
  const shown = fv.tree || fv.kanban || fv.pivot || fv.graph || fv.calendar;
  if (!shown) {
    return <FormView key={action.res_id || 'new'} model={action.res_model} id={action.res_id || null} fv={fv.form} title={title} crumbs={crumbs} actionContext={actionContext} onBack={() => navigate(BASE)} onCreated={(newId) => newId && navigate(`${base}/${newId}${qs}`, keep)} onOpenAction={openAction} />;
  }
  return (
    <ListView
      key={`${actionId}${qs}`}
      model={action.res_model}
      tv={fv.tree || { arch: '<tree/>', fields: {} }}
      views={fv}
      sv={fv.search}
      action={action}
      title={title}
      crumbs={crumbs}
      actionContext={actionContext}
      baseDomain={baseDomain}
      onOpen={(id) => navigate(`${base}/${id}${qs}`, keep)}
      onCreate={() => navigate(`${base}/new${qs}`, keep)}
      onOpenAction={openAction}
    />
  );
};

// One menu per first level ("Reporting"), its deeper levels as headings inside.
const menusOf = (app) => {
  const top = new Map();
  for (const [section, items] of app.sections) {
    const [head, ...rest] = section.split(' / ');
    if (!top.has(head)) top.set(head, []);
    top.get(head).push([rest.join(' / '), items]);
  }
  return [...top.entries()];
};

// An icon that says what the app is about, by its name.
const APP_ICONS = [
  [/book|quot|sale|crm/i, FileText], [/operat|freight|ship/i, Ship], [/mainten|repair/i, Wrench], [/sched|calend/i, CalendarDays], [/contact|organi|partner/i, Users],
  [/account|invoic/i, Landmark], [/config|setting/i, Settings], [/report|dashboard|analy/i, BarChart2], [/admin/i, Shield], [/tariff|rate|price/i, Tag], [/warehouse|cfs|inventor/i, Warehouse],
];
const iconOf = (name) => (APP_ICONS.find(([re]) => re.test(name)) || [null, Boxes])[1];

const Home = ({ apps, title }) => (
  <div className="px-5 py-10 max-w-6xl mx-auto">
    <h1 className="text-[28px] font-bold tracking-tight text-slate-900 mb-6">{title.replace(/^CargoFlo - /, '')}</h1>
    <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
      {apps.map((a) => {
        const Icon = iconOf(a.name);
        const n = [...a.sections.values()].flat().length;
        return (
          <Link key={a.name} to={a.first} className="group flex items-center gap-4 p-4 bg-white border border-slate-200 rounded-xl shadow-sm transition-shadow hover:shadow-lg">
            <span className="w-12 h-12 shrink-0 rounded-lg bg-primary-50 text-primary-600 flex items-center justify-center transition-colors group-hover:bg-primary-600 group-hover:text-white"><Icon size={22} /></span>
            <span className="min-w-0">
              <span className="block text-[15px] font-semibold text-slate-900 truncate">{a.name}</span>
              <span className="block text-[12.5px] text-slate-500">{n} {n === 1 ? 'screen' : 'screens'}</span>
            </span>
          </Link>
        );
      })}
    </div>
  </div>
);

/** Company or branch, and financial year, to work in. */
const YEAR = new Date().getFullYear();
const YEARS = [0, 1, 2, 3].flatMap((i) => [[`${YEAR - i}-01-01_${YEAR - i}-12-31`, `Year ${YEAR - i}`], [`${YEAR - i}-04-01_${YEAR - i + 1}-03-31`, `Apr ${YEAR - i} - Mar ${YEAR - i + 1}`]]);
const Branch = ({ onChange }) => {
  const [companies, setCompanies] = useState([]);
  const [b, setB] = useState(readBranch);
  useEffect(() => { rpc('res.company', 'name_search', [''], { limit: 200 }).then(setCompanies).catch(() => setCompanies([])); }, []);
  const set = (k) => (e) => { const next = { ...b, [k]: e.target.value }; setB(next); saveBranch(next); onChange(); };
  const look = 'border border-slate-200 rounded-lg bg-white px-2 py-1 text-[13px] max-w-[180px]';
  return (
    <span className="ml-auto inline-flex items-center gap-1.5">
      <select aria-label="Company or branch" className={look} value={b.company || ''} onChange={set('company')}>
        <option value="">All companies</option>
        {companies.map(([id, name]) => <option key={id} value={String(id)}>{name}</option>)}
      </select>
      <select aria-label="Financial year" className={look} value={b.year || ''} onChange={set('year')}>
        <option value="">All years</option>
        {YEARS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </span>
  );
};

// base: route prefix; api: '/odoo' (Agency) or '/odoo-dpw' (CargoFlo);
// title: name shown before an app is opened.
const AgencyErp = ({ base = '/admin/agency-erp', api: apiPath = '/odoo', title = 'CargoFlo - Agency' }) => {
  BASE = base;
  setApiBase(apiPath);
  const [menus, setMenus] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [openMenu, setOpenMenu] = useState(null);
  const [branch, setBranch] = useState(0);
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => { setMenus(null); loadMenus().then(setMenus).catch((e) => toast.error(errMsg(e))); }, [apiPath]);

  const actionsById = useMemo(() => Object.fromEntries((menus || []).filter((m) => m.action).map((m) => [m.action.id, m.action])), [menus]);
  // App -> section -> items, in the instance's own order.
  const apps = useMemo(() => {
    const byApp = new Map();
    for (const m of (menus || []).slice().sort((a, b) => a.sequence - b.sequence)) {
      const parts = m.parts || m.path.split('/');
      const app = parts[0];
      if (!byApp.has(app)) byApp.set(app, { name: app, sections: new Map() });
      const section = parts.length > 2 ? parts.slice(1, -1).join(' / ') : '';
      const a = byApp.get(app);
      if (!a.sections.has(section)) a.sections.set(section, []);
      a.sections.get(section).push({ ...m, to: m.link ? m.link : m.report ? `${BASE}/report/${m.report}` : `${BASE}/action/${m.action ? m.action.id : 0}` });
    }
    return [...byApp.values()]
      .map((a) => ({ ...a, first: [...a.sections.values()][0][0].to }))
      .sort((a, b) => (APP_ORDER.indexOf(a.name) + 99) % 99 - (APP_ORDER.indexOf(b.name) + 99) % 99);
  }, [menus]);
  const currentApp = useMemo(() => {
    const st = location.state && location.state.app;
    if (st && apps.some((a) => a.name === st)) return apps.find((a) => a.name === st);
    const m = location.pathname.match(/\/action\/(\d+)/);
    const r = location.pathname.match(/\/report\/(\w+)/);
    if (!m && !r) return null;
    return apps.find((a) => [...a.sections.values()].flat().some((i) => (m ? i.action && String(i.action.id) === m[1] : i.report === r[1]))) || null;
  }, [apps, location.pathname, location.state]);

  const openAction = async (act, env = {}) => {
    try {
      if (act && act.type === 'cf.url') { window.location.assign(act.url); return; }
      if (act && act.type === 'cf.newtab') { window.open(window.location.href, '_blank', 'noopener'); return; }
      if (act && act.type === 'cf.tab') { window.open(`${BASE}/action/m:${act.model}/${act.id}`, '_blank', 'noopener'); return; }
      if (act && act.type === 'cf.notify') { toast.success(act.message); return; }
      if (act && act.type === 'ir.actions.act_window_close') return;
      if (act && act.type === 'cf.download') { saveDownload(act.download); return; }
      if (act && act.type === 'cf.downloads') {
        // One after the other: browsers drop downloads started together.
        for (const f of act.files) { saveDownload(f); await new Promise((ok) => { setTimeout(ok, 400); }); }
        toast.success(`${act.files.length} file(s) downloaded.`);
        return;
      }
      if (act && act.type === 'cf.report') { navigate(`${BASE}/report/${act.kind}?${new URLSearchParams(act.params || {})}`, { state: { app: currentApp ? currentApp.name : undefined } }); return; }
      let action = act;
      // A button's context, then the opened action's own (it wins, as in Odoo).
      if (!action.res_model && action.id) {
        const full = (await api.get(`${apiBase()}/action/${encodeURIComponent(action.id)}`)).data.result;
        const own = typeof full.context === 'string' ? ctxEval(full.context, env) : (full.context || {});
        action = { ...full, context: { ...(act.context && typeof act.context === 'object' ? act.context : {}), ...own } };
      }
      if (action.target === 'new') { setDialog({ ...action, env }); return; }
      const ctx = typeof action.context === 'string' ? ctxEval(action.context, env) : (action.context || {});
      // A list a button computed ([('id', 'in', ...)]) travels with the URL.
      const domain = Array.isArray(act.domain) ? act.domain : undefined;
      // A screen with no window action of its own keeps the name the button gave it.
      const name = !action.id || String(action.id).startsWith('m:') ? action.name : undefined;
      const q = `?ctx=${encodeURIComponent(JSON.stringify({ active_id: env.active_id, active_model: env.active_model, context: ctx, domain, name }))}`;
      // Breadcrumbs as in Odoo: the list, the record, then the opened screen.
      const prev = (location.state && location.state.crumbs) || [];
      const here = [];
      const pm = location.pathname.match(/^(.*\/action\/[^/]+)(?:\/([^/]+))?$/);
      if (pm) {
        const aid = pm[1].split('/').pop();
        const a = actionsById[aid];
        const listLabel = (a && a.name) || ACTION_NAMES[aid] || 'Back';
        if (pm[2]) {
          here.push({ label: listLabel, to: `${pm[1]}${location.search}` });
          let label = `#${pm[2]}`;
          if (env.active_model && env.active_id) {
            try { const [[, nm]] = await rpc(env.active_model, 'name_get', [[env.active_id]]); label = nm || label; } catch (e) { /* id stays */ }
          }
          here.push({ label, to: `${location.pathname}${location.search}` });
        } else here.push({ label: listLabel, to: `${location.pathname}${location.search}` });
      }
      const nav = { state: { app: currentApp ? currentApp.name : (location.state && location.state.app), crumbs: [...prev, ...here] } };
      if (action.res_id) navigate(`${BASE}/action/${action.id || 0}/${action.res_id}${q}`, nav);
      else navigate(`${BASE}/action/${action.id || `m:${action.res_model}`}${q}`, nav);
    } catch (e) { toast.error(errMsg(e)); }
  };

  // The menu entry of the screen on show.
  const here = (it) => location.pathname === it.to || location.pathname.startsWith(`${it.to}/`);

  if (!menus) return <div className="p-6 text-[13px] text-slate-400">Loading {title}…</div>;

  return (
    <div className="-m-4 lg:-m-6 min-h-[calc(100vh-3.5rem)] bg-slate-50 text-slate-800">
      {/* App bar */}
      <nav className="flex flex-wrap items-center min-h-[48px] bg-white border-b border-slate-200 text-slate-600 px-3 gap-0.5 relative" onMouseLeave={() => setOpenMenu(null)}>
        <Link to={BASE} className="p-2 text-primary-600 hover:bg-slate-100 rounded-lg" title="Home menu" aria-label="Home menu"><LayoutGrid size={18} /></Link>
        <span className="text-[15px] font-bold tracking-tight text-slate-900 pl-1 pr-3">{currentApp ? currentApp.name : title}</span>
        {currentApp && menusOf(currentApp).map(([section, groups]) => (section === '' ? groups[0][1].map((it) => (
          <Link key={it.id} to={it.to} className={`px-3 py-1.5 rounded-lg text-[13.5px] hover:bg-slate-100 hover:text-slate-900 ${here(it) ? 'bg-primary-50 text-primary-700 font-semibold' : 'font-medium'}`}>{it.name}</Link>
        )) : (
          <div key={section} className="relative">
            <button type="button" aria-expanded={openMenu === section} className={`px-3 py-1.5 rounded-lg text-[13.5px] hover:bg-slate-100 hover:text-slate-900 inline-flex items-center gap-1 ${groups.some(([, items]) => items.some(here)) ? 'bg-primary-50 text-primary-700 font-semibold' : 'font-medium'}`} onClick={() => setOpenMenu(openMenu === section ? null : section)}>
              {section} <ChevronDown size={12} />
            </button>
            {openMenu === section && (
              <div className="absolute left-0 top-full z-40 bg-white text-slate-800 border border-slate-200 shadow-lg rounded-xl p-1 min-w-[230px] max-h-[70vh] overflow-y-auto">
                {groups.map(([sub, items]) => (
                  <React.Fragment key={sub}>
                    {sub && <div className="px-3 pt-2.5 pb-1 text-[12px] font-semibold text-slate-500">{sub}</div>}
                    {items.map((it) => <Link key={it.id} to={it.to} onClick={() => setOpenMenu(null)} className={`block px-3 py-1.5 rounded-lg text-[13.5px] hover:bg-slate-100 ${here(it) ? 'text-primary-700 font-semibold' : ''}`}>{it.name}</Link>)}
                  </React.Fragment>
                ))}
              </div>
            )}
          </div>
        )))}
        {apiPath === '/odoo-dpw' && <Branch onChange={() => setBranch((n) => n + 1)} />}
        {apiPath === '/odoo-dpw' && (
          <button type="button" className="px-3 py-1.5 rounded-lg text-[13.5px] font-medium inline-flex items-center gap-1.5 hover:bg-slate-100 hover:text-slate-900"
            onClick={() => setDialog({ name: 'Support Ticket', res_model: 'support.ticket', views: [[false, 'form']], target: 'new', context: { default_page: location.pathname }, keepPage: true, env: {} })}>
            <LifeBuoy size={15} /> Support Ticket
          </button>
        )}
      </nav>
      <Routes key={branch}>
        <Route index element={<Home apps={apps} title={title} />} />
        <Route path="action/:actionId" element={<ActionView actionsById={actionsById} openAction={openAction} />} />
        <Route path="action/:actionId/:recordId" element={<ActionView actionsById={actionsById} openAction={openAction} />} />
        <Route path="report/:kind" element={<ReportView base={BASE} />} />
      </Routes>
      {dialog && isListAction(dialog) && <ListDialog action={dialog} onClose={() => setDialog(null)} onOpenAction={openAction} />}
      {dialog && !isListAction(dialog) && <WizardDialog action={dialog} onClose={() => setDialog(null)} onDone={(next) => { setDialog(null); if (next) openAction(next); else if (dialog.keepPage) toast.success('Support ticket sent.'); else navigate(0); }} />}
    </div>
  );
};

export default AgencyErp;
