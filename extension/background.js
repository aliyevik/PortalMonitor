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
  if (u.includes('sosial.gov.az')) return 'emas';
  if (u.includes('isb.az')) return 'isb';
  return 'vergi';
}

async function getPortalTab(onlyEtaxes = false) {
  const patterns = onlyEtaxes
    ? ['https://*.e-taxes.gov.az/*']
    : ['https://*.e-taxes.gov.az/*', 'https://*.sosial.gov.az/*', 'https://*.isb.az/*'];
  const tabs = await chrome.tabs.query({ url: patterns });
  if (!tabs.length) return null;
  return tabs.find((t) => t.active) || tabs[tabs.length - 1];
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
  const dateFrom = options.dateFrom || `${now.getFullYear()}-01-01`;
  const dateTo = options.dateTo || `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const fmt = (iso, addDay) => {
    const d = new Date(`${iso}T00:00:00`);
    if (addDay) d.setDate(d.getDate() + 1);
    return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} 00:00`;
  };
  const dirs = (!options.docType || options.docType === 'both') ? ['gelen_qaime', 'geden_qaime'] : [options.docType];

  const targets = [];
  const seen = new Set();
  const counts = {};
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
          targets.push({ id: inv.id, sourceSystem: inv.sourceSystem || 'avis', listMeta: inv, dir });
          counts[dir]++;
        }
      }
      offset += list.length;
      if (!list.length || json.hasMore === false || list.length < 50 || offset >= 10000) break;
    }
  }
  setStatus(`Siyahı hazırdır: ${targets.length} qaimə`);
  return { ok: true, activeTaxpayer, targets, counts, dateFrom, dateTo };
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

let busy = false;

async function runFetchFullInvoices(cmd) {
  const tab = await getPortalTab(true);
  if (!tab) {
    await postApi('/api/ext/error', { message: 'Açıq e-taxes tabı tapılmadı. new.e-taxes.gov.az-ı Chrome-da açıb daxil olun.' });
    return;
  }
  const lst = await execMain(tab.id, pageListInvoices, [{
    docType: cmd.docType || 'both',
    dateFrom: cmd.dateFrom || null,
    dateTo: cmd.dateTo || null,
    singleIfOpen: Boolean(cmd.singleIfOpen),
  }]);
  if (!lst?.ok) {
    await postApi('/api/ext/error', { message: lst?.error || 'Siyahı oxunmadı.' });
    return;
  }
  const targets = lst.targets || [];
  if (!targets.length) {
    await postApi('/api/ext/error', { message: `Seçilmiş dövrdə (${lst.dateFrom} – ${lst.dateTo}) qaimə tapılmadı.` });
    return;
  }

  const jobId = `job_${Date.now()}`;
  const BATCH = 20;
  for (let i = 0; i < targets.length; i += BATCH) {
    const batch = targets.slice(i, i + BATCH);
    const det = await execMain(tab.id, pageFetchDetails, [batch, i, targets.length]);
    const isLast = i + BATCH >= targets.length;
    await postApi('/api/ext/save-full-invoices', {
      jobId,
      final: isLast,
      companyId: cmd.companyId || null,
      activeTaxpayer: lst.activeTaxpayer || null,
      docType: cmd.docType || 'both',
      invoices: det?.invoices || [],
      errors: det?.errors || [],
      progress: { done: Math.min(i + BATCH, targets.length), total: targets.length, counts: lst.counts || {} },
    });
  }
}

async function runInspect() {
  const tab = await getPortalTab(false);
  if (!tab) {
    await postApi('/api/ext/error', { message: 'Açıq Vergi / ƏMAS / İSB tabı tapılmadı.' });
    return;
  }
  const execResults = await chrome.scripting.executeScript({
    target: { tabId: tab.id, allFrames: true },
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
      return { tables };
    },
  });
  const allTables = [];
  execResults.forEach((r, idx) => (r.result?.tables || []).forEach((t) => allTables.push({ ...t, frameIndex: idx })));
  await postApi('/api/ext/inspect-result', {
    url: tab.url, title: tab.title, portal: detectPortal(tab.url), frameCount: execResults.length, tables: allTables,
  });
}

async function runCommand(cmd) {
  if (!cmd) return;
  if (cmd.action === 'fetch_full_invoices') return runFetchFullInvoices(cmd);
  if (cmd.action === 'inspect') return runInspect();
  if (cmd.action === 'pick') {
    const tab = await getPortalTab(false);
    if (!tab) return postApi('/api/ext/error', { message: 'Açıq portal tabı tapılmadı.' });
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.tabs.sendMessage(tab.id, { type: 'PM_PICK', mode: cmd.mode || 'table' }).catch(() => {});
  }
}

async function pollOnce() {
  if (busy) return;
  busy = true;
  try {
    const res = await getApi('/api/ext/poll');
    if (res.ok && res.command) await runCommand(res.command);
  } catch (e) {
    try { await postApi('/api/ext/error', { message: `Bağlayıcı xətası: ${e.message}` }); } catch (_) {}
  } finally {
    busy = false;
  }
}

// ---------------------------------------------------------------- messaging

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'PM_WAKE') {
    pollOnce();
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
  if (msg.type === 'PM_FETCH_FULL_INVOICES') {
    if (busy) { sendResponse({ ok: false, error: 'Başqa yükləmə davam edir.' }); return false; }
    busy = true;
    runFetchFullInvoices({ docType: msg.docType || 'both', singleIfOpen: Boolean(msg.singleIfOpen) })
      .catch((e) => postApi('/api/ext/error', { message: e.message }).catch(() => {}))
      .finally(() => { busy = false; });
    sendResponse({ ok: true, started: true });
    return false;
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
  if (port.name === 'pm-ui') {
    port.onMessage.addListener(() => pollOnce());
  }
});

setInterval(pollOnce, 1500);
