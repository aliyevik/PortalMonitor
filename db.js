const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const zlib = require('zlib');
const { DatabaseSync } = require('node:sqlite');

const ROOT = __dirname;
const DB_PATH = path.join(ROOT, 'baza', 'portal_monitor.db');
const BACKUP_DIR = path.join(ROOT, 'backup');
const KEEP_BACKUPS = 40;

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS companies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    voen TEXT NOT NULL UNIQUE,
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

  CREATE TABLE IF NOT EXISTS sync_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL REFERENCES companies(id),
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
    company_id INTEGER NOT NULL REFERENCES companies(id),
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
    UNIQUE(company_id, portal, doc_type, unique_key)
  );

  CREATE TABLE IF NOT EXISTS document_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    document_id INTEGER NOT NULL REFERENCES documents(id),
    sync_id INTEGER,
    change_type TEXT NOT NULL,
    old_payload TEXT,
    new_payload TEXT NOT NULL,
    changed_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS notifications_meta (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL REFERENCES companies(id),
    portal TEXT NOT NULL,
    total_count INTEGER NOT NULL DEFAULT 0,
    new_count INTEGER NOT NULL DEFAULT 0,
    items_meta_json TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL,
    UNIQUE(company_id, portal)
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

// Seed default company if none exists
const compCount = db.prepare('SELECT COUNT(*) AS c FROM companies').get().c;
if (compCount === 0) {
  db.prepare('INSERT INTO companies (name, voen, created_at) VALUES (?, ?, ?)').run(
    'Nümunə Şirkət MMC',
    '1400000000',
    nowIso()
  );
}

function listCompanies() {
  return db.prepare('SELECT * FROM companies ORDER BY id ASC').all();
}

function addCompany(name, voen) {
  const cleanName = String(name || '').trim();
  const cleanVoen = String(voen || '').replace(/\D/g, '');
  if (!cleanName) throw new Error('Şirkət adı boş ola bilməz.');
  if (cleanVoen.length !== 10) throw new Error('VÖEN 10 rəqəmli olmalıdır.');
  const info = db.prepare('INSERT INTO companies (name, voen, created_at) VALUES (?, ?, ?)').run(cleanName, cleanVoen, nowIso());
  return db.prepare('SELECT * FROM companies WHERE id = ?').get(info.lastInsertRowid);
}

function updateCompany(id, name, voen) {
  const cleanName = String(name || '').trim();
  const cleanVoen = String(voen || '').replace(/\D/g, '');
  if (!cleanName || cleanVoen.length !== 10) throw new Error('Şirkət adı və 10 rəqəmli VÖEN düzgün daxil edilməlidir.');
  db.prepare('UPDATE companies SET name = ?, voen = ? WHERE id = ?').run(cleanName, cleanVoen, id);
  return db.prepare('SELECT * FROM companies WHERE id = ?').get(id);
}

function listFlows(portal = null) {
  if (portal) {
    return db.prepare('SELECT * FROM learned_flows WHERE portal = ? ORDER BY doc_type, version DESC').all(portal);
  }
  return db.prepare('SELECT * FROM learned_flows ORDER BY portal, doc_type, version DESC').all();
}

function saveFlow({ portal, doc_type, title, steps }) {
  const maxRow = db.prepare('SELECT COALESCE(MAX(version), 0) AS v FROM learned_flows WHERE portal = ? AND doc_type = ?').get(portal, doc_type);
  const nextVer = (maxRow?.v || 0) + 1;
  const t = nowIso();
  db.prepare('UPDATE learned_flows SET is_active = 0 WHERE portal = ? AND doc_type = ?').run(portal, doc_type);
  const info = db.prepare(
    'INSERT INTO learned_flows (portal, doc_type, title, version, steps_json, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)'
  ).run(portal, doc_type, title || doc_type, nextVer, JSON.stringify(steps), t, t);
  return db.prepare('SELECT * FROM learned_flows WHERE id = ?').get(info.lastInsertRowid);
}

function deleteFlow(id) {
  db.prepare('DELETE FROM learned_flows WHERE id = ?').run(id);
}

function createSyncRun(companyId, portal, stage = 'Portala keçid edilir') {
  const info = db.prepare(
    'INSERT INTO sync_runs (company_id, portal, status, stage, started_at) VALUES (?, ?, ?, ?, ?)'
  ).run(companyId, portal, 'running', stage, nowIso());
  return info.lastInsertRowid;
}

function updateSyncRun(id, patch) {
  const fields = [];
  const vals = [];
  for (const [k, v] of Object.entries(patch)) {
    fields.push(`${k} = ?`);
    vals.push(v);
  }
  if (!fields.length) return;
  vals.push(id);
  db.prepare(`UPDATE sync_runs SET ${fields.join(', ')} WHERE id = ?`).run(...vals);
}

function logError(companyId, portal, stage, message) {
  db.prepare('INSERT INTO error_logs (company_id, portal, stage, message, created_at) VALUES (?, ?, ?, ?, ?)').run(
    companyId || null,
    portal,
    stage,
    String(message || ''),
    nowIso()
  );
}

/**
 * Deduplicated upsert with SHA-256 hash comparison and history tracking.
 */
function upsertDocuments(companyId, portal, docType, records, syncId = null) {
  const t = nowIso();
  let newCount = 0;
  let updatedCount = 0;
  let unchangedCount = 0;

  const findStmt = db.prepare(
    'SELECT id, payload_hash, payload_json FROM documents WHERE company_id = ? AND portal = ? AND doc_type = ? AND unique_key = ?'
  );
  const insertStmt = db.prepare(`
    INSERT INTO documents (
      company_id, portal, doc_type, unique_key, external_id, doc_no, doc_date,
      counterparty, status, payload_hash, payload_json,
      first_seen_at, last_checked_at, last_updated_at, last_sync_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const updateStmt = db.prepare(`
    UPDATE documents SET
      doc_no = ?, doc_date = ?, counterparty = ?, status = ?,
      payload_hash = ?, payload_json = ?, last_checked_at = ?, last_updated_at = ?, last_sync_id = ?
    WHERE id = ?
  `);
  const touchStmt = db.prepare('UPDATE documents SET last_checked_at = ?, last_sync_id = ? WHERE id = ?');
  const histStmt = db.prepare(
    'INSERT INTO document_history (document_id, sync_id, change_type, old_payload, new_payload, changed_at) VALUES (?, ?, ?, ?, ?, ?)'
  );

  // Deduplicate within the same batch first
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

  db.exec('BEGIN');
  try {
    for (const item of deduped.values()) {
      const hash = sha256(item.payload);
      const payloadStr = JSON.stringify(item.payload);
      const existing = findStmt.get(companyId, portal, docType, item.uniqueKey);
      if (!existing) {
        const info = insertStmt.run(
          companyId, portal, docType, item.uniqueKey, item.extId, item.docNo, item.docDate,
          item.cp, item.status, hash, payloadStr, t, t, t, syncId
        );
        histStmt.run(info.lastInsertRowid, syncId, 'created', null, payloadStr, t);
        newCount++;
      } else if (existing.payload_hash !== hash) {
        updateStmt.run(
          item.docNo, item.docDate, item.cp, item.status, hash, payloadStr, t, t, syncId, existing.id
        );
        histStmt.run(existing.id, syncId, 'updated', existing.payload_json, payloadStr, t);
        updatedCount++;
      } else {
        touchStmt.run(t, syncId, existing.id);
        unchangedCount++;
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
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
  const docCounts = db.prepare(`
    SELECT portal, doc_type, COUNT(*) AS cnt, MAX(last_updated_at) AS last_updated
    FROM documents
    WHERE company_id = ?
    GROUP BY portal, doc_type
  `).all(companyId);

  const notifs = db.prepare('SELECT portal, total_count, new_count, updated_at FROM notifications_meta WHERE company_id = ?').all(companyId);
  const lastRuns = db.prepare(`
    SELECT * FROM sync_runs WHERE company_id = ? ORDER BY id DESC LIMIT 20
  `).all(companyId);
  const errors = db.prepare(`
    SELECT * FROM error_logs WHERE company_id = ? OR company_id IS NULL ORDER BY id DESC LIMIT 20
  `).all(companyId);

  return { docCounts, notifs, lastRuns, errors };
}

function listDocuments(companyId, portal = null, docType = null, limit = 2000) {
  let sql = 'SELECT * FROM documents WHERE company_id = ?';
  const params = [companyId];
  if (portal) { sql += ' AND portal = ?'; params.push(portal); }
  if (docType) { sql += ' AND doc_type = ?'; params.push(docType); }
  sql += ' ORDER BY id DESC LIMIT ?';
  params.push(limit);
  return db.prepare(sql).all(...params);
}

function getDocumentHistory(docId) {
  return db.prepare('SELECT * FROM document_history WHERE document_id = ? ORDER BY id DESC').all(docId);
}

function getSetting(key, fallback = '') {
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return r ? r.value : fallback;
}

function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value ?? ''));
}

function createBackup(extraDir = null) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const name = `portal_monitor_${stamp}.db.gz`;
  // Flush WAL cleanly before snapshot
  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  const raw = fs.readFileSync(DB_PATH);
  const gz = zlib.gzipSync(raw);
  const outPath = path.join(BACKUP_DIR, name);
  fs.writeFileSync(outPath, gz);

  // Rotate old backups
  const files = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.db.gz')).sort();
  while (files.length > KEEP_BACKUPS) {
    const oldest = files.shift();
    try { fs.unlinkSync(path.join(BACKUP_DIR, oldest)); } catch (_) {}
  }

  const targetExtra = extraDir || getSetting('extra_backup_dir', '');
  let extraPath = '';
  if (targetExtra && fs.existsSync(targetExtra)) {
    extraPath = path.join(targetExtra, name);
    fs.writeFileSync(extraPath, gz);
  }
  return { fileName: name, path: outPath, extraPath, sizeBytes: gz.length };
}

function listBackups() {
  return fs.readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith('.db.gz'))
    .sort()
    .reverse()
    .map((f) => {
      const st = fs.statSync(path.join(BACKUP_DIR, f));
      return { fileName: f, sizeBytes: st.size, mtime: st.mtime.toISOString() };
    });
}

module.exports = {
  DB_PATH,
  BACKUP_DIR,
  listCompanies,
  addCompany,
  updateCompany,
  listFlows,
  saveFlow,
  deleteFlow,
  createSyncRun,
  updateSyncRun,
  logError,
  upsertDocuments,
  getDashboard,
  listDocuments,
  getDocumentHistory,
  getSetting,
  setSetting,
  createBackup,
  listBackups,
};
