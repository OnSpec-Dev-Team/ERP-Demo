'use strict';
// Server for the Playwright tests (npm run e2e).
// It uses its own folder (data-e2e/) and port (3199), so the tests never touch your data/ or a running `npm start`.
// Every run starts from fresh sample data: the same starting point each time.
const path = require('path');
const { createApp } = require('../server/app');
const { seed } = require('./seed');

const dataDir = path.join(__dirname, '..', 'data-e2e');
const port = Number(process.env.E2E_PORT) || 3199;

seed(dataDir)
  .then(() => {
    const { app } = createApp({ dataDir });
    app.listen(port, '127.0.0.1', () => console.log('E2E server on http://localhost:' + port));
  })
  .catch((e) => { console.error(e); process.exit(1); });
