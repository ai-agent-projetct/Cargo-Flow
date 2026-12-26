// Roles and model permissions, mirroring res.groups + ir.model.access.
// Categories and group names are the demo's; the ACL grid below is the real
// House Shipment matrix extended consistently across the cloned models.

// [category, name, ownDocumentsOnly?]
const GROUPS = [
  ['Operations', 'Administrator'],
  ['Operations', 'Operation Manager'],
  ['Operations', 'Associate'],
  ['Shipment', 'Administrator'],
  ['Shipment', 'Super Admin'],
  ['Shipment', 'User: All Documents'],
  ['Shipment', 'User: Own Documents Only', true],
  ['Sales & CRM', 'Sales Administrator'],
  ['Sales & CRM', 'Sales Manager'],
  ['Sales & CRM', 'Salesman'],
  ['Invoicing', 'Billing Administrator'],
  ['Invoicing', 'Billing'],
  ['Purchase', 'Administrator'],
  ['Purchase', 'User'],
  ['Customs', 'Customs: Admin'],
  ['Customs', 'Customs Support User'],
  ['Customs', 'Customs: User'],
  ['Schedule', 'Schedule Administrator'],
  ['Schedule', 'Schedule User'],
  ['WMS', 'WMS Admin'],
  ['WMS', 'WMS User'],
  ['Service Job', 'Super Admin'],
  ['Administration', 'Access Rights'],
  ['Administration', 'Settings'],
  ['User types', 'Internal User'],
  ['User types', 'Portal'],
  ['User types', 'Public'],
  ['Extra Rights', 'Contact Creation'],
  ['Extra Rights', 'Multi Companies'],
  ['Extra Rights', 'Multi Currencies'],
  ['Extra Rights', 'Technical Features'],
  ['Documents', 'Manage Documents'],
  ['Pricing', 'Manage Pricing'],
];

// The models the ACL covers, with the label the denial message quotes.
const MODELS = [
  ['house.shipment', 'House Shipment'],
  ['master.shipment', 'Master Shipment'],
  ['quotation', 'Quote'],
  ['purchase.order', 'Purchase Order'],
  ['calendar.event', 'Calendar Event'],
  ['freight.booking', 'Freight Booking Request'],
  ['tms.request', 'TMS Request'],
  ['organization', 'Contact'],
  ['invoice', 'Journal Entry'],
  ['account.payment', 'Payment'],
  ['pro.forma.invoice', 'Pro Forma Invoice'],
  ['product', 'Product'],
  ['rms.tariff', 'Tariff'],
  ['app.settings', 'Settings'],
  // Sales & CRM funnel, costing and vendor pricing.
  ['crm.prospect', 'Prospect'],
  ['crm.prospect.lead', 'Lead'],
  ['crm.prospect.opportunity', 'Opportunity'],
  ['crm.stage', 'CRM Stage'],
  ['crm.team', 'Sales Team'],
  ['crm.sale.target', 'Sales Target'],
  ['shipment.quote.template', 'Quote Template'],
  ['charge.line', 'Charge Line'],
  ['rate.request', 'Rate Request'],
  ['pdc.payment', 'Post Dated Cheque'],
  // Liner Agency / NVOCC.
  ['nvocc.pre.booking', 'Pre Booking'],
  ['nvocc.service.job', 'Agency Job'],
  ['nvocc.manifest', 'Manifest'],
  ['nvocc.container', 'Container Registry & Activity'],
  ['nvocc.config', 'Agency Configuration'],
  ['charges.tariff', 'Charges Tariff'],
  ['edi.template', 'EDI Template'],
  ['maintenance.request', 'Maintenance Request'],
  ['maintenance.repair.request', 'Repair Request'],
];

// perms string is RWCD, e.g. '1110' = read+write+create, no delete.
// This is the demo's real House Shipment matrix, applied consistently.
const ACL = {
  'house.shipment': [
    ['Operations / Administrator', '1111'],
    ['Operations / Operation Manager', '1110'],
    ['Operations / Associate', '1110'],
    ['Documents / Manage Documents', '1110'],
    ['Pricing / Manage Pricing', '1000'],
    ['Sales & CRM / Sales Manager', '1100'],
    ['Sales & CRM / Sales Administrator', '1000'],
    ['Sales & CRM / Salesman', '1000'],
    ['User types / Portal', '1000'],
    ['Invoicing / Billing Administrator', '1000'],
    ['Invoicing / Billing', '1000'],
    ['Administration / Settings', '1111'],
    ['Shipment / Administrator', '1111'],
    ['Shipment / Super Admin', '1111'],
    ['Shipment / User: All Documents', '1110'],
    ['Shipment / User: Own Documents Only', '1110'],
  ],
  'master.shipment': [
    ['Operations / Administrator', '1111'],
    ['Operations / Operation Manager', '1110'],
    ['Operations / Associate', '1100'],
    ['Administration / Settings', '1111'],
    ['Shipment / Administrator', '1111'],
    ['Shipment / User: All Documents', '1100'],
    ['Sales & CRM / Sales Manager', '1000'],
    ['Invoicing / Billing Administrator', '1000'],
    ['Invoicing / Billing', '1000'],
  ],
  quotation: [
    ['Sales & CRM / Sales Administrator', '1111'],
    ['Sales & CRM / Sales Manager', '1110'],
    ['Sales & CRM / Salesman', '1110'],
    ['Operations / Administrator', '1111'],
    ['Operations / Operation Manager', '1100'],
    ['Administration / Settings', '1111'],
    ['User types / Portal', '1000'],
  ],
  'purchase.order': [
    ['Purchase / Administrator', '1111'],
    ['Purchase / User', '1110'],
    ['Invoicing / Billing Administrator', '1110'],
    ['Invoicing / Billing', '1000'],
    ['Administration / Settings', '1111'],
    ['Operations / Administrator', '1100'],
  ],
  'calendar.event': [
    ['User types / Internal User', '1111'],
    ['Operations / Administrator', '1111'],
    ['Sales & CRM / Salesman', '1111'],
    ['Administration / Settings', '1111'],
    ['User types / Portal', '1000'],
  ],
  'freight.booking': [
    ['Operations / Administrator', '1111'],
    ['Operations / Operation Manager', '1110'],
    ['Operations / Associate', '1110'],
    ['Schedule / Schedule Administrator', '1110'],
    ['Schedule / Schedule User', '1000'],
    ['Administration / Settings', '1111'],
    ['Sales & CRM / Sales Manager', '1000'],
  ],
  'tms.request': [
    // Read-only everywhere — the model is system-written.
    ['Operations / Administrator', '1000'],
    ['Operations / Operation Manager', '1000'],
    ['Operations / Associate', '1000'],
    ['Administration / Settings', '1000'],
    ['Customs / Customs: Admin', '1000'],
    ['Customs / Customs Support User', '1000'],
    ['WMS / WMS Admin', '1000'],
  ],
  organization: [
    ['Sales & CRM / Sales Administrator', '1111'],
    ['Sales & CRM / Sales Manager', '1110'],
    ['Sales & CRM / Salesman', '1100'],
    ['Extra Rights / Contact Creation', '1110'],
    ['Operations / Administrator', '1110'],
    ['Administration / Settings', '1111'],
    ['User types / Internal User', '1000'],
  ],
  invoice: [
    ['Invoicing / Billing Administrator', '1111'],
    ['Invoicing / Billing', '1110'],
    ['Administration / Settings', '1111'],
    ['Operations / Administrator', '1000'],
    ['Sales & CRM / Sales Manager', '1000'],
  ],
  'account.payment': [
    ['Invoicing / Billing Administrator', '1111'],
    ['Invoicing / Billing', '1110'],
    ['Administration / Settings', '1111'],
    ['Sales & CRM / Sales Manager', '1000'],
  ],
  'pro.forma.invoice': [
    ['Invoicing / Billing Administrator', '1111'],
    ['Invoicing / Billing', '1110'],
    ['Administration / Settings', '1111'],
    ['Operations / Administrator', '1100'],
    ['Sales & CRM / Sales Manager', '1000'],
  ],
  product: [
    ['Invoicing / Billing Administrator', '1111'],
    ['Invoicing / Billing', '1100'],
    ['Administration / Settings', '1111'],
    ['Operations / Administrator', '1000'],
    ['Sales & CRM / Sales Manager', '1000'],
    ['Sales & CRM / Salesman', '1000'],
  ],
  'rms.tariff': [
    ['Pricing / Manage Pricing', '1111'],
    ['Sales & CRM / Sales Administrator', '1110'],
    ['Sales & CRM / Salesman', '1000'],
    ['Operations / Administrator', '1110'],
    ['Administration / Settings', '1111'],
  ],
  'app.settings': [
    ['Administration / Settings', '1111'],
    ['Administration / Access Rights', '1100'],
  ],

  // --- Sales & CRM funnel --------------------------------------------------
  // The funnel belongs to sales: they create and work it, operations can see
  // it so they know what is coming, and nobody else needs it.
  'crm.prospect': [
    ['Sales & CRM / Sales Administrator', '1111'],
    ['Sales & CRM / Sales Manager', '1111'],
    ['Sales & CRM / Salesman', '1110'],
    ['Extra Rights / Contact Creation', '1110'],
    ['Operations / Administrator', '1000'],
    ['Administration / Settings', '1111'],
  ],
  'crm.prospect.lead': [
    ['Sales & CRM / Sales Administrator', '1111'],
    ['Sales & CRM / Sales Manager', '1111'],
    ['Sales & CRM / Salesman', '1110'],
    ['Operations / Administrator', '1000'],
    ['Operations / Operation Manager', '1000'],
    ['Administration / Settings', '1111'],
  ],
  'crm.prospect.opportunity': [
    ['Sales & CRM / Sales Administrator', '1111'],
    ['Sales & CRM / Sales Manager', '1111'],
    ['Sales & CRM / Salesman', '1110'],
    ['Operations / Administrator', '1100'],
    ['Operations / Operation Manager', '1000'],
    ['Pricing / Manage Pricing', '1100'],
    ['Administration / Settings', '1111'],
  ],
  // Stages and teams are configuration: a salesman works the pipeline but
  // does not get to redefine it.
  'crm.stage': [
    ['Sales & CRM / Sales Administrator', '1111'],
    ['Sales & CRM / Sales Manager', '1100'],
    ['Sales & CRM / Salesman', '1000'],
    ['Administration / Settings', '1111'],
  ],
  'crm.team': [
    ['Sales & CRM / Sales Administrator', '1111'],
    ['Sales & CRM / Sales Manager', '1110'],
    ['Sales & CRM / Salesman', '1000'],
    ['Administration / Settings', '1111'],
  ],
  // A salesperson may read their own target but not set it.
  'crm.sale.target': [
    ['Sales & CRM / Sales Administrator', '1111'],
    ['Sales & CRM / Sales Manager', '1110'],
    ['Sales & CRM / Salesman', '1000'],
    ['Administration / Settings', '1111'],
  ],
  'shipment.quote.template': [
    ['Sales & CRM / Sales Administrator', '1111'],
    ['Sales & CRM / Sales Manager', '1100'],
    ['Sales & CRM / Salesman', '1000'],
    ['Administration / Settings', '1111'],
  ],

  // --- costing -------------------------------------------------------------
  // Charge lines are where cost and margin live, so write access is the
  // pricing and operations desks plus billing for the invoicing side. Sales
  // can read them to see what a job earned, and the portal can see nothing.
  'charge.line': [
    ['Pricing / Manage Pricing', '1111'],
    ['Operations / Administrator', '1111'],
    ['Operations / Operation Manager', '1110'],
    ['Operations / Associate', '1100'],
    ['Invoicing / Billing Administrator', '1111'],
    ['Invoicing / Billing', '1110'],
    ['Sales & CRM / Sales Administrator', '1100'],
    ['Sales & CRM / Sales Manager', '1000'],
    ['Service Job / Super Admin', '1111'],
    ['Administration / Settings', '1111'],
  ],
  // Vendor rates are buy-side pricing: the pricing desk owns them.
  'rate.request': [
    ['Pricing / Manage Pricing', '1111'],
    ['Sales & CRM / Sales Administrator', '1111'],
    ['Sales & CRM / Sales Manager', '1110'],
    ['Sales & CRM / Salesman', '1100'],
    ['Purchase / Administrator', '1111'],
    ['Purchase / User', '1110'],
    ['Operations / Administrator', '1000'],
    ['Administration / Settings', '1111'],
  ],

  // --- accounting ----------------------------------------------------------
  'pdc.payment': [
    ['Invoicing / Billing Administrator', '1111'],
    ['Invoicing / Billing', '1110'],
    ['Operations / Administrator', '1000'],
    ['Administration / Settings', '1111'],
  ],

  // --- Liner Agency / NVOCC -------------------------------------------------
  // Operations runs bookings, jobs, manifests and container moves; billing
  // reads them to invoice; sales can see bookings for their customers.
  ...Object.fromEntries([
    'nvocc.pre.booking', 'nvocc.service.job', 'nvocc.manifest', 'nvocc.container',
  ].map((m) => [m, [
    ['Operations / Administrator', '1111'],
    ['Operations / Operation Manager', '1110'],
    ['Operations / Associate', '1110'],
    ['Invoicing / Billing Administrator', '1100'],
    ['Invoicing / Billing', '1000'],
    ['Sales & CRM / Sales Administrator', m === 'nvocc.pre.booking' ? '1110' : '1000'],
    ['Sales & CRM / Salesman', m === 'nvocc.pre.booking' ? '1110' : '1000'],
    ['Service Job / Super Admin', '1111'],
    ['Administration / Settings', '1111'],
  ]])),
  'nvocc.config': [
    ['Operations / Administrator', '1111'],
    ['Operations / Operation Manager', '1000'],
    ['Operations / Associate', '1000'],
    ['Administration / Settings', '1111'],
  ],
  'charges.tariff': [
    ['Pricing / Manage Pricing', '1111'],
    ['Operations / Administrator', '1111'],
    ['Operations / Operation Manager', '1000'],
    ['Invoicing / Billing Administrator', '1000'],
    ['Administration / Settings', '1111'],
  ],
  'edi.template': [
    ['Operations / Administrator', '1111'],
    ['Operations / Operation Manager', '1110'],
    ['Administration / Settings', '1111'],
  ],
  ...Object.fromEntries(['maintenance.request', 'maintenance.repair.request'].map((m) => [m, [
    ['Operations / Administrator', '1111'],
    ['Operations / Operation Manager', '1110'],
    ['Operations / Associate', '1110'],
    ['Invoicing / Billing Administrator', '1000'],
    ['Administration / Settings', '1111'],
  ]])),
};

// ── Job roles ────────────────────────────────────────────────────────────────
// One group per job, assigned to a user as a whole. The groups above stay as
// they are; a user may hold a role and any of them (rights add up).
const RO = '1000';
const RW = '1100';
const RWC = '1110';
const ALL = '1111';
const DOCS = ['house.shipment', 'master.shipment', 'quotation', 'charge.line', 'customs.document', 'rate.request', 'organization', 'invoice', 'account.payment', 'pro.forma.invoice', 'pdc.payment',
  'crm.prospect', 'crm.prospect.lead', 'crm.prospect.opportunity', 'crm.stage', 'crm.team', 'crm.sale.target', 'shipment.quote.template', 'charges.tariff', 'freight.booking', 'purchase.order',
  'product', 'rms.tariff', 'calendar.event', 'nvocc.config', 'nvocc.pre.booking', 'nvocc.service.job', 'nvocc.manifest', 'nvocc.container'];
const each = (models, perms) => Object.fromEntries(models.map((m) => [m, perms]));
const SALES = {
  ...each(['crm.prospect', 'crm.prospect.lead', 'crm.prospect.opportunity', 'quotation', 'organization', 'calendar.event'], RWC),
  ...each(['rate.request', 'charge.line', 'house.shipment', 'crm.stage', 'crm.team', 'crm.sale.target', 'shipment.quote.template', 'charges.tariff', 'product'], RO),
};
const PRICING = {
  ...each(['rate.request', 'quotation', 'charge.line', 'charges.tariff', 'rms.tariff'], RWC),
  'crm.prospect.opportunity': RW,
  ...each(['crm.prospect', 'organization', 'house.shipment', 'shipment.quote.template', 'product'], RO),
};
const OPS = {
  ...each(['house.shipment', 'charge.line', 'customs.document', 'freight.booking', 'calendar.event'], RWC),
  'master.shipment': RW,
  ...each(['quotation', 'crm.prospect.opportunity', 'organization', 'rate.request', 'product'], RO),
};
const FINANCE = {
  ...each(['invoice', 'account.payment', 'pro.forma.invoice', 'pdc.payment'], RWC),
  ...each(['charge.line', 'product'], RW),
  ...each(['house.shipment', 'master.shipment', 'quotation', 'organization', 'purchase.order'], RO),
};
const ROLES = {
  'Super Admin': {}, // holds every right, see permissionService
  'Company Admin': {
    ...each(DOCS, RO),
    ...each(['app.settings', 'organization'], RWC),
    ...each(['nvocc.config', 'crm.stage', 'crm.team', 'shipment.quote.template', 'charges.tariff', 'product'], ALL),
  },
  'Sales Executive': SALES,
  'Sales Manager': {
    ...SALES,
    ...each(['crm.prospect', 'crm.prospect.lead', 'crm.prospect.opportunity', 'quotation', 'crm.sale.target'], ALL),
    ...each(['crm.team', 'crm.stage', 'shipment.quote.template'], RWC),
    ...each(['invoice', 'pro.forma.invoice', 'master.shipment'], RO),
    'quotation.approval': RW,
  },
  'Pricing Executive': PRICING,
  'Pricing Manager': { ...PRICING, ...each(['rate.request', 'charge.line', 'charges.tariff', 'rms.tariff'], ALL), 'pricing.approval': RW, 'quotation.approval': RW },
  'Operations Executive': OPS,
  'Operations Manager': {
    ...OPS,
    ...each(['house.shipment', 'master.shipment', 'charge.line', 'customs.document', 'freight.booking'], ALL),
    ...each(['invoice', 'pro.forma.invoice'], RO),
    'job.closure': RW,
  },
  'Documentation Executive': { ...each(['house.shipment', 'master.shipment'], RW), ...each(['customs.document', 'quotation', 'organization'], RO) },
  'Customs Executive': { 'customs.document': ALL, ...each(['house.shipment', 'master.shipment', 'organization'], RO) },
  'Finance Executive': FINANCE,
  'Finance Manager': { ...FINANCE, ...each(['invoice', 'account.payment', 'pro.forma.invoice', 'pdc.payment'], ALL), 'charge.line': RWC, 'finance.approval': RW },
  Management: each(DOCS, RO),
  'Vendor Portal User': { 'portal.vendor': RW },
  'Customer Portal User': { 'portal.customer': RW },
  Auditor: { ...each(DOCS, RO), 'app.settings': RO, 'audit.log': RO },
};
MODELS.push(['customs.document', 'Customs Document'], ['quotation.approval', 'Quote Approval'], ['pricing.approval', 'Pricing Approval'], ['finance.approval', 'Financial Approval'],
  ['job.closure', 'Job Closure'], ['audit.log', 'Audit Log'], ['portal.vendor', 'Vendor Portal'], ['portal.customer', 'Customer Portal']);

// Rights that used to come with writing the document stay with the groups that
// had them; among the roles only the ones named above hold them.
const writersOf = (...models) => [...new Set(models.flatMap((m) => ACL[m].filter(([, p]) => p[1] === '1').map(([g]) => g)))].map((g) => [g, RW]);
Object.assign(ACL, {
  'quotation.approval': writersOf('quotation'),
  'pricing.approval': [['Pricing / Manage Pricing', RW], ['Administration / Settings', RW]],
  'finance.approval': writersOf('invoice', 'pro.forma.invoice'),
  'job.closure': writersOf('house.shipment', 'master.shipment'),
  'customs.document': [...ACL['house.shipment'].map((x) => [...x]), ['Customs / Customs: Admin', ALL], ['Customs / Customs Support User', RW], ['Customs / Customs: User', RWC]],
  'audit.log': [['Administration / Settings', RO]],
});
// The advanced features.
MODELS.push(['report.schedule', 'Scheduled Reports'], ['cf.scan', 'Document Reader'], ['privacy', 'Privacy and Security'], ['integration', 'Integrations'],
  ['credit.override', 'Credit Limit Override'], ['reexport', 'Reexport Allowed'], ['job.revoke', 'Job Close Revoke']);
Object.assign(ACL, {
  'report.schedule': [['Administration / Settings', ALL]],
  'cf.scan': [['Administration / Settings', ALL], ...writersOf('invoice', 'house.shipment').map(([g]) => [g, RWC])],
  privacy: [['Administration / Settings', ALL]],
  integration: [['Administration / Settings', ALL]],
  'credit.override': writersOf('finance.approval'),
  reexport: writersOf('house.shipment'),
  'job.revoke': writersOf('house.shipment', 'master.shipment'),
});
const extra = (rights, ...roles) => roles.forEach((r) => { ROLES[r] = { ...ROLES[r], ...rights }; });
extra({ 'report.schedule': ALL, privacy: ALL, integration: ALL }, 'Company Admin');
extra({ 'report.schedule': RWC }, 'Sales Manager', 'Operations Manager', 'Finance Manager');
extra({ 'cf.scan': RWC }, 'Operations Executive', 'Operations Manager', 'Finance Executive', 'Finance Manager');
extra({ 'credit.override': RW }, 'Finance Manager');
extra({ reexport: RW }, 'Operations Executive', 'Operations Manager');
extra({ 'job.revoke': RW }, 'Operations Manager', 'Finance Manager');
extra({ privacy: RO }, 'Auditor');
for (const [role, rights] of Object.entries(ROLES)) {
  GROUPS.push(['Role', role]);
  for (const [m, perms] of Object.entries(rights)) (ACL[m] = ACL[m] || []).push([`Role / ${role}`, perms]);
}

module.exports = { GROUPS, MODELS, ACL, ROLES };
