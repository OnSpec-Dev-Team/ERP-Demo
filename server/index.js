'use strict';
const fs = require('fs');
const path = require('path');
const { createApp } = require('./app');
const { seed } = require('../scripts/seed');

const dataDir = path.join(__dirname, '..', 'data');
const port = Number(process.env.PORT) || 3000;

(async () => {
  if (!fs.existsSync(path.join(dataDir, 'master', 'users.json'))) {
    console.log('No data found: creating the fake sample data (npm run seed)…');
    await seed(dataDir);
  }
  const { app } = createApp({ dataDir });
  app.listen(port, () => console.log('ERP Demo running at http://localhost:' + port));
})().catch((e) => { console.error(e); process.exit(1); });
