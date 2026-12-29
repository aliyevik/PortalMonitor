const { BrowserWindow, session, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const ExcelJS = require('exceljs');

const PARTITION = 'persist:portalmonitor';
const HOOK_JS = fs.readFileSync(path.join(__dirname, 'extension', 'hook.js'), 'utf8');

const SHOW_PORTAL_REC_BAR = process.env.PM_TEST_SILENT === '1' || process.env.PM_DEV_MODE === '1';

const PAGE_OVERLAY_JS = `
(function () {
  if (window !== window.top || !document.body) return;
  if (document.getElementById('__pmFloatingBar')) return;

  const ALLOW_REC = ${SHOW_PORTAL_REC_BAR ? 'true' : 'false'};
  const bar = document.createElement('div');
  bar.id = '__pmFloatingBar';
  bar.style.cssText = [
    'position:fixed', 'left:16px', 'bottom:14px', 'z-index:2147483647',
    'background:rgba(15,36,62,0.95)', 'color:#fff', 'padding:7px 11px', 'border-radius:10px',
    'box-shadow:0 6px 20px rgba(15,36,62,0.38)', 'font-family:Segoe UI,sans-serif',
    'font-size:12px', 'display:flex', 'align-items:center', 'gap:7px', 'flex-wrap:wrap',
    'border:1px solid rgba(255,255,255,0.14)', 'max-width:96vw', 'user-select:none',
  ].join(';');
  bar.innerHTML =
    '<span id="__pmBrandTxt" title="Paneli sürükləyib yerini dəyişin" style="font-weight:700;cursor:grab;padding-right:4px;">PortalMonitor</span>' +
    '<button id="__pmBtnBack" title="Portalda əvvəlki səhifəyə qayıt" style="background:rgba(255,255,255,0.18);color:#fff;border:none;border-radius:5px;padding:4px 8px;cursor:pointer;font-size:11px;font-weight:600;">← Geri</button>' +
    '<button id="__pmGoVergi" style="background:rgba(255,255,255,0.14);color:#fff;border:none;border-radius:5px;padding:4px 8px;cursor:pointer;font-size:11px;">Vergi</button>' +
    '<button id="__pmGoEmas" style="background:rgba(255,255,255,0.14);color:#fff;border:none;border-radius:5px;padding:4px 8px;cursor:pointer;font-size:11px;">ƏMAS</button>' +
    '<button id="__pmGoIsb" style="background:rgba(255,255,255,0.14);color:#fff;border:none;border-radius:5px;padding:4px 8px;cursor:pointer;font-size:11px;">İSB</button>' +
    '<button id="__pmGoGomruk" style="background:rgba(255,255,255,0.14);color:#fff;border:none;border-radius:5px;padding:4px 8px;cursor:pointer;font-size:11px;">Gömrük</button>' +
    (ALLOW_REC ? '<button id="__pmBtnRecStart" title="Portalda kliklədiyiniz yolu sıfırdan öyrət" style="background:#dc2626;color:#fff;border:none;border-radius:6px;padding:5px 10px;cursor:pointer;font-weight:700;">🔴 Yol Öyrət</button>' : '') +
    '<span id="__pmRecBadge" style="display:none;background:rgba(220,38,38,0.22);border:1px solid #ef4444;color:#fecaca;border-radius:999px;padding:3px 9px;font-weight:700;font-size:11px;">● Qeyd: <span id="__pmRecStepCount">0</span> addım</span>' +
    '<button id="__pmBtnRecStop" style="display:none;background:#16a34a;color:#fff;border:none;border-radius:6px;padding:5px 10px;cursor:pointer;font-weight:700;">✅ Tamamla</button>' +
    '<button id="__pmBtnRecCancel" style="display:none;background:rgba(255,255,255,0.16);color:#fecaca;border:none;border-radius:6px;padding:5px 9px;cursor:pointer;font-weight:600;">✕ Ləğv et</button>' +
    '<span id="__pmStatusTxt" style="opacity:0.95;font-size:11.5px;"></span>' +
    '<button id="__pmBtnHideBar" title="Yığcamlaşdır" style="background:rgba(255,255,255,0.18);color:#fff;border:none;border-radius:6px;padding:3px 7px;cursor:pointer;font-weight:700;">–</button>';
  document.body.appendChild(bar);

  function renderRecUi(st) {
    if (bar.dataset.compact === '1') return;
    const active = Boolean(st && st.active);
    const cnt = Array.isArray(st?.steps) ? st.steps.length : 0;
    const bStart = bar.querySelector('#__pmBtnRecStart');
    const bBadge = bar.querySelector('#__pmRecBadge');
    const bCnt = bar.querySelector('#__pmRecStepCount');
    const bStop = bar.querySelector('#__pmBtnRecStop');
    const bCancel = bar.querySelector('#__pmBtnRecCancel');
    if (bStart) bStart.style.display = active ? 'none' : '';
    if (bBadge) bBadge.style.display = active ? 'inline-flex' : 'none';
    if (bCnt) bCnt.textContent = String(cnt);
    if (bStop) bStop.style.display = active ? '' : 'none';
    if (bCancel) bCancel.style.display = active ? '' : 'none';
  }

  window.addEventListener('message', (e) => {
    if (!e.data) return;
    if (e.data.__pmType === 'PM_REC_STATE') renderRecUi(e.data.state);
  });
  if (window.__pmBridge && typeof window.__pmBridge.getRecState === 'function') {
    window.__pmBridge.getRecState().then(renderRecUi).catch(() => {});
  }

  bar.querySelector('#__pmBtnBack')?.addEventListener('click', () => { try { window.history.back(); } catch (_) {} });
  bar.querySelector('#__pmGoVergi')?.addEventListener('click', () => { location.href = 'https://new.e-taxes.gov.az/eportal/login'; });
  bar.querySelector('#__pmGoEmas')?.addEventListener('click', () => { location.href = 'https://eroom.e-social.gov.az/core.dashboard'; });
  bar.querySelector('#__pmGoIsb')?.addEventListener('click', () => { location.href = 'https://isb.az/'; });
  bar.querySelector('#__pmGoGomruk')?.addEventListener('click', () => { location.href = 'https://e.customs.gov.az/'; });
  bar.querySelector('#__pmBtnRecStart')?.addEventListener('click', () => {
    window.postMessage({ __pmType: 'PM_REC_START', opts: {} }, '*');
  });
  bar.querySelector('#__pmBtnRecStop')?.addEventListener('click', () => {
    window.postMessage({ __pmType: 'PM_REC_STOP' }, '*');
  });
  bar.querySelector('#__pmBtnRecCancel')?.addEventListener('click', () => {
    window.postMessage({ __pmType: 'PM_REC_CANCEL' }, '*');
  });
  bar.querySelector('#__pmBtnHideBar')?.addEventListener('click', () => {
    const compact = bar.dataset.compact === '1';
    bar.dataset.compact = compact ? '0' : '1';
    for (const ch of bar.children) {
      if (ch.id === '__pmBtnHideBar' || ch.id === '__pmBrandTxt') continue;
      ch.style.display = compact ? '' : 'none';
    }
    if (compact && window.__pmBridge?.getRecState) {
      window.__pmBridge.getRecState().then(renderRecUi).catch(() => {});
    }
    bar.querySelector('#__pmBtnHideBar').textContent = compact ? '–' : '+';
  });

  const dragHandle = bar.querySelector('#__pmBrandTxt');
  if (dragHandle) {
    let dragging = false;
    let dx = 0;
    let dy = 0;
    dragHandle.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      dragging = true;
      const r = bar.getBoundingClientRect();
      dx = ev.clientX - r.left;
      dy = ev.clientY - r.top;
      bar.style.left = Math.max(8, r.left) + 'px';
      bar.style.top = Math.max(8, r.top) + 'px';
      bar.style.right = 'auto';
      bar.style.bottom = 'auto';
      dragHandle.style.cursor = 'grabbing';
      try { dragHandle.setPointerCapture(ev.pointerId); } catch (_) {}
      ev.preventDefault();
    });
    window.addEventListener('pointermove', (ev) => {
      if (!dragging) return;
      const maxX = Math.max(8, window.innerWidth - bar.offsetWidth - 8);
      const maxY = Math.max(8, window.innerHeight - bar.offsetHeight - 8);
      bar.style.left = Math.min(maxX, Math.max(8, ev.clientX - dx)) + 'px';
      bar.style.top = Math.min(maxY, Math.max(8, ev.clientY - dy)) + 'px';
    });
    window.addEventListener('pointerup', () => {
      if (!dragging) return;
      dragging = false;
      dragHandle.style.cursor = 'grab';
    });
  }
})();
`;

const RECORDER_JS = `
(function () {
  window.__pmRecActive = true;
  if (window.__pmRecInstalled) return;
  window.__pmRecInstalled = true;

  const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
  const sendStep = (step) => {
    try {
      if (window.__pmBridge && typeof window.__pmBridge.recordStep === 'function') {
        window.__pmBridge.recordStep(step);
      } else if (window.top) {
        window.top.postMessage({ __pmType: 'PM_REC_STEP', step }, '*');
      }
    } catch (_) {}
  };

  const cssEsc = (v) => {
    try { return window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/[^a-zA-Z0-9_-]/g, '\\\\$&'); }
    catch (_) { return String(v).replace(/[^a-zA-Z0-9_-]/g, '\\\\$&'); }
  };

  function buildSelectors(el) {
    const sels = [];
    if (!el || el.nodeType !== 1) return sels;
    if (el.id && !/^(:r|ng-|ember|react-select|rc_select|rc-tabs)/i.test(el.id) && !/\\d{5,}/.test(el.id)) {
      sels.push('#' + cssEsc(el.id));
    }
    const dt = el.getAttribute('data-testid') || el.getAttribute('data-test') || el.getAttribute('data-key');
    if (dt) sels.push(el.tagName.toLowerCase() + '[data-testid="' + dt.replace(/"/g, '\\\\"') + '"]');
    if (el.getAttribute('name')) {
      sels.push(el.tagName.toLowerCase() + '[name="' + el.getAttribute('name').replace(/"/g, '\\\\"') + '"]');
    }
    if (el.getAttribute('title')) {
      sels.push(el.tagName.toLowerCase() + '[title="' + el.getAttribute('title').replace(/"/g, '\\\\"') + '"]');
    }
    const a = el.closest('a[href]');
    if (a) {
      const href = a.getAttribute('href') || '';
      if (href && href !== '#' && !/^javascript:/i.test(href)) {
        try {
          const u = new URL(href, location.href);
          sels.push('a[href*="' + u.pathname.replace(/"/g, '\\\\"') + '"]');
        } catch (_) {}
      }
    }
    const parts = [];
    let cur = el;
    for (let depth = 0; cur && cur.nodeType === 1 && cur !== document.body && depth < 5; depth++) {
      if (cur.id && !/^(:r|ng-|ember|react-select|rc_select|rc-tabs)/i.test(cur.id) && !/\\d{5,}/.test(cur.id)) {
        parts.unshift('#' + cssEsc(cur.id));
        break;
      }
      let p = cur.tagName.toLowerCase();
      const cls = clean(cur.className).split(/\\s+/).filter((c) => c && !/^(active|focus|hover|open|selected|ng-)/.test(c) && c.length < 28).slice(0, 2);
      if (cls.length) p += '.' + cls.map(cssEsc).join('.');
      const parent = cur.parentElement;
      if (parent) {
        const same = [...parent.children].filter((x) => x.tagName === cur.tagName);
        if (same.length > 1) p += ':nth-of-type(' + (same.indexOf(cur) + 1) + ')';
      }
      parts.unshift(p);
      cur = parent;
    }
    if (parts.length) sels.push(parts.join(' > '));
    return [...new Set(sels)].slice(0, 5);
  }

  function isPeriodField(el) {
    if (!el) return false;
    const lbl = clean(
      (el.labels && el.labels[0]?.innerText) ||
      el.getAttribute('aria-label') ||
      el.getAttribute('placeholder') ||
      el.getAttribute('name') ||
      el.id ||
      (el.closest('.field,.form-group,label')?.innerText || '').slice(0, 80)
    );
    const fold = lbl.replace(/İ/g, 'i').toLowerCase().replace(/ə/g, 'e').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/\\u0307/g, '');
    if (/istifadeci\\s*id|pin|telefon|phone|userid|parol|sifre/.test(fold)) return false;
    const txt = fold + ' ' + clean(el.tagName === 'SELECT' ? [...el.options].slice(0, 4).map((o) => o.text).join(' ') : (el.value || ''));
    return /\\bdovr\\b|\\bperiod\\b|\\bhesabat\\b|\\bay\\b|\\bil\\b|\\bmonth\\b|\\byear\\b|\\btarix\\b|\\b20\\d{2}\\b|(0?[1-9]|1[0-2])[.\\/-](20\\d{2})/i.test(txt);
  }

  function flashEl(el) {
    try {
      const prev = el.style.outline;
      el.style.outline = '2px solid #dc2626';
      setTimeout(() => { try { el.style.outline = prev; } catch (_) {} }, 380);
    } catch (_) {}
  }

  document.addEventListener('pointerdown', (e) => {
    if (!window.__pmRecActive) return;
    const t = e.target;
    if (!t || t.nodeType !== 1) return;
    if (t.closest('#__pmFloatingBar')) return;
    const interactive = t.closest('a,button,input,select,textarea,[role="button"],[role="tab"],[role="menuitem"],[role="option"],[onclick],td,th,tr');
    const el = interactive || t;
    const tag = el.tagName.toLowerCase();
    if (tag === 'select' || tag === 'textarea' || (tag === 'input' && !['button', 'submit', 'reset', 'checkbox', 'radio'].includes((el.type || 'text').toLowerCase()))) {
      return;
    }
    if (el === document.body || el === document.documentElement) return;
    const tr = el.closest('tbody tr, [role="row"]:not([aria-rowindex="1"])');
    const inHeader = Boolean(el.closest('thead, [role="columnheader"]'));
    let kind = 'click';
    let rowText = '';
    let cellTexts = [];
    let rowActionText = '';
    if (tr && !inHeader && tr.querySelectorAll('td,[role="cell"]').length >= 2) {
      kind = 'open_row';
      rowText = clean(tr.innerText).slice(0, 260);
      cellTexts = [...tr.querySelectorAll('td,[role="cell"]')].map((c) => clean(c.innerText).slice(0, 90)).filter(Boolean);
      const clickBtn = t.closest('a,button,[role="button"]') || el;
      rowActionText = clean(clickBtn.innerText || clickBtn.title || clickBtn.getAttribute('aria-label') || '');
    }
    const text = clean(el.innerText || el.value || el.title || el.getAttribute('aria-label') || '').slice(0, 140);
    if (!text && kind === 'click' && !el.closest('a,button')) return;
    flashEl(el);
    sendStep({
      kind,
      tag,
      text: kind === 'open_row' ? (rowActionText || text) : text,
      ariaLabel: clean(el.getAttribute('aria-label') || ''),
      title: clean(el.getAttribute('title') || ''),
      href: el.closest('a')?.getAttribute('href') || '',
      selectors: buildSelectors(t.closest('a,button,[role="button"]') || el),
      rowText,
      cellTexts,
      rowActionText,
      pageUrl: location.href,
      frameUrl: location.href,
      isPopup: Boolean(window.opener),
      ts: Date.now(),
    });
  }, true);

  document.addEventListener('dblclick', (e) => {
    if (!window.__pmRecActive) return;
    const t = e.target;
    if (!t || t.nodeType !== 1 || t.closest('#__pmFloatingBar')) return;
    sendStep({ kind: 'dblclick', pageUrl: location.href, ts: Date.now() });
  }, true);

  document.addEventListener('change', (e) => {
    if (!window.__pmRecActive) return;
    const el = e.target;
    if (!el || el.nodeType !== 1 || el.closest('#__pmFloatingBar')) return;
    const tag = el.tagName.toLowerCase();
    if (tag !== 'select' && tag !== 'input' && tag !== 'textarea') return;
    const inputType = (el.type || 'text').toLowerCase();
    if (tag === 'input' && ['button', 'submit', 'reset', 'file'].includes(inputType)) return;
    const selectedText = tag === 'select' && el.selectedOptions?.[0] ? clean(el.selectedOptions[0].text) : '';
    const val = (tag === 'input' && (inputType === 'checkbox' || inputType === 'radio')) ? String(el.checked) : String(el.value ?? '');
    flashEl(el);
    sendStep({
      kind: tag === 'select' ? 'select_change' : 'input_fill',
      tag,
      inputType,
      text: selectedText || val,
      value: val,
      selectedText,
      name: el.getAttribute('name') || '',
      id: el.id || '',
      ariaLabel: clean(el.getAttribute('aria-label') || el.getAttribute('placeholder') || ''),
      isPeriodControl: isPeriodField(el),
      selectors: buildSelectors(el),
      pageUrl: location.href,
      frameUrl: location.href,
      isPopup: Boolean(window.opener),
      ts: Date.now(),
    });
  }, true);
})();
`;

function detectPortal(url) {
  const u = String(url || '').toLowerCase();
  if (u.includes('e-taxes.gov.az')) return 'vergi';
  if (u.includes('e-social.gov.az') || u.includes('sosial.gov.az')) return 'emas';
  if (u.includes('isb.az')) return 'isb';
  if (u.includes('customs.gov.az')) return 'gomruk';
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
        try {
          window.__pmListProg = {
            dir: isOut ? 'geden' : 'gelen',
            dirLabel: isOut ? 'Göndərilənlər' : 'Gələnlər',
            read: targets.length,
            total: Number(json.totalCount || json.totalElements || json.total || 0) || 0,
            offset,
          };
        } catch (_) {}
        if (!list.length || json.hasMore === false || list.length < 50 || offset >= 10000) break;
      }
    }
    try { delete window.__pmListProg; } catch (_) {}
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
    const reportId = (tbl && tbl.reportId) || sp.get('reportId') || options?.reportId || '';
    if (!tbl && !reportId) {
      // Check if user opened a single contract/order view (e.g. "2C54SSR000700 - Əmək müqaviləsi" -> "Sənəd" tab)
      const bodyTxt = String(document.body?.innerText || '').trim();
      const hdrMatch = bodyTxt.match(/([A-Z0-9]{6,22})\\s*[-–]\\s*(Əmək müqaviləsi[^\\n]*|Xitam əmri[^\\n]*|Əmək müqaviləsinə dəyişiklik[^\\n]*)/i);
      const docKeywords = /əməyin mühafizəsi|işçi əmək funksiyasını|əmək haqqı:|mükafat verilir/i.test(bodyTxt);
      if (window.magus?.callApi && (hdrMatch || docKeywords)) {
        const pickDocContainerHtml = () => {
          const iframes = [...document.querySelectorAll('iframe')];
          for (const ifr of iframes) {
            try {
              const idoc = ifr.contentDocument;
              if (idoc?.body && String(idoc.body.innerText || '').trim().length > 150) {
                const cl = idoc.body.cloneNode(true);
                cl.querySelectorAll('script, style').forEach((s) => s.remove());
                return { html: cl.innerHTML, text: String(idoc.body.innerText || '').trim() };
              }
            } catch (_) {}
          }
          const cands = [...document.querySelectorAll('.tab-pane.active, [role="tabpanel"]:not([hidden]), .document-content, .doc-body, main, .card-body, .container-fluid')]
            .filter((el) => !el.closest('#__pmFloatingBar') && String(el.innerText || '').length > 180)
            .sort((a, b) => a.innerHTML.length - b.innerHTML.length);
          const best = cands.find((el) => /əməyin mühafizəsi|əmək funksiyasını|əmək haqqı:|4\\.3\\.|4\\.4\\./i.test(el.innerText || '')) || cands[0];
          if (!best) return { html: '', text: '' };
          const cl = best.cloneNode(true);
          cl.querySelectorAll('#__pmFloatingBar, script, button').forEach((x) => x.remove());
          return { html: cl.innerHTML, text: String(cl.innerText || '').trim() };
        };
        const docContent = pickDocContainerHtml();
        let docOid = sp.get('docOid') || '';
        if (!docOid) {
          for (const el of document.querySelectorAll('*')) {
            const d = el.__vue__?.$data || el.__vue__;
            if (d && (d.docOid || d.selectedDocOid)) { docOid = String(d.docOid || d.selectedDocOid); break; }
          }
        }
        const docNo = hdrMatch ? hdrMatch[1].trim() : (docOid || 'OPEN_DOC');
        const docTitle = hdrMatch ? hdrMatch[2].trim() : 'Əmək müqaviləsi';
        const cat = /xitam/i.test(docTitle) ? 'emas_xitam' : (/dəyiş/i.test(docTitle) ? 'emas_deyisiklik' : 'emas_muqavile');
        return {
          ok: true,
          hasMagus: true,
          activeTaxpayer: detectTaxpayer(),
          singleDocCaptured: {
            docOid: docOid || docNo,
            docNo,
            kindLbl: docTitle,
            category: cat,
            docHtml: docContent.html.slice(0, 120000),
            docText: docContent.text.slice(0, 60000),
          },
          counts: { [cat]: 1 },
          targets: [{ docOid: docOid || docNo, docNo, kindLbl: docTitle, category: cat }],
        };
      }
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
    const attrs = (tbl && tbl.currentInput && tbl.currentInput.attributes) ? tbl.currentInput.attributes : (options?.attributes || {});
    if (reportId && window.magus?.callApi) {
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
      if (tbl || reportId) {
        return {
          ok: true,
          hasMagus: true,
          empty: true,
          activeTaxpayer: detectTaxpayer(),
          reportId,
          reportAttrs: attrs,
          pageTitle: document.title || '',
          pageUrl: location.href,
          counts: { emas_muqavile: 0, emas_deyisiklik: 0, emas_xitam: 0 },
          targets: [],
        };
      }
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
      reportAttrs: attrs,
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
          'employmentClassification', 'economicActivity', 'salaryPaymentType', 'positionType', 'staffType',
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
      const defaultAppName = isOrder ? 'AppEmpContractTerminate' : 'AppEmploymentContractOnline';
      try {
        const mainRes = await safeSvc('eroom.getDocMainData', { docOid: t.docOid });
        const svcName = mainRes?.appName || mainRes?.serviceName || defaultAppName;
        let editRes = await safeSvc('eroom.getEditForm', { serviceName: svcName, docOid: t.docOid });
        if ((!editRes || !editRes.resultData) && svcName !== defaultAppName) {
          editRes = await safeSvc('eroom.getEditForm', { serviceName: defaultAppName, docOid: t.docOid });
        }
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
          paymentType: findLookup('monthlyWagePaymentType', contDet?.paymentType || contDet?.salaryPaymentType),
          workConditions: findLookup('workConditions', contDet?.badCondId || contDet?.workingConditionId),
          education: findLookup('educationLevel', contDet?.education),
          contractTemplateType: findLookup('contractTemplateType', contDet?.contractTemplateType),
          personelCategory: findLookup('personelCategory', contDet?.personelCategory),
          workChargedType: findLookup('workChargedType', contDet?.workChargedType),
          workplaceSector: findLookup('workplaceSector', contDet?.workplaceSector),
          trialDurationCycle: findLookup('trialDurationCycle', contDet?.trialDurationCycle),
          contractDurationCycle: findLookup('contractDurationCycle', contDet?.contractDurationCycle),
          employmentClassification: findLookup('employmentClassification', contDet?.employmentClassification || contDet?.employmentClassId),
          economicActivity: findLookup('economicActivity', contDet?.economicActivityId || contEnt?.economicActivityId),
        } : {};
        const docHtml = String(mainRes?.docHtml || mainRes?.html || mainRes?.htmlContent || mainRes?.docContent || '').slice(0, 120000);
        const docText = String(mainRes?.docText || mainRes?.textContent || '').slice(0, 60000);
        const rawAttachments = [
          ...(Array.isArray(mainRes?.attachments) ? mainRes.attachments : []),
          ...(Array.isArray(mainRes?.files) ? mainRes.files : []),
          ...(Array.isArray(rd?.attachments) ? rd.attachments : []),
        ].filter(Boolean).slice(0, 20);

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
          docHtml,
          docText,
          attachments: stripHeavy(rawAttachments),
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
    } else if (/isb\\.az/i.test(location.hostname || '') || /icbari\\s*s[iı]ğorta\\s*bürosu/i.test(headerTxt)) {
      const selOptTxt = clean([...document.querySelectorAll('select option:checked')].map((o) => o.textContent).join(' '));
      const srcTxt = headerTxt + '\\n' + selOptTxt;
      const isbMatch = srcTxt.match(/([^\\n·]{3,100}?(?:MMC|QSC|ASC|MƏHDUD MƏSULİYYƏTLİ|FİLIAL|BƏLƏDİYYƏ|İDARƏ)[^\\n·]{0,40})\\s*[·\\-]\\s*(\\d{10})/i)
        || srcTxt.match(/([^\\n·-]{3,90})\\s*[·\\-]\\s*(\\d{10})/);
      if (isbMatch) {
        activeTaxpayer = { voen: isbMatch[2], identifier: isbMatch[2], name: clean(isbMatch[1]).slice(0, 120), source: 'isb_header' };
      } else {
        const d10 = srcTxt.match(/\\b(\\d{10})\\b/);
        if (d10) activeTaxpayer = { voen: d10[1], identifier: d10[1], name: '', source: 'isb_header_digits' };
      }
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
    const cellTxt = (c) => clean(c.innerText || c.textContent);
    if (el.matches('table')) {
      const trs = [...el.querySelectorAll('tr')];
      if (!trs.length) return null;
      const headTr = el.querySelector('thead tr') || trs[0];
      const headers = [...headTr.querySelectorAll('th,td')].map(cellTxt);
      const bodyTrs = [...el.querySelectorAll('tbody tr')];
      const rows = (bodyTrs.length ? bodyTrs : trs.slice(1)).map((tr) => [...tr.querySelectorAll('td,th')].map(cellTxt))
        .filter((r) => r.some(Boolean) && !/^məlumat\\s*(tapılmadı|yoxdur)$/i.test(r.join(' ')));
      if (!rows.length && headers.filter(Boolean).length < 2) return null;
      return { kind: 'table', frameUrl: location.href, index: tIdx, selector: buildSelector(el), headers, rowCount: rows.length, sampleRows: rows.slice(0, 5) };
    }
    const headers = [...el.querySelectorAll('[role="columnheader"]')].map(cellTxt);
    const rowEls = [...el.querySelectorAll('[role="row"]')];
    const dataRows = [];
    for (const rEl of rowEls) {
      if (rEl.querySelector('[role="columnheader"]')) continue;
      const cells = [...rEl.querySelectorAll('[role="gridcell"], [role="cell"]')].map(cellTxt);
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
  const childWins = new Set();
  let activePortalIntent = 'vergi';
  let currentPartition = PARTITION;
  let currentVisible = true;
  let cmdBusy = false;
  let polling = false;
  let pollAbort = null;
  let stopped = false;
  const failedCompanySet = new Set();

  const AZ_MONTHS = ['', 'Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'İyun', 'İyul', 'Avqust', 'Sentyabr', 'Oktyabr', 'Noyabr', 'Dekabr'];
  const AZ_MONTH_PATTERNS = [
    null, /yanvar|jan/, /fevral|feb/, /mart|mar/, /aprel|apr/, /may/, /iyun|jun/,
    /iyul|jul/, /avqust|aug/, /sentyabr|sep/, /oktyabr|oct/, /noyabr|nov/, /dekabr|dec/,
  ];

  function parsePeriodChoice(opts = {}) {
    const sp = opts.syncPeriod && typeof opts.syncPeriod === 'object' ? opts.syncPeriod : null;
    const rawFrom = String(opts.dateFrom || sp?.dateFrom || '').trim().slice(0, 10);
    const rawTo = String(opts.dateTo || sp?.dateTo || '').trim().slice(0, 10);
    const isCustomDates = Boolean(
      (sp?.customRange || sp?.mode === 'custom_dates')
      || (rawFrom && rawTo && /^\d{4}-\d{2}-\d{2}$/.test(rawFrom) && /^\d{4}-\d{2}-\d{2}$/.test(rawTo) && !sp?.year && !opts.periodYear)
    );
    let year = Number(sp?.year || opts.periodYear || 0);
    let month = Number(sp?.month || opts.periodMonth || 0);
    if (!isCustomDates && !year && rawFrom && /^\d{4}-\d{2}-\d{2}$/.test(rawFrom)) {
      const mFrom = rawFrom.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      const mTo = rawTo.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (mFrom && mTo && mFrom[1] === mTo[1] && mFrom[2] === mTo[2]) {
        year = Number(mFrom[1]);
        month = Number(mFrom[2]);
      } else if (mFrom && mTo && mFrom[1] === mTo[1] && mFrom[2] === '01' && mFrom[3] === '01' && mTo[2] === '12' && mTo[3] === '31') {
        year = Number(mFrom[1]);
        month = 0;
      }
    }
    if (year < 2000 || year > 2100) year = 0;
    if (month < 1 || month > 12) month = 0;

    if (isCustomDates && rawFrom && rawTo && rawFrom <= rawTo) {
      const yFrom = Number(rawFrom.slice(0, 4));
      const mFrom = Number(rawFrom.slice(5, 7));
      const yTo = Number(rawTo.slice(0, 4));
      const mTo = Number(rawTo.slice(5, 7));
      const fmtAz = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
      const azLabel = `${fmtAz(rawFrom)} – ${fmtAz(rawTo)}`;
      const monthsInRange = [];
      let cy = yFrom;
      let cm = mFrom;
      for (let guard = 0; guard < 36 && (cy < yTo || (cy === yTo && cm <= mTo)); guard++) {
        const mm = String(cm).padStart(2, '0');
        monthsInRange.push({ year: cy, month: cm, mm, azLabel: `${mm}.${cy}`, key: `${mm}.${cy}` });
        cm++;
        if (cm > 12) { cm = 1; cy++; }
      }
      const singleM = monthsInRange.length === 1;
      return {
        customRange: true,
        allMonthsInYear: false,
        allMonthsInRange: true,
        monthsInRange,
        year: yFrom,
        month: singleM ? mFrom : 0,
        mm: singleM ? String(mFrom).padStart(2, '0') : '',
        isoYm: `${rawFrom}..${rawTo}`,
        mmYyyy: singleM ? `${String(mFrom).padStart(2, '0')}.${yFrom}` : '',
        azLabel,
        azTextLabel: azLabel,
        dateFrom: rawFrom,
        dateTo: rawTo,
        isAutoLatest: false,
      };
    }

    const mm = month ? String(month).padStart(2, '0') : '';
    const lastDay = (year && month) ? new Date(year, month, 0).getDate() : 31;
    const dateFrom = rawFrom || (year ? (month ? `${year}-${mm}-01` : `${year}-01-01`) : '');
    const dateTo = rawTo || (year ? (month ? `${year}-${mm}-${String(lastDay).padStart(2, '0')}` : `${year}-12-31`) : '');
    const azLabel = year ? (month ? `${mm}.${year}` : `${year}`) : '';
    const azTextLabel = year ? (month ? `${AZ_MONTHS[month]} ${year}` : `${year}`) : 'Avtomatik (Sonuncu)';
    return {
      customRange: false,
      allMonthsInYear: Boolean(year && !month),
      allMonthsInRange: Boolean(year && !month),
      monthsInRange: [],
      year,
      month,
      mm,
      isoYm: year ? (month ? `${year}-${mm}` : `${year}`) : '',
      mmYyyy: (year && month) ? `${mm}.${year}` : '',
      azLabel,
      azTextLabel,
      dateFrom,
      dateTo,
      isAutoLatest: !year,
    };
  }

  function closeChildPopups() {
    for (const cw of [...childWins]) {
      try { if (cw && !cw.isDestroyed()) cw.close(); } catch (_) {}
    }
    childWins.clear();
  }

  function getAllLiveFrames(win) {
    const out = [];
    const wins = [win, ...childWins].filter((w) => w && !w.isDestroyed());
    for (const w of wins) {
      try {
        const frames = w.webContents.mainFrame.framesInSubtree;
        for (let fi = 0; fi < frames.length; fi++) {
          out.push({ win: w, frame: frames[fi], frameIndex: fi, isChildWin: w !== win });
        }
      } catch (_) {}
    }
    return out;
  }

  async function hwClickPoint(targetWin, pt, expectedGen = localSyncGen, clickCount = 1) {
    if (!targetWin || targetWin.isDestroyed() || !pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return false;
    try {
      targetWin.webContents.focus();
      targetWin.webContents.sendInputEvent({ type: 'mouseMove', x: pt.x, y: pt.y });
      targetWin.webContents.sendInputEvent({ type: 'mouseDown', x: pt.x, y: pt.y, button: 'left', clickCount });
      await sleepInterruptible(45, expectedGen);
      if (targetWin && !targetWin.isDestroyed()) {
        targetWin.webContents.sendInputEvent({ type: 'mouseUp', x: pt.x, y: pt.y, button: 'left', clickCount });
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  async function hwDoubleClickPoint(targetWin, pt, expectedGen = localSyncGen) {
    if (!await hwClickPoint(targetWin, pt, expectedGen, 1)) return false;
    await sleepInterruptible(55, expectedGen);
    return await hwClickPoint(targetWin, pt, expectedGen, 2);
  }

  async function parseDownloadedExcelFile(filePath, mode = 'isb_isciler') {
    const buf = fs.readFileSync(filePath);
    if (!buf || !buf.length) return { headers: [], rows: [] };
    if (buf[0] === 0xD0 && buf[1] === 0xCF && buf[2] === 0x11 && buf[3] === 0xE0) {
      return { headers: [], rows: [], binaryXls: true };
    }
    let grid = [];
    const fmtCell = (v) => {
      if (v == null) return '';
      if (v instanceof Date) {
        const d = String(v.getDate()).padStart(2, '0');
        const m = String(v.getMonth() + 1).padStart(2, '0');
        const y = v.getFullYear();
        return `${d}.${m}.${y}`;
      }
      if (typeof v === 'object') {
        if (Array.isArray(v.richText)) return v.richText.map((x) => x.text || '').join('').trim();
        if (v.result !== undefined) return fmtCell(v.result);
        if (v.text !== undefined) return String(v.text).trim();
      }
      return String(v).replace(/\s+/g, ' ').trim();
    };
    const decHtml = (s) => String(s || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&quot;/gi, '"')
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
      .replace(/\s+/g, ' ')
      .trim();

    if (buf[0] === 0x50 && buf[1] === 0x4B) {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(filePath);
      const ws = wb.worksheets.find((s) => s.actualRowCount > 0) || wb.worksheets[0];
      if (ws) {
        const maxC = Math.max(ws.columnCount || 0, 1);
        ws.eachRow({ includeEmpty: false }, (row) => {
          const arr = [];
          const rowCols = Math.max(maxC, row.cellCount || 0);
          for (let ci = 1; ci <= rowCols; ci++) {
            arr.push(fmtCell(row.getCell(ci).value));
          }
          if (arr.some((x) => x !== '')) grid.push(arr);
        });
      }
    } else {
      const headTxt = buf.slice(0, 4096).toString('utf8');
      if (/<table\b|<tr\b/i.test(headTxt)) {
        const full = buf.toString('utf8');
        const trMatches = full.match(/<tr\b[\s\S]*?<\/tr>/gi) || [];
        for (const tr of trMatches) {
          const cells = tr.match(/<t[hd]\b[\s\S]*?<\/t[hd]>/gi) || [];
          const arr = cells.map((c) => decHtml(c));
          if (arr.some((x) => x !== '')) grid.push(arr);
        }
      } else if (/<\?xml[\s\S]{0,400}<Workbook|<Row\b/i.test(headTxt)) {
        const full = buf.toString('utf8');
        const rowMatches = full.match(/<(?:\w+:)?Row\b[\s\S]*?<\/(?:\w+:)?Row>/gi) || [];
        for (const rXml of rowMatches) {
          const cells = rXml.match(/<(?:\w+:)?Cell\b[\s\S]*?<\/(?:\w+:)?Cell>/gi) || [];
          const arr = cells.map((cXml) => decHtml(cXml));
          if (arr.some((x) => x !== '')) grid.push(arr);
        }
      } else {
        const lines = buf.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
        const sep = lines[0]?.includes(';') ? ';' : (lines[0]?.includes('\t') ? '\t' : ',');
        grid = lines.map((l) => l.split(sep).map((c) => c.replace(/^"|"$/g, '').trim()));
      }
    }
    if (!grid.length) return { headers: [], rows: [] };

    const hdrRx = mode === 'vergi_evezlesen'
      ? /seriya|qaimə|e-?qaimə|vöen|voen|mal\s*göndər|satıc|ədv|edv|əvəzləş|məbləğ|yekun|tarix|sıra|nömr/
      : /f[iı]n|tam\s*ad|müq\.?\s*n[oö]|sığorta|əmək\s*haqq|status|vəzifə/;

    let hdrIdx = 0;
    for (let i = 0; i < Math.min(12, grid.length); i++) {
      const rowTxt = grid[i].join(' ').replace(/İ/g, 'i').toLowerCase().replace(/\u0307/g, '');
      const nonEmpty = grid[i].filter((x) => x !== '').length;
      if (nonEmpty >= 3 && hdrRx.test(rowTxt)) {
        hdrIdx = i;
        break;
      }
    }
    const rawHdr = grid[hdrIdx] || [];
    const keepCols = [];
    for (let c = 0; c < rawHdr.length; c++) {
      const hasColData = Boolean(rawHdr[c]) || grid.slice(hdrIdx + 1).some((r) => Boolean(r[c]));
      if (hasColData) keepCols.push(c);
    }
    const headers = keepCols.map((c, idx) => rawHdr[c] || `Sütun_${idx + 1}`);
    const rows = grid
      .slice(hdrIdx + 1)
      .map((r) => keepCols.map((c) => r[c] ?? ''))
      .filter((r) => r.filter((x) => x !== '').length >= 2)
      .filter((r) => {
        const firstTwo = [r[0], r[1], r[2]].map((x) => String(x || '').replace(/İ/g, 'i').toLowerCase().replace(/\u0307/g, '').trim());
        if (firstTwo.some((t) => /^(cəmi|yekun|ümumi\s*cəm|total|итого)\b/.test(t))) return false;
        return true;
      });
    return { headers, rows };
  }

  async function downloadPortalExcel(win, tgtWin, tgtFrame, info, myGen, prefix = 'export') {
    let dlTempPath = '';
    let gotWillDownload = false;
    try {
      const dlPromise = new Promise((resolve) => {
        const timer = setTimeout(() => {
          try { win.webContents.session.removeListener('will-download', onDl); } catch (_) {}
          resolve(null);
        }, 20000);
        const onDl = (_ev, item) => {
          gotWillDownload = true;
          const fname = String(item.getFilename() || `${prefix}.xlsx`).replace(/[^\w.\-]/g, '_');
          dlTempPath = path.join(os.tmpdir(), `pm_${prefix}_${Date.now()}_${fname}`);
          try { item.setSavePath(dlTempPath); } catch (_) {}
          item.once('done', (_e2, state) => {
            clearTimeout(timer);
            resolve(state === 'completed' ? dlTempPath : null);
          });
        };
        const dlSes = (tgtWin && !tgtWin.isDestroyed() ? tgtWin.webContents.session : null) || win.webContents.session;
        dlSes.once('will-download', onDl);
      });

      const attrSel = info?.attrSel || '[data-pm-excel-dl="1"]';
      const attrName = attrSel.replace(/^\[|\]$/g, '').split('=')[0];
      await tgtFrame.executeJavaScript(`(() => {
        const el = document.querySelector(${JSON.stringify(attrSel)});
        if (el) {
          el.removeAttribute(${JSON.stringify(attrName)});
          el.scrollIntoView({ block: 'center', inline: 'center' });
          el.click();
        }
      })()`).catch(() => {});

      await sleepInterruptible(1600, myGen);
      if (!gotWillDownload && info?.point && tgtWin && !tgtWin.isDestroyed()) {
        await hwClickPoint(tgtWin, info.point, myGen);
      }

      const completedPath = await dlPromise;
      return { completedPath, dlTempPath, gotWillDownload };
    } catch (e) {
      return { completedPath: null, dlTempPath, gotWillDownload, error: e?.message || String(e) };
    }
  }

  const baseUrl = `http://127.0.0.1:${port}`;

  function partitionForSessionKey(sessionKey) {
    const clean = String(sessionKey || '').replace(/[^a-zA-Z0-9_-]/g, '');
    return clean && clean !== 'default' ? `persist:pm_${clean}` : PARTITION;
  }

  function apiReq(method, p, body) {
    return new Promise((resolve, reject) => {
      const data = body ? JSON.stringify(body) : null;
      let settled = false;
      const done = (fn, val) => {
        if (settled) return;
        settled = true;
        fn(val);
      };
      const req = http.request({
        host: '127.0.0.1',
        port,
        path: p,
        method,
        headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {},
      }, (res) => {
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { buf += c; });
        res.on('end', () => {
          try { done(resolve, JSON.parse(buf)); } catch (_) { done(resolve, {}); }
        });
        res.on('error', (err) => done(reject, err));
      });
      req.setTimeout(32000, () => {
        req.destroy(new Error(`HTTP timeout: ${method} ${p}`));
      });
      req.on('error', (err) => done(reject, err));
      if (data) req.write(data);
      req.end();
    });
  }

  function getCleanUserAgent(part = currentPartition) {
    const raw = session.fromPartition(part).getUserAgent();
    return raw.replace(/\s*Electron\/[^\s]+/gi, '').replace(/\s*PortalMonitor\/[^\s]+/gi, '').replace(/\s*portal-monitor\/[^\s]+/gi, '');
  }

  function setVisible(visible) {
    const isSilentTest = process.env.PM_TEST_SILENT === '1';
    currentVisible = isSilentTest ? false : Boolean(visible);
    if (!isSilentTest && currentVisible && (!portalWin || portalWin.isDestroyed())) {
      openPortal(PORTAL_URLS[activePortalIntent] || PORTAL_URLS.vergi, { show: true });
    } else if (portalWin && !portalWin.isDestroyed()) {
      if (isSilentTest) {
        try { portalWin.setPosition(-3200, -3200); portalWin.showInactive(); } catch (_) {}
      } else if (currentVisible) {
        if (portalWin.isMinimized()) portalWin.restore();
        portalWin.show();
        portalWin.focus();
      } else {
        portalWin.hide();
      }
    }
    apiReq('POST', '/api/ext/sync-state', { windowVisible: currentVisible }).catch(() => {});
    return { ok: true, visible: currentVisible };
  }

  function isPendingVoenStr(v) {
    return /^PENDING_/i.test(String(v || '').trim());
  }

  let autoResolvePendingTimer = null;
  async function tryAutoResolvePendingCompanyFromWin(win) {
    if (!win || win.isDestroyed() || cmdBusy) return;
    const curUrl = win.webContents.getURL() || '';
    if (!curUrl || curUrl === 'about:blank' || isAuthPortalUrl(curUrl)) return;
    try {
      const [infoRes, compRes] = await Promise.all([
        apiReq('GET', '/api/app/info').catch(() => null),
        apiReq('GET', '/api/companies').catch(() => null),
      ]);
      const activeId = Number(infoRes?.config?.activeCompanyId || 0);
      const pendingComp = (compRes?.companies || []).find((c) => c.id === activeId && c.isPendingVoen);
      if (!pendingComp) return;
      for (const f of win.webContents.mainFrame.framesInSubtree) {
        const tp = await f.executeJavaScript(DETECT_TAXPAYER_EXPR).catch(() => null);
        const voen10 = String(tp?.voen || '').replace(/\D/g, '');
        if (voen10.length === 10) {
          await apiReq('POST', '/api/companies/resolve-identity', {
            companyId: pendingComp.id,
            activeTaxpayer: tp,
          }).catch(() => null);
          break;
        }
      }
    } catch (_) {}
  }

  function openPortal(targetUrl = 'https://new.e-taxes.gov.az/eportal/login', opts = {}) {
    const url = String(targetUrl || PORTAL_URLS[activePortalIntent] || 'https://new.e-taxes.gov.az/eportal/login').trim();
    const reqPortal = detectPortal(url);
    const prevIntent = activePortalIntent;
    if (reqPortal !== 'other') activePortalIntent = reqPortal;

    const isSilentTest = process.env.PM_TEST_SILENT === '1';
    const wantShow = isSilentTest ? true : (opts.show !== undefined ? Boolean(opts.show) : true);
    const targetPart = opts.partition ? String(opts.partition) : (currentPartition || PARTITION);

    if (portalWin && !portalWin.isDestroyed() && (opts.recreate || targetPart !== currentPartition)) {
      try { portalWin.destroy(); } catch (_) {}
      portalWin = null;
    }
    currentPartition = targetPart;

    if (portalWin && !portalWin.isDestroyed()) {
      currentVisible = wantShow;
      if (isSilentTest) {
        try { portalWin.setPosition(-3200, -3200); portalWin.showInactive(); } catch (_) {}
      } else if (wantShow) {
        if (portalWin.isMinimized()) portalWin.restore();
        portalWin.show();
        portalWin.focus();
      } else {
        portalWin.hide();
      }
      const cur = portalWin.webContents.getURL() || '';
      const curPortal = detectPortal(cur);
      const switchedIntent = reqPortal !== 'other' && curPortal === 'other' && prevIntent !== reqPortal;
      const switchedSite = reqPortal !== 'other' && curPortal !== 'other' && curPortal !== reqPortal;
      if (opts.forceReload || !cur || cur === 'about:blank' || isAuthPortalUrl(cur) || switchedSite || switchedIntent) {
        portalWin.loadURL(url);
      }
      apiReq('POST', '/api/ext/sync-state', { windowVisible: isSilentTest ? false : currentVisible }).catch(() => {});
      return portalWin;
    }

    const pSession = session.fromPartition(currentPartition);
    pSession.setUserAgent(getCleanUserAgent(currentPartition));
    currentVisible = wantShow;
    apiReq('POST', '/api/ext/sync-state', { windowVisible: isSilentTest ? false : currentVisible }).catch(() => {});

    portalWin = new BrowserWindow({
      width: 1240,
      height: 820,
      minWidth: 960,
      minHeight: 640,
      show: wantShow,
      ...(isSilentTest ? { x: -3200, y: -3200, skipTaskbar: true } : {}),
      title: 'PortalMonitor · Daxili Portal Brauzeri',
      icon: iconPath,
      autoHideMenuBar: false,
      webPreferences: {
        partition: currentPartition,
        preload: path.join(__dirname, 'portalPreload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        paintWhenInitiallyHidden: true,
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
            show: currentVisible || isSilentTest,
            ...(isSilentTest ? { x: -3200, y: -3200, skipTaskbar: true } : {}),
            icon: iconPath,
            webPreferences: {
              partition: currentPartition,
              preload: path.join(__dirname, 'portalPreload.js'),
              contextIsolation: true,
              nodeIntegration: false,
              backgroundThrottling: false,
              paintWhenInitiallyHidden: true,
            },
          },
        };
      }
      portalWin.loadURL(nextUrl);
      return { action: 'deny' };
    });

    portalWin.webContents.on('did-create-window', (cw) => {
      if (process.env.PM_TEST_SILENT === '1') {
        try { cw.setPosition(-3200, -3200); } catch (_) {}
      }
      childWins.add(cw);
      cw.on('closed', () => childWins.delete(cw));
      const injectCw = async () => {
        if (!cw || cw.isDestroyed()) return;
        try {
          for (const f of cw.webContents.mainFrame.framesInSubtree) {
            await f.executeJavaScript(HOOK_JS).catch(() => {});
            if (recSession.active) await f.executeJavaScript(RECORDER_JS).catch(() => {});
          }
          if (recSession.active) cw.webContents.send('pm-portal:rec-state', getRecStateSnapshot());
        } catch (_) {}
      };
      cw.webContents.on('did-finish-load', injectCw);
      cw.webContents.on('did-frame-finish-load', injectCw);
      cw.webContents.on('did-navigate-in-page', injectCw);
    });

    const injectMain = async () => {
      if (!portalWin || portalWin.isDestroyed()) return;
      try {
        for (const f of portalWin.webContents.mainFrame.framesInSubtree) {
          await f.executeJavaScript(HOOK_JS).catch(() => {});
          if (recSession.active) await f.executeJavaScript(RECORDER_JS).catch(() => {});
        }
        await portalWin.webContents.executeJavaScript(PAGE_OVERLAY_JS).catch(() => {});
        portalWin.webContents.send('pm-portal:rec-state', getRecStateSnapshot());
        clearTimeout(autoResolvePendingTimer);
        autoResolvePendingTimer = setTimeout(() => { tryAutoResolvePendingCompanyFromWin(portalWin); }, 450);
      } catch (_) {}
    };
    portalWin.webContents.on('did-finish-load', injectMain);
    portalWin.webContents.on('did-frame-finish-load', async () => {
      if (!portalWin || portalWin.isDestroyed() || !recSession.active) return;
      try {
        for (const f of portalWin.webContents.mainFrame.framesInSubtree) {
          await f.executeJavaScript(RECORDER_JS).catch(() => {});
        }
      } catch (_) {}
    });
    portalWin.webContents.on('did-navigate-in-page', async () => {
      if (!portalWin || portalWin.isDestroyed()) return;
      await portalWin.webContents.executeJavaScript(PAGE_OVERLAY_JS).catch(() => {});
      clearTimeout(autoResolvePendingTimer);
      autoResolvePendingTimer = setTimeout(() => { tryAutoResolvePendingCompanyFromWin(portalWin); }, 550);
      if (recSession.active) {
        try {
          for (const f of portalWin.webContents.mainFrame.framesInSubtree) {
            await f.executeJavaScript(RECORDER_JS).catch(() => {});
          }
        } catch (_) {}
      }
      portalWin.webContents.send('pm-portal:rec-state', getRecStateSnapshot());
    });

    portalWin.on('closed', () => {
      detachRecDownloadListener();
      currentVisible = false;
      apiReq('POST', '/api/ext/sync-state', { windowVisible: false }).catch(() => {});
      if (recSession.active) {
        recSession.active = false;
        broadcastRecState().catch(() => {});
      }
      closeChildPopups();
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

  // ---- V3.3.0 Unified Smart Action Recorder & Macro Replay Engine
  let recSession = {
    active: false,
    readyToFinalize: false,
    portal: 'vergi',
    docType: 'vergi_evezlesen',
    title: '',
    startUrl: '',
    steps: [],
    excelPreview: null,
    lastStepSig: '',
    lastStepAt: 0,
  };
  const attachedRecSessions = new Map();

  function getRecStateSnapshot() {
    return {
      active: Boolean(recSession.active),
      readyToFinalize: Boolean(recSession.readyToFinalize),
      portal: recSession.portal,
      docType: recSession.docType,
      title: recSession.title,
      startUrl: recSession.startUrl,
      steps: recSession.steps.slice(0, 60),
      excelPreview: recSession.excelPreview || null,
    };
  }

  async function broadcastRecState() {
    const snap = getRecStateSnapshot();
    await apiReq('POST', '/api/ext/rec-state', snap).catch(() => {});
    if (portalWin && !portalWin.isDestroyed()) {
      try { portalWin.webContents.send('pm-portal:rec-state', snap); } catch (_) {}
    }
    for (const cw of childWins) {
      if (cw && !cw.isDestroyed()) {
        try { cw.webContents.send('pm-portal:rec-state', snap); } catch (_) {}
      }
    }
    return snap;
  }

  function decodeXmlEntities(s) {
    return String(s || '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
      .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/&amp;/g, '&');
  }

  function parseXmlSimple(xmlStr) {
    const src = String(xmlStr || '').replace(/^\uFEFF/, '');
    const root = { name: '__root__', rawName: '__root__', attrs: {}, children: [], text: '' };
    const stack = [root];
    let pos = 0;
    const len = src.length;
    while (pos < len) {
      const lt = src.indexOf('<', pos);
      if (lt === -1) {
        if (pos < len) stack[stack.length - 1].text += decodeXmlEntities(src.slice(pos));
        break;
      }
      if (lt > pos) {
        stack[stack.length - 1].text += decodeXmlEntities(src.slice(pos, lt));
      }
      if (src.startsWith('<!--', lt)) {
        const end = src.indexOf('-->', lt + 4);
        pos = end === -1 ? len : end + 3;
        continue;
      }
      if (src.startsWith('<![CDATA[', lt)) {
        const end = src.indexOf(']]>', lt + 9);
        const cdata = end === -1 ? src.slice(lt + 9) : src.slice(lt + 9, end);
        stack[stack.length - 1].text += cdata;
        pos = end === -1 ? len : end + 3;
        continue;
      }
      if (src.startsWith('<?', lt)) {
        const end = src.indexOf('?>', lt + 2);
        pos = end === -1 ? len : end + 2;
        continue;
      }
      if (src.startsWith('<!', lt)) {
        const end = src.indexOf('>', lt + 2);
        pos = end === -1 ? len : end + 1;
        continue;
      }
      let gt = lt + 1;
      let quote = '';
      while (gt < len) {
        const ch = src[gt];
        if (quote) {
          if (ch === quote) quote = '';
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === '>') {
          break;
        }
        gt++;
      }
      if (gt >= len) break;
      const rawTag = src.slice(lt + 1, gt).trim();
      pos = gt + 1;
      if (!rawTag) continue;
      if (rawTag.startsWith('/')) {
        const closeName = rawTag.slice(1).trim().split(':').pop();
        for (let idx = stack.length - 1; idx >= 1; idx--) {
          if (stack[idx].name === closeName) {
            stack.length = idx;
            break;
          }
        }
        continue;
      }
      const selfClose = rawTag.endsWith('/');
      const cleanTag = selfClose ? rawTag.slice(0, -1).trim() : rawTag;
      const spIdx = cleanTag.search(/\s/);
      const fullName = spIdx === -1 ? cleanTag : cleanTag.slice(0, spIdx);
      const localName = fullName.split(':').pop();
      const attrs = {};
      if (spIdx !== -1) {
        const attrStr = cleanTag.slice(spIdx + 1);
        const attrRe = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
        let m;
        while ((m = attrRe.exec(attrStr)) !== null) {
          attrs[m[1]] = decodeXmlEntities(m[2] !== undefined ? m[2] : (m[3] || ''));
        }
      }
      const node = { name: localName, rawName: fullName, attrs, children: [], text: '' };
      stack[stack.length - 1].children.push(node);
      if (!selfClose) stack.push(node);
    }
    return root.children[0] || root;
  }

  function findXmlNode(node, targetName) {
    if (!node) return null;
    const want = String(targetName || '').toLowerCase();
    if (String(node.name || '').toLowerCase() === want) return node;
    for (const ch of node.children || []) {
      const hit = findXmlNode(ch, want);
      if (hit) return hit;
    }
    return null;
  }

  function getXmlChildText(node, targetName) {
    if (!node) return '';
    const want = String(targetName || '').toLowerCase();
    const direct = (node.children || []).find((c) => String(c.name || '').toLowerCase() === want);
    if (direct) return String(direct.text || '').trim();
    const nested = findXmlNode(node, want);
    return nested ? String(nested.text || '').trim() : '';
  }

  function formatXmlDateValue(raw) {
    const s = String(raw || '').trim();
    const m8 = s.match(/^(\d{2})(\d{2})(\d{4})$/);
    if (m8 && Number(m8[1]) >= 1 && Number(m8[1]) <= 31 && Number(m8[2]) >= 1 && Number(m8[2]) <= 12) {
      return `${m8[1]}.${m8[2]}.${m8[3]}`;
    }
    const mIso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (mIso) return `${mIso[3]}.${mIso[2]}.${mIso[1]}`;
    return s;
  }

  function isDataXmlFile(filePath, origName = '') {
    try {
      const buf = fs.readFileSync(filePath);
      if (!buf || !buf.length) return false;
      if ((buf[0] === 0x50 && buf[1] === 0x4B) || (buf[0] === 0xD0 && buf[1] === 0xCF)) return false;
      const head = buf.subarray(0, 1024).toString('utf8').replace(/^\uFEFF/, '').trimStart();
      if (/^<!doctype\s+html\b|^<html\b|<table\b|<tr\b/i.test(head) && !/^<\?xml\b/i.test(head)) return false;
      if (/schemas-microsoft-com:office:spreadsheet|<(?:\w+:)?Workbook[\s>]/i.test(head)) return false;
      if (/\.xml$/i.test(String(origName || filePath || ''))) return head.startsWith('<');
      return /^<\?xml\b|^<(?:beyanname|ozel|export|data|records|items)\b/i.test(head);
    } catch (_) {
      return false;
    }
  }

  function parseXmlDeclarationFile(filePath, docType = 'vergi_evezlesen') {
    const xmlStr = fs.readFileSync(filePath, 'utf8');
    const doc = parseXmlSimple(xmlStr);
    const donemNode = findXmlNode(doc, 'donem');
    const yil = getXmlChildText(donemNode, 'yil');
    const ay = getXmlChildText(donemNode, 'ay');
    const periodLabel = yil && ay ? `${String(ay).padStart(2, '0')}.${yil}` : '';
    const mukNode = findXmlNode(doc, 'mukellef');
    const voen = getXmlChildText(mukNode, 'vergiNo').replace(/\D/g, '');
    const fullName = [
      getXmlChildText(mukNode, 'soyadi'),
      getXmlChildText(mukNode, 'adi'),
      getXmlChildText(mukNode, 'ataAdi'),
    ].filter(Boolean).join(' ');
    const genelBey = findXmlNode(findXmlNode(doc, 'genel'), 'beyanname');
    const tipCode = getXmlChildText(genelBey, 'beyannameTipi');
    const tipAz = tipCode === '1' ? 'Dəqiqləşdirilmiş' : (tipCode === '2' ? 'Ləğv edilmiş' : (tipCode === '0' ? 'Cari' : ''));
    const vergiAsilNode = findXmlNode(doc, 'vergiAsil');
    const declTaxDue = getXmlChildText(vergiAsilNode, 'odenilmeli');
    const xmlMeta = {
      isVatDecl: String(doc.name || '').toLowerCase() === 'beyanname',
      kodVer: doc.attrs?.kodVer || '',
      periodLabel,
      voen,
      fullName,
      beyannameTipiAz: tipAz,
      declTaxDue,
    };

    const fmtAmt = (v) => {
      const s = String(v ?? '').trim();
      if (!s) return '';
      const n = Number(s.replace(',', '.'));
      return Number.isFinite(n) ? n.toFixed(2) : s;
    };

    if (xmlMeta.isVatDecl && docType === 'vergi_evezlesen' && xmlMeta.kodVer && !/^(VAT|EDV)/i.test(xmlMeta.kodVer)) {
      return {
        isXml: true,
        wrongDeclType: true,
        kodVer: xmlMeta.kodVer,
        headers: [],
        rows: [],
        xmlMeta,
      };
    }

    const hesabNode = findXmlNode(doc, 'HesabatDevriEnt');
    if (hesabNode || (xmlMeta.isVatDecl && docType === 'vergi_evezlesen')) {
      const headers = [
        'Sıra №',
        'Qaimənin seriyası',
        'Qaimənin nömrəsi',
        'VÖEN',
        'Qaimənin yazılma tarixi',
        'Ümumi məbləğ, manatla',
        'ƏDV məbləği, manatla',
        'Ödənilmiş ümumi məbləğ, manatla',
        'Ödənilmiş ƏDV məbləği, manatla',
        'Sətir kodu',
        'Çeşid',
      ];
      const rowNodes = (hesabNode?.children || []).filter((c) => String(c.name || '').toLowerCase() === 'row');
      const rows = rowNodes.map((rn, idx) => {
        const obj = {};
        for (const lf of rn.children || []) {
          obj[String(lf.name || '')] = String(lf.text || '').trim();
        }
        return [
          String(idx + 1),
          obj.seri || '',
          obj.no || '',
          obj.sahisVoen || obj.voen || '',
          formatXmlDateValue(obj.tarih || obj.tarix || ''),
          fmtAmt(obj.edvsiz),
          fmtAmt(obj.edvMeblag),
          fmtAmt(obj.nagdsizEdvsiz),
          fmtAmt(obj.nagdsizEdvMeblag),
          obj.setirKodu || '',
          obj.cesit ?? '',
        ];
      });
      return { isXml: true, headers, rows, xmlMeta };
    }

    const candidates = [];
    const walkGroups = (node) => {
      const groups = new Map();
      for (const ch of node.children || []) {
        if (!ch.children || !ch.children.length) continue;
        const k = String(ch.name || '');
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(ch);
      }
      for (const [tag, list] of groups.entries()) {
        const leafCounts = list.map((it) => (it.children || []).filter((c) => !c.children?.length).length);
        const avgLeaves = leafCounts.reduce((a, b) => a + b, 0) / Math.max(list.length, 1);
        if (avgLeaves >= 1) {
          const bonus = /^(row|item|record|entry|document|invoice|qaim|setir)$/i.test(tag) ? 1000 : 0;
          candidates.push({ list, score: bonus + list.length * avgLeaves });
        }
        for (const it of list) walkGroups(it);
      }
    };
    walkGroups(doc);
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0]?.list || [];
    const hdrSet = new Set();
    const rowMaps = best.map((it) => {
      const m = {};
      for (const ch of it.children || []) {
        if (ch.children?.length) continue;
        const k = String(ch.name || '').trim();
        if (!k) continue;
        hdrSet.add(k);
        const val = String(ch.text || '').trim();
        m[k] = /tarix|tarih|date/i.test(k) ? formatXmlDateValue(val) : val;
      }
      return m;
    });
    const headers = [...hdrSet];
    const rows = rowMaps.map((m) => headers.map((h) => m[h] ?? ''));
    return { isXml: true, headers, rows, xmlMeta };
  }

  async function parseDownloadedDataFile(filePath, origName = '', docType = 'vergi_evezlesen') {
    if (isDataXmlFile(filePath, origName)) {
      try {
        return parseXmlDeclarationFile(filePath, docType);
      } catch (_) {}
    }
    const res = await parseExcelAnyFormat(filePath, docType);
    return { ...res, isXml: false };
  }

  async function parseExcelAnyFormat(filePath, docType = 'vergi_evezlesen') {
    const parsed = await parseDownloadedExcelFile(filePath, docType).catch(() => ({ headers: [], rows: [] }));
    if (parsed && Array.isArray(parsed.rows) && parsed.rows.length > 0) return parsed;
    if (parsed?.binaryXls) return parsed;
    try {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(filePath);
      const ws = wb.worksheets[0];
      if (!ws) return parsed || { headers: [], rows: [] };
      const grid = [];
      ws.eachRow({ includeEmpty: false }, (row) => {
        const vals = (row.values || []).slice(1).map((v) => {
          if (v && typeof v === 'object' && v.result !== undefined) return String(v.result ?? '').trim();
          if (v && typeof v === 'object' && Array.isArray(v.richText)) return v.richText.map((r) => r.text || '').join('').trim();
          return String(v ?? '').trim();
        });
        if (vals.some(Boolean)) grid.push(vals);
      });
      if (grid.length < 2) return { headers: grid[0] || [], rows: [] };
      let hdrIdx = 0;
      for (let i = 0; i < Math.min(12, grid.length - 1); i++) {
        const nonEmpty = grid[i].filter(Boolean).length;
        if (nonEmpty >= 2 && /tarix|vöen|voen|ad|məbləğ|mebleg|seriya|nömrə|nomre|status|sənəd|bəyannamə/i.test(grid[i].join(' '))) {
          hdrIdx = i;
          break;
        }
        if (nonEmpty >= 3 && grid[i + 1]?.filter(Boolean).length >= 3) { hdrIdx = i; break; }
      }
      const headers = grid[hdrIdx].map((h, i) => h || `Sütun_${i + 1}`);
      const rows = grid.slice(hdrIdx + 1).filter((r) => r.some(Boolean) && !/^cəmi\b|^toplam\b/i.test(r.join(' ').trim()));
      return { headers, rows };
    } catch (_) {
      return parsed || { headers: [], rows: [] };
    }
  }

  function detachRecDownloadListener() {
    for (const [ses, fn] of attachedRecSessions.entries()) {
      try { ses.removeListener('will-download', fn); } catch (_) {}
    }
    attachedRecSessions.clear();
  }

  function attachRecDownloadListener(winObj) {
    if (!winObj || winObj.isDestroyed()) return;
    const ses = winObj.webContents.session;
    if (!ses || attachedRecSessions.has(ses)) return;
    const handler = (_ev, item) => {
      if (!recSession.active) return;
      const origName = item.getFilename ? item.getFilename() : 'export.xlsx';
      const safe = String(origName || 'export.xlsx').replace(/[^A-Za-z0-9._-]/g, '_');
      const tmpPath = path.join(os.tmpdir(), `pm_rec_${Date.now()}_${safe}`);
      const isXmlHint = /\.xml$/i.test(origName);
      try { item.setSavePath(tmpPath); } catch (_) {}
      setOverlayStatus(isXmlHint ? 'XML faylı analiz edilir...' : 'Excel faylı analiz edilir...').catch(() => {});
      item.once('done', async (_e, state) => {
        try {
          if (state !== 'completed' || !recSession.active) return;
          const parsed = await parseDownloadedDataFile(tmpPath, origName, recSession.docType || 'vergi_evezlesen');
          const actuallyXml = Boolean(isXmlHint || parsed.isXml);
          const last = recSession.steps[recSession.steps.length - 1];
          const dlMeta = {
            kind: actuallyXml ? 'download_xml' : 'download_excel',
            fileName: origName,
            previewHeaders: (parsed.headers || []).slice(0, 14),
            previewRowCount: (parsed.rows || []).length,
            ...(parsed.xmlMeta?.periodLabel ? { xmlPeriod: parsed.xmlMeta.periodLabel } : {}),
          };
          if (last && last.kind === 'click' && Date.now() - Number(last.ts || 0) < 15000) {
            Object.assign(last, dlMeta);
          } else {
            recSession.steps.push({ ...dlMeta, text: origName, ts: Date.now() });
          }
          recSession.excelPreview = {
            fileName: origName,
            isXml: actuallyXml,
            xmlPeriod: parsed.xmlMeta?.periodLabel || '',
            headers: (parsed.headers || []).slice(0, 14),
            rowCount: (parsed.rows || []).length,
            sampleRows: (parsed.rows || []).slice(0, 3),
          };
          const kindLabel = actuallyXml ? 'XML' : 'Excel';
          await setOverlayStatus(`✓ ${kindLabel} tutuldu (${parsed.rows.length} sətir) — Tamamla basa bilərsiniz`);
          await broadcastRecState();
        } catch (_) {
        } finally {
          try { fs.unlinkSync(tmpPath); } catch (_) {}
        }
      });
    };
    ses.on('will-download', handler);
    attachedRecSessions.set(ses, handler);
  }

  async function injectRecorderEverywhere() {
    const wins = [portalWin, ...childWins].filter((w) => w && !w.isDestroyed());
    for (const w of wins) {
      attachRecDownloadListener(w);
      try {
        for (const f of w.webContents.mainFrame.framesInSubtree) {
          await f.executeJavaScript(RECORDER_JS).catch(() => {});
        }
      } catch (_) {}
    }
  }

  async function deactivateRecorderEverywhere() {
    detachRecDownloadListener();
    const wins = [portalWin, ...childWins].filter((w) => w && !w.isDestroyed());
    for (const w of wins) {
      try {
        for (const f of w.webContents.mainFrame.framesInSubtree) {
          await f.executeJavaScript('window.__pmRecActive = false;').catch(() => {});
        }
      } catch (_) {}
    }
  }

  function recordRecStep(step) {
    if (!recSession.active || !step || typeof step !== 'object') return;
    if (step.kind === 'dblclick') {
      const last = recSession.steps[recSession.steps.length - 1];
      if (last && (last.kind === 'click' || last.kind === 'open_row') && Date.now() - Number(last.ts || 0) < 900) {
        last.clickCount = 2;
        broadcastRecState().catch(() => {});
      }
      return;
    }
    const sig = [step.kind, step.selectors?.[0] || '', step.text || '', step.value || '', String(step.rowText || '').slice(0, 48)].join('|');
    const now = Date.now();
    if (sig === recSession.lastStepSig && now - recSession.lastStepAt < 350) return;
    recSession.lastStepSig = sig;
    recSession.lastStepAt = now;
    if (!recSession.startUrl && step.pageUrl) recSession.startUrl = step.pageUrl;
    if (recSession.steps.length < 60) {
      recSession.steps.push({
        kind: String(step.kind || 'click'),
        tag: String(step.tag || ''),
        text: String(step.text || '').slice(0, 140),
        ariaLabel: String(step.ariaLabel || '').slice(0, 100),
        title: String(step.title || '').slice(0, 100),
        href: String(step.href || '').slice(0, 220),
        selectors: Array.isArray(step.selectors) ? step.selectors.slice(0, 5) : [],
        value: step.value !== undefined ? String(step.value).slice(0, 120) : undefined,
        selectedText: step.selectedText ? String(step.selectedText).slice(0, 120) : undefined,
        inputType: step.inputType || undefined,
        isPeriodControl: Boolean(step.isPeriodControl),
        rowText: step.rowText ? String(step.rowText).slice(0, 260) : undefined,
        cellTexts: Array.isArray(step.cellTexts) ? step.cellTexts.slice(0, 14) : undefined,
        rowActionText: step.rowActionText ? String(step.rowActionText).slice(0, 100) : undefined,
        pageUrl: String(step.pageUrl || '').slice(0, 320),
        frameUrl: String(step.frameUrl || '').slice(0, 320),
        isPopup: Boolean(step.isPopup),
        ts: now,
      });
    }
    setOverlayStatus(`🔴 Qeyd: ${recSession.steps.length} addım`).catch(() => {});
    broadcastRecState().catch(() => {});
  }

  async function startRecording(opts = {}) {
    const portalKey = opts.portal || 'vergi';
    if (!portalWin || portalWin.isDestroyed()) {
      openPortal(opts.url || PORTAL_URLS[portalKey] || PORTAL_URLS.vergi);
      await sleepInterruptible(700);
    }
    setVisible(true);
    try { portalWin?.focus(); } catch (_) {}
    const curUrl = portalWin && !portalWin.isDestroyed() ? portalWin.webContents.getURL() : (opts.url || '');
    recSession = {
      active: true,
      readyToFinalize: false,
      portal: portalKey || detectPortal(curUrl) || 'vergi',
      docType: String(opts.docType || ''),
      title: String(opts.title || ''),
      startUrl: curUrl,
      steps: [],
      excelPreview: null,
      lastStepSig: '',
      lastStepAt: 0,
    };
    await injectRecorderEverywhere();
    await setOverlayStatus('🔴 Yol öyrətmə aktivdir — portalda addımları klikləyin');
    return await broadcastRecState();
  }

  async function stopRecording(opts = {}) {
    recSession.active = false;
    recSession.readyToFinalize = true;
    await deactivateRecorderEverywhere();
    await setOverlayStatus('✅ Qeyd tamamlandı — proqramda qaydaları seçib saxlayın');
    const snap = await broadcastRecState();
    if (opts.fromOverlay && process.env.PM_TEST_SILENT !== '1') {
      try {
        const mw = typeof getMainWindow === 'function' ? getMainWindow() : null;
        if (mw && !mw.isDestroyed()) {
          if (mw.isMinimized()) mw.restore();
          mw.show();
          mw.focus();
        }
      } catch (_) {}
    }
    return snap;
  }

  async function cancelRecording() {
    recSession.active = false;
    recSession.readyToFinalize = false;
    recSession.steps = [];
    recSession.excelPreview = null;
    await deactivateRecorderEverywhere();
    await setOverlayStatus('Qeyd ləğv edildi');
    return await broadcastRecState();
  }

  async function selectAndOpenSmartTableRow(win, opts = {}, expectedGen = localSyncGen) {
    const periodOpt = opts.periodOpt || parsePeriodChoice(opts);
    const rules = opts.rules || {};
    const stepHint = opts.stepHint || {};
    const nextStep = opts.nextStep || null;
    const docType = opts.docType || '';
    const wantVat = docType === 'vergi_evezlesen'
      || /\/declaration\/type\/vat\b/i.test(String(nextStep?.href || ''))
      || /appendix-1-electronic-invoice/i.test(String(nextStep?.href || ''));
    const rowMode = rules.rowMode || 'period_latest';
    const declPrio = Array.isArray(rules.declarationPriority) && rules.declarationPriority.length
      ? rules.declarationPriority
      : ['kameral', 'deqiq', 'cari'];
    const maxPages = Math.min(30, Math.max(1, Number(rules.maxPages || (opts.scanPeriodsOnly || periodOpt?.allMonthsInYear || periodOpt?.allMonthsInRange ? 25 : 20))));
    const hintRowTxt = String(stepHint?.rowText || stepHint?.text || '');
    const hintDeclNoMatch = (hintRowTxt + ' ' + String(nextStep?.href || '')).match(/\b(\d{12,24})\b/);
    const hintDeclNo = hintDeclNoMatch ? hintDeclNoMatch[1] : '';

    const compareDeclNoDesc = (aNo, bNo) => {
      const da = String(aNo || '').replace(/\D/g, '');
      const db = String(bNo || '').replace(/\D/g, '');
      if (da && db && da !== db) {
        if (da.length !== db.length) return db.length - da.length;
        return da < db ? 1 : -1;
      }
      return 0;
    };
    const sortCandidatesList = (list, includeMonthDesc = false) => {
      return [...list].sort((a, b) => {
        if (wantVat && a.isExplicitVat !== b.isExplicitVat) return b.isExplicitVat ? 1 : -1;
        if (includeMonthDesc && a.pMonth && b.pMonth && a.pMonth !== b.pMonth) {
          return b.pMonth - a.pMonth;
        }
        if (b.maxTs !== a.maxTs) return b.maxTs - a.maxTs;
        const pa = declPrio.indexOf(a.declKind);
        const pb = declPrio.indexOf(b.declKind);
        if (pa !== pb) return (pa === -1 ? 99 : pa) - (pb === -1 ? 99 : pb);
        const cmpNo = compareDeclNoDesc(a.declNo, b.declNo);
        if (cmpNo !== 0) return cmpNo;
        if ((a.page || 0) !== (b.page || 0)) return (a.page || 0) - (b.page || 0);
        return (a.idx || 0) - (b.idx || 0);
      });
    };

    const foldHelperJs = `
      const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
      const fold = (s) => clean(s).replace(/İ/g, 'i').toLowerCase().replace(/ə/g, 'e').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ğ/g, 'g').replace(/ş/g, 's').replace(/ç/g, 'c').replace(/ı/g, 'i').replace(/\\u0307/g, '');
      const isElVis = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const st = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
      };
      const isElDis = (el) => {
        if (!el) return true;
        const li = el.closest('li') || el;
        const inner = el.querySelector ? el.querySelector('button, a') : null;
        const cls = String(el.className || '') + ' ' + String(li.className || '') + ' ' + String(inner?.className || '');
        return Boolean(
          el.disabled
          || inner?.disabled
          || el.getAttribute('aria-disabled') === 'true'
          || li.getAttribute('aria-disabled') === 'true'
          || /\\bdisabled\\b|ant-pagination-disabled|vis-pagination-disabled/i.test(cls)
        );
      };
      const countDataTables = (root) => {
        if (!root || !root.querySelectorAll) return 0;
        return [...root.querySelectorAll('table')].filter((t) => !t.parentElement?.closest('table') && t.querySelectorAll('tbody tr').length > 0).length;
      };
      const findScopedTable = (wantVatOnly, hRowTxt, hDeclNo) => {
        const nonVatHeadRx = /\\bmuzdlu\\b|odeme\\s*menbeyinde|\\bomv\\b|sadelesdir|menfeet\\s*verg|gelir\\s*verg|emlak\\s*verg|torpaq\\s*verg|meden\\s*verg|yol\\s*verg|\\baksiz\\b|\\bmdss\\b|sosial\\s*sigort|issizlik|icbari/;
        const vatHeadRx = /elave\\s*deyer|\\bedv\\b/;
        const tables = [...document.querySelectorAll('table')].filter((t) => {
          if (t.parentElement?.closest('table')) return false;
          const r = t.getBoundingClientRect();
          return r.width > 50 && r.height > 18 && t.querySelectorAll('tbody tr').length > 0;
        });
        if (!tables.length) return { tbl: null, pagRoot: document, tableHeading: '', tableCount: 0 };
        const getTableHeading = (tbl) => {
          let cur = tbl;
          const parts = [];
          for (let up = 0; up < 10 && cur && cur !== document.body; up++) {
            let prev = cur.previousElementSibling;
            let stepsBack = 0;
            while (prev && stepsBack < 3) {
              if (countDataTables(prev) > 0) break;
              const pt = clean(prev.innerText || '');
              if (pt && pt.length >= 3 && pt.length <= 240) {
                parts.push(pt);
                break;
              }
              prev = prev.previousElementSibling;
              stepsBack++;
            }
            const p = cur.parentElement;
            if (!p || p === document.body) break;
            if (countDataTables(p) > 1) break;
            const hd = [...p.querySelectorAll('h1,h2,h3,h4,h5,.ant-card-head-title,.vis-card-head-title,.ant-collapse-header,.vis-collapse-header,[class*="title"],[class*="heading"],[class*="header"]')]
              .filter((h) => !tbl.contains(h) && !h.contains(tbl) && !h.closest('table, thead, .ant-pagination, .vis-pagination'));
            for (const h of hd) {
              const txt = clean(h.innerText || '');
              if (txt.length >= 3 && txt.length <= 240) parts.push(txt);
            }
            cur = p;
          }
          return fold(parts.join(' | '));
        };
        const pagSelStr = '.ant-pagination, .vis-pagination, ul.pagination, .pagination, [class*="pagination"], [rel="next"], button.next, [aria-label*="next" i], [title*="next" i], [title*="növbəti" i], [title*="novbeti" i], [title*="sonrak" i]';
        const getNextTblTop = (tbl) => {
          const r = tbl.getBoundingClientRect();
          let nextTop = Infinity;
          for (const ot of tables) {
            if (ot === tbl) continue;
            const or = ot.getBoundingClientRect();
            if (or.top >= r.bottom - 10 && or.top < nextTop) nextTop = or.top;
          }
          return nextTop;
        };
        const hasVisiblePagInside = (el, maxTop) => {
          if (!el || !el.querySelectorAll) return false;
          const cands = [...el.querySelectorAll(pagSelStr)];
          return cands.some((p) => {
            if (p.closest('#__pmFloatingBar, table')) return false;
            const pr = p.getBoundingClientRect();
            return pr.width > 10 && pr.height > 8 && pr.top <= maxTop;
          });
        };
        const findPageStripBelow = (tbl, maxTop) => {
          const tr = tbl.getBoundingClientRect();
          const minTop = tr.bottom - 12;
          const limitTop = Math.min(tr.bottom + 280, maxTop - 4);
          if (limitTop <= minTop) return null;
          const btns = [...document.querySelectorAll('a,button,li,[role="button"]')].filter((b) => {
            if (b.closest('#__pmFloatingBar, .ant-select, .vis-select, .ant-pagination-options, .vis-pagination-options, table')) return false;
            if (!isElVis(b)) return false;
            const br = b.getBoundingClientRect();
            if (br.top < minTop || br.top > limitTop || br.width > 90 || br.height > 60) return false;
            const t = clean(b.innerText || '');
            return t === '1' || t === '2';
          });
          const b1 = btns.find((b) => clean(b.innerText || '') === '1');
          const b2 = btns.find((b) => clean(b.innerText || '') === '2');
          if (b1 && b2 && Math.abs(b1.getBoundingClientRect().top - b2.getBoundingClientRect().top) < 30) {
            let anc = b1.parentElement;
            for (let i = 0; i < 4 && anc && anc !== document.body; i++) {
              if (anc.contains(b2) && countDataTables(anc) === 0 && anc.getBoundingClientRect().height <= 140) return anc;
              anc = anc.parentElement;
            }
            return b1.parentElement;
          }
          return null;
        };
        const getPagRoot = (tbl) => {
          const nextTop = getNextTblTop(tbl);
          let cur = tbl;
          for (let up = 0; up < 12 && cur && cur !== document.body; up++) {
            if (countDataTables(cur) > 1) break;
            if (hasVisiblePagInside(cur, nextTop)) return cur;
            let sib = cur.nextElementSibling;
            let sibSteps = 0;
            while (sib && sibSteps < 2) {
              if (countDataTables(sib) > 0) break;
              const sr = sib.getBoundingClientRect();
              if (sr.top > nextTop) break;
              if (hasVisiblePagInside(sib, nextTop) || (/pagin/i.test(String(sib.className || '')) && sr.height > 8)) {
                return sib;
              }
              sib = sib.nextElementSibling;
              sibSteps++;
            }
            cur = cur.parentElement;
          }
          const strip = findPageStripBelow(tbl, nextTop);
          if (strip) return strip;
          return tables.length === 1 ? document : (tbl.closest('.ant-table-wrapper, .vis-table-wrapper') || tbl.parentElement || document);
        };
        let bestTbl = null, bestScore = -999999, bestHeading = '';
        for (let ti = 0; ti < tables.length; ti++) {
          const tbl = tables[ti];
          const heading = getTableHeading(tbl);
          const bodyTxt = fold([...tbl.querySelectorAll('tbody tr')].slice(0, 8).map((tr) => tr.innerText || '').join(' '));
          let score = 0;
          if (wantVatOnly) {
            if (heading && nonVatHeadRx.test(heading) && !vatHeadRx.test(heading)) score -= 10000;
            if (heading && vatHeadRx.test(heading)) score += 1000;
            if (vatHeadRx.test(bodyTxt)) score += 300;
            if (/kameral|deqiqles|cari/.test(bodyTxt) && /\\b(yanvar|fevral|mart|aprel|may|iyun|iyul|avqust|sentyabr|oktyabr|noyabr|dekabr)\\s+20\\d{2}\\b/.test(bodyTxt)) score += 150;
          }
          if (hDeclNo && bodyTxt.includes(String(hDeclNo).toLowerCase())) score += 400;
          if (hRowTxt && bodyTxt.includes(fold(hRowTxt).slice(0, 28))) score += 200;
          score -= ti;
          if (score > bestScore) { bestScore = score; bestTbl = tbl; bestHeading = heading; }
        }
        if (wantVatOnly && bestScore < -5000) {
          return { tbl: null, pagRoot: document, tableHeading: bestHeading, tableCount: tables.length, allTablesNonVat: true };
        }
        const chosen = bestTbl || tables[0];
        return { tbl: chosen, pagRoot: getPagRoot(chosen), tableHeading: bestHeading, tableCount: tables.length, allTablesNonVat: false };
      };
      const findActivePage = (root) => {
        const act = (root || document).querySelector('.ant-pagination-item-active, .vis-pagination-item-active, li.active, .pagination .active, [aria-current="page"]');
        if (!act) return 0;
        const n = Number(clean(act.innerText || ''));
        return Number.isFinite(n) && n > 0 ? n : 0;
      };
      const findNextBtn = (root) => {
        const sc = root || document;
        const cands = [...sc.querySelectorAll(
          'li.ant-pagination-next, .ant-pagination-next, li.vis-pagination-next, .vis-pagination-next, '
          + 'button.next, a.next, li.next, [rel="next"], '
          + '[aria-label*="next" i], [aria-label*="novbeti" i], [aria-label*="növbəti" i], '
          + '[title*="next" i], [title*="novbeti" i], [title*="növbəti" i], [title*="sonrak" i], '
          + 'a, button, [role="button"], li'
        )];
        const explicit = cands.find((el) => {
          if (el.closest('#__pmFloatingBar') || !isElVis(el)) return false;
          if (el.closest('.ant-select, .vis-select, .ant-pagination-options-size-changer, .vis-pagination-options-size-changer')) return false;
          if (el.matches('li.ant-pagination-next, .ant-pagination-next, li.vis-pagination-next, .vis-pagination-next, button.next, a.next, li.next, [rel="next"]')) {
            return !isElDis(el);
          }
          if (isElDis(el)) return false;
          const lbl = fold(el.getAttribute('aria-label') || el.getAttribute('title') || '');
          if (/\\b(next|novbeti|sonraki)\\b|next\\s*page|novbeti\\s*sehife|sonraki\\s*sehife|следующ/.test(lbl)) return true;
          const txt = fold(el.innerText || '');
          if (txt === 'sonraki' || txt === 'novbeti' || txt === 'next' || txt === '>' || txt === '›' || txt === '»') return true;
          if (el.closest('ul.ant-pagination, .ant-pagination, ul.vis-pagination, .vis-pagination, .pagination, [class*="pagination"]') && el.matches('li, button, a')) {
            if (el.querySelector('.anticon-right, .visicon-right, [data-icon="right"], svg[data-icon="right"], [aria-label="right"]')) return true;
          }
          return false;
        });
        if (explicit) return explicit;
        // Geometric fallback: button/icon immediately to the right of numbered page items inside pagRoot
        const numBtns = [...sc.querySelectorAll('li, a, button, [role="button"]')].filter((x) => {
          if (x.closest('#__pmFloatingBar, .ant-select, .vis-select, table') || !isElVis(x)) return false;
          return /^(?:[1-9]|1\\d|20)$/.test(clean(x.innerText || ''));
        });
        if (numBtns.length) {
          let rightmost = numBtns[0];
          for (const nb of numBtns) {
            if (nb.getBoundingClientRect().right > rightmost.getBoundingClientRect().right) rightmost = nb;
          }
          const rr = rightmost.getBoundingClientRect();
          const rowY = rr.top + rr.height / 2;
          const arrowCand = [...sc.querySelectorAll('li, button, a, [role="button"]')].find((x) => {
            if (x === rightmost || x.contains(rightmost) || rightmost.contains(x)) return false;
            if (x.closest('#__pmFloatingBar, .ant-select, .vis-select, table, [class*="options-size-changer"]') || !isElVis(x) || isElDis(x)) return false;
            const xr = x.getBoundingClientRect();
            const xy = xr.top + xr.height / 2;
            const txt = clean(x.innerText || '');
            return Math.abs(xy - rowY) < 22
              && xr.left >= rr.right - 2
              && xr.left <= rr.right + 120
              && xr.width >= 14 && xr.width <= 54
              && (txt === '' || txt === '>' || txt === '›' || txt === '»')
              && Boolean(x.querySelector('svg, img, i, span') || txt);
          });
          if (arrowCand) return arrowCand;
        }
        return null;
      };
      const findPageNumBtn = (root, pNum) => {
        const sc = root || document;
        const directItem = sc.querySelector('.ant-pagination-item-' + pNum + ', .vis-pagination-item-' + pNum);
        if (directItem && isElVis(directItem) && !isElDis(directItem)) return directItem;
        const cands = [...sc.querySelectorAll('.ant-pagination-item, .vis-pagination-item, .pagination li, .pagination a, .pagination button, [class*="pagin"] a, [class*="pagin"] button, a, button, [role="button"]')];
        return cands.find((x) => !x.closest('#__pmFloatingBar, .ant-select, .vis-select, .ant-pagination-options-size-changer, .vis-pagination-options-size-changer, table') && isElVis(x) && !isElDis(x) && clean(x.innerText || '') === String(pNum)) || null;
      };
    `;

    const scanPageJs = `(() => {
      ${foldHelperJs}
      const wantVatOnly = ${JSON.stringify(wantVat)};
      const scope = findScopedTable(wantVatOnly, ${JSON.stringify(hintRowTxt)}, ${JSON.stringify(hintDeclNo)});
      if (scope.allTablesNonVat) {
        return { rows: [], hasNext: false, activePage: 0, firstRow: '', isSpinning: false, allTablesNonVat: true };
      }
      const MONTHS = { yanvar: 1, fevral: 2, mart: 3, aprel: 4, may: 5, iyun: 6, iyul: 7, avqust: 8, sentyabr: 9, oktyabr: 10, noyabr: 11, dekabr: 12 };
      const rows = [];
      const rowScope = scope.tbl || document;
      const trs = [...rowScope.querySelectorAll('tbody tr, [role="row"]:not([aria-rowindex="1"])')];
      const scopeHeadVat = /elave\\s*deyer|\\bedv\\b/.test(scope.tableHeading || '');
      for (let i = 0; i < trs.length; i++) {
        const tr = trs[i];
        if (tr.closest('thead')) continue;
        if (tr.matches('.ant-table-placeholder, .vis-table-placeholder') || tr.querySelector('.ant-empty, .vis-empty')) continue;
        const r = tr.getBoundingClientRect();
        if (r.width < 10 || r.height < 6) continue;
        const cells = [...tr.querySelectorAll('td,[role="cell"]')].map((c) => clean(c.innerText)).filter(Boolean);
        const text = clean(tr.innerText);
        if (!text || cells.length < 1) continue;
        const low = fold(text);
        if (cells.length === 1 && /^(?:melumat\\s*(?:yoxdur|tapilmadi)|hec\\s*ne\\s*tapilmadi|qeyd\\s*yoxdur|no\\s*data|empty)$/i.test(low)) continue;
        let pYear = 0, pMonth = 0;
        for (const c of cells) {
          let m = c.match(/^(0?[1-9]|1[0-2])[./-](20\\d{2})$/);
          if (m) { pMonth = Number(m[1]); pYear = Number(m[2]); break; }
          m = c.match(/^(20\\d{2})[./-](0?[1-9]|1[0-2])$/);
          if (m) { pYear = Number(m[1]); pMonth = Number(m[2]); break; }
        }
        if (!pYear) {
          for (const [mn, mnum] of Object.entries(MONTHS)) {
            const rx = new RegExp('\\\\b' + mn + '\\\\b[^0-9]{0,12}(20\\\\d{2})|(20\\\\d{2})[^0-9]{0,12}\\\\b' + mn + '\\\\b', 'i');
            const mm = low.match(rx);
            if (mm) { pMonth = mnum; pYear = Number(mm[1] || mm[2]); break; }
          }
        }
        if (!pYear) {
          const m = text.match(/(?:^|[^.\\d])(0[1-9]|1[0-2])\\.(20\\d{2})(?![.\\d])/);
          if (m) { pMonth = Number(m[1]); pYear = Number(m[2]); }
        }
        let maxTs = 0, declDate = '';
        const dtRx = /\\b(\\d{2})\\.(\\d{2})\\.(20\\d{2})(?:\\s+(\\d{2}):(\\d{2})(?::(\\d{2}))?)?\\b/g;
        let dm;
        while ((dm = dtRx.exec(text)) !== null) {
          const ts = Date.UTC(Number(dm[3]), Number(dm[2]) - 1, Number(dm[1]), Number(dm[4] || 0), Number(dm[5] || 0), Number(dm[6] || 0));
          if (ts > maxTs) { maxTs = ts; declDate = dm[0]; }
        }
        const isoRx = /\\b(20\\d{2})-(\\d{2})-(\\d{2})(?:[T\\s](\\d{2}):(\\d{2})(?::(\\d{2}))?)?\\b/g;
        while ((dm = isoRx.exec(text)) !== null) {
          const ts = Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(dm[4] || 0), Number(dm[5] || 0), Number(dm[6] || 0));
          if (ts > maxTs) { maxTs = ts; declDate = dm[0]; }
        }
        const declKind = /kameral/.test(low) ? 'kameral' : (/deqiq/.test(low) ? 'deqiq' : 'cari');
        const isNonVatRow = wantVatOnly && /\\b[1-4](?:-?ci)?\\s*rub\\b|\\bmuzdlu\\b|\\bomv\\b|odeme\\s*menbe|sadelesdir|menfeet|gelir\\s*verg|emlak\\s*verg|torpaq\\s*verg|meden|yol\\s*verg|sosial|mdss|issizlik|icbari/.test(low);
        const isExplicitVat = /elave\\s*deyer|\\bedv\\b/.test(low) || (scopeHeadVat && !isNonVatRow);
        const excluded = /legv|silinm|qaralama|imtina|draft|cancel|deleted/.test(low) || isNonVatRow;
        const mDecl = text.match(/sənəd\\s*nömrəsi\\s*[:#]?\\s*([A-Z0-9\\/_-]{6,32})/i) || text.match(/\\b(\\d{12,24})\\b/);
        const declNo = (mDecl && mDecl[1]) || cells.find((c) => /^[A-Z0-9\\/_-]{4,}$/i.test(c) && /\\d/.test(c) && !/^\\d{2}\\.\\d{2}\\./.test(c)) || '';
        rows.push({ idx: i, text: text.slice(0, 280), pYear, pMonth, maxTs, declDate, declKind, excluded, declNo, isExplicitVat });
      }
      const pagRoot = scope.pagRoot || document;
      const isSpinning = Boolean(pagRoot.querySelector('.ant-spin-spinning, .vis-spin-spinning'));
      const hasEmptyPlaceholder = Boolean(document.querySelector('.ant-table-placeholder, .vis-table-placeholder, .ant-empty, .vis-empty'));
      const hasDeclShell = [...document.querySelectorAll('table, .ant-table, .vis-table')].some((t) => {
        const tr = t.getBoundingClientRect();
        return tr.width > 80 && tr.height > 20;
      });
      const bodyFolded = fold(document.body?.innerText || '');
      const emptyTableDetected = rows.length === 0 && !isSpinning && (
        hasEmptyPlaceholder
        || (hasDeclShell && (scope.tableCount > 0 || /melumat\\s*(yoxdur|tapilmadi)|hec\\s*ne\\s*tapilmadi|no\\s*data|beyanname/i.test(bodyFolded)))
      );
      const activePageVal = findActivePage(pagRoot);
      const nextBtnEl = findNextBtn(pagRoot);
      const nextNumEl = findPageNumBtn(pagRoot, (activePageVal || 1) + 1);
      return {
        rows,
        hasNext: Boolean(nextBtnEl || nextNumEl),
        activePage: activePageVal,
        firstRow: rows[0]?.text || '',
        isSpinning,
        scopeHeadVat,
        emptyTableDetected,
        tableCount: scope.tableCount || 0,
        pagCls: String(pagRoot?.className || '').slice(0, 60),
      };
    })()`;

    const clickNextJs = (nextPageHint = 0) => `(() => {
      ${foldHelperJs}
      const nHint = ${Number(nextPageHint || 0)};
      const scope = findScopedTable(${JSON.stringify(wantVat)}, ${JSON.stringify(hintRowTxt)}, ${JSON.stringify(hintDeclNo)});
      const pagRoot = scope.pagRoot || document;
      const el = (nHint > 0 && findPageNumBtn(pagRoot, nHint)) || findNextBtn(pagRoot);
      if (!el) return false;
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      const target = el.matches('a,button') ? el : (el.querySelector('a,button') || el);
      target.click();
      return true;
    })()`;

    const clickPageNumJs = (pNum) => `(() => {
      ${foldHelperJs}
      const scope = findScopedTable(${JSON.stringify(wantVat)}, ${JSON.stringify(hintRowTxt)}, ${JSON.stringify(hintDeclNo)});
      const pagRoot = scope.pagRoot || document;
      const b = findPageNumBtn(pagRoot, ${Number(pNum)});
      if (!b) return false;
      b.scrollIntoView({ block: 'center', inline: 'nearest' });
      const target = b.matches('a,button') ? b : (b.querySelector('a,button') || b);
      target.click();
      return true;
    })()`;

    const waitTablePageTransition = async (tWin, tFrame, prevActivePage, prevFirstRow, maxWaitMs = 6000) => {
      const dl = Date.now() + maxWaitMs;
      while (Date.now() < dl) {
        if (expectedGen !== localSyncGen) return null;
        await sleepInterruptible(200, expectedGen);
        const snap = await tFrame.executeJavaScript(scanPageJs).catch(() => null);
        if (!snap) continue;
        const pageChanged = prevActivePage > 0 && snap.activePage > 0 && snap.activePage !== prevActivePage;
        const rowChanged = Boolean(snap.firstRow && snap.firstRow !== prevFirstRow);
        if (!snap.isSpinning && (pageChanged || rowChanged)) {
          await sleepInterruptible(240, expectedGen);
          const settled = await tFrame.executeJavaScript(scanPageJs).catch(() => null);
          return settled || snap;
        }
      }
      await waitInFlightLoad(tWin, 2500).catch(() => {});
      return await tFrame.executeJavaScript(scanPageJs).catch(() => null);
    };

    const tryFilterDeclarationsToVat = async () => {
      if (!wantVat || opts._skipVatFilter) return;
      const curU = win.webContents.getURL() || '';
      if (!/declarations/i.test(curU)) return;
      const tabOrSel = await win.webContents.executeJavaScript(`(() => {
        const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
        const fold = (s) => clean(s).replace(/İ/g, 'i').toLowerCase().replace(/ə/g, 'e').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ğ/g, 'g').replace(/ş/g, 's').replace(/ç/g, 'c').replace(/ı/g, 'i').replace(/\\u0307/g, '');
        const vis = (el) => { const r = el?.getBoundingClientRect(); return r && r.width > 4 && r.height > 4 && getComputedStyle(el).display !== 'none'; };
        const vatRx = /elave\\s*deyer\\s*vergisi|^edv$/i;
        const tab = [...document.querySelectorAll('a,button,[role="tab"],[role="radio"],.ant-segmented-item,.ant-radio-button-wrapper')].filter(vis)
          .find((el) => !el.closest('tbody, .ant-table-wrapper') && vatRx.test(fold(el.innerText || '')));
        if (tab) { tab.click(); return 'tab'; }
        for (const sel of document.querySelectorAll('select')) {
          if (!vis(sel) || sel.closest('.ant-pagination, .pagination, [class*="pagination"]')) continue;
          const opt = [...sel.options].find((o) => /elave\\s*deyer|\\bedv\\b/i.test(fold(o.text)));
          if (opt) {
            if (sel.value !== opt.value) {
              sel.value = opt.value;
              sel.dispatchEvent(new Event('change', { bubbles: true }));
              return 'select';
            }
            return 'already';
          }
        }
        return 'none';
      })()`).catch(() => 'none');
      if (tabOrSel === 'tab' || tabOrSel === 'select') {
        await sleepInterruptible(900, expectedGen);
        await waitInFlightLoad(win, 5000).catch(() => {});
        return;
      }
      if (tabOrSel === 'already') return;

      // Try Ant-Design .ant-select dropdown filters on /eportal/declarations (never pagination size-changer)
      const antSels = await win.webContents.executeJavaScript(`(() => {
        const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
        const fold = (s) => clean(s).replace(/İ/g, 'i').toLowerCase().replace(/ə/g, 'e').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ğ/g, 'g').replace(/ş/g, 's').replace(/ç/g, 'c').replace(/ı/g, 'i').replace(/\\u0307/g, '');
        return [...document.querySelectorAll('.ant-select')].map((el, i) => {
          if (el.closest('.ant-pagination, .pagination, [class*="pagination"], .ant-pagination-options-size-changer')) return { i, ok: false, hint: '' };
          const r = el.getBoundingClientRect();
          const t = fold(el.innerText || '');
          const wrapT = fold((el.closest('.ant-form-item,.ant-col,.field')?.innerText || '').slice(0, 80));
          return { i, ok: r.width > 50 && r.height > 15 && !/say\\s*\\d+|\\/\\s*sehife|per\\s*page/.test(t) && !/elave\\s*deyer/.test(t), hint: wrapT + ' ' + t };
        }).filter((x) => x.ok && /vergi|nov|beyanname|butun|hami|sec/.test(x.hint)).slice(0, 3);
      })()`).catch(() => []);
      for (const sInfo of (antSels || [])) {
        await win.webContents.executeJavaScript(`(() => {
          const el = document.querySelectorAll('.ant-select')[${sInfo.i}];
          const tgt = el?.querySelector('.ant-select-selector') || el;
          tgt?.click();
        })()`).catch(() => {});
        await sleepInterruptible(300, expectedGen);
        const picked = await win.webContents.executeJavaScript(`(() => {
          const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
          const fold = (s) => clean(s).replace(/İ/g, 'i').toLowerCase().replace(/ə/g, 'e').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ğ/g, 'g').replace(/ş/g, 's').replace(/ç/g, 'c').replace(/ı/g, 'i').replace(/\\u0307/g, '');
          const dd = [...document.querySelectorAll('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')].pop();
          if (!dd) return false;
          const opt = [...dd.querySelectorAll('.ant-select-item-option')].find((o) => /elave\\s*deyer|\\bedv\\b/i.test(fold(o.innerText || '')));
          if (opt) { opt.click(); return true; }
          return false;
        })()`).catch(() => false);
        if (picked) {
          await sleepInterruptible(950, expectedGen);
          await waitInFlightLoad(win, 5000).catch(() => {});
          break;
        }
        try { win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); } catch (_) {}
        await sleepInterruptible(150, expectedGen);
      }
    };

    await dismissPortalModals(win, expectedGen).catch(() => {});
    await tryFilterDeclarationsToVat();
    await dismissPortalModals(win, expectedGen).catch(() => {});

    const scanTableAcrossPages = async (stopEarlyFn, jumpPage = 0) => {
      let targetWin = win;
      let targetFrame = win.webContents.mainFrame;
      let bestRowsCount = -1;
      let firstRes = null;
      const scanStartAt = Date.now();
      const scanWaitDeadline = scanStartAt + 16000;
      while (Date.now() < scanWaitDeadline) {
        if (expectedGen !== localSyncGen) return { ok: false, aborted: true };
        const wins = [win, ...childWins].filter((w) => w && !w.isDestroyed());
        bestRowsCount = -1;
        for (const w of wins) {
          let frames = [];
          try { frames = w.webContents.mainFrame.framesInSubtree || []; } catch (_) {}
          for (const f of frames) {
            const res = await f.executeJavaScript(scanPageJs).catch(() => null);
            if (res && res.rows && res.rows.length > bestRowsCount) {
              bestRowsCount = res.rows.length;
              targetWin = w;
              targetFrame = f;
              firstRes = res;
            }
          }
        }
        const spinning = Boolean(firstRes?.isSpinning);
        const hasExplicitVat = Boolean(firstRes?.scopeHeadVat || firstRes?.rows?.some((r) => !r.excluded && r.isExplicitVat));
        const inNonVatGrace = wantVat && !hasExplicitVat && (Date.now() - scanStartAt < 4500);
        const isEmptyOrNonVat = Boolean(firstRes?.allTablesNonVat || firstRes?.emptyTableDetected);
        const inEmptyGrace = isEmptyOrNonVat && (Date.now() - scanStartAt < 5000);
        if (bestRowsCount > 0 && !spinning && !inNonVatGrace) break;
        if (isEmptyOrNonVat && !spinning && !inEmptyGrace) break;
        await sleepInterruptible(450, expectedGen);
      }
      if (!targetFrame || bestRowsCount <= 0) {
        if (firstRes?.allTablesNonVat || firstRes?.emptyTableDetected) {
          return {
            ok: true,
            targetWin: win,
            targetFrame: win.webContents.mainFrame,
            allScanned: [],
            pagesScannedCount: 0,
            lastHasNext: false,
            emptyVatTable: true,
            allTablesNonVat: Boolean(firstRes?.allTablesNonVat),
            tableCount: Number(firstRes?.tableCount || 0),
            pagCls: firstRes?.pagCls || '',
          };
        }
        const curU = win.webContents.getURL() || '';
        await syncReport({ logLine: `ƏDV cədvəli tapılmadı (URL: ${curU.slice(0, 90)}, cədvəl: ${firstRes?.tableCount || 0})` }).catch(() => {});
        return { ok: false, error: 'Sənəd / bəyannamə cədvəli tapılmadı.' };
      }

      const allScanned = [];
      const seenPageKeys = new Set();
      let curRes = firstRes;
      let curPageNum = firstRes?.activePage || 1;

      const targetStartPage = jumpPage >= 1 ? jumpPage : (curPageNum > 1 ? 1 : 0);
      if (targetStartPage >= 1 && curPageNum !== targetStartPage) {
        let directJumped = await targetFrame.executeJavaScript(clickPageNumJs(targetStartPage)).catch(() => false);
        if (directJumped) {
          const afterJump = await waitTablePageTransition(targetWin, targetFrame, curPageNum, curRes?.firstRow || '');
          if (afterJump?.rows?.length) {
            curRes = afterJump;
            curPageNum = afterJump.activePage || targetStartPage;
          }
        } else if (targetStartPage < curPageNum) {
          const curHref = targetWin.webContents.getURL() || '';
          if (curHref) {
            await loadAndWait(targetWin, curHref, 8000).catch(() => {});
            await sleepInterruptible(600, expectedGen);
            const afterReload = await targetWin.webContents.mainFrame.executeJavaScript(scanPageJs).catch(() => null);
            if (afterReload?.rows?.length) {
              targetFrame = targetWin.webContents.mainFrame;
              curRes = afterReload;
              curPageNum = afterReload.activePage || 1;
            }
          }
        }
      }

      let pagesScannedCount = 0;
      let lastResMeta = curRes;
      for (let stepIdx = 1; stepIdx <= maxPages; stepIdx++) {
        if (expectedGen !== localSyncGen) return { ok: false, aborted: true };
        const res = stepIdx === 1 ? (curRes || await targetFrame.executeJavaScript(scanPageJs).catch(() => null)) : await targetFrame.executeJavaScript(scanPageJs).catch(() => null);
        if (res) lastResMeta = res;
        const rows = res?.rows || [];
        const effPage = (res?.activePage && res.activePage > 0) ? res.activePage : curPageNum;
        const pageSig = `${effPage}|${rows.map((r) => r.declNo || r.text.slice(0, 60)).join(';')}`;
        if (!seenPageKeys.has(pageSig)) {
          seenPageKeys.add(pageSig);
          rows.forEach((r) => allScanned.push({ ...r, page: effPage }));
          pagesScannedCount++;
        }
        if (stopEarlyFn && stopEarlyFn(rows, effPage, allScanned)) break;
        if (!res?.hasNext || stepIdx === maxPages) break;
        const nextHint = effPage > 0 ? effPage + 1 : 0;
        const moved = await targetFrame.executeJavaScript(clickNextJs(nextHint)).catch(() => false);
        if (!moved) break;
        const afterNext = await waitTablePageTransition(targetWin, targetFrame, effPage, res?.firstRow || '');
        if (!afterNext || !afterNext.rows?.length) break;
        const curRowSig = rows.map((r) => r.declNo || r.text.slice(0, 60)).join(';');
        const nextRowSig = afterNext.rows.map((r) => r.declNo || r.text.slice(0, 60)).join(';');
        if (nextRowSig === curRowSig && (!afterNext.activePage || afterNext.activePage === effPage)) break;
        curPageNum = afterNext.activePage || (effPage + 1);
      }
      return {
        ok: true,
        targetWin,
        targetFrame,
        allScanned,
        pagesScannedCount,
        lastHasNext: Boolean(lastResMeta?.hasNext),
        tableCount: Number(lastResMeta?.tableCount || 0),
        pagCls: lastResMeta?.pagCls || '',
      };
    };

    if (opts.scanPeriodsOnly) {
      let seenTargetYearRows = false;
      let olderFullPages = 0;
      const minYear = periodOpt?.customRange && Array.isArray(periodOpt.monthsInRange) && periodOpt.monthsInRange.length
        ? Math.min(...periodOpt.monthsInRange.map((m) => Number(m.year || 9999)))
        : (Number(periodOpt?.year) || 0);
      const scanRes = await scanTableAcrossPages((rows, _page, allScanned) => {
        if (!minYear) return false;
        const dated = rows.filter((r) => !r.excluded && r.pYear > 0);
        if (!dated.length) return false;
        if (dated.some((r) => r.pYear >= minYear)) {
          seenTargetYearRows = true;
          olderFullPages = 0;
          return false;
        }
        if (seenTargetYearRows || allScanned.some((r) => !r.excluded && r.pYear >= minYear)) {
          olderFullPages++;
          return olderFullPages >= 2;
        }
        return false;
      });
      if (!scanRes.ok) return scanRes;
      if (scanRes.emptyVatTable) {
        await syncReport({
          logLine: scanRes.allTablesNonVat
            ? `ƏDV bəyannaməsi yoxdur (yalnız digər vergi növləri mövcuddur, cədvəl: ${scanRes.tableCount || 1})`
            : `ƏDV bəyannaməsi cədvəli boşdur (0 sətir, cədvəl: ${scanRes.tableCount || 0})`,
        }).catch(() => {});
        return {
          ok: true,
          listUrl: scanRes.targetWin?.webContents?.getURL() || '',
          activeRows: [],
          emptyVatTable: true,
          allTablesNonVat: Boolean(scanRes.allTablesNonVat),
        };
      }
      await syncReport({
        logLine: `ƏDV cədvəli oxundu: ${scanRes.pagesScannedCount || 1} səhifə, ${(scanRes.allScanned || []).length} sətir (cədvəl: ${scanRes.tableCount || 1}, pag: ${scanRes.pagCls || 'root'})`,
      }).catch(() => {});
      return {
        ok: true,
        listUrl: scanRes.targetWin.webContents.getURL() || '',
        activeRows: scanRes.allScanned.filter((r) => !r.excluded),
      };
    }

    const prefPage = Number(opts.preferredPage || 0);
    let seenMonthRows = false;
    let extraMonthPagesAfter = 0;
    const targetMonthScore = (periodOpt?.year && periodOpt?.month) ? (periodOpt.year * 100 + periodOpt.month) : 0;
    const scanStopFn = (rows, page, allScanned) => {
      const nonEx = rows.filter((r) => !r.excluded);
      if (targetMonthScore) {
        if (opts.preferredDeclNo && nonEx.some((r) => r.declNo && r.declNo === opts.preferredDeclNo)) return true;
        const hasTargetOnPage = nonEx.some((r) => (r.pYear * 100 + r.pMonth) === targetMonthScore);
        if (hasTargetOnPage) seenMonthRows = true;
        if (seenMonthRows) {
          const hasStrictlyOlder = nonEx.some((r) => r.pYear > 0 && r.pMonth > 0 && (r.pYear * 100 + r.pMonth) < targetMonthScore);
          if (!hasTargetOnPage || hasStrictlyOlder) return true;
          extraMonthPagesAfter++;
          if (extraMonthPagesAfter >= 2) return true;
        }
        return false;
      }
      if (rowMode === 'first' && nonEx.length > 0) return true;
      return !periodOpt?.year && page >= 2 && allScanned.some((r) => !r.excluded);
    };
    let scanRes = await scanTableAcrossPages(scanStopFn, prefPage > 1 ? prefPage : 0);
    if (scanRes.ok && prefPage > 1 && periodOpt?.year && periodOpt?.month) {
      const hasMatchAfterJump = (scanRes.allScanned || []).some((r) => !r.excluded && r.pYear === periodOpt.year && r.pMonth === periodOpt.month);
      if (!hasMatchAfterJump) {
        // Preferred page shifted; reload or navigate back to page 1 and scan all pages cleanly
        await scanRes.targetFrame?.executeJavaScript(clickPageNumJs(1)).catch(() => false);
        await sleepInterruptible(600, expectedGen);
        seenMonthRows = false;
        extraMonthPagesAfter = 0;
        scanRes = await scanTableAcrossPages(scanStopFn, 0);
      }
    }
    if (!scanRes.ok) return scanRes;
    if (scanRes.emptyVatTable) {
      return {
        ok: false,
        notFoundForPeriod: true,
        emptyVatTable: true,
        error: periodOpt?.azLabel
          ? `Seçilmiş dövr (${periodOpt.azLabel}) üzrə ƏDV bəyannaməsi tapılmadı.`
          : 'Cədvəldə aktiv ƏDV bəyannaməsi sətri tapılmadı.',
      };
    }
    let { targetWin, targetFrame } = scanRes;
    const allScanned = scanRes.allScanned;

    const activeRows = allScanned.filter((r) => !r.excluded);
    if (!activeRows.length) return { ok: false, error: 'Cədvəldə aktiv sənəd sətri tapılmadı.' };

    let candidates = activeRows;
    let resolvedPeriodLabel = periodOpt?.azLabel || '';
    if (rowMode === 'period_latest') {
      if (periodOpt?.year && periodOpt?.month) {
        candidates = activeRows.filter((r) => r.pYear === periodOpt.year && r.pMonth === periodOpt.month);
        if (!candidates.length) {
          return {
            ok: false,
            notFoundForPeriod: true,
            error: `Seçilmiş dövr (${periodOpt.azLabel}) üzrə bəyannamə / sənəd tapılmadı.`,
          };
        }
      } else if (periodOpt?.year) {
        candidates = activeRows.filter((r) => r.pYear === periodOpt.year);
        if (!candidates.length) {
          return {
            ok: false,
            notFoundForPeriod: true,
            error: `Seçilmiş il (${periodOpt.year}) üzrə sənəd tapılmadı.`,
          };
        }
      } else {
        const withP = activeRows.filter((r) => r.pYear && r.pMonth);
        if (withP.length) {
          const maxScore = Math.max(...withP.map((r) => r.pYear * 100 + r.pMonth));
          candidates = withP.filter((r) => (r.pYear * 100 + r.pMonth) === maxScore);
          const py = Math.floor(maxScore / 100);
          const pm = String(maxScore % 100).padStart(2, '0');
          resolvedPeriodLabel = `${pm}.${py}`;
        }
      }
      candidates = sortCandidatesList(candidates, Boolean(periodOpt?.year && !periodOpt?.month));
    } else if (rowMode === 'exact' && stepHint?.rowText) {
      const hintTokens = new Set(String(stepHint.rowText).toLowerCase().split(/\s+/).filter((w) => w.length >= 3));
      candidates = [...activeRows].sort((a, b) => {
        const sa = [...hintTokens].filter((w) => a.text.toLowerCase().includes(w)).length;
        const sb = [...hintTokens].filter((w) => b.text.toLowerCase().includes(w)).length;
        return sb - sa;
      });
    }

    if (!candidates.length) return { ok: false, error: 'Uyğun sətir seçilə bilmədi.' };

    const actionHint = String(stepHint.rowActionText || stepHint.text || '').trim();
    const hintColMatch = (stepHint.selectors || []).join(' ').match(/td[^>\s]*:nth-of-type\((\d+)\)/i);
    const hintColIdx = hintColMatch ? Math.max(0, Number(hintColMatch[1]) - 1) : -1;
    const isTdStep = String(stepHint.tag || '').toLowerCase() === 'td';

    const verifyOpenedVatDeclaration = async (checkWin) => {
      if (!wantVat || !checkWin || checkWin.isDestroyed()) return { state: 'vat', reason: '' };
      const foldLocal = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase()
        .replace(/ə/g, 'e').replace(/ü/g, 'u').replace(/ö/g, 'o')
        .replace(/ğ/g, 'g').replace(/ş/g, 's').replace(/ç/g, 'c')
        .replace(/ı/g, 'i').replace(/\u0307/g, '').replace(/\s+/g, ' ').trim();
      const checkStart = Date.now();
      const deadline = checkStart + 8000;
      while (Date.now() < deadline) {
        if (expectedGen !== localSyncGen || checkWin.isDestroyed()) return { state: 'unknown', reason: 'cancelled' };
        const winUrl = checkWin.webContents.getURL() || '';
        const winTitle = (() => { try { return checkWin.getTitle() || ''; } catch (_) { return ''; } })();
        let pageText = '';
        let headerText = '';
        let hasVatLink = false;
        let hasSpinner = false;
        try {
          for (const f of checkWin.webContents.mainFrame.framesInSubtree || []) {
            const info = await f.executeJavaScript(`(() => {
              const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
              const hdrs = [...document.querySelectorAll('h1,h2,h3,[class*="sidebar"] [class*="title"],[class*="side"] h2,[class*="decl"] h1,[class*="decl"] h2,.vis-menu-title-content')]
                .slice(0, 12).map((x) => clean(x.innerText || '')).filter(Boolean).join(' | ');
              return {
                txt: String(document.body?.innerText || '').slice(0, 3500),
                hdrs: hdrs.slice(0, 600),
                hasVatLink: Boolean(document.querySelector('a[data-testid="link-appendix1ElectronicInvoice"], a[href*="appendix-1-electronic-invoice"]')),
                hasSpinner: Boolean(document.querySelector('.ant-spin-spinning, .vis-spin-spinning')),
              };
            })()`).catch(() => null);
            if (info) {
              pageText += ' ' + info.txt;
              headerText += ' ' + info.hdrs;
              if (info.hasVatLink) hasVatLink = true;
              if (info.hasSpinner) hasSpinner = true;
            }
          }
        } catch (_) {}
        const lowTitle = foldLocal(winTitle);
        const lowHeaders = foldLocal(headerText);
        const lowAll = foldLocal(`${winTitle} ${pageText}`);
        if (/\/declaration\/type\//i.test(winUrl) && !/\/declaration\/type\/vat\b/i.test(winUrl)) {
          return { state: 'non_vat', reason: winTitle || winUrl };
        }
        if (/beyanname\s*-\s*(omv|sadelesdir|menfeet|gelir|emlak|torpaq|meden|yol|aksiz|muzdlu)\b/.test(lowTitle)
          || /odeme\s*menbeyinde\s*tutulan\s*vergi|muzdlu\s*isle\s*elaqedar\s*odeme|sadelesdirilmis\s*vergi|menfeet\s*vergisi|gelir\s*vergisi|emlak\s*vergisi|torpaq\s*vergisi|meden\s*vergisi/.test(`${lowTitle} ${lowHeaders} ${lowAll.slice(0, 600)}`)) {
          return { state: 'non_vat', reason: winTitle || 'Qeyri-ƏDV bəyannaməsi' };
        }
        if (hasVatLink || /beyanname\s*-\s*edv\b/.test(lowTitle) || /elave\s*deyer\s*vergisi|evezlesdirme\s*ucun\s*elektron\s*qaimeler/.test(lowAll)) {
          return { state: 'vat', reason: '' };
        }
        if (/\/declaration\/type\/vat\b/i.test(winUrl) && !hasSpinner && Date.now() - checkStart >= 2500) {
          return { state: 'vat', reason: '' };
        }
        await sleepInterruptible(450, expectedGen);
      }
      if (/\/declaration\/type\/vat\b/i.test(checkWin.webContents.getURL() || '')) {
        return { state: 'vat', reason: '' };
      }
      return { state: 'unknown', reason: 'ƏDV başlığı təsdiqlənmədi' };
    };

    const listUrlBefore = targetWin.webContents.getURL() || '';
    const maxTries = wantVat ? Math.min(candidates.length, 12) : Math.min(candidates.length, 2);
    const preferDblFirst = Number(stepHint?.clickCount || 1) >= 2;
    let best = null;
    let lastDiag = '';
    let rejectedNonVatCount = 0;

    for (let ci = 0; ci < maxTries; ci++) {
      const cand = candidates[ci];
      const curCheck = await targetFrame.executeJavaScript(scanPageJs).catch(() => ({ rows: [] }));
      const onPageAlready = (curCheck.rows || []).some((r) => r.text === cand.text);
      if (!onPageAlready && cand.page) {
        const curP = curCheck.activePage || 1;
        const movedDirect = await targetFrame.executeJavaScript(clickPageNumJs(cand.page)).catch(() => false);
        if (movedDirect) {
          await waitTablePageTransition(targetWin, targetFrame, curP, curCheck.firstRow || '');
        } else if (cand.page > curP) {
          for (let stepP = curP; stepP < cand.page; stepP++) {
            const snapBefore = await targetFrame.executeJavaScript(scanPageJs).catch(() => ({ rows: [], firstRow: '', activePage: stepP }));
            if ((snapBefore.rows || []).some((r) => r.text === cand.text)) break;
            const okN = await targetFrame.executeJavaScript(clickNextJs(stepP + 1)).catch(() => false);
            if (!okN) break;
            await waitTablePageTransition(targetWin, targetFrame, snapBefore.activePage || stepP, snapBefore.firstRow || '');
          }
        }
      }

      const locateRowTargetJs = `(() => {
        ${foldHelperJs}
        const scope = findScopedTable(${JSON.stringify(wantVat)}, ${JSON.stringify(hintRowTxt)}, ${JSON.stringify(hintDeclNo)});
        const rowScope = scope.tbl || document;
        const targetTxt = ${JSON.stringify(cand.text)};
        const hintTxt = ${JSON.stringify(actionHint.toLowerCase())};
        const isTdPref = ${JSON.stringify(isTdStep)};
        const colIdx = ${JSON.stringify(hintColIdx)};
        const trs = [...rowScope.querySelectorAll('tbody tr, [role="row"]')].filter((t) => !t.closest('thead') && t.getBoundingClientRect().height >= 6);
        let row = trs.find((t) => clean(t.innerText).slice(0, 280) === targetTxt) || (${cand.declNo ? `trs.find((t) => clean(t.innerText).includes(${JSON.stringify(cand.declNo)}))` : 'null'}) || trs[${cand.idx}] || null;
        if (!row) return null;
        row.scrollIntoView({ block: 'center', inline: 'nearest' });
        const tds = [...row.querySelectorAll('td,[role="cell"]')];
        const allClickables = [...row.querySelectorAll('a,button,[role="button"],[role="link"],[onclick],span,div')].filter((el) => {
          const r = el.getBoundingClientRect();
          if (r.width <= 4 || r.height <= 4) return false;
          if (el.matches('a,button,[role="button"],[role="link"],[onclick]')) return true;
          try {
            const st = getComputedStyle(el);
            return st.cursor === 'pointer' && clean(el.innerText || '').length >= 4 && clean(el.innerText || '').length <= 80 && !el.querySelector('td,tr');
          } catch (_) { return false; }
        });
        const goodClickables = allClickables.filter((el) => {
          const meta = clean((el.innerText || '') + ' ' + (el.title || '') + ' ' + (el.getAttribute('aria-label') || '') + ' ' + (el.className || '')).toLowerCase();
          if (/copy|kopya|checkbox|ant-checkbox|switch|more|ellipsis/.test(meta)) return false;
          const r = el.getBoundingClientRect();
          if (!clean(el.innerText) && r.width < 36 && el.tagName !== 'A') return false;
          return true;
        });
        let target = null;
        const declLink = goodClickables.find((c) => /declaration|beyanname|əvəz|evez/i.test(c.getAttribute('href') || ''));
        if (declLink) {
          target = declLink;
        } else {
          const titleClickable = goodClickables.find((c) => /\\b(yanvar|fevral|mart|aprel|may|iyun|iyul|avqust|sentyabr|oktyabr|noyabr|dekabr)\\s+20\\d{2}\\b/i.test(fold(c.innerText || '')));
          if (titleClickable) target = titleClickable;
        }
        if (!target && !isTdPref && hintTxt) {
          target = goodClickables.find((c) => clean(c.innerText || c.title || c.getAttribute('aria-label') || '').toLowerCase().includes(hintTxt.slice(0, 24)));
        }
        if (!target && !isTdPref) {
          target = goodClickables.find((c) => /^(aç|ac|bax|open|view|ətraflı|daxil)/i.test(clean(c.innerText || c.title || '')));
        }
        if (!target && tds.length) {
          const byCol = colIdx >= 0 && tds[colIdx] && tds[colIdx].getBoundingClientRect().width > 10 ? tds[colIdx] : null;
          const byHint = hintTxt ? tds.find((td) => clean(td.innerText).toLowerCase().includes(hintTxt.slice(0, 22))) : null;
          const byMain = tds.find((td) => /\\b20\\d{2}\\b/.test(td.innerText || '') && clean(td.innerText).length > 8)
            || tds.find((td) => clean(td.innerText).length > 8);
          target = byCol || byHint || byMain || tds[0];
        }
        if (!target) target = goodClickables[0] || row;
        document.querySelectorAll('[data-pm-row-tgt]').forEach((n) => n.removeAttribute('data-pm-row-tgt'));
        target.setAttribute('data-pm-row-tgt', '1');
        target.scrollIntoView({ block: 'center', inline: 'nearest' });
        const rc = target.getBoundingClientRect();
        const isAvoidBtn = (x, y) => Boolean(target.tagName === 'TD' && document.elementFromPoint(x, y)?.closest('button,[role="button"],input,.anticon-copy'));
        let px = target.tagName === 'TD' ? Math.round(rc.left + rc.width * 0.22) : Math.round(rc.left + Math.min(rc.width / 2, 120));
        const py = target.tagName === 'TD' ? Math.round(rc.top + Math.min(18, rc.height / 2)) : Math.round(rc.top + rc.height / 2);
        if (isAvoidBtn(px, py)) px = Math.round(rc.left + rc.width * 0.72);
        if (isAvoidBtn(px, py)) px = Math.round(rc.left + Math.min(12, rc.width * 0.1));
        const topEl = document.elementFromPoint(px, py);
        const topDesc = topEl ? (topEl.tagName + '.' + String(topEl.className || '').slice(0, 35)) : 'none';
        return { x: px, y: py, topDesc, href: target.getAttribute?.('href') || '' };
      })()`;

      const pt = await targetFrame.executeJavaScript(locateRowTargetJs).catch(() => null);
      if (!pt) continue;
      lastDiag = `point=(${pt.x},${pt.y}) top=${pt.topDesc} declNo=${cand.declNo || '-'}`;

      const childCountBefore = childWins.size;
      // 1) Try single click (or double click first if recorded with clickCount=2)
      if (preferDblFirst) {
        await hwDoubleClickPoint(targetWin, pt, expectedGen);
      } else {
        await hwClickPoint(targetWin, pt, expectedGen, 1);
      }
      await sleepInterruptible(750, expectedGen);
      await waitInFlightLoad(targetWin, 4500).catch(() => {});

      let urlNow = targetWin.webContents.getURL() || '';
      // 2) If 1 click did not open the row, perform 2 clicks (real double click + DOM dblclick + click)
      if (!preferDblFirst && childWins.size === childCountBefore && urlNow === listUrlBefore) {
        const pt2 = await targetFrame.executeJavaScript(`(() => {
          const el = document.querySelector('[data-pm-row-tgt="1"]');
          if (!el) return null;
          el.scrollIntoView({ block: 'center', inline: 'nearest' });
          const rc = el.getBoundingClientRect();
          return { x: ${pt.x}, y: Math.round(rc.top + Math.min(18, rc.height / 2)) };
        })()`).catch(() => pt);
        await hwDoubleClickPoint(targetWin, pt2 || pt, expectedGen);
        await targetFrame.executeJavaScript(`(() => {
          const el = document.querySelector('[data-pm-row-tgt="1"]');
          if (!el) return;
          const tr = el.closest('tr');
          const fireDbl = (n) => {
            if (!n) return;
            n.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }));
          };
          el.click();
          tr?.click();
          fireDbl(el);
          fireDbl(tr);
        })()`).catch(() => {});
        await sleepInterruptible(950, expectedGen);
        await waitInFlightLoad(targetWin, 5000).catch(() => {});
        urlNow = targetWin.webContents.getURL() || '';
      }

      // 3) If neither 1-click nor 2-click opened the row, try direct VAT declaration URL fallback by real row declNo
      if (childWins.size === childCountBefore && urlNow === listUrlBefore && wantVat && cand.declNo && /^\d{8,24}$/.test(cand.declNo)) {
        const tplHref = String(nextStep?.href || '');
        const origin = (() => { try { return new URL(urlNow).origin; } catch (_) { return ''; } })();
        const vatBaseMatch = tplHref.match(/(\/eportal\/declaration\/type\/vat\/[^/?#]+)\//i);
        const vatBase = vatBaseMatch ? vatBaseMatch[1] : '/eportal/declaration/type/vat/2026.1';
        if (origin) {
          const directConfirmUrl = `${origin}${vatBase}/confirmation?reg-number=${encodeURIComponent(cand.declNo)}`;
          await syncReport({ logLine: `Sətir kliklə açılmadı (${lastDiag}) — birbaşa sənəd № (${cand.declNo}) ilə açılır...` });
          await loadAndWait(targetWin, directConfirmUrl, 9000).catch(() => {});
          await sleepInterruptible(800, expectedGen);
          urlNow = targetWin.webContents.getURL() || '';
        }
      }

      if (childWins.size > childCountBefore) {
        const newestChild = [...childWins].pop();
        if (newestChild && !newestChild.isDestroyed()) await waitInFlightLoad(newestChild, 6000).catch(() => {});
        await sleepInterruptible(500, expectedGen);
        if (wantVat) {
          const chk = await verifyOpenedVatDeclaration(newestChild);
          if (chk.state !== 'vat') {
            rejectedNonVatCount++;
            await syncReport({ logLine: `Ötürüldü (ƏDV bəyannaməsi deyil: ${chk.reason || cand.declNo || ''}).` }).catch(() => {});
            try { if (newestChild && !newestChild.isDestroyed()) newestChild.close(); } catch (_) {}
            childWins.delete(newestChild);
            continue;
          }
        }
        best = cand;
        break;
      }

      if (urlNow !== listUrlBefore) {
        if (wantVat) {
          const chk = await verifyOpenedVatDeclaration(targetWin);
          if (chk.state !== 'vat') {
            rejectedNonVatCount++;
            await syncReport({ logLine: `Ötürüldü (ƏDV bəyannaməsi deyil: ${chk.reason || cand.declNo || ''}).` }).catch(() => {});
            await loadAndWait(targetWin, listUrlBefore, 8000).catch(() => {});
            await tryFilterDeclarationsToVat();
            for (let rw = 0; rw < 10; rw++) {
              await sleepInterruptible(400, expectedGen);
              const rScan = await targetWin.webContents.mainFrame.executeJavaScript(scanPageJs).catch(() => null);
              if (rScan?.rows?.length) {
                targetFrame = targetWin.webContents.mainFrame;
                break;
              }
            }
            continue;
          }
        }
        best = cand;
        break;
      }

      // If this confirmed newer VAT declaration (Kameral/Deqiq) failed to navigate, do not fall back to older Cari for the same period
      if (wantVat && candidates.length > 1 && cand.isExplicitVat && cand.declKind !== 'cari') {
        break;
      }
    }

    if (!best) {
      if (wantVat && rejectedNonVatCount > 0 && rejectedNonVatCount >= maxTries) {
        return {
          ok: false,
          notVatForPeriod: true,
          error: `Seçilmiş dövr (${resolvedPeriodLabel || periodOpt.azLabel || ''}) üzrə ƏDV bəyannaməsi tapılmadı (digər vergi hesabatları ötürüldü).`,
        };
      }
      if (lastDiag) await syncReport({ logLine: `Cədvəl klik diaqnostikası: ${lastDiag}` }).catch(() => {});
      return { ok: false, error: 'Seçilmiş bəyannamə sətri açılmadı (səhifə dəyişmədi).' };
    }
    if ((!resolvedPeriodLabel || !/^\d{2}\.\d{4}$/.test(resolvedPeriodLabel)) && best.pYear && best.pMonth) {
      resolvedPeriodLabel = `${String(best.pMonth).padStart(2, '0')}.${best.pYear}`;
    }

    return {
      ok: true,
      periodLabel: resolvedPeriodLabel,
      declType: best.declKind,
      declDate: best.declDate,
      declNo: best.declNo,
      rowText: best.text,
    };
  }

  async function findAndExecuteMacroStep(win, step, opts = {}, expectedGen = localSyncGen) {
    const periodOpt = opts.periodOpt || {};
    const rules = opts.rules || {};
    const deadline = Date.now() + Number(opts.timeoutMs || 10000);
    const kind = step.kind || 'click';

    const buildLocateJs = () => `(() => {
      const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
      const fold = (s) => clean(s).replace(/İ/g, 'i').toLowerCase().replace(/ə/g, 'e').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ğ/g, 'g').replace(/ş/g, 's').replace(/ç/g, 'c').replace(/ı/g, 'i').replace(/\\u0307/g, '');
      const sels = ${JSON.stringify(Array.isArray(step.selectors) ? step.selectors : [])};
      const wantTxt = fold(${JSON.stringify(step.text || '')});
      const wantAria = fold(${JSON.stringify(step.ariaLabel || '')});
      const wantTitle = fold(${JSON.stringify(step.title || '')});
      const wantHref = ${JSON.stringify(step.href || '')};
      const wantKind = ${JSON.stringify(kind)};
      const vis = (el) => {
        if (!el || el.closest('#__pmFloatingBar')) return false;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
        const r = el.getBoundingClientRect();
        return r.width > 3 && r.height > 3;
      };
      let el = null;
      for (const s of sels) {
        try {
          const found = document.querySelector(s);
          if (found && vis(found)) {
            if (!/#|data-testid|href\\*/i.test(s) && wantTxt.length >= 6) {
              const gotTxt = fold(found.innerText || found.getAttribute('aria-label') || found.title || '');
              const gotHref = String(found.getAttribute('href') || '').toLowerCase();
              const toks = wantTxt.split(' ').filter((w) => w.length >= 4 && !/^\\d+$/.test(w));
              const txtOverlap = toks.some((w) => gotTxt.includes(w));
              const hrefTail = wantHref ? (wantHref.split('?')[0].split('/').pop() || '').toLowerCase() : '';
              const hrefOverlap = Boolean(hrefTail && gotHref.includes(hrefTail));
              if (!txtOverlap && !hrefOverlap) continue;
            }
            el = found;
            break;
          }
        } catch (_) {}
      }
      const isDlKind = wantKind === 'download_excel' || wantKind === 'download_xml';
      const isDisabledBtn = (b) => Boolean(b.disabled || b.getAttribute('aria-disabled') === 'true' || /\\bdisabled\\b|vis-btn-disabled|ant-btn-disabled/i.test(b.className || ''));
      const visMenuOrSelf = (n) => Boolean(vis(n) || vis(n.closest('li, [role="menuitem"], .vis-menu-item, .ant-menu-item, span.vis-menu-title-content')));
      const hasActiveSpinners = () => [...document.querySelectorAll('.ant-spin-spinning, .vis-spin-spinning, .ant-btn-loading, [role="progressbar"], [aria-busy="true"], .spinner-border')].filter(vis).length > 0;
      const countDetailTableRows = () => {
        const tbls = [...document.querySelectorAll('table')].filter(vis);
        let dataRowCount = 0;
        for (const tbl of tbls) {
          const hdrTxt = fold([...tbl.querySelectorAll('thead th, thead td')].map((h) => h.innerText).join(' '));
          const isSummaryOnly = tbls.length > 1 && hdrTxt && !/seriya|nomre|voen|tarix|qaime/.test(hdrTxt) && /umumi\\s*mebleg|edv\\s*mebleg|setir\\s*kodu/.test(hdrTxt);
          if (isSummaryOnly) continue;
          const trs = [...tbl.querySelectorAll('tbody tr')].filter((tr) => {
            const t = fold(tr.innerText || '');
            return t.length > 0 && !/melumat\\s*(?:yoxdur|tapilmadi)|no\\s*data|^cemi\\b/.test(t);
          });
          if (trs.length > dataRowCount) dataRowCount = trs.length;
        }
        return dataRowCount;
      };
      const btnMeta = (b) => clean((b.innerText || '') + ' ' + (b.title || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('data-testid') || '') + ' ' + (b.className || ''));
      const matchDlBtn = (b) => wantKind === 'download_xml'
        ? /\\bxml\\b|xml\\s*(?:endir|yukle)/i.test(fold(btnMeta(b)))
        : /excel|\\.xlsx|\\bxls\\b|ixrac|export|yukle|endir/i.test(fold(btnMeta(b)));
      let disabledCandidate = null;
      if (el && isDlKind && isDisabledBtn(el)) {
        disabledCandidate = el;
        el = null;
      }
      if (!el && isDlKind) {
        const dlBtns = [...document.querySelectorAll('a,button,[role="button"]')].filter(vis);
        const enabledBtns = dlBtns.filter((b) => !isDisabledBtn(b));
        el = enabledBtns.find(matchDlBtn) || null;
        if (!el && wantKind !== 'download_xml') {
          el = enabledBtns.find((b) => /xml|excel|\\.xlsx|xls|ixrac|export|yukle|endir/i.test(fold(btnMeta(b)))) || null;
        }
        if (!el && !disabledCandidate) {
          disabledCandidate = dlBtns.find((b) => isDisabledBtn(b) && matchDlBtn(b)) || null;
        }
      }
      if (!el && !disabledCandidate && isDlKind && /\\/declaration\\/type\\/vat\\//i.test(location.href) && !/appendix-1-electronic-invoice/i.test(location.href)) {
        const app1 = [...document.querySelectorAll('a[data-testid="link-appendix1ElectronicInvoice"], a[href*="appendix-1-electronic-invoice"]')].find(visMenuOrSelf);
        if (app1) {
          app1.click();
          return { found: false, recoveredNav: true };
        }
      }
      if (!el && (/appendix-1-electronic-invoice/i.test(wantHref) || /evezles|elave\\s*1/.test(wantTxt) || sels.some((s) => /appendix-1-electronic-invoice|appendix1ElectronicInvoice/i.test(s)))) {
        const allA = [...document.querySelectorAll('a[href], a[data-testid*="appendix" i]')].filter(visMenuOrSelf);
        el = allA.find((a) => /link-appendix1ElectronicInvoice/i.test(a.getAttribute('data-testid') || '') || /appendix-1-electronic-invoice/i.test(a.getAttribute('href') || ''));
        if (!el && /\\/declaration\\/type\\/vat\\//i.test(location.href) && !/appendix-1-electronic-invoice/i.test(location.href)) {
          const siderToggle = [...document.querySelectorAll('.vis-layout-sider-trigger, .ant-layout-sider-trigger, [data-testid*="sider" i], button[class*="collapse"]')].find(vis);
          if (siderToggle && document.querySelector('.vis-layout-sider-collapsed, .ant-layout-sider-collapsed')) {
            siderToggle.click();
            return { found: false, recoveredNav: true };
          }
          const menuTxts = [...document.querySelectorAll('.vis-menu-item, .ant-menu-item, [class*="menu"] li, [class*="menu"] a, aside a, nav a, a[href*="/declaration/type/vat/"]')].filter(vis).map((m) => fold(m.innerText || ''));
          const menuLoaded = menuTxts.length >= 3 && menuTxts.some((t) => /umumi\\s*melumat/.test(t)) && menuTxts.some((t) => /icmal|tutulan|hesabat\\s*dovru|hesablasma/.test(t));
          const hasApp1Dom = Boolean(document.querySelector('a[data-testid="link-appendix1ElectronicInvoice"], a[href*="appendix-1-electronic-invoice"]'));
          const hasApp1Text = menuTxts.some((t) => /evezles|elave\\s*1/.test(t));
          if (menuLoaded && !hasApp1Text && !hasApp1Dom && !hasActiveSpinners()) {
            return { found: false, noAppendix1: true };
          }
          if (!menuLoaded) {
            el = [...document.querySelectorAll('button, a, [role="button"]')].filter((b) => vis(b) && !isDisabledBtn(b))
              .find((b) => /^irəli$|^ireli$|^növbəti$|^next$/i.test(fold(b.innerText || ''))) || null;
          }
        }
      }
      if (!el && wantHref && wantHref !== '#') {
        let p = wantHref;
        try { p = new URL(wantHref, location.href).pathname; } catch (_) {}
        const allA = [...document.querySelectorAll('a[href]')].filter(visMenuOrSelf);
        el = allA.find((a) => (a.getAttribute('href') || '').includes(p));
        if (!el && /appendix-1-electronic-invoice/i.test(p)) {
          el = allA.find((a) => /appendix-1-electronic-invoice/i.test(a.getAttribute('href') || ''));
        }
      }
      if (!el && !disabledCandidate && (wantTxt || wantAria || wantTitle)) {
        const cands = [...document.querySelectorAll('a,button,input,select,textarea,[role="button"],[role="tab"],[role="menuitem"],li,span,div')].filter(vis);
        const usableCands = isDlKind ? cands.filter((c) => !isDisabledBtn(c)) : cands;
        el = usableCands.find((c) => wantTxt && fold(c.innerText || c.value || '') === wantTxt)
          || usableCands.find((c) => wantAria && fold(c.getAttribute('aria-label') || '') === wantAria)
          || usableCands.find((c) => wantTitle && fold(c.title || '') === wantTitle)
          || usableCands.find((c) => wantTxt && wantTxt.length >= 4 && fold(c.innerText || '').includes(wantTxt) && (c.innerText || '').length < 180);
        if (!el && isDlKind) {
          disabledCandidate = cands.find((c) => isDisabledBtn(c) && ((wantTxt && fold(c.innerText || '') === wantTxt) || matchDlBtn(c))) || null;
        }
      }
      if (!el && isDlKind && disabledCandidate) {
        if (!hasActiveSpinners()) {
          const dataRowCount = countDetailTableRows();
          return { found: false, disabledReason: dataRowCount === 0 ? 'zero_rows' : 'has_rows', dataRowCount };
        }
        return null;
      }
      if (!el && !disabledCandidate && wantKind === 'download_xml' && /appendix-1-electronic-invoice/i.test(location.href)) {
        if (!hasActiveSpinners()) {
          return { found: false, noXmlBtnOnApp1: true, dataRowCount: countDetailTableRows() };
        }
      }
      if (!el) return null;
      document.querySelectorAll('[data-pm-rec-click]').forEach((n) => n.removeAttribute('data-pm-rec-click'));
      el.setAttribute('data-pm-rec-click', '1');
      const scrollTgt = vis(el) ? el : (el.closest('li, [role="menuitem"], span.vis-menu-title-content') || el);
      scrollTgt.scrollIntoView({ block: 'center', inline: 'nearest' });
      const r = scrollTgt.getBoundingClientRect();
      return {
        found: true,
        tag: el.tagName.toLowerCase(),
        href: el.getAttribute?.('href') || '',
        x: Math.round(r.left + r.width / 2),
        y: Math.round(r.top + r.height / 2),
        isExcelCandidate: isDlKind,
      };
    })()`;

    let zeroDisabledStreak = 0;
    let hasRowsDisabledStreak = 0;
    let lastDisabledWithRows = null;
    let noAppendix1Streak = 0;
    let noXmlApp1Streak = 0;
    let lastNoXmlApp1 = null;
    const resetStreaks = () => {
      zeroDisabledStreak = 0;
      hasRowsDisabledStreak = 0;
      lastDisabledWithRows = null;
      noAppendix1Streak = 0;
      noXmlApp1Streak = 0;
      lastNoXmlApp1 = null;
    };
    while (Date.now() < deadline) {
      if (expectedGen !== localSyncGen) return { ok: false, aborted: true };
      const wins = [...[...childWins].reverse(), win].filter((w) => w && !w.isDestroyed());
      let didRecoveredNav = false;
      let tickZeroDis = null;
      let tickRowsDis = null;
      let tickNoApp1 = null;
      let tickNoXmlApp1 = null;
      for (const w of wins) {
        let frames = [];
        try { frames = w.webContents.mainFrame.framesInSubtree || []; } catch (_) {}
        for (const f of frames) {
          const hit = await f.executeJavaScript(buildLocateJs()).catch(() => null);
          if (hit?.recoveredNav) {
            resetStreaks();
            didRecoveredNav = true;
            await sleepInterruptible(850, expectedGen);
            await waitInFlightLoad(w, 6000).catch(() => {});
            break;
          }
          if (hit?.disabledReason === 'zero_rows') {
            if (!tickZeroDis) tickZeroDis = { w, f };
            continue;
          }
          if (hit?.disabledReason === 'has_rows') {
            if (!tickRowsDis || (hit.dataRowCount || 0) > (tickRowsDis.dataRowCount || 0)) {
              tickRowsDis = { w, f, dataRowCount: hit.dataRowCount || 0 };
            }
            continue;
          }
          if (hit?.noAppendix1) {
            if (!tickNoApp1) tickNoApp1 = { w, f };
            continue;
          }
          if (hit?.noXmlBtnOnApp1) {
            if (!tickNoXmlApp1 || (hit.dataRowCount || 0) > (tickNoXmlApp1.dataRowCount || 0)) {
              tickNoXmlApp1 = { w, f, dataRowCount: hit.dataRowCount || 0 };
            }
            continue;
          }
          if (hit && hit.found) {
            resetStreaks();
            if (kind === 'select_change' || kind === 'input_fill') {
              const targetVal = String(step.value ?? '');
              const targetLabel = String(step.selectedText || '');
              if ((step.isPeriodControl || rules.useSyncPeriod) && periodOpt?.year && periodOpt?.month) {
                const mm = String(periodOpt.month).padStart(2, '0');
                const yy = String(periodOpt.year);
                const monthsAz = ['', 'yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avqust', 'sentyabr', 'oktyabr', 'noyabr', 'dekabr'];
                await f.executeJavaScript(`(() => {
                  const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
                  const sels = ${JSON.stringify(step.selectors || [])};
                  let el = null;
                  for (const s of sels) { try { el = document.querySelector(s); if (el) break; } catch (_) {} }
                  if (!el) return false;
                  if (el.tagName === 'SELECT') {
                    const mName = ${JSON.stringify(monthsAz[periodOpt.month] || '')};
                    const opt = [...el.options].find((o) => {
                      const t = clean(o.text + ' ' + o.value).toLowerCase();
                      return (t.includes('${yy}') && (t.includes('${mm}') || t.includes(mName))) || t === '${mm}.${yy}' || t === '${yy}-${mm}';
                    });
                    if (opt) el.value = opt.value;
                  } else {
                    const cur = String(${JSON.stringify(targetVal)});
                    const next = /^\\d{4}-\\d{2}$/.test(cur) ? '${yy}-${mm}' : '${mm}.${yy}';
                    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
                    if (setter) setter.call(el, next); else el.value = next;
                  }
                  el.dispatchEvent(new Event('input', { bubbles: true }));
                  el.dispatchEvent(new Event('change', { bubbles: true }));
                  return true;
                })()`).catch(() => false);
              } else {
                await f.executeJavaScript(`(() => {
                  const sels = ${JSON.stringify(step.selectors || [])};
                  let el = null;
                  for (const s of sels) { try { el = document.querySelector(s); if (el) break; } catch (_) {} }
                  if (!el) return false;
                  if (el.tagName === 'SELECT') {
                    const lbl = ${JSON.stringify(targetLabel.toLowerCase())};
                    const opt = [...el.options].find((o) => o.value === ${JSON.stringify(targetVal)} || (lbl && String(o.text || '').toLowerCase().includes(lbl)));
                    if (opt) el.value = opt.value;
                  } else {
                    el.value = ${JSON.stringify(targetVal)};
                  }
                  el.dispatchEvent(new Event('input', { bubbles: true }));
                  el.dispatchEvent(new Event('change', { bubbles: true }));
                  return true;
                })()`).catch(() => false);
              }
              await sleepInterruptible(500, expectedGen);
              return { ok: true, win: w, frame: f };
            }

            if (kind === 'download_excel' || kind === 'download_xml') {
              await f.executeJavaScript(`(() => {
                document.querySelectorAll('[data-pm-rec-dl]').forEach((n) => n.removeAttribute('data-pm-rec-dl'));
                const sels = ${JSON.stringify(step.selectors || [])};
                let el = null;
                for (const s of sels) { try { const x = document.querySelector(s); if (x) { el = x; break; } } catch (_) {} }
                if (!el) {
                  const btns = [...document.querySelectorAll('a,button,[role="button"]')];
                  const rx = ${kind === 'download_xml' ? '/\\bxml\\b|xml\\s*endir/i' : '/excel|\\.xlsx|xls|ixrac|export|yüklə|yukle/i'};
                  el = btns.find((b) => rx.test((b.innerText || '') + ' ' + (b.title || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.className || '')))
                    || btns.find((b) => /xml|excel|\\.xlsx|xls|ixrac|export|yüklə|yukle|endir/i.test((b.innerText || '') + ' ' + (b.title || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.className || '')));
                }
                if (el) el.setAttribute('data-pm-rec-dl', '1');
              })()`).catch(() => {});
              const dlRes = await downloadPortalExcel(win, w, f, { ...hit, point: { x: hit.x, y: hit.y }, attrSel: '[data-pm-rec-dl="1"]' }, expectedGen, opts.docType || 'macro');
              return { ok: Boolean(dlRes?.completedPath), downloadedPath: dlRes?.completedPath || null, error: dlRes?.error || '', win: w, frame: f };
            }

            const urlBeforeClick = !w.isDestroyed() ? (w.webContents.getURL() || '') : '';
            const cwBefore = childWins.size;
            const winVisible = !w.isDestroyed() && w.isVisible();
            if (!winVisible && hit.tag === 'a') {
              await f.executeJavaScript(`document.querySelector('[data-pm-rec-click="1"]')?.click()`).catch(() => {});
              await sleepInterruptible(500, expectedGen);
              await waitInFlightLoad(w, 5000).catch(() => {});
              const urlAfterDom = !w.isDestroyed() ? (w.webContents.getURL() || '') : urlBeforeClick;
              if (childWins.size === cwBefore && urlAfterDom === urlBeforeClick) {
                await hwClickPoint(w, { x: hit.x, y: hit.y }, expectedGen);
                await sleepInterruptible(550, expectedGen);
                await waitInFlightLoad(w, 5000).catch(() => {});
              }
            } else {
              await hwClickPoint(w, { x: hit.x, y: hit.y }, expectedGen);
              await sleepInterruptible(550, expectedGen);
              await waitInFlightLoad(w, 5000).catch(() => {});
              const urlAfterClick = !w.isDestroyed() ? (w.webContents.getURL() || '') : urlBeforeClick;
              if (childWins.size === cwBefore && urlAfterClick === urlBeforeClick && hit.tag === 'a' && hit.href && !hit.href.startsWith('#')) {
                await f.executeJavaScript(`document.querySelector('[data-pm-rec-click="1"]')?.click()`).catch(() => {});
                await sleepInterruptible(500, expectedGen);
                await waitInFlightLoad(w, 5000).catch(() => {});
              }
            }
            const urlFinalCheck = !w.isDestroyed() ? (w.webContents.getURL() || '') : urlBeforeClick;
            if (childWins.size === cwBefore && urlFinalCheck === urlBeforeClick && hit.tag === 'a' && hit.href && !hit.href.startsWith('#') && /appendix-1-electronic-invoice/i.test(hit.href)) {
              await f.executeJavaScript(`(() => {
                const a = document.querySelector('[data-pm-rec-click="1"]');
                const href = a?.getAttribute('href') || ${JSON.stringify(hit.href)};
                if (href && !href.startsWith('#')) location.assign(new URL(href, location.href).href);
              })()`).catch(() => {});
              await sleepInterruptible(600, expectedGen);
              await waitInFlightLoad(w, 5000).catch(() => {});
            }
            if (childWins.size > cwBefore) {
              const newestChild = [...childWins].pop();
              if (newestChild && !newestChild.isDestroyed()) await waitInFlightLoad(newestChild, 6000).catch(() => {});
              await sleepInterruptible(500, expectedGen);
            }
            return { ok: true, win: w, frame: f };
          }
        }
        if (didRecoveredNav) break;
      }
      if (!didRecoveredNav) {
        if (tickZeroDis) {
          zeroDisabledStreak++;
          hasRowsDisabledStreak = 0;
          lastDisabledWithRows = null;
          noAppendix1Streak = 0;
          noXmlApp1Streak = 0;
          lastNoXmlApp1 = null;
          if (zeroDisabledStreak >= 4) {
            return { ok: true, emptyZeroRows: true, win: tickZeroDis.w, frame: tickZeroDis.f };
          }
        } else if (tickRowsDis) {
          zeroDisabledStreak = 0;
          hasRowsDisabledStreak++;
          lastDisabledWithRows = { win: tickRowsDis.w, frame: tickRowsDis.f, dataRowCount: tickRowsDis.dataRowCount || 0 };
          noAppendix1Streak = 0;
          noXmlApp1Streak = 0;
          lastNoXmlApp1 = null;
          if (hasRowsDisabledStreak >= 12) {
            return { ok: false, xmlButtonDisabledWithRows: true, win: tickRowsDis.w, frame: tickRowsDis.f, dataRowCount: tickRowsDis.dataRowCount || 0 };
          }
        } else if (tickNoApp1) {
          zeroDisabledStreak = 0;
          hasRowsDisabledStreak = 0;
          lastDisabledWithRows = null;
          noAppendix1Streak++;
          noXmlApp1Streak = 0;
          lastNoXmlApp1 = null;
          if (noAppendix1Streak >= 4) {
            return { ok: true, noAppendix1: true, win: tickNoApp1.w, frame: tickNoApp1.f };
          }
        } else if (tickNoXmlApp1) {
          zeroDisabledStreak = 0;
          hasRowsDisabledStreak = 0;
          lastDisabledWithRows = null;
          noAppendix1Streak = 0;
          noXmlApp1Streak++;
          lastNoXmlApp1 = { win: tickNoXmlApp1.w, frame: tickNoXmlApp1.f, dataRowCount: tickNoXmlApp1.dataRowCount || 0 };
          if (noXmlApp1Streak >= 12) {
            if (tickNoXmlApp1.dataRowCount > 0) {
              return { ok: false, xmlButtonDisabledWithRows: true, win: tickNoXmlApp1.w, frame: tickNoXmlApp1.f, dataRowCount: tickNoXmlApp1.dataRowCount };
            }
            return { ok: true, emptyZeroRows: true, noXmlBtn: true, win: tickNoXmlApp1.w, frame: tickNoXmlApp1.f };
          }
        } else {
          resetStreaks();
        }
      }
      await dismissPortalModals(win, expectedGen).catch(() => {});
      await sleepInterruptible(320, expectedGen);
    }
    if (lastDisabledWithRows) {
      return {
        ok: false,
        xmlButtonDisabledWithRows: true,
        win: lastDisabledWithRows.win,
        frame: lastDisabledWithRows.frame,
        dataRowCount: lastDisabledWithRows.dataRowCount || 0,
      };
    }
    if (lastNoXmlApp1 && lastNoXmlApp1.dataRowCount > 0) {
      return {
        ok: false,
        xmlButtonDisabledWithRows: true,
        win: lastNoXmlApp1.win,
        frame: lastNoXmlApp1.frame,
        dataRowCount: lastNoXmlApp1.dataRowCount || 0,
      };
    }
    try {
      const openWins = [...[...childWins].reverse(), win].filter((w) => w && !w.isDestroyed());
      const diagParts = [];
      for (const dw of openWins.slice(0, 3)) {
        const snap = await dw.webContents.executeJavaScript(`({
          path: location.pathname,
          title: document.title,
          tables: document.querySelectorAll('table').length,
          rows: document.querySelectorAll('table tbody tr').length,
          frames: window.frames?.length || 0,
          btns: [...document.querySelectorAll('a,button,[role="button"]')].slice(0, 14).map((b) => {
            const t = String(b.innerText || b.getAttribute('data-testid') || '').replace(/\\s+/g, ' ').trim().slice(0, 32);
            return t ? (t + (b.disabled ? '[dis]' : '')) : '';
          }).filter(Boolean),
        })`).catch(() => null);
        if (snap) diagParts.push(`${snap.path} (${snap.title}) t=${snap.tables}/r=${snap.rows}/f=${snap.frames} btns=${JSON.stringify(snap.btns)}`);
      }
      if (diagParts.length) {
        const diagLine = `Diaqnostika [${step.text || kind}]: ${diagParts.join(' || ')}`;
        console.warn('[PortalMonitor Macro Miss]', diagLine);
        await syncReport({ logLine: diagLine }).catch(() => {});
      }
    } catch (_) {}
    return { ok: false, error: `Addım tapılmadı: ${step.text || step.selectors?.[0] || kind}` };
  }

  async function runRecordedMacro(win, comp, flow, opts = {}, expectedGen = localSyncGen) {
    if (!win || win.isDestroyed()) return { ok: false, error: 'Portal pəncərəsi bağlıdır.' };
    let stepsCfg = {};
    try { stepsCfg = typeof flow.steps_json === 'string' ? JSON.parse(flow.steps_json || '{}') : (flow.steps || flow); } catch (_) {}
    const actions = Array.isArray(stepsCfg.actions) ? stepsCfg.actions : [];
    const rules = stepsCfg.rules || {};
    const periodOpt = parsePeriodChoice({
      ...opts,
      ...(rules.periodMode === 'latest' && !opts.syncPeriod?.customRange ? { syncPeriod: { mode: 'auto' }, year: null, month: null, dateFrom: null, dateTo: null } : {}),
    });
    const docType = flow.doc_type || opts.docType || 'custom_macro';
    const portalKey = flow.portal || detectPortal(win.webContents.getURL()) || 'vergi';
    const reportMacro = async (msg, logLine, extra = {}) => {
      const pPatch = {
        status: 'running',
        stage: msg,
        ...(logLine ? { logLine } : {}),
      };
      if (opts._fromAutoSync) {
        pPatch.portal = portalKey;
        pPatch.steps = { [portalKey]: extra.stepText || msg };
        pPatch.message = `${comp?.name ? comp.name + ' · ' : ''}${msg}`;
        pPatch.progress = {
          portal: portalKey,
          portalStepLabel: extra.portalStepLabel || flow.title || docType,
          phase: 'macro',
          ...(extra.progress || {}),
          detailText: extra.detailText || msg,
        };
      }
      await syncReport(pPatch).catch(() => {});
    };

    if (!actions.length) {
      return { ok: false, error: `${flow.title || docType}: qeydə alınmış addım tapılmadı.` };
    }

    await reportMacro(`${flow.title || docType} işlədilir...`, `${flow.title || docType}: öyrədilmiş yol başladılır (${actions.length} addım)...`);

    const isLoginAuthStep = (st) => {
      if (!st) return false;
      const pu = String(st.pageUrl || '').toLowerCase();
      if (/\/login|\/asan|\/certificates|mygovid|digital\.login|ssoauth/i.test(pu)) return true;
      const sels = (st.selectors || []).join(' ');
      if (/#phone|#userId|#loginPageSignInButton|asan-sign-login/i.test(sels)) return true;
      const t = String(st.text || '').toLowerCase();
      return /^(asan imza|daxil ol)$/.test(t) || /^vöen\s*\d{10}$/.test(t);
    };

    const isOptionalUiStep = (st) => {
      if (!st) return false;
      const t = String(st.text || '').replace(/İ/g, 'i').toLowerCase().trim();
      const sels = (st.selectors || []).join(' ');
      if (/ant-modal-close|modal-close/.test(sels)) return true;
      if (/^(qəbul|close|bağla|ok|tamam|oldu)$/.test(t)) return true;
      if (/^say\s*\d+$/.test(t) || /rc_select_/.test(sels)) return true;
      return false;
    };

    async function _continueMacroActions(startIdx, initChosenRow, prevStepResult, overridePeriod = null) {
      const actPeriod = overridePeriod || periodOpt;
      let chosenRowInfo = initChosenRow;
      let excelPath = prevStepResult?.downloadedPath || null;

      for (let i = startIdx; i < actions.length; i++) {
        if (expectedGen !== localSyncGen) return { ok: false, aborted: true };
        const st = actions[i];
        const nowUrl = win.webContents.getURL() || '';
        const currentlyLoggedIn = !isAuthPortalUrl(nowUrl) && !/\/login\b/i.test(nowUrl);
        if (currentlyLoggedIn && isLoginAuthStep(st)) {
          continue;
        }
        if (st.kind === 'open_row') {
          const rowRes = await selectAndOpenSmartTableRow(win, {
            periodOpt: actPeriod,
            rules,
            stepHint: st,
            nextStep: actions[i + 1] || null,
            docType,
            targetTitle: flow.title,
          }, expectedGen);
          if (!rowRes.ok) return rowRes;
          chosenRowInfo = rowRes;
          await reportMacro(`${flow.title || docType} (${rowRes.periodLabel || 'seçildi'})`, `${flow.title || docType}: sətir açıldı (${rowRes.periodLabel || ''} · ${rowRes.declType || ''})`);
          continue;
        }
        const optional = isOptionalUiStep(st);
        const isDlStep = st.kind === 'download_xml' || st.kind === 'download_excel';
        const stepTimeoutMs = optional ? 1800 : (isDlStep ? 18000 : (docType === 'vergi_evezlesen' ? 14000 : 10000));
        const res = await findAndExecuteMacroStep(win, st, { periodOpt: actPeriod, rules, docType, timeoutMs: stepTimeoutMs }, expectedGen);
        if (!res.ok) {
          if (optional) continue;
          if (res.xmlButtonDisabledWithRows && (docType === 'vergi_evezlesen' || st.kind === 'download_xml')) {
            const domTargetW = (res.win && !res.win.isDestroyed()) ? res.win : ([...[...childWins].reverse(), win].find((w) => w && !w.isDestroyed()) || win);
            const periodLabel = chosenRowInfo?.periodLabel || actPeriod.azLabel || '';
            const exRes = await runExtract({
              _targetWin: domTargetW,
              companyId: opts.companyId || comp?.id || 0,
              portal: portalKey,
              docType,
              frameIndex: Number(rules.frameIndex || 0),
              selector: rules.tableSelector || '',
              maxPages: 15,
              autoPaginate: true,
              saveToDb: true,
              meta: {
                edvPeriod: periodLabel,
                declType: chosenRowInfo?.declType || '',
                declDate: chosenRowInfo?.declDate || '',
                declNo: chosenRowInfo?.declNo || '',
                replaceEdvPeriod: Boolean(docType === 'vergi_evezlesen' && periodLabel),
                fromRecordedMacro: true,
                fromXmlDisabledFallback: true,
              },
            });
            if (exRes?.ok) {
              const dbStats = exRes.dbStats || {};
              const msg = `${flow.title || docType}${periodLabel ? ` (${periodLabel})` : ''}: ${Number(exRes.rowCount || 0)} sətir (Cədvəl fallback) (+${dbStats.new_count || 0} yeni, ${dbStats.updated_count || 0} yenilənən)`;
              await reportMacro(msg, msg);
              return {
                ok: true,
                mode: 'recorded_dom_fallback',
                rowCount: Number(exRes.rowCount || 0),
                empty: Boolean(exRes.empty),
                dbStats,
                periodLabel,
                declType: chosenRowInfo?.declType || '',
              };
            }
          }
          return res;
        }
        if (res.noAppendix1) {
          const periodLabel = chosenRowInfo?.periodLabel || actPeriod.azLabel || '';
          const msg = `${flow.title || docType}${periodLabel ? ` (${periodLabel})` : ''}: Əlavə 1 (əvəzləşmə) bölməsi yoxdur`;
          await reportMacro(msg, msg);
          return {
            ok: true,
            mode: 'no_appendix1',
            noAppendix1: true,
            rowCount: 0,
            empty: true,
            dbStats: { new_count: 0, updated_count: 0 },
            periodLabel,
            noteSummary: periodLabel ? `Əvəzləşmə yoxdur (Əlavə 1 yoxdur): ${periodLabel}` : '',
            declType: chosenRowInfo?.declType || '',
          };
        }
        if (res.emptyZeroRows) {
          const periodLabel = chosenRowInfo?.periodLabel || actPeriod.azLabel || '';
          const msg = `${flow.title || docType}${periodLabel ? ` (${periodLabel})` : ''}: 0 sətir (${res.noXmlBtn ? 'əvəzləşmə cədvəli/XML yoxdur' : 'boş əlavə'})`;
          await reportMacro(msg, msg);
          return {
            ok: true,
            mode: 'empty_zero_rows',
            noXmlBtn: Boolean(res.noXmlBtn),
            rowCount: 0,
            empty: true,
            dbStats: { new_count: 0, updated_count: 0 },
            periodLabel,
            noteSummary: periodLabel ? `Əvəzləşmə yoxdur: ${periodLabel}` : '',
            declType: chosenRowInfo?.declType || '',
          };
        }
        if (res.downloadedPath) excelPath = res.downloadedPath;
      }

      if (excelPath) {
        try {
          const parsed = await parseDownloadedDataFile(excelPath, path.basename(excelPath), docType);
          if (parsed?.wrongDeclType) {
            return { ok: false, notVatDecl: true, error: `Endirilən XML ƏDV bəyannaməsi deyil (${parsed.kodVer || 'başqa vergi növü'}).` };
          }
          const periodLabel = chosenRowInfo?.periodLabel || parsed.xmlMeta?.periodLabel || actPeriod.azLabel || '';
          const xmlDeclType = parsed.xmlMeta?.beyannameTipiAz || '';
          const meta = {
            edvPeriod: periodLabel,
            declType: chosenRowInfo?.declType || xmlDeclType || '',
            declDate: chosenRowInfo?.declDate || '',
            declNo: chosenRowInfo?.declNo || '',
            replaceEdvPeriod: Boolean(docType === 'vergi_evezlesen' && periodLabel),
            fromPortalExcel: !parsed.isXml,
            fromPortalXml: Boolean(parsed.isXml),
            fromRecordedMacro: true,
          };
          const saveRes = await apiReq('POST', '/api/ext/extract-result', {
            companyId: opts.companyId || comp?.id || 0,
            portal: portalKey,
            docType,
            ...(!opts.companyId && !comp?.id && parsed.xmlMeta?.voen ? { activeTaxpayer: { voen: parsed.xmlMeta.voen, name: parsed.xmlMeta.fullName || '' } } : {}),
            headers: parsed.headers,
            rows: parsed.rows,
            pagesRead: 1,
            saveToDb: true,
            meta,
          });
          if (saveRes?.ok) {
            const dbStats = saveRes.data?.dbStats || saveRes.dbStats || {};
            const msg = `${flow.title || docType}${periodLabel ? ` (${periodLabel})` : ''}: ${parsed.rows.length} sətir${parsed.isXml ? ' (XML)' : ''} (+${dbStats.new_count || 0} yeni, ${dbStats.updated_count || 0} yenilənən)`;
            await reportMacro(msg, msg);
            return {
              ok: true,
              mode: parsed.isXml ? 'recorded_xml' : 'recorded_excel',
              rowCount: parsed.rows.length,
              dbStats,
              periodLabel,
              declType: chosenRowInfo?.declType || xmlDeclType || '',
              empty: parsed.rows.length === 0,
            };
          }
        } finally {
          try { fs.unlinkSync(excelPath); } catch (_) {}
        }
      }

      if (rules.extractMode !== 'excel' && rules.extractMode !== 'xml') {
        const targetW = [...[...childWins].reverse(), win].find((w) => w && !w.isDestroyed()) || win;
        if (docType === 'vergi_evezlesen' && /\/eportal\/invoice\b/i.test(targetW.webContents.getURL() || '')) {
          return { ok: false, error: 'Əvəzləşmə səhifəsi açılmadı (Gələn qaimələr səhifəsində qaldı).' };
        }
        const periodLabel = chosenRowInfo?.periodLabel || actPeriod.azLabel || '';
        const exRes = await runExtract({
          _targetWin: targetW,
          companyId: opts.companyId || comp?.id || 0,
          portal: portalKey,
          docType,
          frameIndex: Number(rules.frameIndex || 0),
          selector: rules.tableSelector || '',
          maxPages: 15,
          autoPaginate: true,
          saveToDb: true,
          meta: {
            edvPeriod: periodLabel,
            declType: chosenRowInfo?.declType || '',
            declDate: chosenRowInfo?.declDate || '',
            declNo: chosenRowInfo?.declNo || '',
            replaceEdvPeriod: Boolean(docType === 'vergi_evezlesen' && periodLabel),
            fromRecordedMacro: true,
          },
        });
        return {
          ok: Boolean(exRes?.ok),
          mode: 'recorded_dom',
          rowCount: Number(exRes?.rowCount || 0),
          empty: Boolean(exRes?.empty),
          dbStats: exRes?.dbStats || null,
          periodLabel,
          declType: chosenRowInfo?.declType || '',
        };
      }
      return { ok: false, error: `${flow.title || docType}: ${rules.extractMode === 'xml' ? 'XML' : 'Excel'} faylı endirilə bilmədi.` };
    }

    async function _runFromIdx(startIdx, initChosenRow, prevStepResult) {
      const openRelIdx = actions.slice(startIdx).findIndex((a) => a.kind === 'open_row');
      const openIdx = openRelIdx === -1 ? -1 : startIdx + openRelIdx;
      const wantMultiPeriod = openIdx !== -1 && rules.periodMode !== 'latest' && (periodOpt.allMonthsInYear || periodOpt.allMonthsInRange);
      if (!wantMultiPeriod) {
        return await _continueMacroActions(startIdx, initChosenRow, prevStepResult);
      }

      // Run prerequisite actions up to open_row so we stand on the list table
      for (let i = startIdx; i < openIdx; i++) {
        if (expectedGen !== localSyncGen) return { ok: false, aborted: true };
        const st = actions[i];
        const nowUrl = win.webContents.getURL() || '';
        const currentlyLoggedIn = !isAuthPortalUrl(nowUrl) && !/\/login\b/i.test(nowUrl);
        if (currentlyLoggedIn && isLoginAuthStep(st)) continue;
        const optional = isOptionalUiStep(st);
        const res = await findAndExecuteMacroStep(win, st, { periodOpt, rules, docType, timeoutMs: optional ? 1800 : 10000 }, expectedGen);
        if (!res.ok && !optional) return res;
      }

      const openSt = actions[openIdx];
      const disc = await selectAndOpenSmartTableRow(win, { scanPeriodsOnly: true, periodOpt, rules, stepHint: openSt, nextStep: actions[openIdx + 1] || null, docType }, expectedGen);
      if (!disc.ok) return disc;
      const listUrl = disc.listUrl || win.webContents.getURL() || '';

      const allowedSet = periodOpt.customRange
        ? new Set((periodOpt.monthsInRange || []).map((m) => `${m.year}-${String(m.month).padStart(2, '0')}`))
        : null;
      const cmpDeclNoDesc = (aNo, bNo) => {
        const da = String(aNo || '').replace(/\D/g, '');
        const db = String(bNo || '').replace(/\D/g, '');
        if (da && db && da !== db) {
          if (da.length !== db.length) return db.length - da.length;
          return da < db ? 1 : -1;
        }
        return 0;
      };
      const declPrioArr = Array.isArray(rules.declarationPriority) && rules.declarationPriority.length
        ? rules.declarationPriority
        : ['kameral', 'deqiq', 'cari'];
      const perMap = new Map();
      for (const r of disc.activeRows || []) {
        if (!r.pYear || !r.pMonth) continue;
        if (periodOpt.allMonthsInYear && r.pYear !== periodOpt.year) continue;
        const k = `${r.pYear}-${String(r.pMonth).padStart(2, '0')}`;
        if (allowedSet && !allowedSet.has(k)) continue;
        const existing = perMap.get(k);
        if (!existing) {
          const mm = String(r.pMonth).padStart(2, '0');
          perMap.set(k, { year: r.pYear, month: r.pMonth, mm, azLabel: `${mm}.${r.pYear}`, score: r.pYear * 100 + r.pMonth, bestRow: r });
        } else {
          const a = existing.bestRow;
          const b = r;
          const bWins = (() => {
            if (Boolean(a.isExplicitVat) !== Boolean(b.isExplicitVat)) return Boolean(b.isExplicitVat);
            if (b.maxTs !== a.maxTs) return b.maxTs > a.maxTs;
            const pa = declPrioArr.indexOf(a.declKind);
            const pb = declPrioArr.indexOf(b.declKind);
            if (pa !== pb) return (pb === -1 ? 99 : pb) < (pa === -1 ? 99 : pa);
            const cmp = cmpDeclNoDesc(a.declNo, b.declNo);
            if (cmp !== 0) return cmp > 0;
            return false;
          })();
          if (bWins) existing.bestRow = b;
        }
      }
      const formatCompactMonthsAz = (items) => {
        const parsed = [];
        const seen = new Set();
        for (const raw of items || []) {
          const m = /^(\d{2})\.(\d{4})$/.exec(String(raw || '').trim());
          if (!m) continue;
          const mm = Number(m[1]);
          const yy = Number(m[2]);
          if (mm < 1 || mm > 12) continue;
          const key = yy * 12 + (mm - 1);
          if (seen.has(key)) continue;
          seen.add(key);
          parsed.push({ key, label: `${m[1]}.${m[2]}` });
        }
        if (!parsed.length) return [...new Set((items || []).map((x) => String(x || '').trim()).filter(Boolean))].join(', ');
        parsed.sort((a, b) => a.key - b.key);
        const groups = [];
        let runStart = parsed[0];
        let runPrev = parsed[0];
        let runLen = 1;
        const flushRun = () => {
          if (runLen >= 3) groups.push(`${runStart.label}–${runPrev.label}`);
          else if (runLen === 2) groups.push(`${runStart.label}, ${runPrev.label}`);
          else groups.push(runStart.label);
        };
        for (let idx = 1; idx < parsed.length; idx++) {
          const cur = parsed[idx];
          if (cur.key === runPrev.key + 1) {
            runPrev = cur;
            runLen++;
          } else {
            flushRun();
            runStart = cur;
            runPrev = cur;
            runLen = 1;
          }
        }
        flushRun();
        return groups.join(', ');
      };

      const wantMultiPeriodRange = Boolean(periodOpt.allMonthsInYear || periodOpt.allMonthsInRange);
      const expectedMonths = (() => {
        if (periodOpt.allMonthsInRange && Array.isArray(periodOpt.monthsInRange)) {
          return periodOpt.monthsInRange.map((m) => `${String(m.month).padStart(2, '0')}.${m.year}`);
        }
        if (periodOpt.allMonthsInYear && periodOpt.year) {
          const nowD = new Date();
          const maxM = periodOpt.year < nowD.getFullYear() ? 12 : (periodOpt.year === nowD.getFullYear() ? Math.max(1, nowD.getMonth() + 1) : 12);
          const list = [];
          for (let m = 1; m <= maxM; m++) list.push(`${String(m).padStart(2, '0')}.${periodOpt.year}`);
          return list;
        }
        return [];
      })();

      const targetMonths = [...perMap.values()].sort((a, b) => b.score - a.score);
      if (!targetMonths.length) {
        if (!disc.emptyVatTable && disc.activeRows?.some((r) => !r.pMonth)) {
          return await _continueMacroActions(openIdx, null, null);
        }
        if (!wantMultiPeriodRange) {
          return { ok: false, notFoundForPeriod: true, error: `Seçilmiş dövr (${periodOpt.azLabel}) üzrə bəyannamə / sənəd tapılmadı.` };
        }
        const noVatNote = (disc.allTablesNonVat || disc.emptyVatTable)
          ? 'ƏDV bəyannaməsi yoxdur'
          : `ƏDV bəyannaməsi yoxdur (${periodOpt.azLabel || missLbl || 'seçilmiş dövr'})`;
        return {
          ok: true,
          mode: 'no_vat_in_range',
          rowCount: 0,
          empty: true,
          dbStats: { new_count: 0, updated_count: 0 },
          periodLabel: periodOpt.azLabel,
          noteSummary: noVatNote,
          declType: '',
        };
      }

      if (targetMonths.length > 0) {
        await reportMacro(
          `${flow.title || docType}: ${targetMonths.length} ay tapıldı — növbə ilə oxunur...`,
          `${flow.title || docType}: ${periodOpt.azLabel} üzrə ${targetMonths.length} ay tapıldı (${targetMonths.map((m) => m.azLabel).join(', ')})...`,
          {
            stepText: `${flow.title || docType}: 0/${targetMonths.length} ay...`,
            progress: { current: 0, total: targetMonths.length, percent: 0, portalTotalFound: 0, newCount: 0, updatedCount: 0 },
          }
        );
      }

      let totalRows = 0;
      let totalNew = 0;
      let totalUpd = 0;
      const seenTargetSet = new Set();
      const loadedPeriods = [];
      const emptyPeriods = [];
      const notVatPeriods = [];
      const failedPeriods = [];
      let lastErr = '';

      for (let mi = 0; mi < targetMonths.length; mi++) {
        if (expectedGen !== localSyncGen) return { ok: false, aborted: true };
        const tm = targetMonths[mi];
        seenTargetSet.add(tm.azLabel);
        if (mi > 0) {
          closeChildPopups();
          if (listUrl) {
            await loadAndWait(win, listUrl, 9000).catch(() => {});
            await sleepInterruptible(600, expectedGen);
            await dismissPortalModals(win, expectedGen).catch(() => {});
          }
        }
        const mPeriod = {
          ...periodOpt,
          year: tm.year,
          month: tm.month,
          mm: tm.mm,
          mmYyyy: tm.azLabel,
          azLabel: tm.azLabel,
          allMonthsInYear: false,
          allMonthsInRange: false,
        };
        const rowRes = await selectAndOpenSmartTableRow(win, {
          periodOpt: mPeriod,
          rules,
          stepHint: openSt,
          nextStep: actions[openIdx + 1] || null,
          docType,
          targetTitle: flow.title,
          preferredPage: Number(tm.bestRow?.page || 1),
          preferredDeclNo: String(tm.bestRow?.declNo || ''),
        }, expectedGen);
        if (!rowRes.ok) {
          if (rowRes.notVatForPeriod) {
            notVatPeriods.push(tm.azLabel);
            await syncReport({ logLine: `${flow.title || docType} (${tm.azLabel}): ƏDV yoxdur (başqa hesabatlar ötürüldü)` }).catch(() => {});
            continue;
          }
          lastErr = rowRes.error || lastErr;
          failedPeriods.push(`${tm.azLabel} (${lastErr})`);
          await syncReport({ logLine: `${flow.title || docType} (${tm.azLabel}): xəta — ${lastErr}` }).catch(() => {});
          continue;
        }
        const stepPrefix = `(${mi + 1}/${targetMonths.length}: ${tm.azLabel})`;
        const curPct = Math.round(((mi + 1) / targetMonths.length) * 100);
        await reportMacro(
          `${flow.title || docType} ${stepPrefix} açıldı · cəmi ${totalRows} sətir`,
          `${flow.title || docType}: sətir açıldı (${tm.azLabel} · ${rowRes.declType || ''})`,
          {
            stepText: `${flow.doc_type === 'vergi_evezlesen' ? 'ƏDV' : (flow.title || docType)}: ${mi + 1}/${targetMonths.length} (${totalRows} sətir)`,
            progress: { current: mi + 1, total: targetMonths.length, percent: curPct, newCount: totalNew, updatedCount: totalUpd, portalTotalFound: totalRows },
          }
        );
        const subRes = await _continueMacroActions(openIdx + 1, rowRes, null, mPeriod);
        if (subRes?.aborted) return subRes;
        if (!subRes?.ok) {
          if (subRes?.notVatDecl) {
            notVatPeriods.push(tm.azLabel);
            await syncReport({ logLine: `${flow.title || docType} (${tm.azLabel}): ƏDV XML deyil, ötürüldü` }).catch(() => {});
            continue;
          }
          lastErr = subRes?.error || lastErr;
          failedPeriods.push(`${tm.azLabel} (${lastErr})`);
          await syncReport({ logLine: `${flow.title || docType} (${tm.azLabel}): xəta — ${lastErr}` }).catch(() => {});
          continue;
        }
        const rCnt = Number(subRes.rowCount || 0);
        if (subRes.noAppendix1 || subRes.emptyZeroRows || rCnt === 0) {
          emptyPeriods.push(tm.azLabel);
          await reportMacro(
            `${flow.title || docType}: ${mi + 1}/${targetMonths.length} ay (${tm.azLabel}) · əvəzləşmə yoxdur, ötürüldü`,
            `${flow.title || docType} (${tm.azLabel}): ${subRes.noAppendix1 ? 'Əlavə 1 yoxdur' : '0 sətir (əvəzləşmə yoxdur)'} — ötürüldü`,
            {
              stepText: `${flow.doc_type === 'vergi_evezlesen' ? 'ƏDV' : (flow.title || docType)}: ${mi + 1}/${targetMonths.length} (${totalRows} sətir)`,
              progress: { current: mi + 1, total: targetMonths.length, percent: curPct, newCount: totalNew, updatedCount: totalUpd, portalTotalFound: totalRows },
            }
          );
          continue;
        }
        totalRows += rCnt;
        totalNew += Number(subRes.dbStats?.new_count || 0);
        totalUpd += Number(subRes.dbStats?.updated_count || 0);
        loadedPeriods.push(rowRes.periodLabel || tm.azLabel);
        await reportMacro(
          `${flow.title || docType}: ${mi + 1}/${targetMonths.length} ay (${tm.azLabel}) · cəmi ${totalRows} sətir (+${totalNew} yeni)`,
          null,
          {
            stepText: `${flow.doc_type === 'vergi_evezlesen' ? 'ƏDV' : (flow.title || docType)}: ${mi + 1}/${targetMonths.length} (${totalRows} sətir)`,
            progress: { current: mi + 1, total: targetMonths.length, percent: curPct, newCount: totalNew, updatedCount: totalUpd, portalTotalFound: totalRows },
          }
        );
      }

      const missingInRange = expectedMonths.filter((m) => !seenTargetSet.has(m));
      const noDeclMonths = [...new Set([...missingInRange, ...notVatPeriods])];
      const noteParts = [];
      if (emptyPeriods.length) noteParts.push(`Əvəzləşmə yoxdur: ${formatCompactMonthsAz(emptyPeriods)}`);
      if (noDeclMonths.length) noteParts.push(`ƏDV bəyannaməsi tapılmadı: ${formatCompactMonthsAz(noDeclMonths)}`);
      const noteSummary = noteParts.join(' · ');

      if (!loadedPeriods.length && !emptyPeriods.length) {
        if (!failedPeriods.length && wantMultiPeriodRange) {
          return {
            ok: true,
            mode: 'no_vat_in_range',
            rowCount: 0,
            empty: true,
            dbStats: { new_count: 0, updated_count: 0 },
            periodLabel: periodOpt.azLabel,
            noteSummary: noteSummary || `Seçilmiş dövr (${periodOpt.azLabel}) üzrə ƏDV bəyannaməsi tapılmadı`,
            declType: '',
          };
        }
        return { ok: false, notFoundForPeriod: true, noteSummary, error: lastErr || `Seçilmiş dövr (${periodOpt.azLabel}) üzrə ƏDV bəyannaməsi tapılmadı.` };
      }
      if (failedPeriods.length) {
        const doneLbl = formatCompactMonthsAz(loadedPeriods.length ? loadedPeriods : emptyPeriods);
        return {
          ok: false,
          partialOk: true,
          rowCount: totalRows,
          dbStats: { new_count: totalNew, updated_count: totalUpd },
          periodLabel: doneLbl || periodOpt.azLabel,
          noteSummary,
          error: `Əvəzləşmə qismən yükləndi (${doneLbl || '—'}: ${totalRows}), xəta olanlar: ${failedPeriods.join('; ')}`,
        };
      }
      const resPeriodLbl = loadedPeriods.length
        ? formatCompactMonthsAz(loadedPeriods)
        : (periodOpt.azLabel || formatCompactMonthsAz(emptyPeriods));
      return {
        ok: true,
        mode: 'recorded_multi_period',
        rowCount: totalRows,
        dbStats: { new_count: totalNew, updated_count: totalUpd },
        periodLabel: resPeriodLbl,
        loadedCount: loadedPeriods.length,
        emptyPeriods,
        missingPeriods: noDeclMonths,
        noteSummary,
        declType: (loadedPeriods.length + emptyPeriods.length) > 1 ? 'çoxdövrlü' : '',
        empty: totalRows === 0,
      };
    }

    const firstWorkIdx = Math.max(0, actions.findIndex((a) => !isLoginAuthStep(a)));
    const firstNonModalIdx = Math.max(0, actions.findIndex((a) => !isLoginAuthStep(a) && !isOptionalUiStep(a)));
    const effectiveStartIdx = (() => {
      const cu = win.webContents.getURL() || '';
      return (!isAuthPortalUrl(cu) && !/\/login\b/i.test(cu)) ? firstWorkIdx : 0;
    })();
    const effectiveStartUrl = (() => {
      const raw = actions[effectiveStartIdx]?.pageUrl || stepsCfg.startUrl || '';
      if (/\/login|\/asan|\/certificates/i.test(raw) && actions[firstNonModalIdx]?.pageUrl) {
        return actions[firstNonModalIdx].pageUrl;
      }
      return raw;
    })();

    const curUrl = win.webContents.getURL() || '';
    if (effectiveStartUrl && !/\/login|\/asan|\/certificates/i.test(effectiveStartUrl)) {
      try {
        const curU = new URL(curUrl || 'about:blank');
        const startU = new URL(effectiveStartUrl);
        if (curU.origin === startU.origin && curU.pathname !== startU.pathname) {
          const probeStep = actions[firstNonModalIdx] || actions[effectiveStartIdx];
          const safeToProbe = probeStep && probeStep.kind !== 'open_row'
            && (Boolean(probeStep.href) || (probeStep.selectors || []).some((s) => /#|data-testid/.test(s)));
          const firstProbe = safeToProbe
            ? await findAndExecuteMacroStep(win, probeStep, { periodOpt, rules, docType, timeoutMs: 1200 }, expectedGen)
            : { ok: false };
          if (firstProbe.ok) {
            return await _runFromIdx(firstNonModalIdx + 1, null, firstProbe);
          }
          await loadAndWait(win, effectiveStartUrl, 12000).catch(() => {});
          await sleepInterruptible(750, expectedGen);
          await dismissPortalModals(win, expectedGen).catch(() => {});
        } else if (curU.origin !== startU.origin && /^https?:\/\/127\.0\.0\.1[:/]/i.test(effectiveStartUrl)) {
          await loadAndWait(win, effectiveStartUrl, 12000).catch(() => {});
          await sleepInterruptible(750, expectedGen);
          await dismissPortalModals(win, expectedGen).catch(() => {});
        }
      } catch (_) {}
    }

    return await _runFromIdx(effectiveStartIdx, null, null);
  }

  async function runRecordedFlowByCmd(cmd = {}) {
    closeChildPopups();
    const fRes = await apiReq('GET', '/api/flows').catch(() => null);
    const flows = fRes?.flows || fRes?.data?.flows || [];
    const fl = flows.find((f) => cmd.flowId && Number(f.id) === Number(cmd.flowId))
      || flows.find((f) => f.portal === cmd.portal && f.doc_type === cmd.docType && f.is_active)
      || flows.find((f) => f.doc_type === cmd.docType && f.is_active);
    if (!fl) return { ok: false, error: 'Öyrədilmiş yol tapılmadı.' };

    const portalKey = fl.portal || cmd.portal || 'vergi';
    let win = await getPortalTabOrOpen(false, portalKey, true);
    if (!win) {
      await sleepInterruptible(900);
      win = portalWin;
    }
    if (!win || win.isDestroyed()) return { ok: false, error: 'Portal pəncərəsi açıq deyil.' };
    const cRes = await apiReq('GET', '/api/companies').catch(() => null);
    const comps = cRes?.companies || cRes?.data?.companies || [];
    const comp = comps.find((c) => Number(c.id) === Number(cmd.companyId)) || comps[0] || { id: Number(cmd.companyId || 0) };
    const res = await runRecordedMacro(win, comp, fl, cmd, localSyncGen);
    const doneMsg = res.ok
      ? `${fl.title || fl.doc_type}${res.periodLabel ? ` (${res.periodLabel})` : ''}: ${res.rowCount || 0} sətir yükləndi`
      : (res.error || 'Xəta');
    await syncReport({
      status: res.ok ? 'completed' : 'error',
      notes: res.noteSummary ? { [portalKey]: res.noteSummary } : {},
      stage: doneMsg,
      message: doneMsg,
    }).catch(() => {});
    return res;
  }

  const PORTAL_URLS = {
    vergi: 'https://new.e-taxes.gov.az/eportal/login',
    emas: 'https://eroom.e-social.gov.az/core.dashboard',
    isb: 'https://isb.az/',
    gomruk: 'https://e.customs.gov.az/',
  };

  async function getPortalTabOrOpen(mustMatchPortal = false, portalKey = 'vergi', allowLocalMock = false) {
    if (!portalWin || portalWin.isDestroyed()) {
      openPortal(PORTAL_URLS[portalKey] || PORTAL_URLS.vergi);
      return null;
    }
    const curUrl = portalWin.webContents.getURL() || '';
    const low = curUrl.toLowerCase();
    if (isAuthPortalUrl(curUrl)) return null;
    if (mustMatchPortal) {
      if (allowLocalMock && /^https?:\/\/127\.0\.0\.1[:/]/i.test(curUrl)) {
        return portalWin;
      }
      const detected = detectPortal(curUrl);
      if (portalKey === 'vergi' && !low.includes('e-taxes.gov.az')) return null;
      if (portalKey === 'emas' && detected !== 'emas') return null;
      if (portalKey === 'isb' && detected !== 'isb' && !(activePortalIntent === 'isb' && !['vergi', 'emas', 'gomruk'].includes(detected))) return null;
      if (portalKey === 'gomruk' && detected !== 'gomruk') return null;
      if (portalKey !== 'vergi' && portalKey !== 'emas' && portalKey !== 'isb' && portalKey !== 'gomruk' && detected === 'other') return null;
    }
    return portalWin;
  }

  async function runAnalyzeInvoices(cmd, autoExecute = false) {
    const requestedPortal = cmd.portal || 'vergi';
    const win = await getPortalTabOrOpen(autoExecute, requestedPortal, Boolean(cmd._fromAutoSync));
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
      const lst = await win.webContents.executeJavaScript(buildListEmasCode({
        docType: cmd.docType || 'emas_auto',
        reportId: cmd.reportId || '',
        attributes: cmd.attributes || {},
      })).catch(() => null);
      if (lst?.singleDocCaptured) {
        const cap = lst.singleDocCaptured;
        const saved = await apiReq('POST', '/api/ext/save-emas-batch', {
          companyId: cmd.companyId || null,
          activeTaxpayer: lst.activeTaxpayer || null,
          items: [cap],
          final: true,
          skippedUnchanged: 0,
        }).catch(() => null);
        await setOverlayStatus(`✓ Müqavilə sənədi (${cap.docNo}) bazaya yazıldı`);
        return { ok: true, summary: { mode: 'emas_single_doc', docNo: cap.docNo, companyId: saved?.companyId || cmd.companyId }, dbStats: saved?.dbStats || null };
      }
      if (lst?.ok && lst.hasMagus && (lst.targets?.length || lst.empty)) {
        const analyzed = await apiReq('POST', '/api/ext/analyze-emas', {
          companyId: cmd.companyId || null,
          activeTaxpayer: lst.activeTaxpayer || null,
          docType: cmd.docType || 'emas_auto',
          reportId: lst.reportId || '',
          reportAttrs: lst.reportAttrs || {},
          pageTitle: lst.pageTitle || '',
          pageUrl: lst.pageUrl || '',
          counts: lst.counts || {},
          targets: lst.targets || [],
        });
        const s = analyzed?.summary || {};
        if (lst.empty && !(lst.targets?.length)) {
          await setOverlayStatus('✓ ƏMAS bölmə boşdur (0 sənəd)');
          return { ok: true, upToDate: true, empty: true, summary: s };
        }
        await setOverlayStatus(s.toFetchCount > 0
          ? `ƏMAS analiz: ${s.newCount} yeni, ${s.changedCount} yenilənən`
          : `✓ ƏMAS baza aktualdır (${s.unchangedCount || 0})`);
        if (cmd._fromAutoSync) {
          const eTotal = Number(s.portalTotal || (lst.targets || []).length || 0);
          const toFetch = Number(s.toFetchCount || 0);
          const secPrefix = cmd.secLabel ? `ƏMAS (${cmd.secIndex || 1}/${cmd.secTotal || 3} · ${cmd.secLabel})` : 'ƏMAS';
          await syncReport({
            portal: 'emas',
            steps: { emas: toFetch > 0 ? `${cmd.secLabel || 'ƏMAS'}: 0/${toFetch}` : `${cmd.secLabel || 'ƏMAS'}: aktual (${eTotal})` },
            message: toFetch > 0
              ? `${secPrefix}: cəmi ${eTotal} sənəddən ${toFetch} yüklənir (${s.newCount || 0} yeni, ${s.changedCount || 0} dəyişən)...`
              : `${secPrefix}: cəmi ${eTotal} sənəd yoxlanıldı — hamısı bazada aktualdır.`,
            progress: {
              portal: 'emas',
              portalStepLabel: secPrefix,
              phase: toFetch > 0 ? 'fetching' : 'analyzed',
              current: toFetch > 0 ? 0 : eTotal,
              total: toFetch > 0 ? toFetch : eTotal,
              percent: toFetch > 0 ? 0 : 100,
              newCount: Number(s.newCount || 0),
              updatedCount: Number(s.changedCount || 0),
              unchangedCount: Number(s.unchangedCount || 0),
              portalTotalFound: eTotal,
              detailText: toFetch > 0 ? `0 / ${toFetch} sənəd oxunur...` : `Cəmi ${eTotal} sənəd aktualdır`,
            },
          });
        }
        if (autoExecute) {
          const targets = cmd.forceAll ? (lst.targets || []) : (analyzed.incrementalTargets || []);
          if (!targets.length) return { ok: true, upToDate: true, summary: s };
          const res = await fetchAndSaveEmasBatches(win, {
            companyId: s.companyId || cmd.companyId || null,
            activeTaxpayer: lst.activeTaxpayer || null,
            targets,
            skippedUnchanged: cmd.forceAll ? 0 : (s.unchangedCount || 0),
            portalTotal: Number(s.portalTotal || (lst.targets || []).length || targets.length),
            _fromAutoSync: Boolean(cmd._fromAutoSync),
            secLabel: cmd.secLabel || '',
            secIndex: Number(cmd.secIndex || 0),
            secTotal: Number(cmd.secTotal || 0),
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

    if (cmd.docType === 'vergi_evezlesen') {
      return runVergiEdvEvezlesme(win, { id: cmd.companyId || null }, { ...cmd, previewOnly: !autoExecute }, localSyncGen);
    }

    await setOverlayStatus('Portal analiz edilir...');
    const pChoice = parsePeriodChoice(cmd);
    let lst = null;
    let lastListProgKey = '';
    const listPollTimer = cmd._fromAutoSync ? setInterval(async () => {
      if (!win || win.isDestroyed()) return;
      const lp = await win.webContents.executeJavaScript('window.__pmListProg || null').catch(() => null);
      if (!lp) return;
      const pk = `${lp.dir}:${lp.read}:${lp.total}`;
      if (pk === lastListProgKey) return;
      lastListProgKey = pk;
      const pct = lp.total > 0 ? Math.min(99, Math.round((lp.read / lp.total) * 100)) : null;
      await syncReport({
        portal: 'vergi',
        steps: { vergi: `Siyahı: ${lp.read}${lp.total ? '/' + lp.total : ''}...` },
        message: `Vergi qaimə siyahısı oxunur (${lp.dirLabel}): ${lp.read}${lp.total ? ` / ${lp.total}` : ''} qaimə...`,
        progress: {
          portal: 'vergi',
          portalStepLabel: `Vergi · ${lp.dirLabel} siyahısı`,
          phase: 'listing',
          current: Number(lp.read || 0),
          total: Number(lp.total || 0),
          percent: pct,
          portalTotalFound: Number(lp.total || lp.read || 0),
          detailText: `${lp.dirLabel} siyahısı taranır: ${lp.read}${lp.total ? ` / ${lp.total}` : ''} qaimə`,
        },
      });
    }, 650) : null;
    try {
      lst = await win.webContents.executeJavaScript(buildListInvoicesCode({
        docType: (cmd.docType === 'both_and_edv') ? 'both' : (cmd.docType || 'both'),
        dateFrom: cmd.dateFrom || pChoice.dateFrom || null,
        dateTo: cmd.dateTo || pChoice.dateTo || null,
        singleIfOpen: Boolean(cmd.singleIfOpen),
      }));
    } finally {
      if (listPollTimer) clearInterval(listPollTimer);
    }
    if (!lst?.ok) {
      const msg = lst?.error || 'Siyahı oxunmadı.';
      await apiReq('POST', '/api/ext/error', { message: msg }).catch(() => {});
      await setOverlayStatus(`⚠ ${msg}`);
      return { ok: false, error: msg };
    }

    const analyzed = await apiReq('POST', '/api/ext/analyze-invoices', {
      companyId: cmd.companyId || null,
      activeTaxpayer: lst.activeTaxpayer || null,
      docType: (cmd.docType === 'both_and_edv') ? 'both' : (cmd.docType || 'both'),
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
      if (cmd._fromAutoSync) {
        const pTotal = Number(s.portalTotal || (lst.targets || []).length || 0);
        await syncReport({
          portal: 'vergi',
          steps: {
            vergi: targets.length > 0 ? `Qaimə: 0/${targets.length} (0%)` : `✓ Qaimə: aktual (${pTotal})`,
          },
          message: targets.length > 0
            ? `Vergi qaimələri analiz olundu: cəmi ${pTotal} qaimədən ${targets.length} yüklənir (${s.newCount || 0} yeni, ${s.changedCount || 0} yenilənən · ${s.unchangedCount || 0} aktual)`
            : `Vergi qaimələri yoxlanıldı: portalda cəmi ${pTotal} qaimə var — hamısı bazada aktualdır (0 yeni).`,
          progress: {
            portal: 'vergi',
            portalStepLabel: 'Vergi · Qaimələr',
            phase: targets.length > 0 ? 'fetching' : 'analyzed',
            current: targets.length > 0 ? 0 : pTotal,
            total: targets.length > 0 ? targets.length : pTotal,
            percent: targets.length > 0 ? 0 : 100,
            newCount: Number(s.newCount || 0),
            updatedCount: Number(s.changedCount || 0),
            unchangedCount: Number(s.unchangedCount || 0),
            portalTotalFound: pTotal,
            detailText: targets.length > 0
              ? `0 / ${targets.length} qaimə yüklənir (Cəmi portalda: ${pTotal})`
              : `Baza aktualdır (cəmi ${pTotal} qaimə)`,
          },
        });
      }
      let invResult = { ok: true, upToDate: true, summary: s };
      if (targets.length) {
        const res = await fetchAndSaveBatches(win, {
          companyId: s.companyId || cmd.companyId || null,
          activeTaxpayer: lst.activeTaxpayer || null,
          docType: (cmd.docType === 'both_and_edv') ? 'both' : (cmd.docType || 'both'),
          dateFrom: lst.dateFrom || null,
          dateTo: lst.dateTo || null,
          strictDateFilter: Boolean(lst.hasExplicitDates),
          targets,
          counts: lst.counts || {},
          portalTotal: Number(s.portalTotal || targets.length),
          expectedNewCount: Number(s.newCount || 0),
          expectedUpdCount: Number(s.changedCount || 0),
          skippedUnchanged: cmd.forceAll ? 0 : (s.unchangedCount || 0),
          _fromAutoSync: Boolean(cmd._fromAutoSync),
          excludedSummary: {
            deletedCount: s.deletedCount || 0,
            canceledCount: s.canceledCount || 0,
            excludedTotal: s.excludedTotal || 0,
            excludedByDir: s.excludedByDir || {},
          },
        });
        invResult = { ok: true, summary: s, dbStats: res?.dbStats || null };
      }
      if (cmd.docType === 'both_and_edv') {
        const edvRes = await runVergiEdvEvezlesme(win, { id: s.companyId || cmd.companyId || null }, cmd, localSyncGen)
          .catch((e) => ({ ok: false, error: e.message }));
        return { ...invResult, edvResult: edvRes };
      }
      return invResult;
    }
    return { ok: true, summary: s };
  }

  async function fetchAndSaveBatches(win, opts) {
    const targets = opts.targets || [];
    if (!targets.length) return { ok: true, dbStats: { read_count: 0, new_count: 0, updated_count: 0, unchanged_count: 0 } };
    const jobId = `job_${Date.now()}`;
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
      if (opts._fromAutoSync) {
        const done = Math.min(i + BATCH, targets.length);
        const pct = Math.round((done / targets.length) * 100);
        const stCur = lastRes?.dbStats;
        const nNew = stCur ? Number(stCur.new_count || 0) : Number(opts.expectedNewCount || 0);
        const nUpd = stCur ? Number(stCur.updated_count || 0) : Number(opts.expectedUpdCount || 0);
        const nUnch = Number(opts.skippedUnchanged || 0);
        const pTotal = Number(opts.portalTotal || targets.length);
        await syncReport({
          portal: 'vergi',
          steps: { vergi: `Qaimə: ${done}/${targets.length} (${pct}%)` },
          message: `Vergi qaimələri yüklənir: ${done} / ${targets.length} (${pct}%) · +${nNew} yeni, ${nUpd} yenilənən${nUnch ? ` · ${nUnch} aktual` : ''}`,
          progress: {
            portal: 'vergi',
            portalStepLabel: 'Vergi · Qaimələr yüklənir',
            phase: 'fetching',
            current: done,
            total: targets.length,
            percent: pct,
            newCount: nNew,
            updatedCount: nUpd,
            unchangedCount: nUnch,
            portalTotalFound: pTotal,
            detailText: `Yüklənən: ${done} / ${targets.length} qaimə (${pct}%) · Cəmi: ${pTotal}`,
          },
        });
      }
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
      if (opts._fromAutoSync) {
        const done = Math.min(i + BATCH, targets.length);
        const pct = Math.round((done / targets.length) * 100);
        const stCur = lastRes?.dbStats;
        const nNew = stCur ? Number(stCur.new_count || 0) : 0;
        const nUpd = stCur ? Number(stCur.updated_count || 0) : 0;
        const nUnch = Number(opts.skippedUnchanged || 0);
        const pTotal = Number(opts.portalTotal || targets.length);
        const secPrefix = opts.secLabel ? `ƏMAS (${opts.secIndex || 1}/${opts.secTotal || 3} · ${opts.secLabel})` : 'ƏMAS';
        await syncReport({
          portal: 'emas',
          steps: { emas: `${opts.secLabel || 'ƏMAS'}: ${done}/${targets.length} (${pct}%)` },
          message: `${secPrefix} yüklənir: ${done} / ${targets.length} (${pct}%) · +${nNew} yeni, ${nUpd} yenilənən`,
          progress: {
            portal: 'emas',
            portalStepLabel: secPrefix,
            phase: 'fetching',
            current: done,
            total: targets.length,
            percent: pct,
            newCount: nNew,
            updatedCount: nUpd,
            unchangedCount: nUnch,
            portalTotalFound: pTotal,
            detailText: `Yüklənən: ${done} / ${targets.length} sənəd (${pct}%)`,
          },
        });
      }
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
    const win = (cmd._targetWin && !cmd._targetWin.isDestroyed()) ? cmd._targetWin : await getPortalTabOrOpen(false);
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
          _fromAutoSync: Boolean(cmd._fromAutoSync),
          secLabel: cmd.secLabel || '',
          secIndex: Number(cmd.secIndex || 0),
          secTotal: Number(cmd.secTotal || 0),
        });
      }
    }
    const selector = cmd.selector || 'table';
    const maxPages = Math.max(1, Math.min(Number(cmd.maxPages || 25), 50));
    const bumpPageSizeFn = `() => {
      const sels = [...document.querySelectorAll('select')];
      for (const s of sels) {
        const opts = [...s.options].map((o) => ({ o, val: Number(String(o.value || o.textContent).replace(/\\D/g, '')) })).filter((x) => x.val >= 10 && x.val <= 200);
        if (opts.length >= 2 && opts.some((x) => x.val === 20 || x.val === 50 || x.val === 100)) {
          const best = opts.filter((x) => x.val <= 100).sort((a, b) => b.val - a.val)[0] || opts.sort((a, b) => b.val - a.val)[0];
          const curVal = Number(String(s.value || '').replace(/\\D/g, ''));
          if (best && best.val > curVal) {
            best.o.selected = true;
            s.value = best.o.value;
            s.dispatchEvent(new Event('input', { bubbles: true }));
            s.dispatchEvent(new Event('change', { bubbles: true }));
            return best.val;
          }
        }
      }
      return 0;
    }`;
    const extractFn = `async (sel, docTypeArg) => {
      const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
      const fold = (s) => clean(s).replace(/İ/g, 'i').toLowerCase().replace(/ə/g, 'e').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ğ/g, 'g').replace(/ş/g, 's').replace(/ç/g, 'c').replace(/ı/g, 'i').replace(/\\u0307/g, '');
      const cellTxt = (c) => clean(c.innerText || c.textContent);
      const isSummaryTbl = (t) => {
        if (docTypeArg !== 'vergi_evezlesen') return false;
        const hTxt = fold([...t.querySelectorAll('thead th, thead td')].map((h) => h.innerText).join(' '));
        return Boolean(hTxt && !/seriya|nomre|voen|tarix|qaime/.test(hTxt) && /umumi\\s*mebleg|edv\\s*mebleg|setir\\s*kodu/.test(hTxt));
      };
      let el = null;
      if (sel === 'table') {
        const visTables = [...document.querySelectorAll('table')].filter((t) => {
          const r = t.getBoundingClientRect();
          return r.width > 20 && r.height > 10;
        });
        const nonSummary = visTables.length > 1 ? visTables.filter((t) => !isSummaryTbl(t)) : visTables;
        const pool = nonSummary.length ? nonSummary : visTables;
        el = pool.sort((a, b) => b.querySelectorAll('tbody tr').length - a.querySelectorAll('tbody tr').length)[0] || document.querySelector(sel);
      } else {
        el = document.querySelector(sel);
      }
      if (!el) return null;

      const readSnapshot = (root) => {
        if (root.matches('table') || root.querySelector('table')) {
          const wrap = root.closest('.dx-datagrid, .ant-table, .vis-table, [class*="table-container"], [class*="grid"], .card-body') || root.parentElement;
          const siblingTables = wrap ? [...wrap.querySelectorAll('table')].filter((t) => {
            if (isSummaryTbl(t)) return false;
            const bCnt = t.querySelectorAll('tbody tr').length;
            return bCnt > 0 && Math.abs(bCnt - root.querySelectorAll('tbody tr').length) <= 1;
          }) : [];
          const tbls = siblingTables.length > 1 ? siblingTables : [root.matches('table') ? root : root.querySelector('table')];
          let headers = [];
          let rows = [];
          tbls.forEach((tbl, tIdx) => {
            const trs = [...tbl.querySelectorAll('tr')];
            let headTr = tbl.querySelector('thead tr');
            if (!headTr && wrap) {
              const sibHead = [...wrap.querySelectorAll('table thead tr')].find((ht) => ht.querySelectorAll('th').length >= 2);
              if (sibHead) headTr = sibHead;
            }
            if (!headTr) headTr = trs[0];
            const ths = headTr ? [...headTr.querySelectorAll('th,td')].map(cellTxt) : [];
            const bodyTrs = [...tbl.querySelectorAll('tbody tr')];
            const rList = (bodyTrs.length ? bodyTrs : trs.slice(1)).map((tr) => [...tr.querySelectorAll('td,th')].map(cellTxt));
            if (tIdx === 0) {
              headers = ths;
              rows = rList;
            } else if (rList.length === rows.length) {
              const dupPrefix = (ths[0] && headers[0] && ths[0] === headers[0]) ? 1 : 0;
              headers = headers.concat(ths.slice(dupPrefix));
              rows = rows.map((r, ri) => r.concat((rList[ri] || []).slice(dupPrefix)));
            }
          });
          rows = rows.filter((r) => r.some(Boolean) && !/^məlumat\\s*(tapılmadı|yoxdur)$/i.test(r.join(' ')));
          return { headers, rows };
        }
        const headers = [...root.querySelectorAll('[role="columnheader"]')].map(cellTxt);
        const rows = [];
        for (const rEl of root.querySelectorAll('[role="row"]')) {
          if (rEl.querySelector('[role="columnheader"]')) continue;
          const cells = [...rEl.querySelectorAll('[role="gridcell"], [role="cell"]')].map(cellTxt);
          if (cells.some(Boolean)) rows.push(cells);
        }
        return { headers, rows };
      };

      // Sweep horizontally if the container virtualizes/scrolls columns offscreen
      const scroller = [el, el.parentElement, el.closest('.table-responsive, .dx-scrollable-container, .ant-table-content, [style*="overflow"]')]
        .find((x) => x && x.scrollWidth > x.clientWidth + 24);
      let combined = readSnapshot(el);
      if (scroller && scroller.scrollWidth > scroller.clientWidth + 24) {
        const origLeft = scroller.scrollLeft;
        const maxLeft = scroller.scrollWidth - scroller.clientWidth;
        const mergedHeaders = [...combined.headers];
        const mergedRows = combined.rows.map((r) => [...r]);
        const steps = [Math.round(maxLeft * 0.35), Math.round(maxLeft * 0.7), maxLeft];
        for (const sx of steps) {
          scroller.scrollLeft = sx;
          await new Promise((res) => setTimeout(res, 65));
          const snap = readSnapshot(el);
          if (snap.rows.length === mergedRows.length && snap.headers.length) {
            const newIdx = [];
            snap.headers.forEach((h, hi) => {
              if (h && !mergedHeaders.includes(h)) {
                mergedHeaders.push(h);
                newIdx.push(hi);
              }
            });
            if (newIdx.length) {
              mergedRows.forEach((mr, ri) => {
                for (const hi of newIdx) mr.push(snap.rows[ri]?.[hi] ?? '');
              });
            }
          }
        }
        scroller.scrollLeft = origLeft;
        combined = { headers: mergedHeaders, rows: mergedRows };
      }

      const bodyTxt = String(document.body?.innerText || '');
      const syncMatch = bodyTxt.match(/son\\s*üzləşmə\\s*vaxtı[\\s:\\n]*(\\d{2}\\.\\d{2}\\.\\d{4}(?:\\s+\\d{2}:\\d{2}(?::\\d{2})?)?)/i);
      const syncDate = syncMatch ? syncMatch[1].trim() : '';
      return {
        headers: combined.headers,
        rows: combined.rows,
        syncDate,
        sig: combined.rows.slice(0, 3).map((r) => r.join('|')).join(';;'),
      };
    }`;
    const findClickNextFn = `() => {
      const isDisabled = (b) => !b || b.disabled || b.getAttribute('aria-disabled') === 'true'
        || /disabled|dx-state-disabled|ant-pagination-disabled|vis-pagination-disabled/i.test(b.className || '')
        || /disabled|ant-pagination-disabled|vis-pagination-disabled/i.test(b.parentElement?.className || '');
      const candidates = [
        ...document.querySelectorAll('button.next, [aria-label*="next" i], [aria-label*="növbəti" i], [title*="next" i], [title*="növbəti" i], .ant-pagination-next button, .ant-pagination-next, .vis-pagination-next button, .vis-pagination-next, .dx-next-button, li.next a, li.next button'),
        ...document.querySelectorAll('button, a, [role="button"]'),
      ];
      for (const b of candidates) {
        const st = getComputedStyle(b);
        if (st.display === 'none' || st.visibility === 'hidden') continue;
        const label = ((b.innerText || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('title') || '')).trim();
        const isSelMatch = b.matches('button.next, [aria-label*="next" i], [aria-label*="növbəti" i], [title*="next" i], [title*="növbəti" i], .ant-pagination-next, .ant-pagination-next button, .vis-pagination-next, .vis-pagination-next button, .dx-next-button, li.next a, li.next button');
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
    const tryBumpAndExtract = async (frame) => {
      if (cmd.maxPageSize !== false) {
        const bumped = await frame.executeJavaScript(`(${bumpPageSizeFn})()`).catch(() => 0);
        if (bumped > 0) await new Promise((r) => setTimeout(r, 800));
      }
      return await frame.executeJavaScript(`(${extractFn})(${JSON.stringify(selector)}, ${JSON.stringify(cmd.docType || '')})`);
    };
    if (!Number.isNaN(prefIdx) && frames[prefIdx]) {
      try {
        const r = await tryBumpAndExtract(frames[prefIdx]);
        if (r?.rows?.length || (cmd.allowEmpty && r?.headers?.length)) { targetFrame = frames[prefIdx]; firstRes = r; }
      } catch (_) {}
    }
    if (!targetFrame) {
      for (const f of frames) {
        try {
          const r = await tryBumpAndExtract(f);
          if (r?.rows?.length || (cmd.allowEmpty && r?.headers?.length)) { targetFrame = f; firstRes = r; break; }
        } catch (_) {}
      }
    }
    if (!targetFrame || !firstRes) {
      await apiReq('POST', '/api/ext/error', { message: `Cədvəl tapılmadı və ya boşdur (${selector}).` }).catch(() => {});
      return { ok: false, error: `Cədvəl tapılmadı və ya boşdur (${selector}).` };
    }

    let headers = firstRes.headers || [];
    const allRows = [...firstRes.rows];
    let pagesRead = 1;
    let lastSig = firstRes.sig || '';
    const syncDate = firstRes.syncDate || '';
    if (cmd.autoPaginate !== false && allRows.length > 0) {
      for (let p = 1; p < maxPages; p++) {
        await setOverlayStatus(`Səhifə ${p + 1} yoxlanılır...`);
        if (cmd._fromAutoSync) {
          const pKey = cmd.portal || 'isb';
          await syncReport({
            portal: pKey,
            steps: { [pKey]: `Səhifə ${p + 1} (${allRows.length} sətir)...` },
            message: `${cmd.stepTitle || pKey.toUpperCase()}: Səhifə ${p + 1} oxunur · indiyədək ${allRows.length} sətir...`,
            progress: {
              portal: pKey,
              portalStepLabel: cmd.stepTitle || pKey.toUpperCase(),
              phase: 'extracting',
              current: allRows.length,
              total: 0,
              percent: null,
              portalTotalFound: allRows.length,
              detailText: `Səhifə ${p + 1} oxunur · ${allRows.length} sətir toplandı`,
            },
          });
        }
        const clicked = await targetFrame.executeJavaScript(`(${findClickNextFn})()`).catch(() => false);
        if (!clicked) break;
        let nextRes = null;
        for (let w = 0; w < 6; w++) {
          await new Promise((r) => setTimeout(r, 350));
          nextRes = await targetFrame.executeJavaScript(`(${extractFn})(${JSON.stringify(selector)}, ${JSON.stringify(cmd.docType || '')})`).catch(() => null);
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
    if (cmd.docType === 'vergi_evezlesen' && /\/eportal\/invoice\b/i.test(win.webContents.getURL() || '') && !/declaration|appendix-1/i.test(win.webContents.getURL() || '')) {
      return { ok: false, error: 'Əvəzləşmə qaimələri Gələn qaimələr səhifəsindən yox, ƏDV bəyannaməsinin Əlavə 1 hissəsindən oxunmalıdır.' };
    }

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
    const extRes = await apiReq('POST', '/api/ext/extract-result', {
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
      meta: { syncDate, ...(cmd.meta && typeof cmd.meta === 'object' ? cmd.meta : {}) },
      saveToDb: Boolean(cmd.saveToDb),
    }).catch((e) => ({ ok: false, error: e.message }));
    return {
      ok: Boolean(extRes?.ok !== false),
      empty: allRows.length === 0,
      rowCount: allRows.length,
      pagesRead,
      dbStats: extRes?.data?.dbStats || null,
    };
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

  let activeSyncQueueMeta = null;

  async function syncReport(patch) {
    let payload = patch;
    if (activeSyncQueueMeta && patch && typeof patch === 'object' && patch.progress && typeof patch.progress === 'object') {
      payload = {
        ...patch,
        progress: {
          companyIndex: activeSyncQueueMeta.companyIndex,
          companyTotal: activeSyncQueueMeta.companyTotal,
          ...patch.progress,
        },
      };
    }
    return apiReq('POST', '/api/ext/sync-state', payload).catch(() => null);
  }

  let localSyncGen = 0;
  let activeServerSyncGen = 0;
  let activeRunPromise = null;

  async function pullSyncControl(expectedLocalGen = localSyncGen) {
    const ctrl = await apiReq('GET', '/api/ext/sync-control').catch(() => null);
    if (ctrl && expectedLocalGen === localSyncGen && typeof ctrl.desiredVisible === 'boolean' && ctrl.desiredVisible !== currentVisible) {
      setVisible(ctrl.desiredVisible);
    }
    if (ctrl && expectedLocalGen !== localSyncGen) {
      return { ...(ctrl || {}), abort: true, superseded: true };
    }
    if (ctrl && activeServerSyncGen && ctrl.syncGen && ctrl.syncGen !== activeServerSyncGen) {
      return { ...ctrl, abort: true, superseded: true };
    }
    return ctrl;
  }

  async function sleepInterruptible(ms, expectedLocalGen = localSyncGen) {
    const step = 250;
    let left = ms;
    while (left > 0 && !stopped && expectedLocalGen === localSyncGen) {
      const ctrl = await pullSyncControl(expectedLocalGen);
      if (ctrl?.abort || expectedLocalGen !== localSyncGen) return false;
      const chunk = Math.min(step, left);
      await new Promise((r) => setTimeout(r, chunk));
      left -= chunk;
    }
    return !stopped && expectedLocalGen === localSyncGen;
  }

  async function loadAndWait(win, targetUrl, timeoutMs = 10000) {
    if (!win || win.isDestroyed()) return false;
    await new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(t);
        win.webContents.removeListener('did-finish-load', onFinish);
        win.webContents.removeListener('did-fail-load', onFail);
        win.webContents.removeListener('did-stop-loading', onStop);
        resolve();
      };
      const onFinish = () => done();
      const onStop = () => setTimeout(done, 250);
      const onFail = (_e, errCode) => {
        if (errCode !== -3) done();
      };
      const t = setTimeout(done, timeoutMs);
      win.webContents.once('did-finish-load', onFinish);
      win.webContents.on('did-fail-load', onFail);
      win.webContents.on('did-stop-loading', onStop);
      win.loadURL(targetUrl).catch(() => done());
    });
    return sleepInterruptible(600);
  }

  async function waitInFlightLoad(win, timeoutMs = 9000) {
    if (!win || win.isDestroyed()) return true;
    if (!win.webContents.isLoading()) return true;
    await new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(t);
        win.webContents.removeListener('did-finish-load', done);
        win.webContents.removeListener('did-stop-loading', done);
        resolve();
      };
      const t = setTimeout(done, timeoutMs);
      win.webContents.once('did-finish-load', done);
      win.webContents.once('did-stop-loading', () => setTimeout(done, 250));
    });
    return sleepInterruptible(450);
  }

  /**
   * Vergi (e-Taxes) ƏDV Əvəzləşmə (Bəyannamə Əlavə 1) avtomatlaşdırması:
   * Bəyannamələr -> Əlavə dəyər vergisi -> Göndərilən bəyannamələr ->
   * Seçilmiş dövr üzrə mütləq sonuncu (Cari / Dəqiqləşdirilmiş / Kameral) bəyannamə ->
   * Əlavə 1 (Əvəzləşdirmə üçün elektron qaimələr) -> Excel yüklə və bazaya yaz.
   */
  async function runVergiEdvEvezlesme(win, comp, opts = {}, expectedGen = localSyncGen) {
    const periodOpt = parsePeriodChoice(opts);
    const isPreviewOnly = Boolean(opts.previewOnly);
    const reportEdv = async (stepTxt, logLine) => {
      if (opts._fromAutoSync) {
        await syncReport({
          portal: 'vergi',
          ...(stepTxt ? { steps: { vergi: stepTxt }, message: `${comp?.name ? comp.name + ' · ' : ''}Vergi ƏDV: ${stepTxt}` } : {}),
          ...(logLine ? { logLine } : {}),
          progress: {
            portal: 'vergi',
            portalStepLabel: 'Vergi · ƏDV Əvəzləşmə (Əlavə 1)',
            phase: 'edv',
            detailText: logLine || stepTxt || 'ƏDV bəyannamələri yoxlanılır...',
          },
        });
      } else if (stepTxt) {
        await setOverlayStatus(stepTxt);
      }
    };

    const failEdv = async (msg) => {
      if (!opts._fromAutoSync) {
        await apiReq('POST', '/api/ext/error', { message: msg }).catch(() => {});
        await setOverlayStatus(`⚠ ${msg}`);
      }
      return { ok: false, error: msg, mode: 'edv_evezlesme' };
    };

    try {
      await reportEdv(
        periodOpt.year ? `ƏDV Əvəzləşmə (${periodOpt.azLabel})...` : 'ƏDV Əvəzləşmə (Bəyannamələr)...',
        `Vergi ƏDV: Bəyannamələr → Əlavə dəyər vergisi açılır (${periodOpt.azTextLabel})...`
      );

      // Step 0: Detect if we are already on Əlavə 1 OR on ƏDV Declarations list (NEVER mistake /eportal/invoice for Əlavə 1!)
      const detectEdvState = async () => {
        const frames = getAllLiveFrames(win);
        for (const item of frames) {
          const st = await item.frame.executeJavaScript(`(() => {
            const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '').replace(/\\s+/g, ' ').trim();
            const vis = (el) => { if (!el) return false; const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0; };
            const curPath = (location.pathname || '').toLowerCase();
            if (/\\/eportal\\/invoice\\b/.test(curPath)) {
              return { onElave1View: false, hasElave1Tab: false, hasSentDeclCue: false };
            }
            const bodyTxt = foldAz(document.body?.innerText || '');
            const urlIsElave1 = /appendix-1|elave-?1|əlavə-?1/i.test(location.href || '');
            const visExcelBtn = [...document.querySelectorAll('button, a, [role="button"], input[type="button"], input[type="submit"]')].find((b) => {
              if (!vis(b) || b.closest('#__pmFloatingBar')) return false;
              const m = foldAz((b.innerText || b.value || '') + ' ' + (b.title || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.className || '') + ' ' + (b.getAttribute('href') || ''));
              const hasIcon = Boolean(b.querySelector('.fa-file-excel, .fa-file-excel-o, [class*="file-excel"], [data-icon*="excel"]'));
              return hasIcon || /excel|\\bxlsx\\b|\\bxls\\b|excelə\\s*(ixrac|yüklə)|excele\\s*yukle|^ixrac$/.test(m);
            });
            const hasElave1Table = [...document.querySelectorAll('table, [role="grid"], .ant-table')].some((tbl) => {
              if (!vis(tbl)) return false;
              const hTxt = foldAz([...tbl.querySelectorAll('th, [role="columnheader"]')].map((x) => x.innerText || x.textContent || '').join(' '));
              return (/sətir\\s*kod|qaimənin\\s*seriyas|ödənilmiş\\s*ədv|mal\\s*göndər|əvəzləş/.test(hTxt) || urlIsElave1)
                && !/bəyannamə|kameral|dəqiqləş|imzalanma\\s*tarixi|əməliyyatlar/.test(hTxt);
            });
            const hasElave1Heading = [...document.querySelectorAll('h1, h2, h3, h4, h5, caption, .card-title, .panel-title')].some((el) => {
              if (!vis(el) || el.closest('#__pmFloatingBar, button, a, [role="tab"]')) return false;
              return /əvəzləşdirmə\\s*üçün\\s*(elektron\\s*)?qaimə/.test(foldAz(el.innerText || ''));
            });
            const onElave1View = Boolean(urlIsElave1 || hasElave1Table || (hasElave1Heading && Boolean(visExcelBtn || document.querySelector('table'))));
            const hasElave1Tab = [...document.querySelectorAll('a, button, [role="tab"], li, div, span')].some((el) => {
              if (!vis(el) || el.closest('#__pmFloatingBar')) return false;
              const t = foldAz(el.innerText || '');
              return t.length <= 120 && (/əlavə\\s*1[\\s:\\-–]*əvəzləş|əvəzləşdirmə\\s*üçün\\s*(elektron\\s*)?qaimə/.test(t) || /^əlavə\\s*№?\\s*1$/.test(t));
            });
            const hasSentDeclCue = (/declaration|bəyannamə/i.test(curPath) || /göndəril(ən|miş)\\s*bəyannamə|təqdim\\s*(edilmiş|olunmuş)\\s*bəyannamə|hesabat\\s*dövrü|dəqiqləşdirilmiş|kameral/.test(bodyTxt))
              && !/e-qaimə-faktura|imzalanma\\s*tarixi/.test(bodyTxt)
              && Boolean(document.querySelector('table, [role="grid"], .ant-table, .dx-datagrid, [data-decl-row]'));
            return { onElave1View, hasElave1Tab, hasSentDeclCue };
          })()`).catch(() => null);
          if (st && (st.onElave1View || st.hasElave1Tab || st.hasSentDeclCue)) {
            return { ...st, win: item.win, frame: item.frame, frameIndex: item.frameIndex };
          }
        }
        return { onElave1View: false, hasElave1Tab: false, hasSentDeclCue: false };
      };

      let curState = await detectEdvState();
      if (!curState.onElave1View && !curState.hasElave1Tab && !curState.hasSentDeclCue) {
        await dismissPortalModals(win, expectedGen);

        // Step 1A: Click "Əlavə dəyər vergisi" directly if visible, else click "Bəyannamələr" first
        const clickNavTarget = async (mode) => {
          const frames = getAllLiveFrames(win);
          for (const item of frames) {
            const clicked = await item.frame.executeJavaScript(`((m) => {
              const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '').replace(/\\s+/g, ' ').trim();
              const vis = (el) => { if (!el) return false; const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0; };
              // Expand collapsed sidebar toggle if menu text isn't visible yet
              const toggler = document.querySelector('.ant-layout-sider-trigger, [class*="sider-trigger"], [aria-label*="menu" i], .navbar-toggler, [data-testid*="menu-toggle"]');
              if (toggler && vis(toggler) && !window.__pmVergiMenuExpanded) {
                const aside = toggler.closest('aside, nav, [class*="sider"]');
                if (aside && aside.getBoundingClientRect().width < 110) {
                  window.__pmVergiMenuExpanded = true;
                  toggler.click();
                }
              }
              const allCands = [...document.querySelectorAll('a, button, li, [role="menuitem"], [role="button"], .ant-menu-item, .ant-menu-submenu-title, .card, div, span')]
                .filter((el) => vis(el) && !el.closest('#__pmFloatingBar'));
              const matchOne = (rx, excludeRx = null) => allCands
                .filter((el) => {
                  const t = foldAz(el.innerText || '');
                  if (!t || t.length > 95) return false;
                  if (excludeRx && excludeRx.test(t)) return false;
                  return rx.test(t);
                })
                .sort((a, b) => (a.children?.length || 0) - (b.children?.length || 0) || (a.innerText || '').length - (b.innerText || '').length)[0];

              let target = null;
              if (m === 'edv') {
                target = matchOne(/^əlavə\\s*dəyər\\s*vergisi(?:\\s*bəyannaməsi)?$|^ədv\\s*bəyannaməsi?$|^əlavə\\s*dəyər\\s*vergisi\\b|^ədv$/i, /depozit|qaytar|idxal|gömrük|əvəzləşdirmə\\s*üçün/);
              } else {
                target = matchOne(/^bəyannamələr$/i) || matchOne(/bəyannamə(?:lər)?(?:\\s*və\\s*hesabat)?/i, /gömrük|ygb|yeni\\s*bəyannamə|əlavə\\s*dəyər|dəqiqləş|kameral|göndəril/);
              }
              if (!target) return null;
              const clickable = target.closest('a, button, [role="menuitem"], [role="button"], li, .ant-menu-submenu-title') || target;
              clickable.scrollIntoView({ block: 'center', inline: 'center' });
              const br = clickable.getBoundingClientRect();
              try { clickable.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true })); } catch (_) {}
              clickable.click();
              return { clicked: true, text: (clickable.innerText || '').trim().slice(0, 70), isMainWin: window === window.top, point: { x: Math.round(br.left + br.width * 0.5), y: Math.round(br.top + br.height * 0.5) } };
            })(${JSON.stringify(mode)})`).catch(() => null);
            if (clicked?.clicked) return { ...clicked, win: item.win };
          }
          return null;
        };

        const edvDirect = await clickNavTarget('edv');
        if (!edvDirect) {
          const declNav = await clickNavTarget('beyanname');
          if (declNav) {
            await waitInFlightLoad(win, 8000);
            await sleepInterruptible(850, expectedGen);
            if (!(await detectEdvState()).hasSentDeclCue) {
              const edvStep = await clickNavTarget('edv');
              if (!edvStep && declNav.point && declNav.isMainWin) {
                await hwClickPoint(declNav.win, declNav.point, expectedGen);
                await waitInFlightLoad(win, 8000);
                await sleepInterruptible(850, expectedGen);
                await clickNavTarget('edv');
              }
            }
          }
        }
        await waitInFlightLoad(win, 10000);
        await sleepInterruptible(900, expectedGen);
        await dismissPortalModals(win, expectedGen);
      }

      // Step 2: Switch to "Göndərilən / Göndərilmiş" declarations tab, bump page size, apply period filter
      curState = await detectEdvState();
      if (!curState.onElave1View && !curState.hasElave1Tab) {
        const prepFrames = getAllLiveFrames(win);
        for (const item of prepFrames) {
          const prepRes = await item.frame.executeJavaScript(`((pOpt) => {
            const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '').replace(/\\s+/g, ' ').trim();
            const vis = (el) => { if (!el) return false; const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0; };
            let switchedSent = false;
            const sentTab = [...document.querySelectorAll('a, button, [role="tab"], li, label, .nav-link, .ant-tabs-tab')]
              .filter((el) => vis(el) && !el.closest('#__pmFloatingBar, table tbody'))
              .find((el) => {
                const t = foldAz(el.innerText || '');
                return /^(göndərilən|göndərilmiş|təqdim\\s*(edilmiş|olunmuş))(\\s*bəyannamələr)?$/.test(t)
                  || /göndəril(ən|miş)\\s*bəyannamə/.test(t);
              });
            if (sentTab && !sentTab.classList.contains('active') && sentTab.getAttribute('aria-selected') !== 'true') {
              sentTab.scrollIntoView({ block: 'center', inline: 'center' });
              sentTab.click();
              switchedSent = true;
            }
            // Also check status <select> if present
            for (const sel of document.querySelectorAll('select')) {
              if (!vis(sel)) continue;
              const optSent = [...sel.options].find((o) => /göndəril|təqdim\\s*edil|qəbul\\s*edil/.test(foldAz(o.textContent)));
              if (optSent && !optSent.selected) {
                optSent.selected = true;
                sel.value = optSent.value;
                sel.dispatchEvent(new Event('input', { bubbles: true }));
                sel.dispatchEvent(new Event('change', { bubbles: true }));
                switchedSent = true;
              }
            }
            // Apply Period (Year / Month / Period input) filter if user explicitly chose a period
            let appliedFilter = false;
            if (pOpt && pOpt.year) {
              const yrStr = String(pOpt.year);
              const moNum = Number(pOpt.month || 0);
              const moPad = moNum ? String(moNum).padStart(2, '0') : '';
              const moNames = ['','yanvar','fevral','mart','aprel','may','iyun','iyul','avqust','sentyabr','oktyabr','noyabr','dekabr'];
              for (const sel of document.querySelectorAll('select')) {
                if (!vis(sel)) continue;
                const optsTxt = [...sel.options].map((o) => foldAz(o.textContent));
                if (optsTxt.some((t) => t === yrStr) && optsTxt.some((t) => /^20\\d\\d$/.test(t))) {
                  const o = [...sel.options].find((x) => foldAz(x.textContent) === yrStr || x.value === yrStr);
                  if (o && !o.selected) {
                    o.selected = true; sel.value = o.value;
                    sel.dispatchEvent(new Event('input', { bubbles: true }));
                    sel.dispatchEvent(new Event('change', { bubbles: true }));
                    appliedFilter = true;
                  }
                } else if (moNum && optsTxt.some((t) => t.includes('yanvar') || t.includes('noyabr'))) {
                  const o = [...sel.options].find((x) => {
                    const ft = foldAz(x.textContent);
                    return Number(x.value) === moNum || ft.includes(moNames[moNum]) || ft === moPad;
                  });
                  if (o && !o.selected) {
                    o.selected = true; sel.value = o.value;
                    sel.dispatchEvent(new Event('input', { bubbles: true }));
                    sel.dispatchEvent(new Event('change', { bubbles: true }));
                    appliedFilter = true;
                  }
                }
              }
              for (const inp of document.querySelectorAll('input')) {
                if (!vis(inp)) continue;
                const hint = foldAz((inp.placeholder || '') + ' ' + (inp.name || '') + ' ' + (inp.id || '') + ' ' + (inp.closest('label, .form-group, .ant-form-item')?.innerText || ''));
                if (/dövr|hesabat\\s*dövr|period/.test(hint) && moPad) {
                  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
                  const targetVal = inp.type === 'month' ? (yrStr + '-' + moPad) : (moPad + '.' + yrStr);
                  if (setter) setter.call(inp, targetVal); else inp.value = targetVal;
                  inp.dispatchEvent(new Event('input', { bubbles: true }));
                  inp.dispatchEvent(new Event('change', { bubbles: true }));
                  appliedFilter = true;
                }
              }
              if (appliedFilter) {
                const searchBtn = [...document.querySelectorAll('button, input[type="submit"], a')]
                  .filter(vis)
                  .find((b) => /^(axtar|axtarış|göstər|tətbiq\\s*et|filtr)$/i.test(foldAz(b.innerText || b.value || '')));
                if (searchBtn) searchBtn.click();
              }
            }
            // Bump page size to reduce "az görünə bilər" truncation
            let bumped = 0;
            for (const s of document.querySelectorAll('select')) {
              if (!vis(s)) continue;
              const nums = [...s.options].map((o) => ({ o, v: Number(String(o.value || o.textContent).replace(/\\D/g, '')) })).filter((x) => x.v >= 10 && x.v <= 200);
              if (nums.length >= 2 && nums.some((x) => x.v === 20 || x.v === 50 || x.v === 100)) {
                const best = nums.filter((x) => x.v <= 100).sort((a, b) => b.v - a.v)[0];
                const cur = Number(String(s.value || '').replace(/\\D/g, ''));
                if (best && best.v > cur) {
                  best.o.selected = true; s.value = best.o.value;
                  s.dispatchEvent(new Event('change', { bubbles: true }));
                  bumped = best.v;
                }
              }
            }
            return { switchedSent, appliedFilter, bumped };
          })(${JSON.stringify(periodOpt)})`).catch(() => null);
          if (prepRes && (prepRes.switchedSent || prepRes.appliedFilter || prepRes.bumped)) {
            await sleepInterruptible(950, expectedGen);
            break;
          }
        }
      }

      // Re-check if already inside Əlavə 1 directly
      curState = await detectEdvState();
      let chosenDeclInfo = null;

      // Step 3: Scan declarations across pages (1..12) to find matching period + ABSOLUTE LATEST (Kameral / Dəqiqləşdirilmiş / Cari)
      if (!curState.onElave1View && !curState.hasElave1Tab) {
        const scanScript = `((pOpt, pageNum) => {
          const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '').replace(/\\s+/g, ' ').trim();
          const vis = (el) => { if (!el) return false; const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0; };
          const monthsRx = [
            null, /yanvar|\\bjan\\b/, /fevral|\\bfeb\\b/, /mart|\\bmar\\b/, /aprel|\\bapr\\b/, /\\bmay\\b/, /iyun|\\bjun\\b/,
            /iyul|\\bjul\\b/, /avqust|\\baug\\b/, /sentyabr|\\bsep\\b/, /oktyabr|\\boct\\b/, /noyabr|\\bnov\\b/, /dekabr|\\bdec\\b/,
          ];
          const parsePeriodFromStr = (str) => {
            const f = foldAz(str);
            // Match MM.YYYY / MM/YYYY / MM-YYYY
            let m = f.match(/(?:^|\\D)(0?[1-9]|1[0-2])[.\\/-](20\\d{2})(?:\\D|$)/);
            if (m) return { year: Number(m[2]), month: Number(m[1]), label: String(Number(m[1])).padStart(2, '0') + '.' + m[2], span: m[0] };
            // Match YYYY-MM / YYYY.MM
            m = f.match(/(?:^|\\D)(20\\d{2})[.\\/-](0?[1-9]|1[0-2])(?:\\D|$)/);
            if (m) return { year: Number(m[1]), month: Number(m[2]), label: String(Number(m[2])).padStart(2, '0') + '.' + m[1], span: m[0] };
            // Match "01.11.2026 - 30.11.2026"
            m = f.match(/(\\d{2})\\.(\\d{2})\\.(20\\d{2})\\s*[-–—]\\s*\\d{2}\\.\\d{2}\\.\\d{4}/);
            if (m) return { year: Number(m[3]), month: Number(m[2]), label: m[2] + '.' + m[3], span: m[0] };
            // Match MonthName + Year (either order)
            const yMatch = f.match(/\\b(20\\d{2})\\b/);
            if (yMatch) {
              for (let mi = 1; mi <= 12; mi++) {
                if (monthsRx[mi].test(f)) {
                  const mm = String(mi).padStart(2, '0');
                  return { year: Number(yMatch[1]), month: mi, label: mm + '.' + yMatch[1], span: f };
                }
              }
            }
            return null;
          };
          const parseSubmitTs = (str) => {
            let best = 0;
            let bestStr = '';
            const rxList = [
              /(\\d{2})[.\\/-](\\d{2})[.\\/-](20\\d{2})(?:\\s+(\\d{2}):(\\d{2})(?::(\\d{2}))?)?/g,
              /(20\\d{2})-(\\d{2})-(\\d{2})(?:[T\\s]+(\\d{2}):(\\d{2})(?::(\\d{2}))?)?/g,
            ];
            for (let ri = 0; ri < rxList.length; ri++) {
              let m;
              while ((m = rxList[ri].exec(str)) !== null) {
                const y = ri === 0 ? Number(m[3]) : Number(m[1]);
                const mo = Number(m[2]);
                const d = ri === 0 ? Number(m[1]) : Number(m[3]);
                const hh = Number(m[4] || 0);
                const mm = Number(m[5] || 0);
                const ss = Number(m[6] || 0);
                const ts = new Date(y, mo - 1, d, hh, mm, ss).getTime();
                if (Number.isFinite(ts) && ts > best) { best = ts; bestStr = m[0]; }
              }
            }
            return { ts: best, str: bestStr };
          };

          const candidates = [];
          const containerSel = 'table, [role="grid"], .ant-table, .dx-datagrid';
          const containers = [...document.querySelectorAll(containerSel)].filter((c) => {
            if (!vis(c) || c.closest('#__pmFloatingBar')) return false;
            const innerTbl = c.querySelector('table');
            if (innerTbl && innerTbl !== c && !c.matches('table')) return false;
            return true;
          });

          for (let ci = 0; ci < containers.length; ci++) {
            const box = containers[ci];
            const ths = [...box.querySelectorAll('thead th, [role="columnheader"]')].map((x) => foldAz(x.innerText || x.textContent || ''));
            const periodColIdx = ths.findIndex((h) => /dövr|hesabat\\s*dövr|period/.test(h));
            const dateColIdx = ths.findIndex((h) => /^(?!.*dövr).*(tarix|təqdim|göndəril|qəbul|vaxt)/.test(h));
            const typeColIdx = ths.findIndex((h) => /növ|tip|xarakter|versiya/.test(h));
            const statusColIdx = ths.findIndex((h) => /status|vəziyyət|holat/.test(h));
            const docColIdx = ths.findIndex((h) => /nömr|qeydiyyat|sənəd|id\\b/.test(h));

            const trs = box.matches('table')
              ? [...box.querySelectorAll('tbody tr')].filter((tr) => tr.querySelectorAll('td').length >= 2)
              : [...box.querySelectorAll('[role="row"]')].filter((r) => !r.querySelector('[role="columnheader"]') && r.querySelectorAll('[role="gridcell"], [role="cell"]').length >= 2);
            const rowOrderTs = [];

            trs.forEach((tr, rIdx) => {
              const cells = [...tr.querySelectorAll('td, [role="gridcell"], [role="cell"]')];
              const cellTexts = cells.map((td) => (td.innerText || td.textContent || '').replace(/\\s+/g, ' ').trim());
              const fullTxt = cellTexts.join(' ');
              const fRow = foldAz(fullTxt);
              if (!fullTxt || /məlumat\\s*(tapılmadı|yoxdur)/.test(fRow)) return;

              let per = periodColIdx >= 0 && cellTexts[periodColIdx] ? parsePeriodFromStr(cellTexts[periodColIdx]) : null;
              let usedCellForPer = per ? periodColIdx : -1;
              if (!per) {
                for (let k = 0; k < cellTexts.length; k++) {
                  const pTry = parsePeriodFromStr(cellTexts[k]);
                  if (pTry) { per = pTry; usedCellForPer = k; break; }
                }
              }

              const dateScanTexts = [];
              if (dateColIdx >= 0 && cellTexts[dateColIdx]) dateScanTexts.push(cellTexts[dateColIdx]);
              cellTexts.forEach((ct, k) => { if (k !== usedCellForPer) dateScanTexts.push(ct); });
              const submitInfo = parseSubmitTs(dateScanTexts.join(' | '));
              rowOrderTs.push(submitInfo.ts);

              const typeText = foldAz((typeColIdx >= 0 ? cellTexts[typeColIdx] : '') + ' ' + fullTxt);
              const statusText = foldAz(statusColIdx >= 0 ? cellTexts[statusColIdx] : fRow);
              const isExcluded = /\\bləğv|silinm|qaralama|imtina/.test(statusText);

              let declTypeLabel = 'Cari';
              let typeRank = 1;
              if (/kameral/.test(typeText)) { declTypeLabel = 'Kameral'; typeRank = 3; }
              else if (/dəqiqləş|deqiqles|əlavə\\s*bəyannamə|təkrar/.test(typeText)) { declTypeLabel = 'Dəqiqləşdirilmiş'; typeRank = 2; }

              const docNoRaw = (docColIdx >= 0 && cellTexts[docColIdx]) ? cellTexts[docColIdx] : (cellTexts.find((x) => /^[A-Z0-9\\/-]{5,}$/i.test(x.trim())) || ('row_' + (rIdx + 1)));
              const docNums = String(docNoRaw).match(/\\d+/g) || [];
              const docSeq = docNums.length ? Number(docNums[docNums.length - 1]) : 0;

              // Check likely declaration relevance
              const isDeclLike = Boolean(per || /kameral|dəqiqləş|cari|ədv|bəyannamə|göndəril|təqdim|qəbul/.test(fRow));
              if (!isDeclLike) return;

              tr.setAttribute('data-pm-edv-cand', String(ci) + ':' + String(rIdx));
              candidates.push({
                candId: String(ci) + ':' + String(rIdx),
                pageNum,
                rowIndex: rIdx,
                year: per ? per.year : 0,
                month: per ? per.month : 0,
                periodLabel: per ? per.label : '',
                submitTs: submitInfo.ts,
                submitDateStr: submitInfo.str,
                declTypeLabel,
                typeRank,
                isExcluded,
                docNo: docNoRaw,
                docSeq,
              });
            });
          }

          // Check pagination Next button presence
          const nextBtn = [...document.querySelectorAll('button.next, [aria-label*="next" i], [aria-label*="növbəti" i], .ant-pagination-next button, .ant-pagination-next, li.next a, button, a')]
            .find((b) => vis(b) && !b.closest('#__pmFloatingBar') && (
              b.matches('button.next, .ant-pagination-next button, .ant-pagination-next, li.next a, [aria-label*="next" i], [aria-label*="növbəti" i]')
              || /^(>|›|»|növbəti|next)$/i.test(foldAz(b.innerText || ''))
            ));
          const hasNext = Boolean(nextBtn && !nextBtn.disabled && nextBtn.getAttribute('aria-disabled') !== 'true' && !/disabled/i.test((nextBtn.className || '') + ' ' + (nextBtn.parentElement?.className || '')));
          return { candidates, hasNext };
        })(${JSON.stringify(periodOpt)}, __PAGE_NUM__)`;

        const collectFromCurrentPage = async (pageNum) => {
          const allFrames = getAllLiveFrames(win);
          const merged = [];
          let anyNextFrame = null;
          for (const item of allFrames) {
            const res = await item.frame.executeJavaScript(scanScript.replace('__PAGE_NUM__', String(pageNum))).catch(() => null);
            if (res?.candidates?.length) {
              res.candidates.forEach((c) => merged.push({ ...c, win: item.win, frame: item.frame, frameIndex: item.frameIndex }));
            }
            if (res?.hasNext && !anyNextFrame) anyNextFrame = item;
          }
          return { rows: merged, nextFrameItem: anyNextFrame };
        };

        // Wait up to 8s for declarations list to finish loading before scanning
        let p1 = { rows: [], nextFrameItem: null };
        const tListWait = Date.now();
        while (Date.now() - tListWait < 8000 && !stopped && expectedGen === localSyncGen) {
          p1 = await collectFromCurrentPage(1);
          if (p1.rows.length > 0) break;
          await sleepInterruptible(450, expectedGen);
        }

        const allCollected = [...p1.rows];
        const filterValid = (arr) => {
          const nonExcl = arr.filter((r) => !r.isExcluded);
          const base = nonExcl.length ? nonExcl : arr;
          if (periodOpt.year && periodOpt.month) {
            return base.filter((r) => r.year === periodOpt.year && r.month === periodOpt.month);
          }
          if (periodOpt.year) {
            return base.filter((r) => r.year === periodOpt.year);
          }
          return base;
        };

        // Paginate across up to 12 pages if requested period wasn't found yet OR to ensure no newer revision for target period sits on next page
        let nextItem = p1.nextFrameItem;
        let curPage = 1;
        while (nextItem && curPage < 12 && !stopped && expectedGen === localSyncGen) {
          const curMatches = filterValid(allCollected);
          if (!periodOpt.year && curPage >= 2 && curMatches.length > 0) break;
          if (periodOpt.year && curMatches.length > 0 && curPage >= 2) {
            // Check one extra page only if same period could spill over page boundary
            const lastPageMatches = curMatches.filter((m) => m.pageNum === curPage);
            if (!lastPageMatches.length) break;
          }
          const clickedNext = await nextItem.frame.executeJavaScript(`(() => {
            const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '').trim();
            const vis = (el) => { if (!el) return false; const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0; };
            const nb = [...document.querySelectorAll('button.next, [aria-label*="next" i], [aria-label*="növbəti" i], .ant-pagination-next button, .ant-pagination-next, li.next a, button, a')]
              .find((b) => vis(b) && !b.closest('#__pmFloatingBar') && (
                b.matches('button.next, .ant-pagination-next button, .ant-pagination-next, li.next a, [aria-label*="next" i], [aria-label*="növbəti" i]')
                || /^(>|›|»|növbəti|next)$/i.test(foldAz(b.innerText || ''))
              ));
            if (!nb || nb.disabled || nb.getAttribute('aria-disabled') === 'true') return false;
            nb.click();
            return true;
          })()`).catch(() => false);
          if (!clickedNext) break;
          curPage++;
          await sleepInterruptible(850, expectedGen);
          const nextPageRes = await collectFromCurrentPage(curPage);
          if (!nextPageRes.rows.length) break;
          allCollected.push(...nextPageRes.rows);
          nextItem = nextPageRes.nextFrameItem;
        }

        const matchedPool = filterValid(allCollected);
        if (!matchedPool.length) {
          const msg = periodOpt.year
            ? `Seçilmiş dövr (${periodOpt.azLabel}) üzrə göndərilmiş ƏDV bəyannaməsi tapılmadı.`
            : 'Əlavə dəyər vergisi (ƏDV) göndərilmiş bəyannamələri tapılmadı.';
          return failEdv(msg);
        }

        // Determine target reporting period within matchedPool (latest year*100+month)
        const withPer = matchedPool.filter((r) => r.year > 0);
        let periodPool = matchedPool;
        if (withPer.length) {
          const maxYm = Math.max(...withPer.map((r) => r.year * 100 + r.month));
          periodPool = withPer.filter((r) => (r.year * 100 + r.month) === maxYm);
        }

        // Within that chosen period, ALWAYS pick the ABSOLUTE LATEST declaration (Kameral / Dəqiqləşdirilmiş / Cari)
        periodPool.sort((a, b) => {
          if (b.submitTs !== a.submitTs) return b.submitTs - a.submitTs;
          if (b.docSeq !== a.docSeq) return b.docSeq - a.docSeq;
          if (b.typeRank !== a.typeRank) return b.typeRank - a.typeRank;
          return a.rowIndex - b.rowIndex;
        });
        const bestDecl = periodPool[0];
        chosenDeclInfo = {
          periodLabel: bestDecl.periodLabel || periodOpt.azLabel,
          declTypeLabel: bestDecl.declTypeLabel || '',
          submitDateStr: bestDecl.submitDateStr || '',
          docNo: bestDecl.docNo || '',
        };

        await reportEdv(
          `Bəyannamə: ${chosenDeclInfo.periodLabel || 'Sonuncu'} · ${chosenDeclInfo.declTypeLabel}`,
          `Vergi ƏDV: ${chosenDeclInfo.periodLabel || 'Sonuncu'} dövrünün sonuncu bəyannaməsi (${chosenDeclInfo.declTypeLabel}${chosenDeclInfo.submitDateStr ? ' · ' + chosenDeclInfo.submitDateStr : ''}) seçildi.`
        );

        if (isPreviewOnly) {
          const analyzed = await apiReq('POST', '/api/ext/analyze-portal', {
            portal: 'vergi',
            url: win.webContents.getURL(),
            title: win.webContents.getTitle(),
            companyId: opts.companyId || comp.id || null,
            activeTaxpayer: null,
            edvPreview: chosenDeclInfo,
            tables: [],
          });
          const msg = `Hazırdır: ${chosenDeclInfo.periodLabel || 'Sonuncu'} · ${chosenDeclInfo.declTypeLabel} (${chosenDeclInfo.submitDateStr || chosenDeclInfo.docNo})`;
          await setOverlayStatus(msg);
          return {
            ok: true,
            mode: 'edv_evezlesme',
            summary: {
              ...(analyzed?.summary || {}),
              mode: 'edv_evezlesme',
              edvPeriod: chosenDeclInfo.periodLabel,
              declType: chosenDeclInfo.declTypeLabel,
              declDate: chosenDeclInfo.submitDateStr,
              declNo: chosenDeclInfo.docNo,
              bannerText: msg,
            },
          };
        }

        // Navigate back to bestDecl.pageNum if pagination moved past it
        if (curPage !== bestDecl.pageNum) {
          const directPageOk = await bestDecl.frame.executeJavaScript(`((targetP) => {
            const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '').trim();
            const vis = (el) => { if (!el) return false; const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0; };
            const pBtn = [...document.querySelectorAll('.ant-pagination-item, .pagination a, .pagination button, button, a')]
              .find((b) => vis(b) && foldAz(b.innerText || '') === String(targetP));
            if (pBtn) { pBtn.click(); return true; }
            return false;
          })(${Number(bestDecl.pageNum)})`).catch(() => false);
          if (directPageOk) {
            await sleepInterruptible(850, expectedGen);
          } else {
            let navCur = curPage;
            const dirPrev = bestDecl.pageNum < curPage;
            let guard = 0;
            while (navCur !== bestDecl.pageNum && guard < 12) {
              guard++;
              const moved = await bestDecl.frame.executeJavaScript(`((goPrev) => {
                const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '').trim();
                const vis = (el) => { if (!el) return false; const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0; };
                const selRx = goPrev ? /^(<|‹|«|əvvəlki|prev)$/i : /^(>|›|»|növbəti|next)$/i;
                const clsSel = goPrev ? 'button.prev, .ant-pagination-prev button, .ant-pagination-prev, li.prev a, [aria-label*="prev" i], [aria-label*="əvvəl" i]' : 'button.next, .ant-pagination-next button, .ant-pagination-next, li.next a, [aria-label*="next" i], [aria-label*="növbəti" i]';
                const nb = [...document.querySelectorAll(clsSel + ', button, a')].find((b) => vis(b) && !b.closest('#__pmFloatingBar') && (b.matches(clsSel) || selRx.test(foldAz(b.innerText || ''))));
                if (!nb || nb.disabled || nb.getAttribute('aria-disabled') === 'true') return false;
                nb.click();
                return true;
              })(${Boolean(dirPrev)})`).catch(() => false);
              if (!moved) break;
              navCur += dirPrev ? -1 : 1;
              await sleepInterruptible(750, expectedGen);
            }
          }
          // Re-run scan once to mark data-pm-edv-cand on target page
          await collectFromCurrentPage(bestDecl.pageNum);
        }

        // Click to open the chosen declaration row (verifying docNo/period match first!)
        const openClickInfo = await bestDecl.frame.executeJavaScript(`((cid, expDocNo, expPer) => {
          const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '').replace(/\\s+/g, ' ').trim();
          const vis = (el) => { if (!el) return false; const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0; };
          const allMarked = [...document.querySelectorAll('[data-pm-edv-cand]')];
          let tr = allMarked.find((r) => (!expDocNo || (r.innerText || '').includes(expDocNo)) && (!expPer || (r.innerText || '').includes(expPer)))
            || document.querySelector('[data-pm-edv-cand="' + cid + '"]');
          if (!tr) return null;
          tr.scrollIntoView({ block: 'center', inline: 'center' });
          const actBtn = [...tr.querySelectorAll('a, button, [role="button"], .fa-eye, [class*="eye"], [title*="bax" i], [title*="aç" i]')]
            .map((x) => x.closest('a, button, [role="button"]') || x)
            .find((b) => vis(b) && !/sil|ləğv|çap|pdf/.test(foldAz((b.innerText || '') + ' ' + (b.title || '') + ' ' + (b.getAttribute('aria-label') || ''))));
          const tgt = actBtn || tr.querySelector('a, button') || tr;
          const r = tgt.getBoundingClientRect();
          tgt.click();
          try { tr.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); } catch (_) {}
          return { clicked: true, isMainWin: window === window.top, point: { x: Math.round(r.left + r.width * 0.5), y: Math.round(r.top + r.height * 0.5) } };
        })(${JSON.stringify(bestDecl.candId)}, ${JSON.stringify(bestDecl.docNo || '')}, ${JSON.stringify(bestDecl.periodLabel || '')})`).catch(() => null);

        if (openClickInfo?.clicked) {
          await waitInFlightLoad(win, 9000);
          await sleepInterruptible(950, expectedGen);
          const afterOpen = await detectEdvState();
          if (!afterOpen.onElave1View && !afterOpen.hasElave1Tab && openClickInfo.point && openClickInfo.isMainWin) {
            await hwClickPoint(bestDecl.win, openClickInfo.point, expectedGen);
            await waitInFlightLoad(win, 8000);
            await sleepInterruptible(950, expectedGen);
          }
        }
      } else if (isPreviewOnly) {
        const msg = `ƏDV səhifəsi hazırdır (${periodOpt.azTextLabel})`;
        await setOverlayStatus(msg);
        return {
          ok: true,
          mode: 'edv_evezlesme',
          summary: {
            mode: 'edv_evezlesme',
            edvPeriod: periodOpt.azLabel || 'Aktiv səhifə',
            declType: 'Açıq bəyannamə',
            bannerText: msg,
          },
        };
      }

      // Step 4: Find and open "Əlavə 1" / "Əvəzləşdirmə üçün elektron qaimələr"
      let elave1Ready = false;
      const tElaveWait = Date.now();
      while (Date.now() - tElaveWait < 12000 && !stopped && expectedGen === localSyncGen) {
        curState = await detectEdvState();
        if (curState.onElave1View) { elave1Ready = true; break; }
        const frames = getAllLiveFrames(win);
        let clickedElave1 = null;
        for (const item of frames) {
          clickedElave1 = await item.frame.executeJavaScript(`(() => {
            const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '').replace(/\\s+/g, ' ').trim();
            const vis = (el) => { if (!el) return false; const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0; };
            const all = [...document.querySelectorAll('a, button, [role="tab"], li, option, [role="menuitem"], .ant-tabs-tab, .nav-link, div, span')]
              .filter((el) => vis(el) && !el.closest('#__pmFloatingBar'));
            let cand = all
              .filter((el) => {
                const t = foldAz(el.innerText || '');
                return t && t.length <= 130 && /əlavə\\s*1[\\s:\\-–—]*əvəzləş|əvəzləşdirmə\\s*üçün\\s*(elektron\\s*)?qaimə/.test(t);
              })
              .sort((a, b) => (a.children?.length || 0) - (b.children?.length || 0) || (a.innerText || '').length - (b.innerText || '').length)[0];
            if (!cand) {
              cand = all
                .filter((el) => {
                  const t = foldAz(el.innerText || '');
                  return t && t.length <= 45 && /^əlavə\\s*№?\\s*1\\b/.test(t);
                })
                .sort((a, b) => (a.children?.length || 0) - (b.children?.length || 0))[0];
            }
            if (!cand) return null;
            const tgt = cand.closest('a, button, [role="tab"], li, [role="menuitem"]') || cand;
            tgt.scrollIntoView({ block: 'center', inline: 'center' });
            const r = tgt.getBoundingClientRect();
            tgt.click();
            return { clicked: true, isMainWin: window === window.top, point: { x: Math.round(r.left + r.width * 0.5), y: Math.round(r.top + r.height * 0.5) } };
          })()`).catch(() => null);
          if (clickedElave1?.clicked) {
            clickedElave1.win = item.win;
            break;
          }
        }
        if (clickedElave1?.clicked) {
          await reportEdv('Əlavə 1 açılır...', 'Vergi ƏDV: «Əlavə 1 · Əvəzləşdirmə üçün elektron qaimələr» açılır...');
          await waitInFlightLoad(clickedElave1.win || win, 8000);
          await sleepInterruptible(850, expectedGen);
          const checkE1 = await detectEdvState();
          if (checkE1.onElave1View) { elave1Ready = true; break; }
          if (clickedElave1.point && clickedElave1.isMainWin) {
            await hwClickPoint(clickedElave1.win || win, clickedElave1.point, expectedGen);
            await waitInFlightLoad(clickedElave1.win || win, 7000);
            await sleepInterruptible(750, expectedGen);
          }
          if ((await detectEdvState()).onElave1View) { elave1Ready = true; break; }
        }
        if (!(await sleepInterruptible(450, expectedGen))) break;
      }

      if (!elave1Ready && !(await detectEdvState()).onElave1View) {
        return failEdv('«Əlavə 1 · Əvəzləşdirmə üçün elektron qaimələr» səhifəsi açılmadı.');
      }

      // Step 5: Locate & click Excel download button on Əlavə 1, download & parse Excel -> save to vergi_evezlesen
      await reportEdv('Əlavə 1 Excel yüklənir...', 'Vergi ƏDV: «Əlavə 1» Excel faylı endirilir...');
      const framesForExcel = getAllLiveFrames(win);
      let excelBtnTarget = null;
      const tExWait = Date.now();
      while (Date.now() - tExWait < 8000 && !stopped && expectedGen === localSyncGen) {
        for (const item of getAllLiveFrames(win)) {
          const btn = await item.frame.executeJavaScript(`(() => {
            const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '').replace(/\\s+/g, ' ').trim();
            const vis = (el) => { if (!el) return false; const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 12 && r.height > 12; };
            const mark = (b, reason) => {
              b.setAttribute('data-pm-excel-dl', '1');
              const r = b.getBoundingClientRect();
              return { found: true, reason, attrSel: '[data-pm-excel-dl="1"]', point: { x: Math.round(r.left + r.width * 0.5), y: Math.round(r.top + r.height * 0.5) } };
            };
            const allBtns = [...document.querySelectorAll('button, a, [role="button"], input[type="button"], input[type="submit"]')]
              .filter((b) => vis(b) && !b.closest('#__pmFloatingBar'));
            const direct = allBtns.find((b) => {
              const meta = foldAz((b.innerText || b.value || '') + ' ' + (b.title || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.className || '') + ' ' + (b.id || '') + ' ' + (b.getAttribute('href') || ''));
              const hasExcelIcon = Boolean(b.querySelector('.fa-file-excel, .fa-file-excel-o, [class*="file-excel"], [data-icon*="excel"]'));
              return hasExcelIcon || /excel|\\bxlsx\\b|\\bxls\\b|excelə\\s*(ixrac|yüklə)|excele\\s*yukle/.test(meta);
            });
            if (direct) return mark(direct, 'excel_attr');
            const exportBtn = allBtns.find((b) => {
              const t = foldAz((b.innerText || b.value || '') + ' ' + (b.title || '') + ' ' + (b.getAttribute('aria-label') || ''));
              return /^(ixrac|yüklə|end[iı]r|export|excel)$/i.test(t) || /\\b(ixrac|export)\\b/.test(t);
            });
            if (exportBtn) return mark(exportBtn, 'export_label');
            const greenBtn = allBtns.find((b) => {
              const t = foldAz(b.innerText || '');
              if (t.length > 22) return false;
              const bg = getComputedStyle(b).backgroundColor || '';
              const m = bg.match(/rgb\\w*\\(\\s*(\\d+)\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)/i);
              return m && Number(m[2]) > Number(m[1]) + 28 && Number(m[2]) > Number(m[3]) + 22 && Boolean(b.querySelector('svg, i, img') || /excel|ixrac|yüklə/.test(t));
            });
            if (greenBtn) return mark(greenBtn, 'green_btn');
            return null;
          })()`).catch(() => null);
          if (btn?.found) {
            excelBtnTarget = { ...item, ...btn };
            break;
          }
        }
        if (excelBtnTarget) break;
        await sleepInterruptible(450, expectedGen);
      }

      let dlTempPath = '';
      if (excelBtnTarget) {
        const dlRes = await downloadPortalExcel(win, excelBtnTarget.win, excelBtnTarget.frame, excelBtnTarget, expectedGen, 'vergi_edv');
        dlTempPath = dlRes.completedPath || dlRes.dlTempPath || '';
        if (dlRes.completedPath && fs.existsSync(dlRes.completedPath)) {
          const parsed = await parseDownloadedExcelFile(dlRes.completedPath, 'vergi_evezlesen');
          if (!parsed.binaryXls && parsed.headers.length >= 2) {
            const edvMeta = {
              edvPeriod: chosenDeclInfo?.periodLabel || periodOpt.azLabel || '',
              declType: chosenDeclInfo?.declTypeLabel || '',
              declDate: chosenDeclInfo?.submitDateStr || '',
              declNo: chosenDeclInfo?.docNo || '',
              replaceEdvPeriod: Boolean(chosenDeclInfo?.periodLabel || periodOpt.azLabel),
              fromPortalExcel: true,
            };
            const saveRes = await apiReq('POST', '/api/ext/extract-result', {
              companyId: opts.companyId || comp.id,
              portal: 'vergi',
              docType: 'vergi_evezlesen',
              headers: parsed.headers,
              rows: parsed.rows,
              pagesRead: 1,
              saveToDb: true,
              meta: edvMeta,
            });
            if (saveRes?.ok) {
              const dbStats = saveRes.data?.dbStats || {};
              const periodShow = edvMeta.edvPeriod || 'sonuncu';
              const msg = parsed.rows.length > 0
                ? `Əvəzləşmə (${periodShow}): ${parsed.rows.length} qaimə (+${dbStats.new_count || 0} yeni, ${dbStats.updated_count || 0} yenilənən)`
                : `Əvəzləşmə (${periodShow}): 0 qaimə`;
              await reportEdv(msg, `Vergi ƏDV: ${msg}${edvMeta.declType ? ' [' + edvMeta.declType + ']' : ''}`);
              if (!opts._fromAutoSync) await setOverlayStatus(`✓ ${msg}`);
              return {
                ok: true,
                mode: 'edv_evezlesme',
                empty: parsed.rows.length === 0,
                rowCount: parsed.rows.length,
                edvPeriod: edvMeta.edvPeriod,
                declType: edvMeta.declType,
                dbStats,
              };
            }
          }
        }
      }
      // Step 5 Fallback: Only extract DOM table if we genuinely are on Əlavə 1 (NEVER scrape /eportal/invoice!)
      if (elave1Ready || (await detectEdvState()).onElave1View) {
        for (const item of framesForExcel.length ? framesForExcel : getAllLiveFrames(win)) {
          const tblSel = await item.frame.executeJavaScript(`(() => {
            if (/\\/eportal\\/invoice\\b/i.test(location.pathname || '')) return '';
            const tbl = [...document.querySelectorAll('table, [role="grid"], .ant-table, .dx-datagrid')].find((t) => t.querySelectorAll('tbody tr, [role="row"]').length > 0);
            if (!tbl) return '';
            return tbl.id ? '#' + CSS.escape(tbl.id) : 'table';
          })()`).catch(() => '');
          if (tblSel && !item.isChildWin) {
            const exRes = await runExtract({
              companyId: opts.companyId || comp.id,
              portal: 'vergi',
              docType: 'vergi_evezlesen',
              frameIndex: item.frameIndex,
              selector: tblSel,
              maxPages: 40,
              autoPaginate: true,
              allowEmpty: true,
              saveToDb: true,
            }).catch(() => null);
            if (exRes?.ok) {
              return { ok: true, mode: 'edv_evezlesme', empty: exRes.empty, rowCount: exRes.rowCount, dbStats: exRes.dbStats, edvPeriod: chosenDeclInfo?.periodLabel || periodOpt.azLabel || '' };
            }
          }
        }
      }

      return failEdv('Əlavə 1 Excel faylı endirilmədi və cədvəl oxunmadı.');
    } finally {
      closeChildPopups();
      try {
        if (typeof dlTempPath === 'string' && dlTempPath && fs.existsSync(dlTempPath)) fs.unlinkSync(dlTempPath);
      } catch (_) {}
    }
  }

  function buildProbeAndFillAsanScript(cred, portalKey, targetVoen, allowFill, allowPreloginLogout = false, targetCompanyName = '', preferManualPick = false) {
    return `((cfg) => {
      const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '');
      const rawTxt = String(document.body?.innerText || '').trim();
      const txt = foldAz(rawTxt);
      const vis = (el) => {
        if (!el) return false;
        const st = getComputedStyle(el);
        if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const visStrict = (el) => {
        if (!vis(el)) return false;
        let cur = el;
        for (let d = 0; cur && cur.nodeType === 1 && cur !== document.documentElement && d < 14; d++, cur = cur.parentElement) {
          const cs = getComputedStyle(cur);
          if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
          const cr = cur.getBoundingClientRect();
          if ((cs.overflow === 'hidden' || cs.overflowY === 'hidden' || cs.overflowX === 'hidden') && (cr.height <= 4 || cr.width <= 4)) return false;
          if (cs.maxHeight === '0px' && cr.height <= 4) return false;
        }
        const r = el.getBoundingClientRect();
        return r.right > 2 && r.bottom > 2 && r.left < (window.innerWidth - 2);
      };
      const cleanMenuLabel = (s) => foldAz(s).replace(/[<>‹›«»⇄→←↓↑•·]+/g, ' ').replace(/\\s+/g, ' ').trim();
      const extractPin1Code = () => {
        const isWaitingScreen = /yoxlama\\s*kodu|təsdiq\\s*kodu|təsdiqləmə\\s*kodu|verification\\s*code|təhlükəsizlik\\s*kodu|pin1|sorğunu\\s*təsdiqlə/.test(txt);
        const explicitEls = [...document.querySelectorAll('.four-digit-info, [class*="four-digit"], [class*="verification-code"], [class*="verify-code"], [class*="check-code"], [class*="pin-code"], [data-testid*="code"]')].filter(vis);
        for (const el of explicitEls) {
          const t = String(el.innerText || '').trim();
          const m = t.match(/\\b(\\d{4})\\b/);
          if (m && !/çağrı|mərkəz|call\\s*center/i.test(t)) return m[1];
        }
        if (isWaitingScreen) {
          const standalone = [...document.querySelectorAll('div, span, p, strong, b, h1, h2, h3, h4, td, label')]
            .filter((el) => {
              if (!vis(el) || el.closest('#__pmFloatingBar, footer, [class*="footer"], [class*="copyright"]')) return false;
              const t = String(el.innerText || '').trim();
              if (!/^\\d{4}$/.test(t)) return false;
              const parentTxt = foldAz(el.parentElement?.innerText || '');
              if (t === '1847' && /çağrı\\s*mərkəz/.test(parentTxt)) return false;
              return true;
            })
            .map((el) => ({
              t: String(el.innerText || '').trim(),
              fs: parseFloat(getComputedStyle(el).fontSize || '0') || 0,
              ch: el.childElementCount || 0,
            }))
            .sort((a, b) => {
              const ay = /^(?:19\\d{2}|20[0-3]\\d)$/.test(a.t) ? 1 : 0;
              const by = /^(?:19\\d{2}|20[0-3]\\d)$/.test(b.t) ? 1 : 0;
              return (ay - by) || (b.fs - a.fs) || (a.ch - b.ch);
            });
          if (standalone.length) return standalone[0].t;
        }
        const sanitizedTxt = txt
          .replace(/["'«»]?asan\\s*imza["'«»]?\\s*[-–—]?\\s*1847\\s*çağrı\\s*mərkəz[^.\\n]*/g, ' ')
          .replace(/1847\\s*çağrı\\s*mərkəz[^.\\n]*/g, ' ')
          .replace(/\\s+/g, ' ');
        const ctxMatch = sanitizedTxt.match(/(?:yoxlama\\s*kodu|təsdiq\\s*kodu|təsdiqləmə\\s*kodu|verification\\s*code|təhlükəsizlik\\s*kodu|pin1\\s*kodu)(?:(?!(?:yoxlama\\s*kodu|təsdiq\\s*kodu|çağrı))[\\s\\S]){0,65}?\\b([0-9]{4})\\b/);
        if (ctxMatch) return ctxMatch[1];
        if (isWaitingScreen) {
          const sanitizedRaw = rawTxt
            .replace(/["'«»]?Asan\\s*İmza["'«»]?\\s*[-–—]?\\s*1847\\s*Çağrı\\s*Mərkəz[^.\\n]*/gi, ' ')
            .replace(/\\+?994[\\s\\-()]*\\d{2}[\\s\\-()]*\\d{3}[\\s\\-()]*\\d{2}[\\s\\-()]*\\d{2}/g, ' ');
          const cand = (sanitizedRaw.match(/\\b\\d{4}\\b/g) || []).find((n) => {
            if (/^(19[0-9]{2}|20[0-3][0-9])$/.test(n)) return false;
            if (n === '1847' && /çağrı\\s*mərkəz/i.test(rawTxt)) return false;
            return true;
          });
          if (cand) return cand;
        }
        return '';
      };
      const findLogoutControl = () => {
        const direct = [...document.querySelectorAll('a[href*="logout" i], button[class*="logout" i], [data-action*="logout" i], a, button, [role="button"], li, span')].filter(vis);
        return direct.find((el) => {
          if (el.closest('#__pmFloatingBar')) return false;
          const href = String(el.getAttribute('href') || '');
          const title = foldAz(el.getAttribute('title') || el.getAttribute('aria-label') || '');
          const t = foldAz(el.innerText || el.value || '');
          if (t.length > 40) return false;
          return /^ç[iı]x[iı]ş$|^ç[iı]x[iı]ş\\s*et$|^hesabdan\\s*ç[iı]x$|^logout$|^sign\\s*out$/.test(t)
            || /logout|signout/i.test(href)
            || /^ç[iı]x[iı]ş$/.test(title);
        }) || null;
      };
      const clickLogoutAndReset = () => {
        const lb = findLogoutControl();
        if (lb) {
          try {
            const clickEl = lb.closest('a, button, [role="button"], li') || lb;
            clickEl.click();
          } catch (_) {}
        }
        try { localStorage.removeItem('aztax-jwt'); } catch (_) {}
        try { sessionStorage.clear(); } catch (_) {}
        return { state: 'logging_out_existing', foundLogoutBtn: Boolean(lb) };
      };

      // Ignore invisible reCAPTCHA badge/anchor (used on e-social.gov.az public landing)
      const isInteractiveCaptcha = (el) => {
        if (!vis(el)) return false;
        const src = String(el.getAttribute('src') || '').toLowerCase();
        if (src.includes('size=invisible') || src.includes('recaptcha/api2/anchor')) return false;
        if (el.closest('.grecaptcha-badge')) return false;
        return true;
      };
      const captchaEl = [...document.querySelectorAll('iframe[src*="recaptcha/api2/bframe"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], .g-recaptcha, [id*="captcha" i]:not([type="hidden"]), img[src*="captcha" i]')].find(isInteractiveCaptcha);
      if (captchaEl) return { state: 'captcha' };

      const host = location.hostname.toLowerCase();
      const isAuthHost = /mygovid\\.gov\\.az|digital\\.login\\.gov\\.az|asanlogin\\.my\\.gov\\.az|imza\\.e-social\\.gov\\.az/i.test(host);

      if (txt.length < 600 && /503\\s*service\\s*unavailable|no\\s*server\\s*is\\s*available|502\\s*bad\\s*gateway|504\\s*gateway\\s*time-?out/.test(txt)) {
        return { state: 'auth_error', error: 'Portal serveri müvəqqəti əlçatan deyil (503/502 xətası).' };
      }

      const setNativeValQuick = (el, val) => {
        el.focus();
        if (el._valueTracker) el._valueTracker.setValue('__pm_reset__');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        if (setter) setter.call(el, val);
        else el.value = val;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Enter' }));
      };

      if (!isAuthHost && cfg.portalKey === 'vergi' && (host.includes('e-taxes.gov.az') || host === '127.0.0.1')) {
        const extractVergiChoices = () => {
          const isSingleChoiceNode = (el) => {
            if (!vis(el) || el.closest('#__pmFloatingBar')) return false;
            const t = String(el.innerText || '').trim();
            if (!t || t.length > 260) return false;
            if (/şəxsi kabinetə daxil olmaq|vergi ödəyicisini seç|axtarış/i.test(foldAz(t))) return false;
            const voens = [...new Set((t.match(/\\b\\d{10}\\b/g) || []))];
            const hasFin = /\\bf[iİı]n\\b/i.test(foldAz(t)) && /\\b[A-Z0-9]{7}\\b/i.test(t);
            return voens.length === 1 || (voens.length === 0 && hasFin);
          };
          const rawCerts = [...document.querySelectorAll('.certificate, .ant-list-item, .vis-list-item, .vis-card, [class*="certificate"], [class*="taxpayer"], [class*="cert-card"]')].filter(isSingleChoiceNode);
          let nodes = rawCerts.filter((el) => !rawCerts.some((child) => child !== el && el.contains(child)));
          if (!nodes.length) {
            const raw = [...document.querySelectorAll('a, button, tr, li, [role="option"], [role="button"], .ant-card, .card, div')].filter(isSingleChoiceNode);
            nodes = raw.filter((el) => !raw.some((child) => child !== el && el.contains(child) && (child.innerText || '').trim().length >= (el.innerText || '').trim().length * 0.75));
          }
          const byVoen = new Map();
          const finItems = [];
          for (const el of nodes) {
            const rawText = String(el.innerText || '').replace(/\\r/g, '').trim();
            if (!rawText || /şəxsi kabinetə daxil olmaq|vergi ödəyicisini seç|axtarış/i.test(foldAz(rawText))) continue;
            const lines = rawText.split(/\\n+/).map((s) => s.replace(/\\s+/g, ' ').trim()).filter(Boolean);
            const voenM = rawText.match(/\\b(\\d{10})\\b/);
            const allowed = !el.classList.contains('not-allowed') && !/giriş icazəsi yoxdur/.test(foldAz(rawText));
            if (voenM) {
              const v = voenM[1];
              if (byVoen.has(v)) continue;
              const nameLines = lines.filter((l) => !new RegExp('^\\\\s*(?:v[oö]en)?\\\\s*[:#-]?\\\\s*' + v + '\\\\s*$', 'i').test(foldAz(l)) && !/giriş icazəsi yoxdur/i.test(foldAz(l)) && !/^(?:seç|sec|sech|daxil ol|aktiv|hüquqi şəxs|huquqi sexs|fiziki şəxs|fiziki sexs|vöen|voen)$/i.test(foldAz(l)));
              let name = nameLines[0] || lines.find((l) => !l.includes(v)) || rawText.replace(v, '').trim();
              name = name.replace(/^v[oö]en\\s*[:№#-]?\\s*\\d{10}\\s*[-–/|:]*\\s*/i, '').replace(/\\s*[-–/|:]?\\s*v[oö]en\\s*[:№#-]?\\s*\\d{10}$/i, '').trim();
              byVoen.set(v, {
                voen: v,
                name: (name || ('VÖEN ' + v)).slice(0, 140),
                allowed,
                reason: allowed ? '' : 'Giriş icazəsi yoxdur',
                el,
              });
            } else if (/\\bf[iİı]n\\b/i.test(foldAz(rawText))) {
              const finM = rawText.match(/\\b([A-Z0-9]{7})\\b/i);
              if (finM) finItems.push({ fin: finM[1].toUpperCase(), name: lines[0] || finM[1], allowed, el });
            }
          }
          return { voenItems: [...byVoen.values()], finItems };
        };

        const certNodes = [...document.querySelectorAll('.certificate, .ant-list-item')].filter(vis);
        const hasPickerHeading = /təmsil etdiyiniz|vergi ödəyicisini seç|ödəyicisini seçin|profil seç/.test(txt);
        if (hasPickerHeading || certNodes.length > 0) {
          const voen = String(cfg.targetVoen || '').replace(/\\D/g, '').trim();
          if (document.querySelector('.ant-spin-spinning') || (voen && window.__pmPickedVoenKey === voen && Date.now() - (window.__pmPickedVoenAt || 0) < 6000) || (window.__pmPickedAutoCertAt && Date.now() - window.__pmPickedAutoCertAt < 6000)) {
            return { state: 'selecting_company', voen };
          }
          const { voenItems, finItems } = extractVergiChoices();
          const serializeChoices = () => voenItems.slice(0, 120).map(({ voen: v, name, allowed, reason }) => ({ voen: v, name, allowed, reason }));
          if (!voen) {
            const allowedVoen = voenItems.filter((x) => x.allowed);
            if (!cfg.preferManualPick && allowedVoen.length === 1 && finItems.length === 0) {
              window.__pmPickedAutoCertAt = Date.now();
              allowedVoen[0].el.click();
              return { state: 'selecting_company', voen: allowedVoen[0].voen };
            }
            if (!cfg.preferManualPick && allowedVoen.length === 1 && voenItems.length === 1) {
              window.__pmPickedAutoCertAt = Date.now();
              allowedVoen[0].el.click();
              return { state: 'selecting_company', voen: allowedVoen[0].voen };
            }
            if (voenItems.length === 0 && finItems.length > 0) {
              return { state: 'auth_error', error: 'Bu ASAN İmza hesabında VÖEN-li vergi ödəyicisi tapılmadı (yalnız FİN profili mövcuddur).' };
            }
            return { state: 'need_company_pick', multiChoice: voenItems.length > 1 || cfg.preferManualPick, choices: serializeChoices() };
          }
          const exactParsed = voenItems.find((x) => x.voen === voen) || null;
          const candPool = certNodes.length
            ? certNodes
            : [...document.querySelectorAll('button, a, tr, [role="option"], [role="button"], .card, li, div')].filter(vis);
          const isVoenCard = (el) => {
            const t = foldAz(el.innerText || '');
            if (!voen || !t.includes(voen)) return false;
            if (/\\bfin\\b/.test(t) && !/\\bvöen\\b|\\bvoen\\b/.test(t)) return false;
            return true;
          };
          const matches = candPool
            .filter(isVoenCard)
            .sort((a, b) => {
              const aCert = a.classList.contains('certificate') || a.classList.contains('ant-list-item') ? 0 : 1;
              const bCert = b.classList.contains('certificate') || b.classList.contains('ant-list-item') ? 0 : 1;
              if (aCert !== bCert) return aCert - bCert;
              if (a !== b && a.contains(b)) return 1;
              if (a !== b && b.contains(a)) return -1;
              return (a.innerText || '').trim().length - (b.innerText || '').trim().length;
            });
          const pick = exactParsed?.el || matches[0] || null;
          if (pick) {
            if ((exactParsed && !exactParsed.allowed) || pick.classList.contains('not-allowed') || /giriş icazəsi yoxdur/.test(foldAz(pick.innerText || ''))) {
              return { state: 'auth_error', error: 'VÖEN ' + voen + ' üçün Vergi şəxsi kabinetinə giriş icazəsi yoxdur.' };
            }
            window.__pmPickedVoenKey = voen;
            window.__pmPickedVoenAt = Date.now();
            pick.click();
            const innerClick = pick.querySelector('a, button, [role="button"]');
            if (innerClick && innerClick !== pick) {
              try { innerClick.click(); } catch (_) {}
            }
            return { state: 'selecting_company', voen };
          }
          const searchInp = [...document.querySelectorAll('input')].find((el) => vis(el) && /axtar|search/.test(foldAz(el.placeholder || '')));
          if (voen && searchInp && window.__pmVoenSearched !== voen) {
            window.__pmVoenSearched = voen;
            setNativeValQuick(searchInp, voen);
            return { state: 'searching_voen', voen };
          }
          return { state: 'need_company_pick', choices: serializeChoices() };
        }

        const jwt = localStorage.getItem('aztax-jwt') || '';
        const onLoginPath = /\\/eportal\\/login/i.test(location.pathname);
        if (!onLoginPath && !document.querySelector('#loginPageSignInButton')) {
          if (cfg.allowPreloginLogout && (jwt || findLogoutControl())) {
            return clickLogoutAndReset();
          }
          if (jwt) return { state: 'authenticated' };
        }
      }

      if (!isAuthHost && cfg.portalKey === 'emas' && (host.includes('e-social.gov.az') || host.includes('sosial.gov.az') || host === '127.0.0.1')) {
        const hasMagus = typeof window.magus?.callApi === 'function' || Boolean(document.querySelector('#documentListTable, .magus-sidebar'));
        const isEroomApp = host.includes('eroom') && !document.querySelector('a.login-button');
        const hesabCandidates = [...document.querySelectorAll('button, a, li, div, span, [role="button"], [tabindex]')]
          .filter((el) => visStrict(el) && !el.closest('#__pmFloatingBar') && /^hesab[ıi]\\s*dəyiş$/.test(cleanMenuLabel(el.innerText || '')))
          .sort((a, b) => {
            const aLeft = a.getBoundingClientRect().left < 460 ? 0 : 1;
            const bLeft = b.getBoundingClientRect().left < 460 ? 0 : 1;
            if (aLeft !== bLeft) return aLeft - bLeft;
            const aAct = (/^(A|BUTTON)$/.test(a.tagName) || a.getAttribute('role') === 'button') ? 0 : 1;
            const bAct = (/^(A|BUTTON)$/.test(b.tagName) || b.getAttribute('role') === 'button') ? 0 : 1;
            if (aAct !== bAct) return aAct - bAct;
            return (a.children.length - b.children.length) || ((a.innerText || '').length - (b.innerText || '').length);
          });
        const resolveHesabClickTarget = (btn) => {
          if (!btn) return null;
          const act = btn.closest('a, button, [role="button"]');
          if (act && visStrict(act) && !act.querySelector('input')) return act;
          let cur = btn;
          while (cur && cur.parentElement && cur.parentElement !== document.body) {
            const p = cur.parentElement;
            const pf = cleanMenuLabel(p.innerText || '');
            if (/^hesab[ıi]\\s*dəyiş$/.test(pf) && visStrict(p) && p.getBoundingClientRect().height <= 76 && !p.querySelector('input')) {
              cur = p;
            } else {
              break;
            }
          }
          return cur;
        };
        const hesabBtn = hesabCandidates[0] || null;
        const topRightHesabBtn = hesabCandidates.find((el) => el.getBoundingClientRect().left >= 460 && el.getBoundingClientRect().top < 140)
          || [...document.querySelectorAll('button, a, [role="button"], div, span')].find((el) => {
            if (!visStrict(el) || el.closest('#__pmFloatingBar')) return false;
            const r = el.getBoundingClientRect();
            if (r.top > 110 || r.left < (window.innerWidth * 0.55) || r.width > 260) return false;
            const meta = foldAz([el.innerText, el.getAttribute('title'), el.getAttribute('aria-label'), el.className].filter(Boolean).join(' '));
            return /hesab[ıi]\\s*dəyiş|hesab.*dəyiş|account.*switch|user-profile|account-menu|mdi-account-switch/.test(meta);
          }) || null;
        const isLoggedIn = hasMagus || Boolean(hesabBtn || topRightHesabBtn) || (isEroomApp && Boolean(document.querySelector('[href*="logout"], .user-profile, .contracts-list')));

        if (isLoggedIn) {
          if (cfg.allowPreloginLogout) {
            return clickLogoutAndReset();
          }
          const voen = String(cfg.targetVoen || '').replace(/\\D/g, '').trim();
          if (voen.length === 10) {
            const cfgObj = (typeof config !== 'undefined' && config && typeof config === 'object') ? config : window.config;
            const activeAccNum = String(cfgObj?.accountNumber || '').replace(/\\D/g, '');
            if (activeAccNum === voen) {
              return { state: 'authenticated' };
            }
            if (!activeAccNum && hesabBtn) {
              const hesabTop = hesabBtn.getBoundingClientRect().top;
              const headerHasVoen = [...document.querySelectorAll('div, span, p, h1, h2, h3, h4, h5, a')]
                .some((el) => {
                  if (!visStrict(el)) return false;
                  const r = el.getBoundingClientRect();
                  return r.left < 460 && r.bottom <= hesabTop + 8 && String(el.innerText || '').includes(voen);
                });
              if (headerHasVoen) return { state: 'authenticated' };
            }

            if (window.__pmEmasPickedVoen === voen && Date.now() - (window.__pmEmasPickedAt || 0) < 7000) {
              return { state: 'selecting_company', voen };
            }

            const findAccSearchInput = () => {
              const cands = [...document.querySelectorAll('input')].filter((el) => {
                if (!visStrict(el) || el.type === 'hidden' || el.type === 'checkbox' || el.type === 'radio') return false;
                if (el.closest('#__pmFloatingBar, #documentListTable, main table')) return false;
                const meta = foldAz([el.placeholder, el.getAttribute('aria-label'), el.name, el.id].filter(Boolean).join(' '));
                const isAccLabel = /hesab\\s*üzrə\\s*axtar|hesab\\s*axtar|hesab.*axtar|vöen|voen|qurum|müəssisə|şirkət/.test(meta);
                if (isAccLabel) return true;
                const isGenericSearch = /\\baxtar\\b|\\bsearch\\b/.test(meta) && !/xidmət|xidmet|menyu|menu|sənəd|sened|qaimə|qaime|işçi|isci/.test(meta);
                if (!isGenericSearch) return false;
                const accScope = el.closest('.modal, [role="dialog"], .dropdown-menu, .popover, .v-menu__content, .ant-dropdown, .ant-popover, .ant-drawer, .kt-menu__submenu, [class*="submenu"], [class*="account-list"], [class*="hesab-"]');
                if (!accScope || accScope.matches('header, nav')) return false;
                const scopeTxt = foldAz(accScope.innerText || '');
                return /fiziki|hüquqi|hesab|vöen|voen/.test(scopeTxt) || /\\b\\d{10}\\b/.test(accScope.innerText || '');
              });
              return cands[0] || null;
            };
            const searchInp = findAccSearchInput();
            const hesabActEl = resolveHesabClickTarget(hesabBtn);
            const hesabExpanded = Boolean(hesabActEl && (hesabActEl.getAttribute('aria-expanded') === 'true' || /\\bopen\\b|\\bactive\\b|\\bexpanded\\b/i.test(String(hesabActEl.closest('li, [class*="menu"]')?.className || ''))));
            const openHeaderVisible = [...document.querySelectorAll('div, span, h1, h2, h3, h4, p, li')]
              .some((el) => visStrict(el) && !el.closest('#__pmFloatingBar') && (el.innerText || '').length < 180 && /fiziki\\s*\\/\\s*hüquqi\\s*şəxs\\s*hesablar|hesablar[ıi]n\\s*s[ıi]yah[ıi]s[ıi]/.test(foldAz(el.innerText || '')));
            const listOpen = Boolean(searchInp) || openHeaderVisible || (Boolean(window.__pmEmasOpenedMenuAt) && hesabExpanded);

            if (!listOpen && !window.__pmEmasTriedTopRight) {
              const firstBtn = resolveHesabClickTarget(hesabBtn) || resolveHesabClickTarget(topRightHesabBtn);
              if (firstBtn) {
                const elapsedSinceTry = Date.now() - (window.__pmEmasOpenedMenuAt || 0);
                if (elapsedSinceTry > 1400) {
                  window.__pmEmasOpenedMenuAt = Date.now();
                  const attemptNo = Number(window.__pmEmasOpenAttempt || 0) + 1;
                  window.__pmEmasOpenAttempt = attemptNo;
                  try { firstBtn.scrollIntoView({ block: 'center' }); } catch (_) {}
                  if (attemptNo >= 2) {
                    const br = firstBtn.getBoundingClientRect();
                    if (br.width > 4 && br.height > 4) {
                      return {
                        state: 'emas_hardware_click',
                        voen,
                        point: { x: Math.round(br.left + br.width / 2), y: Math.round(br.top + br.height / 2) },
                      };
                    }
                  }
                  try {
                    firstBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
                    firstBtn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
                  } catch (_) {}
                  firstBtn.click();
                }
                return { state: 'opening_account_menu', voen };
              }
              const burger = [...document.querySelectorAll('button, a, [role="button"], i, svg')].find((el) => {
                if (!visStrict(el)) return false;
                const r = el.getBoundingClientRect();
                if (r.top > 95 || r.left > 420 || r.width > 64 || r.height > 64) return false;
                const t = (el.innerText || '').trim();
                const cls = String(el.className || '');
                return t.length === 0 && (/menu|burger|toggle|bars|sidebar/i.test(cls) || el.closest('[class*="menu"], [class*="burger"], [class*="toggle"], [class*="sidebar"]'));
              });
              if (burger && Date.now() - (window.__pmEmasOpenedSidebarAt || 0) > 1400) {
                window.__pmEmasOpenedSidebarAt = Date.now();
                (burger.closest('button, a, [role="button"]') || burger).click();
                return { state: 'opening_account_menu', voen };
              }
              return { state: 'opening_account_menu', voen };
            }

            const refEl = (window.__pmEmasTriedTopRight && topRightHesabBtn) ? topRightHesabBtn : (searchInp || hesabBtn);
            const refRect = refEl ? refEl.getBoundingClientRect() : null;
            const sRect = searchInp ? searchInp.getBoundingClientRect() : null;
            const minTop = refRect ? refRect.bottom - 2 : 80;
            const hesabRect = hesabBtn && visStrict(hesabBtn) ? hesabBtn.getBoundingClientRect() : null;

            if (!window.__pmEmasListOpenAt) window.__pmEmasListOpenAt = Date.now();

            const foldAccName = (s) => foldAz(s)
              .replace(/["'«».,()]/g, ' ')
              .replace(/\\b(m[əe]hdud m[əe]suliyy[əe]tli c[əe]miyy[əe]ti|mmc|qapali sehmdar c[əe]miyy[əe]ti|qsc|aciq sehmdar c[əe]miyy[əe]ti|asc)\\b/g, ' ')
              .replace(/\\s+/g, ' ')
              .trim();
            const targetNameTokens = foldAccName(cfg.targetCompanyName || '').split(' ').filter((w) => w.length >= 3);

            const extractEmasRows = () => {
              const modalOrOverlay = [...document.querySelectorAll('.modal.show, .modal[style*="block"], [role="dialog"], .ant-modal, .ant-drawer, .v-dialog, .dropdown-menu.show, .popover, .kt-menu__submenu')]
                .find((ov) => visStrict(ov) && /\\b\\d{10}\\b/.test(ov.innerText || '')) || null;
              const raw = [...document.querySelectorAll('li, a, button, [role="option"], [role="button"], .v-list-item, .list-group-item, [class*="account"], [class*="company"], div, span')]
                .filter((el) => {
                  if (!visStrict(el) || el.tagName === 'INPUT' || el.closest('#__pmFloatingBar, #documentListTable, main table')) return false;
                  const r = el.getBoundingClientRect();
                  const elInOverlay = Boolean(modalOrOverlay && modalOrOverlay.contains(el));
                  if (!elInOverlay) {
                    const aboveHesabHeader = Boolean(hesabRect && Math.abs(r.left - hesabRect.left) < 160 && r.bottom <= hesabRect.top + 4);
                    if (aboveHesabHeader) return false;
                    if (r.top < 40) return false;
                  }
                  const t = (el.innerText || '').trim();
                  if (!t || t.length > 260) return false;
                  const f = foldAz(t);
                  if (f.includes('hesabı dəyiş') || f.includes('fiziki/hüquqi şəxs')) return false;
                  if (/^(əsas\\s*səhifə|əmas|məşğulluq|rəsmi\\s*yazışmalar|arxiv|istifadəçi\\s*səlahiyyətləri|işəgötürənin\\s*şəxsi\\s*kabineti)$/.test(f)) return false;
                  const digits10 = t.match(/\\b\\d{10}\\b/);
                  const looksCompany = Boolean(digits10) || Boolean(targetNameTokens.length && targetNameTokens.every((tk) => foldAccName(t).includes(tk)));
                  return looksCompany;
                })
                .sort((a, b) => {
                  const aBtn = /^(A|BUTTON|LI)$/.test(a.tagName) ? 0 : 1;
                  const bBtn = /^(A|BUTTON|LI)$/.test(b.tagName) ? 0 : 1;
                  if (a !== b && a.contains(b)) return 1;
                  if (a !== b && b.contains(a)) return -1;
                  if (aBtn !== bBtn) return aBtn - bBtn;
                  return (a.innerText || '').trim().length - (b.innerText || '').trim().length;
                });
              return raw.filter((el) => !raw.some((child) => child !== el && el.contains(child)));
            };

            const visibleAccRows = extractEmasRows();
            const pickByVoen = visibleAccRows.find((el) => String(el.innerText || '').replace(/\\s+/g, '').includes(voen))
              || visibleAccRows.find((el) => String(el.innerText || '').includes(voen))
              || null;
            const pickByName = (!pickByVoen && targetNameTokens.length >= 1)
              ? visibleAccRows.find((el) => {
                const fn = foldAccName(el.innerText || '');
                return targetNameTokens.every((tk) => fn.includes(tk));
              }) || null
              : null;
            const pick = pickByVoen || (window.__pmEmasClearedSearchAt ? pickByName : null);

            if (pick) {
              const parentClick = pick.closest('a, button, li, [role="option"], [role="button"], .v-list-item, .list-group-item, [class*="account"], [class*="company"]');
              const clickEl = (parentClick && (parentClick.innerText || '').trim().length < 280) ? parentClick : pick;
              window.__pmEmasPickedVoen = voen;
              window.__pmEmasPickedAt = Date.now();
              try { clickEl.scrollIntoView({ block: 'center' }); } catch (_) {}
              try {
                clickEl.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
                clickEl.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
              } catch (_) {}
              clickEl.click();
              return { state: 'selecting_company', voen };
            }

            if (searchInp && (!window.__pmEmasTriedTopRight || (sRect && refRect && Math.abs(sRect.left - refRect.left) < 420))) {
              const curValDigits = String(searchInp.value || '').replace(/\\D/g, '');
              const listWaitElapsed = Date.now() - (window.__pmEmasListOpenAt || 0);
              if (!window.__pmEmasSearchedVoen && listWaitElapsed < 2200) {
                return { state: 'selecting_company', voen };
              }
              if (!window.__pmEmasClearedSearchAt) {
                if (window.__pmEmasSearchedVoen !== voen || (!window.__pmEmasSearchedAt && curValDigits !== voen)) {
                  window.__pmEmasSearchedVoen = voen;
                  window.__pmEmasSearchedAt = Date.now();
                  setNativeValQuick(searchInp, voen);
                  try {
                    searchInp.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: '0' }));
                    searchInp.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter', keyCode: 13 }));
                  } catch (_) {}
                  return { state: 'searching_voen', voen };
                }
                if (Date.now() - (window.__pmEmasSearchedAt || 0) < 4200) {
                  return { state: 'searching_voen', voen };
                }
                window.__pmEmasClearedSearchAt = Date.now();
                setNativeValQuick(searchInp, '');
                try { searchInp.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Backspace' })); } catch (_) {}
                return { state: 'searching_voen', voen };
              }
              if (Date.now() - (window.__pmEmasClearedSearchAt || 0) < 2200) {
                return { state: 'searching_voen', voen };
              }
              if (!window.__pmEmasTriedTopRight && topRightHesabBtn && topRightHesabBtn !== hesabBtn) {
                window.__pmEmasTriedTopRight = Date.now();
                delete window.__pmEmasListOpenAt;
                delete window.__pmEmasSearchedVoen;
                delete window.__pmEmasSearchedAt;
                delete window.__pmEmasClearedSearchAt;
                delete window.__pmEmasOpenAttempt;
                (resolveHesabClickTarget(topRightHesabBtn) || topRightHesabBtn).click();
                return { state: 'opening_account_menu', voen };
              }
              const fallbackChoices = [];
              const seenV = new Set();
              for (const el of visibleAccRows) {
                const rowContainer = el.closest('li, a, button, [role="option"], [role="button"], .v-list-item, .list-group-item') || el;
                const rawT = String(rowContainer.innerText || el.innerText || '').replace(/\\s+/g, ' ').trim();
                const vm = rawT.match(/\\b(\\d{10})\\b/);
                const v = vm ? vm[1] : '';
                if (!v || seenV.has(v)) continue;
                seenV.add(v);
                fallbackChoices.push({ voen: v, name: rawT.replace(v, '').replace(/^[|\\-–—·:\\s]+|[|\\-–—·:\\s]+$/g, '').trim() || ('VÖEN ' + v), allowed: true });
              }
              if (!fallbackChoices.length && cfg.allowPreloginLogout !== true) {
                const sidebarHdrHasVoen = hesabBtn && [...document.querySelectorAll('div, span, p, h1, h2, h3, h4, h5, a')]
                  .some((el) => visStrict(el) && el.getBoundingClientRect().left < 540 && el.getBoundingClientRect().bottom <= hesabBtn.getBoundingClientRect().top + 95 && String(el.innerText || '').includes(voen));
                if (sidebarHdrHasVoen) return { state: 'authenticated' };
              }
              return { state: 'need_company_pick', voen, choices: fallbackChoices };
            }
            if (Date.now() - (window.__pmEmasListOpenAt || 0) < 3500) {
              return { state: 'selecting_company', voen };
            }
            if (!window.__pmEmasTriedTopRight && topRightHesabBtn && topRightHesabBtn !== hesabBtn) {
              window.__pmEmasTriedTopRight = Date.now();
              delete window.__pmEmasListOpenAt;
              (resolveHesabClickTarget(topRightHesabBtn) || topRightHesabBtn).click();
              return { state: 'opening_account_menu', voen };
            }
            return { state: 'need_company_pick', voen, choices: [] };
          }
          return { state: 'authenticated' };
        }

        const loginA = [...document.querySelectorAll('a.login-button, a[href*="eroom.e-social.gov.az"], a, button')]
          .find((el) => vis(el) && (/eroom\\.e-social\\.gov\\.az|ssoasan/i.test(el.href || '') || foldAz(el.innerText || '') === 'daxil ol'));
        if (loginA && cfg.allowFill) {
          loginA.click();
          return { state: 'navigating_auth' };
        }
      }

      if (!isAuthHost && cfg.portalKey === 'isb' && (host.includes('isb.az') || /icbari\\s*s[iı]ğorta\\s*bürosu|hesab[iı]n[iı]z[iı]\\s*seç[iı]n|hesablar[iı]n\\s*s[iı]yah[iı]s[iı]|[iı]şç[iı]lər[iı]n\\s*s[iı]yah[iı]s[iı]|x[iı]dmət[iı]n[iı]zə\\s*uyğun\\s*platforma/.test(txt))) {
        const voen = String(cfg.targetVoen || '').replace(/\\D/g, '').trim();
        const platformSelectBtn = [...document.querySelectorAll('a, button, [role="button"]')]
          .find((el) => vis(el) && /^platforma\\s*seç$/.test(foldAz(el.innerText || ''))) || null;
        const hasPlatformSelectBtn = Boolean(platformSelectBtn);
        const onPlatformSelectPage = /x[iı]dmət[iı]n[iı]zə\\s*uyğun\\s*platforman[iı]\\s*seç[iı]n/.test(txt) || /platform-select/.test(location.pathname);
        const isAccModal = /hesab[iı]n[iı]z[iı]\\s*seç[iı]n|hesablar[iı]n\\s*s[iı]yah[iı]s[iı]/.test(txt);
        const anySsoEl = document.querySelector('a[href*="/sso/init"]');
        const visSsoEl = [...document.querySelectorAll('a[href*="/sso/"], a, button')]
          .find((el) => vis(el) && (/\\/sso\\/init/i.test(el.getAttribute('href') || '') || /^(daxil\\s*ol|giriş)$/.test(foldAz(el.innerText || ''))) && !/ç[ıi]x[iı]ş|xidmətlərə|platforma\\s*seç/.test(foldAz(el.innerText || '')));
        const hasLoginOnPublicIsb = Boolean(visSsoEl || (!/ibais|ibeis/i.test(host + location.pathname) && anySsoEl));
        const isIbeisWorkspace = !hasPlatformSelectBtn && !onPlatformSelectPage && !isAccModal && !hasLoginOnPublicIsb && (
          /ibais|ibeis/i.test(host + location.pathname)
          || /[iı]şç[iı]lər[iı]n\\s*s[iı]yah[iı]s[iı](?:n[iı]n)?\\s*\\/\\s*(?:üzləşmə|əəsmn)|məşğulluqla\\s*iş\\s*yerlərinin|axtarmaq\\s*istədiyiniz\\s*menu\\s*adını/.test(txt)
        );
        const isbLogoutBtn = findLogoutControl();

        // Step 0: Already-open session before auth -> click Çıxış and re-login cleanly
        if (cfg.allowPreloginLogout && (Boolean(isbLogoutBtn) || hasPlatformSelectBtn || onPlatformSelectPage || isAccModal || isIbeisWorkspace)) {
          return clickLogoutAndReset();
        }

        // Step A1: Homepage already authenticated with "Platforma seç" button -> click it to enter platform selector
        if (hasPlatformSelectBtn && !onPlatformSelectPage && !isAccModal) {
          if (Date.now() - (window.__pmIsbPlatformEntryAt || 0) < 5000) {
            return { state: 'selecting_company', voen };
          }
          window.__pmIsbPlatformEntryAt = Date.now();
          platformSelectBtn.click();
          return { state: 'selecting_company', voen };
        }

        // Step A2: Platform selector ("Xidmətinizə uyğun platformanı seçin" -> Hüquqi şəxslər (İBƏİS) / Korporativ xidmətlərə daxil ol)
        if (onPlatformSelectPage) {
          if (Date.now() - (window.__pmIsbPlatformAt || 0) < 5500) {
            return { state: 'selecting_company', voen };
          }
          const corpBtns = [...document.querySelectorAll('a, button')].filter((el) => vis(el) && /korporativ\\s*x[iı]dmətlərə\\s*daxil\\s*ol/.test(foldAz(el.innerText || '')));
          const cardMatches = corpBtns.filter((b) => {
            const card = b.closest('.card, [class*="card"], [class*="platform"], div');
            return card && /hüquqi\\s*şəxs|[iı]bə[iı]s/.test(foldAz(card.innerText || ''));
          });
          const pickBtn = cardMatches[cardMatches.length - 1] || corpBtns[corpBtns.length - 1] || null;
          if (pickBtn) {
            window.__pmIsbPlatformAt = Date.now();
            pickBtn.click();
            return { state: 'selecting_company', voen };
          }
          return { state: 'selecting_company', voen };
        }

        // Step B: Account modal ("Hesabınızı seçin" -> select matching VÖEN from native or custom dropdown, NEVER fall through to Çıxış!)
        const modalBox = [...document.querySelectorAll('.modal.show, .modal[style*="display: block"], [role="dialog"], .modal-dialog, .modal-content')]
          .filter(vis)
          .find((el) => /hesab[iı]n[iı]z[iı]\\s*seç[iı]n|hesablar[iı]n\\s*s[iı]yah[iı]s[iı]/.test(foldAz(el.innerText || ''))) || null;
        const modalScope = modalBox || document;
        const isVisSelectOrWrapper = (s) => Boolean(s && (
          vis(s)
          || vis(s.nextElementSibling)
          || vis(s.closest('.select2-container, [role="dialog"], .modal.show'))
          || (s.parentElement && vis(s.parentElement) && Boolean(s.parentElement.querySelector('.select2-container, .vs__dropdown-toggle, [role="combobox"]')))
        ));
        const allSelects = modalBox
          ? [...modalBox.querySelectorAll('select')]
          : [...document.querySelectorAll('select')].filter(isVisSelectOrWrapper);
        const accSelect = allSelects.find((s) => {
          const nearTxt = foldAz([s.innerText, s.parentElement?.innerText, s.closest('.form-group, .field, div')?.innerText].filter(Boolean).join(' '));
          const has10 = [...s.options].some((o) => /\\b\\d{10}\\b/.test(o.textContent || ''));
          return has10 || /hesab/.test(nearTxt);
        }) || allSelects.find((s) => vis(s) || isVisSelectOrWrapper(s));

        if (isAccModal || Boolean(accSelect && isVisSelectOrWrapper(accSelect) && ([...accSelect.options].some((o) => /\\b\\d{10}\\b/.test(o.textContent || '')) || /hesab/.test(foldAz(accSelect.innerText || ''))))) {
          const compWords = foldAz(cfg.targetCompanyName || '').replace(/["'«».,()]/g, ' ').split(/\\s+/).filter((w) => w.length >= 4 && !/^(mm[cç]|məhdud|məsuliyyətli|cəmiyyəti|oğlu|qızı|fərdi|sahibkar)$/.test(w));
          const textMatchesVoenOrComp = (raw, allowNameFallback = false) => {
            const s = String(raw || '');
            const d = s.replace(/\\D/g, '');
            if (voen && (s.includes(voen) || d.includes(voen))) return true;
            if (!allowNameFallback || compWords.length < 2) return false;
            const f = foldAz(s);
            if (/^hesab[iı]n[iı]z[iı]\\s*seç[iı]n$|^seçin$/.test(f.trim())) return false;
            return compWords.filter((w) => f.includes(w)).length >= Math.min(2, compWords.length);
          };

          if (accSelect) {
            const opts = [...accSelect.options];
            let voenIdx = voen ? opts.findIndex((o) => textMatchesVoenOrComp(o.textContent || '', false)) : -1;
            if (voenIdx < 0 && voen && opts.length > 1) {
              voenIdx = opts.findIndex((o) => o.value && textMatchesVoenOrComp(o.textContent || '', true));
            }
            if (!voen) {
              const realOpts = opts.filter((o) => o.value && /\\b\\d{10}\\b/.test(o.textContent || ''));
              if (realOpts.length === 1) voenIdx = opts.indexOf(realOpts[0]);
            }
            const voenOpt = voenIdx >= 0 ? opts[voenIdx] : null;
            if (voenOpt) {
              if (window.__pmIsbPickedVoen === voen && Date.now() - (window.__pmIsbPickedAt || 0) < 5000) {
                return { state: 'selecting_company', voen };
              }
              window.__pmIsbPickedVoen = voen;
              window.__pmIsbPickedAt = Date.now();
              accSelect.focus();
              accSelect.selectedIndex = voenIdx;
              voenOpt.selected = true;
              const selSet = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
              if (selSet) selSet.call(accSelect, voenOpt.value);
              else accSelect.value = voenOpt.value;
              accSelect.dispatchEvent(new Event('input', { bubbles: true }));
              accSelect.dispatchEvent(new Event('change', { bubbles: true }));
              accSelect.dispatchEvent(new Event('blur', { bubbles: true }));
              try {
                const jq = window.jQuery || window.$;
                if (typeof jq === 'function') {
                  jq(accSelect).val(voenOpt.value).trigger('change').trigger('select2:select');
                }
              } catch (_) {}
              const goBtn = [...modalScope.querySelectorAll('button, a, input[type="submit"]')]
                .filter(vis)
                .find((b) => /^(seç|davam|təsdiq|daxil\\s*ol|irəli)$/.test(foldAz(b.innerText || b.value || '')) && !/ç[ıi]x[ıi]ş/.test(foldAz(b.innerText || '')));
              if (goBtn) setTimeout(() => { try { goBtn.click(); } catch (_) {} }, 120);
              return { state: 'selecting_company', voen };
            }
          }

          // Stage B2: Check open dropdown / portal options anywhere in document
          const optCandidates = [...document.querySelectorAll('li, [role="option"], [role="menuitem"], .select2-results__option, .dx-list-item, .ng-option, .p-dropdown-item, .dropdown-item, .ant-select-item-option, .ant-select-item, .v-list-item, .vs__dropdown-option, a, div, span')]
            .filter((el) => {
              if (!vis(el) || el.closest('#__pmFloatingBar')) return false;
              if (el.closest('header, nav, .modal-header, h1, h2, h3, h4, h5, label')) return false;
              if (el.querySelector('select, input, textarea, [role="listbox"]')) return false;
              const t = (el.innerText || '').trim();
              if (t.length < 3 || t.length > 260) return false;
              const f = foldAz(t);
              if (f.includes('hesabınızı seçin') || f.includes('hesabların siyahısı') || f.includes('çıxış') || /^yüklənir/.test(f)) return false;
              return true;
            })
            .sort((a, b) => {
              if (a !== b && a.contains(b)) return 1;
              if (a !== b && b.contains(a)) return -1;
              return (a.innerText || '').trim().length - (b.innerText || '').trim().length;
            });
          const openOpt = optCandidates.find((el) => textMatchesVoenOrComp(el.innerText || '', false))
            || (optCandidates.length >= 2 ? optCandidates.find((el) => textMatchesVoenOrComp(el.innerText || '', true)) : null);
          if (openOpt) {
            if (window.__pmIsbPickedVoen === voen && Date.now() - (window.__pmIsbPickedAt || 0) < 1800) {
              return { state: 'selecting_company', voen };
            }
            window.__pmIsbPickedVoen = voen;
            window.__pmIsbPickedAt = Date.now();
            openOpt.scrollIntoView({ block: 'nearest' });
            const optR = openOpt.getBoundingClientRect();
            const tryHwOpt = window.__pmIsbOptTriedJs === voen;
            if (!tryHwOpt) {
              window.__pmIsbOptTriedJs = voen;
              try { openOpt.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: optR.left + optR.width / 2, clientY: optR.top + optR.height / 2 })); } catch (_) {}
              try { openOpt.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientX: optR.left + optR.width / 2, clientY: optR.top + optR.height / 2 })); } catch (_) {}
              openOpt.click();
              const goBtn2 = [...modalScope.querySelectorAll('button, a, input[type="submit"]')]
                .filter(vis)
                .find((b) => /^(seç|davam|təsdiq|daxil\\s*ol|irəli)$/.test(foldAz(b.innerText || b.value || '')) && !/ç[ıi]x[ıi]ş/.test(foldAz(b.innerText || '')));
              if (goBtn2) setTimeout(() => { try { goBtn2.click(); } catch (_) {} }, 150);
              return { state: 'selecting_company', voen };
            }
            return {
              state: 'isb_hardware_click',
              voen,
              point: { x: Math.round(optR.left + optR.width * 0.5), y: Math.round(optR.top + optR.height * 0.5), kind: 'option' },
            };
          }

          // Check visible search input inside opened dropdown before re-clicking trigger
          const openSearchInp = [...document.querySelectorAll('input.select2-search__field, [role="listbox"] input, .ng-dropdown-panel input, .dx-overlay-content input, .dropdown-menu.show input')]
            .find((el) => vis(el) && el.type !== 'hidden');
          if (openSearchInp && voen && window.__pmIsbSearchTyped !== voen) {
            window.__pmIsbSearchTyped = voen;
            setNativeValQuick(openSearchInp, voen);
            return { state: 'searching_voen', voen };
          }

          // Stage B3: Dropdown not yet open -> locate custom/Select2/Bootstrap/native control & click it physically
          const customSel = '.select2-selection, [role="combobox"], .dx-selectbox, .dx-dropdowneditor-input-wrapper, .ng-select-container, .ant-select-selector, .p-dropdown, .el-select, .v-select, .vs__dropdown-toggle, .choices__inner, .dropdown-toggle, span.selection';
          let trigger = [...modalScope.querySelectorAll(customSel)].find((el) => vis(el) && !/ç[ıi]x[ıi]ş/.test(foldAz(el.innerText || '')));
          if (!trigger) {
            // Find inner clickable control showing "Hesabınızı seçin" / "Seçin" (never modal title or backdrop)
            const phMatch = [...modalScope.querySelectorAll('div, span, button, input, a')]
              .filter((el) => {
                if (!vis(el) || el.closest('#__pmFloatingBar, .modal-header, h1, h2, h3, h4, h5, label')) return false;
                const r = el.getBoundingClientRect();
                if (r.width < 75 || r.height < 20 || r.height > 75) return false;
                const ownTxt = foldAz(el.tagName === 'INPUT' ? (el.value || el.placeholder || '') : (el.innerText || ''));
                if (/ç[ıi]x[ıi]ş/.test(ownTxt)) return false;
                return /^(?:hesab[iı]n[iı]z[iı]\\s*seç[iı]n|seç[iı]n)(?:\\s*[▾▼⌄×])?$/.test(ownTxt.trim());
              })
              .sort((a, b) => a.getBoundingClientRect().height - b.getBoundingClientRect().height || a.children.length - b.children.length);
            trigger = phMatch[0] || null;
          }
          if (!trigger) {
            // Geometry fallback: control directly beneath "Hesabların siyahısı" label
            const lbl = [...modalScope.querySelectorAll('label, span, div, p')].find((el) => vis(el) && /hesablar[iı]n\\s*s[iı]yah[iı]s[iı]/.test(foldAz(el.innerText || '')));
            if (lbl) {
              const lr = lbl.getBoundingClientRect();
              trigger = [...modalScope.querySelectorAll('select, input, button, [tabindex], [role="button"], div')]
                .filter((el) => {
                  if (!vis(el) || el === lbl || el.contains(lbl)) return false;
                  const r = el.getBoundingClientRect();
                  return r.top >= lr.bottom - 6 && r.top <= lr.bottom + 85 && r.width >= 90 && r.height >= 22 && r.height <= 75 && !/ç[ıi]x[ıi]ş/.test(foldAz(el.innerText || ''));
                })
                .sort((a, b) => a.getBoundingClientRect().height - b.getBoundingClientRect().height)[0] || null;
            }
          }
          if (!trigger && accSelect && vis(accSelect)) {
            trigger = accSelect;
          }

          // For native visible <select> awaiting async AJAX population, wait 1 cycle before physical click
          if (trigger && trigger.tagName === 'SELECT' && !modalScope.querySelector(customSel) && !window.__pmIsbNativeWaitOnce) {
            window.__pmIsbNativeWaitOnce = Date.now();
            return { state: 'selecting_company', voen };
          }

          if (trigger && Date.now() - (window.__pmIsbDropOpenedAt || 0) > 1900) {
            window.__pmIsbDropOpenedAt = Date.now();
            const attempt = Number(window.__pmIsbDropAttempt || 0);
            window.__pmIsbDropAttempt = attempt + 1;
            const tr = trigger.getBoundingClientRect();
            // Alternate center -> right caret -> JS mousedown/click fallback so every widget variant opens
            if (attempt % 3 === 2) {
              try {
                const jq = window.jQuery || window.$;
                if (typeof jq === 'function' && accSelect) jq(accSelect).select2('open');
              } catch (_) {}
              try { trigger.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: tr.left + tr.width * 0.5, clientY: tr.top + tr.height * 0.5 })); } catch (_) {}
              try { trigger.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientX: tr.left + tr.width * 0.5, clientY: tr.top + tr.height * 0.5 })); } catch (_) {}
              try { trigger.click(); } catch (_) {}
              return { state: 'selecting_company', voen };
            }
            const clickX = attempt % 3 === 1
              ? Math.round(tr.right - Math.min(18, tr.width * 0.15))
              : Math.round(tr.left + tr.width * 0.5);
            const clickY = Math.round(tr.top + tr.height * 0.5);
            return {
              state: 'isb_hardware_click',
              voen,
              point: {
                x: clickX,
                y: clickY,
                kind: 'dropdown',
                tryJqueryOpen: Boolean(accSelect),
              },
            };
          }
          return { state: 'selecting_company', voen };
        }

        // Step C: Public landing page -> detect SSO link BEFORE checking workspace words
        const loginTarget = (!hasPlatformSelectBtn && !isIbeisWorkspace) ? (visSsoEl || anySsoEl) : null;
        if (loginTarget && !isIbeisWorkspace) {
          if (Date.now() - (window.__pmIsbSsoAt || 0) < 4000) {
            return { state: 'navigating_auth' };
          }
          if (cfg.allowFill) {
            window.__pmIsbSsoAt = Date.now();
            if (visSsoEl) visSsoEl.click();
            else if (anySsoEl?.href) location.href = anySsoEl.href;
            return { state: 'navigating_auth' };
          }
          return { state: 'navigating_auth' };
        }

        // Step D: Inside İBƏİS workspace (ONLY when actually inside İBƏİS, never on public isb.az landing with Platforma seç + Çıxış!)
        if (isIbeisWorkspace) {
          return { state: 'authenticated' };
        }
        return { state: 'pending' };
      }

      if (!isAuthHost && cfg.portalKey === 'gomruk' && host.includes('customs.gov.az')) {
        const loginLink = [...document.querySelectorAll('a, button')]
          .find((el) => vis(el) && (/daxil ol|mygov|asan|digital\\s*login/.test(foldAz(el.innerText || ''))) && !/ç[iı]x[iı]ş/.test(foldAz(el.innerText || '')));
        const gomrukLogout = findLogoutControl();
        if (!loginLink && (Boolean(gomrukLogout) || /bəyannamə|ygb|şəxsi\\s*kabinet/.test(txt))) {
          if (cfg.allowPreloginLogout) return clickLogoutAndReset();
          return { state: 'authenticated' };
        }
        if (loginLink && cfg.allowFill) { loginLink.click(); return { state: 'navigating_auth' }; }
      }

      // Check for waiting PIN1 4-digit code screen
      const earlyPinCode = extractPin1Code();
      if (earlyPinCode) {
        return { state: 'waiting_pin1', code: earlyPinCode };
      }

      const findInputs = () => {
        const inputs = [...document.querySelectorAll('input')].filter((el) => vis(el) && !['hidden', 'checkbox', 'radio', 'submit', 'button', 'search', 'file'].includes(el.type));
        const labelOf = (el) => {
          const id = el.id ? document.querySelector('label[for="' + CSS.escape(el.id) + '"]')?.innerText : '';
          const wrap = el.closest('.form-group, .field, .ant-form-item, .el-form-item, .v-input, mat-form-field, form > div, div')?.innerText || '';
          return foldAz([id, el.name, el.id, el.placeholder, el.getAttribute('aria-label'), el.getAttribute('formcontrolname'), wrap].filter(Boolean).join(' '));
        };
        const prefixSel = [...document.querySelectorAll('select')].find((el) => {
          if (!vis(el)) return false;
          const attr = foldAz([el.name, el.id, el.getAttribute('formcontrolname')].filter(Boolean).join(' '));
          if (/prefix|prefiks/.test(attr)) return true;
          return [...el.options].some((o) => o.value === '50' || o.value === '050');
        });
        const phoneInp = inputs.find((el) => /mobil|telefon|phone|tel|nömrə|nomre/.test(labelOf(el)) || el.type === 'tel');
        const uidInp = inputs.find((el) => el !== phoneInp && /user\\s*id|userid|istifadəçi\\s*id|asan\\s*id|fərdi\\s*id|şəxsi\\s*id|\\bpin\\b|\\bid\\b/.test(labelOf(el)));
        return { inputs, prefixSel, phoneInp, uidInp };
      };

      let { prefixSel, phoneInp, uidInp } = findInputs();

      // Navigate into ASAN İmza form if not yet visible
      if (!phoneInp || !uidInp) {
        const clickables = [...document.querySelectorAll('a.login-item-link, button, a, [role="button"], [role="tab"], .tab-btn, div, span')].filter(vis);
        const asanCands = clickables
          .filter((el) => /asan\\s*imza/.test(foldAz((el.innerText || '') + ' ' + (el.querySelector('img')?.alt || ''))) && (el.innerText || '').trim().length < 50)
          .sort((a, b) => {
            if (a !== b && a.contains(b)) return 1;
            if (a !== b && b.contains(a)) return -1;
            return (a.innerText || '').trim().length - (b.innerText || '').trim().length;
          });
        const asanTarget = asanCands[0] || null;
        if (asanTarget && cfg.allowFill) {
          asanTarget.click();
          return { state: 'switched_asan_tab' };
        }
        // mygovid.gov.az starts on "QR kod" tab -> switch to "Digər üsullar"
        const digerTab = [...document.querySelectorAll('button.tab-btn, [role="tab"], button, a')].filter(vis)
          .find((el) => !el.classList.contains('active') && /digər üsullar|other methods/.test(foldAz(el.innerText || '')));
        if (digerTab && cfg.allowFill) {
          digerTab.click();
          return { state: 'opened_other_methods' };
        }
      }

      const applyCredentialsToForm = () => {
        const rawDigits = String(cfg.phone).replace(/\\D/g, '');
        const short9 = rawDigits.length >= 9 ? rawDigits.slice(-9) : rawDigits;
        if (short9.length !== 9) {
          return { ok: false, error: 'ASAN İmza nömrəsi 9 rəqəmdən ibarət olmalıdır (məs: +994501234567).' };
        }
        const prefix2 = short9.slice(0, 2);
        const rest7 = short9.slice(2);
        const maxLen = Number(phoneInp.getAttribute('maxlength') || 0);
        const ph = String(phoneInp.placeholder || '');
        const siblingTxt = String(phoneInp.parentElement?.innerText || '');

        const setNativeVal = (el, val) => {
          el.focus();
          if (el._valueTracker) el._valueTracker.setValue('__pm_reset__');
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
          if (setter) setter.call(el, val);
          else el.value = val;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          el.dispatchEvent(new Event('blur', { bubbles: true }));
        };

        let phoneVal;
        if (prefixSel || maxLen === 7) {
          if (prefixSel) {
            const opt = [...prefixSel.options].find((o) => o.value === prefix2 || o.value === ('0' + prefix2) || o.textContent.trim() === ('0' + prefix2));
            if (opt) {
              opt.selected = true;
              const selSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
              if (selSetter) selSetter.call(prefixSel, opt.value);
              else prefixSel.value = opt.value;
              prefixSel.dispatchEvent(new Event('input', { bubbles: true }));
              prefixSel.dispatchEvent(new Event('change', { bubbles: true }));
              prefixSel.dispatchEvent(new Event('blur', { bubbles: true }));
            }
          }
          phoneVal = rest7;
        } else {
          const wants9Only = (maxLen > 0 && maxLen <= 12) || siblingTxt.includes('+994') || /^00[\\s-]*000/.test(ph) || /^\\(?5[015]|^\\(?7[07]/.test(ph);
          phoneVal = wants9Only ? short9 : ('+994' + short9);
        }

        setNativeVal(phoneInp, phoneVal);
        setNativeVal(uidInp, String(cfg.userId).trim());
        return { ok: true };
      };
      const findSubmitBtn = () => {
        const submitCands = [...document.querySelectorAll('#loginPageSignInButton, .submit-button, button, input[type="submit"], [role="button"], [class*="submit-btn"]')]
          .filter((el) => vis(el) && !el.disabled && !el.classList.contains('gov-toggle-btn') && !el.classList.contains('tab-btn'));
        return submitCands.find((el) => el.id === 'loginPageSignInButton' || el.classList.contains('submit-button'))
          || submitCands.find((el) => /daxil\\s*ol|giriş|irəli|təsdiq|login|continue/.test(foldAz(el.innerText || el.value || '')))
          || submitCands.find((el) => el.type === 'submit')
          || null;
      };
      const clickSubmitBtn = (btn) => {
        if (!btn) return;
        try {
          btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
          btn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
          btn.click();
        } catch (_) {}
      };

      ({ prefixSel, phoneInp, uidInp } = findInputs());
      if (phoneInp && uidInp) {
        if (!cfg.phone || !cfg.userId) return { state: 'missing_creds' };
        const fillKey = cfg.phone + ':' + cfg.userId + ':' + location.href.slice(0, 60);
        const errEl = [...document.querySelectorAll('.ant-alert-error, .ant-alert[role="alert"], .swal2-popup .swal2-html-container, .swal2-popup, .ant-message-error, .ant-notification-notice-error, .ant-form-item-explain-error, #toast-container .toast-error, .toast-error, ngb-alert.alert-danger, .input-error, [class*="error-msg"], .alert-danger')]
          .find((el) => vis(el) && (el.innerText || '').trim().length > 2);
        if (window.__pmAsanFilledKey === fillKey) {
          if (errEl) return { state: 'auth_error', error: (errEl.innerText || '').replace(/\\bOldu\\b/g, '').trim().slice(0, 180) };
          const curSubmitBtn = findSubmitBtn();
          const curBtnLoading = curSubmitBtn && (
            curSubmitBtn.disabled
            || curSubmitBtn.classList.contains('disabled')
            || curSubmitBtn.classList.contains('loading')
            || curSubmitBtn.getAttribute('aria-busy') === 'true'
            || getComputedStyle(curSubmitBtn).pointerEvents === 'none'
          );
          const isLoading = Boolean(
            curBtnLoading
            || Number(window.__pmAuthPendingReqs || 0) > 0
            || document.querySelector('#loginPageSignInButton.ant-btn-loading, button.ant-btn-loading, .submit-button.loading, .submit-button.disabled, [aria-busy="true"], .ant-spin-spinning, img.loadingGif, .loadingGif, mat-spinner, mat-progress-spinner')
          );
          if (isLoading) return { state: 'submitting_asan' };
          const pinCode = extractPin1Code();
          if (pinCode || (rawTxt && /yoxlama\\s*kodu|təsdiq\\s*kodu|təsdiqləmə\\s*kodu|verification\\s*code|pin1|sorğunu\\s*təsdiqlə/.test(foldAz(rawTxt)))) {
            return { state: 'waiting_pin1', code: pinCode };
          }
          // Retry submit only if no HTTP auth POST fired (Angular/reCAPTCHA v3 mount lag), or after long 6.5s stall
          const retryBtn = curSubmitBtn;
          const elapsed = Date.now() - (window.__pmAsanSubmitAt || 0);
          const retries = window.__pmAsanSubmitRetries || 0;
          const httpAlreadySent = Boolean(window.__pmAuthHttpSentAt && window.__pmAuthHttpSentAt >= ((window.__pmAsanSubmitAt || 0) - 500));
          const minRetryWaitMs = httpAlreadySent ? 6500 : 1500;
          const maxRetryCount = httpAlreadySent ? 1 : 8;
          if (retryBtn && elapsed >= minRetryWaitMs && retries < maxRetryCount && !document.querySelector('[class*="countdown"], [class*="timer"]')) {
            if (!phoneInp.value || !uidInp.value || (prefixSel && !prefixSel.value)) applyCredentialsToForm();
            window.__pmAsanSubmitAt = Date.now();
            window.__pmAsanSubmitRetries = retries + 1;
            setTimeout(() => clickSubmitBtn(findSubmitBtn() || retryBtn), 80);
          }
          return { state: 'submitting_asan' };
        }
        if (!cfg.allowFill) return { state: 'needs_login' };

        const applied = applyCredentialsToForm();
        if (!applied.ok) return { state: 'auth_error', error: applied.error };
        window.__pmAsanFilledKey = fillKey;
        window.__pmAsanSubmitAt = Date.now();
        window.__pmAsanSubmitRetries = 0;

        const submitBtn = findSubmitBtn();
        if (submitBtn) {
          setTimeout(() => clickSubmitBtn(findSubmitBtn() || submitBtn), 120);
          return { state: 'submitted_asan' };
        }
      }
      return { state: 'pending' };
    })(${JSON.stringify({ phone: cred.phone, userId: cred.userId, portalKey, targetVoen, allowFill, allowPreloginLogout, targetCompanyName, preferManualPick })})`;
  }

  async function dismissPortalModals(win, expectedLocalGen = localSyncGen) {
    if (!win || win.isDestroyed()) return 0;
    let totalClosed = 0;
    for (let pass = 0; pass < 3; pass++) {
      let closedInPass = 0;
      for (const f of win.webContents.mainFrame.framesInSubtree) {
        try {
          const n = await f.executeJavaScript(`(() => {
            const vis = (el) => {
              if (!el) return false;
              const st = getComputedStyle(el);
              const r = el.getBoundingClientRect();
              return st.visibility !== 'hidden' && st.display !== 'none' && st.opacity !== '0' && r.width > 12 && r.height > 12;
            };
            const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '').replace(/\\s+/g, ' ').trim();
            if (location.hostname.includes('e-taxes.gov.az') || location.hostname === '127.0.0.1') {
              try { localStorage.setItem('surveyModal', 'finished'); } catch (_) {}
            }
            const protectedRx = /vergi ödəyicisini seç|şəxsi kabinetə daxil ol|hesabınızı seçin|hesabların siyahısı|xidmətinizə uyğun platforma|asan imza|silməyə əminsiniz|ləğv etməyə əminsiniz|üzləşdirməyə əminsiniz|təsdiq etməyə əminsiniz|imzalamağa/;
            const safeBtnRx = /^(x|×|✕|✖|bağla|bagla|oxudum[\\s,]*tanış\\s*oldum|oxudum|tanış\\s*oldum|tanis\\s*oldum|sonra|daha\\s*sonra|ötür|otur|anladım|anladim|bildim|qəbul(\\s+edirəm)?|razıyam|imtina|xeyr|yox|oldu|tamam|ok|close|skip|later|dismiss|got\\s*it|növbəti\\s*dəfə\\s*göstərmə)$/;
            const modalSel = '.ant-modal-wrap, .ant-modal, .modal.show, .modal.in, .modal.d-block, .modal[style*="block"], .modal-dialog, .modal-content, [role="dialog"], [role="alertdialog"], .swal2-container, .el-dialog__wrapper, .el-message-box__wrapper, .p-dialog-mask, .p-dialog, .dx-popup-wrapper, .dx-overlay-wrapper, [class*="notification-modal"], [class*="promo-modal"], [class*="announcement-modal"], [class*="notice-modal"], [class*="info-modal"]';
            const rawModals = [...document.querySelectorAll(modalSel)].filter((el) => vis(el) && !el.closest('#__pmFloatingBar'));
            for (const el of document.querySelectorAll('div, section, aside')) {
              if (!vis(el) || el.closest('#__pmFloatingBar') || rawModals.includes(el)) continue;
              const st = getComputedStyle(el);
              if (st.position !== 'fixed' && st.position !== 'sticky') continue;
              const zi = Number(st.zIndex) || 0;
              if (zi < 900) continue;
              const r = el.getBoundingClientRect();
              if (r.width < 220 || r.height < 120) continue;
              const ft = foldAz(el.innerText || '');
              if (/oxudum|tanış oldum|diqqətinə|hörmətli|bildiriş|elan\\b|bağla/.test(ft)) {
                rawModals.push(el);
              }
            }
            const modals = rawModals.filter((m) => !rawModals.some((other) => other !== m && other.contains(m)));
            let clicked = 0;
            for (const m of modals) {
              const txt = foldAz(m.innerText || '');
              if (m.querySelector('input[type="password"], input[name*="pin"], input[name*="phone"], select[name="prefix"], [class*="certificate"]')) continue;
              if (protectedRx.test(txt)) continue;
              const safeBtn = [...m.querySelectorAll('button, a, [role="button"], input[type="button"], input[type="submit"]')]
                .filter(vis)
                .find((b) => safeBtnRx.test(foldAz(b.innerText || b.value || b.getAttribute('aria-label') || b.getAttribute('title') || '')));
              if (safeBtn) { safeBtn.click(); clicked++; continue; }
              const closeIcon = [...m.querySelectorAll('.ant-modal-close, .modal-notification__close-icon, .btn-close, button.close, .close, .swal2-close, .el-dialog__close, .el-dialog__headerbtn, .p-dialog-header-close, .dx-closebutton, [aria-label*="close" i], [aria-label*="bağla" i], [title*="close" i], [title*="bağla" i]')].find(vis);
              if (closeIcon) { closeIcon.click(); clicked++; continue; }
              const mr = m.getBoundingClientRect();
              const topRightBtn = [...m.querySelectorAll('button, a, [role="button"], span')].filter((b) => {
                if (!vis(b)) return false;
                const br = b.getBoundingClientRect();
                const bt = foldAz(b.innerText || '');
                return br.width >= 14 && br.width <= 48 && br.height >= 14 && br.height <= 48
                  && br.top <= mr.top + 85 && br.right >= mr.right - 85 && br.right <= mr.right + 12
                  && (/^[x×✕✖]?$/.test(bt));
              })[0];
              if (topRightBtn) { topRightBtn.click(); clicked++; continue; }
            }
            const bannerClose = [...document.querySelectorAll('.ant-notification-notice-close, .modal-notification__close-icon, [class*="promo"] .close, [class*="banner"] [class*="close"]')].filter(vis);
            for (const bc of bannerClose.slice(0, 3)) { bc.click(); clicked++; }
            if (clicked > 0) {
              setTimeout(() => {
                try {
                  const stillOpen = [...document.querySelectorAll('.modal.show, .modal.in, [role="dialog"], .ant-modal-wrap')].some(vis);
                  if (!stillOpen) {
                    document.querySelectorAll('.modal-backdrop, .ant-modal-mask').forEach((bd) => {
                      bd.style.display = 'none';
                      bd.style.pointerEvents = 'none';
                    });
                    document.body?.classList?.remove('modal-open');
                  }
                } catch (_) {}
              }, 150);
            }
            return clicked;
          })()`).catch(() => 0);
          closedInPass += Number(n || 0);
        } catch (_) {}
      }
      totalClosed += closedInPass;
      if (!closedInPass) break;
      if (!(await sleepInterruptible(280, expectedLocalGen))) break;
    }
    return totalClosed;
  }

  async function ensurePortalAuthenticated(win, comp, portalKey, targetUrl, skipInitialNav = false, expectedLocalGen = localSyncGen, authOpts = {}) {
    await syncReport({
      status: 'running',
      portal: portalKey,
      pickChoices: [],
      pickPortal: '',
      steps: { auth: 'Yoxlanılır...' },
      message: `${comp.name}: ${portalKey.toUpperCase()} portalına qoşulur...`,
      progress: {
        portal: portalKey,
        portalStepLabel: `${portalKey.toUpperCase()} · Giriş`,
        phase: 'auth',
        current: 0,
        total: 0,
        percent: null,
        detailText: `${portalKey.toUpperCase()} giriş vəziyyəti yoxlanılır...`,
      },
      logLine: `${comp.name}: ${portalKey.toUpperCase()} portalına keçilir...`,
    });
    const curNow = win && !win.isDestroyed() ? (win.webContents.getURL() || '') : '';
    if (skipInitialNav && !isAuthPortalUrl(curNow) && (win.webContents.isLoading() || curNow === targetUrl)) {
      await waitInFlightLoad(win, 9000);
    } else {
      const okLoad = await loadAndWait(win, targetUrl, 10000);
      if (!okLoad) return { ok: false, aborted: expectedLocalGen === localSyncGen, superseded: expectedLocalGen !== localSyncGen };
    }
    if (win && !win.isDestroyed()) {
      for (const f of win.webContents.mainFrame.framesInSubtree) {
        await f.executeJavaScript(`(() => {
          delete window.__pmAsanFilledKey;
          delete window.__pmAsanSubmitAt;
          delete window.__pmAsanSubmitRetries;
          delete window.__pmAuthHttpSentAt;
          window.__pmAuthPendingReqs = 0;
          delete window.__pmPickedVoenKey;
          delete window.__pmPickedVoenAt;
          delete window.__pmVoenSearched;
          delete window.__pmEmasPickedVoen;
          delete window.__pmEmasPickedAt;
          delete window.__pmEmasListOpenAt;
          delete window.__pmEmasSearchedVoen;
          delete window.__pmEmasSearchedAt;
          delete window.__pmEmasClearedSearchAt;
          delete window.__pmEmasTriedTopRight;
            delete window.__pmEmasOpenedMenuAt;
            delete window.__pmEmasOpenAttempt;
            delete window.__pmEmasOpenedSidebarAt;
            delete window.__pmIsbPlatformAt;
            delete window.__pmIsbPlatformEntryAt;
            delete window.__pmIsbPickedVoen;
            delete window.__pmIsbPickedAt;
            delete window.__pmIsbDropOpenedAt;
            delete window.__pmIsbDropAttempt;
            delete window.__pmIsbOptTriedJs;
            delete window.__pmIsbSearchTyped;
            delete window.__pmIsbNativeWaitOnce;
            delete window.__pmIsbSsoAt;
          })()`).catch(() => {});
      }
    }

    const cred = { phone: comp.asanPhone || '', userId: comp.asanUserId || '' };
    let effectiveTargetVoen = isPendingVoenStr(comp.voen) ? '' : comp.voen;
    let effectiveTargetName = isPendingVoenStr(comp.voen) ? '' : (comp.name || '');
    let preferManualPick = Boolean(authOpts.preferManualPick);
    let userPickMode = authOpts.identifyOnly ? 'pick_only' : 'pick_and_sync';
    let lastSeenChoiceSeq = Number(authOpts.initChoiceSeq || 0);
    const startedAt = Date.now();
    let lastPausedSeq = -1;
    let filledOnce = false;
    let preloginLogoutDone = false;
    let sawAuthTransition = false;
    let lastStepNote = '';

    while (Date.now() - startedAt < 180000 && !stopped && expectedLocalGen === localSyncGen) {
      const ctrl = await pullSyncControl(expectedLocalGen);
      if (ctrl?.superseded || expectedLocalGen !== localSyncGen) return { ok: false, superseded: true };
      if (ctrl?.abort) return { ok: false, aborted: true };

      const curUrlNow = win && !win.isDestroyed() ? (win.webContents.getURL() || '') : '';
      if (isAuthPortalUrl(curUrlNow) || /\/eportal\/login|\/sso\//i.test(curUrlNow)) {
        sawAuthTransition = true;
      }
      const allowPreloginLogout = !preloginLogoutDone && !sawAuthTransition;

      if (!isAuthPortalUrl(curUrlNow) && !/\/(login|certificates|asan|sso|platform-select)/i.test(curUrlNow)) {
        await dismissPortalModals(win, expectedLocalGen);
      }

      let res = null;
      for (const f of win.webContents.mainFrame.framesInSubtree) {
        try {
          const r = await f.executeJavaScript(buildProbeAndFillAsanScript(cred, portalKey, effectiveTargetVoen, !filledOnce, allowPreloginLogout, effectiveTargetName, preferManualPick));
          if (r && r.state && r.state !== 'pending') { res = r; break; }
        } catch (_) {}
      }

      if (res?.state === 'logging_out_existing') {
        preloginLogoutDone = true;
        filledOnce = false;
        lastStepNote = 'logging_out_existing';
        await syncReport({
          status: 'running',
          verificationCode: '',
          steps: { auth: 'Açıq sessiyadan çıxılır...' },
          message: `${comp.name}: ${portalKey.toUpperCase()} açıq sessiyadan çıxış edilir...`,
          logLine: `${portalKey.toUpperCase()}: Səhifə artıq açıqdır — çıxış edilib yenidən daxil olunur...`,
        });
        if (!(await sleepInterruptible(850, expectedLocalGen))) {
          return { ok: false, aborted: expectedLocalGen === localSyncGen, superseded: expectedLocalGen !== localSyncGen };
        }
        try {
          await win.webContents.session.clearStorageData();
          await win.webContents.session.clearCache();
        } catch (_) {}
        const okReload = await loadAndWait(win, targetUrl, 10000);
        if (!okReload) return { ok: false, aborted: expectedLocalGen === localSyncGen, superseded: expectedLocalGen !== localSyncGen };
        for (const f of win.webContents.mainFrame.framesInSubtree) {
          await f.executeJavaScript(`(() => {
            delete window.__pmAsanFilledKey;
            delete window.__pmAsanSubmitAt;
            delete window.__pmAsanSubmitRetries;
            delete window.__pmAuthHttpSentAt;
            window.__pmAuthPendingReqs = 0;
            delete window.__pmPickedVoenKey;
            delete window.__pmPickedVoenAt;
            delete window.__pmVoenSearched;
            delete window.__pmEmasPickedVoen;
            delete window.__pmEmasPickedAt;
            delete window.__pmEmasListOpenAt;
            delete window.__pmEmasSearchedVoen;
            delete window.__pmEmasSearchedAt;
            delete window.__pmEmasClearedSearchAt;
            delete window.__pmEmasTriedTopRight;
            delete window.__pmEmasOpenedMenuAt;
            delete window.__pmEmasOpenAttempt;
            delete window.__pmEmasOpenedSidebarAt;
            delete window.__pmIsbPlatformAt;
            delete window.__pmIsbPlatformEntryAt;
            delete window.__pmIsbPickedVoen;
            delete window.__pmIsbPickedAt;
            delete window.__pmIsbDropOpenedAt;
            delete window.__pmIsbDropAttempt;
            delete window.__pmIsbOptTriedJs;
            delete window.__pmIsbSearchTyped;
            delete window.__pmIsbNativeWaitOnce;
            delete window.__pmIsbSsoAt;
          })()`).catch(() => {});
        }
        continue;
      }

      if ((res?.state === 'isb_hardware_click' || res?.state === 'emas_hardware_click') && res.point) {
        const isMenuOpen = res.state === 'emas_hardware_click';
        const stepMsg = isMenuOpen ? '«Hesabı dəyiş» açılır...' : `VÖEN (${comp.voen}) seçilir...`;
        const noteKey = isMenuOpen ? 'opening_account_menu' : 'selecting_company';
        if (lastStepNote !== noteKey) {
          lastStepNote = noteKey;
          await syncReport({ status: 'running', verificationCode: '', steps: { auth: stepMsg }, message: `${comp.name}: ${stepMsg}`, logLine: `${portalKey.toUpperCase()}: ${stepMsg}` });
        }
        try {
          const px = Math.max(4, Math.round(Number(res.point.x || 0)));
          const py = Math.max(4, Math.round(Number(res.point.y || 0)));
          let cdpClicked = false;
          let attachedHere = false;
          try {
            const dbg = win.webContents.debugger;
            if (!dbg.isAttached()) {
              dbg.attach('1.3');
              attachedHere = true;
            }
            await dbg.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: px, y: py, button: 'none', clickCount: 0 });
            await new Promise((r) => setTimeout(r, 25));
            if (win && !win.isDestroyed()) {
              await dbg.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', x: px, y: py, button: 'left', clickCount: 1 });
              await new Promise((r) => setTimeout(r, 45));
            }
            if (win && !win.isDestroyed()) {
              await dbg.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', x: px, y: py, button: 'left', clickCount: 1 });
            }
            cdpClicked = true;
          } catch (_) {
            cdpClicked = false;
          } finally {
            try {
              if (attachedHere && win && !win.isDestroyed() && win.webContents.debugger.isAttached()) {
                win.webContents.debugger.detach();
              }
            } catch (_) {}
          }
          if (!cdpClicked && win && !win.isDestroyed()) {
            win.webContents.focus();
            win.webContents.sendInputEvent({ type: 'mouseMove', x: px, y: py });
            await sleepInterruptible(20, expectedLocalGen);
            if (win && !win.isDestroyed()) {
              win.webContents.sendInputEvent({ type: 'mouseDown', x: px, y: py, button: 'left', clickCount: 1 });
            }
            await sleepInterruptible(60, expectedLocalGen);
            if (win && !win.isDestroyed()) {
              win.webContents.sendInputEvent({ type: 'mouseUp', x: px, y: py, button: 'left', clickCount: 1 });
            }
          }
          if (res.point.tryJqueryOpen && win && !win.isDestroyed()) {
            await win.webContents.executeJavaScript(`try { const jq = window.jQuery || window.$; if (jq && jq('.select2-hidden-accessible').length) jq('.select2-hidden-accessible').select2('open'); } catch (_) {}`).catch(() => {});
          }
        } catch (_) {}
        if (!(await sleepInterruptible(850, expectedLocalGen))) {
          return { ok: false, aborted: expectedLocalGen === localSyncGen, superseded: expectedLocalGen !== localSyncGen };
        }
        continue;
      }

      if (res?.state === 'authenticated') {
        await syncReport({
          status: 'running',
          verificationCode: '',
          pickChoices: [],
          pickPortal: '',
          steps: { auth: '✓ Aktivdir' },
          message: `${comp.name}: ${portalKey.toUpperCase()} girişi hazırdır — məlumatlar yoxlanılır...`,
          progress: {
            portal: portalKey,
            portalStepLabel: `${portalKey.toUpperCase()} · Hazırdır`,
            phase: 'authenticated',
            detailText: `${portalKey.toUpperCase()} sessiyası təsdiqləndi, məlumatlar oxunur...`,
          },
          logLine: `${portalKey.toUpperCase()} sessiyası hazırdır.`,
        });
        return { ok: true, pickMode: userPickMode, pickedVoen: effectiveTargetVoen, pickedName: effectiveTargetName };
      }

      if (res?.state === 'opening_account_menu' || res?.state === 'selecting_company' || res?.state === 'searching_voen') {
        const voenLbl = effectiveTargetVoen ? ` (${effectiveTargetVoen})` : '';
        const stepMsg = res.state === 'opening_account_menu'
          ? '«Hesabı dəyiş» açılır...'
          : (res.state === 'searching_voen'
            ? `VÖEN${voenLbl} axtarılır...`
            : `VÖEN${voenLbl} seçilir...`);
        if (lastStepNote !== res.state) {
          lastStepNote = res.state;
          await syncReport({
            status: 'running',
            verificationCode: '',
            steps: { auth: stepMsg },
            message: `${comp.name}: ${stepMsg}`,
            progress: { portal: portalKey, portalStepLabel: `${portalKey.toUpperCase()} · Hesab seçimi`, phase: 'auth', detailText: stepMsg },
            logLine: `${portalKey.toUpperCase()}: ${stepMsg}`,
          });
        }
        if (!(await sleepInterruptible(850, expectedLocalGen))) {
          return { ok: false, aborted: expectedLocalGen === localSyncGen, superseded: expectedLocalGen !== localSyncGen };
        }
        continue;
      }

      if (res?.state === 'switched_asan_tab' || res?.state === 'opened_other_methods' || res?.state === 'navigating_auth') {
        sawAuthTransition = true;
        if (lastStepNote !== res.state) {
          lastStepNote = res.state;
          await syncReport({ status: 'running', steps: { auth: 'ASAN formu açılır...' }, logLine: `${portalKey.toUpperCase()}: ASAN İmza giriş formuna keçilir...` });
        }
        if (!(await sleepInterruptible(850, expectedLocalGen))) {
          return { ok: false, aborted: expectedLocalGen === localSyncGen, superseded: expectedLocalGen !== localSyncGen };
        }
        continue;
      }

      // Also check SweetAlert2 modal error even if inputs are hidden/covered on mygovid
      if (res?.state === 'auth_error') {
        sawAuthTransition = true;
        const errMsg = res.error || 'ASAN İmza məlumatları qəbul edilmədi.';
        await syncReport({ status: 'running', verificationCode: '', steps: { auth: '⚠ Giriş xətası' }, message: errMsg, logLine: `${portalKey.toUpperCase()} xətası: ${errMsg}` });
        return { ok: false, error: errMsg };
      }

      if (res?.state === 'submitting_asan') {
        sawAuthTransition = true;
        const postErr = await win.webContents.executeJavaScript(`(() => {
          const vis = (el) => { if (!el) return false; const st = getComputedStyle(el); const r = el.getBoundingClientRect(); return st.visibility !== 'hidden' && st.display !== 'none' && r.width > 0 && r.height > 0; };
          const e = [...document.querySelectorAll('.ant-alert-error, .ant-alert[role="alert"], .swal2-popup .swal2-html-container, .swal2-popup, .ant-message-error, #toast-container .toast-error, .toast-error, ngb-alert.alert-danger, .input-error, .ant-form-item-explain-error')].find((x) => vis(x) && (x.innerText||'').trim().length > 2);
          return e ? e.innerText.replace(/\\bOldu\\b/g, '').trim().slice(0, 180) : null;
        })()`).catch(() => null);
        if (postErr) {
          await syncReport({ status: 'running', verificationCode: '', steps: { auth: '⚠ Giriş xətası' }, message: postErr, logLine: `${portalKey.toUpperCase()} xətası: ${postErr}` });
          return { ok: false, error: postErr };
        }
        if (!(await sleepInterruptible(850, expectedLocalGen))) {
          return { ok: false, aborted: expectedLocalGen === localSyncGen, superseded: expectedLocalGen !== localSyncGen };
        }
        continue;
      }

      if (res?.state === 'submitted_asan') {
        sawAuthTransition = true;
        filledOnce = true;
        await syncReport({ status: 'running', steps: { auth: 'ASAN cavabı gözlənilir...' }, logLine: `ASAN İmza göndərildi (${cred.phone} / İD: ${cred.userId}).` });
      } else if (res?.state === 'waiting_pin1') {
        sawAuthTransition = true;
        const pinKey = `${portalKey}:${res.code || 'nop'}`;
        const pinLog = (lastStepNote !== pinKey)
          ? `PIN1 təsdiqi gözlənilir (${portalKey.toUpperCase()}${res.code ? `, Kod: ${res.code}` : ''})...`
          : '';
        lastStepNote = pinKey;
        await syncReport({
          status: 'waiting_pin1',
          portal: portalKey,
          verificationCode: res.code || '',
          steps: { auth: 'PIN1 gözlənilir...' },
          message: `${comp.name}: Telefonunuzda ASAN İmza PIN1 təsdiqini verin${res.code ? ` (Kod: ${res.code})` : ''}.`,
          progress: {
            portal: portalKey,
            portalStepLabel: `${portalKey.toUpperCase()} · PIN1 Gözlənilir`,
            phase: 'waiting_pin1',
            detailText: res.code ? `Telefonda PIN1 təsdiqi verin (Kod: ${res.code})` : 'Telefonda PIN1 təsdiqi gözlənilir',
          },
          ...(pinLog ? { logLine: pinLog } : {}),
        });
      } else if (res?.state === 'captcha' || res?.state === 'missing_creds' || res?.state === 'need_company_pick') {
        const initChoices = Array.isArray(res.choices) ? res.choices : [];
        let lastPickKey = initChoices.map((c) => c.voen).join(',');
        const msg = res.state === 'captcha'
          ? `${comp.name}: Portal CAPTCHA / əlavə təsdiq tələb edir — cavab gözlənilir.`
          : (res.state === 'missing_creds'
            ? `${comp.name}: ASAN İmza nömrəsi və ya İD saxlanmayıb — «Pəncərəni göstər» ilə daxil olun.`
            : (initChoices.length
              ? `${comp.name}: Portalda ${initChoices.length} vergi ödəyicisi tapıldı — aşağıdan seçin.`
              : (effectiveTargetVoen
                ? `${comp.name}: Portalda VÖEN (${effectiveTargetVoen}) seçimi tələb olunur — aşağıdan seçin və ya VÖEN daxil edin.`
                : `${comp.name}: Portaldan şirkət seçimi gözlənilir — siyahıdan seçin və ya 10 rəqəmli VÖEN daxil edin.`)));
        await syncReport({
          status: 'paused_verify',
          portal: portalKey,
          identifyOnly: Boolean(authOpts.identifyOnly),
          pickMode: userPickMode,
          pickChoices: res.state === 'need_company_pick' ? initChoices : [],
          pickPortal: res.state === 'need_company_pick' ? portalKey : '',
          steps: { auth: res.state === 'need_company_pick' ? 'Şirkət seçimi gözlənilir...' : '⚠ Təsdiq gözləyir' },
          message: msg,
          logLine: msg,
        });
        if (res.state === 'need_company_pick' && process.env.PM_TEST_SILENT !== '1') {
          try {
            if (portalWin && !portalWin.isDestroyed() && !ctrl?.desiredVisible) setVisible(false);
            const mw = BrowserWindow.getAllWindows().find((w) => w && !w.isDestroyed() && w !== portalWin && !childWins.has(w));
            if (mw) {
              if (mw.isMinimized()) mw.restore();
              mw.show();
              mw.focus();
            }
          } catch (_) {}
        }
        const curSeq = ctrl?.resumeSeq || 0;
        if (lastPausedSeq === -1) lastPausedSeq = curSeq;
        while (!stopped && expectedLocalGen === localSyncGen) {
          const c2 = await pullSyncControl(expectedLocalGen);
          if (c2?.superseded || expectedLocalGen !== localSyncGen) return { ok: false, superseded: true };
          if (c2?.abort) return { ok: false, aborted: true };
          if (c2?.selectedChoice?.voen && Number(c2.selectedChoice.seq || 0) !== lastSeenChoiceSeq) {
            lastSeenChoiceSeq = Number(c2.selectedChoice.seq || 0);
            effectiveTargetVoen = String(c2.selectedChoice.voen).replace(/\D/g, '');
            effectiveTargetName = c2.selectedChoice.name || effectiveTargetName;
            userPickMode = c2.selectedChoice.mode || userPickMode;
            preferManualPick = false;
            lastPausedSeq = c2.resumeSeq || lastPausedSeq;
            filledOnce = false;
            for (const f of win.webContents.mainFrame.framesInSubtree) {
              await f.executeJavaScript('delete window.__pmPickedVoenKey; delete window.__pmPickedVoenAt; delete window.__pmPickedAutoCertAt; delete window.__pmVoenSearched;').catch(() => {});
            }
            await syncReport({
              status: 'running',
              pickChoices: [],
              pickPortal: '',
              steps: { auth: `Seçilir (${effectiveTargetVoen})...` },
              message: `${effectiveTargetName || effectiveTargetVoen} seçilir...`,
              logLine: `Seçilmiş VÖEN tətbiq edilir: ${effectiveTargetName ? `${effectiveTargetName} (${effectiveTargetVoen})` : effectiveTargetVoen}`,
            });
            break;
          }
          if ((c2?.resumeSeq || 0) > lastPausedSeq) {
            lastPausedSeq = c2.resumeSeq;
            filledOnce = false;
            break;
          }
          let chk = null;
          for (const f of win.webContents.mainFrame.framesInSubtree) {
            try {
              const r = await f.executeJavaScript(buildProbeAndFillAsanScript(cred, portalKey, effectiveTargetVoen, false, false, effectiveTargetName, preferManualPick));
              if (r && r.state && r.state !== 'pending') { chk = r; break; }
            } catch (_) {}
          }
          if (chk?.state === 'authenticated') {
            await syncReport({
              status: 'running',
              verificationCode: '',
              pickChoices: [],
              pickPortal: '',
              steps: { auth: '✓ Aktivdir' },
              message: `${comp.name}: ${portalKey.toUpperCase()} girişi hazırdır — məlumatlar yoxlanılır...`,
              progress: { portal: portalKey, portalStepLabel: `${portalKey.toUpperCase()} · Hazırdır`, phase: 'authenticated', detailText: `${portalKey.toUpperCase()} sessiyası təsdiqləndi` },
            });
            return { ok: true, pickMode: userPickMode, pickedVoen: effectiveTargetVoen, pickedName: effectiveTargetName };
          }
          if (chk?.state === 'need_company_pick' && Array.isArray(chk.choices)) {
            const nextKey = chk.choices.map((c) => c.voen).join(',');
            if (nextKey !== lastPickKey) {
              lastPickKey = nextKey;
              await syncReport({
                status: 'paused_verify',
                portal: portalKey,
                identifyOnly: Boolean(authOpts.identifyOnly),
                pickMode: userPickMode,
                pickChoices: chk.choices,
                pickPortal: portalKey,
                message: `${comp.name}: Portalda ${chk.choices.length} vergi ödəyicisi tapıldı — aşağıdan seçin.`,
              });
            }
          }
          if (!(await sleepInterruptible(1000, expectedLocalGen))) {
            return { ok: false, aborted: expectedLocalGen === localSyncGen, superseded: expectedLocalGen !== localSyncGen };
          }
        }
      }

      if (!(await sleepInterruptible(1000, expectedLocalGen))) {
        return { ok: false, aborted: expectedLocalGen === localSyncGen, superseded: expectedLocalGen !== localSyncGen };
      }
    }
    if (expectedLocalGen !== localSyncGen) return { ok: false, superseded: true };
    const tMsg = `${portalKey.toUpperCase()} giriş vaxtı bitdi (PIN1 təsdiqlənmədi).`;
    await syncReport({ verificationCode: '', steps: { auth: '⚠ Vaxt bitdi' } });
    return { ok: false, error: tMsg };
  }

  async function maybeResolvePendingCompanyIdentity(win, comp, portalKey, expectedLocalGen, fallbackIdentity = null) {
    if (!comp || !isPendingVoenStr(comp.voen)) return false;
    if (!win || win.isDestroyed()) return false;
    const fbVoen = String(fallbackIdentity?.voen || '').replace(/\D/g, '');
    const fbName = String(fallbackIdentity?.name || '').trim();
    const applyResolved = async (tp) => {
      const res = await apiReq('POST', '/api/companies/resolve-identity', {
        companyId: comp.id,
        activeTaxpayer: tp,
      }).catch(() => null);
      if (res?.ok && res.company) {
        Object.assign(comp, res.company);
        await syncReport({
          companyId: comp.id,
          companyName: comp.name,
          voen: comp.voen,
          steps: { auth: `✓ ${comp.name}` },
          message: `${comp.name} (${comp.voen}) tanındı — məlumatlar oxunur...`,
          logLine: `✓ ${portalKey.toUpperCase()} portalından şirkət adı və VÖEN avtomatik yazıldı: ${comp.name} (${comp.voen})`,
        });
        return true;
      }
      return false;
    };
    for (let attempt = 0; attempt < 5; attempt++) {
      if (stopped || expectedLocalGen !== localSyncGen || win.isDestroyed()) return false;
      for (const f of win.webContents.mainFrame.framesInSubtree) {
        const tp = await f.executeJavaScript(DETECT_TAXPAYER_EXPR).catch(() => null);
        const voen10 = String(tp?.voen || '').replace(/\D/g, '');
        if (voen10.length === 10) {
          const cleanTpName = tp?.name && !/^VÖEN\b|^Şirkət\b|^\+?\d{9,15}$/i.test(String(tp.name).trim()) ? String(tp.name).trim() : '';
          const mergedTp = { ...tp, voen: voen10, name: cleanTpName || fbName || tp?.name || '' };
          if (await applyResolved(mergedTp)) return true;
        }
      }
      await sleepInterruptible(400, expectedLocalGen);
    }
    if (fbVoen.length === 10) {
      if (await applyResolved({ voen: fbVoen, name: fbName })) return true;
    }
    return false;
  }

  async function runAutoSyncCompanies(cmd) {
    const compData = await apiReq('GET', '/api/companies?includeDrafts=1').catch(() => null);
    const allComps = compData?.companies || [];
    const targetIds = Array.isArray(cmd.companyIds) && cmd.companyIds.length ? cmd.companyIds.map(Number) : [];
    const queue = targetIds.length ? targetIds.map((id) => allComps.find((c) => c.id === id)).filter(Boolean) : allComps;
    if (!queue.length) {
      await syncReport({ status: 'error', message: 'Yeniləmək üçün şirkət bazası tapılmadı.' });
      return;
    }
    const flowsResp = await apiReq('GET', '/api/flows').catch(() => null);
    const activeFlows = (flowsResp?.flows || []).filter((f) => f.is_active);
    const initShow = Boolean(cmd.showWindow);
    const myGen = localSyncGen;
    const myServerGen = Number(cmd.syncGen || activeServerSyncGen || 0);
    const isSuperseded = async () => {
      if (stopped || myGen !== localSyncGen) return true;
      const c = await pullSyncControl(myGen);
      return Boolean(c?.superseded || (myServerGen && c?.syncGen && c.syncGen !== myServerGen));
    };
    let totalOkPortals = 0;
    let totalFailPortals = 0;
    let pickedOnlyCount = 0;
    let lastFailMessage = '';
    let rolledBackAnyDraft = false;

    try {
      for (let ci = 0; ci < queue.length; ci++) {
      const comp = queue[ci];
      let trackDraft = Boolean(comp.isDraft);
      const ctrl0 = await pullSyncControl(myGen);
      if (ctrl0?.superseded || myGen !== localSyncGen) {
        if (trackDraft) await apiReq('DELETE', `/api/companies?id=${comp.id}&draftOnly=1&keepBackup=0`).catch(() => {});
        return;
      }
      if (ctrl0?.abort || stopped) {
        if (trackDraft) await apiReq('DELETE', `/api/companies?id=${comp.id}&draftOnly=1&keepBackup=0`).catch(() => {});
        await syncReport({ status: 'stopped', companyId: 0, companyName: '', voen: '', verificationCode: '', message: 'Yeniləmə dayandırıldı.' });
        return;
      }

      const part = partitionForSessionKey(comp.sessionKey);
      const wantShow = ctrl0 ? Boolean(ctrl0.desiredVisible) : initShow;
      const portals = cmd.portals || comp.syncPortals || { vergi: true, emas: true, isb: false, gomruk: false };
      const needFreshLogin = cmd.freshLogin !== false;
      const promoteActiveDraftIfNeeded = async () => {
        if (!trackDraft || comp.isDraft === false) {
          trackDraft = false;
          return;
        }
        const pRes = await apiReq('POST', '/api/companies/promote-draft', { id: comp.id }).catch(() => null);
        if (pRes?.ok && pRes.company) {
          Object.assign(comp, pRes.company, { isDraft: false });
          trackDraft = false;
          await syncReport({
            promotedDraftId: comp.id,
            companyId: comp.id,
            companyName: comp.name,
            voen: comp.voen,
          });
        }
      };
      const cleanupUnpromotedDraft = async () => {
        if (!trackDraft || comp.isDraft === false) return;
        const deadId = comp.id;
        trackDraft = false;
        rolledBackAnyDraft = true;
        await apiReq('DELETE', `/api/companies?id=${deadId}&draftOnly=1&keepBackup=0`).catch(() => {});
        if (!wantShow && portalWin && !portalWin.isDestroyed()) {
          try { portalWin.destroy(); } catch (_) {}
          portalWin = null;
        }
      };

      activeSyncQueueMeta = { companyIndex: ci + 1, companyTotal: queue.length };

      await syncReport({
        status: 'running',
        companyId: comp.id,
        companyName: comp.name,
        voen: comp.voen,
        verificationCode: '',
        notes: {},
        steps: {
          auth: needFreshLogin ? 'Təmiz giriş hazırlanır...' : 'Hazırlanır',
          vergi: portals.vergi ? 'Növbədə' : 'Seçilməyib',
          emas: portals.emas ? 'Növbədə' : 'Seçilməyib',
          isb: portals.isb ? 'Növbədə' : 'Seçilməyib',
          gomruk: portals.gomruk ? 'Növbədə' : 'Seçilməyib',
        },
        progress: {
          companyIndex: ci + 1,
          companyTotal: queue.length,
          portal: '',
          portalStepLabel: 'Hazırlanır',
          phase: 'starting',
          current: 0,
          total: 0,
          percent: null,
          newCount: 0,
          updatedCount: 0,
          unchangedCount: 0,
          portalTotalFound: 0,
          detailText: `${comp.name}: portal bağlantısı hazırlanır...`,
        },
        message: `${comp.name} yenilənir (${ci + 1}/${queue.length})...`,
        logLine: needFreshLogin
          ? `Başladıldı (təmiz giriş — pəncərə və sessiya yenilənir): ${comp.name} (${comp.voen})`
          : `Başladıldı: ${comp.name} (${comp.voen})`,
      });

      // Always close any leftover open portal window before starting so stale tabs never block retry
      if (portalWin && !portalWin.isDestroyed()) {
        try { portalWin.destroy(); } catch (_) {}
        portalWin = null;
      }
      if (needFreshLogin) {
        try {
          const pSession = session.fromPartition(part);
          await pSession.clearStorageData();
          await pSession.clearCache();
        } catch (_) {}
      }

      const vergiStartUrl = cmd.portalUrls?.vergi || PORTAL_URLS.vergi;
      const emasDefaultUrl = cmd.portalUrls?.emas || 'https://eroom.e-social.gov.az/core.dashboard';
      const isbStartUrl = cmd.portalUrls?.isb || PORTAL_URLS.isb;
      const gomrukStartUrl = cmd.portalUrls?.gomruk || PORTAL_URLS.gomruk;
      const firstPortalUrl = (portals.vergi || cmd.identifyOnly)
        ? vergiStartUrl
        : (portals.emas ? emasDefaultUrl : (portals.isb ? isbStartUrl : gomrukStartUrl));

      const win = openPortal(firstPortalUrl, { show: wantShow, partition: part, forceReload: true, recreate: true });
      const compNotes = [];
      let loadedInitial = false;
      let compOkPortals = 0;
      let compFailPortals = 0;

      try {

      // 1. VERGI (Qaimələr + ƏDV Bəyannamə Əlavə 1 Əvəzləşmə Excel)
      if (portals.vergi || cmd.identifyOnly) {
        const authRes = await ensurePortalAuthenticated(win, comp, 'vergi', vergiStartUrl, !loadedInitial, myGen, {
          preferManualPick: Boolean(cmd.identifyOnly),
          identifyOnly: Boolean(cmd.identifyOnly),
          initChoiceSeq: Number(ctrl0?.selectedChoice?.seq || 0),
        });
        loadedInitial = true;
        if (authRes.superseded || myGen !== localSyncGen) return;
        if (authRes.aborted) { await syncReport({ status: 'stopped', verificationCode: '', pickChoices: [], pickPortal: '' }); return; }
        if (authRes.ok && (authRes.pickMode === 'pick_only' || (!authRes.pickMode && cmd.identifyOnly))) {
          await dismissPortalModals(win, myGen);
          await maybeResolvePendingCompanyIdentity(win, comp, 'vergi', myGen, { voen: authRes.pickedVoen, name: authRes.pickedName });
          if (isPendingVoenStr(comp.voen)) {
            compFailPortals++; totalFailPortals++;
            lastFailMessage = 'Şirkətin VÖEN və adı portaldan oxunmadı.';
            await syncReport({
              identifyOnly: true,
              pickMode: 'pick_only',
              pickChoices: [],
              pickPortal: '',
              steps: { auth: '⚠ Şirkət oxunmadı', vergi: '⚠ Xəta' },
              message: lastFailMessage,
              logLine: lastFailMessage,
            });
            continue;
          }
          await promoteActiveDraftIfNeeded();
          try {
            if (win && !win.isDestroyed()) {
              await win.webContents.session.clearStorageData().catch(() => {});
              await win.webContents.session.clearCache().catch(() => {});
              if (!wantShow) {
                try { win.destroy(); } catch (_) {}
                if (portalWin === win) portalWin = null;
              }
            }
          } catch (_) {}
          compOkPortals++; totalOkPortals++; pickedOnlyCount++;
          const msgDone = `✓ Baza yaradıldı: ${comp.name} (VÖEN ${comp.voen}). İndi «📥 Məlumatı Topla» düyməsini sıxın.`;
          await syncReport({
            identifyOnly: true,
            pickMode: 'pick_only',
            companyId: comp.id,
            companyName: comp.name,
            voen: comp.voen,
            pickChoices: [],
            pickPortal: '',
            steps: {
              auth: `✓ ${comp.name}`,
              vergi: '✓ Baza hazırdır (Məlumat gözlənilir)',
              emas: portals.emas ? 'Hazırdır (Məlumat gözlənilir)' : 'Seçilməyib',
              isb: portals.isb ? 'Hazırdır (Məlumat gözlənilir)' : 'Seçilməyib',
              gomruk: portals.gomruk ? 'Hazırdır (Məlumat gözlənilir)' : 'Seçilməyib',
            },
            message: msgDone,
            companyDone: { id: comp.id, summary: '✓ Baza yaradıldı — «📥 Məlumatı Topla» gözləyir' },
            logLine: msgDone,
          });
          continue;
        }
        if (authRes.ok) {
          await dismissPortalModals(win, myGen);
          await maybeResolvePendingCompanyIdentity(win, comp, 'vergi', myGen, { voen: authRes.pickedVoen, name: authRes.pickedName });
          const vergiPeriod = parsePeriodChoice(cmd);
          const curVergiUrl = win && !win.isDestroyed() ? (win.webContents.getURL() || '') : '';
          const skipToEdvOnly = cmd.docType === 'vergi_evezlesen';
          let invOk = true;
          let invMsg = '';
          if (!skipToEdvOnly) {
            if ((!cmd.portalUrls?.vergi || cmd.portalUrls.vergi.includes('/eportal/')) && !curVergiUrl.includes('/eportal/invoice')) {
              const invRouteUrl = curVergiUrl.startsWith('http://127.0.0.1')
                ? new URL('/eportal/invoice', curVergiUrl).href
                : 'https://new.e-taxes.gov.az/eportal/invoice';
              await syncReport({
                portal: 'vergi',
                steps: { vergi: 'Gələn qaimələr açılır...' },
                message: `${comp.name}: Vergi → Gələn qaimələr bölməsinə keçilir...`,
                progress: { portal: 'vergi', portalStepLabel: 'Vergi · Qaimələr', phase: 'navigating', detailText: 'Gələn qaimələr səhifəsi açılır...' },
                logLine: 'Vergi: Reklam/bildirişlər bağlanır və Gələn qaimələr bölməsinə keçilir...',
              });
              await loadAndWait(win, invRouteUrl, 12000).catch(() => false);
              await sleepInterruptible(650, myGen);
              await dismissPortalModals(win, myGen);
              await win.webContents.executeJavaScript(`(() => {
                const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '').replace(/\\s+/g, ' ').trim();
                const vis = (el) => { if (!el) return false; const st = getComputedStyle(el); const r = el.getBoundingClientRect(); return st.visibility !== 'hidden' && st.display !== 'none' && r.width > 0 && r.height > 0; };
                const incBtn = [...document.querySelectorAll('button, [role="tab"], label, a')].filter(vis).find((el) => /^(gələnlər|gələn\\s*qaimələr)$/.test(foldAz(el.innerText || '')));
                if (incBtn) { incBtn.click(); return true; }
                return false;
              })()`).catch(() => false);
              await sleepInterruptible(400, myGen);
            }
            const qStepTxt = vergiPeriod.year ? `Qaimələr (${vergiPeriod.azLabel}) oxunur...` : 'Qaimələr oxunur...';
            await syncReport({
              portal: 'vergi',
              steps: { vergi: qStepTxt },
              message: `${comp.name}: Vergi qaimə siyahısı oxunur${vergiPeriod.year ? ` (${vergiPeriod.azTextLabel})` : ''}...`,
              progress: { portal: 'vergi', portalStepLabel: 'Vergi · Qaimə siyahısı', phase: 'listing', current: 0, total: 0, percent: null, detailText: 'Gələn və göndərilən qaimələr siyahısı oxunur...' },
              logLine: `Vergi qaimələri yoxlanılır${vergiPeriod.year ? ' (' + vergiPeriod.azTextLabel + ')' : ''}...`,
            });
            const invRes = await runAnalyzeInvoices({
              companyId: comp.id,
              portal: 'vergi',
              docType: 'both',
              dateFrom: vergiPeriod.dateFrom || cmd.dateFrom || null,
              dateTo: vergiPeriod.dateTo || cmd.dateTo || null,
              _fromAutoSync: true,
            }, true).catch((e) => ({ ok: false, error: e.message }));
            invOk = Boolean(invRes?.ok || invRes?.dbStats || invRes?.upToDate);
            invMsg = invRes?.dbStats
              ? `+${invRes.dbStats.new_count} yeni, ${invRes.dbStats.updated_count} yenilənən`
              : (invRes?.upToDate ? 'aktual' : (invRes?.error || 'məlumat oxunmadı'));
          }

          // ƏDV Əvəzləşmə & Xüsusi Modullar: yalnız öyrədilmiş (recorded-macro) yol varsa icra olunur; əks halda Gələn qaimələri çəkmir
          let edvMsg = '';
          let edvWarn = '';
          let edvNote = '';
          const vergiCustomFlows = activeFlows.filter((f) => f.portal === 'vergi' && !['gelen_qaime', 'geden_qaime'].includes(f.doc_type));
          const edvRecordedFlow = vergiCustomFlows.find((f) => {
            if (f.doc_type !== 'vergi_evezlesen') return false;
            try { return JSON.parse(f.steps_json || '{}').mode === 'recorded-macro'; } catch (_) { return false; }
          });
          const isLocalMockUrl = /^https?:\/\/127\.0\.0\.1[:/]/i.test(curVergiUrl);
          let hasMockEdvMenu = false;
          if (!edvRecordedFlow && isLocalMockUrl && !cmd.skipEdv) {
            hasMockEdvMenu = await win.webContents.executeJavaScript(`(() => {
              const t = String(document.body?.innerText || '').replace(/İ/g, 'i').toLowerCase();
              return /bəyannamə|əlavə\\s*dəyər\\s*vergisi|əlavə\\s*1/.test(t);
            })()`).catch(() => false);
          }
          const shouldRunEdv = !cmd.skipEdv && (Boolean(edvRecordedFlow) || skipToEdvOnly || (isLocalMockUrl && (hasMockEdvMenu || Boolean(cmd.syncPeriod))));
          if (shouldRunEdv) {
            if (edvRecordedFlow) {
              const edvRes = await runRecordedMacro(win, comp, edvRecordedFlow, {
                companyId: comp.id,
                syncPeriod: cmd.syncPeriod || null,
                dateFrom: cmd.dateFrom || null,
                dateTo: cmd.dateTo || null,
                _fromAutoSync: true,
              }, myGen).catch((e) => ({ ok: false, error: e.message }));
              if (myGen !== localSyncGen || edvRes?.aborted) break;
              if (edvRes?.ok) {
                const rCnt = Number(edvRes.rowCount || 0);
                const pLbl = edvRes.periodLabel || vergiPeriod.azLabel || 'sonuncu';
                edvMsg = edvRes.mode === 'no_vat_in_range' ? 'ƏDV bəyannaməsi yoxdur' : `Əvəzləşmə (${pLbl}): ${rCnt}`;
                if (edvRes.noteSummary) edvNote = edvRes.noteSummary;
                if (edvRes.warnSummary) edvWarn = edvRes.warnSummary;
              } else if (edvRes?.error) {
                edvWarn = edvRes.error;
                if (edvRes.noteSummary) edvNote = edvRes.noteSummary;
              }
            } else {
              if (isLocalMockUrl) {
                const edvRes = await runVergiEdvEvezlesme(win, comp, {
                  companyId: comp.id,
                  syncPeriod: cmd.syncPeriod || null,
                  dateFrom: cmd.dateFrom || null,
                  dateTo: cmd.dateTo || null,
                  _fromAutoSync: true,
                }, myGen).catch((e) => ({ ok: false, error: e.message }));
                if (edvRes?.ok) {
                  const rCnt = Number(edvRes.rowCount || 0);
                  const pLbl = edvRes.edvPeriod || vergiPeriod.azLabel || 'sonuncu';
                  edvMsg = `Əvəzləşmə (${pLbl}): ${rCnt}`;
                  if (edvRes.noteSummary) edvNote = edvRes.noteSummary;
                } else if (edvRes?.error) {
                  edvWarn = edvRes.error;
                }
              } else {
                edvWarn = 'ƏDV Əvəzləşmə yolu öyrədilməyib — "Yol Öyrət" düyməsi ilə bəyannamədən Excel-ə qədər yolu bir dəfə qeyd edin.';
                await syncReport({ logLine: `${comp.name} -> ${edvWarn}` });
              }
            }
          }

          // Run other saved Vergi flows (custom modules / recorded-macro or dom-table, excluding vergi_evezlesen)
          const extraFlows = vergiCustomFlows.filter((f) => f.doc_type !== 'vergi_evezlesen');
          for (const fl of extraFlows) {
            let st = {};
            try { st = JSON.parse(fl.steps_json || '{}'); } catch (_) {}
            if (st.mode === 'recorded-macro') {
              await syncReport({ steps: { vergi: `${fl.title || fl.doc_type}...` } });
              await runRecordedMacro(win, comp, fl, {
                companyId: comp.id,
                syncPeriod: cmd.syncPeriod || null,
                year: cmd.year || null,
                month: cmd.month || null,
                _fromAutoSync: true,
              }, myGen).catch(() => {});
            } else if (st.url && st.selector) {
              await syncReport({ steps: { vergi: `${fl.title || fl.doc_type}...` } });
              await loadAndWait(win, st.url, 14000);
              await sleepInterruptible(1600);
              await runExtract({ companyId: comp.id, portal: 'vergi', docType: fl.doc_type, frameIndex: Number(st.frameIndex || 0), selector: st.selector, saveToDb: true }).catch(() => {});
            }
          }

          const vOk = skipToEdvOnly ? Boolean(edvMsg && !edvWarn) : Boolean(invOk && !edvWarn);
          const vParts = [];
          if (!skipToEdvOnly && invMsg) vParts.push(`Qaimə: ${invMsg}`);
          if (edvMsg) vParts.push(edvMsg);
          if (edvWarn) vParts.push(`⚠ ƏDV: ${edvWarn}`);
          const vMsg = vParts.join(' · ') || 'məlumat oxunmadı';
          if (vOk) {
            await promoteActiveDraftIfNeeded();
            compOkPortals++; totalOkPortals++;
            await syncReport({
              steps: { vergi: `✓ ${vMsg}` },
              ...(edvNote ? { notes: { vergi: edvNote } } : {}),
              message: `${comp.name} · Vergi tamamlandı: ${vMsg}`,
              logLine: `Vergi: ${vMsg}${edvNote ? ` · Qeyd: ${edvNote}` : ''}`,
            });
            compNotes.push(`Vergi: ${vMsg}${edvNote ? ` (${edvNote})` : ''}`);
          } else {
            if (invOk && !skipToEdvOnly && !isPendingVoenStr(comp.voen)) {
              await promoteActiveDraftIfNeeded();
            }
            compFailPortals++; totalFailPortals++;
            lastFailMessage = vMsg;
            await syncReport({
              steps: { vergi: `⚠ ${vMsg}` },
              ...(edvNote ? { notes: { vergi: edvNote } } : {}),
              message: `${comp.name} · Vergi xəbərdarlığı: ${vMsg}`,
              logLine: `Vergi xətası: ${vMsg}${edvNote ? ` · Qeyd: ${edvNote}` : ''}`,
            });
            compNotes.push(`Vergi: ⚠ ${vMsg}`);
          }
        } else {
          compFailPortals++; totalFailPortals++;
          lastFailMessage = authRes.error || 'Vergi girişi alınmadı';
          await syncReport({ steps: { vergi: `⚠ ${lastFailMessage}` }, logLine: `Vergi xətası: ${authRes.error}` });
          compNotes.push('Vergi: ⚠ giriş alınmadı');
        }
      }

      // 2. EMAS (Hesabı dəyiş -> VÖEN -> Qüvvədə olan əmək müqavilələri -> Dəyişiklik -> Etibarlı xitam əmrləri)
      if (portals.emas) {
        const ctrlE = await pullSyncControl(myGen);
        if (ctrlE?.superseded || myGen !== localSyncGen) return;
        if (ctrlE?.abort) { await syncReport({ status: 'stopped', verificationCode: '' }); return; }

        const emasStartUrl = cmd.portalUrls?.emas || emasDefaultUrl;
        const authRes = await ensurePortalAuthenticated(win, comp, 'emas', emasStartUrl, !loadedInitial, myGen);
        loadedInitial = true;
        if (authRes.superseded || myGen !== localSyncGen) return;
        if (authRes.aborted) { await syncReport({ status: 'stopped', verificationCode: '' }); return; }

        if (authRes.ok) {
          await dismissPortalModals(win, myGen);
          await maybeResolvePendingCompanyIdentity(win, comp, 'emas', myGen);

          const collapseAccountDropdown = async () => {
            await win.webContents.executeJavaScript(`(() => {
              const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '').replace(/\\s+/g, ' ').trim();
              const vis = (el) => { if (!el) return false; const st = getComputedStyle(el); const r = el.getBoundingClientRect(); return st.visibility !== 'hidden' && st.display !== 'none' && r.width > 0 && r.height > 0; };
              const searchOpen = [...document.querySelectorAll('input')].some((el) => vis(el) && el.getBoundingClientRect().left < 480 && /hesab\\s*üzrə\\s*axtar|axtar|search/.test(foldAz(el.placeholder || '')));
              const listOpen = searchOpen || /fiziki\\s*\\/\\s*hüquqi\\s*şəxs\\s*hesablar/.test(foldAz(document.body?.innerText || ''));
              if (!listOpen) return false;
              const btn = [...document.querySelectorAll('button, a, li, div, span')]
                .filter((el) => vis(el) && el.getBoundingClientRect().left < 460 && /^hesabı\\s*dəyiş$/.test(foldAz(el.innerText || '')))
                .sort((a, b) => a.children.length - b.children.length)[0];
              if (btn) { (btn.closest('button, a, li, [role="button"]') || btn).click(); return true; }
              return false;
            })()`).catch(() => false);
          };

          const getEmasPageSig = async () => win.webContents.executeJavaScript(`(() => {
            let reportId = '';
            let hasRows = false;
            for (const el of document.querySelectorAll('*')) {
              const t = el.__vue__?.$root?.$refs?.magusBiTable || (el.__vue__?.reportId && Array.isArray(el.__vue__?.temp) ? el.__vue__ : null);
              if (t && t.reportId) {
                reportId = String(t.reportId);
                hasRows = Array.isArray(t.temp) && t.temp.length > 0;
                break;
              }
            }
            const sp = new URLSearchParams(location.search);
            if (!reportId && sp.get('reportId')) reportId = String(sp.get('reportId'));
            const hasDomTable = Boolean(document.querySelector('#documentListTable, table tbody tr'));
            const spinning = Boolean(document.querySelector('.ant-spin-spinning, .v-progress-circular, .spinner-border:not(.d-none), .magus-loader'));
            return { url: location.href, reportId, hasRows, hasDomTable, spinning };
          })()`).catch(() => ({ url: '', reportId: '', hasRows: false, hasDomTable: false, spinning: false }));

          const waitForEmasSectionReady = async (prevSig, timeoutMs = 8000) => {
            const t0 = Date.now();
            while (Date.now() - t0 < timeoutMs && !stopped && myGen === localSyncGen) {
              if (!win || win.isDestroyed()) return false;
              if (!win.webContents.isLoading()) {
                const sig = await getEmasPageSig();
                const changed = sig.url !== prevSig.url || (sig.reportId && sig.reportId !== prevSig.reportId);
                if ((changed || sig.reportId) && !sig.spinning) {
                  await sleepInterruptible(650, myGen);
                  return true;
                }
              }
              if (!(await sleepInterruptible(420, myGen))) return false;
            }
            await sleepInterruptible(400, myGen);
            return true;
          };

          const clickSectionInDom = async (sec, useSecondary = false) => win.webContents.executeJavaScript(`((cfg) => {
            const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '').replace(/\\s+/g, ' ').trim();
            const vis = (el) => { if (!el) return false; const st = getComputedStyle(el); const r = el.getBoundingClientRect(); return st.visibility !== 'hidden' && st.display !== 'none' && r.width > 0 && r.height > 0; };
            const rx = new RegExp(cfg.pattern, 'i');
            const exRx = cfg.exclude ? new RegExp(cfg.exclude, 'i') : null;
            const matchTxt = (raw) => {
              const f = foldAz(raw);
              if (!f || f.length > 140) return false;
              if (exRx && exRx.test(f)) return false;
              return rx.test(f);
            };

            // 1. Visible sidebar or nav menu links
            const visLinks = [...document.querySelectorAll('a, li, button, [role="menuitem"], .nav-link, .menu-item, span, div')]
              .filter((el) => {
                if (!vis(el) || el.closest('#__pmFloatingBar')) return false;
                if (el.children.length > 4) return false;
                return matchTxt(el.innerText || '');
              })
              .sort((a, b) => {
                const aSide = a.getBoundingClientRect().left < 460 ? 0 : 1;
                const bSide = b.getBoundingClientRect().left < 460 ? 0 : 1;
                if (aSide !== bSide) return aSide - bSide;
                const aTag = /^(A|BUTTON|LI)$/.test(a.tagName) ? 0 : 1;
                const bTag = /^(A|BUTTON|LI)$/.test(b.tagName) ? 0 : 1;
                if (aTag !== bTag) return aTag - bTag;
                return (a.innerText || '').trim().length - (b.innerText || '').trim().length;
              });

            for (const el of visLinks) {
              const card = el.closest('.card, [class*="card"], [class*="box"], [class*="tile"], [class*="widget"]');
              if (card && el.getBoundingClientRect().left >= 400) {
                const goBtn = [...card.querySelectorAll('a, button')].find((b) => vis(b) && /keçid\\s*et|daxil\\s*ol|bax|aç/.test(foldAz(b.innerText || '')));
                if (goBtn) {
                  goBtn.scrollIntoView({ block: 'center' });
                  goBtn.click();
                  return { ok: true, via: 'dashboard_card', text: (el.innerText || '').trim() };
                }
              }
              const clickTarget = el.closest('a, button, li, [role="menuitem"]') || el;
              if (clickTarget && (clickTarget.innerText || '').trim().length < 220) {
                clickTarget.scrollIntoView({ block: 'center' });
                clickTarget.click();
                return { ok: true, via: 'menu_click', text: (el.innerText || '').trim() };
              }
            }

            // 2. Hidden direct <a href="..."> in collapsed sidebar submenus
            const hiddenA = [...document.querySelectorAll('a[href]')]
              .filter((a) => {
                const href = String(a.getAttribute('href') || '').trim();
                if (!href || href === '#' || /^javascript:/i.test(href)) return false;
                return matchTxt(a.textContent || a.getAttribute('title') || '');
              })
              .sort((a, b) => (a.textContent || '').trim().length - (b.textContent || '').trim().length)[0];
            if (hiddenA) {
              return { ok: true, via: 'hidden_href', navUrl: hiddenA.href, text: (hiddenA.textContent || '').trim() };
            }

            return { ok: false };
          })(${JSON.stringify({
            pattern: useSecondary ? sec.secondaryRx : sec.primaryRx,
            exclude: sec.excludeRx,
          })})`).catch(() => ({ ok: false }));

          const expandEmasSidebarParents = async (parentRx) => win.webContents.executeJavaScript(`((pat) => {
            const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '').replace(/\\s+/g, ' ').trim();
            const vis = (el) => { if (!el) return false; const st = getComputedStyle(el); const r = el.getBoundingClientRect(); return st.visibility !== 'hidden' && st.display !== 'none' && r.width > 0 && r.height > 0; };
            const rx = new RegExp(pat, 'i');
            let clicked = 0;
            const parents = [...document.querySelectorAll('a, button, li, [role="menuitem"], .nav-link, div, span')]
              .filter((el) => {
                if (!vis(el) || el.closest('#__pmFloatingBar')) return false;
                const r = el.getBoundingClientRect();
                if (r.left > 460) return false;
                const f = foldAz(el.innerText || '');
                if (!f || f.length > 65) return false;
                if (/hesabı\\s*dəyiş|çıxış|təlimat|vətəndaş/.test(f)) return false;
                if (el.children.length > 3) return false;
                return rx.test(f);
              })
              .sort((a, b) => a.children.length - b.children.length);
            const seen = new Set();
            for (const p of parents) {
              const tgt = p.closest('a, button, li, [role="menuitem"]') || p;
              if (seen.has(tgt)) continue;
              const isExpanded = tgt.getAttribute('aria-expanded') === 'true' || tgt.classList.contains('open') || tgt.classList.contains('active');
              if (isExpanded) continue;
              seen.add(tgt);
              tgt.click();
              clicked++;
              if (clicked >= 4) break;
            }
            return clicked;
          })(${JSON.stringify(parentRx)})`).catch(() => 0);

          const EMAS_SECTIONS = [
            {
              docType: 'emas_muqavile',
              label: 'Qüvvədə olan əmək müqavilələri',
              shortLabel: 'Qüvvədə müqavilələr',
              primaryRx: 'qüvvədə\\s*olan\\s*əmək\\s*müqavil|qüvvədə\\s*müqavil',
              secondaryRx: 'əmək\\s*müqavilələri$',
              excludeRx: 'gözləyən|ləğv|xitam|dəyişiklik|arxiv|etibarsız',
              parentRx: 'əmək\\s*müqavil|müqavilə|əmas|sənəd|kadr|reyestr',
            },
            {
              docType: 'emas_deyisiklik',
              label: 'Əmək müqaviləsinə dəyişiklik',
              shortLabel: 'Müqaviləyə dəyişiklik',
              primaryRx: 'əmək\\s*müqavil.{0,14}dəyişiklik|müqaviləyə\\s*dəyişiklik|müqavilələrə\\s*dəyişiklik',
              secondaryRx: 'dəyişiklik.{0,14}müqavil|qüvvədə.{0,12}dəyişiklik|etibarlı.{0,12}dəyişiklik',
              excludeRx: 'gözləyən|ləğv|etibarsız|yeni\\s*yarat',
              parentRx: 'əmək\\s*müqavil|müqavilə|dəyişiklik|əmas|sənəd|kadr',
            },
            {
              docType: 'emas_xitam',
              label: 'Etibarlı xitam əmrləri',
              shortLabel: 'Etibarlı xitam əmrləri',
              primaryRx: 'etibarlı\\s*xitam|xitam\\s*əmrlər|əmək\\s*müqavil.{0,14}xitam',
              secondaryRx: 'xitam',
              excludeRx: 'gözləyən|ləğv|etibarsız|yeni\\s*yarat',
              parentRx: 'xitam|əmr|əmək\\s*müqavil|əmas|sənəd|kadr',
            },
          ];

          await collapseAccountDropdown();
          await sleepInterruptible(350, myGen);

          let emasNewTotal = 0;
          let emasUpdTotal = 0;
          let emasSectionsOk = 0;
          let emasSectionsTried = 0;
          const emasSecNotes = [];

          for (const sec of EMAS_SECTIONS) {
            const ctrlSec = await pullSyncControl(myGen);
            if (ctrlSec?.superseded || myGen !== localSyncGen) return;
            if (ctrlSec?.abort) { await syncReport({ status: 'stopped', verificationCode: '' }); return; }

            emasSectionsTried++;
            await syncReport({
              portal: 'emas',
              steps: { emas: `${sec.shortLabel} (${emasSectionsTried}/${EMAS_SECTIONS.length}) açılır...` },
              message: `${comp.name} · ƏMAS (${emasSectionsTried}/${EMAS_SECTIONS.length}): «${sec.label}» açılır...`,
              progress: {
                portal: 'emas',
                portalStepLabel: `ƏMAS (${emasSectionsTried}/${EMAS_SECTIONS.length} · ${sec.shortLabel})`,
                phase: 'navigating',
                current: emasSectionsTried - 1,
                total: EMAS_SECTIONS.length,
                percent: Math.round(((emasSectionsTried - 1) / EMAS_SECTIONS.length) * 100),
                newCount: emasNewTotal,
                updatedCount: emasUpdTotal,
                detailText: `«${sec.label}» bölməsinə keçilir...`,
              },
              logLine: `ƏMAS: «${sec.label}» bölməsinə keçilir...`,
            });

            const secFlow = activeFlows.find((f) => f.portal === 'emas' && f.doc_type === sec.docType);
            let secSteps = {};
            try { secSteps = JSON.parse(secFlow?.steps_json || '{}'); } catch (_) {}

            const prevSig = await getEmasPageSig();
            let navigated = false;
            let usedSavedFlow = false;

            if (!cmd.portalUrls?.emas && secSteps.url && secSteps.url.includes('e-social.gov.az') && !secSteps.url.endsWith('/core.dashboard')) {
              await loadAndWait(win, secSteps.url, 12000).catch(() => false);
              await dismissPortalModals(win, myGen);
              await waitForEmasSectionReady(prevSig, 6500);
              const sigAfter = await getEmasPageSig();
              if (sigAfter.reportId || sigAfter.hasDomTable) {
                navigated = true;
                usedSavedFlow = true;
              }
            }

            if (!navigated) {
              const tryNavigatePasses = async () => {
                await dismissPortalModals(win, myGen);
                await collapseAccountDropdown();
                let hit = await clickSectionInDom(sec, false);
                if (!hit.ok) {
                  await dismissPortalModals(win, myGen);
                  const expCnt = await expandEmasSidebarParents(sec.parentRx);
                  if (expCnt > 0) {
                    await sleepInterruptible(550, myGen);
                    hit = await clickSectionInDom(sec, false);
                  }
                }
                if (!hit.ok) {
                  hit = await clickSectionInDom(sec, true);
                }
                if (hit.ok) {
                  if (hit.navUrl) {
                    await loadAndWait(win, hit.navUrl, 12000).catch(() => false);
                  }
                  await waitForEmasSectionReady(prevSig, 7500);
                  await dismissPortalModals(win, myGen);
                  return true;
                }
                return false;
              };

              navigated = await tryNavigatePasses();
              if (!navigated && !cmd.portalUrls?.emas) {
                const curU = win && !win.isDestroyed() ? (win.webContents.getURL() || '') : '';
                if (!curU.includes('/core.dashboard')) {
                  await loadAndWait(win, emasDefaultUrl, 12000).catch(() => false);
                  await sleepInterruptible(700, myGen);
                  await dismissPortalModals(win, myGen);
                  navigated = await tryNavigatePasses();
                }
              }
            }

            if (!navigated && !cmd.portalUrls?.emas) {
              await syncReport({ logLine: `ƏMAS: «${sec.label}» menyuda tapılmadı — növbəti bölməyə keçilir.` });
              continue;
            }

            await syncReport({
              portal: 'emas',
              steps: { emas: `${sec.shortLabel} (${emasSectionsTried}/${EMAS_SECTIONS.length}) oxunur...` },
              message: `${comp.name} · ƏMAS (${emasSectionsTried}/${EMAS_SECTIONS.length}): «${sec.label}» oxunur...`,
              progress: {
                portal: 'emas',
                portalStepLabel: `ƏMAS (${emasSectionsTried}/${EMAS_SECTIONS.length} · ${sec.shortLabel})`,
                phase: 'listing',
                detailText: `«${sec.label}» siyahısı və sənədlər oxunur...`,
              },
              logLine: `ƏMAS: «${sec.label}» oxunur...`,
            });

            const emRes = await runAnalyzeInvoices({
              companyId: comp.id,
              portal: 'emas',
              docType: sec.docType,
              reportId: usedSavedFlow ? (secSteps.reportId || '') : '',
              attributes: usedSavedFlow ? (secSteps.attributes || {}) : {},
              _fromAutoSync: true,
              secLabel: sec.shortLabel,
              secIndex: emasSectionsTried,
              secTotal: EMAS_SECTIONS.length,
            }, true).catch((e) => ({ ok: false, error: e.message }));

            if (emRes?.ok) {
              emasSectionsOk++;
              const nNew = Number(emRes.dbStats?.new_count || 0);
              const nUpd = Number(emRes.dbStats?.updated_count || 0);
              emasNewTotal += nNew;
              emasUpdTotal += nUpd;
              const sTxt = emRes.dbStats
                ? `+${nNew} yeni${nUpd ? `, ${nUpd} yenilənən` : ''}`
                : (emRes.empty ? '0 sənəd' : 'aktual');
              emasSecNotes.push(`${sec.shortLabel}: ${sTxt}`);
              await syncReport({ logLine: `ƏMAS · ${sec.label}: ${sTxt}` });
            } else {
              await syncReport({ logLine: `ƏMAS · ${sec.label} xətası: ${emRes?.error || 'oxunmadı'}` });
            }
          }

          // Run any custom ƏMAS recorded-macro flows (custom modules added under ƏMAS)
          const emasMacroFlows = activeFlows.filter((f) => f.portal === 'emas' && (() => { try { return JSON.parse(f.steps_json || '{}').mode === 'recorded-macro'; } catch (_) { return false; } })());
          for (const fl of emasMacroFlows) {
            const rMac = await runRecordedMacro(win, comp, fl, {
              companyId: comp.id,
              syncPeriod: cmd.syncPeriod || null,
              year: cmd.year || null,
              month: cmd.month || null,
              _fromAutoSync: true,
            }, myGen).catch(() => null);
            if (rMac?.ok) {
              emasSectionsOk++;
              emasSectionsTried++;
              emasNewTotal += Number(rMac.dbStats?.new_count || 0);
              emasUpdTotal += Number(rMac.dbStats?.updated_count || 0);
              emasSecNotes.push(`${fl.title || fl.doc_type}: ${rMac.rowCount || 0} sətir`);
            }
          }

          if (emasSectionsOk > 0) {
            await promoteActiveDraftIfNeeded();
            compOkPortals++; totalOkPortals++;
            const eMsg = (emasNewTotal > 0 || emasUpdTotal > 0)
              ? `+${emasNewTotal} yeni, ${emasUpdTotal} yenilənən (${emasSectionsOk}/${emasSectionsTried} bölmə)`
              : `aktual (${emasSectionsOk}/${emasSectionsTried} bölmə)`;
            await syncReport({ steps: { emas: `✓ ${eMsg}` }, logLine: `ƏMAS tamamlandı: ${emasSecNotes.join(' · ')}` });
            compNotes.push(`ƏMAS: ${eMsg}`);
          } else {
            compFailPortals++; totalFailPortals++;
            const eMsg = 'ƏMAS bölmələri tapılmadı (Qüvvədə olan əmək müqavilələri / Dəyişiklik / Xitam)';
            lastFailMessage = eMsg;
            await syncReport({ steps: { emas: `⚠ bölmə tapılmadı` }, logLine: `ƏMAS xətası: ${eMsg}` });
            compNotes.push(`ƏMAS: ⚠ bölmə tapılmadı`);
          }
        } else {
          compFailPortals++; totalFailPortals++;
          lastFailMessage = authRes.error || 'ƏMAS girişi alınmadı';
          await syncReport({ steps: { emas: `⚠ ${lastFailMessage}` }, logLine: `ƏMAS xətası: ${authRes.error}` });
          compNotes.push('ƏMAS: ⚠ giriş alınmadı');
        }
      }

      // 3. ISB
      if (portals.isb) {
        const isbFlows = activeFlows.filter((f) => f.portal === 'isb');
        let isbSteps = {};
        try { isbSteps = JSON.parse(isbFlows[0]?.steps_json || '{}'); } catch (_) {}
        const isbUrl = cmd.portalUrls?.isb || isbSteps.url || isbStartUrl;
        const authRes = await ensurePortalAuthenticated(win, comp, 'isb', isbUrl, !loadedInitial, myGen);
        loadedInitial = true;
        if (authRes.superseded || myGen !== localSyncGen) return;
        if (authRes.aborted) { await syncReport({ status: 'stopped', verificationCode: '' }); return; }
        if (authRes.ok) {
          await dismissPortalModals(win, myGen);
          await maybeResolvePendingCompanyIdentity(win, comp, 'isb', myGen);
          let ran = 0;
          let isbNew = 0;
          let isbUpd = 0;
          let isbTotalRows = 0;
          let isbNotes = [];

          // Built-in: İşçilərin siyahısı/Üzləşmə + "Məlumatları üzləşdir" + Export Excel import (reusing shared parseDownloadedExcelFile / downloadPortalExcel)
          const hasCustomIscilerFlow = isbFlows.some((f) => f.doc_type === 'isb_isciler' && (() => { try { return Boolean(JSON.parse(f.steps_json || '{}').selector); } catch (_) { return false; } })());
          if (!hasCustomIscilerFlow) {
            await syncReport({
              portal: 'isb',
              steps: { isb: 'İşçilər/Üzləşmə açılır...' },
              message: `${comp.name} · İSB: «İşçilərin siyahısı / Üzləşmə» açılır...`,
              progress: { portal: 'isb', portalStepLabel: 'İSB · İşçilər / Üzləşmə', phase: 'navigating', current: 0, total: 0, percent: null, detailText: 'İşçilərin siyahısı / Üzləşmə bölməsi açılır...' },
              logLine: 'İSB: «İşçilərin siyahısının / ƏƏSMN ilə yoxlanması» bölməsi açılır...',
            });
            const tryOpenIsciler = async () => win.webContents.executeJavaScript(`(() => {
              const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '').replace(/\\s+/g, ' ').trim();
              const vis = (el) => { if (!el) return false; const st = getComputedStyle(el); const r = el.getBoundingClientRect(); return st.visibility !== 'hidden' && st.display !== 'none' && r.width > 0 && r.height > 0; };
              const bodyTxt = foldAz(document.body?.innerText || '');
              const hasReconcileBtn = [...document.querySelectorAll('button, a, [role="button"]')].some((el) => vis(el) && /məlumatlar[iı]\\s*üzləşd[iı]r/.test(foldAz(el.innerText || '')));
              if ((/işçilərin\\s*siyahısı\\s*\\/\\s*üzləşmə/.test(bodyTxt) && document.querySelector('table')) || hasReconcileBtn) {
                const thTxt = foldAz([...document.querySelectorAll('table th')].map((x) => x.innerText || x.textContent || '').join(' '));
                if (hasReconcileBtn || /f[iİı]n|tam\\s*ad|sığorta\\s*əmsal|doğum|xid\\.?\\s*müq/.test(thTxt)) return { status: 'already_open' };
              }
              const targetRx = /[iı]şç[iı]lər[iı]n\\s*s[iı]yah[iı]s[iı](?:n[iı]n)?\\s*\\/\\s*(?:üzləşmə|əəsmn(?:\\s*ilə\\s*yoxlanması)?)/;
              const cands = [...document.querySelectorAll('a, button, li, [role="button"], span, div')]
                .filter((el) => {
                  if (!vis(el) || el.closest('#__pmFloatingBar, [class*="star"], .fa-star')) return false;
                  const f = foldAz(el.innerText || '');
                  if (!f || f.length > 110) return false;
                  if (/əlavə\\s*siyahı/.test(f)) return false;
                  return targetRx.test(f);
                })
                .sort((a, b) => a.children.length - b.children.length || (a.innerText || '').length - (b.innerText || '').length);
              if (cands.length) {
                const leaf = cands[0];
                let tgt = leaf.closest('a, button, li, [role="button"]') || leaf;
                if (tgt.getBoundingClientRect().height > 120) tgt = leaf;
                tgt.scrollIntoView({ block: 'center' });
                const tr = tgt.getBoundingClientRect();
                tgt.click();
                return { status: 'clicked', text: (tgt.innerText || '').trim().slice(0, 80), point: { x: Math.round(tr.left + tr.width * 0.5), y: Math.round(tr.top + tr.height * 0.5) } };
              }
              // Fallback: search input "Axtarmaq istədiyiniz menu adını daxil edin" or MENYU
              const menuBtn = [...document.querySelectorAll('a, button, [role="button"], div, span')]
                .filter((el) => vis(el) && !el.closest('#__pmFloatingBar'))
                .find((el) => /^menyu$/.test(foldAz(el.innerText || '')));
              if (menuBtn && !window.__pmIsbMenuClicked) {
                window.__pmIsbMenuClicked = true;
                menuBtn.click();
                return { status: 'opened_menu' };
              }
              return { status: 'not_found' };
            })()`).catch(() => ({ status: 'err' }));

            let navRes = await tryOpenIsciler();
            if (navRes?.status === 'opened_menu') {
              await sleepInterruptible(700, myGen);
              navRes = await tryOpenIsciler();
            }
            // Wait up to 4.5s for transition; if tile click needed trusted mouse click, try hardware click once
            if (navRes?.status === 'clicked') {
              await waitInFlightLoad(win, 8000);
              await sleepInterruptible(1000, myGen);
              const stillDash = await win.webContents.executeJavaScript(`(() => {
                const f = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '');
                const txt = f(document.body?.innerText || '');
                return !/işçilərin\\s*siyahısı\\s*\\/\\s*üzləşmə/.test(txt) && !/məlumatlar[iı]\\s*üzləşd[iı]r/.test(txt);
              })()`).catch(() => false);
              if (stillDash && navRes.point) {
                await hwClickPoint(win, navRes.point, myGen);
                await waitInFlightLoad(win, 8000);
                await sleepInterruptible(1000, myGen);
              }
            }

            if (navRes?.status === 'clicked' || navRes?.status === 'already_open') {
              await dismissPortalModals(win, myGen);
              // Step 2: Click "Məlumatları üzləşdir" and wait until "Əməliyyat tamamlandı" finishes updating
              const recProbe = await win.webContents.executeJavaScript(`(() => {
                const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '').replace(/\\s+/g, ' ').trim();
                const vis = (el) => { if (!el) return false; const st = getComputedStyle(el); const r = el.getBoundingClientRect(); return st.visibility !== 'hidden' && st.display !== 'none' && r.width > 0 && r.height > 0; };
                const readStatus = () => {
                  const bodyTxt = String(document.body?.innerText || '');
                  const tm = bodyTxt.match(/Son\\s*üzləşmə\\s*vaxtı[\\s\\S]{0,60}?(\\d{2}\\.\\d{2}\\.\\d{4}\\s+\\d{2}:\\d{2}(?::\\d{2})?)/i);
                  const stMatch = bodyTxt.match(/Status[\\s\\r\\n]+([^\\r\\n]+)/i);
                  return { prevTime: tm ? tm[1].trim() : '', statusText: stMatch ? foldAz(stMatch[1]) : '' };
                };
                const btn = [...document.querySelectorAll('button, a, [role="button"], input[type="button"], input[type="submit"]')]
                  .filter(vis)
                  .find((el) => /məlumatlar[iı]\\s*üzləşd[iı]r/.test(foldAz(el.innerText || el.value || '')));
                const meta = readStatus();
                if (!btn) return { found: false, ...meta };
                const br = btn.getBoundingClientRect();
                btn.scrollIntoView({ block: 'center' });
                btn.click();
                return { found: true, ...meta, point: { x: Math.round(br.left + br.width * 0.5), y: Math.round(br.top + br.height * 0.5) } };
              })()`).catch(() => ({ found: false }));

              if (recProbe?.found) {
                await syncReport({
                  portal: 'isb',
                  steps: { isb: 'Məlumatlar üzləşdirilir...' },
                  message: `${comp.name} · İSB: «Məlumatları üzləşdir» icra olunur...`,
                  progress: { portal: 'isb', portalStepLabel: 'İSB · Üzləşmə yenilənir', phase: 'reconciling', detailText: 'ƏƏSMN məlumatları ilə üzləşmə gözlənilir...' },
                  logLine: 'İSB: «Məlumatları üzləşdir» klikləndi, yenilənmə gözlənilir...',
                });
                let sawPendingPhase = false;
                const prevRecTime = recProbe.prevTime || '';
                const recT0 = Date.now();
                let didHwRecClick = false;
                while (Date.now() - recT0 < 36000 && !stopped && myGen === localSyncGen) {
                  await sleepInterruptible(1600, myGen);
                  const pollRec = await win.webContents.executeJavaScript(`(() => {
                    const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '').replace(/\\s+/g, ' ').trim();
                    const vis = (el) => { if (!el) return false; const st = getComputedStyle(el); const r = el.getBoundingClientRect(); return st.visibility !== 'hidden' && st.display !== 'none' && r.width > 0 && r.height > 0; };
                    // Auto-confirm any "üzləşdirməyə əminsiniz" modal or dismiss completed alert
                    const mod = [...document.querySelectorAll('.modal.show, [role="dialog"], .swal2-container, .ant-modal')].find(vis);
                    if (mod) {
                      const mt = foldAz(mod.innerText || '');
                      if (!/hesab[iı]n[iı]z[iı]\\s*seç[iı]n|ç[ıi]x[ıi]ş/.test(mt)) {
                        const okBtn = [...mod.querySelectorAll('button, a')].filter(vis).find((b) => /^(bəli|təsdiq|ok|oldu|davam|bağla|yes|confirm)$/.test(foldAz(b.innerText || '')));
                        if (okBtn) okBtn.click();
                      }
                    }
                    const bodyTxt = String(document.body?.innerText || '');
                    const tm = bodyTxt.match(/Son\\s*üzləşmə\\s*vaxtı[\\s\\S]{0,60}?(\\d{2}\\.\\d{2}\\.\\d{4}\\s+\\d{2}:\\d{2}(?::\\d{2})?)/i);
                    const curTime = tm ? tm[1].trim() : '';
                    const stMatch = bodyTxt.match(/Status[\\s\\r\\n]+([^\\r\\n]+)/i);
                    const statusText = stMatch ? foldAz(stMatch[1]) : '';
                    const inProg = /gözlə|icra|davam|yüklən|sorğu|işlən|pend|process/.test(statusText) || Boolean(document.querySelector('.spinner-border, .ant-spin-spinning, .fa-spin'));
                    // Find refresh icon inside green Status box
                    if (inProg || (curTime && curTime === ${JSON.stringify(prevRecTime)})) {
                      const stBox = [...document.querySelectorAll('div, section, article, .card')].find((el) => {
                        if (!vis(el)) return false;
                        const t = foldAz(el.innerText || '');
                        return t.startsWith('status') && t.length < 140;
                      });
                      const refBtn = stBox ? [...stBox.querySelectorAll('button, a, [role="button"], i, svg')].find(vis) : null;
                      if (refBtn && (!window.__pmIsbStRefAt || Date.now() - window.__pmIsbStRefAt > 2600)) {
                        window.__pmIsbStRefAt = Date.now();
                        (refBtn.closest('button, a, [role="button"]') || refBtn).click();
                      }
                    }
                    return { curTime, statusText, inProg, done: /tamamland|uğurla|bitdi/.test(statusText) && !inProg };
                  })()`).catch(() => null);

                  if (pollRec?.inProg) sawPendingPhase = true;
                  if (!sawPendingPhase && !didHwRecClick && Date.now() - recT0 >= 1800 && (!pollRec?.curTime || pollRec.curTime === prevRecTime) && recProbe.point) {
                    didHwRecClick = true;
                    try {
                      win.webContents.focus();
                      win.webContents.sendInputEvent({ type: 'mouseMove', x: recProbe.point.x, y: recProbe.point.y });
                      win.webContents.sendInputEvent({ type: 'mouseDown', x: recProbe.point.x, y: recProbe.point.y, button: 'left', clickCount: 1 });
                      await sleepInterruptible(45, myGen);
                      if (win && !win.isDestroyed()) win.webContents.sendInputEvent({ type: 'mouseUp', x: recProbe.point.x, y: recProbe.point.y, button: 'left', clickCount: 1 });
                    } catch (_) {}
                  }
                  if (pollRec?.done) {
                    const timeChanged = Boolean(pollRec.curTime && prevRecTime && pollRec.curTime !== prevRecTime);
                    if (timeChanged || (sawPendingPhase && Date.now() - recT0 > 2200) || Date.now() - recT0 > 5500) {
                      break;
                    }
                  }
                }
                await waitInFlightLoad(win, 5000);
                await sleepInterruptible(600, myGen);
              }

              // Step 3: Wait up to 9s for table/Excel export toolbar or empty-table message
              const tWait = Date.now();
              let tableReady = null;
              while (Date.now() - tWait < 9000 && !stopped && myGen === localSyncGen) {
                tableReady = await (async () => {
                  const frames = win.webContents.mainFrame.framesInSubtree;
                  for (let fi = 0; fi < frames.length; fi++) {
                    const chk = await frames[fi].executeJavaScript(`(() => {
                      const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '');
                      const tbls = [...document.querySelectorAll('table')];
                      for (let ti = 0; ti < tbls.length; ti++) {
                        const tbl = tbls[ti];
                        const hTxt = foldAz([...tbl.querySelectorAll('th')].map((x) => x.innerText || x.textContent || '').join(' '));
                        if (/f[iİı]n|tam\\s*ad|sığorta\\s*əmsal|əmək\\s*haqq|vəzifə|xid\\.?\\s*müq|müq\\.\\s*n[oö]/.test(hTxt)) {
                          const rCnt = tbl.querySelectorAll('tbody tr').length;
                          const sel = tbl.id ? '#' + CSS.escape(tbl.id) : 'table';
                          return { ready: true, selector: sel, thCount: tbl.querySelectorAll('th').length, rowCount: rCnt };
                        }
                      }
                      const bTxt = foldAz(document.body?.innerText || '');
                      if (/məlumat\\s*(tapılmadı|yoxdur)/.test(bTxt)) return { ready: true, emptyText: true };
                      return null;
                    })()`).catch(() => null);
                    if (chk?.ready) return { ...chk, frameIndex: fi };
                  }
                  return null;
                })();
                if (tableReady?.ready) break;
                if (!(await sleepInterruptible(450, myGen))) break;
              }
              await dismissPortalModals(win, myGen);

              // Step 3A: Prefer portal's built-in green Excel download button (gets ALL rows & ALL columns including Status in one shot!)
              let excelImported = false;
              const excelBtnInfo = await (async () => {
                const frames = win.webContents.mainFrame.framesInSubtree;
                for (let fi = 0; fi < frames.length; fi++) {
                  const resBtn = await frames[fi].executeJavaScript(`(() => {
                    const foldAz = (s) => String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '').trim();
                    const vis = (el) => { if (!el) return false; const st = getComputedStyle(el); const r = el.getBoundingClientRect(); return st.visibility !== 'hidden' && st.display !== 'none' && r.width > 12 && r.height > 12; };
                    const bodyTxt = String(document.body?.innerText || '');
                    const tm = bodyTxt.match(/Son\\s*üzləşmə\\s*vaxtı[\\s\\S]{0,60}?(\\d{2}\\.\\d{2}\\.\\d{4}\\s+\\d{2}:\\d{2}(?::\\d{2})?)/i);
                    const syncDate = tm ? tm[1].trim() : '';
                    const mark = (btn, reason) => {
                      btn.setAttribute('data-pm-isb-excel', '1');
                      const r = btn.getBoundingClientRect();
                      return { found: true, reason, syncDate, point: { x: Math.round(r.left + r.width * 0.5), y: Math.round(r.top + r.height * 0.5) } };
                    };
                    const direct = [...document.querySelectorAll('button[title*="excel" i], a[title*="excel" i], [aria-label*="excel" i], button[class*="excel" i], a[class*="excel" i], [id*="excel" i], [data-action*="excel" i], .fa-file-excel, .fa-file-excel-o, [class*="file-excel"]')]
                      .map((el) => el.closest('button, a, [role="button"]') || el)
                      .find((el) => vis(el) && !el.closest('#__pmFloatingBar'));
                    if (direct) return mark(direct, 'direct_excel_attr');

                    // Locate the pagination toolbar row (contains page-size <select> like 10/50/100 or "1. səh" or < > arrows)
                    const pagerRows = [...document.querySelectorAll('div, nav, ul')].filter((box) => {
                      if (!vis(box) || box.closest('#__pmFloatingBar')) return false;
                      const br = box.getBoundingClientRect();
                      if (br.height > 80 || br.height < 20) return false;
                      const hasPagerText = /\\bsəh\\b/.test(foldAz(box.innerText || '')) || Boolean(box.querySelector('select'));
                      const btns = [...box.querySelectorAll('button, a, [role="button"]')].filter(vis);
                      return hasPagerText && btns.length >= 2;
                    }).sort((a, b) => a.getBoundingClientRect().height - b.getBoundingClientRect().height);

                    for (const row of pagerRows) {
                      const btns = [...row.querySelectorAll('button, a, [role="button"]')].filter((b) => vis(b) && !b.closest('#__pmFloatingBar'));
                      const greenBtn = btns.find((b) => {
                        const t = foldAz(b.innerText || '');
                        if (t.length > 10 || /^[<>\\d\\.]+$|^axtar/.test(t)) return false;
                        const bg = getComputedStyle(b).backgroundColor || '';
                        const m = bg.match(/rgb\\w*\\(\\s*(\\d+)\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)/i);
                        return m && Number(m[2]) > Number(m[1]) + 25 && Number(m[2]) > Number(m[3]) + 20;
                      });
                      if (greenBtn) return mark(greenBtn, 'green_toolbar_btn');
                    }
                    // Also scan all visible green icon buttons right above table
                    const allBtns = [...document.querySelectorAll('button, a[role="button"], a.btn')].filter((b) => vis(b) && !b.closest('#__pmFloatingBar'));
                    const greenAny = allBtns.find((b) => {
                      const t = foldAz(b.innerText || '');
                      if (t.length > 12 || /tamamland|status/.test(t)) return false;
                      const r = b.getBoundingClientRect();
                      if (r.width > 70 || r.height > 55) return false;
                      const bg = getComputedStyle(b).backgroundColor || '';
                      const m = bg.match(/rgb\\w*\\(\\s*(\\d+)\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)/i);
                      return m && Number(m[2]) > Number(m[1]) + 30 && Number(m[2]) > Number(m[3]) + 25 && Boolean(b.querySelector('svg, i, img'));
                    });
                    if (greenAny) return mark(greenAny, 'green_icon_btn');
                    return null;
                  })()`).catch(() => null);
                  if (resBtn?.found) return { ...resBtn, frameIndex: fi };
                }
                return null;
              })();

              if (excelBtnInfo?.found && win && !win.isDestroyed()) {
                await syncReport({
                  portal: 'isb',
                  steps: { isb: 'Excel endirilir...' },
                  message: `${comp.name} · İSB: Cədvəlin Excel faylı endirilir və oxunur...`,
                  progress: { portal: 'isb', portalStepLabel: 'İSB · Excel endirilir', phase: 'extracting', detailText: 'İSB cədvəli Excel kimi endirilir...' },
                  logLine: 'İSB: Cədvəlin Excel faylı endirilir və oxunur...',
                });
                let dlTempPath = '';
                try {
                  const tgtFrame = win.webContents.mainFrame.framesInSubtree[excelBtnInfo.frameIndex] || win.webContents.mainFrame;
                  const dlRes = await downloadPortalExcel(win, win, tgtFrame, { ...excelBtnInfo, attrSel: '[data-pm-isb-excel="1"]' }, myGen, 'isb');
                  dlTempPath = dlRes.completedPath || dlRes.dlTempPath || '';
                  if (dlRes.completedPath && fs.existsSync(dlRes.completedPath)) {
                    const parsed = await parseDownloadedExcelFile(dlRes.completedPath, 'isb_isciler');
                    if (parsed.headers.length >= 3 && parsed.rows.length > 0) {
                      const saveRes = await apiReq('POST', '/api/ext/extract-result', {
                        companyId: comp.id,
                        portal: 'isb',
                        docType: 'isb_isciler',
                        headers: parsed.headers,
                        rows: parsed.rows,
                        pagesRead: 1,
                        saveToDb: true,
                        meta: { syncDate: excelBtnInfo.syncDate || '', fromPortalExcel: true },
                      });
                      if (saveRes?.ok) {
                        const dbStats = saveRes.data?.dbStats || {};
                        ran++;
                        excelImported = true;
                        isbNew += Number(dbStats.new_count || 0);
                        isbUpd += Number(dbStats.updated_count || 0);
                        isbTotalRows += parsed.rows.length;
                        const txtNote = `Üzləşmə (Excel): ${parsed.rows.length} işçi (+${dbStats.new_count || 0} yeni, ${dbStats.updated_count || 0} yenilənən)`;
                        isbNotes.push(txtNote);
                        await syncReport({ logLine: `İSB: ${txtNote}` });
                      }
                    }
                  }
                } catch (dlErr) {
                  await syncReport({ logLine: `İSB Excel xətası (DOM fallback işə düşür): ${dlErr?.message || dlErr}` });
                } finally {
                  if (dlTempPath && fs.existsSync(dlTempPath)) {
                    try { fs.unlinkSync(dlTempPath); } catch (_) {}
                  }
                }
              }

              if (!excelImported && tableReady?.selector) {
                await syncReport({
                  portal: 'isb',
                  steps: { isb: 'İşçilər oxunur...' },
                  message: `${comp.name} · İSB: «İşçilərin siyahısı / Üzləşmə» cədvəli oxunur...`,
                  progress: { portal: 'isb', portalStepLabel: 'İSB · Cədvəl oxunur', phase: 'extracting', detailText: 'İşçi sətirləri oxunur və bazaya yazılır...' },
                  logLine: 'İSB: «İşçilərin siyahısı / Üzləşmə» cədvəli oxunur...',
                });
                const exRes = await runExtract({
                  companyId: comp.id,
                  portal: 'isb',
                  docType: 'isb_isciler',
                  frameIndex: Number(tableReady.frameIndex || 0),
                  selector: tableReady.selector,
                  maxPages: 50,
                  autoPaginate: true,
                  allowEmpty: true,
                  saveToDb: true,
                  _fromAutoSync: true,
                  stepTitle: 'İSB İşçilər',
                }).catch((e) => ({ ok: false, error: e.message }));
                if (exRes?.ok) {
                  ran++;
                  isbNew += Number(exRes.dbStats?.new_count || 0);
                  isbUpd += Number(exRes.dbStats?.updated_count || 0);
                  isbTotalRows += Number(exRes.rowCount || 0);
                  const txtNote = exRes.rowCount > 0
                    ? `Üzləşmə: ${exRes.rowCount} işçi (+${exRes.dbStats?.new_count || 0} yeni, ${exRes.dbStats?.updated_count || 0} yenilənən)`
                    : 'Üzləşmə: 0 işçi';
                  isbNotes.push(txtNote);
                  await syncReport({ logLine: `İSB: ${txtNote}` });
                } else {
                  isbNotes.push(`Üzləşmə xətası: ${exRes?.error || 'oxunmadı'}`);
                }
              } else if (!excelImported && tableReady?.emptyText) {
                ran++;
                isbNotes.push('Üzləşmə: 0 işçi');
              } else if (!excelImported) {
                isbNotes.push('Üzləşmə cədvəli tapılmadı');
              }
            } else {
              isbNotes.push('«İşçilərin siyahısı/Üzləşmə» linki tapılmadı');
            }
          }

          for (const fl of isbFlows) {
            let st = {};
            try { st = JSON.parse(fl.steps_json || '{}'); } catch (_) {}
            if (st.mode === 'recorded-macro') {
              const rMac = await runRecordedMacro(win, comp, fl, {
                companyId: comp.id,
                syncPeriod: cmd.syncPeriod || null,
                year: cmd.year || null,
                month: cmd.month || null,
                _fromAutoSync: true,
              }, myGen).catch(() => null);
              if (rMac?.ok) {
                ran++;
                isbNew += Number(rMac.dbStats?.new_count || 0);
                isbUpd += Number(rMac.dbStats?.updated_count || 0);
                isbTotalRows += Number(rMac.rowCount || 0);
                isbNotes.push(`${fl.title || fl.doc_type}: ${rMac.rowCount || 0} sətir`);
              }
            } else if (st.selector) {
              if (st.url) { await loadAndWait(win, st.url, 14000); await sleepInterruptible(1400); }
              const rEx = await runExtract({
                companyId: comp.id,
                portal: 'isb',
                docType: fl.doc_type,
                frameIndex: Number(st.frameIndex || 0),
                selector: st.selector,
                maxPages: 50,
                autoPaginate: true,
                saveToDb: true,
              }).catch(() => null);
              if (rEx?.ok) {
                ran++;
                isbNew += Number(rEx.dbStats?.new_count || 0);
                isbUpd += Number(rEx.dbStats?.updated_count || 0);
                isbTotalRows += Number(rEx.rowCount || 0);
                isbNotes.push(`${fl.title || fl.doc_type}: ${rEx.rowCount || 0} sətir`);
              }
            }
          }
          let xlSummaryNote = '';
          let xlSavedFile = '';
          if (ran > 0) {
            const xlSave = await apiReq('GET', `/api/documents/export-excel?companyId=${comp.id}&portal=isb&docType=isb_isciler&saveToFolder=1`).catch(() => null);
            if (xlSave?.ok && xlSave.fileName) {
              xlSavedFile = xlSave.fileName;
              const uCnt = Number(xlSave.uninsuredCount || 0);
              const uNames = Array.isArray(xlSave.uninsuredNames) ? xlSave.uninsuredNames : [];
              if (uCnt > 0) {
                const sample = uNames.slice(0, 4).join(', ') + (uNames.length > 4 ? ` (+${uNames.length - 4})` : '');
                xlSummaryNote = `Sığortalanmalı (${uCnt}): ${sample} · Excel: ${xlSavedFile}`;
                isbNotes.push(xlSummaryNote);
              } else {
                xlSummaryNote = `Hamısı sığortalı · Excel: ${xlSavedFile}`;
                isbNotes.push(xlSummaryNote);
              }
              await syncReport({ logLine: `İSB Excel hazırdır (${xlSavedFile}): ${uCnt > 0 ? `Sığortasız: ${uNames.join(', ')}` : 'Hamısı sığortalı (0 sığortasız)'}` });
            }
          }
          const iMsg = ran
            ? (isbTotalRows > 0 ? `+${isbNew} yeni, ${isbUpd} yenilənən (${isbTotalRows} işçi/sətir)` : 'aktual (0 işçi)')
            : (isbNotes[0] || 'məlumat tapılmadı');
          if (ran > 0) {
            await promoteActiveDraftIfNeeded();
            compOkPortals++; totalOkPortals++;
            await syncReport({
              steps: { isb: `✓ ${iMsg}` },
              notes: xlSummaryNote ? { isb: xlSummaryNote } : undefined,
              message: `${comp.name} · İSB tamamlandı: ${iMsg}`,
              progress: { portal: 'isb', portalStepLabel: 'İSB · Tamamlandı', phase: 'done', current: isbTotalRows, total: isbTotalRows, percent: 100, newCount: isbNew, updatedCount: isbUpd, portalTotalFound: isbTotalRows, detailText: `İSB: ${iMsg}${xlSummaryNote ? ` · ${xlSummaryNote}` : ''}` },
              logLine: `İSB tamamlandı: ${isbNotes.join(' · ')}`,
            });
            compNotes.push(`İSB: ${iMsg}${xlSavedFile ? ` · Excel: ${xlSavedFile}` : ''}`);
          } else {
            compFailPortals++; totalFailPortals++;
            lastFailMessage = `İSB: ${iMsg}`;
            await syncReport({ steps: { isb: `⚠ ${iMsg}` }, logLine: `İSB xətası: ${iMsg}` });
            compNotes.push(`İSB: ⚠ ${iMsg}`);
          }
        } else {
          compFailPortals++; totalFailPortals++;
          lastFailMessage = authRes.error || 'İSB girişi alınmadı';
          await syncReport({ steps: { isb: `⚠ ${lastFailMessage}` }, logLine: `İSB xətası: ${authRes.error}` });
          compNotes.push('İSB: ⚠ giriş alınmadı');
        }
      }

      // 4. GOMRUK
      if (portals.gomruk) {
        const gomrukFlows = activeFlows.filter((f) => f.portal === 'gomruk');
        let gomrukSteps = {};
        try { gomrukSteps = JSON.parse(gomrukFlows[0]?.steps_json || '{}'); } catch (_) {}
        const gomrukUrl = cmd.portalUrls?.gomruk || gomrukSteps.url || gomrukStartUrl;
        const authRes = await ensurePortalAuthenticated(win, comp, 'gomruk', gomrukUrl, !loadedInitial, myGen);
        loadedInitial = true;
        if (authRes.superseded || myGen !== localSyncGen) return;
        if (authRes.aborted) { await syncReport({ status: 'stopped', verificationCode: '' }); return; }
        if (authRes.ok) {
          await dismissPortalModals(win, myGen);
          await maybeResolvePendingCompanyIdentity(win, comp, 'gomruk', myGen);
          let ran = 0;
          for (let gi = 0; gi < gomrukFlows.length; gi++) {
            const fl = gomrukFlows[gi];
            let st = {};
            try { st = JSON.parse(fl.steps_json || '{}'); } catch (_) {}
            await syncReport({
              portal: 'gomruk',
              steps: { gomruk: `${fl.title || fl.doc_type} (${gi + 1}/${gomrukFlows.length})...` },
              message: `${comp.name} · Gömrük (${gi + 1}/${gomrukFlows.length}): «${fl.title || fl.doc_type}» oxunur...`,
              progress: { portal: 'gomruk', portalStepLabel: 'Gömrük', phase: 'extracting', current: gi + 1, total: gomrukFlows.length, percent: Math.round(((gi + 1) / gomrukFlows.length) * 100), detailText: `${fl.title || fl.doc_type} oxunur...` },
            });
            if (st.mode === 'recorded-macro') {
              const rMac = await runRecordedMacro(win, comp, fl, {
                companyId: comp.id,
                syncPeriod: cmd.syncPeriod || null,
                year: cmd.year || null,
                month: cmd.month || null,
                _fromAutoSync: true,
              }, myGen).catch(() => null);
              if (rMac?.ok) ran++;
            } else if (st.selector) {
              if (st.url) { await loadAndWait(win, st.url, 14000); await sleepInterruptible(1400); }
              await runExtract({ companyId: comp.id, portal: 'gomruk', docType: fl.doc_type, frameIndex: Number(st.frameIndex || 0), selector: st.selector, saveToDb: true, _fromAutoSync: true, stepTitle: fl.title || 'Gömrük' }).catch(() => {});
              ran++;
            }
          }
          const gMsg = ran ? `${ran} cədvəl yeniləndi` : 'yol yoxdur';
          if (ran > 0) {
            await promoteActiveDraftIfNeeded();
            compOkPortals++; totalOkPortals++;
            await syncReport({ steps: { gomruk: `✓ ${gMsg}` }, logLine: `Gömrük: ${gMsg}` });
            compNotes.push(`Gömrük: ${gMsg}`);
          } else {
            compFailPortals++; totalFailPortals++;
            lastFailMessage = 'Gömrük üçün aktiv yol seçilməyib';
            await syncReport({ steps: { gomruk: `⚠ ${gMsg}` }, logLine: `Gömrük: ${gMsg}` });
            compNotes.push(`Gömrük: ⚠ ${gMsg}`);
          }
        } else {
          compFailPortals++; totalFailPortals++;
          lastFailMessage = authRes.error || 'Gömrük girişi alınmadı';
          await syncReport({ steps: { gomruk: `⚠ ${lastFailMessage}` }, logLine: `Gömrük xətası: ${authRes.error}` });
          compNotes.push('Gömrük: ⚠ giriş alınmadı');
        }
      }

      if (compFailPortals > 0 || compOkPortals === 0) {
        failedCompanySet.add(comp.id);
      } else {
        failedCompanySet.delete(comp.id);
      }

      if (compOkPortals > 0) {
        const prefix = compFailPortals > 0 ? '⚠ Qismən: ' : '';
        await syncReport({ companyDone: { id: comp.id, summary: prefix + compNotes.join(' · ') } });
      }
      } finally {
        await cleanupUnpromotedDraft();
      }
      }
    } finally {
      activeSyncQueueMeta = null;
    }

    if (totalOkPortals === 0 && totalFailPortals === 0) {
      await syncReport({
        status: 'error',
        ...(rolledBackAnyDraft ? { companyId: 0, companyName: '', voen: '' } : {}),
        verificationCode: '',
        progress: { phase: 'error', percent: null, detailText: 'Heç bir portal seçilməyib.' },
        message: 'Heç bir portal (Vergi / ƏMAS / İSB / Gömrük) seçilməyib.',
        logLine: 'Xəta: yeniləmək üçün ən azı bir portal seçilməlidir.',
      });
    } else if (totalOkPortals === 0 && totalFailPortals > 0) {
      await syncReport({
        status: 'error',
        ...(rolledBackAnyDraft ? { companyId: 0, companyName: '', voen: '' } : {}),
        verificationCode: '',
        progress: { phase: 'error', detailText: lastFailMessage || 'Giriş və ya oxuma xətası baş verdi.' },
        message: lastFailMessage || 'Heç bir portaldan giriş/məlumat alınmadı — ASAN nömrə və İD-ni yoxlayın.',
        logLine: `Dayandırıldı (uğursuz): ${lastFailMessage || 'heç bir portaldan məlumat alınmadı'}`,
      });
    } else if (totalFailPortals > 0) {
      await syncReport({
        status: 'partial',
        verificationCode: '',
        progress: { phase: 'partial', percent: 100, detailText: `${totalOkPortals} portal uğurlu, ${totalFailPortals} xətalı` },
        message: `⚠ Qismən yeniləndi (${totalOkPortals} uğurlu, ${totalFailPortals} xətalı)`,
        logLine: `Qismən bitdi: ${totalOkPortals} portal uğurlu, ${totalFailPortals} portalda xəta (${lastFailMessage}).`,
      });
    } else if (pickedOnlyCount > 0 && pickedOnlyCount === queue.length) {
      await syncReport({
        status: 'done',
        verificationCode: '',
        identifyOnly: true,
        pickMode: 'pick_only',
        pickChoices: [],
        pickPortal: '',
        progress: { phase: 'done', percent: 100, detailText: `✓ Baza yaradıldı: ${queue[0]?.name || ''} — indi «📥 Məlumatı Topla» sıxın` },
        message: `✓ Baza yaradıldı (${queue[0]?.name || ''}) — indi «📥 Məlumatı Topla» düyməsini sıxın ✓`,
        logLine: `Baza yaradıldı və saxlanıldı (${queue.map((q) => `${q.name} (${q.voen})`).join(', ')}).`,
      });
    } else {
      await syncReport({
        status: 'done',
        verificationCode: '',
        progress: { phase: 'done', percent: 100, detailText: `Bütün seçilmiş portallar tamamlandı (${queue.length} baza)` },
        message: `Tamamlandı (${queue.length} baza yeniləndi) ✓`,
        logLine: `Bütün seçilmiş bazalar uğurla yeniləndi (${queue.length}).`,
      });
    }
  }

  async function runCommand(cmd) {
    if (!cmd) return;
    if (cmd.action === 'auto_sync_companies') return runAutoSyncCompanies(cmd);
    if (cmd.action === 'rec_start') return startRecording(cmd);
    if (cmd.action === 'rec_stop') return stopRecording({ fromOverlay: false });
    if (cmd.action === 'rec_cancel') return cancelRecording();
    if (cmd.action === 'run_recorded_flow') return runRecordedFlowByCmd(cmd);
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
    if (cmd.action === 'fetch_vergi_evezlesen') return runAnalyzeInvoices({ ...cmd, docType: 'vergi_evezlesen' }, true);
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

  const recentCommandIds = new Set();

  async function triggerCommand(cmd) {
    if (!cmd || !cmd.action) return { ok: false, error: 'Etibarsız əmr.' };
    if (cmd.commandId) {
      if (recentCommandIds.has(cmd.commandId)) return { ok: true, deduped: true };
      recentCommandIds.add(cmd.commandId);
      if (recentCommandIds.size > 50) {
        const first = recentCommandIds.values().next().value;
        recentCommandIds.delete(first);
      }
    }
    if (cmd.action === 'auto_sync_companies') {
      localSyncGen++;
      activeServerSyncGen = Number(cmd.syncGen || 0);
      // Immediately destroy any stuck open portal window so a retry unblocks cleanly
      if (portalWin && !portalWin.isDestroyed()) {
        cmd._portalWasOpen = true;
        try { portalWin.destroy(); } catch (_) {}
        portalWin = null;
      }
      if (cmdBusy && activeRunPromise) {
        await Promise.race([activeRunPromise, new Promise((r) => setTimeout(r, 2000))]).catch(() => {});
      }
      cmdBusy = false;
    }
    if (cmdBusy) {
      return { ok: false, busy: true, error: 'Başqa əməliyyat hələ davam edir.' };
    }
    cmdBusy = true;
    const myGen = localSyncGen;
    activeRunPromise = Promise.resolve()
      .then(() => runCommand(cmd))
      .catch(async (e) => {
        if (myGen !== localSyncGen) return;
        const msg = `Portal xətası: ${e?.message || e}`;
        await apiReq('POST', '/api/ext/error', { message: msg }).catch(() => {});
        if (cmd.action === 'auto_sync_companies') {
          await syncReport({ status: 'error', message: msg, logLine: msg });
        }
      })
      .finally(() => {
        if (myGen === localSyncGen) {
          cmdBusy = false;
          activeRunPromise = null;
        }
      });
    return { ok: true, started: true };
  }

  async function startBridgeLoop() {
    if (polling || stopped) return;
    polling = true;
    try {
      while (!stopped) {
        try {
          const res = await apiReq('GET', '/api/ext/poll?wait=25000&client=desktop').catch(() => null);
          if (stopped) break;
          if (!res) {
            await new Promise((r) => setTimeout(r, 1000));
            continue;
          }
          if (res.ok && res.command) {
            void triggerCommand(res.command);
          }
        } catch (_) {
          await new Promise((r) => setTimeout(r, 1000));
        }
      }
    } finally {
      polling = false;
    }
  }

  async function clearSession(sessionKey = null) {
    const targetPart = sessionKey ? partitionForSessionKey(sessionKey) : currentPartition;
    const pSession = session.fromPartition(targetPart);
    await pSession.clearStorageData();
    await pSession.clearCache();
    if (portalWin && !portalWin.isDestroyed() && targetPart === currentPartition) {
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
    ipcMain.on('pm-portal:rec-step', (_e, step) => {
      recordRecStep(step);
    });
    ipcMain.handle('pm-portal:rec-start', async (_e, opts) => startRecording(opts || {}));
    ipcMain.handle('pm-portal:rec-stop', async () => stopRecording({ fromOverlay: true }));
    ipcMain.handle('pm-portal:rec-cancel', async () => cancelRecording());
    ipcMain.handle('pm-portal:rec-get-state', () => getRecStateSnapshot());
    const detectFloatingDocType = async () => {
      if (!portalWin || portalWin.isDestroyed()) return 'both';
      const u = (portalWin.webContents.getURL() || '').toLowerCase();
      if (!u.includes('e-taxes.gov.az') && detectPortal(u) !== 'vergi') return 'both';
      if (/\/eportal\/invoice\b/.test(u)) return 'both';
      if (/\/declaration\/type\/vat|appendix-1/i.test(u)) return 'vergi_evezlesen';
      for (const item of getAllLiveFrames(portalWin)) {
        const isEdv = await item.frame.executeJavaScript(`(() => {
          const t = String(document.body?.innerText || '').replace(/İ/g, 'i').toLowerCase().replace(/\\u0307/g, '');
          return /əvəzləşdirmə\\s*üçün\\s*(elektron\\s*)?qaimə|əlavə\\s*dəyər\\s*vergisi|göndəril(ən|miş)\\s*bəyannamə/.test(t) && !/e-qaimə-faktura\\s*yarat/.test(t);
        })()`).catch(() => false);
        if (isEdv) return 'vergi_evezlesen';
      }
      return 'both';
    };
    ipcMain.handle('pm-portal:analyze-invoices', async () => {
      if (cmdBusy) return { ok: false, error: 'Başqa əməliyyat davam edir.' };
      cmdBusy = true;
      try {
        const dt = await detectFloatingDocType();
        return await runAnalyzeInvoices({ docType: dt, singleIfOpen: false }, false);
      } finally { cmdBusy = false; }
    });
    ipcMain.handle('pm-portal:fetch-full-invoices', async () => {
      if (cmdBusy) return { ok: false, error: 'Başqa yükləmə davam edir.' };
      cmdBusy = true;
      try {
        const dt = await detectFloatingDocType();
        return await runAnalyzeInvoices({ docType: dt, singleIfOpen: false }, true);
      } finally { cmdBusy = false; }
    });
    ipcMain.handle('pm-desktop:open-portal', (_e, url, opts) => {
      openPortal(url, opts || {});
      return { ok: true };
    });
    ipcMain.handle('pm-desktop:set-portal-visible', (_e, visible) => setVisible(Boolean(visible)));
    ipcMain.handle('pm-desktop:clear-portal-session', async (_e, sessionKey) => clearSession(sessionKey));
    ipcMain.handle('pm-desktop:get-portal-status', () => ({
      open: Boolean(portalWin && !portalWin.isDestroyed()),
      visible: currentVisible && Boolean(portalWin && !portalWin.isDestroyed()),
      url: portalWin && !portalWin.isDestroyed() ? portalWin.webContents.getURL() : '',
    }));
    ipcMain.handle('pm-portal:trigger-command', (_e, cmd) => triggerCommand(cmd));
  }

  function stop() {
    stopped = true;
    detachRecDownloadListener();
    try { if (portalWin && !portalWin.isDestroyed()) portalWin.close(); } catch (_) {}
    portalWin = null;
  }

  return {
    registerHandlers,
    startBridgeLoop,
    triggerCommand,
    openPortal,
    setVisible,
    clearSession,
    stop,
    getStatus: () => ({
      open: Boolean(portalWin && !portalWin.isDestroyed()),
      visible: currentVisible && Boolean(portalWin && !portalWin.isDestroyed()),
      url: portalWin && !portalWin.isDestroyed() ? portalWin.webContents.getURL() : '',
    }),
    baseUrl,
  };
}

module.exports = { createPortalEngine };
