const PORTAL_DEFAULT_URLS = {
  vergi: 'https://new.e-taxes.gov.az/eportal/login',
  emas: 'https://eroom.e-social.gov.az/core.dashboard',
  isb: 'https://isb.az/',
  gomruk: 'https://e.customs.gov.az/',
};

const PORTAL_BTN_LABELS = {
  vergi: '🌐 Vergi Portalını Aç',
  emas: '🌐 ƏMAS Portalını Aç',
  isb: '🌐 İSB Portalını Aç',
  gomruk: '🌐 Gömrük Portalını Aç',
};

const CUSTOM_MODULE_MAP = {};
let customModulesList = [];

const DEFAULT_DOCTYPE_BY_PORTAL = {
  vergi: 'vergi_evezlesen',
  emas: 'emas_muqavile',
  isb: 'isb_isciler',
  gomruk: 'gomruk_beyanname',
};

const DOC_LABELS = {
  gelen_qaime: 'Gələn qaimələr',
  geden_qaime: 'Göndərilən qaimələr',
  vergi_evezlesen: 'Əvəzləşən qaimələr (ƏDV Əlavə 1)',
  edv_depozit: 'ƏDV depozit',
  vergi_ohdelik: 'Vergi öhdəlikləri',
  emas_auto: 'Avtomatik ayır (ƏMAS)',
  emas_isciler: 'İşçilər',
  emas_muqavile: 'Qüvvədə olan əmək müqavilələri',
  emas_deyisiklik: 'Əmək müqaviləsinə dəyişiklik',
  emas_xitam: 'Etibarlı xitam əmrləri',
  isb_isciler: 'İşçilərin siyahısı / Üzləşmə',
  isb_sigortalanmali: 'Sığortalanmalı (Sığortasız)',
  isb_muqavile: 'Sığorta müqavilələri',
  isb_faktura: 'Hesab-fakturalar',
  gomruk_beyanname: 'Gömrük bəyannamələri (YGB)',
  gomruk_idxal: 'Gömrük · İdxal əməliyyatları',
  gomruk_ixrac: 'Gömrük · İxrac əməliyyatları',
  gomruk_odenis: 'Gömrük · Rüsum və ödənişlər',
};

function portalFromDocType(docType, fallback = 'vergi') {
  const dt = String(docType || '');
  if (CUSTOM_MODULE_MAP[dt]?.portal) return CUSTOM_MODULE_MAP[dt].portal;
  if (dt.startsWith('emas_')) return 'emas';
  if (dt.startsWith('isb_')) return 'isb';
  if (dt.startsWith('gomruk_')) return 'gomruk';
  if (dt.startsWith('vergi_') || dt === 'gelen_qaime' || dt === 'geden_qaime' || dt === 'edv_depozit') return 'vergi';
  return fallback;
}

function getDocCounterpartyDisplay(doc, pld = null) {
  if (!doc) return '';
  if (doc.counterparty && String(doc.counterparty).trim()) return String(doc.counterparty).trim();
  if (!pld || typeof pld !== 'object') {
    try { pld = JSON.parse(doc.payload_json || '{}'); } catch (_) { pld = {}; }
  }
  return String(
    pld['VÖEN'] || pld['Satıcı VÖEN'] || pld['Alıcı VÖEN'] || pld['Göndərənin VÖEN-i'] || pld.voen || pld.sender?.tin || ''
  ).trim();
}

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

const TAB_TITLES = {
  companies: 'Komanda Mərkəzi',
  pilot: 'Yol Öyrət & Modullar',
  dashboard: 'Detallı Dashboard',
  docs: 'Toplanmış Məlumatlar',
  flows: 'Öyrədilmiş Yollar',
  backups: 'Backup & Baza',
  settings: 'Sazlamalar',
};

let latestRecState = null;
let lastOpenedRecModalAt = '';
let lastDocCountsMap = {};

function fmtIsoToAzDate(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : String(iso || '');
}

function buildPeriodObject(yearVal, monthVal, dateFromVal = '', dateToVal = '') {
  const dFrom = String(dateFromVal || '').trim().slice(0, 10);
  const dTo = String(dateToVal || '').trim().slice(0, 10);
  if (dFrom || dTo) {
    if (!dFrom || !dTo) {
      return { customRange: true, mode: 'custom_dates', invalid: 'partial', dateFrom: dFrom, dateTo: dTo };
    }
    if (dFrom > dTo) {
      return { customRange: true, mode: 'custom_dates', invalid: 'order', dateFrom: dFrom, dateTo: dTo };
    }
    const yFrom = Number(dFrom.slice(0, 4));
    const mFrom = Number(dFrom.slice(5, 7));
    const yTo = Number(dTo.slice(0, 4));
    const mTo = Number(dTo.slice(5, 7));
    const sameSingleMonth = yFrom === yTo && mFrom === mTo && dFrom.slice(8, 10) === '01';
    return {
      customRange: true,
      mode: 'custom_dates',
      year: yFrom,
      month: sameSingleMonth ? mFrom : 0,
      allMonthsInRange: true,
      key: `${dFrom}..${dTo}`,
      azLabel: `${fmtIsoToAzDate(dFrom)} – ${fmtIsoToAzDate(dTo)}`,
      dateFrom: dFrom,
      dateTo: dTo,
    };
  }
  const year = Number(yearVal || 0);
  const month = Number(monthVal || 0);
  if (!year) return null;
  const mm = month ? String(month).padStart(2, '0') : '';
  const lastDay = month ? new Date(year, month, 0).getDate() : 31;
  return {
    customRange: false,
    mode: month ? 'month' : 'year_all',
    allMonthsInYear: !month,
    year,
    month: month || 0,
    key: month ? `${year}-${mm}` : `${year}`,
    azLabel: month ? `${mm}.${year}` : `${year} (Bütün il)`,
    dateFrom: month ? `${year}-${mm}-01` : `${year}-01-01`,
    dateTo: month ? `${year}-${mm}-${String(lastDay).padStart(2, '0')}` : `${year}-12-31`,
  };
}

function getSelectedSyncPeriod() {
  return buildPeriodObject(
    $('#syncPeriodYear')?.value,
    $('#syncPeriodMonth')?.value,
    $('#syncDateFrom')?.value,
    $('#syncDateTo')?.value
  );
}

function requireSyncPeriodSelection() {
  const pill = $('#periodPickerPill');
  const markInvalid = (msg, focusSel) => {
    if (pill) {
      pill.classList.add('is-invalid-period');
      setTimeout(() => pill.classList.remove('is-invalid-period'), 3200);
    }
    notice(msg, 'err');
    try { $(focusSel)?.focus(); } catch (_) {}
    return null;
  };
  const per = getSelectedSyncPeriod();
  if (!per) {
    return markInvalid('Zəhmət olmasa başlamazdan əvvəl İl (məs. 2026) və ya Tarix aralığı seçin!', '#syncPeriodYear');
  }
  if (per.invalid === 'partial') {
    return markInvalid('Müstəqil tarix aralığı üçün həm başlanğıc, həm son tarixi daxil edin (yaxud təmizləyin).', !per.dateFrom ? '#syncDateFrom' : '#syncDateTo');
  }
  if (per.invalid === 'order') {
    return markInvalid('Başlanğıc tarix son tarixdən böyük ola bilməz.', '#syncDateFrom');
  }
  return per;
}

function renderCustomModuleSlots(docMap = lastDocCountsMap) {
  lastDocCountsMap = docMap || {};
  ['vergi', 'emas', 'isb', 'gomruk'].forEach((p) => {
    const slot = document.querySelector(`.custom-mod-slot[data-custom-mod-portal="${p}"]`);
    if (!slot) return;
    const mods = customModulesList.filter((m) => m.portal === p);
    if (!mods.length) {
      slot.innerHTML = '';
      return;
    }
    slot.innerHTML = mods.map((m) => {
      const cnt = docMap[`${m.portal}:${m.doc_type}`] || 0;
      return `<div class="custom-mod-row">
        <button class="win-link-row nav-item" data-tab="docs" data-portal="${esc(m.portal)}" data-doctype="${esc(m.doc_type)}" data-title="${esc(m.title)}" type="button">
          <span class="win-link-label">${esc(m.icon || '📄')} ${esc(m.title)}</span>
          <span class="win-badge tint-${esc(m.portal)}">${cnt}</span>
        </button>
        <button class="custom-mod-del" data-del-module="${m.id}" type="button" title="Əlavə modulu sil">✕</button>
      </div>`;
    }).join('');
  });
}

function renderPilotModuleSelect(portal) {
  const sel = $('#pilotModuleSelect');
  if (!sel) return;
  const p = portal || $('#pilotPortal')?.value || 'vergi';
  const curVal = sel.value;
  const builtins = {
    vergi: [
      ['vergi_evezlesen', '🧮 Əvəzləşən qaimələr (ƏDV Əlavə 1)'],
      ['edv_depozit', '🏦 ƏDV depozit'],
      ['vergi_ohdelik', '📄 Vergi öhdəlikləri'],
    ],
    emas: [
      ['emas_muqavile', '📜 Qüvvədə olan əmək müqavilələri'],
      ['emas_deyisiklik', '📝 Müqaviləyə dəyişiklik'],
      ['emas_xitam', '📕 Etibarlı xitam əmrləri'],
      ['emas_isciler', '👷 ƏMAS · İşçilər'],
    ],
    isb: [
      ['isb_isciler', '👥 İşçilərin siyahısı / Üzləşmə'],
      ['isb_sigortalanmali', '⚠️ Sığortalanmalı'],
    ],
    gomruk: [
      ['gomruk_beyanname', '📑 Bəyannamələr (YGB)'],
      ['gomruk_idxal', '🚢 İdxal əməliyyatları'],
      ['gomruk_ixrac', '📦 İxrac əməliyyatları'],
      ['gomruk_odenis', '💳 Rüsum & ödənişlər'],
    ],
  }[p] || [];
  const customForPortal = customModulesList.filter((m) => m.portal === p).map((m) => [m.doc_type, `${m.icon || '📄'} ${m.title} (Yeni Modul)`]);
  const all = [...builtins, ...customForPortal];
  sel.innerHTML = all.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
  if (all.some(([v]) => v === curVal)) sel.value = curVal;
}

function syncDocsFilterSelectsWithModules() {
  const dtSel = $('#filterDocType');
  if (!dtSel) return;
  dtSel.querySelectorAll('option[data-custom-mod-opt]').forEach((o) => o.remove());
  for (const m of customModulesList) {
    const opt = document.createElement('option');
    opt.value = m.doc_type;
    opt.dataset.customModOpt = '1';
    opt.textContent = `${m.icon || '📄'} ${m.title}`;
    dtSel.appendChild(opt);
  }
}

async function loadModules() {
  try {
    const data = await api('/api/modules');
    customModulesList = data.modules || [];
    Object.keys(CUSTOM_MODULE_MAP).forEach((k) => delete CUSTOM_MODULE_MAP[k]);
    for (const m of customModulesList) {
      CUSTOM_MODULE_MAP[m.doc_type] = m;
      DOC_LABELS[m.doc_type] = m.title;
    }
    syncDocsFilterSelectsWithModules();
    renderCustomModuleSlots(lastDocCountsMap);
    renderPilotModuleSelect($('#pilotPortal')?.value || 'vergi');
  } catch (_) {}
}

function formatExtractModeLabel(mode) {
  if (mode === 'dom_table') return 'Cədvəl';
  if (mode === 'xml') return 'XML';
  if (mode === 'auto') return 'Avtomatik';
  return 'Excel';
}

function describeRecStepAz(st) {
  if (!st) return '';
  if (st.kind === 'download_xml' || st.kind === 'download_excel') {
    const isXml = st.kind === 'download_xml' || /\.xml$/i.test(st.fileName || '');
    const hdrs = Array.isArray(st.previewHeaders) && st.previewHeaders.length ? ` (${st.previewHeaders.slice(0, 4).join(', ')}...)` : '';
    const per = st.xmlPeriod ? ` · Dövr: ${st.xmlPeriod}` : '';
    return `${isXml ? '📄 XML' : '📊 Excel'} endirildi: ${st.fileName || 'fayl'} · ${st.previewRowCount || 0} sətir${per}${hdrs}`;
  }
  if (st.kind === 'open_row') {
    return `📋 Cədvəldən sətir açıldı: ${st.rowActionText || st.text || ''} — "${String(st.rowText || '').slice(0, 75)}"`;
  }
  if (st.kind === 'select_change') {
    return `📅 Seçim dəyişdi${st.isPeriodControl ? ' (Dövr)' : ''}: ${st.selectedText || st.value || ''}`;
  }
  if (st.kind === 'input_fill') {
    return `✏️ Xana dolduruldu${st.isPeriodControl ? ' (Dövr/Tarix)' : ''}: ${st.value || ''}`;
  }
  return `🖱️ Klikləndi: "${st.text || st.ariaLabel || st.title || st.selectors?.[0] || 'Element'}"${st.isPopup ? ' (Yeni pəncərədə)' : ''}`;
}

function renderPilotFlowsList(portalFilter = null) {
  const host = $('#pilotFlowsList');
  if (!host) return;
  const p = portalFilter || $('#pilotPortal')?.value || 'vergi';
  const flows = (typeof loadedFlowsCache !== 'undefined' ? loadedFlowsCache : []).filter((f) => f.portal === p);
  if (!flows.length) {
    host.innerHTML = `<div class="muted" style="font-size:12.5px;">Bu portal üçün hələ öyrədilmiş yol yoxdur. «🔴 Yol Öyrətməyə Başla» ilə ilk yolu qeyd edin.</div>`;
    return;
  }
  host.innerHTML = flows.map((f) => {
    let st = {};
    try { st = JSON.parse(f.steps_json || '{}'); } catch (_) {}
    const isMacro = st.mode === 'recorded-macro';
    const actCount = Array.isArray(st.actions) ? st.actions.length : 0;
    const ruleSummary = isMacro
      ? `Dövr: ${st.rules?.periodMode === 'latest' ? 'Həmişə sonuncu' : (st.rules?.periodMode === 'fixed' ? 'Sabit' : 'Seçilmiş dövr')} · Mənbə: ${formatExtractModeLabel(st.rules?.extractMode)}`
      : (st.mode || 'Quraşdırılmış');
    return `<div class="flow-mini-item">
      <div style="min-width:0;flex:1;">
        <div style="font-weight:700;font-size:13px;">${esc(f.title || DOC_LABELS[f.doc_type] || f.doc_type)} <span class="pill" style="font-size:10.5px;">v${f.version}</span></div>
        <div style="font-size:11.5px;color:var(--muted);">${isMacro ? `${actCount} addım · ` : ''}${esc(ruleSummary)}</div>
      </div>
      <div class="row" style="gap:6px;">
        <button class="btn ok sm" data-run-flow="${esc(f.portal)}|${esc(f.doc_type)}|${f.id}" type="button">▶ İndi İşlət</button>
        ${isMacro ? `<button class="btn sm" data-edit-flow-rules="${f.id}" type="button">✏ Qaydalar</button>` : ''}
        <button class="btn warn sm" data-del-flow="${f.id}" type="button">🗑</button>
      </div>
    </div>`;
  }).join('');
}

function renderRecState(rec) {
  if (!rec) return;
  latestRecState = rec;
  const active = Boolean(rec.active);
  const steps = Array.isArray(rec.steps) ? rec.steps : [];
  const box = $('#recLiveBox');
  const startBtn = $('#btnStartRec');
  const stopBtn = $('#btnStopRec');
  const cancelBtn = $('#btnCancelRec');
  const openRulesBtn = $('#btnOpenRulesModal');
  const statusEl = $('#recStatusTitle');
  const listEl = $('#recStepsTimeline');

  if (box) box.classList.toggle('is-recording', active);
  if (startBtn) startBtn.classList.toggle('hidden', active);
  if (stopBtn) stopBtn.classList.toggle('hidden', !active);
  if (cancelBtn) cancelBtn.classList.toggle('hidden', !active);
  if (openRulesBtn) openRulesBtn.classList.toggle('hidden', !(rec.readyToFinalize && !active && steps.length));

  if (statusEl) {
    if (active) {
      statusEl.innerHTML = `<span class="rec-live-dot"></span> Qeyd gedir... (${steps.length} addım tutuldu)`;
    } else if (rec.readyToFinalize && steps.length) {
      statusEl.textContent = `✅ ${steps.length} addım qeyd olundu — Qaydaları seçib saxlayın`;
    } else {
      statusEl.textContent = 'Portalda kliklədiyiniz bütün addımlar (menyu, cədvəl sətri, yeni pəncərə, Excel/XML) avtomatik yazılır.';
    }
  }
  if (listEl) {
    if (!steps.length) {
      listEl.innerHTML = '<div style="font-size:12px;color:var(--muted);">Hələ addım qeyd edilməyib. Portalı açıb «🔴 Yol Öyrətməyə Başla» basın.</div>';
    } else {
      listEl.innerHTML = steps.map((s, idx) => `<div class="rec-step-item"><span class="rec-step-num">${idx + 1}</span><span>${esc(describeRecStepAz(s))}</span></div>`).join('');
    }
  }

  if (rec.readyToFinalize && !active && steps.length && rec.updatedAt && rec.updatedAt !== lastOpenedRecModalAt) {
    lastOpenedRecModalAt = rec.updatedAt;
    openRecRulesModal(rec, false);
  }
}

function openRecRulesModal(sourceObj, isEditFlow = false) {
  let existingRules = {};
  let portal = sourceObj?.portal || $('#pilotPortal')?.value || 'vergi';
  let docType = sourceObj?.docType || sourceObj?.doc_type || $('#pilotModuleSelect')?.value || 'vergi_evezlesen';
  let startUrl = sourceObj?.startUrl || '';
  let actions = [];
  let excelPreview = sourceObj?.excelPreview || null;

  if (isEditFlow) {
    let st = {};
    try { st = JSON.parse(sourceObj.steps_json || '{}'); } catch (_) {}
    existingRules = st.rules || {};
    startUrl = st.startUrl || '';
    actions = Array.isArray(st.actions) ? st.actions : [];
  } else {
    actions = Array.isArray(sourceObj?.steps) ? sourceObj.steps : [];
    const hasOpenRow = actions.some((a) => a.kind === 'open_row');
    const hasXml = Boolean(excelPreview?.isXml || /\.xml$/i.test(excelPreview?.fileName || '') || actions.some((a) => a.kind === 'download_xml'));
    const hasExcel = Boolean((excelPreview && !hasXml) || actions.some((a) => a.kind === 'download_excel'));
    existingRules = {
      periodMode: 'selected',
      rowMode: hasOpenRow ? 'period_latest' : 'first',
      declarationPriority: ['kameral', 'deqiq', 'cari'],
      extractMode: hasXml ? 'xml' : (hasExcel ? 'excel' : 'auto'),
      useSyncPeriod: true,
    };
  }

  const portalModulesHtml = (pKey) => {
    const builtins = {
      vergi: [['vergi_evezlesen', '🧮 Əvəzləşən qaimələr (ƏDV Əlavə 1)'], ['edv_depozit', '🏦 ƏDV depozit'], ['vergi_ohdelik', '📄 Vergi öhdəlikləri']],
      emas: [['emas_muqavile', '📜 Qüvvədə olan əmək müqavilələri'], ['emas_deyisiklik', '📝 Müqaviləyə dəyişiklik'], ['emas_xitam', '📕 Etibarlı xitam əmrləri'], ['emas_isciler', '👷 ƏMAS · İşçilər']],
      isb: [['isb_isciler', '👥 İşçilərin siyahısı / Üzləşmə'], ['isb_sigortalanmali', '⚠️ Sığortalanmalı']],
      gomruk: [['gomruk_beyanname', '📑 Bəyannamələr (YGB)'], ['gomruk_idxal', '🚢 İdxal əməliyyatları'], ['gomruk_ixrac', '📦 İxrac əməliyyatları'], ['gomruk_odenis', '💳 Rüsum & ödənişlər']],
    }[pKey] || [];
    const customs = customModulesList.filter((m) => m.portal === pKey).map((m) => [m.doc_type, `${m.icon || '📄'} ${m.title}`]);
    return [...builtins, ...customs].map(([v, l]) => `<option value="${esc(v)}" ${v === docType ? 'selected' : ''}>${esc(l)}</option>`).join('');
  };

  const hasRowStep = actions.some((a) => a.kind === 'open_row');
  const isXmlPreview = Boolean(excelPreview?.isXml || /\.xml$/i.test(excelPreview?.fileName || ''));
  const excelInfoHtml = excelPreview
    ? `<div class="notice ok" style="margin-bottom:10px;">${isXmlPreview ? '📄 XML' : '📊 Excel'} aşkarlandı: <strong>${esc(excelPreview.fileName || (isXmlPreview ? 'beyanname.xml' : 'export.xlsx'))}</strong> (${excelPreview.rowCount || 0} sətir)${excelPreview.xmlPeriod ? ` · Dövr: <strong>${esc(excelPreview.xmlPeriod)}</strong>` : ''}${excelPreview.headers?.length ? ` · Sütunlar: <code>${esc(excelPreview.headers.slice(0, 6).join(', '))}</code>` : ''}</div>`
    : '';

  openModal({
    title: isEditFlow ? `Yol Qaydalarını Düzəlt · ${sourceObj.title || docType}` : 'Bunları Seçəcəksən — Öyrədilən Yolun Qaydaları',
    html: `
      ${excelInfoHtml}
      <div class="notice" style="margin-bottom:10px;">
        <strong>Qeyd olunmuş addımlar (${actions.length}):</strong>
        <div class="rec-steps-list" style="margin-top:6px;max-height:135px;">
          ${actions.map((s, i) => `<div class="rec-step-item"><span class="rec-step-num">${i + 1}</span><span>${esc(describeRecStepAz(s))}</span></div>`).join('') || '<div class="muted">Addım yoxdur</div>'}
        </div>
      </div>
      <div class="rules-grid">
        <div class="rule-box">
          <div class="row" style="gap:10px;">
            <div class="field" style="flex:1;">
              <label for="ruleRecPortal">1. Hansı Portal?</label>
              <select id="ruleRecPortal">
                <option value="vergi" ${portal === 'vergi' ? 'selected' : ''}>Vergi</option>
                <option value="emas" ${portal === 'emas' ? 'selected' : ''}>ƏMAS</option>
                <option value="isb" ${portal === 'isb' ? 'selected' : ''}>İSB</option>
                <option value="gomruk" ${portal === 'gomruk' ? 'selected' : ''}>Gömrük</option>
              </select>
            </div>
            <div class="field" style="flex:2;">
              <label for="ruleRecDocType">2. Hansı Modul / Bölməyə yazılsın?</label>
              <select id="ruleRecDocType">${portalModulesHtml(portal)}</select>
            </div>
          </div>
        </div>
        <div class="rule-box">
          <label for="ruleRecPeriodMode">3. Dövr / Tarix necə seçilsin?</label>
          <select id="ruleRecPeriodMode" style="width:100%;">
            <option value="selected" ${existingRules.periodMode !== 'latest' && existingRules.periodMode !== 'fixed' ? 'selected' : ''}>📅 Yuxarıdakı «Dövr» seçiminə uyğun seç (yoxsa ən sonuncu)</option>
            <option value="latest" ${existingRules.periodMode === 'latest' ? 'selected' : ''}>🕒 Həmişə cədvəldəki ən sonuncu dövrü avtomatik tap</option>
            <option value="fixed" ${existingRules.periodMode === 'fixed' ? 'selected' : ''}>📌 Qeyd zamanı seçilən sabit dəyəri saxla</option>
          </select>
        </div>
        <div class="rule-box">
          <label for="ruleRecRowMode">4. Cədvəl / Bəyannamə sətri necə açılsın? ${hasRowStep ? '<span class="pill ok" style="font-size:10.5px;">Sətir klikləməsi tutuldu</span>' : ''}</label>
          <select id="ruleRecRowMode" style="width:100%;">
            <option value="period_latest" ${existingRules.rowMode !== 'first' && existingRules.rowMode !== 'exact' ? 'selected' : ''}>⭐ Seçilmiş dövrdə ən son tarixli bəyannaməni aç (Cari, Dəqiqləşdirilmiş və Kameral hamısı daxil)</option>
            <option value="first" ${existingRules.rowMode === 'first' ? 'selected' : ''}>🔝 Həmişə cədvəldəki 1-ci sətri aç</option>
            <option value="exact" ${existingRules.rowMode === 'exact' ? 'selected' : ''}>🎯 Qeyd etdiyim sətir adına uyğun gələni aç</option>
          </select>
          <div style="font-size:11.5px;color:var(--muted);margin-top:4px;">Cari, Dəqiqləşdirilmiş və Kameral bəyannamələrin hamısı nəzərə alınır — seçilmiş dövr üzrə ən son tarixli olanı açılır.</div>
          <label style="display:flex;align-items:center;gap:6px;margin-top:8px;font-weight:500;cursor:pointer;">
            <input type="checkbox" id="chkRecUseSyncPeriod" ${existingRules.useSyncPeriod !== false ? 'checked' : ''} />
            Portalda ay / il filtri varsa seçilmiş Dövrə avtomatik uyğunlaşdır
          </label>
        </div>
        <div class="rule-box">
          <label for="ruleRecExtractMode">5. Məlumat haradan götürülsün?</label>
          <select id="ruleRecExtractMode" style="width:100%;">
            <option value="xml" ${existingRules.extractMode === 'xml' ? 'selected' : ''}>📄 Endirilən XML faylından oxu (Bəyannamə XML)</option>
            <option value="excel" ${existingRules.extractMode === 'excel' ? 'selected' : ''}>📊 Endirilən Excel faylından oxu (Ən dəqiq)</option>
            <option value="dom_table" ${existingRules.extractMode === 'dom_table' ? 'selected' : ''}>📋 Səhifədə açılan Cədvəldən oxu</option>
            <option value="auto" ${!existingRules.extractMode || existingRules.extractMode === 'auto' ? 'selected' : ''}>⚡ Avtomatik (XML / Excel varsa fayldan, yoxsa Cədvəl)</option>
          </select>
        </div>
      </div>
      <div class="row" style="justify-content:flex-end;gap:8px;margin-top:14px;">
        <button id="btnCancelRuleModal" class="btn" type="button">Bağla</button>
        <button id="btnSaveRecFlow" class="btn primary" type="button">💾 Yolu Saxla</button>
        <button id="btnSaveAndRunRecFlow" class="btn ok" type="button">⚡ Saxla və İndi İşlət</button>
      </div>
    `,
  });

  $('#ruleRecPortal')?.addEventListener('change', () => {
    const p2 = $('#ruleRecPortal').value;
    if ($('#ruleRecDocType')) $('#ruleRecDocType').innerHTML = portalModulesHtml(p2);
  });
  $('#btnCancelRuleModal')?.addEventListener('click', closeModal);

  const persistFlow = async (runNow) => {
    const pVal = $('#ruleRecPortal').value;
    const dtVal = $('#ruleRecDocType').value;
    const title = DOC_LABELS[dtVal] || dtVal;
    const rules = {
      periodMode: $('#ruleRecPeriodMode').value,
      rowMode: $('#ruleRecRowMode').value,
      declarationPriority: ['kameral', 'deqiq', 'cari'],
      useSyncPeriod: Boolean($('#chkRecUseSyncPeriod')?.checked),
      extractMode: $('#ruleRecExtractMode').value,
    };
    const stepsPayload = {
      mode: 'recorded-macro',
      startUrl,
      rules,
      actions,
    };
    const saved = await api('/api/flows', {
      method: 'POST',
      body: JSON.stringify({ portal: pVal, doc_type: dtVal, title, steps: stepsPayload }),
    });
    if (!isEditFlow) {
      await api('/api/ext/rec-state', {
        method: 'POST',
        body: JSON.stringify({ active: false, readyToFinalize: false }),
      }).catch(() => {});
    }
    closeModal();
    await loadFlows();
    renderRecState({ active: false, readyToFinalize: false, steps: [] });
    notice(`«${title}» üçün yol qaydalarla yadda saxlanıldı!`, 'ok');
    if (runNow && saved?.flow?.id) {
      const syncPeriod = requireSyncPeriodSelection();
      if (!syncPeriod) return;
      const cmd = {
        action: 'run_recorded_flow',
        flowId: Number(saved.flow.id),
        companyId: activeCompanyId,
        portal: pVal,
        docType: dtVal,
        syncPeriod,
        dateFrom: syncPeriod.dateFrom || null,
        dateTo: syncPeriod.dateTo || null,
      };
      const ipcRes = window.pmDesktop?.triggerCommand
        ? await window.pmDesktop.triggerCommand(cmd).catch(() => null)
        : null;
      if (!ipcRes) await api('/api/ext/command', { method: 'POST', body: JSON.stringify(cmd) });
      notice(`«${title}» öyrədilmiş yol indi yoxlanılır (${syncPeriod.azLabel})...`, 'info');
    }
  };

  $('#btnSaveRecFlow')?.addEventListener('click', () => persistFlow(false).catch((e) => notice(e.message, 'err')));
  $('#btnSaveAndRunRecFlow')?.addEventListener('click', () => persistFlow(true).catch((e) => notice(e.message, 'err')));
}

let activeCompanyId = Number(localStorage.getItem('pm_active_company_id') || 0);
let companies = [];
let storageMeta = { dataRoot: '', companiesDir: '' };
let appInfoMeta = null;
let extConnected = false;
let lastExtSeq = 0;
let lastInspectUrl = '';
let lastBgSyncStatus = 'idle';
let lastBgSyncSnapshot = null;
let bgSyncTicker = null;
let lastBgPickChoices = [];
let lastBgPickKey = '';
let lastBgPickPortal = 'vergi';
let lastBgPickMode = 'pick_and_sync';
let lastBgPickCompanyId = 0;
let currentPlan = null;
let currentModalInvoice = null;

async function persistActiveCompany(id) {
  activeCompanyId = Number(id || 0);
  if (activeCompanyId) localStorage.setItem('pm_active_company_id', String(activeCompanyId));
  else localStorage.removeItem('pm_active_company_id');
  try {
    await api('/api/app/config', { method: 'POST', body: JSON.stringify({ activeCompanyId }) });
  } catch (_) {}
}

async function loadAppInfo() {
  try {
    const info = await api('/api/app/info');
    appInfoMeta = info;
    if (!activeCompanyId && info.config?.activeCompanyId) {
      activeCompanyId = Number(info.config.activeCompanyId);
      localStorage.setItem('pm_active_company_id', String(activeCompanyId));
    }
    if ($('#sidebarDriveBadge')) $('#sidebarDriveBadge').textContent = info.driveLabel || 'D:\\';
    if ($('#sidebarPortBadge')) $('#sidebarPortBadge').textContent = String(info.port || 8780);
    if ($('#sidebarDataRoot')) $('#sidebarDataRoot').textContent = info.dataRoot || '';
    if ($('#kpiDbDriveSub')) $('#kpiDbDriveSub').textContent = info.dataRoot || '';
    if ($('#extFolderPathCode')) $('#extFolderPathCode').textContent = info.extDir || '';
    if ($('#settingsDataRoot')) $('#settingsDataRoot').textContent = info.dataRoot || '';
    if ($('#settingsDriveLabel')) $('#settingsDriveLabel').textContent = info.driveLabel || 'D:\\';
    if ($('#settingsPort')) $('#settingsPort').textContent = String(info.port || 8780);
    if ($('#settingsRunMode')) $('#settingsRunMode').textContent = info.electronMode ? 'Electron Desktop App' : 'Brauzer / Web';
    if ($('#settingsExtDir')) $('#settingsExtDir').textContent = info.extDir || '';
    if ($('#settingsAppVersion') && info.version) $('#settingsAppVersion').textContent = `v${info.version}`;
    if ($('.brand-sub') && info.version) $('.brand-sub').textContent = `v${info.version} · Desktop App`;
    if (info.version) document.title = `PortalMonitor v${info.version} · Vergi / ƏMAS / İSB / Gömrük`;
  } catch (_) {}
}

function renderUpdateState(st) {
  if (!st) return;
  if ($('#settingsAppVersion') && st.currentVersion) {
    $('#settingsAppVersion').textContent = `v${st.currentVersion}`;
  }
  const stTxt = $('#updateStatusText');
  if (stTxt) {
    stTxt.textContent = st.message || (st.status === 'checking' ? 'Yoxlanılır...' : 'Hazır');
  }
  const dlShow = st.status === 'available';
  const rsShow = st.status === 'downloaded';
  $('#btnSettingsDownload')?.classList.toggle('hidden', !dlShow);
  $('#btnSettingsRestart')?.classList.toggle('hidden', !rsShow);

  const banner = $('#updateBanner');
  if (!banner) return;
  const showBanner = st.status === 'available' || st.status === 'downloading' || st.status === 'downloaded';
  banner.classList.toggle('hidden', !showBanner);
  if (showBanner) {
    if ($('#updateBannerText')) $('#updateBannerText').textContent = st.message || '';
    $('#btnBannerDownload')?.classList.toggle('hidden', !dlShow);
    $('#btnBannerRestart')?.classList.toggle('hidden', !rsShow);
  }
}

const STATUS_LABELS = Object.assign({
  approvedBySystem: 'Sistem tərəfindən təsdiqləndi',
  approved: 'Təsdiqləndi',
  onApproval: 'Təsdiq gözləyən',
  onApprovalEdited: 'Düzəlişlə təsdiq gözləyən',
  updateRequested: 'Düzəlişə göndərilmiş',
  correctionRefused: 'Düzəlişdən imtina / Təsdiqləndi',
  canceled: 'Ləğv edildi',
  cancelRequested: 'Ləğvə göndərildi',
  cancelationRefused: 'Ləğvdən imtina / Təsdiqləndi',
  deleted: 'Silindi',
  deletedBySystem: 'Sistem tərəfindən ləğv edildi',
  deactivated: 'Passiv',
  passive: 'Passiv',
  corrected: 'Düzəliş edildi',
}, window.PMInvoiceFields?.INVOICE_STATUS_LABELS || {});

function fmtStatus(s) {
  return STATUS_LABELS[s] || s || '—';
}

let companyIsbInsuranceIndex = { byContract: new Map(), byPin: new Map(), byName: new Map(), total: 0 };
let companyEvezlesmeIndex = { byDocNo: new Map(), total: 0, periods: [] };

function renderEvezBadgeHtml(evezState) {
  if (!evezState || !evezState.ready) {
    const ttl = evezState?.tooltip || 'Əvəzləşmə sənədləri hələ yığılmayıb';
    return `<span class="evez-pill evez-pending" title="${esc(ttl)}">—</span>`;
  }
  const cls = evezState.statusKey === 'full'
    ? 'evez-full'
    : (evezState.statusKey === 'partial'
      ? 'evez-partial'
      : (evezState.statusKey === 'novat' ? 'evez-novat' : 'evez-none'));
  return `<span class="evez-pill ${cls}" title="${esc(evezState.tooltip || evezState.statusLabel)}">${esc(evezState.statusLabel)}</span>`;
}

function foldAzLowerStr(s) {
  return String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\u0307/g, '').trim();
}

function normPinKey(v) {
  return String(v || '').trim().replace(/İ/g, 'I').replace(/ı/g, 'I').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function normDocKey(v) {
  return String(v || '').trim().replace(/İ/g, 'I').replace(/ı/g, 'I').toUpperCase().replace(/\s+/g, '');
}

function normNameKey(v) {
  return foldAzLowerStr(v).replace(/[^a-z0-9əğöüşçı\s]/gi, ' ').replace(/\s+/g, ' ').trim();
}

function isUninsuredStatusText(val) {
  return window.PMInvoiceFields ? window.PMInvoiceFields.isUninsuredStatusText(val) : false;
}

function isInsuredStatusText(val) {
  return window.PMInvoiceFields ? window.PMInvoiceFields.isInsuredStatusText(val) : false;
}

function findFuzzyPldVal(pld, rx) {
  if (!pld || typeof pld !== 'object') return '';
  for (const [k, v] of Object.entries(pld)) {
    if (rx.test(foldAzLowerStr(k)) && v != null && String(v).trim() !== '') return String(v).trim();
  }
  return '';
}

function buildIsbInsuranceIndex(isbDocs = []) {
  const byContract = new Map();
  const byPin = new Map();
  const byName = new Map();
  let total = 0;
  for (const d of isbDocs) {
    if (!d || d.portal !== 'isb' || d.doc_type !== 'isb_isciler') continue;
    let pld = {};
    try { pld = typeof d.payload_json === 'string' ? JSON.parse(d.payload_json || '{}') : (d.payload_json || {}); } catch (_) {}
    const rawSt = String(
      d.status || pld?.Status || pld?.status || pld?.['Vəziyyət']
      || findFuzzyPldVal(pld, /sığorta.*status|status|vəziyyət/)
      || Object.values(pld).find((v) => isUninsuredStatusText(v) || isInsuredStatusText(v))
      || ''
    ).trim();
    const uninsured = isUninsuredStatusText(rawSt);
    const insured = !uninsured && isInsuredStatusText(rawSt);
    if (!uninsured && !insured) continue;
    total++;
    const entry = { uninsured, insured, rawStatus: rawSt };
    const cNo = normDocKey(pld['Ə/M müq. No'] || pld['Xid. Müq. No'] || pld['Müqavilə №'] || pld['Müqavilə nömrəsi'] || pld.contractNo || pld.contractNumber || findFuzzyPldVal(pld, /^(?!.*xitam).*(müq\.?\s*n[oö]|müqavilə.*nömr)/) || d.doc_no);
    const pin = normPinKey(pld['FİN'] || pld['Fin'] || pld.pin || pld.fin || findFuzzyPldVal(pld, /\bfin\b/) || (d.doc_no && /^[A-Z0-9]{5,10}$/i.test(d.doc_no) ? d.doc_no : ''));
    const nm = normNameKey(pld['Tam adı'] || pld['Ad soyad ata adı'] || pld.fullName || findFuzzyPldVal(pld, /tam\s*ad|işçi/) || d.counterparty);
    const merge = (map, k) => {
      if (!k) return;
      const cur = map.get(k);
      // Prefer insured if any active contract is insured, or preserve uninsured flag
      if (!cur || entry.insured || (!cur.insured && entry.uninsured)) map.set(k, entry);
    };
    merge(byContract, cNo);
    merge(byPin, pin);
    merge(byName, nm);
  }
  return { byContract, byPin, byName, total };
}

function getEmployeeInsuranceState(doc, pld = {}, idx = companyIsbInsuranceIndex) {
  if (!doc) return null;
  if (doc.portal === 'isb' && doc.doc_type === 'isb_isciler') {
    const rawSt = String(doc.status || pld?.Status || pld?.status || pld?.['Vəziyyət'] || '');
    if (isUninsuredStatusText(rawSt)) return 'uninsured';
    if (isInsuredStatusText(rawSt)) return 'insured';
    return null;
  }
  if (doc.portal === 'emas') {
    const directCandidates = [
      doc.status, pld.insuranceStatus, pld.isbStatus,
      pld['Sığorta statusu'], pld['İSB statusu'], pld['Sığorta'],
      pld.summary?.['İcbari sığorta'], pld.summary?.['Sığorta statusu'],
    ];
    for (const c of directCandidates) {
      if (isUninsuredStatusText(c)) return 'uninsured';
      if (isInsuredStatusText(c)) return 'insured';
    }
    if (pld.hasInsurance === false || pld.isInsured === false) return 'uninsured';
    if (pld.hasInsurance === true || pld.isInsured === true) return 'insured';

    const stLow = foldAzLowerStr(doc.status);
    if (doc.doc_type === 'emas_xitam' || /xitam|qüvvədən\s*sal|ləğv|terminat|passiv|canceled|deleted/.test(stLow)) {
      return null;
    }
    if (idx && idx.total > 0) {
      const cNo = normDocKey(doc.doc_no);
      const contEnt = pld.editForm?.EmasContractsEnt?.[0] || {};
      const iamas = pld.person?.iamasBean || {};
      const pin = normPinKey(pld.pin || contEnt.pin || iamas.pin || pld.person?.pin || pld.summary?.['FİN'] || pld.summary?.['Fin'] || pld['FİN']);
      const nm = normNameKey(pld.fullName || [iamas.surname, iamas.name, iamas.fatherName].filter(Boolean).join(' ') || doc.counterparty);
      const matched = (cNo && idx.byContract.get(cNo)) || (pin && idx.byPin.get(pin)) || (nm && idx.byName.get(nm)) || null;
      if (matched) return matched.uninsured ? 'uninsured' : (matched.insured ? 'insured' : null);
    }
  }
  return null;
}

function isUninsuredIsbRow(doc, pld = {}) {
  return getEmployeeInsuranceState(doc, pld) === 'uninsured';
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
  window.__pmSyncBackBtn?.();
}

function closeModal() {
  currentModalInvoice = null;
  $('#histModal')?.classList.remove('open');
  window.__pmSyncBackBtn?.();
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
    <div style="display:flex; gap:8px; align-items:center;">
      <button type="button" onclick="pmClosePrintWin()">← Geri</button>
      <button onclick="window.print()">🖨️ Çap et / PDF saxla</button>
    </div>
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
  <script>function pmClosePrintWin(){try{if(window.frameElement){window.frameElement.remove()}else{window.close()}}catch(_){}}document.addEventListener('keydown',(e)=>{if(e.key==='Escape')pmClosePrintWin();});window.addEventListener('load', () => { setTimeout(() => { try { window.focus(); window.print(); } catch (_) {} }, 250); });</script>
</body>
</html>`;
}

const EMAS_FIELD_LABELS = {
  workPositionText: 'Vəzifənin adı',
  monthlySalary: 'Aylıq əmək haqqı',
  rewardAmount: 'Mükafat məbləği',
  salaryPaymentDay: 'Əməkhaqqı ödənilmə günü',
  wagePaymentDay: 'Əməkhaqqı ödənilmə günü',
  badCondAddPayment: 'Əlverişsiz iş şəraiti əlavəsi',
  trialDuration: 'Sınaq müddəti',
  contractDuration: 'Müqavilə müddəti',
  staffNumber: 'Ştat vahidi',
  economicActivityName: 'İqtisadi fəaliyyət sahəsi',
  workPlaceAddress: 'İş yerinin faktiki ünvanı',
  workPlacePhone: 'İş yerinin telefonu',
  mainContractBeginDate: 'Əsas müqavilə başlama tarixi',
  beginDate: 'Müqavilənin bağlanma tarixi',
  empJobStartDate: 'İşçinin işə başlama tarixi',
  endDate: 'Müqavilənin bitmə tarixi',
  vacGenDur: 'Ümumi məzuniyyət günü',
  vacAddDurOne: 'Əlavə məzuniyət günü',
};

function sanitizeCapturedHtml(rawHtml) {
  const s = String(rawHtml || '').trim();
  if (!s) return '';
  try {
    const doc = new DOMParser().parseFromString(s, 'text/html');
    doc.querySelectorAll('script, style, link, iframe, object, embed, meta').forEach((el) => el.remove());
    doc.querySelectorAll('*').forEach((el) => {
      for (const attr of [...el.attributes]) {
        if (/^on/i.test(attr.name) || (/^(href|src)$/i.test(attr.name) && /^javascript:/i.test(attr.value.trim()))) {
          el.removeAttribute(attr.name);
        }
      }
    });
    return doc.body ? doc.body.innerHTML : '';
  } catch (_) {
    return esc(s);
  }
}

function getEmasViewFields(doc, pld) {
  const rd = pld.editForm || {};
  const contEnt = rd.EmasContractsEnt?.[0] || {};
  const contDet = rd.EmasContractDetailsEnt?.[0] || {};
  const contTxt = rd.EmasContractTextDetailsEnt?.[0] || {};
  const lk = pld.lookupLabels || {};
  const iamas = pld.person?.iamasBean || {};
  const addr = pld.person?.addressBean || {};
  const voenBean = pld.person?.voenBean || {};
  const sum = pld.summary || pld;
  const pickS = (rx) => {
    const e = Object.entries(sum || {}).find(([k, v]) => rx.test(String(k).replace(/İ/g, 'i').replace(/I/g, 'ı')) && v != null && String(v).trim() !== '');
    return e ? String(e[1]).trim() : '';
  };
  return {
    fullName: pld.fullName || [iamas.surname, iamas.name, iamas.fatherName].filter(Boolean).join(' ') || pickS(/tam ad/i),
    pin: pld.pin || contEnt.pin || iamas.pin || pickS(/^f[iİı]n$/i),
    docNum: iamas.documentNumber || pickS(/seriya nömr/i),
    birthDate: iamas.birthDate || pickS(/doğum tarix/i),
    citizenship: iamas.citizenship || '',
    address: addr.address || '',
    ssn: contEnt.ssn || pickS(/^ssn$/i),
    employer: pld.employer || contEnt.employerName || voenBean.voenName || pickS(/işəgötürən/i),
    employerTin: contEnt.employerTin || voenBean.voen || '',
    dept: pickS(/struktur bölmə/i),
    workplaceType: lk.workplaceType || pickS(/iş yeri/i),
    position: pld.position || contDet.workPositionText || pickS(/vəzifə/i),
    salary: pld.salary || contDet.monthlySalary || contDet.salary || pickS(/əmək haqqı/i),
    currency: lk.currencyType || 'AZN',
    workMode: lk.workModeType || pickS(/iş rejimi/i),
    periodType: lk.contractPeriodType || '',
    workConditions: lk.workConditions || '',
    educationLabel: lk.education || '',
    beginDate: contDet.beginDate || pickS(/bağlanma tarixi|başlama tarixi/i),
    empStartDate: contDet.empJobStartDate || pickS(/işə başlama/i),
    mainBeginDate: contDet.mainContractBeginDate || pickS(/əsas müqavilənin başlama/i),
    endDate: contDet.endDate || pickS(/bitmə tarixi/i),
    vacGen: contDet.vacGenDur || pickS(/məzuniyyət günlərinin sayı \(ümumi\)/i),
    vacAdd: contDet.vacAddDurOne || pickS(/əlavə məzuniyyət/i),
    labourFunction: contTxt.labourFunction || '',
    paymentOtherCond: contTxt.paymentOtherCond || '',
    foodSupplements: contTxt.foodSupplements || '',
    protectionTools: contTxt.protectionTools || '',
    vacSpecific: contTxt.vacSpecificMeasures || '',
    workplaceSector: lk.workplaceSector || '',
    employmentClassification: lk.employmentClassification || contDet.employmentClassName || '',
    economicActivity: lk.economicActivity || contDet.economicActivityName || contEnt.economicActivityName || '',
    contractTemplateType: lk.contractTemplateType || '',
    personelCategory: lk.personelCategory || '',
    rewardAmount: contDet.rewardAmount ?? contTxt.rewardAmount ?? '',
    wagePayDay: contDet.wagePaymentDay || contDet.salaryPaymentDay || contTxt.salaryPaymentDay || '',
    badCondPay: contDet.badCondAddPayment ?? '',
    trialDur: contDet.trialDuration ? `${contDet.trialDuration} ${lk.trialDurationCycle || ''}`.trim() : '',
    termDate: pld.contractInfo?.editTermDate || pickS(/xitam tarixi/i),
    termReason: pld.contractInfo?.terminateReason
      ? [pld.contractInfo.terminateReason.item, pld.contractInfo.terminateReason.subItem, pld.contractInfo.terminateReason.value].filter(Boolean).join(' · ')
      : '',
    edList: Array.isArray(rd.EmasEducationInfosEnt) ? rd.EmasEducationInfosEnt : [],
    addItems: Array.isArray(rd.EmasContractAdditionalItemsEnt) ? rd.EmasContractAdditionalItemsEnt : [],
    docHtml: pld.docHtml || '',
    docText: pld.docText || '',
    attachments: Array.isArray(pld.attachments) ? pld.attachments : [],
    rawEditForm: rd,
    docMain: pld.docMain || null,
    contractInfo: pld.contractInfo || null,
    summary: sum,
  };
}

function extractEmasTermPairs(rawEditForm) {
  if (!rawEditForm || typeof rawEditForm !== 'object') return [];
  const skipEnt = new Set(['EmasEducationInfosEnt', 'EmasContractAdditionalItemsEnt']);
  const pairs = [];
  for (const [k, v] of Object.entries(rawEditForm)) {
    if (v == null || v === '' || skipEnt.has(k)) continue;
    if (typeof v !== 'object') {
      pairs.push([EMAS_FIELD_LABELS[k] || k, String(v)]);
      continue;
    }
    const first = Array.isArray(v) ? v[0] : v;
    if (!first || typeof first !== 'object') continue;
    for (const [sk, sv] of Object.entries(first)) {
      if (sv == null || typeof sv === 'object' || String(sv).trim() === '') continue;
      if (/^(oid|entity|docOid|contractId|status|createDate|updateDate|insertUser|updateUser|isDeleted)$/i.test(sk)) continue;
      pairs.push([EMAS_FIELD_LABELS[sk] || `${k}.${sk}`, String(sv)]);
    }
  }
  return pairs;
}

function buildEmasContractSheetHtml(doc, pld, f) {
  if (f.docHtml) {
    return `<div class="emas-doc-sheet">${sanitizeCapturedHtml(f.docHtml)}</div>`;
  }
  const titleAz = DOC_LABELS[doc.doc_type] || 'Əmək müqaviləsi';
  return `<div class="emas-doc-sheet">
    <div style="text-align:center; border-bottom:1.5px solid #0B2E59; padding-bottom:8px; margin-bottom:12px;">
      <div style="font-weight:700; font-size:15px; color:#0B2E59;">${esc(doc.doc_no || '')} — ${esc(titleAz)}</div>
      <div style="font-size:12px; color:#4A5A6E;">Tarix: ${esc(fmtAzDate(doc.doc_date))} · Status: ${esc(fmtStatus(doc.status))}</div>
    </div>
    <p><strong>1. Tərəflər:</strong> İşəgötürən <strong>${esc(f.employer || '—')}</strong>${f.employerTin ? ` (VÖEN: <code>${esc(f.employerTin)}</code>)` : ''} və İşçi <strong>${esc(f.fullName || '—')}</strong>${f.pin ? ` (FİN: <code>${esc(f.pin)}</code>)` : ''}${f.docNum ? ` (Vəsiqə: ${esc(f.docNum)})` : ''} arasında bağlanmış əmək sənədi.</p>
    <p><strong>2. Vəzifə və İş Şəraiti:</strong> Vəzifə — <strong>${esc(f.position || '—')}</strong>${f.dept ? ` (${esc(f.dept)})` : ''}; İş yeri — ${esc(f.workplaceType || 'Əsas')}${f.workConditions ? `; Əmək şəraiti — ${esc(f.workConditions)}` : ''}${f.workMode ? `; İş rejimi — ${esc(f.workMode)}` : ''}${f.employmentClassification ? `; Məşğulluq təsnifatı — ${esc(f.employmentClassification)}` : ''}.</p>
    <p><strong>3. Müqavilə Müddəti və Tarixlər:</strong> Növü — ${esc(f.periodType || '—')}; Bağlanma tarixi — ${esc(f.beginDate || fmtAzDate(doc.doc_date))}; İşə başlama — ${esc(f.empStartDate || '—')}${f.endDate ? `; Bitmə — ${esc(f.endDate)}` : ''}${f.trialDur ? `; Sınaq müddəti — ${esc(f.trialDur)}` : ''}.</p>
    <p><strong>4. Əmək Haqqı və Mükafat:</strong> Aylıq əmək haqqı — <strong>${esc(f.salary ? `${f.salary} ${f.currency}` : '—')}</strong>${f.rewardAmount !== '' ? `; Mükafat — ${esc(f.rewardAmount)} manat` : ''}${f.badCondPay !== '' ? `; Əlavə ödəniş — ${esc(f.badCondPay)} manat` : ''}${f.wagePayDay ? `; Ödənilmə günü — ayın ${esc(f.wagePayDay)}-i` : ''}${f.paymentOtherCond ? `; Digər ödəniş şərtləri: ${esc(f.paymentOtherCond)}` : ''}.</p>
    ${f.labourFunction ? `<p><strong>5. Əmək funksiyası:</strong> ${esc(f.labourFunction)}</p>` : ''}
    ${(f.vacGen || f.vacAdd || f.vacSpecific) ? `<p><strong>6. Məzuniyyət və Təminatlar:</strong> Ümumi məzuniyyət — ${esc(f.vacGen || '—')} gün${f.vacAdd ? `, əlavə — ${esc(f.vacAdd)} gün` : ''}${f.vacSpecific ? `; Tədbirlər: ${esc(f.vacSpecific)}` : ''}${f.foodSupplements ? `; Qida əlavələri: ${esc(f.foodSupplements)}` : ''}${f.protectionTools ? `; Mühafizə vasitələri: ${esc(f.protectionTools)}` : ''}.</p>` : ''}
    ${f.addItems.length ? `<div><strong>7. Əlavə Maddələr:</strong><ul>${f.addItems.map((a) => `<li><strong>${esc(a.item || '')}:</strong> ${esc(a.value || '')}</li>`).join('')}</ul></div>` : ''}
    ${f.termDate || f.termReason ? `<p style="color:#9a3412;"><strong>Xitam Məlumatı:</strong> Tarix — ${esc(f.termDate || '—')}; Əsas — ${esc(f.termReason || '—')}</p>` : ''}
    <div class="notice" style="margin-top:10px; margin-bottom:0; font-size:12px;">Bu mətn bazaya yığılmış ƏMAS məlumatları əsasında tərtib olunub. Portalda sənədin birbaşa «Sənəd» tabını açıb «Yenilərini Yüklə» etdikdə orijinal HTML görünüşü də saxlanılır.</div>
  </div>`;
}

const SKIP_GENERIC_KEYS = new Set([
  'fullInvoice', 'fullEmas', 'items', 'rawDocType', 'oid', 'doc_oid', 'docOid',
  'source', '_raw', 'editForm', 'person', 'contractInfo', 'lookupLabels', 'docMain', 'summary',
]);

function parseLocaleNum(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const raw = String(val ?? '').trim();
  if (!raw || /^\d{1,4}[./-]\d{1,2}[./-]\d{2,4}(\s+\d{1,2}:\d{2})?/.test(raw)) return null;
  const cleaned = raw.replace(/\u00a0/g, ' ').replace(/(azn|manat|₼|\s)+/gi, '').trim();
  if (!/^-?[\d.,]+$/.test(cleaned)) return null;
  let norm = cleaned;
  if (norm.includes(',') && norm.includes('.')) {
    norm = norm.lastIndexOf(',') > norm.lastIndexOf('.')
      ? norm.replace(/\./g, '').replace(',', '.')
      : norm.replace(/,/g, '');
  } else if (norm.includes(',')) {
    norm = /,\d{1,4}$/.test(norm) ? norm.replace(',', '.') : norm.replace(/,/g, '');
  }
  const num = Number(norm);
  return Number.isFinite(num) ? num : null;
}

function collectScalarPairs(obj, prefix = '', out = []) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  for (const [k, v] of Object.entries(obj)) {
    if (v == null || SKIP_GENERIC_KEYS.has(k)) continue;
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v !== 'object') {
      const s = String(v).trim();
      if (s !== '') out.push([key, s]);
    } else if (!prefix && !Array.isArray(v)) {
      collectScalarPairs(v, k, out);
    }
  }
  return out;
}

function getGenericDocMeta(doc, pld) {
  if (pld && pld.fullInvoice) {
    const amt = Number(pld.amount || 0);
    const vat = Number(pld.vat || 0);
    const itemCount = Array.isArray(pld.items) ? pld.items.length : 0;
    const infoHtml = `<strong>${amt.toFixed(2)} ₼</strong> (ƏDV: ${vat.toFixed(2)} ₼) · <span style="color:#1565C0;">${itemCount} mal</span>`;
    const infoText = `${amt.toFixed(2)} ₼ (ƏDV: ${vat.toFixed(2)} ₼) · ${itemCount} mal`;
    return {
      kind: 'invoice',
      numAmount: amt,
      flatPairs: collectScalarPairs(pld),
      infoHtml,
      infoText,
      searchText: `${amt.toFixed(2)} ${vat.toFixed(2)} ${itemCount} mal ${pld.invoiceComment || ''} ${doc.last_updated_at || ''}`.toLowerCase(),
    };
  }
  if (doc.portal === 'emas' || (pld && pld.fullEmas)) {
    const f = getEmasViewFields(doc, pld || {});
    const salNum = parseLocaleNum(f.salary);
    const bits = [];
    const plainBits = [];
    if (f.salary) {
      bits.push(`<strong>${esc(f.salary)} ₼</strong>`);
      plainBits.push(`${f.salary} ₼`);
    }
    if (f.position) {
      bits.push(esc(f.position));
      plainBits.push(f.position);
    }
    if (pld?.fullEmas) bits.push('<span style="color:#16a34a; font-size:11px;">✓ Tam içərisi</span>');
    const summaryPairs = collectScalarPairs(f.summary && typeof f.summary === 'object' ? f.summary : pld);
    const fallbackTs = String(doc.last_updated_at || '').slice(0, 19).replace('T', ' ');
    return {
      kind: 'emas',
      emasFields: f,
      numAmount: salNum,
      flatPairs: summaryPairs,
      infoHtml: bits.length ? bits.join(' · ') : esc(fallbackTs),
      infoText: plainBits.length ? plainBits.join(' · ') : fallbackTs,
      searchText: `${plainBits.join(' ')} ${f.fullName || ''} ${f.pin || ''} ${f.employer || ''} ${summaryPairs.map(([, v]) => v).join(' ')} ${fallbackTs}`.toLowerCase(),
    };
  }
  const flatPairs = collectScalarPairs(pld || {});
  const directAmtCandidates = [
    pld?.amount, pld?.totalAmount, pld?.total, pld?.sum, pld?.yekun,
    pld?.['Əvəzləşdirilən ƏDV məbləği'], pld?.['Əvəzləşdirilən məbləğ'], pld?.['Əvəzləşən məbləğ'], pld?.['Əvəzləşən ƏDV'],
    pld?.['Yekun məbləğ'], pld?.['Məbləğ'], pld?.['ƏDV məbləği'],
    pld?.['Cəmi məbləğ'], pld?.['Sığorta haqqı'], pld?.['Ödəniş məbləği'], pld?.['Qalıq'],
  ];
  let numAmount = null;
  for (const cand of directAmtCandidates) {
    const parsed = parseLocaleNum(cand);
    if (parsed !== null) { numAmount = parsed; break; }
  }
  const amtKeyRx = /(məbləğ|mebleg|yekun|cəm|total|amount|sum|əməkhaqqı|əmək haqqı|maaş|sığorta haqq|sığorta məbləğ|qalıq|borc|ədv|edv|balance|ödəniş|qiymət|price|hesablanmış|dəyər)/i;
  const nonAmtKeyRx = /(voen|vöen|tin|kod|code|nömrə|nomre|say|id|tarix|date|il|ay)/i;
  if (numAmount === null) {
    for (const [k, v] of flatPairs) {
      const kNorm = k.replace(/İ/g, 'i').replace(/I/g, 'ı');
      if (amtKeyRx.test(kNorm) && !nonAmtKeyRx.test(kNorm)) {
        const parsed = parseLocaleNum(v);
        if (parsed !== null) { numAmount = parsed; break; }
      }
    }
  }
  const skipDup = new Set(
    [doc.doc_no, doc.doc_date, doc.counterparty, doc.status]
      .map((x) => String(x || '').trim().toLowerCase())
      .filter(Boolean)
  );
  const informative = flatPairs.filter(([k, v]) => !skipDup.has(v.toLowerCase()) && !/^(row_?index|index|nr|n)$/i.test(k));
  const bits = [];
  const plainBits = [];
  let amtShown = false;
  if (numAmount !== null) {
    bits.push(`<strong>${numAmount.toFixed(2)} ₼</strong>`);
    plainBits.push(`${numAmount.toFixed(2)} ₼`);
    amtShown = true;
  }
  for (const [k, v] of informative) {
    if (plainBits.length >= 3) break;
    const pNum = parseLocaleNum(v);
    if (amtShown && pNum !== null && Math.abs(pNum - numAmount) < 0.005) continue;
    const shortVal = v.length > 48 ? `${v.slice(0, 45)}...` : v;
    bits.push(`${esc(k)}: ${esc(shortVal)}`);
    plainBits.push(`${k}: ${shortVal}`);
  }
  const fallbackTs = String(doc.last_updated_at || '').slice(0, 19).replace('T', ' ');
  const infoText = plainBits.length ? plainBits.join(' · ') : fallbackTs;
  return {
    kind: 'generic',
    numAmount,
    flatPairs,
    infoHtml: bits.length ? bits.join(' · ') : esc(fallbackTs),
    infoText,
    searchText: `${infoText} ${flatPairs.map(([k, v]) => `${k} ${v}`).join(' ')} ${fallbackTs}`.toLowerCase(),
  };
}

function summarizeFilteredTotals(items) {
  let invCount = 0;
  let sumCost = 0;
  let sumVat = 0;
  let sumTot = 0;
  let emasSalCount = 0;
  let emasSalSum = 0;
  let genNumCount = 0;
  let genNumSum = 0;
  let isbIscilerCount = 0;
  let isbUninsuredCount = 0;
  let emasUninsuredCount = 0;
  let evezReadyCount = 0;
  let evezFullCount = 0;
  let evezFullSum = 0;
  let evezPartialCount = 0;
  let evezPartialOffsetSum = 0;
  let evezPartialVatSum = 0;
  let evezNoneCount = 0;
  let evezNoneVatSum = 0;
  let evezNoVatCount = 0;
  let evezNoVatAmtSum = 0;
  let evezOffsetSum = 0;

  for (const it of items) {
    const pld = it.pld || {};
    const meta = it.meta || getGenericDocMeta(it.doc, pld);
    const insState = it.insState ?? getEmployeeInsuranceState(it.doc, pld);
    const evezState = it.evezState;
    if (evezState?.ready) {
      evezReadyCount++;
      const offAmt = Number(evezState.offsetAmount || 0);
      const invVat = Number(evezState.invoiceVat || 0);
      const grossAmt = Number(it.invRec?.amount ?? pld.amount ?? pld.costWithoutVat ?? 0) || 0;
      evezOffsetSum += offAmt;
      if (evezState.statusKey === 'full') {
        evezFullCount++;
        evezFullSum += offAmt;
      } else if (evezState.statusKey === 'partial') {
        evezPartialCount++;
        evezPartialOffsetSum += offAmt;
        evezPartialVatSum += invVat;
      } else if (evezState.statusKey === 'novat') {
        evezNoVatCount++;
        evezNoVatAmtSum += grossAmt;
      } else {
        evezNoneCount++;
        evezNoneVatSum += invVat;
      }
    }
    if (it.doc?.portal === 'isb' && it.doc?.doc_type === 'isb_isciler') {
      isbIscilerCount++;
      if (insState === 'uninsured') isbUninsuredCount++;
    } else if (it.doc?.portal === 'emas' && insState === 'uninsured') {
      emasUninsuredCount++;
    }
    if (pld.fullInvoice) {
      invCount++;
      sumCost += Number(pld.costWithoutVat || 0);
      sumVat += Number(pld.vat || 0);
      sumTot += Number(pld.amount || 0);
    } else if (meta.kind === 'emas') {
      if (meta.numAmount !== null) {
        emasSalCount++;
        emasSalSum += meta.numAmount;
      }
    } else if (meta.numAmount !== null) {
      genNumCount++;
      genNumSum += meta.numAmount;
    }
  }
  return {
    invCount, sumCost, sumVat, sumTot,
    emasSalCount, emasSalSum,
    genNumCount, genNumSum,
    isbIscilerCount,
    isbUninsuredCount,
    isbInsuredCount: Math.max(0, isbIscilerCount - isbUninsuredCount),
    emasUninsuredCount,
    evezReadyCount,
    evezFullCount,
    evezFullSum,
    evezPartialCount,
    evezPartialOffsetSum,
    evezPartialVatSum,
    evezNoneCount,
    evezNoneVatSum,
    evezNoVatCount,
    evezNoVatAmtSum,
    evezOffsetSum,
  };
}

function buildPrintableGenericDocHtml(doc, pld, pdfMode = false) {
  const titleAz = DOC_LABELS[doc.doc_type] || doc.doc_type || 'Sənəd';
  const meta = getGenericDocMeta(doc, pld);
  const stdRows = [
    ['Portal', String(doc.portal || '').toUpperCase()],
    ['Kateqoriya', titleAz],
    ['Sənəd №', doc.doc_no || '—'],
    ['Tarix', fmtAzDate(doc.doc_date)],
    ['Qarşı tərəf', getDocCounterpartyDisplay(doc, pld) || '—'],
    ['Status', fmtStatus(doc.status)],
    ['Məbləğ (müəyyən edilən)', meta.numAmount !== null ? `${meta.numAmount.toFixed(2)} ₼` : ''],
  ].filter(([, v]) => v);
  const detRows = meta.flatPairs.length
    ? meta.flatPairs.map(([k, v]) => `<tr><th style="width:36%;background:#F4F8FD;">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')
    : '<tr><td colspan="2" style="text-align:center;color:#666;">Əlavə sahə yoxdur</td></tr>';

  return `<!DOCTYPE html>
<html lang="az">
<head>
  <meta charset="UTF-8" />
  <title>${esc(doc.doc_no || titleAz)} - PortalMonitor</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #111; margin: 0; padding: 18px; font-size: 12.5px; background: #fff; }
    .no-print { background: #E8F1FC; border: 1px solid #9EC0E6; border-radius: 8px; padding: 10px 14px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .no-print button { background: #0B2E59; color: #fff; border: none; border-radius: 6px; padding: 7px 14px; font-weight: 600; cursor: pointer; }
    h1 { margin: 0; font-size: 17px; color: #0B2E59; }
    h3 { margin: 14px 0 6px; font-size: 13.5px; color: #0B2E59; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 12px; }
    th, td { border: 1px solid #B8C9DE; padding: 6px 8px; text-align: left; vertical-align: top; }
    @media print { .no-print { display: none !important; } body { padding: 0; } }
  </style>
</head>
<body>
  <div class="no-print">
    <div><strong>${esc(pdfMode ? '📄 PDF olaraq saxlamaq üçün printerdə «Save as PDF» seçin.' : '🖨️ Sənədin çap görünüşü')}</strong></div>
    <div style="display:flex; gap:8px; align-items:center;">
      <button type="button" onclick="pmClosePrintWin()">← Geri</button>
      <button onclick="window.print()">🖨️ Çap et / PDF kimi saxla</button>
    </div>
  </div>
  <h1>${esc(titleAz)} · ${esc(doc.doc_no || `#${doc.id}`)}</h1>
  <div style="color:#4A5A6E; margin:4px 0 12px;">PortalMonitor · Tarix: ${esc(fmtAzDate(doc.doc_date))} · Status: <strong>${esc(fmtStatus(doc.status))}</strong></div>
  <h3>Əsas Məlumatlar</h3>
  <table><tbody>${stdRows.map(([k, v]) => `<tr><th style="width:36%;background:#F4F8FD;">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>
  <h3>Sənəd Tərkibi və Detallar</h3>
  <table><tbody>${detRows}</tbody></table>
  <script>function pmClosePrintWin(){try{if(window.frameElement){window.frameElement.remove()}else{window.close()}}catch(_){}}document.addEventListener('keydown',(e)=>{if(e.key==='Escape')pmClosePrintWin();});window.addEventListener('load', () => { setTimeout(() => { try { window.focus(); window.print(); } catch (_) {} }, 250); });</script>
</body>
</html>`;
}

function buildPrintableDocsListHtml(items, heading, pdfMode = false, opts = {}) {
  const comp = companies.find((c) => c.id === activeCompanyId);
  const compLabel = comp ? `${comp.name} (${comp.voen})` : '';
  const tot = summarizeFilteredTotals(items);
  const fullMode = Boolean(opts?.fullInvoiceMode && window.PMInvoiceFields && items.some((it) => it.invRec));
  const totParts = [`Sənəd sayı: <strong>${items.length}</strong>`];
  if (tot.invCount > 0) {
    totParts.push(`Qaimələr — ƏDV-siz: <strong>${tot.sumCost.toFixed(2)} ₼</strong>`, `ƏDV: <strong>${tot.sumVat.toFixed(2)} ₼</strong>`, `Yekun: <strong>${tot.sumTot.toFixed(2)} ₼</strong>`);
  }
  if (tot.evezReadyCount > 0) {
    totParts.push(
      `Əvəzləşmə — <span style="color:#166534;font-weight:700;">Əvəzləşib: ${tot.evezFullCount} (${tot.evezFullSum.toFixed(2)} ₼)</span>, <span style="color:#854D0E;font-weight:700;">Qismən: ${tot.evezPartialCount} (${tot.evezPartialOffsetSum.toFixed(2)} / ${tot.evezPartialVatSum.toFixed(2)} ₼)</span>, <span style="color:#991B1B;font-weight:700;">Əvəzləşməyib: ${tot.evezNoneCount} (${tot.evezNoneVatSum.toFixed(2)} ₼ ƏDV)</span>${tot.evezNoVatCount > 0 ? `, <span style="color:#475569;font-weight:700;">ƏDV-siz: ${tot.evezNoVatCount} (${tot.evezNoVatAmtSum.toFixed(2)} ₼)</span>` : ''} (Əvəzləşən cəmi: <strong>${tot.evezOffsetSum.toFixed(2)} ₼</strong>)`
    );
  }
  if (tot.emasSalCount > 0) totParts.push(`ƏMAS aylıq əməkhaqqı cəmi (${tot.emasSalCount}): <strong>${tot.emasSalSum.toFixed(2)} ₼</strong>`);
  if (tot.emasUninsuredCount > 0) totParts.push(`ƏMAS sığortasız işçi: <strong style="color:#DC2626;">${tot.emasUninsuredCount}</strong>`);
  if (tot.isbIscilerCount > 0) {
    totParts.push(`İSB işçi — Sığortalı: <strong>${tot.isbInsuredCount}</strong>, Sığortasız: <strong style="color:#DC2626;">${tot.isbUninsuredCount}</strong>`);
  }
  if (tot.genNumCount > 0) totParts.push(`Digər sənədlər cəmi (${tot.genNumCount}): <strong>${tot.genNumSum.toFixed(2)} ₼</strong>`);

  const showIncomingEvezCompact = items.some((it) => it.doc?.doc_type === 'gelen_qaime') && items.every((it) => it.doc?.doc_type === 'gelen_qaime');
  const showCompactIsbCols = items.length > 0 && items.every((it) => it.doc?.portal === 'isb' || it.doc?.doc_type === 'isb_isciler');
  const printEvezBadge = (evezState) => {
    if (!evezState || !evezState.ready) return '—';
    const stMap = {
      full: 'background:#DCFCE7;color:#166534;border:1px solid #86EFAC;',
      partial: 'background:#FEF9C3;color:#854D0E;border:1px solid #FDE047;',
      none: 'background:#FEE2E2;color:#991B1B;border:1px solid #FCA5A5;',
      novat: 'background:#F1F5F9;color:#475569;border:1px solid #CBD5E1;',
    };
    return `<span style="${stMap[evezState.statusKey] || ''}padding:2px 7px;border-radius:999px;font-weight:700;white-space:nowrap;">${esc(evezState.statusLabel)}</span>`;
  };

  let theadHtml = `<tr>
        <th style="text-align:right;">№</th><th>Portal</th><th>Növ</th><th>Sənəd №</th><th>Tarix</th><th>Dövr</th><th>Qarşı tərəf</th><th>Məbləğ / Tərkib</th><th>Status</th>${showCompactIsbCols ? '<th>Sığortasız işçi (Sığortalanmalı)</th>' : ''}${showIncomingEvezCompact ? '<th>Əvəzləşən məbləğ</th><th>Əvəzləşmə statusu</th>' : ''}
      </tr>`;
  let rowsHtml = '';
  if (fullMode) {
    const baseCols = window.PMInvoiceFields.FULL_INVOICE_COLUMNS;
    const hasIncomingFull = items.some((it) => it.doc?.doc_type === 'gelen_qaime');
    const cols = hasIncomingFull ? [...baseCols, ...(window.PMInvoiceFields.EVEZ_INVOICE_COLUMNS || [])] : baseCols;
    theadHtml = `<tr>${cols.map((c) => `<th>${esc(c.title)}</th>`).join('')}</tr>`;
    const sums = { excise: 0, costWithoutVat: 0, vat: 0, vat18: 0, withoutVat: 0, vatFree: 0, zeroVat: 0, roadTax: 0, amount: 0, advanceAmount: 0, evezOffsetAmount: 0 };
    const invItems = items.filter((it) => it.invRec);
    rowsHtml = invItems.length
      ? invItems.map((it, idx) => {
        const rec = it.invRec;
        for (const k of Object.keys(sums)) sums[k] += Number(rec[k] || 0);
        return `<tr>${cols.map((c) => {
          if (c.key === 'rowNo') return `<td style="text-align:center;">${idx + 1}</td>`;
          if (c.key === 'evezOffsetStatus') return `<td style="text-align:center;white-space:nowrap;">${printEvezBadge(it.evezState)}</td>`;
          if (c.type === 'num') return `<td style="text-align:right;white-space:nowrap;">${esc(fmtInvoiceNumUI(rec[c.key]))}</td>`;
          if (c.type === 'optNum') return `<td style="text-align:right;white-space:nowrap;">${rec[c.key] != null ? esc(fmtInvoiceNumUI(rec[c.key])) : ''}</td>`;
          const alignStyle = c.align === 'center' ? 'text-align:center;white-space:nowrap;' : '';
          return `<td style="${alignStyle}">${esc(rec[c.key] ?? '')}</td>`;
        }).join('')}</tr>`;
      }).join('')
        + `<tr style="background:#E2ECF8;font-weight:700;">${cols.map((c) => {
          if (c.key === 'name') return `<td>CƏMİ (${invItems.length} qaimə)</td>`;
          if (c.key === 'evezOffsetAmount' && companyEvezlesmeIndex.total <= 0) return '<td></td>';
          if (c.type === 'num' || c.type === 'optNum') return `<td style="text-align:right;white-space:nowrap;">${esc(fmtInvoiceNumUI(sums[c.key]))}</td>`;
          return '<td></td>';
        }).join('')}</tr>`
      : `<tr><td colspan="${cols.length}" style="text-align:center;color:#666;">Siyahıda qaimə yoxdur</td></tr>`;
  } else {
    rowsHtml = items.length
      ? items.map((it, idx) => {
        const d = it.doc;
        const meta = it.meta || getGenericDocMeta(d, it.pld || {});
        const insState = it.insState ?? getEmployeeInsuranceState(d, it.pld || {});
        const isUnins = insState === 'uninsured';
        const rowStyle = isUnins ? ' style="background:#FEE2E2;color:#7F1D1D;"' : '';
        let statusCell = isUnins
          ? (d.portal === 'isb'
            ? `<span style="background:#DC2626;color:#FFFFFF;padding:2px 7px;border-radius:999px;font-weight:700;">${esc(fmtStatus(d.status))}</span>`
            : `${esc(fmtStatus(d.status))} <span style="background:#DC2626;color:#FFFFFF;padding:2px 7px;border-radius:999px;font-weight:700;">Sığortasız</span>`)
          : esc(fmtStatus(d.status));
        if (!showIncomingEvezCompact && it.evezState?.ready) {
          statusCell += ` ${printEvezBadge(it.evezState)}`;
        }
        const evezCells = showIncomingEvezCompact
          ? `<td style="text-align:right;white-space:nowrap;">${it.evezState?.ready ? `${fmtInvoiceNumUI(it.evezState.offsetAmount)} ₼` : '—'}</td><td style="text-align:center;white-space:nowrap;">${printEvezBadge(it.evezState)}</td>`
          : '';
        const isbExtraCell = showCompactIsbCols
          ? (() => {
            const empName = window.PMInvoiceFields ? window.PMInvoiceFields.extractIsbEmployeeName(d, it.pld || {}) : getDocCounterpartyDisplay(d, it.pld || {});
            const txtNote = isUnins ? (empName ? `${empName} · Sığortasız` : 'Sığortasız') : '—';
            return `<td style="white-space:nowrap;">${isUnins ? `<span style="background:#FEE2E2;color:#991B1B;border:1px solid #FCA5A5;padding:2px 7px;border-radius:999px;font-weight:700;">${esc(txtNote)}</span>` : esc(txtNote)}</td>`;
          })()
          : '';
        return `<tr${rowStyle}>
          <td style="text-align:right;white-space:nowrap;${isUnins ? 'border-left:4px solid #DC2626;' : ''}">${idx + 1}</td>
          <td>${esc(String(d.portal || '').toUpperCase())}</td>
          <td>${esc(DOC_LABELS[d.doc_type] || d.doc_type)}</td>
          <td style="white-space:nowrap;">${esc(d.doc_no || '')}</td>
          <td style="white-space:nowrap;">${esc(fmtAzDate(d.doc_date))}</td>
          <td style="white-space:nowrap;">${esc(it.periodMeta?.label || '—')}</td>
          <td>${esc(getDocCounterpartyDisplay(d, it.pld || {}))}</td>
          <td>${esc(meta.infoText || '')}</td>
          <td>${statusCell}</td>
          ${isbExtraCell}
          ${evezCells}
        </tr>`;
      }).join('')
      : `<tr><td colspan="${showIncomingEvezCompact ? 11 : (showCompactIsbCols ? 10 : 9)}" style="text-align:center;color:#666;">Siyahıda sənəd yoxdur</td></tr>`;
  }

  return `<!DOCTYPE html>
<html lang="az">
<head>
  <meta charset="UTF-8" />
  <title>${esc(heading || 'Sənədlər Siyahısı')} - PortalMonitor</title>
  <style>
    @page { size: A4 landscape; margin: ${fullMode ? '7mm' : '11mm'}; }
    * { box-sizing: border-box; }
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #111; margin: 0; padding: ${fullMode ? '10px' : '14px'}; font-size: ${fullMode ? '9px' : '11.5px'}; background: #fff; }
    .no-print { background: #E8F1FC; border: 1px solid #9EC0E6; border-radius: 8px; padding: 9px 14px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .no-print button { background: #0B2E59; color: #fff; border: none; border-radius: 6px; padding: 7px 14px; font-weight: 600; cursor: pointer; }
    .hdr { border-bottom: 2px solid #0B2E59; padding-bottom: 8px; margin-bottom: 10px; display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; }
    .hdr h1 { margin: 0; font-size: 16px; color: #0B2E59; }
    .summary { background: #F4F8FD; border: 1px solid #B8C9DE; border-radius: 6px; padding: 7px 10px; margin-bottom: 10px; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: ${fullMode ? '8px' : '11px'}; }
    th, td { border: 1px solid #B8C9DE; padding: ${fullMode ? '3px 4px' : '5px 7px'}; text-align: left; vertical-align: top; }
    th { background: ${fullMode ? '#2F6396' : '#0B2E59'}; color: #fff; font-weight: 600; }
    tr:nth-child(even) td { background: #F6F9FD; }
    * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    @media print { .no-print { display: none !important; } body { padding: 0; } }
  </style>
</head>
<body>
  <div class="no-print">
    <div><strong>${esc(pdfMode ? '📄 Siyahını PDF kimi saxlamaq üçün printerdə «Save as PDF» seçin.' : '🖨️ Filtrlənmiş siyahının çap görünüşü')}</strong></div>
    <div style="display:flex; gap:8px; align-items:center;">
      <button type="button" onclick="pmClosePrintWin()">← Geri</button>
      <button onclick="window.print()">🖨️ Çap et / PDF kimi saxla</button>
    </div>
  </div>
  <div class="hdr">
    <div>
      <h1>${esc(heading || 'Sənədlər Siyahısı')}</h1>
      <div style="color:#4A5A6E; margin-top:2px;">${esc(compLabel)} · PortalMonitor</div>
    </div>
    <div style="color:#4A5A6E;">Çap tarixi: ${esc(new Date().toLocaleString('az-AZ'))}</div>
  </div>
  <div class="summary">${totParts.join(' &nbsp;·&nbsp; ')}</div>
  <table>
    <thead>${theadHtml}</thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <script>function pmClosePrintWin(){try{if(window.frameElement){window.frameElement.remove()}else{window.close()}}catch(_){}}document.addEventListener('keydown',(e)=>{if(e.key==='Escape')pmClosePrintWin();});window.addEventListener('load', () => { setTimeout(() => { try { window.focus(); window.print(); } catch (_) {} }, 250); });</script>
</body>
</html>`;
}

function triggerHtmlPrint(html, titleSlug = 'portalmonitor_cap') {
  const win = window.open('', '_blank', 'width=1020,height=780');
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
    return;
  }
  let frame = $('#pmPrintIframe');
  if (!frame) {
    frame = document.createElement('iframe');
    frame.id = 'pmPrintIframe';
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    document.body.appendChild(frame);
  }
  const origTitle = document.title;
  document.title = String(titleSlug || 'portalmonitor_cap').replace(/[^A-Za-z0-9_-]/g, '_');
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

function buildPrintableEmasHtml(doc, pld, pdfMode = false) {
  const f = getEmasViewFields(doc, pld);
  const titleAz = DOC_LABELS[doc.doc_type] || 'ƏMAS Sənədi';
  const row = (lbl, val) => (val !== '' && val != null) ? `<tr><th style="width:36%;background:#F4F8FD;">${esc(lbl)}</th><td>${esc(val)}</td></tr>` : '';
  const termEntries = extractEmasTermPairs(f.rawEditForm);
  const termHtml = termEntries.length
    ? `<h3>Müqavilə / Sənədin Digər Bəndləri</h3><table><tbody>${termEntries.map(([k, v]) => row(k, v)).join('')}</tbody></table>`
    : '';
  const docBodyHtml = buildEmasContractSheetHtml(doc, pld, f);
  const edHtml = f.edList.length
    ? `<h3>Təhsil Məlumatları</h3><table><thead><tr><th>Təhsil müəssisəsi</th><th>İxtisas</th><th>Diplom</th></tr></thead><tbody>${f.edList.map((e) => `<tr><td>${esc(e.university || '')}</td><td>${esc(e.qualification || '')}</td><td>${esc([e.diplomaSeries, e.diplomaNumber, e.diplomaOrderDate].filter(Boolean).join(' · '))}</td></tr>`).join('')}</tbody></table>`
    : '';
  const addHtml = f.addItems.length
    ? `<h3>Əlavə Maddələr / Şərtlər</h3><table><thead><tr><th>Maddə</th><th>Mətn</th></tr></thead><tbody>${f.addItems.map((a) => `<tr><td>${esc(a.item || '—')}</td><td>${esc(a.value || '')}</td></tr>`).join('')}</tbody></table>`
    : '';

  return `<!DOCTYPE html>
<html lang="az">
<head>
  <meta charset="UTF-8" />
  <title>${esc(doc.doc_no || 'EMAS')} - ${esc(titleAz)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #111; margin: 0; padding: 18px; font-size: 12.5px; background: #fff; }
    .no-print { background: #E8F1FC; border: 1px solid #9EC0E6; border-radius: 8px; padding: 10px 14px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: center; }
    .no-print button { background: #0B2E59; color: #fff; border: none; border-radius: 6px; padding: 7px 14px; font-weight: 600; cursor: pointer; }
    h1 { margin: 0; font-size: 17px; color: #0B2E59; }
    h3 { margin: 14px 0 6px; font-size: 13.5px; color: #0B2E59; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 10px; font-size: 12px; }
    th, td { border: 1px solid #B8C9DE; padding: 6px 8px; text-align: left; vertical-align: top; }
    @media print { .no-print { display: none !important; } body { padding: 0; } }
  </style>
</head>
<body>
  <div class="no-print">
    <div><strong>${esc(pdfMode ? 'PDF olaraq saxlamaq üçün «Microsoft Print to PDF» seçin.' : 'Sənədin rəsmi çap görünüşü')}</strong></div>
    <div style="display:flex; gap:8px; align-items:center;">
      <button type="button" onclick="pmClosePrintWin()">← Geri</button>
      <button onclick="window.print()">🖨️ Çap et / PDF kimi saxla</button>
    </div>
  </div>
  <h1>${esc(titleAz)} · ${esc(doc.doc_no || '')}</h1>
  <div style="color:#4A5A6E; margin:4px 0 12px;">Tarix: ${esc(fmtAzDate(doc.doc_date))} · Status: <strong>${esc(fmtStatus(doc.status))}</strong></div>
  <h3>Sənəd (Müqavilə Mətni)</h3>
  ${docBodyHtml}
  <h3>İşçi Haqqında</h3>
  <table><tbody>
    ${row('Tam adı', f.fullName)}${row('FİN', f.pin)}${row('Şəxsiyyət vəsiqəsi', f.docNum)}${row('Doğum tarixi', f.birthDate)}${row('Vətəndaşlıq', f.citizenship)}${row('SSN', f.ssn)}${row('Ünvan', f.address)}${row('Təhsil səviyyəsi', f.educationLabel)}
  </tbody></table>
  <h3>İşəgötürən və Əmək Şərtləri</h3>
  <table><tbody>
    ${row('İşəgötürən', f.employer)}${row('İşəgötürən VÖEN', f.employerTin)}${row('Struktur bölmə', f.dept)}${row('İş yeri', f.workplaceType)}${row('Vəzifə', f.position)}${row('Aylıq əmək haqqı', f.salary ? `${f.salary} ${f.currency}` : '')}${row('Müqavilə müddəti', f.periodType)}${row('İş rejimi', f.workMode)}${row('İş şəraiti', f.workConditions)}${row('Əsas müqavilə tarixi', f.mainBeginDate)}${row('Bağlanma tarixi', f.beginDate)}${row('İşə başlama tarixi', f.empStartDate)}${row('Bitmə tarixi', f.endDate)}${row('Ümumi məzuniyyət günü', f.vacGen)}${row('Əlavə məzuniyyət günü', f.vacAdd)}${row('Xitam tarixi', f.termDate)}${row('Xitam əsası', f.termReason)}
  </tbody></table>
  ${f.labourFunction || f.paymentOtherCond || f.foodSupplements || f.protectionTools || f.vacSpecific ? `<h3>Əmək Funksiyası və Əlavə Təminatlar</h3><table><tbody>${row('Əmək funksiyası', f.labourFunction)}${row('Ödəniş şərtləri', f.paymentOtherCond)}${row('Qida əlavələri', f.foodSupplements)}${row('Mühafizə vasitələri', f.protectionTools)}${row('Məzuniyyət tədbirləri', f.vacSpecific)}</tbody></table>` : ''}
  ${edHtml}${addHtml}${termHtml}
  <script>function pmClosePrintWin(){try{if(window.frameElement){window.frameElement.remove()}else{window.close()}}catch(_){}}document.addEventListener('keydown',(e)=>{if(e.key==='Escape')pmClosePrintWin();});window.addEventListener('load', () => { setTimeout(() => { try { window.focus(); window.print(); } catch (_) {} }, 250); });</script>
</body>
</html>`;
}

function triggerInvoicePrint(doc, pdfMode = false) {
  let pld = {};
  try { pld = JSON.parse(doc.payload_json || '{}'); } catch (_) {}
  const html = (doc.portal === 'emas' || pld.fullEmas)
    ? buildPrintableEmasHtml(doc, pld, pdfMode)
    : (pld.fullInvoice
      ? buildPrintableInvoiceHtml(doc, pld, pdfMode)
      : buildPrintableGenericDocHtml(doc, pld, pdfMode));
  const serial = pld.serialNumber || doc.doc_no || `sened_${doc.id}`;
  triggerHtmlPrint(html, `${serial}_sened`);
}

function exportSingleInvoiceCsv(docId) {
  window.location.href = `/api/documents/export-excel?companyId=${activeCompanyId}&docId=${encodeURIComponent(docId)}`;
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

function fmtLocalSyncTime(iso) {
  const s = String(iso || '').trim();
  if (!s) return '—';
  const d = new Date(s);
  if (!Number.isNaN(d.getTime()) && /(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  return fmtAzDate(s);
}

function updateDownloadButtons(count, isUpToDate = false) {
  const mainBtn = $('#btnDownloadAnalyzed');
  const okBtn = $('#btnConfirmDownloadOk');
  const isEmas = currentPlan?.mode === 'emas_docs' || $('#pilotPortal')?.value === 'emas';
  const isEdv = currentPlan?.mode === 'edv_evezlesme' || $('#invDirSelect')?.value === 'vergi_evezlesen';
  if (mainBtn) {
    mainBtn.disabled = !count;
    mainBtn.textContent = count > 0
      ? (isEdv ? '2. Əlavə 1 Excel Yüklə' : (isEmas ? `2. İçləri ilə Yüklə (${count})` : `2. Yüklə (${count})`))
      : (isUpToDate ? '✓ Baza aktualdır' : (isEmas ? '2. İçləri ilə Yüklə' : '2. Avtomat Yüklə'));
  }
  if (okBtn) {
    okBtn.disabled = !count;
    okBtn.textContent = count > 0
      ? (isEdv ? '✓ OK — Əlavə 1 Excel Yüklə' : `✓ OK — ${isEmas ? 'İçləri ilə Yüklə' : 'Yüklə'} (${count})`)
      : (isEmas ? 'Yeni sənəd yoxdur' : 'Yeni qaimə yoxdur');
  }
}

async function renderAnalysisSummary(s, skipCompanySwitch = false) {
  currentPlan = s;
  if (s.detectedPortal && $('#pilotPortal')) {
    $('#pilotPortal').value = s.detectedPortal;
  }
  if (!skipCompanySwitch && s.companyId && s.companyId !== activeCompanyId) {
    await persistActiveCompany(s.companyId);
    await loadCompanies();
    loadDashboard();
    loadDocuments();
    loadBackups();
  }

  const box = $('#analyzeBox');
  if (!box) return;
  $('#syncBox')?.classList.add('hidden');

  if (s.mode === 'emas_docs') {
    const c = s.countsByCat || {};
    const breakdown = [];
    if (c.emas_muqavile) breakdown.push(`Qüvvədə olan müqavilə: ${c.emas_muqavile}`);
    if (c.emas_deyisiklik) breakdown.push(`Dəyişiklik: ${c.emas_deyisiklik}`);
    if (c.emas_xitam) breakdown.push(`Etibarlı xitam əmri: ${c.emas_xitam}`);
    const mainMsg = s.toFetchCount > 0
      ? `<strong>${esc(s.companyName || s.companyVoen)}</strong> üzrə <strong>${s.toFetchCount}</strong> ƏMAS sənədinin tam içərisi (işçi, əmək funksiyası, şərtlər) oxunub müvafiq qovluqlara yazılacaq.`
      : `Bazada bu səhifədəki bütün ƏMAS sənədlərinin (<strong>${s.unchangedCount}</strong> ədəd) tam içərisi artıq mövcuddur.`;
    box.className = `analyze-box${s.toFetchCount === 0 ? ' uptodate' : ''}`;
    box.innerHTML = `
      <div class="row" style="justify-content:space-between; align-items:center;">
        <div><strong>Şirkət:</strong> ${esc(s.companyName || '—')} (<code>${esc(s.companyVoen || '—')}</code>)</div>
        <div style="font-size:12.5px; color:var(--muted);">${esc(breakdown.join(' · ') || s.pageTitle || 'ƏMAS')}</div>
      </div>
      <div class="stat-strip">
        <div class="stat-chip"><div class="stat-chip-label">Portalda tapılan</div><div class="stat-chip-val">${s.portalTotal}</div></div>
        <div class="stat-chip"><div class="stat-chip-label">Bazada tam var</div><div class="stat-chip-val">${s.unchangedCount}</div></div>
        <div class="stat-chip highlight"><div class="stat-chip-label">İçərisi oxunacaq</div><div class="stat-chip-val">${s.toFetchCount}</div></div>
      </div>
      <div class="checkpoint-msg">${mainMsg}</div>
      <div class="row" style="justify-content:space-between; align-items:center; margin-top:10px;">
        <div class="row" style="align-items:center;">
          <button id="btnConfirmDownloadOk" class="btn ok" type="button" ${s.toFetchCount ? '' : 'disabled'}>
            ${s.toFetchCount ? `✓ OK — İçləri ilə Yüklə (${s.toFetchCount})` : 'Yeni sənəd yoxdur'}
          </button>
          <button id="btnCancelAnalysis" class="btn" type="button">Bağla</button>
        </div>
        <label style="font-size:12.5px; color:var(--muted); cursor:pointer; display:flex; align-items:center; gap:6px;">
          <input id="chkForceAllInvoices" type="checkbox" />
          Hamısının içərisini yenidən oxu (${s.portalTotal})
        </label>
      </div>
    `;
    updateDownloadButtons(s.toFetchCount, s.toFetchCount === 0);
    notice('');
    return;
  }

  if (s.mode === 'edv_evezlesme') {
    const pTxt = s.edvPeriod || 'Ən sonuncu dövr';
    const declTxt = [s.declType, s.declDate || s.declNo].filter(Boolean).join(' · ');
    box.className = 'analyze-box';
    box.innerHTML = `
      <div class="row" style="justify-content:space-between; align-items:center;">
        <div><strong>Şirkət:</strong> ${esc(s.companyName || 'Seçilmiş şirkət')} ${s.companyVoen ? `(<code>${esc(s.companyVoen)}</code>)` : ''}</div>
        <div style="font-size:12.5px; color:var(--muted);">Vergi → ƏDV Bəyannaməsi → Əlavə 1</div>
      </div>
      <div class="stat-strip">
        <div class="stat-chip"><div class="stat-chip-label">Hesabat dövrü</div><div class="stat-chip-val">${esc(pTxt)}</div></div>
        <div class="stat-chip highlight"><div class="stat-chip-label">Seçilmiş son bəyannamə</div><div class="stat-chip-val">${esc(s.declType || 'Sonuncu')}</div></div>
        <div class="stat-chip"><div class="stat-chip-label">Tarix / №</div><div class="stat-chip-val" style="font-size:14px;">${esc(s.declDate || s.declNo || '—')}</div></div>
      </div>
      <div class="checkpoint-msg"><strong>${esc(pTxt)}</strong> dövrünə aid sonuncu ƏDV bəyannaməsi (${esc(declTxt || 'Əlavə 1')}) tapıldı. İndi «Əlavə 1 · Əvəzləşdirmə üçün elektron qaimələr» Excel-i endirilib bazaya yazılacaq.</div>
      <div class="row" style="margin-top:10px;">
        <button id="btnConfirmDownloadOk" class="btn ok" type="button">✓ OK — Əlavə 1 Excel Yüklə</button>
        <button id="btnCancelAnalysis" class="btn" type="button">Bağla</button>
      </div>
    `;
    updateDownloadButtons(1, false);
    notice('');
    return;
  }

  if (s.mode === 'portal_dom') {
    const portalLabel = s.detectedPortal === 'emas' ? 'ƏMAS' : (s.detectedPortal === 'isb' ? 'İSB' : (s.detectedPortal === 'gomruk' ? 'Gömrük' : 'Vergi'));
    const bestSuggest = (s.tables || []).map((t) => t.suggestedDocType).find(Boolean);
    if (bestSuggest && $('#selDocType')) $('#selDocType').value = bestSuggest;
    const tblsHtml = (s.tables || []).length
      ? (s.tables || []).map((t, i) => {
        const dtTag = t.suggestedDocType && DOC_LABELS[t.suggestedDocType] ? ` · <span class="pill" style="font-size:11px;">${esc(DOC_LABELS[t.suggestedDocType])}</span>` : '';
        return `
          <div class="row" style="justify-content:space-between; align-items:center; padding:8px 10px; background:white; border:1px solid var(--border); border-radius:6px; margin-top:6px;">
            <div>
              <strong>Cədvəl #${i + 1}</strong> (${t.rowCount} sətir)${dtTag}
              <div style="font-size:11.5px;color:var(--muted);">${esc((t.headers || []).slice(0, 8).join(' · '))}</div>
            </div>
            <button class="btn ok sm" type="button" data-quick-extract="${t.frameIndex || 0}|${esc(t.selector)}|${esc(s.detectedPortal)}|${esc(t.suggestedDocType || '')}">✓ Bazaya Yaz</button>
          </div>
        `;
      }).join('')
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
  const exclTotal = Number(s.excludedTotal || 0);
  const exclDel = Number(s.deletedCount || 0);
  const exclCan = Number(s.canceledCount || 0);
  const excludedBannerHtml = exclTotal > 0
    ? `<div class="note-banner">📝 <strong>Qeyd:</strong> Seçilmiş dövrdə portalda cəmi <strong>${exclTotal}</strong> ədəd silinmiş və ləğv edilmiş qaimə var (<strong>${exclDel}</strong> silinmiş, <strong>${exclCan}</strong> ləğv edilmiş) — bunlar bazaya götürülmür.</div>`
    : `<div style="font-size:12px; color:var(--muted); margin-top:6px;">📝 Qeyd: Seçilmiş dövrdə silinmiş və ya ləğv edilmiş qaimə yoxdur.</div>`;

  box.className = `analyze-box${s.toFetchCount === 0 ? ' uptodate' : ''}`;
  box.innerHTML = `
    <div class="row" style="justify-content:space-between; align-items:center;">
      <div>
        <strong>Şirkət:</strong> ${esc(s.companyName || '—')} (VÖEN: <code>${esc(s.companyVoen || '—')}</code>)
      </div>
      <div style="font-size:12.5px; color:var(--muted);">Oxunan dövr: <strong>${esc(fmtAzDate(s.dateFrom))} – ${esc(fmtAzDate(s.dateTo))}</strong>${filterNote}</div>
    </div>
    ${lastDetailLine}
    <div class="stat-strip">
      <div class="stat-chip">
        <div class="stat-chip-label">Portalda aktiv</div>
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
      <div class="stat-chip">
        <div class="stat-chip-label">Silinmiş / Ləğv (götürülmür)</div>
        <div class="stat-chip-val">${exclTotal}</div>
      </div>
    </div>
    <div class="checkpoint-msg">${mainMsg}</div>
    ${excludedBannerHtml}
    <div class="row" style="justify-content:space-between; align-items:center; margin-top:10px;">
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
      $('#syncNoteBox')?.classList.add('hidden');
    } else if (data.dbStats) {
      const st = data.dbStats;
      const skipped = st.skippedUnchanged || st.unchanged_count || 0;
      const exclTot = Number(st.excludedTotal || 0);
      const exclDel = Number(st.deletedCount || 0);
      const exclCan = Number(st.canceledCount || 0);
      syncBox.classList.add('done');
      stopBtn?.classList.add('hidden');
      goDocsBtn?.classList.remove('hidden');
      $('#analyzeBox')?.classList.add('hidden');
      currentPlan = null;
      updateDownloadButtons(0, false);
      if (progressFill) progressFill.style.width = '100%';
      if (progressText) {
        const extraRemoved = st.removed_count ? ` (${st.removed_count} köhnə sətir yenisi ilə əvəzləndi)` : '';
        const isEdvRes = data.docType === 'vergi_evezlesen' || Boolean(data.meta?.edvPeriod);
        const periodInfo = data.meta?.edvPeriod ? ` (${data.meta.edvPeriod}${data.meta?.declType ? ' · ' + data.meta.declType : ''})` : '';
        progressText.textContent = isEdvRes
          ? `✅ Tamamlandı${periodInfo}: ${st.new_count} yeni, ${st.updated_count} yenilənən qaimə yazıldı${extraRemoved}${skipped ? ` (${skipped} dəyişmədi)` : ''}.`
          : `✅ Tamamlandı: ${st.new_count} yeni, ${st.updated_count} yenilənən qaimə yazıldı${skipped ? ` (${skipped} mövcud ötürüldü)` : ''}.`;
      }
      const noteEl = $('#syncNoteBox');
      if (noteEl) {
        if (exclTot > 0) {
          noteEl.innerHTML = `📝 <strong>Qeyd:</strong> Portalda cəmi <strong>${exclTot}</strong> silinmiş və ləğv edilmiş qaimə var (<strong>${exclDel}</strong> silinmiş, <strong>${exclCan}</strong> ləğv edilmiş) — onlar bazaya götürülmədi.`;
          noteEl.classList.remove('hidden');
        } else {
          noteEl.classList.add('hidden');
        }
      }
      notice('');
    }
  }

  if (data.dbStats) {
    if (!renderExtractResult._skipSwitch && data.companyId && data.companyId !== activeCompanyId) {
      await persistActiveCompany(data.companyId);
    }
    await loadCompanies();
    loadDashboard();
    loadDocuments();
    loadFlows();
    loadBackups();
  }

  let html = `<h3>Oxutma Nəticəsi (${data.rows.length} sətir, ${data.pagesRead || 1} səhifə)</h3>`;
  if (data.dbStats) {
    const compLbl = data.companyName ? ` (${esc(data.companyName)})` : '';
    html += `<div class="notice ok">Bazaya yazıldı${compLbl}: ${data.dbStats.new_count} yeni, ${data.dbStats.updated_count} yenilənən, ${data.dbStats.unchanged_count} dəyişməyən.</div>`;
  }
  html += `<div class="table-wrap"><table>
    <thead><tr>${data.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${data.rows.slice(0, 50).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
  </table></div>`;
  $('#inspectOutput').innerHTML = html;
}

function scrollActiveCompanyCardIntoView(smooth = false) {
  const wrap = $('#companiesWrap');
  const card = wrap?.querySelector('.comp-v3-card.active-card');
  if (!wrap || !card) return;
  const wRect = wrap.getBoundingClientRect();
  const cRect = card.getBoundingClientRect();
  if (cRect.top >= wRect.top && cRect.bottom <= wRect.bottom) return;
  const targetTop = Math.max(0, wrap.scrollTop + (cRect.top - wRect.top) - 4);
  if (smooth && typeof wrap.scrollTo === 'function') {
    wrap.scrollTo({ top: targetTop, behavior: 'smooth' });
  } else {
    wrap.scrollTop = targetTop;
  }
}

async function loadCompanies(opts = {}) {
  const data = await api('/api/companies');
  companies = data.companies || [];
  storageMeta = { dataRoot: data.dataRoot || '', companiesDir: data.companiesDir || '' };

  if ($('#sidebarDataRoot') && data.dataRoot) $('#sidebarDataRoot').textContent = data.dataRoot;
  if ($('#sidebarDriveBadge') && data.driveLabel) $('#sidebarDriveBadge').textContent = data.driveLabel;
  if ($('#kpiDbDriveSub') && data.dataRoot) $('#kpiDbDriveSub').textContent = data.dataRoot;
  if ($('#companiesRootInfo') && data.companiesDir) {
    $('#companiesRootInfo').innerHTML = `Kök (${esc(data.driveLabel || '')}): <code>${esc(data.companiesDir)}</code>`;
  }
  if ($('#hubCompCountPill')) {
    $('#hubCompCountPill').textContent = `${companies.length} baza`;
  }

  const sel = $('#companySelect');
  if (!companies.length) {
    activeCompanyId = 0;
    localStorage.removeItem('pm_active_company_id');
    sel.innerHTML = '<option value="0">(Şirkət bazası yoxdur)</option>';
    $('#companiesWrap').innerHTML = '<div style="padding:12px;color:var(--muted);font-size:12.5px;">Hələ şirkət bazası yaradılmayıb. Aşağıdan ASAN İmza məlumatlarını yazıb «Baza Yarat» düyməsini sıxın.</div>';
    if ($('#addCompanyBox') && !window.__pmAutoOpenedEmptyAdd) {
      window.__pmAutoOpenedEmptyAdd = true;
      $('#addCompanyBox').open = true;
    }
    if ($('#kpiTotalDocs')) $('#kpiTotalDocs').textContent = '0';
    if ($('#kpiDbSize')) $('#kpiDbSize').textContent = '0 KB';
    if ($('#kpiBackupCount')) $('#kpiBackupCount').textContent = '0';
    if ($('#hubKpiSize')) $('#hubKpiSize').textContent = '0 KB';
    return;
  }

  const fmtCompOption = (c) => (c.isPendingVoen ? `${c.name} (VÖEN: avtomatik)` : `${c.name} (${c.voen})`);
  sel.innerHTML = companies.map((c) => `<option value="${c.id}">${esc(fmtCompOption(c))}</option>`).join('');
  if (!companies.some((c) => c.id === activeCompanyId)) {
    activeCompanyId = companies[companies.length - 1].id;
    localStorage.setItem('pm_active_company_id', String(activeCompanyId));
  }
  sel.value = String(activeCompanyId);

  const curComp = companies.find((c) => c.id === activeCompanyId);
  if (curComp) {
    if ($('#kpiTotalDocs')) $('#kpiTotalDocs').textContent = String(curComp.docCount || 0);
    if ($('#kpiTotalDocsSub')) $('#kpiTotalDocsSub').textContent = curComp.name || 'Aktiv şirkət';
    const sizeKb = Math.round((curComp.dbSizeBytes || 0) / 1024);
    const sizeStr = sizeKb >= 1024 ? `${(sizeKb / 1024).toFixed(1)} MB` : `${sizeKb} KB`;
    if ($('#kpiDbSize')) $('#kpiDbSize').textContent = sizeStr;
    if ($('#hubKpiSize')) $('#hubKpiSize').textContent = sizeStr;
    if ($('#kpiBackupCount')) $('#kpiBackupCount').textContent = String(curComp.backupCount || 0);
  }

  let html = '';
  companies.forEach((c) => {
    const isAct = c.id === activeCompanyId;
    const kb = ((c.dbSizeBytes || 0) / 1024).toFixed(0);
    const breakdown = [];
    if (c.byPortal?.vergi) breakdown.push(`Vergi: ${c.byPortal.vergi}`);
    if (c.byPortal?.emas) breakdown.push(`ƏMAS: ${c.byPortal.emas}`);
    if (c.byPortal?.isb) breakdown.push(`İSB: ${c.byPortal.isb}`);
    if (c.byPortal?.gomruk) breakdown.push(`Gömrük: ${c.byPortal.gomruk}`);
    const sp = c.syncPortals || { vergi: true, emas: true, isb: false, gomruk: false };
    const cleanSyncSummary = String(c.lastSyncSummary || '').replace(/^[✓\s]+/, '').trim();
    const syncInfo = c.lastSyncSummary
      ? (c.lastSyncSummary.startsWith('⚠')
        ? `<span style="color:#d97706;">${esc(c.lastSyncSummary)}</span>${c.lastSyncAt ? ` (${esc(fmtLocalSyncTime(c.lastSyncAt))})` : ''}`
        : `<span style="color:var(--ok);">✓ ${esc(cleanSyncSummary || c.lastSyncSummary)}</span>${c.lastSyncAt ? ` (${esc(fmtLocalSyncTime(c.lastSyncAt))})` : ''}`)
      : '<span style="color:var(--muted);">Hələ məlumat toplanmayıb</span>';
    const asanLabel = c.hasAsanCreds
      ? `🔐 ASAN İmza & Portallar (Saxlanılıb · ${esc(c.asanPhone || '')})`
      : '🔐 ASAN İmza & Portalları təyin et';
    html += `<div class="comp-v3-card ${isAct ? 'active-card' : ''}" data-comp-card="${c.id}" title="${isAct ? 'Aktiv şirkət bazası' : 'Bu şirkət bazasını seçmək üçün klikləyin'}">
      <div class="comp-v3-head">
        <div class="comp-v3-info">
          <div class="comp-v3-name-row">
            <strong class="comp-v3-name">${esc(c.name)}</strong>
            ${isAct ? '<span class="pill comp-v3-pill comp-pill-active">Aktiv</span>' : ''}
            ${c.isPendingVoen
              ? '<span class="pill comp-v3-pill comp-pill-pending">VÖEN: Avtomatik gözlənilir</span>'
              : `<span class="pill comp-v3-pill">VÖEN: <code>${esc(c.voen)}</code></span>`}
          </div>
          <div class="comp-v3-meta">
            <strong>${c.docCount || 0}</strong> sənəd${breakdown.length ? ` (${esc(breakdown.join(' · '))})` : ''} · ${kb} KB · ${c.backupCount || 0} backup
          </div>
          <div class="comp-v3-sync" title="${esc(c.lastSyncSummary || '')}">Son yeniləmə: ${syncInfo}</div>
        </div>
        <div class="comp-v3-actions">
          <button class="btn ok sm" data-sync-comp="${c.id}" type="button" title="Bu bazanın portal məlumatlarını topla">📥 Məlumatı Topla</button>
        </div>
      </div>

      <div class="comp-portals-inline">
        <span class="comp-portals-lbl">Toplanacaq portallar</span>
        <div class="portal-chk-bar">
          <label class="portal-chk-chip ${sp.vergi ? 'is-on' : ''}"><input type="checkbox" data-sync-portal="${c.id}:vergi" ${sp.vergi ? 'checked' : ''} /> Vergi</label>
          <label class="portal-chk-chip ${sp.emas ? 'is-on' : ''}"><input type="checkbox" data-sync-portal="${c.id}:emas" ${sp.emas ? 'checked' : ''} /> ƏMAS</label>
          <label class="portal-chk-chip ${sp.isb ? 'is-on' : ''}"><input type="checkbox" data-sync-portal="${c.id}:isb" ${sp.isb ? 'checked' : ''} /> İSB</label>
          <label class="portal-chk-chip ${sp.gomruk ? 'is-on' : ''}"><input type="checkbox" data-sync-portal="${c.id}:gomruk" ${sp.gomruk ? 'checked' : ''} /> Gömrük</label>
        </div>
      </div>

      <details class="comp-creds-details">
        <summary>${asanLabel}</summary>
        <div class="comp-v3-fields">
          <div class="field" style="gap:3px;">
            <label style="font-size:11px;">ASAN İmza Mobil</label>
            <input type="text" data-asan-phone="${c.id}" value="${esc(c.asanPhone || '')}" placeholder="+99450..." style="padding:5px 8px;font-size:12px;" />
          </div>
          <div class="field" style="gap:3px;">
            <label style="font-size:11px;">ASAN İstifadəçi İD</label>
            <div style="display:flex;gap:4px;">
              <input type="password" data-asan-uid="${c.id}" value="${esc(c.asanUserId || '')}" placeholder="123456" style="padding:5px 8px;font-size:12px;flex:1;min-width:80px;" />
              <button class="btn sm" data-toggle-uid="${c.id}" type="button" title="Göstər / Gizlət">👁️</button>
            </div>
          </div>
          <div class="row" style="gap:5px;justify-content:flex-end;grid-column:1 / -1;">
            <button class="btn sm" data-close-cred-details type="button" style="margin-right:auto;" title="Bağla (ESC)">← Geri</button>
            <button class="btn primary sm" data-save-creds="${c.id}" type="button" title="ASAN məlumatlarını şifrəli saxla">💾 Saxla</button>
            <button class="btn sm" data-open-folder="${c.id}" type="button" title="Bu şirkətin baza (.db), backup və yüklənmiş portal sənədləri saxlanan qovluğunu aç">📁 Baza və Sənəd Qovluğu</button>
            <button class="btn warn sm" data-del-comp="${c.id}" type="button">🗑 Sil</button>
          </div>
        </div>
      </details>
    </div>`;
  });
  const wrapEl = $('#companiesWrap');
  const prevWrapScroll = wrapEl ? wrapEl.scrollTop : 0;
  wrapEl.innerHTML = html;
  const activeChanged = Number(window.__pmLastRenderedActiveCompanyId || 0) !== Number(activeCompanyId || 0);
  window.__pmLastRenderedActiveCompanyId = Number(activeCompanyId || 0);
  if (opts.scrollActive || activeChanged || !window.__pmInitialCompanyScrolled) {
    window.__pmInitialCompanyScrolled = true;
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => scrollActiveCompanyCardIntoView(Boolean(opts.smoothScroll)));
    } else {
      scrollActiveCompanyCardIntoView(false);
    }
  } else {
    wrapEl.scrollTop = prevWrapScroll;
  }
}

async function loadDashboard() {
  const comp = companies.find((c) => c.id === activeCompanyId);
  const compTitle = comp
    ? (comp.isPendingVoen ? `${comp.name} (VÖEN avtomatik gözlənilir)` : `${comp.name} (VÖEN ${comp.voen})`)
    : 'Şirkət seçilməyib';
  if ($('#dashCompanyHeader')) $('#dashCompanyHeader').textContent = compTitle;
  if ($('#hubDashTitle')) $('#hubDashTitle').textContent = compTitle;
  const data = await api(`/api/dashboard?companyId=${activeCompanyId}`);

  const map = {};
  data.docCounts.forEach((r) => { map[`${r.portal}:${r.doc_type}`] = r.cnt; });
  const isbStats = data.isbStats || {
    totalIsciler: map['isb:isb_isciler'] || 0,
    insuredCount: 0,
    uninsuredCount: 0,
    uninsuredNames: [],
  };

  const cards = [
    ['vergi', 'gelen_qaime', 'Vergi · Gələn qaimələr'],
    ['vergi', 'geden_qaime', 'Vergi · Göndərilən qaimələr'],
    ['vergi', 'edv_depozit', 'Vergi · ƏDV depozit'],
    ['emas', 'emas_muqavile', 'ƏMAS · Qüvvədə olan müqavilələr'],
    ['emas', 'emas_deyisiklik', 'ƏMAS · Müqaviləyə dəyişiklik'],
    ['emas', 'emas_xitam', 'ƏMAS · Etibarlı xitam əmrləri'],
    ['isb', 'isb_isciler', 'İSB · İşçilərin siyahısı / Üzləşmə'],
    ['isb', 'isb_sigortalanmali', 'İSB · Sığortalanmalı (Sığortasız)'],
    ['gomruk', '', 'Gömrük · Bəyannamələr & Rüsum'],
  ];

  const totalVergi = data.docCounts.filter((r) => r.portal === 'vergi').reduce((s, r) => s + Number(r.cnt || 0), 0);
  const totalEmas = data.docCounts.filter((r) => r.portal === 'emas').reduce((s, r) => s + Number(r.cnt || 0), 0);
  const totalIsb = data.docCounts.filter((r) => r.portal === 'isb').reduce((s, r) => s + Number(r.cnt || 0), 0);
  const totalGomruk = data.docCounts.filter((r) => r.portal === 'gomruk').reduce((s, r) => s + Number(r.cnt || 0), 0);
  const totalAll = data.docCounts.reduce((s, r) => s + Number(r.cnt || 0), 0);

  $('#dashKpis').innerHTML = cards.map(([portal, docType, label]) => {
    const val = docType === 'isb_sigortalanmali'
      ? Number(isbStats.uninsuredCount || 0)
      : (docType
        ? (map[`${portal}:${docType}`] || 0)
        : (portal === 'isb' ? totalIsb : (portal === 'gomruk' ? totalGomruk : 0)));
    const isAlert = docType === 'isb_sigortalanmali' && val > 0;
    return `
      <div class="kpi" data-open-docs="${portal}|${docType}"${isAlert ? ' style="border-color:#fca5a5;background:#fef2f2;"' : ''}>
        <div class="kpi-label">${esc(label)}</div>
        <div class="kpi-val"${isAlert ? ' style="color:#b91c1c;"' : ''}>${val}</div>
      </div>
    `;
  }).join('');

  // Top Hub Dashboard 5 KPI tiles
  if ($('#hubKpiTotal')) $('#hubKpiTotal').textContent = String(totalAll);
  if ($('#hubKpiTotalSub')) $('#hubKpiTotalSub').textContent = `${companies.length} şirkət bazası · 4 portal`;
  if ($('#hubKpiVergi')) $('#hubKpiVergi').textContent = String(totalVergi);
  if ($('#hubKpiVergiSub')) $('#hubKpiVergiSub').textContent = `${map['vergi:gelen_qaime'] || 0} gələn · ${map['vergi:geden_qaime'] || 0} gedən`;
  if ($('#hubKpiEmas')) $('#hubKpiEmas').textContent = String(totalEmas);
  if ($('#hubKpiEmasSub')) $('#hubKpiEmasSub').textContent = `${map['emas:emas_muqavile'] || 0} müqavilə · ${map['emas:emas_deyisiklik'] || 0} dəyişiklik`;
  const isbDisplayTotal = isbStats.totalIsciler || totalIsb;
  if ($('#hubKpiIsb')) $('#hubKpiIsb').textContent = String(isbDisplayTotal);
  const isbSubEl = $('#hubKpiIsbSub');
  const isbPillEl = $('#hubKpiIsbPill');
  if (isbSubEl) {
    if (isbStats.uninsuredCount > 0) {
      isbSubEl.textContent = `Üzləşmə: ${isbStats.totalIsciler} · Sığortalanmalı: ${isbStats.uninsuredCount}`;
      isbSubEl.classList.add('is-alert');
    } else if (isbStats.totalIsciler > 0) {
      isbSubEl.textContent = `Üzləşmə: ${isbStats.totalIsciler} · Hamısı sığortalı (0)`;
      isbSubEl.classList.remove('is-alert');
    } else {
      isbSubEl.textContent = 'Üzləşmə · Sığortalanmalı';
      isbSubEl.classList.remove('is-alert');
    }
  }
  if (isbPillEl) {
    if (isbStats.uninsuredCount > 0) {
      isbPillEl.textContent = `Sığortasız: ${isbStats.uninsuredCount}`;
      isbPillEl.className = 'kpi-pill is-alert';
      isbPillEl.title = (isbStats.uninsuredNames || []).slice(0, 6).join(', ');
    } else {
      isbPillEl.textContent = '';
      isbPillEl.className = 'kpi-pill hidden';
      isbPillEl.title = '';
    }
  }
  if ($('#hubKpiGomruk')) $('#hubKpiGomruk').textContent = String(totalGomruk);
  if ($('#hubKpiGomrukSub')) $('#hubKpiGomrukSub').textContent = `${map['gomruk:gomruk_beyanname'] || 0} YGB · ${map['gomruk:gomruk_idxal'] || 0} idxal · ${map['gomruk:gomruk_ixrac'] || 0} ixrac`;

  // Window Badges
  if ($('#badgeGelen')) $('#badgeGelen').textContent = String(map['vergi:gelen_qaime'] || 0);
  if ($('#badgeGeden')) $('#badgeGeden').textContent = String(map['vergi:geden_qaime'] || 0);
  if ($('#badgeEvezlesen')) $('#badgeEvezlesen').textContent = String(map['vergi:vergi_evezlesen'] || 0);
  if ($('#badgeEdv')) $('#badgeEdv').textContent = String(map['vergi:edv_depozit'] || 0);
  if ($('#badgeOhdelik')) $('#badgeOhdelik').textContent = String(map['vergi:vergi_ohdelik'] || 0);
  if ($('#badgeEmasMuqavile')) $('#badgeEmasMuqavile').textContent = String(map['emas:emas_muqavile'] || 0);
  if ($('#badgeEmasDeyisiklik')) $('#badgeEmasDeyisiklik').textContent = String(map['emas:emas_deyisiklik'] || 0);
  if ($('#badgeEmasXitam')) $('#badgeEmasXitam').textContent = String(map['emas:emas_xitam'] || 0);
  if ($('#badgeIsbIsciler')) $('#badgeIsbIsciler').textContent = String(isbStats.totalIsciler || (map['isb:isb_isciler'] || 0));
  const badgeSig = $('#badgeIsbSigortalanmali');
  if (badgeSig) {
    badgeSig.textContent = String(isbStats.uninsuredCount || 0);
    badgeSig.classList.toggle('is-alert', Number(isbStats.uninsuredCount || 0) > 0);
  }
  if ($('#badgeGomrukBeyanname')) $('#badgeGomrukBeyanname').textContent = String(map['gomruk:gomruk_beyanname'] || 0);
  if ($('#badgeGomrukIdxal')) $('#badgeGomrukIdxal').textContent = String(map['gomruk:gomruk_idxal'] || 0);
  if ($('#badgeGomrukIxrac')) $('#badgeGomrukIxrac').textContent = String(map['gomruk:gomruk_ixrac'] || 0);
  if ($('#badgeGomrukOdenis')) $('#badgeGomrukOdenis').textContent = String(map['gomruk:gomruk_odenis'] || 0);
  if ($('#badgeAllDocs')) $('#badgeAllDocs').textContent = String(totalAll);
  renderCustomModuleSlots(map);

  const latestRun = data.lastRuns?.[0];
  const pls = data.portalLastSync || {};
  const overallTs = pls.overall || (latestRun ? (latestRun.finished_at || latestRun.started_at) : '') || '';
  const lastSyncStr = overallTs ? fmtLocalSyncTime(overallTs) : '—';
  const applyKpiTime = (sel, rawTs, label) => {
    const el = $(sel);
    if (!el) return;
    if (rawTs) {
      const formatted = fmtLocalSyncTime(rawTs);
      el.textContent = `🕒 ${formatted}`;
      el.classList.add('is-fresh');
      el.title = `${label} · Son yenilənmə: ${formatted}`;
    } else {
      el.textContent = 'Yenilənməyib';
      el.classList.remove('is-fresh');
      el.title = `${label} · Hələ yenilənməyib`;
    }
  };
  applyKpiTime('#hubKpiTimeTotal', overallTs, 'Ümumi Sənəd');
  applyKpiTime('#hubKpiTimeVergi', pls.vergi, 'Vergi Xidməti');
  applyKpiTime('#hubKpiTimeEmas', pls.emas, 'ƏMAS');
  applyKpiTime('#hubKpiTimeIsb', pls.isb, 'İSB Sığorta');
  applyKpiTime('#hubKpiTimeGomruk', pls.gomruk, 'Gömrük');
  if ($('#hubLastSync')) $('#hubLastSync').textContent = lastSyncStr;
  if ($('#kpiLastAnalyze')) $('#kpiLastAnalyze').textContent = lastSyncStr;
  if ($('#kpiLastAnalyzeSub')) {
    $('#kpiLastAnalyzeSub').textContent = latestRun
      ? `${latestRun.portal.toUpperCase()} · ${latestRun.new_count} yeni, ${latestRun.updated_count} yenilənən`
      : 'Hələ analiz yoxdur';
  }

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
  if ($('#errorsWrap')) {
    $('#errorsWrap').innerHTML = data.errors.length ? eHtml : '<div style="padding:12px;color:var(--ok);">Xəta qeydə alınmayıb.</div>';
  }
}

let loadedDocsCache = [];
let invoiceViewMode = localStorage.getItem('pm_invoice_view_mode') === 'full' ? 'full' : 'compact';
const AZ_MONTH_NAMES_UI = [
  '', 'Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'İyun',
  'İyul', 'Avqust', 'Sentyabr', 'Oktyabr', 'Noyabr', 'Dekabr',
];

function extractDocPeriodMeta(doc, pld = {}) {
  const explicitPer = String(pld?.['ƏDV dövrü'] || pld?.edvPeriod || pld?.period || '').trim();
  const mPer = explicitPer.match(/^(\d{2})[./-](\d{4})$/);
  let yyyy = '';
  let mm = '';
  if (mPer) {
    mm = mPer[1];
    yyyy = mPer[2];
  } else {
    const rawDt = String(doc?.doc_date || pld?.rawListMeta?.createdAt || pld?.createdAt || pld?.rawDetail?.createdAt || '').trim();
    const mIso = rawDt.match(/^(\d{4})-(\d{2})(?:-\d{2})?/);
    const mDot = rawDt.match(/^(\d{2})[./-](\d{2})[./-](\d{4})/);
    if (mIso) {
      yyyy = mIso[1];
      mm = mIso[2];
    } else if (mDot) {
      mm = mDot[2];
      yyyy = mDot[3];
    }
  }
  const mNum = Number(mm);
  if (yyyy && mNum >= 1 && mNum <= 12) {
    const mm2 = String(mNum).padStart(2, '0');
    return { key: `${yyyy}-${mm2}`, mmYyyy: `${mm2}.${yyyy}`, label: `${AZ_MONTH_NAMES_UI[mNum]} ${yyyy}` };
  }
  return { key: '', mmYyyy: '', label: '—' };
}

function collectAvailableDocPeriods(parsedRows = null) {
  const rows = parsedRows || getParsedDocRows();
  const map = new Map();
  for (const r of rows) {
    if (r.periodMeta?.key && !map.has(r.periodMeta.key)) {
      map.set(r.periodMeta.key, r.periodMeta);
    }
  }
  return [...map.values()].sort((a, b) => b.key.localeCompare(a.key));
}

function syncPeriodFilterSelectUi(periods = null) {
  const sel = $('#filterDocPeriod');
  if (!sel) return;
  const list = periods || collectAvailableDocPeriods();
  const curVal = colFilters.docPeriod || '';
  sel.innerHTML = `<option value="">Bütün dövrlər</option>${list
    .map((p) => `<option value="${esc(p.key)}">${esc(p.label)} (${esc(p.mmYyyy)})</option>`)
    .join('')}`;
  sel.value = list.some((p) => p.key === curVal) ? curVal : '';
}

let colFilters = {
  portal: '',
  docType: '',
  docNo: '',
  date: '',
  docPeriod: '',
  counterparty: '',
  amount: '',
  status: '',
  isbUninsuredNote: '',
  evezOffsetAmount: '',
  evezOffsetStatus: '',
};
function createEmptyFullColFilters() {
  return {
    voen: '', name: '', invType: '', statusLabel: '', invDate: '',
    serialPrefix: '', invoiceNumber: '', kindLabel: '', mainNote: '', extraNote: '',
    excise: '', costWithoutVat: '', vat: '', vat18: '', withoutVat: '',
    vatFree: '', zeroVat: '', roadTax: '', amount: '', reason: '',
    advanceSerial: '', advanceNumber: '', advanceAmount: '',
    evezOffsetAmount: '', evezOffsetStatus: '', docPeriod: '',
  };
}
let fullColFilters = createEmptyFullColFilters();
let hideOldExcludedDocs = false;

const EXCLUDED_DOC_STATUS_SET = new Set(['deleted', 'canceled', 'deletedBySystem']);

function isInvoiceDocRow(doc, pld) {
  return Boolean(doc && (doc.doc_type === 'gelen_qaime' || doc.doc_type === 'geden_qaime' || pld?.fullInvoice));
}

function hasIncomingDocsInCurrentView() {
  const dt = $('#filterDocType')?.value || '';
  if (dt === 'gelen_qaime') return true;
  if (dt && dt !== 'gelen_qaime') return false;
  return loadedDocsCache.some((d) => d.doc_type === 'gelen_qaime');
}

function isIncomingEvezColsActive(fullMode = false) {
  const dt = $('#filterDocType')?.value || '';
  if (dt === 'gelen_qaime') return true;
  if (fullMode) return loadedDocsCache.some((d) => d.doc_type === 'gelen_qaime');
  return loadedDocsCache.length > 0 && loadedDocsCache.every((d) => d.doc_type === 'gelen_qaime');
}

function isCompactIsbColsActive() {
  const dt = $('#filterDocType')?.value || '';
  if (dt === 'isb_isciler' || dt === 'isb_sigortalanmali') return true;
  const p = $('#filterPortal')?.value || '';
  if (p === 'isb' && loadedDocsCache.length > 0) return true;
  return loadedDocsCache.length > 0 && loadedDocsCache.every((d) => d.portal === 'isb' || d.doc_type === 'isb_isciler');
}

function getIsbUninsuredColumnText(doc, pld, insState) {
  if (insState !== 'uninsured') return '—';
  const empName = window.PMInvoiceFields ? window.PMInvoiceFields.extractIsbEmployeeName(doc, pld) : getDocCounterpartyDisplay(doc, pld);
  return empName ? `${empName} · Sığortasız` : 'Sığortasız';
}

function getActiveFullInvoiceCols() {
  const baseCols = window.PMInvoiceFields?.FULL_INVOICE_COLUMNS || [];
  const withEvez = isIncomingEvezColsActive(true)
    ? [...baseCols, ...(window.PMInvoiceFields?.EVEZ_INVOICE_COLUMNS || [])]
    : [...baseCols];
  return [...withEvez, { key: 'docPeriod', title: 'Dövr', align: 'center', type: 'select' }];
}

function hasInvoiceDocsInCurrentView() {
  const portal = $('#filterPortal')?.value || '';
  const dt = $('#filterDocType')?.value || '';
  if ((dt === 'gelen_qaime' || dt === 'geden_qaime') && (!portal || portal === 'vergi')) return true;
  return loadedDocsCache.some((d) => d.doc_type === 'gelen_qaime' || d.doc_type === 'geden_qaime' || String(d.payload_json || '').includes('"fullInvoice":true'));
}

function isFullInvoiceViewActive() {
  return invoiceViewMode === 'full' && Boolean(window.PMInvoiceFields) && hasInvoiceDocsInCurrentView();
}

function syncInvoiceViewSwitchUi() {
  const wrap = $('#invoiceViewModeWrap');
  if (!wrap) return;
  const show = hasInvoiceDocsInCurrentView() && Boolean(window.PMInvoiceFields);
  wrap.classList.toggle('hidden', !show);
  const fullBtn = $('#btnViewFull');
  if (fullBtn) {
    fullBtn.textContent = hasIncomingDocsInCurrentView() ? 'Tam (26 sütun)' : 'Tam (24 sütun)';
  }
  $$('[data-doc-view-mode]').forEach((b) => {
    b.classList.toggle('active', b.dataset.docViewMode === invoiceViewMode);
  });
}

function fmtInvoiceNumUI(val) {
  if (val === null || val === undefined || val === '') return '';
  const n = Number(val);
  if (!Number.isFinite(n)) return '';
  const rounded = Math.round(n * 10000) / 10000;
  const parts = String(rounded).split('.');
  const dec = (parts[1] || '').padEnd(2, '0');
  const intFmt = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${intFmt}.${dec}`;
}

function evalNumericComparison(expr, val) {
  const q = String(expr || '').trim();
  if (!q) return true;
  const cmpMatch = q.match(/^(>=|<=|>|<|=)\s*(\d+(?:[.,]\d+)?)$/);
  if (cmpMatch) {
    if (val === null || !Number.isFinite(val)) return false;
    const target = Number(cmpMatch[2].replace(',', '.'));
    if (cmpMatch[1] === '>') return val > target;
    if (cmpMatch[1] === '>=') return val >= target;
    if (cmpMatch[1] === '<') return val < target;
    if (cmpMatch[1] === '<=') return val <= target;
    return Math.abs(val - target) < 0.01;
  }
  return null;
}

function matchScalarNumericExpr(expr, val) {
  const cmp = evalNumericComparison(expr, val);
  if (cmp !== null) return cmp;
  const q = String(expr || '').trim().toLowerCase();
  if (val === null || val === undefined || !Number.isFinite(val)) return false;
  return `${val} ${fmtInvoiceNumUI(val)}`.toLowerCase().includes(q);
}

function matchAmountExpr(expr, pld, row, meta) {
  const q = String(expr || '').trim();
  if (!q) return true;
  const m = meta || getGenericDocMeta(row, pld);
  const cmp = evalNumericComparison(q, m.numAmount);
  if (cmp !== null) return cmp;
  return m.searchText.includes(q.toLowerCase());
}

function getParsedDocRows() {
  return loadedDocsCache.map((d, idx) => {
    let pld = {};
    try { pld = JSON.parse(d.payload_json || '{}'); } catch (_) {}
    const meta = getGenericDocMeta(d, pld);
    const periodMeta = extractDocPeriodMeta(d, pld);
    const invRec = isInvoiceDocRow(d, pld) && window.PMInvoiceFields
      ? window.PMInvoiceFields.extractFullInvoiceRecord(d, pld, idx)
      : null;
    const evezState = d.doc_type === 'gelen_qaime' && window.PMInvoiceFields
      ? window.PMInvoiceFields.getInvoiceEvezlesmeState(d, invRec, companyEvezlesmeIndex)
      : null;
    if (invRec) {
      invRec.docPeriod = periodMeta.label;
      invRec.docPeriodKey = periodMeta.key;
      if (evezState) {
        invRec.evezOffsetAmount = evezState.ready ? evezState.offsetAmount : null;
        invRec.evezOffsetStatus = evezState.ready ? evezState.statusLabel : '—';
      } else {
        invRec.evezOffsetAmount = null;
        invRec.evezOffsetStatus = '—';
      }
      meta.searchText = `${meta.searchText} ${periodMeta.label} ${periodMeta.mmYyyy} ${invRec.voen} ${invRec.name} ${invRec.invType} ${invRec.statusLabel} ${invRec.invDate} ${invRec.serialPrefix} ${invRec.invoiceNumber} ${invRec.kindLabel} ${invRec.mainNote} ${invRec.extraNote} ${invRec.reason} ${invRec.advanceSerial} ${invRec.advanceNumber} ${invRec.evezOffsetStatus || ''}`.toLowerCase();
    } else if (evezState?.ready) {
      meta.searchText = `${meta.searchText} ${periodMeta.label} ${periodMeta.mmYyyy} ${evezState.statusLabel}`.toLowerCase();
    } else if (periodMeta.key) {
      meta.searchText = `${meta.searchText} ${periodMeta.label} ${periodMeta.mmYyyy}`.toLowerCase();
    }
    const insState = getEmployeeInsuranceState(d, pld);
    if (d.portal === 'emas' && insState === 'uninsured') {
      meta.searchText = `${meta.searchText} sığortasız sigortasiz isb sığortasız`.trim();
    } else if (d.portal === 'emas' && insState === 'insured') {
      meta.searchText = `${meta.searchText} sığortalı sigortali isb sığortalı`.trim();
    }
    return { doc: d, pld, meta, periodMeta, insState, invRec, evezState };
  });
}

function getFilteredDocItems() {
  const globalQ = String($('#filterDocSearch')?.value || '').trim().toLowerCase();
  const fullMode = isFullInvoiceViewActive();
  const cPortal = colFilters.portal.toLowerCase();
  const cType = colFilters.docType.toLowerCase();
  const cNo = colFilters.docNo.trim().toLowerCase();
  const cDate = colFilters.date.trim().toLowerCase();
  const cPeriod = colFilters.docPeriod || fullColFilters.docPeriod || '';
  const cCp = colFilters.counterparty.trim().toLowerCase();
  const cAmt = colFilters.amount.trim();
  const cStatus = colFilters.status;
  const cIsbUnins = (colFilters.isbUninsuredNote || '').trim().toLowerCase();
  const cEvezAmt = String(colFilters.evezOffsetAmount || '').trim();
  const cEvezSt = colFilters.evezOffsetStatus || '';

  return getParsedDocRows().filter(({ doc: d, pld, meta, periodMeta, insState, invRec, evezState }) => {
    if (hideOldExcludedDocs && EXCLUDED_DOC_STATUS_SET.has(String(d.status || ''))) return false;
    if (cPeriod && String(periodMeta?.key || '') !== cPeriod) return false;
    if (fullMode && !invRec) return false;
    const cpVal = getDocCounterpartyDisplay(d, pld || {}).toLowerCase();
    if (globalQ) {
      const hit = String(d.doc_no || '').toLowerCase().includes(globalQ)
        || cpVal.includes(globalQ)
        || String(fmtAzDate(d.doc_date)).toLowerCase().includes(globalQ)
        || String(DOC_LABELS[d.doc_type] || d.doc_type || '').toLowerCase().includes(globalQ)
        || String(fmtStatus(d.status)).toLowerCase().includes(globalQ)
        || meta.searchText.includes(globalQ);
      if (!hit) return false;
    }
    if (fullMode && invRec) {
      for (const col of getActiveFullInvoiceCols()) {
        if (col.key === 'rowNo' || col.key === 'docPeriod') continue;
        const fVal = String(fullColFilters[col.key] || '').trim();
        if (!fVal) continue;
        const cellVal = invRec[col.key];
        if (col.type === 'select') {
          if (String(cellVal || '') !== fVal) return false;
        } else if (col.type === 'num' || col.type === 'optNum') {
          if (!matchScalarNumericExpr(fVal, cellVal)) return false;
        } else if (!String(cellVal || '').toLowerCase().includes(fVal.toLowerCase())) {
          return false;
        }
      }
      return true;
    }
    if (cPortal && String(d.portal || '').toLowerCase() !== cPortal) return false;
    if (cType && String(d.doc_type || '').toLowerCase() !== cType) return false;
    if (cNo && !String(d.doc_no || '').toLowerCase().includes(cNo)) return false;
    if (cDate) {
      const dStr = `${fmtAzDate(d.doc_date)} ${String(d.doc_date || '')}`.toLowerCase();
      if (!dStr.includes(cDate)) return false;
    }
    if (cCp && !cpVal.includes(cCp)) return false;
    if (cAmt && !matchAmountExpr(cAmt, pld, d, meta)) return false;
    if (cStatus && String(d.status || '') !== cStatus) return false;
    if (cIsbUnins) {
      const noteTxt = getIsbUninsuredColumnText(d, pld, insState).toLowerCase();
      if (!noteTxt.includes(cIsbUnins)) return false;
    }
    if (cEvezAmt) {
      if (!evezState?.ready || !matchScalarNumericExpr(cEvezAmt, evezState.offsetAmount)) return false;
    }
    if (cEvezSt) {
      if (!evezState?.ready || evezState.statusLabel !== cEvezSt) return false;
    }
    return true;
  });
}

function hasActiveColumnFilters() {
  const activeMap = isFullInvoiceViewActive() ? fullColFilters : colFilters;
  return Boolean(
    hideOldExcludedDocs
    || String($('#filterDocSearch')?.value || '').trim()
    || Object.values(activeMap).some((v) => String(v || '').trim())
  );
}

function buildEmptyDocsActionHtml() {
  const fPortal = $('#filterPortal')?.value || '';
  const fDocType = $('#filterDocType')?.value || '';
  if (fDocType === 'isb_sigortalanmali' && Number(lastDocCountsMap['isb:isb_isciler'] || 0) > 0) {
    return `<div style="margin-top:8px;color:var(--ok);font-weight:700;">🎉 Bütün işçilər sığortalıdır — sığortasız (sığortalanmalı) işçi yoxdur.</div>`;
  }
  const targetPortal = fPortal || (fDocType ? portalFromDocType(fDocType, 'vergi') : 'vergi');
  const pName = targetPortal === 'emas' ? 'ƏMAS' : (targetPortal === 'isb' ? 'İSB' : 'Vergi');
  return `<div style="margin-top:10px;"><button class="btn primary sm" type="button" data-empty-open-portal="${esc(targetPortal)}|${esc(fDocType)}">${esc(`🌐 ${pName} Portalını Aç və Oxu →`)}</button></div>`;
}

function updateDocsTbodyAndTotals() {
  const items = getFilteredDocItems();
  const countBadge = $('#docsCountBadge');
  if (countBadge) countBadge.textContent = `${items.length} sənəd`;

  const tot = summarizeFilteredTotals(items);

  let oldDel = 0;
  let oldCan = 0;
  for (const d of loadedDocsCache) {
    if (d.status === 'deleted') oldDel++;
    else if (d.status === 'canceled' || d.status === 'deletedBySystem') oldCan++;
  }
  const oldExcl = oldDel + oldCan;

  const strip = $('#docsTotalsStrip');
  if (strip) {
    if (loadedDocsCache.length) {
      strip.classList.remove('hidden');
      let numsEl = $('#docsTotalsNums');
      let exclEl = $('#docsOldExclWrap');
      if (!numsEl || !exclEl) {
        strip.innerHTML = '<div id="docsTotalsNums"></div><div id="docsOldExclWrap"></div>';
        numsEl = $('#docsTotalsNums');
        exclEl = $('#docsOldExclWrap');
      }
      const totSegs = [];
      if (tot.invCount > 0) {
        totSegs.push(
          `ƏDV-siz: <strong>${tot.sumCost.toFixed(2)} ₼</strong>`,
          `ƏDV: <strong>${tot.sumVat.toFixed(2)} ₼</strong>`,
          `Yekun: <strong style="color:var(--navy);">${tot.sumTot.toFixed(2)} ₼</strong>`
        );
      }
      if (tot.evezReadyCount > 0) {
        totSegs.push(
          `<span class="evez-stat-chip"><span class="evez-dot full"></span>Əvəzləşib: <strong>${tot.evezFullCount}</strong> <span class="evez-chip-amt">(${tot.evezFullSum.toFixed(2)} ₼)</span></span>`,
          `<span class="evez-stat-chip"><span class="evez-dot partial"></span>Qismən: <strong>${tot.evezPartialCount}</strong> <span class="evez-chip-amt">(${tot.evezPartialOffsetSum.toFixed(2)} / ${tot.evezPartialVatSum.toFixed(2)} ₼)</span></span>`,
          `<span class="evez-stat-chip"><span class="evez-dot none"></span>Əvəzləşməyib: <strong>${tot.evezNoneCount}</strong> <span class="evez-chip-amt">(${tot.evezNoneVatSum.toFixed(2)} ₼ ƏDV)</span></span>`,
          ...(tot.evezNoVatCount > 0 ? [`<span class="evez-stat-chip"><span class="evez-dot novat"></span>ƏDV-siz: <strong>${tot.evezNoVatCount}</strong> <span class="evez-chip-amt">(${tot.evezNoVatAmtSum.toFixed(2)} ₼)</span></span>`] : []),
          `Əvəzləşən cəmi: <strong style="color:var(--navy);">${tot.evezOffsetSum.toFixed(2)} ₼</strong>`
        );
      }
      if (tot.emasSalCount > 0) {
        totSegs.push(`Aylıq əməkhaqqı cəmi (${tot.emasSalCount}): <strong style="color:var(--navy);">${tot.emasSalSum.toFixed(2)} ₼</strong>`);
      }
      if (tot.emasUninsuredCount > 0) {
        totSegs.push(`ƏMAS sığortasız işçi: <strong style="color:#dc2626;">${tot.emasUninsuredCount}</strong>`);
      }
      if (tot.isbIscilerCount > 0) {
        totSegs.push(
          `Sığortalı: <strong style="color:var(--ok);">${tot.isbInsuredCount}</strong> · Sığortasız: <strong style="color:#dc2626;">${tot.isbUninsuredCount}</strong>`
        );
      }
      if (tot.genNumCount > 0) {
        totSegs.push(`Məbləğ cəmi (${tot.genNumCount}): <strong style="color:var(--navy);">${tot.genNumSum.toFixed(2)} ₼</strong>`);
      }
      numsEl.innerHTML = totSegs.length
        ? `<strong>Filtrlənmiş cəm (${items.length}):</strong> ${totSegs.join(' · ')}`
        : `<strong>Filtrlənmiş sənəd sayı:</strong> <strong style="color:var(--navy);">${items.length}</strong>`;
      const prevExcl = exclEl.dataset.exclKey || '';
      const nextExclKey = `${oldDel}:${oldCan}`;
      if (prevExcl !== nextExclKey) {
        exclEl.dataset.exclKey = nextExclKey;
        exclEl.innerHTML = oldExcl > 0
          ? `<label style="display:flex;align-items:center;gap:6px;cursor:pointer;color:#6b4800;">
               <input id="chkHideOldExcluded" type="checkbox" ${hideOldExcludedDocs ? 'checked' : ''} />
               Bazadakı köhnə silinmiş/ləğv (${oldDel} silinmiş, ${oldCan} ləğv) gizlət
             </label>`
          : '<span style="color:var(--muted);">Silinmiş / ləğv edilmiş: 0</span>';
      } else {
        const chk = $('#chkHideOldExcluded');
        if (chk && chk.checked !== hideOldExcludedDocs) chk.checked = hideOldExcludedDocs;
      }
    } else {
      strip.classList.add('hidden');
    }
  }

  const tbody = $('#docsTbody');
  if (!tbody) return;
  const fullMode = isFullInvoiceViewActive();
  const fullCols = getActiveFullInvoiceCols();
  const showCompactEvezCols = !fullMode && isIncomingEvezColsActive(false);
  const showCompactIsbCols = !fullMode && isCompactIsbColsActive();
  if (!items.length) {
    const actBtn = !hasActiveColumnFilters() ? buildEmptyDocsActionHtml() : '';
    const span = fullMode ? fullCols.length + 1 : (showCompactEvezCols ? 11 : (showCompactIsbCols ? 10 : 9));
    tbody.innerHTML = `<tr><td colspan="${span}" style="text-align:center; padding:18px; color:var(--muted);">Bu filtr üzrə sənəd tapılmadı.${actBtn}</td></tr>`;
    return;
  }

  if (fullMode) {
    const sums = { excise: 0, costWithoutVat: 0, vat: 0, vat18: 0, withoutVat: 0, vatFree: 0, zeroVat: 0, roadTax: 0, amount: 0, advanceAmount: 0, evezOffsetAmount: 0 };
    const rowsHtml = items.map(({ doc: d, invRec, evezState }, idx) => {
      if (!invRec) return '';
      for (const k of Object.keys(sums)) sums[k] += Number(invRec[k] || 0);
      const tds = fullCols.map((col) => {
        if (col.key === 'rowNo') return `<td class="center-cell">${idx + 1}</td>`;
        if (col.key === 'invoiceNumber') {
          return `<td class="center-cell"><button class="link-doc-btn" type="button" data-view-invoice="${d.id}" title="Qaimə tərkibinə bax">${esc(invRec.invoiceNumber || d.doc_no || '')}</button></td>`;
        }
        if (col.key === 'evezOffsetStatus') {
          return `<td class="center-cell">${renderEvezBadgeHtml(evezState)}</td>`;
        }
        if (col.type === 'num') {
          const boldCls = col.key === 'amount' ? ' style="font-weight:700;color:var(--navy);"' : '';
          return `<td class="num-cell"${boldCls}>${esc(fmtInvoiceNumUI(invRec[col.key]))}</td>`;
        }
        if (col.type === 'optNum') {
          return `<td class="num-cell">${invRec[col.key] != null ? esc(fmtInvoiceNumUI(invRec[col.key])) : ''}</td>`;
        }
        if (col.key === 'name') return `<td class="wrap-wide">${esc(invRec.name)}</td>`;
        if (col.key === 'kindLabel') return `<td class="wrap-kind">${esc(invRec.kindLabel)}</td>`;
        if (col.key === 'mainNote' || col.key === 'extraNote' || col.key === 'reason') {
          return `<td class="wrap-note">${esc(invRec[col.key])}</td>`;
        }
        const cls = col.align === 'center' ? 'center-cell' : '';
        return `<td${cls ? ` class="${cls}"` : ''} style="white-space:nowrap;">${esc(invRec[col.key] ?? '')}</td>`;
      }).join('');
      const actCell = `<td class="sticky-act">
        <button class="btn primary sm" data-view-invoice="${d.id}" title="Qaiməyə bax">Qaimə</button>
        <button class="btn sm" data-print-invoice="${d.id}" title="Çap et / PDF al">🖨️</button>
        <button class="btn ok sm" data-excel-invoice="${d.id}" title="Tək qaiməni Excel yüklə">Excel</button>
      </td>`;
      return `<tr data-invoice-row-id="${d.id}" title="Qaimə tərkibi üçün iki dəfə klikləyin">${tds}${actCell}</tr>`;
    }).join('');
    const totCells = fullCols.map((col) => {
      if (col.key === 'rowNo') return '<td class="center-cell">Σ</td>';
      if (col.key === 'name') return `<td>CƏMİ (${items.length} qaimə)</td>`;
      if (col.key === 'evezOffsetAmount' && companyEvezlesmeIndex.total <= 0) return '<td class="num-cell"></td>';
      if (col.type === 'num' || col.type === 'optNum') {
        const showBlank = col.type === 'optNum' && col.key !== 'evezOffsetAmount' && Math.abs(sums[col.key]) < 0.0001;
        return `<td class="num-cell">${showBlank ? '' : esc(fmtInvoiceNumUI(sums[col.key]))}</td>`;
      }
      return '<td></td>';
    }).join('') + '<td class="sticky-act"></td>';
    tbody.innerHTML = `${rowsHtml}<tr class="full-totals-row">${totCells}</tr>`;
    return;
  }

  tbody.innerHTML = items.map(({ doc: d, pld, meta, periodMeta, insState, evezState }) => {
    const m = meta || getGenericDocMeta(d, pld);
    const infoCol = m.infoHtml;
    let actionCol;
    if (pld.fullInvoice) {
      actionCol = `
        <button class="btn primary sm" data-view-invoice="${d.id}" title="Qaiməyə bax">Qaimə</button>
        <button class="btn sm" data-print-invoice="${d.id}" title="Çap et / PDF al">🖨️/PDF</button>
        <button class="btn ok sm" data-excel-invoice="${d.id}" title="Tək qaiməni Excel yüklə">Excel</button>
      `;
    } else if (d.portal === 'emas' || pld.fullEmas) {
      actionCol = `
        <button class="btn primary sm" data-view-emas="${d.id}" title="ƏMAS sənədinin tam içərisinə bax">Sənəd</button>
        <button class="btn sm" data-print-invoice="${d.id}" title="Çap et / PDF al">🖨️/PDF</button>
        <button class="btn ok sm" data-excel-invoice="${d.id}" title="Excel yüklə">Excel</button>
        <button class="btn warn sm" data-del-doc="${d.id}" title="Sənədi bazadan sil">🗑</button>
      `;
    } else {
      actionCol = `
        <button class="btn primary sm" data-view-doc="${d.id}" title="Sənədin tam məlumatlarına bax">Bax</button>
        <button class="btn sm" data-print-invoice="${d.id}" title="Çap et / PDF al">🖨️/PDF</button>
        <button class="btn ok sm" data-excel-invoice="${d.id}" title="Excel yüklə">Excel</button>
        <button class="btn warn sm" data-del-doc="${d.id}" title="Sənədi bazadan sil">🗑</button>
      `;
    }
    const rowInsState = insState ?? getEmployeeInsuranceState(d, pld);
    const isUninsured = rowInsState === 'uninsured';
    let statusHtml = esc(fmtStatus(d.status));
    if (d.portal === 'isb' && isUninsured) {
      statusHtml = `<span class="status-pill-uninsured">${esc(fmtStatus(d.status))}</span>`;
    } else if (d.portal === 'emas' && isUninsured) {
      statusHtml = `${esc(fmtStatus(d.status))} <span class="status-pill-uninsured" title="İSB üzrə məcburi sığortasızdır">Sığortasız</span>`;
    } else if (d.portal === 'emas' && rowInsState === 'insured') {
      statusHtml = `${esc(fmtStatus(d.status))} <span class="badge ok" style="margin-left:4px;font-size:10.5px;padding:1px 6px;">İSB: Sığortalı</span>`;
    }
    if (!showCompactEvezCols && evezState?.ready) {
      statusHtml += ` ${renderEvezBadgeHtml(evezState)}`;
    }
    const evezCellsHtml = showCompactEvezCols
      ? `<td class="num-cell" style="white-space:nowrap;font-weight:700;">${evezState?.ready ? `${esc(fmtInvoiceNumUI(evezState.offsetAmount))} ₼` : '<span style="color:var(--muted);">—</span>'}</td>
         <td class="center-cell" style="white-space:nowrap;">${renderEvezBadgeHtml(evezState)}</td>`
      : '';
    const isbExtraCellHtml = showCompactIsbCols
      ? (() => {
        const noteText = getIsbUninsuredColumnText(d, pld, rowInsState);
        return `<td style="white-space:nowrap;">${isUninsured ? `<span class="isb-unins-name-pill">${esc(noteText)}</span>` : '<span style="color:var(--muted);">—</span>'}</td>`;
      })()
      : '';
    const docNoRaw = String(d.doc_no || '');
    const docNoMatch = docNoRaw.length > 60 ? docNoRaw.match(/seriya\s*(?:və\s*nömrə)?\s*[:№-]?\s*([A-Z0-9\-\/]{5,30})/i) : null;
    const docNoShown = docNoMatch ? docNoMatch[1].trim() : (docNoRaw.length > 72 ? `${docNoRaw.slice(0, 68)}...` : docNoRaw);
    return `<tr${isUninsured ? ' class="row-uninsured"' : ''}>
      <td>${esc(d.portal.toUpperCase())}</td>
      <td>${esc(DOC_LABELS[d.doc_type] || d.doc_type)}</td>
      <td class="cell-docno" title="${esc(docNoRaw)}">${esc(docNoShown)}</td>
      <td style="white-space:nowrap;">${esc(fmtAzDate(d.doc_date))}</td>
      <td style="white-space:nowrap;">${esc(periodMeta?.label || '—')}</td>
      <td class="cell-cp">${esc(getDocCounterpartyDisplay(d, pld || {}))}</td>
      <td>${infoCol}</td>
      <td>${statusHtml}</td>
      ${isbExtraCellHtml}
      ${evezCellsHtml}
      <td style="white-space:nowrap;">${actionCol}</td>
    </tr>`;
  }).join('');
}

function renderDocumentsTable() {
  syncInvoiceViewSwitchUi();
  const comp = companies.find((c) => c.id === activeCompanyId);
  const portal = $('#filterPortal')?.value || '';
  const docType = $('#filterDocType')?.value || '';

  let titleLabel = 'Bütün sənədlər';
  if (docType && DOC_LABELS[docType]) titleLabel = DOC_LABELS[docType];
  else if (portal === 'vergi') titleLabel = 'Vergi Xidməti Sənədləri';
  else if (portal === 'emas') titleLabel = 'ƏMAS Sənədləri';
  else if (portal === 'isb') titleLabel = 'İSB Sığorta Sənədləri';

  const headingEl = $('#docsHeading');
  if (headingEl) {
    const cMeta = comp ? (comp.isPendingVoen ? comp.name : `${comp.name} (${comp.voen})`) : '';
    headingEl.textContent = `${titleLabel} — ${cMeta}`;
  }

  const wrapEl = $('#docsWrap');
  const fullMode = isFullInvoiceViewActive();
  if (wrapEl) wrapEl.classList.toggle('table-wrap-full', fullMode);

  if (!loadedDocsCache.length) {
    syncPeriodFilterSelectUi([]);
    $('#docsCountBadge').textContent = '0 sənəd';
    $('#docsTotalsStrip')?.classList.add('hidden');
    if (wrapEl) wrapEl.classList.remove('table-wrap-full');
    const emptyMsg = docType === 'isb_sigortalanmali' && Number(lastDocCountsMap['isb:isb_isciler'] || 0) > 0
      ? 'Üzləşmə nəticəsində sığortasız (sığortalanmalı) işçi tapılmadı.'
      : 'Hələ bu bölmədə sənəd yoxdur.';
    $('#docsWrap').innerHTML = `<div style="padding:18px; text-align:center; color:var(--muted);">${emptyMsg}${buildEmptyDocsActionHtml()}</div>`;
    return;
  }

  const parsedAllForFilters = getParsedDocRows();
  const availPeriods = collectAvailableDocPeriods(parsedAllForFilters);
  syncPeriodFilterSelectUi(availPeriods);

  if (fullMode) {
    const allInvRecs = parsedAllForFilters.map((r) => r.invRec).filter(Boolean);
    const invTypes = [...new Set(allInvRecs.map((r) => r.invType).filter(Boolean))];
    const invStatuses = [...new Set(allInvRecs.map((r) => r.statusLabel).filter(Boolean))];
    const invKinds = [...new Set(allInvRecs.map((r) => r.kindLabel).filter(Boolean))];
    const evezStatuses = ['Əvəzləşib', 'Qismən Əvəzləşib', 'Əvəzləşməyib', 'ƏDV-siz'];
    const fullCols = getActiveFullInvoiceCols();

    const hdrCells = fullCols.map((c) => `<th>${esc(c.title)}</th>`).join('')
      + '<th class="sticky-act">Əməliyyat</th>';
    const filterCells = fullCols.map((c) => {
      if (c.key === 'rowNo') return '<th style="text-align:center;font-size:11px;color:var(--muted);">#</th>';
      if (c.key === 'docPeriod') {
        const curPer = colFilters.docPeriod || fullColFilters.docPeriod || '';
        return `<th><select class="col-filter-select" data-col-filter="docPeriod"><option value="">Hamısı</option>${availPeriods.map((p) => `<option value="${esc(p.key)}" ${curPer === p.key ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select></th>`;
      }
      if (c.type === 'select') {
        const opts = c.key === 'invType'
          ? invTypes
          : (c.key === 'statusLabel'
            ? invStatuses
            : (c.key === 'evezOffsetStatus' ? evezStatuses : invKinds));
        const cur = fullColFilters[c.key] || '';
        return `<th><select class="col-filter-select" data-col-filter="${esc(c.key)}"><option value="">Hamısı</option>${opts.map((o) => `<option value="${esc(o)}" ${cur === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></th>`;
      }
      const isNum = c.type === 'num' || c.type === 'optNum';
      const ph = isNum ? '>100...' : (c.key === 'invDate' ? '06-01-2026' : 'Axtar...');
      const ttl = isNum ? 'title="Rəqəm və ya >500, <=1000 yazın"' : '';
      return `<th><input class="col-filter-input" data-col-filter="${esc(c.key)}" value="${esc(fullColFilters[c.key] || '')}" placeholder="${ph}" ${ttl} /></th>`;
    }).join('')
      + '<th class="sticky-act" style="text-align:center;"><button id="btnClearColFilters" class="btn sm" type="button" title="Bütün sütun filtrlərini sıfırla">✕ Təmizlə</button></th>';

    $('#docsWrap').innerHTML = `<table class="full-invoice-table">
      <thead>
        <tr>${hdrCells}</tr>
        <tr class="col-filter-row">${filterCells}</tr>
      </thead>
      <tbody id="docsTbody"></tbody>
    </table>`;
    updateDocsTbodyAndTotals();
    return;
  }

  const portals = [...new Set(loadedDocsCache.map((d) => String(d.portal || '').toLowerCase()).filter(Boolean))];
  const docTypes = [...new Set(loadedDocsCache.map((d) => String(d.doc_type || '')).filter(Boolean))];
  const statuses = [...new Set(loadedDocsCache.map((d) => String(d.status || '')).filter(Boolean))];
  const showCompactEvezCols = isIncomingEvezColsActive(false);
  const showCompactIsbCols = isCompactIsbColsActive();

  const html = `<table>
    <thead>
      <tr>
        <th>Portal</th>
        <th>Növ</th>
        <th>Sənəd №</th>
        <th>Tarix</th>
        <th>Dövr</th>
        <th>Qarşı tərəf</th>
        <th>Məbləğ / Tərkib</th>
        <th>Status</th>
        ${showCompactIsbCols ? '<th>Sığortasız işçi (Sığortalanmalı)</th>' : ''}
        ${showCompactEvezCols ? '<th>Əvəzləşən məbləğ</th><th>Əvəzləşmə statusu</th>' : ''}
        <th>Əməliyyat</th>
      </tr>
      <tr class="col-filter-row">
        <th>
          <select class="col-filter-select" data-col-filter="portal">
            <option value="">Hamısı</option>
            ${portals.map((p) => `<option value="${esc(p)}" ${colFilters.portal === p ? 'selected' : ''}>${esc(p.toUpperCase())}</option>`).join('')}
          </select>
        </th>
        <th>
          <select class="col-filter-select" data-col-filter="docType">
            <option value="">Hamısı</option>
            ${docTypes.map((dt) => `<option value="${esc(dt)}" ${colFilters.docType === dt ? 'selected' : ''}>${esc(DOC_LABELS[dt] || dt)}</option>`).join('')}
          </select>
        </th>
        <th><input class="col-filter-input" data-col-filter="docNo" value="${esc(colFilters.docNo)}" placeholder="№ axtar..." /></th>
        <th><input class="col-filter-input" data-col-filter="date" value="${esc(colFilters.date)}" placeholder="18.12.2026..." /></th>
        <th>
          <select class="col-filter-select" data-col-filter="docPeriod">
            <option value="">Hamısı</option>
            ${availPeriods.map((p) => `<option value="${esc(p.key)}" ${colFilters.docPeriod === p.key ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}
          </select>
        </th>
        <th><input class="col-filter-input" data-col-filter="counterparty" value="${esc(colFilters.counterparty)}" placeholder="Ad / VÖEN..." /></th>
        <th><input class="col-filter-input" data-col-filter="amount" value="${esc(colFilters.amount)}" placeholder=">500, 100..." title="Məbləğ və ya >500, <1000 yazın" /></th>
        <th>
          <select class="col-filter-select" data-col-filter="status">
            <option value="">Hamısı</option>
            ${statuses.map((st) => `<option value="${esc(st)}" ${colFilters.status === st ? 'selected' : ''}>${esc(fmtStatus(st))}</option>`).join('')}
          </select>
        </th>
        ${showCompactIsbCols ? `<th><input class="col-filter-input" data-col-filter="isbUninsuredNote" value="${esc(colFilters.isbUninsuredNote || '')}" placeholder="Ad / Sığortasız..." /></th>` : ''}
        ${showCompactEvezCols ? `
        <th><input class="col-filter-input" data-col-filter="evezOffsetAmount" value="${esc(colFilters.evezOffsetAmount || '')}" placeholder=">100..." title="Əvəzləşən məbləğ və ya >100 yazın" /></th>
        <th>
          <select class="col-filter-select" data-col-filter="evezOffsetStatus">
            <option value="">Hamısı</option>
            ${['Əvəzləşib', 'Qismən Əvəzləşib', 'Əvəzləşməyib', 'ƏDV-siz'].map((st) => `<option value="${esc(st)}" ${colFilters.evezOffsetStatus === st ? 'selected' : ''}>${esc(st)}</option>`).join('')}
          </select>
        </th>` : ''}
        <th style="text-align:center;">
          <button id="btnClearColFilters" class="btn sm" type="button" title="Bütün sütun filtrlərini sıfırla">✕ Təmizlə</button>
        </th>
      </tr>
    </thead>
    <tbody id="docsTbody"></tbody>
  </table>`;
  $('#docsWrap').innerHTML = html;
  updateDocsTbodyAndTotals();
}

function exportFilteredDocsClientCsv(items) {
  const escCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const isEmasOnly = items.length > 0 && items.every(({ doc }) => doc.portal === 'emas');
  const hasFullInvoices = items.some(({ pld }) => Boolean(pld.fullInvoice || (Array.isArray(pld.items) && pld.items.length)));
  let lines;
  if (isEmasOnly) {
    const header = ['Sira', 'Kateqoriya', 'Sened_Nomresi', 'Tarix', 'Status', 'FIN', 'Tam_Adi', 'Dogum_Tarixi', 'Vesiqe', 'Isegoturen', 'Vezife', 'Emek_Haqqi', 'Baslama_Tarixi', 'Bitme_Tarixi', 'Unvan', 'Emek_Funksiyasi'];
    lines = [header.join(';')];
    let rowNum = 1;
    for (const { doc, pld } of items) {
      const f = getEmasViewFields(doc, pld);
      lines.push([
        rowNum++, doc.doc_type, doc.doc_no, doc.doc_date, fmtStatus(doc.status),
        f.pin, f.fullName, f.birthDate, f.docNum, f.employer, f.position,
        f.salary, f.beginDate, f.endDate, f.address, f.labourFunction,
      ].map(escCsv).join(';'));
    }
  } else if (hasFullInvoices) {
    const header = ['Sira', 'Nov', 'Seriya_Nomre', 'Tarix', 'Status', 'Gonderen_VOEN', 'Gonderen_Ad', 'Alan_VOEN', 'Alan_Ad', 'Mal_Adi', 'Mal_Kodu', 'Olcu_Vahidi', 'Miqdar', 'Qiymet', 'Esas_Mebleg', 'EDV', 'Yekun', 'Esas_Qeyd'];
    lines = [header.join(';')];
    let rowNum = 1;
    for (const { doc, pld } of items) {
      const itList = Array.isArray(pld.items) && pld.items.length ? pld.items : [null];
      for (const it of itList) {
        const cost = it ? Number(it.cost || 0) : Number(pld.costWithoutVat || 0);
        const vat = it ? (it.vat18 != null ? Number(it.vat18) * 0.18 : Number(it.vatAmount || 0)) : Number(pld.vat || 0);
        const tot = it ? (cost + vat + Number(it.excise || 0) + Number(it.roadTax || 0)) : Number(pld.amount || 0);
        lines.push([
          rowNum++,
          doc.doc_type,
          doc.doc_no,
          doc.doc_date,
          fmtStatus(doc.status),
          pld.sender?.tin || '',
          pld.sender?.name || (!pld.receiver?.name ? (doc.counterparty || '') : ''),
          pld.receiver?.tin || '',
          pld.receiver?.name || '',
          it?.productName || '',
          it?.productGroup?.code || '',
          it?.unit || '',
          it ? Number(it.quantity || 0) : '',
          it ? Number(it.pricePerUnit || 0) : '',
          cost.toFixed(2),
          vat.toFixed(2),
          tot.toFixed(2),
          pld.invoiceComment || '',
        ].map(escCsv).join(';'));
      }
    }
  } else {
    const flatRows = items.map(({ doc, pld }) => ({ doc, flat: Object.fromEntries(collectScalarPairs(pld || {})) }));
    const extraKeys = [];
    const seenKeys = new Set();
    for (const { flat } of flatRows) {
      for (const k of Object.keys(flat)) {
        if (!seenKeys.has(k)) {
          seenKeys.add(k);
          extraKeys.push(k);
        }
      }
    }
    const header = ['Sira', 'Portal', 'Nov', 'Sened_Nomresi', 'Tarix', 'Qarsi_Teref', 'Status', ...extraKeys];
    lines = [header.join(';')];
    let rowNum = 1;
    for (const { doc, flat } of flatRows) {
      lines.push([
        rowNum++,
        String(doc.portal || '').toUpperCase(),
        doc.doc_type || '',
        doc.doc_no || '',
        doc.doc_date || '',
        doc.counterparty || '',
        fmtStatus(doc.status),
        ...extraKeys.map((k) => flat[k] || ''),
      ].map(escCsv).join(';'));
    }
  }
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${isEmasOnly ? 'emas' : (hasFullInvoices ? 'qaimeler' : 'senedler')}_filtrli_${activeCompanyId}.csv`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

let loadDocsSeq = 0;

async function loadDocuments(portalFilter = null, docTypeFilter = null) {
  const seq = ++loadDocsSeq;
  const portal = portalFilter !== null ? portalFilter : ($('#filterPortal')?.value || '');
  const docType = docTypeFilter !== null ? docTypeFilter : ($('#filterDocType')?.value || '');
  let url = `/api/documents?companyId=${activeCompanyId}`;
  if (portal) url += `&portal=${encodeURIComponent(portal)}`;
  if (docType) url += `&docType=${encodeURIComponent(docType)}`;
  const needSeparateIsb = Boolean(activeCompanyId) && (portal === 'emas' || (portal === '' && docType.startsWith('emas_')) || (portal === 'isb' && docType && docType !== 'isb_isciler' && docType !== 'isb_sigortalanmali'));
  const needSeparateEvez = Boolean(activeCompanyId) && (!portal || portal === 'vergi') && (!docType || docType === 'gelen_qaime');
  const [data, isbRes, evezRes] = await Promise.all([
    api(url),
    needSeparateIsb ? api(`/api/documents?companyId=${activeCompanyId}&portal=isb&docType=isb_isciler`).catch(() => ({ documents: [] })) : Promise.resolve(null),
    needSeparateEvez ? api(`/api/documents?companyId=${activeCompanyId}&portal=vergi&docType=vergi_evezlesen`).catch(() => ({ documents: [] })) : Promise.resolve(null),
  ]);
  if (seq !== loadDocsSeq) return;
  loadedDocsCache = data.documents || [];
  const isbRefSource = isbRes?.documents?.length ? isbRes.documents : loadedDocsCache;
  companyIsbInsuranceIndex = buildIsbInsuranceIndex(isbRefSource);
  const evezRefSource = evezRes?.documents?.length
    ? evezRes.documents
    : loadedDocsCache.filter((d) => d.portal === 'vergi' && d.doc_type === 'vergi_evezlesen');
  companyEvezlesmeIndex = window.PMInvoiceFields
    ? window.PMInvoiceFields.buildEvezlesmeIndex(evezRefSource)
    : { byDocNo: new Map(), total: 0, periods: [] };
  colFilters = { portal: '', docType: '', docNo: '', date: '', docPeriod: '', counterparty: '', amount: '', status: '', isbUninsuredNote: '', evezOffsetAmount: '', evezOffsetStatus: '' };
  fullColFilters = createEmptyFullColFilters();
  renderDocumentsTable();
}

let loadedFlowsCache = [];

async function loadFlows() {
  const data = await api('/api/flows');
  loadedFlowsCache = data.flows || [];
  renderPilotFlowsList($('#pilotPortal')?.value || 'vergi');

  if (!loadedFlowsCache.length) {
    if ($('#flowsWrap')) $('#flowsWrap').innerHTML = '<div style="padding:12px;color:var(--muted);">Hələ öyrədilmiş yol yoxdur.</div>';
    return;
  }
  let html = '<table><thead><tr><th>Portal</th><th>Sənəd növü</th><th>Ad</th><th>Versiya</th><th>Oxuma üsulu</th><th>Əməliyyat</th></tr></thead><tbody>';
  loadedFlowsCache.forEach((f) => {
    let stepsDesc = 'Avtomatik oxuyucu';
    let isMacro = false;
    try {
      const st = JSON.parse(f.steps_json);
      if (st.mode === 'recorded-macro') {
        isMacro = true;
        const cnt = Array.isArray(st.actions) ? st.actions.length : 0;
        stepsDesc = `İnteraktiv Yol (${cnt} addım) · ${formatExtractModeLabel(st.rules?.extractMode)}`;
      } else if (st.mode === 'api-full-invoice') {
        stepsDesc = 'Portal API · Bütün mallar və detallar';
      } else if (st.mode === 'json-capture') {
        stepsDesc = 'Arxa plan portal siyahısı';
      } else if (st.selector) {
        stepsDesc = 'Səhifə cədvəli (bütün səhifələr)';
      }
    } catch (_) {}
    html += `<tr>
      <td>${esc(f.portal.toUpperCase())}</td>
      <td>${esc(DOC_LABELS[f.doc_type] || f.doc_type)}</td>
      <td>${esc(f.title)}</td>
      <td>v${f.version} ${f.is_active ? '(Aktiv)' : ''}</td>
      <td>${esc(stepsDesc)}</td>
      <td style="white-space:nowrap;">
        <button class="btn primary" data-run-flow="${esc(f.portal)}|${esc(f.doc_type)}|${f.id}">▶ İşlət</button>
        ${isMacro ? `<button class="btn" data-edit-flow-rules="${f.id}">✏ Qaydalar</button>` : ''}
        <button class="btn warn" data-del-flow="${f.id}">Sil</button>
      </td>
    </tr>`;
  });
  html += '</tbody></table>';
  if ($('#flowsWrap')) $('#flowsWrap').innerHTML = html;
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
  let html = '<table><thead><tr><th>Fayl</th><th>Mənbə</th><th>Həcm</th><th>Tarix</th><th>Əməliyyat</th></tr></thead><tbody>';
  data.backups.forEach((b) => {
    html += `<tr>
      <td><code>${esc(b.fileName)}</code></td>
      <td>${esc(b.scope || '—')}</td>
      <td>${(b.sizeBytes / 1024).toFixed(1)} KB</td>
      <td>${esc(fmtAzDate(b.mtime.slice(0, 19)))}</td>
      <td>${activeCompanyId ? `<button class="btn sm" data-restore-backup="${esc(b.fileName)}" type="button">Bərpa et</button>` : '—'}</td>
    </tr>`;
  });
  html += '</tbody></table>';
  $('#backupsWrap').innerHTML = html;
}

let selectedPickVoens = new Set();

function syncPickMultiSelectionUi() {
  const multiBar = $('#bgSyncPickMultiBar');
  const btn = $('#btnPickCreateSelected');
  const chkAll = $('#chkPickSelectAll');
  const isPickOnly = lastBgPickMode === 'pick_only';
  if (multiBar) multiBar.classList.toggle('hidden', !isPickOnly || !lastBgPickChoices.length);
  if (!isPickOnly) return;
  const existingVoens = new Set(companies.filter((c) => !c.isPendingVoen).map((c) => String(c.voen || '')));
  const selectable = (lastBgPickChoices || []).filter((ch) => ch.allowed !== false && ch.voen && !existingVoens.has(String(ch.voen)));
  const cnt = [...selectedPickVoens].filter((v) => selectable.some((ch) => String(ch.voen) === v)).length;
  if (btn) {
    btn.disabled = cnt === 0;
    btn.textContent = `✓ Seçilənlərdən Baza Yarat (${cnt})`;
  }
  if (chkAll) {
    chkAll.checked = selectable.length > 0 && cnt === selectable.length;
    chkAll.indeterminate = cnt > 0 && cnt < selectable.length;
  }
}

function renderBgPickListUi() {
  const listEl = $('#bgSyncPickList');
  if (!listEl) return;
  const q = String($('#bgSyncPickFilter')?.value || '').trim().toLowerCase();
  const existingVoens = new Set(companies.filter((c) => !c.isPendingVoen).map((c) => String(c.voen || '')));
  const isPickOnly = lastBgPickMode === 'pick_only';
  const filtered = (lastBgPickChoices || []).filter((ch) => {
    if (!q) return true;
    const hay = `${ch.name || ''} ${ch.voen || ''} ${ch.reason || ''}`.toLowerCase();
    return hay.includes(q);
  });
  if (isPickOnly) {
    filtered.sort((a, b) => {
      const rank = (x) => {
        if (x.allowed === false) return 2;
        if (existingVoens.has(String(x.voen || ''))) return 1;
        return 0;
      };
      return rank(a) - rank(b);
    });
  }
  if (!filtered.length) {
    listEl.innerHTML = `<div style="padding:10px;font-size:12.5px;color:var(--muted);">${
      lastBgPickChoices.length
        ? 'Axtarışa uyğun şirkət tapılmadı.'
        : 'Portaldan şirkət siyahısı tapılmadı — aşağıdan 10 rəqəmli VÖEN-i əl ilə daxil edə bilərsiniz.'
    }</div>`;
    syncPickMultiSelectionUi();
    return;
  }
  listEl.innerHTML = filtered.map((ch) => {
    const allowed = ch.allowed !== false;
    const safeName = String(ch.name || `VÖEN ${ch.voen}`);
    const safeVoen = String(ch.voen || '');
    const alreadyExists = existingVoens.has(safeVoen);
    const btnMode = isPickOnly ? 'pick_only' : 'pick_and_sync';
    const isExistingPickOnly = isPickOnly && alreadyExists;
    const btnLabel = isPickOnly
      ? (isExistingPickOnly ? '↗ Mövcud bazaya keç' : '✓ Seç və Baza Yarat')
      : '✓ Seç və Məlumatı Topla';
    const btnClass = isExistingPickOnly ? 'btn sm' : 'btn ok sm';
    const btnTitle = isPickOnly
      ? (isExistingPickOnly ? 'Bu şirkət artıq bazada mövcuddur — mövcud bazaya keç' : 'Bu şirkəti seç və bazasını yarat')
      : 'Şirkəti seç, bazaya yaz və dərhal məlumatları topla';
    const isChecked = selectedPickVoens.has(safeVoen) && !isExistingPickOnly;
    const chkDisabled = !allowed || isExistingPickOnly;
    const chkHtml = isPickOnly
      ? `<label class="sync-pick-chk-wrap" title="${isExistingPickOnly ? 'Artıq bazada mövcuddur' : 'Birdən çox baza yaratmaq üçün işarələyin'}"><input type="checkbox" class="pick-multi-chk" data-pick-multi-chk="${esc(safeVoen)}" data-pick-name="${esc(safeName)}" ${chkDisabled ? 'disabled' : ''} ${isChecked ? 'checked' : ''} /></label>`
      : '';
    return `<div class="sync-pick-item ${allowed ? '' : 'is-disabled'} ${isExistingPickOnly ? 'is-existing' : ''}" data-pick-item="${esc(safeVoen)}">
      ${chkHtml}
      <div class="sync-pick-meta">
        <div class="sync-pick-name">${esc(safeName)}</div>
        <div class="sync-pick-voen">VÖEN: <code>${esc(safeVoen)}</code>${
          alreadyExists
            ? ' · <span class="pill" style="background:var(--ok-bg);color:var(--ok);font-size:10.5px;padding:1px 6px;">✓ Artıq bazada var</span>'
            : (isPickOnly && allowed ? ' · <span class="pill" style="background:#eff6ff;color:#1d4ed8;font-size:10.5px;padding:1px 6px;">🆕 Yeni baza</span>' : '')
        }${
          !allowed && ch.reason ? ` · <span style="color:#B91C1C;font-weight:600;">${esc(ch.reason)}</span>` : ''
        }</div>
      </div>
      <div class="sync-pick-actions">
        <button class="${btnClass}" type="button" data-pick-comp-choice="${esc(safeVoen)}" data-pick-name="${esc(safeName)}" data-pick-mode="${btnMode}" ${allowed ? '' : 'disabled'} title="${btnTitle}">${btnLabel}</button>
      </div>
    </div>`;
  }).join('');
  syncPickMultiSelectionUi();
}

function fmtDurationMmSs(ms) {
  const totSec = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  const hrs = Math.floor(totSec / 3600);
  const mins = Math.floor((totSec % 3600) / 60);
  const secs = totSec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function updateBgLiveClockUi(bg) {
  if (!bg) return;
  const active = ['running', 'waiting_pin1', 'paused_verify'].includes(bg.status);
  const p = bg.progress && typeof bg.progress === 'object' ? bg.progress : null;
  const timerPill = $('#bgSyncTimerPill');
  if (timerPill) {
    const startMs = bg.startedAt ? Date.parse(bg.startedAt) : 0;
    const endMs = active
      ? Date.now()
      : (bg.finishedAt ? Date.parse(bg.finishedAt) : (bg.updatedAt ? Date.parse(bg.updatedAt) : Date.now()));
    const showTimer = bg.status !== 'idle' && startMs > 0 && Number.isFinite(startMs);
    timerPill.classList.toggle('hidden', !showTimer);
    if (showTimer) {
      const qPart = p && Number(p.companyTotal || 0) > 1 ? ` · Baza ${p.companyIndex || 1}/${p.companyTotal}` : '';
      timerPill.textContent = `⏱ ${fmtDurationMmSs(Math.max(0, endMs - startMs))}${qPart}`;
    }
  }
  const countsEl = $('#bgSyncProgCounts');
  if (countsEl && bg.status !== 'idle') {
    const parts = [];
    const total = Number(p?.total || 0);
    const cur = Number(p?.current || 0);
    const found = Number(p?.portalTotalFound || 0);
    const nNew = Number(p?.newCount || 0);
    const nUpd = Number(p?.updatedCount || 0);
    const nUnch = Number(p?.unchangedCount || 0);
    if (total > 0) {
      const pct = p?.percent != null ? Number(p.percent) : Math.min(100, Math.round((cur / total) * 100));
      parts.push(`Yüklənir: ${cur} / ${total} (%${pct})`);
    } else if (cur > 0) {
      parts.push(`Oxunan: ${cur}`);
    }
    if (found > 0 && found !== total) parts.push(`Cəmi portalda: ${found}`);
    if (nNew > 0) parts.push(`+${nNew} yeni`);
    if (nUpd > 0) parts.push(`${nUpd} yenilənən`);
    if (nUnch > 0) parts.push(`${nUnch} aktual`);
    if (active && bg.updatedAt) {
      const uMs = Date.parse(bg.updatedAt);
      if (Number.isFinite(uMs)) {
        const ago = Math.max(0, Math.floor((Date.now() - uMs) / 1000));
        parts.push(ago < 4 ? 'Son cavab: indi' : `Son cavab: ${ago} san əvvəl`);
      }
    }
    countsEl.textContent = parts.join(' · ');
  }
}

function ensureBgSyncTicker(active) {
  if (active && !bgSyncTicker) {
    bgSyncTicker = setInterval(() => {
      if (!lastBgSyncSnapshot || !['running', 'waiting_pin1', 'paused_verify'].includes(lastBgSyncSnapshot.status)) {
        clearInterval(bgSyncTicker);
        bgSyncTicker = null;
        return;
      }
      updateBgLiveClockUi(lastBgSyncSnapshot);
    }, 1000);
  } else if (!active && bgSyncTicker) {
    clearInterval(bgSyncTicker);
    bgSyncTicker = null;
  }
}

function renderBgSyncState(bg) {
  if (!bg) return;
  const prevStatus = lastBgSyncSnapshot?.status || '';
  lastBgSyncSnapshot = bg;
  if (prevStatus && ['running', 'waiting_pin1', 'paused_verify'].includes(prevStatus)
    && ['done', 'partial', 'error', 'stopped'].includes(bg.status)) {
    const curNotice = ($('#globalNotice')?.textContent || '').trim();
    if (bg.status === 'done') {
      notice(bg.message || 'Məlumatların toplanması tamamlandı ✓', 'ok');
    } else if (/toplanır|daxil olunur|başladıldı/i.test(curNotice)) {
      notice('');
    }
  }
  const badge = $('#bgSyncBadge');
  const indicator = $('#bgSyncIndicator') || $('.sync-live-indicator');
  const hasPickNow = bg.status === 'paused_verify' && ((Array.isArray(bg.pickChoices) && bg.pickChoices.length > 0) || Boolean(bg.pickPortal));
  const statusLabels = {
    idle: 'Hazır',
    running: 'Proses gedir ⚡',
    waiting_pin1: 'PIN1 Gözlənilir 📱',
    paused_verify: hasPickNow ? 'Şirkət Seçin 🏢' : 'Təsdiq Gözləyir',
    partial: 'Qismən Toplandı ⚠',
    done: 'Tamamlandı ✓',
    stopped: 'Dayandırıldı',
    error: 'Xəta ⚠',
  };
  if (indicator) {
    indicator.className = 'sync-live-indicator ' + (
      bg.status === 'running' ? 'is-active'
        : (['waiting_pin1', 'paused_verify', 'partial'].includes(bg.status) ? 'is-wait'
          : (bg.status === 'done' ? 'is-ok'
            : (['error', 'stopped'].includes(bg.status) ? 'is-err' : 'is-idle')))
    );
  }
  if (badge) {
    badge.textContent = statusLabels[bg.status] || bg.status || 'Hazır';
    badge.style.background = bg.status === 'done'
      ? '#E5F4EA'
      : (bg.status === 'error' ? '#FDE8E8' : ((bg.status === 'paused_verify' || bg.status === 'waiting_pin1' || bg.status === 'partial') ? '#FFF8E6' : (bg.status === 'running' ? '#EFF6FF' : '')));
    badge.style.color = bg.status === 'error'
      ? '#B91C1C'
      : (bg.status === 'partial' ? '#B45309' : (bg.status === 'running' ? '#1D4ED8' : ''));
  }
  const active = ['running', 'waiting_pin1', 'paused_verify'].includes(bg.status);
  $('#btnStopBgSync')?.classList.toggle('hidden', !active);
  $('#bgSyncActiveInfo')?.classList.toggle('hidden', !bg.companyName);
  if ($('#bgSyncCompName')) $('#bgSyncCompName').textContent = bg.companyName || '';
  if ($('#bgSyncStatusMsg')) $('#bgSyncStatusMsg').textContent = bg.message ? `· ${bg.message}` : '';

  const progWrap = $('#bgSyncProgressWrap');
  const progBar = $('#bgSyncProgBar');
  const progStage = $('#bgSyncProgStage');
  const p = bg.progress && typeof bg.progress === 'object' ? bg.progress : null;
  const showProg = bg.status !== 'idle' && (active || Boolean(p) || Boolean(bg.message));
  if (progWrap) {
    progWrap.classList.toggle('hidden', !showProg);
    if (showProg) {
      if (progStage) {
        const lbl = p?.portalStepLabel || '';
        const det = p?.detailText || bg.message || 'Proses icra olunur...';
        progStage.textContent = lbl && !det.startsWith(lbl) ? `${lbl} · ${det}` : det;
      }
      if (progBar) {
        const total = Number(p?.total || 0);
        const cur = Number(p?.current || 0);
        const hasPct = total > 0 || (p && p.percent != null);
        const rawPct = total > 0
          ? (p?.percent != null ? Number(p.percent) : Math.min(100, Math.round((cur / total) * 100)))
          : (p?.percent != null ? Number(p.percent) : 0);
        if (bg.status === 'done') {
          progBar.className = 'sync-prog-bar is-ok';
          progBar.style.width = '100%';
        } else if (bg.status === 'error') {
          progBar.className = 'sync-prog-bar is-err';
          progBar.style.width = `${hasPct ? Math.max(8, rawPct) : 100}%`;
        } else if (bg.status === 'partial') {
          progBar.className = 'sync-prog-bar is-wait';
          progBar.style.width = `${hasPct ? Math.max(10, rawPct) : 100}%`;
        } else if (bg.status === 'stopped') {
          progBar.className = 'sync-prog-bar is-err';
          progBar.style.width = `${hasPct ? rawPct : 0}%`;
        } else if (hasPct) {
          progBar.className = bg.status === 'running' ? 'sync-prog-bar' : 'sync-prog-bar is-wait';
          progBar.style.width = `${Math.max(4, Math.min(100, rawPct))}%`;
        } else {
          progBar.className = `sync-prog-bar is-indeterminate${bg.status !== 'running' ? ' is-wait' : ''}`;
          progBar.style.width = '38%';
        }
      }
    }
  }
  updateBgLiveClockUi(bg);
  ensureBgSyncTicker(active);

  const pinBox = $('#bgSyncPinBox');
  if (pinBox) {
    const showPin = bg.status === 'waiting_pin1';
    pinBox.classList.toggle('hidden', !showPin);
    if (showPin) {
      if ($('#bgSyncPinCode')) {
        $('#bgSyncPinCode').textContent = bg.verificationCode ? `Kod: ${bg.verificationCode}` : 'PIN1 tələb olunur';
      }
      if ($('#bgSyncPinMsg')) $('#bgSyncPinMsg').textContent = bg.message || 'Telefonunuza gələn ASAN İmza sorğusunu təsdiqləyin.';
    }
  }

  const pickBox = $('#bgSyncPickBox');
  const choices = Array.isArray(bg.pickChoices) ? bg.pickChoices : [];
  const showPick = bg.status === 'paused_verify' && (choices.length > 0 || Boolean(bg.pickPortal));
  const isPickOnlyFlow = Boolean(bg.identifyOnly || bg.pickMode === 'pick_only');
  if (pickBox) {
    pickBox.classList.toggle('hidden', !showPick);
    if (showPick) {
      const portalNames = { vergi: 'Vergi (e-taxes)', emas: 'ƏMAS', isb: 'İSB', gomruk: 'Gömrük' };
      const pLabel = portalNames[bg.pickPortal || bg.portal || 'vergi'] || (bg.pickPortal || 'Portal');
      if ($('#bgSyncPickTitle')) {
        $('#bgSyncPickTitle').textContent = isPickOnlyFlow
          ? '🏢 Baza Yaratmaq Üçün Şirkət Seçin'
          : '🏢 Portaldan Şirkət (VÖEN) Seçin';
      }
      if ($('#bgSyncPickSub')) {
        $('#bgSyncPickSub').textContent = choices.length
          ? (isPickOnlyFlow
            ? `${pLabel} portalında ${choices.length} şirkət tapıldı — bir ASAN İmza hesabına bir neçə şirkət bağlı ola bilər, bazasını yaratmaq istədiyinizi seçin:`
            : `${pLabel} portalında ${choices.length} şirkət (VÖEN) tapıldı. İstədiyinizi seçin:`)
          : `${pLabel} portalında seçim gözlənilir — siyahı görünmürsə VÖEN yazın:`;
      }
      if ($('#btnBgSyncPickManual')) {
        $('#btnBgSyncPickManual').textContent = isPickOnlyFlow ? 'VÖEN ilə Baza Yarat' : 'VÖEN ilə Seç';
      }
      const nextPickMode = isPickOnlyFlow ? 'pick_only' : 'pick_and_sync';
      const nextKey = `${bg.companyId || 0}|${bg.pickPortal || ''}|${nextPickMode}|${JSON.stringify(choices)}`;
      if (nextKey !== lastBgPickKey) {
        lastBgPickKey = nextKey;
        lastBgPickChoices = choices;
        lastBgPickPortal = bg.pickPortal || bg.portal || 'vergi';
        lastBgPickMode = nextPickMode;
        lastBgPickCompanyId = Number(bg.companyId || 0);
        selectedPickVoens = new Set();
        if ($('#bgSyncPickFilter')) $('#bgSyncPickFilter').value = '';
        renderBgPickListUi();
      }
    } else if (lastBgPickKey) {
      lastBgPickKey = '';
      lastBgPickChoices = [];
      selectedPickVoens = new Set();
    }
  }

  const pauseBox = $('#bgSyncPausedBox');
  if (pauseBox) {
    const showPause = bg.status === 'paused_verify' && !showPick;
    pauseBox.classList.toggle('hidden', !showPause);
    if (showPause && $('#bgSyncPausedMsg')) {
      $('#bgSyncPausedMsg').textContent = bg.message || 'Portal əlavə təsdiq tələb edir — cavab gözlənilir.';
    }
  }

  if (bg.steps) {
    const applyBgStep = (sel, rawVal, forceErr = false) => {
      const el = $(sel);
      if (!el) return;
      const text = String(rawVal || '—').trim() || '—';
      el.textContent = text;
      el.title = text;
      const box = el.closest('.bg-step-item');
      if (!box) return;
      box.title = text;
      box.classList.remove('step-ok', 'step-err', 'step-warn', 'step-run', 'step-muted');
      const low = foldAzLowerStr(text);
      if (/pin1|təsdiq gözləyir|şirkət seçimi|captcha|təmiz giriş|çıxılır/.test(low)) {
        box.classList.add('step-warn');
      } else if (forceErr || /⚠|xəta|vaxt bitdi|otkaz|rədd|imtina|tapılmadı|dayandır|uğursuz|icazə yox|açılmadı|keçilmədi/.test(low)) {
        box.classList.add('step-err');
      } else if (/✓|aktivdir|yükləndi|aktual|tamamland/.test(low)) {
        box.classList.add('step-ok');
      } else if (/yoxlanılır|yüklənir|taran|analiz|keçilir|açılır|seçilir|axtarılır|göndəril|oxunur|hazırlanır|növbədə|\d+\/\d+|%|\.\.\./.test(low)) {
        box.classList.add('step-run');
      } else {
        box.classList.add('step-muted');
      }
    };
    const isErrStop = bg.status === 'error';
    applyBgStep('#bgStepAuth', bg.steps.auth, isErrStop && /yoxlan|asan/i.test(bg.steps.auth || ''));
    applyBgStep('#bgStepVergi', bg.steps.vergi);
    applyBgStep('#bgStepEmas', bg.steps.emas);
    applyBgStep('#bgStepIsb', bg.steps.isb);
    applyBgStep('#bgStepGomruk', bg.steps.gomruk);

    const warnBox = $('#bgSyncWarningsBox');
    if (warnBox) {
      const warnItems = [
        ['1. ASAN İmza', bg.steps.auth],
        ['2. Vergi', bg.steps.vergi],
        ['3. ƏMAS', bg.steps.emas],
        ['4. İSB', bg.steps.isb],
        ['5. Gömrük', bg.steps.gomruk],
      ].filter(([, val]) => /⚠|xəta|tapılmadı|açılmadı|uğursuz|keçilmədi/i.test(String(val || '')));
      warnBox.classList.toggle('hidden', warnItems.length === 0);
      warnBox.innerHTML = warnItems
        .map(([lbl, val]) => `<div><strong>${esc(lbl)}:</strong> ${esc(val)}</div>`)
        .join('');
    }
    const noteBox = $('#bgSyncNotesBox');
    if (noteBox) {
      const nObj = bg.notes && typeof bg.notes === 'object' ? bg.notes : {};
      const noteMap = [
        ['2. Vergi (Qeyd)', nObj.vergi],
        ['3. ƏMAS (Qeyd)', nObj.emas],
        ['4. İSB (Qeyd)', nObj.isb],
        ['5. Gömrük (Qeyd)', nObj.gomruk],
      ].filter(([, val]) => Boolean(String(val || '').trim()));
      noteBox.classList.toggle('hidden', noteMap.length === 0);
      noteBox.innerHTML = noteMap
        .map(([lbl, val]) => `<div><strong>ℹ ${esc(lbl)}:</strong> ${esc(val)}</div>`)
        .join('');
    }
  }
  const togBtn = $('#btnToggleBgWindowInline');
  if (togBtn) togBtn.textContent = bg.windowVisible ? '🙈 Brauzeri Gizlət' : '👁️ Brauzeri Göstər';
  if ($('#bgSyncLogs') && Array.isArray(bg.logs) && bg.logs.length) {
    $('#bgSyncLogs').innerHTML = bg.logs.map((l) => `<div>${esc(l)}</div>`).join('');
  }
  let promotedTriggeredRefresh = false;
  if (bg.promotedDraftId && Number(bg.promotedDraftId) && Number(bg.promotedDraftId) !== Number(window.__pmLastPromotedHandledId || 0)) {
    window.__pmLastPromotedHandledId = Number(bg.promotedDraftId);
    activeCompanyId = Number(bg.promotedDraftId);
    localStorage.setItem('pm_active_company_id', String(activeCompanyId));
    if ($('#addCompanyBox')) $('#addCompanyBox').open = false;
    promotedTriggeredRefresh = true;
    loadCompanies({ scrollActive: true, smoothScroll: true }).then(() => { loadDashboard(); loadDocuments(); loadBackups(); });
  }
  const trackedComp = bg.companyId ? companies.find((c) => c.id === Number(bg.companyId)) : null;
  if (!promotedTriggeredRefresh && trackedComp && bg.voen && !/^PENDING_/i.test(String(bg.voen)) && (trackedComp.isPendingVoen || trackedComp.voen !== bg.voen || trackedComp.name !== bg.companyName)) {
    loadCompanies({ scrollActive: true }).then(() => { loadDashboard(); });
  }
  if (lastBgSyncStatus !== bg.status) {
    const prev = lastBgSyncStatus;
    lastBgSyncStatus = bg.status;
    if (bg.status === 'done' && (bg.identifyOnly || bg.pickMode === 'pick_only') && bg.companyId) {
      if (activeCompanyId !== Number(bg.companyId)) {
        activeCompanyId = Number(bg.companyId);
        localStorage.setItem('pm_active_company_id', String(activeCompanyId));
      }
      if ($('#addCompanyBox')) $('#addCompanyBox').open = false;
      if (window.scrollY > 0 && window.scrollY < 260) {
        try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_) { window.scrollTo(0, 0); }
      }
      notice(`✓ Baza yaradıldı: ${bg.companyName || ''}. İndi «📥 Məlumatı Topla» düyməsini sıxın.`, 'ok');
    }
    if (!promotedTriggeredRefresh && ['done', 'partial', 'error', 'stopped'].includes(bg.status) && ['running', 'waiting_pin1', 'paused_verify'].includes(prev)) {
      const wantScrollNew = Boolean(bg.identifyOnly || bg.pickMode === 'pick_only');
      loadCompanies({ scrollActive: wantScrollNew, smoothScroll: wantScrollNew }).then(() => {
        loadDashboard();
        loadDocuments();
        loadBackups();
      });
    }
  }
}

async function pollRpaStatus() {
  try {
    const [rpaRes, extRes] = await Promise.all([api('/api/rpa/status'), api('/api/ext/state')]);
    const status = rpaRes.status;
    extConnected = Boolean(extRes.connected) || document.documentElement.getAttribute('data-pm-ext') === '1';
    const isDesktop = Boolean(window.pmDesktop);
    const portalSt = isDesktop && window.pmDesktop.getPortalStatus
      ? await window.pmDesktop.getPortalStatus().catch(() => null)
      : null;

    const badge = $('#extStatusBadge');
    const extTxt = $('#extStatusText');
    const setupCard = $('#extSetupCard');
    if (extConnected) {
      badge?.classList.remove('offline');
      badge?.classList.add('online');
      if (extTxt) {
        extTxt.textContent = isDesktop
          ? (portalSt?.open ? 'Portal Pəncərəsi Açıqdır' : 'Daxili Brauzer Hazırdır')
          : 'Chrome Bağlayıcı Qoşulub';
      }
      setupCard?.classList.add('hidden');
    } else {
      badge?.classList.remove('online');
      badge?.classList.add('offline');
      if (extTxt) extTxt.textContent = isDesktop ? 'Daxili Brauzer Qoşulur...' : 'Chrome Bağlayıcı Qoşulmayıb';
      if (isDesktop) setupCard?.classList.add('hidden');
      else setupCard?.classList.remove('hidden');
    }

    const logs = extRes.logs?.length ? extRes.logs : status.logs;
    if ($('#rpaLogs')) {
      $('#rpaLogs').innerHTML = logs.length ? logs.map((l) => `<div>${esc(l)}</div>`).join('') : 'Hələ əməliyyat yoxdur.';
    }
    if (extRes.bgSync) renderBgSyncState(extRes.bgSync);
    if (extRes.recState) renderRecState(extRes.recState);
    if (portalSt?.open && companies.some((c) => c.isPendingVoen) && (!window.__pmPendingCompPollAt || Date.now() - window.__pmPendingCompPollAt > 3000)) {
      window.__pmPendingCompPollAt = Date.now();
      loadCompanies();
    }

    if (extRes.seq && extRes.seq !== lastExtSeq) {
      const isInitialPoll = lastExtSeq === 0;
      lastExtSeq = extRes.seq;
      if (extRes.lastError) {
        notice(extRes.lastError, 'err');
      } else if (extRes.lastExtract) {
        renderExtractResult._skipSwitch = isInitialPoll;
        try {
          await renderExtractResult(extRes.lastExtract);
        } finally {
          renderExtractResult._skipSwitch = false;
        }
      } else if (extRes.lastAnalysis) {
        await renderAnalysisSummary(extRes.lastAnalysis, isInitialPoll);
      } else if (extRes.lastInspect) {
        renderInspectResult(extRes.lastInspect);
      }
    }
  } catch (_) {}
}

function renderInspectResult(d) {
  lastInspectUrl = d.url || lastInspectUrl || '';
  const adv = $('#advancedSection');
  if (adv && !adv.open) adv.open = true;

  const tp = d.activeTaxpayer;
  const tpBadge = tp && (tp.name || tp.voen || tp.identifier)
    ? ` · <strong>Portal hesabı:</strong> ${esc(tp.name || '')} ${tp.voen || tp.identifier ? `(<code>${esc(tp.voen || tp.identifier)}</code>)` : ''}`
    : '';
  let html = `<p style="margin-top:0;"><strong>Açıq səhifə:</strong> ${esc(d.title || 'Portal səhifəsi')}${tpBadge}</p>`;
  const jsonRows = (d.recentJson || []).filter((j) => Number(j.rowCount || 0) > 0 && !/ssoauth|mygovid|oauth2|\/scopes\b/i.test(j.url || ''));

  if (d.tables?.length) {
    html += '<h3>Ekrandakı Cədvəllər</h3>';
    d.tables.forEach((t, idx) => {
      html += `<div class="card" style="margin-bottom:10px;">
        <div class="row" style="justify-content:space-between; align-items:center; margin-bottom:8px;">
          <div><strong>Cədvəl #${idx + 1}</strong> · <strong>${t.rowCount} sətir</strong> (digər səhifələr varsa avtomatik oxunacaq)</div>
          <button class="btn ok" type="button" data-quick-extract="${t.frameIndex || 0}|${esc(t.selector)}|${esc(d.portal || 'vergi')}">✓ Hamısını Oxu və Bazaya Yaz</button>
        </div>
        <div class="table-wrap"><table>
          <thead><tr>${t.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
          <tbody>${t.sampleRows.slice(0, 4).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>
      </div>`;
    });
  }

  if (jsonRows.length) {
    html += '<h3>Arxa Plandakı Portal Siyahıları</h3>';
    jsonRows.slice(0, 6).forEach((j, idx) => {
      const shortPath = String(j.url || '').split('?')[0].split('/').slice(-2).join('/') || 'siyahı';
      const keysPreview = (j.sampleKeys || []).slice(0, 6).join(', ');
      html += `<div class="card" style="margin-bottom:8px; padding:10px 12px;">
        <div class="row" style="justify-content:space-between; align-items:center;">
          <div>
            <strong>Portal Siyahısı #${idx + 1}</strong> · <strong>${j.rowCount} sətir</strong>
            <div style="font-size:11.5px; color:var(--muted);">Vaxt: ${esc(j.time)} · Bölmə: <code>${esc(shortPath)}</code>${keysPreview ? ` · Sütunlar: ${esc(keysPreview)}` : ''}</div>
          </div>
          <button class="btn ok" type="button" data-save-json="${esc(j.id)}">✓ Hamısını Bazaya Yaz</button>
        </div>
      </div>`;
    });
  } else if (!d.tables?.length) {
    html += '<div class="notice">Bu səhifədə siyahı və ya cədvəl tapılmadı. Portalda lazımi siyahını açıb yenidən «Açıq Səhifədəki Cədvəli Tap» düyməsini basın.</div>';
  }

  $('#inspectOutput').innerHTML = html;
}

document.addEventListener('DOMContentLoaded', async () => {
  $('#btnToggleNewModForm')?.addEventListener('click', () => {
    const f = $('#newModFormCard');
    if (!f) return;
    f.classList.toggle('hidden');
    if (!f.classList.contains('hidden') && $('#newModPortal') && $('#pilotPortal')) {
      $('#newModPortal').value = $('#pilotPortal').value;
    }
  });

  $('#btnCreateModule')?.addEventListener('click', async () => {
    try {
      const portal = $('#newModPortal')?.value || $('#pilotPortal')?.value || 'vergi';
      const title = ($('#newModTitle')?.value || '').trim();
      const icon = ($('#newModIcon')?.value || '📄').trim() || '📄';
      const supportsPeriod = Boolean($('#chkNewModPeriod')?.checked);
      if (!title) { notice('Modul / sənəd adını yazın.', 'err'); return; }
      const res = await api('/api/modules', {
        method: 'POST',
        body: JSON.stringify({ portal, title, icon, supportsPeriod }),
      });
      if ($('#newModTitle')) $('#newModTitle').value = '';
      $('#newModFormCard')?.classList.add('hidden');
      await loadModules();
      if ($('#pilotPortal')) $('#pilotPortal').value = portal;
      renderPilotModuleSelect(portal);
      if ($('#pilotModuleSelect') && res.module?.doc_type) $('#pilotModuleSelect').value = res.module.doc_type;
      await loadDashboard();
      notice(`Yeni modul əlavə olundu: ${res.module?.title || title}`, 'ok');
    } catch (e) { notice(e.message, 'err'); }
  });

  $('#btnStartRec')?.addEventListener('click', async () => {
    try {
      const portal = $('#pilotPortal')?.value || 'vergi';
      const docType = $('#pilotModuleSelect')?.value || DEFAULT_DOCTYPE_BY_PORTAL[portal] || '';
      const title = DOC_LABELS[docType] || docType;
      const cmd = { action: 'rec_start', portal, docType, title, url: PORTAL_DEFAULT_URLS[portal] };
      const ipcRes = window.pmDesktop?.triggerCommand
        ? await window.pmDesktop.triggerCommand(cmd).catch(() => null)
        : null;
      if (!ipcRes) await api('/api/ext/command', { method: 'POST', body: JSON.stringify(cmd) });
      notice('Yol öyrətmə rejimi başladıldı! Açılan portal pəncərəsində addımları klikləyin, sonra «✅ Tamamla» basın.', 'info');
    } catch (e) { notice(e.message, 'err'); }
  });

  $('#btnStopRec')?.addEventListener('click', async () => {
    try {
      const cmd = { action: 'rec_stop' };
      const ipcRes = window.pmDesktop?.triggerCommand
        ? await window.pmDesktop.triggerCommand(cmd).catch(() => null)
        : null;
      if (!ipcRes) await api('/api/ext/command', { method: 'POST', body: JSON.stringify(cmd) });
    } catch (e) { notice(e.message, 'err'); }
  });

  $('#btnCancelRec')?.addEventListener('click', async () => {
    try {
      const cmd = { action: 'rec_cancel' };
      const ipcRes = window.pmDesktop?.triggerCommand
        ? await window.pmDesktop.triggerCommand(cmd).catch(() => null)
        : null;
      if (!ipcRes) await api('/api/ext/command', { method: 'POST', body: JSON.stringify(cmd) });
      renderRecState({ active: false, readyToFinalize: false, steps: [] });
      notice('Yol öyrətmə ləğv edildi.', 'info');
    } catch (e) { notice(e.message, 'err'); }
  });

  $('#btnOpenRulesModal')?.addEventListener('click', () => {
    if (latestRecState?.steps?.length) openRecRulesModal(latestRecState, false);
  });

  $('#btnCloseHist')?.addEventListener('click', closeModal);
  $('#btnModalBack')?.addEventListener('click', closeModal);
  $('#histModal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeModal();
  });

  await loadAppInfo();
  await loadModules();
  await loadCompanies();
  await loadDashboard();
  await loadDocuments();
  await loadFlows();
  await loadBackups();
  await pollRpaStatus();

  setInterval(pollRpaStatus, 1800);

  const PORTAL_QUICK_TABS = {
    vergi: [
      ['vergi', '', 'Hamısı'],
      ['vergi', 'gelen_qaime', 'Gələn qaimələr'],
      ['vergi', 'geden_qaime', 'Göndərilən qaimələr'],
      ['vergi', 'vergi_evezlesen', 'Əvəzləşən'],
      ['vergi', 'edv_depozit', 'ƏDV depozit'],
      ['vergi', 'vergi_ohdelik', 'Öhdəliklər'],
    ],
    emas: [
      ['emas', '', 'Hamısı'],
      ['emas', 'emas_muqavile', 'Qüvvədə müqavilələr'],
      ['emas', 'emas_deyisiklik', 'Dəyişikliklər'],
      ['emas', 'emas_xitam', 'Xitam əmrləri'],
    ],
    isb: [
      ['isb', 'isb_isciler', 'İşçilərin siyahısı / Üzləşmə'],
      ['isb', 'isb_sigortalanmali', 'Sığortalanmalı'],
      ['isb', '', 'Hamısı'],
    ],
    gomruk: [
      ['gomruk', '', 'Hamısı'],
      ['gomruk', 'gomruk_beyanname', 'Bəyannamələr (YGB)'],
      ['gomruk', 'gomruk_idxal', 'İdxal'],
      ['gomruk', 'gomruk_ixrac', 'İxrac'],
      ['gomruk', 'gomruk_odenis', 'Rüsum & Ödənişlər'],
    ],
    '': [
      ['', '', 'Bütün portallar'],
      ['vergi', '', 'Vergi'],
      ['emas', '', 'ƏMAS'],
      ['isb', '', 'İSB'],
      ['gomruk', '', 'Gömrük'],
    ],
  };

  const renderDocsQuickTabs = (portal = '', docType = '') => {
    const wrap = $('#docsQuickTabs');
    if (!wrap) return;
    const base = PORTAL_QUICK_TABS[portal] || PORTAL_QUICK_TABS[''];
    const custom = customModulesList
      .filter((m) => !portal || m.portal === portal)
      .map((m) => [m.portal, m.doc_type, `${m.icon || '📄'} ${m.title}`]);
    const list = [...base, ...custom];
    wrap.innerHTML = list.map(([p, dt, label]) => {
      const active = p === portal && dt === docType;
      return `<button class="docs-quick-tab ${active ? 'active' : ''}" type="button" data-quick-doc-tab="${esc(p)}|${esc(dt)}">${esc(label)}</button>`;
    }).join('');
  };

  const findDocsNavBtn = (portal = '', docType = '') => {
    const exact = $$('.nav-item[data-tab="docs"]').find(
      (b) => (b.dataset.portal || '') === portal && (b.dataset.doctype || '') === docType
    );
    if (exact) return exact;
    if (portal) {
      const byPortal = $$('.nav-item[data-tab="docs"]').find(
        (b) => (b.dataset.portal || '') === portal && !(b.dataset.doctype || '')
      );
      if (byPortal) return byPortal;
    }
    return $$('.nav-item[data-tab="docs"]').find((b) => !(b.dataset.portal || '') && !(b.dataset.doctype || ''));
  };

  let activeTabName = 'companies';
  let activeDocsState = { portal: '', docType: '', title: '' };
  const navHistory = [];

  const currentNavSnapshot = () => (
    activeTabName === 'docs'
      ? { tab: 'docs', portal: activeDocsState.portal, docType: activeDocsState.docType, title: activeDocsState.title || 'Bütün sənədlər' }
      : { tab: activeTabName, portal: '', docType: '', title: TAB_TITLES[activeTabName] || 'PortalMonitor' }
  );

  const hasOpenOverlayOrDetails = () => Boolean(
    $('#histModal')?.classList.contains('open')
    || ($('#bgSyncLogsWrap') && !$('#bgSyncLogsWrap').classList.contains('hidden'))
    || $('#addCompanyBox')?.open
    || $('#advancedSection')?.open
    || $('#companiesWrap details.comp-creds-details[open]')
  );

  const syncBackBtnState = () => {
    const canBack = activeTabName !== 'companies' || navHistory.length > 0 || hasOpenOverlayOrDetails();
    const btn = $('#btnBackToHub');
    if (!btn) return;
    btn.classList.toggle('hidden', !canBack);
    if (navHistory.length > 0) {
      const prev = navHistory[navHistory.length - 1];
      btn.title = `Əvvəlki hissəyə qayıt: ${prev.title || TAB_TITLES[prev.tab] || 'Komanda Mərkəzi'} (ESC)`;
    } else {
      btn.title = 'Əvvəlki açılmış hissəyə qayıt / bağla (ESC)';
    }
  };
  window.__pmSyncBackBtn = syncBackBtnState;

  const switchTab = (tab, customBtn = null, customTitle = null, opts = {}) => {
    if (!opts.skipHistory) {
      const snap = currentNavSnapshot();
      if (snap.tab !== tab) {
        navHistory.push(snap);
        if (navHistory.length > 30) navHistory.shift();
      }
    }
    activeTabName = tab;
    if (tab !== 'docs') activeDocsState = { portal: '', docType: '', title: '' };
    const activeBtn = customBtn || $$('.nav-item').find((b) => b.dataset.tab === tab);
    $$('.nav-item').forEach((b) => b.classList.toggle('active', b === activeBtn));
    $$('.tab-panel').forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${tab}`));
    syncBackBtnState();
  };

  const openDocsView = async (portal = '', docType = '', customTitle = null, opts = {}) => {
    if (!opts.skipHistory) {
      const snap = currentNavSnapshot();
      const changed = snap.tab !== 'docs' || snap.portal !== (portal || '') || snap.docType !== (docType || '');
      if (changed) {
        navHistory.push(snap);
        if (navHistory.length > 30) navHistory.shift();
      }
    }
    if ($('#filterPortal')) $('#filterPortal').value = portal;
    if ($('#filterDocType')) $('#filterDocType').value = docType;
    const btn = findDocsNavBtn(portal, docType);
    const title = customTitle || btn?.dataset?.title || (docType ? DOC_LABELS[docType] : 'Bütün sənədlər');
    activeDocsState = { portal: portal || '', docType: docType || '', title };
    if ($('#docsWrap')) {
      $('#docsWrap').innerHTML = '<div style="padding:18px; text-align:center; color:var(--muted);">Sənədlər yüklənir...</div>';
    }
    renderDocsQuickTabs(portal, docType);
    switchTab('docs', btn, title, { skipHistory: true });
    await loadDocuments(portal, docType);
  };

  const goBackStep = async () => {
    if ($('#histModal')?.classList.contains('open')) {
      closeModal();
      return true;
    }
    const bgLogs = $('#bgSyncLogsWrap');
    if (bgLogs && !bgLogs.classList.contains('hidden')) {
      bgLogs.classList.add('hidden');
      syncBackBtnState();
      return true;
    }
    if (activeTabName === 'companies') {
      const addBox = $('#addCompanyBox');
      if (addBox?.open) {
        addBox.open = false;
        syncBackBtnState();
        return true;
      }
      const openCreds = $$('#companiesWrap details.comp-creds-details[open]');
      if (openCreds.length > 0) {
        openCreds[openCreds.length - 1].open = false;
        syncBackBtnState();
        return true;
      }
    }
    if (activeTabName === 'pilot' && $('#advancedSection')?.open) {
      $('#advancedSection').open = false;
      syncBackBtnState();
      return true;
    }
    while (navHistory.length > 0) {
      const prev = navHistory.pop();
      if (!prev) continue;
      const sameAsNow = prev.tab === activeTabName && (prev.tab !== 'docs' || (prev.portal === activeDocsState.portal && prev.docType === activeDocsState.docType));
      if (sameAsNow) continue;
      if (prev.tab === 'docs') {
        await openDocsView(prev.portal, prev.docType, prev.title, { skipHistory: true });
      } else {
        switchTab(prev.tab, null, prev.title, { skipHistory: true });
      }
      return true;
    }
    if (activeTabName !== 'companies') {
      switchTab('companies', null, null, { skipHistory: true });
      return true;
    }
    return false;
  };

  // Back step & Brand Home click
  $('#btnBackToHub')?.addEventListener('click', () => { goBackStep(); });
  $('#btnGoHomeBrand')?.addEventListener('click', () => {
    navHistory.length = 0;
    switchTab('companies', null, null, { skipHistory: true });
  });

  // Track opened <details> panels & ESC / Side-Back mouse button
  document.addEventListener('toggle', () => syncBackBtnState(), true);
  if ($('#histModal') && typeof MutationObserver !== 'undefined') {
    new MutationObserver(() => syncBackBtnState()).observe($('#histModal'), { attributes: true, attributeFilter: ['class'] });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.repeat || e.isComposing) return;
    goBackStep().then((handled) => {
      if (handled) e.preventDefault();
    });
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 3) {
      e.preventDefault();
      goBackStep();
    }
  });

  // Default 5-column side-by-side portal layout
  const hubGrid = $('#hubColumnsGrid');
  if (hubGrid) {
    hubGrid.classList.add('layout-columns');
    hubGrid.classList.remove('layout-bento');
  }

  // Theme switcher (Light / Dark)
  const applyTheme = (theme) => {
    const isDark = theme === 'dark';
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    if ($('#themeToggleIcon')) $('#themeToggleIcon').textContent = isDark ? '☀️' : '🌙';
    localStorage.setItem('pm_theme', isDark ? 'dark' : 'light');
  };
  applyTheme(localStorage.getItem('pm_theme') || 'light');
  $('#btnThemeToggle')?.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });

  // Toggle background sync log drawer
  $('#btnToggleBgLogs')?.addEventListener('click', () => {
    $('#bgSyncLogsWrap')?.classList.toggle('hidden');
    syncBackBtnState();
  });

  // Quick sub-tabs inside Docs focused view
  $('#docsQuickTabs')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-quick-doc-tab]');
    if (!btn) return;
    const [p, dt] = btn.dataset.quickDocTab.split('|');
    await openDocsView(p || '', dt || '');
  });

  const syncPortalContext = (portal, preferredDocType = null) => {
    const p = PORTAL_DEFAULT_URLS[portal] ? portal : 'vergi';
    if ($('#pilotPortal') && $('#pilotPortal').value !== p) $('#pilotPortal').value = p;
    if ($('#topbarPortalSelect') && $('#topbarPortalSelect').value !== p) $('#topbarPortalSelect').value = p;
    if ($('#newModPortal')) $('#newModPortal').value = p;
    if ($('#btnOpenNormalTab')) $('#btnOpenNormalTab').textContent = PORTAL_BTN_LABELS[p] || '🌐 Portalı Aç';
    renderPilotModuleSelect(p);
    const modSel = $('#pilotModuleSelect');
    if (modSel && preferredDocType && [...modSel.options].some((o) => o.value === preferredDocType)) {
      modSel.value = preferredDocType;
    }
    renderPilotFlowsList(p);
  };

  $$('.nav-item').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (btn.dataset.tab === 'docs') {
        const p = btn.dataset.portal || '';
        const dt = btn.dataset.doctype || '';
        if (p) syncPortalContext(p, dt && !['gelen_qaime', 'geden_qaime'].includes(dt) ? dt : null);
        await openDocsView(p, dt, btn.dataset.title || null);
      } else {
        switchTab(btn.dataset.tab, btn);
      }
    });
  });

  $('#btnViewAllFlows')?.addEventListener('click', () => switchTab('flows'));
  $('#kpiCardTotalDocs')?.addEventListener('click', () => openDocsView('', ''));
  $('#kpiCardLastAnalyze')?.addEventListener('click', () => switchTab('dashboard'));
  $('#kpiCardDbSize')?.addEventListener('click', () => switchTab('companies'));
  $('#kpiCardBackupCount')?.addEventListener('click', () => switchTab('backups'));

  const openDataDirAction = async () => {
    try { await api('/api/app/open-data-dir', { method: 'POST', body: '{}' }); } catch (e) { notice(e.message, 'err'); }
  };
  const openExtDirAction = async () => {
    try { await api('/api/app/open-extension-dir', { method: 'POST', body: '{}' }); } catch (e) { notice(e.message, 'err'); }
  };
  $('#btnSettingsOpenData')?.addEventListener('click', openDataDirAction);
  $('#btnSettingsOpenExt')?.addEventListener('click', openExtDirAction);
  $('#btnOpenExtSetup')?.addEventListener('click', openExtDirAction);

  if (window.pmDesktop) {
    window.pmDesktop.getUpdateState().then(renderUpdateState).catch(() => {});
    window.pmDesktop.onUpdateState(renderUpdateState);
  } else {
    if ($('#updateStatusText')) {
      $('#updateStatusText').textContent = 'Avtomatik yeniləmə Desktop App (.exe) içində aktivdir.';
    }
  }

  $('#btnCheckUpdates')?.addEventListener('click', async () => {
    if (!window.pmDesktop) {
      notice('Yeniləməni yoxlamaq üçün proqramı Desktop App (.exe) kimi açın.', 'info');
      return;
    }
    renderUpdateState(await window.pmDesktop.checkUpdates());
  });
  const doDownloadUpdate = async () => {
    if (window.pmDesktop) renderUpdateState(await window.pmDesktop.downloadUpdate());
  };
  const doInstallUpdate = async () => {
    if (window.pmDesktop) await window.pmDesktop.installUpdate();
  };
  $('#btnSettingsDownload')?.addEventListener('click', doDownloadUpdate);
  $('#btnBannerDownload')?.addEventListener('click', doDownloadUpdate);
  $('#btnSettingsRestart')?.addEventListener('click', doInstallUpdate);
  $('#btnBannerRestart')?.addEventListener('click', doInstallUpdate);
  $('#btnLocalSetupUpdate')?.addEventListener('click', async () => {
    if (!window.pmDesktop) {
      notice('Bu funksiya Desktop App (.exe) içində işləyir.', 'info');
      return;
    }
    await window.pmDesktop.installLocalSetup();
  });

  $('#companySelect').addEventListener('change', async (e) => {
    await persistActiveCompany(Number(e.target.value));
    resetAnalysis();
    await loadCompanies({ scrollActive: true, smoothScroll: true });
    await loadDashboard();
    await loadDocuments();
    await loadBackups();
  });

  const openSelectedPortal = async (explicitPortal = null) => {
    const portal = (typeof explicitPortal === 'string' && PORTAL_DEFAULT_URLS[explicitPortal])
      ? explicitPortal
      : ($('#topbarPortalSelect')?.value || $('#pilotPortal')?.value || 'vergi');
    syncPortalContext(portal);
    const url = (PORTAL_DEFAULT_URLS[portal] || PORTAL_DEFAULT_URLS.vergi).trim();
    if (!url) return;
    const pName = portal === 'emas' ? 'ƏMAS' : (portal === 'isb' ? 'İSB' : (portal === 'gomruk' ? 'Gömrük' : 'Vergi'));
    if (window.pmDesktop?.openPortal) {
      await window.pmDesktop.openPortal(url);
      notice(`${pName} portalı açıldı. Daxil olduqdan sonra səhifəni analiz edin.`, 'ok');
      pollRpaStatus();
      return;
    }
    try {
      await api('/api/app/open-chrome', { method: 'POST', body: JSON.stringify({ url }) });
      notice(`${pName} portalı açıldı. Daxil olduqdan sonra səhifəni analiz edin.`, 'ok');
    } catch (_) {
      window.open(url, '_blank');
      notice(`${pName} portalı yeni brauzer tabında açıldı.`, 'ok');
    }
  };

  $('#pilotPortal')?.addEventListener('change', (e) => {
    syncPortalContext(e.target.value);
    resetAnalysis();
  });
  $('#topbarPortalSelect')?.addEventListener('change', (e) => {
    syncPortalContext(e.target.value);
    resetAnalysis();
  });
  $('#selDocType')?.addEventListener('change', (e) => {
    syncPortalContext(portalFromDocType(e.target.value, 'vergi'), e.target.value);
  });

  $('#btnOpenNormalTab')?.addEventListener('click', () => openSelectedPortal());
  $('#btnOpenPortalInline')?.addEventListener('click', () => openSelectedPortal($('#pilotPortal')?.value));
  $('#btnSettingsOpenPortal')?.addEventListener('click', () => openSelectedPortal());
  syncPortalContext($('#pilotPortal')?.value || 'vergi');
  $('#btnClearPortalSession')?.addEventListener('click', async () => {
    if (!window.pmDesktop?.clearPortalSession) return;
    await window.pmDesktop.clearPortalSession();
    notice('Portal sessiyası təmizləndi — indi yeni ASAN İmza ilə daxil ola bilərsiniz.', 'ok');
  });

  const AZ_PERIOD_MONTHS = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'İyun', 'İyul', 'Avqust', 'Sentyabr', 'Oktyabr', 'Noyabr', 'Dekabr'];
  const populatePeriodSelects = () => {
    const curY = new Date().getFullYear();
    const years = [''];
    for (let y = curY + 1; y >= 2022; y--) years.push(String(y));
    const yHtml = years.map((y) => `<option value="${y}">${y || '— İl seçin —'}</option>`).join('');
    const mHtml = ['<option value="">Bütün il</option>', ...AZ_PERIOD_MONTHS.map((m, idx) => `<option value="${idx + 1}">${String(idx + 1).padStart(2, '0')} · ${m}</option>`)].join('');
    ['#syncPeriodYear', '#pilotPeriodYear'].forEach((s) => { if ($(s)) $(s).innerHTML = yHtml; });
    ['#syncPeriodMonth', '#pilotPeriodMonth'].forEach((s) => { if ($(s)) $(s).innerHTML = mHtml; });
  };
  populatePeriodSelects();

  const applyPeriodSelection = (yearVal, monthVal, dateFromVal = '', dateToVal = '') => {
    const yStr = String(yearVal || '');
    const mStr = yStr ? String(monthVal || '') : '';
    const dFrom = String(dateFromVal || '').trim().slice(0, 10);
    const dTo = String(dateToVal || '').trim().slice(0, 10);
    ['#syncPeriodYear', '#pilotPeriodYear'].forEach((s) => { if ($(s)) $(s).value = yStr; });
    ['#syncPeriodMonth', '#pilotPeriodMonth'].forEach((s) => {
      if (!$(s)) return;
      $(s).value = mStr;
      $(s).disabled = !yStr;
    });
    if ($('#syncDateFrom')) $('#syncDateFrom').value = dFrom;
    if ($('#syncDateTo')) $('#syncDateTo').value = dTo;
    const hasDates = Boolean(dFrom || dTo);
    $('#periodPickerPill')?.classList.toggle('has-custom-dates', hasDates);
    $('#btnClearSyncDates')?.classList.toggle('hidden', !hasDates);

    const per = buildPeriodObject(yStr, mStr, dFrom, dTo);
    try {
      localStorage.setItem('pm_sync_period_v1', JSON.stringify({ year: Number(yStr || 0), month: Number(mStr || 0), dateFrom: dFrom, dateTo: dTo }));
    } catch (_) {}
    if ($('#invDateFrom') && $('#invDateTo') && per && !per.invalid) {
      $('#invDateFrom').value = per.dateFrom || '';
      $('#invDateTo').value = per.dateTo || '';
    }
    const btnAll = $('#btnSyncAllCompanies');
    if (btnAll) {
      btnAll.textContent = (per && !per.invalid) ? `📥 Məlumatları Topla (${per.azLabel})` : '📥 Məlumatları Topla';
    }
  };
  try {
    const savedPer = JSON.parse(localStorage.getItem('pm_sync_period_v1') || '{}');
    applyPeriodSelection(savedPer.year || '', savedPer.month || '', savedPer.dateFrom || '', savedPer.dateTo || '');
  } catch (_) {
    applyPeriodSelection('', '', '', '');
  }
  const syncUiPeriodFromInputs = () => applyPeriodSelection(
    $('#syncPeriodYear')?.value,
    $('#syncPeriodMonth')?.value,
    $('#syncDateFrom')?.value,
    $('#syncDateTo')?.value
  );
  $('#syncPeriodYear')?.addEventListener('change', syncUiPeriodFromInputs);
  $('#syncPeriodMonth')?.addEventListener('change', syncUiPeriodFromInputs);
  $('#syncDateFrom')?.addEventListener('change', syncUiPeriodFromInputs);
  $('#syncDateTo')?.addEventListener('change', syncUiPeriodFromInputs);
  $('#btnClearSyncDates')?.addEventListener('click', () => {
    applyPeriodSelection($('#syncPeriodYear')?.value, $('#syncPeriodMonth')?.value, '', '');
  });
  $('#pilotPeriodYear')?.addEventListener('change', () => {
    applyPeriodSelection($('#pilotPeriodYear').value, $('#pilotPeriodMonth')?.value, $('#syncDateFrom')?.value, $('#syncDateTo')?.value);
    resetAnalysis();
  });
  $('#pilotPeriodMonth')?.addEventListener('change', () => {
    applyPeriodSelection($('#pilotPeriodYear')?.value, $('#pilotPeriodMonth').value, $('#syncDateFrom')?.value, $('#syncDateTo')?.value);
    resetAnalysis();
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
        notice(
          window.pmDesktop
            ? 'Daxili Portal Brauzeri hazırlanır, bir neçə saniyə sonra yenidən basın.'
            : 'Əvvəlcə Chrome Bağlayıcı (Extension) qoşulmalıdır.',
          'err'
        );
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
      const selPortal = $('#pilotPortal')?.value || 'vergi';
      const syncPeriod = getSelectedSyncPeriod();
      await api('/api/ext/command', {
        method: 'POST',
        body: JSON.stringify({
          action: 'analyze_invoices',
          companyId: activeCompanyId,
          portal: selPortal,
          docType: selPortal === 'vergi' ? $('#invDirSelect').value : ($('#selDocType')?.value || DEFAULT_DOCTYPE_BY_PORTAL[selPortal] || 'emas_auto'),
          dateFrom,
          dateTo,
          syncPeriod,
        }),
      });
      wakeExtension();
      notice(
        selPortal === 'emas'
          ? 'ƏMAS səhifəsi və sənəd siyahısı yoxlanılır...'
          : ($('#invDirSelect')?.value === 'vergi_evezlesen'
            ? `Vergi ƏDV Əvəzləşmə (Bəyannamələr → Əlavə dəyər vergisi) yoxlanılır${syncPeriod ? ` · ${syncPeriod.azLabel}` : ''}...`
            : 'Portal yoxlanılır və bazadakı son qaimə ilə müqayisə edilir...'),
        'info'
      );
    } catch (e) {
      const btn = $('#btnAnalyzeInvoices');
      if (btn) {
        btn.dataset.loading = '0';
        btn.disabled = false;
        const curP = $('#pilotPortal')?.value || 'vergi';
        btn.textContent = '1. Tanıt / Analiz et';
      }
      notice(e.message, 'err');
    }
  };

  const executeAnalyzedDownload = async () => {
    try {
      if (!extConnected) {
        notice(
          window.pmDesktop
            ? 'Daxili Portal Brauzeri hazırlanır, bir neçə saniyə sonra yenidən basın.'
            : 'Əvvəlcə Chrome Bağlayıcı (Extension) qoşulmalıdır.',
          'err'
        );
        return;
      }
      if (!currentPlan) {
        await triggerAnalyze();
        return;
      }
      if (currentPlan.mode === 'edv_evezlesme') {
        const syncPeriod = getSelectedSyncPeriod();
        await api('/api/ext/command', {
          method: 'POST',
          body: JSON.stringify({
            action: 'fetch_vergi_evezlesen',
            companyId: currentPlan.companyId || activeCompanyId,
            portal: 'vergi',
            docType: 'vergi_evezlesen',
            syncPeriod,
            dateFrom: $('#invDateFrom')?.value || null,
            dateTo: $('#invDateTo')?.value || null,
          }),
        });
        wakeExtension();
        notice('Əlavə 1 (Əvəzləşdirmə üçün elektron qaimələr) Excel-i endirilir...', 'info');
        await pollRpaStatus();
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
    const dir = $('#invDirSelect')?.value || '';
    const dt = (dir === 'gelen_qaime' || dir === 'geden_qaime' || dir === 'vergi_evezlesen') ? dir : '';
    const p = $('#pilotPortal')?.value || 'vergi';
    openDocsView(p, dt);
  });

  $('#pilotModuleSelect')?.addEventListener('change', () => {
    const p = $('#pilotPortal')?.value || 'vergi';
    renderPilotFlowsList?.(p);
  });

  const readCardCredsPayload = (cid) => {
    const phone = $(`[data-asan-phone="${cid}"]`)?.value ?? '';
    const uid = $(`[data-asan-uid="${cid}"]`)?.value ?? '';
    const portals = {
      vergi: $(`[data-sync-portal="${cid}:vergi"]`)?.checked !== false,
      emas: $(`[data-sync-portal="${cid}:emas"]`)?.checked !== false,
      isb: Boolean($(`[data-sync-portal="${cid}:isb"]`)?.checked),
      gomruk: Boolean($(`[data-sync-portal="${cid}:gomruk"]`)?.checked),
    };
    return { id: Number(cid), asanPhone: phone.trim(), asanUserId: uid.trim(), syncPortals: portals };
  };

  const startBgSync = async (companyIds, opts = {}) => {
    try {
      const showWindow = false;
      const freshLogin = Boolean(opts.freshLogin);
      const identifyOnly = Boolean(opts.identifyOnly);
      const rawPer = identifyOnly ? getSelectedSyncPeriod() : null;
      const syncPeriod = identifyOnly
        ? ((rawPer && !rawPer.invalid) ? rawPer : { mode: 'year', year: new Date().getFullYear(), azLabel: `${new Date().getFullYear()} (şirkət seçimi)` })
        : requireSyncPeriodSelection();
      if (!syncPeriod) return false;
      for (const cid of companyIds) {
        if ($(`[data-comp-card="${cid}"]`)) {
          await api('/api/companies', { method: 'PATCH', body: JSON.stringify(readCardCredsPayload(cid)) });
        }
      }
      if (companyIds.length === 1 && !opts.isDraftCreate) await persistActiveCompany(companyIds[0]);
      const hasIpcTrigger = Boolean(window.pmDesktop?.triggerCommand);
      const res = await api('/api/sync/start', {
        method: 'POST',
        body: JSON.stringify({
          companyIds,
          showWindow,
          freshLogin,
          identifyOnly,
          syncPeriod,
          dateFrom: syncPeriod.dateFrom || null,
          dateTo: syncPeriod.dateTo || null,
          requirePeriod: !identifyOnly,
          viaIpc: hasIpcTrigger,
        }),
      });
      if (hasIpcTrigger && res.command) {
        const ipcRes = await window.pmDesktop.triggerCommand(res.command).catch(() => null);
        if (!ipcRes || (!ipcRes.ok && !ipcRes.deduped)) {
          if (ipcRes?.busy) {
            notice(ipcRes.error || 'Başqa əməliyyat hələ davam edir.', 'err');
            return false;
          }
          await api('/api/ext/command', { method: 'POST', body: JSON.stringify(res.command) });
        }
      }
      renderBgSyncState(res.bgSync);
      await loadCompanies();
      notice(identifyOnly
        ? 'ASAN İmza ilə Vergi portalına daxil olunur — mövcud şirkət adları ekrana gətiriləcək...'
        : (freshLogin
          ? 'Portal pəncərəsi yenidən açılır və ASAN İmza ilə təmiz giriş başladıldı...'
          : 'Məlumatlar toplanır...'), 'info');
      return true;
    } catch (e) { notice(e.message, 'err'); return false; }
  };

  $('#btnSyncAllCompanies')?.addEventListener('click', () => {
    const ids = companies.map((c) => c.id);
    if (!ids.length) { notice('Əvvəlcə şirkət bazası əlavə edin.', 'err'); return; }
    startBgSync(ids);
  });
  $('#btnFreshRetrySync')?.addEventListener('click', () => {
    const targetId = activeCompanyId || companies[0]?.id;
    if (!targetId) { notice('Əvvəlcə şirkət bazası əlavə edin.', 'err'); return; }
    startBgSync([targetId], { freshLogin: true });
  });
  $('#btnShowBgWindow')?.addEventListener('click', async () => {
    const visRes = window.pmDesktop?.setPortalVisible ? await window.pmDesktop.setPortalVisible(true) : null;
    const res = await api('/api/sync/toggle-window', {
      method: 'POST',
      body: JSON.stringify({ visible: true, ...(typeof visRes?.visible === 'boolean' ? { actualVisible: visRes.visible } : {}) }),
    });
    renderBgSyncState(res.bgSync);
  });
  $('#btnToggleBgWindowInline')?.addEventListener('click', async () => {
    const currentlyShown = ($('#btnToggleBgWindowInline')?.textContent || '').includes('Gizlət');
    const nextVis = !currentlyShown;
    const visRes = window.pmDesktop?.setPortalVisible ? await window.pmDesktop.setPortalVisible(nextVis) : null;
    const res = await api('/api/sync/toggle-window', {
      method: 'POST',
      body: JSON.stringify({ visible: nextVis, ...(typeof visRes?.visible === 'boolean' ? { actualVisible: visRes.visible } : {}) }),
    });
    renderBgSyncState(res.bgSync);
  });
  $('#btnResumeBgSync')?.addEventListener('click', async () => {
    const res = await api('/api/sync/resume', { method: 'POST', body: '{}' });
    renderBgSyncState(res.bgSync);
  });
  $('#btnCloseBgSyncPick')?.addEventListener('click', async () => {
    try {
      const res = await api('/api/sync/stop', { method: 'POST', body: '{}' });
      renderBgSyncState(res.bgSync);
      await loadCompanies();
      notice('Şirkət seçimi ləğv edildi.', 'info');
    } catch (err) { notice(err.message, 'err'); }
  });
  $('#bgSyncPickFilter')?.addEventListener('input', () => renderBgPickListUi());
  $('#bgSyncPickList')?.addEventListener('change', (e) => {
    const chk = e.target.closest('[data-pick-multi-chk]');
    if (!chk) return;
    const v = chk.dataset.pickMultiChk || '';
    if (chk.checked) selectedPickVoens.add(v);
    else selectedPickVoens.delete(v);
    syncPickMultiSelectionUi();
  });
  $('#chkPickSelectAll')?.addEventListener('change', (e) => {
    const want = Boolean(e.target.checked);
    selectedPickVoens = new Set();
    if (want) {
      const existingVoens = new Set(companies.filter((c) => !c.isPendingVoen).map((c) => String(c.voen || '')));
      for (const ch of lastBgPickChoices || []) {
        const v = String(ch.voen || '');
        if (ch.allowed !== false && v && (lastBgPickMode !== 'pick_only' || !existingVoens.has(v))) {
          selectedPickVoens.add(v);
        }
      }
    }
    renderBgPickListUi();
  });
  $('#btnPickCreateSelected')?.addEventListener('click', async () => {
    const picked = (lastBgPickChoices || []).filter((ch) => ch.allowed !== false && selectedPickVoens.has(String(ch.voen || '')));
    if (!picked.length) {
      notice('Ən azı 1 şirkət işarələyin.', 'err');
      return;
    }
    const primary = picked[0];
    const extras = picked.slice(1).map((x) => ({ voen: String(x.voen || ''), name: String(x.name || '') }));
    const btn = $('#btnPickCreateSelected');
    try {
      if (btn) btn.disabled = true;
      const res = await api('/api/sync/pick-company', {
        method: 'POST',
        body: JSON.stringify({
          voen: String(primary.voen || ''),
          name: String(primary.name || ''),
          portal: lastBgPickPortal || 'vergi',
          mode: 'pick_only',
          extraChoices: extras,
        }),
      });
      renderBgSyncState(res.bgSync);
      notice(picked.length > 1
        ? `${picked.length} şirkət seçildi — bazalar yaradılır...`
        : `Şirkət seçildi: ${primary.name || primary.voen} (${primary.voen}) — bazaya yazılır...`, 'info');
    } catch (err) {
      if (btn) btn.disabled = false;
      notice(err.message, 'err');
    }
  });
  $('#bgSyncPickList')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-pick-comp-choice]');
    if (!btn || btn.disabled) return;
    const voen = btn.dataset.pickCompChoice || '';
    const name = btn.dataset.pickName || '';
    const mode = btn.dataset.pickMode === 'pick_only' ? 'pick_only' : 'pick_and_sync';
    try {
      btn.disabled = true;
      const res = await api('/api/sync/pick-company', {
        method: 'POST',
        body: JSON.stringify({ voen, name, portal: lastBgPickPortal || 'vergi', mode }),
      });
      renderBgSyncState(res.bgSync);
      notice(mode === 'pick_only'
        ? `Şirkət seçildi: ${name || voen} (${voen}) — bazaya yazılır...`
        : `Şirkət seçildi: ${name || voen} (${voen}) — yeniləmə davam edir...`, 'info');
    } catch (err) {
      btn.disabled = false;
      notice(err.message, 'err');
    }
  });
  $('#btnBgSyncPickManual')?.addEventListener('click', async () => {
    const raw = $('#bgSyncManualVoen')?.value || '';
    const cleanVoen = raw.replace(/\D/g, '').trim();
    if (cleanVoen.length !== 10) {
      notice('10 rəqəmli VÖEN daxil edin.', 'err');
      return;
    }
    const mode = lastBgPickMode === 'pick_only' ? 'pick_only' : 'pick_and_sync';
    try {
      const res = await api('/api/sync/pick-company', {
        method: 'POST',
        body: JSON.stringify({ voen: cleanVoen, name: '', portal: lastBgPickPortal || 'vergi', mode }),
      });
      if ($('#bgSyncManualVoen')) $('#bgSyncManualVoen').value = '';
      renderBgSyncState(res.bgSync);
      notice(mode === 'pick_only'
        ? `VÖEN ${cleanVoen} seçildi — baza yaradılır...`
        : `VÖEN ${cleanVoen} seçildi — məlumatlar toplanır...`, 'info');
    } catch (err) {
      notice(err.message, 'err');
    }
  });
  $('#btnStopBgSync')?.addEventListener('click', async () => {
    const res = await api('/api/sync/stop', { method: 'POST', body: '{}' });
    renderBgSyncState(res.bgSync);
  });

  $('#btnAddCompany').addEventListener('click', async () => {
    try {
      const rawName = ($('#newCompName')?.value || '').trim();
      const rawVoen = ($('#newCompVoen')?.value || '').trim();
      const rawPhone = ($('#newCompPhone')?.value || '').trim();
      const rawUid = ($('#newCompAsanId')?.value || '').trim();
      const isDesktopAutoMode = Boolean(window.pmDesktop?.triggerCommand && !window.__PM_SKIP_AUTO_IDENTIFY);
      const hasAsanCreds = Boolean(rawPhone && rawUid);
      const willAutoSync = Boolean(isDesktopAutoMode && hasAsanCreds && !rawVoen);
      if (willAutoSync) {
        if (rawPhone.replace(/\D/g, '').length < 9) {
          notice('ASAN İmza mobil nömrəsi ən azı 9 rəqəmdən ibarət olmalıdır.', 'err');
          return;
        }
      }
      if (!rawVoen && rawPhone && !rawUid) {
        notice('ASAN İstifadəçi İD daxil edin.', 'err');
        return;
      }
      const syncPortals = {
        vergi: $('#newCompPortalVergi') ? Boolean($('#newCompPortalVergi').checked) : true,
        emas: $('#newCompPortalEmas') ? Boolean($('#newCompPortalEmas').checked) : true,
        isb: Boolean($('#newCompPortalIsb')?.checked),
        gomruk: Boolean($('#newCompPortalGomruk')?.checked),
      };
      const useDraft = Boolean(willAutoSync);
      const res = await api('/api/companies', {
        method: 'POST',
        body: JSON.stringify({
          name: rawName,
          voen: rawVoen,
          asanPhone: rawPhone,
          asanUserId: rawUid,
          syncPortals,
          draft: useDraft,
        }),
      });
      $('#newCompName').value = '';
      $('#newCompVoen').value = '';
      if ($('#newCompPhone')) $('#newCompPhone').value = '';
      if ($('#newCompAsanId')) $('#newCompAsanId').value = '';
      if ($('#newCompPortalVergi')) $('#newCompPortalVergi').checked = true;
      if ($('#newCompPortalEmas')) $('#newCompPortalEmas').checked = true;
      if ($('#newCompPortalIsb')) $('#newCompPortalIsb').checked = false;
      if ($('#newCompPortalGomruk')) $('#newCompPortalGomruk').checked = false;
      $$('#newCompPortalsRow .portal-chk-chip').forEach((chip) => {
        const inp = chip.querySelector('input[type="checkbox"]');
        chip.classList.toggle('is-on', Boolean(inp?.checked));
      });
      if ($('#addCompanyBox')) $('#addCompanyBox').open = false;

      if (useDraft && res.company?.id) {
        notice('ASAN İmza ilə portala daxil olunur — Vergidəki şirkət adları ekrana gətiriləcək...', 'info');
        const started = await startBgSync([res.company.id], { freshLogin: true, identifyOnly: true, isDraftCreate: true });
        if (!started) {
          await api(`/api/companies?id=${res.company.id}&draftOnly=1&keepBackup=0`, { method: 'DELETE' }).catch(() => {});
        }
        return;
      }

      if (res.company?.id) {
        await persistActiveCompany(res.company.id);
      }
      await loadCompanies({ scrollActive: true, smoothScroll: true });
      await loadDashboard();
      await loadDocuments();
      await loadBackups();
      notice(
        res.company?.isPendingVoen
          ? `Müvəqqəti baza yaradıldı (${res.company.name}). İndi «📥 Məlumatı Topla» basaraq şirkəti seçib yükləyin.`
          : `Yeni şirkət bazası yaradıldı: ${res.company?.db_dir || ''}`,
        'ok'
      );
    } catch (e) { notice(e.message, 'err'); }
  });

  if ($('#lblInvDateFrom')) {
    $('#lblInvDateFrom').textContent = `Başlanğıc tarix (boş = 01.01.${new Date().getFullYear()})`;
  }

  $('#btnRefreshDocs').addEventListener('click', () => loadDocuments());
  $('#filterDocSearch')?.addEventListener('input', () => updateDocsTbodyAndTotals());
  $$('[data-doc-view-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.dataset.docViewMode === 'full' ? 'full' : 'compact';
      if (invoiceViewMode === nextMode) return;
      invoiceViewMode = nextMode;
      localStorage.setItem('pm_invoice_view_mode', nextMode);
      renderDocumentsTable();
    });
  });
  $('#docsWrap')?.addEventListener('input', (e) => {
    const inp = e.target.closest('[data-col-filter]');
    if (!inp) return;
    if (isFullInvoiceViewActive()) fullColFilters[inp.dataset.colFilter] = inp.value;
    else colFilters[inp.dataset.colFilter] = inp.value;
    updateDocsTbodyAndTotals();
  });
  $('#filterDocPeriod')?.addEventListener('change', (e) => {
    const val = e.target.value || '';
    colFilters.docPeriod = val;
    fullColFilters.docPeriod = val;
    const colSel = $('#docsWrap select[data-col-filter="docPeriod"]');
    if (colSel) colSel.value = val;
    updateDocsTbodyAndTotals();
  });
  $('#docsWrap')?.addEventListener('change', (e) => {
    const sel = e.target.closest('select[data-col-filter]');
    if (!sel) return;
    if (sel.dataset.colFilter === 'docPeriod') {
      colFilters.docPeriod = sel.value || '';
      fullColFilters.docPeriod = sel.value || '';
      if ($('#filterDocPeriod')) $('#filterDocPeriod').value = sel.value || '';
    } else if (isFullInvoiceViewActive()) {
      fullColFilters[sel.dataset.colFilter] = sel.value;
    } else {
      colFilters[sel.dataset.colFilter] = sel.value;
    }
    updateDocsTbodyAndTotals();
  });
  $('#docsWrap')?.addEventListener('click', (e) => {
    if (e.target.closest('#btnClearColFilters')) {
      colFilters = { portal: '', docType: '', docNo: '', date: '', docPeriod: '', counterparty: '', amount: '', status: '', isbUninsuredNote: '', evezOffsetAmount: '', evezOffsetStatus: '' };
      fullColFilters = createEmptyFullColFilters();
      if ($('#filterDocSearch')) $('#filterDocSearch').value = '';
      if ($('#filterDocPeriod')) $('#filterDocPeriod').value = '';
      renderDocumentsTable();
    }
  });
  $('#docsWrap')?.addEventListener('dblclick', (e) => {
    if (e.target.closest('button, input, select, a')) return;
    const row = e.target.closest('tr[data-invoice-row-id]');
    const viewBtn = row?.querySelector('[data-view-invoice]');
    if (viewBtn) viewBtn.click();
  });
  $('#docsTotalsStrip')?.addEventListener('change', (e) => {
    if (e.target.id === 'chkHideOldExcluded') {
      hideOldExcludedDocs = Boolean(e.target.checked);
      updateDocsTbodyAndTotals();
    }
  });
  $('#filterPortal').addEventListener('change', async () => {
    const nextPortal = $('#filterPortal').value;
    const curDt = $('#filterDocType')?.value || '';
    const compatDt = !nextPortal || !curDt || portalFromDocType(curDt, nextPortal) === nextPortal ? curDt : '';
    if ($('#filterDocType') && compatDt !== curDt) $('#filterDocType').value = compatDt;
    await openDocsView(nextPortal, compatDt);
  });
  $('#filterDocType')?.addEventListener('change', async () => {
    await openDocsView($('#filterPortal')?.value || '', $('#filterDocType').value);
  });
  $('#btnPrintDocsList')?.addEventListener('click', () => {
    const items = getFilteredDocItems();
    const heading = $('#docsHeading')?.textContent || 'Sənədlər Siyahısı';
    triggerHtmlPrint(buildPrintableDocsListHtml(items, heading, false, { fullInvoiceMode: isFullInvoiceViewActive() }), `senedler_siyahi_${activeCompanyId}`);
  });
  $('#btnPdfDocsList')?.addEventListener('click', () => {
    const items = getFilteredDocItems();
    const heading = $('#docsHeading')?.textContent || 'Sənədlər Siyahısı';
    triggerHtmlPrint(buildPrintableDocsListHtml(items, heading, true, { fullInvoiceMode: isFullInvoiceViewActive() }), `senedler_pdf_${activeCompanyId}`);
  });
  $('#btnExportDocsCsv').addEventListener('click', async () => {
    const portal = $('#filterPortal').value;
    const docType = $('#filterDocType')?.value || '';
    const items = getFilteredDocItems();
    if (hasActiveColumnFilters() || (isFullInvoiceViewActive() && items.length !== loadedDocsCache.length)) {
      const docIds = items.map((x) => x.doc.id).filter(Boolean);
      if (!docIds.length) { notice('İxrac ediləcək sənəd tapılmadı.', 'info'); return; }
      try {
        const res = await fetch('/api/documents/export-excel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ companyId: activeCompanyId, docIds, portal, docType, viewMode: invoiceViewMode }),
        });
        if (!res.ok) throw new Error('Excel ixracı zamanı xəta baş verdi.');
        const blob = await res.blob();
        const cd = res.headers.get('Content-Disposition') || '';
        const fnMatch = cd.match(/filename="([^"]+)"/i);
        const fname = fnMatch ? fnMatch[1] : `qaimeler_filtr_${activeCompanyId}.xlsx`;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = fname;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      } catch (e) {
        notice(e.message, 'err');
      }
      return;
    }
    let url = `/api/documents/export-excel?companyId=${activeCompanyId}&viewMode=${encodeURIComponent(invoiceViewMode)}`;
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

    const switchCard = !e.target.closest('button, a, input, select, label, summary, .portal-chk-bar, .comp-creds-details')
      ? e.target.closest('.comp-v3-card[data-comp-card]')
      : null;
    if (switchCard) {
      const cid = Number(switchCard.dataset.compCard);
      if (cid && cid !== activeCompanyId) {
        await persistActiveCompany(cid);
        resetAnalysis();
        await loadCompanies({ scrollActive: true, smoothScroll: true });
        await loadDashboard();
        await loadDocuments();
        await loadBackups();
        const comp = companies.find((c) => c.id === cid);
        const compDesc = comp ? (comp.isPendingVoen ? comp.name : `${comp.name} (${comp.voen})`) : '';
        notice(`Aktiv baza seçildi: ${compDesc}`, 'ok');
      }
      return;
    }

    const restoreBtn = e.target.closest('[data-restore-backup]');
    if (restoreBtn) {
      const fname = restoreBtn.dataset.restoreBackup;
      openModal({
        title: 'Ehtiyat Nüsxədən Bərpa',
        html: `
          <div class="card" style="background:#FFF8E6; border-color:#E6C980;">
            <div><strong>Fayl:</strong> <code>${esc(fname)}</code></div>
            <div style="margin-top:6px;">Bərpa başlamazdan əvvəl cari vəziyyətdən ümumi backup qovluğuna avtomatik təhlükəsizlik nüsxəsi saxlanılacaq.</div>
          </div>
          <div class="row" style="justify-content:flex-end;">
            <button id="btnCancelRestore" class="btn" type="button">Ləğv et</button>
            <button id="btnConfirmRestore" class="btn primary" data-fname="${esc(fname)}" type="button">Bərpanı təsdiqlə</button>
          </div>
        `,
      });
      return;
    }
    if (e.target.closest('#btnCancelRestore')) {
      $('#histModal')?.classList.remove('open');
      return;
    }
    const confirmRestoreBtn = e.target.closest('#btnConfirmRestore');
    if (confirmRestoreBtn) {
      try {
        const res = await api('/api/backups/restore', {
          method: 'POST',
          body: JSON.stringify({ companyId: activeCompanyId, fileName: confirmRestoreBtn.dataset.fname }),
        });
        $('#histModal')?.classList.remove('open');
        await loadCompanies();
        await loadDashboard();
        await loadDocuments();
        await loadBackups();
        notice(`Baza bərpa edildi: ${res.fileName}`, 'ok');
      } catch (err) { notice(err.message, 'err'); }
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
            <div style="margin-top:4px;"><strong>Baza və Sənəd Qovluğu:</strong> <code>${esc(comp.db_dir)}</code></div>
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
      const [fi, sel, portalHint, suggestDt] = quickExtractBtn.dataset.quickExtract.split('|');
      let docType = suggestDt || $('#selDocType')?.value || 'vergi_evezlesen';
      if (suggestDt && $('#selDocType')) $('#selDocType').value = suggestDt;
      if (portalHint && portalFromDocType(docType, portalHint) !== portalHint) {
        docType = DEFAULT_DOCTYPE_BY_PORTAL[portalHint] || docType;
        if ($('#selDocType')) $('#selDocType').value = docType;
      }
      const portal = portalFromDocType(docType, portalHint || $('#pilotPortal')?.value || 'vergi');
      try {
        await api('/api/ext/command', {
          method: 'POST',
          body: JSON.stringify({
            action: 'extract',
            companyId: activeCompanyId,
            portal,
            docType,
            frameIndex: Number(fi || 0),
            selector: sel,
            maxPages: 50,
            autoPaginate: true,
            saveToDb: true,
          }),
        });
        api('/api/flows', {
          method: 'POST',
          body: JSON.stringify({
            portal,
            doc_type: docType,
            title: DOC_LABELS[docType] || docType,
            steps: { mode: 'dom-table', frameIndex: Number(fi || 0), selector: sel, url: lastInspectUrl },
          }),
        }).then(() => loadFlows()).catch(() => {});
        wakeExtension();
        notice(`«${DOC_LABELS[docType] || docType}» bütün səhifələr üzrə oxunur və bazaya yazılır...`, 'info');
      } catch (err) { notice(err.message, 'err'); }
      return;
    }

    const saveJsonBtn = e.target.closest('[data-save-json]');
    if (saveJsonBtn) {
      const docType = $('#selDocType')?.value || 'vergi_evezlesen';
      const portal = portalFromDocType(docType, $('#pilotPortal')?.value || 'vergi');
      try {
        const res = await api('/api/rpa/save-json', {
          method: 'POST',
          body: JSON.stringify({
            companyId: activeCompanyId,
            portal,
            docType,
            captureId: saveJsonBtn.dataset.saveJson,
          }),
        });
        api('/api/flows', {
          method: 'POST',
          body: JSON.stringify({
            portal,
            doc_type: docType,
            title: DOC_LABELS[docType] || docType,
            steps: { mode: 'json-capture' },
          }),
        }).then(() => loadFlows()).catch(() => {});
        notice(`«${DOC_LABELS[docType] || docType}» bazaya yazıldı: ${res.data.stats.new_count} yeni, ${res.data.stats.updated_count} yeniləndi.`, 'ok');
        await loadDashboard();
        await loadDocuments();
        await loadBackups();
      } catch (err) { notice(err.message, 'err'); }
      return;
    }

    const emptyOpenBtn = e.target.closest('[data-empty-open-portal]');
    if (emptyOpenBtn) {
      const [portal, dt] = emptyOpenBtn.dataset.emptyOpenPortal.split('|');
      syncPortalContext(portal || 'vergi', dt || null);
      switchTab('companies');
      notice('Bu bölməyə məlumat yükləmək üçün dövr seçib «📥 Məlumatı Topla» düyməsini sıxın.', 'info');
      return;
    }

    const backTrigger = e.target.closest('[data-go-back]');
    if (backTrigger) {
      await goBackStep();
      return;
    }

    const closeDetBtn = e.target.closest('[data-close-details]');
    if (closeDetBtn) {
      const targetDet = document.getElementById(closeDetBtn.dataset.closeDetails || '');
      if (targetDet) targetDet.open = false;
      syncBackBtnState();
      return;
    }

    const closeCredDetBtn = e.target.closest('[data-close-cred-details]');
    if (closeCredDetBtn) {
      const credDet = closeCredDetBtn.closest('details');
      if (credDet) credDet.open = false;
      syncBackBtnState();
      return;
    }

    const toggleUidBtn = e.target.closest('[data-toggle-uid]');
    if (toggleUidBtn) {
      const inp = $(`[data-asan-uid="${toggleUidBtn.dataset.toggleUid}"]`);
      if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
      return;
    }

    const saveCredsBtn = e.target.closest('[data-save-creds]');
    if (saveCredsBtn) {
      try {
        await api('/api/companies', { method: 'PATCH', body: JSON.stringify(readCardCredsPayload(saveCredsBtn.dataset.saveCreds)) });
        await loadCompanies();
        notice('ASAN İmza məlumatları və portallar yadda saxlanıldı.', 'ok');
      } catch (err) { notice(err.message, 'err'); }
      return;
    }

    const syncCompBtn = e.target.closest('[data-sync-comp]');
    if (syncCompBtn) {
      await startBgSync([Number(syncCompBtn.dataset.syncComp)]);
      return;
    }

    const emasTabBtn = e.target.closest('[data-emas-tab]');
    if (emasTabBtn) {
      const tgt = emasTabBtn.dataset.emasTab;
      $$('[data-emas-tab]').forEach((b) => b.classList.toggle('active', b === emasTabBtn));
      $$('[data-emas-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.emasPane !== tgt));
      return;
    }

    const viewEmasBtn = e.target.closest('[data-view-emas]');
    if (viewEmasBtn) {
      const doc = loadedDocsCache.find((x) => String(x.id) === viewEmasBtn.dataset.viewEmas);
      if (doc) {
        let pld = {};
        try { pld = JSON.parse(doc.payload_json || '{}'); } catch (_) {}
        const f = getEmasViewFields(doc, pld);
        const mkRows = (pairs) => pairs.filter(([, v]) => v !== '' && v != null).map(([l, v]) => `<tr><th style="width:36%;background:#F4F8FD;">${esc(l)}</th><td>${esc(v)}</td></tr>`).join('');
        const extraKeys = Object.entries(f.summary || {}).filter(
          ([k, v]) => v != null && typeof v !== 'object' && String(v).trim() !== ''
            && !/^(oid|doc_oid|docOid|doc_type|rawDocType|entity|fullEmas|summary|docMain|editForm|person|contractInfo|lookupLabels|docHtml|docText|attachments)$/i.test(k)
        );
        const termEntries = extractEmasTermPairs(f.rawEditForm);
        const sheetHtml = buildEmasContractSheetHtml(doc, pld, f);

        const html = `
          <div class="card" style="background:#F4F8FD;">
            <div class="row" style="justify-content:space-between;">
              <div><strong>Kateqoriya:</strong> ${esc(DOC_LABELS[doc.doc_type] || doc.doc_type)}</div>
              <div><strong>Tarix:</strong> ${esc(fmtAzDate(doc.doc_date))}</div>
            </div>
            <div class="row" style="justify-content:space-between; margin-top:6px;">
              <div><strong>İşçi:</strong> ${esc(f.fullName || '—')} ${f.pin ? `(FİN: <code>${esc(f.pin)}</code>)` : ''}</div>
              <div><strong>Status:</strong> ${esc(fmtStatus(doc.status))}</div>
            </div>
            ${f.employer ? `<div style="margin-top:6px;"><strong>İşəgötürən:</strong> ${esc(f.employer)} ${f.employerTin ? `(VÖEN: <code>${esc(f.employerTin)}</code>)` : ''}</div>` : ''}
            ${f.salary || f.position ? `<div style="margin-top:6px; font-weight:700; color:#0B2E59;">Vəzifə: ${esc(f.position || '—')} · Aylıq əmək haqqı: ${esc(f.salary || '—')} ${esc(f.currency)}</div>` : ''}
          </div>
          ${!pld.fullEmas ? '<div class="notice">Bu qeyd köhnə qısa oxumadandır. Tam içərisini və müqavilə sənədini gətirmək üçün ƏMAS-da «Yenilə» basın.</div>' : ''}
          <div class="modal-subtabs">
            <button class="modal-subtab-btn active" type="button" data-emas-tab="doc">📄 Sənəd (Müqavilə Mətni)</button>
            <button class="modal-subtab-btn" type="button" data-emas-tab="details">👤 Əməkdaş &amp; Əmək Müqaviləsi</button>
            <button class="modal-subtab-btn" type="button" data-emas-tab="extra">📎 Bütün Sahələr (${termEntries.length + extraKeys.length + f.attachments.length})</button>
          </div>
          <div data-emas-pane="doc">${sheetHtml}</div>
          <div data-emas-pane="details" class="hidden">
          <div class="table-wrap"><table><tbody>
            ${mkRows([
              ['Şəxsiyyət vəsiqəsi', f.docNum], ['Doğum tarixi', f.birthDate], ['Vətəndaşlıq', f.citizenship], ['SSN', f.ssn], ['Ünvan', f.address], ['Təhsil səviyyəsi', f.educationLabel],
              ['Struktur bölmə', f.dept], ['Məşğulluq təsnifatı', f.employmentClassification], ['İqtisadi fəaliyyət', f.economicActivity], ['İş yeri növü', f.workplaceType],
              ['Müqavilə şablonu', f.contractTemplateType], ['Müqavilə müddəti', f.periodType], ['Sınaq müddəti', f.trialDur], ['İş rejimi', f.workMode], ['İş şəraiti', f.workConditions],
              ['Mükafat məbləği', f.rewardAmount !== '' ? `${f.rewardAmount} manat` : ''], ['Əməkhaqqı ödənilmə günü', f.wagePayDay], ['Əlverişsiz şərait əlavəsi', f.badCondPay !== '' ? `${f.badCondPay} manat` : ''],
              ['Əsas müqavilə başlama', f.mainBeginDate], ['Bağlanma tarixi', f.beginDate], ['İşə başlama tarixi', f.empStartDate], ['Bitmə tarixi', f.endDate],
              ['Ümumi məzuniyyət', f.vacGen], ['Əlavə məzuniyyət', f.vacAdd], ['Xitam tarixi', f.termDate], ['Xitam əsası', f.termReason],
              ['Əmək funksiyası', f.labourFunction], ['Ödəniş şərtləri', f.paymentOtherCond], ['Qida əlavələri', f.foodSupplements], ['Mühafizə vasitələri', f.protectionTools],
            ])}
          </tbody></table></div>
          ${f.addItems.length ? `<h4>Əlavə Maddələr / Şərtlər</h4><table><thead><tr><th>Maddə</th><th>Məzmun</th></tr></thead><tbody>${f.addItems.map((a) => `<tr><td>${esc(a.item || '—')}</td><td>${esc(a.value || '')}</td></tr>`).join('')}</tbody></table>` : ''}
          ${f.edList.length ? `<h4>Təhsil</h4><table><thead><tr><th>Müəssisə</th><th>İxtisas</th><th>Diplom</th></tr></thead><tbody>${f.edList.map((ed) => `<tr><td>${esc(ed.university || '')}</td><td>${esc(ed.qualification || '')}</td><td>${esc([ed.diplomaSeries, ed.diplomaNumber].filter(Boolean).join(' · '))}</td></tr>`).join('')}</tbody></table>` : ''}
          </div>
          <div data-emas-pane="extra" class="hidden">
            ${f.attachments.length ? `<h4>Qoşma Fayllar</h4><ul>${f.attachments.map((at) => `<li>${esc(at.fileName || at.name || at.fileOid || JSON.stringify(at))}</li>`).join('')}</ul>` : ''}
            ${termEntries.length ? `<h4>Əmək Müqaviləsi / Xitam Texniki Sahələri</h4><table><tbody>${termEntries.map(([k, v]) => `<tr><th style="width:36%;background:#F4F8FD;">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>` : ''}
            ${extraKeys.length ? `<h4>Siyahı Məlumatları</h4><table><tbody>${extraKeys.map(([k, v]) => `<tr><th style="width:36%;background:#F4F8FD;">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>` : ''}
          </div>
        `;
        openModal({
          title: `${DOC_LABELS[doc.doc_type] || 'ƏMAS Sənədi'} · ${doc.doc_no || ''}`,
          html,
          invoiceDoc: doc,
        });
      }
      return;
    }

    const viewDocBtn = e.target.closest('[data-view-doc]');
    if (viewDocBtn) {
      const doc = loadedDocsCache.find((x) => String(x.id) === viewDocBtn.dataset.viewDoc);
      if (doc) {
        let pld = {};
        try { pld = JSON.parse(doc.payload_json || '{}'); } catch (_) {}
        const meta = getGenericDocMeta(doc, pld);
        const detHtml = meta.flatPairs.length
          ? `<div class="table-wrap"><table><tbody>${meta.flatPairs.map(([k, v]) => `<tr><th style="width:36%;background:#F4F8FD;">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table></div>`
          : '<div class="notice">Bu sənəd üçün əlavə sahə qeydə alınmayıb.</div>';
        const html = `
          <div class="card" style="background:#F4F8FD;">
            <div class="row" style="justify-content:space-between;">
              <div><strong>Kateqoriya:</strong> ${esc(DOC_LABELS[doc.doc_type] || doc.doc_type)}</div>
              <div><strong>Tarix:</strong> ${esc(fmtAzDate(doc.doc_date))}</div>
            </div>
            <div class="row" style="justify-content:space-between; margin-top:6px;">
              <div><strong>Qarşı tərəf:</strong> ${esc(getDocCounterpartyDisplay(doc, pld) || '—')}</div>
              <div><strong>Status:</strong> ${esc(fmtStatus(doc.status))}</div>
            </div>
            ${meta.numAmount !== null ? `<div style="margin-top:6px; font-weight:700; color:#0B2E59;">Müəyyən edilən məbləğ: ${meta.numAmount.toFixed(2)} ₼</div>` : ''}
          </div>
          ${detHtml}
        `;
        openModal({
          title: `${DOC_LABELS[doc.doc_type] || doc.doc_type || 'Sənəd'} · ${doc.doc_no || `#${doc.id}`}`,
          html,
          invoiceDoc: doc,
        });
      }
      return;
    }

    const delDocBtn = e.target.closest('[data-del-doc]');
    if (delDocBtn) {
      const docId = Number(delDocBtn.dataset.delDoc);
      try {
        await api(`/api/documents?companyId=${activeCompanyId}&id=${docId}`, { method: 'DELETE' });
        await loadCompanies();
        await loadDashboard();
        await loadDocuments();
        notice('Sənəd seçilmiş bazadan silindi.', 'ok');
      } catch (err) { notice(err.message, 'err'); }
      return;
    }

    const kpi = e.target.closest('[data-open-docs]');
    if (kpi) {
      const [portal, docType] = kpi.dataset.openDocs.split('|');
      await openDocsView(portal || '', docType || '');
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
        const notes = [pld.invoiceComment, pld.invoiceComment2, pld.extraNote].filter(Boolean).join(' · ');
        const invRec = window.PMInvoiceFields ? window.PMInvoiceFields.extractFullInvoiceRecord(doc, pld, 0) : null;
        const evezState = window.PMInvoiceFields ? window.PMInvoiceFields.getInvoiceEvezlesmeState(doc, invRec, companyEvezlesmeIndex) : null;
        const html = `
          <div class="card" style="background:var(--bg-subtle);">
            <div class="row" style="justify-content:space-between;">
              <div><strong>Göndərən:</strong> ${esc(pld.sender?.tin || '')} / ${esc(pld.sender?.name || '')}</div>
              <div><strong>Tarix:</strong> ${esc(fmtAzDate(pld.createdAt || doc.doc_date))}</div>
            </div>
            <div class="row" style="justify-content:space-between; margin-top:6px;">
              <div><strong>Alan:</strong> ${esc(pld.receiver?.tin || '')} / ${esc(pld.receiver?.name || '')}</div>
              <div><strong>Status:</strong> ${esc(fmtStatus(pld.status || doc.status))}</div>
            </div>
            ${notes ? `<div style="margin-top:6px;"><strong>Qeyd:</strong> ${esc(notes)}</div>` : ''}
            <div style="margin-top:8px; font-weight:700; color:var(--blue); display:flex; align-items:center; flex-wrap:wrap; gap:10px;">
              <span>
                Əsas məbləğ: ${Number(pld.costWithoutVat || 0).toFixed(2)} ₼
                ${Number(pld.excise || 0) ? ` · Aksiz: ${Number(pld.excise).toFixed(2)} ₼` : ''}
                ${Number(pld.roadTax || 0) ? ` · Yol vergisi: ${Number(pld.roadTax).toFixed(2)} ₼` : ''}
                · ƏDV: ${Number(pld.vat || 0).toFixed(2)} ₼ · Yekun: ${Number(pld.amount || 0).toFixed(2)} ₼
              </span>
              ${evezState?.ready ? `<span style="display:inline-flex;align-items:center;gap:6px;">${renderEvezBadgeHtml(evezState)} <span style="color:var(--text);">Əvəzləşən ƏDV: ${Number(evezState.offsetAmount || 0).toFixed(2)} ₼</span></span>` : ''}
            </div>
          </div>
          <div class="table-wrap"><table>
            <thead><tr>
              <th>№</th><th>Malın / xidmətin adı</th><th>Kod</th><th>Qrup</th><th>Vahid</th>
              <th>Miqdar</th><th>Qiymət</th><th>Cəmi dəyər</th><th>Aksiz</th>
              <th>ƏDV 18% bazası</th><th>ƏDV-dən azad</th><th>ƏDV 0%</th><th>ƏDV</th><th>Yol vergisi</th><th>Yekun</th>
            </tr></thead>
            <tbody>
              ${items.map((it, idx) => {
                const cost = Number(it.cost || 0);
                const excise = Number(it.excise || 0);
                const roadTax = Number(it.roadTax || 0);
                const vat = it.vatAmount != null ? Number(it.vatAmount) : (it.vat18 != null ? Number(it.vat18) * 0.18 : 0);
                const tot = it.totalAmount != null ? Number(it.totalAmount) : (cost + excise + roadTax + vat);
                return `<tr>
                  <td>${idx + 1}</td>
                  <td>${esc(it.productName || '')}</td>
                  <td>${esc(it.productGroup?.code || it.productCode || '')}</td>
                  <td>${esc(it.productGroup?.name || '')}</td>
                  <td>${esc(it.unit || '')}</td>
                  <td>${Number(it.quantity || 0)}</td>
                  <td>${Number(it.pricePerUnit || 0).toFixed(4)}</td>
                  <td>${cost.toFixed(2)}</td>
                  <td>${excise.toFixed(2)}</td>
                  <td>${Number(it.vat18 || 0).toFixed(2)}</td>
                  <td>${Number(it.vatFree ?? it.withoutVat ?? it.notTaxable ?? 0).toFixed(2)}</td>
                  <td>${Number(it.vat0 || 0).toFixed(2)}</td>
                  <td>${vat.toFixed(2)}</td>
                  <td>${roadTax.toFixed(2)}</td>
                  <td><strong>${tot.toFixed(2)}</strong></td>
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
      return;
    }

    const delMod = e.target.closest('[data-del-module]');
    if (delMod) {
      const mid = Number(delMod.dataset.delModule);
      if (!mid) return;
      try {
        await api(`/api/modules?id=${mid}`, { method: 'DELETE' });
        await loadModules();
        await loadDashboard();
        await loadDocuments();
        notice('Əlavə modul silindi.', 'ok');
      } catch (err) { notice(err.message, 'err'); }
      return;
    }

    const editRulesBtn = e.target.closest('[data-edit-flow-rules]');
    if (editRulesBtn) {
      const fl = loadedFlowsCache.find((f) => String(f.id) === String(editRulesBtn.dataset.editFlowRules));
      if (fl) openRecRulesModal(fl, true);
      return;
    }

    const runFlowBtn = e.target.closest('[data-run-flow]');
    if (runFlowBtn) {
      const [portal, docType, flowId] = runFlowBtn.dataset.runFlow.split('|');
      const flow = loadedFlowsCache.find((f) => String(f.id) === String(flowId));
      let st = {};
      try { st = JSON.parse(flow?.steps_json || '{}'); } catch (_) {}
      if (st.mode === 'recorded-macro') {
        try {
          const syncPeriod = requireSyncPeriodSelection();
          if (!syncPeriod) return;
          const cmd = {
            action: 'run_recorded_flow',
            flowId: Number(flowId),
            companyId: activeCompanyId,
            portal,
            docType,
            syncPeriod,
            dateFrom: syncPeriod.dateFrom || null,
            dateTo: syncPeriod.dateTo || null,
          };
          const ipcRes = window.pmDesktop?.triggerCommand
            ? await window.pmDesktop.triggerCommand(cmd).catch(() => null)
            : null;
          if (!ipcRes) {
            await api('/api/ext/command', { method: 'POST', body: JSON.stringify(cmd) });
          }
          notice(`«${flow?.title || DOC_LABELS[docType] || docType}» öyrədilmiş yol üzrə işlədilir...`, 'info');
        } catch (err) { notice(err.message, 'err'); }
        return;
      }
      if (portal === 'vergi' && (docType === 'gelen_qaime' || docType === 'geden_qaime')) {
        await openSelectedPortal('vergi');
        notice('Gələn / Göndərilən qaimələr yuxarıdakı «Yenilə» düyməsi ilə avtomatik çəkilir.', 'info');
        return;
      }
      syncPortalContext(portal, docType);
      notice('Bu bölmə məlumatlarını yeniləmək üçün əsas ekranda «📥 Məlumatı Topla» düyməsini sıxın.', 'info');
    }
  });

  $('#btnClearDocsSection')?.addEventListener('click', () => {
    if (!activeCompanyId) { notice('Əvvəlcə şirkət bazası seçin.', 'err'); return; }
    const portal = $('#filterPortal')?.value || '';
    const docType = $('#filterDocType')?.value || '';
    const label = docType ? (DOC_LABELS[docType] || docType) : (portal ? `${portal.toUpperCase()} portali` : 'BÜTÜN sənədlər');
    const visibleCnt = typeof getFilteredDocItems === 'function' ? getFilteredDocItems().length : 0;
    openModal({
      title: `Bölməni Təmizlə — ${label}`,
      html: `
        <div class="card" style="background:#FFF8E6;border-color:#E6C980;">
          <div><strong>Seçilmiş bölmə:</strong> ${esc(label)}</div>
          <div style="margin-top:4px;">Bu əməliyyat yalnız bu bölmədəki köhnə/səhv sənədləri (${visibleCnt} sənəd) daxili bazadan silir. Silməzdən əvvəl avtomatik <code>.db.gz</code> ehtiyat nüsxəsi yaradılır.</div>
        </div>
        <div class="row" style="justify-content:flex-end;gap:8px;margin-top:12px;">
          <button id="btnCancelClearSec" class="btn" type="button">Ləğv et</button>
          <button id="btnConfirmClearSec" class="btn warn" type="button">🧹 Təmizlə</button>
        </div>
      `,
    });
    $('#btnCancelClearSec')?.addEventListener('click', closeModal);
    $('#btnConfirmClearSec')?.addEventListener('click', async () => {
      try {
        const res = await api('/api/documents/clear-section', {
          method: 'POST',
          body: JSON.stringify({ companyId: activeCompanyId, portal: portal || null, docType: docType || null }),
        });
        closeModal();
        await loadCompanies();
        await loadDashboard();
        await loadDocuments();
        await loadBackups();
        notice(`Bölmə təmizləndi: ${res.removedCount || 0} sənəd silindi (Backup: ${res.backupFile || ''})`, 'ok');
      } catch (err) { notice(err.message, 'err'); }
    });
  });

  document.body.addEventListener('change', async (e) => {
    const inp = e.target;
    if (!inp || inp.type !== 'checkbox') return;
    if (inp.closest('#newCompPortalsRow')) {
      inp.closest('.portal-chk-chip')?.classList.toggle('is-on', Boolean(inp.checked));
      return;
    }
    const ds = inp.dataset?.syncPortal;
    if (!ds) return;
    inp.closest('.portal-chk-chip')?.classList.toggle('is-on', Boolean(inp.checked));
    const cid = Number(String(ds).split(':')[0] || 0);
    if (!cid) return;
    const syncPortals = readCardCredsPayload(cid).syncPortals;
    const compObj = companies.find((c) => Number(c.id) === cid);
    if (compObj) compObj.syncPortals = syncPortals;
    try {
      await api('/api/companies', { method: 'PATCH', body: JSON.stringify({ id: cid, syncPortals }) });
    } catch (err) {
      notice(err.message, 'err');
    }
  });

  window.__pmUiReady = true;
});
