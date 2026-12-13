# Working agreement for this repo

- **Only one branch: `main`.** Commit every change directly on `main` and push it in the same turn. No other branches: the user just syncs `main` in VS Code.
- Simulation only: fake data, nothing from the real implementation. Feedback is collected outside the app.
- Each department acts as one person and sees only its own work (`docs/access.md`). Rules are enforced on the server.
- Build stage by stage. For each step agree the three axes (needs from previous step, constraints, next step), asking the user one question at a time with choices. Never ask a question that belongs to an earlier stage.
- Files are the database (`data/`, see `docs/data-model.md`). Run `npm test` and `npm run seed` before committing.
