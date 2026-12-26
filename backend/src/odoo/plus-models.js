// Models, extra fields, rights and menus of the advanced features of the event
// logistics instance (alerts, air waybills, CASS, CFS, WIP, e-invoicing,
// connectors...). Behaviour lives in the plus-*.js files next to this one.
const { esc, fld, F, model, REQ } = require('./gap-models').build;

const HM = 'freight.house.shipment';
const MM = 'freight.master.shipment';
const one = (relation, string, more) => F('many2one', string, { relation, ...more });
const sel = (string, selection, more) => F('selection', string, { selection, ...more });
const many = (relation, relation_field, string) => F('one2many', string, { relation, relation_field, store: false });
const btn = (label, name, invisible, cls = 'btn-primary') => `<button string="${label}" name="${name}" type="object" class="${cls}" modifiers="${esc(invisible ? { invisible } : {})}"/>`;
const not = (f, v) => [[f, 'not in', [].concat(v)]];

/** One field of a layout: "name!" required, "~name" read-only. */
const cell = (k) => {
  const ro = k.startsWith('~');
  const name = k.replace(/^~|!$/g, '');
  return fld(name, '', ro ? { readonly: true } : k.endsWith('!') ? REQ : {});
};
/** A list, a form and a search from short layouts. */
const screen = (title, fields, { list, groups, header = '', bar = 'state', body = '', filters = '', order = 'id desc', chatter = false, editable = '', footer = '', create = true }) => {
  const status = bar && fields[bar] ? fld(bar, 'widget="statusbar"', { readonly: true }) : '';
  return model(title, fields, {
    tree: `<tree string="${title}" default_order="${order}"${editable ? ` editable="${editable}"` : ''}${create ? '' : ' create="false"'}>${list.map((k) => fld(k.replace(/^~|!$/g, ''), /state$|status$/.test(k) ? 'widget="badge"' : '', k.startsWith('~') ? { readonly: true } : k.endsWith('!') ? REQ : {})).join('')}</tree>`,
    form: `<form string="${title}"${create ? '' : ' create="false"'}>${header || status ? `<header>${header}${status}</header>` : ''}<sheet><group>${groups.map((g) => (Array.isArray(g) ? `<group>${g.map(cell).join('')}</group>` : `<group string="${g.t}">${g.f.map(cell).join('')}</group>`)).join('')}</group>${body}</sheet>${footer ? `<footer>${footer}</footer>` : ''}${chatter ? '<div class="oe_chatter"><field name="message_ids"/></div>' : ''}</form>`,
    search: `<search>${list.slice(0, 5).map((k) => fld(k.replace(/^~|!$/g, ''))).join('')}${filters}</search>`,
  });
};
const page = (title, inner) => `<page string="${title}">${inner}</page>`;
const book = (...pages) => `<notebook>${pages.join('')}</notebook>`;

const COUNTRIES = [['IN', 'India (GST, IRN)'], ['SA', 'Saudi Arabia (ZATCA)'], ['MY', 'Malaysia (MyInvois)'], ['PH', 'Philippines (EIS)'], ['MX', 'Mexico (CFDI)'], ['BR', 'Brazil (NF-e / NFS-e)'], ['CL', 'Chile (DTE)'], ['CO', 'Colombia (DIAN)'], ['PE', 'Peru (CPE)']];
const CONNECTORS = [
  ['carrier_booking', 'Carrier booking'], ['carrier_rates', 'Carrier rates'], ['tracking', 'Shipment tracking'], ['eawb', 'Airline eAWB gateway'], ['fiata', 'FIATA electronic BL'],
  ['tms', 'Transport system (TMS)'], ['wms', 'Warehouse system (WMS)'], ['customs', 'Customs'], ['einvoice', 'E-invoice portal'], ['sftp', 'SFTP folder'], ['other', 'Other system'],
];
const BASIS = [['chargeable', 'Per kg chargeable'], ['gross', 'Per kg gross'], ['flat', 'Per shipment'], ['percent', 'Percent of freight']];

const MODELS = {
  // ── Settings ───────────────────────────────────────────────────────────────
  'advanced.settings': screen('Advanced Features', {
    name: F('char', 'Name'),
    workflow_bar: F('boolean', 'Workflow navigator bar', { help: 'Every document shows the quote, booking, BL and invoice numbers of its job.' }),
    print_by_mode: F('boolean', 'Print list by transport mode', { help: 'Air jobs offer air documents, sea jobs sea documents.' }),
    completion_check: F('boolean', 'Ask for a reason when a job without charges or invoice is completed'),
    milestone_sync: F('boolean', 'Keep milestones of house and master in step'),
    alert_email: F('boolean', 'Send late milestone alerts by e-mail too'),
    wip_accounting: F('boolean', 'WIP accounting', { help: 'Revenue and cost of open jobs wait in the WIP accounts of the company and move to profit and loss when the job is closed.' }),
    bill_needs_paper: F('boolean', 'A vendor bill needs its supporting paper before posting'),
    credit_check: F('boolean', 'Stop bookings over the credit limit or credit days'),
    reexport_needs_invoice: F('boolean', 'Re-export needs a posted invoice on the import job'),
    co2_sea: F('float', 'Sea (g CO2e per tonne-km)'), co2_air: F('float', 'Air (g CO2e per tonne-km)'), co2_road: F('float', 'Road (g CO2e per tonne-km)'), co2_rail: F('float', 'Rail (g CO2e per tonne-km)'),
    privacy_days: F('integer', 'Days to answer a privacy request'),
  }, {
    list: ['name'], create: false, bar: '',
    groups: [
      { t: 'Workflow', f: ['workflow_bar', 'print_by_mode', 'completion_check', 'milestone_sync', 'alert_email'] },
      { t: 'Finance controls', f: ['wip_accounting', 'bill_needs_paper', 'credit_check', 'reexport_needs_invoice'] },
      { t: 'Emission factors', f: ['co2_sea', 'co2_air', 'co2_road', 'co2_rail'] },
      { t: 'Privacy', f: ['privacy_days'] },
    ],
  }),

  // ── Milestones and scheduled reports ───────────────────────────────────────
  'milestone.rule': screen('Milestone Rules', {
    name: F('char', 'Name', REQ),
    event_type_id: one('freight.event.type', 'Milestone', REQ),
    transport_mode_id: one('transport.mode', 'Transport Mode', { help: 'Empty: every mode' }),
    shipment_type_id: one('shipment.type', 'Shipment Type', { help: 'Empty: every type' }),
    basis: sel('Counted From', [['shipment_date', 'Shipment date'], ['etd_time', 'ETD'], ['eta_time', 'ETA']], REQ),
    days: F('integer', 'Days After (minus: before)'),
    remind_days: F('integer', 'Remind Days Before'),
    owner_id: one('res.users', 'Owner', { help: 'Empty: the person responsible for the job' }),
    active: F('boolean', 'Active'),
  }, { list: ['name', 'event_type_id', 'transport_mode_id', 'shipment_type_id', 'basis', 'days', 'owner_id'], groups: [['name!', 'event_type_id!', 'transport_mode_id', 'shipment_type_id'], ['basis!', 'days', 'remind_days', 'owner_id', 'active']] }),
  'milestone.alert': screen('Milestone Alerts', {
    name: F('char', 'Milestone'),
    rule_id: one('milestone.rule', 'Rule'),
    shipment_id: one(HM, 'House Shipment'),
    due_date: F('date', 'Due'),
    done_date: F('date', 'Done'),
    owner_id: one('res.users', 'Owner'),
    state: sel('Status', [['planned', 'Planned'], ['soon', 'Due soon'], ['late', 'Late'], ['done', 'Done on time'], ['done_late', 'Done late']]),
    notified: F('boolean', 'Owner notified'),
  }, {
    list: ['shipment_id', 'name', 'due_date', 'done_date', 'owner_id', 'state'], create: false, order: 'due_date asc', bar: 'state',
    filters: '<filter string="Late" name="late" domain="[(\'state\',\'=\',\'late\')]"/><filter string="Due soon" name="soon" domain="[(\'state\',\'=\',\'soon\')]"/><filter string="Status" name="by_state" context="{\'group_by\':\'state\'}"/>',
    groups: [['~shipment_id', '~name', '~rule_id'], ['~due_date', '~done_date', '~owner_id']],
  }),
  'report.schedule': screen('Scheduled Reports', {
    name: F('char', 'Name', REQ),
    kind: sel('Report', [], REQ), // filled from the report list in plus-core.js
    format: sel('File', [['pdf', 'PDF'], ['xlsx', 'Excel']], REQ),
    frequency: sel('Every', [['daily', 'Day'], ['weekly', 'Week'], ['monthly', 'Month']], REQ),
    weekday: sel('Weekday', [['1', 'Monday'], ['2', 'Tuesday'], ['3', 'Wednesday'], ['4', 'Thursday'], ['5', 'Friday'], ['6', 'Saturday'], ['0', 'Sunday']]),
    month_day: F('integer', 'Day of Month'),
    hour: F('integer', 'Hour (UTC)'),
    period: sel('Period', [['yesterday', 'Yesterday'], ['last_7', 'Last 7 days'], ['this_month', 'This month'], ['last_month', 'Last month'], ['this_year', 'This year']], REQ),
    company_id: one('res.company', 'Branch / Company'),
    partner_id: one('res.partner', 'Customer / Vendor'),
    recipients: F('char', 'Send To', { required: true, help: 'E-mail addresses, comma separated' }),
    active: F('boolean', 'Active'),
    next_run: F('datetime', 'Next Run'), last_run: F('datetime', 'Last Run'), last_result: F('char', 'Last Result'),
  }, {
    list: ['name', 'kind', 'frequency', 'recipients', 'next_run', 'last_result'], bar: '', header: `${btn('Send Now', 'cf_send_now')}${btn('Preview', 'cf_preview', null, 'btn-secondary')}`,
    groups: [['name!', 'kind!', 'format!', 'period!', 'company_id', 'partner_id'], ['frequency!', 'weekday', 'month_day', 'hour', 'recipients!', 'active', '~next_run', '~last_run', '~last_result']],
  }),

  // ── Air freight ────────────────────────────────────────────────────────────
  'awb.handling.code': screen('Special Handling Codes', { code: F('char', 'Code', REQ), name: F('char', 'Meaning', REQ), needs_dg: F('boolean', 'Dangerous Goods'), active: F('boolean', 'Active') }, { list: ['code', 'name', 'needs_dg'], order: 'code asc', editable: 'bottom', groups: [['code!', 'name!'], ['needs_dg', 'active']] }),
  'air.waybill': screen('Air Waybills', {
    name: F('char', 'Waybill Number', REQ),
    kind: sel('Type', [['mawb', 'Master (MAWB)'], ['hawb', 'House (HAWB)']], REQ),
    state: sel('Status', [['draft', 'Draft'], ['checked', 'Checked'], ['issued', 'Issued'], ['cancelled', 'Cancelled']]),
    house_shipment_id: one(HM, 'House Shipment'), master_shipment_id: one(MM, 'Master Shipment'),
    mawb_number: F('char', 'MAWB of this House Waybill'),
    company_id: one('res.company', 'Company'),
    airline_id: one('freight.carrier', 'Airline'),
    shipper_name: F('char', 'Shipper'), shipper_address: F('text', 'Shipper Address'), shipper_city: F('char', 'Shipper City'), shipper_zip: F('char', 'Shipper Postcode'), shipper_country: F('char', 'Shipper Country Code'), shipper_account: F('char', 'Shipper Account'),
    consignee_name: F('char', 'Consignee'), consignee_address: F('text', 'Consignee Address'), consignee_city: F('char', 'Consignee City'), consignee_zip: F('char', 'Consignee Postcode'), consignee_country: F('char', 'Consignee Country Code'), consignee_account: F('char', 'Consignee Account'),
    agent_name: F('char', 'Issuing Agent'), agent_city: F('char', 'Agent City'), agent_iata: F('char', 'Agent IATA Code'), agent_account: F('char', 'Agent Account'),
    notify: F('text', 'Notify / Accounting Information'),
    origin: F('char', 'Departure Airport Code'), destination: F('char', 'Destination Airport Code'), via: F('char', 'Transit Airport Code'),
    flight: F('char', 'Flight'), flight_date: F('date', 'Flight Date'),
    currency: F('char', 'Currency'), charge_term: sel('Weight / Valuation Charges', [['ppx', 'Prepaid'], ['ccx', 'Collect']]), other_term: sel('Other Charges', [['ppx', 'Prepaid'], ['ccx', 'Collect']]),
    declared_carriage: F('char', 'Declared Value for Carriage'), declared_customs: F('char', 'Declared Value for Customs'), insurance: F('char', 'Amount of Insurance'),
    handling: F('text', 'Handling Information'), shc_ids: F('many2many', 'Special Handling Codes', { relation: 'awb.handling.code' }),
    pieces: F('integer', 'Pieces'), gross_weight: F('float', 'Gross Weight (kg)'), rate_class: sel('Rate Class', [['m', 'M - Minimum'], ['n', 'N - Normal'], ['q', 'Q - Quantity'], ['s', 'S - Surcharge'], ['c', 'C - Commodity']]),
    commodity_item: F('char', 'Commodity Item No.'), chargeable_weight: F('float', 'Chargeable Weight (kg)'), rate: F('float', 'Rate'), total: F('float', 'Weight Charge'), volume: F('float', 'Volume (m3)'),
    goods: F('text', 'Nature and Quantity of Goods'), other_charges: F('text', 'Other Charges (code amount, one per line)'),
    other_agent: F('float', 'Other Charges Due Agent'), other_carrier: F('float', 'Other Charges Due Carrier'),
    issue_date: F('date', 'Executed On'), issue_place: F('char', 'Executed At'), signature: F('char', 'Signature of Issuing Agent'),
    problems: F('text', 'Check Result'),
    eawb_state: sel('eAWB', [['none', 'Not sent'], ['queued', 'Waiting to send'], ['sent', 'Sent'], ['accepted', 'Accepted'], ['rejected', 'Rejected']]),
    eawb_message: F('text', 'Message'), eawb_reply: F('text', 'Airline Reply'), eawb_sent_on: F('datetime', 'Sent On'),
  }, {
    list: ['name', 'kind', 'house_shipment_id', 'master_shipment_id', 'origin', 'destination', 'gross_weight', 'state', 'eawb_state'], chatter: true,
    header: `${btn('Check', 'cf_check', [['state', 'in', ['issued', 'cancelled']]])}${btn('Issue', 'cf_issue', not('state', 'checked'))}${btn('Send eAWB', 'cf_send_eawb', ['|', ['state', '!=', 'issued'], ['eawb_state', 'in', ['queued', 'sent', 'accepted']]])}${btn('Show Message', 'cf_show_message', [['state', 'in', ['draft', 'cancelled']]], 'btn-secondary')}${btn('Record Airline Reply', 'cf_reply', not('eawb_state', ['queued', 'sent']), 'btn-secondary')}${btn('Refill from Shipment', 'cf_refill', [['state', 'in', ['issued', 'cancelled']]], 'btn-secondary')}${btn('Back to Draft', 'cf_draft', not('state', ['checked', 'issued']), 'btn-secondary')}`,
    groups: [['name!', 'kind!', 'airline_id', 'mawb_number'], ['house_shipment_id', 'master_shipment_id', 'company_id', '~eawb_state']],
    body: `${fld('problems', '', { readonly: true, invisible: [['problems', '=', false]] })}${book(
      page('Parties', `<group><group string="Shipper">${['shipper_name!', 'shipper_address', 'shipper_city', 'shipper_zip', 'shipper_country', 'shipper_account'].map(cell).join('')}</group><group string="Consignee">${['consignee_name!', 'consignee_address', 'consignee_city', 'consignee_zip', 'consignee_country', 'consignee_account'].map(cell).join('')}</group><group string="Issuing Agent">${['agent_name', 'agent_city', 'agent_iata', 'agent_account'].map(cell).join('')}</group><group string="Accounting">${cell('notify')}</group></group>`),
      page('Route and Charges', `<group><group string="Route">${['origin!', 'via', 'destination!', 'flight', 'flight_date'].map(cell).join('')}</group><group string="Terms">${['currency', 'charge_term', 'other_term', 'declared_carriage', 'declared_customs', 'insurance'].map(cell).join('')}</group></group>`),
      page('Goods and Rate', `<group><group>${['pieces', 'gross_weight', 'chargeable_weight', 'volume', 'rate_class', 'commodity_item', 'rate', 'total'].map(cell).join('')}</group><group>${[].map(cell).join('')}${fld('shc_ids', 'widget="many2many_tags"')}${['handling', 'goods', 'other_charges', 'other_agent', 'other_carrier'].map(cell).join('')}</group></group>`),
      page('Execution and eAWB', `<group><group>${['issue_date', 'issue_place', 'signature'].map(cell).join('')}</group><group>${['~eawb_sent_on', '~eawb_message', '~eawb_reply'].map(cell).join('')}</group></group>`),
    )}`,
  }),
  'cass.statement': screen('CASS Statements', {
    name: F('char', 'Reference', REQ), airline_id: one('freight.carrier', 'Airline'), company_id: one('res.company', 'Company'),
    date_from: F('date', 'From', REQ), date_to: F('date', 'To', REQ), tolerance: F('float', 'Accepted Difference'),
    file: F('binary', 'Statement File (Excel or CSV)'), file_name: F('char', 'File Name'),
    state: sel('Status', [['draft', 'Draft'], ['matched', 'Compared'], ['done', 'Closed']]),
    total_billed: F('float', 'Billed by Airline'), total_ours: F('float', 'Our Cost'), total_diff: F('float', 'Difference'), exceptions: F('integer', 'Exceptions'),
    line_ids: many('cass.statement.line', 'statement_id', 'Waybills'),
  }, {
    list: ['name', 'airline_id', 'date_from', 'date_to', 'total_billed', 'total_ours', 'total_diff', 'exceptions', 'state'], chatter: true,
    header: `${btn('Load File', 'cf_load', [['state', '=', 'done']])}${btn('Compare with MAWBs', 'cf_match', [['state', '=', 'done']])}${btn('Close Statement', 'cf_done', not('state', 'matched'), 'btn-secondary')}`,
    groups: [['name!', 'airline_id', 'company_id', 'date_from!', 'date_to!'], ['tolerance', 'file', '~total_billed', '~total_ours', '~total_diff', '~exceptions']], body: fld('line_ids'),
  }),
  'cass.statement.line': screen('CASS Lines', {
    statement_id: one('cass.statement', 'Statement'), awb_number: F('char', 'MAWB'), awb_date: F('date', 'Date'), origin: F('char', 'Origin'), destination: F('char', 'Destination'), weight: F('float', 'Weight'),
    amount: F('float', 'Billed'), currency_id: one('res.currency', 'Currency'), our_amount: F('float', 'Our Cost'), difference: F('float', 'Difference'), our_weight: F('float', 'Our Weight'),
    master_shipment_id: one(MM, 'Master Shipment'), house_shipment_id: one(HM, 'Direct Shipment'),
    status: sel('Result', [['new', 'Not compared'], ['matched', 'Matched'], ['difference', 'Amount differs'], ['unknown', 'Not our MAWB'], ['not_billed', 'Not on statement'], ['duplicate', 'Billed twice']]),
  }, { list: ['awb_number', 'awb_date', 'origin', 'destination', 'weight', 'amount', 'currency_id', '~our_amount', '~difference', '~master_shipment_id', '~status'], editable: 'bottom', order: 'id asc', groups: [['awb_number', 'awb_date', 'origin', 'destination', 'weight'], ['amount', 'currency_id', '~our_amount', '~difference', '~master_shipment_id', '~house_shipment_id', '~status']], bar: '' }),
  'carrier.charge': screen('Carrier Charges', {
    name: F('char', 'Description', REQ), carrier_id: one('freight.carrier', 'Carrier', REQ), product_id: one('product.product', 'Charge', REQ), side: sel('Applies To', [['cost', 'Cost'], ['sell', 'Revenue'], ['both', 'Cost and revenue']], REQ),
    basis: sel('Basis', BASIS, REQ), rate: F('float', 'Rate', REQ), min_amount: F('float', 'Minimum'), currency_id: one('res.currency', 'Currency', REQ),
    date_from: F('date', 'Valid From'), date_to: F('date', 'Valid Until'), active: F('boolean', 'Active'),
  }, { list: ['carrier_id', 'name', 'product_id', 'side', 'basis', 'rate', 'min_amount', 'currency_id', 'date_to'], groups: [['name!', 'carrier_id!', 'product_id!', 'side!'], ['basis!', 'rate!', 'min_amount', 'currency_id!', 'date_from', 'date_to', 'active']] }),

  // ── Operations ─────────────────────────────────────────────────────────────
  'cfs.tariff': screen('CFS Tariffs', {
    name: F('char', 'Name', REQ), location_id: one('freight.un.location', 'CFS Location'), customer_id: one('res.partner', 'Customer', { help: 'Empty: every customer' }), currency_id: one('res.currency', 'Currency', REQ),
    free_days: F('integer', 'Free Days'), date_from: F('date', 'Valid From'), date_to: F('date', 'Valid Until'), active: F('boolean', 'Active'), line_ids: many('cfs.tariff.line', 'tariff_id', 'Rates'),
  }, { list: ['name', 'location_id', 'customer_id', 'free_days', 'currency_id', 'date_to'], groups: [['name!', 'location_id', 'customer_id', 'currency_id!'], ['free_days', 'date_from', 'date_to', 'active']], body: fld('line_ids') }),
  'cfs.tariff.line': screen('CFS Rates', {
    tariff_id: one('cfs.tariff', 'Tariff'), kind: sel('Charge Type', [['rent', 'Ground rent (per day)'], ['delivery', 'Delivery (once)']], REQ), product_id: one('product.product', 'Charge', REQ),
    from_day: F('integer', 'From Day'), to_day: F('integer', 'To Day (0: no end)'), basis: sel('Per', [['cbm', 'm3'], ['ton', 'Tonne'], ['wm', 'W/M (larger of m3 and tonne)'], ['flat', 'Shipment']], REQ), rate: F('float', 'Rate', REQ), min_amount: F('float', 'Minimum'),
  }, { list: ['kind!', 'product_id!', 'from_day', 'to_day', 'basis!', 'rate!', 'min_amount'], editable: 'bottom', order: 'id asc', groups: [['kind!', 'product_id!', 'basis!', 'rate!'], ['from_day', 'to_day', 'min_amount']] }),
  'road.rate': screen('Road Rates', {
    name: F('char', 'Name', REQ), origin_id: one('freight.un.location', 'From'), destination_id: one('freight.un.location', 'To'), origin_country_id: one('res.country', 'From Country'), destination_country_id: one('res.country', 'To Country'),
    truck_type: F('char', 'Truck Type'), basis: sel('Priced Per', [['truck', 'Truck'], ['km', 'Kilometre'], ['kg', 'Kilogram'], ['cbm', 'm3'], ['ldm', 'Loading metre']], REQ), cost_rate: F('float', 'Cost Rate'), sell_rate: F('float', 'Sell Rate'), min_sell: F('float', 'Minimum Sell'),
    currency_id: one('res.currency', 'Currency', REQ), vendor_id: one('res.partner', 'Transporter'), stop_rate: F('float', 'Per Extra Stop'), waiting_rate: F('float', 'Per Waiting Hour'), border_rate: F('float', 'Per Border Crossing'), transit_days: F('integer', 'Transit Days'),
    date_from: F('date', 'Valid From'), date_to: F('date', 'Valid Until'), active: F('boolean', 'Active'),
  }, { list: ['name', 'origin_id', 'destination_id', 'truck_type', 'basis', 'cost_rate', 'sell_rate', 'currency_id', 'date_to'], groups: [['name!', 'origin_country_id', 'origin_id', 'destination_country_id', 'destination_id', 'truck_type', 'vendor_id', 'transit_days'], ['basis!', 'cost_rate', 'sell_rate', 'min_sell', 'currency_id!', 'stop_rate', 'waiting_rate', 'border_rate', 'date_from', 'date_to', 'active']] }),

  // ── Finance ────────────────────────────────────────────────────────────────
  'nonjob.voucher': screen('Receipts and Payments without a Job', {
    name: F('char', 'Number'), kind: sel('Type', [['receipt', 'Receipt'], ['payment', 'Payment']], REQ), date: F('date', 'Date', REQ), journal_id: one('account.journal', 'Bank / Cash', { required: true, domain: "[('type','in',['bank','cash'])]" }),
    partner_id: one('res.partner', 'Received From / Paid To'), reference: F('char', 'Reference'), company_id: one('res.company', 'Company'), currency_id: one('res.currency', 'Currency'), total: F('float', 'Total'),
    state: sel('Status', [['draft', 'Draft'], ['posted', 'Posted'], ['cancelled', 'Cancelled']]), move_id: one('account.move', 'Journal Entry'), line_ids: many('nonjob.voucher.line', 'voucher_id', 'Lines'),
  }, {
    list: ['name', 'kind', 'date', 'journal_id', 'partner_id', 'reference', 'total', 'state'], chatter: true, header: `${btn('Post', 'cf_post', not('state', 'draft'))}${btn('Cancel', 'cf_cancel', not('state', 'posted'), 'btn-secondary')}`,
    groups: [['~name', 'kind!', 'journal_id!', 'partner_id'], ['date!', 'reference', 'company_id', '~total', '~move_id']], body: fld('line_ids', '', { readonly: [['state', '!=', 'draft']] }),
  }),
  'nonjob.voucher.line': screen('Voucher Lines', { voucher_id: one('nonjob.voucher', 'Voucher'), account_id: one('account.account', 'Account', REQ), name: F('char', 'Description'), amount: F('float', 'Amount', REQ) }, { list: ['account_id!', 'name', 'amount!'], editable: 'bottom', order: 'id asc', groups: [['account_id!', 'name'], ['amount!']] }),
  'interbranch.entry': screen('Inter-branch Entries', {
    name: F('char', 'Number'), date: F('date', 'Date', REQ), from_company_id: one('res.company', 'Charging Branch', REQ), to_company_id: one('res.company', 'Charged Branch', REQ), from_account_id: one('account.account', 'Income / Source Account', REQ), to_account_id: one('account.account', 'Expense / Target Account', REQ),
    amount: F('float', 'Amount', REQ), reference: F('char', 'Description', REQ), shipment_id: one(HM, 'House Shipment'), state: sel('Status', [['draft', 'Draft'], ['posted', 'Posted'], ['cancelled', 'Cancelled']]),
    from_move_id: one('account.move', 'Entry in Charging Branch'), to_move_id: one('account.move', 'Entry in Charged Branch'),
  }, {
    list: ['name', 'date', 'from_company_id', 'to_company_id', 'reference', 'amount', 'state'], chatter: true, header: `${btn('Post in Both Branches', 'cf_post', not('state', 'draft'))}${btn('Cancel', 'cf_cancel', not('state', 'posted'), 'btn-secondary')}`,
    groups: [['~name', 'from_company_id!', 'from_account_id!', 'to_company_id!', 'to_account_id!'], ['date!', 'amount!', 'reference!', 'shipment_id', '~from_move_id', '~to_move_id']],
  }),
  'exchange.transfer': screen('Exchange Transfers', {
    name: F('char', 'Name', REQ), date: F('date', 'Closing Date', REQ), reverse_date: F('date', 'Reversed On'), company_id: one('res.company', 'Company', REQ), total: F('float', 'Gain / Loss'), state: sel('Status', [['draft', 'Draft'], ['computed', 'Worked Out'], ['posted', 'Posted']]),
    move_id: one('account.move', 'Entry'), reverse_move_id: one('account.move', 'Reversal'), line_ids: many('exchange.transfer.line', 'transfer_id', 'Open Items'),
  }, {
    list: ['name', 'date', 'company_id', 'total', 'state'], chatter: true, header: `${btn('Work Out Differences', 'cf_compute', [['state', '=', 'posted']])}${btn('Post', 'cf_post', not('state', 'computed'))}`,
    groups: [['name!', 'date!', 'reverse_date'], ['company_id!', '~total', '~move_id', '~reverse_move_id']], body: fld('line_ids', '', { readonly: true }),
  }),
  'exchange.transfer.line': screen('Open Items', { transfer_id: one('exchange.transfer', 'Transfer'), account_id: one('account.account', 'Account'), partner_id: one('res.partner', 'Partner'), move_id: one('account.move', 'Document'), currency_id: one('res.currency', 'Currency'), open_currency: F('float', 'Open Amount'), booked: F('float', 'Booked Value'), rate: F('float', 'Closing Rate'), value: F('float', 'Value at Closing'), difference: F('float', 'Difference') }, { list: ['account_id', 'partner_id', 'move_id', 'currency_id', 'open_currency', 'booked', 'rate', 'value', 'difference'], create: false, order: 'id asc', groups: [['~account_id', '~partner_id', '~move_id'], ['~open_currency', '~booked', '~value', '~difference']] }),
  'withholding.tax': screen('Withholding Taxes', {
    name: F('char', 'Name', REQ), code: F('char', 'Section / Code', REQ), country: sel('Country', COUNTRIES, REQ), rate: F('float', 'Rate %', REQ), rate_no_id: F('float', 'Rate % without Tax Number'), threshold_single: F('float', 'Single Bill Threshold'), threshold_year: F('float', 'Yearly Threshold'), account_id: one('account.account', 'Payable Account'), active: F('boolean', 'Active'),
  }, { list: ['code', 'name', 'country', 'rate', 'rate_no_id', 'threshold_single', 'threshold_year', 'account_id'], order: 'country asc', groups: [['name!', 'code!', 'country!', 'account_id'], ['rate!', 'rate_no_id', 'threshold_single', 'threshold_year', 'active']] }),
  'einvoice.document': screen('E-Invoices', {
    name: F('char', 'Invoice Number'), move_id: one('account.move', 'Invoice'), company_id: one('res.company', 'Company'), partner_id: one('res.partner', 'Customer'), country: sel('Country', COUNTRIES), date: F('date', 'Date'), total: F('float', 'Total'), tax: F('float', 'Tax'),
    state: sel('Status', [['draft', 'Draft'], ['invalid', 'Needs Correction'], ['ready', 'Ready'], ['submitted', 'Submitted'], ['cleared', 'Cleared'], ['rejected', 'Rejected'], ['cancelled', 'Cancelled']]),
    problems: F('text', 'Check Result'), uuid: F('char', 'UUID'), counter: F('integer', 'Counter'), hash: F('char', 'Document Hash'), previous_hash: F('char', 'Previous Hash'), reference: F('char', 'IRN / Clearance Number'), ack: F('char', 'Acknowledgement'), qr_text: F('text', 'QR Content'), payload: F('text', 'Document'), response: F('text', 'Portal Answer'),
  }, {
    list: ['name', 'date', 'partner_id', 'country', 'total', 'reference', 'state'], create: false, chatter: true,
    header: `${btn('Build and Check', 'cf_build', not('state', ['draft', 'invalid', 'rejected', 'ready']))}${btn('Submit', 'cf_submit', not('state', 'ready'))}${btn('Record Portal Answer', 'cf_answer', not('state', ['ready', 'submitted']), 'btn-secondary')}${btn('Download Document', 'cf_download', [['state', 'in', ['draft', 'invalid']]], 'btn-secondary')}`,
    groups: [['~name', '~move_id', '~partner_id', '~country'], ['~date', '~total', '~tax', '~reference', '~ack']], body: `${fld('problems', '', { readonly: true, invisible: [['problems', '=', false]] })}${book(page('Document', `<group><group>${['~uuid', '~counter', '~hash', '~previous_hash'].map(cell).join('')}</group><group>${['~qr_text'].map(cell).join('')}</group></group>${cell('~payload')}`), page('Portal Answer', cell('~response')))}`,
  }),

  // ── Reading documents ──────────────────────────────────────────────────────
  'document.scan': screen('Document Reader', {
    name: F('char', 'Document Number'), kind: sel('Document', [['vendor_invoice', 'Vendor invoice'], ['packing_list', 'Packing list']], REQ), file: F('binary', 'File (PDF or picture)'), file_name: F('char', 'File Name'), shipment_id: one(HM, 'House Shipment'),
    partner_id: one('res.partner', 'Vendor'), partner_text: F('char', 'Vendor on the Document'), date: F('date', 'Document Date'), currency_id: one('res.currency', 'Currency'), total: F('float', 'Total on the Document'), confidence: F('float', 'Confidence %'), notes: F('text', 'To Check'),
    state: sel('Status', [['new', 'New'], ['read', 'Read'], ['done', 'Done']]), move_id: one('account.move', 'Vendor Bill'), line_ids: many('document.scan.line', 'scan_id', 'Lines'),
  }, {
    list: ['name', 'kind', 'partner_id', 'shipment_id', 'date', 'total', 'state'], chatter: true, header: `${btn('Read Document', 'cf_read', [['state', '=', 'done']])}${btn('Create Vendor Bill', 'cf_make', ['|', ['kind', '!=', 'vendor_invoice'], ['state', '!=', 'read']])}${btn('Add to Shipment', 'cf_make', ['|', ['kind', '!=', 'packing_list'], ['state', '!=', 'read']])}`,
    groups: [['kind!', 'file', 'shipment_id', '~confidence', '~notes'], ['name', 'partner_id', '~partner_text', 'date', 'currency_id', 'total', '~move_id']], body: fld('line_ids', '', { readonly: [['state', '=', 'done']] }),
  }),
  'document.scan.line': screen('Document Lines', { scan_id: one('document.scan', 'Document'), description: F('char', 'Description'), product_id: one('product.product', 'Charge'), quantity: F('float', 'Quantity'), unit_price: F('float', 'Price'), amount: F('float', 'Amount'), weight: F('float', 'Weight (kg)'), volume: F('float', 'Volume (m3)'), container_number: F('char', 'Container') }, { list: ['description', 'product_id', 'quantity', 'unit_price', 'amount', 'weight', 'volume', 'container_number'], editable: 'bottom', order: 'id asc', groups: [['description', 'product_id', 'quantity', 'unit_price', 'amount'], ['weight', 'volume', 'container_number']] }),

  // ── Security and privacy ───────────────────────────────────────────────────
  'privacy.request': screen('Privacy Requests', {
    name: F('char', 'Number'), partner_id: one('res.partner', 'Person / Contact', REQ), kind: sel('Request', [['export', 'Copy of the data'], ['erase', 'Erase the data'], ['correct', 'Correct the data'], ['object', 'Stop using the data']], REQ), law: sel('Law', [['gdpr', 'GDPR (EU)'], ['ccpa', 'CCPA (California)'], ['other', 'Other']], REQ),
    date: F('date', 'Received', REQ), due_date: F('date', 'Answer By'), done_date: F('date', 'Answered'), details: F('text', 'Details'), result: F('text', 'What Was Done'), state: sel('Status', [['open', 'Open'], ['done', 'Answered'], ['refused', 'Refused']]),
  }, {
    list: ['name', 'partner_id', 'kind', 'law', 'date', 'due_date', 'state'], header: `${btn('Download the Data', 'cf_export_data')}${btn('Erase Contact Details', 'cf_erase', ['|', ['kind', '!=', 'erase'], ['state', '!=', 'open']], 'btn-secondary')}${btn('Mark Answered', 'cf_done', not('state', 'open'))}${btn('Refuse', 'cf_refuse', not('state', 'open'), 'btn-secondary')}`,
    groups: [['~name', 'partner_id!', 'kind!', 'law!'], ['date!', '~due_date', '~done_date']], body: `<group>${cell('details')}${cell('~result')}</group>`,
  }),
  'security.control': screen('Security Controls', {
    code: F('char', 'ISO 27001 Control', REQ), name: F('char', 'Topic', REQ), state: sel('Status', [['open', 'Not started'], ['progress', 'In progress'], ['done', 'In place'], ['na', 'Not applicable']]), owner_id: one('res.users', 'Owner'), review_date: F('date', 'Next Review'), evidence: F('text', 'Evidence'),
  }, { list: ['code', 'name', 'owner_id', 'review_date', 'state'], order: 'code asc', bar: '', groups: [['code!', 'name!', 'state'], ['owner_id', 'review_date']], body: `<group>${cell('evidence')}</group>` }),

  // ── Connections ────────────────────────────────────────────────────────────
  'integration.connector': screen('Connections', {
    name: F('char', 'Name', REQ), kind: sel('Connects To', CONNECTORS, REQ), carrier_id: one('freight.carrier', 'Carrier', { help: 'Empty: every carrier' }), country: sel('Country', COUNTRIES), company_id: one('res.company', 'Company'),
    url: F('char', 'Address', { required: true, help: 'https://... or sftp://user@host:22/folder' }), auth: sel('Signs In With', [['none', 'Nothing'], ['bearer', 'Bearer token'], ['header', 'Key in a header'], ['basic', 'User and password']]), auth_name: F('char', 'Header Name / User'), secret: F('char', 'Key / Token / Password'), key_file: F('char', 'SFTP Key File on the Server'),
    content: sel('Sends', [['json', 'JSON'], ['xml', 'XML'], ['text', 'Text']]), active: F('boolean', 'Active'), state: sel('Status', [['untested', 'Not tested'], ['ok', 'Connected'], ['error', 'Error']]), last_message: F('char', 'Last Result'),
  }, { list: ['name', 'kind', 'carrier_id', 'country', 'url', 'state', 'last_message'], header: btn('Test Connection', 'cf_test'), groups: [['name!', 'kind!', 'carrier_id', 'country', 'company_id'], ['url!', 'auth', 'auth_name']], body: `<group><group>${fld('secret', 'password="True"')}${cell('key_file')}</group><group>${['content', 'active', '~last_message'].map(cell).join('')}</group></group>` }),
  'integration.message': screen('Message Queue', {
    name: F('char', 'Subject'), connector_id: one('integration.connector', 'Connection'), webhook_id: one('webhook.subscription', 'Webhook'), direction: sel('Direction', [['out', 'Sent'], ['in', 'Received']]), res_model: F('char', 'Document Type'), res_id: F('integer', 'Document'), payload: F('text', 'Content'), response: F('text', 'Answer'), tries: F('integer', 'Tries'), next_try: F('datetime', 'Next Try'),
    state: sel('Status', [['queued', 'Waiting'], ['sent', 'Delivered'], ['error', 'Failed'], ['received', 'Received']]),
  }, { list: ['name', 'connector_id', 'webhook_id', 'direction', 'tries', 'create_date', 'state'], create: false, header: btn('Send Again', 'cf_retry', ['|', ['direction', '!=', 'out'], ['state', 'not in', ['queued', 'error']]]), groups: [['~name', '~connector_id', '~webhook_id', '~direction'], ['~tries', '~next_try']], body: book(page('Content', cell('~payload')), page('Answer', cell('~response'))) }),
  'api.client': screen('API Keys', {
    name: F('char', 'System', REQ), key_start: F('char', 'Key Starts With'), key_hash: F('char', 'Key Hash'), can_read_shipments: F('boolean', 'Read shipments'), can_write_events: F('boolean', 'Add milestones'), can_read_invoices: F('boolean', 'Read invoices'), can_book: F('boolean', 'Create booking requests'),
    partner_id: one('res.partner', 'Only This Customer', { help: 'Empty: every customer' }), active: F('boolean', 'Active'), last_used: F('datetime', 'Last Used'),
  }, { list: ['name', 'key_start', 'partner_id', 'active', 'last_used'], header: btn('New Key', 'cf_new_key'), groups: [['name!', 'partner_id', '~key_start', '~last_used', 'active'], ['can_read_shipments', 'can_write_events', 'can_read_invoices', 'can_book']] }),
  'webhook.subscription': screen('Webhooks', {
    name: F('char', 'Name', REQ), url: F('char', 'Address', { required: true, help: 'https://...' }), on_shipment: F('boolean', 'Shipment status changed'), on_milestone: F('boolean', 'Milestone reached'), on_quote: F('boolean', 'Quote accepted or rejected'), on_invoice: F('boolean', 'Invoice posted'), secret: F('char', 'Signing Secret'), active: F('boolean', 'Active'),
  }, { list: ['name', 'url', 'on_shipment', 'on_milestone', 'on_quote', 'on_invoice', 'active'], header: btn('Send Test', 'cf_test', null, 'btn-secondary'), groups: [['name!', 'url!', 'active'], ['on_shipment', 'on_milestone', 'on_quote', 'on_invoice']], body: `<group>${fld('secret', 'password="True"')}</group>` }),
};
// Hashes never travel to a screen.
delete MODELS['api.client'].views.search.fields;

// ── Fields added to existing documents ───────────────────────────────────────
const w = { readonly: false };
const TERM = { type: 'selection', string: 'Prepaid / Collect', selection: [['ppx', 'Prepaid'], ['ccx', 'Collect']], ...w };
const EXTRA = {
  [HM]: {
    mawb_no: { type: 'char', string: 'MAWB No.', ...w }, mlr_no: { type: 'char', string: 'MLR / Truck Bill No.', ...w },
    transit_port_id: { type: 'many2one', relation: 'freight.port', string: 'Transit Port', ...w },
    transit_source_id: { type: 'many2one', relation: HM, string: 'First Leg Job' },
    shared_source_id: { type: 'many2one', relation: HM, string: 'Shared From' },
    credit_override: { type: 'text', string: 'Credit Override' },
    distance_km: { type: 'float', string: 'Distance (km)', ...w },
    co2_kg: { type: 'float', string: 'Emissions (kg CO2e)', store: false },
    billing_stage: { type: 'selection', string: 'Billing', store: false, searchable: false, selection: [['none', 'No charges'], ['pending', 'Invoice pending'], ['part', 'Partly invoiced'], ['invoiced', 'Invoiced'], ['paid', 'Paid']] },
  },
  [MM]: { awb_number: { type: 'char', string: 'MBL / MAWB / MLR No.', ...w }, transit_port_id: { type: 'many2one', relation: 'freight.port', string: 'Transit Port', ...w }, awb_consignee_id: { type: 'many2one', relation: 'res.partner', string: 'Destination Agent', ...w } },
  'shipment.quote': {
    transit_port_id: { type: 'many2one', relation: 'freight.port', string: 'Transit Port', ...w },
    truck_type: { type: 'char', string: 'Truck Type', ...w }, trucks: { type: 'integer', string: 'Trucks', ...w }, distance_km: { type: 'float', string: 'Distance (km)', ...w }, loading_metres: { type: 'float', string: 'Loading Metres', ...w },
    extra_stops: { type: 'integer', string: 'Extra Stops', ...w }, waiting_hours: { type: 'float', string: 'Waiting Hours', ...w }, border_crossings: { type: 'integer', string: 'Border Crossings', ...w },
  },
  'rate.request': { vendor_draft: { type: 'text', string: 'Saved by the Vendor' } },
  'shipment.quote.line': { payment_term: TERM, carrier_charge_id: { type: 'many2one', relation: 'carrier.charge', string: 'Carrier Charge' }, road_rate_id: { type: 'many2one', relation: 'road.rate', string: 'Road Rate' } },
  'house.shipment.charge.revenue': { carrier_charge_id: { type: 'many2one', relation: 'carrier.charge', string: 'Carrier Charge' }, cfs_line_id: { type: 'many2one', relation: 'cfs.tariff.line', string: 'CFS Rate' } },
  'house.shipment.charge.cost': { carrier_charge_id: { type: 'many2one', relation: 'carrier.charge', string: 'Carrier Charge' } },
  'master.shipment.charge.cost': { carrier_charge_id: { type: 'many2one', relation: 'carrier.charge', string: 'Carrier Charge' } },
  'tariff.buy.line': { slab_start_value: { type: 'float', string: 'From Weight', ...w }, slab_end_value: { type: 'float', string: 'To Weight', ...w }, min_charge: { type: 'float', string: 'Minimum', ...w }, container_type_ids: { type: 'many2many', relation: 'freight.container.type', string: 'Container Types', ...w } },
  'tariff.sell.line': { min_charge: { type: 'float', string: 'Minimum', ...w }, container_type_ids: { type: 'many2many', relation: 'freight.container.type', string: 'Container Types', ...w } },
  'mawb.stock': {
    give_company_id: { type: 'many2one', relation: 'res.company', string: 'To Branch', ...w }, give_partner_id: { type: 'many2one', relation: 'res.partner', string: 'To Customer', ...w }, give_count: { type: 'integer', string: 'How Many', ...w },
  },
  'mawb.stock.line': { allocated_company_id: { type: 'many2one', relation: 'res.company', string: 'Allocated to Branch', ...w }, allocated_partner_id: { type: 'many2one', relation: 'res.partner', string: 'Allocated to Customer', ...w }, allocated_on: { type: 'date', string: 'Allocated On' }, used_on: { type: 'date', string: 'Used On' }, void_reason: { type: 'char', string: 'Void Reason' }, waybill_id: { type: 'many2one', relation: 'air.waybill', string: 'Air Waybill' } },
  'crm.prospect.opportunity': { outcome: { type: 'selection', string: 'Outcome', selection: [['won', 'Won'], ['lost', 'Lost']] }, outcome_reason: { type: 'text', string: 'Lost Because' }, outcome_date: { type: 'date', string: 'Decided On' } },
  'account.move': {
    wip_job: { type: 'char', string: 'WIP Job' }, gst_supply: { type: 'selection', string: 'GST Supply', selection: [['intra', 'Within the state (CGST + SGST)'], ['inter', 'Between states (IGST)'], ['export', 'Export, zero rated'], ['foreign', 'Outside India']] },
    withholding_tax_id: { type: 'many2one', relation: 'withholding.tax', string: 'Withholding Tax', ...w }, withholding_amount: { type: 'float', string: 'Tax Withheld' }, withholding_move_id: { type: 'many2one', relation: 'account.move', string: 'Withholding Entry' },
  },
  'res.company': {
    iata_agent_code: { type: 'char', string: 'IATA Agent Code', ...w },
    overseas_agent_id: { type: 'many2one', relation: 'res.partner', string: 'Agent of this Branch', ...w },
    einvoice_country: { type: 'selection', string: 'Local Tax Rules', selection: COUNTRIES, ...w }, tax_state_code: { type: 'char', string: 'GST State Code', ...w }, legal_id: { type: 'char', string: 'Legal Registration (CR / BRN / RFC)', ...w },
    wip_revenue_account_id: { type: 'many2one', relation: 'account.account', string: 'WIP Revenue Account', ...w }, wip_cost_account_id: { type: 'many2one', relation: 'account.account', string: 'WIP Cost Account', ...w }, interbranch_account_id: { type: 'many2one', relation: 'account.account', string: 'Inter-branch Account', ...w },
  },
  'account.account': { schedule3_head: { type: 'selection', string: 'Schedule III Head', selection: [], ...w } }, // filled in plus-country.js
};

// ── Rights ───────────────────────────────────────────────────────────────────
// The CargoFlo right each screen follows.
const ACL = {
  'advanced.settings': 'nvocc.config', 'milestone.rule': 'nvocc.config', 'milestone.alert': 'house.shipment', 'report.schedule': 'report.schedule', 'pending.actions': 'cf.any',
  'awb.handling.code': 'nvocc.config', 'air.waybill': 'house.shipment', 'cass.statement': 'invoice', 'cass.statement.line': 'invoice', 'carrier.charge': 'charges.tariff',
  'cfs.tariff': 'charges.tariff', 'cfs.tariff.line': 'charges.tariff', 'road.rate': 'charges.tariff',
  'nonjob.voucher': 'account.payment', 'nonjob.voucher.line': 'account.payment', 'interbranch.entry': 'invoice', 'exchange.transfer': 'invoice', 'exchange.transfer.line': 'invoice', 'withholding.tax': 'invoice', 'einvoice.document': 'invoice',
  'document.scan': 'cf.scan', 'document.scan.line': 'cf.scan', 'privacy.request': 'privacy', 'security.control': 'privacy',
  'integration.connector': 'integration', 'integration.message': 'integration', 'api.client': 'integration', 'webhook.subscription': 'integration',
};

// ── Menus: path, model, more of the action ───────────────────────────────────
const MENUS = [
  ['Accounting/Customers/Invoices', 'account.move', { domain: "[('move_type', '=', 'out_invoice')]", context: "{'default_move_type': 'out_invoice'}" }],
  ['Accounting/Customers/Credit Notes', 'account.move', { domain: "[('move_type', '=', 'out_refund')]", context: "{'default_move_type': 'out_refund'}" }],
  ['Accounting/Customers/Customer Payments', 'account.payment', { domain: "[('partner_type', '=', 'customer')]", context: "{'default_payment_type': 'inbound', 'default_partner_type': 'customer'}" }],
  ['Accounting/Customers/E-Invoices', 'einvoice.document'],
  ['Accounting/Vendors/Vendor Bill Requests', 'vendor.invoice.request'],
  ['Accounting/Vendors/Debit Notes', 'account.move', { domain: "[('move_type', '=', 'in_refund')]", context: "{'default_move_type': 'in_refund'}" }],
  ['Accounting/Vendors/Vendor Payments', 'account.payment', { domain: "[('partner_type', '=', 'supplier')]", context: "{'default_payment_type': 'outbound', 'default_partner_type': 'supplier'}" }],
  ['Accounting/Vendors/CASS Statements', 'cass.statement'],
  ['Accounting/Vendors/Document Reader', 'document.scan'],
  ['Accounting/Accounting/Receipts and Payments without a Job', 'nonjob.voucher'],
  ['Accounting/Accounting/Inter-branch Entries', 'interbranch.entry'],
  ['Accounting/Accounting/Exchange Transfers', 'exchange.transfer'],
  ['Accounting/Configuration/Withholding Taxes', 'withholding.tax'],
  ['Operations/Air Waybills', 'air.waybill'],
  ['Operations/Milestone Alerts', 'milestone.alert', { context: "{'search_default_late': 1}" }],
  ['Administration/Tariff/Carrier Charges', 'carrier.charge'],
  ['Administration/Tariff/Road Rates', 'road.rate'],
  ['Administration/Tariff/CFS Tariffs', 'cfs.tariff'],
  ['Administration/Manage/Milestone Rules', 'milestone.rule'],
  ['Administration/Manage/Special Handling Codes', 'awb.handling.code'],
  ['Administration/Manage/Scheduled Reports', 'report.schedule'],
  ['Administration/Integrations/Connections', 'integration.connector'],
  ['Administration/Integrations/Message Queue', 'integration.message'],
  ['Administration/Integrations/API Keys', 'api.client'],
  ['Administration/Integrations/Webhooks', 'webhook.subscription'],
  ['Administration/Security and Privacy/Privacy Requests', 'privacy.request'],
  ['Administration/Security and Privacy/Security Controls', 'security.control'],
  ['Administration/Advanced Features', 'advanced.settings', { res_id: 1, views: [[false, 'form']] }],
];
// Menu path -> report kind (finreports.js KINDS).
const REPORTS = [
  ['Dashboard/Pending Actions', 'pending_actions'],
  ['Operations/Reporting/On-time Milestones', 'milestone_performance'],
  ['Operations/Reporting/AWB Stock', 'awb_stock'],
  ['Operations/Reporting/Cargo Emissions', 'cargo_emissions'],
  ['Accounting/Reporting/Finance Reports/Cash Flow Statement', 'cash_flow'],
  ['Accounting/Reporting/Finance Reports/Schedule III Balance Sheet', 'schedule3_bs'],
  ['Accounting/Reporting/Finance Reports/Schedule III Profit and Loss', 'schedule3_pl'],
  ['Accounting/Reporting/Management/Operations versus Accounting', 'ops_vs_accounts'],
  ['Accounting/Reporting/Management/Work in Progress', 'wip_report'],
  ['Accounting/Reporting/Management/Inter-branch Balances', 'interbranch_balances'],
  ['Accounting/Reporting/Partner Reports/Credit Control', 'credit_control'],
  ['Accounting/Reporting/Audit Reports/CASS Exceptions', 'cass_exceptions'],
  ['Accounting/Reporting/Audit Reports/GST Sales (GSTR-1)', 'gstr1'],
  ['Accounting/Reporting/Audit Reports/GST Summary (GSTR-3B)', 'gstr3b'],
  ['Accounting/Reporting/Audit Reports/Withholding Tax Report', 'withholding_report'],
  ['Administration/Security and Privacy/Security Check', 'security_check'],
];

// Set by the buttons only: dropped from what a user saves.
const LOCKED = {
  'freight.house.shipment': ['credit_override', 'transit_source_id', 'shared_source_id'], 'account.move': ['wip_job', 'withholding_move_id', 'withholding_amount'], 'air.waybill': ['state', 'problems', 'eawb_state', 'eawb_message', 'eawb_reply', 'eawb_sent_on'],
  'cass.statement': ['state', 'total_billed', 'total_ours', 'total_diff', 'exceptions'], 'nonjob.voucher': ['state', 'move_id', 'total'], 'interbranch.entry': ['state', 'from_move_id', 'to_move_id'], 'exchange.transfer': ['state', 'total', 'move_id', 'reverse_move_id'],
  'einvoice.document': ['state', 'problems', 'uuid', 'counter', 'hash', 'previous_hash', 'reference', 'ack', 'qr_text', 'payload', 'response'], 'document.scan': ['state', 'move_id', 'confidence'], 'privacy.request': ['state', 'done_date', 'result'],
  'integration.connector': ['state', 'last_message'], 'integration.message': ['state', 'tries', 'next_try', 'response', 'payload'], 'api.client': ['key_hash', 'key_start', 'last_used'], 'milestone.alert': ['state', 'notified', 'done_date'], 'report.schedule': ['last_run', 'last_result'],
  'mawb.stock.line': ['used_on', 'void_reason', 'waybill_id'],
};

module.exports = { LOCKED, MODELS, EXTRA, ACL, MENUS, REPORTS, COUNTRIES };
