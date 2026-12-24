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

# Stages 5–9: Purchase orders (one per package and vendor)

Rules: [stage-05-po.md](stage-05-po.md). Every project has a **POs** tab: the list of POs, then the selected PO with its revisions (R00, R01…), the three approvals, items, terms, PO data and record. Fake vendor letters to upload: `test-data/vendor-answers/` (each ends with the values to enter).

## Scenario D: draft → vendor + Project Control + CPO (`PRJ-2604`)
| # | Acting as | Do | Expected |
|---|---|---|---|
| D1 | Procurement | `PRJ-2604` → **POs**. | Three drafts, one per package and vendor: `PO-2604-PMP-AQP-R00`, `PO-2604-DOS-CDS-R00`, `PO-2604-ELP-VPS-R00`. |
| D2 | Procurement | Dosing → **Send to vendor, Project Control and CPO →** with nothing filled. | Refused: PO data missing. |
| D3 | Procurement | Fill the PO data, change a unit price → **Send** with the PDF of another PO. | Refused: "not PO-2604-DOS-CDS-R00". |
| D4 | Procurement | Send with its own PDF (link in the dialog). | *With the vendor, Project Control and the CPO*: waits on all three at once. |
| D5 | Procurement | Pumps → change the make / model → **Save**. | *Draft: Technical checks the item change*; sending is refused until Technical answers. |
| D6 | Technical | Pumps → **Technically acceptable →**. | Procurement can send it. |
| D7 | CPO, then Project Control | Dosing → CPO **Approve** first; PC **Reject**: *Payment terms* + comment. | `R00 · Rejected`, `R01` draft for Procurement; the CPO's approval does not carry over. |
| D8 | CPO | Reject a PO with *Vendor not acceptable*. | PO cancelled; the package is back in **RFQ & evaluation** with the note. |

## Scenario E: vendor answers (`PRJ-2605`)
| # | Acting as | Do | Expected |
|---|---|---|---|
| E1 | Procurement | `PO-2605-INS-PIL` → **Record the vendor's answer**: Accepted, `VENDOR-01…` letter. | Waits only on the CPO now. |
| E2 | CPO | Approve it. | *Approved: client decision (PM)*. |
| E3 | Procurement | `PO-2605-CBL-CCS` (overdue) → Comments, tick Price + Delivery, `VENDOR-02…`. | `R01` draft; `R00 · Superseded`. |

## Scenario F: client and acknowledgement (`PRJ-2606`, `PRJ-2607`, `PRJ-2608`)
| # | Acting as | Do | Expected |
|---|---|---|---|
| F1 | Project Manager | `PRJ-2606` Dosing (client answer overdue) → **Record the client's answer**: Rejected, *Delivery site*. | `R01` for Procurement, full round again. |
| F2 | Project Manager | `PRJ-2606` Instruments → **Client approval not needed**. | *Approved: send for the vendor's acknowledgement* (Procurement). |
| F3 | Procurement | `PRJ-2607` Valves → **Send for acknowledgement →**, then **Record the acknowledgement**: *Asks for an edit*, `VENDOR-04…`. | `R01`: full round again (vendor, PC, CPO, client, acknowledgement). |
| F4 | Procurement | `PRJ-2608` Cables (acknowledgement overdue) → Acknowledged, `VENDOR-03…`. | *Binding: PM to acknowledge receipt*. Every side shows ✓ Signed in **Signatures (demo)** and on the PDF. |
| F4b | Project Manager | Same PO → **Acknowledge receipt from Procurement →**. | Binding; **Log a Request for Variation** appears (not before). |
| F5 | Procurement | `PRJ-2609` Steel Line Piping draft → send → vendor **Refused** (`VENDOR-05…`). | PO cancelled; Valves back to RFQ; when approved again a new draft PO is made. |

## Scenario G: variations (`PRJ-2610`, `PRJ-2611`)
| # | Acting as | Do | Expected |
|---|---|---|---|
| G1 | Project Manager | `PRJ-2610` Instruments (binding) → **Log a Request for Variation**: Quantity + Delivery, `VENDOR-06…`. | RFV-01 *Logged: PM decides*. No "Item" choice. |
| G2 | Project Manager | **Send to Procurement for an addendum →**. | Procurement sees the addendum draft with only quantity and delivery fields. |
| G3 | Procurement | Enter qty 4, 10 weeks → **Submit with the signed addendum →** (file required). | *Addendum: PM approves*. |
| G4 | Project Manager | **Approve the addendum**. | Attached as `PO-2610-INS-PIL-R00-A01`; *With addenda* value shown; the R00 itself is unchanged. |

## Already in the sample data
| Project | Shows |
|---|---|
| `PRJ-2601` | Pumps approved in RFQ: its two draft POs already exist while the other packages are still in RFQ. |
| `PRJ-2604` Sludge Dewatering Unit | Three drafts, nothing sent. |
| `PRJ-2605` Reservoir Inlet Works | Valves `R01` after a PC rejection (client contract no.); Instruments with the vendor and CPO; Cables vendor answer overdue. |
| `PRJ-2606` Disinfection Building | Dosing with the client (overdue); Instruments approved, PM to decide; MCC `R01` after vendor comments. |
| `PRJ-2607` Pump Station Spares | Valves to send for acknowledgement; Cables binding, waiting for the **PM to acknowledge receipt**. |
| `PRJ-2608` Booster Station BS-5 | Every step at once: binding, acknowledgement overdue, make / model change with Technical (`R01`), client approved, a draft. |
| `PRJ-2609` Filtration Plant | EuroValve refused (cancelled), Valves re-quoted to Steel Line Piping: new draft; Cables binding. |
| `PRJ-2610` Clear Water Tank | All binding (ready for shipping); a Request for Variation waiting for the PM. |
| `PRJ-2611` Sludge Pumps | All binding; Pumps with addendum `-A01` (incoterm EXW); Cables addendum waiting for the PM. |
| `PRJ-2612` Lift Station LS-2 | **Start the PO flow from zero**: Pumps and Valves acknowledged, both CBE results for Procurement. Enter them from `test-data/offers` OFFER-01 (Pumps) and OFFER-02 (Valves) → Technical → PM approves each → its draft PO goes straight to Procurement. |
