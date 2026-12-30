const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const zlib = require('zlib');
const { DatabaseSync } = require('node:sqlite');
const storagePaths = require('./storagePaths');
const { getIsbUninsuredSummary } = require('./public/invoiceFields');

const KEEP_BACKUPS = 40;
const DATA_ROOT = storagePaths.getRootDataDir();
const COMPANIES_DIR = path.join(DATA_ROOT, 'shirketler');
const REGISTRY_DB_PATH = path.join(DATA_ROOT, 'registry.db');
const GLOBAL_BACKUP_DIR = path.join(DATA_ROOT, 'backup_global');
const DRIVE_LABEL = path.parse(DATA_ROOT).root || DATA_ROOT;

fs.mkdirSync(DATA_ROOT, { recursive: true });
fs.mkdirSync(COMPANIES_DIR, { recursive: true });
fs.mkdirSync(GLOBAL_BACKUP_DIR, { recursive: true });

function safeVacuumSnapshot(srcDbPath, dstDbPath) {
  if (!fs.existsSync(srcDbPath) || fs.existsSync(dstDbPath)) return false;
  fs.mkdirSync(path.dirname(dstDbPath), { recursive: true });
  let sdb = null;
  try {
    sdb = new DatabaseSync(srcDbPath, { readOnly: true });
    const escPath = dstDbPath.replace(/'/g, "''");
    sdb.exec(`VACUUM INTO '${escPath}'`);
    return true;
  } catch (_) {
    try {
      fs.copyFileSync(srcDbPath, dstDbPath);
      return true;
    } catch (__) {
      return false;
    }
  } finally {
    try { sdb?.close(); } catch (_) {}
  }
}

function copyGzFilesIfMissing(srcDir, dstDir) {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(dstDir, { recursive: true });
  for (const name of fs.readdirSync(srcDir)) {
    if (!name.endsWith('.db.gz')) continue;
    const dst = path.join(dstDir, name);
    if (!fs.existsSync(dst)) {
      try { fs.copyFileSync(path.join(srcDir, name), dst); } catch (_) {}
    }
  }
}

/**
 * One-time lossless migration from pre-v2 D:\PortalMonitor\baza into D:\PortalMonitorData
 * so existing 777+ invoices and settings carry over cleanly into v2.0.
 */
function migrateV1FolderIfNeeded() {
  if (process.env.PM_DATA_DIR) return;
  if (fs.existsSync(REGISTRY_DB_PATH)) return;

  const candidates = [
    path.join(__dirname, 'baza'),
    'D:\\PortalMonitor\\baza',
    'C:\\PortalMonitor\\baza',
  ].filter((p, idx, arr) => arr.indexOf(p) === idx && path.resolve(p) !== path.resolve(DATA_ROOT));

  const oldRoot = candidates.find((p) => fs.existsSync(path.join(p, 'registry.db')));
  if (!oldRoot) return;

  const oldReg = path.join(oldRoot, 'registry.db');
  if (!safeVacuumSnapshot(oldReg, REGISTRY_DB_PATH)) return;

  const oldParent = path.dirname(oldRoot);
  copyGzFilesIfMissing(path.join(oldParent, 'backup'), GLOBAL_BACKUP_DIR);

  let tmpReg = null;
  try {
    tmpReg = new DatabaseSync(REGISTRY_DB_PATH);
    const comps = tmpReg.prepare('SELECT * FROM companies').all();
    for (const c of comps) {
      const folderName = c.folder_name || `${c.voen}_${storagePaths.sanitizeName(c.name)}`;
      const paths = storagePaths.ensureCompanyFolders(c.voen, c.name, folderName);
      const oldCompDir = c.db_dir && fs.existsSync(c.db_dir)
        ? c.db_dir
        : path.join(oldRoot, 'shirketler', folderName);
      const oldDbFile = path.join(oldCompDir, 'baza.db');
      if (fs.existsSync(oldDbFile) && !fs.existsSync(paths.dbPath)) {
        safeVacuumSnapshot(oldDbFile, paths.dbPath);
      }
      copyGzFilesIfMissing(path.join(oldCompDir, 'backup'), paths.backupDir);
      tmpReg.prepare('UPDATE companies SET folder_name = ?, db_dir = ? WHERE id = ?')
        .run(paths.folderName, paths.companyDir, c.id);
    }
  } catch (_) {
  } finally {
    try { tmpReg?.close(); } catch (_) {}
  }
}

migrateV1FolderIfNeeded();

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

  CREATE TABLE IF NOT EXISTS custom_modules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    portal TEXT NOT NULL,
    doc_type TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT '📄',
    supports_period INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );
`);

const COMPANY_EXTRA_COLS = [
  ['asan_phone_enc', "TEXT NOT NULL DEFAULT ''"],
  ['asan_user_id_enc', "TEXT NOT NULL DEFAULT ''"],
  ['sync_portals_json', 'TEXT NOT NULL DEFAULT \'{"vergi":true,"emas":true,"isb":false}\''],
  ['last_sync_at', "TEXT NOT NULL DEFAULT ''"],
  ['last_sync_summary', "TEXT NOT NULL DEFAULT ''"],
  ['is_draft', 'INTEGER NOT NULL DEFAULT 0'],
];
const existingCompanyCols = new Set(regDb.prepare('PRAGMA table_info(companies)').all().map((r) => r.name));
for (const [col, def] of COMPANY_EXTRA_COLS) {
  if (!existingCompanyCols.has(col)) {
    regDb.exec(`ALTER TABLE companies ADD COLUMN ${col} ${def}`);
  }
}

function getCredCipherKey() {
  const raw = process.env.PM_CRED_KEY || `${os.homedir()}|${os.hostname()}|PortalMonitor-Local-V3`;
  return crypto.createHash('sha256').update(String(raw)).digest();
}

function encryptSecret(plain) {
  const text = String(plain || '').trim();
  if (!text) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getCredCipherKey(), iv);
  const enc = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v3:${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

function decryptSecret(token) {
  const raw = String(token || '').trim();
  if (!raw) return '';
  if (!raw.startsWith('v3:')) return raw;
  try {
    const [, ivHex, tagHex, ctHex] = raw.split(':');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getCredCipherKey(), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(ctHex, 'hex')), decipher.final()]).toString('utf8');
  } catch (_) {
    return '';
  }
}

function normalizeSyncPortals(raw) {
  try {
    const p = typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {});
    return {
      vergi: p.vergi !== false,
      emas: p.emas !== false,
      isb: Boolean(p.isb),
      gomruk: Boolean(p.gomruk),
    };
  } catch (_) {
    return { vergi: true, emas: true, isb: false, gomruk: false };
  }
}

function nowIso() {
  return new Date().toISOString();
}

function sha256(obj) {
  return crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex');
}

function companyFolderName(voen, name) {
  const cleanVoen = String(voen || '').replace(/\D/g, '') || '0000000000';
  return `${cleanVoen}_${storagePaths.sanitizeName(name)}`;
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

function getAppConfig() {
  return storagePaths.readConfig(DATA_ROOT);
}

function saveAppConfig(patch = {}) {
  return storagePaths.writeConfig(patch, DATA_ROOT);
}

function isPendingVoen(voen) {
  return /^PENDING_/i.test(String(voen || '').trim());
}

function getCompanyRow(companyId) {
  const row = regDb.prepare('SELECT * FROM companies WHERE id = ?').get(Number(companyId));
  if (!row) return null;
  const folderName = row.folder_name || companyFolderName(row.voen, row.name);
  const paths = storagePaths.ensureCompanyFolders(row.voen, row.name, folderName);
  if (row.folder_name !== paths.folderName || row.db_dir !== paths.companyDir) {
    regDb.prepare('UPDATE companies SET folder_name = ?, db_dir = ? WHERE id = ?')
      .run(paths.folderName, paths.companyDir, row.id);
  }
  const { asan_phone_enc: phoneEnc, asan_user_id_enc: uidEnc, sync_portals_json: portalsRaw, ...cleanRow } = row;
  const asanPhone = decryptSecret(phoneEnc);
  const asanUserId = decryptSecret(uidEnc);
  const syncPortals = normalizeSyncPortals(portalsRaw);
  const normDigits = asanPhone.replace(/\D/g, '').slice(-9);
  const cleanUid = asanUserId.trim();
  const sessionKey = (normDigits && cleanUid)
    ? `asan_${row.id}_${sha256({ id: row.id, p: normDigits, u: cleanUid }).slice(0, 8)}`
    : `comp_${row.id}`;

  return {
    ...cleanRow,
    folder_name: paths.folderName,
    db_dir: paths.companyDir,
    isPendingVoen: isPendingVoen(row.voen),
    isDraft: Boolean(row.is_draft),
    asanPhone,
    asanUserId,
    hasAsanCreds: Boolean(normDigits && cleanUid),
    syncPortals,
    sessionKey,
    lastSyncAt: row.last_sync_at || '',
    lastSyncSummary: row.last_sync_summary || '',
    vergiDir: paths.vergiDir,
    vergiInbox: paths.vergiInbox,
    vergiOutbox: paths.vergiOutbox,
    vergiEvezlesen: paths.vergiEvezlesen,
    emasDir: paths.emasDir,
    emasContracts: paths.emasContracts,
    emasChanges: paths.emasChanges,
    emasTerminations: paths.emasTerminations,
    isbDir: paths.isbDir,
    gomrukDir: paths.gomrukDir,
    gomrukDeclarations: paths.gomrukDeclarations,
    backupDir: paths.backupDir,
  };
}

function getCompanyCtx(companyId) {
  const id = Number(companyId);
  if (!id) throw new Error('Şirkət seçilməyib.');
  const cached = openCompanyDbs.get(id);
  if (cached) return cached;

  const comp = getCompanyRow(id);
  if (!comp) throw new Error('Şirkət bazası tapılmadı.');

  const paths = storagePaths.ensureCompanyFolders(comp.voen, comp.name, comp.folder_name);
  const cdb = new DatabaseSync(paths.dbPath);
  initCompanySchema(cdb);
  const entry = {
    company: comp,
    db: cdb,
    dbDir: paths.companyDir,
    dbPath: paths.dbPath,
    backupDir: paths.backupDir,
    paths,
  };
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

function closeAllDbs() {
  for (const id of [...openCompanyDbs.keys()]) {
    closeCompanyDb(id);
  }
  try { regDb.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch (_) {}
  try { regDb.close(); } catch (_) {}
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

function ensureDailyBackup(companyId) {
  const id = Number(companyId || 0);
  if (!id || !getCompanyRow(id)) return null;
  const today = new Date().toISOString().slice(0, 10);
  const key = `daily_backup_${id}`;
  if (getSetting(key, '') === today) return null;
  const ctx = getCompanyCtx(id);
  if (!fs.existsSync(ctx.dbPath)) return null;
  try { ctx.db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch (_) {}
  const res = createBackupFile(ctx.dbPath, ctx.backupDir, `${ctx.company.voen}_pre_daily`);
  setSetting(key, today);
  return res;
}

function savePortalSnapshotFile(companyId, portal, docType, fileStem, dataObj) {
  const id = Number(companyId || 0);
  if (!id || !getCompanyRow(id)) return '';
  const ctx = getCompanyCtx(id);
  let targetDir = ctx.paths.vergiDir;
  if (portal === 'vergi') {
    if (docType === 'gelen_qaime') targetDir = ctx.paths.vergiInbox;
    else if (docType === 'geden_qaime') targetDir = ctx.paths.vergiOutbox;
    else if (docType === 'vergi_evezlesen') targetDir = ctx.paths.vergiEvezlesen;
    else targetDir = ctx.paths.vergiDir;
  } else if (portal === 'emas') {
    if (docType === 'emas_muqavile') targetDir = ctx.paths.emasContracts;
    else if (docType === 'emas_deyisiklik') targetDir = ctx.paths.emasChanges;
    else if (docType === 'emas_xitam') targetDir = ctx.paths.emasTerminations;
    else targetDir = ctx.paths.emasDir;
  } else if (portal === 'isb') {
    targetDir = ctx.paths.isbDir;
  } else if (portal === 'gomruk') {
    targetDir = docType === 'gomruk_beyanname' ? ctx.paths.gomrukDeclarations : ctx.paths.gomrukDir;
  }
  fs.mkdirSync(targetDir, { recursive: true });
  const safeStem = String(fileStem || 'doc').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80) || 'doc';
  const outPath = path.join(targetDir, `${safeStem}.json`);
  fs.writeFileSync(outPath, JSON.stringify(dataObj, null, 2));
  return outPath;
}

function restoreBackup(companyId, fileName) {
  const id = Number(companyId || 0);
  const safeName = path.basename(String(fileName || ''));
  if (!id || !safeName || !safeName.endsWith('.db.gz')) {
    throw new Error('Düzgün backup faylı seçilməyib.');
  }
  const comp = getCompanyRow(id);
  if (!comp) throw new Error('Şirkət tapılmadı.');

  const candComp = path.join(comp.backupDir, safeName);
  const candGlobal = path.join(GLOBAL_BACKUP_DIR, safeName);
  const srcGz = fs.existsSync(candComp) ? candComp : (fs.existsSync(candGlobal) ? candGlobal : '');
  if (!srcGz) throw new Error(`Backup faylı tapılmadı: ${safeName}`);

  const rawBuf = zlib.gunzipSync(fs.readFileSync(srcGz));
  if (rawBuf.slice(0, 15).toString('ascii') !== 'SQLite format 3') {
    throw new Error('Seçilən fayl etibarlı SQLite bazası deyil.');
  }

  const ctx = getCompanyCtx(id);
  if (fs.existsSync(ctx.dbPath)) {
    try { ctx.db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch (_) {}
    createBackupFile(ctx.dbPath, GLOBAL_BACKUP_DIR, `pre_restore_${comp.voen}`);
  }
  closeCompanyDb(id);

  for (const suf of ['-wal', '-shm']) {
    if (fs.existsSync(ctx.dbPath + suf)) {
      try { fs.unlinkSync(ctx.dbPath + suf); } catch (_) {}
    }
  }
  fs.writeFileSync(ctx.dbPath, rawBuf);
  getCompanyCtx(id);
  return { ok: true, fileName: safeName, dbPath: ctx.dbPath };
}

/**
 * One-time lossless migration from legacy single portal_monitor.db to per-company folders.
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
      if (String(c.voen) === '1400000000') continue;
      if (c.id > maxId) maxId = c.id;

      const folderName = companyFolderName(c.voen, c.name);
      const paths = storagePaths.ensureCompanyFolders(c.voen, c.name, folderName);
      regDb.prepare(
        'INSERT OR IGNORE INTO companies (id, name, voen, folder_name, db_dir, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(c.id, c.name, c.voen, paths.folderName, paths.companyDir, c.created_at);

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
  } finally {
    try { leg.close(); } catch (_) {}
  }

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

function listCompanies(opts = {}) {
  const sql = opts.includeDrafts
    ? 'SELECT * FROM companies ORDER BY id ASC'
    : 'SELECT * FROM companies WHERE COALESCE(is_draft, 0) = 0 ORDER BY id ASC';
  return regDb.prepare(sql).all().map((row) => getCompanyRow(row.id));
}

function listCompaniesWithStats(opts = {}) {
  return listCompanies(opts).map((comp) => {
    const ctx = getCompanyCtx(comp.id);
    const rows = ctx.db.prepare('SELECT portal, COUNT(*) AS cnt FROM documents GROUP BY portal').all();
    const byPortal = { vergi: 0, emas: 0, isb: 0, gomruk: 0 };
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

function normalizeEntityId(rawId) {
  const s = String(rawId || '').trim();
  const digits = s.replace(/\D/g, '');
  if (digits.length === 10 && digits.length >= s.replace(/[\s-]/g, '').length) {
    return digits;
  }
  throw new Error('Şirkət VÖEN-i (10 rəqəm) düzgün daxil edilməlidir.');
}

function addCompany(name, voen, opts = {}) {
  const rawName = String(name || '').trim();
  const rawVoen = String(voen || '').trim();
  const cleanPhone = String(opts.asanPhone || '').trim();
  const cleanUid = String(opts.asanUserId || '').trim();
  const isDraft = opts.draft ? 1 : 0;

  let cleanVoen = '';
  if (rawVoen) {
    cleanVoen = normalizeEntityId(rawVoen);
  } else if (cleanPhone) {
    const phoneDigits = cleanPhone.replace(/\D/g, '') || 'ASAN';
    if (isDraft && phoneDigits.length < 9) {
      throw new Error('ASAN İmza mobil nömrəsi ən azı 9 rəqəmdən ibarət olmalıdır.');
    }
    if (isDraft && !cleanUid) {
      throw new Error('ASAN İstifadəçi İD daxil edilməlidir.');
    }
    const salt = Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 5);
    cleanVoen = `PENDING_${phoneDigits}_${salt}`;
  } else {
    throw new Error('Şirkət VÖEN-i (10 rəqəm) və ya ASAN İmza mobil nömrəsi daxil edilməlidir.');
  }

  const cleanName = rawName || (cleanVoen.startsWith('PENDING_') ? cleanPhone : `Şirkət ${cleanVoen}`);

  const existing = regDb.prepare('SELECT * FROM companies WHERE voen = ?').get(cleanVoen);
  if (existing && existing.is_draft) {
    deleteCompany(existing.id, { mode: 'delete_all', keepBackup: false });
  } else if (existing) {
    throw new Error(`Bu VÖEN (${cleanVoen}) artıq bazada mövcuddur.`);
  }

  const paths = storagePaths.ensureCompanyFolders(cleanVoen, cleanName);
  const phoneEnc = encryptSecret(cleanPhone);
  const uidEnc = encryptSecret(cleanUid);
  const portalsJson = JSON.stringify(normalizeSyncPortals(opts.syncPortals));
  const info = regDb.prepare(
    'INSERT INTO companies (name, voen, folder_name, db_dir, created_at, asan_phone_enc, asan_user_id_enc, sync_portals_json, is_draft) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(cleanName, cleanVoen, paths.folderName, paths.companyDir, nowIso(), phoneEnc, uidEnc, portalsJson, isDraft);

  const id = Number(info.lastInsertRowid);
  const ctx = getCompanyCtx(id);
  if (!isDraft) saveAppConfig({ activeCompanyId: id });
  return ctx.company;
}

function promoteDraftCompany(companyId) {
  const id = Number(companyId || 0);
  if (!id) return null;
  const row = regDb.prepare('SELECT * FROM companies WHERE id = ?').get(id);
  if (!row) return null;
  if (row.is_draft) {
    regDb.prepare('UPDATE companies SET is_draft = 0 WHERE id = ?').run(id);
    openCompanyDbs.delete(id);
  }
  saveAppConfig({ activeCompanyId: id });
  return getCompanyRow(id);
}

function isTempCompanyName(name, asanPhone = '') {
  const s = String(name || '').trim();
  if (!s) return true;
  const phone = String(asanPhone || '').trim();
  if (phone && (s === phone || (s.replace(/\D/g, '') && s.replace(/\D/g, '') === phone.replace(/\D/g, '')))) return true;
  return /^(?:Şirkət|Baza|ASAN)\s+/i.test(s);
}

function finalizeCompanyIdentity(companyId, { voen, name } = {}) {
  const id = Number(companyId || 0);
  const cur = getCompanyRow(id);
  if (!cur) return null;

  const cleanVoen = String(voen || '').replace(/\D/g, '').trim();
  const cleanName = String(name || '').trim();
  if (cleanVoen.length !== 10 && !cleanName) return { company: cur, mergedIntoExisting: false, replacedId: null };

  if (cleanVoen.length === 10) {
    const other = regDb.prepare('SELECT * FROM companies WHERE voen = ? AND id != ?').get(cleanVoen, id);
    if (other && other.is_draft) {
      deleteCompany(other.id, { mode: 'delete_all', keepBackup: false });
    } else if (other) {
      const ctxCur = getCompanyCtx(id);
      const curDocCount = ctxCur.db.prepare('SELECT COUNT(*) AS c FROM documents').get().c;
      if (curDocCount === 0 && isPendingVoen(cur.voen)) {
        const otherRow = getCompanyRow(other.id);
        const patch = {};
        if (cleanName && isTempCompanyName(otherRow.name, otherRow.asanPhone)) patch.name = cleanName;
        if (cur.asanPhone && !otherRow.asanPhone) patch.asanPhone = cur.asanPhone;
        if (cur.asanUserId && !otherRow.asanUserId) patch.asanUserId = cur.asanUserId;
        if (Object.keys(patch).length) updateCompanyCredentials(other.id, patch);
        deleteCompany(id, { mode: 'delete_all', keepBackup: false });
        saveAppConfig({ activeCompanyId: other.id });
        return { company: getCompanyRow(other.id), mergedIntoExisting: true, replacedId: id };
      }
      throw new Error(`Bu VÖEN (${cleanVoen}) artıq «${other.name}» bazasında mövcuddur.`);
    }
  }

  const nextVoen = cleanVoen.length === 10 ? cleanVoen : cur.voen;
  const nextName = cleanName && (isPendingVoen(cur.voen) || isTempCompanyName(cur.name, cur.asanPhone))
    ? cleanName
    : (cur.name || (nextVoen.length === 10 ? `Şirkət ${nextVoen}` : cur.asanPhone));

  let nextFolder = cur.folder_name;
  let nextDir = cur.db_dir;
  if (nextVoen.length === 10 && isPendingVoen(cur.voen)) {
    const candFolder = companyFolderName(nextVoen, nextName);
    const candDir = path.join(COMPANIES_DIR, candFolder);
    closeCompanyDb(id);
    if (cur.db_dir !== candDir && fs.existsSync(cur.db_dir) && !fs.existsSync(candDir)) {
      try {
        fs.renameSync(cur.db_dir, candDir);
        nextFolder = candFolder;
        nextDir = candDir;
      } catch (_) {}
    }
  }

  regDb.prepare('UPDATE companies SET name = ?, voen = ?, folder_name = ?, db_dir = ? WHERE id = ?')
    .run(nextName, nextVoen, nextFolder, nextDir, id);
  openCompanyDbs.delete(id);
  const updated = getCompanyCtx(id).company;
  return { company: updated, mergedIntoExisting: false, replacedId: null };
}

function updateCompany(id, name, voen) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('Şirkət adı boş ola bilməz.');
  const cleanVoen = normalizeEntityId(voen);
  regDb.prepare('UPDATE companies SET name = ?, voen = ? WHERE id = ?').run(cleanName, cleanVoen, Number(id));
  openCompanyDbs.delete(Number(id));
  return getCompanyRow(id);
}

function updateCompanyCredentials(id, patch = {}) {
  const comp = regDb.prepare('SELECT * FROM companies WHERE id = ?').get(Number(id));
  if (!comp) throw new Error('Şirkət bazası tapılmadı.');
  const fields = [];
  const vals = [];
  if (patch.name !== undefined) {
    const cleanName = String(patch.name || '').trim();
    if (!cleanName) throw new Error('Şirkət adı boş ola bilməz.');
    fields.push('name = ?');
    vals.push(cleanName);
  }
  if (patch.voen !== undefined) {
    fields.push('voen = ?');
    vals.push(normalizeEntityId(patch.voen));
  }
  if (patch.asanPhone !== undefined) {
    fields.push('asan_phone_enc = ?');
    vals.push(encryptSecret(patch.asanPhone));
  }
  if (patch.asanUserId !== undefined) {
    fields.push('asan_user_id_enc = ?');
    vals.push(encryptSecret(patch.asanUserId));
  }
  if (patch.syncPortals !== undefined) {
    fields.push('sync_portals_json = ?');
    vals.push(JSON.stringify(normalizeSyncPortals(patch.syncPortals)));
  }
  if (patch.lastSyncAt !== undefined) {
    fields.push('last_sync_at = ?');
    vals.push(String(patch.lastSyncAt || ''));
  }
  if (patch.lastSyncSummary !== undefined) {
    fields.push('last_sync_summary = ?');
    vals.push(String(patch.lastSyncSummary || ''));
  }
  if (fields.length) {
    vals.push(Number(id));
    regDb.prepare(`UPDATE companies SET ${fields.join(', ')} WHERE id = ?`).run(...vals);
  }
  const cached = openCompanyDbs.get(Number(id));
  if (cached) {
    try { cached.db.close(); } catch (_) {}
    openCompanyDbs.delete(Number(id));
  }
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

  const cfg = getAppConfig();
  if (cfg.activeCompanyId === id) {
    const rest = listCompanies();
    saveAppConfig({ activeCompanyId: rest[0]?.id || 0 });
  }
  return { ok: true, mode: 'delete_all', company: comp, backupFile };
}

function cleanupDraftCompanies() {
  const drafts = regDb.prepare('SELECT id FROM companies WHERE COALESCE(is_draft, 0) = 1').all();
  for (const d of drafts) {
    try { deleteCompany(d.id, { mode: 'delete_all', keepBackup: false }); } catch (_) {}
  }
}
cleanupDraftCompanies();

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

function listCustomModules(portal = null) {
  if (portal) {
    return regDb.prepare('SELECT * FROM custom_modules WHERE portal = ? ORDER BY id ASC').all(portal);
  }
  return regDb.prepare('SELECT * FROM custom_modules ORDER BY portal, id ASC').all();
}

function slugifyModuleType(portal, title) {
  const map = { 'ə': 'e', 'ı': 'i', 'İ': 'i', 'ö': 'o', 'ü': 'u', 'ğ': 'g', 'ş': 's', 'ç': 'c' };
  const folded = String(title || '').split('').map((ch) => map[ch] || map[ch.toLowerCase()] || ch).join('').toLowerCase();
  const clean = folded.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || 'sened';
  return `${portal}_mod_${clean}`;
}

function createCustomModule({ portal = 'vergi', title = '', icon = '📄', supportsPeriod = true }) {
  const p = ['vergi', 'emas', 'isb', 'gomruk'].includes(String(portal)) ? String(portal) : 'vergi';
  const t = String(title || '').trim();
  if (!t) throw new Error('Modul / sənəd adı boş ola bilməz.');
  const baseSlug = slugifyModuleType(p, t);
  let docType = baseSlug;
  let seq = 2;
  while (regDb.prepare('SELECT id FROM custom_modules WHERE doc_type = ?').get(docType)) {
    docType = `${baseSlug}_${seq++}`;
  }
  const info = regDb.prepare(
    'INSERT INTO custom_modules (portal, doc_type, title, icon, supports_period, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(p, docType, t, String(icon || '📄').trim().slice(0, 4) || '📄', supportsPeriod ? 1 : 0, nowIso());
  return regDb.prepare('SELECT * FROM custom_modules WHERE id = ?').get(info.lastInsertRowid);
}

function deleteCustomModule(id) {
  const row = regDb.prepare('SELECT * FROM custom_modules WHERE id = ?').get(Number(id));
  if (!row) throw new Error('Modul tapılmadı.');
  regDb.prepare('DELETE FROM learned_flows WHERE portal = ? AND doc_type = ?').run(row.portal, row.doc_type);
  regDb.prepare('DELETE FROM custom_modules WHERE id = ?').run(Number(id));
  return row;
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

  const savedPortalItems = [];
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
        savedPortalItems.push(item);
      } else if (existing.payload_hash !== hash) {
        updateStmt.run(
          item.docNo, item.docDate, item.cp, item.status, hash, payloadStr, t, t, syncRef, existing.id
        );
        histStmt.run(existing.id, syncRef, 'updated', existing.payload_json, payloadStr, t);
        updatedCount++;
        savedPortalItems.push(item);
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

  // Export clean JSON files into company portal subfolders (vergi/emas/isb)
  for (const item of savedPortalItems) {
    try {
      const stem = item.docNo || item.uniqueKey;
      savePortalSnapshotFile(companyId, portal, docType, stem, item.payload);
    } catch (_) {}
  }

  const keepKeys = [...deduped.keys()];
  return {
    read_count: records.length,
    unique_in_batch: deduped.size,
    duplicate_skipped: Math.max(0, records.length - deduped.size),
    new_count: newCount,
    updated_count: updatedCount,
    unchanged_count: unchangedCount,
    keep_keys: keepKeys,
  };
}

/**
 * Remove stale vergi_evezlesen rows from the same EDV declaration period when
 * a newer declaration (Cari -> Deqiqlesdirilmis / Kameral) replaces it cleanly,
 * without touching rows from other reporting periods.
 */
function reconcileEdvPeriodDocuments(companyId, edvPeriod, keepUniqueKeys = []) {
  const cid = Number(companyId || 0);
  const period = String(edvPeriod || '').trim();
  if (!cid || !period || !getCompanyRow(cid)) return 0;
  const ctx = getCompanyCtx(cid);
  const cdb = ctx.db;
  const keepSet = new Set((keepUniqueKeys || []).map(String));
  const normPeriodKey = (raw) => {
    const s = String(raw || '').trim();
    const mNum = s.match(/^(0?[1-9]|1[0-2])\.(20\d{2})$/);
    if (mNum) return `${String(Number(mNum[1])).padStart(2, '0')}.${mNum[2]}`;
    const months = { yanvar: '01', fevral: '02', mart: '03', aprel: '04', may: '05', iyun: '06', iyul: '07', avqust: '08', sentyabr: '09', oktyabr: '10', noyabr: '11', dekabr: '12' };
    const low = s.replace(/İ/g, 'i').toLowerCase().replace(/ə/g, 'e').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ğ/g, 'g').replace(/ş/g, 's').replace(/ç/g, 'c').replace(/ı/g, 'i').replace(/\u0307/g, '');
    for (const [mn, mm] of Object.entries(months)) {
      const m = low.match(new RegExp(`\\b${mn}\\b[^0-9]{0,8}(20\\d{2})`));
      if (m) return `${mm}.${m[1]}`;
    }
    return s;
  };
  const normTarget = normPeriodKey(period);
  const rows = cdb.prepare(
    "SELECT id, unique_key, payload_json FROM documents WHERE portal = 'vergi' AND doc_type = 'vergi_evezlesen'"
  ).all();
  const staleIds = [];
  for (const r of rows) {
    if (keepSet.has(String(r.unique_key))) continue;
    let pld = {};
    try { pld = JSON.parse(r.payload_json || '{}'); } catch (_) {}
    const rowPeriod = normPeriodKey(pld['ƏDV dövrü'] || pld.edvPeriod || '');
    if (rowPeriod && rowPeriod === normTarget) staleIds.push(r.id);
  }
  if (!staleIds.length) return 0;
  cdb.exec('BEGIN');
  try {
    const delHist = cdb.prepare('DELETE FROM document_history WHERE document_id = ?');
    const delDoc = cdb.prepare('DELETE FROM documents WHERE id = ?');
    for (const id of staleIds) {
      delHist.run(id);
      delDoc.run(id);
    }
    cdb.exec('COMMIT');
  } catch (e) {
    cdb.exec('ROLLBACK');
    throw e;
  }
  return staleIds.length;
}

function listIsbSigortalanmaliDocs(companyId, limit = 5000) {
  if (!companyId || !getCompanyRow(companyId)) return [];
  const ctx = getCompanyCtx(companyId);
  const isbDocs = ctx.db.prepare("SELECT * FROM documents WHERE portal = 'isb' AND doc_type = 'isb_isciler' ORDER BY id DESC LIMIT ?").all(limit);
  const emasDocs = ctx.db.prepare("SELECT * FROM documents WHERE portal = 'emas' AND doc_type != 'emas_xitam' ORDER BY id DESC LIMIT ?").all(limit);
  return getIsbUninsuredSummary(isbDocs, emasDocs).uninsuredDocs;
}

function getCompanyIsbDir(companyId) {
  if (!companyId || !getCompanyRow(companyId)) return '';
  const ctx = getCompanyCtx(companyId);
  fs.mkdirSync(ctx.paths.isbDir, { recursive: true });
  return ctx.paths.isbDir;
}

function touchPortalSyncTime(companyId, portal) {
  const cid = Number(companyId || 0);
  const pk = String(portal || '').trim().toLowerCase();
  if (!cid || !pk || !getCompanyRow(cid)) return;
  const ctx = getCompanyCtx(cid);
  ctx.db.prepare(`
    INSERT INTO notifications_meta (portal, total_count, new_count, items_meta_json, updated_at)
    VALUES (?, 0, 0, '[]', ?)
    ON CONFLICT(portal) DO UPDATE SET updated_at = excluded.updated_at
  `).run(pk, nowIso());
}

function getDashboard(companyId) {
  if (!companyId || !getCompanyRow(companyId)) {
    return {
      docCounts: [],
      notifs: [],
      lastRuns: [],
      errors: [],
      portalLastSync: { vergi: '', emas: '', isb: '', gomruk: '', overall: '' },
      isbStats: { totalIsciler: 0, insuredCount: 0, uninsuredCount: 0, uninsuredNames: [] },
    };
  }
  const ctx = getCompanyCtx(companyId);
  const docCounts = ctx.db.prepare(`
    SELECT portal, doc_type, COUNT(*) AS cnt, MAX(last_updated_at) AS last_updated
    FROM documents
    GROUP BY portal, doc_type
  `).all();
  const isbDocs = ctx.db.prepare("SELECT id, portal, doc_type, doc_no, counterparty, status, payload_json FROM documents WHERE portal = 'isb' AND doc_type = 'isb_isciler' ORDER BY id DESC LIMIT 5000").all();
  const emasDocs = ctx.db.prepare("SELECT id, portal, doc_type, doc_no, counterparty, status, payload_json FROM documents WHERE portal = 'emas' AND doc_type != 'emas_xitam' ORDER BY id DESC LIMIT 5000").all();
  const isbSummary = getIsbUninsuredSummary(isbDocs, emasDocs);
  const notifs = ctx.db.prepare('SELECT portal, total_count, new_count, updated_at FROM notifications_meta').all();
  const lastRuns = ctx.db.prepare('SELECT * FROM sync_runs ORDER BY id DESC LIMIT 20').all();
  const portalRunRows = ctx.db.prepare(`
    SELECT portal, MAX(COALESCE(NULLIF(finished_at, ''), started_at)) AS last_at
    FROM sync_runs
    WHERE portal != '' AND (status != 'running' OR COALESCE(finished_at, '') != '')
    GROUP BY portal
  `).all();
  const portalLastSync = { vergi: '', emas: '', isb: '', gomruk: '', overall: '' };
  const bumpPortalTs = (portalName, ts) => {
    const pk = String(portalName || '').trim().toLowerCase();
    const t = String(ts || '').trim();
    if (!t) return;
    if (pk && Object.prototype.hasOwnProperty.call(portalLastSync, pk)) {
      if (!portalLastSync[pk] || t > portalLastSync[pk]) portalLastSync[pk] = t;
    }
    if (!portalLastSync.overall || t > portalLastSync.overall) portalLastSync.overall = t;
  };
  for (const r of portalRunRows) bumpPortalTs(r.portal, r.last_at);
  for (const dc of docCounts) bumpPortalTs(dc.portal, dc.last_updated);
  for (const nf of notifs) bumpPortalTs(nf.portal, nf.updated_at);
  if (lastRuns[0]) {
    bumpPortalTs('', lastRuns[0].finished_at || lastRuns[0].started_at);
  }
  const errors = regDb.prepare('SELECT * FROM error_logs WHERE company_id = ? OR company_id IS NULL ORDER BY id DESC LIMIT 20').all(Number(companyId));
  return {
    docCounts,
    notifs,
    lastRuns,
    errors,
    portalLastSync,
    isbStats: {
      totalIsciler: isbSummary.totalIsciler,
      insuredCount: isbSummary.insuredCount,
      uninsuredCount: isbSummary.uninsuredCount,
      uninsuredNames: isbSummary.uninsuredNames,
    },
  };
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

function deleteDocument(companyId, docId) {
  const cid = Number(companyId || 0);
  const did = Number(docId || 0);
  if (!cid || !did || !getCompanyRow(cid)) throw new Error('Sənəd və ya baza tapılmadı.');
  const ctx = getCompanyCtx(cid);
  const row = ctx.db.prepare('SELECT id, portal, doc_type, doc_no FROM documents WHERE id = ?').get(did);
  if (!row) throw new Error('Silinəcək sənəd tapılmadı.');
  ctx.db.exec('BEGIN');
  try {
    ctx.db.prepare('DELETE FROM document_history WHERE document_id = ?').run(did);
    ctx.db.prepare('DELETE FROM documents WHERE id = ?').run(did);
    ctx.db.exec('COMMIT');
  } catch (e) {
    ctx.db.exec('ROLLBACK');
    throw e;
  }
  return { ok: true, deleted: row };
}

function clearDocumentsByType(companyId, portal, docType) {
  const cid = Number(companyId || 0);
  if (!cid || !getCompanyRow(cid)) throw new Error('Şirkət bazası tapılmadı.');
  const ctx = getCompanyCtx(cid);
  const where = [];
  const params = [];
  if (portal) { where.push('portal = ?'); params.push(String(portal)); }
  if (docType) { where.push('doc_type = ?'); params.push(String(docType)); }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const targetIds = ctx.db.prepare(`SELECT id FROM documents ${whereSql}`).all(...params).map((r) => r.id);
  if (!targetIds.length) return { ok: true, removedCount: 0 };
  ctx.db.exec('BEGIN');
  try {
    const delHist = ctx.db.prepare('DELETE FROM document_history WHERE document_id = ?');
    const delDoc = ctx.db.prepare('DELETE FROM documents WHERE id = ?');
    for (const id of targetIds) {
      delHist.run(id);
      delDoc.run(id);
    }
    ctx.db.exec('COMMIT');
  } catch (e) {
    ctx.db.exec('ROLLBACK');
    throw e;
  }
  return { ok: true, removedCount: targetIds.length };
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

function getEmasAnalysisContext(companyId) {
  if (!companyId || !getCompanyRow(companyId)) {
    return { totalInDb: 0, totalByDir: { emas_muqavile: 0, emas_deyisiklik: 0, emas_xitam: 0 }, knownByDirKey: new Map(), knownByKey: new Map() };
  }
  const ctx = getCompanyCtx(companyId);
  const rows = ctx.db.prepare(`
    SELECT id, doc_type, unique_key, external_id, doc_no, doc_date, counterparty, status,
      json_extract(payload_json, '$.fullEmas') AS full_emas
    FROM documents
    WHERE portal = 'emas'
  `).all();
  const knownByDirKey = new Map();
  const knownByKey = new Map();
  const totalByDir = { emas_muqavile: 0, emas_deyisiklik: 0, emas_xitam: 0 };
  for (const r of rows) {
    if (totalByDir[r.doc_type] !== undefined) totalByDir[r.doc_type]++;
    const item = {
      id: r.id,
      doc_type: r.doc_type,
      unique_key: r.unique_key,
      external_id: r.external_id,
      doc_no: r.doc_no,
      status: r.status || '',
      hasFull: r.full_emas === 1 || r.full_emas === true,
    };
    for (const k of [r.unique_key, r.external_id, r.doc_no].filter(Boolean)) {
      knownByDirKey.set(`${r.doc_type}:${k}`, item);
      if (!knownByKey.has(k)) knownByKey.set(k, item);
    }
  }
  return { totalInDb: rows.length, totalByDir, knownByDirKey, knownByKey };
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
    try { ctx.db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch (_) {}
    return createBackupFile(ctx.dbPath, ctx.backupDir, ctx.company.voen, extraDir);
  }
  try { regDb.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch (_) {}
  return createBackupFile(REGISTRY_DB_PATH, GLOBAL_BACKUP_DIR, 'registry', extraDir);
}

function listBackups(companyId = null) {
  const dirs = [];
  if (companyId && getCompanyRow(companyId)) {
    const ctx = getCompanyCtx(companyId);
    dirs.push({ dir: ctx.backupDir, scope: ctx.company.name });
  }
  dirs.push({ dir: GLOBAL_BACKUP_DIR, scope: 'Ümumi' });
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
  promoteDraftCompany,
  updateCompany,
  updateCompanyCredentials,
  deleteCompany,
  closeCompanyDb,
  closeAllDbs,
  getCompanyRow,
  isPendingVoen,
  finalizeCompanyIdentity,
  listFlows,
  saveFlow,
  deleteFlow,
  listCustomModules,
  createCustomModule,
  deleteCustomModule,
  clearDocumentsByType,
  createSyncRun,
  updateSyncRun,
  touchPortalSyncTime,
  logError,
  upsertDocuments,
  reconcileEdvPeriodDocuments,
  getDashboard,
  listIsbSigortalanmaliDocs,
  getCompanyIsbDir,
  listDocuments,
  getDocumentById,
  deleteDocument,
  getInvoiceAnalysisContext,
  getEmasAnalysisContext,
  getDocumentHistory,
  getSetting,
  setSetting,
  getAppConfig,
  saveAppConfig,
  createBackup,
  ensureDailyBackup,
  restoreBackup,
  savePortalSnapshotFile,
  listBackups,
};
