const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const db = require('./db');
const rpa = require('./rpa');

const PORT = process.env.PORT ? Number(process.env.PORT) : 8780;
const PUBLIC_DIR = path.join(__dirname, 'public');

const extState = {
  lastSeenAt: 0,
  pendingCommand: null,
  lastInspect: null,
  lastAnalysis: null,
  lastExtract: null,
  lastError: null,
  abortRequested: false,
  activeJobs: new Map(),
  pendingPlans: new Map(),
  seq: 0,
};

function extractIsoDate(val) {
  const s = String(val || '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{2})[.\-/](\d{2})[.\-/](\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return '';
}

function resolveOrCreateCompany(rawCompanyId, activeTaxpayer) {
  let companyId = Number(rawCompanyId || 0);
  const tp = activeTaxpayer || {};
  if (tp.voen && /^\d{10}$/.test(String(tp.voen))) {
    const existing = db.listCompanies().find((c) => c.voen === String(tp.voen));
    if (existing) {
      companyId = existing.id;
    } else {
      const created = db.addCompany(tp.name || `Şirkət ${tp.voen}`, String(tp.voen));
      companyId = created.id;
      rpa.log(`Yeni şirkət bazası yaradıldı: ${created.name} (${created.voen}) → ${created.db_dir}`);
    }
  }
  const all = db.listCompanies();
  if (!companyId || !all.some((c) => c.id === companyId)) {
    companyId = all[0]?.id || 0;
  }
  if (!companyId) {
    throw new Error('Heç bir şirkət bazası yoxdur. Portala daxil olub «1. Tanıt / Analiz et» basın və ya «Şirkətlər» bölməsindən şirkət əlavə edin.');
  }
  const company = all.find((c) => c.id === companyId) || null;
  const voen = company ? String(company.voen) : String(tp.voen || '');
  return { company, companyId, voen };
}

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

const STATUS_LABELS_AZ = {
  approvedBySystem: 'Sistem tərəfindən təsdiqləndi',
  approved: 'Təsdiqləndi',
  onApproval: 'Təsdiq gözləyir',
  onApprovalEdited: 'Düzəlişlə təsdiq gözləyir',
  updateRequested: 'Düzəlişə qaytarıldı',
  correctionRefused: 'Düzəlişdən imtina edildi',
  canceled: 'Ləğv edildi',
  cancelRequested: 'Ləğvə göndərildi',
  cancelationRefused: 'Ləğvdən imtina edildi',
  deleted: 'Silindi',
  deletedBySystem: 'Sistem tərəfindən ləğv edildi',
  deactivated: 'Passiv',
  passive: 'Passiv',
  corrected: 'Düzəliş edildi',
};

function fmtStatusAz(s) {
  return STATUS_LABELS_AZ[s] || s || '';
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
    const p = u.pathname;

    // ---- Companies
    if (req.method === 'GET' && p === '/api/companies') {
      return sendJson(res, 200, {
        ok: true,
        companies: db.listCompaniesWithStats(),
        dataRoot: db.DATA_ROOT,
        companiesDir: db.COMPANIES_DIR,
        driveLabel: db.DRIVE_LABEL,
      });
    }
    if (req.method === 'POST' && p === '/api/companies') {
      const b = await readJsonBody(req);
      return sendJson(res, 200, { ok: true, company: db.addCompany(b.name, b.voen) });
    }
    if (req.method === 'DELETE' && p === '/api/companies') {
      const id = Number(u.searchParams.get('id'));
      const mode = u.searchParams.get('mode') || 'delete_all';
      const keepBackup = u.searchParams.get('keepBackup') !== '0';
      const result = db.deleteCompany(id, { mode, keepBackup });
      if (extState.lastAnalysis?.companyId === id) extState.lastAnalysis = null;
      if (extState.lastExtract?.companyId === id) extState.lastExtract = null;
      for (const [k, v] of extState.pendingPlans.entries()) {
        if (v.companyId === id) extState.pendingPlans.delete(k);
      }
      extState.seq++;
      rpa.log(`${mode === 'clear_docs' ? 'Sənədlər təmizləndi' : 'Şirkət bazası silindi'}: ${result.company.name} (${result.company.voen})`);
      return sendJson(res, 200, result);
    }
    if (req.method === 'POST' && p === '/api/companies/open-folder') {
      const b = await readJsonBody(req);
      const comp = db.getCompanyRow(b.companyId);
      if (!comp || !fs.existsSync(comp.db_dir)) throw new Error('Şirkət papkası tapılmadı.');
      execFile('explorer.exe', [comp.db_dir], () => {});
      return sendJson(res, 200, { ok: true, dir: comp.db_dir });
    }

    // ---- Dashboard & Documents
    if (req.method === 'GET' && p === '/api/dashboard') {
      const companyId = Number(u.searchParams.get('companyId') || 0);
      return sendJson(res, 200, { ok: true, ...db.getDashboard(companyId) });
    }
    if (req.method === 'GET' && p === '/api/documents') {
      const companyId = Number(u.searchParams.get('companyId') || 0);
      const portal = u.searchParams.get('portal') || null;
      const docType = u.searchParams.get('docType') || null;
      return sendJson(res, 200, { ok: true, documents: db.listDocuments(companyId, portal, docType) });
    }
    if (req.method === 'GET' && p === '/api/document-history') {
      const docId = Number(u.searchParams.get('docId'));
      const companyId = Number(u.searchParams.get('companyId') || 0);
      return sendJson(res, 200, { ok: true, history: db.getDocumentHistory(docId, companyId) });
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
      return sendJson(res, 200, { ok: true, command, abort: Boolean(extState.abortRequested) });
    }
    if (req.method === 'GET' && p === '/api/ext/state') {
      return sendJson(res, 200, {
        ok: true,
        connected: Date.now() - extState.lastSeenAt < 4500,
        seq: extState.seq,
        lastInspect: extState.lastInspect,
        lastAnalysis: extState.lastAnalysis,
        lastExtract: extState.lastExtract,
        lastError: extState.lastError,
        lastPicked: rpa.lastPicked,
        logs: rpa.logs.slice(0, 25),
      });
    }
    if (req.method === 'POST' && p === '/api/ext/command') {
      const b = await readJsonBody(req);
      extState.abortRequested = false;
      extState.lastError = null;
      extState.pendingCommand = b;
      rpa.log(`Komanda göndərildi: ${b.action}`);
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'POST' && p === '/api/ext/abort') {
      extState.abortRequested = true;
      extState.pendingCommand = null;
      if (extState.lastExtract) {
        extState.lastExtract = { ...extState.lastExtract, inProgress: false, aborted: true };
      }
      extState.seq++;
      rpa.log('Yükləmə istifadəçi tərəfindən dayandırıldı.');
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
      const cid = Number(b.companyId || 0);
      if (b.saveToDb && cid) {
        const syncId = db.createSyncRun(cid, b.portal || 'vergi', 'Chrome tabından yazılır');
        const normalized = normalizeExtractedRows(b.headers, b.rows);
        dbStats = db.upsertDocuments(cid, b.portal || 'vergi', b.docType || 'custom_table', normalized, syncId);
        const backup = db.createBackup(null, cid);
        db.updateSyncRun(syncId, {
          status: 'completed',
          stage: 'Tamamlandı',
          finished_at: new Date().toISOString(),
          read_count: dbStats.read_count,
          new_count: dbStats.new_count,
          updated_count: dbStats.updated_count,
          unchanged_count: dbStats.unchanged_count,
        }, cid);
        rpa.log(`Bazaya yazıldı: ${dbStats.read_count} oxundu (${dbStats.new_count} yeni, ${dbStats.updated_count} yeniləndi). Backup: ${backup.fileName}`);
      } else {
        rpa.log(`Test oxutma tamamlandı: ${(b.rows || []).length} sətir oxundu.`);
      }
      extState.lastExtract = { headers: b.headers || [], rows: b.rows || [], pagesRead: 1, companyId: cid, dbStats };
      extState.seq++;
      return sendJson(res, 200, { ok: true, data: extState.lastExtract });
    }
    if (req.method === 'POST' && p === '/api/ext/analyze-portal') {
      extState.lastSeenAt = Date.now();
      const b = await readJsonBody(req);
      const portal = b.portal || 'emas';
      const hasTaxpayer = b.activeTaxpayer?.voen && /^\d{10}$/.test(String(b.activeTaxpayer.voen));
      const { company, companyId, voen } = hasTaxpayer || b.companyId || db.listCompanies().length
        ? resolveOrCreateCompany(b.companyId, b.activeTaxpayer)
        : { company: null, companyId: 0, voen: '' };

      const dash = companyId ? db.getDashboard(companyId) : { docCounts: [] };
      const portalCount = (dash.docCounts || [])
        .filter((r) => r.portal === portal)
        .reduce((sum, r) => sum + Number(r.cnt || 0), 0);

      const tables = Array.isArray(b.tables) ? b.tables : [];
      extState.lastInspect = {
        url: b.url || '',
        title: b.title || '',
        portal,
        frameCount: b.frameCount || 1,
        tables,
        recentJson: rpa.recentJson.map(({ data, ...meta }) => meta),
      };
      extState.lastAnalysis = {
        mode: 'portal_dom',
        detectedPortal: portal,
        url: b.url || '',
        title: b.title || '',
        companyId,
        companyName: company?.name || '',
        companyVoen: voen,
        taxpayerAutoDetected: Boolean(hasTaxpayer),
        dbTotal: portalCount,
        tablesCount: tables.length,
        tables: tables.map((t) => ({ selector: t.selector, frameIndex: t.frameIndex, rowCount: t.rowCount, headers: t.headers })),
        analyzedAt: new Date().toISOString(),
      };
      extState.lastError = null;
      extState.lastExtract = null;
      extState.seq++;
      rpa.log(`Portal tanındı (${portal.toUpperCase()}): ${company?.name || 'şirkət seçilməyib'}, ${tables.length} cədvəl tapıldı.`);
      return sendJson(res, 200, { ok: true, summary: extState.lastAnalysis });
    }
    if (req.method === 'POST' && p === '/api/ext/error') {
      extState.lastSeenAt = Date.now();
      const b = await readJsonBody(req);
      extState.lastError = b.message || 'Xəta';
      extState.seq++;
      rpa.log(`Xəta: ${extState.lastError}`);
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'POST' && p === '/api/ext/analyze-invoices') {
      extState.lastSeenAt = Date.now();
      const b = await readJsonBody(req);
      const { company, companyId, voen } = resolveOrCreateCompany(b.companyId, b.activeTaxpayer);
      const ctx = db.getInvoiceAnalysisContext(companyId, 'vergi');
      const incomingRaw = Array.isArray(b.targets) ? b.targets : [];
      const dFrom = b.dateFrom ? extractIsoDate(b.dateFrom) : '';
      const dTo = b.dateTo ? extractIsoDate(b.dateTo) : '';

      let serverFilteredOut = Number(b.filteredOutCount || 0);
      const rawTargets = [];
      for (const entry of incomingRaw) {
        const m = entry.listMeta || {};
        const invDate = extractIsoDate(entry.invDate || m.createdAt || m.creationDate || m.sendDate || m.date);
        if (invDate && ((dFrom && invDate < dFrom) || (dTo && invDate > dTo))) {
          serverFilteredOut++;
          continue;
        }
        rawTargets.push(entry);
      }

      const newTargets = [];
      const changedTargets = [];
      let unchangedCount = 0;

      for (const entry of rawTargets) {
        const m = entry.listMeta || {};
        const senderTin = String(m.sender?.tin || entry.senderTin || '');
        const receiverTin = String(m.receiver?.tin || entry.receiverTin || '');
        let rowDocType = entry.dir || b.docType || 'gelen_qaime';
        if (voen && senderTin === voen && receiverTin !== voen) rowDocType = 'geden_qaime';
        else if (voen && receiverTin === voen && senderTin !== voen) rowDocType = 'gelen_qaime';

        const keyId = String(entry.id || '');
        const existing = ctx.knownByDirKey.get(`${rowDocType}:${keyId}`) || ctx.knownByKey.get(keyId);
        const portalStatus = String(m.status || '');
        const portalAmount = m.amount != null ? Number(m.amount) : null;
        const portalType = String(m.type || '');

        if (!existing) {
          newTargets.push(entry);
        } else if (
          !existing.hasFull
          || (portalStatus && existing.status !== portalStatus)
          || (portalAmount != null && existing.amount != null && Math.abs(existing.amount - portalAmount) > 0.01)
          || (portalType && existing.invType && existing.invType !== portalType)
        ) {
          changedTargets.push(entry);
        } else {
          unchangedCount++;
        }
      }

      const planId = `plan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const incrementalTargets = [...newTargets, ...changedTargets];
      extState.pendingPlans.set(planId, {
        planId,
        createdAt: Date.now(),
        companyId,
        companyName: company?.name || '',
        companyVoen: voen,
        docType: b.docType || 'both',
        dateFrom: dFrom,
        dateTo: dTo,
        hasExplicitDates: Boolean(b.hasExplicitDates),
        incrementalTargets,
        allTargets: rawTargets,
        unchangedCount,
      });
      if (extState.pendingPlans.size > 10) {
        const oldestKey = extState.pendingPlans.keys().next().value;
        extState.pendingPlans.delete(oldestKey);
      }

      const summary = {
        mode: 'vergi_invoices',
        detectedPortal: 'vergi',
        planId,
        companyId,
        companyName: company?.name || '',
        companyVoen: voen,
        docType: b.docType || 'both',
        dateFrom: dFrom,
        dateTo: dTo,
        hasExplicitDates: Boolean(b.hasExplicitDates),
        rawTotal: Number(b.rawTotal || incomingRaw.length || rawTargets.length),
        filteredOutCount: serverFilteredOut,
        portalTotal: rawTargets.length,
        portalCounts: b.counts || {},
        dbTotal: ctx.totalInDb,
        dbTotalByDir: ctx.totalByDir,
        lastByDir: ctx.lastByDir,
        overallLast: ctx.overallLast,
        newCount: newTargets.length,
        changedCount: changedTargets.length,
        unchangedCount,
        toFetchCount: incrementalTargets.length,
        analyzedAt: new Date().toISOString(),
      };
      extState.lastAnalysis = summary;
      extState.lastError = null;
      extState.lastExtract = null;
      extState.seq++;
      rpa.log(`Analiz (${company?.name || voen}, ${dFrom}..${dTo}): dövrdə ${summary.portalTotal} (kənar tarix atıldı: ${serverFilteredOut}), bazada ${unchangedCount}, yeni ${summary.newCount}, yenilənən ${summary.changedCount}.`);
      return sendJson(res, 200, { ok: true, summary, incrementalTargets });
    }
    if (req.method === 'POST' && p === '/api/ext/execute-plan') {
      const b = await readJsonBody(req);
      const plan = extState.pendingPlans.get(b.planId);
      if (!plan) {
        throw new Error('Analiz məlumatı tapılmadı. Zəhmət olmasa əvvəlcə «Tanıt / Analiz et» düyməsini basın.');
      }
      const includeUnchanged = Boolean(b.includeUnchanged);
      const selectedTargets = includeUnchanged ? plan.allTargets : plan.incrementalTargets;
      if (!selectedTargets.length) {
        throw new Error('Yüklənməli yeni və ya dəyişmiş qaimə yoxdur.');
      }
      const skippedUnchanged = includeUnchanged ? 0 : plan.unchangedCount;
      extState.abortRequested = false;
      extState.lastError = null;
      extState.pendingCommand = {
        action: 'fetch_selected_invoices',
        companyId: plan.companyId,
        activeTaxpayer: { voen: plan.companyVoen, name: plan.companyName },
        docType: plan.docType,
        dateFrom: plan.dateFrom,
        dateTo: plan.dateTo,
        strictDateFilter: Boolean(plan.hasExplicitDates),
        targets: selectedTargets,
        skippedUnchanged,
      };
      extState.lastExtract = {
        headers: ['Seriya / Nömrə', 'Tarix', 'Qarşı tərəf', 'ƏDV-siz', 'ƏDV', 'Yekun', 'Tərkibi', 'Status'],
        rows: [],
        pagesRead: 1,
        companyId: plan.companyId,
        inProgress: true,
        progress: { done: 0, total: selectedTargets.length, skippedUnchanged },
        dbStats: null,
      };
      extState.seq++;
      rpa.log(`Yükləmə başladı: ${selectedTargets.length} qaimə (${skippedUnchanged} mövcud ötürülür).`);
      return sendJson(res, 200, { ok: true, count: selectedTargets.length });
    }
    if (req.method === 'POST' && p === '/api/ext/save-full-invoices') {
      extState.lastSeenAt = Date.now();
      const b = await readJsonBody(req);
      const { companyId, voen: myVoen } = resolveOrCreateCompany(b.companyId, b.activeTaxpayer);
      const fallbackDocType = b.docType || 'gelen_qaime';
      const list = Array.isArray(b.invoices) ? b.invoices : [];
      const strictFrom = b.strictDateFilter && b.dateFrom ? extractIsoDate(b.dateFrom) : '';
      const strictTo = b.strictDateFilter && b.dateTo ? extractIsoDate(b.dateTo) : '';
      const groups = new Map();

      const previewRows = [];
      for (const entry of list) {
        const d = entry.detail || {};
        const m = entry.listMeta || {};
        const items = Array.isArray(d.items) ? d.items : [];
        const serial = d.serialNumber || m.serialNumber || entry.id;
        const createdAt = d.createdAt || d.creationDate || m.createdAt || '';
        const invDate = extractIsoDate(createdAt);
        if (invDate && ((strictFrom && invDate < strictFrom) || (strictTo && invDate > strictTo))) {
          continue;
        }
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
      const skippedUnchanged = Number(b.skippedUnchanged ?? b.progress?.skippedUnchanged ?? 0);
      let job = extState.activeJobs.get(jobId);
      if (!job) {
        job = {
          syncId: db.createSyncRun(companyId, 'vergi', 'Tam qaimələr bazaya yazılır'),
          stats: { read_count: 0, new_count: 0, updated_count: 0, unchanged_count: 0, duplicate_skipped: 0, skippedUnchanged },
          previewRows: [],
        };
        extState.activeJobs.set(jobId, job);
      } else if (skippedUnchanged && !job.stats.skippedUnchanged) {
        job.stats.skippedUnchanged = skippedUnchanged;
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
        const backup = db.createBackup(null, companyId);
        db.updateSyncRun(job.syncId, {
          status: 'completed',
          stage: 'Tamamlandı',
          finished_at: new Date().toISOString(),
          read_count: job.stats.read_count,
          new_count: job.stats.new_count,
          updated_count: job.stats.updated_count,
          unchanged_count: job.stats.unchanged_count + (job.stats.skippedUnchanged || 0),
        }, companyId);
        extState.activeJobs.delete(jobId);
        extState.lastAnalysis = null;
        rpa.log(`Tam qaimələr yazıldı: ${job.stats.read_count} yükləndi (${job.stats.new_count} yeni, ${job.stats.updated_count} yeniləndi, ${job.stats.skippedUnchanged || 0} mövcud ötürüldü). Backup: ${backup.fileName}`);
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
      return sendJson(res, 200, { ok: true, companyId, dbStats: job.stats, final: isFinal, abort: Boolean(extState.abortRequested), errors: b.errors || [] });
    }
    if (req.method === 'GET' && p === '/api/documents/export-csv') {
      const companyId = Number(u.searchParams.get('companyId') || 0);
      const docId = Number(u.searchParams.get('docId') || 0);
      const portal = u.searchParams.get('portal') || null;
      const docType = u.searchParams.get('docType') || null;
      const docs = docId
        ? [db.getDocumentById(companyId, docId)].filter(Boolean)
        : db.listDocuments(companyId, portal, docType, 5000);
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
            fmtStatusAz(doc.status),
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
      const safeName = docId && docs[0]?.doc_no
        ? String(docs[0].doc_no).replace(/[^A-Za-z0-9_-]/g, '_')
        : `qaimeler_${companyId}`;
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${safeName}.csv"`,
      });
      return res.end('\uFEFF' + lines.join('\r\n'));
    }

    // ---- Backups & Settings
    if (req.method === 'GET' && p === '/api/backups') {
      const companyId = Number(u.searchParams.get('companyId') || 0);
      const comp = companyId ? db.getCompanyRow(companyId) : null;
      return sendJson(res, 200, {
        ok: true,
        dataRoot: db.DATA_ROOT,
        companiesDir: db.COMPANIES_DIR,
        dbPath: comp ? path.join(comp.db_dir, 'baza.db') : db.DB_PATH,
        backupDir: comp ? path.join(comp.db_dir, 'backup') : db.BACKUP_DIR,
        extraBackupDir: db.getSetting('extra_backup_dir', ''),
        backups: db.listBackups(companyId || null),
      });
    }
    if (req.method === 'POST' && p === '/api/backups') {
      const b = await readJsonBody(req);
      const companyId = Number(b.companyId || 0);
      if (b.extraBackupDir !== undefined) db.setSetting('extra_backup_dir', b.extraBackupDir);
      const resBackup = db.createBackup(b.extraBackupDir || null, companyId || null);
      return sendJson(res, 200, { ok: true, backup: resBackup, backups: db.listBackups(companyId || null) });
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
