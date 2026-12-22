(function () {
  if (window.__pmContentInstalled) return;
  window.__pmContentInstalled = true;

  // Keep MV3 Service Worker active whenever a portal tab is open in Chrome
  let pmPortalPort = null;
  function keepSwAlive() {
    try {
      pmPortalPort = chrome.runtime.connect({ name: 'pm-portal' });
      pmPortalPort.onDisconnect.addListener(() => { pmPortalPort = null; setTimeout(keepSwAlive, 1500); });
    } catch (_) { setTimeout(keepSwAlive, 3000); }
  }
  keepSwAlive();
  setInterval(() => {
    try { if (pmPortalPort) pmPortalPort.postMessage({ ping: Date.now() }); } catch (_) {}
  }, 10000);

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.__pmType !== 'JSON_CAPTURE') return;
    chrome.runtime.sendMessage({ type: 'PM_FORWARD_JSON', capture: event.data.capture }).catch(() => {});
  });

  function clean(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }

  function buildSelector(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id) return `#${CSS.escape(el.id)}`;
    const tag = el.tagName.toLowerCase();
    const cls = [...el.classList].filter((c) => c && !c.startsWith('__pm')).slice(0, 2).map((c) => `.${CSS.escape(c)}`).join('');
    return `${tag}${cls}`;
  }

  function startPicker(mode) {
    if (window.__pmCleanup) window.__pmCleanup();
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;pointer-events:none;border:3px solid #1565C0;background:rgba(21,101,192,0.14);z-index:2147483647;display:none;border-radius:4px;';
    document.body.appendChild(overlay);

    const targetFor = (el) => {
      if (!el) return null;
      if (el.closest('#__pmFloatingBar')) return null;
      if (mode === 'table') return el.closest('table, [role="grid"], .dx-datagrid, .ag-root-wrapper') || el;
      return el.closest('a, button, [role="button"], input, li') || el;
    };

    const onMove = (e) => {
      const t = targetFor(e.target);
      if (!t) { overlay.style.display = 'none'; return; }
      const r = t.getBoundingClientRect();
      overlay.style.display = 'block';
      overlay.style.left = `${r.left}px`;
      overlay.style.top = `${r.top}px`;
      overlay.style.width = `${r.width}px`;
      overlay.style.height = `${r.height}px`;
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
      chrome.runtime.sendMessage({
        type: 'PM_FORWARD_PICK',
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
      }).catch(() => {});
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
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'PM_PICK') startPicker(msg.mode || 'table');
  });

  // Floating quick bar only on top frame
  if (window === window.top && document.body) {
    const bar = document.createElement('div');
    bar.id = '__pmFloatingBar';
    bar.style.cssText = [
      'position:fixed', 'right:16px', 'bottom:16px', 'z-index:2147483646',
      'background:#0B2E59', 'color:#fff', 'padding:8px 12px', 'border-radius:10px',
      'box-shadow:0 6px 20px rgba(11,46,89,0.35)', 'font-family:Segoe UI,sans-serif',
      'font-size:12px', 'display:flex', 'align-items:center', 'gap:8px',
    ].join(';');
    bar.innerHTML = `
      <span style="font-weight:700;">PortalMonitor</span>
      <button id="__pmBtnAnalyze" style="background:#1565C0;color:#fff;border:none;border-radius:6px;padding:5px 10px;cursor:pointer;font-weight:600;">Tanıt / Analiz et</button>
      <button id="__pmBtnFullInv" style="background:#1E7B3C;color:#fff;border:none;border-radius:6px;padding:5px 10px;cursor:pointer;font-weight:600;">Yenilərini Yüklə</button>
      <span id="__pmStatusTxt" style="opacity:0.95;"></span>
      <button id="__pmBtnHideBar" title="Yığcamlaşdır" style="background:rgba(255,255,255,0.18);color:#fff;border:none;border-radius:6px;padding:3px 7px;cursor:pointer;font-weight:700;">–</button>
    `;
    document.body.appendChild(bar);

    bar.querySelector('#__pmBtnAnalyze').addEventListener('click', () => {
      const st = bar.querySelector('#__pmStatusTxt');
      st.textContent = 'Analiz edilir...';
      chrome.runtime.sendMessage({ type: 'PM_ANALYZE_INVOICES' }, (res) => {
        if (res?.ok && res.summary) {
          const s = res.summary;
          st.textContent = s.toFetchCount > 0
            ? `Bazada ${s.unchangedCount} var · Yeni: ${s.newCount}${s.changedCount ? ` (+${s.changedCount} yenilənən)` : ''}`
            : `✓ Baza aktualdır (${s.unchangedCount} qaimə)`;
        } else {
          st.textContent = `⚠ ${res?.error || 'Serverə qoşulmadı'}`;
        }
      });
    });

    bar.querySelector('#__pmBtnFullInv').addEventListener('click', () => {
      const st = bar.querySelector('#__pmStatusTxt');
      st.textContent = 'Yeni qaimələr yoxlanılır...';
      chrome.runtime.sendMessage({ type: 'PM_FETCH_FULL_INVOICES' }, (res) => {
        if (res?.upToDate) {
          st.textContent = `✓ Baza aktualdır (${res.summary?.unchangedCount || 0} qaimə)`;
        } else if (res?.ok && res.dbStats) {
          st.textContent = `✓ ${res.dbStats.new_count} yeni, ${res.dbStats.updated_count} yenilənən yazıldı`;
        } else {
          st.textContent = `⚠ ${res?.error || 'Serverə qoşulmadı'}`;
        }
      });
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
  }
})();
