# Stage 3: Package

```
Project opened ──► Packaging (PM) ──► Release all ──► Procurement acknowledgement ──► Ready for RFQ (Stage 4)
                       ▲                                 │                               │
                       └──────── Reopen (PM, reason + note) ◄─────────────────────────────┘
```

**Item:** one line of the awarded BOQ, exactly as at award (e.g. "1.1 GRP pipe DN300, 1,020 m").
**Package:** a named group of items bought together, normally from the same kind of vendor (e.g. "GRP / FRP Piping" = items 1.1 + 1.2). PM does not buy anything here: PM only groups. Each package becomes one unit of work for Procurement (RFQ, PM approval loop, later one PO per vendor).

## Decisions
| # | Question | Decision |
|---|---|---|
| 1 | What a package holds | **Procurement items only.** Engineering and Construction lines may come later. |
| 2 | How a package is built | PM **picks items** from the awarded list. Nothing is typed again. Packages start **pre-filled from Procurement's estimate groups**; PM adjusts. |
| 3 | Coverage | Each item goes **whole** into **exactly one** package. No splitting. |
| 4 | Technical's part | **None here.** Technical (led by PM) approves vendor choices in Stage 4. |
| 5 | When packages go to Procurement | **All at once**, only when every item has a package. |
| 6 | Package name | Picked from a **master list** (`package_categories`, e.g. GRP / FRP Piping, Valves, Pumps). ID: `PRJ-2601-GRP`. |
| 7 | Same category twice in a project | **No.** One package per category per project. |
| 8 | Changes after release | Locked. **PM can reopen** with a mandatory reason and note; Procurement is notified. On the next release a changed package gets the **next revision**; an emptied one is kept as **cancelled**. |
| 9 | Procurement on release | Procurement (and Technical) **get access to the project only at release**. Procurement must **acknowledge the released packages**; then the project is **Ready for RFQ**. After a reopen and new release, it acknowledges again. (Changed by the access rules: first decision was "no extra acknowledgement".) |

## Step 3 · Packaging (PM)
| Axis | |
|---|---|
| **Needs from previous step** | The project just opened by PM; the awarded item list (final BOQ revision) with estimated costs. |
| **Constraints** | PM only. Project active (not on hold, not closed). Package from the master list. Each item in at most one package. Saving can be partial. |
| **Next step** | Release (below). |

## Release (PM)
| Axis | |
|---|---|
| **Needs** | Every awarded item has a package. |
| **Constraints** | All packages together. First release: every package Rev 0. Later releases: unchanged packages keep their revision, changed ones get +1, new ones Rev 0, emptied ones become cancelled. |
| **Next step** | Project step `procurement_ack`; Procurement and Technical get access and are notified. |

## Procurement acknowledgement (Procurement)
| Axis | |
|---|---|
| **Needs** | Packages released by PM. |
| **Constraints** | Procurement only. Not on hold. Logs which release was acknowledged. PM can still reopen. |
| **Next step** | Project step `ready_for_rfq`. Stage 4 reads `projects/<PRJ>/packages.json` → `released`. |

## Reopen (PM)
Reason from the `package_reopen` list (Client change / variation, Items grouped wrongly, Vendor market needs a different split, Other) and a mandatory note. Allowed at `procurement_ack` or `ready_for_rfq`. Project returns to `packaging`; Procurement and Technical notified (they keep read access).

## Open points
| # | Point | Status |
|---|---|---|
| 1 | Should reopening be blocked once a package has an RFQ or PO in Stage 4+? | Decide when Stage 4 is built. |
| 2 | Package budget (artifact v3) | Not used: the demo shows each package's **estimated cost** from the tender; budget decided later with Project Control. |
| 3 | The master list content | Sample list; replace with Onspec's real categories (no real data in the demo). |
