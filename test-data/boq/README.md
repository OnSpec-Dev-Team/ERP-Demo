# Sample BOQ files (fake data)

Import them on a tender at **Extract information**: BOQ tab → **Import Excel**. Rebuild with `node scripts/make-test-boqs.js`.

| File | Lines | What it tests |
|---|---|---|
| BOQ-01-Pump-Station-Rev0.xlsx | 15 | Normal BOQ, all 5 disciplines. Hand over works. |
| BOQ-02-Pump-Station-Rev1-addendum.xlsx | 15 | Use after **New BOQ revision** (client addendum) on the BOQ-01 tender: item 1.1 qty 850→920, item 3.1 description changed, 3.3 crane removed, 5.3 added. Procurement's sheet keeps 12 prices; 1.1, 3.1 and 5.3 are empty. |
| BOQ-03-Transmission-Pipeline-large.xlsx | 35 | Larger BOQ for grouping many lines. |
| BOQ-04-Storage-Tanks-labels.xlsx | 15 | Discipline and unit written as names (Piping, Metre, Cubic metre…) instead of codes: still imported. |
| BOQ-05-With-errors.xlsx | 8 | Import shows 4 warnings (no item no., unit "pcs", qty "three", discipline "plumbing"); hand over is refused listing 6 items to fix. |
