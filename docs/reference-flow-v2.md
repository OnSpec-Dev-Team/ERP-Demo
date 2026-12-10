# Reference: EPC procurement flow, version 2

A working summary of the shared flow artifact "EPC Procurement Flow: Tender to Payment" (version 2: recorded walkthrough, forms pack, ERP requirements and the 9 December meeting with Procurement and Project Control). Use it when designing each stage. **Decisions made in our stage-by-stage Q&A win over this page.** Where the two differ, it says so below.

Source tags: **[M]** meeting 9 Dec · **[W]** walkthrough · **[F]** forms pack · **[?]** to confirm.

## The 18 steps and where they sit in this demo

| # | Step (artifact) | Owner | Demo stage |
|---|---|---|---|
| 1 | Tender: tender documents and scope go to Technical + Procurement | Tendering team | Stage 1. **BD** does this here |
| 2 | Design estimate, only if design is in scope | Technical | Stage 1, step 3 (built) |
| 3 | Item cost estimate (indicative vendor prices, past offers) | Procurement | Stage 1, step 3 (built) |
| 4 | Design + item estimate summed, sent to BD | Technical + Procurement | Stage 1, end of step 3 (built) |
| 5 | Tender status: Awarded / Closed / On hold | BD | Stage 1 decision (built) |
| 6 | Project set-up: items + budget to PM; PM and Procurement Manager assigned | PM | Stage 2 Award (built). **No individual assignments:** each department is one person |
| 7 | Package: PM + Technical cut the item list into packages named by material/equipment (e.g. FRP Piping, Chemical Dosing), Rev 0 | PM + Technical | **Stage 3: next** |
| 8 | PR with revision number; a new Rev notifies Procurement; PO later quotes BOQ/MTO refs | PM → Procurement | Stage 4 |
| 9 | RFQ to selected vendors (vendor list ~7,000 entries, ~30 categories); a vendor may price part of the list | Procurement | Stage 5 |
| 10 | Technical loop: offer → comments → revised offer (Rev 0, 1, 2…) until Technical Approval; log every revision and price change | Technical ↔ Vendor via Procurement | Stage 6 |
| 11 | CBE: compare technically approved vendors on price, delivery, payment term, country of origin; project priority decides, not lowest price alone; ends with **one vendor settled** | Procurement | Stage 7 |
| 12 | PO (supply only: Local/Foreign PO form) or Contract (vendor also executes: English/Arabic contract form) | Procurement | Stage 8 |
| 13 | Project Control reviews **every** PO, **in parallel** with step 14 | Project Control | Stage 8 |
| 14 | Client/consultant approval **only when needed** (no fixed criterion); PM obtains it | Client via PM | Stage 8 |
| 15 | Issue PO + vendor acknowledgment (signed and stamped POA); **delivery period counts from the POA** | Procurement → Vendor | Stage 8 |
| 16 | Handover to PM: addenda (e.g. 100 m → 120 m), invoiced vs received, profit/loss per package; variations limited to ±25% of PO value | Procurement → PM | Stage 9 |
| 17 | Shipping: vendor sends shipping docs, Procurement approves; customs; delivery to site; CargoX number on Foreign PO | Vendor / agent → Procurement | Stage 10 |
| 18 | Payment, two paths: supplier PO paid on PO payment term after arrival (alert before due date); contractor invoice: PM review → Chief Projects Officer → Finance; warn at 90% of contract value | PM → Accounting | Stage 11 |

## Fields a project needs to open (artifact table)

| Field | Comes from | In the demo now |
|---|---|---|
| Project number and name | BD at award [F] | Yes: `PRJ-YYNN` + tender name |
| Client name and **client contract / order number** [F] | BD | Client yes; we store the client's *tender* reference. **Contract/order number: open** |
| Scope summary and tender documents [M] | Tendering team | Yes |
| Item list by discipline: qty, unit, estimated unit price [M] | Procurement estimate | Yes (`project.items`) |
| Design in scope (yes/no) and design estimate [M] | Technical | Yes |
| Project budget [M] | Roll-up of design + item estimates | **Decided later** (with Project Control) |
| PM and Procurement Manager [W] | Assigned at award | Not used: departments act as one person |
| **Delivery destination / site and "care of" party** [F] | BD / PM | **Open**: needed by the PO form (Ship To, Care of) |
| **Currency and VAT status** [F] | BD | Currency yes; **VAT status open** (PO form: Order Currency, Payment Currency, VAT) |
| Client/consultant approval needed on POs [M] | Set **per PO** by the PM | Later, in the PO stage |

The PM chose one-click project opening. The open fields above are captured when a later stage needs them (Package or PO).

## PO number pattern (forms pack)
`OTEC(Project No.) – Client Name – Package Name – Vendor Name – PO – (Project Number)xx – Rev.00`
- The client part is **inconsistent**: the Arabic contract number leaves it out. [?]
- Package name is the full name (spaces included), so a short code may be needed.
- A different vendor on the same package means a different PO.
- The sequence is the project number followed by a two-digit running number within the project.
- Changes **before** vendor acknowledgment bump the revision; changes **after** acknowledgment need an addendum.
- The English contract form has no "PO" marker.
- The terms are cited as Rev. 03 on the PO forms, but the current terms file is Rev. 04. [?]

## Models worth simulating later
- **Parallel approvals:** the issue date is set by the slower of Project Control and client/consultant; without client approval, Project Control alone sets it.
- **Payment clock (supplier PO):** e.g. 100% two weeks after arrival on site; warn the PM N days before. Vendor registration documents (commercial register, tax card, signatory ID) must be valid to pay.
- **CBE weights:** cost first / deadline first / balanced; vendors without Technical Approval are excluded.

## Open questions from the artifact, by stage
- **Package:** Who creates the package and its item list (PM, Technical, Engineering)? Entered in the system or uploaded as Excel? Package template with product list, categories, sizes, linked back to tender items.
- **PR:** Who approves a Rev before it reaches Procurement? What happens to offers already received when a new Rev arrives?
- **RFQ:** One vendor list with tags instead of repeated rows per category? Bulk RFQ to a whole category?
- **Technical loop:** Technical Approval per vendor or per package? Record why a price moved between revisions?
- **CBE:** Who reads and signs it? A value threshold that adds a second reader? Show each package's CBE next to its tender estimate.
- **PO:** PO vs Contract rule (no Service Agreement form exists). Terms Rev. 03 vs 04. What Project Control checks (budget, schedule, cost code); value threshold? How the five printed signatures (Procurement Manager, PM, Chief Projects Officer, Finance Manager, CEO) fit beside this review. What decides whether client approval is needed? If the client rejects the vendor, restart at RFQ or CBE? Does the client keep an approved vendor list?
- **Acknowledgment:** Who chases a late vendor, and after how many days? Are registration documents returned here?
- **Handover:** PM takes over at PO issue or at vendor kickoff? Who approves an addendum; what happens past ±25%?
- **Shipping:** Meaning of codes "00" / "04". Who records the arrival date? Who arranges freight, customs and duties?
- **Payment:** Which vendor documents block payment when expired? Who is warned, and how many days before? English vs Arabic contract payment terms: which is standard?
