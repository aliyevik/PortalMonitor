const fs = require('fs');
const path = require('path');
const http = require('http');
const { execFile } = require('child_process');
const { chromium } = require('playwright-core');
const db = require('./db');

const PORTAL_URLS = {
  vergi: 'https://new.e-taxes.gov.az/eportal/login',
  emas: 'https://eroom.e-social.gov.az/core.dashboard',
  isb: 'https://isb.az/',
  gomruk: 'https://e.customs.gov.az/',
};

const PORTAL_LABELS = {
  vergi: 'Vergi Xidməti (e-taxes)',
  emas: 'ƏMAS',
  isb: 'İSB',
  gomruk: 'Gömrük (e.customs.gov.az)',
};

const CDP_PORT = 9225;
const DOWNLOAD_DIR = path.join(db.DATA_ROOT, 'downloads');
const PROFILES_DIR = path.join(db.DATA_ROOT, 'chrome_profiles');
fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
fs.mkdirSync(PROFILES_DIR, { recursive: true });

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Google Chrome və ya Microsoft Edge tapılmadı.');
}

function checkCdpReady(port) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/json/version`, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (_) { resolve(null); }
      });
    });
    req.on('error', () => resolve(null));
    req.setTimeout(1000, () => { req.destroy(); resolve(null); });
  });
}

function launchVisibleBrowser(exePath, profileDir, url) {
  return new Promise((resolve, reject) => {
    const args = [
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${profileDir}`,
      '--new-window',
      '--start-maximized',
      '--no-first-run',
      '--no-default-browser-check',
      url,
    ];
    const psArgs = args.map((a) => `'${a.replace(/'/g, "''")}'`).join(',');
    const psCmd = `Start-Process -FilePath '${exePath.replace(/'/g, "''")}' -ArgumentList ${psArgs} -WindowStyle Normal`;
    execFile('powershell.exe', ['-NoProfile', '-Command', psCmd], { windowsHide: true }, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function killCdpBrowser(port) {
  return new Promise((resolve) => {
    const psCmd = `Get-CimInstance Win32_Process -Filter "CommandLine LIKE '%--remote-debugging-port=${port}%'" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
    execFile('powershell.exe', ['-NoProfile', '-Command', psCmd], { windowsHide: true }, () => resolve());
  });
}

class RpaManager {
  constructor() {
    this.browser = null;
    this.context = null;
    this.page = null;
    this.activeCompanyId = null;
    this.activePortal = null;
    this.stage = 'Başlanılmayıb';
    this.recentJson = [];
    this.downloads = [];
    this.lastPicked = null;
    this.logs = [];
  }

  log(msg) {
    const line = `[${new Date().toLocaleTimeString('az-AZ')}] ${msg}`;
    this.logs.unshift(line);
    if (this.logs.length > 100) this.logs.length = 100;
  }

  getStatus() {
    return {
      browserOpen: Boolean(this.page && !this.page.isClosed()),
      companyId: this.activeCompanyId,
      portal: this.activePortal,
      url: this.page && !this.page.isClosed() ? this.page.url() : '',
      stage: this.stage,
      recentJsonCount: this.recentJson.length,
      downloadsCount: this.downloads.length,
      lastPicked: this.lastPicked,
      logs: this.logs.slice(0, 25),
    };
  }

  async closeBrowser() {
    try { if (this.browser) await this.browser.close(); } catch (_) {}
    await killCdpBrowser(CDP_PORT);
    this.browser = null;
    this.context = null;
    this.page = null;
    this.stage = 'Dayandırıldı';
  }

  async openPortal(companyId, portal, customUrl = null) {
    const url = (customUrl || PORTAL_URLS[portal] || '').trim();
    if (!url) throw new Error(`Portal ünvanı tapılmadı: ${portal}`);

    if (this.activeCompanyId && this.activeCompanyId !== companyId) {
      await this.closeBrowser();
    }

    if (!this.page || this.page.isClosed()) {
      await killCdpBrowser(CDP_PORT);
      const exePath = findBrowserExecutable();
      const profileDir = path.join(PROFILES_DIR, `company_${companyId}`);
      fs.mkdirSync(profileDir, { recursive: true });

      this.stage = 'Portala keçid edilir';
      this.log(`${PORTAL_LABELS[portal] || portal} Chrome-da açılır: ${url}`);
      await launchVisibleBrowser(exePath, profileDir, url);

      let cdpInfo = null;
      for (let i = 0; i < 20; i++) {
        cdpInfo = await checkCdpReady(CDP_PORT);
        if (cdpInfo && cdpInfo.webSocketDebuggerUrl) break;
        await new Promise((r) => setTimeout(r, 400));
      }
      if (!cdpInfo) throw new Error('Chrome pəncərəsinə qoşulmaq alınmadı.');

      this.browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`);
      this.context = this.browser.contexts()[0];
      const pages = this.context.pages();
      this.page = pages[pages.length - 1] || await this.context.newPage();
      await this.context.setDefaultTimeout(30000);
      this.recentJson = [];
      this.downloads = [];
      this.lastPicked = null;
      this._attachListeners(this.page);
      this.context.on('page', async (newPage) => {
        try {
          await newPage.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
          this.page = newPage;
          this._attachListeners(newPage);
          this.log(`Yeni səhifə açıldı: ${newPage.url()}`);
        } catch (_) {}
      });
    } else {
      this.stage = 'Portala keçid edilir';
      this.log(`${PORTAL_LABELS[portal] || portal} açılır: ${url}`);
      await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    }

    this.activeCompanyId = companyId;
    this.activePortal = portal;
    await this.page.waitForLoadState('domcontentloaded').catch(() => {});
    await this.page.bringToFront().catch(() => {});
    this.stage = 'ASAN İmza təsdiqi gözlənilir';
    this.log('Portal açıldı. ASAN İmza ilə girişi tamamlayın (həm Chrome pəncərəsində, həm də sağdakı canlı ekranda görə bilərsiniz).');
    return this.getStatus();
  }

  _attachListeners(page) {
    page.on('response', async (res) => {
      try {
        const ct = (res.headers()['content-type'] || '').toLowerCase();
        if (!ct.includes('json')) return;
        const req = res.request();
        if (!['xhr', 'fetch'].includes(req.resourceType())) return;
        const txt = await res.text();
        if (!txt || txt.length < 20) return;
        let parsed = null;
        try { parsed = JSON.parse(txt); } catch (_) { return; }

        let arrayKey = null;
        let rowCount = 0;
        let sampleKeys = [];
        if (Array.isArray(parsed)) {
          rowCount = parsed.length;
          if (parsed[0] && typeof parsed[0] === 'object') sampleKeys = Object.keys(parsed[0]).slice(0, 12);
        } else if (parsed && typeof parsed === 'object') {
          for (const [k, v] of Object.entries(parsed)) {
            if (Array.isArray(v) && v.length > rowCount) {
              arrayKey = k;
              rowCount = v.length;
              if (v[0] && typeof v[0] === 'object') sampleKeys = Object.keys(v[0]).slice(0, 12);
            }
          }
        }
        this.recentJson.unshift({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          time: new Date().toLocaleTimeString('az-AZ'),
          url: res.url(),
          status: res.status(),
          size: txt.length,
          arrayKey,
          rowCount,
          sampleKeys,
          data: rowCount > 0 ? parsed : null,
        });
        if (this.recentJson.length > 30) this.recentJson.length = 30;
      } catch (_) {}
    });

    page.on('download', async (download) => {
      try {
        const suggested = download.suggestedFilename() || `export_${Date.now()}.xlsx`;
        const savePath = path.join(DOWNLOAD_DIR, `${Date.now()}_${suggested}`);
        await download.saveAs(savePath);
        this.downloads.unshift({
          time: new Date().toLocaleTimeString('az-AZ'),
          fileName: suggested,
          path: savePath,
        });
        if (this.downloads.length > 20) this.downloads.length = 20;
        this.log(`Fayl endirildi: ${suggested}`);
      } catch (err) {
        this.log(`Endirmə xətası: ${err.message}`);
      }
    });

    page.on('close', () => {
      const rem = this.context ? this.context.pages().filter((p) => !p.isClosed()) : [];
      if (rem.length) {
        if (this.page === page) this.page = rem[rem.length - 1];
      } else {
        this.stage = 'Brauzer bağlandı';
      }
    });
  }

  async getScreenshot() {
    if (!this.page || this.page.isClosed()) {
      return { browserOpen: false, image: null, url: '', title: '' };
    }
    const buf = await this.page.screenshot({ type: 'jpeg', quality: 75, animations: 'disabled', timeout: 5000 });
    const vp = this.page.viewportSize() || await this.page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight })).catch(() => ({ width: 1280, height: 800 }));
    return {
      browserOpen: true,
      url: this.page.url(),
      title: await this.page.title().catch(() => ''),
      width: vp.width,
      height: vp.height,
      image: `data:image/jpeg;base64,${buf.toString('base64')}`,
    };
  }

  async interact({ action, x, y, text, key, deltaY }) {
    if (!this.page || this.page.isClosed()) throw new Error('Aktiv brauzer yoxdur.');
    if (action === 'click') {
      await this.page.mouse.click(Number(x), Number(y));
    } else if (action === 'type') {
      await this.page.keyboard.type(String(text || ''), { delay: 15 });
    } else if (action === 'press') {
      await this.page.keyboard.press(String(key || 'Enter'));
    } else if (action === 'scroll') {
      await this.page.mouse.wheel(0, Number(deltaY || 300));
    } else if (action === 'back') {
      await this.page.goBack().catch(() => {});
    } else if (action === 'reload') {
      await this.page.reload().catch(() => {});
    }
    await this.page.waitForTimeout(300);
    return this.getScreenshot();
  }

  async inspectPage() {
    if (!this.page || this.page.isClosed()) {
      throw new Error('Aktiv brauzer pəncərəsi yoxdur. Əvvəlcə portalı açın.');
    }
    this.stage = 'Səhifə analiz edilir';
    const frames = this.page.frames();
    const tables = [];

    for (let fIdx = 0; fIdx < frames.length; fIdx++) {
      const frame = frames[fIdx];
      let fUrl = '';
      try { fUrl = frame.url(); } catch (_) { continue; }
      try {
        const found = await frame.evaluate((frameIndex) => {
          const out = [];
          const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
          const buildSelector = (el) => {
            if (el.id) return `#${CSS.escape(el.id)}`;
            const tag = el.tagName.toLowerCase();
            const cls = [...el.classList].filter((c) => c && !c.startsWith('__')).slice(0, 2).map((c) => `.${CSS.escape(c)}`).join('');
            const idx = [...(el.parentElement?.children || [])].filter((x) => x.tagName === el.tagName).indexOf(el);
            return `${tag}${cls}${idx >= 0 ? `:nth-of-type(${idx + 1})` : ''}`;
          };

          document.querySelectorAll('table').forEach((tbl, tIdx) => {
            const trs = [...tbl.querySelectorAll('tr')];
            if (trs.length < 1) return;
            const headTr = tbl.querySelector('thead tr') || trs[0];
            const headers = [...headTr.querySelectorAll('th,td')].map((c) => clean(c.innerText));
            const bodyTrs = [...tbl.querySelectorAll('tbody tr')];
            const dataTrs = bodyTrs.length ? bodyTrs : trs.slice(1);
            const rows = dataTrs.map((tr) => [...tr.querySelectorAll('td,th')].map((c) => clean(c.innerText))).filter((r) => r.some(Boolean));
            if (!headers.some(Boolean) && !rows.length) return;
            out.push({
              kind: 'table',
              frameIndex,
              index: tIdx,
              selector: buildSelector(tbl),
              headers,
              rowCount: rows.length,
              sampleRows: rows.slice(0, 5),
            });
          });

          document.querySelectorAll('[role="grid"], .dx-datagrid, .ag-root-wrapper').forEach((grid, gIdx) => {
            if (grid.querySelector('table')) return;
            const headers = [...grid.querySelectorAll('[role="columnheader"]')].map((c) => clean(c.innerText));
            const rowEls = [...grid.querySelectorAll('[role="row"]')].filter((r) => r.querySelector('[role="gridcell"]'));
            const rows = rowEls.map((r) => [...r.querySelectorAll('[role="gridcell"]')].map((c) => clean(c.innerText))).filter((r) => r.some(Boolean));
            if (!rows.length && !headers.length) return;
            out.push({
              kind: 'aria-grid',
              frameIndex,
              index: gIdx,
              selector: buildSelector(grid),
              headers,
              rowCount: rows.length,
              sampleRows: rows.slice(0, 5),
            });
          });
          return out;
        }, fIdx);

        for (const item of found) tables.push({ ...item, frameUrl: fUrl });
      } catch (_) {}
    }

    this.log(`Səhifə analiz edildi: ${frames.length} frame, ${tables.length} cədvəl, ${this.recentJson.length} JSON cavab.`);
    return {
      url: this.page.url(),
      title: await this.page.title().catch(() => ''),
      frameCount: frames.length,
      tables,
      recentJson: this.recentJson.map(({ data, ...meta }) => meta),
      downloads: this.downloads,
    };
  }

  async startPicker(mode = 'table') {
    if (!this.page || this.page.isClosed()) throw new Error('Aktiv brauzer pəncərəsi yoxdur.');
    this.lastPicked = null;
    await this.page.exposeFunction('__pmReportPick', (info) => {
      this.lastPicked = info;
      this.log(`Seçildi (${info.mode}): ${info.selector} (frame #${info.frameIndex})`);
    }).catch(() => {});

    const frames = this.page.frames();
    for (let fIdx = 0; fIdx < frames.length; fIdx++) {
      try {
        await frames[fIdx].evaluate(({ frameIndex, pickMode, frameUrl }) => {
          if (window.__pmCleanup) window.__pmCleanup();
          const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
          const buildSelector = (el) => {
            if (!el || el.nodeType !== 1) return '';
            if (el.id) return `#${CSS.escape(el.id)}`;
            const tag = el.tagName.toLowerCase();
            const cls = [...el.classList].filter((c) => c && !c.startsWith('__')).slice(0, 2).map((c) => `.${CSS.escape(c)}`).join('');
            return `${tag}${cls}`;
          };

          const overlay = document.createElement('div');
          overlay.style.cssText = 'position:fixed;pointer-events:none;border:3px solid #1565C0;background:rgba(21,101,192,0.12);z-index:2147483647;display:none;border-radius:4px;';
          document.body.appendChild(overlay);

          const targetFor = (el) => {
            if (!el) return null;
            if (pickMode === 'table') return el.closest('table, [role="grid"], .dx-datagrid, .ag-root-wrapper') || el;
            return el.closest('a, button, [role="button"], input, li') || el;
          };

          const onMove = (e) => {
            const t = targetFor(e.target);
            if (!t) return;
            const r = t.getBoundingClientRect();
            overlay.style.display = 'block';
            overlay.style.left = `${r.left}px`;
            overlay.style.top = `${r.top}px`;
            overlay.style.width = `${r.width}px`;
            overlay.style.height = `${r.height}px`;
          };

          const onClick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            const t = targetFor(e.target);
            if (!t) return;
            let headers = [];
            let rowCount = 0;
            if (t.tagName === 'TABLE') {
              const headTr = t.querySelector('thead tr') || t.querySelector('tr');
              if (headTr) headers = [...headTr.querySelectorAll('th,td')].map((c) => clean(c.innerText));
              rowCount = t.querySelectorAll('tbody tr').length || Math.max(0, t.querySelectorAll('tr').length - 1);
            }
            window.__pmReportPick({
              mode: pickMode,
              frameIndex,
              frameUrl,
              selector: buildSelector(t),
              tag: t.tagName.toLowerCase(),
              text: clean(t.innerText).slice(0, 120),
              headers,
              rowCount,
            });
            cleanup();
          };

          const cleanup = () => {
            document.removeEventListener('mousemove', onMove, true);
            document.removeEventListener('click', onClick, true);
            overlay.remove();
            delete window.__pmCleanup;
          };

          window.__pmCleanup = cleanup;
          document.addEventListener('mousemove', onMove, true);
          document.addEventListener('click', onClick, true);
        }, { frameIndex: fIdx, pickMode: mode, frameUrl: frames[fIdx].url() });
      } catch (_) {}
    }

    this.stage = mode === 'table' ? 'Öyrətmə: portalda cədvələ klikləyin' : 'Öyrətmə: portalda düyməyə klikləyin';
    return { ok: true, stage: this.stage };
  }

  async extractTable({ companyId, portal, docType, frameIndex = 0, selector, nextSelector = '', maxPages = 5, saveToDb = false }) {
    if (!this.page || this.page.isClosed()) throw new Error('Aktiv brauzer pəncərəsi yoxdur.');
    const frames = this.page.frames();
    const frame = frames[frameIndex] || this.page.mainFrame();
    const syncId = saveToDb ? db.createSyncRun(companyId, portal, 'Məlumatlar toplanır') : null;
    try {
      this.stage = 'Məlumatlar toplanır';
      const allHeaders = [];
      const allRows = [];
      let pageNum = 0;
      let prevSig = '';

      while (pageNum < maxPages) {
        pageNum++;
        const res = await frame.evaluate((sel) => {
          const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
          const el = document.querySelector(sel);
          if (!el) return null;
          let headers = [];
          let rows = [];
          if (el.tagName === 'TABLE') {
            const trs = [...el.querySelectorAll('tr')];
            const headTr = el.querySelector('thead tr') || trs[0];
            if (headTr) headers = [...headTr.querySelectorAll('th,td')].map((c) => clean(c.innerText));
            const bodyTrs = [...el.querySelectorAll('tbody tr')];
            const dataTrs = bodyTrs.length ? bodyTrs : trs.slice(1);
            rows = dataTrs.map((tr) => [...tr.querySelectorAll('td,th')].map((c) => clean(c.innerText))).filter((r) => r.some(Boolean));
          } else {
            headers = [...el.querySelectorAll('[role="columnheader"]')].map((c) => clean(c.innerText));
            rows = [...el.querySelectorAll('[role="row"]')]
              .filter((r) => r.querySelector('[role="gridcell"]'))
              .map((r) => [...r.querySelectorAll('[role="gridcell"]')].map((c) => clean(c.innerText)))
              .filter((r) => r.some(Boolean));
          }
          return { headers, rows };
        }, selector);

        if (!res) throw new Error(`Cədvəl tapılmadı (${selector}).`);
        if (!allHeaders.length) allHeaders.push(...res.headers);
        const sig = JSON.stringify(res.rows.slice(0, 2));
        if (pageNum > 1 && sig === prevSig) break;
        prevSig = sig;
        allRows.push(...res.rows);

        if (!nextSelector) break;
        const nextBtn = frame.locator(nextSelector).first();
        const visible = await nextBtn.isVisible().catch(() => false);
        const disabled = await nextBtn.isDisabled().catch(() => true);
        if (!visible || disabled) break;
        await nextBtn.click();
        await this.page.waitForTimeout(1000);
      }

      const normalized = allRows.map((cells) => {
        const obj = {};
        allHeaders.forEach((h, i) => { obj[h || `Sütun_${i + 1}`] = cells[i] ?? ''; });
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

      let dbStats = null;
      if (saveToDb && companyId) {
        this.stage = 'Məlumatlar bazaya yazılır';
        dbStats = db.upsertDocuments(companyId, portal, docType || 'custom_table', normalized, syncId);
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
        this.log(`Bazaya yazıldı: ${dbStats.read_count} oxundu (${dbStats.new_count} yeni, ${dbStats.updated_count} yeniləndi). Backup: ${backup.fileName}`);
      }

      this.stage = 'Tamamlandı';
      return { headers: allHeaders, rows: allRows, pagesRead: pageNum, dbStats };
    } catch (err) {
      this.stage = 'Xəta baş verdi';
      db.logError(companyId, portal, 'extractTable', err.message);
      if (syncId) {
        db.updateSyncRun(syncId, {
          status: 'error',
          stage: 'Xəta baş verdi',
          finished_at: new Date().toISOString(),
          error_text: err.message,
        }, companyId);
      }
      throw err;
    }
  }

  saveJsonCapture({ companyId, portal, docType, captureId }) {
    const cap = this.recentJson.find((x) => x.id === captureId);
    if (!cap || !cap.data) throw new Error('JSON cavab tapılmadı.');
    const resolveArr = (root, keyPath) => {
      if (Array.isArray(root)) return root;
      if (!root || typeof root !== 'object' || !keyPath) return [];
      const parts = String(keyPath).split('.');
      let cur = root;
      for (const p of parts) {
        if (!cur || typeof cur !== 'object') return [];
        cur = cur[p];
      }
      return Array.isArray(cur) ? cur : [];
    };
    const arr = resolveArr(cap.data, cap.arrayKey);
    if (!Array.isArray(arr) || !arr.length) throw new Error('JSON içində cədvəl massivi tapılmadı.');

    const cid = Number(companyId || 0) || db.listCompanies()[0]?.id || 0;
    if (!cid) throw new Error('Aktiv şirkət bazası tapılmadı.');
    const preDaily = db.ensureDailyBackup(cid);
    if (preDaily) this.log(`Gündəlik avtomatik backup (yükləmədən əvvəl): ${preDaily.fileName}`);

    const syncId = db.createSyncRun(cid, portal, 'Portal siyahısı oxunur');
    const normalized = arr.map((row) => {
      const scalar = (v) => {
        if (v == null) return '';
        if (typeof v === 'object') {
          const name = v.name || v.fullName || v.title || '';
          const tin = v.tin || v.voen || '';
          if (tin && name) return `${tin} / ${name}`;
          return String(name || tin || '').trim();
        }
        return String(v).trim();
      };
      const findVal = (rx) => {
        const entry = Object.entries(row || {}).find(([k, v]) => rx.test(k) && v != null && scalar(v) !== '');
        return entry ? scalar(entry[1]) : '';
      };
      const cpNested = scalar(row?.sender) || scalar(row?.receiver) || scalar(row?.counterparty) || scalar(row?.taxpayer);
      return {
        external_id: findVal(/^(id|uid|guid|invoiceId|contractId)$/i),
        doc_no: findVal(/serialNumber|invoiceNumber|docNo|contractNo|number|nomr|seriya/i) || findVal(/no|num|ser|doc|contract/i),
        doc_date: findVal(/createdAt|creationDate|docDate|issueDate|sendDate|date|tarix/i),
        counterparty: cpNested || findVal(/taxpayerName|companyName|name|ad|company|taxpayer|employee/i),
        status: findVal(/status|state/i),
        raw: row,
      };
    });
    const stats = db.upsertDocuments(cid, portal, docType || 'json_capture', normalized, syncId);
    const backup = db.createBackup(null, cid);
    db.updateSyncRun(syncId, {
      status: 'completed',
      stage: 'Tamamlandı',
      finished_at: new Date().toISOString(),
      read_count: stats.read_count,
      new_count: stats.new_count,
      updated_count: stats.updated_count,
      unchanged_count: stats.unchanged_count,
    }, cid);
    this.log(`Portal siyahısı bazaya yazıldı: ${stats.new_count} yeni, ${stats.updated_count} yeniləndi. Backup: ${backup.fileName}`);
    return { stats, backup };
  }
}

module.exports = new RpaManager();
