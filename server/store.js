'use strict';
// File database. The only module that touches data/ on disk.
// - JSON files are written atomically (temp file + rename).
// - history.jsonl files are append-only.
// - withLock() serialises all writes to one record (e.g. one tender folder).

const fs = require('fs');
const path = require('path');

class Store {
  constructor(root) {
    this.root = path.resolve(root);
    this.locks = new Map();
  }

  p(...parts) {
    const full = path.resolve(this.root, ...parts);
    if (full !== this.root && !full.startsWith(this.root + path.sep)) {
      throw new Error('Path escapes data root: ' + parts.join('/'));
    }
    return full;
  }

  exists(...parts) { return fs.existsSync(this.p(...parts)); }

  readJson(rel, fallback) {
    const file = this.p(rel);
    if (!fs.existsSync(file)) {
      if (fallback !== undefined) return fallback;
      throw new Error('Missing file: ' + rel);
    }
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  }

  writeJson(rel, data) {
    const file = this.p(rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
    fs.renameSync(tmp, file);
  }

  appendJsonl(rel, obj) {
    const file = this.p(rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(obj) + '\n');
  }

  readJsonl(rel) {
    const file = this.p(rel);
    if (!fs.existsSync(file)) return [];
    return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  }

  writeFile(rel, buffer) {
    const file = this.p(rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, buffer);
  }

  copyFile(fromRel, toRel) {
    const to = this.p(toRel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(this.p(fromRel), to);
  }

  listDirs(rel) {
    const dir = this.p(rel);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  }

  // Run fn while holding the lock for `key`. Calls for the same key run one after another.
  withLock(key, fn) {
    const prev = this.locks.get(key) || Promise.resolve();
    const run = prev.then(() => fn());
    const tail = run.catch(() => {});
    this.locks.set(key, tail);
    tail.then(() => { if (this.locks.get(key) === tail) this.locks.delete(key); });
    return run;
  }

  // Next running number, e.g. nextNumber('TND', '2026') -> 1, 2, 3 ...
  nextNumber(prefix, bucket) {
    const c = this.readJson('counters.json', {});
    c[prefix] = c[prefix] || {};
    const key = bucket || '_';
    c[prefix][key] = (c[prefix][key] || 0) + 1;
    this.writeJson('counters.json', c);
    return c[prefix][key];
  }
}

module.exports = { Store };
