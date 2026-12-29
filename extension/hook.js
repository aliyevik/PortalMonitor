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
    if (/ssoauth|mygovid\.gov\.az|digital\.login\.gov\.az|asanlogin|oauth2|\/scopes\b|\/translations|\/locales/i.test(u)) {
      return;
    }
    if (u.includes('/invoice/find.inbox') || u.includes('/invoice/find.outbox')) {
      window.__pmLastInvoiceList = { url: u, time: Date.now(), data: parsed };
    }
    if (/\/v2\/invoice\/[^/?]+/.test(u) && parsed && Array.isArray(parsed.items)) {
      window.__pmLastInvoiceDetail = { url: u, time: Date.now(), data: parsed };
    }

    let arrayKey = null;
    let rowCount = 0;
    let sampleKeys = [];
    const pickBestArray = (obj, prefix = '', depth = 0) => {
      if (!obj || typeof obj !== 'object') return;
      for (const [k, v] of Object.entries(obj)) {
        const keyPath = prefix ? `${prefix}.${k}` : k;
        if (Array.isArray(v) && v.length > rowCount && typeof v[0] === 'object' && v[0] !== null) {
          arrayKey = keyPath;
          rowCount = v.length;
          sampleKeys = Object.keys(v[0]).slice(0, 14);
        } else if (depth < 1 && v && typeof v === 'object' && !Array.isArray(v)) {
          pickBestArray(v, keyPath, depth + 1);
        }
      }
    };
    if (Array.isArray(parsed)) {
      rowCount = parsed.length;
      if (parsed[0] && typeof parsed[0] === 'object') sampleKeys = Object.keys(parsed[0]).slice(0, 14);
    } else if (parsed && typeof parsed === 'object') {
      pickBestArray(parsed, '', 0);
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
  const isAuthApiEndpoint = (url, method) => {
    const m = String(method || 'GET').toUpperCase();
    if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return false;
    const u = String(url || '');
    const h = String(location.hostname || '');
    return /mygovid\.gov\.az|digital\.login\.gov\.az|asanlogin|imza\.e-social|e-taxes\.gov\.az/i.test(h + ' ' + u)
      && !/\.(js|css|png|jpg|svg|woff2?)(\?|$)/i.test(u);
  };

  window.fetch = async function (...args) {
    const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
    const reqMethod = (args[1]?.method || args[0]?.method || 'GET');
    const trackAuth = isAuthApiEndpoint(reqUrl, reqMethod);
    if (trackAuth) {
      window.__pmAuthPendingReqs = Number(window.__pmAuthPendingReqs || 0) + 1;
      window.__pmAuthHttpSentAt = Date.now();
    }
    try {
      const res = await origFetch.apply(this, args);
      try {
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('json')) {
          res.clone().text().then((txt) => inspectPayload(res.url, res.status, txt)).catch(() => {});
        }
      } catch (_) {}
      return res;
    } finally {
      if (trackAuth) {
        window.__pmAuthPendingReqs = Math.max(0, Number(window.__pmAuthPendingReqs || 1) - 1);
      }
    }
  };

  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__pmMethod = method;
    this.__pmUrl = url;
    return origOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    const trackAuth = isAuthApiEndpoint(this.__pmUrl, this.__pmMethod);
    if (trackAuth) {
      window.__pmAuthPendingReqs = Number(window.__pmAuthPendingReqs || 0) + 1;
      window.__pmAuthHttpSentAt = Date.now();
      this.addEventListener('loadend', function () {
        window.__pmAuthPendingReqs = Math.max(0, Number(window.__pmAuthPendingReqs || 1) - 1);
      }, { once: true });
    }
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
