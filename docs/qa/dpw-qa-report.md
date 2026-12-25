# CargoFlo clone – freight forwarding QA report

Run 2026-12-25 20:36 on the CargoFlo Event Logistics clone (CargoFlo › Event Logistics ERP), working company 16.

**Method.** Each scenario is entered as an operator would, through the same server calls the screens make (`scripts/qa-dpw-scenarios.js`). Scenarios 1, 4 and 15 were also driven on screen (see "On-screen walkthrough"). Where a button is missing, the operator workaround is used so the rest of the lifecycle is still tested, and the gap is logged.

**Test data.** Every record name starts with `E2E-QA-` and is kept. VAT rule used: international transport and directly linked services are zero-rated (VAT 0%); domestic transport, customs clearance and local services are standard-rated (VAT 5%). Rates: 1 AED = 0.272 USD, 1 EUR = 1.075 USD (company 16 rates).

**Result.** 24 scenarios, 1281/1281 checks passed: 24 PASS, 0 PARTIAL, 0 FAIL. 0 distinct defects.

## Summary

| # | Scenario | Status | Checks passed | Defects |
|---|---|---|---|---|
| 1 | Sea – FCL export | **PASS** | 51/51 | — |
| 2 | Sea – FCL import | **PASS** | 46/46 | — |
| 3 | Sea – LCL / consolidation | **PASS** | 92/92 | — |
| 4 | Air – export (MAWB + HAWB) | **PASS** | 53/53 | — |
| 5 | Air – import | **PASS** | 49/49 | — |
| 6 | Road – FTL domestic | **PASS** | 41/41 | — |
| 7 | Road – LTL / groupage | **PASS** | 80/80 | — |
| 8 | Road – cross-border UAE → KSA | **PASS** | 44/44 | — |
| 9 | Road + Sea (truck to port, then ocean) | **PASS** | 46/46 | — |
| 10 | Sea + Road (ocean, then truck delivery) | **PASS** | 46/46 | — |
| 11 | Road + Air | **PASS** | 49/49 | — |
| 12 | Air + Road | **PASS** | 49/49 | — |
| 13 | Sea + Air (sea-air via Dubai) | **PASS** | 49/49 | — |
| 14 | Road + Sea + Road (door to door) | **PASS** | 47/47 | — |
| 15 | Road → Sea → Road → Air (one job) | **PASS** | 49/49 | — |
| 16 | Road → Air → Sea → Road (one job) | **PASS** | 50/50 | — |
| 17 | Multimodal with transshipment and carrier change | **PASS** | 47/47 | — |
| 18 | Dangerous goods in each mode | **PASS** | 127/127 | — |
| 19 | Reefer / temperature-controlled cargo | **PASS** | 47/47 | — |
| 20 | Oversized / out-of-gauge cargo | **PASS** | 44/44 | — |
| 21 | Split shipment (one booking, partial deliveries) | **PASS** | 75/75 | — |
| 22 | Multi-currency billing (AED, USD, EUR) | **PASS** | 47/47 | — |
| 23 | Cancelled or amended booking mid-transit | **PASS** | 43/43 | — |
| 24 | Missing or wrong data (validations) | **PASS** | 10/10 | — |

## Top issues to fix first


## All defects

| ID | Severity | Screen | Defect | Scenarios | Steps to reproduce |
|---|---|---|---|---|---|

## Missing features

- Carrier data from CargoesFlow (CargoFlo's tracking platform): Submit / Sync to CargoesFlow need CargoFlo's CargoesFlow API access and credentials, which this server does not have. They say so when clicked. Fetch Milestones builds the milestones from the job's route legs (and master to houses), and Track opens the job's CargoesFlow link when one is set.
- Sending e-mail (documents, Opportunity Detail Report) needs the SMTP settings (SMTP_HOST / SMTP_USER / SMTP_PASS); until they are set those buttons say so.
- E-mail (onboarding forms, vendor bill links, pro forma invoices, job cost sheets) needs a working Outgoing Mail Server record or SMTP settings; without one the buttons say so. Import Schedules reads a spreadsheet: the INTTRA schedule feed needs an INTTRA account.
- Print layouts render with the Stimulsoft engine in trial mode (watermark) until a Stimulsoft license key (STIMULSOFT_LICENSE_KEY) is set.
- Not on the instance either, so not cloned: warehousing operations and fleet management (only the Warehouse/Depot and truck masters exist there), EDI e-invoicing, online card payments, Azure Key Vault, incoming mail fetching.
- Buttons the instance itself hides (invisible): Rate Request, Send for Pricing Approval, Rate Request Summary, Generate ReExport Shipment.
- Python "Auto Action Code" on ETL templates runs on the instance's server; the clone imports the data without it.

## On-screen walkthrough (scenarios 1, 4 and 15)

Driven in the built frontend (http://localhost:3200 › Event Logistics ERP) as an operator, keying through the real widgets (dropdown search, pick, Save, tabs, smart buttons).

### What happened, in order

1. **Quotes › Create (S1).** The form opened with no status highlighted and no input for Quotation Number, Customer, Date or Transport Mode. Only Sales Agent, Company, Tags, Pricing Team and Transit Days could be typed. A quote could not be keyed at all. Cause: new records got no default status, and the view locks Customer outside Draft. **Fixed during the run** (UI-03).
2. **House Shipment › Create (S1).** Typing "Sea" in Transport Mode returned "No records". The server log showed the search crashing ("Internal error in the clone service"): it filtered on a `display_name` column that 16 tables do not have. Hit: Transport Mode, Shipment Type, Cargo Type, Service Mode, Container Type, Event Type, Vessel, Commodity, House / Master Shipment pickers. **Fixed during the run** (UI-01).
3. **Origin Port / Destination Port** stayed empty ("No records") after picking Origin and Destination, for two reasons. The country the port list filters on was never filled when a location was picked. The form also sent many2one values as `[id, name]` in dropdown filters, where Odoo sends the id. **Both fixed during the run** (UI-02).
4. **Save** failed with "The following fields are invalid: Import Type". The required field is hidden on export jobs and had no default. Company, Sales Agent and Responsible also started empty. **Fixed during the run** (UI-03): the instance's own new-record defaults (status, company, user, Import Type, units...) were read with `default_get` and loaded. After the fix, S1 house #53 saved in status **Created**, with Company, Sales Agent and Responsible prefilled.
5. **Booking Ref / Nomination No** shows "New" after saving: no job number is generated (QA H_NUM; fixed since).
6. **Packages tab** shows only "Delete All Packages": no container or package list and no "Add a line". Cargo cannot be entered on screen. Cause: the lists are hidden unless Packaging Mode is set, and the clone never computes it from the cargo type (UI-04; fixed since).
7. **Routing tab** shows "0 line(s)" (S15 house #33: "4 line(s)") as plain text. Legs cannot be viewed, added or edited. Cause: the extracted form has no inline list for Routing, and the clone does not fall back to the leg model's own list view (UI-05; fixed since). The same applies to other one-to-many tabs without an inline list.
8. **S15 house #33, header:** Gross Weight, Volume, Chargeable and Estimated Margin all read 0.00 although Auto Update Weight & Volume is on (QA H_WT / H_ROLL). In the Customer / Shipper / Consignee block, the shipper value sits under the Consignee header and the consignee one column further right (UI-07).
9. **S15 smart buttons** read "0 Revenue Charges · 0 Cost Charges · 0 Documents" although the job has 4 revenue and 4 cost charges and 2 posted invoices (UI-06). Clicking Revenue Charges does open the 4 charges, marked "Fully Invoice". The list then shows the Settings app menu instead of Operations (UI-08).
10. **S4 master #3 (air consol):** "0 Houses" although the S4 house is attached. Master Shipment Number is empty and no MAWB is shown. Attach Houses and View Profitability buttons are present, but Attach Houses is not implemented (QA MS_ATTACH / MS_ROLL / MAWB).
11. **Quotes list:** every E2E-QA quote shows Estimated Revenue / Cost / Profit 0.00, and the Status column is blank even for accepted quotes (QA Q_TOT; UI-09).
12. **New house form at 1024 px width:** the Customer, Shipper and Consignee inputs are squeezed to about 20 px (UI-07).

### Defects found on screen

| ID | Severity | Screen | Defect | Status |
|---|---|---|---|---|
| UI-01 | Critical | Every dropdown on Transport Mode, Shipment Type, Cargo Type, Service Mode, Container Type, Event Type, Vessel... | Typing in the dropdown crashed the search (unknown column `display_name`) | Fixed in this run (`orm.js` nameSearch) |
| UI-02 | Critical | House Shipment › Origin Port / Destination Port | Port dropdowns always empty: country not filled from the location, and `[id, name]` sent in dropdown filters | Fixed in this run (`dpw.js` onchange, `orm.js` domain) |
| UI-03 | Critical | Quotes / House / Master / Opportunity › Create | No new-record defaults: quote fully locked, export house cannot be saved (hidden required Import Type), company / user empty | Fixed in this run (`dpw-defaults.json` from the instance) |
| UI-04 | Critical | House Shipment › Packages | Container / package lists hidden (Packaging Mode never computed), cargo cannot be entered | Fixed (Packaging Mode follows the cargo type; container and package lists show) |
| UI-05 | Critical | House Shipment › Routing (and other tabs without an inline list) | Legs show as "N line(s)" text only, cannot be added or opened | Fixed (tabs use the line model's own list view) |
| UI-06 | Medium | House / Master smart buttons | Revenue Charges, Cost Charges, Houses, Documents counters show 0 | Fixed (computes load at start-up; master house-charge counters; document lines created per document type as on the instance; "$0 (0)" for jobs without charges) |
| UI-07 | Low | House Shipment form | Party block misaligned and inputs squeezed at 1024 px | Fixed (nested groups honour `colspan`) |
| UI-08 | Low | Smart button › charge list | Opens under the Settings app menu, losing the Operations breadcrumb | Fixed (stays in the app it came from; breadcrumbs list › record › opened screen) |
| UI-09 | Medium | Quotes list | Status column blank for every quote | Fixed (Status = `quote_rate_request_state`, kept in step with the quote state as on the instance) |
| UI-10 | Low | Origin / Destination dropdowns | Locations cannot be found by UN/LOCODE (AEDXB); three "Dubai" entries look alike | Fixed: archived records are now left out of every search, list and dropdown (Odoo `active_test`), so "Dubai" returns the same 2 locations as the instance. Search by code returns nothing on the instance either (checked live) |
| UI-11 | High | Every form › chatter | Only "Log note" and the change log: no Send message, Schedule activity, attachments or followers | Fixed: Send message (e-mailed to followers when SMTP is set), Log note, Schedule activity with the instance's activity types and their default delays (Quote Approval on quotes only), Mark Done with feedback (logged in the chatter), Edit, Cancel, attachments (upload, download, delete), Follow / Unfollow and the followers list; the creator and every poster follow the document |
| UI-12 | High | House Shipment › create | A house refused for an invalid line (negative weight, leg without locations, charge without customer) was still saved, without its lines (5 such houses found) | Fixed: a refused create leaves nothing behind (`orm.js`); the QA harness now checks it |
| UI-13 | Medium | House › Documents list | Upload / Preview cells blank; report names shown as ids | Fixed: Upload (inbound lines), eye Preview printing the line's layout (outbound lines), report names (`print.js`) |
| UI-14 | Medium | House list | "List Containers Count" / "Truck Count" columns always 0 and not clickable | Fixed: counted as on the instance (packages with a container number; transport lines) and open the Containers / Trucks pop-up lists |
| UI-15 | Medium | Many lists | Widgets drawn as plain values: drag handle, progress bar, HH:MM durations, "In N days" deadlines, user avatars, per-row hidden cells | Fixed (`views.jsx` list cells) |
| UI-16 | Medium | Customer invoice › Invoice Lines | No "Add a section" / "Add a note"; section and note lines drawn as product lines | Fixed: the tree's own create controls, section / note rows span the line (totals unchanged) |
| UI-17 | Low | Invoices list, Journal form | Activity column blank; "many2many_checkboxes" drawn as tags | Fixed (next activity coloured by state; checkbox list) |
| UI-18 | Medium | House form | Country (and other company-related fields) empty | Fixed: stored related fields are kept in step on every save, and 19,147 empty values were filled from their source |
| UI-19 | Medium | Quote / supplementary quote / air house / quote charge line | The instance's save checks were missing: supplementary confirm, "Payment Terms" (PP/CC) prompt on air, "Invalid Rate" on a negative rate, zero-rate confirm | Fixed: same messages, asked before the save |
| UI-20 | Low | Charge lines, invoices | No ⚠ "Amount is Zero, Note kindly recheck." next to zero amounts; no "Save & New" in line dialogs | Fixed |
| UI-21 | Medium | Contact form › save | A second contact with the same name and e-mail was saved without the instance's duplicate warning | Fixed: `check_duplicate` and the warning confirm |
| UI-22 | High | House / master / service job › Revenue and Cost charges lists | Control buttons missing: Fetch From Quote, Fetch Tariff (Buy / Sell / Charge-Master), Download / Upload Charges (Excel), Vendor Bill Request | Fixed: the instance's buttons and context; Excel round-trips; a charge already requested for a vendor bill is refused |
| UI-23 | Medium | Charges booked from a quote | `quote_line_id` was never set, so Fetch From Quote could not tell which quote lines a job already had | Fixed for new jobs; 1,215 existing charges linked to their quote line |
| UI-24 | Medium | Sell / Buy Tariff › Add charges | Failed: the charge type and measurement basis were read from the variant instead of the product template | Fixed (301 charges added, each with its basis) |
| UI-25 | High | Every form › Action menu | No Duplicate or Archive / Unarchive; Delete shown on the 76 forms where the instance has `delete="false"`; Edit / Create shown where the arch turns them off | Fixed: ⚙ Action menu as on the instance (Archive only when the form has `active`) |
| UI-26 | High | Every list › Action menu (rows selected) | Only server actions: no Export, Archive, Unarchive or Delete | Fixed: Export dialog (fields, XLSX / CSV), Archive / Unarchive on models with `active`, Delete unless the list arch forbids it |
| UI-27 | High | Lists of House Shipments, Organizations, Shipment Analysis, Invoice Analysis... | Only the list view existed; the instance opens some of these as kanban, pivot, graph or calendar | Fixed: kanban, calendar, pivot and graph views drawn from the instance's own view definitions, with the view switcher (`multiview.jsx`). The activity view is still missing |
| UI-28 | Medium | Every list › search bar | No Favorites (save current search, default, shared) | Fixed (`filters.js`) |
| UI-29 | High | Invoice / bill › journal items | Lines of a posted entry could be re-priced or deleted, leaving the ledger out of balance; two invoices were affected and repaired | Fixed: refused with the instance's messages (`accounting.js`) |
| UI-30 | High | House › delete a charge | Deleting a charge also deleted its line on the customer invoice, posted ones included (the cause of UI-29) | Fixed (`orm.js`): refused when the invoice is posted, otherwise the invoice line stays and only loses its link |
| UI-31 | Medium | Organizations | Grouping contacts (by Party Types, Country...) returned nothing or an error; Favorites refused | Fixed (`orm.js`, `filters.js`) |
| UI-32 | Medium | Organizations | Deleted (archived) contacts stayed in lists and dropdowns; party types showed as ids in group headings | Fixed (`partner.js`, `orm.js`, `multiview.jsx`) |

### Re-check on screen, 2026-12-17

Driven again in the rebuilt frontend (localhost:3200, 1366 × 800) after the fixes above:

- House SEA-SGP-2026-00135-00163: smart buttons read "$3k (4) Revenue Charges", "$2k (3) Cost Charges", "17 Documents"; weights 16,000 kg / 70 m³; Customer / Shipper / Consignee in three equal columns; Packages tab lists the 40HC container; Routing tab lists both legs; Shipment Revenue Summary shows the instance's table (Expected / Invoiced-Billed / Due, coloured rows).
- Revenue Charges smart button opens the 4 charges under the Operations menu with breadcrumbs "House Shipment / SEA-SGP-2026-00135-00163 / House Shipment Revenue Charge Lines"; the record crumb returns to the job.
- Master ROA-D-LTL-M-2026-00015: "$359.04 (2) House Revenue Charges", "$299.2 (2) House Cost Charges", "2 Houses", "12 Documents".
- Quotes list: Status filled (Draft / Accepted), estimated revenue / cost / profit filled, Tags column shows tag names (blank when none) instead of "0 records".
- Found and fixed during the re-check: record names in form breadcrumbs (was "#id"), raw HTML tables in forms losing their text, Quote › Duplicate (CargoFlo quotations) dropping the charge lines.

### Redesign, 2026-12-26

The whole frontend was restyled on Astryx's design tokens (colour roles, radii, elevation, easing) through `tailwind.config.js` and `src/index.css`: new shell, ERP app bar and launcher, sign-in page, dark theme and phone menu. Screens, menus and flows are unchanged. Astryx's React components are not used: they need React 19, the app is on React 18 / CRA 5.

## Setup

- Working company CARGOFLO EVENT LOGISTICS FZE (id 16), currency USD
- Exchange rates (company 16): 1 AED = 0.272 USD, 1 EUR = 1.075 USD
- Role user e2e-qa-ops@cargoflo.test in group "Operations / Operation Manager"
- Role user e2e-qa-billing@cargoflo.test in group "Invoicing / Billing"
- Role user e2e-qa-sales@cargoflo.test in group "Sales & CRM / Salesman"

| Check | Expected | Actual | Result |
|---|---|---|---|
| Customers and vendors created in Contacts and found again | 24 parties | 24 parties, e.g. E2E-QA-Gulf Trading LLC | PASS |
| Real CargoFlo taxes available | found | found | PASS |
| Real CargoFlo charge products available | found | found | PASS |

## Scenario details

### 1. Sea – FCL export — PASS

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Mumbai Imports Pvt Ltd; SEA EXP FCL, D2P, CFR.
- Legs: 1. pickup ROA AEDXB→AEJEA (truck DXB-K-48213); 2. main_carriage SEA AEJEA→INNSA (Maersk Line 612W).
- Cargo: 2 x 40HC, 24000 kg, 110 m3 → expected 24000 kg, 110 m3, 4 TEU.
- Revenue: Main Carriage 2 x 1800 USD (VAT 0%); Pickup 1 x 1500 AED (VAT 0%); Documentation 1 x 150 USD (VAT 0%); Customs Clearance 1 x 350 AED (VAT 5%).
- Cost: Main Carriage 2 x 1350 USD from E2E-QA-Ocean Line LLC; Pickup 1 x 1100 AED from E2E-QA-Trucking LLC; Customs Clearance 1 x 200 AED from E2E-QA-Customs Broker LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; ROA AEDXB→AEJEA / SEA AEJEA→INNSA
2. Enquiry logged as opportunity 442
3. Quote saved: SGP-2026-00392 — 2 legs, 4 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 610 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 2 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Print Packing list: "Packing List" printed, 3 KB PDF
11. Print Leg documents for multimodal legs (FCR / through B/L): "FCR / Multimodal Transport Document" printed, 5 KB PDF
12. Customs: 1 declaration(s) recorded (Export declaration)
13. 4 revenue and 3 cost charges came from the quote on conversion
14. Milestones recorded leg by leg: BKNGCONFM → CNPKUPTK → DPRORG → ARVDEST → CRGDLV
15. Workaround: status set with Change Status to completed
16. Invoices posted: INV/2026/00769 USD 3750; INV/2026/00770 AED 1867.5
17. Customer paid invoice INV/2026/00769 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Defaults | New crm.prospect.opportunity prefills company / responsible / sales agent | prefilled | prefilled | PASS |
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Defaults | New shipment.quote prefills company / responsible / sales agent | prefilled | prefilled | PASS |
| Defaults | New shipment.quote starts in its first status (draft) | draft | draft | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00392 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 4253.2 / 3053.6 / 1199.6 | 4253.2 / 3053.6 / 1199.6 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2 | 1,2 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 610 | PASS |
| Defaults | New freight.house.shipment prefills company / responsible / sales agent | prefilled | prefilled | PASS |
| Defaults | New freight.house.shipment starts in its first status (created) | created | created | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00392-00437 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | pickup:ROA AEDXB-AEJEA \| main_carriage:SEA AEJEA-INNSA | pickup:[ROA] Road Freight Dubai, UAE-Jebel Ali \| main_carriage:[SEA] Sea Freight Jebel Ali-Jawaharlal N | PASS |
| Legs | Leg numbers 1..n | 1,2 | 1,2 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 24000 kg / 110 m3 | 24000 kg / 110 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 4 | 4 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L) prints as PDF | PDF from the instance template | "FCR / Multimodal Transport Document" printed, 5 KB PDF | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-1-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 4 revenue / 3 cost | 4 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 4253.2 / 3053.6 / 1199.6 | 4253.2 / 3053.6 / 1199.6 | PASS |
| Milestones | All milestones stored on the job | 5 | 5 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones (from the route legs) | milestones built | 3 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (USD, AED) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00769 (USD) untaxed / VAT / total | 3750 / 0 / 3750 | 3750 / 0 / 3750 | PASS |
| Invoice | Invoice INV/2026/00770 (AED) untaxed / VAT / total | 1850 / 17.5 / 1867.5 | 1850 / 17.5 / 1867.5 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 4257.96 | 4257.96 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 3750, 500001 Cr 150, 500001 Cr 3600; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 3071.28 | 3071.28 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 2700, 400001 Dr 2700; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 1199.6 | 1199.6 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 3750 (paid invoice, ex VAT) | 3750 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",444,944897.59,708596.84,236300.75,615313.29,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_i | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** none

### 2. Sea – FCL import — PASS

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Hamburg Exports GmbH, consignee E2E-QA-Gulf Trading LLC; SEA IMP FCL, P2D, FOB.
- Legs: 1. main_carriage SEA DEHAM→AEJEA (Maersk Line 614E); 2. delivery ROA AEJEA→AEDXB (truck DXB-K-11029).
- Cargo: 1 x 20GP, 18000 kg, 28 m3 → expected 18000 kg, 28 m3, 1 TEU.
- Revenue: Main Carriage 1 x 2100 USD (VAT 0%); Delivery 1 x 900 AED (VAT 0%); Customs Clearance 1 x 450 AED (VAT 5%); Others 1 x 600 AED (VAT 5%).
- Cost: Main Carriage 1 x 1700 USD from E2E-QA-Ocean Line LLC; Delivery 1 x 650 AED from E2E-QA-Trucking LLC; Customs Clearance 1 x 250 AED from E2E-QA-Customs Broker LLC; Others 1 x 480 AED from E2E-QA-Ocean Line LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; SEA DEHAM→AEJEA / ROA AEJEA→AEDXB
2. Enquiry logged as opportunity 443
3. Quote saved: SGP-2026-00393 — 2 legs, 4 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 611 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 2 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Print Packing list: "Packing List" printed, 3 KB PDF
11. Print Leg documents for multimodal legs (FCR / through B/L): "FCR / Multimodal Transport Document" printed, 5 KB PDF
12. Customs: 1 declaration(s) recorded (Import declaration (bill of entry))
13. 4 revenue and 4 cost charges came from the quote on conversion
14. Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → DSGVS → CUSREL → CRGDLV
15. Workaround: status set with Change Status to completed
16. Invoices posted: INV/2026/00771 USD 2100; INV/2026/00772 AED 2002.5
17. Customer paid invoice INV/2026/00771 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00393 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 2630.4 / 2075.36 / 555.04 | 2630.4 / 2075.36 / 555.04 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2 | 1,2 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 611 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00393-00438 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:SEA DEHAM-AEJEA \| delivery:ROA AEJEA-AEDXB | main_carriage:[SEA] Sea Freight Hamburg-Jebel Ali \| delivery:[ROA] Road Freight Jebel Ali-Dubai, UAE | PASS |
| Legs | Leg numbers 1..n | 1,2 | 1,2 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 18000 kg / 28 m3 | 18000 kg / 28 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 1 | 1 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L) prints as PDF | PDF from the instance template | "FCR / Multimodal Transport Document" printed, 5 KB PDF | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-2-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 4 revenue / 4 cost | 4 / 4 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 2630.4 / 2075.36 / 555.04 | 2630.4 / 2075.36 / 555.04 | PASS |
| Milestones | All milestones stored on the job | 6 | 6 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones (from the route legs) | milestones built | 4 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (USD, AED) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00771 (USD) untaxed / VAT / total | 2100 / 0 / 2100 | 2100 / 0 / 2100 | PASS |
| Invoice | Invoice INV/2026/00772 (AED) untaxed / VAT / total | 1950 / 52.5 / 2002.5 | 1950 / 52.5 / 2002.5 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 2644.68 | 2644.68 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 2100, 500001 Cr 2100; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 4 bill(s) | 4 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 2094.13 | 2094.13 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 1700, 400001 Dr 1700; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 555.04 | 555.04 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 2100 (paid invoice, ex VAT) | 2100 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",445,947527.99,710672.2,236855.79,619063.29,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_id | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** none

### 3. Sea – LCL / consolidation — PASS

**Test data**

- House 1: Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Singapore Distributors Pte Ltd; SEA EXP LCL, P2P, CFR.
- House 1: Legs: 1. main_carriage SEA AEJEA→SGSIN (Maersk Line 616E).
- House 1: Cargo: 10 pcs 120x100x150 cm, 4500 kg → expected 4500 kg, 18 m3, volumetric 3000 kg, chargeable 4500 kg, W/M 18.
- House 1: Revenue: Main Carriage 18 x 45 USD (VAT 0%); Documentation 1 x 75 USD (VAT 0%).
- House 1: Cost: Warehousing / Storage 18 x 8 USD from E2E-QA-CFS Warehouse LLC.
- House 2: Customer E2E-QA-Desert Retail FZE; shipper E2E-QA-Desert Retail FZE, consignee E2E-QA-Singapore Distributors Pte Ltd; SEA EXP LCL, P2P, CFR.
- House 2: Legs: 1. main_carriage SEA AEJEA→SGSIN (Maersk Line 616E).
- House 2: Cargo: 6 pcs 120x80x120 cm, 2000 kg → expected 2000 kg, 6.912 m3, volumetric 1152 kg, chargeable 2000 kg, W/M 6.912.
- House 2: Revenue: Main Carriage 6.91 x 45 USD (VAT 0%); Documentation 1 x 75 USD (VAT 0%).
- House 2: Cost: Warehousing / Storage 6.91 x 8 USD from E2E-QA-CFS Warehouse LLC.
- Master cost: Main Carriage 1 x 1600 USD from E2E-QA-Ocean Line LLC.

**Steps performed**

1. House 1: Customer E2E-QA-Gulf Trading LLC; SEA AEJEA→SGSIN
2. House 1: Enquiry logged as opportunity 444
3. House 1: Quote saved: SGP-2026-00394 — 1 legs, 3 charge lines
4. House 1: Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. House 1: Customer acceptance recorded with Change Status -> accept (accept)
6. House 1: Convert To Shipment: house 612 created
7. House 1: Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
8. House 1: Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. House 1: Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. House 1: Print Packing list: "Packing List" printed, 3 KB PDF
11. House 1: 2 revenue and 1 cost charges came from the quote on conversion
12. House 1: Milestones recorded leg by leg: BKNGCONFM → CRGARVCFS → DPRORG → ARVDEST → CRGDLV
13. House 1: Workaround: status set with Change Status to completed
14. House 1: Invoices posted: INV/2026/00773 USD 885
15. House 1: Customer paid invoice INV/2026/00773 in full (in_payment)
16. House 2: Customer E2E-QA-Desert Retail FZE; SEA AEJEA→SGSIN
17. House 2: Enquiry logged as opportunity 445
18. House 2: Quote saved: SGP-2026-00395 — 1 legs, 3 charge lines
19. House 2: Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
20. House 2: Customer acceptance recorded with Change Status -> accept (accept)
21. House 2: Convert To Shipment: house 613 created
22. House 2: Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
23. Houses 612, 613 attached by setting the master on each house
24. House 2: Change Status: booked → confirmed → hbl_generated (now hbl_generated)
25. House 2: Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
26. House 2: Print Packing list: "Packing List" printed, 3 KB PDF
27. House 2: 2 revenue and 1 cost charges came from the quote on conversion
28. House 2: Milestones recorded leg by leg: BKNGCONFM → CRGARVCFS → DPRORG → ARVDEST → CRGDLV
29. House 2: Workaround: status set with Change Status to completed
30. House 2: Invoices posted: INV/2026/00774 USD 385.95
31. House 2: Customer paid invoice INV/2026/00774 in full (in_payment)
32. "Adjust to House" on the master cost: houses' cost 144, 55.28 -> 144, 1655.28

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | House 1: Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | House 1: Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00394 | PASS |
| Quotation | House 1: Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | House 1: Quote estimated revenue / cost / profit (company currency) | 885 / 144 / 741 | 885 / 144 / 741 | PASS |
| Quotation | House 1: Quote W/M = max(CBM, tonnes) | 18 | 18 | PASS |
| Quotation | House 1: Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | House 1: Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | House 1: Quote reaches Accepted | accept | accept | PASS |
| Booking | House 1: Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 612 | PASS |
| Job file | House 1: Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00394-00439 | PASS |
| Legs | House 1: Every leg stored under the one job, in order, with its mode | main_carriage:SEA AEJEA-SGSIN | main_carriage:[SEA] Sea Freight Jebel Ali-Singapore | PASS |
| Legs | House 1: Leg numbers 1..n | 1 | 1 | PASS |
| Weights | House 1: Package volume from L x W x H x qty | 18 | 18 | PASS |
| Weights | House 1: Job gross weight / volume rolled up from cargo lines | 4500 kg / 18 m3 | 4500 kg / 18 m3 | PASS |
| Weights | House 1: Chargeable W/M = max(CBM, tonnes) | 18 | 18 | PASS |
| Documents | House 1: Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House 1: House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | House 1: Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Charges | House 1: Convert To Shipment copies the quote charges | 2 revenue / 1 cost | 2 / 1 | PASS |
| Charges | House 1: Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | House 1: Job estimated revenue / cost / margin from all leg charges | 885 / 144 / 741 | 885 / 144 / 741 | PASS |
| Milestones | House 1: All milestones stored on the job | 5 | 5 | PASS |
| Milestones | House 1: Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | House 1: Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | House 1: Delivery milestone completes the job | completed | completed | PASS |
| Milestones | House 1: Fetch Milestones (from the route legs) | milestones built | 2 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | House 1: Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | House 1: Invoice INV/2026/00773 (USD) untaxed / VAT / total | 885 / 0 / 885 | 885 / 0 / 885 | PASS |
| Invoice | House 1: Invoices in company currency (USD) incl. VAT and conversion | 885 | 885 | PASS |
| Ledger | House 1: Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 885, 500001 Cr 75, 500001 Cr 810; balance 0 | PASS |
| Bills | House 1: Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | House 1: Bills total in company currency incl. input VAT | 144 | 144 | PASS |
| Ledger | House 1: Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 144, 400001 Dr 144; balance 0 | PASS |
| Profit | House 1: Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 741 | 741 | PASS |
| Payment | House 1: Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | House 1: Job received revenue after payment | 885 (paid invoice, ex VAT) | 885 | PASS |
| Reports | House 1: Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",446,948412.99,710816.2,237596.79,621163.29,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_id | PASS |
| Reports | House 1: Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | House 1: Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | House 1: Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | House 1: Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | House 1: Billing user cannot change operational data | denied | denied | PASS |
| Roles | House 1: Salesman can open the quote | allowed | allowed | PASS |
| Enquiry | House 2: Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | House 2: Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00395 | PASS |
| Quotation | House 2: Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | House 2: Quote estimated revenue / cost / profit (company currency) | 385.95 / 55.28 / 330.67 | 385.95 / 55.28 / 330.67 | PASS |
| Quotation | House 2: Quote W/M = max(CBM, tonnes) | 6.912 | 6.912 | PASS |
| Quotation | House 2: Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | House 2: Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | House 2: Quote reaches Accepted | accept | accept | PASS |
| Booking | House 2: Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 613 | PASS |
| Job file | House 2: Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00395-00440 | PASS |
| Legs | House 2: Every leg stored under the one job, in order, with its mode | main_carriage:SEA AEJEA-SGSIN | main_carriage:[SEA] Sea Freight Jebel Ali-Singapore | PASS |
| Legs | House 2: Leg numbers 1..n | 1 | 1 | PASS |
| Weights | House 2: Package volume from L x W x H x qty | 6.912 | 6.912 | PASS |
| Weights | House 2: Job gross weight / volume rolled up from cargo lines | 2000 kg / 6.912 m3 | 2000 kg / 6.912 m3 | PASS |
| Weights | House 2: Chargeable W/M = max(CBM, tonnes) | 6.912 | 6.912 | PASS |
| Master | "Create Master Shipment" from the house | master created and house attached | master 55 | PASS |
| Master | "Attach Houses" on the master | houses attached | ok | PASS |
| Master | Master shows its houses and consolidated weight | 2 houses, 6500 kg | 2 linked, count 2, 6500 kg (houses hold 6500) | PASS |
| Documents | House 2: Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House 2: House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | House 2: Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Charges | House 2: Convert To Shipment copies the quote charges | 2 revenue / 1 cost | 2 / 1 | PASS |
| Charges | House 2: Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | House 2: Job estimated revenue / cost / margin from all leg charges | 385.95 / 55.28 / 330.67 | 385.95 / 55.28 / 330.67 | PASS |
| Milestones | House 2: All milestones stored on the job | 5 | 5 | PASS |
| Milestones | House 2: Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | House 2: Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | House 2: Delivery milestone completes the job | completed | completed | PASS |
| Milestones | House 2: Fetch Milestones (from the route legs) | milestones built | 2 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | House 2: Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | House 2: Invoice INV/2026/00774 (USD) untaxed / VAT / total | 385.95 / 0 / 385.95 | 385.95 / 0 / 385.95 | PASS |
| Invoice | House 2: Invoices in company currency (USD) incl. VAT and conversion | 385.95 | 385.95 | PASS |
| Ledger | House 2: Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 385.95, 500001 Cr 75, 500001 Cr 310.95; balance 0 | PASS |
| Bills | House 2: Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | House 2: Bills total in company currency incl. input VAT | 55.28 | 55.28 | PASS |
| Ledger | House 2: Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 55.28, 400001 Dr 55.28; balance 0 | PASS |
| Profit | House 2: Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 330.67 | 330.67 | PASS |
| Payment | House 2: Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | House 2: Job received revenue after payment | 385.95 (paid invoice, ex VAT) | 385.95 | PASS |
| Reports | House 2: Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Desert Retail FZE",33,7464.99,21824.42,-14359.43,7079.04,0,{"model":"freight.house.shipment","name":"E2E-QA-Desert Retail FZE","domain":[["client_id"," | PASS |
| Reports | House 2: Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | House 2: Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | House 2: Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | House 2: Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | House 2: Billing user cannot change operational data | denied | denied | PASS |
| Roles | House 2: Salesman can open the quote | allowed | allowed | PASS |
| Master | Consolidation cost on the master | 1600 estimated cost | 1600 estimated, 1600 charges | PASS |
| Master | Vendor bill from the master cost | bill posted | bill 2517 | PASS |
| Master | Master cost apportioned to its houses ("Adjust to House") | houses carry 1600 more in total | 1600 added | PASS |

**Defects:** none

### 4. Air – export (MAWB + HAWB) — PASS

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-London Retail Ltd; AIR EXP LSE, D2P, CPT.
- Legs: 1. pickup ROA AESHJ→AEDXB (truck SHJ-3-22871); 2. main_carriage AIR AEDXB→GBLHR (Emirates EK0003).
- Cargo: 4 pcs 100x80x60 cm, 120 kg → expected 120 kg, 1.92 m3, volumetric 320 kg, chargeable 320 kg.
- Revenue: Main Carriage 320 x 4.5 USD (VAT 0%); Pickup 1 x 450 AED (VAT 0%); Documentation 1 x 35 USD (VAT 0%); Customs Clearance 1 x 250 AED (VAT 5%).
- Cost: Main Carriage 320 x 3.4 USD from E2E-QA-Air Cargo LLC; Pickup 1 x 300 AED from E2E-QA-Trucking LLC; Customs Clearance 1 x 150 AED from E2E-QA-Customs Broker LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; ROA AESHJ→AEDXB / AIR AEDXB→GBLHR
2. Enquiry logged as opportunity 446
3. Quote saved: SGP-2026-00396 — 2 legs, 4 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 614 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 2 legs came from the quote
8. Houses 614 attached by setting the master on each house
9. MAWB 176-38077093 assigned to the master
10. Change Status: booked → confirmed → hawb_generated (now hawb_generated)
11. Print House Air Waybill (HAWB): "HAWB" printed, 1450 KB PDF
12. Print Packing list: "Packing List" printed, 3 KB PDF
13. Print Leg documents for multimodal legs (FCR / through B/L): "FCR / Multimodal Transport Document" printed, 5 KB PDF
14. Customs: 1 declaration(s) recorded (Export declaration)
15. 4 revenue and 3 cost charges came from the quote on conversion
16. Milestones recorded leg by leg: BKNGCONFM → DPRTK → DPRORG → ARVDEST → CRGDLV
17. Workaround: status set with Change Status to completed
18. Invoices posted: INV/2026/00775 USD 1475; INV/2026/00776 AED 712.5
19. Customer paid invoice INV/2026/00775 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00396 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 1665.4 / 1210.4 / 455 | 1665.4 / 1210.4 / 455 | PASS |
| Quotation | Quote chargeable weight = max(gross, volume x 166.67) | 320 | 320 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2 | 1,2 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 614 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | AIR-SGP-2026-00396-00441 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | pickup:ROA AESHJ-AEDXB \| main_carriage:AIR AEDXB-GBLHR | pickup:[ROA] Road Freight Sharjah-Dubai, UAE \| main_carriage:[AIR] Air Freight Dubai, UAE-Heathrow Apt | PASS |
| Legs | Leg numbers 1..n | 1,2 | 1,2 | PASS |
| Weights | Package volume from L x W x H x qty | 1.92 | 1.92 | PASS |
| Weights | Volumetric weight at 1:6000 (cm) | 320 | 320 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 120 kg / 1.92 m3 | 120 kg / 1.92 m3 | PASS |
| Weights | Chargeable weight = max(gross, volumetric) | 320 | 320 | PASS |
| Master | "Create Master Shipment" from the house | master created and house attached | master 56 | PASS |
| Master | "Attach Houses" on the master | houses attached | ok | PASS |
| Master | Master shows its houses and consolidated weight | 1 houses, 120 kg | 1 linked, count 1, 120 kg (houses hold 120) | PASS |
| MAWB | MAWB taken from stock and marked used on the master | MAWB number assigned, stock line used | Fetch MAWB Stocks: ok; picked 176-38077093: status used -> used, linked master 56 | PASS |
| Documents | Job moved to hawb_generated | hawb_generated | hawb_generated | PASS |
| Documents | House Air Waybill (HAWB) prints as PDF | PDF from the instance template | "HAWB" printed, 1450 KB PDF | PASS |
| Documents | Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L) prints as PDF | PDF from the instance template | "FCR / Multimodal Transport Document" printed, 5 KB PDF | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-4-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 4 revenue / 3 cost | 4 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 1665.4 / 1210.4 / 455 | 1665.4 / 1210.4 / 455 | PASS |
| Milestones | All milestones stored on the job | 5 | 5 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones (from the route legs) | milestones built | 3 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (USD, AED) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00775 (USD) untaxed / VAT / total | 1475 / 0 / 1475 | 1475 / 0 / 1475 | PASS |
| Invoice | Invoice INV/2026/00776 (AED) untaxed / VAT / total | 700 / 12.5 / 712.5 | 700 / 12.5 / 712.5 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 1668.8 | 1668.8 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 1475, 500001 Cr 35, 500001 Cr 1440; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 1216.52 | 1216.52 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 1088, 400001 Dr 1088; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 455 | 455 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 1475 (paid invoice, ex VAT) | 1475 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",447,950078.39,712026.6,238051.79,622048.29,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_id | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** none

### 5. Air – import — PASS

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Paris Fashion SAS, consignee E2E-QA-Gulf Trading LLC; AIR IMP LSE, P2D, FCA.
- Legs: 1. main_carriage AIR FRCDG→AEDXB (Emirates EK0074); 2. delivery ROA AEDXB→AEJEA (truck DXB-K-30111).
- Cargo: 2 pcs 120x80x100 cm, 450 kg → expected 450 kg, 1.92 m3, volumetric 320 kg, chargeable 450 kg.
- Revenue: Main Carriage 450 x 3.8 USD (VAT 0%); Customs Clearance 1 x 300 AED (VAT 5%); Delivery 1 x 350 AED (VAT 0%).
- Cost: Main Carriage 450 x 3 USD from E2E-QA-Air Cargo LLC; Customs Clearance 1 x 150 AED from E2E-QA-Customs Broker LLC; Delivery 1 x 250 AED from E2E-QA-Trucking LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; AIR FRCDG→AEDXB / ROA AEDXB→AEJEA
2. Enquiry logged as opportunity 447
3. Quote saved: SGP-2026-00397 — 2 legs, 3 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 615 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 2 legs came from the quote
8. Change Status: booked → confirmed → hawb_generated (now hawb_generated)
9. Print House Air Waybill (HAWB): "HAWB" printed, 1450 KB PDF
10. Print Packing list: "Packing List" printed, 3 KB PDF
11. Print Leg documents for multimodal legs (FCR / through B/L): "FCR / Multimodal Transport Document" printed, 5 KB PDF
12. Customs: 1 declaration(s) recorded (Import declaration (bill of entry))
13. 3 revenue and 3 cost charges came from the quote on conversion
14. Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → CUSREL → CRGDLV
15. Workaround: status set with Change Status to completed
16. Invoices posted: INV/2026/00777 USD 1710; INV/2026/00778 AED 665
17. Customer paid invoice INV/2026/00777 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00397 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 1886.8 / 1458.8 / 428 | 1886.8 / 1458.8 / 428 | PASS |
| Quotation | Quote chargeable weight = max(gross, volume x 166.67) | 450 | 450 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2 | 1,2 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 615 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | AIR-SGP-2026-00397-00442 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:AIR FRCDG-AEDXB \| delivery:ROA AEDXB-AEJEA | main_carriage:[AIR] Air Freight Charles-de-G-Dubai, UAE \| delivery:[ROA] Road Freight Dubai, UAE-Jebel Ali | PASS |
| Legs | Leg numbers 1..n | 1,2 | 1,2 | PASS |
| Weights | Package volume from L x W x H x qty | 1.92 | 1.92 | PASS |
| Weights | Volumetric weight at 1:6000 (cm) | 320 | 320 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 450 kg / 1.92 m3 | 450 kg / 1.92 m3 | PASS |
| Weights | Chargeable weight = max(gross, volumetric) | 450 | 450 | PASS |
| Documents | Job moved to hawb_generated | hawb_generated | hawb_generated | PASS |
| Documents | House Air Waybill (HAWB) prints as PDF | PDF from the instance template | "HAWB" printed, 1450 KB PDF | PASS |
| Documents | Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L) prints as PDF | PDF from the instance template | "FCR / Multimodal Transport Document" printed, 5 KB PDF | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-5-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 3 revenue / 3 cost | 3 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 1886.8 / 1458.8 / 428 | 1886.8 / 1458.8 / 428 | PASS |
| Milestones | All milestones stored on the job | 5 | 5 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones (from the route legs) | milestones built | 4 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (USD, AED) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00777 (USD) untaxed / VAT / total | 1710 / 0 / 1710 | 1710 / 0 / 1710 | PASS |
| Invoice | Invoice INV/2026/00778 (AED) untaxed / VAT / total | 650 / 15 / 665 | 650 / 15 / 665 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 1890.88 | 1890.88 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 1710, 500001 Cr 1710; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 1464.24 | 1464.24 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 1350, 400001 Dr 1350; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 428 | 428 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 1710 (paid invoice, ex VAT) | 1710 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",448,951965.19,713485.4,238479.79,623523.29,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_id | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** none

### 6. Road – FTL domestic — PASS

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Desert Retail FZE; ROA DOM FTL, D2D.
- Legs: 1. main_carriage ROA AEJEA→AEAUH (truck DXB-T-77120).
- Cargo: 18 pcs 120x100x160 cm, 22000 kg → expected 22000 kg, 34.56 m3, volumetric 5760 kg, chargeable 22000 kg.
- Revenue: Trucking 1 x 1800 AED (VAT 5%).
- Cost: Trucking 1 x 1350 AED from E2E-QA-Trucking LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; ROA AEJEA→AEAUH
2. Enquiry logged as opportunity 448
3. Quote saved: SGP-2026-00398 — 1 legs, 1 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 616 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
8. Change Status: booked → confirmed → hlr_generated (now hlr_generated)
9. Print CMR / House Lorry Receipt: "CMR / Lorry Receipt" printed, 4 KB PDF
10. Print Packing list: "Packing List" printed, 3 KB PDF
11. 1 revenue and 1 cost charges came from the quote on conversion
12. Milestones recorded leg by leg: BKNGCONFM → DPRTK → CRGDLV
13. Workaround: status set with Change Status to completed
14. Invoices posted: INV/2026/00779 AED 1890
15. Customer paid invoice INV/2026/00779 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00398 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 489.6 / 367.2 / 122.4 | 489.6 / 367.2 / 122.4 | PASS |
| Quotation | Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 616 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | ROA-SGP-2026-00398-00443 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:ROA AEJEA-AEAUH | main_carriage:[ROA] Road Freight Jebel Ali-Abu Dhabi | PASS |
| Legs | Leg numbers 1..n | 1 | 1 | PASS |
| Weights | Package volume from L x W x H x qty | 34.56 | 34.56 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 22000 kg / 34.56 m3 | 22000 kg / 34.56 m3 | PASS |
| Documents | Job moved to hlr_generated | hlr_generated | hlr_generated | PASS |
| Documents | CMR / House Lorry Receipt prints as PDF | PDF from the instance template | "CMR / Lorry Receipt" printed, 4 KB PDF | PASS |
| Documents | Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 1 revenue / 1 cost | 1 / 1 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 489.6 / 367.2 / 122.4 | 489.6 / 367.2 / 122.4 | PASS |
| Milestones | All milestones stored on the job | 3 | 3 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones (from the route legs) | milestones built | 2 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | Invoice INV/2026/00779 (AED) untaxed / VAT / total | 1800 / 90 / 1890 | 1800 / 90 / 1890 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 514.08 | 514.08 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 514.08, 201017 Cr 24.48, 500001 Cr 489.6; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 385.56 | 385.56 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 385.56, 104041 Dr 18.36, 400001 Dr 367.2; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 122.4 | 122.4 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 489.6 (paid invoice, ex VAT) | 489.6 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",449,952454.79,713852.6,238602.19,625233.29,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_id | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** none

### 7. Road – LTL / groupage — PASS

**Test data**

- House 1: Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Desert Retail FZE; ROA DOM LTL, D2D.
- House 1: Legs: 1. main_carriage ROA AEDXB→AEAUH (truck DXB-T-90210).
- House 1: Cargo: 4 pcs 120x100x100 cm, 1800 kg → expected 1800 kg, 4.8 m3, volumetric 800 kg, chargeable 1800 kg.
- House 1: Revenue: Trucking 4 x 220 AED (VAT 5%).
- House 2: Customer E2E-QA-Desert Retail FZE; shipper E2E-QA-Desert Retail FZE, consignee E2E-QA-Gulf Trading LLC; ROA DOM LTL, D2D.
- House 2: Legs: 1. main_carriage ROA AESHJ→AEAUH (truck DXB-T-90210).
- House 2: Cargo: 2 pcs 120x100x100 cm, 900 kg → expected 900 kg, 2.4 m3, volumetric 400 kg, chargeable 900 kg.
- House 2: Revenue: Trucking 2 x 220 AED (VAT 5%).
- Master cost: Trucking 1 x 1100 AED from E2E-QA-Trucking LLC.

**Steps performed**

1. House 1: Customer E2E-QA-Gulf Trading LLC; ROA AEDXB→AEAUH
2. House 1: Enquiry logged as opportunity 449
3. House 1: Quote saved: SGP-2026-00399 — 1 legs, 1 charge lines
4. House 1: Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. House 1: Customer acceptance recorded with Change Status -> accept (accept)
6. House 1: Convert To Shipment: house 617 created
7. House 1: Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
8. House 1: Change Status: booked → confirmed → hlr_generated (now hlr_generated)
9. House 1: Print CMR / House Lorry Receipt: "CMR / Lorry Receipt" printed, 4 KB PDF
10. House 1: Print Packing list: "Packing List" printed, 3 KB PDF
11. House 1: 1 revenue and 0 cost charges came from the quote on conversion
12. House 1: Milestones recorded leg by leg: BKNGCONFM → DPRTK → CRGDLV
13. House 1: Workaround: status set with Change Status to completed
14. House 1: Invoices posted: INV/2026/00780 AED 924
15. House 1: Customer paid invoice INV/2026/00780 in full (in_payment)
16. House 2: Customer E2E-QA-Desert Retail FZE; ROA AESHJ→AEAUH
17. House 2: Enquiry logged as opportunity 450
18. House 2: Quote saved: SGP-2026-00400 — 1 legs, 1 charge lines
19. House 2: Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
20. House 2: Customer acceptance recorded with Change Status -> accept (accept)
21. House 2: Convert To Shipment: house 618 created
22. House 2: Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
23. Houses 617, 618 attached by setting the master on each house
24. House 2: Change Status: booked → confirmed → hlr_generated (now hlr_generated)
25. House 2: Print CMR / House Lorry Receipt: "CMR / Lorry Receipt" printed, 4 KB PDF
26. House 2: Print Packing list: "Packing List" printed, 3 KB PDF
27. House 2: 1 revenue and 0 cost charges came from the quote on conversion
28. House 2: Milestones recorded leg by leg: BKNGCONFM → DPRTK → CRGDLV
29. House 2: Workaround: status set with Change Status to completed
30. House 2: Invoices posted: INV/2026/00781 AED 462
31. House 2: Customer paid invoice INV/2026/00781 in full (in_payment)
32. "Adjust to House" on the master cost: houses' cost 0, 0 -> 149.6, 149.6

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | House 1: Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | House 1: Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00399 | PASS |
| Quotation | House 1: Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | House 1: Quote estimated revenue / cost / profit (company currency) | 239.36 / 0 / 239.36 | 239.36 / 0 / 239.36 | PASS |
| Quotation | House 1: Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | House 1: Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | House 1: Quote reaches Accepted | accept | accept | PASS |
| Booking | House 1: Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 617 | PASS |
| Job file | House 1: Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | ROA-SGP-2026-00399-00444 | PASS |
| Legs | House 1: Every leg stored under the one job, in order, with its mode | main_carriage:ROA AEDXB-AEAUH | main_carriage:[ROA] Road Freight Dubai, UAE-Abu Dhabi | PASS |
| Legs | House 1: Leg numbers 1..n | 1 | 1 | PASS |
| Weights | House 1: Package volume from L x W x H x qty | 4.8 | 4.8 | PASS |
| Weights | House 1: Job gross weight / volume rolled up from cargo lines | 1800 kg / 4.8 m3 | 1800 kg / 4.8 m3 | PASS |
| Documents | House 1: Job moved to hlr_generated | hlr_generated | hlr_generated | PASS |
| Documents | House 1: CMR / House Lorry Receipt prints as PDF | PDF from the instance template | "CMR / Lorry Receipt" printed, 4 KB PDF | PASS |
| Documents | House 1: Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Charges | House 1: Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | House 1: Convert To Shipment copies the quote charges | 1 revenue / 0 cost | 1 / 0 | PASS |
| Charges | House 1: Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | House 1: Job estimated revenue / cost / margin from all leg charges | 239.36 / 0 / 239.36 | 239.36 / 0 / 239.36 | PASS |
| Milestones | House 1: All milestones stored on the job | 3 | 3 | PASS |
| Milestones | House 1: Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | House 1: Delivery milestone completes the job | completed | completed | PASS |
| Milestones | House 1: Fetch Milestones (from the route legs) | milestones built | 2 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | House 1: Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | House 1: Invoice INV/2026/00780 (AED) untaxed / VAT / total | 880 / 44 / 924 | 880 / 44 / 924 | PASS |
| Invoice | House 1: Invoices in company currency (USD) incl. VAT and conversion | 251.33 | 251.33 | PASS |
| Ledger | House 1: Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 251.33, 201017 Cr 11.97, 500001 Cr 239.36; balance 0 | PASS |
| Payment | House 1: Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | House 1: Job received revenue after payment | 239.36 (paid invoice, ex VAT) | 239.36 | PASS |
| Reports | House 1: Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",450,952694.15,713852.6,238841.55,625722.89,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_id | PASS |
| Reports | House 1: Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | House 1: Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | House 1: Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | House 1: Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | House 1: Billing user cannot change operational data | denied | denied | PASS |
| Roles | House 1: Salesman can open the quote | allowed | allowed | PASS |
| Enquiry | House 2: Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | House 2: Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00400 | PASS |
| Quotation | House 2: Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | House 2: Quote estimated revenue / cost / profit (company currency) | 119.68 / 0 / 119.68 | 119.68 / 0 / 119.68 | PASS |
| Quotation | House 2: Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | House 2: Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | House 2: Quote reaches Accepted | accept | accept | PASS |
| Booking | House 2: Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 618 | PASS |
| Job file | House 2: Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | ROA-SGP-2026-00400-00445 | PASS |
| Legs | House 2: Every leg stored under the one job, in order, with its mode | main_carriage:ROA AESHJ-AEAUH | main_carriage:[ROA] Road Freight Sharjah-Abu Dhabi | PASS |
| Legs | House 2: Leg numbers 1..n | 1 | 1 | PASS |
| Weights | House 2: Package volume from L x W x H x qty | 2.4 | 2.4 | PASS |
| Weights | House 2: Job gross weight / volume rolled up from cargo lines | 900 kg / 2.4 m3 | 900 kg / 2.4 m3 | PASS |
| Master | "Create Master Shipment" from the house | master created and house attached | master 57 | PASS |
| Master | "Attach Houses" on the master | houses attached | ok | PASS |
| Master | Master shows its houses and consolidated weight | 2 houses, 2700 kg | 2 linked, count 2, 2700 kg (houses hold 2700) | PASS |
| Documents | House 2: Job moved to hlr_generated | hlr_generated | hlr_generated | PASS |
| Documents | House 2: CMR / House Lorry Receipt prints as PDF | PDF from the instance template | "CMR / Lorry Receipt" printed, 4 KB PDF | PASS |
| Documents | House 2: Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Charges | House 2: Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | House 2: Convert To Shipment copies the quote charges | 1 revenue / 0 cost | 1 / 0 | PASS |
| Charges | House 2: Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | House 2: Job estimated revenue / cost / margin from all leg charges | 119.68 / 0 / 119.68 | 119.68 / 0 / 119.68 | PASS |
| Milestones | House 2: All milestones stored on the job | 3 | 3 | PASS |
| Milestones | House 2: Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | House 2: Delivery milestone completes the job | completed | completed | PASS |
| Milestones | House 2: Fetch Milestones (from the route legs) | milestones built | 2 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | House 2: Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | House 2: Invoice INV/2026/00781 (AED) untaxed / VAT / total | 440 / 22 / 462 | 440 / 22 / 462 | PASS |
| Invoice | House 2: Invoices in company currency (USD) incl. VAT and conversion | 125.66 | 125.66 | PASS |
| Ledger | House 2: Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 125.66, 201017 Cr 5.98, 500001 Cr 119.68; balance 0 | PASS |
| Payment | House 2: Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | House 2: Job received revenue after payment | 119.68 (paid invoice, ex VAT) | 119.68 | PASS |
| Reports | House 2: Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Desert Retail FZE",34,7584.67,23424.42,-15839.75,7464.99,0,{"model":"freight.house.shipment","name":"E2E-QA-Desert Retail FZE","domain":[["client_id"," | PASS |
| Reports | House 2: Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | House 2: Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | House 2: Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | House 2: Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | House 2: Billing user cannot change operational data | denied | denied | PASS |
| Roles | House 2: Salesman can open the quote | allowed | allowed | PASS |
| Master | Consolidation cost on the master | 299.2 estimated cost | 299.2 estimated, 299.2 charges | PASS |
| Master | Vendor bill from the master cost | bill posted | bill 2537 | PASS |
| Master | Master cost apportioned to its houses ("Adjust to House") | houses carry 299.2 more in total | 299.2 added | PASS |

**Defects:** none

### 8. Road – cross-border UAE → KSA — PASS

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Riyadh Distribution Co; ROA EXP FTL, D2D, DAP.
- Legs: 1. main_carriage ROA AEJEA→SARUH (truck DXB-T-55018).
- Cargo: 20 pcs 120x100x150 cm, 16000 kg → expected 16000 kg, 36 m3, volumetric 6000 kg, chargeable 16000 kg.
- Revenue: Trucking 1 x 5200 AED (VAT 0%); Customs Clearance 1 x 350 AED (VAT 5%); Others 1 x 320 USD (VAT 0%).
- Cost: Trucking 1 x 4100 AED from E2E-QA-KSA Transport Co; Customs Clearance 1 x 200 AED from E2E-QA-Customs Broker LLC; Others 1 x 250 USD from E2E-QA-KSA Transport Co.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; ROA AEJEA→SARUH
2. Enquiry logged as opportunity 451
3. Quote saved: SGP-2026-00401 — 1 legs, 3 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 619 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
8. Change Status: booked → confirmed → hlr_generated (now hlr_generated)
9. Print CMR / House Lorry Receipt: "CMR / Lorry Receipt" printed, 4 KB PDF
10. Print Packing list: "Packing List" printed, 3 KB PDF
11. Customs: 2 declaration(s) recorded (UAE export + KSA import declaration; KSA import declaration (FASAH))
12. 3 revenue and 3 cost charges came from the quote on conversion
13. Milestones recorded leg by leg: BKNGCONFM → DPRTK → CUSREL → CUSREL → CRGDLV
14. Workaround: status set with Change Status to completed
15. Invoices posted: INV/2026/00782 AED 5567.5; INV/2026/00783 USD 320
16. Customer paid invoice INV/2026/00782 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00401 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 1829.6 / 1419.6 / 410 | 1829.6 / 1419.6 / 410 | PASS |
| Quotation | Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 619 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | ROA-SGP-2026-00401-00446 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:ROA AEJEA-SARUH | main_carriage:[ROA] Road Freight Jebel Ali-Riyadh | PASS |
| Legs | Leg numbers 1..n | 1 | 1 | PASS |
| Weights | Package volume from L x W x H x qty | 36 | 36 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 16000 kg / 36 m3 | 16000 kg / 36 m3 | PASS |
| Documents | Job moved to hlr_generated | hlr_generated | hlr_generated | PASS |
| Documents | CMR / House Lorry Receipt prints as PDF | PDF from the instance template | "CMR / Lorry Receipt" printed, 4 KB PDF | PASS |
| Documents | Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Customs | Customs declaration and documents saved on the job | 2 document(s), DEC1 | 2 document(s), E2E-QA-8-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 3 revenue / 3 cost | 3 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 1829.6 / 1419.6 / 410 | 1829.6 / 1419.6 / 410 | PASS |
| Milestones | All milestones stored on the job | 5 | 5 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones (from the route legs) | milestones built | 2 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (AED, USD) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00782 (AED) untaxed / VAT / total | 5550 / 17.5 / 5567.5 | 5550 / 17.5 / 5567.5 | PASS |
| Invoice | Invoice INV/2026/00783 (USD) untaxed / VAT / total | 320 / 0 / 320 | 320 / 0 / 320 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 1834.36 | 1834.36 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 1514.36, 201017 Cr 4.76, 500001 Cr 95.2, 500001 Cr 1414.4; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 1422.32 | 1422.32 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 1115.2, 400001 Dr 1115.2; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 410 | 410 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 1509.6 (paid invoice, ex VAT) | 1509.6 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",451,954523.75,715421.8,239101.95,625962.25,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_id | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** none

### 9. Road + Sea (truck to port, then ocean) — PASS

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Rotterdam Wholesale BV; SEA EXP FCL, D2P, CFR.
- Legs: 1. pre_carriage ROA AEAUH→AEJEA (truck AUH-1-44120); 2. main_carriage SEA AEJEA→NLRTM (Maersk Line 618W).
- Cargo: 1 x 40HC, 15000 kg, 60 m3 → expected 15000 kg, 60 m3, 2 TEU.
- Revenue: Pre Carriage 1 x 1200 AED (VAT 0%); Main Carriage 1 x 2600 USD (VAT 0%).
- Cost: Pre Carriage 1 x 900 AED from E2E-QA-Trucking LLC; Main Carriage 1 x 2000 USD from E2E-QA-Ocean Line LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; ROA AEAUH→AEJEA / SEA AEJEA→NLRTM
2. Enquiry logged as opportunity 452
3. Quote saved: SGP-2026-00402 — 2 legs, 2 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 620 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 2 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Print Packing list: "Packing List" printed, 3 KB PDF
11. Print Leg documents for multimodal legs (FCR / through B/L): "FCR / Multimodal Transport Document" printed, 5 KB PDF
12. Customs: 1 declaration(s) recorded (Export declaration)
13. 2 revenue and 2 cost charges came from the quote on conversion
14. Milestones recorded leg by leg: BKNGCONFM → CNPKUPTK → DPRORG → ARVDEST → CRGDLV
15. Workaround: status set with Change Status to completed
16. Invoices posted: INV/2026/00784 AED 1200; INV/2026/00785 USD 2600
17. Customer paid invoice INV/2026/00784 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00402 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 2926.4 / 2244.8 / 681.6 | 2926.4 / 2244.8 / 681.6 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2 | 1,2 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 620 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00402-00447 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | pre_carriage:ROA AEAUH-AEJEA \| main_carriage:SEA AEJEA-NLRTM | pre_carriage:[ROA] Road Freight Abu Dhabi-Jebel Ali \| main_carriage:[SEA] Sea Freight Jebel Ali-Rotterdam | PASS |
| Legs | Leg numbers 1..n | 1,2 | 1,2 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 15000 kg / 60 m3 | 15000 kg / 60 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 2 | 2 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L) prints as PDF | PDF from the instance template | "FCR / Multimodal Transport Document" printed, 5 KB PDF | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-9-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 2 revenue / 2 cost | 2 / 2 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 2926.4 / 2244.8 / 681.6 | 2926.4 / 2244.8 / 681.6 | PASS |
| Milestones | All milestones stored on the job | 5 | 5 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones (from the route legs) | milestones built | 3 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (AED, USD) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00784 (AED) untaxed / VAT / total | 1200 / 0 / 1200 | 1200 / 0 / 1200 | PASS |
| Invoice | Invoice INV/2026/00785 (USD) untaxed / VAT / total | 2600 / 0 / 2600 | 2600 / 0 / 2600 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 2926.4 | 2926.4 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 326.4, 500001 Cr 326.4; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 2 bill(s) | 2 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 2257.04 | 2257.04 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 257.04, 104041 Dr 12.24, 400001 Dr 244.8; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 681.6 | 681.6 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 326.4 (paid invoice, ex VAT) | 326.4 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",452,957450.15,717666.6,239783.55,627471.85,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_id | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** none

### 10. Sea + Road (ocean, then truck delivery) — PASS

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Shanghai Manufacturing Co, consignee E2E-QA-Gulf Trading LLC; SEA IMP FCL, P2D, FOB.
- Legs: 1. main_carriage SEA CNSHA→AEJEA (Maersk Line 620E); 2. on_carriage ROA AEJEA→AEAUH (truck AUH-1-50551).
- Cargo: 2 x 20GP, 30000 kg, 56 m3 → expected 30000 kg, 56 m3, 2 TEU.
- Revenue: Main Carriage 2 x 1500 USD (VAT 0%); On Carriage 2 x 750 AED (VAT 0%); Customs Clearance 1 x 450 AED (VAT 5%).
- Cost: Main Carriage 2 x 1150 USD from E2E-QA-Ocean Line LLC; On Carriage 2 x 550 AED from E2E-QA-Trucking LLC; Customs Clearance 1 x 250 AED from E2E-QA-Customs Broker LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; SEA CNSHA→AEJEA / ROA AEJEA→AEAUH
2. Enquiry logged as opportunity 453
3. Quote saved: SGP-2026-00403 — 2 legs, 3 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 621 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 2 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Print Packing list: "Packing List" printed, 3 KB PDF
11. Print Leg documents for multimodal legs (FCR / through B/L): "FCR / Multimodal Transport Document" printed, 5 KB PDF
12. Customs: 1 declaration(s) recorded (Import declaration (bill of entry))
13. 3 revenue and 3 cost charges came from the quote on conversion
14. Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → CUSREL → CRGDLV
15. Workaround: status set with Change Status to completed
16. Invoices posted: INV/2026/00786 USD 3000; INV/2026/00787 AED 1972.5
17. Customer paid invoice INV/2026/00786 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00403 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 3530.4 / 2667.2 / 863.2 | 3530.4 / 2667.2 / 863.2 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2 | 1,2 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 621 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00403-00448 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:SEA CNSHA-AEJEA \| on_carriage:ROA AEJEA-AEAUH | main_carriage:[SEA] Sea Freight Shanghai Hon-Jebel Ali \| on_carriage:[ROA] Road Freight Jebel Ali-Abu Dhabi | PASS |
| Legs | Leg numbers 1..n | 1,2 | 1,2 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 30000 kg / 56 m3 | 30000 kg / 56 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 2 | 2 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L) prints as PDF | PDF from the instance template | "FCR / Multimodal Transport Document" printed, 5 KB PDF | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-10-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 3 revenue / 3 cost | 3 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 3530.4 / 2667.2 / 863.2 | 3530.4 / 2667.2 / 863.2 | PASS |
| Milestones | All milestones stored on the job | 5 | 5 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones (from the route legs) | milestones built | 4 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (USD, AED) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00786 (USD) untaxed / VAT / total | 3000 / 0 / 3000 | 3000 / 0 / 3000 | PASS |
| Invoice | Invoice INV/2026/00787 (AED) untaxed / VAT / total | 1950 / 22.5 / 1972.5 | 1950 / 22.5 / 1972.5 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 3536.52 | 3536.52 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 3000, 500001 Cr 3000; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 2685.56 | 2685.56 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 2300, 400001 Dr 2300; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 863.2 | 863.2 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 3000 (paid invoice, ex VAT) | 3000 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",453,960980.55,720333.8,240646.75,627798.25,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_id | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** none

### 11. Road + Air — PASS

**Test data**

- Customer E2E-QA-Pharma Distribution LLC; shipper E2E-QA-Pharma Distribution LLC, consignee E2E-QA-London Retail Ltd; AIR EXP LSE, D2P, CPT.
- Legs: 1. pre_carriage ROA AEAUH→AEDXB (truck AUH-1-61230); 2. main_carriage AIR AEDXB→GBLHR (Emirates EK0001).
- Cargo: 10 pcs 60x50x40 cm, 150 kg → expected 150 kg, 1.2 m3, volumetric 200 kg, chargeable 200 kg.
- Revenue: Pre Carriage 1 x 500 AED (VAT 0%); Main Carriage 200 x 4.2 USD (VAT 0%).
- Cost: Pre Carriage 1 x 350 AED from E2E-QA-Trucking LLC; Main Carriage 200 x 3.1 USD from E2E-QA-Air Cargo LLC.

**Steps performed**

1. Customer E2E-QA-Pharma Distribution LLC; ROA AEAUH→AEDXB / AIR AEDXB→GBLHR
2. Enquiry logged as opportunity 454
3. Quote saved: SGP-2026-00404 — 2 legs, 2 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 622 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 2 legs came from the quote
8. Change Status: booked → confirmed → hawb_generated (now hawb_generated)
9. Print House Air Waybill (HAWB): "HAWB" printed, 1450 KB PDF
10. Print Packing list: "Packing List" printed, 3 KB PDF
11. Print Leg documents for multimodal legs (FCR / through B/L): "FCR / Multimodal Transport Document" printed, 5 KB PDF
12. Customs: 1 declaration(s) recorded (Export declaration)
13. 2 revenue and 2 cost charges came from the quote on conversion
14. Milestones recorded leg by leg: BKNGCONFM → DPRTK → DPRORG → ARVDEST → CRGDLV
15. Workaround: status set with Change Status to completed
16. Invoices posted: INV/2026/00788 AED 500; INV/2026/00789 USD 840
17. Customer paid invoice INV/2026/00788 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00404 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 976 / 715.2 / 260.8 | 976 / 715.2 / 260.8 | PASS |
| Quotation | Quote chargeable weight = max(gross, volume x 166.67) | 200 | 200 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2 | 1,2 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 622 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | AIR-SGP-2026-00404-00449 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | pre_carriage:ROA AEAUH-AEDXB \| main_carriage:AIR AEDXB-GBLHR | pre_carriage:[ROA] Road Freight Abu Dhabi-Dubai, UAE \| main_carriage:[AIR] Air Freight Dubai, UAE-Heathrow Apt | PASS |
| Legs | Leg numbers 1..n | 1,2 | 1,2 | PASS |
| Weights | Package volume from L x W x H x qty | 1.2 | 1.2 | PASS |
| Weights | Volumetric weight at 1:6000 (cm) | 200 | 200 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 150 kg / 1.2 m3 | 150 kg / 1.2 m3 | PASS |
| Weights | Chargeable weight = max(gross, volumetric) | 200 | 200 | PASS |
| Documents | Job moved to hawb_generated | hawb_generated | hawb_generated | PASS |
| Documents | House Air Waybill (HAWB) prints as PDF | PDF from the instance template | "HAWB" printed, 1450 KB PDF | PASS |
| Documents | Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L) prints as PDF | PDF from the instance template | "FCR / Multimodal Transport Document" printed, 5 KB PDF | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-11-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 2 revenue / 2 cost | 2 / 2 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 976 / 715.2 / 260.8 | 976 / 715.2 / 260.8 | PASS |
| Milestones | All milestones stored on the job | 5 | 5 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones (from the route legs) | milestones built | 3 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (AED, USD) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00788 (AED) untaxed / VAT / total | 500 / 0 / 500 | 500 / 0 / 500 | PASS |
| Invoice | Invoice INV/2026/00789 (USD) untaxed / VAT / total | 840 / 0 / 840 | 840 / 0 / 840 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 976 | 976 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 136, 500001 Cr 136; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 2 bill(s) | 2 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 719.96 | 719.96 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 99.96, 104041 Dr 4.76, 400001 Dr 95.2; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 260.8 | 260.8 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 136 (paid invoice, ex VAT) | 136 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Pharma Distribution LLC",33,21780.15,15880.1,5900.05,9044.15,0,{"model":"freight.house.shipment","name":"E2E-QA-Pharma Distribution LLC","domain":[["cl | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** none

### 12. Air + Road — PASS

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Paris Fashion SAS, consignee E2E-QA-Muscat Traders LLC; AIR CTD LSE, P2D, DAP.
- Legs: 1. main_carriage AIR FRCDG→AEDXB (Emirates EK0076); 2. on_carriage ROA AEDXB→OMMCT (truck DXB-T-60412).
- Cargo: 3 pcs 120x100x120 cm, 900 kg → expected 900 kg, 4.32 m3, volumetric 720 kg, chargeable 900 kg.
- Revenue: Main Carriage 900 x 3.6 USD (VAT 0%); On Carriage 1 x 1900 AED (VAT 0%); Customs Clearance 1 x 600 AED (VAT 5%).
- Cost: Main Carriage 900 x 2.9 USD from E2E-QA-Air Cargo LLC; On Carriage 1 x 1400 AED from E2E-QA-Oman Transport LLC; Customs Clearance 1 x 300 AED from E2E-QA-Customs Broker LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; AIR FRCDG→AEDXB / ROA AEDXB→OMMCT
2. Enquiry logged as opportunity 455
3. Quote saved: SGP-2026-00405 — 2 legs, 3 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 623 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 2 legs came from the quote
8. Change Status: booked → confirmed → hawb_generated (now hawb_generated)
9. Print House Air Waybill (HAWB): "HAWB" printed, 1450 KB PDF
10. Print Packing list: "Packing List" printed, 3 KB PDF
11. Print Leg documents for multimodal legs (FCR / through B/L): "FCR / Multimodal Transport Document" printed, 5 KB PDF
12. Customs: 1 declaration(s) recorded (Transit declaration)
13. 3 revenue and 3 cost charges came from the quote on conversion
14. Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → DPRTK → CUSREL → CRGDLV
15. Workaround: status set with Change Status to completed
16. Invoices posted: INV/2026/00790 USD 3240; INV/2026/00791 AED 2530
17. Customer paid invoice INV/2026/00790 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00405 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 3920 / 3072.4 / 847.6 | 3920 / 3072.4 / 847.6 | PASS |
| Quotation | Quote chargeable weight = max(gross, volume x 166.67) | 900 | 900 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2 | 1,2 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 623 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | AIR-SGP-2026-00405-00450 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:AIR FRCDG-AEDXB \| on_carriage:ROA AEDXB-OMMCT | main_carriage:[AIR] Air Freight Charles-de-G-Dubai, UAE \| on_carriage:[ROA] Road Freight Dubai, UAE-Muscat | PASS |
| Legs | Leg numbers 1..n | 1,2 | 1,2 | PASS |
| Weights | Package volume from L x W x H x qty | 4.32 | 4.32 | PASS |
| Weights | Volumetric weight at 1:6000 (cm) | 720 | 720 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 900 kg / 4.32 m3 | 900 kg / 4.32 m3 | PASS |
| Weights | Chargeable weight = max(gross, volumetric) | 900 | 900 | PASS |
| Documents | Job moved to hawb_generated | hawb_generated | hawb_generated | PASS |
| Documents | House Air Waybill (HAWB) prints as PDF | PDF from the instance template | "HAWB" printed, 1450 KB PDF | PASS |
| Documents | Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L) prints as PDF | PDF from the instance template | "FCR / Multimodal Transport Document" printed, 5 KB PDF | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-12-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 3 revenue / 3 cost | 3 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 3920 / 3072.4 / 847.6 | 3920 / 3072.4 / 847.6 | PASS |
| Milestones | All milestones stored on the job | 6 | 6 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones (from the route legs) | milestones built | 4 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (USD, AED) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00790 (USD) untaxed / VAT / total | 3240 / 0 / 3240 | 3240 / 0 / 3240 | PASS |
| Invoice | Invoice INV/2026/00791 (AED) untaxed / VAT / total | 2500 / 30 / 2530 | 2500 / 30 / 2530 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 3928.16 | 3928.16 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 3240, 500001 Cr 3240; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 3076.48 | 3076.48 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 2610, 400001 Dr 2610; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 847.6 | 847.6 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 3240 (paid invoice, ex VAT) | 3240 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",454,964900.55,723406.2,241494.35,630798.25,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_id | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** none

### 13. Sea + Air (sea-air via Dubai) — PASS

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Shanghai Manufacturing Co, consignee E2E-QA-London Retail Ltd; SEA CTD LCL, P2P, CPT.
- Legs: 1. main_carriage SEA CNSHA→AEJEA (Maersk Line 622E); 2. transshipment ROA AEJEA→AEDXB (truck DXB-K-70021); 3. on_carriage AIR AEDXB→GBLHR (Emirates EK0005).
- Cargo: 20 pcs 60x50x40 cm, 300 kg → expected 300 kg, 2.4 m3, volumetric 400 kg, chargeable 400 kg, W/M 2.4.
- Revenue: Main Carriage 2.4 x 60 USD (VAT 0%); Others 1 x 400 AED (VAT 0%); On Carriage 400 x 2.8 USD (VAT 0%).
- Cost: Main Carriage 2.4 x 40 USD from E2E-QA-Ocean Line LLC; Others 1 x 250 AED from E2E-QA-CFS Warehouse LLC; On Carriage 400 x 2.1 USD from E2E-QA-Air Cargo LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; SEA CNSHA→AEJEA / ROA AEJEA→AEDXB / AIR AEDXB→GBLHR
2. Enquiry logged as opportunity 456
3. Quote saved: SGP-2026-00406 — 3 legs, 3 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 624 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 3 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Print Packing list: "Packing List" printed, 3 KB PDF
11. Print Leg documents for multimodal legs (FCR / through B/L): "FCR / Multimodal Transport Document" printed, 5 KB PDF
12. Customs: 1 declaration(s) recorded (Transit (sea-air) declaration)
13. 3 revenue and 3 cost charges came from the quote on conversion
14. Milestones recorded leg by leg: BKNGCONFM → DPRORG → DSGVSTRN → DPRTRN → ARVDEST → CRGDLV
15. Workaround: status set with Change Status to completed
16. Invoices posted: INV/2026/00792 USD 1264; INV/2026/00793 AED 400
17. Customer paid invoice INV/2026/00792 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00406 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 1372.8 / 1004 / 368.8 | 1372.8 / 1004 / 368.8 | PASS |
| Quotation | Quote W/M = max(CBM, tonnes) | 2.4 | 2.4 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2,3 | 1,2,3 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 624 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00406-00451 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:SEA CNSHA-AEJEA \| transshipment:ROA AEJEA-AEDXB \| on_carriage:AIR AEDXB-GBLHR | main_carriage:[SEA] Sea Freight Shanghai Hon-Jebel Ali \| transshipment:[ROA] Road Freight Jebel Ali-Dubai, UAE \| on_carriage:[AIR] Air Freight Dubai, UAE-Heathrow Apt | PASS |
| Legs | Leg numbers 1..n | 1,2,3 | 1,2,3 | PASS |
| Weights | Package volume from L x W x H x qty | 2.4 | 2.4 | PASS |
| Weights | Volumetric weight at 1:6000 (cm) | 400 | 400 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 300 kg / 2.4 m3 | 300 kg / 2.4 m3 | PASS |
| Weights | Chargeable W/M = max(CBM, tonnes) | 2.4 | 2.4 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L) prints as PDF | PDF from the instance template | "FCR / Multimodal Transport Document" printed, 5 KB PDF | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-13-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 3 revenue / 3 cost | 3 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 1372.8 / 1004 / 368.8 | 1372.8 / 1004 / 368.8 | PASS |
| Milestones | All milestones stored on the job | 6 | 6 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones (from the route legs) | milestones built | 5 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (USD, AED) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00792 (USD) untaxed / VAT / total | 1264 / 0 / 1264 | 1264 / 0 / 1264 | PASS |
| Invoice | Invoice INV/2026/00793 (AED) untaxed / VAT / total | 400 / 0 / 400 | 400 / 0 / 400 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 1372.8 | 1372.8 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 1264, 500001 Cr 1120, 500001 Cr 144; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 1007.4 | 1007.4 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 96, 400001 Dr 96; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 368.8 | 368.8 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 1264 (paid invoice, ex VAT) | 1264 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",455,966273.35,724410.2,241863.15,634038.25,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_id | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** none

### 14. Road + Sea + Road (door to door) — PASS

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Hamburg Retail GmbH; SEA EXP FCL, D2D, DAP.
- Legs: 1. pickup ROA AEDXB→AEJEA (truck DXB-K-81100); 2. main_carriage SEA AEJEA→NLRTM (Maersk Line 622W); 3. delivery ROA NLRTM→DEHAM (truck HH-QA-4471).
- Cargo: 1 x 40GP, 20000 kg, 58 m3 → expected 20000 kg, 58 m3, 2 TEU.
- Revenue: Pickup 1 x 1300 AED (VAT 0%); Main Carriage 1 x 2400 USD (VAT 0%); Delivery 1 x 950 EUR (VAT 0%).
- Cost: Pickup 1 x 950 AED from E2E-QA-Trucking LLC; Main Carriage 1 x 1850 USD from E2E-QA-Ocean Line LLC; Delivery 1 x 720 EUR from E2E-QA-EU Haulage GmbH.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; ROA AEDXB→AEJEA / SEA AEJEA→NLRTM / ROA NLRTM→DEHAM
2. Enquiry logged as opportunity 457
3. Quote saved: SGP-2026-00407 — 3 legs, 3 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 625 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 3 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Print Packing list: "Packing List" printed, 3 KB PDF
11. Print Leg documents for multimodal legs (FCR / through B/L): "FCR / Multimodal Transport Document" printed, 5 KB PDF
12. Customs: 2 declaration(s) recorded (UAE export declaration; EU import declaration (NL))
13. 3 revenue and 3 cost charges came from the quote on conversion
14. Milestones recorded leg by leg: BKNGCONFM → CNPKUPTK → DPRORG → ARVDEST → CUSREL → DPRTK → CRGDLV
15. Workaround: status set with Change Status to completed
16. Invoices posted: INV/2026/00794 AED 1300; INV/2026/00795 USD 2400; INV/2026/00796 EUR 950
17. Customer paid invoice INV/2026/00794 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00407 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 3774.85 / 2882.4 / 892.45 | 3774.85 / 2882.4 / 892.45 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2,3 | 1,2,3 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 625 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00407-00452 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | pickup:ROA AEDXB-AEJEA \| main_carriage:SEA AEJEA-NLRTM \| delivery:ROA NLRTM-DEHAM | pickup:[ROA] Road Freight Dubai, UAE-Jebel Ali \| main_carriage:[SEA] Sea Freight Jebel Ali-Rotterdam \| delivery:[ROA] Road Freight Rotterdam-Hamburg | PASS |
| Legs | Leg numbers 1..n | 1,2,3 | 1,2,3 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 20000 kg / 58 m3 | 20000 kg / 58 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 2 | 2 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L) prints as PDF | PDF from the instance template | "FCR / Multimodal Transport Document" printed, 5 KB PDF | PASS |
| Customs | Customs declaration and documents saved on the job | 2 document(s), DEC1 | 2 document(s), E2E-QA-14-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 3 revenue / 3 cost | 3 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 3774.85 / 2882.4 / 892.45 | 3774.85 / 2882.4 / 892.45 | PASS |
| Milestones | All milestones stored on the job | 7 | 7 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones (from the route legs) | milestones built | 5 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 3 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 3 invoices (AED, USD, EUR) | 3 invoices | PASS |
| Invoice | Invoice INV/2026/00794 (AED) untaxed / VAT / total | 1300 / 0 / 1300 | 1300 / 0 / 1300 | PASS |
| Invoice | Invoice INV/2026/00795 (USD) untaxed / VAT / total | 2400 / 0 / 2400 | 2400 / 0 / 2400 | PASS |
| Invoice | Invoice INV/2026/00796 (EUR) untaxed / VAT / total | 950 / 0 / 950 | 950 / 0 / 950 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 3774.85 | 3774.85 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 353.6, 500001 Cr 353.6; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 2895.32 | 2895.32 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 271.32, 104041 Dr 12.92, 400001 Dr 258.4; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 892.45 | 892.45 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 353.6 (paid invoice, ex VAT) | 353.6 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",456,970048.2,727292.6,242755.6,635302.25,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_id", | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** none

### 15. Road → Sea → Road → Air (one job) — PASS

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Riyadh Petrochem Co, consignee E2E-QA-London Retail Ltd; SEA CTD LCL, D2P, CPT.
- Legs: 1. pickup ROA SARUH→SADMM (truck RUH-QA-1185); 2. main_carriage SEA SADMM→AEJEA (Maersk Line 301N); 3. transshipment ROA AEJEA→AEDXB (truck DXB-K-70022); 4. on_carriage AIR AEDXB→GBLHR (Emirates EK0007).
- Cargo: 8 pcs 120x100x110 cm, 2400 kg → expected 2400 kg, 10.56 m3, volumetric 1760 kg, chargeable 2400 kg, W/M 10.56.
- Revenue: Pickup 1 x 2600 AED (VAT 0%); Main Carriage 10.56 x 55 USD (VAT 0%); Others 1 x 450 AED (VAT 0%); On Carriage 2400 x 2.6 USD (VAT 0%).
- Cost: Pickup 1 x 2000 AED from E2E-QA-KSA Transport Co; Main Carriage 10.56 x 38 USD from E2E-QA-Ocean Line LLC; Others 1 x 300 AED from E2E-QA-Trucking LLC; On Carriage 2400 x 2 USD from E2E-QA-Air Cargo LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; ROA SARUH→SADMM / SEA SADMM→AEJEA / ROA AEJEA→AEDXB / AIR AEDXB→GBLHR
2. Enquiry logged as opportunity 458
3. Quote saved: SGP-2026-00408 — 4 legs, 4 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 626 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 4 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Print Packing list: "Packing List" printed, 3 KB PDF
11. Print Leg documents for multimodal legs (FCR / through B/L): "FCR / Multimodal Transport Document" printed, 5 KB PDF
12. Customs: 1 declaration(s) recorded (Transit declaration)
13. 4 revenue and 4 cost charges came from the quote on conversion
14. Milestones recorded leg by leg: BKNGCONFM → DPRTK → DPRORG → DSGVSTRN → DPRTRN → ARVDEST → CRGDLV
15. Workaround: status set with Change Status to completed
16. Invoices posted: INV/2026/00797 AED 3050; INV/2026/00798 USD 6820.8
17. Customer paid invoice INV/2026/00797 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00408 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 7650.4 / 5826.88 / 1823.52 | 7650.4 / 5826.88 / 1823.52 | PASS |
| Quotation | Quote W/M = max(CBM, tonnes) | 10.56 | 10.56 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2,3,4 | 1,2,3,4 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 626 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00408-00453 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | pickup:ROA SARUH-SADMM \| main_carriage:SEA SADMM-AEJEA \| transshipment:ROA AEJEA-AEDXB \| on_carriage:AIR AEDXB-GBLHR | pickup:[ROA] Road Freight Riyadh-Ad Dammam \| main_carriage:[SEA] Sea Freight Ad Dammam-Jebel Ali \| transshipment:[ROA] Road Freight Jebel Ali-Dubai, UAE \| on_carriage:[AIR] Air Freight Dubai, UAE-Heathrow Apt | PASS |
| Legs | Leg numbers 1..n | 1,2,3,4 | 1,2,3,4 | PASS |
| Weights | Package volume from L x W x H x qty | 10.56 | 10.56 | PASS |
| Weights | Volumetric weight at 1:6000 (cm) | 1760 | 1760 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 2400 kg / 10.56 m3 | 2400 kg / 10.56 m3 | PASS |
| Weights | Chargeable W/M = max(CBM, tonnes) | 10.56 | 10.56 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L) prints as PDF | PDF from the instance template | "FCR / Multimodal Transport Document" printed, 5 KB PDF | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-15-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 4 revenue / 4 cost | 4 / 4 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 7650.4 / 5826.88 / 1823.52 | 7650.4 / 5826.88 / 1823.52 | PASS |
| Milestones | All milestones stored on the job | 7 | 7 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones (from the route legs) | milestones built | 6 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (AED, USD) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00797 (AED) untaxed / VAT / total | 3050 / 0 / 3050 | 3050 / 0 / 3050 | PASS |
| Invoice | Invoice INV/2026/00798 (USD) untaxed / VAT / total | 6820.8 / 0 / 6820.8 | 6820.8 / 0 / 6820.8 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 7650.4 | 7650.4 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 829.6, 500001 Cr 122.4, 500001 Cr 707.2; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 4 bill(s) | 4 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 5830.96 | 5830.96 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 544, 400001 Dr 544; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 1823.52 | 1823.52 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 829.6 (paid invoice, ex VAT) | 829.6 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",457,977698.6,733119.48,244579.12,635655.85,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_id | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** none

### 16. Road → Air → Sea → Road (one job) — PASS

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Hamburg Retail GmbH; SEA EXP LCL, D2D, DAP.
- Legs: 1. pickup ROA AESHJ→AEDXB (truck SHJ-3-10002); 2. pre_carriage AIR AEDXB→SGSIN (Emirates EK0354); 3. main_carriage SEA SGSIN→NLRTM (Maersk Line 711W); 4. delivery ROA NLRTM→DEHAM (truck HH-QA-5520).
- Cargo: 5 pcs 100x100x100 cm, 1500 kg → expected 1500 kg, 5 m3, volumetric 833.33 kg, chargeable 1500 kg, W/M 5.
- Revenue: Pickup 1 x 400 AED (VAT 0%); Pre Carriage 1500 x 2.2 USD (VAT 0%); Main Carriage 5 x 70 USD (VAT 0%); Delivery 1 x 480 EUR (VAT 0%).
- Cost: Pickup 1 x 280 AED from E2E-QA-Trucking LLC; Pre Carriage 1500 x 1.7 USD from E2E-QA-Air Cargo LLC; Main Carriage 5 x 50 USD from E2E-QA-Ocean Line LLC; Delivery 1 x 360 EUR from E2E-QA-EU Haulage GmbH.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; ROA AESHJ→AEDXB / AIR AEDXB→SGSIN / SEA SGSIN→NLRTM / ROA NLRTM→DEHAM
2. Enquiry logged as opportunity 459
3. Quote saved: SGP-2026-00409 — 4 legs, 4 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 627 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 4 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Print Packing list: "Packing List" printed, 3 KB PDF
11. Print Leg documents for multimodal legs (FCR / through B/L): "FCR / Multimodal Transport Document" printed, 5 KB PDF
12. Customs: 2 declaration(s) recorded (UAE export declaration; EU import declaration (NL))
13. 4 revenue and 4 cost charges came from the quote on conversion
14. Milestones recorded leg by leg: BKNGCONFM → DPRTK → DPRORG → DSGVSTRN → DPRTRN → ARVDEST → CRGDLV
15. Workaround: status set with Change Status to completed
16. Invoices posted: INV/2026/00799 AED 400; INV/2026/00800 USD 3650; INV/2026/00801 EUR 480
17. Customer paid invoice INV/2026/00799 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00409 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 4274.8 / 3263.16 / 1011.64 | 4274.8 / 3263.16 / 1011.64 | PASS |
| Quotation | Quote W/M = max(CBM, tonnes) | 5 | 5 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2,3,4 | 1,2,3,4 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 627 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00409-00454 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | pickup:ROA AESHJ-AEDXB \| pre_carriage:AIR AEDXB-SGSIN \| main_carriage:SEA SGSIN-NLRTM \| delivery:ROA NLRTM-DEHAM | pickup:[ROA] Road Freight Sharjah-Dubai, UAE \| pre_carriage:[AIR] Air Freight Dubai, UAE-Singapore \| main_carriage:[SEA] Sea Freight Singapore-Rotterdam \| delivery:[ROA] Road Freight Rotterdam-Hamburg | PASS |
| Legs | Leg numbers 1..n | 1,2,3,4 | 1,2,3,4 | PASS |
| Weights | Package volume from L x W x H x qty | 5 | 5 | PASS |
| Weights | Volumetric weight at 1:6000 (cm) | 833.33 | 833.33 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 1500 kg / 5 m3 | 1500 kg / 5 m3 | PASS |
| Weights | Chargeable W/M = max(CBM, tonnes) | 5 | 5 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L) prints as PDF | PDF from the instance template | "FCR / Multimodal Transport Document" printed, 5 KB PDF | PASS |
| Customs | Customs declaration and documents saved on the job | 2 document(s), DEC1 | 2 document(s), E2E-QA-16-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 4 revenue / 4 cost | 4 / 4 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 4274.8 / 3263.16 / 1011.64 | 4274.8 / 3263.16 / 1011.64 | PASS |
| Milestones | All milestones stored on the job | 7 | 7 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones (from the route legs) | milestones built | 7 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 3 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 3 invoices (AED, USD, EUR) | 3 invoices | PASS |
| Invoice | Invoice INV/2026/00799 (AED) untaxed / VAT / total | 400 / 0 / 400 | 400 / 0 / 400 | PASS |
| Invoice | Invoice INV/2026/00800 (USD) untaxed / VAT / total | 3650 / 0 / 3650 | 3650 / 0 / 3650 | PASS |
| Invoice | Invoice INV/2026/00801 (EUR) untaxed / VAT / total | 480 / 0 / 480 | 480 / 0 / 480 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 4274.8 | 4274.8 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 108.8, 500001 Cr 108.8; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 4 bill(s) | 4 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 3266.97 | 3266.97 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 79.97, 104041 Dr 3.81, 400001 Dr 76.16; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 1011.64 | 1011.64 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 108.8 (paid invoice, ex VAT) | 108.8 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",458,981973.4,736382.64,245590.76,636485.45,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_id | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** none

### 17. Multimodal with transshipment and carrier change — PASS

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Shanghai Buyers Co; SEA EXP FCL, D2P, CFR.
- Legs: 1. pickup ROA AEDXB→AEJEA (truck DXB-K-48214); 2. main_carriage SEA AEJEA→SGSIN (Maersk Line 624E); 3. transshipment SEA SGSIN→CNSHA (feeder carrier FE118N).
- Cargo: 1 x 40HC, 14000 kg, 62 m3 → expected 14000 kg, 62 m3, 2 TEU.
- Revenue: Pickup 1 x 1300 AED (VAT 0%); Main Carriage 1 x 1900 USD (VAT 0%); Others 1 x 300 USD (VAT 0%).
- Cost: Pickup 1 x 950 AED from E2E-QA-Trucking LLC; Main Carriage 1 x 1450 USD from E2E-QA-Ocean Line LLC; Others 1 x 220 USD from E2E-QA-Feeder Line LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; ROA AEDXB→AEJEA / SEA AEJEA→SGSIN / SEA SGSIN→CNSHA
2. Enquiry logged as opportunity 460
3. Quote saved: SGP-2026-00410 — 3 legs, 3 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 628 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 3 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Print Packing list: "Packing List" printed, 3 KB PDF
11. Print Leg documents for multimodal legs (FCR / through B/L): "FCR / Multimodal Transport Document" printed, 5 KB PDF
12. Customs: 1 declaration(s) recorded (Export declaration)
13. 3 revenue and 3 cost charges came from the quote on conversion
14. Milestones recorded leg by leg: BKNGCONFM → CNPKUPTK → DPRORG → DSGVSTRN → DPRTRN → ARVDEST → CRGDLV
15. Workaround: status set with Change Status to completed
16. Invoices posted: INV/2026/00802 AED 1300; INV/2026/00803 USD 2200
17. Customer paid invoice INV/2026/00802 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00410 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 2553.6 / 1928.4 / 625.2 | 2553.6 / 1928.4 / 625.2 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2,3 | 1,2,3 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 628 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00410-00455 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | pickup:ROA AEDXB-AEJEA \| main_carriage:SEA AEJEA-SGSIN \| transshipment:SEA SGSIN-CNSHA | pickup:[ROA] Road Freight Dubai, UAE-Jebel Ali \| main_carriage:[SEA] Sea Freight Jebel Ali-Singapore \| transshipment:[SEA] Sea Freight Singapore-Shanghai Hon | PASS |
| Legs | Leg numbers 1..n | 1,2,3 | 1,2,3 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 14000 kg / 62 m3 | 14000 kg / 62 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 2 | 2 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L) prints as PDF | PDF from the instance template | "FCR / Multimodal Transport Document" printed, 5 KB PDF | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-17-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 3 revenue / 3 cost | 3 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 2553.6 / 1928.4 / 625.2 | 2553.6 / 1928.4 / 625.2 | PASS |
| Milestones | All milestones stored on the job | 7 | 7 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones (from the route legs) | milestones built | 5 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (AED, USD) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00802 (AED) untaxed / VAT / total | 1300 / 0 / 1300 | 1300 / 0 / 1300 | PASS |
| Invoice | Invoice INV/2026/00803 (USD) untaxed / VAT / total | 2200 / 0 / 2200 | 2200 / 0 / 2200 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 2553.6 | 2553.6 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 353.6, 500001 Cr 353.6; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 1941.32 | 1941.32 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 271.32, 104041 Dr 12.92, 400001 Dr 258.4; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 625.2 | 625.2 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 353.6 (paid invoice, ex VAT) | 353.6 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",459,984527,738311.04,246215.96,636594.25,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_id", | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |
| Legs | Carrier change kept per leg (Maersk main, feeder on transshipment) | 2 different carriers | pickup:—/—, main_carriage:Maersk Line/624E, transshipment:MEDITERRANEAN SHIPPING (MSC)/FE118N | PASS |

**Defects:** none

### 18. Dangerous goods in each mode — PASS

**Test data**

- Sea: Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Mumbai Imports Pvt Ltd; SEA EXP FCL, P2P, CFR.
- Sea: Legs: 1. main_carriage SEA AEJEA→INNSA (Maersk Line 626W).
- Sea: Cargo: 1 x 20GP, 12000 kg, 25 m3 → expected 12000 kg, 25 m3, 1 TEU. DG UN1263 PAINT, class 3, flash 23 °C.
- Sea: Revenue: Main Carriage 1 x 1600 USD (VAT 0%); Others 1 x 350 USD (VAT 0%).
- Sea: Cost: Main Carriage 1 x 1200 USD from E2E-QA-Ocean Line LLC; Others 1 x 200 USD from E2E-QA-Ocean Line LLC.
- Air: Customer E2E-QA-Pharma Distribution LLC; shipper E2E-QA-Pharma Distribution LLC, consignee E2E-QA-London Retail Ltd; AIR EXP LSE, P2P, CPT.
- Air: Legs: 1. main_carriage AIR AEDXB→GBLHR (Emirates EK0009).
- Air: Cargo: 2 pcs 60x40x40 cm, 60 kg → expected 60 kg, 0.192 m3, volumetric 32 kg, chargeable 60 kg. DG UN1266 PERFUMERY PRODUCTS, class 3, flash 21 °C.
- Air: Revenue: Main Carriage 60 x 6.5 USD (VAT 0%); Others 1 x 120 USD (VAT 0%).
- Air: Cost: Main Carriage 60 x 4.8 USD from E2E-QA-Air Cargo LLC; Others 1 x 80 USD from E2E-QA-Air Cargo LLC.
- Road: Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Desert Retail FZE; ROA DOM FTL, D2D.
- Road: Legs: 1. main_carriage ROA AEJEA→AEAUH (truck DXB-T-ADR01).
- Road: Cargo: 10 pcs 120x100x120 cm, 8000 kg → expected 8000 kg, 14.4 m3, volumetric 2400 kg, chargeable 8000 kg. DG UN1203 GASOLINE, class 3, flash -43 °C.
- Road: Revenue: Trucking 1 x 2400 AED (VAT 5%); Others 1 x 500 AED (VAT 5%).
- Road: Cost: Trucking 1 x 1800 AED from E2E-QA-Trucking LLC.

**Steps performed**

1. [Sea] Customer E2E-QA-Gulf Trading LLC; SEA AEJEA→INNSA
2. [Sea] Enquiry logged as opportunity 461
3. [Sea] Quote saved: SGP-2026-00411 — 1 legs, 2 charge lines
4. [Sea] Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. [Sea] Customer acceptance recorded with Change Status -> accept (accept)
6. [Sea] Convert To Shipment: house 629 created
7. [Sea] Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
8. [Sea] Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. [Sea] Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. [Sea] Print Packing list: "Packing List" printed, 3 KB PDF
11. [Sea] 2 revenue and 2 cost charges came from the quote on conversion
12. [Sea] Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → CRGDLV
13. [Sea] Workaround: status set with Change Status to completed
14. [Sea] Invoices posted: INV/2026/00804 USD 1950
15. [Sea] Customer paid invoice INV/2026/00804 in full (in_payment)
16. [Air] Customer E2E-QA-Pharma Distribution LLC; AIR AEDXB→GBLHR
17. [Air] Enquiry logged as opportunity 462
18. [Air] Quote saved: SGP-2026-00412 — 1 legs, 2 charge lines
19. [Air] Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
20. [Air] Customer acceptance recorded with Change Status -> accept (accept)
21. [Air] Convert To Shipment: house 630 created
22. [Air] Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
23. [Air] Change Status: booked → confirmed → hawb_generated (now hawb_generated)
24. [Air] Print House Air Waybill (HAWB): "HAWB" printed, 1450 KB PDF
25. [Air] Print Packing list: "Packing List" printed, 3 KB PDF
26. [Air] 2 revenue and 2 cost charges came from the quote on conversion
27. [Air] Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → CRGDLV
28. [Air] Workaround: status set with Change Status to completed
29. [Air] Invoices posted: INV/2026/00805 USD 510
30. [Air] Customer paid invoice INV/2026/00805 in full (in_payment)
31. [Road] Customer E2E-QA-Gulf Trading LLC; ROA AEJEA→AEAUH
32. [Road] Enquiry logged as opportunity 463
33. [Road] Quote saved: SGP-2026-00413 — 1 legs, 2 charge lines
34. [Road] Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
35. [Road] Customer acceptance recorded with Change Status -> accept (accept)
36. [Road] Convert To Shipment: house 631 created
37. [Road] Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
38. [Road] Change Status: booked → confirmed → hlr_generated (now hlr_generated)
39. [Road] Print CMR / House Lorry Receipt: "CMR / Lorry Receipt" printed, 4 KB PDF
40. [Road] Print Packing list: "Packing List" printed, 3 KB PDF
41. [Road] 2 revenue and 1 cost charges came from the quote on conversion
42. [Road] Milestones recorded leg by leg: BKNGCONFM → DPRTK → CRGDLV
43. [Road] Workaround: status set with Change Status to completed
44. [Road] Invoices posted: INV/2026/00806 AED 3045
45. [Road] Customer paid invoice INV/2026/00806 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | [Sea] Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | [Sea] Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00411 | PASS |
| Quotation | [Sea] Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | [Sea] Quote estimated revenue / cost / profit (company currency) | 1950 / 1400 / 550 | 1950 / 1400 / 550 | PASS |
| Quotation | [Sea] Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | [Sea] Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | [Sea] Quote reaches Accepted | accept | accept | PASS |
| Booking | [Sea] Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 629 | PASS |
| Job file | [Sea] Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00411-00456 | PASS |
| Legs | [Sea] Every leg stored under the one job, in order, with its mode | main_carriage:SEA AEJEA-INNSA | main_carriage:[SEA] Sea Freight Jebel Ali-Jawaharlal N | PASS |
| Legs | [Sea] Leg numbers 1..n | 1 | 1 | PASS |
| Weights | [Sea] Job gross weight / volume rolled up from cargo lines | 12000 kg / 25 m3 | 12000 kg / 25 m3 | PASS |
| Weights | [Sea] TEU from containers (20' = 1, 40' = 2) | 1 | 1 | PASS |
| Documents | [Sea] Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | [Sea] House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | [Sea] Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Charges | [Sea] Convert To Shipment copies the quote charges | 2 revenue / 2 cost | 2 / 2 | PASS |
| Charges | [Sea] Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | [Sea] Job estimated revenue / cost / margin from all leg charges | 1950 / 1400 / 550 | 1950 / 1400 / 550 | PASS |
| Milestones | [Sea] All milestones stored on the job | 4 | 4 | PASS |
| Milestones | [Sea] Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | [Sea] Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | [Sea] Delivery milestone completes the job | completed | completed | PASS |
| Milestones | [Sea] Fetch Milestones (from the route legs) | milestones built | 2 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | [Sea] Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | [Sea] Invoice INV/2026/00804 (USD) untaxed / VAT / total | 1950 / 0 / 1950 | 1950 / 0 / 1950 | PASS |
| Invoice | [Sea] Invoices in company currency (USD) incl. VAT and conversion | 1950 | 1950 | PASS |
| Ledger | [Sea] Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 1950, 500001 Cr 350, 500001 Cr 1600; balance 0 | PASS |
| Bills | [Sea] Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | [Sea] Bills total in company currency incl. input VAT | 1400 | 1400 | PASS |
| Ledger | [Sea] Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 1400, 400001 Dr 200, 400001 Dr 1200; balance 0 | PASS |
| Profit | [Sea] Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 550 | 550 | PASS |
| Payment | [Sea] Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | [Sea] Job received revenue after payment | 1950 (paid invoice, ex VAT) | 1950 | PASS |
| Reports | [Sea] Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",460,986477,739711.04,246765.96,636947.85,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_id", | PASS |
| Reports | [Sea] Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | [Sea] Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | [Sea] Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | [Sea] Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | [Sea] Billing user cannot change operational data | denied | denied | PASS |
| Roles | [Sea] Salesman can open the quote | allowed | allowed | PASS |
| Validation | [Sea] Hazardous job without UN number / class is rejected | rejected with a message | Dangerous goods: enter the UN number and the hazard class before saving. | PASS |
| Enquiry | [Air] Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | [Air] Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00412 | PASS |
| Quotation | [Air] Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | [Air] Quote estimated revenue / cost / profit (company currency) | 510 / 368 / 142 | 510 / 368 / 142 | PASS |
| Quotation | [Air] Quote chargeable weight = max(gross, volume x 166.67) | 60 | 60 | PASS |
| Quotation | [Air] Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | [Air] Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | [Air] Quote reaches Accepted | accept | accept | PASS |
| Booking | [Air] Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 630 | PASS |
| Job file | [Air] Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | AIR-SGP-2026-00412-00457 | PASS |
| Legs | [Air] Every leg stored under the one job, in order, with its mode | main_carriage:AIR AEDXB-GBLHR | main_carriage:[AIR] Air Freight Dubai, UAE-Heathrow Apt | PASS |
| Legs | [Air] Leg numbers 1..n | 1 | 1 | PASS |
| Weights | [Air] Package volume from L x W x H x qty | 0.192 | 0.192 | PASS |
| Weights | [Air] Volumetric weight at 1:6000 (cm) | 32 | 32 | PASS |
| Weights | [Air] Job gross weight / volume rolled up from cargo lines | 60 kg / 0.192 m3 | 60 kg / 0.192 m3 | PASS |
| Weights | [Air] Chargeable weight = max(gross, volumetric) | 60 | 60 | PASS |
| Documents | [Air] Job moved to hawb_generated | hawb_generated | hawb_generated | PASS |
| Documents | [Air] House Air Waybill (HAWB) prints as PDF | PDF from the instance template | "HAWB" printed, 1450 KB PDF | PASS |
| Documents | [Air] Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Charges | [Air] Convert To Shipment copies the quote charges | 2 revenue / 2 cost | 2 / 2 | PASS |
| Charges | [Air] Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | [Air] Job estimated revenue / cost / margin from all leg charges | 510 / 368 / 142 | 510 / 368 / 142 | PASS |
| Milestones | [Air] All milestones stored on the job | 4 | 4 | PASS |
| Milestones | [Air] Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | [Air] Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | [Air] Delivery milestone completes the job | completed | completed | PASS |
| Milestones | [Air] Fetch Milestones (from the route legs) | milestones built | 2 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | [Air] Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | [Air] Invoice INV/2026/00805 (USD) untaxed / VAT / total | 510 / 0 / 510 | 510 / 0 / 510 | PASS |
| Invoice | [Air] Invoices in company currency (USD) incl. VAT and conversion | 510 | 510 | PASS |
| Ledger | [Air] Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 510, 500001 Cr 120, 500001 Cr 390; balance 0 | PASS |
| Bills | [Air] Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | [Air] Bills total in company currency incl. input VAT | 368 | 368 | PASS |
| Ledger | [Air] Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 368, 400001 Dr 80, 400001 Dr 288; balance 0 | PASS |
| Profit | [Air] Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 142 | 142 | PASS |
| Payment | [Air] Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | [Air] Job received revenue after payment | 510 (paid invoice, ex VAT) | 510 | PASS |
| Reports | [Air] Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Pharma Distribution LLC",34,22290.15,16248.1,6042.05,9180.15,0,{"model":"freight.house.shipment","name":"E2E-QA-Pharma Distribution LLC","domain":[["cl | PASS |
| Reports | [Air] Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | [Air] Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | [Air] Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | [Air] Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | [Air] Billing user cannot change operational data | denied | denied | PASS |
| Roles | [Air] Salesman can open the quote | allowed | allowed | PASS |
| Enquiry | [Road] Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | [Road] Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00413 | PASS |
| Quotation | [Road] Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | [Road] Quote estimated revenue / cost / profit (company currency) | 788.8 / 489.6 / 299.2 | 788.8 / 489.6 / 299.2 | PASS |
| Quotation | [Road] Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | [Road] Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | [Road] Quote reaches Accepted | accept | accept | PASS |
| Booking | [Road] Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 631 | PASS |
| Job file | [Road] Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | ROA-SGP-2026-00413-00458 | PASS |
| Legs | [Road] Every leg stored under the one job, in order, with its mode | main_carriage:ROA AEJEA-AEAUH | main_carriage:[ROA] Road Freight Jebel Ali-Abu Dhabi | PASS |
| Legs | [Road] Leg numbers 1..n | 1 | 1 | PASS |
| Weights | [Road] Package volume from L x W x H x qty | 14.4 | 14.4 | PASS |
| Weights | [Road] Job gross weight / volume rolled up from cargo lines | 8000 kg / 14.4 m3 | 8000 kg / 14.4 m3 | PASS |
| Documents | [Road] Job moved to hlr_generated | hlr_generated | hlr_generated | PASS |
| Documents | [Road] CMR / House Lorry Receipt prints as PDF | PDF from the instance template | "CMR / Lorry Receipt" printed, 4 KB PDF | PASS |
| Documents | [Road] Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Charges | [Road] Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | [Road] Convert To Shipment copies the quote charges | 2 revenue / 1 cost | 2 / 1 | PASS |
| Charges | [Road] Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | [Road] Job estimated revenue / cost / margin from all leg charges | 788.8 / 489.6 / 299.2 | 788.8 / 489.6 / 299.2 | PASS |
| Milestones | [Road] All milestones stored on the job | 3 | 3 | PASS |
| Milestones | [Road] Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | [Road] Delivery milestone completes the job | completed | completed | PASS |
| Milestones | [Road] Fetch Milestones (from the route legs) | milestones built | 2 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | [Road] Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | [Road] Invoice INV/2026/00806 (AED) untaxed / VAT / total | 2900 / 145 / 3045 | 2900 / 145 / 3045 | PASS |
| Invoice | [Road] Invoices in company currency (USD) incl. VAT and conversion | 828.24 | 828.24 | PASS |
| Ledger | [Road] Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 828.24, 201017 Cr 39.44, 500001 Cr 136, 500001 Cr 652.8; balance 0 | PASS |
| Bills | [Road] Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | [Road] Bills total in company currency incl. input VAT | 514.08 | 514.08 | PASS |
| Ledger | [Road] Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 514.08, 104041 Dr 24.48, 400001 Dr 489.6; balance 0 | PASS |
| Profit | [Road] Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 299.2 | 299.2 | PASS |
| Payment | [Road] Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | [Road] Job received revenue after payment | 788.8 (paid invoice, ex VAT) | 788.8 | PASS |
| Reports | [Road] Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",461,987265.8,740200.64,247065.16,638897.85,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_id | PASS |
| Reports | [Road] Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | [Road] Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | [Road] Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | [Road] Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | [Road] Billing user cannot change operational data | denied | denied | PASS |
| Roles | [Road] Salesman can open the quote | allowed | allowed | PASS |

**Defects:** none

### 19. Reefer / temperature-controlled cargo — PASS

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Rotterdam Wholesale BV, consignee E2E-QA-Gulf Trading LLC; SEA IMP FCL, P2D, FOB.
- Legs: 1. main_carriage SEA NLRTM→AEJEA (Maersk Line 628E).
- Cargo: 1 x 40RE, 22000 kg, 58 m3 → expected 22000 kg, 58 m3, 2 TEU. Reefer set -18 °C.
- Revenue: Main Carriage 1 x 3200 USD (VAT 0%); Others 3 x 85 USD (VAT 0%); Customs Clearance 1 x 450 AED (VAT 5%).
- Cost: Main Carriage 1 x 2500 USD from E2E-QA-Ocean Line LLC; Others 3 x 60 USD from E2E-QA-Ocean Line LLC; Customs Clearance 1 x 250 AED from E2E-QA-Customs Broker LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; SEA NLRTM→AEJEA
2. Enquiry logged as opportunity 464
3. Quote saved: SGP-2026-00414 — 1 legs, 3 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 632 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Print Packing list: "Packing List" printed, 3 KB PDF
11. Customs: 1 declaration(s) recorded (Import declaration (bill of entry))
12. 3 revenue and 3 cost charges came from the quote on conversion
13. Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → CUSREL → CRGDLV
14. Workaround: status set with Change Status to completed
15. Invoices posted: INV/2026/00807 USD 3455; INV/2026/00808 AED 472.5
16. Customer paid invoice INV/2026/00807 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00414 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 3577.4 / 2748 / 829.4 | 3577.4 / 2748 / 829.4 | PASS |
| Quotation | Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 632 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00414-00459 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:SEA NLRTM-AEJEA | main_carriage:[SEA] Sea Freight Rotterdam-Jebel Ali | PASS |
| Legs | Leg numbers 1..n | 1 | 1 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 22000 kg / 58 m3 | 22000 kg / 58 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 2 | 2 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-19-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 3 revenue / 3 cost | 3 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 3577.4 / 2748 / 829.4 | 3577.4 / 2748 / 829.4 | PASS |
| Milestones | All milestones stored on the job | 5 | 5 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones (from the route legs) | milestones built | 2 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (USD, AED) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00807 (USD) untaxed / VAT / total | 3455 / 0 / 3455 | 3455 / 0 / 3455 | PASS |
| Invoice | Invoice INV/2026/00808 (AED) untaxed / VAT / total | 450 / 22.5 / 472.5 | 450 / 22.5 / 472.5 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 3583.52 | 3583.52 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 3455, 500001 Cr 255, 500001 Cr 3200; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 2 bill(s) | 2 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 2751.4 | 2751.4 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 2680, 400001 Dr 180, 400001 Dr 2500; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 829.4 | 829.4 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 3455 (paid invoice, ex VAT) | 3455 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",462,990843.2,742948.64,247894.56,639686.65,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_id | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |
| Reefer | Reefer container recognised and set temperature kept | refrigerated, -18 / -15 | refrigerated, -18 / -15 | PASS |
| Validation | Reefer container without set temperature is rejected | rejected with a message | Reefer container: enter the set temperature. | PASS |

**Defects:** none

### 20. Oversized / out-of-gauge cargo — PASS

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Hamburg Retail GmbH; SEA EXP FCL, P2P, CFR.
- Legs: 1. main_carriage SEA AEJEA→DEHAM (Maersk Line 630W).
- Cargo: 1 x 40FR, 28000 kg, 40 m3 → expected 28000 kg, 40 m3, 2 TEU. OOG over height 60 cm, over width 35 cm.
- Revenue: Main Carriage 1 x 4800 USD (VAT 0%); Others 1 x 900 USD (VAT 0%).
- Cost: Main Carriage 1 x 3700 USD from E2E-QA-Ocean Line LLC; Others 1 x 650 USD from E2E-QA-Ocean Line LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; SEA AEJEA→DEHAM
2. Enquiry logged as opportunity 465
3. Quote saved: SGP-2026-00415 — 1 legs, 2 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 633 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Print Packing list: "Packing List" printed, 3 KB PDF
11. Customs: 1 declaration(s) recorded (Export declaration)
12. 2 revenue and 2 cost charges came from the quote on conversion
13. Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → CRGDLV
14. Workaround: status set with Change Status to completed
15. Invoices posted: INV/2026/00809 USD 5700
16. Customer paid invoice INV/2026/00809 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00415 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 5700 / 4350 / 1350 | 5700 / 4350 / 1350 | PASS |
| Quotation | Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 633 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00415-00460 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:SEA AEJEA-DEHAM | main_carriage:[SEA] Sea Freight Jebel Ali-Hamburg | PASS |
| Legs | Leg numbers 1..n | 1 | 1 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 28000 kg / 40 m3 | 28000 kg / 40 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 2 | 2 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-20-DEC1 | PASS |
| Charges | Convert To Shipment copies the quote charges | 2 revenue / 2 cost | 2 / 2 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 5700 / 4350 / 1350 | 5700 / 4350 / 1350 | PASS |
| Milestones | All milestones stored on the job | 4 | 4 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones (from the route legs) | milestones built | 2 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | Invoice INV/2026/00809 (USD) untaxed / VAT / total | 5700 / 0 / 5700 | 5700 / 0 / 5700 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 5700 | 5700 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 5700, 500001 Cr 900, 500001 Cr 4800; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 4350 | 4350 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 4350, 400001 Dr 650, 400001 Dr 3700; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 1350 | 1350 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 5700 (paid invoice, ex VAT) | 5700 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",463,996543.2,747298.64,249244.56,643141.65,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_id | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |
| OOG | Flat rack recognised as out-of-gauge, over-dimensions kept | OOG, over height 60, over width 35 | OOG, 60 / 35 | PASS |
| Validation | Flat rack without over-dimensions is flagged | warning on entry | warned: 40FR is an out-of-gauge container: enter the over length, width or height of the cargo. | PASS |

**Defects:** none

### 21. Split shipment (one booking, partial deliveries) — PASS

**Test data**

- House 1: Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Mumbai Imports Pvt Ltd; SEA EXP FCL, P2P, CFR.
- House 1: Legs: 1. main_carriage SEA AEJEA→INNSA (Maersk Line 632W).
- House 1: Cargo: 2 x 40HC, 24000 kg, 110 m3 → expected 24000 kg, 110 m3, 4 TEU.
- House 1: Revenue: Main Carriage 2 x 1800 USD (VAT 0%).
- House 1: Cost: Main Carriage 2 x 1350 USD from E2E-QA-Ocean Line LLC.
- House 2: Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Mumbai Imports Pvt Ltd; SEA EXP FCL, P2P, CFR.
- House 2: Legs: 1. main_carriage SEA AEJEA→INNSA (Maersk Line 632W).
- House 2: Cargo: 2 x 40HC, 24000 kg, 110 m3 → expected 24000 kg, 110 m3, 4 TEU.
- House 2: Revenue: Main Carriage 2 x 1800 USD (VAT 0%).
- House 2: Cost: Main Carriage 2 x 1350 USD from E2E-QA-Ocean Line LLC.

**Steps performed**

1. House 1: Customer E2E-QA-Gulf Trading LLC; SEA AEJEA→INNSA
2. House 1: Enquiry logged as opportunity 466
3. House 1: Quote saved: SGP-2026-00416 — 1 legs, 1 charge lines
4. House 1: Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. House 1: Customer acceptance recorded with Change Status -> accept (accept)
6. House 1: Convert To Shipment: house 634 created
7. House 1: Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
8. House 1: Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. House 1: Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. House 1: Print Packing list: "Packing List" printed, 3 KB PDF
11. House 1: Quote charges (7200) cover the whole quote; replaced with this shipment's share
12. House 1: 1 revenue and 1 cost charges entered (cost per leg vendor: E2E-QA-Ocean Line LLC)
13. House 1: Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → CRGDLV
14. House 1: Workaround: status set with Change Status to completed
15. House 1: Invoices posted: INV/2026/00810 USD 3600
16. House 1: Customer paid invoice INV/2026/00810 in full (in_payment)
17. House 2: Customer E2E-QA-Gulf Trading LLC; SEA AEJEA→INNSA
18. House 2: Convert To Shipment: house 635 created
19. House 2: Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
20. House 2: Change Status: booked → confirmed → hbl_generated (now hbl_generated)
21. House 2: Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
22. House 2: Print Packing list: "Packing List" printed, 3 KB PDF
23. House 2: Quote charges (7200) cover the whole quote; replaced with this shipment's share
24. House 2: 1 revenue and 1 cost charges entered (cost per leg vendor: E2E-QA-Ocean Line LLC)
25. House 2: Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → CRGDLV
26. House 2: Workaround: status set with Change Status to completed
27. House 2: Invoices posted: INV/2026/00811 USD 3600
28. House 2: Customer paid invoice INV/2026/00811 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | House 1: Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | House 1: Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00416 | PASS |
| Quotation | House 1: Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | House 1: Quote estimated revenue / cost / profit (company currency) | 7200 / 5400 / 1800 | 7200 / 5400 / 1800 | PASS |
| Quotation | House 1: Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | House 1: Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | House 1: Quote reaches Accepted | accept | accept | PASS |
| Booking | House 1: Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 634 | PASS |
| Job file | House 1: Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00416-00461 | PASS |
| Legs | House 1: Every leg stored under the one job, in order, with its mode | main_carriage:SEA AEJEA-INNSA | main_carriage:[SEA] Sea Freight Jebel Ali-Jawaharlal N | PASS |
| Legs | House 1: Leg numbers 1..n | 1 | 1 | PASS |
| Weights | House 1: Job gross weight / volume rolled up from cargo lines | 24000 kg / 110 m3 | 24000 kg / 110 m3 | PASS |
| Weights | House 1: TEU from containers (20' = 1, 40' = 2) | 4 | 4 | PASS |
| Documents | House 1: Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House 1: House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | House 1: Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Charges | House 1: Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | House 1: Job estimated revenue / cost / margin from all leg charges | 3600 / 2700 / 900 | 3600 / 2700 / 900 | PASS |
| Milestones | House 1: All milestones stored on the job | 4 | 4 | PASS |
| Milestones | House 1: Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | House 1: Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | House 1: Delivery milestone completes the job | completed | completed | PASS |
| Milestones | House 1: Fetch Milestones (from the route legs) | milestones built | 2 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | House 1: Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | House 1: Invoice INV/2026/00810 (USD) untaxed / VAT / total | 3600 / 0 / 3600 | 3600 / 0 / 3600 | PASS |
| Invoice | House 1: Invoices in company currency (USD) incl. VAT and conversion | 3600 | 3600 | PASS |
| Ledger | House 1: Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 3600, 500001 Cr 3600; balance 0 | PASS |
| Bills | House 1: Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | House 1: Bills total in company currency incl. input VAT | 2700 | 2700 | PASS |
| Ledger | House 1: Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 2700, 400001 Dr 2700; balance 0 | PASS |
| Profit | House 1: Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 900 | 900 | PASS |
| Payment | House 1: Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | House 1: Job received revenue after payment | 3600 (paid invoice, ex VAT) | 3600 | PASS |
| Reports | House 1: Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",464,1000143.2,749998.64,250144.56,648841.65,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_i | PASS |
| Reports | House 1: Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | House 1: Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | House 1: Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | House 1: Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | House 1: Billing user cannot change operational data | denied | denied | PASS |
| Roles | House 1: Salesman can open the quote | allowed | allowed | PASS |
| Booking | House 2: Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 635 | PASS |
| Job file | House 2: Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00416-00462 | PASS |
| Legs | House 2: Every leg stored under the one job, in order, with its mode | main_carriage:SEA AEJEA-INNSA | main_carriage:[SEA] Sea Freight Jebel Ali-Jawaharlal N | PASS |
| Legs | House 2: Leg numbers 1..n | 1 | 1 | PASS |
| Weights | House 2: Job gross weight / volume rolled up from cargo lines | 24000 kg / 110 m3 | 24000 kg / 110 m3 | PASS |
| Weights | House 2: TEU from containers (20' = 1, 40' = 2) | 4 | 4 | PASS |
| Documents | House 2: Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House 2: House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | House 2: Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Charges | House 2: Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | House 2: Job estimated revenue / cost / margin from all leg charges | 3600 / 2700 / 900 | 3600 / 2700 / 900 | PASS |
| Milestones | House 2: All milestones stored on the job | 4 | 4 | PASS |
| Milestones | House 2: Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | House 2: Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | House 2: Delivery milestone completes the job | completed | completed | PASS |
| Milestones | House 2: Fetch Milestones (from the route legs) | milestones built | 2 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | House 2: Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | House 2: Invoice INV/2026/00811 (USD) untaxed / VAT / total | 3600 / 0 / 3600 | 3600 / 0 / 3600 | PASS |
| Invoice | House 2: Invoices in company currency (USD) incl. VAT and conversion | 3600 | 3600 | PASS |
| Ledger | House 2: Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 3600, 500001 Cr 3600; balance 0 | PASS |
| Bills | House 2: Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | House 2: Bills total in company currency incl. input VAT | 2700 | 2700 | PASS |
| Ledger | House 2: Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 2700, 400001 Dr 2700; balance 0 | PASS |
| Profit | House 2: Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 900 | 900 | PASS |
| Payment | House 2: Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | House 2: Job received revenue after payment | 3600 (paid invoice, ex VAT) | 3600 | PASS |
| Reports | House 2: Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",465,1003743.2,752698.64,251044.56,652441.65,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_i | PASS |
| Reports | House 2: Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | House 2: Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | House 2: Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | House 2: Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | House 2: Billing user cannot change operational data | denied | denied | PASS |
| Roles | House 2: Salesman can open the quote | allowed | allowed | PASS |
| Split | Quote shows both partial shipments | 2 shipments | 2 linked, count 2 | PASS |
| Split | Partial shipments add up to the booked 4 x 40HC | 4 | 4 | PASS |

**Defects:** none

### 22. Multi-currency billing (AED, USD, EUR) — PASS

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Hamburg Exports GmbH, consignee E2E-QA-Gulf Trading LLC; SEA IMP FCL, P2D, FOB.
- Legs: 1. main_carriage SEA DEHAM→AEJEA (Maersk Line 634E); 2. delivery ROA AEJEA→AEDXB (truck DXB-K-11030).
- Cargo: 1 x 40HC, 16000 kg, 70 m3 → expected 16000 kg, 70 m3, 2 TEU.
- Revenue: Main Carriage 1 x 2200 EUR (VAT 0%); Others 1 x 300 USD (VAT 0%); Delivery 1 x 900 AED (VAT 0%); Customs Clearance 1 x 450 AED (VAT 5%).
- Cost: Main Carriage 1 x 1650 EUR from E2E-QA-Ocean Line LLC; Delivery 1 x 650 AED from E2E-QA-Trucking LLC; Customs Clearance 1 x 250 AED from E2E-QA-Customs Broker LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; SEA DEHAM→AEJEA / ROA AEJEA→AEDXB
2. Enquiry logged as opportunity 467
3. Quote saved: SGP-2026-00417 — 2 legs, 4 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 636 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 2 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Print Packing list: "Packing List" printed, 3 KB PDF
11. Print Leg documents for multimodal legs (FCR / through B/L): "FCR / Multimodal Transport Document" printed, 5 KB PDF
12. Customs: 1 declaration(s) recorded (Import declaration (bill of entry))
13. 4 revenue and 3 cost charges came from the quote on conversion
14. Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → CUSREL → CRGDLV
15. Workaround: status set with Change Status to completed
16. Invoices posted: INV/2026/00812 EUR 2200; INV/2026/00813 USD 300; INV/2026/00814 AED 1372.5
17. Customer paid invoice INV/2026/00812 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00417 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 3032.2 / 2018.55 / 1013.65 | 3032.2 / 2018.55 / 1013.65 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2 | 1,2 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 636 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00417-00463 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:SEA DEHAM-AEJEA \| delivery:ROA AEJEA-AEDXB | main_carriage:[SEA] Sea Freight Hamburg-Jebel Ali \| delivery:[ROA] Road Freight Jebel Ali-Dubai, UAE | PASS |
| Legs | Leg numbers 1..n | 1,2 | 1,2 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 16000 kg / 70 m3 | 16000 kg / 70 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 2 | 2 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L) prints as PDF | PDF from the instance template | "FCR / Multimodal Transport Document" printed, 5 KB PDF | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-22-DEC1 | PASS |
| Charges | Picking EUR on a charge fills the exchange rate | 1.075 | 1.075 | PASS |
| Charges | Convert To Shipment copies the quote charges | 4 revenue / 3 cost | 4 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 3032.2 / 2018.55 / 1013.65 | 3032.2 / 2018.55 / 1013.65 | PASS |
| Milestones | All milestones stored on the job | 5 | 5 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones (from the route legs) | milestones built | 4 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 3 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 3 invoices (EUR, USD, AED) | 3 invoices | PASS |
| Invoice | Invoice INV/2026/00812 (EUR) untaxed / VAT / total | 2200 / 0 / 2200 | 2200 / 0 / 2200 | PASS |
| Invoice | Invoice INV/2026/00813 (USD) untaxed / VAT / total | 300 / 0 / 300 | 300 / 0 / 300 | PASS |
| Invoice | Invoice INV/2026/00814 (AED) untaxed / VAT / total | 1350 / 22.5 / 1372.5 | 1350 / 22.5 / 1372.5 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 3038.32 | 3038.32 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 2365, 500001 Cr 2365; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 2030.79 | 2030.79 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 1773.75, 400001 Dr 1773.75; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 1013.65 | 1013.65 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 2365 (paid invoice, ex VAT) | 2365 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",466,1006775.4,754717.19,252058.21,656041.65,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_i | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** none

### 23. Cancelled or amended booking mid-transit — PASS

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Mumbai Imports Pvt Ltd; SEA EXP FCL, P2P, CFR.
- Legs: 1. main_carriage SEA AEJEA→INNSA (Maersk Line 636W).
- Cargo: 1 x 20GP, 15000 kg, 26 m3 → expected 15000 kg, 26 m3, 1 TEU.
- Revenue: Main Carriage 1 x 1400 USD (VAT 0%).
- Cost: Main Carriage 1 x 1050 USD from E2E-QA-Ocean Line LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; SEA AEJEA→INNSA
2. Enquiry logged as opportunity 468
3. Quote saved: SGP-2026-00418 — 1 legs, 1 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 637 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Print Packing list: "Packing List" printed, 3 KB PDF
11. 1 revenue and 1 cost charges came from the quote on conversion
12. Milestones recorded leg by leg: BKNGCONFM → DPRORG
13. Workaround: status set with Change Status to in_transit
14. Invoices posted: INV/2026/00815 USD 1400
15. Customer paid invoice INV/2026/00815 in full (in_payment)
16. Amended mid-transit: vessel voyage 636W -> 638W (roll-over), ETA +4 days
17. Cancel requested while in transit, with a posted invoice

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00418 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 1400 / 1050 / 350 | 1400 / 1050 / 350 | PASS |
| Quotation | Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 637 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00418-00464 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:SEA AEJEA-INNSA | main_carriage:[SEA] Sea Freight Jebel Ali-Jawaharlal N | PASS |
| Legs | Leg numbers 1..n | 1 | 1 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 15000 kg / 26 m3 | 15000 kg / 26 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 1 | 1 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list prints as PDF | PDF from the instance template | "Packing List" printed, 3 KB PDF | PASS |
| Charges | Convert To Shipment copies the quote charges | 1 revenue / 1 cost | 1 / 1 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 1400 / 1050 / 350 | 1400 / 1050 / 350 | PASS |
| Milestones | All milestones stored on the job | 2 | 2 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Fetch Milestones (from the route legs) | milestones built | 2 milestone(s) added or updated from the route legs and the master shipment. CargoesFlow (carrier tracking) is not connected on this server: carrier events are not pulled. | PASS |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | Invoice INV/2026/00815 (USD) untaxed / VAT / total | 1400 / 0 / 1400 | 1400 / 0 / 1400 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 1400 | 1400 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 1400, 500001 Cr 1400; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 1050 | 1050 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 1050, 400001 Dr 1050; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 350 | 350 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 1400 (paid invoice, ex VAT) | 1400 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",467,1008175.4,755767.19,252408.21,658406.65,0,{"model":"freight.house.shipment","name":"E2E-QA-Gulf Trading LLC","domain":[["client_i | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |
| Amend | Voyage and ETA amended mid-transit | 638W / new ETA | 638W / 2027-01-07 10:00:00 | PASS |
| Amend | Amendment logged on the job (who / when / old -> new) | change history entry | 6 messages | PASS |
| Cancel | Cancelling an in-transit, invoiced job is blocked or needs credit note | rejected with a message | This job has posted customer invoices (INV/2026/00815). Issue a credit note before cancelling it. | PASS |
| Cancel | A booking not yet shipped can be cancelled | cancelled | cancelled | PASS |

**Defects:** none

### 24. Missing or wrong data (validations) — PASS

**Test data**

- Negative tests on House Shipment, Routes, Quote and Charges with blank, negative and impossible values.

**Steps performed**

1. House shipment with no customer: refused: The following fields are invalid: Customer
2. Package with negative gross weight: refused: Weight cannot be negative.
3. Package with negative quantity / dimensions: refused: Quantity cannot be negative.
4. ETA earlier than ETD: refused: ETA cannot be earlier than ETD.
5. Impossible date (2026-13-45): refused: Internal error in the clone service
6. Leg arriving before it departs: refused: Route leg: ETA cannot be earlier than ETD.

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Validation | House shipment with no customer is rejected | rejected with a clear message | The following fields are invalid: Customer | PASS |
| Validation | Package with negative gross weight is rejected | rejected with a clear message | Weight cannot be negative. | PASS |
| Validation | Package with negative quantity / dimensions is rejected | rejected with a clear message | Quantity cannot be negative. | PASS |
| Validation | ETA earlier than ETD is rejected | rejected with a clear message | ETA cannot be earlier than ETD. | PASS |
| Validation | Impossible date (2026-13-45) is rejected | rejected with a clear message | Internal error in the clone service | PASS |
| Validation | Leg arriving before it departs is rejected | rejected with a clear message | Route leg: ETA cannot be earlier than ETD. | PASS |
| Validation | Leg without from / to location is rejected | rejected | The following fields are invalid: From Location, To Location | PASS |
| Validation | Quote charge with negative quantity is rejected | rejected | Charge quantity cannot be negative. | PASS |
| Validation | Revenue charge without customer / measurement basis is rejected | rejected (both are required) | The following fields are invalid: Measurement Basis, Debtor | PASS |
| Validation | A refused house leaves nothing behind | 536 houses | 536 houses | PASS |

**Defects:** none
