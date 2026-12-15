# Stage 4: RFQ & evaluation

Starts when Procurement **acknowledges** the packages Project Management released (Stage 3). Ends when **every package is approved**: the project is then **Ready for PO** (Stage 5).

## What RFQ means here
- **BOQ**: the client's list of everything in the project, priced by Onspec to bid (Stage 1).
- **RFQ** (Request for Quotation): Onspec asks vendors to quote **one package**. Vendors answer with offers. **One RFQ per package.**
- **CBE** (Commercial Bid Evaluation): Procurement compares the offers (price, delivery, payment terms) and settles a vendor per item.
- **TBE** (Technical Bid Evaluation): Technical checks the selected offers meet the specs.

## Decisions (15 Dec)
| # | Decision |
|---|---|
| 1 | **Technical reviews** (TBE); **Project Management gives the final approval**. |
| 2 | **One RFQ per package**, all its items. |
| 3 | **Vendor communication is outside the demo** (sending RFQs, offers, negotiation). Procurement comes back with the selected vendors and all the data needed for review. |
| 4 | **Items can be split across vendors**: a vendor per item. |
| 5 | Procurement enters the **CBE result**: per item vendor, unit price, currency; per vendor offer reference, date and file, delivery, payment terms, incoterm, country of origin, validity date. Every submission is a **revision**. |
| 6 | **Technical first, then PM.** A Technical rejection goes straight back to Procurement; PM only sees revisions Technical accepted. |

## Flow per package
```
Procurement (CBE result, Rev n)  →  Technical (TBE)  →  Project Management (final approval)  →  Approved
        ↑                               │ reject + comment         │ return + comment
        └───────── Rev n+1 ─────────────┴──────────────────────────┘
```

## Steps: the three axes
| Step | Needs from previous | Constraints | Next |
|---|---|---|---|
| **CBE result** (Procurement) | Released, acknowledged package. Rev 0 starts with the tender estimate's vendor per item; later revisions start from the last one. | Every item: vendor (vendor list), unit price > 0, currency. Every vendor used: offer ref, offer date (not future), offer file, delivery, payment terms, incoterm (EXW…DDP), origin, validity (not expired). An exchange rate for every foreign currency, frozen with the send date. Partial saves allowed. | Sent to Technical as Rev n. |
| **TBE** (Technical) | The sent revision. | Accept (comment and TBE file optional) or reject (comment mandatory). | Accept → PM. Reject → Rev n+1 with Procurement. |
| **Final approval** (Project Management) | Revision with TBE accepted. | Approve (comment optional) or return (comment mandatory). | Approve → package approved. Return → Rev n+1 with Procurement. |

- All revisions are kept with their prices, vendors, terms, TBE and PM decisions. Older ones open read-only.
- The screen compares each package's CBE cost with its estimated cost from the tender.
- **Reopen packaging**: PM can reopen only until Procurement sends its first CBE result on any package. On re-release, unchanged packages keep their RFQ draft; changed ones restart at Rev 0.
- **On hold / closed**: nothing moves.
- **Who sees it**: PM, Project Control (read-only), Procurement and Technical (since release). "Your work" shows each department the packages waiting on it.

## What to write in each vendor field
| Field | What it is | Example |
|---|---|---|
| Offer ref | The vendor's quotation number (add the revision if they re-quoted) | `PI-Q-2026-118`, `PI-Q-2026-118 Rev 1` |
| Offer date | The date printed on the quotation (not in the future) | 2026-12-10 |
| Offer file | The quotation PDF received from the vendor | — |
| Delivery | **Dropdowns, no free text.** A number (1–104), a unit (days / weeks / months) and what it counts from: PO signing, PO acknowledgement, advance payment received, LC opened, approved drawings, or **Ex-stock** (number and unit then not needed) | `8` `weeks` `from PO acknowledgement` |
| Payment terms | **Picked, not typed.** The **Set payment terms** dialog offers 14 common terms (100% advance, cash on delivery, net 30/60/90, 30/70, 50/50, 30/60/10, 20/70/10, LC at sight, LC 90 days, CAD, progress…). Picking one fills the plan; any plan can also be built row by row: **% + when** (PO signing, approved drawings, ready for shipment, shipping documents, delivery to site, installation, commissioning, end of warranty, monthly progress) **+ days after** (0–180) **+ method** (bank transfer, LC at sight, deferred LC, CAD, cheque). Rows must add up to 100%. Plus the **bank guarantee** (none, advance payment, performance, both). | `30% on PO signing (advance) by bank transfer; 70% 30 days after delivery to site by bank transfer · Advance payment guarantee` |
| Incoterm | Who pays and carries the risk for transport, insurance and customs | EXW (we collect at the vendor's works) · FCA · FOB (vendor loads on the ship) · CFR · CIF (vendor pays freight and insurance to our port) · DAP (delivered to site, we clear customs) · DDP (delivered to site, duties paid) |
| Origin | Country where the goods are made (customs duties, client restrictions): picked from a list | `Germany` |
| Valid until | Last day the offer's prices hold; must not have passed when sending | 2027-01-31 |

## Offered item (per BOQ line)
Vendors often offer a different item that still meets the specs. Under each item's description, **Offered item / alternative** lets Procurement record it:
- **As specified** (optionally with the vendor's make / model), or
- **Alternative**: make / model, the offered description (starts as the BOQ text: change only what differs, e.g. DN300 → DN250, PN10 → PN16) and **what is different**, picked from a list (size / diameter, pressure / power rating, material, capacity / performance, make / model, standard / code, other).

Alternatives are shown in amber to Technical and PM, and are kept in each revision. Technical accepts or rejects them in the TBE. The BOQ line itself does not change.

Only the **offer ref** (the vendor's own number), the revision **note** and the reject/return **comments** stay free text.

## Files
`projects/<PRJ>/rfq.json` (see data-model.md) and `projects/<PRJ>/documents/` (vendor offers, TBE files).
