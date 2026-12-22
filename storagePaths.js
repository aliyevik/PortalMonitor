const fs = require('fs');
const path = require('path');

const AZ_MAP = {
  'ə': 'e', 'Ə': 'E',
  'ö': 'o', 'Ö': 'O',
  'ü': 'u', 'Ü': 'U',
  'ğ': 'g', 'Ğ': 'G',
  'ş': 's', 'Ş': 'S',
  'ç': 'c', 'Ç': 'C',
  'ı': 'i', 'İ': 'I',
};

function isDirWritable(dirPath) {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    const probe = path.join(dirPath, `.pm_probe_${process.pid}_${Date.now()}`);
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Resolves the root data folder:
 * D:\PortalMonitorData if D:\ exists and is writable, otherwise C:\PortalMonitorData.
 */
function getRootDataDir() {
  if (process.env.PM_DATA_DIR) {
    const custom = path.resolve(process.env.PM_DATA_DIR);
    if (isDirWritable(custom)) {
      fs.mkdirSync(path.join(custom, 'shirketler'), { recursive: true });
      fs.mkdirSync(path.join(custom, 'backup_global'), { recursive: true });
      return custom;
    }
  }

  for (const drive of ['D:\\', 'C:\\']) {
    try {
      if (fs.existsSync(drive)) {
        const candidate = path.join(drive, 'PortalMonitorData');
        if (isDirWritable(candidate)) {
          fs.mkdirSync(path.join(candidate, 'shirketler'), { recursive: true });
          fs.mkdirSync(path.join(candidate, 'backup_global'), { recursive: true });
          return candidate;
        }
      }
    } catch (_) {}
  }

  const fallback = path.join(__dirname, 'PortalMonitorData');
  fs.mkdirSync(path.join(fallback, 'shirketler'), { recursive: true });
  fs.mkdirSync(path.join(fallback, 'backup_global'), { recursive: true });
  return fallback;
}

function sanitizeName(name) {
  const translit = String(name || 'SHIRKET')
    .split('')
    .map((ch) => AZ_MAP[ch] || ch)
    .join('');
  return translit
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 50) || 'SHIRKET';
}

function ensureCompanyFolders(voen, companyName, existingFolderName = '') {
  const rootDir = getRootDataDir();
  const cleanVoen = String(voen || '').toUpperCase().replace(/[^A-Z0-9]/g, '') || '0000000000';
  const folderName = existingFolderName || `${cleanVoen}_${sanitizeName(companyName)}`;
  const companyDir = path.join(rootDir, 'shirketler', folderName);
  const paths = {
    rootDir,
    folderName,
    companyDir,
    dbPath: path.join(companyDir, 'baza.db'),
    vergiDir: path.join(companyDir, 'vergi'),
    vergiInbox: path.join(companyDir, 'vergi', 'gelen_qaimeler'),
    vergiOutbox: path.join(companyDir, 'vergi', 'geden_qaimeler'),
    vergiEvezlesen: path.join(companyDir, 'vergi', 'evezlesen_qaimeler'),
    emasDir: path.join(companyDir, 'emas'),
    emasContracts: path.join(companyDir, 'emas', 'quvvede_olan_muqavileler'),
    emasChanges: path.join(companyDir, 'emas', 'muqavile_deyisiklikleri'),
    emasTerminations: path.join(companyDir, 'emas', 'etibarli_xitam_emrleri'),
    isbDir: path.join(companyDir, 'isb'),
    gomrukDir: path.join(companyDir, 'gomruk'),
    gomrukDeclarations: path.join(companyDir, 'gomruk', 'beyannameler'),
    backupDir: path.join(companyDir, 'backup'),
  };
  Object.values(paths).forEach((p) => {
    if (p.includes(path.sep) && !p.endsWith('.db')) {
      fs.mkdirSync(p, { recursive: true });
    }
  });
  return paths;
}

function getConfigPath(rootDir = getRootDataDir()) {
  return path.join(rootDir, 'config.json');
}

function readConfig(rootDir = getRootDataDir()) {
  const cfgPath = getConfigPath(rootDir);
  const defaults = {
    activeCompanyId: 0,
    port: Number(process.env.PORT || 8780),
    dataRoot: rootDir,
    driveLabel: path.parse(rootDir).root || rootDir,
    updatedAt: new Date().toISOString(),
  };
  try {
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      return { ...defaults, ...parsed, dataRoot: rootDir };
    }
  } catch (_) {}
  try {
    fs.writeFileSync(cfgPath, JSON.stringify(defaults, null, 2));
  } catch (_) {}
  return defaults;
}

function writeConfig(patch = {}, rootDir = getRootDataDir()) {
  const current = readConfig(rootDir);
  const next = {
    ...current,
    ...patch,
    dataRoot: rootDir,
    driveLabel: path.parse(rootDir).root || rootDir,
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(getConfigPath(rootDir), JSON.stringify(next, null, 2));
  return next;
}

module.exports = {
  getRootDataDir,
  sanitizeName,
  ensureCompanyFolders,
  getConfigPath,
  readConfig,
  writeConfig,
};
