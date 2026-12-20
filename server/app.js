'use strict';
// HTTP layer. Thin: it maps requests to TenderService actions.
// The acting user comes from the X-User-Id header (role picker, no passwords: simulation only).

const path = require('path');
const express = require('express');
const multer = require('multer');
const { Store } = require('./store');
const { Master } = require('./workflow/master');
const { TenderService, STEP_LABELS } = require('./workflow/tender');
const { buildTemplate, parseBoq } = require('./workflow/boq-excel');
const { STAGES } = require('./workflow/stages');
const { ProjectService, STEP_LABELS: PROJECT_STEPS } = require('./workflow/project');
const { NotFoundError } = require('./workflow/errors');
const { Access } = require('./workflow/access');
const { Feed } = require('./workflow/feed');

function createApp(opts = {}) {
  const store = new Store(opts.dataDir || path.join(__dirname, '..', 'data'));
  const master = new Master(store);
  const tenders = new TenderService(store, master, { now: opts.now });
  const projects = new ProjectService(store, master, tenders, { now: opts.now });
  tenders.refreshPlacements();
  projects.refreshPlacements();
  const access = new Access(tenders, projects);
  const feed = new Feed(store, tenders, projects, access, opts.now);
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 10 } });

  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  const wrap = (fn) => (req, res, next) => Promise.resolve().then(() => fn(req, res)).catch(next);
  const who = (req) => master.user(req.get('X-User-Id'));
  // Multipart requests carry the JSON payload in a "data" field.
  const body = (req) => (req.is('multipart/form-data') ? JSON.parse(req.body.data || '{}') : req.body || {});

  app.get('/api/master', (req, res) => res.json({ ...master.all(), steps: STEP_LABELS, project_steps: PROJECT_STEPS, stages: STAGES }));
  app.get('/api/stages', (req, res) => res.json(STAGES));

  // The menu entries the acting department may open.
  app.get('/api/me', wrap((req, res) => { const u = who(req); res.json({ user: u, pages: access.pages(u), waiting: feed.waiting(u), unread: feed.notifications(u).unread }); }));
  // Welcome screen (demo role picker): waiting count per department and the portfolio.
  app.get('/api/overview', wrap((req, res) => res.json(feed.overview(master.all().users))));

  // Notifications (per department) and the latest activity across the records it can see.
  app.get('/api/notifications', wrap((req, res) => res.json(feed.notifications(who(req)))));
  app.post('/api/notifications/read', wrap((req, res) => res.json(feed.markRead(who(req), (req.body || {}).ids))));
  app.post('/api/notifications/prefs', wrap((req, res) => res.json(feed.setPrefs(who(req), (req.body || {}).prefs))));
  app.get('/api/activity', wrap((req, res) => res.json(feed.activity(who(req), Math.min(50, Number(req.query.limit) || 12)))));

  app.get('/api/tenders', wrap((req, res) => { const u = who(req); res.json(tenders.list().filter((s) => access.tenderVisible(u, s))); }));

  app.post('/api/tenders', upload.array('files', 10), wrap(async (req, res) => {
    const t = await tenders.create(who(req), body(req), req.files);
    res.status(201).json(t);
  }));

  app.get('/api/tenders/:id', wrap((req, res) => {
    const user = who(req);
    access.checkTender(user, req.params.id);
    const d = tenders.detail(req.params.id, user);
    // Business Development has no access after the award: hide which project picked the tender up.
    if (user.department === 'BD') {
      if (d.handoff) d.handoff = { ...d.handoff, consumed_by: undefined, consumed_at: undefined };
      d.history = d.history.filter((e) => e.action !== 'project_opened');
    }
    res.json(d);
  }));

  app.get('/api/tenders/:id/boq/:rev', wrap((req, res) => {
    access.checkTender(who(req), req.params.id);
    const b = tenders.boq(req.params.id, Number(req.params.rev));
    if (!b) throw new NotFoundError('Revision not found.');
    res.json({ boq: b, estimate: tenders.estimate(req.params.id, Number(req.params.rev)) });
  }));

  // Plain links (no header): the department comes from ?as=<user id>.
  app.get('/api/tenders/:id/documents/:docId', wrap((req, res) => {
    tenders.load(req.params.id);
    access.checkTenderDocument(master.user(req.get('X-User-Id') || req.query.as), req.params.id);
    const d = tenders.docs(req.params.id).find((x) => x.id === req.params.docId);
    if (!d) throw new NotFoundError('Document not found.');
    res.download(store.p(tenders.f(req.params.id, 'documents/' + d.file)), d.name);
  }));

  app.get('/api/templates/boq.xlsx', wrap(async (req, res) => {
    const buf = await buildTemplate(master.lists);
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.set('Content-Disposition', 'attachment; filename="BOQ-template.xlsx"');
    res.send(Buffer.from(buf));
  }));

  // One endpoint for every workflow action. Optional single file in field "file".
  const ACTIONS = {
    start_extraction: (u, id) => tenders.startExtraction(u, id),
    change_deadline: (u, id, d, f) => tenders.changeDeadline(u, id, d, f),
    upload_document: (u, id, d, f) => tenders.uploadDocument(u, id, d, f),
    update_info: (u, id, d) => tenders.updateInfo(u, id, d),
    import_boq: async (u, id, d, f) => {
      if (!f) throw Object.assign(new Error('Choose the BOQ Excel file.'), { status: 422 });
      return tenders.importBoq(u, id, await parseBoq(f.buffer, master.lists), f);
    },
    save_boq: (u, id, d) => tenders.saveBoq(u, id, d),
    new_boq_rev: (u, id, d, f) => tenders.newBoqRev(u, id, d, f),
    handover: (u, id) => tenders.handover(u, id),
    save_estimate: (u, id, d) => tenders.saveSheet(u, id, d),
    complete_estimate: (u, id) => tenders.completeEstimate(u, id),
    return_to_bd: (u, id, d) => tenders.returnToBd(u, id, d),
    submit: (u, id, d, f) => tenders.submit(u, id, d, f),
    hold: (u, id, d) => tenders.hold(u, id, d),
    resume: (u, id, d) => tenders.resume(u, id, d),
    close: (u, id, d) => tenders.close(u, id, d),
    award: (u, id, d, f) => tenders.award(u, id, d, f),
    retender: (u, id, d) => tenders.retender(u, id, d),
  };

  app.post('/api/tenders/:id/actions/:action', upload.single('file'), wrap(async (req, res) => {
    const fn = ACTIONS[req.params.action];
    if (!fn) throw new NotFoundError('Unknown action "' + req.params.action + '".');
    access.checkTender(who(req), req.params.id);
    const result = await fn(who(req), req.params.id, body(req), req.file);
    res.json({ ok: true, result });
  }));

  // Ready for the next workflow cycle: awarded tenders waiting for the Award stage.
  app.get('/api/handoffs/award', wrap((req, res) => { access.checkInbox(who(req)); res.json(projects.inbox()); }));

  // ---------- Stage 2: Award (projects) ----------
  app.post('/api/handoffs/award/:tenderId/open', wrap(async (req, res) => {
    res.status(201).json(await projects.open(who(req), req.params.tenderId));
  }));
  app.get('/api/projects', wrap((req, res) => {
    const u = who(req);
    res.json(projects.store.listDirs('projects').map((id) => projects.load(id)).filter((p) => access.projectVisible(u, p)).map((p) => projects.summary(p)));
  }));
  app.get('/api/projects/:id', wrap((req, res) => {
    const user = who(req);
    access.checkProject(user, req.params.id);
    res.json(projects.detail(req.params.id, user));
  }));
  const PROJECT_ACTIONS = {
    acknowledge: (u, id) => projects.acknowledge(u, id),
    hold: (u, id, d) => projects.hold(u, id, d),
    resume: (u, id, d) => projects.resume(u, id, d),
    close: (u, id, d) => projects.close(u, id, d),
    save_packages: (u, id, d) => projects.savePackages(u, id, d),
    release_packages: (u, id) => projects.releasePackages(u, id),
    reopen_packages: (u, id, d) => projects.reopenPackages(u, id, d),
    // Stage 4: RFQ & evaluation
    save_cbe: (u, id, d) => projects.saveCbe(u, id, d),
    upload_offer: (u, id, d, f) => projects.uploadOffer(u, id, d, f),
    submit_cbe: (u, id, d) => projects.submitCbe(u, id, d),
    tbe: (u, id, d, f) => projects.tbe(u, id, d, f),
    pm_decision: (u, id, d) => projects.pmDecision(u, id, d),
    // Stage 5/6: PO / Contract and PO approvals
    release_po: (u, id) => projects.releasePo(u, id),
    save_po: (u, id, d) => projects.savePo(u, id, d),
    submit_po: (u, id) => projects.submitPo(u, id),
    po_decision: (u, id, d) => projects.poDecision(u, id, d),
    // Stage 7: Client approval
    client_not_needed: (u, id, d) => projects.clientNotNeeded(u, id, d),
    send_to_client: (u, id, d, f) => projects.sendToClient(u, id, d, f),
    client_answer: (u, id, d, f) => projects.clientAnswer(u, id, d, f),
    // Stage 8: vendor POs
    issue_vendor_po: (u, id, d, f) => projects.issueVendorPo(u, id, d, f),
    vendor_ack: (u, id, d, f) => projects.vendorAck(u, id, d, f),
    vendor_tech: (u, id, d) => projects.vendorTech(u, id, d),
    vendor_pm: (u, id, d) => projects.vendorPm(u, id, d),
    ack_handover: (u, id, d) => projects.ackHandover(u, id, d),
  };
  app.post('/api/projects/:id/actions/:action', upload.single('file'), wrap(async (req, res) => {
    const fn = PROJECT_ACTIONS[req.params.action];
    if (!fn) throw new NotFoundError('Unknown action "' + req.params.action + '".');
    access.checkProject(who(req), req.params.id);
    res.json({ ok: true, result: await fn(who(req), req.params.id, body(req), req.file) });
  }));
  // PO as a PDF (any revision; ?rev=n, default the current one). Plain links carry ?as=<user id>.
  app.get('/api/projects/:id/po.pdf', wrap(async (req, res) => {
    access.checkProject(master.user(req.get('X-User-Id') || req.query.as), req.params.id);
    const po = projects.poFile(req.params.id);
    const rev = req.query.rev === undefined ? null : Number(req.query.rev);
    const buf = await projects.poPdf(req.params.id, rev);
    const r = rev === null ? po.revisions[po.revisions.length - 1].rev : rev;
    res.set('Content-Type', 'application/pdf').set('Content-Disposition', 'inline; filename="' + po.number + '_Rev_' + String(r).padStart(2, '0') + '.pdf"').send(buf);
  }));
  // Vendor PO as a PDF (Stage 8): ?number=PO-2605-EVG-VLV&rev=0
  app.get('/api/projects/:id/vendor-po.pdf', wrap(async (req, res) => {
    access.checkProject(master.user(req.get('X-User-Id') || req.query.as), req.params.id);
    const buf = await projects.vendorPoPdf(req.params.id, String(req.query.number || ''), Number(req.query.rev || 0));
    res.set('Content-Type', 'application/pdf').set('Content-Disposition', 'inline; filename="' + String(req.query.number).replace(/[^A-Z0-9+-]/gi, '') + '_Rev_' + String(Number(req.query.rev || 0)).padStart(2, '0') + '.pdf"').send(buf);
  }));
  // Project documents (vendor offers, TBE files). Plain links carry ?as=<user id>.
  app.get('/api/projects/:id/documents/:docId', wrap((req, res) => {
    access.checkProject(master.user(req.get('X-User-Id') || req.query.as), req.params.id);
    const d = projects.pdocs(req.params.id).find((x) => x.id === req.params.docId);
    if (!d) throw new NotFoundError('Document not found.');
    res.download(store.p(projects.f(req.params.id, 'documents/' + d.file)), d.name);
  }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || (err instanceof SyntaxError ? 400 : 500);
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Unexpected server error: ' + err.message : err.message });
  });

  return { app, store, master, tenders, projects, access };
}

module.exports = { createApp };
