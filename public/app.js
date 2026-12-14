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
let storageMeta = { dataRoot: '', companiesDir: '' };
let extConnected = false;
let lastExtSeq = 0;
let currentPlan = null;
let currentModalInvoice = null;

const STATUS_LABELS = {
  approvedBySystem: 'Sistem tərəfindən təsdiqləndi',
  approved: 'Təsdiqləndi',
  onApproval: 'Təsdiq gözləyir',
  onApprovalEdited: 'Düzəlişlə təsdiq gözləyir',
  updateRequested: 'Düzəlişə qaytarıldı',
  correctionRefused: 'Düzəlişdən imtina edildi',
  canceled: 'Ləğv edildi',
  cancelRequested: 'Ləğvə göndərildi',
  cancelationRefused: 'Ləğvdən imtina edildi',
  deleted: 'Silindi',
  deletedBySystem: 'Sistem tərəfindən ləğv edildi',
  deactivated: 'Passiv',
  passive: 'Passiv',
  corrected: 'Düzəliş edildi',
};

function fmtStatus(s) {
  return STATUS_LABELS[s] || s || '—';
}

function openModal({ title, html, invoiceDoc = null }) {
  currentModalInvoice = invoiceDoc;
  $('#histTitle').textContent = title || 'Məlumat';
  $('#histBody').innerHTML = html || '';
  const showInvBtns = Boolean(invoiceDoc);
  ['#btnPrintInvoice', '#btnPdfInvoice', '#btnExcelInvoice'].forEach((sel) => {
    $(sel)?.classList.toggle('hidden', !showInvBtns);
  });
  $('#histModal')?.classList.add('open');
}

function buildPrintableInvoiceHtml(doc, pld, pdfMode = false) {
  const items = Array.isArray(pld.items) ? pld.items : [];
  const serial = pld.serialNumber || doc.doc_no || `Sənəd #${doc.id}`;
  const isOut = doc.doc_type === 'geden_qaime';
  const rowsHtml = items.length
    ? items.map((it, idx) => {
      const cost = Number(it.cost || 0);
      const vat = it.vat18 != null ? Number(it.vat18) * 0.18 : Number(it.vatAmount || 0);
      const rowTot = cost + vat + Number(it.excise || 0) + Number(it.roadTax || 0);
      return `<tr>
        <td class="num">${idx + 1}</td>
        <td>${esc(it.productName || '')}</td>
        <td>${esc(it.productGroup?.code || '')}</td>
        <td>${esc(it.unit || '')}</td>
        <td class="num">${Number(it.quantity || 0)}</td>
        <td class="num">${Number(it.pricePerUnit || 0).toFixed(4)}</td>
        <td class="num">${cost.toFixed(2)}</td>
        <td class="num">${vat.toFixed(2)}</td>
        <td class="num"><strong>${rowTot.toFixed(2)}</strong></td>
      </tr>`;
    }).join('')
    : '<tr><td colspan="9" style="text-align:center;color:#666;">Mal/xidmət sətiri yoxdur</td></tr>';

  const excise = Number(pld.excise || 0);
  const roadTax = Number(pld.roadTax || 0);

  return `<!DOCTYPE html>
<html lang="az">
<head>
  <meta charset="UTF-8" />
  <title>${esc(serial)} - Elektron Qaimə-Faktura</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #111; margin: 0; padding: 18px; font-size: 12.5px; background: #fff; }
    .no-print {
      background: #E8F1FC; border: 1px solid #9EC0E6; border-radius: 8px;
      padding: 10px 14px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: center; gap: 10px;
    }
    .no-print button {
      background: #0B2E59; color: #fff; border: none; border-radius: 6px; padding: 7px 14px; font-weight: 600; cursor: pointer;
    }
    .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0B2E59; padding-bottom: 10px; margin-bottom: 14px; }
    .hdr h1 { margin: 0; font-size: 18px; color: #0B2E59; }
    .hdr .sub { font-size: 12px; color: #4A5A6E; margin-top: 3px; }
    .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px; }
    .box { border: 1px solid #B8C9DE; border-radius: 6px; padding: 10px 12px; background: #F8FBFF; }
    .box-title { font-size: 11px; text-transform: uppercase; color: #4A5A6E; font-weight: 700; margin-bottom: 4px; }
    .note-box { border: 1px solid #D3DFEE; border-radius: 6px; padding: 8px 12px; margin-bottom: 14px; background: #FAFBFD; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 12px; }
    th, td { border: 1px solid #B8C9DE; padding: 6px 8px; text-align: left; }
    th { background: #0B2E59; color: #fff; font-weight: 600; }
    tr:nth-child(even) td { background: #F5F8FC; }
    .num { text-align: right; white-space: nowrap; }
    .totals { margin-left: auto; width: 320px; border: 1px solid #0B2E59; border-radius: 6px; overflow: hidden; }
    .totals-row { display: flex; justify-content: space-between; padding: 6px 12px; border-bottom: 1px solid #DCE6F2; }
    .totals-row.final { background: #0B2E59; color: #fff; font-weight: 700; font-size: 14px; border-bottom: none; }
    @media print {
      body { padding: 0; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="no-print">
    <div>
      <strong>${pdfMode ? '📄 PDF kimi saxlamaq üçün' : '🖨️ Çap hazırlandı'}:</strong>
      ${pdfMode ? 'Açılan çap pəncərəsində Printer yerinə <strong>«Save as PDF / Сохранить как PDF»</strong> seçin.' : 'Çap pəncərəsi açılmazsa sağdakı düyməyə basın.'}
    </div>
    <button onclick="window.print()">🖨️ Çap et / PDF saxla</button>
  </div>
  <div class="hdr">
    <div>
      <h1>ELEKTRON QAİMƏ-FAKTURA · ${esc(serial)}</h1>
      <div class="sub">${isOut ? 'Göndərilən e-qaimə (Satış)' : 'Gələn e-qaimə (Alış)'} · PortalMonitor</div>
    </div>
    <div style="text-align:right; font-size:12px;">
      <div><strong>Tarix:</strong> ${esc(fmtAzDate(pld.createdAt || doc.doc_date))}</div>
      <div><strong>Status:</strong> ${esc(fmtStatus(pld.status || doc.status))}</div>
    </div>
  </div>
  <div class="meta-grid">
    <div class="box">
      <div class="box-title">Göndərən (Satıcı)</div>
      <div><strong>VÖEN:</strong> ${esc(pld.sender?.tin || '—')}</div>
      <div style="margin-top:3px;"><strong>Ad:</strong> ${esc(pld.sender?.name || '—')}</div>
    </div>
    <div class="box">
      <div class="box-title">Alan (Alıcı)</div>
      <div><strong>VÖEN:</strong> ${esc(pld.receiver?.tin || '—')}</div>
      <div style="margin-top:3px;"><strong>Ad:</strong> ${esc(pld.receiver?.name || '—')}</div>
    </div>
  </div>
  ${pld.invoiceComment || pld.invoiceComment2 ? `<div class="note-box"><strong>Əsas qeyd:</strong> ${esc([pld.invoiceComment, pld.invoiceComment2].filter(Boolean).join(' · '))}</div>` : ''}
  <table>
    <thead>
      <tr>
        <th class="num">№</th><th>Malın / xidmətin adı</th><th>Kod</th><th>Vahid</th>
        <th class="num">Miqdar</th><th class="num">Qiymət</th><th class="num">Məbləğ</th><th class="num">ƏDV</th><th class="num">Yekun</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div class="totals">
    <div class="totals-row"><span>Əsas məbləğ (ƏDV-siz):</span><strong>${Number(pld.costWithoutVat || 0).toFixed(2)} ₼</strong></div>
    ${excise ? `<div class="totals-row"><span>Aksiz:</span><strong>${excise.toFixed(2)} ₼</strong></div>` : ''}
    ${roadTax ? `<div class="totals-row"><span>Yol vergisi:</span><strong>${roadTax.toFixed(2)} ₼</strong></div>` : ''}
    <div class="totals-row"><span>ƏDV məbləği:</span><strong>${Number(pld.vat || 0).toFixed(2)} ₼</strong></div>
    <div class="totals-row final"><span>YEKUN MƏBLƏĞ:</span><span>${Number(pld.amount || 0).toFixed(2)} ₼</span></div>
  </div>
  <script>window.addEventListener('load', () => { setTimeout(() => { try { window.focus(); window.print(); } catch (_) {} }, 250); });</script>
</body>
</html>`;
}

function triggerInvoicePrint(doc, pdfMode = false) {
  let pld = {};
  try { pld = JSON.parse(doc.payload_json || '{}'); } catch (_) {}
  const html = buildPrintableInvoiceHtml(doc, pld, pdfMode);
  const win = window.open('', '_blank', 'width=960,height=780');
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
    return;
  }
  // Popup blocked fallback: hidden iframe print with safe title restoration
  let frame = $('#pmPrintIframe');
  if (!frame) {
    frame = document.createElement('iframe');
    frame.id = 'pmPrintIframe';
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    document.body.appendChild(frame);
  }
  const origTitle = document.title;
  const serial = pld.serialNumber || doc.doc_no || `qaime_${doc.id}`;
  document.title = `${serial}_qaime`;
  frame.contentDocument.open();
  frame.contentDocument.write(html.replace(/<script>[\s\S]*?<\/script>/i, ''));
  frame.contentDocument.close();
  setTimeout(() => {
    try {
      frame.contentWindow.focus();
      frame.contentWindow.print();
    } finally {
      setTimeout(() => { document.title = origTitle; }, 1000);
    }
  }, 200);
}

function exportSingleInvoiceCsv(docId) {
  window.location.href = `/api/documents/export-csv?companyId=${activeCompanyId}&docId=${encodeURIComponent(docId)}`;
}

function wakeExtension() {
  try { window.postMessage({ __pmWake: true }, '*'); } catch (_) {}
}

function fmtAzDate(iso) {
  const s = String(iso || '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2}))?/);
  if (!m) return s || '—';
  return `${m[3]}.${m[2]}.${m[1]}${m[4] ? ` ${m[4]}` : ''}`;
}

function updateDownloadButtons(count, isUpToDate = false) {
  const mainBtn = $('#btnDownloadAnalyzed');
  const okBtn = $('#btnConfirmDownloadOk');
  if (mainBtn) {
    mainBtn.disabled = !count;
    mainBtn.textContent = count > 0 ? `2. Yüklə (${count})` : (isUpToDate ? '✓ Baza aktualdır' : '2. Yüklə');
  }
  if (okBtn) {
    okBtn.disabled = !count;
    okBtn.textContent = count > 0 ? `✓ OK — Yüklə (${count} qaimə)` : 'Yeni qaimə yoxdur';
  }
}

async function renderAnalysisSummary(s) {
  currentPlan = s;
  if (s.detectedPortal && $('#pilotPortal')) {
    $('#pilotPortal').value = s.detectedPortal;
    if ($('#pilotUrl')) $('#pilotUrl').value = PORTAL_DEFAULT_URLS[s.detectedPortal] || '';
  }
  if (s.companyId && s.companyId !== activeCompanyId) {
    activeCompanyId = s.companyId;
    localStorage.setItem('pm_active_company_id', String(activeCompanyId));
    await loadCompanies();
    loadDashboard();
    loadDocuments();
    loadBackups();
  }

  const box = $('#analyzeBox');
  if (!box) return;
  $('#syncBox')?.classList.add('hidden');

  if (s.mode === 'portal_dom') {
    const portalLabel = s.detectedPortal === 'emas' ? 'ƏMAS' : (s.detectedPortal === 'isb' ? 'İSB' : 'Vergi');
    const tblsHtml = (s.tables || []).length
      ? (s.tables || []).map((t, i) => `
          <div class="row" style="justify-content:space-between; align-items:center; padding:8px 10px; background:white; border:1px solid var(--border); border-radius:6px; margin-top:6px;">
            <div>
              <strong>Cədvəl #${i + 1}</strong> · <code>${esc(t.selector)}</code> (${t.rowCount} sətir)
              <div style="font-size:11.5px;color:var(--muted);">${esc((t.headers || []).slice(0, 6).join(' · '))}</div>
            </div>
            <button class="btn ok sm" type="button" data-quick-extract="${t.frameIndex || 0}|${esc(t.selector)}|${esc(s.detectedPortal)}">Oxu və Bazaya Yaz</button>
          </div>
        `).join('')
      : '<div style="margin-top:8px; color:var(--muted);">Bu səhifədə cədvəl tapılmadı — siyahı səhifəsini açıb yenidən «1. Tanıt / Analiz et» basın.</div>';

    box.className = 'analyze-box';
    box.innerHTML = `
      <div class="row" style="justify-content:space-between; align-items:center;">
        <div><strong>Tanınan portal:</strong> ${esc(portalLabel)} · <strong>Şirkət:</strong> ${esc(s.companyName || 'Seçilmiş şirkət')} ${s.companyVoen ? `(<code>${esc(s.companyVoen)}</code>)` : ''}</div>
        <div style="font-size:12.5px; color:var(--muted);">Bazada bu portaldan: <strong>${s.dbTotal || 0}</strong> sənəd</div>
      </div>
      <div style="margin-top:8px;"><strong>Səhifədə tapılan cədvəllər (${s.tablesCount || 0}):</strong></div>
      ${tblsHtml}
      <div class="row" style="margin-top:10px;">
        <button id="btnCancelAnalysis" class="btn sm" type="button">Bağla</button>
      </div>
    `;
    updateDownloadButtons(0, false);
    notice('');
    return;
  }

  const dir = s.docType || 'both';
  const lastRef = dir === 'gelen_qaime'
    ? s.lastByDir?.gelen_qaime
    : dir === 'geden_qaime'
      ? s.lastByDir?.geden_qaime
      : s.overallLast;

  const dirCounts = [];
  if (s.dbTotalByDir?.gelen_qaime) dirCounts.push(`Gələn: ${s.dbTotalByDir.gelen_qaime}`);
  if (s.dbTotalByDir?.geden_qaime) dirCounts.push(`Gedən: ${s.dbTotalByDir.geden_qaime}`);

  const newParts = [];
  if (s.newCount > 0) newParts.push(`<strong>${s.newCount}</strong> yeni`);
  if (s.changedCount > 0) newParts.push(`statusu dəyişmiş <strong>${s.changedCount}</strong>`);

  let mainMsg = '';
  if (s.portalTotal === 0) {
    mainMsg = `Seçilmiş dövrdə (<strong>${esc(fmtAzDate(s.dateFrom))} – ${esc(fmtAzDate(s.dateTo))}</strong>) qaimə tapılmadı${s.filteredOutCount ? ` (digər tarixlərdəki <strong>${s.filteredOutCount}</strong> qaimə filtrə görə ötürüldü)` : ''}.`;
  } else if (!s.dbTotal || !lastRef) {
    mainMsg = `<strong>${esc(s.companyName || s.companyVoen)}</strong> üzrə bazada hələ qaimə yoxdur. Seçilmiş dövrdə tapılan <strong>${s.portalTotal}</strong> qaimə yüklənəcək.`;
  } else if (s.toFetchCount === 0) {
    mainMsg = `Bazada <strong>${esc(fmtAzDate(lastRef.doc_date))} · ${esc(lastRef.doc_no)}</strong> qaiməsinə kimi (<strong>${s.dbTotal}</strong> ədəd) hamısı yüklənmişdir. Bu dövr üzrə yeni və ya dəyişmiş qaimə yoxdur.`;
  } else if (s.newCount > 0) {
    mainMsg = `Bazada <strong>${esc(fmtAzDate(lastRef.doc_date))} · ${esc(lastRef.doc_no)}</strong> qaiməsinə kimi artıq yüklənmişdir (${dirCounts.join(', ') || `${s.dbTotal} ədəd`}). Seçilmiş dövrdəki ${newParts.join(' və ')} (cəmi <strong>${s.toFetchCount}</strong>) qaimə yüklənəcək.`;
  } else {
    mainMsg = `Bazada <strong>${esc(fmtAzDate(lastRef.doc_date))} · ${esc(lastRef.doc_no)}</strong> qaiməsinə kimi bütün qaimələr var. Bu dövrdə yeni qaimə yoxdur, amma ${s.changedCount} qaimənin portalda statusu dəyişib — onlar yenilənəcək.`;
  }

  let lastDetailLine = '';
  if (s.lastByDir?.gelen_qaime || s.lastByDir?.geden_qaime) {
    const bits = [];
    if (s.lastByDir.gelen_qaime) {
      bits.push(`Gələn son: <strong>${esc(fmtAzDate(s.lastByDir.gelen_qaime.doc_date))}</strong> (<code>${esc(s.lastByDir.gelen_qaime.doc_no)}</code>)`);
    }
    if (s.lastByDir.geden_qaime) {
      bits.push(`Gedən son: <strong>${esc(fmtAzDate(s.lastByDir.geden_qaime.doc_date))}</strong> (<code>${esc(s.lastByDir.geden_qaime.doc_no)}</code>)`);
    }
    lastDetailLine = `<div style="font-size:12.5px; color:var(--muted); margin-top:4px;">${bits.join(' &nbsp;|&nbsp; ')}</div>`;
  }

  const filterNote = s.filteredOutCount > 0 ? ` <span style="color:var(--blue);">(kənar tarixlər ötürüldü: ${s.filteredOutCount})</span>` : '';

  box.className = `analyze-box${s.toFetchCount === 0 ? ' uptodate' : ''}`;
  box.innerHTML = `
    <div class="row" style="justify-content:space-between; align-items:center;">
      <div>
        <strong>Şirkət:</strong> ${esc(s.companyName || '—')} (VÖEN: <code>${esc(s.companyVoen || '—')}</code>)
      </div>
      <div style="font-size:12.5px; color:var(--muted);">Dövr: <strong>${esc(fmtAzDate(s.dateFrom))} – ${esc(fmtAzDate(s.dateTo))}</strong>${filterNote}</div>
    </div>
    ${lastDetailLine}
    <div class="stat-strip">
      <div class="stat-chip">
        <div class="stat-chip-label">Portalda tapıldı</div>
        <div class="stat-chip-val">${s.portalTotal}</div>
      </div>
      <div class="stat-chip">
        <div class="stat-chip-label">Artıq bazada (ötürülür)</div>
        <div class="stat-chip-val">${s.unchangedCount}</div>
      </div>
      <div class="stat-chip highlight">
        <div class="stat-chip-label">Yüklənəcək (Yeni / Dəyişən)</div>
        <div class="stat-chip-val">${s.toFetchCount}</div>
      </div>
    </div>
    <div class="checkpoint-msg">${mainMsg}</div>
    <div class="row" style="justify-content:space-between; align-items:center;">
      <div class="row" style="align-items:center;">
        <button id="btnConfirmDownloadOk" class="btn ok" type="button" ${s.toFetchCount ? '' : 'disabled'}>
          ${s.toFetchCount ? `✓ OK — Yüklə (${s.toFetchCount} qaimə)` : 'Yeni qaimə yoxdur'}
        </button>
        <button id="btnCancelAnalysis" class="btn" type="button">Bağla</button>
      </div>
      <label style="font-size:12.5px; color:var(--muted); cursor:pointer; display:flex; align-items:center; gap:6px;">
        <input id="chkForceAllInvoices" type="checkbox" />
        Köhnələri də yenidən yoxla (${s.portalTotal})
      </label>
    </div>
  `;
  updateDownloadButtons(s.toFetchCount, s.toFetchCount === 0);
  notice('');
}

async function renderExtractResult(data) {
  const syncBox = $('#syncBox');
  const progressText = $('#syncProgressText');
  const progressFill = $('#syncProgressFill');
  const goDocsBtn = $('#btnGoToDocs');
  const stopBtn = $('#btnStopSync');

  if (syncBox && (data.inProgress || data.dbStats || data.aborted)) {
    syncBox.classList.remove('hidden');
    if (data.aborted) {
      syncBox.classList.remove('done');
      stopBtn?.classList.add('hidden');
      goDocsBtn?.classList.remove('hidden');
      if (progressText) progressText.textContent = '⏹ Yükləmə dayandırıldı (artıq çəkilmiş hissələr bazaya yazıldı).';
    } else if (data.inProgress && data.progress) {
      const done = data.progress.done || data.rows.length || 0;
      const total = Math.max(data.progress.total || done || 1, 1);
      const pct = Math.min(100, Math.round((done / total) * 100));
      $('#analyzeBox')?.classList.add('hidden');
      syncBox.classList.remove('done');
      goDocsBtn?.classList.add('hidden');
      stopBtn?.classList.remove('hidden');
      if (progressText) progressText.textContent = `⏳ Yüklənir: ${done} / ${total} qaimə bazaya yazılır...`;
      if (progressFill) progressFill.style.width = `${pct}%`;
    } else if (data.dbStats) {
      const st = data.dbStats;
      const skipped = st.skippedUnchanged || st.unchanged_count || 0;
      syncBox.classList.add('done');
      stopBtn?.classList.add('hidden');
      goDocsBtn?.classList.remove('hidden');
      $('#analyzeBox')?.classList.add('hidden');
      currentPlan = null;
      updateDownloadButtons(0, false);
      if (progressFill) progressFill.style.width = '100%';
      if (progressText) {
        progressText.textContent = `✅ Tamamlandı: ${st.new_count} yeni, ${st.updated_count} yenilənən qaimə yazıldı${skipped ? ` (${skipped} mövcud ötürüldü)` : ''}.`;
      }
      notice('');
    }
  }

  if (data.dbStats) {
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

  let html = `<h3>Oxutma Nəticəsi (${data.rows.length} sətir, ${data.pagesRead || 1} səhifə)</h3>`;
  if (data.dbStats) {
    html += `<div class="notice ok">Bazaya yazıldı: ${data.dbStats.new_count} yeni, ${data.dbStats.updated_count} yenilənən, ${data.dbStats.unchanged_count} dəyişməyən.</div>`;
  }
  html += `<div class="table-wrap"><table>
    <thead><tr>${data.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${data.rows.slice(0, 50).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
  </table></div>`;
  $('#inspectOutput').innerHTML = html;
}

async function loadCompanies() {
  const data = await api('/api/companies');
  companies = data.companies || [];
  storageMeta = { dataRoot: data.dataRoot || '', companiesDir: data.companiesDir || '' };

  if ($('#sidebarDataRoot') && data.dataRoot) $('#sidebarDataRoot').textContent = data.dataRoot;
  if ($('#sidebarCompaniesDir') && data.companiesDir) $('#sidebarCompaniesDir').textContent = data.companiesDir;
  if ($('#companiesRootInfo') && data.companiesDir) {
    $('#companiesRootInfo').innerHTML = `Avtomatik baza kökü (${esc(data.driveLabel || '')}): <code>${esc(data.companiesDir)}</code>`;
  }

  const sel = $('#companySelect');
  if (!companies.length) {
    activeCompanyId = 0;
    localStorage.removeItem('pm_active_company_id');
    sel.innerHTML = '<option value="0">(Şirkət bazası yoxdur)</option>';
    $('#companiesWrap').innerHTML = '<div style="padding:14px;color:var(--muted);">Hələ şirkət bazası yaradılmayıb. Portala ASAN İmza ilə daxil olub «1. Tanıt / Analiz et» basdıqda və ya yuxarıdan əlavə etdikdə avtomatik papka yaranacaq.</div>';
    return;
  }

  sel.innerHTML = companies.map((c) => `<option value="${c.id}">${esc(c.name)} (${esc(c.voen)})</option>`).join('');
  if (!companies.some((c) => c.id === activeCompanyId)) {
    activeCompanyId = companies[companies.length - 1].id;
    localStorage.setItem('pm_active_company_id', String(activeCompanyId));
  }
  sel.value = String(activeCompanyId);

  let html = '<table><thead><tr><th>Şirkət / VÖEN</th><th>Müstəqil Baza Papkası</th><th>Sənədlər</th><th>Həcm / Backup</th><th>Əməliyyat</th></tr></thead><tbody>';
  companies.forEach((c) => {
    const isAct = c.id === activeCompanyId;
    const kb = ((c.dbSizeBytes || 0) / 1024).toFixed(0);
    const breakdown = [];
    if (c.byPortal?.vergi) breakdown.push(`Vergi: ${c.byPortal.vergi}`);
    if (c.byPortal?.emas) breakdown.push(`ƏMAS: ${c.byPortal.emas}`);
    if (c.byPortal?.isb) breakdown.push(`İSB: ${c.byPortal.isb}`);
    html += `<tr>
      <td>
        <strong>${esc(c.name)}</strong> ${isAct ? '<span class="pill" style="background:#E5F4EA;color:#1E7B3C;border-color:#9ED4AF;padding:2px 7px;font-size:11px;">Aktiv</span>' : ''}
        <div style="font-size:12px;color:var(--muted);">VÖEN: <code>${esc(c.voen)}</code></div>
      </td>
      <td style="font-size:12px;word-break:break-all;"><code>${esc(c.db_dir)}</code></td>
      <td>
        <strong>${c.docCount || 0}</strong> sənəd
        ${breakdown.length ? `<div style="font-size:11.5px;color:var(--muted);">${esc(breakdown.join(' · '))}</div>` : ''}
      </td>
      <td style="font-size:12px;">${kb} KB · ${c.backupCount || 0} backup</td>
      <td style="white-space:nowrap;">
        <button class="btn primary sm" data-switch-comp="${c.id}" ${isAct ? 'disabled' : ''}>${isAct ? 'Seçilib' : 'Keçid et'}</button>
        <button class="btn sm" data-open-folder="${c.id}">Papkanı Aç</button>
        <button class="btn warn sm" data-del-comp="${c.id}">Bazanı sil</button>
      </td>
    </tr>`;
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
  const countBadge = $('#docsCountBadge');
  if (countBadge) countBadge.textContent = `${loadedDocsCache.length} sənəd`;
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
      <td style="white-space:nowrap;">${esc(d.doc_no)}</td>
      <td style="white-space:nowrap;">${esc(fmtAzDate(d.doc_date))}</td>
      <td class="cell-cp">${esc(d.counterparty)}</td>
      <td>${infoCol}</td>
      <td>${esc(fmtStatus(d.status))}</td>
      <td style="white-space:nowrap;">
        ${pld.fullInvoice ? `
          <button class="btn primary sm" data-view-invoice="${d.id}" title="Qaiməyə bax">Qaimə</button>
          <button class="btn sm" data-print-invoice="${d.id}" title="Çap et / PDF al">🖨️/PDF</button>
          <button class="btn ok sm" data-excel-invoice="${d.id}" title="Tək qaiməni Excel (CSV) yüklə">Excel</button>
        ` : '—'}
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
  const data = await api(`/api/backups?companyId=${activeCompanyId || 0}`);
  const comp = companies.find((c) => c.id === activeCompanyId);
  $('#backupPathsInfo').innerHTML = comp
    ? `Şirkət: <strong>${esc(comp.name)}</strong> · Baza: <code>${esc(data.dbPath)}</code> · Backup: <code>${esc(data.backupDir)}</code>`
    : `Baza kökü: <code>${esc(data.dataRoot || data.dbPath)}</code>`;
  $('#extraBackupDir').value = data.extraBackupDir || '';
  if (!data.backups.length) {
    $('#backupsWrap').innerHTML = '<div style="padding:12px;color:var(--muted);">Hələ backup yaradılmayıb.</div>';
    return;
  }
  let html = '<table><thead><tr><th>Fayl</th><th>Mənbə</th><th>Həcm</th><th>Tarix</th></tr></thead><tbody>';
  data.backups.forEach((b) => {
    html += `<tr><td>${esc(b.fileName)}</td><td>${esc(b.scope || '—')}</td><td>${(b.sizeBytes / 1024).toFixed(1)} KB</td><td>${esc(b.mtime.slice(0, 19).replace('T', ' '))}</td></tr>`;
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
      const analyzeBtn = $('#btnAnalyzeInvoices');
      if (analyzeBtn && analyzeBtn.dataset.loading === '1') {
        analyzeBtn.dataset.loading = '0';
        analyzeBtn.disabled = false;
        analyzeBtn.textContent = '1. Tanıt / Analiz et';
      }
      if (extRes.lastError) {
        notice(extRes.lastError, 'err');
      } else if (extRes.lastExtract) {
        await renderExtractResult(extRes.lastExtract);
      } else if (extRes.lastAnalysis) {
        await renderAnalysisSummary(extRes.lastAnalysis);
      } else if (extRes.lastInspect) {
        renderInspectResult(extRes.lastInspect);
      }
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
  await pollRpaStatus();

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
    resetAnalysis();
    await loadCompanies();
    await loadDashboard();
    await loadDocuments();
    await loadBackups();
  });

  $('#pilotPortal').addEventListener('change', (e) => {
    if ($('#pilotUrl')) $('#pilotUrl').value = PORTAL_DEFAULT_URLS[e.target.value] || '';
  });

  $('#btnOpenNormalTab').addEventListener('click', () => {
    const portal = $('#pilotPortal').value;
    const url = ($('#pilotUrl')?.value || PORTAL_DEFAULT_URLS[portal] || '').trim();
    if (!url) return;
    window.open(url, '_blank');
    notice('Portal yeni normal Chrome tabında açıldı. ASAN İmza ilə daxil olduqdan sonra «1. Tanıt / Analiz et» basın.', 'ok');
  });

  const resetAnalysis = () => {
    currentPlan = null;
    $('#analyzeBox')?.classList.add('hidden');
    updateDownloadButtons(0, false);
  };
  ['#invDirSelect', '#invDateFrom', '#invDateTo'].forEach((sel) => {
    $(sel)?.addEventListener('change', resetAnalysis);
  });

  const triggerAnalyze = async () => {
    try {
      if (!extConnected) {
        notice('Əvvəlcə Chrome Bağlayıcı (Extension) qoşulmalıdır.', 'err');
        return;
      }
      const dateFrom = $('#invDateFrom').value || null;
      const dateTo = $('#invDateTo').value || null;
      if (dateFrom && dateTo && dateFrom > dateTo) {
        notice('Başlanğıc tarix son tarixdən böyük ola bilməz.', 'err');
        return;
      }
      const btn = $('#btnAnalyzeInvoices');
      if (btn) {
        btn.dataset.loading = '1';
        btn.disabled = true;
        btn.textContent = 'Analiz edilir...';
      }
      $('#syncBox')?.classList.add('hidden');
      await api('/api/ext/command', {
        method: 'POST',
        body: JSON.stringify({
          action: 'analyze_invoices',
          companyId: activeCompanyId,
          docType: $('#invDirSelect').value,
          dateFrom,
          dateTo,
        }),
      });
      wakeExtension();
      notice('Portal yoxlanılır və bazadakı son qaimə ilə müqayisə edilir...', 'info');
    } catch (e) {
      const btn = $('#btnAnalyzeInvoices');
      if (btn) { btn.dataset.loading = '0'; btn.disabled = false; btn.textContent = '1. Tanıt / Analiz et'; }
      notice(e.message, 'err');
    }
  };

  const executeAnalyzedDownload = async () => {
    try {
      if (!extConnected) {
        notice('Əvvəlcə Chrome Bağlayıcı (Extension) qoşulmalıdır.', 'err');
        return;
      }
      if (!currentPlan) {
        await triggerAnalyze();
        return;
      }
      const forceAll = Boolean($('#chkForceAllInvoices')?.checked);
      await api('/api/ext/execute-plan', {
        method: 'POST',
        body: JSON.stringify({ planId: currentPlan.planId, includeUnchanged: forceAll }),
      });
      wakeExtension();
      notice('');
      await pollRpaStatus();
    } catch (e) { notice(e.message, 'err'); }
  };

  $('#btnAnalyzeInvoices')?.addEventListener('click', triggerAnalyze);
  $('#btnDownloadAnalyzed')?.addEventListener('click', executeAnalyzedDownload);
  $('#btnStopSync')?.addEventListener('click', async () => {
    try {
      await api('/api/ext/abort', { method: 'POST', body: '{}' });
      await pollRpaStatus();
    } catch (e) { notice(e.message, 'err'); }
  });
  $('#btnGoToDocs')?.addEventListener('click', () => {
    $$('.nav-item').find((b) => b.dataset.tab === 'docs')?.click();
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
      const res = await api('/api/companies', {
        method: 'POST',
        body: JSON.stringify({ name: $('#newCompName').value, voen: $('#newCompVoen').value }),
      });
      $('#newCompName').value = '';
      $('#newCompVoen').value = '';
      if (res.company?.id) {
        activeCompanyId = res.company.id;
        localStorage.setItem('pm_active_company_id', String(activeCompanyId));
      }
      await loadCompanies();
      await loadDashboard();
      await loadDocuments();
      await loadBackups();
      notice(`Yeni şirkət bazası yaradıldı: ${res.company?.db_dir || ''}`, 'ok');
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
        body: JSON.stringify({ companyId: activeCompanyId, extraBackupDir: $('#extraBackupDir').value.trim() }),
      });
      await loadBackups();
      notice(`Backup yaradıldı: ${data.backup.fileName}`, 'ok');
    } catch (e) { notice(e.message, 'err'); }
  });

  $('#btnPrintInvoice')?.addEventListener('click', () => {
    if (currentModalInvoice) triggerInvoicePrint(currentModalInvoice, false);
  });
  $('#btnPdfInvoice')?.addEventListener('click', () => {
    if (currentModalInvoice) triggerInvoicePrint(currentModalInvoice, true);
  });
  $('#btnExcelInvoice')?.addEventListener('click', () => {
    if (currentModalInvoice) exportSingleInvoiceCsv(currentModalInvoice.id);
  });

  document.body.addEventListener('click', async (e) => {
    if (e.target.closest('#btnConfirmDownloadOk')) {
      await executeAnalyzedDownload();
      return;
    }
    if (e.target.closest('#btnCancelAnalysis')) {
      resetAnalysis();
      return;
    }
    if (e.target.id === 'chkForceAllInvoices' && currentPlan) {
      const cnt = e.target.checked ? currentPlan.portalTotal : currentPlan.toFetchCount;
      updateDownloadButtons(cnt, !e.target.checked && currentPlan.toFetchCount === 0);
      return;
    }

    const switchBtn = e.target.closest('[data-switch-comp]');
    if (switchBtn) {
      const cid = Number(switchBtn.dataset.switchComp);
      activeCompanyId = cid;
      localStorage.setItem('pm_active_company_id', String(cid));
      resetAnalysis();
      await loadCompanies();
      await loadDashboard();
      await loadDocuments();
      await loadBackups();
      const comp = companies.find((c) => c.id === cid);
      notice(`Aktiv baza dəyişdirildi: ${comp ? `${comp.name} (${comp.voen})` : ''}`, 'ok');
      return;
    }

    const openDirBtn = e.target.closest('[data-open-folder]');
    if (openDirBtn) {
      try {
        await api('/api/companies/open-folder', {
          method: 'POST',
          body: JSON.stringify({ companyId: Number(openDirBtn.dataset.openFolder) }),
        });
      } catch (err) { notice(err.message, 'err'); }
      return;
    }

    const delCompBtn = e.target.closest('[data-del-comp]');
    if (delCompBtn) {
      const cid = Number(delCompBtn.dataset.delComp);
      const comp = companies.find((c) => c.id === cid);
      if (!comp) return;
      openModal({
        title: `Şirkət Bazasını Sil — ${comp.name}`,
        html: `
          <div class="card" style="background:#FFF8E6; border-color:#E6C980;">
            <div><strong>Şirkət:</strong> ${esc(comp.name)} (VÖEN: <code>${esc(comp.voen)}</code>)</div>
            <div style="margin-top:4px;"><strong>Papka:</strong> <code>${esc(comp.db_dir)}</code></div>
            <div style="margin-top:4px;"><strong>Məlumat sayı:</strong> ${comp.docCount || 0} sənəd</div>
          </div>
          <label style="display:flex;align-items:center;gap:8px;margin-bottom:14px;cursor:pointer;">
            <input id="chkDeleteKeepBackup" type="checkbox" checked />
            Silməzdən əvvəl ümumi backup qovluğuna ehtiyat nüsxə (<code>.db.gz</code>) saxlanılsın
          </label>
          <div class="row" style="justify-content:flex-end;">
            <button id="btnCancelDeleteComp" class="btn" type="button">Ləğv et</button>
            <button id="btnConfirmClearDocs" class="btn primary" data-cid="${cid}" type="button">Yalnız sənədləri təmizlə</button>
            <button id="btnConfirmDeleteAll" class="btn warn" data-cid="${cid}" type="button">Şirkəti və bazanı tam sil</button>
          </div>
        `,
      });
      return;
    }

    if (e.target.closest('#btnCancelDeleteComp')) {
      $('#histModal')?.classList.remove('open');
      return;
    }

    const clearOrDelBtn = e.target.closest('#btnConfirmClearDocs, #btnConfirmDeleteAll');
    if (clearOrDelBtn) {
      const cid = Number(clearOrDelBtn.dataset.cid);
      const mode = clearOrDelBtn.id === 'btnConfirmClearDocs' ? 'clear_docs' : 'delete_all';
      const keepBackup = $('#chkDeleteKeepBackup')?.checked ? '1' : '0';
      try {
        const res = await api(`/api/companies?id=${cid}&mode=${mode}&keepBackup=${keepBackup}`, { method: 'DELETE' });
        $('#histModal')?.classList.remove('open');
        resetAnalysis();
        await loadCompanies();
        await loadDashboard();
        await loadDocuments();
        await loadBackups();
        notice(`${mode === 'clear_docs' ? 'Sənədlər təmizləndi' : 'Şirkət bazası silindi'}: ${res.company?.name || ''}${res.backupFile ? ` (Backup: ${res.backupFile})` : ''}`, 'ok');
      } catch (err) { notice(err.message, 'err'); }
      return;
    }

    const quickExtractBtn = e.target.closest('[data-quick-extract]');
    if (quickExtractBtn) {
      const [fi, sel, portal] = quickExtractBtn.dataset.quickExtract.split('|');
      try {
        await api('/api/ext/command', {
          method: 'POST',
          body: JSON.stringify({
            action: 'extract',
            companyId: activeCompanyId,
            portal: portal || $('#pilotPortal').value,
            docType: $('#selDocType')?.value || 'custom_table',
            frameIndex: Number(fi || 0),
            selector: sel,
            saveToDb: true,
          }),
        });
        wakeExtension();
        notice('Cədvəl oxunur və bazaya yazılır...', 'info');
      } catch (err) { notice(err.message, 'err'); }
      return;
    }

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

    const printInvBtn = e.target.closest('[data-print-invoice]');
    if (printInvBtn) {
      const doc = loadedDocsCache.find((x) => String(x.id) === printInvBtn.dataset.printInvoice);
      if (doc) triggerInvoicePrint(doc, false);
      return;
    }

    const excelInvBtn = e.target.closest('[data-excel-invoice]');
    if (excelInvBtn) {
      exportSingleInvoiceCsv(excelInvBtn.dataset.excelInvoice);
      return;
    }

    const viewInvBtn = e.target.closest('[data-view-invoice]');
    if (viewInvBtn) {
      const doc = loadedDocsCache.find((x) => String(x.id) === viewInvBtn.dataset.viewInvoice);
      if (doc) {
        let pld = {};
        try { pld = JSON.parse(doc.payload_json || '{}'); } catch (_) {}
        const items = Array.isArray(pld.items) ? pld.items : [];
        const html = `
          <div class="card" style="background:#F4F8FD;">
            <div class="row" style="justify-content:space-between;">
              <div><strong>Göndərən:</strong> ${esc(pld.sender?.tin || '')} / ${esc(pld.sender?.name || '')}</div>
              <div><strong>Tarix:</strong> ${esc(fmtAzDate(pld.createdAt || doc.doc_date))}</div>
            </div>
            <div class="row" style="justify-content:space-between; margin-top:6px;">
              <div><strong>Alan:</strong> ${esc(pld.receiver?.tin || '')} / ${esc(pld.receiver?.name || '')}</div>
              <div><strong>Status:</strong> ${esc(fmtStatus(pld.status || doc.status))}</div>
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
        openModal({
          title: `Elektron qaimə-faktura · ${pld.serialNumber || doc.doc_no}`,
          html,
          invoiceDoc: doc,
        });
      }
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
        $('#btnAnalyzeInvoices')?.click();
      }
    }
  });

  $('#btnCloseHist').addEventListener('click', () => {
    currentModalInvoice = null;
    $('#histModal').classList.remove('open');
  });
});
