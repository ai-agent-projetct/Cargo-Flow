// Odoo 15's standard invoicing popups (account module): Register Payment and
// Credit Note. The instance's own extract replaces them when present.
const esc = (o) => JSON.stringify(o).replace(/"/g, '&quot;');
const fld = (name, extra = '', mods = null) => `<field name="${name}"${extra ? ` ${extra}` : ''}${mods ? ` modifiers="${esc(mods)}"` : ''}/>`;

const F = (type, string, more = {}) => ({ type, string, store: true, readonly: false, required: false, searchable: true, ...more });

const paymentRegister = {
  count: 0,
  fields: {
    payment_date: F('date', 'Payment Date', { required: true }),
    amount: F('monetary', 'Amount', { currency_field: 'currency_id' }),
    communication: F('char', 'Memo'),
    group_payment: F('boolean', 'Group Payments'),
    currency_id: F('many2one', 'Currency', { relation: 'res.currency' }),
    journal_id: F('many2one', 'Journal', { relation: 'account.journal', required: true, domain: "[('type', 'in', ('bank', 'cash'))]" }),
    partner_id: F('many2one', 'Customer/Vendor', { relation: 'res.partner', readonly: true }),
    company_id: F('many2one', 'Company', { relation: 'res.company', readonly: true }),
    payment_type: F('selection', 'Payment Type', { selection: [['outbound', 'Send Money'], ['inbound', 'Receive Money']] }),
    partner_type: F('selection', 'Partner Type', { selection: [['customer', 'Customer'], ['supplier', 'Vendor']] }),
    line_ids: F('many2many', 'Journal items', { relation: 'account.move.line' }),
    payment_difference: F('monetary', 'Payment Difference', { readonly: true, currency_field: 'currency_id' }),
    payment_difference_handling: F('selection', 'Payment Difference Handling', { selection: [['open', 'Keep open'], ['reconcile', 'Mark as fully paid']] }),
    writeoff_account_id: F('many2one', 'Difference Account', { relation: 'account.account', domain: "[('deprecated', '=', False)]" }),
    writeoff_label: F('char', 'Journal Item Label'),
    can_edit_wizard: F('boolean', 'Can Edit Wizard'),
  },
  views: {},
};
paymentRegister.views.form = {
  name: 'account.payment.register.form',
  view_id: false,
  fields: paymentRegister.fields,
  arch: `<form string="Register Payment">
    ${fld('line_ids', 'invisible="1"', { invisible: true })}
    ${fld('can_edit_wizard', 'invisible="1"', { invisible: true })}
    ${fld('payment_type', 'invisible="1"', { invisible: true })}
    ${fld('partner_type', 'invisible="1"', { invisible: true })}
    ${fld('company_id', 'invisible="1"', { invisible: true })}
    ${fld('partner_id', 'invisible="1"', { invisible: true })}
    <group>
      <group name="group1">
        ${fld('journal_id', 'widget="selection"', { required: true })}
      </group>
      <group name="group2">
        ${fld('amount', 'on_change="1"')}
        ${fld('currency_id', 'on_change="1"', { required: true })}
        ${fld('payment_date', 'on_change="1"', { required: true })}
        ${fld('communication')}
      </group>
      <group name="group3" modifiers="${esc({ invisible: [['payment_difference', '=', 0]] })}">
        ${fld('payment_difference', '', { readonly: true })}
        ${fld('payment_difference_handling', 'widget="radio"')}
        ${fld('writeoff_account_id', 'string="Post Difference In"', { invisible: [['payment_difference_handling', '=', 'open']], required: [['payment_difference_handling', '=', 'reconcile']] })}
        ${fld('writeoff_label', 'string="Label"', { invisible: [['payment_difference_handling', '=', 'open']], required: [['payment_difference_handling', '=', 'reconcile']] })}
      </group>
    </group>
    <footer>
      <button string="Create Payment" name="action_create_payments" type="object" class="oe_highlight"/>
      <button string="Cancel" class="btn btn-secondary" special="cancel"/>
    </footer>
  </form>`,
};

const moveReversal = {
  count: 0,
  fields: {
    move_ids: F('many2many', 'Move', { relation: 'account.move' }),
    date_mode: F('selection', 'Reversal Date', { selection: [['custom', 'Specific'], ['entry', 'Journal Entry Date']] }),
    date: F('date', 'Reversal date'),
    reason: F('char', 'Reason'),
    refund_method: F('selection', 'Credit Method', { selection: [['refund', 'Partial Refund'], ['cancel', 'Full Refund'], ['modify', 'Full refund and new draft invoice']] }),
    journal_id: F('many2one', 'Use Specific Journal', { relation: 'account.journal' }),
    move_type: F('char', 'Move Type'),
    residual: F('monetary', 'Residual', { readonly: true }),
  },
  views: {},
};
moveReversal.views.form = {
  name: 'account.move.reversal.form',
  view_id: false,
  fields: moveReversal.fields,
  arch: `<form string="Reverse Journal Entry">
    ${fld('move_ids', 'invisible="1"', { invisible: true })}
    ${fld('move_type', 'invisible="1"', { invisible: true })}
    ${fld('residual', 'invisible="1"', { invisible: true })}
    <group>
      <group>
        ${fld('refund_method', 'widget="radio"', { invisible: [['move_type', '=', 'entry']] })}
      </group>
      <group>
        ${fld('reason')}
        ${fld('date_mode', '', { invisible: [['move_type', '!=', 'entry']] })}
        ${fld('date', '', { required: true })}
        ${fld('journal_id')}
      </group>
    </group>
    <footer>
      <button string="Reverse" name="reverse_moves" type="object" class="btn-primary"/>
      <button string="Cancel" class="btn-secondary" special="cancel"/>
    </footer>
  </form>`,
};

module.exports = { 'account.payment.register': paymentRegister, 'account.move.reversal': moveReversal };
