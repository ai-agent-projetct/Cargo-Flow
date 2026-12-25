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
