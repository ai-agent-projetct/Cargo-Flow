// res.partner for the Agency clone, backed by CargoFlo's organizations so
// contacts stay one list across the app. The upstream Contacts / Principal /
// Carrier Agent screens read and write through this adapter.
//
// Contact tags (category_ids) are CargoFlo party types: upstream tag 25 is
// "Principal" and 22 "Carrier Agent" (the action domains use those ids);
// other party types get stable ids from 1001 up. An instance with its own
// res.partner.type list uses that list's ids, the ones its forms offer.
const { Op } = require('sequelize');
const R = require('./registry');

const Org = () => require('../models').Organization;
const FIXED_TAGS = { 22: 'Carrier Agent', 25: 'Principal' };

const tags = async () => {
  const rows = await Org().findAll({ attributes: ['partyTypes'], raw: true });
  const own = R.isOwn('res.partner.type') ? await R.MODELS['res.partner.type'].findAll({ attributes: ['id', 'name'], raw: true }) : [];
  const fixed = own.length ? own.filter((t) => t.name).map((t) => [t.id, t.name]) : Object.entries(FIXED_TAGS);
  const names = new Set(fixed.map(([, n]) => n));
  for (const r of rows) {
    const list = Array.isArray(r.partyTypes) ? r.partyTypes : (typeof r.partyTypes === 'string' ? JSON.parse(r.partyTypes || '[]') : []);
    list.forEach((t) => t && names.add(t));
  }
  const byName = new Map(fixed.map(([id, n]) => [n.toLowerCase(), Number(id)]));
  let next = 1001;
  for (const n of [...names].sort()) if (!byName.has(n.toLowerCase())) byName.set(n.toLowerCase(), next++);
  const out = new Map();
  for (const n of names) if (!out.has(byName.get(n.toLowerCase()))) out.set(byName.get(n.toLowerCase()), n);
  return out; // id -> name
};

const refByName = async (model, name) => {
  if (!name) return false;
  if (R.isOwn(model)) {
    const own = await R.MODELS[model].findOne({ where: { [Op.or]: [{ name }, { x_display: name }] }, order: [['id', 'ASC']], raw: true });
    return own ? [own.id, own.x_display || own.name] : false;
  }
  const r = await R.OgRef.findOne({ where: { model, name: { [Op.like]: name } }, raw: true });
  return r ? [Number(r.ref_id), r.name] : false;
};
const refName = async (model, v) => {
  const id = Array.isArray(v) ? v[0] : v;
  if (!id) return null;
  if (R.isOwn(model)) { const own = await R.MODELS[model].findByPk(id, { raw: true }); return own ? own.x_display || own.name : null; }
  const r = await R.OgRef.findOne({ where: { model, ref_id: String(id) }, raw: true });
  return r ? r.name : null;
};
const typesOf = (o) => (Array.isArray(o.partyTypes) ? o.partyTypes : (typeof o.partyTypes === 'string' ? JSON.parse(o.partyTypes || '[]') : []));

const toPartner = async (o, tagMap) => {
  const byName = new Map([...tagMap].map(([id, n]) => [n.toLowerCase(), id]));
  const company = o.companyType === 'company';
  const name = o.companyName || o.name;
  return {
    id: o.id,
    display_name: o.customerCode ? `${o.customerCode}: ${name}` : name,
    name,
    company_name: o.companyName || false,
    is_company: company,
    company_type: company ? 'company' : 'person',
    customer_code: o.customerCode || false,
    ref: o.customerCode || false,
    street: o.streetName || false,
    street2: o.street2 || false,
    city: o.city || false,
    zip: o.zip || false,
    state_id: await refByName('res.country.state', o.state),
    country_id: await refByName('res.country', o.country),
    phone: o.phone || false,
    mobile: o.mobile || false,
    fax: o.fax || false,
    email: o.email || false,
    website: o.website || false,
    vat: o.vat || false,
    function: o.jobPosition || false,
    contact_person: o.contactPerson || false,
    comment: o.notes || false,
    lang: o.language || false,
    active: o.isActive !== false,
    parent_id: o.parentId ? [o.parentId, o.parentId] : false,
    category_ids: typesOf(o).map((t) => byName.get(String(t).toLowerCase())).filter(Boolean),
    category_id: typesOf(o).map((t) => byName.get(String(t).toLowerCase())).filter(Boolean),
    mark_as_default: !!o.markAsDefault,
    type: o.addressType || 'contact',
    show_credit_limit: !!o.showCreditLimit,
    credit_limit_compute: Number(o.approvedCreditLimit) || 0,
    amount_credit_limit: Number(o.approvedCreditLimit) || 0,
    total_invoiced: Number(o.totalInvoiced) || 0,
    total_billed: Number(o.totalBilled) || 0,
    invoice_warn: o.invoiceWarn || 'no-message',
    invoice_warn_msg: o.invoiceWarnMsg || false,
    child_ids: [],
    bank_ids: [],
    user_ids: [],
  };
};

const toOrg = async (vals, tagMap) => {
  const out = {};
  const set = (k, v) => { out[k] = v === false ? null : v; };
  if ('name' in vals) { set('name', vals.name); set('companyName', vals.name); }
  if ('company_name' in vals && vals.company_name) set('companyName', vals.company_name);
  if ('is_company' in vals) set('companyType', vals.is_company ? 'company' : 'person');
  if ('company_type' in vals) set('companyType', vals.company_type === 'company' ? 'company' : 'person');
  const plain = { customer_code: 'customerCode', ref: 'customerCode', street: 'streetName', street2: 'street2', city: 'city', zip: 'zip', phone: 'phone', mobile: 'mobile', fax: 'fax', email: 'email', website: 'website', vat: 'vat', function: 'jobPosition', contact_person: 'contactPerson', comment: 'notes', lang: 'language', invoice_warn: 'invoiceWarn', invoice_warn_msg: 'invoiceWarnMsg' };
  for (const [k, col] of Object.entries(plain)) if (k in vals) set(col, vals[k]);
  if ('active' in vals) set('isActive', !!vals.active);
  if ('mark_as_default' in vals) set('markAsDefault', !!vals.mark_as_default);
  if ('show_credit_limit' in vals) set('showCreditLimit', !!vals.show_credit_limit);
  if ('country_id' in vals) set('country', await refName('res.country', vals.country_id));
  if ('state_id' in vals) set('state', await refName('res.country.state', vals.state_id));
  if ('parent_id' in vals) set('parentId', Array.isArray(vals.parent_id) ? vals.parent_id[0] : vals.parent_id);
  for (const key of ['category_ids', 'category_id']) {
    if (!(key in vals)) continue;
    let ids = [];
    for (const c of (Array.isArray(vals[key]) ? vals[key] : [])) {
      if (Array.isArray(c) && c[0] === 6) ids = [...(c[2] || [])];
      else if (Array.isArray(c) && c[0] === 4) ids.push(c[1]);
      else if (!Array.isArray(c)) ids.push(c);
    }
    out.partyTypes = [...new Set(ids.map((i) => tagMap.get(Number(i))).filter(Boolean))];
  }
  return out;
};

// The leaves the contact screens and action domains use.
const whereOf = async (domain = [], tagMap) => {
  const list = Array.isArray(domain) ? domain : [];
  // Prefix operators and "doesn't contain" / "is not": each leaf on its own,
  // combined as written. Plain lists keep the simple AND below.
  if (list.some((t) => typeof t === 'string' || (Array.isArray(t) && t[1] === 'not ilike'))) {
    let i = 0;
    const next = async () => {
      const t = list[i]; i += 1;
      if (t === '|' || t === '&') { const a = await next(); const b = await next(); return { [t === '|' ? Op.or : Op.and]: [a, b] }; }
      if (t === '!') return { [Op.not]: await next() };
      if (Array.isArray(t) && t[1] === 'not ilike') { const yes = await whereOf([[t[0], 'ilike', t[2]]], tagMap); return { id: { [Op.notIn]: (await Org().findAll({ where: yes, attributes: ['id'], raw: true })).map((o) => o.id) } }; }
      return whereOf([t], tagMap);
    };
    const parts = [];
    while (i < list.length) parts.push(await next());
    return { [Op.and]: parts };
  }
  const and = [];
  for (const t of (Array.isArray(domain) ? domain : [])) {
    if (!Array.isArray(t) || t.length !== 3) continue;
    const [f, op, v] = t;
    const like = { [Op.like]: `%${v}%` };
    // ('email', '!=', False) / ('vat', '=', False): set or empty, not the text "false".
    const COL = { email: 'email', phone: 'phone', mobile: 'mobile', city: 'city', vat: 'vat', ref: 'customerCode', customer_code: 'customerCode', name: 'name', street: 'streetName', zip: 'zip', website: 'website' };
    if (v === false && (op === '=' || op === '!=') && COL[f]) {
      const empty = { [Op.or]: [{ [COL[f]]: null }, { [COL[f]]: '' }] };
      and.push(op === '=' ? empty : { [Op.and]: [{ [COL[f]]: { [Op.ne]: null } }, { [COL[f]]: { [Op.ne]: '' } }] });
      continue;
    }
    if (['name', 'display_name', 'complete_name'].includes(f)) and.push({ [Op.or]: [{ name: like }, { companyName: like }, { customerCode: like }] });
    else if (f === 'email') and.push({ email: like });
    else if (f === 'phone_mobile_search' || f === 'phone') and.push({ [Op.or]: [{ phone: like }, { mobile: like }] });
    else if (f === 'ref' || f === 'customer_code') and.push({ customerCode: like });
    else if (f === 'city') and.push({ city: like });
    else if (f === 'vat') and.push({ vat: like });
    else if (f === 'is_company') and.push({ companyType: v ? 'company' : 'person' });
    else if (f === 'active') and.push(v ? { isActive: { [Op.ne]: false } } : { isActive: false });
    else if (f === 'parent_id' && v === false) and.push({ parentId: null });
    else if (f === 'id' && op === 'in') and.push({ id: { [Op.in]: v } });
    else if (f === 'id' && op === 'not in') and.push({ id: { [Op.notIn]: v } });
    else if (['category_ids', 'category_id'].includes(f)) {
      const ids = Array.isArray(v) ? v : [v];
      const names = ids.map((i) => tagMap.get(Number(i))).filter(Boolean);
      // partyTypes is JSON; MySQL only LIKE-matches it cast to text.
      const S = Org().sequelize;
      const has = (n) => S.where(S.cast(S.col('partyTypes'), 'CHAR'), { [Op.like]: `%"${n}"%` });
      if (names.length) and.push({ [Op.or]: names.map(has) });
      else if (typeof v === 'string') and.push(S.where(S.cast(S.col('partyTypes'), 'CHAR'), like));
    }
  }
  return and.length ? { [Op.and]: and } : {};
};

// Archived contacts stay out of lists (Odoo's active_test), unless the domain
// asks about `active` or names its records by id.
const ACTIVE = { [Op.or]: [{ isActive: true }, { isActive: null }] };
const listWhere = async (domain, tagMap, context) => {
  const where = await whereOf(domain, tagMap);
  const all = (context && context.active_test === false) || (domain || []).some((t) => Array.isArray(t) && ['active', 'id'].includes(t[0]));
  return all ? where : { [Op.and]: [where, ACTIVE] };
};

const search = async (domain, { offset = 0, limit = null, context = null } = {}) => {
  const tagMap = await tags();
  const rows = await Org().findAll({ where: await listWhere(domain, tagMap, context), attributes: ['id'], order: [['name', 'ASC']], offset, ...(limit ? { limit } : {}), raw: true });
  return rows.map((r) => r.id);
};
const searchCount = async (domain, context) => Org().count({ where: await listWhere(domain, await tags(), context) });
const read = async (ids, fields) => {
  const tagMap = await tags();
  const rows = await Org().findAll({ where: { id: { [Op.in]: ids } }, raw: true });
  const byId = new Map(rows.map((r) => [r.id, r]));
  // The onboarding step comes from the forms sent to the contact.
  const steps = R.isOwn('partner.onboarding') && ids.length && (!fields || !fields.length || fields.some((f) => ['onboarding_state', 'resend_count'].includes(f))) ? await require('./dpw-gaps').onboardingOf(ids) : null;
  const out = [];
  for (const id of ids) {
    const o = byId.get(id);
    if (!o) continue;
    const p = await toPartner(o, tagMap);
    if (steps) { const st = steps.get(String(id)) || { state: 'draft', count: 0 }; p.onboarding_state = st.state; p.resend_count = st.count; }
    out.push(fields && fields.length ? Object.fromEntries([['id', p.id], ...fields.map((f) => [f, f in p ? p[f] : false])]) : p);
  }
  return out;
};
/** Active contacts with their party types and onboarding step (dashboard). */
const onboardingList = async () => {
  const rows = await Org().findAll({ where: ACTIVE, attributes: ['id', 'partyTypes'], raw: true });
  const steps = await require('./dpw-gaps').onboardingOf(rows.map((r) => r.id));
  return rows.map((r) => ({ id: r.id, types: typesOf(r), state: 'draft', date: '', ...(steps.get(String(r.id)) || {}) }));
};
const create = async (vals) => {
  const data = await toOrg(vals, await tags());
  const o = await Org().create({ companyType: 'company', name: data.name || data.companyName || 'New Contact', ...data });
  return o.id;
};
const write = async (ids, vals) => {
  const data = await toOrg(vals, await tags());
  await Org().update(data, { where: { id: { [Op.in]: ids } } });
  return true;
};
const unlink = async (ids) => { await Org().update({ isActive: false }, { where: { id: { [Op.in]: ids } } }); return true; };
const categoryNames = async (ids) => { const t = await tags(); return ids.map((i) => [Number(i), t.get(Number(i)) || String(i)]); };
const categorySearch = async (name) => [...(await tags())].filter(([, n]) => !name || n.toLowerCase().includes(String(name).toLowerCase())).map(([id, n]) => [id, n]);

// freight_base partner_form: another active contact with this name and e-mail?
const checkDuplicate = async (id, name, email) => {
  if (!name || !email) return false;
  const where = { name: String(name).trim(), email: String(email).trim(), isActive: { [Op.ne]: false } };
  if (id) where.id = { [Op.ne]: id };
  return (await Org().count({ where })) > 0;
};

module.exports = { ACTIVE, onboardingList, search, searchCount, read, create, write, unlink, categoryNames, categorySearch, checkDuplicate };
