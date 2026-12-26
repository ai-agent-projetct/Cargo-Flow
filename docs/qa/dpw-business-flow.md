# Event Logistics ERP: business flow, roles and checks

`backend/scripts/e2e-dpw-journey.js` walks through everything below against a running backend, each step signed in with the role that does it. It removes what it creates and sends e-mail only to a mail server inside the script.

## The flow

| Step | Where | Who |
|---|---|---|
| 1 Customer registration | Contacts | Sales Executive |
| 2 Onboarding | Contact: send the onboarding form, or the customer portal | Sales Executive, customer |
| 3 Lead | Prospects, Leads | Sales Executive |
| 4 Opportunity | Lead > Create Opportunity | Sales Executive |
| 5 Rate procurement | Opportunity or Quote > Rate Request; the vendor answers by link or in the portal; Renegotiate, Use This Rate | Pricing Executive, vendor |
| 5 Pricing approval | Opportunity or Quote > Approve Pricing / Reject Pricing | Pricing Manager |
| 6 Quotation | Opportunity > Create Quote; costs come from the chosen rate | Sales Executive |
| 7 Approval, publish, decision | Quote > Send for Approval, Approve, Publish; the customer accepts or rejects in the portal | Sales Manager, customer |
| 8 House shipment | Quote > Convert To Shipment | Operations Executive |
| 9 Consolidation | House > Create Master Shipment | Operations Manager |
| 10 Carrier booking | Master shipment | Operations Executive |
| 11 Documents, customs | House and master shipment | Documentation Executive, Customs Executive |
| 12 Milestones | House > Fetch Milestones | Operations Executive |
| 13 Vendor billing | Cost charges > Vendor Bill Request; approval makes the bill | Finance Executive, vendor, Finance Manager |
| 14 Customer billing | Revenue charges > Create Invoice | Finance Executive |
| 15 Reconciliation | House, master or service job > Reconciliation; Operations > Reporting > Job Reconciliation | Finance Manager |
| 16 Closure | Change Status > Job Closed lists the open points and asks for a reason, which is logged | Operations Manager |
| 17 Reporting | Dashboards, reports; Administration > Audit Log | Management, Auditor |

The example of the test (exhibition equipment, Dubai to Singapore) costs 2,250 and sells for 3,100: profit 850, margin 27.42 % of sales.

Re-export: a confirmed import job has "Generate ReExport Shipment"; the new job starts where the import ended and both jobs link to each other.

## Roles

Administration > Access Rights > Manage groups, category "Role". A user may hold a role together with any other group; the rights add up. The rights of each role are in `backend/src/config/seedData/accessControl.js` and can be changed in the access matrix.

- Only a super administrator gives full access or changes the access matrix. A Company Admin manages the users of the own company.
- A Vendor or Customer Portal User must be linked to a contact in the same dialog. The login sees only that contact's documents, never costs or margins.
- Quote approval, pricing approval, financial approval and job closure are rights of their own.

## Advanced features

`backend/scripts/e2e-dpw-plus.js` checks these against a running backend, with its own companies, mail server and partner systems. It removes what it creates.

| Area | What it does | Where |
|---|---|---|
| Workflow bar | Opportunity, quote, booking, master, invoice and vendor bill of the same job, each one click away | Top of each document |
| Pending actions | Overdue and coming activities, approvals, accepted quotes without a shipment, houses without a master, unbilled jobs | Dashboard > Pending Actions |
| Milestone alerts | Rules for late milestones; an activity for the person in charge, by e-mail too when switched on | Operations > Milestone Alerts |
| Scheduled reports | A report by e-mail every day, week or month | Administration |
| Air waybills | House and master waybills, stock with check digit, FWB and FHL messages, special handling codes, CASS check | Operations > Air Waybills |
| Rates | Weight bands with a minimum, charges per carrier, road rates by kilometre, stop, waiting and border | Administration > Tariff; Quote |
| Jobs | Transit legs, sharing with another branch, milestones kept in step between house and master, prepaid or collect per charge, CFS rent and delivery, loading plan | House and master shipment |
| Dangerous goods | Several classes per container or package, on every transport paper | House shipment > packages |
| Finance | Work in progress, year-end exchange transfer with reversal, cash flow, reports in another currency, operations against accounting, inter-branch entries, credit limit and days | Accounting |
| Countries | GST with GSTR-1 and GSTR-3B, withholding tax, Schedule III; e-invoice files for India, Saudi Arabia, Malaysia, Colombia, Peru, the Philippines, Mexico, Brazil and Chile | Accounting |
| Portal | Booking requests, documents and emissions for customers; vendors can save rates and send them later | Customer and vendor portal |
| Links | API keys, webhooks, carriers, transport and warehouse systems, FIATA bill of lading, reading of vendor invoices and packing lists | Administration > Integrations |
| Security and privacy | Automatic checks, a list of controls, export and removal of personal data | Administration > Security and Privacy |

Switched off until you choose them (Administration > Advanced Features): late alerts by e-mail, work in progress accounting, supporting paper before a vendor bill is posted, and a posted invoice before a re-export.

Completing a job that has no charges or no invoice asks for a reason. A closed job is reopened only with "Reopen Closed Job", which asks for a reason and needs a right of its own.

The branch and year choosers at the top narrow the lists. They do not limit what a user may see; access rights do that.

## Needs something from outside

- Live CargoesFlow tracking needs an API account.
- E-mail needs a working mail server (Settings > Outgoing Mail Servers).
- Card payments need a merchant account; the INTTRA schedule feed needs a subscription.
- E-invoices are made and checked here. Clearance by a tax office needs the company's certificate or an approved provider.
- Electronic air waybills need an account with a cargo community system. Carrier booking, FIATA and transport or warehouse links need an account with each party; until then the message is given as a file.
- Reading scanned PDF files needs an API key of an AI provider. Text files and spreadsheets are read without it.
- Withholding rates and GST settings are starting values. An accountant must confirm them.
- Online payment in the portal is not included: it needs a payment provider.
- The bank block on invoices shows the bank account of the company's bank journal in the invoice currency. Until one is entered (Accounting > Journals), the block is empty.
