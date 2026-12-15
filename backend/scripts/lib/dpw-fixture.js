// Fixtures shared by the DP World accounting tests: the working company, its
// currency, its accounts by kind, and 15% sale / purchase taxes made for the
// run (removed with the run's other rows), so the expected totals do not
// depend on the instance's own tax rates.
const id = (v) => (Array.isArray(v) ? v[0] : v);

module.exports = async (call) => {
  const d = await call('account.move', 'default_get', [['company_id']], { context: { default_move_type: 'out_invoice' } });
  const cid = id(d.company_id);
  const [co] = await call('res.company', 'read', [[cid], ['currency_id']]);
  const first = async (domain) => id(((await call('account.account', 'search_read', [], { domain: [['company_id', '=', cid], ['deprecated', '=', false], ...domain], fields: ['code'], limit: 1, order: 'code asc' })).records[0] || {}).id);
  const acc = {
    receivable: await first([['internal_type', '=', 'receivable']]),
    payable: await first([['internal_type', '=', 'payable']]),
    income: await first([['internal_group', '=', 'income'], ['internal_type', '=', 'other']]),
    expense: await first([['internal_group', '=', 'expense'], ['internal_type', '=', 'other']]),
    liability: await first([['internal_group', '=', 'liability'], ['internal_type', '=', 'other']]),
  };
  const tax = async (use) => {
    const [base] = (await call('account.tax', 'search_read', [], { domain: [['company_id', '=', cid], ['type_tax_use', '=', use], ['amount', '>', 0]], fields: ['tax_group_id', 'country_id'], limit: 1 })).records;
    const rep = (await call('account.tax.repartition.line', 'search_read', [], { domain: [['invoice_tax_id', '=', base.id], ['repartition_type', '=', 'tax']], fields: ['account_id'], limit: 1 })).records[0];
    const lines = () => [
      [0, 0, { repartition_type: 'base', factor_percent: 100, company_id: cid }],
      [0, 0, { repartition_type: 'tax', factor_percent: 100, account_id: rep ? id(rep.account_id) : false, company_id: cid }],
    ];
    return call('account.tax', 'create', [{
      name: `E2E ${use} 15%`, type_tax_use: use, amount_type: 'percent', amount: 15, company_id: cid, tax_group_id: id(base.tax_group_id), country_id: id(base.country_id),
      invoice_repartition_line_ids: lines(), refund_repartition_line_ids: lines(),
    }]);
  };
  return { cid, cur: id(co.currency_id), acc, saleTax: await tax('sale'), buyTax: await tax('purchase') };
};
