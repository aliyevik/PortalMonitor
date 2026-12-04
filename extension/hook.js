/**
 * MAIN world hook: captures XHR and fetch JSON responses on gov portals,
 * keeps the latest e-taxes invoice list/detail in memory for full-invoice sync,
 * and posts metadata to content.js.
 */
(function () {
  if (window.__pmHookInstalled) return;
  window.__pmHookInstalled = true;
  window.__pmCapturedLists = [];

  function inspectPayload(url, status, txt) {
    if (!txt || txt.length < 20) return;
    let parsed = null;
    try { parsed = JSON.parse(txt); } catch (_) { return; }

    const u = String(url || '');
    if (u.includes('/invoice/find.inbox') || u.includes('/invoice/find.outbox')) {
      window.__pmLastInvoiceList = { url: u, time: Date.now(), data: parsed };
    }
    if (/\/v2\/invoice\/[^/?]+/.test(u) && parsed && Array.isArray(parsed.items)) {
      window.__pmLastInvoiceDetail = { url: u, time: Date.now(), data: parsed };
    }

    let arrayKey = null;
    let rowCount = 0;
    let sampleKeys = [];
    if (Array.isArray(parsed)) {
      rowCount = parsed.length;
      if (parsed[0] && typeof parsed[0] === 'object') sampleKeys = Object.keys(parsed[0]).slice(0, 14);
    } else if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (Array.isArray(v) && v.length > rowCount) {
          arrayKey = k;
          rowCount = v.length;
          if (v[0] && typeof v[0] === 'object') sampleKeys = Object.keys(v[0]).slice(0, 14);
        }
      }
    }
    window.postMessage({
      __pmType: 'JSON_CAPTURE',
      capture: {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        time: new Date().toLocaleTimeString('az-AZ'),
        url: u,
        status: Number(status || 200),
        size: txt.length,
        arrayKey,
        rowCount,
        sampleKeys,
        data: rowCount > 0 ? parsed : null,
      },
    }, '*');
  }

  const origFetch = window.fetch;
  window.fetch = async function (...args) {
    const res = await origFetch.apply(this, args);
    try {
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('json')) {
        res.clone().text().then((txt) => inspectPayload(res.url, res.status, txt)).catch(() => {});
      }
    } catch (_) {}
    return res;
  };

  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__pmUrl = url;
    return origOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener('load', function () {
      try {
        const ct = (this.getResponseHeader('content-type') || '').toLowerCase();
        if (ct.includes('json') && typeof this.responseText === 'string') {
          inspectPayload(this.responseURL || this.__pmUrl, this.status, this.responseText);
        }
      } catch (_) {}
    });
    return origSend.apply(this, args);
  };
})();
