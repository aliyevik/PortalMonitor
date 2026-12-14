const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const zlib = require('zlib');
const { DatabaseSync } = require('node:sqlite');

const APP_ROOT = __dirname;
const KEEP_BACKUPS = 40;

function isDirWritable(dirPath) {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    const probe = path.join(dirPath, `.pm_write_test_${process.pid}`);
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Picks D:\PortalMonitor\baza if D: exists and is writable, otherwise C:\PortalMonitor\baza
 * (or falls back inside app folder if neither root is writable).
 */
function resolveDataRoot() {
  if (process.env.PM_DATA_DIR) {
    const custom = path.resolve(process.env.PM_DATA_DIR);
    if (isDirWritable(custom)) return custom;
  }
  for (const drive of ['D:\\', 'C:\\']) {
    try {
      if (fs.existsSync(drive)) {
        const candidate = path.join(drive, 'PortalMonitor', 'baza');
        if (isDirWritable(candidate)) return candidate;
      }
    } catch (_) {}
  }
  const fallback = path.join(APP_ROOT, 'baza');
  fs.mkdirSync(fallback, { recursive: true });
  return fallback;
}

const DATA_ROOT = resolveDataRoot();
const COMPANIES_DIR = path.join(DATA_ROOT, 'shirketler');
const REGISTRY_DB_PATH = path.join(DATA_ROOT, 'registry.db');
const GLOBAL_BACKUP_DIR = path.join(path.dirname(DATA_ROOT), 'backup');
const DRIVE_LABEL = path.parse(DATA_ROOT).root || DATA_ROOT;

fs.mkdirSync(DATA_ROOT, { recursive: true });
fs.mkdirSync(COMPANIES_DIR, { recursive: true });
fs.mkdirSync(GLOBAL_BACKUP_DIR, { recursive: true });

const regDb = new DatabaseSync(REGISTRY_DB_PATH);
regDb.exec('PRAGMA journal_mode = WAL;');
regDb.exec('PRAGMA foreign_keys = ON;');

regDb.exec(`
  CREATE TABLE IF NOT EXISTS companies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    voen TEXT NOT NULL UNIQUE,
    folder_name TEXT NOT NULL DEFAULT '',
    db_dir TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS learned_flows (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    portal TEXT NOT NULL,
    doc_type TEXT NOT NULL,
    title TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    steps_json TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS error_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER,
    portal TEXT NOT NULL,
    stage TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

function nowIso() {
  return new Date().toISOString();
}

function sha256(obj) {
  return crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex');
}

const AZ_MAP = {
  'ə': 'e', 'Ə': 'E', 'ö': 'o', 'Ö': 'O', 'ü': 'u', 'Ü': 'U',
  'ğ': 'g', 'Ğ': 'G', 'ş': 's', 'Ş': 'S', 'ç': 'c', 'Ç': 'C',
  'ı': 'i', 'İ': 'I',
};

function companyFolderName(voen, name) {
  const translit = String(name || '')
    .split('')
    .map((ch) => AZ_MAP[ch] || ch)
    .join('');
  const slug = translit
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'SHIRKET';
  return `${voen}_${slug}`;
}

function initCompanySchema(cdb) {
  cdb.exec('PRAGMA journal_mode = WAL;');
  cdb.exec('PRAGMA foreign_keys = ON;');
  cdb.exec(`
    CREATE TABLE IF NOT EXISTS sync_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      portal TEXT NOT NULL,
      status TEXT NOT NULL,
      stage TEXT NOT NULL DEFAULT '',
      started_at TEXT NOT NULL,
      finished_at TEXT,
      read_count INTEGER NOT NULL DEFAULT 0,
      new_count INTEGER NOT NULL DEFAULT 0,
      updated_count INTEGER NOT NULL DEFAULT 0,
      unchanged_count INTEGER NOT NULL DEFAULT 0,
      error_text TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      portal TEXT NOT NULL,
      doc_type TEXT NOT NULL,
      unique_key TEXT NOT NULL,
      external_id TEXT NOT NULL DEFAULT '',
      doc_no TEXT NOT NULL DEFAULT '',
      doc_date TEXT NOT NULL DEFAULT '',
      counterparty TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      payload_hash TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      first_seen_at TEXT NOT NULL,
      last_checked_at TEXT NOT NULL,
      last_updated_at TEXT NOT NULL,
      last_sync_id INTEGER,
      UNIQUE(portal, doc_type, unique_key)
    );

    CREATE TABLE IF NOT EXISTS document_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      sync_id INTEGER,
      change_type TEXT NOT NULL,
      old_payload TEXT,
      new_payload TEXT NOT NULL,
      changed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications_meta (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      portal TEXT NOT NULL UNIQUE,
      total_count INTEGER NOT NULL DEFAULT 0,
      new_count INTEGER NOT NULL DEFAULT 0,
      items_meta_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    );
  `);
}

const openCompanyDbs = new Map();

function getSetting(key, fallback = '') {
  const r = regDb.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return r ? r.value : fallback;
}

function setSetting(key, value) {
  regDb.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value ?? ''));
}

function getCompanyRow(companyId) {
  const row = regDb.prepare('SELECT * FROM companies WHERE id = ?').get(Number(companyId));
  if (!row) return null;
  const folderName = row.folder_name || companyFolderName(row.voen, row.name);
  const liveDir = path.join(COMPANIES_DIR, folderName);
  if (row.folder_name !== folderName || row.db_dir !== liveDir) {
    regDb.prepare('UPDATE companies SET folder_name = ?, db_dir = ? WHERE id = ?').run(folderName, liveDir, row.id);
  }
  return { ...row, folder_name: folderName, db_dir: liveDir };
}

function getCompanyCtx(companyId) {
  const id = Number(companyId);
  if (!id) throw new Error('Şirkət seçilməyib.');
  const cached = openCompanyDbs.get(id);
  if (cached) return cached;

  const comp = getCompanyRow(id);
  if (!comp) throw new Error('Şirkət bazası tapılmadı.');

  const dbDir = comp.db_dir;
  const dbPath = path.join(dbDir, 'baza.db');
  const backupDir = path.join(dbDir, 'backup');
  fs.mkdirSync(dbDir, { recursive: true });
  fs.mkdirSync(backupDir, { recursive: true });

  const cdb = new DatabaseSync(dbPath);
  initCompanySchema(cdb);
  const entry = { company: comp, db: cdb, dbDir, dbPath, backupDir };
  openCompanyDbs.set(id, entry);
  return entry;
}

function closeCompanyDb(companyId) {
  const id = Number(companyId);
  const cached = openCompanyDbs.get(id);
  if (!cached) return;
  try { cached.db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch (_) {}
  try { cached.db.close(); } catch (_) {}
  openCompanyDbs.delete(id);
}

function createBackupFile(srcPath, destDir, prefix, extraDir = null) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const name = `${prefix}_${stamp}.db.gz`;
  fs.mkdirSync(destDir, { recursive: true });
  const raw = fs.readFileSync(srcPath);
  const gz = zlib.gzipSync(raw);
  const outPath = path.join(destDir, name);
  fs.writeFileSync(outPath, gz);

  const files = fs.readdirSync(destDir).filter((f) => f.endsWith('.db.gz')).sort();
  while (files.length > KEEP_BACKUPS) {
    const oldest = files.shift();
    try { fs.unlinkSync(path.join(destDir, oldest)); } catch (_) {}
  }

  let extraPath = '';
  const targetExtra = extraDir || getSetting('extra_backup_dir', '');
  if (targetExtra && fs.existsSync(targetExtra)) {
    extraPath = path.join(targetExtra, name);
    fs.writeFileSync(extraPath, gz);
  }
  return { fileName: name, path: outPath, extraPath, sizeBytes: gz.length };
}

/**
 * One-time lossless migration from legacy single portal_monitor.db to per-company folders.
 * Demo company 1400000000 is removed as requested by user.
 */
function migrateLegacyDbIfNeeded() {
  const legacyPath = path.join(DATA_ROOT, 'portal_monitor.db');
  if (!fs.existsSync(legacyPath)) return;
  if (getSetting('migrated_v2', '') === '1') return;

  const leg = new DatabaseSync(legacyPath);
  try {
    try { leg.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch (_) {}
    createBackupFile(legacyPath, GLOBAL_BACKUP_DIR, 'pre_split_legacy');

    const flows = leg.prepare('SELECT * FROM learned_flows ORDER BY id ASC').all();
    const insFlow = regDb.prepare(
      'INSERT INTO learned_flows (portal, doc_type, title, version, steps_json, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const hasFlows = regDb.prepare('SELECT COUNT(*) AS c FROM learned_flows').get().c;
    if (!hasFlows) {
      for (const f of flows) {
        insFlow.run(f.portal, f.doc_type, f.title, f.version, f.steps_json, f.is_active, f.created_at, f.updated_at);
      }
    }

    const oldSettings = leg.prepare('SELECT * FROM settings').all();
    for (const s of oldSettings) setSetting(s.key, s.value);

    const oldComps = leg.prepare('SELECT * FROM companies ORDER BY id ASC').all();
    let maxId = 0;
    for (const c of oldComps) {
      if (String(c.voen) === '1400000000') continue; // Drop demo company as requested
      if (c.id > maxId) maxId = c.id;

      const folderName = companyFolderName(c.voen, c.name);
      const dbDir = path.join(COMPANIES_DIR, folderName);
      regDb.prepare(
        'INSERT OR IGNORE INTO companies (id, name, voen, folder_name, db_dir, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(c.id, c.name, c.voen, folderName, dbDir, c.created_at);

      const ctx = getCompanyCtx(c.id);
      const cdb = ctx.db;
      const existingDocs = cdb.prepare('SELECT COUNT(*) AS c FROM documents').get().c;
      if (existingDocs > 0) continue;

      const runs = leg.prepare('SELECT * FROM sync_runs WHERE company_id = ? ORDER BY id ASC').all(c.id);
      const docs = leg.prepare('SELECT * FROM documents WHERE company_id = ? ORDER BY id ASC').all(c.id);
      const notifs = leg.prepare('SELECT * FROM notifications_meta WHERE company_id = ?').all(c.id);

      const runMap = new Map();
      const docMap = new Map();

      cdb.exec('BEGIN');
      try {
        const insRun = cdb.prepare(
          'INSERT INTO sync_runs (portal, status, stage, started_at, finished_at, read_count, new_count, updated_count, unchanged_count, error_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        for (const r of runs) {
          const info = insRun.run(r.portal, r.status, r.stage, r.started_at, r.finished_at, r.read_count, r.new_count, r.updated_count, r.unchanged_count, r.error_text);
          runMap.set(r.id, Number(info.lastInsertRowid));
        }

        const insDoc = cdb.prepare(`
          INSERT INTO documents (
            portal, doc_type, unique_key, external_id, doc_no, doc_date,
            counterparty, status, payload_hash, payload_json,
            first_seen_at, last_checked_at, last_updated_at, last_sync_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const d of docs) {
          const mappedSync = d.last_sync_id ? (runMap.get(d.last_sync_id) || null) : null;
          const info = insDoc.run(
            d.portal, d.doc_type, d.unique_key, d.external_id, d.doc_no, d.doc_date,
            d.counterparty, d.status, d.payload_hash, d.payload_json,
            d.first_seen_at, d.last_checked_at, d.last_updated_at, mappedSync
          );
          docMap.set(d.id, Number(info.lastInsertRowid));
        }

        const histStmt = leg.prepare('SELECT * FROM document_history WHERE document_id = ? ORDER BY id ASC');
        const insHist = cdb.prepare(
          'INSERT INTO document_history (document_id, sync_id, change_type, old_payload, new_payload, changed_at) VALUES (?, ?, ?, ?, ?, ?)'
        );
        for (const [oldDocId, newDocId] of docMap.entries()) {
          for (const h of histStmt.all(oldDocId)) {
            insHist.run(newDocId, h.sync_id ? (runMap.get(h.sync_id) || null) : null, h.change_type, h.old_payload, h.new_payload, h.changed_at);
          }
        }

        const insNotif = cdb.prepare(
          'INSERT OR REPLACE INTO notifications_meta (portal, total_count, new_count, items_meta_json, updated_at) VALUES (?, ?, ?, ?, ?)'
        );
        for (const n of notifs) {
          insNotif.run(n.portal, n.total_count, n.new_count, n.items_meta_json, n.updated_at);
        }
        cdb.exec('COMMIT');
      } catch (e) {
        cdb.exec('ROLLBACK');
        throw e;
      }

      cdb.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      createBackupFile(ctx.dbPath, ctx.backupDir, c.voen);
    }

    if (maxId > 0) {
      regDb.prepare('INSERT OR REPLACE INTO sqlite_sequence (name, seq) VALUES (?, ?)').run('companies', maxId);
    }

    const oldErrors = leg.prepare('SELECT * FROM error_logs WHERE company_id IS NULL OR company_id != 1 ORDER BY id ASC').all();
    const insErr = regDb.prepare('INSERT INTO error_logs (company_id, portal, stage, message, created_at) VALUES (?, ?, ?, ?, ?)');
    for (const err of oldErrors) {
      insErr.run(err.company_id, err.portal, err.stage, err.message, err.created_at);
    }

    setSetting('migrated_v2', '1');
    console.log(`Miqrasiya tamamlandı: şirkətlər ${COMPANIES_DIR} altına ayrıldı.`);
  } finally {
    try { leg.close(); } catch (_) {}
  }

  // Archive legacy monolithic file so it is clear per-company DBs are active
  try {
    const archivedPath = path.join(DATA_ROOT, 'portal_monitor.legacy.db');
    if (!fs.existsSync(archivedPath)) {
      fs.renameSync(legacyPath, archivedPath);
      for (const suf of ['-wal', '-shm']) {
        if (fs.existsSync(legacyPath + suf)) {
          try { fs.unlinkSync(legacyPath + suf); } catch (_) {}
        }
      }
    }
  } catch (_) {}
}

migrateLegacyDbIfNeeded();

// ---------------- Companies

function listCompanies() {
  return regDb.prepare('SELECT * FROM companies ORDER BY id ASC').all().map((row) => getCompanyRow(row.id));
}

function listCompaniesWithStats() {
  return listCompanies().map((comp) => {
    const ctx = getCompanyCtx(comp.id);
    const rows = ctx.db.prepare('SELECT portal, COUNT(*) AS cnt FROM documents GROUP BY portal').all();
    const byPortal = { vergi: 0, emas: 0, isb: 0 };
    let docCount = 0;
    for (const r of rows) {
      docCount += r.cnt;
      if (byPortal[r.portal] !== undefined) byPortal[r.portal] += r.cnt;
    }
    let dbSizeBytes = 0;
    try { dbSizeBytes = fs.statSync(ctx.dbPath).size; } catch (_) {}
    let backupCount = 0;
    try { backupCount = fs.readdirSync(ctx.backupDir).filter((f) => f.endsWith('.db.gz')).length; } catch (_) {}
    return {
      ...comp,
      dbPath: ctx.dbPath,
      backupDir: ctx.backupDir,
      docCount,
      byPortal,
      dbSizeBytes,
      backupCount,
    };
  });
}

function addCompany(name, voen) {
  const cleanName = String(name || '').trim();
  const cleanVoen = String(voen || '').replace(/\D/g, '');
  if (!cleanName) throw new Error('Şirkət adı boş ola bilməz.');
  if (cleanVoen.length !== 10) throw new Error('VÖEN 10 rəqəmli olmalıdır.');

  const existing = regDb.prepare('SELECT * FROM companies WHERE voen = ?').get(cleanVoen);
  if (existing) throw new Error(`Bu VÖEN (${cleanVoen}) artıq bazada mövcuddur.`);

  const folderName = companyFolderName(cleanVoen, cleanName);
  const dbDir = path.join(COMPANIES_DIR, folderName);
  const info = regDb.prepare(
    'INSERT INTO companies (name, voen, folder_name, db_dir, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(cleanName, cleanVoen, folderName, dbDir, nowIso());

  const id = Number(info.lastInsertRowid);
  const ctx = getCompanyCtx(id);
  return ctx.company;
}

function updateCompany(id, name, voen) {
  const cleanName = String(name || '').trim();
  const cleanVoen = String(voen || '').replace(/\D/g, '');
  if (!cleanName || cleanVoen.length !== 10) throw new Error('Şirkət adı və 10 rəqəmli VÖEN düzgün daxil edilməlidir.');
  regDb.prepare('UPDATE companies SET name = ?, voen = ? WHERE id = ?').run(cleanName, cleanVoen, Number(id));
  return getCompanyRow(id);
}

function deleteCompany(companyId, { mode = 'delete_all', keepBackup = true } = {}) {
  const id = Number(companyId);
  const comp = getCompanyRow(id);
  if (!comp) throw new Error('Silinəcək şirkət tapılmadı.');

  const ctx = getCompanyCtx(id);
  let backupFile = null;
  if (keepBackup && fs.existsSync(ctx.dbPath)) {
    try { ctx.db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch (_) {}
    backupFile = createBackupFile(ctx.dbPath, GLOBAL_BACKUP_DIR, `deleted_${comp.voen}`).fileName;
  }

  if (mode === 'clear_docs') {
    ctx.db.exec('DELETE FROM document_history; DELETE FROM documents; DELETE FROM sync_runs; DELETE FROM notifications_meta;');
    ctx.db.exec('VACUUM;');
    return { ok: true, mode, company: comp, backupFile };
  }

  closeCompanyDb(id);
  if (fs.existsSync(comp.db_dir)) {
    fs.rmSync(comp.db_dir, { recursive: true, force: true });
  }
  regDb.prepare('DELETE FROM error_logs WHERE company_id = ?').run(id);
  regDb.prepare('DELETE FROM companies WHERE id = ?').run(id);
  return { ok: true, mode: 'delete_all', company: comp, backupFile };
}

// ---------------- Learned Flows & Logs

function listFlows(portal = null) {
  if (portal) {
    return regDb.prepare('SELECT * FROM learned_flows WHERE portal = ? ORDER BY doc_type, version DESC').all(portal);
  }
  return regDb.prepare('SELECT * FROM learned_flows ORDER BY portal, doc_type, version DESC').all();
}

function saveFlow({ portal, doc_type, title, steps }) {
  const maxRow = regDb.prepare('SELECT COALESCE(MAX(version), 0) AS v FROM learned_flows WHERE portal = ? AND doc_type = ?').get(portal, doc_type);
  const nextVer = (maxRow?.v || 0) + 1;
  const t = nowIso();
  regDb.prepare('UPDATE learned_flows SET is_active = 0 WHERE portal = ? AND doc_type = ?').run(portal, doc_type);
  const info = regDb.prepare(
    'INSERT INTO learned_flows (portal, doc_type, title, version, steps_json, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)'
  ).run(portal, doc_type, title || doc_type, nextVer, JSON.stringify(steps), t, t);
  return regDb.prepare('SELECT * FROM learned_flows WHERE id = ?').get(info.lastInsertRowid);
}

function deleteFlow(id) {
  regDb.prepare('DELETE FROM learned_flows WHERE id = ?').run(Number(id));
}

function logError(companyId, portal, stage, message) {
  regDb.prepare('INSERT INTO error_logs (company_id, portal, stage, message, created_at) VALUES (?, ?, ?, ?, ?)').run(
    companyId || null,
    portal,
    stage,
    String(message || ''),
    nowIso()
  );
}

// ---------------- Sync Runs & Documents (per-company isolated)

const syncCompanyMap = new Map();

function createSyncRun(companyId, portal, stage = 'Portala keçid edilir') {
  const ctx = getCompanyCtx(companyId);
  const info = ctx.db.prepare(
    'INSERT INTO sync_runs (portal, status, stage, started_at) VALUES (?, ?, ?, ?)'
  ).run(portal, 'running', stage, nowIso());
  const rowId = Number(info.lastInsertRowid);
  const token = `${ctx.company.id}:${rowId}`;
  syncCompanyMap.set(token, { companyId: ctx.company.id, rowId });
  return token;
}

function parseSyncToken(syncToken, fallbackCompanyId = null) {
  if (typeof syncToken === 'string' && syncToken.includes(':')) {
    const [cid, rid] = syncToken.split(':');
    return { companyId: Number(cid), rowId: Number(rid) };
  }
  const mapped = syncCompanyMap.get(syncToken);
  if (mapped) return mapped;
  return { companyId: Number(fallbackCompanyId || 0), rowId: Number(syncToken || 0) };
}

function updateSyncRun(syncToken, patch, companyId = null) {
  const ref = parseSyncToken(syncToken, companyId);
  if (!ref.companyId || !ref.rowId) return;
  const ctx = getCompanyCtx(ref.companyId);
  const fields = [];
  const vals = [];
  for (const [k, v] of Object.entries(patch)) {
    fields.push(`${k} = ?`);
    vals.push(v);
  }
  if (!fields.length) return;
  vals.push(ref.rowId);
  ctx.db.prepare(`UPDATE sync_runs SET ${fields.join(', ')} WHERE id = ?`).run(...vals);
}

/**
 * Deduplicated upsert with SHA-256 hash comparison and history tracking.
 */
function upsertDocuments(companyId, portal, docType, records, syncToken = null) {
  const ctx = getCompanyCtx(companyId);
  const cdb = ctx.db;
  const syncRef = syncToken ? parseSyncToken(syncToken, companyId).rowId : null;
  const t = nowIso();
  let newCount = 0;
  let updatedCount = 0;
  let unchangedCount = 0;

  const findStmt = cdb.prepare(
    'SELECT id, payload_hash, payload_json FROM documents WHERE portal = ? AND doc_type = ? AND unique_key = ?'
  );
  const insertStmt = cdb.prepare(`
    INSERT INTO documents (
      portal, doc_type, unique_key, external_id, doc_no, doc_date,
      counterparty, status, payload_hash, payload_json,
      first_seen_at, last_checked_at, last_updated_at, last_sync_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const updateStmt = cdb.prepare(`
    UPDATE documents SET
      doc_no = ?, doc_date = ?, counterparty = ?, status = ?,
      payload_hash = ?, payload_json = ?, last_checked_at = ?, last_updated_at = ?, last_sync_id = ?
    WHERE id = ?
  `);
  const touchStmt = cdb.prepare('UPDATE documents SET last_checked_at = ?, last_sync_id = ? WHERE id = ?');
  const histStmt = cdb.prepare(
    'INSERT INTO document_history (document_id, sync_id, change_type, old_payload, new_payload, changed_at) VALUES (?, ?, ?, ?, ?, ?)'
  );

  const deduped = new Map();
  for (const rec of records) {
    const extId = String(rec.external_id || '').trim();
    const docNo = String(rec.doc_no || '').trim();
    const docDate = String(rec.doc_date || '').trim();
    const cp = String(rec.counterparty || '').trim();
    const uniqueKey = extId || sha256({ docNo, docDate, cp, row: rec.raw }).slice(0, 24);
    deduped.set(uniqueKey, {
      uniqueKey,
      extId,
      docNo,
      docDate,
      cp,
      status: String(rec.status || '').trim(),
      payload: rec.raw || rec,
    });
  }

  cdb.exec('BEGIN');
  try {
    for (const item of deduped.values()) {
      const hash = sha256(item.payload);
      const payloadStr = JSON.stringify(item.payload);
      const existing = findStmt.get(portal, docType, item.uniqueKey);
      if (!existing) {
        const info = insertStmt.run(
          portal, docType, item.uniqueKey, item.extId, item.docNo, item.docDate,
          item.cp, item.status, hash, payloadStr, t, t, t, syncRef
        );
        histStmt.run(Number(info.lastInsertRowid), syncRef, 'created', null, payloadStr, t);
        newCount++;
      } else if (existing.payload_hash !== hash) {
        updateStmt.run(
          item.docNo, item.docDate, item.cp, item.status, hash, payloadStr, t, t, syncRef, existing.id
        );
        histStmt.run(existing.id, syncRef, 'updated', existing.payload_json, payloadStr, t);
        updatedCount++;
      } else {
        touchStmt.run(t, syncRef, existing.id);
        unchangedCount++;
      }
    }
    cdb.exec('COMMIT');
  } catch (err) {
    cdb.exec('ROLLBACK');
    throw err;
  }

  return {
    read_count: records.length,
    unique_in_batch: deduped.size,
    duplicate_skipped: Math.max(0, records.length - deduped.size),
    new_count: newCount,
    updated_count: updatedCount,
    unchanged_count: unchangedCount,
  };
}

function getDashboard(companyId) {
  if (!companyId || !getCompanyRow(companyId)) {
    return { docCounts: [], notifs: [], lastRuns: [], errors: [] };
  }
  const ctx = getCompanyCtx(companyId);
  const docCounts = ctx.db.prepare(`
    SELECT portal, doc_type, COUNT(*) AS cnt, MAX(last_updated_at) AS last_updated
    FROM documents
    GROUP BY portal, doc_type
  `).all();
  const notifs = ctx.db.prepare('SELECT portal, total_count, new_count, updated_at FROM notifications_meta').all();
  const lastRuns = ctx.db.prepare('SELECT * FROM sync_runs ORDER BY id DESC LIMIT 20').all();
  const errors = regDb.prepare('SELECT * FROM error_logs WHERE company_id = ? OR company_id IS NULL ORDER BY id DESC LIMIT 20').all(Number(companyId));
  return { docCounts, notifs, lastRuns, errors };
}

function listDocuments(companyId, portal = null, docType = null, limit = 2000) {
  if (!companyId || !getCompanyRow(companyId)) return [];
  const ctx = getCompanyCtx(companyId);
  let sql = 'SELECT * FROM documents WHERE 1=1';
  const params = [];
  if (portal) { sql += ' AND portal = ?'; params.push(portal); }
  if (docType) { sql += ' AND doc_type = ?'; params.push(docType); }
  sql += ' ORDER BY id DESC LIMIT ?';
  params.push(limit);
  return ctx.db.prepare(sql).all(...params);
}

function getDocumentById(companyId, docId) {
  if (!companyId || !docId || !getCompanyRow(companyId)) return null;
  const ctx = getCompanyCtx(companyId);
  return ctx.db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(docId)) || null;
}

function getInvoiceAnalysisContext(companyId, portal = 'vergi') {
  if (!companyId || !getCompanyRow(companyId)) {
    return {
      totalInDb: 0,
      totalByDir: { gelen_qaime: 0, geden_qaime: 0 },
      lastByDir: { gelen_qaime: null, geden_qaime: null },
      overallLast: null,
      knownByDirKey: new Map(),
      knownByKey: new Map(),
    };
  }
  const ctx = getCompanyCtx(companyId);
  const rows = ctx.db.prepare(`
    SELECT
      id, doc_type, unique_key, external_id, doc_no, doc_date, counterparty, status,
      json_extract(payload_json, '$.fullInvoice') AS full_invoice,
      json_extract(payload_json, '$.amount') AS amount,
      json_extract(payload_json, '$.type') AS inv_type
    FROM documents
    WHERE portal = ? AND doc_type IN ('gelen_qaime', 'geden_qaime')
  `).all(portal);

  const knownByDirKey = new Map();
  const knownByKey = new Map();
  const totalByDir = { gelen_qaime: 0, geden_qaime: 0 };
  const lastByDir = { gelen_qaime: null, geden_qaime: null };

  const isBetterLatest = (cand, cur) => {
    const cIso = /^\d{4}-\d{2}-\d{2}/.test(cand.doc_date || '') ? cand.doc_date : '';
    const rIso = cur && /^\d{4}-\d{2}-\d{2}/.test(cur.doc_date || '') ? cur.doc_date : '';
    if (!cur) return true;
    if (cIso !== rIso) return cIso > rIso;
    return cand.id > cur.id;
  };

  for (const r of rows) {
    const item = {
      id: r.id,
      doc_type: r.doc_type,
      unique_key: String(r.unique_key || ''),
      external_id: String(r.external_id || ''),
      doc_no: String(r.doc_no || ''),
      doc_date: String(r.doc_date || ''),
      counterparty: String(r.counterparty || ''),
      status: String(r.status || ''),
      hasFull: Boolean(r.full_invoice),
      amount: r.amount != null ? Number(r.amount) : null,
      invType: r.inv_type ? String(r.inv_type) : '',
    };
    if (item.doc_type === 'gelen_qaime' || item.doc_type === 'geden_qaime') {
      totalByDir[item.doc_type]++;
      if (isBetterLatest(item, lastByDir[item.doc_type])) lastByDir[item.doc_type] = item;
    }
    if (item.unique_key) {
      knownByDirKey.set(`${item.doc_type}:${item.unique_key}`, item);
      if (!knownByKey.has(item.unique_key)) knownByKey.set(item.unique_key, item);
    }
    if (item.external_id && item.external_id !== item.unique_key) {
      knownByDirKey.set(`${item.doc_type}:${item.external_id}`, item);
      if (!knownByKey.has(item.external_id)) knownByKey.set(item.external_id, item);
    }
  }

  let overallLast = null;
  for (const cand of [lastByDir.gelen_qaime, lastByDir.geden_qaime]) {
    if (cand && isBetterLatest(cand, overallLast)) overallLast = cand;
  }

  return {
    totalInDb: rows.length,
    totalByDir,
    lastByDir,
    overallLast,
    knownByDirKey,
    knownByKey,
  };
}

function getDocumentHistory(docId, companyId = null) {
  let cid = Number(companyId || 0);
  if (!cid) cid = listCompanies()[0]?.id || 0;
  if (!cid || !getCompanyRow(cid)) return [];
  const ctx = getCompanyCtx(cid);
  return ctx.db.prepare('SELECT * FROM document_history WHERE document_id = ? ORDER BY id DESC').all(Number(docId));
}

function createBackup(extraDir = null, companyId = null) {
  let cid = Number(companyId || 0);
  if (cid && getCompanyRow(cid)) {
    const ctx = getCompanyCtx(cid);
    ctx.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    return createBackupFile(ctx.dbPath, ctx.backupDir, ctx.company.voen, extraDir);
  }
  regDb.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  return createBackupFile(REGISTRY_DB_PATH, GLOBAL_BACKUP_DIR, 'registry', extraDir);
}

function listBackups(companyId = null) {
  const dirs = [];
  if (companyId && getCompanyRow(companyId)) {
    const ctx = getCompanyCtx(companyId);
    dirs.push({ dir: ctx.backupDir, scope: ctx.company.name });
  } else {
    dirs.push({ dir: GLOBAL_BACKUP_DIR, scope: 'Ümumi' });
  }
  const out = [];
  for (const { dir, scope } of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.db.gz')) continue;
      const st = fs.statSync(path.join(dir, f));
      out.push({ fileName: f, scope, sizeBytes: st.size, mtime: st.mtime.toISOString() });
    }
  }
  return out.sort((a, b) => b.mtime.localeCompare(a.mtime));
}

module.exports = {
  DATA_ROOT,
  COMPANIES_DIR,
  DRIVE_LABEL,
  DB_PATH: REGISTRY_DB_PATH,
  BACKUP_DIR: GLOBAL_BACKUP_DIR,
  listCompanies,
  listCompaniesWithStats,
  addCompany,
  updateCompany,
  deleteCompany,
  closeCompanyDb,
  getCompanyRow,
  listFlows,
  saveFlow,
  deleteFlow,
  createSyncRun,
  updateSyncRun,
  logError,
  upsertDocuments,
  getDashboard,
  listDocuments,
  getDocumentById,
  getInvoiceAnalysisContext,
  getDocumentHistory,
  getSetting,
  setSetting,
  createBackup,
  listBackups,
};
