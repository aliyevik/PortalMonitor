const API = 'http://127.0.0.1:8780';

async function postApi(path, body) {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  return res.json();
}

async function getApi(path) {
  const res = await fetch(`${API}${path}`);
  return res.json();
}

function detectPortal(url) {
  const u = String(url || '').toLowerCase();
  if (u.includes('e-taxes.gov.az')) return 'vergi';
  if (u.includes('e-social.gov.az') || u.includes('sosial.gov.az')) return 'emas';
  if (u.includes('isb.az')) return 'isb';
  return 'vergi';
}

async function getPortalTab(onlyEtaxes = false) {
  const patterns = onlyEtaxes
    ? ['https://*.e-taxes.gov.az/*']
    : ['https://*.e-taxes.gov.az/*', 'https://*.e-social.gov.az/*', 'https://*.sosial.gov.az/*', 'https://*.isb.az/*'];
  const tabs = await chrome.tabs.query({ url: patterns });
  if (!tabs.length) return null;
  const sorted = [...tabs].sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  return sorted.find((t) => t.active) || sorted[0];
}

async function execMain(tabId, func, args = []) {
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func, args });
  return result;
}

// ---------------------------------------------------------------- page-side functions (run in e-taxes MAIN world)
// Each function is serialized by Chrome, so helpers are duplicated inside.

async function pageListInvoices(options) {
  const statusEl = document.getElementById('__pmStatusTxt');
  const setStatus = (t) => { if (statusEl) statusEl.textContent = t; };
  const getAuth = () => {
    const r = localStorage.getItem('aztax-jwt') || '';
    return r.startsWith('Bearer ') ? r : `Bearer ${r}`;
  };
  const renew = async () => {
    try {
      const r = await fetch('/api/po/auth/public/v1/renew', { method: 'POST', headers: { 'x-authorization': getAuth() }, credentials: 'include' });
      const h = r.ok && r.headers.get('x-authorization');
      if (!h) return false;
      const raw0 = localStorage.getItem('aztax-jwt') || '';
      const tok = h.replace(/^Bearer\s+/i, '');
      localStorage.setItem('aztax-jwt', raw0.startsWith('Bearer ') ? `Bearer ${tok}` : tok);
      return true;
    } catch (_) { return false; }
  };
  const apiFetch = async (url, init = {}) => {
    const mk = () => {
      const h = new Headers(init.headers || {});
      h.set('x-authorization', getAuth());
      if (init.body && !h.has('content-type')) h.set('content-type', 'application/json');
      return fetch(url, { ...init, headers: h, credentials: 'include' });
    };
    let r = await mk();
    if (r.status === 401 && await renew()) r = await mk();
    return r;
  };

  if (!localStorage.getItem('aztax-jwt')) {
    return { ok: false, error: 'e-Taxes sessiyası tapılmadı. Əvvəlcə ASAN İmza ilə daxil olun.' };
  }

  let activeTaxpayer = {};
  try {
    const b64 = getAuth().replace(/^Bearer\s+/i, '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const txt = new TextDecoder().decode(Uint8Array.from(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')), (c) => c.charCodeAt(0)));
    const claims = JSON.parse(txt);
    activeTaxpayer = { voen: String(claims.voen || ''), name: String(claims.organizationName || claims.fullName || '') };
  } catch (_) {}

  const viewMatch = location.pathname.match(/\/eportal\/invoice\/view\/([^/?#]+)/);
  if (viewMatch && !options.dateFrom && options.singleIfOpen) {
    const sp = new URLSearchParams(location.search);
    return { ok: true, activeTaxpayer, targets: [{ id: viewMatch[1], sourceSystem: sp.get('source') || 'avis' }] };
  }

  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const todayIso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const rawFrom = options.dateFrom ? String(options.dateFrom).slice(0, 10) : '';
  const rawTo = options.dateTo ? String(options.dateTo).slice(0, 10) : '';
  const hasExplicitDates = Boolean(rawFrom || rawTo);
  const dateFrom = rawFrom || (rawTo ? '2000-01-01' : `${now.getFullYear()}-01-01`);
  const dateTo = rawTo || todayIso;
  if (dateFrom > dateTo) {
    return { ok: false, error: `Başlanğıc tarix (${dateFrom}) son tarixdən (${dateTo}) böyük ola bilməz.` };
  }

  const fmt = (iso, addDay) => {
    const d = new Date(`${iso}T00:00:00`);
    if (addDay) d.setDate(d.getDate() + 1);
    return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} 00:00`;
  };
  const extractIso = (item) => {
    const cands = [
      item?.createdAt, item?.creationDate, item?.createdDate, item?.createDate,
      item?.sendDate, item?.sentDate, item?.issueDate, item?.docDate, item?.date,
    ];
    for (const c of cands) {
      const s = String(c || '').trim();
      let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) return `${m[1]}-${m[2]}-${m[3]}`;
      m = s.match(/^(\d{2})[.\-/](\d{2})[.\-/](\d{4})/);
      if (m) return `${m[3]}-${m[2]}-${m[1]}`;
    }
    return '';
  };
  const dirs = (!options.docType || options.docType === 'both') ? ['gelen_qaime', 'geden_qaime'] : [options.docType];

  const targets = [];
  const seen = new Set();
  const counts = {};
  let rawTotal = 0;
  let filteredOutCount = 0;

  for (const dir of dirs) {
    const isOut = dir === 'geden_qaime';
    counts[dir] = 0;
    let offset = 0;
    for (;;) {
      setStatus(`${isOut ? 'Göndərilənlər' : 'Gələnlər'} siyahısı: ${offset}...`);
      const resp = await apiFetch(`/api/po/invoice/public/v2/invoice/${isOut ? 'find.outbox' : 'find.inbox'}`, {
        method: 'POST',
        body: JSON.stringify({
          sortBy: 'creationDate', sortAsc: false,
          creationDateFrom: fmt(dateFrom, false), creationDateTo: fmt(dateTo, true),
          actionOwner: null, amountFrom: null, amountTo: null,
          maxCount: 50, offset,
          productCode: null, productName: null,
          receiverName: null, receiverTin: null, senderName: null, senderTin: null,
          serialNumber: null, types: ['current', 'corrected'],
        }),
      });
      if (!resp.ok) {
        const t = await resp.text().catch(() => '');
        return { ok: false, error: `${isOut ? 'Göndərilənlər' : 'Gələnlər'} siyahısı oxunmadı: HTTP ${resp.status} ${t.slice(0, 150)}` };
      }
      const json = await resp.json();
      const list = Array.isArray(json.invoices) ? json.invoices : [];
      for (const inv of list) {
        if (inv.id && !seen.has(inv.id)) {
          seen.add(inv.id);
          rawTotal++;
          const invDate = extractIso(inv);
          if (invDate && (invDate < dateFrom || invDate > dateTo)) {
            filteredOutCount++;
            continue;
          }
          targets.push({ id: inv.id, sourceSystem: inv.sourceSystem || 'avis', listMeta: inv, dir, invDate });
          counts[dir]++;
        }
      }
      offset += list.length;
      if (!list.length || json.hasMore === false || list.length < 50 || offset >= 10000) break;
    }
  }
  setStatus(`Siyahı hazırdır: ${targets.length} qaimə`);
  return { ok: true, activeTaxpayer, targets, counts, dateFrom, dateTo, hasExplicitDates, rawTotal, filteredOutCount };
}

async function pageFetchDetails(batch, startIdx, total) {
  const statusEl = document.getElementById('__pmStatusTxt');
  const setStatus = (t) => { if (statusEl) statusEl.textContent = t; };
  const getAuth = () => {
    const r = localStorage.getItem('aztax-jwt') || '';
    return r.startsWith('Bearer ') ? r : `Bearer ${r}`;
  };
  const renew = async () => {
    try {
      const r = await fetch('/api/po/auth/public/v1/renew', { method: 'POST', headers: { 'x-authorization': getAuth() }, credentials: 'include' });
      const h = r.ok && r.headers.get('x-authorization');
      if (!h) return false;
      const raw0 = localStorage.getItem('aztax-jwt') || '';
      const tok = h.replace(/^Bearer\s+/i, '');
      localStorage.setItem('aztax-jwt', raw0.startsWith('Bearer ') ? `Bearer ${tok}` : tok);
      return true;
    } catch (_) { return false; }
  };
  const apiFetch = async (url) => {
    const mk = () => fetch(url, { headers: { 'x-authorization': getAuth() }, credentials: 'include' });
    let r = await mk();
    if (r.status === 401 && await renew()) r = await mk();
    return r;
  };

  const invoices = [];
  const errors = [];
  for (let i = 0; i < batch.length; i++) {
    const t = batch[i];
    setStatus(`Qaimə tərkibi: ${startIdx + i + 1} / ${total}`);
    try {
      let r = await apiFetch(`/api/po/invoice/public/v2/invoice/${encodeURIComponent(t.id)}?sourceSystem=${encodeURIComponent(t.sourceSystem || 'avis')}`);
      if (r.status === 404 || r.status === 400) r = await apiFetch(`/api/po/invoice/public/v1/invoice/${encodeURIComponent(t.id)}`);
      if (!r.ok) { errors.push(`${t.listMeta?.serialNumber || t.id}: HTTP ${r.status}`); continue; }
      invoices.push({ id: t.id, sourceSystem: t.sourceSystem || 'avis', listMeta: t.listMeta || null, dir: t.dir || null, detail: await r.json() });
    } catch (e) {
      errors.push(`${t.listMeta?.serialNumber || t.id}: ${e.message}`);
    }
    await new Promise((res) => setTimeout(res, 60));
  }
  return { invoices, errors };
}

// ---------------------------------------------------------------- jobs

let cmdBusy = false;
let pollRunning = false;
let pollRetryTimer = null;

async function setTabStatus(tabId, text) {
  try {
    await execMain(tabId, (txt) => {
      const el = document.getElementById('__pmStatusTxt');
      if (el) el.textContent = txt;
    }, [text]);
  } catch (_) {}
}

async function fetchAndSaveBatches(tabId, opts) {
  const targets = opts.targets || [];
  if (!targets.length) return { ok: true, dbStats: { read_count: 0, new_count: 0, updated_count: 0, unchanged_count: 0 } };
  const jobId = `job_${Date.now()}`;
  const BATCH = 20;
  let lastRes = null;
  for (let i = 0; i < targets.length; i += BATCH) {
    if (lastRes?.abort) break;
    const pollChk = await getApi('/api/ext/poll').catch(() => null);
    if (pollChk?.abort) {
      await setTabStatus(tabId, '⏹ Yükləmə dayandırıldı');
      return lastRes || { ok: true, aborted: true };
    }
    const batch = targets.slice(i, i + BATCH);
    const det = await execMain(tabId, pageFetchDetails, [batch, i, targets.length]);
    const isLast = i + BATCH >= targets.length;
    lastRes = await postApi('/api/ext/save-full-invoices', {
      jobId,
      final: isLast,
      companyId: opts.companyId || null,
      activeTaxpayer: opts.activeTaxpayer || null,
      docType: opts.docType || 'both',
      dateFrom: opts.dateFrom || null,
      dateTo: opts.dateTo || null,
      strictDateFilter: Boolean(opts.strictDateFilter),
      skippedUnchanged: opts.skippedUnchanged || 0,
      excludedSummary: opts.excludedSummary || null,
      invoices: det?.invoices || [],
      errors: det?.errors || [],
      progress: {
        done: Math.min(i + BATCH, targets.length),
        total: targets.length,
        counts: opts.counts || {},
        skippedUnchanged: opts.skippedUnchanged || 0,
      },
    });
    if (lastRes?.abort) {
      await setTabStatus(tabId, '⏹ Yükləmə dayandırıldı');
      return lastRes;
    }
  }
  const st = lastRes?.dbStats;
  if (st) {
    await setTabStatus(tabId, `✓ ${st.new_count} yeni, ${st.updated_count} yenilənən yazıldı`);
  }
  return lastRes || { ok: true };
}

async function inspectPortalFrames(tabId) {
  const execResults = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => {
      const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
      const buildSelector = (el) => {
        if (el.id) return `#${CSS.escape(el.id)}`;
        const tag = el.tagName.toLowerCase();
        const cls = [...el.classList].filter((c) => c && !c.startsWith('__')).slice(0, 2).map((c) => `.${CSS.escape(c)}`).join('');
        return `${tag}${cls}`;
      };
      const tables = [];
      document.querySelectorAll('table').forEach((tbl, tIdx) => {
        const trs = [...tbl.querySelectorAll('tr')];
        if (!trs.length) return;
        const headTr = tbl.querySelector('thead tr') || trs[0];
        const headers = [...headTr.querySelectorAll('th,td')].map((c) => clean(c.innerText));
        const bodyTrs = [...tbl.querySelectorAll('tbody tr')];
        const rows = (bodyTrs.length ? bodyTrs : trs.slice(1)).map((tr) => [...tr.querySelectorAll('td,th')].map((c) => clean(c.innerText))).filter((r) => r.some(Boolean));
        if (!headers.some(Boolean) && !rows.length) return;
        tables.push({ kind: 'table', frameUrl: location.href, index: tIdx, selector: buildSelector(tbl), headers, rowCount: rows.length, sampleRows: rows.slice(0, 5) });
      });

      // Best-effort VÖEN / company detection for ƏMAS / İSB / Vergi header
      let activeTaxpayer = null;
      const bodyTxt = (document.body?.innerText || '').slice(0, 5000);
      const voenMatch = bodyTxt.match(/VÖEN\s*[:№#-]?\s*(\d{10})/i);
      if (voenMatch) {
        let compName = '';
        const lines = bodyTxt.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
        const vIdx = lines.findIndex((l) => l.includes(voenMatch[1]));
        if (vIdx > 0 && /MMC|QSC|ASC|FİLIAL|MƏHDUD|AÇIQ|QAPALI|FİZİKİ|ŞİRKƏT/i.test(lines[vIdx - 1])) {
          compName = lines[vIdx - 1];
        } else {
          const nameLine = lines.find((l) => !/VÖEN/i.test(l) && /(MMC|QSC|ASC|MƏHDUD MƏSULİYYƏTLİ|FILIAL|FİLIAL)/i.test(l));
          if (nameLine) compName = nameLine;
        }
        activeTaxpayer = { voen: voenMatch[1], name: compName.slice(0, 120) };
      }
      return { tables, activeTaxpayer };
    },
  });
  const allTables = [];
  let activeTaxpayer = null;
  execResults.forEach((r, idx) => {
    (r.result?.tables || []).forEach((t) => allTables.push({ ...t, frameIndex: idx }));
    if (!activeTaxpayer && r.result?.activeTaxpayer?.voen) {
      activeTaxpayer = r.result.activeTaxpayer;
    }
  });
  return { frameCount: execResults.length, tables: allTables, activeTaxpayer };
}

async function runAnalyzeInvoices(cmd, autoExecute = false) {
  const tab = await getPortalTab(autoExecute);
  if (!tab) {
    const msg = autoExecute
      ? 'Açıq e-taxes tabı tapılmadı. new.e-taxes.gov.az-ı Chrome-da açıb daxil olun.'
      : 'Açıq portal tabı tapılmadı. Chrome-da Vergi (e-taxes), ƏMAS və ya İSB tabını açın.';
    await postApi('/api/ext/error', { message: msg });
    return { ok: false, error: msg };
  }
  const portal = detectPortal(tab.url);

  if (portal !== 'vergi') {
    await setTabStatus(tab.id, `${portal.toUpperCase()} tabı analiz edilir...`);
    const insp = await inspectPortalFrames(tab.id);
    const analyzed = await postApi('/api/ext/analyze-portal', {
      portal,
      url: tab.url,
      title: tab.title,
      companyId: cmd.companyId || null,
      activeTaxpayer: insp.activeTaxpayer,
      frameCount: insp.frameCount,
      tables: insp.tables,
    });
    const s = analyzed?.summary || {};
    await setTabStatus(tab.id, `${portal.toUpperCase()}: ${s.tablesCount || 0} cədvəl tapıldı`);
    return { ok: true, summary: s };
  }

  await setTabStatus(tab.id, 'Portal analiz edilir...');
  const lst = await execMain(tab.id, pageListInvoices, [{
    docType: cmd.docType || 'both',
    dateFrom: cmd.dateFrom || null,
    dateTo: cmd.dateTo || null,
    singleIfOpen: Boolean(cmd.singleIfOpen),
  }]);
  if (!lst?.ok) {
    const msg = lst?.error || 'Siyahı oxunmadı.';
    await postApi('/api/ext/error', { message: msg });
    await setTabStatus(tab.id, `⚠ ${msg}`);
    return { ok: false, error: msg };
  }
  const analyzed = await postApi('/api/ext/analyze-invoices', {
    companyId: cmd.companyId || null,
    activeTaxpayer: lst.activeTaxpayer || null,
    docType: cmd.docType || 'both',
    dateFrom: lst.dateFrom || null,
    dateTo: lst.dateTo || null,
    hasExplicitDates: Boolean(lst.hasExplicitDates),
    rawTotal: lst.rawTotal ?? (lst.targets || []).length,
    filteredOutCount: lst.filteredOutCount || 0,
    counts: lst.counts || {},
    targets: lst.targets || [],
  });
  const s = analyzed?.summary || {};
  await setTabStatus(tab.id, s.toFetchCount > 0
    ? `Analiz: ${s.newCount} yeni, ${s.changedCount} yenilənən (bazada ${s.unchangedCount})`
    : (s.portalTotal ? `✓ Baza aktualdır (${s.unchangedCount} qaimə)` : 'Seçilmiş dövrdə qaimə yoxdur'));

  if (autoExecute) {
    const targets = cmd.forceAll ? (lst.targets || []) : (analyzed.incrementalTargets || []);
    if (!targets.length) {
      return { ok: true, upToDate: true, summary: s };
    }
    const res = await fetchAndSaveBatches(tab.id, {
      companyId: s.companyId || cmd.companyId || null,
      activeTaxpayer: lst.activeTaxpayer || null,
      docType: cmd.docType || 'both',
      dateFrom: lst.dateFrom || null,
      dateTo: lst.dateTo || null,
      strictDateFilter: Boolean(lst.hasExplicitDates),
      targets,
      counts: lst.counts || {},
      skippedUnchanged: cmd.forceAll ? 0 : (s.unchangedCount || 0),
      excludedSummary: {
        deletedCount: s.deletedCount || 0,
        canceledCount: s.canceledCount || 0,
        excludedTotal: s.excludedTotal || 0,
        excludedByDir: s.excludedByDir || {},
      },
    });
    return { ok: true, summary: s, dbStats: res?.dbStats || null };
  }
  return { ok: true, summary: s };
}

async function runFetchSelectedInvoices(cmd) {
  const tab = await getPortalTab(true);
  if (!tab) {
    await postApi('/api/ext/error', { message: 'Açıq e-taxes tabı tapılmadı. new.e-taxes.gov.az-ı Chrome-da açıb daxil olun.' });
    return;
  }
  await fetchAndSaveBatches(tab.id, cmd);
}

async function runFetchFullInvoices(cmd) {
  return runAnalyzeInvoices(cmd, true);
}

async function runExtractFromTab(cmd) {
  const tab = await getPortalTab(false);
  if (!tab) {
    await postApi('/api/ext/error', { message: 'Açıq Vergi / ƏMAS / İSB tabı tapılmadı.' });
    return;
  }
  const selector = cmd.selector || 'table';
  const execResults = await chrome.scripting.executeScript({
    target: { tabId: tab.id, allFrames: true },
    args: [selector],
    func: (sel) => {
      const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
      const tbl = document.querySelector(sel);
      if (!tbl) return null;
      const trs = [...tbl.querySelectorAll('tr')];
      const headTr = tbl.querySelector('thead tr') || trs[0];
      const headers = headTr ? [...headTr.querySelectorAll('th,td')].map((c) => clean(c.innerText)) : [];
      const bodyTrs = [...tbl.querySelectorAll('tbody tr')];
      const rows = (bodyTrs.length ? bodyTrs : trs.slice(1))
        .map((tr) => [...tr.querySelectorAll('td,th')].map((c) => clean(c.innerText)))
        .filter((r) => r.some(Boolean));
      return { headers, rows };
    },
  });
  const found = execResults.map((r) => r.result).find((x) => x && x.rows?.length);
  if (!found) {
    await postApi('/api/ext/error', { message: `Cədvəl tapılmadı və ya boşdur (${selector}).` });
    return;
  }
  await postApi('/api/ext/extract-result', {
    companyId: cmd.companyId,
    portal: cmd.portal || detectPortal(tab.url),
    docType: cmd.docType || 'custom_table',
    headers: found.headers,
    rows: found.rows,
    saveToDb: Boolean(cmd.saveToDb),
  });
}

async function runInspect() {
  const tab = await getPortalTab(false);
  if (!tab) {
    await postApi('/api/ext/error', { message: 'Açıq Vergi / ƏMAS / İSB tabı tapılmadı.' });
    return;
  }
  const insp = await inspectPortalFrames(tab.id);
  await postApi('/api/ext/inspect-result', {
    url: tab.url, title: tab.title, portal: detectPortal(tab.url), frameCount: insp.frameCount, tables: insp.tables,
  });
}

async function runCommand(cmd) {
  if (!cmd) return;
  if (cmd.action === 'analyze_invoices') return runAnalyzeInvoices(cmd, false);
  if (cmd.action === 'fetch_selected_invoices') return runFetchSelectedInvoices(cmd);
  if (cmd.action === 'fetch_full_invoices') return runFetchFullInvoices(cmd);
  if (cmd.action === 'extract') return runExtractFromTab(cmd);
  if (cmd.action === 'inspect') return runInspect();
  if (cmd.action === 'pick') {
    const tab = await getPortalTab(false);
    if (!tab) return postApi('/api/ext/error', { message: 'Açıq portal tabı tapılmadı.' });
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.tabs.sendMessage(tab.id, { type: 'PM_PICK', mode: cmd.mode || 'table' }).catch(() => {});
  }
}

async function startPollLoop() {
  if (pollRunning) return;
  pollRunning = true;
  if (pollRetryTimer) {
    clearTimeout(pollRetryTimer);
    pollRetryTimer = null;
  }
  try {
    for (;;) {
      const res = await getApi('/api/ext/poll?wait=25000');
      if (res?.ok && res.command && !cmdBusy) {
        cmdBusy = true;
        try {
          await runCommand(res.command);
        } catch (cmdErr) {
          await postApi('/api/ext/error', { message: `Əməliyyat xətası: ${cmdErr.message}` }).catch(() => {});
        } finally {
          cmdBusy = false;
        }
      }
    }
  } catch (_) {
    // Server offline or restarting; retry quietly in 2.5s
    pollRetryTimer = setTimeout(() => { startPollLoop(); }, 2500);
  } finally {
    pollRunning = false;
  }
}

// ---------------------------------------------------------------- messaging

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'PM_WAKE') {
    startPollLoop();
    sendResponse({ ok: true });
    return false;
  }
  if (msg.type === 'PM_FORWARD_JSON') {
    postApi('/api/ext/json-capture', { portal: detectPortal(sender.tab?.url), capture: msg.capture }).catch(() => {});
    return false;
  }
  if (msg.type === 'PM_FORWARD_PICK') {
    postApi('/api/ext/picked', { picked: msg.picked }).catch(() => {});
    return false;
  }
  if (msg.type === 'PM_ANALYZE_INVOICES') {
    if (cmdBusy) { sendResponse({ ok: false, error: 'Başqa əməliyyat davam edir.' }); return false; }
    cmdBusy = true;
    runAnalyzeInvoices({ docType: msg.docType || 'both', singleIfOpen: Boolean(msg.singleIfOpen) }, false)
      .then((res) => sendResponse(res))
      .catch((e) => sendResponse({ ok: false, error: e.message }))
      .finally(() => { cmdBusy = false; });
    return true;
  }
  if (msg.type === 'PM_FETCH_FULL_INVOICES') {
    if (cmdBusy) { sendResponse({ ok: false, error: 'Başqa yükləmə davam edir.' }); return false; }
    cmdBusy = true;
    runFetchFullInvoices({ docType: msg.docType || 'both', singleIfOpen: Boolean(msg.singleIfOpen) })
      .then((res) => sendResponse(res))
      .catch((e) => {
        postApi('/api/ext/error', { message: e.message }).catch(() => {});
        sendResponse({ ok: false, error: e.message });
      })
      .finally(() => { cmdBusy = false; });
    return true;
  }
  if (msg.type === 'PM_RUN_INSPECT') {
    runInspect().then(() => sendResponse({ ok: true })).catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
  if (msg.type === 'PM_START_PICK') {
    runCommand({ action: 'pick', mode: msg.mode || 'table' }).then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'pm-ui' || port.name === 'pm-portal') {
    startPollLoop();
    port.onMessage.addListener(() => startPollLoop());
  }
});

function ensureHeartbeatAlarm() {
  try {
    chrome.alarms.create('pm-heartbeat', { periodInMinutes: 0.5 });
  } catch (_) {}
}

chrome.alarms?.onAlarm.addListener((alarm) => {
  if (alarm?.name === 'pm-heartbeat') startPollLoop();
});

chrome.runtime.onStartup?.addListener(() => {
  ensureHeartbeatAlarm();
  startPollLoop();
});

chrome.runtime.onInstalled?.addListener(() => {
  ensureHeartbeatAlarm();
  startPollLoop();
});

chrome.tabs?.onUpdated.addListener((_tabId, info, tab) => {
  if (info.status === 'complete' && /e-taxes\.gov\.az|sosial\.gov\.az|isb\.az/i.test(tab?.url || '')) {
    startPollLoop();
  }
});

ensureHeartbeatAlarm();
startPollLoop();
