# Working agreement for this repo

- **Every request gets its own branch** (`claude/<topic>`). Commit, push the branch, then **merge it into `main` and push `main`** in the same turn. Later edits are new requests: new branch, same steps.
- Simulation only: fake data, nothing from the real implementation. Feedback is collected outside the app.
- Each department acts as one person and sees only its own work (`docs/access.md`). Rules are enforced on the server.
- Build stage by stage. For each step agree the three axes (needs from previous step, constraints, next step), asking the user one question at a time with choices. Never ask a question that belongs to an earlier stage.
- Files are the database (`data/`, see `docs/data-model.md`). Run `npm test` and `npm run seed` before committing.
