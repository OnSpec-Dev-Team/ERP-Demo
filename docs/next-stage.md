# Stage 4 (RFQ & evaluation): decisions — built on branch claude/stage-4-rfq

See [stage-04-rfq.md](stage-04-rfq.md) for the rules as built. Next: Stage 5 (PO / Contract).

Stages 1 (Tender), 2 (Award) and 3 (Package) are built. A project whose packages are released is **Ready for RFQ**.

## Already in place
- **Released packages.** `projects/<PRJ>/packages.json` → `released`: one entry per package (code, name, revision, item line IDs, estimated cost). Items with qty, unit and estimated cost are in `projects/<PRJ>/project.json` → `items`.
- **Ready projects.** `step: "ready_for_rfq"`, `status: "active"`. They show in Procurement's work list on the Projects screen.
- **Vendors.** Fake vendors `CMP-0101…0110` in `master/companies.json`.
- **Reference.** [reference-flow.md](reference-flow.md), steps 4–6 and the user's description of this stage.

## How the stage is expected to work (from the user, to be confirmed step by step)
Procurement asks about 3 vendors per item, then sends its **first choice for each item** (vendor, price, specs) to **PM for technical approval**. PM approves (final) or asks for edits, which makes a new revision; this repeats until a revision is approved. Price, delivery and payment terms are Procurement's alone. **Project Control can refuse the total price.**

## Decided
| # | Question | Decision |
|---|---|---|
| 1 | Who gives technical approval on vendor offers? | **Technical team reviews** the offers (comments → vendor revises → TBE). **Project Management gives the final approval.** Procurement runs the CBE in parallel. (Reference artifact v3 + user, 15 Dec) |
| 2 | What does one RFQ cover? | **One RFQ per package**, with all its items, sent to several vendors. A vendor may quote only some of the items. |
| 3 | Vendor communication | **Outside the demo.** Procurement acknowledges the RFQ (released packages), deals with vendors outside the system (sending RFQs, offers, negotiation), then **comes back with the selected vendor and all the data needed for review**. The demo does not track RFQs sent or offers from non-selected vendors. |
| 4 | Split items across vendors? | **Yes.** Procurement picks a vendor **per item**, so one package can end with several vendors (and later several POs). |
| 5 | What Procurement enters | Full commercial set. **Per item:** vendor, unit price, currency. **Per vendor:** offer reference and date, offer file (PDF), delivery time, payment terms, incoterm, country of origin, validity date. This is the **CBE result** (the comparison itself is done outside the demo). It goes to Technical (TBE) and PM (final approval). **Every submission is a revision** (Rev 0, 1, 2…), all kept. |
| 6 | Order of review | **Technical first (TBE), then PM** (final approval). A Technical rejection goes straight back to Procurement. |

## Questions to settle (one by one)
1. Is the document Procurement sends to PM one per package, or per item?
2. Must Procurement record all 3 vendor offers, or only the first choice?
3. What does PM's technical approval cover: vendor + specs per item? Can PM approve some items and return others?
4. Where does Project Control's price check sit: on every revision, or once PM has approved? What does PC compare against (package estimated cost)?
5. If Project Control refuses the price, what restarts: a new revision from Procurement with another vendor?
6. What does Stage 5 (PO) receive: one settled vendor per item, grouped by vendor within the package?
7. Can PM reopen packages once an RFQ has started (open point 1 of Stage 3)?
