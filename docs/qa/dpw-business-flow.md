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

## Needs something from outside

- Live CargoesFlow tracking needs an API account.
- E-mail needs a working mail server (Settings > Outgoing Mail Servers).
- Card payments need a merchant account; the INTTRA schedule feed needs a subscription.
