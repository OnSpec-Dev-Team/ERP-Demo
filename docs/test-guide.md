# Test guide: BD and Procurement (Stage 1 – Tender)

Two scenarios that together cover every tender case: register, extract, hand over, cost estimation, return to BD, new BOQ revision, deadline change, hold and resume, submit, award, close and re-tender.
Pick a department on the welcome screen, and switch with **Acting as · switch role** (top right). Each department only sees its own work.

## Before you start (VS Code terminal, Windows)
Stop the app if it is running (`Ctrl + C`), then:
```
git checkout main
git pull
npm install
npm run seed
npm start
```
Open http://localhost:3100. `npm run seed` resets the sample data (anything you entered is deleted).
Have any small PDF ready to attach as "documents".

---

## Scenario A: straight path → Awarded

| # | Acting as | Do | Expected |
|---|---|---|---|
| A1 | BD | **Tenders → + Register tender.** Name, client, client's reference, deadline 10 days ahead, currency USD, attach a PDF. **Register**. | New tender `TND-2026-00xx`, status **Tendering**, step **Tender received**. Try first without a file or deadline: refused with the reason. |
| A2 | BD | **Start extraction →** | Step **Extract information**. |
| A3 | BD | **Edit information**: consultant, scope description, tick disciplines (e.g. Piping, Mechanical). **Save**. | Saved. |
| A4 | BD | **BOQ tab**: add 3 lines (item, description, discipline, unit, qty), e.g. GRP pipe 500 m · Butterfly valve 10 nos · Booster pump 2 nos. **Save BOQ**. (Or **Import Excel** using the template.) | Rev 0 saved. |
| A5 | BD | **Hand over to Cost estimation →** | BOQ Rev 0 **locked**, step **Cost estimation**. Try it with a line missing its unit: refused with the item number. |
| A6 | Procurement | **Tenders**: the tender is in "Your work". Open it → **Cost estimation** tab. | The estimate sheet with all items. |
| A7 | Procurement | For each item pick a **group** (GRP Piping, Valves, Pumps) and type the **unit price**. | Each new group appears in the **Groups** table. |
| A8 | Procurement | In **Groups**: pick a **vendor** for each group. Set one group's currency to **AED**. | An **Exchange rates** line for AED appears. |
| A9 | Procurement | Type the AED rate (e.g. 0.2723) and the markups (overhead 8, contingency 5, margin 12). **Save estimate**. Reload the page. | Everything is still there; totals and **Tender price (USD)** are calculated. |
| A10 | Procurement | **Send to BD →** | Back to the list; the tender has **left Procurement's list**. (Try it with an empty price first: refused, listing what is missing.) |
| A11 | BD | Open the tender. | Step **Submission**; Cost estimation tab shows the sheet read-only, with the rate date = today. |
| A12 | BD | **Record submission →**: date, proof PDF. | Status **Submitted**. |
| A13 | BD | **Awarded**: LOA PDF, award value, date, final BOQ revision. | Status **Awarded**. BD sees no projects (no access after the award). |
| A14 | Project Manager | **Ready for Award** | The tender is there, ready to open as a project. |

## Scenario B: changes on the way → Lost → Re-tender

| # | Acting as | Do | Expected |
|---|---|---|---|
| B1 | BD | Register a tender with the deadline **3 days ahead**. | In the list: **"3 days left"** reminder. |
| B2 | BD | Open it → **Change deadline**: new date 20 days ahead + reason. | Deadline changed; old and new dates in **History**. |
| B3 | BD | Same as A2–A5 (extract, information, BOQ, hand over). | Step **Cost estimation**. |
| B4 | Procurement | Open it → **Return to BD** with a comment (e.g. "Item 3: pump head not given"). | Back to the list; tender left Procurement's list. |
| B5 | BD | Open it. | Step **Extract information**, with Procurement's comment. Rev 0 stays locked. |
| B6 | BD | **New BOQ revision**: cause "BD correction", what changes. Edit item 3 (description, qty 3). **Save BOQ** → **Hand over to Cost estimation →** | Rev 1 locked. |
| B7 | Procurement | Open the **Cost estimation** tab. | Every item keeps its group; **unchanged items keep their price**, the changed item 3 is empty. Fill it, vendors, **Save estimate**. |
| B8 | BD | **Put on hold**: reason + note (both mandatory). | Status **On hold**. |
| B9 | Procurement | **Tenders** | The tender is **not** in Procurement's list while on hold. |
| B10 | BD | **Resume**: pick the step (default: where it was, Cost estimation) + note. | Back to **Cost estimation**; Procurement sees it again with its saved sheet. |
| B11 | Procurement | **Send to BD →** | Step Submission. |
| B12 | BD | **Record submission →**, then **Close tender**: reason "Lost on price" + note. | Status **Closed** (final: no more actions except Re-tender). |
| B13 | BD | **Re-tender (new linked tender)**: new client reference and deadline. | A **new** tender linked to the closed one, with its data and last BOQ copied. |

## Other cases already in the sample data
| Tender | Shows |
|---|---|
| `TND-2026-0005` | **Overdue** (deadline passed, not submitted): BD can extend, hold or close. |
| `TND-2026-0006` | On hold during Cost estimation. |
| `TND-2026-0003` | Cost estimation in progress: one item still without a price, so **Send to BD** is refused. |
| `TND-2026-0004` | BD at Extract information, deadline close (reminder). |
| `TND-2026-0002` | Submitted, waiting for the client: try **Awarded** or **Close tender**. |
| `TND-2026-0007` / `0009` | Closed (lost on price) and its linked re-tender. |
| `TND-2026-0008` | Closed as no-go before any work. |

Send your comments outside the app (as agreed).

---

# Stage 4: RFQ & evaluation (after the award)

Starts from an awarded tender. Fake vendor answers to upload: `test-data/vendor-answers/` (5 letters, accepted or with deviations; each ends with the values to enter).
Vendors are dealt with **outside the demo**: you only type in the result.

## Scenario C: award → package → RFQ → approved

| # | Acting as | Do | Expected |
|---|---|---|---|
| C1 | Project Manager | **Ready for Award** → open `TND-2026-0018` (Ground Storage Tanks) as a project. | New project at **Packaging** (packages pre-filled from the estimate groups). |
| C2 | Project Manager | **Packages** tab: check each item has a package → **Save packages** → **Release packages as RFQ →** | Step **Procurement acknowledgement**. |
| C3 | Procurement | **Projects** → the project → **Acknowledge packages** | Step **RFQ & evaluation**. One RFQ per package, all with Procurement. |
| C4 | Procurement | **RFQ & evaluation** tab → click a package. For each item pick the **vendor**, **unit price**, **currency** (try EUR on one item to split vendors and currencies). | Each vendor gets a row in **Vendors in this draft**; an **Exchange rates** line appears for EUR. |
| C5 | Procurement | Fill each vendor: offer ref, offer date; **Delivery** = number + unit + "counts from" (try *Ex-stock*: number and unit grey out); **Set payment terms** → pick *30% advance, 70% on delivery* (or build rows; try a total of 90%: refused) → **Use these terms**; pick incoterm and origin, valid until; **Upload** the offer PDF (use `test-data/offers/`: each file ends with the exact values to enter); type the EUR rate → **Save**. | Saved; the **CBE cost** and **vs estimate** fill in. |
| C5b | Procurement | Under an item's description click **Offered item / alternative** → *Alternative*: make / model, edit the description (e.g. DN400 → DN350), tick **Size / diameter** → **Save**. (Keeping the BOQ text unchanged is refused.) | The row turns amber with the alternative; Technical and PM see it. PRJ-2601 **Valves** (with PM) shows a sample: PN16 butterfly valve offered for the PN10 one. |
| C6 | Procurement | **Send to Technical →** (try first without an offer file). | Without the file: refused, listing what is missing. With it: package goes to **Technical review (TBE)**, Rev 0. |
| C7 | Technical | **Projects** → Your work → the project → **Reject: back to Procurement** with a comment. | Package back with Procurement as **Rev 1**, prices kept, comment shown in orange. |
| C8 | Procurement | Change a price, write a note → **Send to Technical →** | Rev 1 with Technical. |
| C9 | Technical | **Technically accepted →** (optional TBE file). | Package goes to **PM final approval**. |
| C10 | Project Manager | **Return to Procurement** with a comment, then (after Procurement sends Rev 2 and Technical accepts) **Approve (final)**. | Package **Approved**. The revisions table keeps Rev 0, 1, 2 with every TBE and PM decision; click any to view it read-only. |
| C11 | all | Repeat for the other packages. | When the last one is approved: project **Ready for PO** (Stage 5). |

## Already in the sample data: `PRJ-2601`
| Package | Shows |
|---|---|
| GRP / FRP Piping | **Approved** after Technical rejected Rev 0 (PN10 fittings). Split across 2 vendors, USD + EUR. |
| Valves | Waiting for **PM final approval**. |
| Chemical Dosing | Waiting for **Technical (TBE)**. |
| Electrical Panels | **Returned by PM** (delivery too long): Procurement on Rev 1. |
| Cables, Civil Works | Rev 0 drafts with Procurement. |

`PRJ-2602` is waiting for Procurement to acknowledge: acknowledge it to start its RFQs from zero.

# Stages 5–6: PO and approvals

## Scenario D: release → complete → Project Control → CPO, with both kinds of rejection
Start from `PRJ-2604` (all packages approved), or finish all packages of your own project first.

| # | Acting as | Do | Expected |
|---|---|---|---|
| D1 | Project Manager | Projects → Your work → `PRJ-2604` → **Release PO →** | **PO** tab appears: `PO-PRJ-2604-01 Rev 00`, built from the approved packages (items, vendors, terms, value vs estimate and contract value). With Procurement. |
| D2 | Procurement | PO tab → **Send to Project Control →** with nothing filled. | Refused, listing the missing PO data. |
| D3 | Procurement | Pick PO type, delivery site, care-of, VAT; type the client contract no. → **Save** → **Send to Project Control →** | With **Project Control**. |
| D4 | Project Control | Your work → **Approve: send to the CPO →** (note optional). | With the **CPO**. |
| D5 | CPO | (menu: Dashboard, Projects and Workflow only) Your work → **Reject**: reason *Price too high*, no package ticked. | Refused: tick the package(s). |
| D6 | CPO | Reject again with *Chemical Dosing* ticked and a comment. | Project back at **RFQ & evaluation**: only Chemical Dosing is with Procurement (Rev 1), with the rejection shown in orange. Pumps and Panels stay approved. |
| D7 | Procurement → Technical → PM | Lower the dosing price → send → accept TBE → approve. | **Release PO →** shows again for PM. |
| D8 | Project Manager | **Release PO →** | `Rev 01`: PO data carried over; Rev 00 kept with both decisions. |
| D9 | Procurement → Project Control → CPO | Send, approve, approve. | Step **Client approval**: the Project Manager decides (Scenario E). |

## Already in the sample data
| Project | Shows |
|---|---|
| `PRJ-2604` Sludge Dewatering Unit | All 3 packages approved: waiting for PM to **Release PO**. |
| `PRJ-2605` Reservoir Inlet Works | `Rev 00` rejected by Project Control (*Client contract no.*), Procurement fixed it in `Rev 01`, now waiting for **Project Control**. Try a PO-data rejection (e.g. *VAT*) to see Procurement get `Rev 02`. |


# Stage 7: Client approval

Client answer letters to upload are in `test-data/po/` (`CLIENT-01` … `CLIENT-04`), with sample PO PDFs.

## Scenario E: send to the client → rejected (vendor not on the client list) → full cycle → approved
Start from `PRJ-2606` (already with the client, answer overdue), or finish Scenario D first.

| # | Acting as | Do | Expected |
|---|---|---|---|
| E1 | Project Manager | Projects → Your work: `PRJ-2606` shows **with the client … (OVERDUE)**. Open it → PO tab. | Banner and PO tab: sent date, answer expected by, **Overdue**, link to the PO PDF kept as sent. **Download PDF** opens the PO. |
| E2 | Project Manager | **Record the client's answer** → *Rejected*, upload `CLIENT-03-Rejected-vendor-not-on-list.pdf`, comment, no reason. | Refused: pick a reason. |
| E3 | Project Manager | Reason *Vendor not on the client's approved vendor list*, tick **Instrumentation** → Record. | Project back at **RFQ & evaluation**; only Instrumentation is with Procurement, with "Sent back from the PO … by the client". Documents tab: *PO sent to client* and *Client answer*, both "PO Rev 00". |
| E4 | Procurement → Technical → PM | Pick another vendor for the detector → send → accept TBE → approve → **Release PO →** | `Rev 01` with Procurement (PO data carried over). |
| E5 | Procurement → Project Control → CPO | Send, approve, approve. | Step **Client approval** for the Project Manager. |
| E6 | Project Control | On any PO waiting for Project Control (`PRJ-2605`) open **Reject**. | The client-only reason is not offered. |
| E7 | Project Manager | **Send to the client for approval →**: no file; then the PDF of **Rev 00** (download it from the revisions table); then answer expected by before the sent date. | Refused each time (the Rev 00 file: "This file is … Rev 00, not … Rev 01"). |
| E8 | Project Manager | Download the PDF of Rev 01 (check the References block and the footer on every page), upload it, sent today, expected in 7 days. | **With the client**, *✓ PO-…-01 Rev 01*; a new *PO sent to client* document (Rev 01, reference ✓). |
| E9 | Project Manager | **Record the client's answer** → *Approved with comments*, no comment. Then add a comment and upload `CLIENT-02-Approved-with-comments.pdf`. | Refused without the comment; then **Ready for PO issue (Stage 8)**. |

Other paths: **Client approval not needed** (reason from the list) goes straight to Ready for PO issue. A client rejection with a PO-data reason (e.g. *VAT*, letter `CLIENT-04`) sends the next revision to Procurement, then Project Control again.

## Already in the sample data
| Project | Shows |
|---|---|
| `PRJ-2606` Disinfection Building DB-4 | Rev 00 sent to the client on day −6, answer expected yesterday: **Overdue**. |
| `PRJ-2607` Pump Station Spares PS-7 | Client approval **not needed** (not required by the contract): **Stage 8**, two vendor POs to issue. |

# Stage 8: PO issue & vendor acknowledgement

Vendors are dealt with **outside the demo**: you download the PO PDF, and type in the vendor's answer (its file is required unless the vendor rejects). `npm run seed` brings every sample back, so you can repeat each scenario.

## Scenario F: issue → accepted / deviations / rejected (`PRJ-2607`, then `PRJ-2608`)

| # | Acting as | Do | Expected |
|---|---|---|---|
| F1 | Procurement | `PRJ-2607` → **Vendor POs** tab. | Two vendor POs made from `PO-PRJ-2607-01`: `PO-2607-EVG-VLV Rev 00` and `PO-2607-CCS-CBL Rev 00`, each with only its own items and terms. Status **To issue**. |
| F2 | Procurement | Pick EVG → **Issue to the vendor →**: upload the PDF of the **CCS** PO (download it from its row), then the right one; answer expected by before the issue date. | Refused each time ("This file is … CCS-CBL Rev 00, not … EVG-VLV Rev 00"); then **Issued**, reference ✓. |
| F3 | Procurement | Issue CCS the same way. Then look at `PRJ-2608` (Cairo Cables, answer expected yesterday). | Issued. On `PRJ-2608`: **Overdue** on the row, in the banner, and in Your work (red). |
| F4 | Procurement | EVG → **Record the vendor's answer** → *Accepted*, the vendor's file. | **Binding**. Banner *binding 1 / 2*. |
| F5 | Procurement | CCS → *Accepted with deviations* without ticks; then tick *Delivery*, no comment; then with a comment. | Refused twice; then **Deviations: Project Manager decides** (no Technical: item / model not ticked). |
| F6 | Project Manager | Dashboard → *Decide on vendor deviations* → **Accept the deviations: binding**. | Binding with the deviations recorded; all binding → **Handover** in the Project Manager's work (Stage 9). |
| F7 | Technical → Project Manager | `PRJ-2608` AquaPump (item / model deviation): Technical **Not acceptable** (comment mandatory); PM **Accept** without a comment. | PM refused ("Technical did not accept…"): a comment is required to accept anyway. |
| F8 | Procurement | `PRJ-2608` CCS (Electrical Panels + Cables) → *Rejected*, reason *No capacity*, comment. | PO **cancelled**; Electrical Panels and Cables back in **RFQ** (Rev 1, red note "Back from the vendor PO"); Valves, Pumps, Instruments stay as they are. |
| F9 | Procurement → Technical → PM | Re-quote both packages (same vendor or another) → TBE → approve → **Release PO →** (Rev 01) → Project Control → CPO → client not needed. | Only the new vendor PO is made: e.g. `PO-2608-VPS-ELP+CBL Rev 00`, *replaces PO-2608-CCS-ELP+CBL Rev 00*. Same vendor and packages again: `PO-2608-CCS-ELP+CBL Rev 01`. The other vendor POs are untouched. |
| F10 | Project Control | On Rev 01, try **Reject** ticking *Valves* (already on a binding vendor PO). | Refused: "Valves is already on vendor PO …". |

## Already in the sample data
| Project | Shows |
|---|---|
| `PRJ-2607` Pump Station Spares PS-7 | Two vendor POs **to issue** (fresh start). |
| `PRJ-2608` Booster Station BS-5 | Four vendor POs: EuroValve **binding**, AquaPump **deviations with Technical** (item / model + delivery), Cairo Cables (2 packages, one PO) **issued and overdue**, Precision Instruments **to issue**. |
| `PRJ-2609` Filtration Plant FP-2 | EuroValve **rejected** its PO (no capacity) → Valves re-quoted to Steel Line Piping → PO Rev 01 → `PO-2609-SLP-VLV Rev 00` **to issue**, replacing the cancelled one; the cables PO stayed **binding**. |

# Stage 9: Handover to the Project Manager

## Scenario G: acknowledge the handover (`PRJ-2610`)

| # | Acting as | Do | Expected |
|---|---|---|---|
| G1 | Project Manager | Dashboard. | `PRJ-2610` in *Your work*: **All 2 vendor POs binding: acknowledge the handover** (category *Handovers*). Nobody clicked anything to send it. |
| G2 | Procurement, Technical | Open `PRJ-2610`. | Readable; no **Acknowledge handover** button. |
| G3 | Project Manager | `PRJ-2610` → **Acknowledge handover**. | The dialog lists both binding vendor POs: `PO-2610-SLP-VLV` (deviations *none*) and `PO-2610-PIL-INS` (*Delivery*, accepted). |
| G4 | Project Manager | **Acknowledge** without a note. | Done: banner *Handover acknowledged*, step **Ready for shipping (Stage 10)**; the item leaves *Your work*; Procurement and Technical are notified. |
| G5 | Procurement | `PRJ-2610` → History. | "Project Manager acknowledged the handover of 2 binding vendor PO(s)…". Still readable. |
| G6 | Project Manager | Finish `PRJ-2607` (Scenario F) until every vendor PO is binding. | It appears in *Your work* as a handover by itself. |

## Already in the sample data
| Project | Shows |
|---|---|
| `PRJ-2610` Clear Water Tank CWT-3 | Both vendor POs **binding** (one with an accepted delivery deviation): **waiting for the Project Manager**. |
| `PRJ-2611` Sludge Pumps SP-1 | Handover **acknowledged** with a note: **Ready for shipping** (Stage 10, not built). |
