const { BrowserWindow, session, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');

const PARTITION = 'persist:portalmonitor';
const HOOK_JS = fs.readFileSync(path.join(__dirname, 'extension', 'hook.js'), 'utf8');

const PAGE_OVERLAY_JS = `
(function () {
  if (window !== window.top || !document.body) return;
  if (document.getElementById('__pmFloatingBar')) return;

  const bar = document.createElement('div');
  bar.id = '__pmFloatingBar';
  bar.style.cssText = [
    'position:fixed', 'right:16px', 'bottom:16px', 'z-index:2147483646',
    'background:#0f243e', 'color:#fff', 'padding:8px 12px', 'border-radius:10px',
    'box-shadow:0 6px 20px rgba(15,36,62,0.35)', 'font-family:Segoe UI,sans-serif',
    'font-size:12px', 'display:flex', 'align-items:center', 'gap:8px',
  ].join(';');
  bar.innerHTML =
    '<span style="font-weight:700;">PortalMonitor</span>' +
    '<button id="__pmGoVergi" style="background:rgba(255,255,255,0.14);color:#fff;border:none;border-radius:5px;padding:4px 8px;cursor:pointer;font-size:11px;">Vergi</button>' +
    '<button id="__pmGoEmas" style="background:rgba(255,255,255,0.14);color:#fff;border:none;border-radius:5px;padding:4px 8px;cursor:pointer;font-size:11px;">ƏMAS</button>' +
    '<button id="__pmGoIsb" style="background:rgba(255,255,255,0.14);color:#fff;border:none;border-radius:5px;padding:4px 8px;cursor:pointer;font-size:11px;">İSB</button>' +
    '<button id="__pmBtnAnalyze" style="background:#1d63b8;color:#fff;border:none;border-radius:6px;padding:5px 10px;cursor:pointer;font-weight:600;">Tanıt / Analiz et</button>' +
    '<button id="__pmBtnFullInv" style="background:#16a34a;color:#fff;border:none;border-radius:6px;padding:5px 10px;cursor:pointer;font-weight:600;">Yenilərini Yüklə</button>' +
    '<span id="__pmStatusTxt" style="opacity:0.95;"></span>' +
    '<button id="__pmBtnHideBar" title="Yığcamlaşdır" style="background:rgba(255,255,255,0.18);color:#fff;border:none;border-radius:6px;padding:3px 7px;cursor:pointer;font-weight:700;">–</button>';
  document.body.appendChild(bar);

  bar.querySelector('#__pmGoVergi')?.addEventListener('click', () => { location.href = 'https://new.e-taxes.gov.az/eportal/login'; });
  bar.querySelector('#__pmGoEmas')?.addEventListener('click', () => { location.href = 'https://eroom.e-social.gov.az/core.dashboard'; });
  bar.querySelector('#__pmGoIsb')?.addEventListener('click', () => { location.href = 'https://isb.az/'; });

  const st = bar.querySelector('#__pmStatusTxt');
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data) return;
    if (e.data.__pmType === 'QUICK_ANALYZE_RES') {
      const res = e.data.res;
      if (res?.ok && res.summary) {
        const s = res.summary;
        st.textContent = s.toFetchCount > 0
          ? 'Bazada ' + s.unchangedCount + ' var · Yeni: ' + s.newCount + (s.changedCount ? ' (+' + s.changedCount + ' yenilənən)' : '')
          : '✓ Baza aktualdır (' + s.unchangedCount + ' qaimə)';
      } else {
        st.textContent = '⚠ ' + (res?.error || 'Xəta');
      }
    }
    if (e.data.__pmType === 'QUICK_FETCH_RES') {
      const res = e.data.res;
      if (res?.upToDate) {
        st.textContent = '✓ Baza aktualdır (' + (res.summary?.unchangedCount || 0) + ' qaimə)';
      } else if (res?.ok && res.dbStats) {
        st.textContent = '✓ ' + res.dbStats.new_count + ' yeni, ' + res.dbStats.updated_count + ' yenilənən yazıldı';
      } else {
        st.textContent = '⚠ ' + (res?.error || 'Xəta');
      }
    }
  });

  bar.querySelector('#__pmBtnAnalyze').addEventListener('click', () => {
    st.textContent = 'Analiz edilir...';
    window.postMessage({ __pmType: 'QUICK_ANALYZE' }, '*');
  });
  bar.querySelector('#__pmBtnFullInv').addEventListener('click', () => {
    st.textContent = 'Yeni qaimələr yoxlanılır...';
    window.postMessage({ __pmType: 'QUICK_FETCH' }, '*');
  });
  bar.querySelector('#__pmBtnHideBar').addEventListener('click', () => {
    const compact = bar.dataset.compact === '1';
    bar.dataset.compact = compact ? '0' : '1';
    ['#__pmBtnAnalyze', '#__pmBtnFullInv', '#__pmStatusTxt'].forEach((s) => {
      const el = bar.querySelector(s);
      if (el) el.style.display = compact ? '' : 'none';
    });
    bar.querySelector('#__pmBtnHideBar').textContent = compact ? '–' : '+';
  });
})();
`;

function detectPortal(url) {
  const u = String(url || '').toLowerCase();
  if (u.includes('e-taxes.gov.az')) return 'vergi';
  if (u.includes('e-social.gov.az') || u.includes('sosial.gov.az')) return 'emas';
  if (u.includes('isb.az')) return 'isb';
  return 'other';
}

function isAuthPortalUrl(url) {
  return /mygovid\.gov\.az|digital\.login\.gov\.az|asanlogin\.my\.gov\.az|imza\.e-social\.gov\.az/i.test(String(url || ''));
}

function buildListInvoicesCode(options) {
  return `(async function(options) {
    const statusEl = document.getElementById('__pmStatusTxt');
    const setStatus = (t) => { if (statusEl) statusEl.textContent = t; };
    const getAuth = () => {
      const r = localStorage.getItem('aztax-jwt') || '';
      return r.startsWith('Bearer ') ? r : 'Bearer ' + r;
    };
    const renew = async () => {
      try {
        const r = await fetch('/api/po/auth/public/v1/renew', { method: 'POST', headers: { 'x-authorization': getAuth() }, credentials: 'include' });
        const h = r.ok && r.headers.get('x-authorization');
        if (!h) return false;
        const raw0 = localStorage.getItem('aztax-jwt') || '';
        const tok = h.replace(/^Bearer\\s+/i, '');
        localStorage.setItem('aztax-jwt', raw0.startsWith('Bearer ') ? 'Bearer ' + tok : tok);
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
      return { ok: false, error: 'e-Taxes sessiyası tapılmadı. Açılan Portal pəncərəsində ASAN İmza ilə daxil olun.' };
    }

    let activeTaxpayer = {};
    try {
      const b64 = getAuth().replace(/^Bearer\\s+/i, '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const txt = new TextDecoder().decode(Uint8Array.from(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')), (c) => c.charCodeAt(0)));
      const claims = JSON.parse(txt);
      activeTaxpayer = { voen: String(claims.voen || ''), name: String(claims.organizationName || claims.fullName || '') };
    } catch (_) {}

    const viewMatch = location.pathname.match(/\\/eportal\\/invoice\\/view\\/([^/?#]+)/);
    if (viewMatch && !options.dateFrom && options.singleIfOpen) {
      const sp = new URLSearchParams(location.search);
      return { ok: true, activeTaxpayer, targets: [{ id: viewMatch[1], sourceSystem: sp.get('source') || 'avis' }] };
    }

    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const todayIso = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
    const rawFrom = options.dateFrom ? String(options.dateFrom).slice(0, 10) : '';
    const rawTo = options.dateTo ? String(options.dateTo).slice(0, 10) : '';
    const hasExplicitDates = Boolean(rawFrom || rawTo);
    const dateFrom = rawFrom || (rawTo ? '2000-01-01' : now.getFullYear() + '-01-01');
    const dateTo = rawTo || todayIso;
    if (dateFrom > dateTo) {
      return { ok: false, error: 'Başlanğıc tarix (' + dateFrom + ') son tarixdən (' + dateTo + ') böyük ola bilməz.' };
    }

    const fmt = (iso, addDay) => {
      const d = new Date(iso + 'T00:00:00');
      if (addDay) d.setDate(d.getDate() + 1);
      return pad(d.getDate()) + '-' + pad(d.getMonth() + 1) + '-' + d.getFullYear() + ' 00:00';
    };
    const extractIso = (item) => {
      const cands = [
        item?.createdAt, item?.creationDate, item?.createdDate, item?.createDate,
        item?.sendDate, item?.sentDate, item?.issueDate, item?.docDate, item?.date,
      ];
      for (const c of cands) {
        const s = String(c || '').trim();
        let m = s.match(/^(\\d{4})-(\\d{2})-(\\d{2})/);
        if (m) return m[1] + '-' + m[2] + '-' + m[3];
        m = s.match(/^(\\d{2})[.\\-/](\\d{2})[.\\-/](\\d{4})/);
        if (m) return m[3] + '-' + m[2] + '-' + m[1];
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
        setStatus((isOut ? 'Göndərilənlər' : 'Gələnlər') + ' siyahısı: ' + offset + '...');
        const resp = await apiFetch('/api/po/invoice/public/v2/invoice/' + (isOut ? 'find.outbox' : 'find.inbox'), {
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
          return { ok: false, error: (isOut ? 'Göndərilənlər' : 'Gələnlər') + ' siyahısı oxunmadı: HTTP ' + resp.status + ' ' + t.slice(0, 150) };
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
    setStatus('Siyahı hazırdır: ' + targets.length + ' qaimə');
    return { ok: true, activeTaxpayer, targets, counts, dateFrom, dateTo, hasExplicitDates, rawTotal, filteredOutCount };
  })(${JSON.stringify(options || {})})`;
}

function buildFetchDetailsCode(batch, startIdx, total) {
  return `(async function(batch, startIdx, total) {
    const statusEl = document.getElementById('__pmStatusTxt');
    const setStatus = (t) => { if (statusEl) statusEl.textContent = t; };
    const getAuth = () => {
      const r = localStorage.getItem('aztax-jwt') || '';
      return r.startsWith('Bearer ') ? r : 'Bearer ' + r;
    };
    const renew = async () => {
      try {
        const r = await fetch('/api/po/auth/public/v1/renew', { method: 'POST', headers: { 'x-authorization': getAuth() }, credentials: 'include' });
        const h = r.ok && r.headers.get('x-authorization');
        if (!h) return false;
        const raw0 = localStorage.getItem('aztax-jwt') || '';
        const tok = h.replace(/^Bearer\\s+/i, '');
        localStorage.setItem('aztax-jwt', raw0.startsWith('Bearer ') ? 'Bearer ' + tok : tok);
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
      setStatus('Qaimə tərkibi: ' + (startIdx + i + 1) + ' / ' + total);
      try {
        let r = await apiFetch('/api/po/invoice/public/v2/invoice/' + encodeURIComponent(t.id) + '?sourceSystem=' + encodeURIComponent(t.sourceSystem || 'avis'));
        if (r.status === 404 || r.status === 400) r = await apiFetch('/api/po/invoice/public/v1/invoice/' + encodeURIComponent(t.id));
        if (!r.ok) { errors.push((t.listMeta?.serialNumber || t.id) + ': HTTP ' + r.status); continue; }
        invoices.push({ id: t.id, sourceSystem: t.sourceSystem || 'avis', listMeta: t.listMeta || null, dir: t.dir || null, detail: await r.json() });
      } catch (e) {
        errors.push((t.listMeta?.serialNumber || t.id) + ': ' + e.message);
      }
      await new Promise((res) => setTimeout(res, 60));
    }
    return { invoices, errors };
  })(${JSON.stringify(batch)}, ${Number(startIdx)}, ${Number(total)})`;
}

function buildListEmasCode(options) {
  return `(async function(options) {
    const statusEl = document.getElementById('__pmStatusTxt');
    const setStatus = (t) => { if (statusEl) statusEl.textContent = t; };
    const detectTaxpayer = () => {
      try {
        const cfg = (typeof config !== 'undefined' && config && typeof config === 'object') ? config : window.config;
        if (cfg && (cfg.accountNumber || cfg.accountName || cfg.firstName || cfg.lastName || cfg.userName || cfg.asanUserId)) {
          const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
          const accNum = clean(cfg.accountNumber || '');
          const finCand = clean(cfg.userName || cfg.asanUserId || '').toUpperCase();
          const accName = clean(cfg.accountName || '');
          const personName = clean([cfg.lastName, cfg.firstName, cfg.middleName].filter(Boolean).join(' '));
          const voen = /^\\d{10}$/.test(accNum) ? accNum : '';
          const identifier = voen || (/^(?=.*\\d)[A-Z0-9]{7}$/.test(finCand) ? finCand : '');
          if (voen || identifier || accName || personName) {
            return { voen, identifier, name: accName || personName, entityType: clean(cfg.entityType || ''), source: 'emas_config' };
          }
        }
      } catch (_) {}
      return null;
    };

    const findMagusBiTable = () => {
      for (const el of document.querySelectorAll('*')) {
        if (el.__vue__?.$root?.$refs?.magusBiTable) return el.__vue__.$root.$refs.magusBiTable;
      }
      for (const el of document.querySelectorAll('*')) {
        if (el.__vue__?.reportId && Array.isArray(el.__vue__?.temp)) return el.__vue__;
      }
      return null;
    };

    const tbl = findMagusBiTable();
    const sp = new URLSearchParams(location.search);
    const reportId = (tbl && tbl.reportId) || sp.get('reportId') || '';
    if (!tbl && !reportId) {
      return { ok: true, hasMagus: false };
    }

    const callSvc = (serviceName, input) => new Promise((resolve, reject) => {
      if (!window.magus || typeof window.magus.callApi !== 'function') {
        return reject(new Error('magus API tapılmadı'));
      }
      window.magus.callApi({
        serviceName,
        input: { ...(input || {}) },
        loader: false,
        translate: false,
        callback: (res) => resolve(res),
        errorCallback: (err) => reject(new Error(err?.response?.message || err?.message || 'ƏMAS API xətası')),
      });
    });

    const colLabels = {};
    try {
      const ths = [...document.querySelectorAll('#documentListTable thead tr th')].map((x) => String(x.innerText || '').replace(/\\s+/g, ' ').trim());
      if (tbl && tbl.outputParams) {
        const ordered = Object.entries(tbl.outputParams).sort((a, b) => Number(a[1]?.order || 0) - Number(b[1]?.order || 0));
        ordered.forEach(([k], i) => { if (ths[i]) colLabels[k] = ths[i]; });
      }
    } catch (_) {}

    let rawRows = [];
    if (reportId && window.magus?.callApi) {
      const attrs = (tbl && tbl.currentInput && tbl.currentInput.attributes) ? tbl.currentInput.attributes : {};
      for (let page = 0; page < 20; page++) {
        setStatus('ƏMAS siyahısı oxunur (səhifə ' + (page + 1) + ')...');
        try {
          const res = await callSvc('magusbi.executeReport', {
            reportId,
            attributes: attrs,
            pagination: { offset: page * 200, limit: 200 },
          });
          const chunk = Array.isArray(res?.result) ? res.result : [];
          if (!chunk.length) break;
          rawRows.push(...chunk);
          if (chunk.length < 200) break;
        } catch (_) {
          break;
        }
      }
    }
    if (!rawRows.length && Array.isArray(tbl?.temp) && tbl.temp.length) {
      rawRows = [...tbl.temp];
    }
    if (!rawRows.length) {
      return { ok: true, hasMagus: false };
    }

    const pickField = (row, colMap, keys, labelRx) => {
      for (const k of keys) {
        if (row[k] != null && String(row[k]).trim() !== '') return String(row[k]).trim();
      }
      if (labelRx) {
        for (const [k, lbl] of Object.entries(colMap)) {
          const nl = String(lbl || '').replace(/İ/g, 'i').replace(/I/g, 'ı');
          if (labelRx.test(nl) && row[k] != null && String(row[k]).trim() !== '') return String(row[k]).trim();
        }
      }
      for (const [k, v] of Object.entries(row)) {
        if (labelRx && labelRx.test(k) && v != null && String(v).trim() !== '') return String(v).trim();
      }
      return '';
    };

    const pageCtx = (reportId + ' ' + location.href + ' ' + (document.title || '')).replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();
    const pref = options?.docType || 'emas_auto';
    const counts = { emas_muqavile: 0, emas_deyisiklik: 0, emas_xitam: 0 };
    const seenOids = new Set();
    const targets = [];

    for (const r of rawRows) {
      const docOid = String(r.doc_oid || r.docOid || r.oid || '').trim();
      if (!docOid || seenOids.has(docOid)) continue;
      seenOids.add(docOid);

      const rawDocType = String(r.doc_type || r.docType || r.document_type || '').trim();
      const docNo = pickField(r, colLabels, ['doc_no', 'docNo', 'document_no'], /sənədin nömr|sənəd nömr|nömrəsi|doc_no/i) || docOid;
      const docDate = pickField(r, colLabels, ['doc_date', 'creation_date', 'insert_date', 'begin_date'], /daxilolma tarix|bağlanma tarix|əmrin tarix|tarix/i);
      const status = pickField(r, colLabels, ['status_name', 'status', 'contract_status_name', 'valid_status'], /status/i);
      const kindLbl = pickField(r, colLabels, ['doc_type_name', 'contract_type_name'], /sənədin tipi|müqavilənin növü|əmrin tipi/i);
      const fullName = pickField(r, colLabels, ['full_name', 'employee_full_name', 'person_name'], /tam ad|işçinin ad/i);
      const employer = pickField(r, colLabels, ['employer_name', 'account_name'], /işəgötürən|struktur bölmə/i);
      const salary = pickField(r, colLabels, ['monthly_salary', 'salary'], /əmək haqqı|maaş/i);
      const position = pickField(r, colLabels, ['position_name', 'work_position'], /vəzifə/i);
      const pin = pickField(r, colLabels, ['pin', 'fin'], /^f[iİı]n$/i).toUpperCase();

      let category = 'emas_muqavile';
      const kindNorm = kindLbl.replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();
      if (['emas_muqavile', 'emas_deyisiklik', 'emas_xitam'].includes(pref)) {
        category = pref;
      } else if (rawDocType === 'docType_5' || /xitam|terminat/i.test(kindNorm) || /xitam|terminat/i.test(pageCtx)) {
        category = 'emas_xitam';
      } else if (rawDocType === 'docType_4' || rawDocType === 'docType_47' || /dəyiş|deyis|addendum|əlavə/.test(kindNorm)) {
        category = 'emas_deyisiklik';
      } else {
        category = 'emas_muqavile';
      }
      counts[category] = (counts[category] || 0) + 1;

      const labeledSummary = {};
      for (const [k, v] of Object.entries(r)) {
        const lbl = colLabels[k] || k;
        if (v != null && String(v).trim() !== '') labeledSummary[lbl] = String(v).trim();
      }

      targets.push({
        docOid,
        rawDocType,
        docNo,
        docDate,
        status,
        kindLbl,
        fullName,
        employer,
        salary,
        position,
        pin,
        category,
        labeledSummary,
      });
    }

    return {
      ok: true,
      hasMagus: true,
      activeTaxpayer: detectTaxpayer(),
      reportId,
      pageTitle: document.title || '',
      pageUrl: location.href,
      counts,
      targets,
    };
  })(${JSON.stringify(options || {})})`;
}

function buildFetchEmasDetailsCode(batch, startIdx, total) {
  return `(async function(batch, startIdx, total) {
    const statusEl = document.getElementById('__pmStatusTxt');
    const setStatus = (t) => { if (statusEl) statusEl.textContent = t; };
    const callSvc = (serviceName, input) => new Promise((resolve, reject) => {
      if (!window.magus || typeof window.magus.callApi !== 'function') {
        return reject(new Error('magus API tapılmadı'));
      }
      window.magus.callApi({
        serviceName,
        input: { ...(input || {}) },
        loader: false,
        translate: false,
        callback: (res) => resolve(res),
        errorCallback: (err) => reject(new Error(err?.response?.message || err?.message || 'Service xətası')),
      });
    });
    const safeSvc = async (serviceName, input) => {
      try { return await callSvc(serviceName, input); } catch (_) { return null; }
    };
    const stripHeavy = (obj) => {
      if (!obj || typeof obj !== 'object') return obj;
      if (Array.isArray(obj)) return obj.map(stripHeavy);
      const out = {};
      for (const [k, v] of Object.entries(obj)) {
        if (/^(photo|base64|fileContent|signature|blob)$/i.test(k)) continue;
        if (typeof v === 'string' && v.length > 15000 && v.startsWith('data:')) continue;
        out[k] = stripHeavy(v);
      }
      return out;
    };

    if (!window.__pmEmasLookups) {
      const lk = await safeSvc('eroom.getLookUpItemDataByList', {
        lookUpIds: [
          'educationLevel', 'typeOfWorkplace', 'monthlyWagePaymentType', 'workConditions',
          'contractTemplateType', 'personelCategory', 'contractPeriodType', 'workModeType',
          'currencyType', 'workChargedType', 'specialityDegree', 'stateSpecialityDegree',
          'workplaceSector', 'trialDurationCycle', 'contractDurationCycle',
        ],
      });
      if (lk && lk.dataList) window.__pmEmasLookups = lk.dataList;
    }
    const lookups = window.__pmEmasLookups || {};
    const findLookup = (listName, idVal) => {
      if (idVal == null || idVal === '') return '';
      const arr = lookups[listName];
      if (!Array.isArray(arr)) return String(idVal);
      const hit = arr.find((x) => String(x.id ?? x.oid ?? '') === String(idVal));
      return hit ? String(hit.value || hit.name || hit.label || idVal) : String(idVal);
    };

    const items = [];
    const errors = [];
    for (let i = 0; i < batch.length; i++) {
      const t = batch[i];
      setStatus('İçərisi oxunur: ' + (startIdx + i + 1) + ' / ' + total + ' (' + (t.docNo || t.docOid) + ')');
      const isOrder = t.category === 'emas_xitam' || t.rawDocType === 'docType_5';
      const appName = isOrder ? 'AppEmpContractTerminate' : 'AppEmploymentContractOnline';
      try {
        const [editRes, mainRes] = await Promise.all([
          safeSvc('eroom.getEditForm', { serviceName: appName, docOid: t.docOid }),
          safeSvc('eroom.getDocMainData', { docOid: t.docOid }),
        ]);
        const rd = editRes?.resultData || {};
        const contEnt = rd.EmasContractsEnt?.[0] || null;
        const contDet = rd.EmasContractDetailsEnt?.[0] || null;
        const contText = rd.EmasContractTextDetailsEnt?.[0] || null;
        let entOid = contEnt?.entity || rd.entity || '';
        if (!entOid && rd && typeof rd === 'object') {
          for (const val of Object.values(rd)) {
            const first = Array.isArray(val) ? val[0] : val;
            if (first && typeof first === 'object' && first.entity) { entOid = first.entity; break; }
          }
        }
        const personRes = entOid ? await safeSvc('refdata.getPersonDataByEntOid', { entityOid: entOid }) : null;
        let contractInfo = null;
        if (!isOrder && contEnt?.contractStatus === '4') {
          const ci = await safeSvc('embas.getContractInfoByDocOid', { docOid: t.docOid, contractType: contEnt.contractType });
          contractInfo = ci?.contractInfo || null;
        }
        const lookupLabels = contDet || contEnt ? {
          workplaceType: findLookup('typeOfWorkplace', contEnt?.workplaceType),
          contractPeriodType: findLookup('contractPeriodType', contDet?.contractPeriodType),
          workModeType: findLookup('workModeType', contDet?.workModeType),
          currencyType: findLookup('currencyType', contDet?.currencyType),
          paymentType: findLookup('monthlyWagePaymentType', contDet?.paymentType),
          workConditions: findLookup('workConditions', contDet?.badCondId),
          education: findLookup('educationLevel', contDet?.education),
          contractTemplateType: findLookup('contractTemplateType', contDet?.contractTemplateType),
          personelCategory: findLookup('personelCategory', contDet?.personelCategory),
          workChargedType: findLookup('workChargedType', contDet?.workChargedType),
        } : {};

        items.push({
          docOid: t.docOid,
          category: t.category,
          rawDocType: t.rawDocType,
          docNo: mainRes?.docNo || t.docNo || t.docOid,
          docDate: t.docDate || mainRes?.docDate || contDet?.beginDate || '',
          status: t.status || '',
          kindLbl: t.kindLbl || '',
          fullName: t.fullName || '',
          employer: t.employer || contEnt?.employerName || '',
          salary: t.salary || (contDet?.monthlySalary ?? contDet?.salary ?? ''),
          position: t.position || (contDet?.workPositionText || contText?.workPosition || ''),
          pin: t.pin || contEnt?.pin || personRes?.iamasBean?.pin || '',
          summary: t.labeledSummary || {},
          docMain: stripHeavy(mainRes),
          editForm: stripHeavy(rd),
          person: stripHeavy(personRes),
          contractInfo: stripHeavy(contractInfo),
          lookupLabels,
        });
      } catch (err) {
        errors.push((t.docNo || t.docOid) + ': ' + err.message);
      }
      await new Promise((r) => setTimeout(r, 70));
    }
    return { items, errors };
  })(${JSON.stringify(batch)}, ${Number(startIdx)}, ${Number(total)})`;
}

const DETECT_TAXPAYER_EXPR = `(() => {
  const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
  const isVoen10 = (v) => /^\\d{10}$/.test(String(v || '').trim());
  const isFin7 = (v) => /^(?=.*\\d)[A-Z0-9]{7}$/.test(String(v || '').trim().toUpperCase());

  let activeTaxpayer = null;
  try {
    const tok = localStorage.getItem('aztax-jwt');
    if (tok) {
      const b64 = tok.replace(/^Bearer\\s+/i, '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const txt = new TextDecoder().decode(Uint8Array.from(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')), (c) => c.charCodeAt(0)));
      const claims = JSON.parse(txt);
      if (claims.voen) {
        activeTaxpayer = {
          voen: String(claims.voen),
          identifier: String(claims.voen),
          name: String(claims.organizationName || claims.fullName || ''),
          source: 'vergi_jwt',
        };
      }
    }
  } catch (_) {}

  if (!activeTaxpayer) {
    try {
      const cfg = (typeof config !== 'undefined' && config && typeof config === 'object') ? config : window.config;
      if (cfg && (cfg.accountNumber || cfg.accountName || cfg.firstName || cfg.lastName || cfg.userName || cfg.asanUserId)) {
        const accNum = clean(cfg.accountNumber || '');
        const finCand = clean(cfg.userName || cfg.asanUserId || '').toUpperCase();
        const accName = clean(cfg.accountName || '');
        const personName = clean([cfg.lastName, cfg.firstName, cfg.middleName].filter(Boolean).join(' '));
        const name = accName || personName;
        const voen = isVoen10(accNum) ? accNum : '';
        const identifier = voen || (isFin7(finCand) ? finCand : (isFin7(accNum.toUpperCase()) ? accNum.toUpperCase() : ''));
        if (voen || identifier || name) {
          activeTaxpayer = { voen, identifier, name, entityType: clean(cfg.entityType || ''), source: 'emas_config' };
        }
      }
    } catch (_) {}
  }

  if (!activeTaxpayer) {
    const headerSel = 'header, .navbar, .page-header, [class*="user"], [class*="account"], [class*="profile"]';
    const headerTxt = [...document.querySelectorAll(headerSel)].map((el) => clean(el.innerText)).filter(Boolean).join('\\n').slice(0, 2500);
    const bodyTxt = headerTxt + '\\n' + (document.body?.innerText || '').slice(0, 5000);
    const voenMatch = bodyTxt.match(/VÖEN\\s*[:№#-]?\\s*(\\d{10})/i);
    if (voenMatch) {
      let compName = '';
      const lines = bodyTxt.split(/\\r?\\n/).map((x) => x.trim()).filter(Boolean);
      const vIdx = lines.findIndex((l) => l.includes(voenMatch[1]));
      if (vIdx > 0 && /MMC|QSC|ASC|FİLIAL|MƏHDUD|AÇIQ|QAPALI|FİZİKİ|ŞİRKƏT/i.test(lines[vIdx - 1])) {
        compName = lines[vIdx - 1];
      } else {
        const nameLine = lines.find((l) => !/VÖEN/i.test(l) && /(MMC|QSC|ASC|MƏHDUD MƏSULİYYƏTLİ|FILIAL|FİLIAL)/i.test(l));
        if (nameLine) compName = nameLine;
      }
      activeTaxpayer = { voen: voenMatch[1], identifier: voenMatch[1], name: compName.slice(0, 120), source: 'dom_voen' };
    } else if (/e-social\\.gov\\.az|sosial\\.gov\\.az/i.test(location.hostname || '')) {
      const finMatch = bodyTxt.match(/\\bFİN\\s*[:№#-]?\\s*([A-Z0-9]{7})\\b/i);
      const nameCand = headerTxt.split(/\\r?\\n/).map((x) => clean(x)).find((l) => l.length >= 5 && l.length <= 90 && !/çıxış|logout|azərbaycan|dil|menu|menyu/i.test(l) && /[A-ZƏÖÜĞŞÇI]{3,}/i.test(l));
      const fin = finMatch && isFin7(finMatch[1]) ? finMatch[1].toUpperCase() : '';
      if (fin || nameCand) {
        activeTaxpayer = { voen: '', identifier: fin, name: nameCand || '', source: 'emas_header' };
      }
    }
  }
  return activeTaxpayer;
})()`;

const INSPECT_FRAME_CODE = `(function() {
  const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
  const buildSelector = (el) => {
    if (el.id) return '#' + CSS.escape(el.id);
    const tag = el.tagName.toLowerCase();
    const cls = [...el.classList].filter((c) => c && !c.startsWith('__') && !/^ng-/.test(c)).slice(0, 2).map((c) => '.' + CSS.escape(c)).join('');
    if (el.getAttribute('role') === 'grid' && !cls) return '[role="grid"]';
    return tag + cls;
  };
  const tables = [];
  const seenEls = new Set();

  const extractDomGrid = (el, tIdx) => {
    if (el.matches('table')) {
      const trs = [...el.querySelectorAll('tr')];
      if (!trs.length) return null;
      const headTr = el.querySelector('thead tr') || trs[0];
      const headers = [...headTr.querySelectorAll('th,td')].map((c) => clean(c.innerText));
      const bodyTrs = [...el.querySelectorAll('tbody tr')];
      const rows = (bodyTrs.length ? bodyTrs : trs.slice(1)).map((tr) => [...tr.querySelectorAll('td,th')].map((c) => clean(c.innerText))).filter((r) => r.some(Boolean));
      if (!rows.length && headers.filter(Boolean).length < 2) return null;
      return { kind: 'table', frameUrl: location.href, index: tIdx, selector: buildSelector(el), headers, rowCount: rows.length, sampleRows: rows.slice(0, 5) };
    }
    const headers = [...el.querySelectorAll('[role="columnheader"]')].map((c) => clean(c.innerText));
    const rowEls = [...el.querySelectorAll('[role="row"]')];
    const dataRows = [];
    for (const rEl of rowEls) {
      if (rEl.querySelector('[role="columnheader"]')) continue;
      const cells = [...rEl.querySelectorAll('[role="gridcell"], [role="cell"]')].map((c) => clean(c.innerText));
      if (cells.some(Boolean)) dataRows.push(cells);
    }
    if (!dataRows.length && headers.filter(Boolean).length < 2) return null;
    return { kind: 'grid', frameUrl: location.href, index: tIdx, selector: buildSelector(el), headers, rowCount: dataRows.length, sampleRows: dataRows.slice(0, 5) };
  };

  let idx = 0;
  document.querySelectorAll('table').forEach((tbl) => {
    seenEls.add(tbl);
    const parsed = extractDomGrid(tbl, idx++);
    if (parsed) tables.push(parsed);
  });
  document.querySelectorAll('[role="grid"], .dx-datagrid, .ant-table, .MuiDataGrid-root').forEach((grid) => {
    const innerTbl = grid.querySelector('table');
    if (innerTbl && seenEls.has(innerTbl)) return;
    if ([...seenEls].some((s) => s.contains(grid) || grid.contains(s))) return;
    seenEls.add(grid);
    const parsed = extractDomGrid(grid, idx++);
    if (parsed) tables.push(parsed);
  });

  const activeTaxpayer = ${DETECT_TAXPAYER_EXPR};
  return { tables, activeTaxpayer };
})()`;

function buildPickerCode(mode) {
  return `(function(mode) {
    if (window.__pmCleanup) window.__pmCleanup();
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;pointer-events:none;border:3px solid #1d63b8;background:rgba(29,99,184,0.14);z-index:2147483647;display:none;border-radius:4px;';
    document.body.appendChild(overlay);
    const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
    const buildSelector = (el) => {
      if (!el || el.nodeType !== 1) return '';
      if (el.id) return '#' + CSS.escape(el.id);
      const tag = el.tagName.toLowerCase();
      const cls = [...el.classList].filter((c) => c && !c.startsWith('__pm')).slice(0, 2).map((c) => '.' + CSS.escape(c)).join('');
      return tag + cls;
    };
    const targetFor = (el) => {
      if (!el || el.closest('#__pmFloatingBar')) return null;
      if (mode === 'table') return el.closest('table, [role="grid"], .dx-datagrid, .ag-root-wrapper') || el;
      return el.closest('a, button, [role="button"], input, li') || el;
    };
    const onMove = (e) => {
      const t = targetFor(e.target);
      if (!t) { overlay.style.display = 'none'; return; }
      const r = t.getBoundingClientRect();
      overlay.style.display = 'block';
      overlay.style.left = r.left + 'px';
      overlay.style.top = r.top + 'px';
      overlay.style.width = r.width + 'px';
      overlay.style.height = r.height + 'px';
    };
    const onClick = (e) => {
      const t = targetFor(e.target);
      if (!t) return;
      e.preventDefault();
      e.stopPropagation();
      let headers = [];
      let rowCount = 0;
      if (t.tagName === 'TABLE') {
        const headTr = t.querySelector('thead tr') || t.querySelector('tr');
        if (headTr) headers = [...headTr.querySelectorAll('th,td')].map((c) => clean(c.innerText));
        rowCount = t.querySelectorAll('tbody tr').length || Math.max(0, t.querySelectorAll('tr').length - 1);
      }
      window.postMessage({
        __pmType: 'PICKED',
        picked: {
          mode,
          frameIndex: 0,
          frameUrl: location.href,
          selector: buildSelector(t),
          tag: t.tagName.toLowerCase(),
          text: clean(t.innerText).slice(0, 120),
          headers,
          rowCount,
        },
      }, '*');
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
  })(${JSON.stringify(mode || 'table')})`;
}

function createPortalEngine({ port, iconPath, getMainWindow }) {
  let portalWin = null;
  let activePortalIntent = 'vergi';
  let cmdBusy = false;
  let polling = false;
  let pollAbort = null;
  let stopped = false;

  const baseUrl = `http://127.0.0.1:${port}`;

  function apiReq(method, p, body) {
    return new Promise((resolve, reject) => {
      const data = body ? JSON.stringify(body) : null;
      const req = http.request({
        host: '127.0.0.1',
        port,
        path: p,
        method,
        headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {},
      }, (res) => {
        let buf = '';
        res.on('data', (c) => { buf += c; });
        res.on('end', () => {
          try { resolve(JSON.parse(buf)); } catch (_) { resolve({}); }
        });
      });
      req.on('error', reject);
      if (data) req.write(data);
      req.end();
    });
  }

  function getCleanUserAgent() {
    const raw = session.fromPartition(PARTITION).getUserAgent();
    return raw.replace(/\s*Electron\/[^\s]+/gi, '').replace(/\s*PortalMonitor\/[^\s]+/gi, '').replace(/\s*portal-monitor\/[^\s]+/gi, '');
  }

  function openPortal(targetUrl = 'https://new.e-taxes.gov.az/eportal/login') {
    const url = String(targetUrl || PORTAL_URLS[activePortalIntent] || 'https://new.e-taxes.gov.az/eportal/login').trim();
    const reqPortal = detectPortal(url);
    const prevIntent = activePortalIntent;
    if (reqPortal !== 'other') activePortalIntent = reqPortal;

    if (portalWin && !portalWin.isDestroyed()) {
      if (portalWin.isMinimized()) portalWin.restore();
      portalWin.show();
      portalWin.focus();
      const cur = portalWin.webContents.getURL() || '';
      const curPortal = detectPortal(cur);
      const switchedIntent = reqPortal !== 'other' && curPortal === 'other' && prevIntent !== reqPortal;
      const switchedSite = reqPortal !== 'other' && curPortal !== 'other' && curPortal !== reqPortal;
      if (!cur || cur === 'about:blank' || switchedSite || switchedIntent) {
        portalWin.loadURL(url);
      }
      return portalWin;
    }

    const pSession = session.fromPartition(PARTITION);
    pSession.setUserAgent(getCleanUserAgent());

    portalWin = new BrowserWindow({
      width: 1240,
      height: 820,
      minWidth: 960,
      minHeight: 640,
      title: 'PortalMonitor · Daxili Portal Brauzeri',
      icon: iconPath,
      autoHideMenuBar: false,
      webPreferences: {
        partition: PARTITION,
        preload: path.join(__dirname, 'portalPreload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    portalWin.setMenuBarVisibility(false);

    portalWin.webContents.setWindowOpenHandler(({ url: nextUrl }) => {
      if (!nextUrl || nextUrl === 'about:blank') {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 1000,
            height: 760,
            icon: iconPath,
            webPreferences: { partition: PARTITION, preload: path.join(__dirname, 'portalPreload.js'), contextIsolation: true, nodeIntegration: false },
          },
        };
      }
      portalWin.loadURL(nextUrl);
      return { action: 'deny' };
    });

    portalWin.webContents.on('did-finish-load', async () => {
      if (!portalWin || portalWin.isDestroyed()) return;
      try {
        for (const f of portalWin.webContents.mainFrame.framesInSubtree) {
          await f.executeJavaScript(HOOK_JS).catch(() => {});
        }
        await portalWin.webContents.executeJavaScript(PAGE_OVERLAY_JS).catch(() => {});
      } catch (_) {}
    });

    portalWin.webContents.on('did-navigate-in-page', async () => {
      if (!portalWin || portalWin.isDestroyed()) return;
      await portalWin.webContents.executeJavaScript(PAGE_OVERLAY_JS).catch(() => {});
    });

    portalWin.on('closed', () => {
      portalWin = null;
    });

    portalWin.loadURL(url);
    return portalWin;
  }

  async function setOverlayStatus(text) {
    if (!portalWin || portalWin.isDestroyed()) return;
    await portalWin.webContents.executeJavaScript(
      `(() => { const el = document.getElementById('__pmStatusTxt'); if (el) el.textContent = ${JSON.stringify(String(text || ''))}; })()`
    ).catch(() => {});
  }

  const PORTAL_URLS = {
    vergi: 'https://new.e-taxes.gov.az/eportal/login',
    emas: 'https://eroom.e-social.gov.az/core.dashboard',
    isb: 'https://isb.az/',
  };

  async function getPortalTabOrOpen(onlyEtaxes = false, portalKey = 'vergi') {
    if (!portalWin || portalWin.isDestroyed()) {
      openPortal(PORTAL_URLS[portalKey] || PORTAL_URLS.vergi);
      return null;
    }
    const curUrl = portalWin.webContents.getURL() || '';
    if (onlyEtaxes && !curUrl.toLowerCase().includes('e-taxes.gov.az')) {
      return null;
    }
    return portalWin;
  }

  async function runAnalyzeInvoices(cmd, autoExecute = false) {
    const requestedPortal = cmd.portal || 'vergi';
    const win = await getPortalTabOrOpen(autoExecute, requestedPortal);
    if (!win) {
      const msg = 'Portal pəncərəsi açıldı. Zəhmət olmasa daxil olduqdan sonra düyməni yenidən basın.';
      await apiReq('POST', '/api/ext/error', { message: msg }).catch(() => {});
      return { ok: false, error: msg };
    }

    const curUrl = win.webContents.getURL() || '';
    const detected = detectPortal(curUrl);
    if (requestedPortal !== 'vergi' && detected === 'vergi') {
      openPortal(PORTAL_URLS[requestedPortal] || PORTAL_URLS.emas);
      const msg = `${requestedPortal.toUpperCase()} portalı açıldı. Daxil olduqdan sonra səhifəni analiz edin.`;
      await apiReq('POST', '/api/ext/error', { message: msg }).catch(() => {});
      return { ok: false, error: msg };
    }
    if (isAuthPortalUrl(curUrl)) {
      const msg = 'Hazırda giriş (mygov ID / ASAN İmza) səhifəsindəsiniz — əvvəlcə daxil olun, sonra yenidən analiz edin.';
      await apiReq('POST', '/api/ext/error', { message: msg }).catch(() => {});
      return { ok: false, error: msg };
    }

    const portal = detected !== 'other' ? detected : (requestedPortal || activePortalIntent || 'vergi');
    if (portal === 'emas') {
      await setOverlayStatus('ƏMAS siyahısı yoxlanılır...');
      const lst = await win.webContents.executeJavaScript(buildListEmasCode({ docType: cmd.docType || 'emas_auto' })).catch(() => null);
      if (lst?.ok && lst.hasMagus && lst.targets?.length) {
        const analyzed = await apiReq('POST', '/api/ext/analyze-emas', {
          companyId: cmd.companyId || null,
          activeTaxpayer: lst.activeTaxpayer || null,
          reportId: lst.reportId || '',
          pageTitle: lst.pageTitle || '',
          pageUrl: lst.pageUrl || '',
          counts: lst.counts || {},
          targets: lst.targets || [],
        });
        const s = analyzed?.summary || {};
        await setOverlayStatus(s.toFetchCount > 0
          ? `ƏMAS analiz: ${s.newCount} yeni, ${s.changedCount} yenilənən`
          : `✓ ƏMAS baza aktualdır (${s.unchangedCount || 0})`);
        if (autoExecute) {
          const targets = cmd.forceAll ? (lst.targets || []) : (analyzed.incrementalTargets || []);
          if (!targets.length) return { ok: true, upToDate: true, summary: s };
          const res = await fetchAndSaveEmasBatches(win, {
            companyId: s.companyId || cmd.companyId || null,
            activeTaxpayer: lst.activeTaxpayer || null,
            targets,
            skippedUnchanged: cmd.forceAll ? 0 : (s.unchangedCount || 0),
          });
          return { ok: true, summary: s, dbStats: res?.dbStats || null };
        }
        return { ok: true, summary: s };
      }
    }
    if (portal !== 'vergi') {
      await setOverlayStatus(`${portal.toUpperCase()} tabı analiz edilir...`);
      const frames = win.webContents.mainFrame.framesInSubtree;
      const allTables = [];
      let activeTaxpayer = null;
      for (let idx = 0; idx < frames.length; idx++) {
        try {
          const res = await frames[idx].executeJavaScript(INSPECT_FRAME_CODE);
          (res?.tables || []).forEach((t) => allTables.push({ ...t, frameIndex: idx }));
          if (!activeTaxpayer && res?.activeTaxpayer?.voen) activeTaxpayer = res.activeTaxpayer;
        } catch (_) {}
      }
      const analyzed = await apiReq('POST', '/api/ext/analyze-portal', {
        portal,
        url: win.webContents.getURL(),
        title: win.webContents.getTitle(),
        companyId: cmd.companyId || null,
        activeTaxpayer,
        frameCount: frames.length,
        tables: allTables,
      });
      const s = analyzed?.summary || {};
      await setOverlayStatus(`${portal.toUpperCase()}: ${s.tablesCount || 0} cədvəl tapıldı`);
      return { ok: true, summary: s };
    }

    await setOverlayStatus('Portal analiz edilir...');
    const lst = await win.webContents.executeJavaScript(buildListInvoicesCode({
      docType: cmd.docType || 'both',
      dateFrom: cmd.dateFrom || null,
      dateTo: cmd.dateTo || null,
      singleIfOpen: Boolean(cmd.singleIfOpen),
    }));
    if (!lst?.ok) {
      const msg = lst?.error || 'Siyahı oxunmadı.';
      await apiReq('POST', '/api/ext/error', { message: msg }).catch(() => {});
      await setOverlayStatus(`⚠ ${msg}`);
      return { ok: false, error: msg };
    }

    const analyzed = await apiReq('POST', '/api/ext/analyze-invoices', {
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
    await setOverlayStatus(s.toFetchCount > 0
      ? `Analiz: ${s.newCount} yeni, ${s.changedCount} yenilənən (bazada ${s.unchangedCount})`
      : (s.portalTotal ? `✓ Baza aktualdır (${s.unchangedCount} qaimə)` : 'Seçilmiş dövrdə qaimə yoxdur'));

    if (autoExecute) {
      const targets = cmd.forceAll ? (lst.targets || []) : (analyzed.incrementalTargets || []);
      if (!targets.length) return { ok: true, upToDate: true, summary: s };
      const res = await fetchAndSaveBatches(win, {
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

  async function fetchAndSaveBatches(win, opts) {
    const targets = opts.targets || [];
    if (!targets.length) return { ok: true, dbStats: { read_count: 0, new_count: 0, updated_count: 0, unchanged_count: 0 } };
    const jobId = `job_${Date.now()}`;
    const BATCH = 20;
    let lastRes = null;
    for (let i = 0; i < targets.length; i += BATCH) {
      if (lastRes?.abort || !win || win.isDestroyed()) break;
      const pollChk = await apiReq('GET', '/api/ext/poll').catch(() => null);
      if (pollChk?.abort) {
        await setOverlayStatus('⏹ Yükləmə dayandırıldı');
        return lastRes || { ok: true, aborted: true };
      }
      const batch = targets.slice(i, i + BATCH);
      const det = await win.webContents.executeJavaScript(buildFetchDetailsCode(batch, i, targets.length));
      const isLast = i + BATCH >= targets.length;
      lastRes = await apiReq('POST', '/api/ext/save-full-invoices', {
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
        await setOverlayStatus('⏹ Yükləmə dayandırıldı');
        return lastRes;
      }
    }
    const st = lastRes?.dbStats;
    if (st) {
      await setOverlayStatus(`✓ ${st.new_count} yeni, ${st.updated_count} yenilənən yazıldı`);
    }
    return lastRes || { ok: true };
  }

  async function fetchAndSaveEmasBatches(win, opts) {
    const targets = opts.targets || [];
    if (!targets.length) return { ok: true, dbStats: { read_count: 0, new_count: 0, updated_count: 0, unchanged_count: 0 } };
    const jobId = `emas_${Date.now()}`;
    const BATCH = 10;
    let lastRes = null;
    for (let i = 0; i < targets.length; i += BATCH) {
      if (lastRes?.abort || !win || win.isDestroyed()) break;
      const pollChk = await apiReq('GET', '/api/ext/poll').catch(() => null);
      if (pollChk?.abort) {
        await setOverlayStatus('⏹ Yükləmə dayandırıldı');
        return lastRes || { ok: true, aborted: true };
      }
      const batch = targets.slice(i, i + BATCH);
      const det = await win.webContents.executeJavaScript(buildFetchEmasDetailsCode(batch, i, targets.length));
      const isLast = i + BATCH >= targets.length;
      lastRes = await apiReq('POST', '/api/ext/save-emas-batch', {
        jobId,
        final: isLast,
        companyId: opts.companyId || null,
        activeTaxpayer: opts.activeTaxpayer || null,
        skippedUnchanged: opts.skippedUnchanged || 0,
        items: det?.items || [],
        errors: det?.errors || [],
        progress: {
          done: Math.min(i + BATCH, targets.length),
          total: targets.length,
          skippedUnchanged: opts.skippedUnchanged || 0,
        },
      });
      if (lastRes?.abort) {
        await setOverlayStatus('⏹ Yükləmə dayandırıldı');
        return lastRes;
      }
    }
    const st = lastRes?.dbStats;
    if (st) {
      await setOverlayStatus(`✓ ${st.new_count} yeni, ${st.updated_count} yenilənən ƏMAS yazıldı`);
    }
    return lastRes || { ok: true };
  }

  async function runExtract(cmd) {
    const win = await getPortalTabOrOpen(false);
    if (!win) {
      await apiReq('POST', '/api/ext/error', { message: 'Əvvəlcə Portal pəncərəsini açın.' }).catch(() => {});
      return;
    }
    const curPortal = detectPortal(win.webContents.getURL());
    if ((cmd.portal === 'emas' || curPortal === 'emas') && cmd.saveToDb) {
      const lst = await win.webContents.executeJavaScript(buildListEmasCode({ docType: cmd.docType || 'emas_auto' })).catch(() => null);
      if (lst?.ok && lst.hasMagus && lst.targets?.length) {
        return fetchAndSaveEmasBatches(win, {
          companyId: cmd.companyId || null,
          activeTaxpayer: lst.activeTaxpayer || null,
          targets: lst.targets,
          skippedUnchanged: 0,
        });
      }
    }
    const selector = cmd.selector || 'table';
    const maxPages = Math.max(1, Math.min(Number(cmd.maxPages || 25), 50));
    const extractFn = `(sel) => {
      const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
      const el = document.querySelector(sel);
      if (!el) return null;
      let headers = [];
      let rows = [];
      if (el.matches('table') || el.querySelector('table')) {
        const tbl = el.matches('table') ? el : el.querySelector('table');
        const trs = [...tbl.querySelectorAll('tr')];
        const headTr = tbl.querySelector('thead tr') || trs[0];
        headers = headTr ? [...headTr.querySelectorAll('th,td')].map((c) => clean(c.innerText)) : [];
        const bodyTrs = [...tbl.querySelectorAll('tbody tr')];
        rows = (bodyTrs.length ? bodyTrs : trs.slice(1)).map((tr) => [...tr.querySelectorAll('td,th')].map((c) => clean(c.innerText))).filter((r) => r.some(Boolean));
      } else {
        headers = [...el.querySelectorAll('[role="columnheader"]')].map((c) => clean(c.innerText));
        for (const rEl of el.querySelectorAll('[role="row"]')) {
          if (rEl.querySelector('[role="columnheader"]')) continue;
          const cells = [...rEl.querySelectorAll('[role="gridcell"], [role="cell"]')].map((c) => clean(c.innerText));
          if (cells.some(Boolean)) rows.push(cells);
        }
      }
      return { headers, rows, sig: rows.slice(0, 3).map((r) => r.join('|')).join(';;') };
    }`;
    const findClickNextFn = `() => {
      const isDisabled = (b) => !b || b.disabled || b.getAttribute('aria-disabled') === 'true'
        || /disabled|dx-state-disabled|ant-pagination-disabled/i.test(b.className || '')
        || /disabled|ant-pagination-disabled/i.test(b.parentElement?.className || '');
      const candidates = [
        ...document.querySelectorAll('button.next, [aria-label*="next" i], [aria-label*="növbəti" i], [title*="next" i], [title*="növbəti" i], .ant-pagination-next button, .ant-pagination-next, .dx-next-button, li.next a, li.next button'),
        ...document.querySelectorAll('button, a, [role="button"]'),
      ];
      for (const b of candidates) {
        const st = getComputedStyle(b);
        if (st.display === 'none' || st.visibility === 'hidden') continue;
        const label = ((b.innerText || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('title') || '')).trim();
        const isSelMatch = b.matches('button.next, [aria-label*="next" i], [aria-label*="növbəti" i], [title*="next" i], [title*="növbəti" i], .ant-pagination-next, .ant-pagination-next button, .dx-next-button, li.next a, li.next button');
        if (!isSelMatch && !/^(>|›|»|növbəti|sonrakı|next)$/i.test(label)) continue;
        if (isDisabled(b)) return false;
        b.click();
        return true;
      }
      return false;
    }`;

    const frames = win.webContents.mainFrame.framesInSubtree;
    let targetFrame = null;
    let firstRes = null;
    const prefIdx = Number(cmd.frameIndex);
    if (!Number.isNaN(prefIdx) && frames[prefIdx]) {
      try {
        const r = await frames[prefIdx].executeJavaScript(`(${extractFn})(${JSON.stringify(selector)})`);
        if (r?.rows?.length) { targetFrame = frames[prefIdx]; firstRes = r; }
      } catch (_) {}
    }
    if (!targetFrame) {
      for (const f of frames) {
        try {
          const r = await f.executeJavaScript(`(${extractFn})(${JSON.stringify(selector)})`);
          if (r?.rows?.length) { targetFrame = f; firstRes = r; break; }
        } catch (_) {}
      }
    }
    if (!targetFrame || !firstRes) {
      await apiReq('POST', '/api/ext/error', { message: `Cədvəl tapılmadı və ya boşdur (${selector}).` }).catch(() => {});
      return;
    }

    let headers = firstRes.headers || [];
    const allRows = [...firstRes.rows];
    let pagesRead = 1;
    let lastSig = firstRes.sig || '';
    if (cmd.autoPaginate !== false) {
      for (let p = 1; p < maxPages; p++) {
        await setOverlayStatus(`Səhifə ${p + 1} yoxlanılır...`);
        const clicked = await targetFrame.executeJavaScript(`(${findClickNextFn})()`).catch(() => false);
        if (!clicked) break;
        let nextRes = null;
        for (let w = 0; w < 6; w++) {
          await new Promise((r) => setTimeout(r, 350));
          nextRes = await targetFrame.executeJavaScript(`(${extractFn})(${JSON.stringify(selector)})`).catch(() => null);
          if (nextRes?.rows?.length && nextRes.sig && nextRes.sig !== lastSig) break;
        }
        if (!nextRes?.rows?.length || !nextRes.sig || nextRes.sig === lastSig) break;
        if (!headers.length && nextRes.headers?.length) headers = nextRes.headers;
        allRows.push(...nextRes.rows);
        lastSig = nextRes.sig;
        pagesRead++;
      }
    }

    const portalName = detectPortal(win.webContents.getURL());
    const effectivePortal = cmd.portal || (portalName !== 'other' ? portalName : (activePortalIntent || 'vergi'));

    let activeTaxpayer = null;
    for (const f of [targetFrame, ...frames]) {
      if (!f) continue;
      try {
        const tp = await f.executeJavaScript(DETECT_TAXPAYER_EXPR);
        if (tp && (tp.voen || tp.identifier || tp.name)) { activeTaxpayer = tp; break; }
      } catch (_) {}
    }

    if (!activeTaxpayer && effectivePortal === 'emas' && allRows.length) {
      const findColIdx = (rx) => headers.findIndex((h) => rx.test(String(h || '').replace(/İ/g, 'i').replace(/I/g, 'ı')));
      const finIdx = findColIdx(/^f[iİı]n$/i);
      const nameIdx = findColIdx(/tam ad|işçinin ad/i);
      if (finIdx >= 0 && nameIdx >= 0) {
        const fins = [...new Set(allRows.map((r) => String(r[finIdx] || '').trim().toUpperCase()).filter((v) => /^(?=.*\d)[A-Z0-9]{7}$/.test(v)))];
        const names = [...new Set(allRows.map((r) => String(r[nameIdx] || '').trim()).filter(Boolean))];
        if (fins.length === 1 && names.length === 1) {
          activeTaxpayer = { voen: '', identifier: fins[0], name: names[0], source: 'emas_rows_inferred' };
        }
      }
    }

    await setOverlayStatus(`✓ ${allRows.length} sətir oxundu (${pagesRead} səhifə)`);
    await apiReq('POST', '/api/ext/extract-result', {
      companyId: cmd.companyId,
      activeTaxpayer,
      portal: effectivePortal,
      docType: cmd.docType || 'custom_table',
      selector,
      frameIndex: Number(cmd.frameIndex || 0),
      url: win.webContents.getURL(),
      pagesRead,
      headers,
      rows: allRows,
      saveToDb: Boolean(cmd.saveToDb),
    });
  }

  async function runInspect() {
    const win = await getPortalTabOrOpen(false);
    if (!win) {
      await apiReq('POST', '/api/ext/error', { message: 'Əvvəlcə «Portalı Aç» düyməsi ilə portala daxil olun.' }).catch(() => {});
      return;
    }
    const frames = win.webContents.mainFrame.framesInSubtree;
    const allTables = [];
    let activeTaxpayer = null;
    for (let idx = 0; idx < frames.length; idx++) {
      try {
        const res = await frames[idx].executeJavaScript(INSPECT_FRAME_CODE);
        (res?.tables || []).forEach((t) => allTables.push({ ...t, frameIndex: idx }));
        if (!activeTaxpayer && res?.activeTaxpayer && (res.activeTaxpayer.voen || res.activeTaxpayer.identifier || res.activeTaxpayer.name)) {
          activeTaxpayer = res.activeTaxpayer;
        }
      } catch (_) {}
    }
    const inspPortal = detectPortal(win.webContents.getURL());
    await apiReq('POST', '/api/ext/inspect-result', {
      url: win.webContents.getURL(),
      title: win.webContents.getTitle(),
      portal: inspPortal !== 'other' ? inspPortal : (activePortalIntent || 'vergi'),
      activeTaxpayer,
      frameCount: frames.length,
      tables: allTables,
    });
  }

  async function runCommand(cmd) {
    if (!cmd) return;
    if (cmd.action === 'analyze_invoices') return runAnalyzeInvoices(cmd, false);
    if (cmd.action === 'fetch_selected_invoices') {
      const win = await getPortalTabOrOpen(true);
      if (!win) return;
      return fetchAndSaveBatches(win, cmd);
    }
    if (cmd.action === 'fetch_selected_emas') {
      const win = await getPortalTabOrOpen(false);
      if (!win) return;
      return fetchAndSaveEmasBatches(win, cmd);
    }
    if (cmd.action === 'fetch_full_invoices') return runAnalyzeInvoices(cmd, true);
    if (cmd.action === 'extract') return runExtract(cmd);
    if (cmd.action === 'inspect') return runInspect();
    if (cmd.action === 'pick') {
      const win = await getPortalTabOrOpen(false);
      if (!win) return apiReq('POST', '/api/ext/error', { message: 'Açıq portal pəncərəsi yoxdur.' }).catch(() => {});
      win.show();
      win.focus();
      for (const f of win.webContents.mainFrame.framesInSubtree) {
        await f.executeJavaScript(buildPickerCode(cmd.mode || 'table')).catch(() => {});
      }
    }
  }

  async function startBridgeLoop() {
    if (polling || stopped) return;
    polling = true;
    try {
      while (!stopped) {
        const res = await apiReq('GET', '/api/ext/poll?wait=25000').catch(() => null);
        if (stopped) break;
        if (!res) {
          await new Promise((r) => setTimeout(r, 1000));
          continue;
        }
        if (res.ok && res.command && !cmdBusy) {
          cmdBusy = true;
          try {
            await runCommand(res.command);
          } catch (e) {
            await apiReq('POST', '/api/ext/error', { message: `Portal xətası: ${e.message}` }).catch(() => {});
          } finally {
            cmdBusy = false;
          }
        }
      }
    } finally {
      polling = false;
    }
  }

  async function clearSession() {
    const pSession = session.fromPartition(PARTITION);
    await pSession.clearStorageData();
    await pSession.clearCache();
    if (portalWin && !portalWin.isDestroyed()) {
      portalWin.reload();
    }
    return { ok: true };
  }

  function registerHandlers() {
    ipcMain.on('pm-portal:json-capture', (_e, capture) => {
      const url = portalWin && !portalWin.isDestroyed() ? portalWin.webContents.getURL() : '';
      apiReq('POST', '/api/ext/json-capture', { portal: detectPortal(url), capture }).catch(() => {});
    });
    ipcMain.on('pm-portal:picked', (_e, picked) => {
      apiReq('POST', '/api/ext/picked', { picked }).catch(() => {});
    });
    ipcMain.handle('pm-portal:analyze-invoices', async () => {
      if (cmdBusy) return { ok: false, error: 'Başqa əməliyyat davam edir.' };
      cmdBusy = true;
      try { return await runAnalyzeInvoices({ docType: 'both', singleIfOpen: false }, false); }
      finally { cmdBusy = false; }
    });
    ipcMain.handle('pm-portal:fetch-full-invoices', async () => {
      if (cmdBusy) return { ok: false, error: 'Başqa yükləmə davam edir.' };
      cmdBusy = true;
      try { return await runAnalyzeInvoices({ docType: 'both', singleIfOpen: false }, true); }
      finally { cmdBusy = false; }
    });
    ipcMain.handle('pm-desktop:open-portal', (_e, url) => {
      openPortal(url);
      return { ok: true };
    });
    ipcMain.handle('pm-desktop:clear-portal-session', async () => clearSession());
    ipcMain.handle('pm-desktop:get-portal-status', () => ({
      open: Boolean(portalWin && !portalWin.isDestroyed()),
      url: portalWin && !portalWin.isDestroyed() ? portalWin.webContents.getURL() : '',
    }));
  }

  function stop() {
    stopped = true;
    try { if (portalWin && !portalWin.isDestroyed()) portalWin.close(); } catch (_) {}
    portalWin = null;
  }

  return {
    registerHandlers,
    startBridgeLoop,
    openPortal,
    clearSession,
    stop,
    getStatus: () => ({
      open: Boolean(portalWin && !portalWin.isDestroyed()),
      url: portalWin && !portalWin.isDestroyed() ? portalWin.webContents.getURL() : '',
    }),
    baseUrl,
  };
}

module.exports = { createPortalEngine };
