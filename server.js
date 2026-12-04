const http = require('http');
const fs = require('fs');
const path = require('path');
const db = require('./db');
const rpa = require('./rpa');

const PORT = process.env.PORT ? Number(process.env.PORT) : 8780;
const PUBLIC_DIR = path.join(__dirname, 'public');

const extState = {
  lastSeenAt: 0,
  pendingCommand: null,
  lastInspect: null,
  lastExtract: null,
  lastError: null,
  activeJobs: new Map(),
  seq: 0,
};

function normalizeExtractedRows(headers, rows) {
  return (rows || []).map((cells) => {
    const obj = {};
    (headers || []).forEach((h, i) => { obj[h || `Sütun_${i + 1}`] = cells[i] ?? ''; });
    const findVal = (rx) => {
      const entry = Object.entries(obj).find(([k]) => rx.test(k));
      return entry ? entry[1] : '';
    };
    return {
      external_id: findVal(/^(id|kod|guid)$/i),
      doc_no: findVal(/nömr|nomr|seriya|sənəd|müqavilə/i) || cells[0] || '',
      doc_date: findVal(/tarix|date/i),
      counterparty: findVal(/ad|satıcı|alıcı|kontragent|işçi|şirkət/i),
      status: findVal(/status|vəziyyət/i),
      raw: obj,
    };
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(new Error('JSON oxunma xətası.'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
    const p = u.pathname;

    // ---- Companies
    if (req.method === 'GET' && p === '/api/companies') {
      return sendJson(res, 200, { ok: true, companies: db.listCompanies() });
    }
    if (req.method === 'POST' && p === '/api/companies') {
      const b = await readJsonBody(req);
      return sendJson(res, 200, { ok: true, company: db.addCompany(b.name, b.voen) });
    }

    // ---- Dashboard & Documents
    if (req.method === 'GET' && p === '/api/dashboard') {
      const companyId = Number(u.searchParams.get('companyId') || 1);
      return sendJson(res, 200, { ok: true, ...db.getDashboard(companyId) });
    }
    if (req.method === 'GET' && p === '/api/documents') {
      const companyId = Number(u.searchParams.get('companyId') || 1);
      const portal = u.searchParams.get('portal') || null;
      const docType = u.searchParams.get('docType') || null;
      return sendJson(res, 200, { ok: true, documents: db.listDocuments(companyId, portal, docType) });
    }
    if (req.method === 'GET' && p === '/api/document-history') {
      const docId = Number(u.searchParams.get('docId'));
      return sendJson(res, 200, { ok: true, history: db.getDocumentHistory(docId) });
    }

    // ---- Learned Flows
    if (req.method === 'GET' && p === '/api/flows') {
      return sendJson(res, 200, { ok: true, flows: db.listFlows(u.searchParams.get('portal') || null) });
    }
    if (req.method === 'POST' && p === '/api/flows') {
      const b = await readJsonBody(req);
      return sendJson(res, 200, { ok: true, flow: db.saveFlow(b) });
    }
    if (req.method === 'DELETE' && p === '/api/flows') {
      const id = Number(u.searchParams.get('id'));
      db.deleteFlow(id);
      return sendJson(res, 200, { ok: true });
    }

    // ---- RPA / Pilot Inspector
    if (req.method === 'GET' && p === '/api/rpa/status') {
      return sendJson(res, 200, { ok: true, status: rpa.getStatus() });
    }
    if (req.method === 'POST' && p === '/api/rpa/open') {
      const b = await readJsonBody(req);
      const st = await rpa.openPortal(Number(b.companyId || 1), b.portal || 'vergi', b.customUrl || null);
      return sendJson(res, 200, { ok: true, status: st });
    }
    if (req.method === 'POST' && p === '/api/rpa/close') {
      await rpa.closeBrowser();
      return sendJson(res, 200, { ok: true, status: rpa.getStatus() });
    }
    if (req.method === 'POST' && p === '/api/rpa/inspect') {
      const data = await rpa.inspectPage();
      return sendJson(res, 200, { ok: true, data });
    }
    if (req.method === 'POST' && p === '/api/rpa/pick') {
      const b = await readJsonBody(req);
      const out = await rpa.startPicker(b.mode || 'table');
      return sendJson(res, 200, out);
    }
    if (req.method === 'POST' && p === '/api/rpa/extract') {
      const b = await readJsonBody(req);
      const out = await rpa.extractTable(b);
      return sendJson(res, 200, { ok: true, data: out });
    }
    if (req.method === 'POST' && p === '/api/rpa/save-json') {
      const b = await readJsonBody(req);
      const out = rpa.saveJsonCapture(b);
      return sendJson(res, 200, { ok: true, data: out });
    }
    if (req.method === 'GET' && p === '/api/rpa/screenshot') {
      const out = await rpa.getScreenshot();
      return sendJson(res, 200, { ok: true, ...out });
    }
    if (req.method === 'POST' && p === '/api/rpa/interact') {
      const b = await readJsonBody(req);
      const out = await rpa.interact(b);
      return sendJson(res, 200, { ok: true, ...out });
    }

    // ---- Chrome Extension Bridge (/api/ext/*)
    if (req.method === 'GET' && p === '/api/ext/poll') {
      extState.lastSeenAt = Date.now();
      const command = extState.pendingCommand;
      extState.pendingCommand = null;
      return sendJson(res, 200, { ok: true, command });
    }
    if (req.method === 'GET' && p === '/api/ext/state') {
      return sendJson(res, 200, {
        ok: true,
        connected: Date.now() - extState.lastSeenAt < 4500,
        seq: extState.seq,
        lastInspect: extState.lastInspect,
        lastExtract: extState.lastExtract,
        lastError: extState.lastError,
        lastPicked: rpa.lastPicked,
        logs: rpa.logs.slice(0, 25),
      });
    }
    if (req.method === 'POST' && p === '/api/ext/command') {
      const b = await readJsonBody(req);
      extState.lastError = null;
      extState.pendingCommand = b;
      rpa.log(`Komanda göndərildi: ${b.action}`);
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'POST' && p === '/api/ext/json-capture') {
      extState.lastSeenAt = Date.now();
      const b = await readJsonBody(req);
      if (b.capture) {
        rpa.recentJson.unshift(b.capture);
        if (rpa.recentJson.length > 30) rpa.recentJson.length = 30;
      }
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'POST' && p === '/api/ext/picked') {
      extState.lastSeenAt = Date.now();
      const b = await readJsonBody(req);
      rpa.lastPicked = b.picked || null;
      if (b.picked) rpa.log(`Chrome tabında seçildi: ${b.picked.selector}`);
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'POST' && p === '/api/ext/inspect-result') {
      extState.lastSeenAt = Date.now();
      const b = await readJsonBody(req);
      const result = {
        url: b.url || '',
        title: b.title || '',
        portal: b.portal || 'vergi',
        frameCount: b.frameCount || 1,
        tables: b.tables || [],
        recentJson: rpa.recentJson.map(({ data, ...meta }) => meta),
      };
      extState.lastInspect = result;
      extState.seq++;
      rpa.log(`Chrome tabı analiz edildi: ${result.frameCount} frame, ${result.tables.length} cədvəl, ${result.recentJson.length} JSON cavab.`);
      return sendJson(res, 200, { ok: true, tableCount: result.tables.length });
    }
    if (req.method === 'POST' && p === '/api/ext/extract-result') {
      extState.lastSeenAt = Date.now();
      const b = await readJsonBody(req);
      let dbStats = null;
      if (b.saveToDb && b.companyId) {
        const syncId = db.createSyncRun(Number(b.companyId), b.portal || 'vergi', 'Chrome tabından yazılır');
        const normalized = normalizeExtractedRows(b.headers, b.rows);
        dbStats = db.upsertDocuments(Number(b.companyId), b.portal || 'vergi', b.docType || 'custom_table', normalized, syncId);
        const backup = db.createBackup();
        db.updateSyncRun(syncId, {
          status: 'completed',
          stage: 'Tamamlandı',
          finished_at: new Date().toISOString(),
          read_count: dbStats.read_count,
          new_count: dbStats.new_count,
          updated_count: dbStats.updated_count,
          unchanged_count: dbStats.unchanged_count,
        });
        rpa.log(`Bazaya yazıldı: ${dbStats.read_count} oxundu (${dbStats.new_count} yeni, ${dbStats.updated_count} yeniləndi). Backup: ${backup.fileName}`);
      } else {
        rpa.log(`Test oxutma tamamlandı: ${(b.rows || []).length} sətir oxundu.`);
      }
      extState.lastExtract = { headers: b.headers || [], rows: b.rows || [], pagesRead: 1, dbStats };
      extState.seq++;
      return sendJson(res, 200, { ok: true, data: extState.lastExtract });
    }
    if (req.method === 'POST' && p === '/api/ext/error') {
      extState.lastSeenAt = Date.now();
      const b = await readJsonBody(req);
      extState.lastError = b.message || 'Xəta';
      extState.seq++;
      rpa.log(`Xəta: ${extState.lastError}`);
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'POST' && p === '/api/ext/save-full-invoices') {
      extState.lastSeenAt = Date.now();
      const b = await readJsonBody(req);
      let companyId = Number(b.companyId || 0);
      const tp = b.activeTaxpayer || {};
      if (tp.voen && /^\d{10}$/.test(String(tp.voen))) {
        const existing = db.listCompanies().find((c) => c.voen === String(tp.voen));
        if (existing) {
          companyId = existing.id;
        } else {
          const created = db.addCompany(tp.name || `Şirkət ${tp.voen}`, String(tp.voen));
          companyId = created.id;
          rpa.log(`Yeni şirkət yaradıldı: ${created.name} (${created.voen})`);
        }
      }
      if (!companyId) companyId = db.listCompanies()[0]?.id || 1;

      const myCompany = db.listCompanies().find((c) => c.id === companyId);
      const myVoen = myCompany ? String(myCompany.voen) : String(tp.voen || '');
      const fallbackDocType = b.docType || 'gelen_qaime';
      const list = Array.isArray(b.invoices) ? b.invoices : [];
      const groups = new Map();

      const previewRows = [];
      for (const entry of list) {
        const d = entry.detail || {};
        const m = entry.listMeta || {};
        const items = Array.isArray(d.items) ? d.items : [];
        const serial = d.serialNumber || m.serialNumber || entry.id;
        const createdAt = d.createdAt || d.creationDate || m.createdAt || '';
        const sender = d.sender || m.sender || {};
        const receiver = d.receiver || m.receiver || {};

        let rowDocType = fallbackDocType;
        if (myVoen && String(sender.tin || '') === myVoen && String(receiver.tin || '') !== myVoen) {
          rowDocType = 'geden_qaime';
        } else if (myVoen && String(receiver.tin || '') === myVoen && String(sender.tin || '') !== myVoen) {
          rowDocType = 'gelen_qaime';
        }
        const isOut = rowDocType === 'geden_qaime';
        const cp = isOut ? receiver : sender;
        const cpText = [cp.tin, cp.name].filter(Boolean).join(' / ');
        const sumVat = items.reduce((s, it) => s + (it.vat18 != null ? Number(it.vat18) * 0.18 : Number(it.vatAmount || 0)), 0);
        const sumCost = items.reduce((s, it) => s + Number(it.cost || 0), 0);
        const totalAmount = Number(d.amount ?? m.amount ?? (sumCost + sumVat));
        const vatAmount = Number(d.vat ?? m.vat ?? sumVat);
        const norm = {
          external_id: String(entry.id || serial),
          doc_no: serial,
          doc_date: String(createdAt).slice(0, 16),
          counterparty: cpText,
          status: d.status || m.status || '',
          raw: {
            fullInvoice: true,
            id: entry.id,
            sourceSystem: entry.sourceSystem || 'avis',
            serialNumber: serial,
            createdAt,
            status: d.status || m.status || '',
            kind: d.kind || m.kind || '',
            type: d.type || m.type || '',
            sender,
            receiver,
            amount: Math.round(totalAmount * 100) / 100,
            costWithoutVat: Math.round((d.costWithoutVat ?? m.costWithoutVat ?? sumCost) * 100) / 100,
            vat: Math.round(vatAmount * 100) / 100,
            roadTax: Number(d.roadTax ?? m.roadTax ?? 0),
            excise: Number(d.excise ?? m.excise ?? 0),
            invoiceComment: d.invoiceComment || '',
            invoiceComment2: d.invoiceComment2 || '',
            items,
          },
        };
        if (!groups.has(rowDocType)) groups.set(rowDocType, []);
        groups.get(rowDocType).push(norm);
        previewRows.push([
          norm.doc_no,
          norm.doc_date,
          norm.counterparty,
          norm.raw.costWithoutVat.toFixed(2),
          norm.raw.vat.toFixed(2),
          norm.raw.amount.toFixed(2),
          `${norm.raw.items.length} mal`,
          isOut ? `Göndərilən · ${norm.status}` : `Gələn · ${norm.status}`,
        ]);
      }

      const jobId = b.jobId || `single_${Date.now()}`;
      const isFinal = b.final !== false;
      let job = extState.activeJobs.get(jobId);
      if (!job) {
        job = {
          syncId: db.createSyncRun(companyId, 'vergi', 'Tam qaimələr bazaya yazılır'),
          stats: { read_count: 0, new_count: 0, updated_count: 0, unchanged_count: 0, duplicate_skipped: 0 },
          previewRows: [],
        };
        extState.activeJobs.set(jobId, job);
      }

      for (const [gDocType, gItems] of groups.entries()) {
        const st = db.upsertDocuments(companyId, 'vergi', gDocType, gItems, job.syncId);
        job.stats.read_count += st.read_count;
        job.stats.new_count += st.new_count;
        job.stats.updated_count += st.updated_count;
        job.stats.unchanged_count += st.unchanged_count;
        job.stats.duplicate_skipped += st.duplicate_skipped;

        const existingFlows = db.listFlows('vergi').filter((f) => f.doc_type === gDocType && f.is_active);
        if (!existingFlows.length && st.read_count > 0) {
          db.saveFlow({
            portal: 'vergi',
            doc_type: gDocType,
            title: gDocType === 'geden_qaime' ? 'Vergi · Gedən qaimələr (Tam)' : 'Vergi · Gələn qaimələr (Tam)',
            steps: {
              mode: 'api-full-invoice',
              listEndpoint: gDocType === 'geden_qaime'
                ? '/api/po/invoice/public/v2/invoice/find.outbox'
                : '/api/po/invoice/public/v2/invoice/find.inbox',
              detailEndpoint: '/api/po/invoice/public/v2/invoice/{id}?sourceSystem={sourceSystem}',
              authHeader: 'x-authorization (aztax-jwt)',
            },
          });
        }
      }
      job.previewRows.push(...previewRows);
      if (job.previewRows.length > 200) job.previewRows.length = 200;

      if (isFinal) {
        const backup = db.createBackup();
        db.updateSyncRun(job.syncId, {
          status: 'completed',
          stage: 'Tamamlandı',
          finished_at: new Date().toISOString(),
          read_count: job.stats.read_count,
          new_count: job.stats.new_count,
          updated_count: job.stats.updated_count,
          unchanged_count: job.stats.unchanged_count,
        });
        extState.activeJobs.delete(jobId);
        rpa.log(`Tam qaimələr yazıldı: ${job.stats.read_count} qaimə (${job.stats.new_count} yeni, ${job.stats.updated_count} yeniləndi). Backup: ${backup.fileName}`);
      } else {
        const pr = b.progress || {};
        rpa.log(`Yüklənir: ${pr.done || job.stats.read_count} / ${pr.total || '?'} qaimə...`);
      }

      extState.lastExtract = {
        headers: ['Seriya / Nömrə', 'Tarix', 'Qarşı tərəf', 'ƏDV-siz', 'ƏDV', 'Yekun', 'Tərkibi', 'Status'],
        rows: job.previewRows,
        pagesRead: 1,
        companyId,
        inProgress: !isFinal,
        progress: b.progress || null,
        dbStats: isFinal ? job.stats : null,
      };
      extState.seq++;
      return sendJson(res, 200, { ok: true, companyId, dbStats: job.stats, final: isFinal, errors: b.errors || [] });
    }
    if (req.method === 'GET' && p === '/api/documents/export-csv') {
      const companyId = Number(u.searchParams.get('companyId') || 1);
      const portal = u.searchParams.get('portal') || null;
      const docType = u.searchParams.get('docType') || null;
      const docs = db.listDocuments(companyId, portal, docType, 5000);
      const header = ['Sira', 'Nov', 'Seriya_Nomre', 'Tarix', 'Status', 'Gonderen_VOEN', 'Gonderen_Ad', 'Alan_VOEN', 'Alan_Ad', 'Mal_Adi', 'Mal_Kodu', 'Olcu_Vahidi', 'Miqdar', 'Qiymet', 'Esas_Mebleg', 'EDV', 'Yekun', 'Esas_Qeyd'];
      const escCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const lines = [header.join(';')];
      let rowNum = 1;
      for (const doc of docs) {
        let pld = {};
        try { pld = JSON.parse(doc.payload_json || '{}'); } catch (_) {}
        const items = Array.isArray(pld.items) && pld.items.length ? pld.items : [null];
        for (const it of items) {
          const cost = it ? Number(it.cost || 0) : Number(pld.costWithoutVat || 0);
          const vat = it ? (it.vat18 != null ? Number(it.vat18) * 0.18 : Number(it.vatAmount || 0)) : Number(pld.vat || 0);
          const tot = it ? (cost + vat + Number(it.excise || 0) + Number(it.roadTax || 0)) : Number(pld.amount || 0);
          lines.push([
            rowNum++,
            doc.doc_type,
            doc.doc_no,
            doc.doc_date,
            doc.status,
            pld.sender?.tin || '',
            pld.sender?.name || '',
            pld.receiver?.tin || '',
            pld.receiver?.name || '',
            it?.productName || '',
            it?.productGroup?.code || '',
            it?.unit || '',
            it ? Number(it.quantity || 0) : '',
            it ? Number(it.pricePerUnit || 0) : '',
            cost.toFixed(2),
            vat.toFixed(2),
            tot.toFixed(2),
            pld.invoiceComment || '',
          ].map(escCsv).join(';'));
        }
      }
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="qaimeler_${companyId}.csv"`,
      });
      return res.end('\uFEFF' + lines.join('\r\n'));
    }

    // ---- Backups & Settings
    if (req.method === 'GET' && p === '/api/backups') {
      return sendJson(res, 200, {
        ok: true,
        dbPath: db.DB_PATH,
        backupDir: db.BACKUP_DIR,
        extraBackupDir: db.getSetting('extra_backup_dir', ''),
        backups: db.listBackups(),
      });
    }
    if (req.method === 'POST' && p === '/api/backups') {
      const b = await readJsonBody(req);
      if (b.extraBackupDir !== undefined) db.setSetting('extra_backup_dir', b.extraBackupDir);
      const resBackup = db.createBackup(b.extraBackupDir || null);
      return sendJson(res, 200, { ok: true, backup: resBackup, backups: db.listBackups() });
    }

    // ---- Static files
    if (req.method === 'GET') {
      const rel = p === '/' ? 'index.html' : p.replace(/^\/+/, '');
      const full = path.join(PUBLIC_DIR, rel);
      if (full.startsWith(PUBLIC_DIR) && fs.existsSync(full) && fs.statSync(full).isFile()) {
        const ext = path.extname(full).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
        return fs.createReadStream(full).pipe(res);
      }
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Tapılmadı');
  } catch (err) {
    sendJson(res, 400, { ok: false, error: err.message || 'Xəta baş verdi.' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  // Ensure already-verified flows from Pilot runs are visible in Öyrədilmiş Yollar
  const curFlows = db.listFlows('vergi');
  if (!curFlows.some((f) => f.doc_type === 'gelen_qaime')) {
    db.saveFlow({
      portal: 'vergi',
      doc_type: 'gelen_qaime',
      title: 'Vergi · Gələn qaimələr (Tam)',
      steps: {
        mode: 'api-full-invoice',
        listEndpoint: '/api/po/invoice/public/v2/invoice/find.inbox',
        detailEndpoint: '/api/po/invoice/public/v2/invoice/{id}?sourceSystem={sourceSystem}',
        authHeader: 'x-authorization (aztax-jwt)',
      },
    });
  }
  if (!curFlows.some((f) => f.doc_type === 'geden_qaime')) {
    db.saveFlow({
      portal: 'vergi',
      doc_type: 'geden_qaime',
      title: 'Vergi · Gedən qaimələr (Tam)',
      steps: {
        mode: 'api-full-invoice',
        listEndpoint: '/api/po/invoice/public/v2/invoice/find.outbox',
        detailEndpoint: '/api/po/invoice/public/v2/invoice/{id}?sourceSystem={sourceSystem}',
        authHeader: 'x-authorization (aztax-jwt)',
      },
    });
  }
  console.log(`PortalMonitor server running at http://127.0.0.1:${PORT}`);
  console.log(`DB path: ${db.DB_PATH}`);
  console.log(`Backup dir: ${db.BACKUP_DIR}`);
});
