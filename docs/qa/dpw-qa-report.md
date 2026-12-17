# DP World clone – freight forwarding QA report

Run 2026-12-17 03:54 on the DP World Event Logistics clone (CargoFlo › SearatesERP DP World), working company 16.

**Method.** Each scenario is entered as an operator would, through the same server calls the screens make (`scripts/qa-dpw-scenarios.js`). Scenarios 1, 4 and 15 were also driven on screen (see "On-screen walkthrough"). Where a button is missing, the operator workaround is used so the rest of the lifecycle is still tested, and the gap is logged.

**Test data.** Every record name starts with `E2E-QA-` and is kept. VAT rule used: international transport and directly linked services are zero-rated (VAT 0%); domestic transport, customs clearance and local services are standard-rated (VAT 5%). Rates: 1 AED = 0.272 USD, 1 EUR = 1.075 USD (company 16 rates).

**Result.** 24 scenarios, 1252/1281 checks passed: 1 PASS, 23 PARTIAL, 0 FAIL. 2 distinct defects.

## Summary

| # | Scenario | Status | Checks passed | Defects |
|---|---|---|---|---|
| 1 | Sea – FCL export | **PARTIAL** | 50/51 | QA-01 |
| 2 | Sea – FCL import | **PARTIAL** | 45/46 | QA-01 |
| 3 | Sea – LCL / consolidation | **PARTIAL** | 90/92 | QA-01 |
| 4 | Air – export (MAWB + HAWB) | **PARTIAL** | 53/54 | QA-01 |
| 5 | Air – import | **PARTIAL** | 48/49 | QA-01 |
| 6 | Road – FTL domestic | **PARTIAL** | 40/41 | QA-01 |
| 7 | Road – LTL / groupage | **PARTIAL** | 78/80 | QA-01 |
| 8 | Road – cross-border UAE → KSA | **PARTIAL** | 43/44 | QA-01 |
| 9 | Road + Sea (truck to port, then ocean) | **PARTIAL** | 45/46 | QA-01 |
| 10 | Sea + Road (ocean, then truck delivery) | **PARTIAL** | 45/46 | QA-01 |
| 11 | Road + Air | **PARTIAL** | 48/49 | QA-01 |
| 12 | Air + Road | **PARTIAL** | 48/49 | QA-01 |
| 13 | Sea + Air (sea-air via Dubai) | **PARTIAL** | 48/49 | QA-01 |
| 14 | Road + Sea + Road (door to door) | **PARTIAL** | 46/47 | QA-01 |
| 15 | Road → Sea → Road → Air (one job) | **PARTIAL** | 48/49 | QA-01 |
| 16 | Road → Air → Sea → Road (one job) | **PARTIAL** | 49/50 | QA-01 |
| 17 | Multimodal with transshipment and carrier change | **PARTIAL** | 46/47 | QA-01 |
| 18 | Dangerous goods in each mode | **PARTIAL** | 124/127 | QA-01 |
| 19 | Reefer / temperature-controlled cargo | **PARTIAL** | 46/47 | QA-01 |
| 20 | Oversized / out-of-gauge cargo | **PARTIAL** | 42/44 | QA-01, QA-02 |
| 21 | Split shipment (one booking, partial deliveries) | **PARTIAL** | 73/75 | QA-01 |
| 22 | Multi-currency billing (AED, USD, EUR) | **PARTIAL** | 46/47 | QA-01 |
| 23 | Cancelled or amended booking mid-transit | **PARTIAL** | 42/43 | QA-01 |
| 24 | Missing or wrong data (validations) | **PASS** | 9/9 | — |

## Top issues to fix first


## All defects

| ID | Severity | Screen | Defect | Scenarios | Steps to reproduce |
|---|---|---|---|---|---|
| QA-01 | Medium | House Shipment | "Fetch Milestones" (carrier tracking) is not available | 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23 | Click Fetch Milestones on a house shipment: "not available in this build yet". |
| QA-02 | Low | House Shipment > Containers | Out-of-gauge (flat rack) container saves without over-dimensions | 20 | Add a 40FR container with no over length / width / height: it saves. |

## Missing features

- Quote-to-booking automation: approval workflow, publish to customer, convert quote to shipment / service job, revise quote, fetch buy/sell tariffs into the quote.
- Job numbering for quotes, house and master shipments (numbering sequences per mode and direction).
- Cargo and profit calculations on the job: package volume, volumetric weight (1:6000 air), chargeable weight, W/M, TEU, charge totals, estimated / received / due revenue, cost and margin, and their roll-up to the master.
- Consolidation tools: create master from house, attach / detach houses, fetch packages and containers from houses, cost apportionment from master to houses.
- Printed documents: House and Master B/L, HAWB / MAWB, CMR / lorry receipt, packing list, arrival notice, delivery order, cargo manifest, FCR / multimodal transport document.
- Carrier tracking integration (CargoesFlow sync, Fetch Milestones, vessel / flight number lookup) and milestone-driven status changes, plus customer-facing tracking.
- Validations a forwarding ERP needs: dangerous goods (UN number, class, packing group, segregation), reefer set-points, out-of-gauge dimensions, ETA after ETD, no negative weights or quantities.
- Single-currency invoicing of a multi-currency job (invoice currency with conversion of each charge), with exchange-rate defaults taken from the working company.
- Amendment control: change log on bookings, cancellation rules once cargo has moved or invoices exist (credit-note prompt).
- Role-based access designed for DP World: sales, operations and billing groups mapped to quotes, shipments and charges (today all DP World freight models use the Agency configuration permission).
- Warehousing (receiving, put-away, stock, release) and fleet management (vehicles, drivers, trip sheets, proof of delivery) — only Warehouse/Depot and truck number masters exist.
- Operational reports with output: Shipment Profit Report, Customer-wise / Shipper-wise / Volume reports (PDF/XLSX buttons), Invoice Analysis.

## On-screen walkthrough (scenarios 1, 4 and 15)

Driven in the built frontend (http://localhost:3200 › SearatesERP DP World) as an operator, keying through the real widgets (dropdown search, pick, Save, tabs, smart buttons).

### What happened, in order

1. **Quotes › Create (S1).** The form opened with no status highlighted and no input for Quotation Number, Customer, Date or Transport Mode. Only Sales Agent, Company, Tags, Pricing Team and Transit Days could be typed. A quote could not be keyed at all. Cause: new records got no default status, and the view locks Customer outside Draft. **Fixed during the run** (UI-03).
2. **House Shipment › Create (S1).** Typing "Sea" in Transport Mode returned "No records". The server log showed the search crashing ("Internal error in the clone service"): it filtered on a `display_name` column that 16 tables do not have. Hit: Transport Mode, Shipment Type, Cargo Type, Service Mode, Container Type, Event Type, Vessel, Commodity, House / Master Shipment pickers. **Fixed during the run** (UI-01).
3. **Origin Port / Destination Port** stayed empty ("No records") after picking Origin and Destination, for two reasons. The country the port list filters on was never filled when a location was picked. The form also sent many2one values as `[id, name]` in dropdown filters, where Odoo sends the id. **Both fixed during the run** (UI-02).
4. **Save** failed with "The following fields are invalid: Import Type". The required field is hidden on export jobs and had no default. Company, Sales Agent and Responsible also started empty. **Fixed during the run** (UI-03): the instance's own new-record defaults (status, company, user, Import Type, units...) were read with `default_get` and loaded. After the fix, S1 house #53 saved in status **Created**, with Company, Sales Agent and Responsible prefilled.
5. **Booking Ref / Nomination No** shows "New" after saving: no job number is generated (QA H_NUM, open).
6. **Packages tab** shows only "Delete All Packages": no container or package list and no "Add a line". Cargo cannot be entered on screen. Cause: the lists are hidden unless Packaging Mode is set, and the clone never computes it from the cargo type (UI-04, open).
7. **Routing tab** shows "0 line(s)" (S15 house #33: "4 line(s)") as plain text. Legs cannot be viewed, added or edited. Cause: the extracted form has no inline list for Routing, and the clone does not fall back to the leg model's own list view (UI-05, open). The same applies to other one-to-many tabs without an inline list.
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
| UI-04 | Critical | House Shipment › Packages | Container / package lists hidden (Packaging Mode never computed), cargo cannot be entered | Open |
| UI-05 | Critical | House Shipment › Routing (and other tabs without an inline list) | Legs show as "N line(s)" text only, cannot be added or opened | Open |
| UI-06 | Medium | House / Master smart buttons | Revenue Charges, Cost Charges, Houses, Documents counters show 0 | Open |
| UI-07 | Low | House Shipment form | Party block misaligned and inputs squeezed at 1024 px | Open |
| UI-08 | Low | Smart button › charge list | Opens under the Settings app menu, losing the Operations breadcrumb | Open |
| UI-09 | Medium | Quotes list | Status column blank for every quote | Open |
| UI-10 | Low | Origin / Destination dropdowns | Locations cannot be found by UN/LOCODE (AEDXB); three "Dubai" entries look alike. Display matches the live data; search by code unverified on the live instance | Open |

## Setup

- Working company DP WORLD EVENT LOGISTICS FZE (id 16), currency USD
- Exchange rates (company 16): 1 AED = 0.272 USD, 1 EUR = 1.075 USD
- Role user e2e-qa-ops@cargoflo.test in group "Operations / Operation Manager"
- Role user e2e-qa-billing@cargoflo.test in group "Invoicing / Billing"
- Role user e2e-qa-sales@cargoflo.test in group "Sales & CRM / Salesman"

| Check | Expected | Actual | Result |
|---|---|---|---|
| Customers and vendors created in Contacts and found again | 24 parties | 24 parties, e.g. E2E-QA-Gulf Trading LLC | PASS |
| Real DP World taxes available | found | found | PASS |
| Real DP World charge products available | found | found | PASS |

## Scenario details

### 1. Sea – FCL export — PARTIAL

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Mumbai Imports Pvt Ltd; SEA EXP FCL, D2P, CFR.
- Legs: 1. pickup ROA AEDXB→AEJEA (truck DXB-K-48213); 2. main_carriage SEA AEJEA→INNSA (Maersk Line 612W).
- Cargo: 2 x 40HC, 24000 kg, 110 m3 → expected 24000 kg, 110 m3, 4 TEU.
- Revenue: Main Carriage 2 x 1800 USD (VAT 0%); Pickup 1 x 1500 AED (VAT 0%); Documentation 1 x 150 USD (VAT 0%); Customs Clearance 1 x 350 AED (VAT 5%).
- Cost: Main Carriage 2 x 1350 USD from E2E-QA-Ocean Line LLC; Pickup 1 x 1100 AED from E2E-QA-Trucking LLC; Customs Clearance 1 x 200 AED from E2E-QA-Customs Broker LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; ROA AEDXB→AEJEA / SEA AEJEA→INNSA
2. Enquiry logged as opportunity 139
3. Quote saved: SGP-2026-00082 — 2 legs, 4 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 192 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 2 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Customs: 1 declaration(s) recorded (Export declaration)
11. 4 revenue and 3 cost charges came from the quote on conversion
12. Milestones recorded leg by leg: BKNGCONFM → CNPKUPTK → DPRORG → ARVDEST → CRGDLV
13. Workaround: status set with Change Status to completed
14. Invoices posted: INV/2026/00242 USD 3750; INV/2026/00243 AED 1867.5
15. Customer paid invoice INV/2026/00242 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Defaults | New crm.prospect.opportunity prefills company / responsible / sales agent | prefilled | prefilled | PASS |
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Defaults | New shipment.quote prefills company / responsible / sales agent | prefilled | prefilled | PASS |
| Defaults | New shipment.quote starts in its first status (draft) | draft | draft | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00082 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 4253.2 / 3053.6 / 1199.6 | 4253.2 / 3053.6 / 1199.6 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2 | 1,2 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 192 | PASS |
| Defaults | New freight.house.shipment prefills company / responsible / sales agent | prefilled | prefilled | PASS |
| Defaults | New freight.house.shipment starts in its first status (created) | created | created | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00082-00103 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | pickup:ROA AEDXB-AEJEA \| main_carriage:SEA AEJEA-INNSA | pickup:[ROA] Road Freight Dubai, UAE-Jebel Ali \| main_carriage:[SEA] Sea Freight Jebel Ali-Jawaharlal N | PASS |
| Legs | Leg numbers 1..n | 1,2 | 1,2 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 24000 kg / 110 m3 | 24000 kg / 110 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 4 | 4 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L): not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-1-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 4 revenue / 3 cost | 4 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 4253.2 / 3053.6 / 1199.6 | 4253.2 / 3053.6 / 1199.6 | PASS |
| Milestones | All milestones stored on the job | 5 | 5 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (USD, AED) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00242 (USD) untaxed / VAT / total | 3750 / 0 / 3750 | 3750 / 0 / 3750 | PASS |
| Invoice | Invoice INV/2026/00243 (AED) untaxed / VAT / total | 1850 / 17.5 / 1867.5 | 1850 / 17.5 / 1867.5 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 4257.96 | 4257.96 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 3750, 500001 Cr 150, 500001 Cr 3600; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 3071.28 | 3071.28 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 2700, 400001 Dr 2700; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 1199.6 | 1199.6 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 3750 (paid invoice, ex VAT) | 3750 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",159,210456.48,156133.39,54323.09,137086.33,0] | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 2. Sea – FCL import — PARTIAL

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Hamburg Exports GmbH, consignee E2E-QA-Gulf Trading LLC; SEA IMP FCL, P2D, FOB.
- Legs: 1. main_carriage SEA DEHAM→AEJEA (Maersk Line 614E); 2. delivery ROA AEJEA→AEDXB (truck DXB-K-11029).
- Cargo: 1 x 20GP, 18000 kg, 28 m3 → expected 18000 kg, 28 m3, 1 TEU.
- Revenue: Main Carriage 1 x 2100 USD (VAT 0%); Delivery 1 x 900 AED (VAT 0%); Customs Clearance 1 x 450 AED (VAT 5%); Others 1 x 600 AED (VAT 5%).
- Cost: Main Carriage 1 x 1700 USD from E2E-QA-Ocean Line LLC; Delivery 1 x 650 AED from E2E-QA-Trucking LLC; Customs Clearance 1 x 250 AED from E2E-QA-Customs Broker LLC; Others 1 x 480 AED from E2E-QA-Ocean Line LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; SEA DEHAM→AEJEA / ROA AEJEA→AEDXB
2. Enquiry logged as opportunity 140
3. Quote saved: SGP-2026-00083 — 2 legs, 4 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 193 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 2 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Customs: 1 declaration(s) recorded (Import declaration (bill of entry))
11. 4 revenue and 4 cost charges came from the quote on conversion
12. Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → DSGVS → CUSREL → CRGDLV
13. Workaround: status set with Change Status to completed
14. Invoices posted: INV/2026/00244 USD 2100; INV/2026/00245 AED 2002.5
15. Customer paid invoice INV/2026/00244 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00083 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 2630.4 / 2075.36 / 555.04 | 2630.4 / 2075.36 / 555.04 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2 | 1,2 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 193 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00083-00104 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:SEA DEHAM-AEJEA \| delivery:ROA AEJEA-AEDXB | main_carriage:[SEA] Sea Freight Hamburg-Jebel Ali \| delivery:[ROA] Road Freight Jebel Ali-Dubai, UAE | PASS |
| Legs | Leg numbers 1..n | 1,2 | 1,2 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 18000 kg / 28 m3 | 18000 kg / 28 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 1 | 1 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L): not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-2-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 4 revenue / 4 cost | 4 / 4 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 2630.4 / 2075.36 / 555.04 | 2630.4 / 2075.36 / 555.04 | PASS |
| Milestones | All milestones stored on the job | 6 | 6 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (USD, AED) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00244 (USD) untaxed / VAT / total | 2100 / 0 / 2100 | 2100 / 0 / 2100 | PASS |
| Invoice | Invoice INV/2026/00245 (AED) untaxed / VAT / total | 1950 / 52.5 / 2002.5 | 1950 / 52.5 / 2002.5 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 2644.68 | 2644.68 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 2100, 500001 Cr 2100; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 4 bill(s) | 4 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 2094.13 | 2094.13 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 1700, 400001 Dr 1700; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 555.04 | 555.04 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 2100 (paid invoice, ex VAT) | 2100 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",160,213086.88,158208.75,54878.13,140836.33,0] | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 3. Sea – LCL / consolidation — PARTIAL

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
2. House 1: Enquiry logged as opportunity 141
3. House 1: Quote saved: SGP-2026-00084 — 1 legs, 3 charge lines
4. House 1: Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. House 1: Customer acceptance recorded with Change Status -> accept (accept)
6. House 1: Convert To Shipment: house 194 created
7. House 1: Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
8. House 1: Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. House 1: Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. House 1: 2 revenue and 1 cost charges came from the quote on conversion
11. House 1: Milestones recorded leg by leg: BKNGCONFM → CRGARVCFS → DPRORG → ARVDEST → CRGDLV
12. House 1: Workaround: status set with Change Status to completed
13. House 1: Invoices posted: INV/2026/00246 USD 885
14. House 1: Customer paid invoice INV/2026/00246 in full (in_payment)
15. House 2: Customer E2E-QA-Desert Retail FZE; SEA AEJEA→SGSIN
16. House 2: Enquiry logged as opportunity 142
17. House 2: Quote saved: SGP-2026-00085 — 1 legs, 3 charge lines
18. House 2: Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
19. House 2: Customer acceptance recorded with Change Status -> accept (accept)
20. House 2: Convert To Shipment: house 195 created
21. House 2: Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
22. Houses 194, 195 attached by setting the master on each house
23. House 2: Change Status: booked → confirmed → hbl_generated (now hbl_generated)
24. House 2: Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
25. House 2: 2 revenue and 1 cost charges came from the quote on conversion
26. House 2: Milestones recorded leg by leg: BKNGCONFM → CRGARVCFS → DPRORG → ARVDEST → CRGDLV
27. House 2: Workaround: status set with Change Status to completed
28. House 2: Invoices posted: INV/2026/00247 USD 385.95
29. House 2: Customer paid invoice INV/2026/00247 in full (in_payment)
30. "Adjust to House" on the master cost: houses' cost 144, 55.28 -> 144, 1655.28

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | House 1: Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | House 1: Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00084 | PASS |
| Quotation | House 1: Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | House 1: Quote estimated revenue / cost / profit (company currency) | 885 / 144 / 741 | 885 / 144 / 741 | PASS |
| Quotation | House 1: Quote W/M = max(CBM, tonnes) | 18 | 18 | PASS |
| Quotation | House 1: Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | House 1: Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | House 1: Quote reaches Accepted | accept | accept | PASS |
| Booking | House 1: Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 194 | PASS |
| Job file | House 1: Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00084-00105 | PASS |
| Legs | House 1: Every leg stored under the one job, in order, with its mode | main_carriage:SEA AEJEA-SGSIN | main_carriage:[SEA] Sea Freight Jebel Ali-Singapore | PASS |
| Legs | House 1: Leg numbers 1..n | 1 | 1 | PASS |
| Weights | House 1: Package volume from L x W x H x qty | 18 | 18 | PASS |
| Weights | House 1: Job gross weight / volume rolled up from cargo lines | 4500 kg / 18 m3 | 4500 kg / 18 m3 | PASS |
| Weights | House 1: Chargeable W/M = max(CBM, tonnes) | 18 | 18 | PASS |
| Documents | House 1: Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House 1: House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | House 1: Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Charges | House 1: Convert To Shipment copies the quote charges | 2 revenue / 1 cost | 2 / 1 | PASS |
| Charges | House 1: Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | House 1: Job estimated revenue / cost / margin from all leg charges | 885 / 144 / 741 | 885 / 144 / 741 | PASS |
| Milestones | House 1: All milestones stored on the job | 5 | 5 | PASS |
| Milestones | House 1: Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | House 1: Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | House 1: Delivery milestone completes the job | completed | completed | PASS |
| Milestones | House 1: Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | House 1: Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | House 1: Invoice INV/2026/00246 (USD) untaxed / VAT / total | 885 / 0 / 885 | 885 / 0 / 885 | PASS |
| Invoice | House 1: Invoices in company currency (USD) incl. VAT and conversion | 885 | 885 | PASS |
| Ledger | House 1: Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 885, 500001 Cr 75, 500001 Cr 810; balance 0 | PASS |
| Bills | House 1: Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | House 1: Bills total in company currency incl. input VAT | 144 | 144 | PASS |
| Ledger | House 1: Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 144, 400001 Dr 144; balance 0 | PASS |
| Profit | House 1: Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 741 | 741 | PASS |
| Payment | House 1: Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | House 1: Job received revenue after payment | 885 (paid invoice, ex VAT) | 885 | PASS |
| Reports | House 1: Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",161,213971.88,158352.75,55619.13,142936.33,0] | PASS |
| Reports | House 1: Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | House 1: Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | House 1: Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | House 1: Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | House 1: Billing user cannot change operational data | denied | denied | PASS |
| Roles | House 1: Salesman can open the quote | allowed | allowed | PASS |
| Enquiry | House 2: Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | House 2: Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00085 | PASS |
| Quotation | House 2: Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | House 2: Quote estimated revenue / cost / profit (company currency) | 385.95 / 55.28 / 330.67 | 385.95 / 55.28 / 330.67 | PASS |
| Quotation | House 2: Quote W/M = max(CBM, tonnes) | 6.912 | 6.912 | PASS |
| Quotation | House 2: Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | House 2: Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | House 2: Quote reaches Accepted | accept | accept | PASS |
| Booking | House 2: Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 195 | PASS |
| Job file | House 2: Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00085-00106 | PASS |
| Legs | House 2: Every leg stored under the one job, in order, with its mode | main_carriage:SEA AEJEA-SGSIN | main_carriage:[SEA] Sea Freight Jebel Ali-Singapore | PASS |
| Legs | House 2: Leg numbers 1..n | 1 | 1 | PASS |
| Weights | House 2: Package volume from L x W x H x qty | 6.912 | 6.912 | PASS |
| Weights | House 2: Job gross weight / volume rolled up from cargo lines | 2000 kg / 6.912 m3 | 2000 kg / 6.912 m3 | PASS |
| Weights | House 2: Chargeable W/M = max(CBM, tonnes) | 6.912 | 6.912 | PASS |
| Master | "Create Master Shipment" from the house | master created and house attached | master 17 | PASS |
| Master | "Attach Houses" on the master | houses attached | ok | PASS |
| Master | Master shows its houses and consolidated weight | 2 houses, 6500 kg | 2 linked, count 2, 6500 kg (houses hold 6500) | PASS |
| Documents | House 2: Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House 2: House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | House 2: Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Charges | House 2: Convert To Shipment copies the quote charges | 2 revenue / 1 cost | 2 / 1 | PASS |
| Charges | House 2: Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | House 2: Job estimated revenue / cost / margin from all leg charges | 385.95 / 55.28 / 330.67 | 385.95 / 55.28 / 330.67 | PASS |
| Milestones | House 2: All milestones stored on the job | 5 | 5 | PASS |
| Milestones | House 2: Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | House 2: Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | House 2: Delivery milestone completes the job | completed | completed | PASS |
| Milestones | House 2: Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | House 2: Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | House 2: Invoice INV/2026/00247 (USD) untaxed / VAT / total | 385.95 / 0 / 385.95 | 385.95 / 0 / 385.95 | PASS |
| Invoice | House 2: Invoices in company currency (USD) incl. VAT and conversion | 385.95 | 385.95 | PASS |
| Ledger | House 2: Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 385.95, 500001 Cr 75, 500001 Cr 310.95; balance 0 | PASS |
| Bills | House 2: Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | House 2: Bills total in company currency incl. input VAT | 55.28 | 55.28 | PASS |
| Ledger | House 2: Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 55.28, 400001 Dr 55.28; balance 0 | PASS |
| Profit | House 2: Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 330.67 | 330.67 | PASS |
| Payment | House 2: Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | House 2: Job received revenue after payment | 385.95 (paid invoice, ex VAT) | 385.95 | PASS |
| Reports | House 2: Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Desert Retail FZE",11,1903.06,1970.74,-67.68,1517.11,0] | PASS |
| Reports | House 2: Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | House 2: Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | House 2: Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | House 2: Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | House 2: Billing user cannot change operational data | denied | denied | PASS |
| Roles | House 2: Salesman can open the quote | allowed | allowed | PASS |
| Master | Consolidation cost on the master | 1600 estimated cost | 1600 estimated, 1600 charges | PASS |
| Master | Vendor bill from the master cost | bill posted | bill 830 | PASS |
| Master | Master cost apportioned to its houses ("Adjust to House") | houses carry 1600 more in total | 1600 added | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 4. Air – export (MAWB + HAWB) — PARTIAL

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-London Retail Ltd; AIR EXP LSE, D2P, CPT.
- Legs: 1. pickup ROA AESHJ→AEDXB (truck SHJ-3-22871); 2. main_carriage AIR AEDXB→GBLHR (Emirates EK0003).
- Cargo: 4 pcs 100x80x60 cm, 120 kg → expected 120 kg, 1.92 m3, volumetric 320 kg, chargeable 320 kg.
- Revenue: Main Carriage 320 x 4.5 USD (VAT 0%); Pickup 1 x 450 AED (VAT 0%); Documentation 1 x 35 USD (VAT 0%); Customs Clearance 1 x 250 AED (VAT 5%).
- Cost: Main Carriage 320 x 3.4 USD from E2E-QA-Air Cargo LLC; Pickup 1 x 300 AED from E2E-QA-Trucking LLC; Customs Clearance 1 x 150 AED from E2E-QA-Customs Broker LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; ROA AESHJ→AEDXB / AIR AEDXB→GBLHR
2. Enquiry logged as opportunity 143
3. Quote saved: SGP-2026-00086 — 2 legs, 4 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 196 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 2 legs came from the quote
8. Houses 196 attached by setting the master on each house
9. No Emirates MAWB stock with free numbers; created one with 5 numbers (5 lines generated)
10. MAWB 176-96961933 assigned to the master
11. Change Status: booked → confirmed → hawb_generated (now hawb_generated)
12. Print House Air Waybill (HAWB): "HAWB" printed, 1450 KB PDF
13. Customs: 1 declaration(s) recorded (Export declaration)
14. 4 revenue and 3 cost charges came from the quote on conversion
15. Milestones recorded leg by leg: BKNGCONFM → DPRTK → DPRORG → ARVDEST → CRGDLV
16. Workaround: status set with Change Status to completed
17. Invoices posted: INV/2026/00248 USD 1475; INV/2026/00249 AED 712.5
18. Customer paid invoice INV/2026/00248 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00086 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 1665.4 / 1210.4 / 455 | 1665.4 / 1210.4 / 455 | PASS |
| Quotation | Quote chargeable weight = max(gross, volume x 166.67) | 320 | 320 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2 | 1,2 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 196 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | AIR-SGP-2026-00086-00107 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | pickup:ROA AESHJ-AEDXB \| main_carriage:AIR AEDXB-GBLHR | pickup:[ROA] Road Freight Sharjah-Dubai, UAE \| main_carriage:[AIR] Air Freight Dubai, UAE-Heathrow Apt | PASS |
| Legs | Leg numbers 1..n | 1,2 | 1,2 | PASS |
| Weights | Package volume from L x W x H x qty | 1.92 | 1.92 | PASS |
| Weights | Volumetric weight at 1:6000 (cm) | 320 | 320 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 120 kg / 1.92 m3 | 120 kg / 1.92 m3 | PASS |
| Weights | Chargeable weight = max(gross, volumetric) | 320 | 320 | PASS |
| Master | "Create Master Shipment" from the house | master created and house attached | master 18 | PASS |
| Master | "Attach Houses" on the master | houses attached | ok | PASS |
| Master | Master shows its houses and consolidated weight | 1 houses, 120 kg | 1 linked, count 1, 120 kg (houses hold 120) | PASS |
| MAWB | New MAWB stock generates its MAWB numbers | 5 numbers | 5 | PASS |
| MAWB | MAWB taken from stock and marked used on the master | MAWB number assigned, stock line used | Fetch MAWB Stocks: ok; picked 176-96961933: status used -> used, linked master 18 | PASS |
| Documents | Job moved to hawb_generated | hawb_generated | hawb_generated | PASS |
| Documents | House Air Waybill (HAWB) prints as PDF | PDF from the instance template | "HAWB" printed, 1450 KB PDF | PASS |
| Documents | Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L): not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-4-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 4 revenue / 3 cost | 4 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 1665.4 / 1210.4 / 455 | 1665.4 / 1210.4 / 455 | PASS |
| Milestones | All milestones stored on the job | 5 | 5 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (USD, AED) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00248 (USD) untaxed / VAT / total | 1475 / 0 / 1475 | 1475 / 0 / 1475 | PASS |
| Invoice | Invoice INV/2026/00249 (AED) untaxed / VAT / total | 700 / 12.5 / 712.5 | 700 / 12.5 / 712.5 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 1668.8 | 1668.8 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 1475, 500001 Cr 35, 500001 Cr 1440; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 1216.52 | 1216.52 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 1088, 400001 Dr 1088; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 455 | 455 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 1475 (paid invoice, ex VAT) | 1475 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",162,215637.28,159563.15,56074.13,143821.33,0] | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 5. Air – import — PARTIAL

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Paris Fashion SAS, consignee E2E-QA-Gulf Trading LLC; AIR IMP LSE, P2D, FCA.
- Legs: 1. main_carriage AIR FRCDG→AEDXB (Emirates EK0074); 2. delivery ROA AEDXB→AEJEA (truck DXB-K-30111).
- Cargo: 2 pcs 120x80x100 cm, 450 kg → expected 450 kg, 1.92 m3, volumetric 320 kg, chargeable 450 kg.
- Revenue: Main Carriage 450 x 3.8 USD (VAT 0%); Customs Clearance 1 x 300 AED (VAT 5%); Delivery 1 x 350 AED (VAT 0%).
- Cost: Main Carriage 450 x 3 USD from E2E-QA-Air Cargo LLC; Customs Clearance 1 x 150 AED from E2E-QA-Customs Broker LLC; Delivery 1 x 250 AED from E2E-QA-Trucking LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; AIR FRCDG→AEDXB / ROA AEDXB→AEJEA
2. Enquiry logged as opportunity 144
3. Quote saved: SGP-2026-00087 — 2 legs, 3 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 197 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 2 legs came from the quote
8. Change Status: booked → confirmed → hawb_generated (now hawb_generated)
9. Print House Air Waybill (HAWB): "HAWB" printed, 1450 KB PDF
10. Customs: 1 declaration(s) recorded (Import declaration (bill of entry))
11. 3 revenue and 3 cost charges came from the quote on conversion
12. Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → CUSREL → CRGDLV
13. Workaround: status set with Change Status to completed
14. Invoices posted: INV/2026/00250 USD 1710; INV/2026/00251 AED 665
15. Customer paid invoice INV/2026/00250 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00087 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 1886.8 / 1458.8 / 428 | 1886.8 / 1458.8 / 428 | PASS |
| Quotation | Quote chargeable weight = max(gross, volume x 166.67) | 450 | 450 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2 | 1,2 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 197 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | AIR-SGP-2026-00087-00108 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:AIR FRCDG-AEDXB \| delivery:ROA AEDXB-AEJEA | main_carriage:[AIR] Air Freight Charles-de-G-Dubai, UAE \| delivery:[ROA] Road Freight Dubai, UAE-Jebel Ali | PASS |
| Legs | Leg numbers 1..n | 1,2 | 1,2 | PASS |
| Weights | Package volume from L x W x H x qty | 1.92 | 1.92 | PASS |
| Weights | Volumetric weight at 1:6000 (cm) | 320 | 320 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 450 kg / 1.92 m3 | 450 kg / 1.92 m3 | PASS |
| Weights | Chargeable weight = max(gross, volumetric) | 450 | 450 | PASS |
| Documents | Job moved to hawb_generated | hawb_generated | hawb_generated | PASS |
| Documents | House Air Waybill (HAWB) prints as PDF | PDF from the instance template | "HAWB" printed, 1450 KB PDF | PASS |
| Documents | Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L): not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-5-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 3 revenue / 3 cost | 3 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 1886.8 / 1458.8 / 428 | 1886.8 / 1458.8 / 428 | PASS |
| Milestones | All milestones stored on the job | 5 | 5 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (USD, AED) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00250 (USD) untaxed / VAT / total | 1710 / 0 / 1710 | 1710 / 0 / 1710 | PASS |
| Invoice | Invoice INV/2026/00251 (AED) untaxed / VAT / total | 650 / 15 / 665 | 650 / 15 / 665 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 1890.88 | 1890.88 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 1710, 500001 Cr 1710; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 1464.24 | 1464.24 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 1350, 400001 Dr 1350; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 428 | 428 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 1710 (paid invoice, ex VAT) | 1710 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",163,217524.08,161021.95,56502.13,145296.33,0] | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 6. Road – FTL domestic — PARTIAL

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Desert Retail FZE; ROA DOM FTL, D2D.
- Legs: 1. main_carriage ROA AEJEA→AEAUH (truck DXB-T-77120).
- Cargo: 18 pcs 120x100x160 cm, 22000 kg → expected 22000 kg, 34.56 m3, volumetric 5760 kg, chargeable 22000 kg.
- Revenue: Trucking 1 x 1800 AED (VAT 5%).
- Cost: Trucking 1 x 1350 AED from E2E-QA-Trucking LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; ROA AEJEA→AEAUH
2. Enquiry logged as opportunity 145
3. Quote saved: SGP-2026-00088 — 1 legs, 1 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 198 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
8. Change Status: booked → confirmed → hlr_generated (now hlr_generated)
9. 1 revenue and 1 cost charges came from the quote on conversion
10. Milestones recorded leg by leg: BKNGCONFM → DPRTK → CRGDLV
11. Workaround: status set with Change Status to completed
12. Invoices posted: INV/2026/00252 AED 1890
13. Customer paid invoice INV/2026/00252 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00088 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 489.6 / 367.2 / 122.4 | 489.6 / 367.2 / 122.4 | PASS |
| Quotation | Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 198 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | ROA-SGP-2026-00088-00109 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:ROA AEJEA-AEAUH | main_carriage:[ROA] Road Freight Jebel Ali-Abu Dhabi | PASS |
| Legs | Leg numbers 1..n | 1 | 1 | PASS |
| Weights | Package volume from L x W x H x qty | 34.56 | 34.56 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 22000 kg / 34.56 m3 | 22000 kg / 34.56 m3 | PASS |
| Documents | Job moved to hlr_generated | hlr_generated | hlr_generated | PASS |
| Documents | CMR / House Lorry Receipt: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Documents | Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 1 revenue / 1 cost | 1 / 1 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 489.6 / 367.2 / 122.4 | 489.6 / 367.2 / 122.4 | PASS |
| Milestones | All milestones stored on the job | 3 | 3 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | Invoice INV/2026/00252 (AED) untaxed / VAT / total | 1800 / 90 / 1890 | 1800 / 90 / 1890 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 514.08 | 514.08 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 514.08, 201017 Cr 24.48, 500001 Cr 489.6; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 385.56 | 385.56 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 385.56, 104041 Dr 18.36, 400001 Dr 367.2; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 122.4 | 122.4 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 489.6 (paid invoice, ex VAT) | 489.6 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",164,218013.68,161389.15,56624.53,147006.33,0] | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 7. Road – LTL / groupage — PARTIAL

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
2. House 1: Enquiry logged as opportunity 146
3. House 1: Quote saved: SGP-2026-00089 — 1 legs, 1 charge lines
4. House 1: Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. House 1: Customer acceptance recorded with Change Status -> accept (accept)
6. House 1: Convert To Shipment: house 199 created
7. House 1: Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
8. House 1: Change Status: booked → confirmed → hlr_generated (now hlr_generated)
9. House 1: 1 revenue and 0 cost charges came from the quote on conversion
10. House 1: Milestones recorded leg by leg: BKNGCONFM → DPRTK → CRGDLV
11. House 1: Workaround: status set with Change Status to completed
12. House 1: Invoices posted: INV/2026/00253 AED 924
13. House 1: Customer paid invoice INV/2026/00253 in full (in_payment)
14. House 2: Customer E2E-QA-Desert Retail FZE; ROA AESHJ→AEAUH
15. House 2: Enquiry logged as opportunity 147
16. House 2: Quote saved: SGP-2026-00090 — 1 legs, 1 charge lines
17. House 2: Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
18. House 2: Customer acceptance recorded with Change Status -> accept (accept)
19. House 2: Convert To Shipment: house 200 created
20. House 2: Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
21. Houses 199, 200 attached by setting the master on each house
22. House 2: Change Status: booked → confirmed → hlr_generated (now hlr_generated)
23. House 2: 1 revenue and 0 cost charges came from the quote on conversion
24. House 2: Milestones recorded leg by leg: BKNGCONFM → DPRTK → CRGDLV
25. House 2: Workaround: status set with Change Status to completed
26. House 2: Invoices posted: INV/2026/00254 AED 462
27. House 2: Customer paid invoice INV/2026/00254 in full (in_payment)
28. "Adjust to House" on the master cost: houses' cost 0, 0 -> 149.6, 149.6

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | House 1: Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | House 1: Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00089 | PASS |
| Quotation | House 1: Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | House 1: Quote estimated revenue / cost / profit (company currency) | 239.36 / 0 / 239.36 | 239.36 / 0 / 239.36 | PASS |
| Quotation | House 1: Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | House 1: Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | House 1: Quote reaches Accepted | accept | accept | PASS |
| Booking | House 1: Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 199 | PASS |
| Job file | House 1: Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | ROA-SGP-2026-00089-00110 | PASS |
| Legs | House 1: Every leg stored under the one job, in order, with its mode | main_carriage:ROA AEDXB-AEAUH | main_carriage:[ROA] Road Freight Dubai, UAE-Abu Dhabi | PASS |
| Legs | House 1: Leg numbers 1..n | 1 | 1 | PASS |
| Weights | House 1: Package volume from L x W x H x qty | 4.8 | 4.8 | PASS |
| Weights | House 1: Job gross weight / volume rolled up from cargo lines | 1800 kg / 4.8 m3 | 1800 kg / 4.8 m3 | PASS |
| Documents | House 1: Job moved to hlr_generated | hlr_generated | hlr_generated | PASS |
| Documents | House 1: CMR / House Lorry Receipt: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Documents | House 1: Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Charges | House 1: Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | House 1: Convert To Shipment copies the quote charges | 1 revenue / 0 cost | 1 / 0 | PASS |
| Charges | House 1: Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | House 1: Job estimated revenue / cost / margin from all leg charges | 239.36 / 0 / 239.36 | 239.36 / 0 / 239.36 | PASS |
| Milestones | House 1: All milestones stored on the job | 3 | 3 | PASS |
| Milestones | House 1: Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | House 1: Delivery milestone completes the job | completed | completed | PASS |
| Milestones | House 1: Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | House 1: Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | House 1: Invoice INV/2026/00253 (AED) untaxed / VAT / total | 880 / 44 / 924 | 880 / 44 / 924 | PASS |
| Invoice | House 1: Invoices in company currency (USD) incl. VAT and conversion | 251.33 | 251.33 | PASS |
| Ledger | House 1: Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 251.33, 201017 Cr 11.97, 500001 Cr 239.36; balance 0 | PASS |
| Payment | House 1: Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | House 1: Job received revenue after payment | 239.36 (paid invoice, ex VAT) | 239.36 | PASS |
| Reports | House 1: Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",165,218253.04,161389.15,56863.89,147495.93,0] | PASS |
| Reports | House 1: Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | House 1: Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | House 1: Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | House 1: Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | House 1: Billing user cannot change operational data | denied | denied | PASS |
| Roles | House 1: Salesman can open the quote | allowed | allowed | PASS |
| Enquiry | House 2: Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | House 2: Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00090 | PASS |
| Quotation | House 2: Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | House 2: Quote estimated revenue / cost / profit (company currency) | 119.68 / 0 / 119.68 | 119.68 / 0 / 119.68 | PASS |
| Quotation | House 2: Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | House 2: Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | House 2: Quote reaches Accepted | accept | accept | PASS |
| Booking | House 2: Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 200 | PASS |
| Job file | House 2: Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | ROA-SGP-2026-00090-00111 | PASS |
| Legs | House 2: Every leg stored under the one job, in order, with its mode | main_carriage:ROA AESHJ-AEAUH | main_carriage:[ROA] Road Freight Sharjah-Abu Dhabi | PASS |
| Legs | House 2: Leg numbers 1..n | 1 | 1 | PASS |
| Weights | House 2: Package volume from L x W x H x qty | 2.4 | 2.4 | PASS |
| Weights | House 2: Job gross weight / volume rolled up from cargo lines | 900 kg / 2.4 m3 | 900 kg / 2.4 m3 | PASS |
| Master | "Create Master Shipment" from the house | master created and house attached | master 19 | PASS |
| Master | "Attach Houses" on the master | houses attached | ok | PASS |
| Master | Master shows its houses and consolidated weight | 2 houses, 2700 kg | 2 linked, count 2, 2700 kg (houses hold 2700) | PASS |
| Documents | House 2: Job moved to hlr_generated | hlr_generated | hlr_generated | PASS |
| Documents | House 2: CMR / House Lorry Receipt: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Documents | House 2: Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Charges | House 2: Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | House 2: Convert To Shipment copies the quote charges | 1 revenue / 0 cost | 1 / 0 | PASS |
| Charges | House 2: Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | House 2: Job estimated revenue / cost / margin from all leg charges | 119.68 / 0 / 119.68 | 119.68 / 0 / 119.68 | PASS |
| Milestones | House 2: All milestones stored on the job | 3 | 3 | PASS |
| Milestones | House 2: Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | House 2: Delivery milestone completes the job | completed | completed | PASS |
| Milestones | House 2: Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | House 2: Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | House 2: Invoice INV/2026/00254 (AED) untaxed / VAT / total | 440 / 22 / 462 | 440 / 22 / 462 | PASS |
| Invoice | House 2: Invoices in company currency (USD) incl. VAT and conversion | 125.66 | 125.66 | PASS |
| Ledger | House 2: Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 125.66, 201017 Cr 5.98, 500001 Cr 119.68; balance 0 | PASS |
| Payment | House 2: Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | House 2: Job received revenue after payment | 119.68 (paid invoice, ex VAT) | 119.68 | PASS |
| Reports | House 2: Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Desert Retail FZE",12,2022.74,3570.74,-1548,1903.06,0] | PASS |
| Reports | House 2: Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | House 2: Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | House 2: Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | House 2: Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | House 2: Billing user cannot change operational data | denied | denied | PASS |
| Roles | House 2: Salesman can open the quote | allowed | allowed | PASS |
| Master | Consolidation cost on the master | 299.2 estimated cost | 299.2 estimated, 299.2 charges | PASS |
| Master | Vendor bill from the master cost | bill posted | bill 850 | PASS |
| Master | Master cost apportioned to its houses ("Adjust to House") | houses carry 299.2 more in total | 299.2 added | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 8. Road – cross-border UAE → KSA — PARTIAL

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Riyadh Distribution Co; ROA EXP FTL, D2D, DAP.
- Legs: 1. main_carriage ROA AEJEA→SARUH (truck DXB-T-55018).
- Cargo: 20 pcs 120x100x150 cm, 16000 kg → expected 16000 kg, 36 m3, volumetric 6000 kg, chargeable 16000 kg.
- Revenue: Trucking 1 x 5200 AED (VAT 0%); Customs Clearance 1 x 350 AED (VAT 5%); Others 1 x 320 USD (VAT 0%).
- Cost: Trucking 1 x 4100 AED from E2E-QA-KSA Transport Co; Customs Clearance 1 x 200 AED from E2E-QA-Customs Broker LLC; Others 1 x 250 USD from E2E-QA-KSA Transport Co.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; ROA AEJEA→SARUH
2. Enquiry logged as opportunity 148
3. Quote saved: SGP-2026-00091 — 1 legs, 3 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 201 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
8. Change Status: booked → confirmed → hlr_generated (now hlr_generated)
9. Customs: 2 declaration(s) recorded (UAE export + KSA import declaration; KSA import declaration (FASAH))
10. 3 revenue and 3 cost charges came from the quote on conversion
11. Milestones recorded leg by leg: BKNGCONFM → DPRTK → CUSREL → CUSREL → CRGDLV
12. Workaround: status set with Change Status to completed
13. Invoices posted: INV/2026/00255 AED 5567.5; INV/2026/00256 USD 320
14. Customer paid invoice INV/2026/00255 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00091 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 1829.6 / 1419.6 / 410 | 1829.6 / 1419.6 / 410 | PASS |
| Quotation | Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 201 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | ROA-SGP-2026-00091-00112 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:ROA AEJEA-SARUH | main_carriage:[ROA] Road Freight Jebel Ali-Riyadh | PASS |
| Legs | Leg numbers 1..n | 1 | 1 | PASS |
| Weights | Package volume from L x W x H x qty | 36 | 36 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 16000 kg / 36 m3 | 16000 kg / 36 m3 | PASS |
| Documents | Job moved to hlr_generated | hlr_generated | hlr_generated | PASS |
| Documents | CMR / House Lorry Receipt: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Documents | Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Customs | Customs declaration and documents saved on the job | 2 document(s), DEC1 | 2 document(s), E2E-QA-8-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 3 revenue / 3 cost | 3 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 1829.6 / 1419.6 / 410 | 1829.6 / 1419.6 / 410 | PASS |
| Milestones | All milestones stored on the job | 5 | 5 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (AED, USD) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00255 (AED) untaxed / VAT / total | 5550 / 17.5 / 5567.5 | 5550 / 17.5 / 5567.5 | PASS |
| Invoice | Invoice INV/2026/00256 (USD) untaxed / VAT / total | 320 / 0 / 320 | 320 / 0 / 320 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 1834.36 | 1834.36 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 1514.36, 201017 Cr 4.76, 500001 Cr 95.2, 500001 Cr 1414.4; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 1422.32 | 1422.32 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 1115.2, 400001 Dr 1115.2; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 410 | 410 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 1509.6 (paid invoice, ex VAT) | 1509.6 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",166,220082.64,162958.35,57124.29,147735.29,0] | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 9. Road + Sea (truck to port, then ocean) — PARTIAL

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Rotterdam Wholesale BV; SEA EXP FCL, D2P, CFR.
- Legs: 1. pre_carriage ROA AEAUH→AEJEA (truck AUH-1-44120); 2. main_carriage SEA AEJEA→NLRTM (Maersk Line 618W).
- Cargo: 1 x 40HC, 15000 kg, 60 m3 → expected 15000 kg, 60 m3, 2 TEU.
- Revenue: Pre Carriage 1 x 1200 AED (VAT 0%); Main Carriage 1 x 2600 USD (VAT 0%).
- Cost: Pre Carriage 1 x 900 AED from E2E-QA-Trucking LLC; Main Carriage 1 x 2000 USD from E2E-QA-Ocean Line LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; ROA AEAUH→AEJEA / SEA AEJEA→NLRTM
2. Enquiry logged as opportunity 149
3. Quote saved: SGP-2026-00092 — 2 legs, 2 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 202 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 2 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Customs: 1 declaration(s) recorded (Export declaration)
11. 2 revenue and 2 cost charges came from the quote on conversion
12. Milestones recorded leg by leg: BKNGCONFM → CNPKUPTK → DPRORG → ARVDEST → CRGDLV
13. Workaround: status set with Change Status to completed
14. Invoices posted: INV/2026/00257 AED 1200; INV/2026/00258 USD 2600
15. Customer paid invoice INV/2026/00257 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00092 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 2926.4 / 2244.8 / 681.6 | 2926.4 / 2244.8 / 681.6 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2 | 1,2 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 202 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00092-00113 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | pre_carriage:ROA AEAUH-AEJEA \| main_carriage:SEA AEJEA-NLRTM | pre_carriage:[ROA] Road Freight Abu Dhabi-Jebel Ali \| main_carriage:[SEA] Sea Freight Jebel Ali-Rotterdam | PASS |
| Legs | Leg numbers 1..n | 1,2 | 1,2 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 15000 kg / 60 m3 | 15000 kg / 60 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 2 | 2 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L): not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-9-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 2 revenue / 2 cost | 2 / 2 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 2926.4 / 2244.8 / 681.6 | 2926.4 / 2244.8 / 681.6 | PASS |
| Milestones | All milestones stored on the job | 5 | 5 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (AED, USD) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00257 (AED) untaxed / VAT / total | 1200 / 0 / 1200 | 1200 / 0 / 1200 | PASS |
| Invoice | Invoice INV/2026/00258 (USD) untaxed / VAT / total | 2600 / 0 / 2600 | 2600 / 0 / 2600 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 2926.4 | 2926.4 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 326.4, 500001 Cr 326.4; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 2 bill(s) | 2 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 2257.04 | 2257.04 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 257.04, 104041 Dr 12.24, 400001 Dr 244.8; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 681.6 | 681.6 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 326.4 (paid invoice, ex VAT) | 326.4 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",167,223009.04,165203.15,57805.89,149244.89,0] | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 10. Sea + Road (ocean, then truck delivery) — PARTIAL

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Shanghai Manufacturing Co, consignee E2E-QA-Gulf Trading LLC; SEA IMP FCL, P2D, FOB.
- Legs: 1. main_carriage SEA CNSHA→AEJEA (Maersk Line 620E); 2. on_carriage ROA AEJEA→AEAUH (truck AUH-1-50551).
- Cargo: 2 x 20GP, 30000 kg, 56 m3 → expected 30000 kg, 56 m3, 2 TEU.
- Revenue: Main Carriage 2 x 1500 USD (VAT 0%); On Carriage 2 x 750 AED (VAT 0%); Customs Clearance 1 x 450 AED (VAT 5%).
- Cost: Main Carriage 2 x 1150 USD from E2E-QA-Ocean Line LLC; On Carriage 2 x 550 AED from E2E-QA-Trucking LLC; Customs Clearance 1 x 250 AED from E2E-QA-Customs Broker LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; SEA CNSHA→AEJEA / ROA AEJEA→AEAUH
2. Enquiry logged as opportunity 150
3. Quote saved: SGP-2026-00093 — 2 legs, 3 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 203 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 2 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Customs: 1 declaration(s) recorded (Import declaration (bill of entry))
11. 3 revenue and 3 cost charges came from the quote on conversion
12. Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → CUSREL → CRGDLV
13. Workaround: status set with Change Status to completed
14. Invoices posted: INV/2026/00259 USD 3000; INV/2026/00260 AED 1972.5
15. Customer paid invoice INV/2026/00259 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00093 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 3530.4 / 2667.2 / 863.2 | 3530.4 / 2667.2 / 863.2 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2 | 1,2 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 203 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00093-00114 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:SEA CNSHA-AEJEA \| on_carriage:ROA AEJEA-AEAUH | main_carriage:[SEA] Sea Freight Shanghai Hon-Jebel Ali \| on_carriage:[ROA] Road Freight Jebel Ali-Abu Dhabi | PASS |
| Legs | Leg numbers 1..n | 1,2 | 1,2 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 30000 kg / 56 m3 | 30000 kg / 56 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 2 | 2 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L): not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-10-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 3 revenue / 3 cost | 3 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 3530.4 / 2667.2 / 863.2 | 3530.4 / 2667.2 / 863.2 | PASS |
| Milestones | All milestones stored on the job | 5 | 5 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (USD, AED) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00259 (USD) untaxed / VAT / total | 3000 / 0 / 3000 | 3000 / 0 / 3000 | PASS |
| Invoice | Invoice INV/2026/00260 (AED) untaxed / VAT / total | 1950 / 22.5 / 1972.5 | 1950 / 22.5 / 1972.5 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 3536.52 | 3536.52 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 3000, 500001 Cr 3000; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 2685.56 | 2685.56 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 2300, 400001 Dr 2300; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 863.2 | 863.2 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 3000 (paid invoice, ex VAT) | 3000 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",168,226539.44,167870.35,58669.09,149571.29,0] | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 11. Road + Air — PARTIAL

**Test data**

- Customer E2E-QA-Pharma Distribution LLC; shipper E2E-QA-Pharma Distribution LLC, consignee E2E-QA-London Retail Ltd; AIR EXP LSE, D2P, CPT.
- Legs: 1. pre_carriage ROA AEAUH→AEDXB (truck AUH-1-61230); 2. main_carriage AIR AEDXB→GBLHR (Emirates EK0001).
- Cargo: 10 pcs 60x50x40 cm, 150 kg → expected 150 kg, 1.2 m3, volumetric 200 kg, chargeable 200 kg.
- Revenue: Pre Carriage 1 x 500 AED (VAT 0%); Main Carriage 200 x 4.2 USD (VAT 0%).
- Cost: Pre Carriage 1 x 350 AED from E2E-QA-Trucking LLC; Main Carriage 200 x 3.1 USD from E2E-QA-Air Cargo LLC.

**Steps performed**

1. Customer E2E-QA-Pharma Distribution LLC; ROA AEAUH→AEDXB / AIR AEDXB→GBLHR
2. Enquiry logged as opportunity 151
3. Quote saved: SGP-2026-00094 — 2 legs, 2 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 204 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 2 legs came from the quote
8. Change Status: booked → confirmed → hawb_generated (now hawb_generated)
9. Print House Air Waybill (HAWB): "HAWB" printed, 1450 KB PDF
10. Customs: 1 declaration(s) recorded (Export declaration)
11. 2 revenue and 2 cost charges came from the quote on conversion
12. Milestones recorded leg by leg: BKNGCONFM → DPRTK → DPRORG → ARVDEST → CRGDLV
13. Workaround: status set with Change Status to completed
14. Invoices posted: INV/2026/00261 AED 500; INV/2026/00262 USD 840
15. Customer paid invoice INV/2026/00261 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00094 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 976 / 715.2 / 260.8 | 976 / 715.2 / 260.8 | PASS |
| Quotation | Quote chargeable weight = max(gross, volume x 166.67) | 200 | 200 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2 | 1,2 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 204 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | AIR-SGP-2026-00094-00115 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | pre_carriage:ROA AEAUH-AEDXB \| main_carriage:AIR AEDXB-GBLHR | pre_carriage:[ROA] Road Freight Abu Dhabi-Dubai, UAE \| main_carriage:[AIR] Air Freight Dubai, UAE-Heathrow Apt | PASS |
| Legs | Leg numbers 1..n | 1,2 | 1,2 | PASS |
| Weights | Package volume from L x W x H x qty | 1.2 | 1.2 | PASS |
| Weights | Volumetric weight at 1:6000 (cm) | 200 | 200 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 150 kg / 1.2 m3 | 150 kg / 1.2 m3 | PASS |
| Weights | Chargeable weight = max(gross, volumetric) | 200 | 200 | PASS |
| Documents | Job moved to hawb_generated | hawb_generated | hawb_generated | PASS |
| Documents | House Air Waybill (HAWB) prints as PDF | PDF from the instance template | "HAWB" printed, 1450 KB PDF | PASS |
| Documents | Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L): not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-11-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 2 revenue / 2 cost | 2 / 2 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 976 / 715.2 / 260.8 | 976 / 715.2 / 260.8 | PASS |
| Milestones | All milestones stored on the job | 5 | 5 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (AED, USD) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00261 (AED) untaxed / VAT / total | 500 / 0 / 500 | 500 / 0 / 500 | PASS |
| Invoice | Invoice INV/2026/00262 (USD) untaxed / VAT / total | 840 / 0 / 840 | 840 / 0 / 840 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 976 | 976 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 136, 500001 Cr 136; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 2 bill(s) | 2 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 719.96 | 719.96 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 99.96, 104041 Dr 4.76, 400001 Dr 95.2; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 260.8 | 260.8 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 136 (paid invoice, ex VAT) | 136 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Pharma Distribution LLC",11,5434.15,3964.9,1469.25,1938.15,0] | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 12. Air + Road — PARTIAL

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Paris Fashion SAS, consignee E2E-QA-Muscat Traders LLC; AIR CTD LSE, P2D, DAP.
- Legs: 1. main_carriage AIR FRCDG→AEDXB (Emirates EK0076); 2. on_carriage ROA AEDXB→OMMCT (truck DXB-T-60412).
- Cargo: 3 pcs 120x100x120 cm, 900 kg → expected 900 kg, 4.32 m3, volumetric 720 kg, chargeable 900 kg.
- Revenue: Main Carriage 900 x 3.6 USD (VAT 0%); On Carriage 1 x 1900 AED (VAT 0%); Customs Clearance 1 x 600 AED (VAT 5%).
- Cost: Main Carriage 900 x 2.9 USD from E2E-QA-Air Cargo LLC; On Carriage 1 x 1400 AED from E2E-QA-Oman Transport LLC; Customs Clearance 1 x 300 AED from E2E-QA-Customs Broker LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; AIR FRCDG→AEDXB / ROA AEDXB→OMMCT
2. Enquiry logged as opportunity 152
3. Quote saved: SGP-2026-00095 — 2 legs, 3 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 205 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 2 legs came from the quote
8. Change Status: booked → confirmed → hawb_generated (now hawb_generated)
9. Print House Air Waybill (HAWB): "HAWB" printed, 1450 KB PDF
10. Customs: 1 declaration(s) recorded (Transit declaration)
11. 3 revenue and 3 cost charges came from the quote on conversion
12. Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → DPRTK → CUSREL → CRGDLV
13. Workaround: status set with Change Status to completed
14. Invoices posted: INV/2026/00263 USD 3240; INV/2026/00264 AED 2530
15. Customer paid invoice INV/2026/00263 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00095 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 3920 / 3072.4 / 847.6 | 3920 / 3072.4 / 847.6 | PASS |
| Quotation | Quote chargeable weight = max(gross, volume x 166.67) | 900 | 900 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2 | 1,2 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 205 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | AIR-SGP-2026-00095-00116 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:AIR FRCDG-AEDXB \| on_carriage:ROA AEDXB-OMMCT | main_carriage:[AIR] Air Freight Charles-de-G-Dubai, UAE \| on_carriage:[ROA] Road Freight Dubai, UAE-Muscat | PASS |
| Legs | Leg numbers 1..n | 1,2 | 1,2 | PASS |
| Weights | Package volume from L x W x H x qty | 4.32 | 4.32 | PASS |
| Weights | Volumetric weight at 1:6000 (cm) | 720 | 720 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 900 kg / 4.32 m3 | 900 kg / 4.32 m3 | PASS |
| Weights | Chargeable weight = max(gross, volumetric) | 900 | 900 | PASS |
| Documents | Job moved to hawb_generated | hawb_generated | hawb_generated | PASS |
| Documents | House Air Waybill (HAWB) prints as PDF | PDF from the instance template | "HAWB" printed, 1450 KB PDF | PASS |
| Documents | Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L): not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-12-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 3 revenue / 3 cost | 3 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 3920 / 3072.4 / 847.6 | 3920 / 3072.4 / 847.6 | PASS |
| Milestones | All milestones stored on the job | 6 | 6 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (USD, AED) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00263 (USD) untaxed / VAT / total | 3240 / 0 / 3240 | 3240 / 0 / 3240 | PASS |
| Invoice | Invoice INV/2026/00264 (AED) untaxed / VAT / total | 2500 / 30 / 2530 | 2500 / 30 / 2530 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 3928.16 | 3928.16 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 3240, 500001 Cr 3240; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 3076.48 | 3076.48 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 2610, 400001 Dr 2610; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 847.6 | 847.6 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 3240 (paid invoice, ex VAT) | 3240 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",169,230459.44,170942.75,59516.69,152571.29,0] | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 13. Sea + Air (sea-air via Dubai) — PARTIAL

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Shanghai Manufacturing Co, consignee E2E-QA-London Retail Ltd; SEA CTD LCL, P2P, CPT.
- Legs: 1. main_carriage SEA CNSHA→AEJEA (Maersk Line 622E); 2. transshipment ROA AEJEA→AEDXB (truck DXB-K-70021); 3. on_carriage AIR AEDXB→GBLHR (Emirates EK0005).
- Cargo: 20 pcs 60x50x40 cm, 300 kg → expected 300 kg, 2.4 m3, volumetric 400 kg, chargeable 400 kg, W/M 2.4.
- Revenue: Main Carriage 2.4 x 60 USD (VAT 0%); Others 1 x 400 AED (VAT 0%); On Carriage 400 x 2.8 USD (VAT 0%).
- Cost: Main Carriage 2.4 x 40 USD from E2E-QA-Ocean Line LLC; Others 1 x 250 AED from E2E-QA-CFS Warehouse LLC; On Carriage 400 x 2.1 USD from E2E-QA-Air Cargo LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; SEA CNSHA→AEJEA / ROA AEJEA→AEDXB / AIR AEDXB→GBLHR
2. Enquiry logged as opportunity 153
3. Quote saved: SGP-2026-00096 — 3 legs, 3 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 206 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 3 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Customs: 1 declaration(s) recorded (Transit (sea-air) declaration)
11. 3 revenue and 3 cost charges came from the quote on conversion
12. Milestones recorded leg by leg: BKNGCONFM → DPRORG → DSGVSTRN → DPRTRN → ARVDEST → CRGDLV
13. Workaround: status set with Change Status to completed
14. Invoices posted: INV/2026/00265 USD 1264; INV/2026/00266 AED 400
15. Customer paid invoice INV/2026/00265 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00096 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 1372.8 / 1004 / 368.8 | 1372.8 / 1004 / 368.8 | PASS |
| Quotation | Quote W/M = max(CBM, tonnes) | 2.4 | 2.4 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2,3 | 1,2,3 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 206 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00096-00117 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:SEA CNSHA-AEJEA \| transshipment:ROA AEJEA-AEDXB \| on_carriage:AIR AEDXB-GBLHR | main_carriage:[SEA] Sea Freight Shanghai Hon-Jebel Ali \| transshipment:[ROA] Road Freight Jebel Ali-Dubai, UAE \| on_carriage:[AIR] Air Freight Dubai, UAE-Heathrow Apt | PASS |
| Legs | Leg numbers 1..n | 1,2,3 | 1,2,3 | PASS |
| Weights | Package volume from L x W x H x qty | 2.4 | 2.4 | PASS |
| Weights | Volumetric weight at 1:6000 (cm) | 400 | 400 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 300 kg / 2.4 m3 | 300 kg / 2.4 m3 | PASS |
| Weights | Chargeable W/M = max(CBM, tonnes) | 2.4 | 2.4 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L): not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-13-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 3 revenue / 3 cost | 3 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 1372.8 / 1004 / 368.8 | 1372.8 / 1004 / 368.8 | PASS |
| Milestones | All milestones stored on the job | 6 | 6 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (USD, AED) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00265 (USD) untaxed / VAT / total | 1264 / 0 / 1264 | 1264 / 0 / 1264 | PASS |
| Invoice | Invoice INV/2026/00266 (AED) untaxed / VAT / total | 400 / 0 / 400 | 400 / 0 / 400 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 1372.8 | 1372.8 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 1264, 500001 Cr 1120, 500001 Cr 144; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 1007.4 | 1007.4 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 96, 400001 Dr 96; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 368.8 | 368.8 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 1264 (paid invoice, ex VAT) | 1264 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",170,231832.24,171946.75,59885.49,155811.29,0] | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 14. Road + Sea + Road (door to door) — PARTIAL

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Hamburg Retail GmbH; SEA EXP FCL, D2D, DAP.
- Legs: 1. pickup ROA AEDXB→AEJEA (truck DXB-K-81100); 2. main_carriage SEA AEJEA→NLRTM (Maersk Line 622W); 3. delivery ROA NLRTM→DEHAM (truck HH-QA-4471).
- Cargo: 1 x 40GP, 20000 kg, 58 m3 → expected 20000 kg, 58 m3, 2 TEU.
- Revenue: Pickup 1 x 1300 AED (VAT 0%); Main Carriage 1 x 2400 USD (VAT 0%); Delivery 1 x 950 EUR (VAT 0%).
- Cost: Pickup 1 x 950 AED from E2E-QA-Trucking LLC; Main Carriage 1 x 1850 USD from E2E-QA-Ocean Line LLC; Delivery 1 x 720 EUR from E2E-QA-EU Haulage GmbH.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; ROA AEDXB→AEJEA / SEA AEJEA→NLRTM / ROA NLRTM→DEHAM
2. Enquiry logged as opportunity 154
3. Quote saved: SGP-2026-00097 — 3 legs, 3 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 207 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 3 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Customs: 2 declaration(s) recorded (UAE export declaration; EU import declaration (NL))
11. 3 revenue and 3 cost charges came from the quote on conversion
12. Milestones recorded leg by leg: BKNGCONFM → CNPKUPTK → DPRORG → ARVDEST → CUSREL → DPRTK → CRGDLV
13. Workaround: status set with Change Status to completed
14. Invoices posted: INV/2026/00267 AED 1300; INV/2026/00268 USD 2400; INV/2026/00269 EUR 950
15. Customer paid invoice INV/2026/00267 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00097 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 3774.85 / 2882.4 / 892.45 | 3774.85 / 2882.4 / 892.45 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2,3 | 1,2,3 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 207 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00097-00118 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | pickup:ROA AEDXB-AEJEA \| main_carriage:SEA AEJEA-NLRTM \| delivery:ROA NLRTM-DEHAM | pickup:[ROA] Road Freight Dubai, UAE-Jebel Ali \| main_carriage:[SEA] Sea Freight Jebel Ali-Rotterdam \| delivery:[ROA] Road Freight Rotterdam-Hamburg | PASS |
| Legs | Leg numbers 1..n | 1,2,3 | 1,2,3 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 20000 kg / 58 m3 | 20000 kg / 58 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 2 | 2 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L): not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Customs | Customs declaration and documents saved on the job | 2 document(s), DEC1 | 2 document(s), E2E-QA-14-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 3 revenue / 3 cost | 3 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 3774.85 / 2882.4 / 892.45 | 3774.85 / 2882.4 / 892.45 | PASS |
| Milestones | All milestones stored on the job | 7 | 7 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 3 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 3 invoices (AED, USD, EUR) | 3 invoices | PASS |
| Invoice | Invoice INV/2026/00267 (AED) untaxed / VAT / total | 1300 / 0 / 1300 | 1300 / 0 / 1300 | PASS |
| Invoice | Invoice INV/2026/00268 (USD) untaxed / VAT / total | 2400 / 0 / 2400 | 2400 / 0 / 2400 | PASS |
| Invoice | Invoice INV/2026/00269 (EUR) untaxed / VAT / total | 950 / 0 / 950 | 950 / 0 / 950 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 3774.85 | 3774.85 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 353.6, 500001 Cr 353.6; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 2895.32 | 2895.32 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 271.32, 104041 Dr 12.92, 400001 Dr 258.4; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 892.45 | 892.45 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 353.6 (paid invoice, ex VAT) | 353.6 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",171,235607.09,174829.15,60777.94,157075.29,0] | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 15. Road → Sea → Road → Air (one job) — PARTIAL

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Riyadh Petrochem Co, consignee E2E-QA-London Retail Ltd; SEA CTD LCL, D2P, CPT.
- Legs: 1. pickup ROA SARUH→SADMM (truck RUH-QA-1185); 2. main_carriage SEA SADMM→AEJEA (Maersk Line 301N); 3. transshipment ROA AEJEA→AEDXB (truck DXB-K-70022); 4. on_carriage AIR AEDXB→GBLHR (Emirates EK0007).
- Cargo: 8 pcs 120x100x110 cm, 2400 kg → expected 2400 kg, 10.56 m3, volumetric 1760 kg, chargeable 2400 kg, W/M 10.56.
- Revenue: Pickup 1 x 2600 AED (VAT 0%); Main Carriage 10.56 x 55 USD (VAT 0%); Others 1 x 450 AED (VAT 0%); On Carriage 2400 x 2.6 USD (VAT 0%).
- Cost: Pickup 1 x 2000 AED from E2E-QA-KSA Transport Co; Main Carriage 10.56 x 38 USD from E2E-QA-Ocean Line LLC; Others 1 x 300 AED from E2E-QA-Trucking LLC; On Carriage 2400 x 2 USD from E2E-QA-Air Cargo LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; ROA SARUH→SADMM / SEA SADMM→AEJEA / ROA AEJEA→AEDXB / AIR AEDXB→GBLHR
2. Enquiry logged as opportunity 155
3. Quote saved: SGP-2026-00098 — 4 legs, 4 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 208 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 4 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Customs: 1 declaration(s) recorded (Transit declaration)
11. 4 revenue and 4 cost charges came from the quote on conversion
12. Milestones recorded leg by leg: BKNGCONFM → DPRTK → DPRORG → DSGVSTRN → DPRTRN → ARVDEST → CRGDLV
13. Workaround: status set with Change Status to completed
14. Invoices posted: INV/2026/00270 AED 3050; INV/2026/00271 USD 6820.8
15. Customer paid invoice INV/2026/00270 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00098 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 7650.4 / 5826.88 / 1823.52 | 7650.4 / 5826.88 / 1823.52 | PASS |
| Quotation | Quote W/M = max(CBM, tonnes) | 10.56 | 10.56 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2,3,4 | 1,2,3,4 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 208 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00098-00119 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | pickup:ROA SARUH-SADMM \| main_carriage:SEA SADMM-AEJEA \| transshipment:ROA AEJEA-AEDXB \| on_carriage:AIR AEDXB-GBLHR | pickup:[ROA] Road Freight Riyadh-Ad Dammam \| main_carriage:[SEA] Sea Freight Ad Dammam-Jebel Ali \| transshipment:[ROA] Road Freight Jebel Ali-Dubai, UAE \| on_carriage:[AIR] Air Freight Dubai, UAE-Heathrow Apt | PASS |
| Legs | Leg numbers 1..n | 1,2,3,4 | 1,2,3,4 | PASS |
| Weights | Package volume from L x W x H x qty | 10.56 | 10.56 | PASS |
| Weights | Volumetric weight at 1:6000 (cm) | 1760 | 1760 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 2400 kg / 10.56 m3 | 2400 kg / 10.56 m3 | PASS |
| Weights | Chargeable W/M = max(CBM, tonnes) | 10.56 | 10.56 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L): not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-15-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 4 revenue / 4 cost | 4 / 4 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 7650.4 / 5826.88 / 1823.52 | 7650.4 / 5826.88 / 1823.52 | PASS |
| Milestones | All milestones stored on the job | 7 | 7 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (AED, USD) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00270 (AED) untaxed / VAT / total | 3050 / 0 / 3050 | 3050 / 0 / 3050 | PASS |
| Invoice | Invoice INV/2026/00271 (USD) untaxed / VAT / total | 6820.8 / 0 / 6820.8 | 6820.8 / 0 / 6820.8 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 7650.4 | 7650.4 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 829.6, 500001 Cr 122.4, 500001 Cr 707.2; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 4 bill(s) | 4 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 5830.96 | 5830.96 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 544, 400001 Dr 544; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 1823.52 | 1823.52 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 829.6 (paid invoice, ex VAT) | 829.6 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",172,243257.49,180656.03,62601.46,157428.89,0] | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 16. Road → Air → Sea → Road (one job) — PARTIAL

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Hamburg Retail GmbH; SEA EXP LCL, D2D, DAP.
- Legs: 1. pickup ROA AESHJ→AEDXB (truck SHJ-3-10002); 2. pre_carriage AIR AEDXB→SGSIN (Emirates EK0354); 3. main_carriage SEA SGSIN→NLRTM (Maersk Line 711W); 4. delivery ROA NLRTM→DEHAM (truck HH-QA-5520).
- Cargo: 5 pcs 100x100x100 cm, 1500 kg → expected 1500 kg, 5 m3, volumetric 833.33 kg, chargeable 1500 kg, W/M 5.
- Revenue: Pickup 1 x 400 AED (VAT 0%); Pre Carriage 1500 x 2.2 USD (VAT 0%); Main Carriage 5 x 70 USD (VAT 0%); Delivery 1 x 480 EUR (VAT 0%).
- Cost: Pickup 1 x 280 AED from E2E-QA-Trucking LLC; Pre Carriage 1500 x 1.7 USD from E2E-QA-Air Cargo LLC; Main Carriage 5 x 50 USD from E2E-QA-Ocean Line LLC; Delivery 1 x 360 EUR from E2E-QA-EU Haulage GmbH.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; ROA AESHJ→AEDXB / AIR AEDXB→SGSIN / SEA SGSIN→NLRTM / ROA NLRTM→DEHAM
2. Enquiry logged as opportunity 156
3. Quote saved: SGP-2026-00099 — 4 legs, 4 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 209 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 4 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Customs: 2 declaration(s) recorded (UAE export declaration; EU import declaration (NL))
11. 4 revenue and 4 cost charges came from the quote on conversion
12. Milestones recorded leg by leg: BKNGCONFM → DPRTK → DPRORG → DSGVSTRN → DPRTRN → ARVDEST → CRGDLV
13. Workaround: status set with Change Status to completed
14. Invoices posted: INV/2026/00272 AED 400; INV/2026/00273 USD 3650; INV/2026/00274 EUR 480
15. Customer paid invoice INV/2026/00272 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00099 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 4274.8 / 3263.16 / 1011.64 | 4274.8 / 3263.16 / 1011.64 | PASS |
| Quotation | Quote W/M = max(CBM, tonnes) | 5 | 5 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2,3,4 | 1,2,3,4 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 209 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00099-00120 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | pickup:ROA AESHJ-AEDXB \| pre_carriage:AIR AEDXB-SGSIN \| main_carriage:SEA SGSIN-NLRTM \| delivery:ROA NLRTM-DEHAM | pickup:[ROA] Road Freight Sharjah-Dubai, UAE \| pre_carriage:[AIR] Air Freight Dubai, UAE-Singapore \| main_carriage:[SEA] Sea Freight Singapore-Rotterdam \| delivery:[ROA] Road Freight Rotterdam-Hamburg | PASS |
| Legs | Leg numbers 1..n | 1,2,3,4 | 1,2,3,4 | PASS |
| Weights | Package volume from L x W x H x qty | 5 | 5 | PASS |
| Weights | Volumetric weight at 1:6000 (cm) | 833.33 | 833.33 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 1500 kg / 5 m3 | 1500 kg / 5 m3 | PASS |
| Weights | Chargeable W/M = max(CBM, tonnes) | 5 | 5 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L): not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Customs | Customs declaration and documents saved on the job | 2 document(s), DEC1 | 2 document(s), E2E-QA-16-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 4 revenue / 4 cost | 4 / 4 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 4274.8 / 3263.16 / 1011.64 | 4274.8 / 3263.16 / 1011.64 | PASS |
| Milestones | All milestones stored on the job | 7 | 7 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 3 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 3 invoices (AED, USD, EUR) | 3 invoices | PASS |
| Invoice | Invoice INV/2026/00272 (AED) untaxed / VAT / total | 400 / 0 / 400 | 400 / 0 / 400 | PASS |
| Invoice | Invoice INV/2026/00273 (USD) untaxed / VAT / total | 3650 / 0 / 3650 | 3650 / 0 / 3650 | PASS |
| Invoice | Invoice INV/2026/00274 (EUR) untaxed / VAT / total | 480 / 0 / 480 | 480 / 0 / 480 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 4274.8 | 4274.8 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 108.8, 500001 Cr 108.8; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 4 bill(s) | 4 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 3266.97 | 3266.97 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 79.97, 104041 Dr 3.81, 400001 Dr 76.16; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 1011.64 | 1011.64 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 108.8 (paid invoice, ex VAT) | 108.8 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",173,247532.29,183919.19,63613.1,158258.49,0] | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 17. Multimodal with transshipment and carrier change — PARTIAL

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Shanghai Buyers Co; SEA EXP FCL, D2P, CFR.
- Legs: 1. pickup ROA AEDXB→AEJEA (truck DXB-K-48214); 2. main_carriage SEA AEJEA→SGSIN (Maersk Line 624E); 3. transshipment SEA SGSIN→CNSHA (feeder carrier FE118N).
- Cargo: 1 x 40HC, 14000 kg, 62 m3 → expected 14000 kg, 62 m3, 2 TEU.
- Revenue: Pickup 1 x 1300 AED (VAT 0%); Main Carriage 1 x 1900 USD (VAT 0%); Others 1 x 300 USD (VAT 0%).
- Cost: Pickup 1 x 950 AED from E2E-QA-Trucking LLC; Main Carriage 1 x 1450 USD from E2E-QA-Ocean Line LLC; Others 1 x 220 USD from E2E-QA-Feeder Line LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; ROA AEDXB→AEJEA / SEA AEJEA→SGSIN / SEA SGSIN→CNSHA
2. Enquiry logged as opportunity 157
3. Quote saved: SGP-2026-00100 — 3 legs, 3 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 210 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 3 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Customs: 1 declaration(s) recorded (Export declaration)
11. 3 revenue and 3 cost charges came from the quote on conversion
12. Milestones recorded leg by leg: BKNGCONFM → CNPKUPTK → DPRORG → DSGVSTRN → DPRTRN → ARVDEST → CRGDLV
13. Workaround: status set with Change Status to completed
14. Invoices posted: INV/2026/00275 AED 1300; INV/2026/00276 USD 2200
15. Customer paid invoice INV/2026/00275 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00100 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 2553.6 / 1928.4 / 625.2 | 2553.6 / 1928.4 / 625.2 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2,3 | 1,2,3 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 210 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00100-00121 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | pickup:ROA AEDXB-AEJEA \| main_carriage:SEA AEJEA-SGSIN \| transshipment:SEA SGSIN-CNSHA | pickup:[ROA] Road Freight Dubai, UAE-Jebel Ali \| main_carriage:[SEA] Sea Freight Jebel Ali-Singapore \| transshipment:[SEA] Sea Freight Singapore-Shanghai Hon | PASS |
| Legs | Leg numbers 1..n | 1,2,3 | 1,2,3 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 14000 kg / 62 m3 | 14000 kg / 62 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 2 | 2 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L): not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-17-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 3 revenue / 3 cost | 3 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 2553.6 / 1928.4 / 625.2 | 2553.6 / 1928.4 / 625.2 | PASS |
| Milestones | All milestones stored on the job | 7 | 7 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (AED, USD) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00275 (AED) untaxed / VAT / total | 1300 / 0 / 1300 | 1300 / 0 / 1300 | PASS |
| Invoice | Invoice INV/2026/00276 (USD) untaxed / VAT / total | 2200 / 0 / 2200 | 2200 / 0 / 2200 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 2553.6 | 2553.6 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 353.6, 500001 Cr 353.6; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 1941.32 | 1941.32 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 271.32, 104041 Dr 12.92, 400001 Dr 258.4; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 625.2 | 625.2 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 353.6 (paid invoice, ex VAT) | 353.6 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",174,250085.89,185847.59,64238.3,158367.29,0] | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |
| Legs | Carrier change kept per leg (Maersk main, feeder on transshipment) | 2 different carriers | pickup:—/—, main_carriage:Maersk Line/624E, transshipment:MEDITERRANEAN SHIPPING (MSC)/FE118N | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 18. Dangerous goods in each mode — PARTIAL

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
2. [Sea] Enquiry logged as opportunity 158
3. [Sea] Quote saved: SGP-2026-00101 — 1 legs, 2 charge lines
4. [Sea] Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. [Sea] Customer acceptance recorded with Change Status -> accept (accept)
6. [Sea] Convert To Shipment: house 211 created
7. [Sea] Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
8. [Sea] Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. [Sea] Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. [Sea] 2 revenue and 2 cost charges came from the quote on conversion
11. [Sea] Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → CRGDLV
12. [Sea] Workaround: status set with Change Status to completed
13. [Sea] Invoices posted: INV/2026/00277 USD 1950
14. [Sea] Customer paid invoice INV/2026/00277 in full (in_payment)
15. [Air] Customer E2E-QA-Pharma Distribution LLC; AIR AEDXB→GBLHR
16. [Air] Enquiry logged as opportunity 159
17. [Air] Quote saved: SGP-2026-00102 — 1 legs, 2 charge lines
18. [Air] Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
19. [Air] Customer acceptance recorded with Change Status -> accept (accept)
20. [Air] Convert To Shipment: house 212 created
21. [Air] Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
22. [Air] Change Status: booked → confirmed → hawb_generated (now hawb_generated)
23. [Air] Print House Air Waybill (HAWB): "HAWB" printed, 1450 KB PDF
24. [Air] 2 revenue and 2 cost charges came from the quote on conversion
25. [Air] Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → CRGDLV
26. [Air] Workaround: status set with Change Status to completed
27. [Air] Invoices posted: INV/2026/00278 USD 510
28. [Air] Customer paid invoice INV/2026/00278 in full (in_payment)
29. [Road] Customer E2E-QA-Gulf Trading LLC; ROA AEJEA→AEAUH
30. [Road] Enquiry logged as opportunity 160
31. [Road] Quote saved: SGP-2026-00103 — 1 legs, 2 charge lines
32. [Road] Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
33. [Road] Customer acceptance recorded with Change Status -> accept (accept)
34. [Road] Convert To Shipment: house 213 created
35. [Road] Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
36. [Road] Change Status: booked → confirmed → hlr_generated (now hlr_generated)
37. [Road] 2 revenue and 1 cost charges came from the quote on conversion
38. [Road] Milestones recorded leg by leg: BKNGCONFM → DPRTK → CRGDLV
39. [Road] Workaround: status set with Change Status to completed
40. [Road] Invoices posted: INV/2026/00279 AED 3045
41. [Road] Customer paid invoice INV/2026/00279 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | [Sea] Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | [Sea] Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00101 | PASS |
| Quotation | [Sea] Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | [Sea] Quote estimated revenue / cost / profit (company currency) | 1950 / 1400 / 550 | 1950 / 1400 / 550 | PASS |
| Quotation | [Sea] Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | [Sea] Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | [Sea] Quote reaches Accepted | accept | accept | PASS |
| Booking | [Sea] Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 211 | PASS |
| Job file | [Sea] Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00101-00122 | PASS |
| Legs | [Sea] Every leg stored under the one job, in order, with its mode | main_carriage:SEA AEJEA-INNSA | main_carriage:[SEA] Sea Freight Jebel Ali-Jawaharlal N | PASS |
| Legs | [Sea] Leg numbers 1..n | 1 | 1 | PASS |
| Weights | [Sea] Job gross weight / volume rolled up from cargo lines | 12000 kg / 25 m3 | 12000 kg / 25 m3 | PASS |
| Weights | [Sea] TEU from containers (20' = 1, 40' = 2) | 1 | 1 | PASS |
| Documents | [Sea] Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | [Sea] House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | [Sea] Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Charges | [Sea] Convert To Shipment copies the quote charges | 2 revenue / 2 cost | 2 / 2 | PASS |
| Charges | [Sea] Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | [Sea] Job estimated revenue / cost / margin from all leg charges | 1950 / 1400 / 550 | 1950 / 1400 / 550 | PASS |
| Milestones | [Sea] All milestones stored on the job | 4 | 4 | PASS |
| Milestones | [Sea] Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | [Sea] Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | [Sea] Delivery milestone completes the job | completed | completed | PASS |
| Milestones | [Sea] Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | [Sea] Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | [Sea] Invoice INV/2026/00277 (USD) untaxed / VAT / total | 1950 / 0 / 1950 | 1950 / 0 / 1950 | PASS |
| Invoice | [Sea] Invoices in company currency (USD) incl. VAT and conversion | 1950 | 1950 | PASS |
| Ledger | [Sea] Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 1950, 500001 Cr 350, 500001 Cr 1600; balance 0 | PASS |
| Bills | [Sea] Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | [Sea] Bills total in company currency incl. input VAT | 1400 | 1400 | PASS |
| Ledger | [Sea] Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 1400, 400001 Dr 200, 400001 Dr 1200; balance 0 | PASS |
| Profit | [Sea] Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 550 | 550 | PASS |
| Payment | [Sea] Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | [Sea] Job received revenue after payment | 1950 (paid invoice, ex VAT) | 1950 | PASS |
| Reports | [Sea] Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",175,252035.89,187247.59,64788.3,158720.89,0] | PASS |
| Reports | [Sea] Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | [Sea] Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | [Sea] Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | [Sea] Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | [Sea] Billing user cannot change operational data | denied | denied | PASS |
| Roles | [Sea] Salesman can open the quote | allowed | allowed | PASS |
| Validation | [Sea] Hazardous job without UN number / class is rejected | rejected with a message | Dangerous goods: enter the UN number and the hazard class before saving. | PASS |
| Enquiry | [Air] Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | [Air] Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00102 | PASS |
| Quotation | [Air] Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | [Air] Quote estimated revenue / cost / profit (company currency) | 510 / 368 / 142 | 510 / 368 / 142 | PASS |
| Quotation | [Air] Quote chargeable weight = max(gross, volume x 166.67) | 60 | 60 | PASS |
| Quotation | [Air] Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | [Air] Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | [Air] Quote reaches Accepted | accept | accept | PASS |
| Booking | [Air] Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 212 | PASS |
| Job file | [Air] Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | AIR-SGP-2026-00102-00123 | PASS |
| Legs | [Air] Every leg stored under the one job, in order, with its mode | main_carriage:AIR AEDXB-GBLHR | main_carriage:[AIR] Air Freight Dubai, UAE-Heathrow Apt | PASS |
| Legs | [Air] Leg numbers 1..n | 1 | 1 | PASS |
| Weights | [Air] Package volume from L x W x H x qty | 0.192 | 0.192 | PASS |
| Weights | [Air] Volumetric weight at 1:6000 (cm) | 32 | 32 | PASS |
| Weights | [Air] Job gross weight / volume rolled up from cargo lines | 60 kg / 0.192 m3 | 60 kg / 0.192 m3 | PASS |
| Weights | [Air] Chargeable weight = max(gross, volumetric) | 60 | 60 | PASS |
| Documents | [Air] Job moved to hawb_generated | hawb_generated | hawb_generated | PASS |
| Documents | [Air] House Air Waybill (HAWB) prints as PDF | PDF from the instance template | "HAWB" printed, 1450 KB PDF | PASS |
| Documents | [Air] Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Charges | [Air] Convert To Shipment copies the quote charges | 2 revenue / 2 cost | 2 / 2 | PASS |
| Charges | [Air] Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | [Air] Job estimated revenue / cost / margin from all leg charges | 510 / 368 / 142 | 510 / 368 / 142 | PASS |
| Milestones | [Air] All milestones stored on the job | 4 | 4 | PASS |
| Milestones | [Air] Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | [Air] Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | [Air] Delivery milestone completes the job | completed | completed | PASS |
| Milestones | [Air] Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | [Air] Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | [Air] Invoice INV/2026/00278 (USD) untaxed / VAT / total | 510 / 0 / 510 | 510 / 0 / 510 | PASS |
| Invoice | [Air] Invoices in company currency (USD) incl. VAT and conversion | 510 | 510 | PASS |
| Ledger | [Air] Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 510, 500001 Cr 120, 500001 Cr 390; balance 0 | PASS |
| Bills | [Air] Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | [Air] Bills total in company currency incl. input VAT | 368 | 368 | PASS |
| Ledger | [Air] Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 368, 400001 Dr 80, 400001 Dr 288; balance 0 | PASS |
| Profit | [Air] Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 142 | 142 | PASS |
| Payment | [Air] Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | [Air] Job received revenue after payment | 510 (paid invoice, ex VAT) | 510 | PASS |
| Reports | [Air] Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Pharma Distribution LLC",12,5944.15,4332.9,1611.25,2074.15,0] | PASS |
| Reports | [Air] Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | [Air] Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | [Air] Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | [Air] Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | [Air] Billing user cannot change operational data | denied | denied | PASS |
| Roles | [Air] Salesman can open the quote | allowed | allowed | PASS |
| Enquiry | [Road] Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | [Road] Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00103 | PASS |
| Quotation | [Road] Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | [Road] Quote estimated revenue / cost / profit (company currency) | 788.8 / 489.6 / 299.2 | 788.8 / 489.6 / 299.2 | PASS |
| Quotation | [Road] Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | [Road] Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | [Road] Quote reaches Accepted | accept | accept | PASS |
| Booking | [Road] Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 213 | PASS |
| Job file | [Road] Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | ROA-SGP-2026-00103-00124 | PASS |
| Legs | [Road] Every leg stored under the one job, in order, with its mode | main_carriage:ROA AEJEA-AEAUH | main_carriage:[ROA] Road Freight Jebel Ali-Abu Dhabi | PASS |
| Legs | [Road] Leg numbers 1..n | 1 | 1 | PASS |
| Weights | [Road] Package volume from L x W x H x qty | 14.4 | 14.4 | PASS |
| Weights | [Road] Job gross weight / volume rolled up from cargo lines | 8000 kg / 14.4 m3 | 8000 kg / 14.4 m3 | PASS |
| Documents | [Road] Job moved to hlr_generated | hlr_generated | hlr_generated | PASS |
| Documents | [Road] CMR / House Lorry Receipt: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Documents | [Road] Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Charges | [Road] Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | [Road] Convert To Shipment copies the quote charges | 2 revenue / 1 cost | 2 / 1 | PASS |
| Charges | [Road] Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | [Road] Job estimated revenue / cost / margin from all leg charges | 788.8 / 489.6 / 299.2 | 788.8 / 489.6 / 299.2 | PASS |
| Milestones | [Road] All milestones stored on the job | 3 | 3 | PASS |
| Milestones | [Road] Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | [Road] Delivery milestone completes the job | completed | completed | PASS |
| Milestones | [Road] Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | [Road] Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | [Road] Invoice INV/2026/00279 (AED) untaxed / VAT / total | 2900 / 145 / 3045 | 2900 / 145 / 3045 | PASS |
| Invoice | [Road] Invoices in company currency (USD) incl. VAT and conversion | 828.24 | 828.24 | PASS |
| Ledger | [Road] Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 828.24, 201017 Cr 39.44, 500001 Cr 136, 500001 Cr 652.8; balance 0 | PASS |
| Bills | [Road] Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | [Road] Bills total in company currency incl. input VAT | 514.08 | 514.08 | PASS |
| Ledger | [Road] Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 514.08, 104041 Dr 24.48, 400001 Dr 489.6; balance 0 | PASS |
| Profit | [Road] Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 299.2 | 299.2 | PASS |
| Payment | [Road] Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | [Road] Job received revenue after payment | 788.8 (paid invoice, ex VAT) | 788.8 | PASS |
| Reports | [Road] Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",176,252824.69,187737.19,65087.5,160670.89,0] | PASS |
| Reports | [Road] Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | [Road] Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | [Road] Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | [Road] Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | [Road] Billing user cannot change operational data | denied | denied | PASS |
| Roles | [Road] Salesman can open the quote | allowed | allowed | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 19. Reefer / temperature-controlled cargo — PARTIAL

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Rotterdam Wholesale BV, consignee E2E-QA-Gulf Trading LLC; SEA IMP FCL, P2D, FOB.
- Legs: 1. main_carriage SEA NLRTM→AEJEA (Maersk Line 628E).
- Cargo: 1 x 40RE, 22000 kg, 58 m3 → expected 22000 kg, 58 m3, 2 TEU. Reefer set -18 °C.
- Revenue: Main Carriage 1 x 3200 USD (VAT 0%); Others 3 x 85 USD (VAT 0%); Customs Clearance 1 x 450 AED (VAT 5%).
- Cost: Main Carriage 1 x 2500 USD from E2E-QA-Ocean Line LLC; Others 3 x 60 USD from E2E-QA-Ocean Line LLC; Customs Clearance 1 x 250 AED from E2E-QA-Customs Broker LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; SEA NLRTM→AEJEA
2. Enquiry logged as opportunity 161
3. Quote saved: SGP-2026-00104 — 1 legs, 3 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 214 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Customs: 1 declaration(s) recorded (Import declaration (bill of entry))
11. 3 revenue and 3 cost charges came from the quote on conversion
12. Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → CUSREL → CRGDLV
13. Workaround: status set with Change Status to completed
14. Invoices posted: INV/2026/00280 USD 3455; INV/2026/00281 AED 472.5
15. Customer paid invoice INV/2026/00280 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00104 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 3577.4 / 2748 / 829.4 | 3577.4 / 2748 / 829.4 | PASS |
| Quotation | Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 214 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00104-00125 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:SEA NLRTM-AEJEA | main_carriage:[SEA] Sea Freight Rotterdam-Jebel Ali | PASS |
| Legs | Leg numbers 1..n | 1 | 1 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 22000 kg / 58 m3 | 22000 kg / 58 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 2 | 2 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-19-DEC1 | PASS |
| Charges | Picking AED on a charge fills the exchange rate | 0.272 | 0.272 | PASS |
| Charges | Convert To Shipment copies the quote charges | 3 revenue / 3 cost | 3 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 3577.4 / 2748 / 829.4 | 3577.4 / 2748 / 829.4 | PASS |
| Milestones | All milestones stored on the job | 5 | 5 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 2 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 2 invoices (USD, AED) | 2 invoices | PASS |
| Invoice | Invoice INV/2026/00280 (USD) untaxed / VAT / total | 3455 / 0 / 3455 | 3455 / 0 / 3455 | PASS |
| Invoice | Invoice INV/2026/00281 (AED) untaxed / VAT / total | 450 / 22.5 / 472.5 | 450 / 22.5 / 472.5 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 3583.52 | 3583.52 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 3455, 500001 Cr 255, 500001 Cr 3200; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 2 bill(s) | 2 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 2751.4 | 2751.4 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 2680, 400001 Dr 180, 400001 Dr 2500; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 829.4 | 829.4 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 3455 (paid invoice, ex VAT) | 3455 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",177,256402.09,190485.19,65916.9,161459.69,0] | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |
| Reefer | Reefer container recognised and set temperature kept | refrigerated, -18 / -15 | refrigerated, -18 / -15 | PASS |
| Validation | Reefer container without set temperature is rejected | rejected with a message | Reefer container: enter the set temperature. | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 20. Oversized / out-of-gauge cargo — PARTIAL

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Hamburg Retail GmbH; SEA EXP FCL, P2P, CFR.
- Legs: 1. main_carriage SEA AEJEA→DEHAM (Maersk Line 630W).
- Cargo: 1 x 40FR, 28000 kg, 40 m3 → expected 28000 kg, 40 m3, 2 TEU. OOG over height 60 cm, over width 35 cm.
- Revenue: Main Carriage 1 x 4800 USD (VAT 0%); Others 1 x 900 USD (VAT 0%).
- Cost: Main Carriage 1 x 3700 USD from E2E-QA-Ocean Line LLC; Others 1 x 650 USD from E2E-QA-Ocean Line LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; SEA AEJEA→DEHAM
2. Enquiry logged as opportunity 162
3. Quote saved: SGP-2026-00105 — 1 legs, 2 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 215 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Customs: 1 declaration(s) recorded (Export declaration)
11. 2 revenue and 2 cost charges came from the quote on conversion
12. Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → CRGDLV
13. Workaround: status set with Change Status to completed
14. Invoices posted: INV/2026/00282 USD 5700
15. Customer paid invoice INV/2026/00282 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00105 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 5700 / 4350 / 1350 | 5700 / 4350 / 1350 | PASS |
| Quotation | Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 215 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00105-00126 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:SEA AEJEA-DEHAM | main_carriage:[SEA] Sea Freight Jebel Ali-Hamburg | PASS |
| Legs | Leg numbers 1..n | 1 | 1 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 28000 kg / 40 m3 | 28000 kg / 40 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 2 | 2 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-20-DEC1 | PASS |
| Charges | Convert To Shipment copies the quote charges | 2 revenue / 2 cost | 2 / 2 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 5700 / 4350 / 1350 | 5700 / 4350 / 1350 | PASS |
| Milestones | All milestones stored on the job | 4 | 4 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | Invoice INV/2026/00282 (USD) untaxed / VAT / total | 5700 / 0 / 5700 | 5700 / 0 / 5700 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 5700 | 5700 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 5700, 500001 Cr 900, 500001 Cr 4800; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 4350 | 4350 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 4350, 400001 Dr 650, 400001 Dr 3700; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 1350 | 1350 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 5700 (paid invoice, ex VAT) | 5700 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",178,262102.09,194835.19,67266.9,164914.69,0] | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 2 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |
| OOG | Flat rack recognised as out-of-gauge, over-dimensions kept | OOG, over height 60, over width 35 | OOG, 60 / 35 | PASS |
| Validation | Flat rack without over-dimensions is flagged | rejected or warned | saved silently | FAIL QA-02 |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available; QA-02 (Low) Out-of-gauge (flat rack) container saves without over-dimensions

### 21. Split shipment (one booking, partial deliveries) — PARTIAL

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
2. House 1: Enquiry logged as opportunity 163
3. House 1: Quote saved: SGP-2026-00106 — 1 legs, 1 charge lines
4. House 1: Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. House 1: Customer acceptance recorded with Change Status -> accept (accept)
6. House 1: Convert To Shipment: house 216 created
7. House 1: Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
8. House 1: Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. House 1: Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. House 1: Quote charges (7200) cover the whole quote; replaced with this shipment's share
11. House 1: 1 revenue and 1 cost charges entered (cost per leg vendor: E2E-QA-Ocean Line LLC)
12. House 1: Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → CRGDLV
13. House 1: Workaround: status set with Change Status to completed
14. House 1: Invoices posted: INV/2026/00283 USD 3600
15. House 1: Customer paid invoice INV/2026/00283 in full (in_payment)
16. House 2: Customer E2E-QA-Gulf Trading LLC; SEA AEJEA→INNSA
17. House 2: Convert To Shipment: house 217 created
18. House 2: Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
19. House 2: Change Status: booked → confirmed → hbl_generated (now hbl_generated)
20. House 2: Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
21. House 2: Quote charges (7200) cover the whole quote; replaced with this shipment's share
22. House 2: 1 revenue and 1 cost charges entered (cost per leg vendor: E2E-QA-Ocean Line LLC)
23. House 2: Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → CRGDLV
24. House 2: Workaround: status set with Change Status to completed
25. House 2: Invoices posted: INV/2026/00284 USD 3600
26. House 2: Customer paid invoice INV/2026/00284 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | House 1: Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | House 1: Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00106 | PASS |
| Quotation | House 1: Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | House 1: Quote estimated revenue / cost / profit (company currency) | 7200 / 5400 / 1800 | 7200 / 5400 / 1800 | PASS |
| Quotation | House 1: Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | House 1: Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | House 1: Quote reaches Accepted | accept | accept | PASS |
| Booking | House 1: Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 216 | PASS |
| Job file | House 1: Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00106-00127 | PASS |
| Legs | House 1: Every leg stored under the one job, in order, with its mode | main_carriage:SEA AEJEA-INNSA | main_carriage:[SEA] Sea Freight Jebel Ali-Jawaharlal N | PASS |
| Legs | House 1: Leg numbers 1..n | 1 | 1 | PASS |
| Weights | House 1: Job gross weight / volume rolled up from cargo lines | 24000 kg / 110 m3 | 24000 kg / 110 m3 | PASS |
| Weights | House 1: TEU from containers (20' = 1, 40' = 2) | 4 | 4 | PASS |
| Documents | House 1: Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House 1: House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | House 1: Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Charges | House 1: Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | House 1: Job estimated revenue / cost / margin from all leg charges | 3600 / 2700 / 900 | 3600 / 2700 / 900 | PASS |
| Milestones | House 1: All milestones stored on the job | 4 | 4 | PASS |
| Milestones | House 1: Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | House 1: Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | House 1: Delivery milestone completes the job | completed | completed | PASS |
| Milestones | House 1: Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | House 1: Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | House 1: Invoice INV/2026/00283 (USD) untaxed / VAT / total | 3600 / 0 / 3600 | 3600 / 0 / 3600 | PASS |
| Invoice | House 1: Invoices in company currency (USD) incl. VAT and conversion | 3600 | 3600 | PASS |
| Ledger | House 1: Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 3600, 500001 Cr 3600; balance 0 | PASS |
| Bills | House 1: Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | House 1: Bills total in company currency incl. input VAT | 2700 | 2700 | PASS |
| Ledger | House 1: Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 2700, 400001 Dr 2700; balance 0 | PASS |
| Profit | House 1: Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 900 | 900 | PASS |
| Payment | House 1: Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | House 1: Job received revenue after payment | 3600 (paid invoice, ex VAT) | 3600 | PASS |
| Reports | House 1: Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",179,265702.09,197535.19,68166.9,170614.69,0] | PASS |
| Reports | House 1: Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | House 1: Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | House 1: Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | House 1: Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | House 1: Billing user cannot change operational data | denied | denied | PASS |
| Roles | House 1: Salesman can open the quote | allowed | allowed | PASS |
| Booking | House 2: Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 217 | PASS |
| Job file | House 2: Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00106-00128 | PASS |
| Legs | House 2: Every leg stored under the one job, in order, with its mode | main_carriage:SEA AEJEA-INNSA | main_carriage:[SEA] Sea Freight Jebel Ali-Jawaharlal N | PASS |
| Legs | House 2: Leg numbers 1..n | 1 | 1 | PASS |
| Weights | House 2: Job gross weight / volume rolled up from cargo lines | 24000 kg / 110 m3 | 24000 kg / 110 m3 | PASS |
| Weights | House 2: TEU from containers (20' = 1, 40' = 2) | 4 | 4 | PASS |
| Documents | House 2: Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House 2: House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | House 2: Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Charges | House 2: Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | House 2: Job estimated revenue / cost / margin from all leg charges | 3600 / 2700 / 900 | 3600 / 2700 / 900 | PASS |
| Milestones | House 2: All milestones stored on the job | 4 | 4 | PASS |
| Milestones | House 2: Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | House 2: Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | House 2: Delivery milestone completes the job | completed | completed | PASS |
| Milestones | House 2: Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | House 2: Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | House 2: Invoice INV/2026/00284 (USD) untaxed / VAT / total | 3600 / 0 / 3600 | 3600 / 0 / 3600 | PASS |
| Invoice | House 2: Invoices in company currency (USD) incl. VAT and conversion | 3600 | 3600 | PASS |
| Ledger | House 2: Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 3600, 500001 Cr 3600; balance 0 | PASS |
| Bills | House 2: Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | House 2: Bills total in company currency incl. input VAT | 2700 | 2700 | PASS |
| Ledger | House 2: Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 2700, 400001 Dr 2700; balance 0 | PASS |
| Profit | House 2: Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 900 | 900 | PASS |
| Payment | House 2: Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | House 2: Job received revenue after payment | 3600 (paid invoice, ex VAT) | 3600 | PASS |
| Reports | House 2: Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",180,269302.09,200235.19,69066.9,174214.69,0] | PASS |
| Reports | House 2: Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | House 2: Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | House 2: Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | House 2: Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | House 2: Billing user cannot change operational data | denied | denied | PASS |
| Roles | House 2: Salesman can open the quote | allowed | allowed | PASS |
| Split | Quote shows both partial shipments | 2 shipments | 2 linked, count 2 | PASS |
| Split | Partial shipments add up to the booked 4 x 40HC | 4 | 4 | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 22. Multi-currency billing (AED, USD, EUR) — PARTIAL

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Hamburg Exports GmbH, consignee E2E-QA-Gulf Trading LLC; SEA IMP FCL, P2D, FOB.
- Legs: 1. main_carriage SEA DEHAM→AEJEA (Maersk Line 634E); 2. delivery ROA AEJEA→AEDXB (truck DXB-K-11030).
- Cargo: 1 x 40HC, 16000 kg, 70 m3 → expected 16000 kg, 70 m3, 2 TEU.
- Revenue: Main Carriage 1 x 2200 EUR (VAT 0%); Others 1 x 300 USD (VAT 0%); Delivery 1 x 900 AED (VAT 0%); Customs Clearance 1 x 450 AED (VAT 5%).
- Cost: Main Carriage 1 x 1650 EUR from E2E-QA-Ocean Line LLC; Delivery 1 x 650 AED from E2E-QA-Trucking LLC; Customs Clearance 1 x 250 AED from E2E-QA-Customs Broker LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; SEA DEHAM→AEJEA / ROA AEJEA→AEDXB
2. Enquiry logged as opportunity 164
3. Quote saved: SGP-2026-00107 — 2 legs, 4 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 218 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 2 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. Customs: 1 declaration(s) recorded (Import declaration (bill of entry))
11. 4 revenue and 3 cost charges came from the quote on conversion
12. Milestones recorded leg by leg: BKNGCONFM → DPRORG → ARVDEST → CUSREL → CRGDLV
13. Workaround: status set with Change Status to completed
14. Invoices posted: INV/2026/00285 EUR 2200; INV/2026/00286 USD 300; INV/2026/00287 AED 1372.5
15. Customer paid invoice INV/2026/00285 in full (in_payment)

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00107 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 3032.2 / 2018.55 / 1013.65 | 3032.2 / 2018.55 / 1013.65 | PASS |
| Quotation | Quote route legs numbered 1..n | 1,2 | 1,2 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 218 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00107-00129 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:SEA DEHAM-AEJEA \| delivery:ROA AEJEA-AEDXB | main_carriage:[SEA] Sea Freight Hamburg-Jebel Ali \| delivery:[ROA] Road Freight Jebel Ali-Dubai, UAE | PASS |
| Legs | Leg numbers 1..n | 1,2 | 1,2 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 16000 kg / 70 m3 | 16000 kg / 70 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 2 | 2 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Documents | Leg documents for multimodal legs (FCR / through B/L): not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Customs | Customs declaration and documents saved on the job | 1 document(s), DEC1 | 1 document(s), E2E-QA-22-DEC1 | PASS |
| Charges | Picking EUR on a charge fills the exchange rate | 1.075 | 1.075 | PASS |
| Charges | Convert To Shipment copies the quote charges | 4 revenue / 3 cost | 4 / 3 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 3032.2 / 2018.55 / 1013.65 | 3032.2 / 2018.55 / 1013.65 | PASS |
| Milestones | All milestones stored on the job | 5 | 5 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Arrival milestone puts the job Arrived | arrived | arrived | PASS |
| Milestones | Delivery milestone completes the job | completed | completed | PASS |
| Milestones | Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 3 invoice(s) | PASS |
| Invoice | Charges in several currencies: one invoice per charge currency, as on the live instance | 3 invoices (EUR, USD, AED) | 3 invoices | PASS |
| Invoice | Invoice INV/2026/00285 (EUR) untaxed / VAT / total | 2200 / 0 / 2200 | 2200 / 0 / 2200 | PASS |
| Invoice | Invoice INV/2026/00286 (USD) untaxed / VAT / total | 300 / 0 / 300 | 300 / 0 / 300 | PASS |
| Invoice | Invoice INV/2026/00287 (AED) untaxed / VAT / total | 1350 / 22.5 / 1372.5 | 1350 / 22.5 / 1372.5 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 3038.32 | 3038.32 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 2365, 500001 Cr 2365; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 3 bill(s) | 3 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 2030.79 | 2030.79 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 1773.75, 400001 Dr 1773.75; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 1013.65 | 1013.65 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 2365 (paid invoice, ex VAT) | 2365 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",181,272334.29,202253.74,70080.55,177814.69,0] | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

### 23. Cancelled or amended booking mid-transit — PARTIAL

**Test data**

- Customer E2E-QA-Gulf Trading LLC; shipper E2E-QA-Gulf Trading LLC, consignee E2E-QA-Mumbai Imports Pvt Ltd; SEA EXP FCL, P2P, CFR.
- Legs: 1. main_carriage SEA AEJEA→INNSA (Maersk Line 636W).
- Cargo: 1 x 20GP, 15000 kg, 26 m3 → expected 15000 kg, 26 m3, 1 TEU.
- Revenue: Main Carriage 1 x 1400 USD (VAT 0%).
- Cost: Main Carriage 1 x 1050 USD from E2E-QA-Ocean Line LLC.

**Steps performed**

1. Customer E2E-QA-Gulf Trading LLC; SEA AEJEA→INNSA
2. Enquiry logged as opportunity 165
3. Quote saved: SGP-2026-00108 — 1 legs, 1 charge lines
4. Approval buttons: action_send_quote_internal_approval ok; approve_quote_internal_team ok; action_option_publish_confirm_wizard ok
5. Customer acceptance recorded with Change Status -> accept (accept)
6. Convert To Shipment: house 219 created
7. Converted job completed with shipper / consignee, cargo lines and dates; 1 legs came from the quote
8. Change Status: booked → confirmed → hbl_generated (now hbl_generated)
9. Print House Bill of Lading: "Bill Of Lading" printed, 1452 KB PDF
10. 1 revenue and 1 cost charges came from the quote on conversion
11. Milestones recorded leg by leg: BKNGCONFM → DPRORG
12. Workaround: status set with Change Status to in_transit
13. Invoices posted: INV/2026/00288 USD 1400
14. Customer paid invoice INV/2026/00288 in full (in_payment)
15. Amended mid-transit: vessel voyage 636W -> 638W (roll-over), ETA +4 days
16. Cancel requested while in transit, with a posted invoice

**Expected vs actual**

| Area | Check | Expected | Actual | Result |
|---|---|---|---|---|
| Enquiry | Create Quote from the opportunity | quote opened, prefilled from the enquiry | ok | PASS |
| Quotation | Quote number assigned | e.g. QT/2026/00001 | SGP-2026-00108 | PASS |
| Quotation | Charge line totals = quantity x rate | all lines | all lines | PASS |
| Quotation | Quote estimated revenue / cost / profit (company currency) | 1400 / 1050 / 350 | 1400 / 1050 / 350 | PASS |
| Quotation | Quote route legs numbered 1..n | 1 | 1 | PASS |
| Quotation | Send for Approval / Approve / Publish Quote work | quote approved and sent | all ok | PASS |
| Quotation | Quote reaches Accepted | accept | accept | PASS |
| Booking | Convert To Shipment creates the booking from the quote | house shipment linked to quote | house 219 | PASS |
| Job file | Job / booking number assigned | e.g. HBL-SEA-EXP/2026/00001 | SEA-SGP-2026-00108-00130 | PASS |
| Legs | Every leg stored under the one job, in order, with its mode | main_carriage:SEA AEJEA-INNSA | main_carriage:[SEA] Sea Freight Jebel Ali-Jawaharlal N | PASS |
| Legs | Leg numbers 1..n | 1 | 1 | PASS |
| Weights | Job gross weight / volume rolled up from cargo lines | 15000 kg / 26 m3 | 15000 kg / 26 m3 | PASS |
| Weights | TEU from containers (20' = 1, 40' = 2) | 1 | 1 | PASS |
| Documents | Job moved to hbl_generated | hbl_generated | hbl_generated | PASS |
| Documents | House Bill of Lading prints as PDF | PDF from the instance template | "Bill Of Lading" printed, 1452 KB PDF | PASS |
| Documents | Packing list: not on the live print menu either | same as live | Transporter DO, Bill Of Lading, SO-Delivery Note, Booking Note, Sea Way Bill, Cargo Manifest, HBL, Booking Confirmation (MRT), Draft BL, Delivery Order (MRT), Shipping Instruction (MRT), Cargo Manifest (MRT), Freight Manifest (MRT), CAN Without Charges (MRT), Proof of Delivery, Job Cost Sheet (MRT), CAN With Charges (MRT), HAWB | PASS |
| Charges | Convert To Shipment copies the quote charges | 1 revenue / 1 cost | 1 / 1 | PASS |
| Charges | Each charge total = qty x rate, converted to company currency | all charges | all charges | PASS |
| Profit | Job estimated revenue / cost / margin from all leg charges | 1400 / 1050 / 350 | 1400 / 1050 / 350 | PASS |
| Milestones | All milestones stored on the job | 2 | 2 | PASS |
| Milestones | Departure milestone puts the job In Transit | in_transit | in_transit | PASS |
| Milestones | Fetch Milestones from the carrier | tracking events pulled | Carrier tracking is not connected on this server, so milestones cannot be fetched. Add them by hand under Milestones, or connect the tracking service. | FAIL QA-01 |
| Invoice | Customer invoice created from the job charges | draft invoice(s) | 1 invoice(s) | PASS |
| Invoice | Invoice INV/2026/00288 (USD) untaxed / VAT / total | 1400 / 0 / 1400 | 1400 / 0 / 1400 | PASS |
| Invoice | Invoices in company currency (USD) incl. VAT and conversion | 1400 | 1400 | PASS |
| Ledger | Invoice entry: Dr receivable, Cr income, Cr VAT output; balanced | balanced; receivable + income (+ VAT) | 102011 Dr 1400, 500001 Cr 1400; balance 0 | PASS |
| Bills | Vendor bills created per vendor and currency from the leg costs | 1 bill(s) | 1 bill(s) | PASS |
| Bills | Bills total in company currency incl. input VAT | 1050 | 1050 | PASS |
| Ledger | Bill entry: Dr cost of sales, Dr VAT input, Cr payable; balanced | balanced; payable + expense | 201002 Cr 1050, 400001 Dr 1050; balance 0 | PASS |
| Profit | Profit in the books (invoices − bills, ex VAT) = revenue − all leg costs | 350 | 350 | PASS |
| Payment | Full payment registered against the invoice | paid / in_payment, residual 0 | in_payment, residual 0 | PASS |
| Profit | Job received revenue after payment | 1400 (paid invoice, ex VAT) | 1400 | PASS |
| Reports | Shipment Dashboard shows the customer's revenue and margin | revenue > 0 | ["E2E-QA-Gulf Trading LLC",182,273734.29,203303.74,70430.55,180179.69,0] | PASS |
| Reports | Shipment Profit Report (XLSX) for the period | file with the job | ok | PASS |
| Reports | Invoice Analysis lists the invoice | ≥ 1 row | 1 | PASS |
| Roles | Operation Manager can edit the job | allowed | allowed | PASS |
| Roles | Billing user can open the job (to invoice it) | allowed | allowed | PASS |
| Roles | Billing user cannot change operational data | denied | denied | PASS |
| Roles | Salesman can open the quote | allowed | allowed | PASS |
| Amend | Voyage and ETA amended mid-transit | 638W / new ETA | 638W / 2026-12-29 10:00:00 | PASS |
| Amend | Amendment logged on the job (who / when / old -> new) | change history entry | 6 messages | PASS |
| Cancel | Cancelling an in-transit, invoiced job is blocked or needs credit note | rejected with a message | This job has posted customer invoices (INV/2026/00288). Issue a credit note before cancelling it. | PASS |
| Cancel | A booking not yet shipped can be cancelled | cancelled | cancelled | PASS |

**Defects:** QA-01 (Medium) "Fetch Milestones" (carrier tracking) is not available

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

**Defects:** none
