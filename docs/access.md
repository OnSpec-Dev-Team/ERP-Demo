# Access: who sees what

Each department sees only the records of its own job. Each department acts as one person (no individual users).
The **server enforces** these rules on every read and action (`server/workflow/access.js`); the screens only show what the server allows. A direct link outside a department's access is refused with a message explaining why.

| Department | Menu | Tenders | Ready for Award | Projects |
|---|---|---|---|---|
| **Business Development** | Tenders, Workflow cycle | **All**: tendering, estimation, submission, status (incl. awarded / closed) | No | **No access after the award** (it doesn't even see which project picked its tender up) |
| **Procurement** | Tenders, Projects, Workflow cycle | **Only while at cost estimation** (works with BD only, no technical approval) | No | **Only after PM releases all packages**; then acknowledges them |
| **Technical** | Tenders, Projects, Workflow cycle | Only tenders with **design in scope while at cost estimation** | No | Only after PM releases all packages (technical approval comes in Stage 4) |
| **Project Management** | Ready for Award, Projects, Workflow cycle | No (only the tender documents carried into its projects) | Yes | **All** |
| **Project Control** | Everything | All, read-only | Yes, read-only | All, read-only |

- **Workflow cycle** page (map of stages and rules, no records): everyone.
- **Tender documents** can be downloaded with the tender, or with a project opened from that tender.
- Visibility follows the step: e.g. when Procurement completes its estimate (step moves to submission) or returns the tender to BD, the tender leaves Procurement's list.
- Home page per department: the first menu entry.

## Open points
| # | Point | Status |
|---|---|---|
| 1 | Should Procurement keep read-only access to tenders it estimated (to see won / lost)? | Decided **no** for now. |
| 2 | Technical's project access will gain actions in Stage 4 (technical approval with PM). | With Stage 4. |
