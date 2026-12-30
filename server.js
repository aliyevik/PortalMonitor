const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const db = require('./db');
const rpa = require('./rpa');
const excelExporter = require('./excelExporter');

const PORT = process.env.PORT ? Number(process.env.PORT) : 8780;
const PUBLIC_DIR = path.join(__dirname, 'public');
const PKG_VERSION = (() => {
  try { return require('./package.json').version || '2.0.0'; } catch (_) { return '2.0.0'; }
})();

function syncDirRecursive(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const s = path.join(srcDir, ent.name);
    const d = path.join(dstDir, ent.name);
    if (ent.isDirectory()) syncDirRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

function getExtensionDir() {
  let bundled = '';
  if (process.env.PM_EXT_DIR && fs.existsSync(process.env.PM_EXT_DIR)) {
    bundled = process.env.PM_EXT_DIR;
  } else {
    const unpacked = path.join(__dirname, 'extension').replace('app.asar', 'app.asar.unpacked');
    bundled = fs.existsSync(unpacked) ? unpacked : path.join(__dirname, 'extension');
  }

  // Packaged/portable apps may unpack into temporary AppData\Local\Temp folders,
  // so copy the extension into a permanent stable location inside DATA_ROOT.
  const isVolatile = process.env.PM_PACKAGED === '1' || /\\Temp\\/i.test(bundled) || bundled.includes('app.asar');
  if (isVolatile && bundled && fs.existsSync(bundled)) {
    const permanent = path.join(db.DATA_ROOT, 'extension');
    try {
      syncDirRecursive(bundled, permanent);
      return permanent;
    } catch (_) {}
  }
  return bundled;
}

function findChromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || '';
}

const extState = {
  lastSeenAt: 0,
  pendingCommand: null,
  pollWaiters: new Set(),
  lastInspect: null,
  lastAnalysis: null,
  lastExtract: null,
  lastError: null,
  abortRequested: false,
  activeJobs: new Map(),
  pendingPlans: new Map(),
  seq: 0,
  recState: {
    active: false,
    readyToFinalize: false,
    portal: 'vergi',
    docType: 'vergi_evezlesen',
    title: '',
    startUrl: '',
    steps: [],
    excelPreview: null,
    updatedAt: '',
  },
  bgSync: {
    status: 'idle',
    companyId: 0,
    companyName: '',
    voen: '',
    portal: '',
    verificationCode: '',
    message: '',
    steps: { auth: '—', vergi: '—', emas: '—', isb: '—', gomruk: '—' },
    notes: {},
    identifyOnly: false,
    pickMode: 'pick_and_sync',
    pickChoices: [],
    pickPortal: '',
    selectedChoice: null,
    windowVisible: false,
    desiredVisible: false,
    resumeSeq: 0,
    logs: [],
    startedAt: '',
    finishedAt: '',
    progress: null,
    updatedAt: '',
  },
};

function isDesktopOnlyCommand(cmd) {
  return Boolean(cmd && cmd.action === 'auto_sync_companies');
}

function wakePollWaiters() {
  if (!extState.pollWaiters.size) return;
  const command = extState.pendingCommand;
  const desktopOnly = isDesktopOnlyCommand(command);
  const waiters = [...extState.pollWaiters];
  let dispatched = false;
  for (const w of waiters) {
    if (command && desktopOnly && w.client !== 'desktop') continue;
    extState.pollWaiters.delete(w);
    clearTimeout(w.timer);
    extState.lastSeenAt = Date.now();
    let payloadCmd = null;
    if (command && !dispatched && (!desktopOnly || w.client === 'desktop')) {
      payloadCmd = command;
      extState.pendingCommand = null;
      dispatched = true;
    }
    try {
      sendJson(w.res, 200, {
        ok: true,
        command: payloadCmd,
        abort: Boolean(extState.abortRequested),
      });
    } catch (_) {}
  }
}

function extractIsoDate(val) {
  const s = String(val || '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{2})[.\-/](\d{2})[.\-/](\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return '';
}

const AZ_CHAR_MAP = { ə: 'e', Ə: 'E', ö: 'o', Ö: 'O', ü: 'u', Ü: 'U', ğ: 'g', Ğ: 'G', ş: 's', Ş: 'S', ç: 'c', Ç: 'C', ı: 'i', İ: 'I' };
const NAME_STOP_WORDS = new Set(['OGLU', 'QIZI', 'MMC', 'QSC', 'ASC', 'MEHDUD', 'MESULIYYETLI', 'CEMIYYETI', 'FILIALI', 'FILIAL', 'FERDI', 'SAHIBKAR', 'SHIRKET']);

function normAzTokens(s) {
  const tr = String(s || '').split('').map((ch) => AZ_CHAR_MAP[ch] || ch).join('').toUpperCase();
  return tr.replace(/[^A-Z0-9]+/g, ' ').trim().split(/\s+/).filter((w) => w && w.length >= 2 && !NAME_STOP_WORDS.has(w));
}

function azNamesMatch(a, b) {
  const ta = normAzTokens(a);
  const tb = normAzTokens(b);
  if (!ta.length || !tb.length) return false;
  const setB = new Set(tb);
  let overlap = 0;
  for (const w of ta) if (setB.has(w)) overlap++;
  const need = Math.min(ta.length, tb.length);
  if (need >= 2) return overlap >= 2;
  return ta.length === 1 && tb.length === 1 && ta[0] === tb[0];
}

function resolveOrCreateCompany(rawCompanyId, activeTaxpayer) {
  let companyId = Number(rawCompanyId || 0);
  const tp = activeTaxpayer || {};
  const tpVoen = String(tp.voen || '').replace(/\D/g, '');
  const tpFinRaw = String(tp.identifier || tp.fin || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const tpFin = /^(?=.*\d)[A-Z0-9]{7}$/.test(tpFinRaw) ? tpFinRaw : '';
  const tpName = String(tp.name || '').trim();
  const all = db.listCompanies();
  const explicitTarget = companyId ? db.getCompanyRow(companyId) : null;

  if (tpVoen.length === 10) {
    const selPending = explicitTarget && db.isPendingVoen(explicitTarget.voen) ? explicitTarget : null;
    if (selPending) {
      const finRes = db.finalizeCompanyIdentity(selPending.id, { voen: tpVoen, name: tpName });
      if (finRes?.company) {
        companyId = finRes.company.id;
        rpa.log(`Şirkət portaldan tanındı və baza yeniləndi: ${finRes.company.name} (${finRes.company.voen})`);
      }
    } else {
      const existing = all.find((c) => c.voen === tpVoen);
      if (existing) {
        companyId = existing.id;
        if (tpName && /^(?:Şirkət|Baza)\s+/i.test(existing.name || '')) {
          db.updateCompanyCredentials(existing.id, { name: tpName });
        }
      } else if (!(explicitTarget && explicitTarget.isDraft)) {
        const created = db.addCompany(tpName || `Şirkət ${tpVoen}`, tpVoen);
        companyId = created.id;
        rpa.log(`Yeni şirkət bazası yaradıldı: ${created.name} (${created.voen}) → ${created.db_dir}`);
      }
    }
  } else if (tpFin || tpName) {
    const matched = (tpFin ? all.find((c) => c.voen === tpFin) : null)
      || (tpName ? all.find((c) => !db.isPendingVoen(c.voen) && azNamesMatch(c.name, tpName)) : null);
    if (matched) {
      companyId = matched.id;
    } else if (tpFin && !(explicitTarget && explicitTarget.isDraft)) {
      const created = db.addCompany(tpName || `Şəxs ${tpFin}`, tpFin);
      companyId = created.id;
      rpa.log(`Yeni şəxs/şirkət bazası yaradıldı: ${created.name} (${created.voen}) → ${created.db_dir}`);
    } else {
      const selComp = explicitTarget || all.find((c) => c.id === companyId);
      if (selComp && !db.isPendingVoen(selComp.voen) && !azNamesMatch(selComp.name, tpName)) {
        throw new Error(`Diqqət! Portalda «${tpName}» hesabı açıqdır, seçilmiş baza isə «${selComp.name}»-dır. Məlumatın qarışmaması üçün əməliyyat dayandırıldı.`);
      }
    }
  }

  const latestAll = db.listCompanies({ includeDrafts: Boolean(explicitTarget && explicitTarget.isDraft) });
  if (!companyId || !latestAll.some((c) => c.id === companyId)) {
    companyId = latestAll[0]?.id || 0;
  }
  if (!companyId) {
    throw new Error('Heç bir şirkət bazası yoxdur. Portala daxil olub «1. Tanıt / Analiz et» basın və ya «Şirkətlər» bölməsindən şirkət əlavə edin.');
  }
  const company = latestAll.find((c) => c.id === companyId) || db.getCompanyRow(companyId) || null;
  const voen = company ? String(company.voen) : (tpVoen || tpFin);
  return { company, companyId, voen };
}

function normalizeExtractedRows(headers, rows, extraMeta = {}) {
  const seenKeys = new Map();
  const edvPeriod = String(extraMeta.edvPeriod || '').trim();
  const declType = String(extraMeta.declType || '').trim();
  const declDate = String(extraMeta.declDate || '').trim();
  const declNo = String(extraMeta.declNo || '').trim();
  const docType = String(extraMeta.docType || '').trim();

  return (rows || []).map((cells, rowIdx) => {
    const obj = {};
    (headers || []).forEach((h, i) => { obj[h || `Sütun_${i + 1}`] = cells[i] ?? ''; });
    const findVal = (rx) => {
      const entry = Object.entries(obj).find(([k, v]) => {
        const nk = String(k).replace(/İ/g, 'i').replace(/I/g, 'ı');
        return rx.test(nk) && String(v ?? '').trim() !== '';
      });
      return entry ? String(entry[1]).trim() : '';
    };
    const empName = findVal(/tam ad|işçinin ad|^işçi$/i);
    const employer = findVal(/işəgötürən/i);
    const sellerVoen = findVal(/(mal\s*göndərən|satıc|təqdim\s*edən|qarşı\s*tərəf).*vöen|\bvöen\b/i);
    const sellerName = findVal(/(mal\s*göndərən|satıc|təqdim\s*edən|qarşı\s*tərəf).*(ad|ad[iı])|kontragent|təchizatçı/i);
    let cp = '';
    if (empName && employer && empName !== employer) {
      cp = `${empName} · ${employer}`;
    } else if (sellerName) {
      cp = sellerVoen && !sellerName.includes(sellerVoen) ? `${sellerVoen} / ${sellerName}` : sellerName;
    } else {
      cp = findVal(/ad|satıcı|alıcı|kontragent|işçi|şirkət/i) || sellerVoen || employer;
    }
    const finVal = findVal(/^f[iİı]n$/i) || findVal(/\bf[iİı]n\b/i);
    const seriyaPart = findVal(/^qaimənin\s*seriyas[iı]$|^seriya$/i);
    const numPart = findVal(/^qaimənin\s*nömrəs[iı]$|^nömrəs[iı]$/i);
    let docNo = '';
    if (seriyaPart && numPart) {
      docNo = numPart.startsWith(seriyaPart) ? numPart : `${seriyaPart}${numPart}`;
    } else {
      docNo = findVal(/^(?!.*xitam).*(qaimə.*seriy|qaimə.*nömr|elektron\s*qaimə|e-?qaimə|seriya.*nömr|sənədin nömr|sənəd nömr|ə\/m|a\/m|müq\.?\s*n[oö]|müqavilə.*nömr|serial|doc.?no|nömrəsi)/i)
        || findVal(/^(?!.*xitam)(?=.*(nömr|nomr|seriya)).*$/i)
        || findVal(/^(?!.*xitam).*(müqavilə|sənəd)/i)
        || finVal
        || String(cells[1] || cells[0] || '').trim();
    }
    if (docNo.length > 60) {
      const mSerial = docNo.match(/seriya\s*(?:və\s*nömrə)?\s*[:№-]?\s*([A-Z0-9\-\/]{5,30})/i);
      docNo = mSerial ? mSerial[1].trim() : docNo.slice(0, 48).trim();
    }
    if (!cp && sellerVoen) cp = sellerVoen;
    const rawExtId = findVal(/^(id|kod|guid)$/i);
    let extId = rawExtId || (finVal && docNo && docNo !== finVal ? `${docNo}::${finVal}` : '');
    if (docType === 'vergi_evezlesen' || edvPeriod) {
      const basePart = rawExtId || docNo || `row_${rowIdx + 1}`;
      const scope = edvPeriod || 'latest';
      const baseKey = `edv_${scope}::${basePart}`;
      const nSeen = (seenKeys.get(baseKey) || 0) + 1;
      seenKeys.set(baseKey, nSeen);
      extId = nSeen > 1 ? `${baseKey}#${nSeen}` : baseKey;
    }
    const docDate = findVal(/^(?!.*(doğum|birth)).*(üzləşmə.*tarix|qaimə.*tarix|təqdim.*tarix|daxilolma tarix|bağlanma tarix|imza.*tarix|başlama.*tarix|tarix|date)/i)
      || declDate
      || String(extraMeta.syncDate || '').trim()
      || findVal(/tarix|date/i);
    const statusVal = findVal(/sığorta.*status|sığorta.*vəziyyət|status|vəziyyət/i)
      || Object.values(obj).map((v) => String(v ?? '').trim()).find((v) => /^(sığortasız|sigortasiz|sığortalı|sigortali|sığortalanmayıb|sığortalanıb)$/i.test(v))
      || findVal(/sığorta/i)
      || (docType === 'vergi_evezlesen' ? declType : '');
    const enrichedRaw = { ...obj };
    if (extraMeta.syncDate && !enrichedRaw['Son üzləşmə vaxtı']) enrichedRaw['Son üzləşmə vaxtı'] = extraMeta.syncDate;
    if (edvPeriod && !enrichedRaw['ƏDV dövrü']) enrichedRaw['ƏDV dövrü'] = edvPeriod;
    if (declType && !enrichedRaw['Bəyannamə növü']) enrichedRaw['Bəyannamə növü'] = declType;
    if (declDate && !enrichedRaw['Bəyannamə tarixi']) enrichedRaw['Bəyannamə tarixi'] = declDate;
    if (declNo && !enrichedRaw['Bəyannamə №']) enrichedRaw['Bəyannamə №'] = declNo;
    return {
      external_id: extId,
      doc_no: docNo,
      doc_date: docDate,
      counterparty: cp,
      status: statusVal,
      raw: enrichedRaw,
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

const EXCLUDED_DELETED_STATUSES = new Set(['deleted']);
const EXCLUDED_CANCELED_STATUSES = new Set(['canceled', 'deletedBySystem']);

function classifyExcludedStatus(status) {
  const s = String(status || '').trim();
  if (EXCLUDED_DELETED_STATUSES.has(s)) return 'deleted';
  if (EXCLUDED_CANCELED_STATUSES.has(s)) return 'canceled';
  return '';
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

    // ---- App Settings & Desktop Shell Helpers
    if (req.method === 'GET' && p === '/api/app/info') {
      return sendJson(res, 200, {
        ok: true,
        version: PKG_VERSION,
        port: PORT,
        electronMode: process.env.ELECTRON_MODE === '1',
        dataRoot: db.DATA_ROOT,
        companiesDir: db.COMPANIES_DIR,
        backupDir: db.BACKUP_DIR,
        driveLabel: db.DRIVE_LABEL,
        extDir: getExtensionDir(),
        chromeFound: Boolean(findChromePath()),
        config: db.getAppConfig(),
      });
    }
    if (req.method === 'POST' && p === '/api/app/config') {
      const b = await readJsonBody(req);
      const next = db.saveAppConfig(b || {});
      return sendJson(res, 200, { ok: true, config: next });
    }
    if (req.method === 'POST' && p === '/api/app/open-data-dir') {
      execFile('explorer.exe', [db.DATA_ROOT], () => {});
      return sendJson(res, 200, { ok: true, dir: db.DATA_ROOT });
    }
    if (req.method === 'POST' && p === '/api/app/open-extension-dir') {
      const extDir = getExtensionDir();
      execFile('explorer.exe', [extDir], () => {});
      return sendJson(res, 200, { ok: true, dir: extDir });
    }
    if (req.method === 'POST' && p === '/api/app/open-chrome') {
      const b = await readJsonBody(req);
      const url = String(b.url || 'https://new.e-taxes.gov.az/eportal/login').trim();
      const chrome = findChromePath();
      if (chrome) {
        execFile(chrome, [url], () => {});
      } else {
        execFile('cmd.exe', ['/c', 'start', '', url], () => {});
      }
      return sendJson(res, 200, { ok: true, url, browser: chrome || 'default' });
    }

    // ---- Companies
    if (req.method === 'GET' && p === '/api/companies') {
      const includeDrafts = u.searchParams.get('includeDrafts') === '1';
      return sendJson(res, 200, {
        ok: true,
        companies: db.listCompaniesWithStats({ includeDrafts }),
        dataRoot: db.DATA_ROOT,
        companiesDir: db.COMPANIES_DIR,
        driveLabel: db.DRIVE_LABEL,
      });
    }
    if (req.method === 'POST' && p === '/api/companies') {
      const b = await readJsonBody(req);
      return sendJson(res, 200, {
        ok: true,
        company: db.addCompany(b.name, b.voen, {
          asanPhone: b.asanPhone,
          asanUserId: b.asanUserId,
          syncPortals: b.syncPortals,
          draft: Boolean(b.draft),
        }),
      });
    }
    if (req.method === 'POST' && p === '/api/companies/promote-draft') {
      const b = await readJsonBody(req);
      const promoted = db.promoteDraftCompany(b.id || b.companyId);
      if (!promoted) return sendJson(res, 404, { ok: false, error: 'Müvəqqəti baza tapılmadı.' });
      rpa.log(`Yeni şirkət bazası təsdiqləndi: ${promoted.name} (${promoted.voen})`);
      return sendJson(res, 200, { ok: true, company: promoted });
    }
    if ((req.method === 'PATCH' && p === '/api/companies') || (req.method === 'POST' && p === '/api/companies/credentials')) {
      const b = await readJsonBody(req);
      const id = Number(b.id || b.companyId || 0);
      if (!id) throw new Error('Şirkət ID tələb olunur.');
      const updated = db.updateCompanyCredentials(id, {
        name: b.name,
        voen: b.voen,
        asanPhone: b.asanPhone,
        asanUserId: b.asanUserId,
        syncPortals: b.syncPortals,
      });
      rpa.log(`Şirkət ayarları yeniləndi: ${updated.name} (${updated.voen})`);
      return sendJson(res, 200, { ok: true, company: updated });
    }
    if (req.method === 'POST' && p === '/api/companies/resolve-identity') {
      const b = await readJsonBody(req);
      const resolved = resolveOrCreateCompany(b.companyId, b.activeTaxpayer);
      return sendJson(res, 200, {
        ok: true,
        company: resolved.company,
        companyId: resolved.companyId,
        voen: resolved.voen,
      });
    }
    if (req.method === 'DELETE' && p === '/api/companies') {
      const id = Number(u.searchParams.get('id'));
      const mode = u.searchParams.get('mode') || 'delete_all';
      const keepBackup = u.searchParams.get('keepBackup') !== '0';
      const draftOnly = u.searchParams.get('draftOnly') === '1';
      if (draftOnly) {
        const cur = db.getCompanyRow(id);
        if (!cur) return sendJson(res, 200, { ok: true, alreadyDeleted: true });
        if (!cur.isDraft) return sendJson(res, 200, { ok: true, skippedNonDraft: true });
      }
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
      if (!comp || !fs.existsSync(comp.db_dir)) throw new Error('Şirkətin baza və sənəd qovluğu tapılmadı.');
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
      const limit = Math.min(10000, Math.max(100, Number(u.searchParams.get('limit') || 5000)));
      const docs = docType === 'isb_sigortalanmali'
        ? db.listIsbSigortalanmaliDocs(companyId, limit)
        : db.listDocuments(companyId, portal, docType, limit);
      return sendJson(res, 200, { ok: true, documents: docs });
    }
    if (req.method === 'DELETE' && p === '/api/documents') {
      const companyId = Number(u.searchParams.get('companyId') || 0);
      const docId = Number(u.searchParams.get('id') || 0);
      const result = db.deleteDocument(companyId, docId);
      rpa.log(`Sənəd silindi (#${docId}, ${result.deleted.doc_no || ''}).`);
      return sendJson(res, 200, result);
    }
    if (req.method === 'GET' && p === '/api/document-history') {
      const docId = Number(u.searchParams.get('docId'));
      const companyId = Number(u.searchParams.get('companyId') || 0);
      return sendJson(res, 200, { ok: true, history: db.getDocumentHistory(docId, companyId) });
    }

    if (req.method === 'POST' && p === '/api/documents/clear-section') {
      const b = await readJsonBody(req);
      const companyId = Number(b.companyId || 0);
      if (!companyId) throw new Error('Şirkət seçilməyib.');
      const backup = db.createBackup(null, companyId);
      const result = db.clearDocumentsByType(companyId, b.portal || null, b.docType || null);
      rpa.log(`Bölmə təmizləndi (${b.docType || b.portal || 'hamısı'}): ${result.removedCount} sənəd silindi. Backup: ${backup.fileName}`);
      return sendJson(res, 200, { ...result, backupFile: backup.fileName });
    }
    if (req.method === 'GET' && p === '/api/modules') {
      return sendJson(res, 200, { ok: true, modules: db.listCustomModules(u.searchParams.get('portal') || null) });
    }
    if (req.method === 'POST' && p === '/api/modules') {
      const b = await readJsonBody(req);
      const mod = db.createCustomModule(b);
      rpa.log(`Yeni modul yaradıldı: ${mod.title} (${mod.portal} / ${mod.doc_type})`);
      return sendJson(res, 200, { ok: true, module: mod });
    }
    if (req.method === 'DELETE' && p === '/api/modules') {
      const id = Number(u.searchParams.get('id'));
      const mod = db.deleteCustomModule(id);
      rpa.log(`Modul silindi: ${mod.title}`);
      return sendJson(res, 200, { ok: true, module: mod });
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
      const client = String(u.searchParams.get('client') || 'ext');
      const command = extState.pendingCommand;
      const canClaim = Boolean(command) && (!isDesktopOnlyCommand(command) || client === 'desktop');
      if (canClaim) {
        extState.pendingCommand = null;
        return sendJson(res, 200, { ok: true, command, abort: Boolean(extState.abortRequested) });
      }
      const waitMs = Math.max(0, Math.min(Number(u.searchParams.get('wait') || 0), 30000));
      if (!waitMs) {
        return sendJson(res, 200, { ok: true, command: null, abort: Boolean(extState.abortRequested) });
      }
      return await new Promise((resolve) => {
        const waiter = { res, client, timer: null };
        const finish = () => {
          if (!extState.pollWaiters.has(waiter)) return resolve();
          extState.pollWaiters.delete(waiter);
          clearTimeout(waiter.timer);
          extState.lastSeenAt = Date.now();
          try {
            sendJson(waiter.res, 200, { ok: true, command: null, abort: Boolean(extState.abortRequested) });
          } catch (_) {}
          resolve();
        };
        waiter.timer = setTimeout(finish, waitMs);
        extState.pollWaiters.add(waiter);
        req.on('close', () => {
          extState.pollWaiters.delete(waiter);
          clearTimeout(waiter.timer);
          resolve();
        });
      });
    }
    if (req.method === 'GET' && p === '/api/ext/state') {
      return sendJson(res, 200, {
        ok: true,
        connected: extState.pollWaiters.size > 0 || (Date.now() - extState.lastSeenAt < 35000),
        seq: extState.seq,
        lastInspect: extState.lastInspect,
        lastAnalysis: extState.lastAnalysis,
        lastExtract: extState.lastExtract,
        lastError: extState.lastError,
        lastPicked: rpa.lastPicked,
        recState: extState.recState,
        bgSync: extState.bgSync,
        logs: rpa.logs.slice(0, 25),
      });
    }
    if (req.method === 'POST' && p === '/api/ext/rec-state') {
      extState.lastSeenAt = Date.now();
      const b = await readJsonBody(req);
      extState.recState = {
        ...extState.recState,
        ...(b.active !== undefined ? { active: Boolean(b.active) } : {}),
        ...(b.readyToFinalize !== undefined ? { readyToFinalize: Boolean(b.readyToFinalize) } : {}),
        ...(b.portal !== undefined ? { portal: b.portal } : {}),
        ...(b.docType !== undefined ? { docType: b.docType } : {}),
        ...(b.title !== undefined ? { title: b.title } : {}),
        ...(b.startUrl !== undefined ? { startUrl: b.startUrl } : {}),
        ...(Array.isArray(b.steps) ? { steps: b.steps } : {}),
        ...(b.excelPreview !== undefined ? { excelPreview: b.excelPreview } : {}),
        updatedAt: new Date().toISOString(),
      };
      extState.seq++;
      return sendJson(res, 200, { ok: true, recState: extState.recState });
    }
    if (req.method === 'GET' && p === '/api/sync/state') {
      return sendJson(res, 200, { ok: true, bgSync: extState.bgSync });
    }
    if (req.method === 'POST' && p === '/api/sync/start') {
      const b = await readJsonBody(req);
      const rawIds = Array.isArray(b.companyIds) ? b.companyIds : (b.companyId ? [b.companyId] : []);
      const targets = rawIds.map((cid) => db.getCompanyRow(Number(cid))).filter(Boolean);
      if (!targets.length) throw new Error('Yeniləmək üçün şirkət bazası tapılmadı.');
      const showWindow = Boolean(b.showWindow);
      const syncPeriod = b.syncPeriod && typeof b.syncPeriod === 'object' ? b.syncPeriod : null;
      const hasRange = Boolean((syncPeriod?.year && !syncPeriod?.invalid) || (b.dateFrom && b.dateTo && b.dateFrom <= b.dateTo) || (syncPeriod?.dateFrom && syncPeriod?.dateTo && !syncPeriod?.invalid));
      if (b.requirePeriod && !hasRange) {
        return sendJson(res, 400, { ok: false, error: 'Zəhmət olmasa əvvəlcə İl və ya Tarix aralığı seçin.' });
      }
      const periodNote = syncPeriod?.azLabel ? ` · Dövr: ${syncPeriod.azLabel}` : '';
      extState.abortRequested = false;
      extState.lastError = null;
      extState.lastAnalysis = null;
      extState.lastExtract = null;
      extState.syncGeneration = (extState.syncGeneration || 0) + 1;
      extState.bgSync = {
        status: 'running',
        companyId: targets[0].id,
        companyName: targets[0].name,
        voen: targets[0].voen,
        promotedDraftId: 0,
        portal: '',
        verificationCode: '',
        periodLabel: syncPeriod?.azLabel || '',
        message: b.identifyOnly
          ? `Vergi şirkət siyahısı oxunur (${targets[0].name})...`
          : `Məlumat toplanır (${targets.length} baza${periodNote})...`,
        steps: { auth: '—', vergi: '—', emas: '—', isb: '—', gomruk: '—' },
        notes: {},
        identifyOnly: Boolean(b.identifyOnly),
        pickMode: b.identifyOnly ? 'pick_only' : 'pick_and_sync',
        pickChoices: [],
        pickPortal: '',
        selectedChoice: null,
        windowVisible: showWindow,
        desiredVisible: showWindow,
        resumeSeq: extState.bgSync.resumeSeq || 0,
        startedAt: new Date().toISOString(),
        finishedAt: '',
        progress: {
          companyIndex: 1,
          companyTotal: targets.length,
          portal: '',
          portalStepLabel: b.identifyOnly ? 'Şirkət seçimi' : 'Hazırlanır',
          phase: 'starting',
          current: 0,
          total: 0,
          percent: null,
          newCount: 0,
          updatedCount: 0,
          unchangedCount: 0,
          portalTotalFound: 0,
          detailText: b.identifyOnly
            ? `ASAN İmza ilə Vergi portalına daxil olunur (${targets[0].name})...`
            : `${targets[0].name}: giriş və məlumat toplama başladılır...`,
        },
        logs: [`[${new Date().toTimeString().slice(0, 8)}] Növbəyə alındı: ${targets.map((c) => c.name).join(', ')}${periodNote}`],
        updatedAt: new Date().toISOString(),
      };
      const command = {
        action: 'auto_sync_companies',
        companyIds: targets.map((c) => c.id),
        showWindow,
        freshLogin: Boolean(b.freshLogin),
        identifyOnly: Boolean(b.identifyOnly),
        syncPeriod,
        dateFrom: b.dateFrom || syncPeriod?.dateFrom || null,
        dateTo: b.dateTo || syncPeriod?.dateTo || null,
        syncGen: extState.syncGeneration,
        commandId: `sync_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      };
      extState.seq++;
      if (!b.viaIpc) {
        extState.pendingCommand = command;
        wakePollWaiters();
      }
      return sendJson(res, 200, { ok: true, bgSync: extState.bgSync, command });
    }
    if (req.method === 'POST' && p === '/api/sync/toggle-window') {
      const b = await readJsonBody(req);
      const visible = Boolean(b.visible);
      extState.bgSync.desiredVisible = visible;
      if (typeof b.actualVisible === 'boolean') extState.bgSync.windowVisible = b.actualVisible;
      extState.bgSync.updatedAt = new Date().toISOString();
      extState.seq++;
      return sendJson(res, 200, { ok: true, bgSync: extState.bgSync });
    }
    if (req.method === 'POST' && p === '/api/sync/resume') {
      extState.bgSync.resumeSeq = (extState.bgSync.resumeSeq || 0) + 1;
      extState.bgSync.pickChoices = [];
      extState.bgSync.pickPortal = '';
      extState.bgSync.status = 'running';
      extState.bgSync.message = 'İstifadəçi təsdiqindən sonra davam edilir...';
      extState.bgSync.updatedAt = new Date().toISOString();
      extState.seq++;
      return sendJson(res, 200, { ok: true, bgSync: extState.bgSync });
    }
    if (req.method === 'POST' && p === '/api/sync/pick-company') {
      const b = await readJsonBody(req);
      const cleanVoen = String(b.voen || '').replace(/\D/g, '').trim();
      if (cleanVoen.length !== 10) {
        return sendJson(res, 400, { ok: false, error: 'Düzgün 10 rəqəmli VÖEN seçilməyib.' });
      }
      const cleanName = String(b.name || '').trim();
      const mode = b.mode === 'pick_only' ? 'pick_only' : 'pick_and_sync';
      let extraCreatedCount = 0;
      if (mode === 'pick_only' && Array.isArray(b.extraChoices) && b.extraChoices.length) {
        const srcCompId = Number(extState.bgSync.companyId || 0);
        const srcComp = srcCompId ? db.getCompanyRow(srcCompId) : null;
        const existingVoens = new Set(db.listCompanies().map((c) => c.voen));
        for (const item of b.extraChoices) {
          const ev = String(item?.voen || '').replace(/\D/g, '').trim();
          const en = String(item?.name || '').trim();
          if (ev.length !== 10 || ev === cleanVoen || existingVoens.has(ev)) continue;
          try {
            db.addCompany(en || `Şirkət ${ev}`, ev, {
              asanPhone: srcComp?.asanPhone || '',
              asanUserId: srcComp?.asanUserId || '',
              syncPortals: srcComp?.syncPortals,
            });
            existingVoens.add(ev);
            extraCreatedCount++;
            rpa.log(`Əlavə şirkət bazası yaradıldı: ${en || ev} (${ev})`);
          } catch (_) {}
        }
      }
      extState.bgSync.selectedChoice = {
        voen: cleanVoen,
        name: cleanName,
        portal: String(b.portal || extState.bgSync.portal || 'vergi'),
        mode,
        seq: Date.now(),
      };
      extState.bgSync.pickChoices = [];
      extState.bgSync.pickPortal = '';
      extState.bgSync.resumeSeq = (extState.bgSync.resumeSeq || 0) + 1;
      extState.bgSync.status = 'running';
      extState.bgSync.message = extraCreatedCount
        ? `Seçildi: ${cleanName || cleanVoen} (+${extraCreatedCount} əlavə baza yaradıldı) — daxil olunur...`
        : `Seçildi: ${cleanName || cleanVoen} (${cleanVoen}) — daxil olunur...`;
      extState.bgSync.updatedAt = new Date().toISOString();
      extState.seq++;
      return sendJson(res, 200, { ok: true, bgSync: extState.bgSync, extraCreatedCount });
    }
    if (req.method === 'POST' && p === '/api/sync/stop') {
      extState.abortRequested = true;
      extState.syncGeneration = (extState.syncGeneration || 0) + 1;
      extState.pendingCommand = null;
      const stoppingCompId = Number(extState.bgSync.companyId || 0);
      const stoppingComp = stoppingCompId ? db.getCompanyRow(stoppingCompId) : null;
      if (stoppingComp && stoppingComp.isDraft) {
        try { db.deleteCompany(stoppingComp.id, { mode: 'delete_all', keepBackup: false }); } catch (_) {}
        extState.bgSync.companyId = 0;
        extState.bgSync.companyName = '';
        extState.bgSync.voen = '';
      }
      extState.bgSync.status = 'stopped';
      extState.bgSync.verificationCode = '';
      extState.bgSync.notes = {};
      extState.bgSync.identifyOnly = false;
      extState.bgSync.pickMode = 'pick_and_sync';
      extState.bgSync.pickChoices = [];
      extState.bgSync.pickPortal = '';
      extState.bgSync.message = 'İstifadəçi tərəfindən dayandırıldı.';
      extState.bgSync.finishedAt = new Date().toISOString();
      if (extState.bgSync.progress) {
        extState.bgSync.progress = { ...extState.bgSync.progress, phase: 'stopped' };
      }
      extState.bgSync.updatedAt = new Date().toISOString();
      extState.seq++;
      wakePollWaiters();
      return sendJson(res, 200, { ok: true, bgSync: extState.bgSync });
    }
    if (req.method === 'GET' && p === '/api/ext/sync-control') {
      extState.lastSeenAt = Date.now();
      return sendJson(res, 200, {
        ok: true,
        abort: Boolean(extState.abortRequested),
        syncGen: Number(extState.syncGeneration || 0),
        desiredVisible: Boolean(extState.bgSync.desiredVisible),
        resumeSeq: Number(extState.bgSync.resumeSeq || 0),
        selectedChoice: extState.bgSync.selectedChoice || null,
      });
    }
    if (req.method === 'POST' && p === '/api/ext/sync-state') {
      extState.lastSeenAt = Date.now();
      const b = await readJsonBody(req);
      const curLogs = Array.isArray(extState.bgSync.logs) ? [...extState.bgSync.logs] : [];
      if (b.logLine) {
        curLogs.unshift(`[${new Date().toTimeString().slice(0, 8)}] ${b.logLine}`);
        if (curLogs.length > 60) curLogs.length = 60;
      }
      const nextStartedAt = b.startedAt !== undefined
        ? b.startedAt
        : (extState.bgSync.startedAt || (b.status && b.status !== 'idle' ? new Date().toISOString() : ''));
      const isTerminal = b.status && ['done', 'partial', 'error', 'stopped'].includes(b.status);
      const nextFinishedAt = b.finishedAt !== undefined
        ? b.finishedAt
        : (isTerminal ? new Date().toISOString() : (b.status && ['running', 'waiting_pin1', 'paused_verify'].includes(b.status) ? '' : extState.bgSync.finishedAt));
      const nextProgress = b.progress === null
        ? null
        : (b.progress && typeof b.progress === 'object'
          ? { ...(extState.bgSync.progress || {}), ...b.progress }
          : extState.bgSync.progress);
      extState.bgSync = {
        ...extState.bgSync,
        ...(b.status !== undefined ? { status: b.status } : {}),
        ...(b.companyId !== undefined ? { companyId: Number(b.companyId) } : {}),
        ...(b.companyName !== undefined ? { companyName: b.companyName } : {}),
        ...(b.voen !== undefined ? { voen: b.voen } : {}),
        ...(b.promotedDraftId !== undefined ? { promotedDraftId: Number(b.promotedDraftId || 0) } : {}),
        ...(b.portal !== undefined ? { portal: b.portal } : {}),
        ...(b.verificationCode !== undefined ? { verificationCode: b.verificationCode } : {}),
        ...(b.message !== undefined ? { message: b.message } : {}),
        ...(b.steps ? { steps: { ...extState.bgSync.steps, ...b.steps } } : {}),
        ...(b.notes !== undefined
          ? {
              notes:
                b.notes && typeof b.notes === 'object' && !Array.isArray(b.notes) && Object.keys(b.notes).length > 0
                  ? { ...(extState.bgSync.notes || {}), ...b.notes }
                  : {},
            }
          : {}),
        ...(b.identifyOnly !== undefined ? { identifyOnly: Boolean(b.identifyOnly) } : {}),
        ...(b.pickMode !== undefined ? { pickMode: String(b.pickMode || 'pick_and_sync') } : {}),
        ...(b.pickChoices !== undefined ? { pickChoices: Array.isArray(b.pickChoices) ? b.pickChoices : [] } : {}),
        ...(b.pickPortal !== undefined ? { pickPortal: String(b.pickPortal || '') } : {}),
        ...(b.selectedChoice !== undefined ? { selectedChoice: b.selectedChoice } : {}),
        ...(b.windowVisible !== undefined ? { windowVisible: Boolean(b.windowVisible) } : {}),
        startedAt: nextStartedAt,
        finishedAt: nextFinishedAt,
        progress: nextProgress,
        logs: curLogs,
        updatedAt: new Date().toISOString(),
      };
      if (b.steps && typeof b.steps === 'object' && !extState.bgSync.identifyOnly && extState.bgSync.pickMode !== 'pick_only') {
        const targetCid = Number(b.companyId || extState.bgSync.companyId || 0);
        const compRow = targetCid ? db.getCompanyRow(targetCid) : null;
        if (compRow && !compRow.isDraft) {
          for (const pk of ['vergi', 'emas', 'isb', 'gomruk']) {
            if (typeof b.steps[pk] === 'string' && b.steps[pk].trim().startsWith('✓')) {
              try { db.touchPortalSyncTime(targetCid, pk); } catch (_) {}
            }
          }
        }
      }
      if (b.companyDone && b.companyDone.id) {
        try {
          db.updateCompanyCredentials(b.companyDone.id, {
            lastSyncAt: new Date().toISOString(),
            lastSyncSummary: String(b.companyDone.summary || ''),
          });
        } catch (_) {}
      }
      extState.seq++;
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'POST' && p === '/api/ext/command') {
      const b = await readJsonBody(req);
      extState.abortRequested = false;
      extState.lastError = null;
      if (!(b.syncGen && Number(b.syncGen) === Number(extState.syncGeneration))) {
        extState.syncGeneration = (extState.syncGeneration || 0) + 1;
      }
      extState.pendingCommand = b;
      rpa.log(`Komanda göndərildi: ${b.action}`);
      wakePollWaiters();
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
      wakePollWaiters();
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'POST' && p === '/api/ext/json-capture') {
      extState.lastSeenAt = Date.now();
      const b = await readJsonBody(req);
      const capUrl = String(b.capture?.url || '');
      if (b.capture && !/ssoauth|mygovid\.gov\.az|digital\.login\.gov\.az|asanlogin|oauth2|\/scopes\b/i.test(capUrl)) {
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
      const hasTaxpayer = Boolean(b.activeTaxpayer?.voen || b.activeTaxpayer?.identifier || b.activeTaxpayer?.name);
      const result = {
        url: b.url || '',
        title: b.title || '',
        portal: b.portal || 'vergi',
        activeTaxpayer: hasTaxpayer ? b.activeTaxpayer : null,
        frameCount: b.frameCount || 1,
        tables: b.tables || [],
        recentJson: rpa.recentJson.map(({ data, ...meta }) => meta),
      };
      extState.lastError = null;
      extState.lastExtract = null;
      extState.lastAnalysis = null;
      extState.lastInspect = result;
      extState.seq++;
      rpa.log(`Chrome tabı analiz edildi: ${result.frameCount} frame, ${result.tables.length} cədvəl, ${result.recentJson.length} JSON cavab.`);
      return sendJson(res, 200, { ok: true, tableCount: result.tables.length });
    }
    if (req.method === 'POST' && p === '/api/ext/extract-result') {
      extState.lastSeenAt = Date.now();
      const b = await readJsonBody(req);
      let dbStats = null;
      const hasTaxpayer = Boolean(b.activeTaxpayer?.voen || b.activeTaxpayer?.identifier || b.activeTaxpayer?.name);
      const { companyId, company } = (hasTaxpayer || b.companyId || db.listCompanies().length)
        ? resolveOrCreateCompany(b.companyId, b.activeTaxpayer)
        : { companyId: Number(b.companyId || 0), company: null };
      const pagesRead = Number(b.pagesRead || 1);
      if (b.saveToDb && companyId) {
        const preDaily = db.ensureDailyBackup(companyId);
        if (preDaily) rpa.log(`Gündəlik avtomatik backup (yükləmədən əvvəl): ${preDaily.fileName}`);
        const syncId = db.createSyncRun(companyId, b.portal || 'vergi', 'Portal cədvəlindən yazılır');
        const normalized = normalizeExtractedRows(b.headers, b.rows, {
          syncDate: b.meta?.syncDate || '',
          edvPeriod: b.meta?.edvPeriod || '',
          declType: b.meta?.declType || '',
          declDate: b.meta?.declDate || '',
          declNo: b.meta?.declNo || '',
          docType: b.docType || 'custom_table',
        });
        dbStats = db.upsertDocuments(companyId, b.portal || 'vergi', b.docType || 'custom_table', normalized, syncId);
        if (b.docType === 'vergi_evezlesen' && b.meta?.replaceEdvPeriod && b.meta?.edvPeriod) {
          dbStats.removed_count = db.reconcileEdvPeriodDocuments(companyId, b.meta.edvPeriod, dbStats.keep_keys);
        }
        const backup = db.createBackup(null, companyId);
        db.updateSyncRun(syncId, {
          status: 'completed',
          stage: 'Tamamlandı',
          finished_at: new Date().toISOString(),
          read_count: dbStats.read_count,
          new_count: dbStats.new_count,
          updated_count: dbStats.updated_count,
          unchanged_count: dbStats.unchanged_count,
        }, companyId);
        rpa.log(`Bazaya yazıldı [${company?.name || companyId}] (${pagesRead} səhifə): ${dbStats.read_count} oxundu (${dbStats.new_count} yeni, ${dbStats.updated_count} yeniləndi). Backup: ${backup.fileName}`);
      } else {
        rpa.log(`Oxutma tamamlandı (${pagesRead} səhifə): ${(b.rows || []).length} sətir oxundu.`);
      }
      extState.lastError = null;
      extState.lastExtract = { headers: b.headers || [], rows: b.rows || [], pagesRead, companyId, companyName: company?.name || '', meta: b.meta || null, docType: b.docType || '', dbStats };
      extState.seq++;
      return sendJson(res, 200, { ok: true, data: extState.lastExtract });
    }
    if (req.method === 'POST' && p === '/api/ext/analyze-portal') {
      extState.lastSeenAt = Date.now();
      const b = await readJsonBody(req);
      const portal = b.portal || 'emas';
      const hasTaxpayer = Boolean(b.activeTaxpayer?.voen || b.activeTaxpayer?.identifier || b.activeTaxpayer?.name);
      const { company, companyId, voen } = (hasTaxpayer || b.companyId || db.listCompanies().length)
        ? resolveOrCreateCompany(b.companyId, b.activeTaxpayer)
        : { company: null, companyId: 0, voen: '' };

      const dash = companyId ? db.getDashboard(companyId) : { docCounts: [] };
      const portalCount = (dash.docCounts || [])
        .filter((r) => r.portal === portal)
        .reduce((sum, r) => sum + Number(r.cnt || 0), 0);

      const tables = Array.isArray(b.tables) ? b.tables : [];
      const suggestTableDocType = (t) => {
        const hdrTxt = (t.headers || []).join(' ').replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();
        if (portal === 'isb' && (/tam\s*ad|doğum\s*tarix|sığorta\s*əmsal|ə\/m|kateqoriya/.test(hdrTxt) || (/f[iİı]n/.test(hdrTxt) && /vəzifə|əmək\s*haqq|status/.test(hdrTxt)))) {
          return 'isb_isciler';
        }
        if (portal === 'isb' && /hesab[\s-]*faktura|faktura/.test(hdrTxt)) return 'isb_faktura';
        if (portal === 'vergi' && /əvəzləş|qaimə.*seriy|mal\s*göndərən.*vöen/.test(hdrTxt)) return 'vergi_evezlesen';
        return '';
      };
      extState.lastInspect = {
        url: b.url || '',
        title: b.title || '',
        portal,
        frameCount: b.frameCount || 1,
        tables,
        recentJson: rpa.recentJson.map(({ data, ...meta }) => meta),
      };
      const edvPrev = b.edvPreview && typeof b.edvPreview === 'object' ? b.edvPreview : null;
      extState.lastAnalysis = {
        mode: edvPrev ? 'edv_evezlesme' : 'portal_dom',
        detectedPortal: portal,
        url: b.url || '',
        title: b.title || '',
        companyId,
        companyName: company?.name || '',
        companyVoen: voen,
        taxpayerAutoDetected: Boolean(hasTaxpayer),
        dbTotal: portalCount,
        ...(edvPrev ? {
          edvPeriod: edvPrev.periodLabel || '',
          declType: edvPrev.declTypeLabel || '',
          declDate: edvPrev.submitDateStr || '',
          declNo: edvPrev.docNo || '',
        } : {}),
        tablesCount: tables.length,
        tables: tables.map((t) => ({
          selector: t.selector,
          frameIndex: t.frameIndex,
          rowCount: t.rowCount,
          headers: t.headers,
          suggestedDocType: suggestTableDocType(t),
        })),
        analyzedAt: new Date().toISOString(),
      };
      extState.lastError = null;
      extState.lastExtract = null;
      extState.seq++;
      rpa.log(edvPrev
        ? `Vergi ƏDV Əvəzləşmə tapıldı: ${edvPrev.periodLabel || 'Sonuncu'} · ${edvPrev.declTypeLabel || ''}`
        : `Portal tanındı (${portal.toUpperCase()}): ${company?.name || 'şirkət seçilməyib'}, ${tables.length} cədvəl tapıldı.`);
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
      const activeTargets = [];
      let unchangedCount = 0;
      let deletedCount = 0;
      let canceledCount = 0;
      const excludedByDir = {
        gelen_qaime: { deleted: 0, canceled: 0 },
        geden_qaime: { deleted: 0, canceled: 0 },
      };

      for (const entry of rawTargets) {
        const m = entry.listMeta || {};
        const senderTin = String(m.sender?.tin || entry.senderTin || '');
        const receiverTin = String(m.receiver?.tin || entry.receiverTin || '');
        let rowDocType = entry.dir || b.docType || 'gelen_qaime';
        if (voen && senderTin === voen && receiverTin !== voen) rowDocType = 'geden_qaime';
        else if (voen && receiverTin === voen && senderTin !== voen) rowDocType = 'gelen_qaime';

        const portalStatus = String(m.status || '');
        const exclKind = classifyExcludedStatus(portalStatus);
        if (exclKind) {
          if (exclKind === 'deleted') {
            deletedCount++;
            if (excludedByDir[rowDocType]) excludedByDir[rowDocType].deleted++;
          } else {
            canceledCount++;
            if (excludedByDir[rowDocType]) excludedByDir[rowDocType].canceled++;
          }
          continue;
        }

        activeTargets.push(entry);
        const keyId = String(entry.id || '');
        const existing = ctx.knownByDirKey.get(`${rowDocType}:${keyId}`) || ctx.knownByKey.get(keyId);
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

      const excludedTotal = deletedCount + canceledCount;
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
        allTargets: activeTargets,
        unchangedCount,
        deletedCount,
        canceledCount,
        excludedTotal,
        excludedByDir,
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
        portalTotal: activeTargets.length,
        portalAllTotal: rawTargets.length,
        portalCounts: b.counts || {},
        dbTotal: ctx.totalInDb,
        dbTotalByDir: ctx.totalByDir,
        lastByDir: ctx.lastByDir,
        overallLast: ctx.overallLast,
        newCount: newTargets.length,
        changedCount: changedTargets.length,
        unchangedCount,
        deletedCount,
        canceledCount,
        excludedTotal,
        excludedByDir,
        toFetchCount: incrementalTargets.length,
        analyzedAt: new Date().toISOString(),
      };
      extState.lastAnalysis = summary;
      extState.lastError = null;
      extState.lastExtract = null;
      extState.seq++;
      const exclNote = excludedTotal > 0 ? `, silinmiş/ləğv götürülmədi: ${excludedTotal} (${deletedCount} silinmiş, ${canceledCount} ləğv)` : '';
      rpa.log(`Analiz (${company?.name || voen}, ${dFrom}..${dTo}): aktiv ${summary.portalTotal} (kənar tarix atıldı: ${serverFilteredOut}${exclNote}), bazada ${unchangedCount}, yeni ${summary.newCount}, yenilənən ${summary.changedCount}.`);
      return sendJson(res, 200, { ok: true, summary, incrementalTargets });
    }
    if (req.method === 'POST' && p === '/api/ext/analyze-emas') {
      extState.lastSeenAt = Date.now();
      const b = await readJsonBody(req);
      const { company, companyId, voen } = resolveOrCreateCompany(b.companyId, b.activeTaxpayer);
      const ctx = db.getEmasAnalysisContext(companyId);
      const incoming = Array.isArray(b.targets) ? b.targets : [];

      const newTargets = [];
      const changedTargets = [];
      let unchangedCount = 0;
      const countsByCat = { emas_muqavile: 0, emas_deyisiklik: 0, emas_xitam: 0 };

      for (const entry of incoming) {
        const cat = countsByCat[entry.category] !== undefined ? entry.category : 'emas_muqavile';
        countsByCat[cat]++;
        const oid = String(entry.docOid || entry.docNo || '').trim();
        const existing = ctx.knownByDirKey.get(`${cat}:${oid}`) || ctx.knownByDirKey.get(`${cat}:${entry.docNo || ''}`);
        const st = String(entry.status || '').trim();

        if (!existing) {
          newTargets.push(entry);
        } else if (!existing.hasFull || (st && existing.status !== st)) {
          changedTargets.push(entry);
        } else {
          unchangedCount++;
        }
      }

      const planId = `emas_plan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const incrementalTargets = [...newTargets, ...changedTargets];
      extState.pendingPlans.set(planId, {
        planId,
        mode: 'emas_docs',
        createdAt: Date.now(),
        companyId,
        companyName: company?.name || '',
        companyVoen: voen,
        docType: 'emas_auto',
        incrementalTargets,
        allTargets: incoming,
        unchangedCount,
        countsByCat,
      });
      if (extState.pendingPlans.size > 10) {
        const oldestKey = extState.pendingPlans.keys().next().value;
        extState.pendingPlans.delete(oldestKey);
      }

      const summary = {
        mode: 'emas_docs',
        detectedPortal: 'emas',
        planId,
        companyId,
        companyName: company?.name || '',
        companyVoen: voen,
        pageTitle: b.pageTitle || 'ƏMAS',
        reportId: b.reportId || '',
        portalTotal: incoming.length,
        countsByCat,
        dbTotal: ctx.totalInDb,
        dbTotalByDir: ctx.totalByDir,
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
      if (b.reportId) {
        try {
          const flowDocType = ['emas_muqavile', 'emas_deyisiklik', 'emas_xitam'].includes(b.docType)
            ? b.docType
            : 'emas_auto';
          const existingFlow = db.listFlows('emas').find((f) => f.is_active && f.doc_type === flowDocType);
          let exSteps = {};
          try { exSteps = JSON.parse(existingFlow?.steps_json || '{}'); } catch (_) {}
          if (exSteps.reportId !== b.reportId || (b.pageUrl && exSteps.url !== b.pageUrl)) {
            db.saveFlow({
              portal: 'emas',
              doc_type: flowDocType,
              title: b.pageTitle || (flowDocType === 'emas_muqavile'
                ? 'ƏMAS · Qüvvədə olan əmək müqavilələri'
                : (flowDocType === 'emas_deyisiklik'
                  ? 'ƏMAS · Əmək müqaviləsinə dəyişiklik'
                  : (flowDocType === 'emas_xitam' ? 'ƏMAS · Etibarlı xitam əmrləri' : 'ƏMAS · Müqavilə / Dəyişiklik / Xitam'))),
              steps: {
                mode: 'emas-report',
                reportId: b.reportId,
                url: b.pageUrl || 'https://eroom.e-social.gov.az/core.dashboard',
                attributes: b.reportAttrs || {},
              },
            });
          }
        } catch (_) {}
      }
      rpa.log(`ƏMAS Analiz (${company?.name || voen}): cəmi ${incoming.length} (Müqavilə: ${countsByCat.emas_muqavile}, Dəyişiklik: ${countsByCat.emas_deyisiklik}, Xitam: ${countsByCat.emas_xitam}), bazada tam ${unchangedCount}, yüklənəcək ${incrementalTargets.length}.`);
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
        throw new Error('Yüklənməli yeni və ya dəyişmiş sənəd yoxdur.');
      }
      const skippedUnchanged = includeUnchanged ? 0 : plan.unchangedCount;
      extState.abortRequested = false;
      extState.lastError = null;
      extState.syncGeneration = (extState.syncGeneration || 0) + 1;

      if (plan.mode === 'emas_docs') {
        extState.pendingCommand = {
          action: 'fetch_selected_emas',
          companyId: plan.companyId,
          activeTaxpayer: { voen: plan.companyVoen, name: plan.companyName },
          targets: selectedTargets,
          skippedUnchanged,
        };
        extState.lastExtract = {
          headers: ['Sənəd №', 'Növ', 'Tarix', 'İşçi / İşəgötürən', 'Əməkhaqqı / Vəzifə', 'Status'],
          rows: [],
          pagesRead: 1,
          companyId: plan.companyId,
          companyName: plan.companyName || '',
          inProgress: true,
          progress: { done: 0, total: selectedTargets.length, skippedUnchanged },
          dbStats: null,
        };
        extState.seq++;
        rpa.log(`ƏMAS tam yükləmə başladı: ${selectedTargets.length} sənəd (${skippedUnchanged} mövcud ötürülür).`);
        wakePollWaiters();
        return sendJson(res, 200, { ok: true, count: selectedTargets.length });
      }

      const excludedSummary = {
        deletedCount: plan.deletedCount || 0,
        canceledCount: plan.canceledCount || 0,
        excludedTotal: plan.excludedTotal || 0,
        excludedByDir: plan.excludedByDir || {},
      };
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
        excludedSummary,
      };
      extState.lastExtract = {
        headers: ['Seriya / Nömrə', 'Tarix', 'Qarşı tərəf', 'ƏDV-siz', 'ƏDV', 'Yekun', 'Tərkibi', 'Status'],
        rows: [],
        pagesRead: 1,
        companyId: plan.companyId,
        inProgress: true,
        progress: { done: 0, total: selectedTargets.length, skippedUnchanged, excludedSummary },
        dbStats: null,
      };
      extState.seq++;
      rpa.log(`Yükləmə başladı: ${selectedTargets.length} qaimə (${skippedUnchanged} mövcud ötürülür).`);
      wakePollWaiters();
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
      let batchSkippedDeleted = 0;
      let batchSkippedCanceled = 0;
      for (const entry of list) {
        const d = entry.detail || {};
        const m = entry.listMeta || {};
        const invStatus = String(d.status || m.status || '');
        const exclKind = classifyExcludedStatus(invStatus);
        if (exclKind === 'deleted') { batchSkippedDeleted++; continue; }
        if (exclKind === 'canceled') { batchSkippedCanceled++; continue; }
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
        const sumVat = items.reduce((s, it) => s + (it.vatAmount != null ? Number(it.vatAmount) : (it.vat18 != null ? Number(it.vat18) * 0.18 : 0)), 0);
        const sumCost = items.reduce((s, it) => s + Number(it.cost || 0), 0);
        const sumVat18 = items.reduce((s, it) => s + Number(it.vat18 || 0), 0);
        const sumVat0 = items.reduce((s, it) => s + Number(it.vat0 || 0), 0);
        const sumVatFree = items.reduce((s, it) => s + Number(it.vatFree ?? it.withoutVat ?? it.notTaxable ?? 0), 0);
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
            approvedAt: d.approvedAt || d.approveDate || m.approvedAt || '',
            updatedAt: d.updatedAt || d.modifiedAt || m.updatedAt || '',
            status: d.status || m.status || '',
            kind: d.kind || m.kind || '',
            type: d.type || m.type || '',
            contractNumber: d.contractNumber || d.contractNo || '',
            contractDate: d.contractDate || '',
            relatedSerialNumber: d.relatedInvoiceSerialNumber || d.parentSerialNumber || d.baseInvoiceSerialNumber || '',
            sender,
            receiver,
            amount: Math.round(totalAmount * 100) / 100,
            costWithoutVat: Math.round((d.costWithoutVat ?? m.costWithoutVat ?? sumCost) * 100) / 100,
            vat: Math.round(vatAmount * 100) / 100,
            vat18: Math.round(Number(d.vat18 ?? m.vat18 ?? sumVat18) * 100) / 100,
            vat0: Math.round(Number(d.vat0 ?? m.vat0 ?? sumVat0) * 100) / 100,
            vatFree: Math.round(Number(d.vatFree ?? d.withoutVat ?? m.vatFree ?? sumVatFree) * 100) / 100,
            roadTax: Number(d.roadTax ?? m.roadTax ?? 0),
            excise: Number(d.excise ?? m.excise ?? 0),
            invoiceComment: d.invoiceComment || '',
            invoiceComment2: d.invoiceComment2 || '',
            extraNote: d.additionalNote || d.note || '',
            items,
            rawDetail: d,
            rawListMeta: m,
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
      const exclSum = b.excludedSummary || b.progress?.excludedSummary || null;
      let job = extState.activeJobs.get(jobId);
      if (!job) {
        const preDaily = db.ensureDailyBackup(companyId);
        if (preDaily) rpa.log(`Gündəlik avtomatik backup (yükləmədən əvvəl): ${preDaily.fileName}`);
        job = {
          syncId: db.createSyncRun(companyId, 'vergi', 'Tam qaimələr bazaya yazılır'),
          stats: {
            read_count: 0,
            new_count: 0,
            updated_count: 0,
            unchanged_count: 0,
            duplicate_skipped: 0,
            skippedUnchanged,
            deletedCount: Number(exclSum?.deletedCount || 0),
            canceledCount: Number(exclSum?.canceledCount || 0),
          },
          previewRows: [],
        };
        extState.activeJobs.set(jobId, job);
      } else if (skippedUnchanged && !job.stats.skippedUnchanged) {
        job.stats.skippedUnchanged = skippedUnchanged;
      }
      if (!exclSum) {
        job.stats.deletedCount += batchSkippedDeleted;
        job.stats.canceledCount += batchSkippedCanceled;
      }
      job.stats.excludedTotal = (job.stats.deletedCount || 0) + (job.stats.canceledCount || 0);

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
        const exclMsg = job.stats.excludedTotal > 0
          ? ` | Qeyd: ${job.stats.deletedCount} silinmiş, ${job.stats.canceledCount} ləğv edilmiş (cəmi ${job.stats.excludedTotal}) götürülmədi.`
          : '';
        rpa.log(`Tam qaimələr yazıldı: ${job.stats.read_count} yükləndi (${job.stats.new_count} yeni, ${job.stats.updated_count} yeniləndi, ${job.stats.skippedUnchanged || 0} mövcud ötürüldü). Backup: ${backup.fileName}${exclMsg}`);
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
    if (req.method === 'POST' && p === '/api/ext/save-emas-batch') {
      extState.lastSeenAt = Date.now();
      const b = await readJsonBody(req);
      const { companyId, company } = resolveOrCreateCompany(b.companyId, b.activeTaxpayer);
      const list = Array.isArray(b.items) ? b.items : [];
      const groups = new Map();
      const previewRows = [];

      const existingMap = new Map();
      if (list.some((x) => !x.editForm)) {
        for (const row of db.listDocuments(companyId, 'emas', null, 5000)) {
          if (row.doc_no) existingMap.set(row.doc_no, row);
          if (row.external_id) existingMap.set(row.external_id, row);
        }
      }
      for (const entry of list) {
        const cat = ['emas_muqavile', 'emas_deyisiklik', 'emas_xitam'].includes(entry.category) ? entry.category : 'emas_muqavile';
        const contEnt = entry.editForm?.EmasContractsEnt?.[0] || {};
        const contDet = entry.editForm?.EmasContractDetailsEnt?.[0] || {};
        const iamas = entry.person?.iamasBean || {};
        const docNo = String(entry.docNo || entry.docMain?.docNo || entry.docOid || '').trim();
        let existingPld = null;
        if (!entry.editForm && (docNo || entry.docOid)) {
          const hit = existingMap.get(docNo) || existingMap.get(String(entry.docOid || ''));
          if (hit) {
            try { existingPld = JSON.parse(hit.payload_json || '{}'); } catch (_) {}
          }
        }
        const fullName = String(
          entry.fullName
          || [iamas.surname, iamas.name, iamas.fatherName].filter(Boolean).join(' ')
          || existingPld?.fullName
          || ''
        ).trim();
        const employer = String(entry.employer || contEnt.employerName || existingPld?.employer || '').trim();
        const cp = (fullName && employer && fullName !== employer) ? `${fullName} · ${employer}` : (fullName || employer);
        const salary = entry.salary || contDet.monthlySalary || contDet.salary || existingPld?.salary || '';
        const position = entry.position || contDet.workPositionText || existingPld?.position || '';
        const docDate = String(entry.docDate || entry.docMain?.docDate || contDet.beginDate || '').trim();

        const rawMerged = existingPld
          ? {
            ...existingPld,
            fullEmas: true,
            docHtml: String(entry.docHtml || existingPld.docHtml || ''),
            docText: String(entry.docText || existingPld.docText || ''),
            attachments: Array.isArray(entry.attachments) && entry.attachments.length ? entry.attachments : (existingPld.attachments || []),
          }
          : {
            fullEmas: true,
            docOid: String(entry.docOid || ''),
            rawDocType: String(entry.rawDocType || entry.docMain?.docType || ''),
            kindLbl: String(entry.kindLbl || ''),
            fullName,
            employer,
            pin: String(entry.pin || contEnt.pin || iamas.pin || ''),
            salary,
            position,
            summary: entry.summary || {},
            docMain: entry.docMain || null,
            editForm: entry.editForm || null,
            person: entry.person || null,
            contractInfo: entry.contractInfo || null,
            lookupLabels: entry.lookupLabels || {},
            docHtml: String(entry.docHtml || ''),
            docText: String(entry.docText || ''),
            attachments: Array.isArray(entry.attachments) ? entry.attachments : [],
          };

        const norm = {
          external_id: String(existingPld?.docOid || entry.docOid || docNo),
          doc_no: docNo,
          doc_date: docDate,
          counterparty: cp,
          status: String(entry.status || ''),
          raw: rawMerged,
        };
        if (!groups.has(cat)) groups.set(cat, []);
        groups.get(cat).push(norm);
        previewRows.push([
          docNo,
          cat === 'emas_xitam' ? 'Etibarlı xitam əmri' : (cat === 'emas_deyisiklik' ? 'Müqaviləyə dəyişiklik' : 'Əmək müqaviləsi'),
          docDate,
          cp,
          [salary ? `${salary} ₼` : '', position].filter(Boolean).join(' · ') || '—',
          String(entry.status || ''),
        ]);
      }

      const jobId = b.jobId || `emas_single_${Date.now()}`;
      const isFinal = b.final !== false;
      const skippedUnchanged = Number(b.skippedUnchanged ?? b.progress?.skippedUnchanged ?? 0);
      let job = extState.activeJobs.get(jobId);
      if (!job) {
        const preDaily = db.ensureDailyBackup(companyId);
        if (preDaily) rpa.log(`Gündəlik avtomatik backup (yükləmədən əvvəl): ${preDaily.fileName}`);
        job = {
          syncId: db.createSyncRun(companyId, 'emas', 'ƏMAS tam sənədlər bazaya yazılır'),
          stats: { read_count: 0, new_count: 0, updated_count: 0, unchanged_count: 0, duplicate_skipped: 0, skippedUnchanged },
          previewRows: [],
        };
        extState.activeJobs.set(jobId, job);
      }
      for (const [cat, gItems] of groups.entries()) {
        const st = db.upsertDocuments(companyId, 'emas', cat, gItems, job.syncId);
        job.stats.read_count += st.read_count;
        job.stats.new_count += st.new_count;
        job.stats.updated_count += st.updated_count;
        job.stats.unchanged_count += st.unchanged_count;
        job.stats.duplicate_skipped += st.duplicate_skipped;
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
        rpa.log(`ƏMAS tam sənədlər yazıldı [${company?.name || companyId}]: ${job.stats.read_count} oxundu (${job.stats.new_count} yeni, ${job.stats.updated_count} yeniləndi). Backup: ${backup.fileName}`);
      } else {
        const pr = b.progress || {};
        rpa.log(`ƏMAS yüklənir: ${pr.done || job.stats.read_count} / ${pr.total || '?'} sənəd...`);
      }

      extState.lastExtract = {
        headers: ['Sənəd №', 'Növ', 'Tarix', 'İşçi / İşəgötürən', 'Əməkhaqqı / Vəzifə', 'Status'],
        rows: job.previewRows,
        pagesRead: 1,
        companyId,
        companyName: company?.name || '',
        inProgress: !isFinal,
        progress: b.progress || null,
        dbStats: isFinal ? job.stats : null,
      };
      extState.seq++;
      return sendJson(res, 200, { ok: true, companyId, dbStats: job.stats, final: isFinal, abort: Boolean(extState.abortRequested), errors: b.errors || [] });
    }
    if ((req.method === 'GET' || req.method === 'POST') && p === '/api/documents/export-excel') {
      const b = req.method === 'POST' ? await readJsonBody(req) : {};
      const companyId = Number((req.method === 'POST' ? b.companyId : u.searchParams.get('companyId')) || 0);
      const docId = Number((req.method === 'POST' ? b.docId : u.searchParams.get('docId')) || 0);
      const docIds = Array.isArray(b.docIds) ? b.docIds.map(Number).filter((n) => n > 0) : [];
      const portal = (req.method === 'POST' ? b.portal : u.searchParams.get('portal')) || null;
      const docType = (req.method === 'POST' ? b.docType : u.searchParams.get('docType')) || null;
      const viewMode = (req.method === 'POST' ? b.viewMode : u.searchParams.get('viewMode')) || 'full';
      const company = companyId ? db.getCompanyRow(companyId) : null;

      let docs;
      if (docId) {
        docs = [db.getDocumentById(companyId, docId)].filter(Boolean);
      } else if (docIds.length) {
        const wanted = new Set(docIds);
        const allDocs = docType === 'isb_sigortalanmali'
          ? db.listIsbSigortalanmaliDocs(companyId, 5000)
          : db.listDocuments(companyId, portal, docType, 5000);
        docs = allDocs.filter((d) => wanted.has(Number(d.id)));
      } else {
        docs = docType === 'isb_sigortalanmali'
          ? db.listIsbSigortalanmaliDocs(companyId, 5000)
          : db.listDocuments(companyId, portal, docType, 5000);
      }

      const isbRefDocs = companyId && (!portal || portal === 'emas' || String(docType || '').startsWith('emas_'))
        ? db.listDocuments(companyId, 'isb', 'isb_isciler', 5000)
        : [];
      const evezRefDocs = companyId && (!portal || portal === 'vergi') && (!docType || docType === 'gelen_qaime')
        ? db.listDocuments(companyId, 'vergi', 'vergi_evezlesen', 5000)
        : [];
      const buf = await excelExporter.generateExcelBuffer({
        docs,
        isbRefDocs,
        evezRefDocs,
        portal,
        docType,
        company,
        viewMode,
        singleDoc: Boolean(docId && docs.length === 1),
      });
      const saveToFolder = String((req.method === 'POST' ? b.saveToFolder : u.searchParams.get('saveToFolder')) || '') === '1';
      if (saveToFolder && companyId) {
        const targetDir = db.getCompanyIsbDir(companyId);
        const cleanVoen = String(company?.voen || companyId).replace(/\D/g, '') || String(companyId);
        const stamp = new Date().toISOString().slice(0, 10);
        const prefix = docType === 'isb_sigortalanmali' ? 'ISB_Sigortalanmali' : 'ISB_Uzlesme';
        const fileName = `${prefix}_${cleanVoen}_${stamp}.xlsx`;
        const filePath = path.join(targetDir, fileName);
        fs.writeFileSync(filePath, buf);
        const dashInfo = db.getDashboard(companyId)?.isbStats || { totalIsciler: docs.length, insuredCount: 0, uninsuredCount: 0, uninsuredNames: [] };
        return sendJson(res, 200, {
          ok: true,
          fileName,
          filePath,
          totalCount: docs.length,
          insuredCount: dashInfo.insuredCount,
          uninsuredCount: dashInfo.uninsuredCount,
          uninsuredNames: dashInfo.uninsuredNames,
        });
      }
      const safeName = docId && docs[0]?.doc_no
        ? String(docs[0].doc_no).replace(/[^A-Za-z0-9_-]/g, '_')
        : `${portal === 'emas' ? 'emas' : (portal === 'vergi' ? 'qaimeler' : (docType === 'isb_sigortalanmali' ? 'isb_sigortalanmali' : (portal === 'isb' ? 'isb_uzlesme' : 'senedler')))}_${companyId}_${new Date().toISOString().slice(0, 10)}`;
      res.writeHead(200, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${safeName}.xlsx"`,
        'Content-Length': buf.length,
      });
      return res.end(buf);
    }
    if (req.method === 'GET' && p === '/api/documents/export-csv') {
      const companyId = Number(u.searchParams.get('companyId') || 0);
      const docId = Number(u.searchParams.get('docId') || 0);
      const portal = u.searchParams.get('portal') || null;
      const docType = u.searchParams.get('docType') || null;
      const docs = docId
        ? [db.getDocumentById(companyId, docId)].filter(Boolean)
        : db.listDocuments(companyId, portal, docType, 5000);
      const escCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const parsedDocs = docs.map((doc) => {
        let pld = {};
        try { pld = JSON.parse(doc.payload_json || '{}'); } catch (_) {}
        return { doc, pld };
      });
      const isEmasExport = portal === 'emas' || (parsedDocs.length > 0 && parsedDocs.every(({ doc }) => doc.portal === 'emas'));
      const hasFullInvoices = parsedDocs.some(({ pld }) => Boolean(pld.fullInvoice || (Array.isArray(pld.items) && pld.items.length)));
      let lines;
      if (isEmasExport) {
        const header = ['Sira', 'Kateqoriya', 'Sened_Nomresi', 'Tarix', 'Status', 'FIN', 'Tam_Adi', 'Dogum_Tarixi', 'Vesiqe', 'Isegoturen', 'Vezife', 'Emek_Haqqi', 'Baslama_Tarixi', 'Bitme_Tarixi', 'Unvan', 'Emek_Funksiyasi'];
        lines = [header.join(';')];
        let rowNum = 1;
        for (const { doc, pld } of parsedDocs) {
          const contEnt = pld.editForm?.EmasContractsEnt?.[0] || {};
          const contDet = pld.editForm?.EmasContractDetailsEnt?.[0] || {};
          const contTxt = pld.editForm?.EmasContractTextDetailsEnt?.[0] || {};
          const iamas = pld.person?.iamasBean || {};
          const addr = pld.person?.addressBean || {};
          const sum = pld.summary || pld;
          const findS = (rx) => {
            const e = Object.entries(sum || {}).find(([k, v]) => rx.test(String(k).replace(/İ/g, 'i').replace(/I/g, 'ı')) && v != null && String(v).trim() !== '');
            return e ? String(e[1]).trim() : '';
          };
          lines.push([
            rowNum++,
            doc.doc_type,
            doc.doc_no,
            doc.doc_date,
            fmtStatusAz(doc.status),
            pld.pin || contEnt.pin || iamas.pin || findS(/^f[iİı]n$/i),
            pld.fullName || [iamas.surname, iamas.name, iamas.fatherName].filter(Boolean).join(' ') || findS(/tam ad/i),
            iamas.birthDate || findS(/doğum tarix/i),
            iamas.documentNumber || findS(/seriya nömr/i),
            pld.employer || contEnt.employerName || findS(/işəgötürən|struktur bölmə/i),
            pld.position || contDet.workPositionText || findS(/vəzifə/i),
            pld.salary || contDet.monthlySalary || contDet.salary || findS(/əmək haqqı/i),
            contDet.beginDate || findS(/başlama tarixi/i),
            contDet.endDate || findS(/bitmə tarixi|xitam tarixi/i),
            addr.address || '',
            contTxt.labourFunction || '',
          ].map(escCsv).join(';'));
        }
      } else if (hasFullInvoices) {
        const header = ['Sira', 'Nov', 'Seriya_Nomre', 'Tarix', 'Status', 'Gonderen_VOEN', 'Gonderen_Ad', 'Alan_VOEN', 'Alan_Ad', 'Mal_Adi', 'Mal_Kodu', 'Olcu_Vahidi', 'Miqdar', 'Qiymet', 'Esas_Mebleg', 'EDV', 'Yekun', 'Esas_Qeyd'];
        lines = [header.join(';')];
        let rowNum = 1;
        for (const { doc, pld } of parsedDocs) {
          const items = Array.isArray(pld.items) && pld.items.length ? pld.items : [null];
          for (const it of items) {
            const cost = it ? Number(it.cost || 0) : Number(pld.costWithoutVat || 0);
            const vat = it ? (it.vat18 != null ? Number(it.vat18) * 0.18 : Number(it.vatAmount || 0)) : Number(pld.vat || 0);
            const tot = it ? (cost + vat + Number(it.excise || 0) + Number(it.roadTax || 0)) : Number(pld.amount || 0);
            const note = pld.invoiceComment || (!pld.fullInvoice
              ? [doc.counterparty, ...Object.entries(pld).filter(([, v]) => v != null && typeof v !== 'object').slice(0, 6).map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join(' · ')
              : '');
            lines.push([
              rowNum++,
              doc.doc_type,
              doc.doc_no,
              doc.doc_date,
              fmtStatusAz(doc.status),
              pld.sender?.tin || '',
              pld.sender?.name || (!pld.receiver?.name ? (doc.counterparty || '') : ''),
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
              note,
            ].map(escCsv).join(';'));
          }
        }
      } else {
        const SKIP_KEYS = new Set(['fullInvoice', 'fullEmas', 'items', 'rawDocType', 'oid', 'doc_oid', 'docOid', 'source', '_raw']);
        const collectPairs = (obj, prefix = '', out = {}) => {
          if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
          for (const [k, v] of Object.entries(obj)) {
            if (v == null || SKIP_KEYS.has(k)) continue;
            const key = prefix ? `${prefix}.${k}` : k;
            if (typeof v !== 'object') {
              const s = String(v).trim();
              if (s !== '') out[key] = s;
            } else if (!prefix && !Array.isArray(v)) {
              collectPairs(v, k, out);
            }
          }
          return out;
        };
        const flatRows = parsedDocs.map(({ doc, pld }) => ({ doc, flat: collectPairs(pld) }));
        const extraKeys = [];
        const seenKeys = new Set();
        for (const { flat } of flatRows) {
          for (const k of Object.keys(flat)) {
            if (!seenKeys.has(k)) {
              seenKeys.add(k);
              extraKeys.push(k);
            }
          }
        }
        const header = ['Sira', 'Portal', 'Nov', 'Sened_Nomresi', 'Tarix', 'Qarsi_Teref', 'Status', ...extraKeys];
        lines = [header.join(';')];
        let rowNum = 1;
        for (const { doc, flat } of flatRows) {
          lines.push([
            rowNum++,
            String(doc.portal || '').toUpperCase(),
            doc.doc_type || '',
            doc.doc_no || '',
            doc.doc_date || '',
            doc.counterparty || '',
            fmtStatusAz(doc.status),
            ...extraKeys.map((k) => flat[k] || ''),
          ].map(escCsv).join(';'));
        }
      }
      const safeName = docId && docs[0]?.doc_no
        ? String(docs[0].doc_no).replace(/[^A-Za-z0-9_-]/g, '_')
        : `${isEmasExport ? 'emas' : (hasFullInvoices ? 'qaimeler' : 'senedler')}_${companyId}`;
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
    if (req.method === 'POST' && p === '/api/backups/restore') {
      const b = await readJsonBody(req);
      const resRestore = db.restoreBackup(b.companyId, b.fileName);
      rpa.log(`Baza ehtiyat nüsxədən bərpa edildi: ${resRestore.fileName}`);
      return sendJson(res, 200, resRestore);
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
  console.log(`Data root: ${db.DATA_ROOT}`);
  console.log(`DB path: ${db.DB_PATH}`);
  console.log(`Backup dir: ${db.BACKUP_DIR}`);
  db.saveAppConfig({ port: PORT });
});

function gracefulShutdown() {
  for (const w of [...extState.pollWaiters]) {
    extState.pollWaiters.delete(w);
    clearTimeout(w.timer);
    try { w.res.end(); } catch (_) {}
  }
  try { db.closeAllDbs(); } catch (_) {}
  try { server.closeAllConnections?.(); } catch (_) {}
  try { server.close(() => process.exit(0)); } catch (_) { process.exit(0); }
  setTimeout(() => process.exit(0), 600);
}
process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);
process.on('message', (msg) => {
  if (msg === 'shutdown' || msg?.type === 'shutdown') gracefulShutdown();
});
