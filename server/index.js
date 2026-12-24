'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('./app');
const { seed } = require('../scripts/seed');

const dataDir = path.join(__dirname, '..', 'data');
const port = Number(process.env.PORT) || 3100;

(async () => {
  // SEED_SET=demo (Docker / Coolify): the end-user test set. The data is rebuilt when it is missing
  // or was built from another set (e.g. the volume still holds the full sample data).
  const set = process.env.SEED_SET || 'full';
  const marker = path.join(dataDir, 'seed-set.txt');
  const have = fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8').trim() : null;
  const empty = !fs.existsSync(path.join(dataDir, 'master', 'users.json'));
  if (empty || (process.env.SEED_SET && have !== set)) {
    console.log('Creating the fake sample data (' + set + ')…');
    await seed(dataDir, { set });
  }
  const { app } = createApp({ dataDir });
  // Listen on every network interface, so colleagues on the same network can open it.
  app.listen(port, '0.0.0.0', () => {
    // Real network cards only: skip WSL / Hyper-V / VirtualBox / Docker adapters.
    const lan = Object.entries(os.networkInterfaces())
      .filter(([name]) => !/vEthernet|WSL|VirtualBox|VMware|Docker|Loopback/i.test(name))
      .flatMap(([, list]) => list.filter((x) => x.family === 'IPv4' && !x.internal))
      .map((i) => 'http://' + i.address + ':' + port);
    console.log('ERP Demo running at http://localhost:' + port);
    if (lan.length) console.log('On your network (share this): ' + lan.join('  '));
  });
})().catch((e) => { console.error(e); process.exit(1); });
