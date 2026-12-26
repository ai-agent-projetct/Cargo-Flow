// Screens of the event logistics instance whose models the extract does not
// hold: Outgoing Mail Servers, Add a Bank Account, BL Upload and Support
// Ticket. Written by hand in the extract's own shape (see std-wizards.js).
const esc = (o) => JSON.stringify(o).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const fld = (name, extra = '', mods = null) => `<field name="${name}"${extra ? ` ${extra}` : ''} modifiers="${esc(mods || {})}"/>`;
const F = (type, string, more = {}) => ({ type, string, store: true, readonly: false, required: false, searchable: true, sortable: true, ...more });
const model = (description, fields, views) => ({
  count: 0, description, fields, views: Object.fromEntries(Object.entries(views).map(([t, arch]) => [t, { name: `${description}.${t}`, view_id: false, fields, arch }])),
});
const REQ = { required: true };

const mailServer = model('Outgoing Mail Servers', {
  name: F('char', 'Description', REQ),
  from_filter: F('char', 'From Address', { help: 'Sender address of the e-mails this server sends.' }),
  sequence: F('integer', 'Priority'),
  active: F('boolean', 'Active'),
  smtp_host: F('char', 'SMTP Server', REQ),
  smtp_port: F('integer', 'SMTP Port', REQ),
  smtp_encryption: F('selection', 'Connection Security', { required: true, selection: [['none', 'None'], ['starttls', 'TLS (STARTTLS)'], ['ssl', 'SSL/TLS']] }),
  smtp_user: F('char', 'Username'),
  smtp_pass: F('char', 'Password'),
}, {
  tree: `<tree string="Outgoing Mail Servers">${fld('sequence', 'widget="handle"')}${fld('name')}${fld('smtp_host')}${fld('smtp_user')}${fld('smtp_encryption')}${fld('active')}</tree>`,
  form: `<form string="Outgoing Mail Servers"><header><button string="Test Connection" type="object" name="test_smtp_connection" class="btn-primary"/></header><sheet>
    <group><group>${fld('name', '', REQ)}${fld('from_filter')}</group><group>${fld('sequence')}${fld('active')}</group></group>
    <group string="Connection Information"><group>${fld('smtp_host', '', REQ)}${fld('smtp_port', '', REQ)}</group><group>${fld('smtp_encryption', '', REQ)}${fld('smtp_user')}${fld('smtp_pass', 'password="True"')}</group></group>
  </sheet></form>`,
  search: `<search>${fld('name')}${fld('smtp_host')}<filter string="Archived" name="inactive" domain="[('active','=',False)]"/></search>`,
});

const bankSetup = model('Add a Bank Account', {
  acc_number: F('char', 'Account Number', REQ),
  bank_id: F('many2one', 'Bank', { relation: 'res.bank' }),
  currency_id: F('many2one', 'Currency', { relation: 'res.currency' }),
  linked_journal_id: F('many2one', 'Journal', { relation: 'account.journal', domain: "[('type','=','bank')]" }),
  new_journal_name: F('char', 'New Journal Name'),
}, {
  form: `<form string="Add a Bank Account"><sheet><group><group>${fld('acc_number', 'placeholder="e.g. AE070331234567890123456"', REQ)}${fld('bank_id')}${fld('currency_id')}</group>
    <group>${fld('linked_journal_id')}${fld('new_journal_name', 'placeholder="Leave empty to use the account number"', { invisible: [['linked_journal_id', '!=', false]] })}</group></group></sheet>
    <footer><button string="Create" name="validate" type="object" class="btn-primary"/><button string="Cancel" class="btn-secondary" special="cancel"/></footer></form>`,
});

const HM = 'freight.house.shipment';
const blUpload = model('BL Upload', {
  bl_file: F('binary', 'Bill of Lading File', REQ),
  bl_file_name: F('char', 'File Name'),
  hbl_number: F('char', 'BL Number'),
  shipment_id: F('many2one', 'House Shipment', { relation: HM }),
  client_id: F('many2one', 'Customer', { relation: 'res.partner' }),
  transport_mode_id: F('many2one', 'Transport Mode', { relation: 'transport.mode' }),
  shipment_type_id: F('many2one', 'Shipment Type', { relation: 'shipment.type' }),
  cargo_type_id: F('many2one', 'Cargo Type', { relation: 'cargo.type' }),
}, {
  form: `<form string="BL Upload"><sheet><group><group>${fld('bl_file', 'filename="bl_file_name"', REQ)}${fld('bl_file_name', 'invisible="1"', { invisible: true })}${fld('hbl_number', 'placeholder="Finds the shipment with this BL number"')}${fld('shipment_id')}</group>
    <group string="New shipment, when none is found">${fld('client_id')}${fld('transport_mode_id')}${fld('shipment_type_id')}${fld('cargo_type_id')}</group></group></sheet>
    <footer><button string="Upload" name="action_upload_bl" type="object" class="btn-primary"/><button string="Cancel" class="btn-secondary" special="cancel"/></footer></form>`,
});

const ticket = model('Support Tickets', {
  name: F('char', 'Subject', REQ),
  description: F('text', 'Description', REQ),
  priority: F('selection', 'Priority', { selection: [['0', 'Low'], ['1', 'Normal'], ['2', 'High'], ['3', 'Urgent']] }),
  state: F('selection', 'Status', { selection: [['new', 'New'], ['in_progress', 'In Progress'], ['solved', 'Solved']] }),
  user_id: F('many2one', 'Reported By', { relation: 'res.users', readonly: true }),
  page: F('char', 'Screen'),
}, {
  tree: `<tree string="Support Tickets" default_order="id desc">${fld('name')}${fld('priority')}${fld('user_id')}${fld('page')}${fld('state', 'widget="badge"')}</tree>`,
  form: `<form string="Support Ticket"><header>${fld('state', 'widget="statusbar"', { readonly: true })}<button string="Start" name="action_start" type="object" class="btn-primary" modifiers="${esc({ invisible: [['state', '!=', 'new']] })}"/><button string="Solved" name="action_solve" type="object" modifiers="${esc({ invisible: [['state', '=', 'solved']] })}"/></header>
    <sheet><group><group>${fld('name', '', REQ)}${fld('priority')}</group><group>${fld('user_id', '', { readonly: true })}${fld('page', '', { readonly: true })}</group></group><group>${fld('description', '', REQ)}</group></sheet></form>`,
  search: `<search>${fld('name')}${fld('user_id')}<filter string="Open" name="open" domain="[('state','!=','solved')]"/><filter string="Status" name="by_state" context="{'group_by':'state'}"/></search>`,
});

module.exports = { 'ir.mail_server': mailServer, 'account.setup.bank.manual.config': bankSetup, 'house.bl.upload': blUpload, 'support.ticket': ticket };
// The builders, for the other hand-written model files (not a model itself).
Object.defineProperty(module.exports, 'build', { value: { esc, fld, F, model, REQ }, enumerable: false });
