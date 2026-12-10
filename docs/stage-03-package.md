# Stage 3: Package

```
Project (Procurement acknowledged) ──► Packaging (PM) ──► Release all ──► Ready for RFQ (Stage 4, Procurement)
                                            ▲                  │
                                            └── Reopen (PM, reason + note) ◄┘
```

**Item:** one line of the awarded BOQ, exactly as at award (e.g. "1.1 GRP pipe DN300, 1,020 m").
**Package:** a named group of items bought together, normally from the same kind of vendor (e.g. "GRP / FRP Piping" = items 1.1 + 1.2). PM does not buy anything here: PM only groups. Each package becomes one unit of work for Procurement (RFQ, PM approval loop, later one PO per vendor).

## Decisions
| # | Question | Decision |
|---|---|---|
| 1 | What a package holds | **Procurement items only.** Engineering and Construction lines may come later. |
| 2 | How a package is built | PM **picks items** from the awarded list. Nothing is typed again. |
| 3 | Coverage | Each item goes **whole** into **exactly one** package. No splitting. |
| 4 | Technical's part | **None here.** Technical (led by PM) approves vendor choices in Stage 4. |
| 5 | When packages go to Procurement | **All at once**, only when every item has a package. |
| 6 | Package name | Picked from a **master list** (`package_categories`, e.g. GRP / FRP Piping, Valves, Pumps). ID: `PRJ-2601-GRP`. |
| 7 | Same category twice in a project | **No.** One package per category per project. |
| 8 | Changes after release | Locked. **PM can reopen** with a mandatory reason and note; Procurement is notified. On the next release a changed package gets the **next revision**; an emptied one is kept as **cancelled**. |
| 9 | Procurement on release | Notified; packages show in its work list as **Ready for RFQ**. No extra acknowledgement. |

## Step 3 · Packaging (PM)
| Axis | |
|---|---|
| **Needs from previous step** | Procurement acknowledged the project; the awarded item list (final BOQ revision) with estimated costs. |
| **Constraints** | PM only. Project active (not on hold, not closed). Package from the master list. Each item in at most one package. Saving can be partial. |
| **Next step** | Release (below). |

## Release (PM)
| Axis | |
|---|---|
| **Needs** | Every awarded item has a package. |
| **Constraints** | All packages together. First release: every package Rev 0. Later releases: unchanged packages keep their revision, changed ones get +1, new ones Rev 0, emptied ones become cancelled. |
| **Next step** | Project step `ready_for_rfq`; Procurement notified. Stage 4 reads `projects/<PRJ>/packages.json` → `released`. |

## Reopen (PM)
Reason from the `package_reopen` list (Client change / variation, Items grouped wrongly, Vendor market needs a different split, Other) and a mandatory note. Project returns to `packaging`; Procurement notified.

## Open points
| # | Point | Status |
|---|---|---|
| 1 | Should reopening be blocked once a package has an RFQ or PO in Stage 4+? | Decide when Stage 4 is built. |
| 2 | Package budget (artifact v3) | Not used: the demo shows each package's **estimated cost** from the tender; budget decided later with Project Control. |
| 3 | The master list content | Sample list; replace with Onspec's real categories (no real data in the demo). |
