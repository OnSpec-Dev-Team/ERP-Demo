# Reference: EPC procurement flow (artifact version 3)

A working summary of the shared flow artifact "EPC Procurement Flow: Award to Payment" (version 3, which adds the 10 December discussion with the CPO to the walkthrough, the forms pack and the 9 December meeting). Use it when designing each stage. **Decisions made in our stage-by-stage Q&A win over this page.** Where the two differ, it says so below.

Source tags: **[C]** CPO 10 Dec · **[M]** meeting 9 Dec · **[W]** walkthrough · **[F]** forms pack · **[?]** to confirm.

## What changed from version 2
- Tendering is out of the real workflow: it starts after the Award [C]. **The demo keeps Stage 1 (Tender)** because it feeds the Award.
- PM opens the project with number, budget and details [C]. **Demo:** one click, budget decided later (user's decision).
- PM splits the project into packages; a package can hold Engineering (hours), Procurement (items) and Construction (site) lines [C]. **Demo:** Procurement items only (user's decision).
- PM hands each package to Technical and Procurement as an RFQ; the technical loop (TBE, technical approval) runs **in parallel** with the commercial evaluation (CBE) [C].
- The PO takes the TBE as an input; budget comparisons start from the package budget.

## The 13 steps and where they sit in this demo

| # | Step (artifact) | Owner | Demo stage |
|---|---|---|---|
| – | Tender and cost estimate | BD, Procurement, Technical | Stage 1 Tender (built) |
| 1 | Project set-up after the Award | PM | Stage 2 Award (built), plus Procurement acknowledgement |
| 2 | Packages | PM | Stage 3 Package (built) |
| 3 | RFQ hand-over to Technical + Procurement | PM | Stage 3 release → Stage 4 |
| 4 | RFQ out to vendors (vendor list ~7,000 entries, ~30 categories); a vendor may price part of the list | Procurement | **Stage 4 RFQ & evaluation: next** |
| 5 | Technical loop: offer → comments → revised offer (Rev 0, 1, 2…) until TBE + technical approval | Technical ↔ Vendor via Procurement | Stage 4, parallel track |
| 6 | CBE: price, delivery, payment term, country of origin; project priority decides; one vendor settled | Procurement | Stage 4, parallel track |
| 7 | PO (supply only) or Contract (vendor also executes) | Procurement | Stage 5 |
| 8 | Project Control reviews **every** PO, in parallel with 9 | Project Control | Stage 6 PO approvals (**demo:** PM → Project Control → CPO, in sequence) |
| 9 | Client/consultant approval only when needed (no fixed criterion); PM obtains it | Client via PM | **Stage 7 Client approval** (demo: separate, after internal approval) |
| 10 | Issue + vendor acknowledgment (signed, stamped POA); delivery counts from the POA | Procurement → Vendor | Stage 8 |
| 11 | Handover to PM: addenda, invoiced vs received, profit/loss per package; variations ±25% of PO value | Procurement → PM | Stage 9 |
| 12 | Shipping: docs approved by Procurement, customs, delivery to site; CargoX number on Foreign PO | Vendor / agent → Procurement | Stage 10 |
| 13 | Payment: supplier PO on payment term after arrival; contractor invoice PM → CPO → Finance, warn at 90% of contract value | PM → Accounting | Stage 11 |

### The user's description of Stage 4 (to design next)
Procurement asks about 3 vendors per item, then sends its **first choice for each item** (vendor, price, specs) to **PM for technical approval**. Approved means final. Any edit asks for a new revision with the required change, until a revision is approved, whatever its number. Price, delivery time and payment terms are Procurement's alone. **Project Control can refuse the total price.**

## Fields a project needs to open (artifact table)

| Field | Comes from | In the demo now |
|---|---|---|
| Project number, name | PM [C][F] | Yes: `PRJ-YYNN` + tender name |
| Project budget | PM [C] | **Decided later** (with Project Control) |
| Client name and **client contract / order number** [F] | PM | Client yes; **contract/order number: open** |
| **Delivery site and "care of" party** [F] | PM | **Open**: needed by the PO form |
| Currency and **VAT status** [F] | PM | Currency yes; **VAT open** |
| PM and Procurement Manager | Assigned at award [?] | Not used: departments act as one person |
| Client/consultant approval needed on POs [M] | Set per PO by PM | Later, in the PO approvals stage |

The open fields will be captured when the PO stage needs them.

## PO number pattern (forms pack)
`OTEC(Project No.) – Client Name – Package Name – Vendor Name – PO – (Project Number)xx – Rev.00`
- The client part is inconsistent: the Arabic contract number leaves it out. [?]
- Package name comes from the package master list (demo: `package_categories`, with a short code).
- A different vendor on the same package means a different PO.
- Sequence: the project number plus a two-digit running number within the project.
- Changes before vendor acknowledgment bump the revision; after acknowledgment they need an addendum.
- Terms cited as Rev. 03 on the PO forms; the current terms file is Rev. 04. [?]

## Models worth simulating later
- **Parallel approvals:** the slower of Project Control and client/consultant sets the issue date.
- **Payment clock:** e.g. 100% two weeks after arrival; warn PM N days before; vendor registration documents must be valid.
- **CBE weights:** cost first / deadline first / balanced. Whether a vendor without technical approval is excluded or only flagged is open.
- **Package budget:** package estimate vs CBE result vs PO value (the demo keeps each package's estimated cost from the tender).

## Open questions from the artifact, by stage
- **RFQ:** One vendor list with tags instead of repeated rows? Bulk RFQ to a whole category? What happens to offers already received when the RFQ is revised?
- **Technical loop:** Approval per vendor or per package? Record why a price moved between revisions?
- **CBE:** Who reads and signs it? A value threshold that adds a second reader?
- **PO:** PO vs Contract rule (no Service Agreement form). Terms Rev. 03 vs 04.
- **Approvals:** What Project Control checks (budget, schedule, cost code); value threshold? How the five printed signatures fit. What decides whether client approval is needed? If the client rejects the vendor, restart at RFQ or CBE?
- **Acknowledgment:** Who chases a late vendor, after how many days?
- **Handover:** PM takes over at PO issue or at kickoff? Who approves an addendum; past ±25%?
- **Shipping:** Codes "00" / "04". Who records the arrival date? Freight, customs, duties?
- **Payment:** Which expired vendor documents block payment? Who is warned, how many days before? English vs Arabic contract payment terms?
