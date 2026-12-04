const PORTAL_DEFAULT_URLS = {
  vergi: 'https://new.e-taxes.gov.az/eportal/login',
  emas: 'https://emas.sosial.gov.az/',
  isb: 'https://isb.az/',
};

const DOC_LABELS = {
  gelen_qaime: 'Gələn qaimələr',
  geden_qaime: 'Gedən qaimələr',
  edv_depozit: 'ƏDV depozit',
  vergi_ohdelik: 'Vergi öhdəlikləri',
  emas_isciler: 'İşçilər',
  emas_muqavile: 'Aktiv müqavilələr',
  emas_deyisiklik: 'Dəyişikliklər',
  emas_xitam: 'Xitam əmrləri',
  isb_muqavile: 'Sığorta müqavilələri',
  isb_faktura: 'Hesab-fakturalar',
};

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function notice(msg, type = 'info') {
  const el = $('#globalNotice');
  if (!msg) { el.className = 'notice hidden'; return; }
  el.className = `notice ${type === 'ok' ? 'ok' : type === 'err' ? 'err' : ''}`;
  el.textContent = msg;
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  const json = await res.json();
  if (!json.ok) throw new Error(json.error || 'Əməliyyat xətası');
  return json;
}

let activeCompanyId = Number(localStorage.getItem('pm_active_company_id') || 0);
let companies = [];
let extConnected = false;
let lastExtSeq = 0;

function wakeExtension() {
  try { window.postMessage({ __pmWake: true }, '*'); } catch (_) {}
}

async function renderExtractResult(data) {
  let html = `<h3>Oxutma Nəticəsi (${data.rows.length} sətir, ${data.pagesRead || 1} səhifə)</h3>`;
  if (data.inProgress && data.progress) {
    html += `<div class="notice">⏳ Yüklənir: ${data.progress.done || data.rows.length} / ${data.progress.total || '?'} qaimə bazaya yazılır...</div>`;
  }
  if (data.dbStats) {
    html += `<div class="notice ok">Bazaya yazıldı: ${data.dbStats.new_count} yeni, ${data.dbStats.updated_count} yenilənən, ${data.dbStats.unchanged_count} dəyişməyən (təkrar atıldı: ${data.dbStats.duplicate_skipped}).</div>`;
    if (data.companyId && data.companyId !== activeCompanyId) {
      activeCompanyId = data.companyId;
      localStorage.setItem('pm_active_company_id', String(activeCompanyId));
      await loadCompanies();
    }
    loadDashboard();
    loadDocuments();
    loadFlows();
    loadBackups();
  }
  html += `<div class="table-wrap"><table>
    <thead><tr>${data.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${data.rows.slice(0, 50).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
  </table></div>`;
  $('#inspectOutput').innerHTML = html;
}

async function loadCompanies() {
  const data = await api('/api/companies');
  companies = data.companies;
  const sel = $('#companySelect');
  sel.innerHTML = companies.map((c) => `<option value="${c.id}">${esc(c.name)} (${esc(c.voen)})</option>`).join('');
  if (companies.length && !companies.some((c) => c.id === activeCompanyId)) {
    const real = companies.filter((c) => c.voen !== '1400000000');
    activeCompanyId = (real.length ? real[real.length - 1] : companies[0]).id;
    localStorage.setItem('pm_active_company_id', String(activeCompanyId));
  }
  sel.value = String(activeCompanyId);

  let html = '<table><thead><tr><th>ID</th><th>Şirkət</th><th>VÖEN</th><th>Yaradılıb</th></tr></thead><tbody>';
  companies.forEach((c) => {
    html += `<tr><td>${c.id}</td><td>${esc(c.name)}</td><td>${esc(c.voen)}</td><td>${esc(c.created_at.slice(0, 19).replace('T', ' '))}</td></tr>`;
  });
  html += '</tbody></table>';
  $('#companiesWrap').innerHTML = html;
}

async function loadDashboard() {
  const comp = companies.find((c) => c.id === activeCompanyId);
  $('#dashCompanyHeader').textContent = `Dashboard · ${comp ? `${comp.name} (VÖEN ${comp.voen})` : ''}`;
  const data = await api(`/api/dashboard?companyId=${activeCompanyId}`);

  const map = {};
  data.docCounts.forEach((r) => { map[`${r.portal}:${r.doc_type}`] = r.cnt; });

  const cards = [
    ['vergi', 'gelen_qaime', 'Vergi · Gələn qaimələr'],
    ['vergi', 'geden_qaime', 'Vergi · Gedən qaimələr'],
    ['vergi', 'edv_depozit', 'Vergi · ƏDV depozit'],
    ['emas', 'emas_isciler', 'ƏMAS · İşçilər'],
    ['emas', 'emas_muqavile', 'ƏMAS · Aktiv müqavilələr'],
    ['isb', 'isb_muqavile', 'İSB · Sığorta müqavilələri'],
  ];

  $('#dashKpis').innerHTML = cards.map(([portal, docType, label]) => `
    <div class="kpi" data-open-docs="${portal}|${docType}">
      <div class="kpi-label">${esc(label)}</div>
      <div class="kpi-val">${map[`${portal}:${docType}`] || 0}</div>
    </div>
  `).join('');

  let rHtml = '<table><thead><tr><th>Başlama</th><th>Portal</th><th>Mərhələ</th><th>Oxunan</th><th>Yeni</th><th>Yenilənən</th><th>Dəyişməyən</th><th>Status</th></tr></thead><tbody>';
  data.lastRuns.forEach((r) => {
    rHtml += `<tr>
      <td>${esc(r.started_at.slice(0, 19).replace('T', ' '))}</td>
      <td>${esc(r.portal.toUpperCase())}</td>
      <td>${esc(r.stage)}</td>
      <td>${r.read_count}</td>
      <td>${r.new_count}</td>
      <td>${r.updated_count}</td>
      <td>${r.unchanged_count}</td>
      <td>${esc(r.status)}</td>
    </tr>`;
  });
  rHtml += '</tbody></table>';
  $('#dashRunsWrap').innerHTML = data.lastRuns.length ? rHtml : '<div style="padding:12px;color:var(--muted);">Hələ sinxronizasiya aparılmayıb.</div>';

  let eHtml = '<table><thead><tr><th>Vaxt</th><th>Portal</th><th>Mərhələ</th><th>Səbəb</th></tr></thead><tbody>';
  data.errors.forEach((e) => {
    eHtml += `<tr><td>${esc(e.created_at.slice(0, 19).replace('T', ' '))}</td><td>${esc(e.portal)}</td><td>${esc(e.stage)}</td><td>${esc(e.message)}</td></tr>`;
  });
  eHtml += '</tbody></table>';
  $('#errorsWrap').innerHTML = data.errors.length ? eHtml : '<div style="padding:12px;color:var(--ok);">Xəta qeydə alınmayıb.</div>';
}

let loadedDocsCache = [];

async function loadDocuments(portalFilter = null, docTypeFilter = null) {
  const comp = companies.find((c) => c.id === activeCompanyId);
  const headingEl = $('#docsHeading');
  if (headingEl) {
    headingEl.textContent = `Daxili Bazadakı Sənədlər — ${comp ? `${comp.name} (${comp.voen})` : ''}`;
  }
  const portal = portalFilter !== null ? portalFilter : $('#filterPortal').value;
  const docType = docTypeFilter !== null ? docTypeFilter : ($('#filterDocType')?.value || '');
  let url = `/api/documents?companyId=${activeCompanyId}`;
  if (portal) url += `&portal=${encodeURIComponent(portal)}`;
  if (docType) url += `&docType=${encodeURIComponent(docType)}`;
  const data = await api(url);
  loadedDocsCache = data.documents || [];
  if (!loadedDocsCache.length) {
    $('#docsWrap').innerHTML = '<div style="padding:12px;color:var(--muted);">Bu filtr üzrə sənəd yoxdur.</div>';
    return;
  }
  let html = '<table><thead><tr><th>Portal</th><th>Növ</th><th>Sənəd №</th><th>Tarix</th><th>Qarşı tərəf</th><th>Məbləğ / Tərkib</th><th>Status</th><th>Əməliyyat</th></tr></thead><tbody>';
  loadedDocsCache.forEach((d) => {
    let pld = {};
    try { pld = JSON.parse(d.payload_json || '{}'); } catch (_) {}
    const infoCol = pld.fullInvoice
      ? `<strong>${Number(pld.amount || 0).toFixed(2)} ₼</strong> (ƏDV: ${Number(pld.vat || 0).toFixed(2)} ₼) · <span style="color:#1565C0;">${(pld.items || []).length} mal</span>`
      : esc(d.last_updated_at.slice(0, 19).replace('T', ' '));
    html += `<tr>
      <td>${esc(d.portal.toUpperCase())}</td>
      <td>${esc(DOC_LABELS[d.doc_type] || d.doc_type)}</td>
      <td>${esc(d.doc_no)}</td>
      <td>${esc(d.doc_date)}</td>
      <td>${esc(d.counterparty)}</td>
      <td>${infoCol}</td>
      <td>${esc(d.status)}</td>
      <td style="white-space:nowrap;">
        ${pld.fullInvoice ? `<button class="btn primary" data-view-invoice="${d.id}">Tam Qaimə</button> ` : ''}
        <button class="btn" data-hist-id="${d.id}">Tarixçə</button>
      </td>
    </tr>`;
  });
  html += '</tbody></table>';
  $('#docsWrap').innerHTML = html;
}

async function loadFlows() {
  const data = await api('/api/flows');
  if (!data.flows.length) {
    $('#flowsWrap').innerHTML = '<div style="padding:12px;color:var(--muted);">Hələ öyrədilmiş yol yoxdur.</div>';
    return;
  }
  let html = '<table><thead><tr><th>Portal</th><th>Sənəd növü</th><th>Ad</th><th>Versiya</th><th>Oxuma üsulu / Addımlar</th><th>Əməliyyat</th></tr></thead><tbody>';
  data.flows.forEach((f) => {
    let stepsDesc = f.steps_json;
    try {
      const st = JSON.parse(f.steps_json);
      if (st.mode === 'api-full-invoice') {
        stepsDesc = `API: ${st.listEndpoint} → ${st.detailEndpoint}`;
      } else if (st.selector) {
        stepsDesc = `DOM (Frame #${st.frameIndex || 0}): ${st.selector}`;
      }
    } catch (_) {}
    html += `<tr>
      <td>${esc(f.portal.toUpperCase())}</td>
      <td>${esc(DOC_LABELS[f.doc_type] || f.doc_type)}</td>
      <td>${esc(f.title)}</td>
      <td>v${f.version} ${f.is_active ? '(Aktiv)' : ''}</td>
      <td><code>${esc(stepsDesc)}</code></td>
      <td style="white-space:nowrap;">
        <button class="btn primary" data-run-flow="${f.portal}|${f.doc_type}">İşlət</button>
        <button class="btn warn" data-del-flow="${f.id}">Sil</button>
      </td>
    </tr>`;
  });
  html += '</tbody></table>';
  $('#flowsWrap').innerHTML = html;
}

async function loadBackups() {
  const data = await api('/api/backups');
  $('#backupPathsInfo').innerHTML = `Aktiv baza: <code>${esc(data.dbPath)}</code> · Backup qovluğu: <code>${esc(data.backupDir)}</code>`;
  $('#extraBackupDir').value = data.extraBackupDir || '';
  if (!data.backups.length) {
    $('#backupsWrap').innerHTML = '<div style="padding:12px;color:var(--muted);">Hələ backup yaradılmayıb.</div>';
    return;
  }
  let html = '<table><thead><tr><th>Fayl</th><th>Həcm</th><th>Tarix</th></tr></thead><tbody>';
  data.backups.forEach((b) => {
    html += `<tr><td>${esc(b.fileName)}</td><td>${(b.sizeBytes / 1024).toFixed(1)} KB</td><td>${esc(b.mtime.slice(0, 19).replace('T', ' '))}</td></tr>`;
  });
  html += '</tbody></table>';
  $('#backupsWrap').innerHTML = html;
}

async function pollRpaStatus() {
  try {
    const [rpaRes, extRes] = await Promise.all([api('/api/rpa/status'), api('/api/ext/state')]);
    const status = rpaRes.status;
    extConnected = Boolean(extRes.connected) || document.documentElement.getAttribute('data-pm-ext') === '1';

    const badge = $('#extStatusBadge');
    const setupCard = $('#extSetupCard');
    if (extConnected) {
      badge.textContent = '✓ Chrome Bağlayıcı qoşulub';
      badge.style.background = '#E5F4EA';
      badge.style.color = '#1E7B3C';
      badge.style.borderColor = '#9ED4AF';
      setupCard?.classList.add('hidden');
      $('#rpaStagePill').textContent = 'Chrome Bağlayıcı hazırdır';
    } else {
      badge.textContent = '⚠ Chrome Bağlayıcı qoşulmayıb';
      badge.style.background = '#FFF3D6';
      badge.style.color = '#7A5100';
      badge.style.borderColor = '#E6C980';
      setupCard?.classList.remove('hidden');
      $('#rpaStagePill').textContent = status.stage;
    }

    const logs = extRes.logs?.length ? extRes.logs : status.logs;
    $('#rpaLogs').innerHTML = logs.length ? logs.map((l) => `<div>${esc(l)}</div>`).join('') : 'Hələ əməliyyat yoxdur.';

    const picked = extRes.lastPicked || status.lastPicked;
    if (picked) {
      if (picked.mode === 'table') {
        $('#selFrameIdx').value = picked.frameIndex || 0;
        $('#selTable').value = picked.selector;
      } else {
        $('#selNext').value = picked.selector;
      }
    }

    if (extRes.seq && extRes.seq !== lastExtSeq) {
      lastExtSeq = extRes.seq;
      if (extRes.lastError) notice(extRes.lastError, 'err');
      else if (extRes.lastExtract) renderExtractResult(extRes.lastExtract);
      else if (extRes.lastInspect) renderInspectResult(extRes.lastInspect);
    }
  } catch (_) {}
}

function renderInspectResult(d) {
  let html = `<p><strong>Açıq səhifə:</strong> ${esc(d.title)} · <code>${esc(d.url)}</code> (${d.frameCount} frame)</p>`;

  if (d.tables.length) {
    html += '<h3>Tapılan HTML / Grid Cədvəlləri</h3>';
    d.tables.forEach((t) => {
      html += `<div class="card" style="margin-bottom:10px;">
        <div class="row" style="justify-content:space-between; margin-bottom:8px;">
          <div><strong>Frame #${t.frameIndex}</strong> · <code>${esc(t.selector)}</code> (${t.rowCount} sətir)</div>
          <button class="btn primary" data-use-table="${t.frameIndex}|${esc(t.selector)}">Bu cədvəli seç</button>
        </div>
        <div class="table-wrap"><table>
          <thead><tr>${t.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
          <tbody>${t.sampleRows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>
      </div>`;
    });
  } else {
    html += '<div class="notice">Səhifədə cədvəl tapılmadı. Portala daxil olub siyahı səhifəsini açdıqdan sonra yenidən analiz edin.</div>';
  }

  if (d.recentJson.length) {
    html += '<h3>Arxa Planda Tutulan JSON API Cavabları</h3><table><thead><tr><th>Vaxt</th><th>URL</th><th>Sətir</th><th>Sahələr</th><th>Əməliyyat</th></tr></thead><tbody>';
    d.recentJson.forEach((j) => {
      html += `<tr>
        <td>${esc(j.time)}</td>
        <td style="word-break:break-all;"><code>${esc(j.url)}</code></td>
        <td>${j.rowCount}</td>
        <td><code>${esc((j.sampleKeys || []).join(', '))}</code></td>
        <td>${j.rowCount > 0 ? `<button class="btn ok" data-save-json="${esc(j.id)}">JSON-dan Bazaya Yaz</button>` : '—'}</td>
      </tr>`;
    });
    html += '</tbody></table>';
  }

  $('#inspectOutput').innerHTML = html;
}

document.addEventListener('DOMContentLoaded', async () => {
  await loadCompanies();
  await loadDashboard();
  await loadDocuments();
  await loadFlows();
  await loadBackups();

  setInterval(pollRpaStatus, 1800);

  $$('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      $$('.nav-item').forEach((b) => b.classList.toggle('active', b === btn));
      $$('.tab-panel').forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${tab}`));
    });
  });

  $('#companySelect').addEventListener('change', async (e) => {
    activeCompanyId = Number(e.target.value);
    localStorage.setItem('pm_active_company_id', String(activeCompanyId));
    await loadDashboard();
    await loadDocuments();
  });

  $('#pilotPortal').addEventListener('change', (e) => {
    $('#pilotUrl').value = PORTAL_DEFAULT_URLS[e.target.value] || '';
  });

  $('#btnOpenNormalTab').addEventListener('click', () => {
    const url = ($('#pilotUrl').value || '').trim();
    if (!url) return;
    window.open(url, '_blank');
    notice('Portal yeni normal Chrome tabında açıldı. ASAN İmza ilə daxil olun və cədvəl səhifəsini açın.', 'ok');
  });

  $('#btnFetchFullInvoices').addEventListener('click', async () => {
    try {
      if (!extConnected) {
        notice('Əvvəlcə Chrome Bağlayıcı (Extension) qoşulmalıdır.', 'err');
        return;
      }
      const dateFrom = $('#invDateFrom').value || null;
      const dateTo = $('#invDateTo').value || null;
      if ((dateFrom && !dateTo) || (!dateFrom && dateTo)) {
        notice('Tarix aralığı üçün həm başlanğıc, həm son tarix seçin (və ya ikisini də boş buraxın).', 'err');
        return;
      }
      await api('/api/ext/command', {
        method: 'POST',
        body: JSON.stringify({
          action: 'fetch_full_invoices',
          companyId: activeCompanyId,
          docType: $('#invDirSelect').value,
          dateFrom,
          dateTo,
        }),
      });
      wakeExtension();
      notice('e-Taxes tabından tam qaimələr (başlıq + bütün mallar/xidmətlər) yüklənir...', 'info');
    } catch (e) { notice(e.message, 'err'); }
  });

  $('#btnInspectPage').addEventListener('click', async () => {
    try {
      if (extConnected) {
        await api('/api/ext/command', { method: 'POST', body: JSON.stringify({ action: 'inspect' }) });
        notice('Açıq Chrome tabı analiz edilir...', 'info');
      } else {
        const { data } = await api('/api/rpa/inspect', { method: 'POST', body: '{}' });
        renderInspectResult(data);
      }
    } catch (e) { notice(e.message, 'err'); }
  });

  $('#btnPickTable').addEventListener('click', async () => {
    try {
      if (extConnected) {
        await api('/api/ext/command', { method: 'POST', body: JSON.stringify({ action: 'pick', mode: 'table' }) });
      } else {
        await api('/api/rpa/pick', { method: 'POST', body: JSON.stringify({ mode: 'table' }) });
      }
      notice('İndi açıq portal tabında oxumaq istədiyiniz cədvəlin üzərinə klikləyin.', 'info');
    } catch (e) { notice(e.message, 'err'); }
  });

  $('#btnPickNext').addEventListener('click', async () => {
    try {
      if (extConnected) {
        await api('/api/ext/command', { method: 'POST', body: JSON.stringify({ action: 'pick', mode: 'button' }) });
      } else {
        await api('/api/rpa/pick', { method: 'POST', body: JSON.stringify({ mode: 'button' }) });
      }
      notice('İndi portalda «Növbəti səhifə» düyməsinə klikləyin.', 'info');
    } catch (e) { notice(e.message, 'err'); }
  });

  const runExtract = async (saveToDb) => {
    try {
      if (extConnected) {
        await api('/api/ext/command', {
          method: 'POST',
          body: JSON.stringify({
            action: 'extract',
            companyId: activeCompanyId,
            portal: $('#pilotPortal').value,
            docType: $('#selDocType').value,
            selector: $('#selTable').value.trim(),
            saveToDb,
          }),
        });
        notice('Cədvəl oxunur...', 'info');
        return;
      }
      const { data } = await api('/api/rpa/extract', {
        method: 'POST',
        body: JSON.stringify({
          companyId: activeCompanyId,
          portal: $('#pilotPortal').value,
          docType: $('#selDocType').value,
          frameIndex: Number($('#selFrameIdx').value || 0),
          selector: $('#selTable').value.trim(),
          nextSelector: $('#selNext').value.trim(),
          maxPages: 10,
          saveToDb,
        }),
      });
      renderExtractResult(data);
    } catch (e) { notice(e.message, 'err'); }
  };

  $('#btnTestExtract').addEventListener('click', () => runExtract(false));
  $('#btnSaveExtract').addEventListener('click', () => runExtract(true));

  $('#btnSaveFlow').addEventListener('click', async () => {
    try {
      const portal = $('#pilotPortal').value;
      const docType = $('#selDocType').value;
      await api('/api/flows', {
        method: 'POST',
        body: JSON.stringify({
          portal,
          doc_type: docType,
          title: DOC_LABELS[docType] || docType,
          steps: {
            frameIndex: Number($('#selFrameIdx').value || 0),
            selector: $('#selTable').value.trim(),
            nextSelector: $('#selNext').value.trim(),
          },
        }),
      });
      await loadFlows();
      notice('Öyrədilmiş yol yadda saxlanıldı.', 'ok');
    } catch (e) { notice(e.message, 'err'); }
  });

  $('#btnAddCompany').addEventListener('click', async () => {
    try {
      await api('/api/companies', {
        method: 'POST',
        body: JSON.stringify({ name: $('#newCompName').value, voen: $('#newCompVoen').value }),
      });
      $('#newCompName').value = '';
      $('#newCompVoen').value = '';
      await loadCompanies();
      notice('Yeni şirkət əlavə edildi.', 'ok');
    } catch (e) { notice(e.message, 'err'); }
  });

  $('#btnRefreshDocs').addEventListener('click', () => loadDocuments());
  $('#filterPortal').addEventListener('change', () => loadDocuments());
  $('#filterDocType')?.addEventListener('change', () => loadDocuments());
  $('#btnExportDocsCsv').addEventListener('click', () => {
    const portal = $('#filterPortal').value;
    const docType = $('#filterDocType')?.value || '';
    let url = `/api/documents/export-csv?companyId=${activeCompanyId}`;
    if (portal) url += `&portal=${encodeURIComponent(portal)}`;
    if (docType) url += `&docType=${encodeURIComponent(docType)}`;
    window.location.href = url;
  });

  $('#btnRunBackup').addEventListener('click', async () => {
    try {
      const data = await api('/api/backups', {
        method: 'POST',
        body: JSON.stringify({ extraBackupDir: $('#extraBackupDir').value.trim() }),
      });
      await loadBackups();
      notice(`Backup yaradıldı: ${data.backup.fileName}`, 'ok');
    } catch (e) { notice(e.message, 'err'); }
  });

  document.body.addEventListener('click', async (e) => {
    const useBtn = e.target.closest('[data-use-table]');
    if (useBtn) {
      const [fi, sel] = useBtn.dataset.useTable.split('|');
      $('#selFrameIdx').value = fi;
      $('#selTable').value = sel;
      notice(`Cədvəl seçildi: Frame #${fi} · ${sel}`, 'ok');
    }

    const saveJsonBtn = e.target.closest('[data-save-json]');
    if (saveJsonBtn) {
      try {
        const res = await api('/api/rpa/save-json', {
          method: 'POST',
          body: JSON.stringify({
            companyId: activeCompanyId,
            portal: $('#pilotPortal').value,
            docType: $('#selDocType').value,
            captureId: saveJsonBtn.dataset.saveJson,
          }),
        });
        notice(`JSON bazaya yazıldı: ${res.data.stats.new_count} yeni, ${res.data.stats.updated_count} yeniləndi.`, 'ok');
        await loadDashboard();
        await loadDocuments();
        await loadBackups();
      } catch (err) { notice(err.message, 'err'); }
    }

    const kpi = e.target.closest('[data-open-docs]');
    if (kpi) {
      const [portal, docType] = kpi.dataset.openDocs.split('|');
      $('#filterPortal').value = portal;
      await loadDocuments(portal, docType);
      $$('.nav-item').find((b) => b.dataset.tab === 'docs')?.click();
    }

    const viewInvBtn = e.target.closest('[data-view-invoice]');
    if (viewInvBtn) {
      const doc = loadedDocsCache.find((x) => String(x.id) === viewInvBtn.dataset.viewInvoice);
      if (doc) {
        let pld = {};
        try { pld = JSON.parse(doc.payload_json || '{}'); } catch (_) {}
        const items = Array.isArray(pld.items) ? pld.items : [];
        $('#histTitle').textContent = `Elektron qaimə-faktura · ${pld.serialNumber || doc.doc_no}`;
        let html = `
          <div class="card" style="background:#F4F8FD;">
            <div class="row" style="justify-content:space-between;">
              <div><strong>Göndərən:</strong> ${esc(pld.sender?.tin || '')} / ${esc(pld.sender?.name || '')}</div>
              <div><strong>Tarix:</strong> ${esc(pld.createdAt || doc.doc_date)}</div>
            </div>
            <div class="row" style="justify-content:space-between; margin-top:6px;">
              <div><strong>Alan:</strong> ${esc(pld.receiver?.tin || '')} / ${esc(pld.receiver?.name || '')}</div>
              <div><strong>Status:</strong> ${esc(pld.status || doc.status)}</div>
            </div>
            <div style="margin-top:6px;"><strong>Əsas qeyd:</strong> ${esc(pld.invoiceComment || '—')}</div>
            <div style="margin-top:8px; font-weight:700; color:#0B2E59;">
              Əsas məbləğ: ${Number(pld.costWithoutVat || 0).toFixed(2)} ₼ · ƏDV: ${Number(pld.vat || 0).toFixed(2)} ₼ · Yekun: ${Number(pld.amount || 0).toFixed(2)} ₼
            </div>
          </div>
          <div class="table-wrap"><table>
            <thead><tr><th>№</th><th>Malın / xidmətin adı</th><th>Kod</th><th>Vahid</th><th>Miqdar</th><th>Qiymət</th><th>Məbləğ</th><th>ƏDV</th></tr></thead>
            <tbody>
              ${items.map((it, idx) => {
                const vat = it.vat18 != null ? Number(it.vat18) * 0.18 : Number(it.vatAmount || 0);
                return `<tr>
                  <td>${idx + 1}</td>
                  <td>${esc(it.productName || '')}</td>
                  <td>${esc(it.productGroup?.code || '')}</td>
                  <td>${esc(it.unit || '')}</td>
                  <td>${Number(it.quantity || 0)}</td>
                  <td>${Number(it.pricePerUnit || 0).toFixed(4)}</td>
                  <td>${Number(it.cost || 0).toFixed(2)}</td>
                  <td>${vat.toFixed(2)}</td>
                </tr>`;
              }).join('')}
            </tbody>
          </table></div>
        `;
        $('#histBody').innerHTML = html;
        $('#histModal').classList.add('open');
      }
    }

    const histBtn = e.target.closest('[data-hist-id]');
    if (histBtn) {
      const { history } = await api(`/api/document-history?docId=${histBtn.dataset.histId}`);
      $('#histTitle').textContent = 'Sənədin Dəyişiklik Tarixçəsi';
      $('#histBody').innerHTML = history.map((h) => `
        <div class="card">
          <div><strong>${esc(h.change_type)}</strong> · ${esc(h.changed_at)}</div>
          <pre style="white-space:pre-wrap;font-size:12px;">${esc(h.new_payload)}</pre>
        </div>
      `).join('');
      $('#histModal').classList.add('open');
    }

    const delFlow = e.target.closest('[data-del-flow]');
    if (delFlow) {
      await api(`/api/flows?id=${delFlow.dataset.delFlow}`, { method: 'DELETE' });
      await loadFlows();
    }

    const runFlowBtn = e.target.closest('[data-run-flow]');
    if (runFlowBtn) {
      const [portal, docType] = runFlowBtn.dataset.runFlow.split('|');
      if (portal === 'vergi' && (docType === 'gelen_qaime' || docType === 'geden_qaime')) {
        $('#invDirSelect').value = docType;
        $$('.nav-item')[0]?.click();
        $('#btnFetchFullInvoices')?.click();
      }
    }
  });

  $('#btnCloseHist').addEventListener('click', () => $('#histModal').classList.remove('open'));
});
