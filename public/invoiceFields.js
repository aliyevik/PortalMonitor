(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.PMInvoiceFields = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  const INVOICE_TYPE_LABELS = {
    current: 'Cari',
    revised: 'Dəqiqləşdirilmiş',
    corrected: 'Dəqiqləşdirilmiş',
    correction: 'Dəqiqləşdirilmiş',
    clarified: 'Dəqiqləşdirilmiş',
    canceled: 'Ləğv edilmiş',
  };

  const INVOICE_STATUS_LABELS = {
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
  };

  const INVOICE_KIND_LABELS = {
    defaultInvoice: 'Malların, işlərin və xidmətlərin təqdim edilməsi barədə elektron qaimə-faktura',
    agentTransferInvoice: 'Malların, işlərin və xidmətlərin vəkalətverən (komitent) tərəfindən agentə (komisyonçuya) verilməsi barədə elektron qaimə-faktura',
    consignorToAgentInvoice: 'Malların, işlərin və xidmətlərin vəkalətverən (komitent) tərəfindən agentə (komisyonçuya) verilməsi barədə elektron qaimə-faktura',
    agentToSubagentInvoice: 'Agent (komisyonçu) tərəfindən malların, işlərin və xidmətlərin alıcısına (subagentə) təqdim edilməsi barədə elektron qaimə-faktura',
    agentSaleInvoice: 'Agent (komisyonçu) tərəfindən malların, işlərin və xidmətlərin alıcısına (subagentə) təqdim edilməsi barədə elektron qaimə-faktura',
    processingOrStorageInvoice: 'Malların emala yaxud saxlamaya verilməsi barədə elektron qaimə-faktura',
    toProcessingInvoice: 'Malların emala yaxud saxlamaya verilməsi barədə elektron qaimə-faktura',
    clarifiedWithoutReturnInvoice: 'Qaytarma istisna olmaqla VM-in 163-cü maddəsinə əsasən dəqiqləşdirilməsi barədə elektron qaimə-faktura',
    article163Invoice: 'Qaytarma istisna olmaqla VM-in 163-cü maddəsinə əsasən dəqiqləşdirilməsi barədə elektron qaimə-faktura',
    article1775Invoice: 'VM-in 177.5-ci maddəsinə əsasən təqdim edilməsi barədə elektron qaimə-faktura',
    returnInvoice: 'Malların qaytarılması barədə elektron qaimə-faktura',
    agentReturnInvoice: 'Agent (komisyonçu) tərəfindən malların, işlərin və xidmətlərin vəkalətverənə (komitentə) qaytarılması barədə elektron qaimə-faktura',
    processingReturnInvoice: 'Emal prosesi keçmiş, yaxud saxlamaya verilmiş malların qaytarılması barədə elektron qaimə-faktura',
    exportSaleInvoice: 'Malların ixrac qeydi ilə satışı barədə elektron qaimə-faktura',
    internalTransferExciseInvoice: 'Aksizli malların (neft məhsulları istisna olmaqla) təsərrüfatdaxili yerdəyişməsi barədə elektron qaimə-faktura',
    advancePaymentInvoice: 'Alınmış avans ödənişləri barədə elektron qaimə-faktura',
  };

  const FULL_INVOICE_COLUMNS = [
    { key: 'rowNo', title: '№', align: 'center', type: 'int' },
    { key: 'voen', title: 'VÖEN', align: 'center', type: 'text' },
    { key: 'name', title: 'Adı', align: 'left', type: 'text' },
    { key: 'invType', title: 'Tipi', align: 'center', type: 'select' },
    { key: 'statusLabel', title: 'Vəziyyəti', align: 'left', type: 'select' },
    { key: 'invDate', title: 'Qaimə tarixi', align: 'center', type: 'text' },
    { key: 'serialPrefix', title: 'Qaimə seriyası', align: 'center', type: 'text' },
    { key: 'invoiceNumber', title: 'Qaimə nömrəsi', align: 'center', type: 'text' },
    { key: 'kindLabel', title: 'Qaimə/Akt növləri', align: 'left', type: 'select' },
    { key: 'mainNote', title: 'Əsas qeyd', align: 'left', type: 'text' },
    { key: 'extraNote', title: 'Əlavə qeyd', align: 'left', type: 'text' },
    { key: 'excise', title: 'Aksiz məbləği', align: 'right', type: 'num' },
    { key: 'costWithoutVat', title: 'Malın ƏDV-siz ümumi dəyəri', align: 'right', type: 'num' },
    { key: 'vat', title: 'Malın ƏDV məbləği', align: 'right', type: 'num' },
    { key: 'vat18', title: 'ƏDV-yə cəlb edilən', align: 'right', type: 'num' },
    { key: 'withoutVat', title: 'ƏDV-yə cəlb edilməyən', align: 'right', type: 'num' },
    { key: 'vatFree', title: 'ƏDV-dən azad olan', align: 'right', type: 'num' },
    { key: 'zeroVat', title: 'ƏDV-yə "0" dərəcə ilə cəlb edilən', align: 'right', type: 'num' },
    { key: 'roadTax', title: 'Yol vergisi', align: 'right', type: 'num' },
    { key: 'amount', title: 'Yekun məbləğ', align: 'right', type: 'num' },
    { key: 'reason', title: 'Səbəb', align: 'left', type: 'text' },
    { key: 'advanceSerial', title: 'Avans Seriası', align: 'center', type: 'text' },
    { key: 'advanceNumber', title: 'Avans Nömrəsi', align: 'center', type: 'text' },
    { key: 'advanceAmount', title: 'Avans Məbləği', align: 'right', type: 'optNum' },
  ];

  const EVEZ_INVOICE_COLUMNS = [
    { key: 'evezOffsetAmount', title: 'Əvəzləşən məbləğ', align: 'right', type: 'optNum' },
    { key: 'evezOffsetStatus', title: 'Əvəzləşmə statusu', align: 'center', type: 'select' },
  ];

  function normEvezInvoiceNo(raw) {
    return String(raw || '')
      .trim()
      .replace(/İ/g, 'I')
      .replace(/ı/g, 'I')
      .toUpperCase()
      .replace(/[\s\-_]+/g, '');
  }

  function firstPresentNum(...vals) {
    for (const v of vals) {
      if (v === null || v === undefined || v === '') continue;
      const n = toNum(v, NaN);
      if (Number.isFinite(n)) return n;
    }
    return null;
  }

  function buildEvezlesmeIndex(evezDocs = []) {
    const byDocNo = new Map();
    const seenRowKeys = new Set();
    const periods = new Set();
    let total = 0;

    for (const d of evezDocs) {
      if (!d || d.portal !== 'vergi' || d.doc_type !== 'vergi_evezlesen') continue;
      let pld = {};
      try {
        pld = typeof d.payload_json === 'string' ? JSON.parse(d.payload_json || '{}') : (d.payload_json || {});
      } catch (_) {}

      const serialPart = String(pld['Qaimənin seriyası'] || pld.seriya || '').trim();
      const numPart = String(pld['Qaimənin nömrəsi'] || pld.nomre || '').trim();
      const rawNo = serialPart || numPart ? `${serialPart}${numPart}` : String(d.doc_no || '').trim();
      const key = normEvezInvoiceNo(rawNo);
      const docKey = normEvezInvoiceNo(d.doc_no);
      const matchKey = key || docKey;
      if (!matchKey) continue;

      const period = String(pld['ƏDV dövrü'] || d.doc_date || '').trim();
      const dedupId = d.id ? `id:${d.id}` : `${matchKey}::${period}`;
      if (seenRowKeys.has(dedupId)) continue;
      seenRowKeys.add(dedupId);

      total++;
      if (pld['ƏDV dövrü']) periods.add(String(pld['ƏDV dövrü']).trim());

      const paidVat = firstPresentNum(
        pld['Ödənilmiş ƏDV məbləği,manatla'],
        pld['Ödənilmiş ƏDV məbləği, manatla'],
        pld['Ödənilmiş ƏDV məbləği'],
        pld.paidVat
      );
      const evVat = firstPresentNum(
        pld['ƏDV məbləği,manatla'],
        pld['ƏDV məbləği, manatla'],
        pld['ƏDV məbləği'],
        pld.vat
      );
      const paidTot = firstPresentNum(
        pld['Ödənilmiş ümumi məbləğ,manatla'],
        pld['Ödənilmiş ümumi məbləğ, manatla'],
        pld['Ödənilmiş ümumi məbləğ'],
        pld.paidTotal
      );
      const evTot = firstPresentNum(
        pld['Ümumi məbləğ,manatla'],
        pld['Ümumi məbləğ, manatla'],
        pld['Ümumi məbləğ'],
        pld.totalAmount
      );

      let entry = byDocNo.get(matchKey);
      if (!entry) {
        entry = { paidVat: 0, evVat: 0, paidTot: 0, evTot: 0, periods: [], count: 0 };
        byDocNo.set(matchKey, entry);
      }
      entry.paidVat += paidVat != null ? paidVat : 0;
      entry.evVat = Math.max(entry.evVat, evVat != null ? evVat : 0);
      entry.paidTot += paidTot != null ? paidTot : 0;
      entry.evTot = Math.max(entry.evTot, evTot != null ? evTot : 0);
      if (period && !entry.periods.includes(period)) entry.periods.push(period);
      entry.count++;

      if (docKey && docKey !== matchKey && !byDocNo.has(docKey)) {
        byDocNo.set(docKey, entry);
      }
    }

    return { byDocNo, total, periods: [...periods] };
  }

  function getInvoiceEvezlesmeState(doc, invRec = null, evezIndex = null) {
    if (!doc || doc.doc_type !== 'gelen_qaime') return null;
    const round4 = (n) => (Number.isFinite(n) ? Math.round(n * 10000) / 10000 : 0);
    const invVatRaw = toNum(invRec?.vat, 0);

    if (!evezIndex || !evezIndex.total) {
      return {
        ready: false,
        statusKey: 'uncollected',
        statusLabel: '',
        offsetAmount: null,
        invoiceVat: round4(invVatRaw),
        targetVat: round4(invVatRaw),
        evVat: 0,
        periods: [],
        tooltip: 'Əvəzləşmə sənədləri hələ yığılmayıb',
      };
    }

    const k1 = normEvezInvoiceNo(invRec?.fullSerial || doc.doc_no);
    const k2 = normEvezInvoiceNo(`${invRec?.serialPrefix || ''}${invRec?.invoiceNumber || ''}`);
    const k3 = normEvezInvoiceNo(doc.doc_no);
    const entry = (k1 && evezIndex.byDocNo.get(k1))
      || (k2 && evezIndex.byDocNo.get(k2))
      || (k3 && evezIndex.byDocNo.get(k3))
      || null;

    const paidVat = entry ? round4(entry.paidVat) : 0;
    const evVat = entry ? round4(entry.evVat) : 0;
    const targetVat = invVatRaw > 0 ? invVatRaw : evVat;
    const targetRounded = Math.round(targetVat * 100) / 100;

    let statusKey = 'none';
    let statusLabel = 'Əvəzləşməyib';
    if (entry && paidVat > 0) {
      if (targetRounded <= 0 || paidVat >= targetRounded - 0.025) {
        statusKey = 'full';
        statusLabel = 'Əvəzləşib';
      } else {
        statusKey = 'partial';
        statusLabel = 'Qismən Əvəzləşib';
      }
    } else if (invVatRaw <= 0) {
      statusKey = 'novat';
      statusLabel = 'ƏDV-siz';
    }

    const perText = entry?.periods?.length ? ` · Dövr: ${entry.periods.join(', ')}` : '';
    const tooltip = entry && paidVat > 0
      ? `${statusLabel}: ${paidVat.toFixed(2)} ₼${targetVat > 0 ? ` / Qaimə ƏDV: ${targetVat.toFixed(2)} ₼` : ''}${perText}`
      : (statusKey === 'novat'
        ? 'ƏDV məbləği 0.00 ₼ — ƏDV-siz qaimə (əvəzləşməyə aid deyil)'
        : `Əvəzləşməyib${invVatRaw > 0 ? ` (Qaimə ƏDV: ${invVatRaw.toFixed(2)} ₼)` : ''}`);

    return {
      ready: true,
      statusKey,
      statusLabel,
      offsetAmount: paidVat,
      invoiceVat: round4(invVatRaw),
      targetVat: round4(targetVat),
      evVat,
      periods: entry?.periods || [],
      tooltip,
    };
  }

  function toNum(v, fallback = 0) {
    if (v == null || v === '') return fallback;
    if (typeof v === 'number') return Number.isFinite(v) ? v : fallback;
    const n = Number(String(v).replace(/\s+/g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : fallback;
  }

  function firstNum(...vals) {
    let seenZero = false;
    for (const v of vals) {
      if (v === null || v === undefined || v === '') continue;
      const n = Number(typeof v === 'number' ? v : String(v).replace(/\s+/g, '').replace(',', '.'));
      if (Number.isFinite(n)) {
        if (n !== 0) return n;
        seenZero = true;
      }
    }
    return seenZero ? 0 : 0;
  }

  function sumItemField(items, keys) {
    if (!Array.isArray(items) || !items.length) return null;
    let found = false;
    let total = 0;
    for (const it of items) {
      if (!it || typeof it !== 'object') continue;
      let picked = null;
      for (const k of keys) {
        if (it[k] !== null && it[k] !== undefined && it[k] !== '') {
          const n = toNum(it[k], NaN);
          if (Number.isFinite(n)) {
            if (picked === null || (picked === 0 && n !== 0)) picked = n;
          }
        }
      }
      if (picked !== null) {
        total += picked;
        found = true;
      }
    }
    return found ? total : null;
  }

  function fmtInvoiceDateDash(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const mIso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (mIso) return `${mIso[3]}-${mIso[2]}-${mIso[1]}`;
    const mDot = s.match(/^(\d{2})\.(\d{2})\.(\d{4})/);
    if (mDot) return `${mDot[1]}-${mDot[2]}-${mDot[3]}`;
    const mDash = s.match(/^(\d{2})-(\d{2})-(\d{4})/);
    if (mDash) return `${mDash[1]}-${mDash[2]}-${mDash[3]}`;
    return s;
  }

  function splitSerialNumber(serialRaw) {
    const sn = String(serialRaw || '').trim();
    if (!sn) return { fullSerial: '', serialPrefix: '', invoiceNumber: '' };
    const mStd = sn.match(/^([A-Za-zƏəÖöÜüÇçĞğŞşİı]+\d{4})(\d{4,})$/);
    if (mStd) return { fullSerial: sn, serialPrefix: mStd[1], invoiceNumber: mStd[2] };
    const mSep = sn.match(/^([A-Za-zƏəÖöÜüÇçĞğŞşİı0-9]+?)[-/\s](\d+)$/);
    if (mSep) return { fullSerial: sn, serialPrefix: mSep[1], invoiceNumber: mSep[2] };
    const mAlpha = sn.match(/^([A-Za-z]+)(\d{8})$/);
    if (mAlpha) return { fullSerial: sn, serialPrefix: mAlpha[1], invoiceNumber: mAlpha[2] };
    return { fullSerial: sn, serialPrefix: '', invoiceNumber: sn };
  }

  function fmtInvoiceStatusAz(statusRaw) {
    const key = String(statusRaw || '').trim();
    return INVOICE_STATUS_LABELS[key] || key || '—';
  }

  function fmtInvoiceTypeAz(typeRaw) {
    const key = String(typeRaw || '').trim();
    return INVOICE_TYPE_LABELS[key] || (key || 'Cari');
  }

  function fmtInvoiceKindAz(kindRaw) {
    const key = String(kindRaw || '').trim();
    return INVOICE_KIND_LABELS[key] || (key || INVOICE_KIND_LABELS.defaultInvoice);
  }

  function splitCounterpartyString(cp) {
    const s = String(cp || '').trim();
    if (!s) return { voen: '', name: '' };
    const m = s.match(/^(\d{8,12})\s*\/\s*(.+)$/);
    if (m) return { voen: m[1].trim(), name: m[2].trim() };
    if (/^\d{8,12}$/.test(s)) return { voen: s, name: '' };
    return { voen: '', name: s };
  }

  function extractFullInvoiceRecord(doc, pld = {}, idx = 0) {
    const rl = (pld && typeof pld.rawListMeta === 'object' && pld.rawListMeta) || {};
    const rd = (pld && typeof pld.rawDetail === 'object' && pld.rawDetail) || {};
    const items = Array.isArray(pld?.items)
      ? pld.items
      : (Array.isArray(rd.items) ? rd.items : []);

    const sender = pld?.sender || rl.sender || rd.sender || {};
    const receiver = pld?.receiver || rl.receiver || rd.receiver || {};
    const isOutgoing = String(doc?.doc_type || '') === 'geden_qaime';
    const fallbackCp = splitCounterpartyString(doc?.counterparty);
    const cpObj = isOutgoing
      ? (receiver.tin || receiver.name ? receiver : sender)
      : (sender.tin || sender.name ? sender : receiver);

    const voen = String(cpObj?.tin || cpObj?.pin || fallbackCp.voen || '').trim();
    const name = String(cpObj?.name || fallbackCp.name || '').trim();

    const serialRaw = pld?.serialNumber || rl.serialNumber || rd.serialNumber || doc?.doc_no || '';
    const { fullSerial, serialPrefix, invoiceNumber } = splitSerialNumber(serialRaw);

    const statusCode = String(pld?.status || rl.status || rd.status || doc?.status || '').trim();
    const typeCode = String(pld?.type || rl.type || rd.type || 'current').trim();
    const kindCode = String(pld?.kind || rl.kind || rd.kind || 'defaultInvoice').trim();

    const rawDate = rl.createdAt || pld?.createdAt || rd.createdAt || doc?.doc_date || '';
    const invDate = fmtInvoiceDateDash(rawDate);

    const mainNote = String(pld?.invoiceComment ?? rl.invoiceComment ?? rd.invoiceComment ?? '').trim();
    const extraNote = String(
      pld?.invoiceComment2 ?? rl.invoiceComment2 ?? rd.invoiceComment2 ?? pld?.extraNote ?? rd.additionalNote ?? ''
    ).trim();

    const itemsCost = sumItemField(items, ['cost']);
    const itemsExcise = sumItemField(items, ['excise']);
    const itemsRoadTax = sumItemField(items, ['roadTax']);
    const itemsVat18 = sumItemField(items, ['vat18']);
    const itemsWithoutVat = sumItemField(items, ['withoutVat', 'notTaxable']);
    const itemsVatFree = sumItemField(items, ['exempt', 'vatFree']);
    const itemsZeroVat = sumItemField(items, ['vat0', 'zeroVat']);

    const excise = firstNum(rl.excise, rd.excise, pld?.excise, itemsExcise, 0);
    const costWithoutVat = firstNum(rl.costWithoutVat, rd.costWithoutVat, pld?.costWithoutVat, itemsCost, 0);
    const vat = firstNum(rl.vat, rd.vat, pld?.vat, 0);
    const vat18 = firstNum(rl.vat18, rd.vat18, pld?.vat18, itemsVat18, 0);
    const withoutVat = firstNum(rl.withoutVat, rl.notTaxable, rd.withoutVat, rd.notTaxable, pld?.withoutVat, itemsWithoutVat, 0);
    const vatFree = firstNum(rl.vatFree, rd.vatFree, pld?.vatFree, itemsVatFree, 0);
    const zeroVat = firstNum(rl.zeroVat, rl.vat0, rd.zeroVat, rd.vat0, pld?.vat0, itemsZeroVat, 0);
    const roadTax = firstNum(rl.roadTax, rd.roadTax, pld?.roadTax, itemsRoadTax, 0);
    const amount = firstNum(rl.amount, rd.amount, pld?.amount, costWithoutVat + excise + vat + roadTax);

    const reason = String(
      rl.reason || rd.modificationReason || rd.cancellationReason || rd.returnReason || pld?.reason || ''
    ).trim();

    const srcAdv = Array.isArray(rl.sourceInvoicesDetail) ? rl.sourceInvoicesDetail[0]
      : (Array.isArray(rd.sourceInvoices) ? rd.sourceInvoices[0] : null);
    const advanceSerial = String(
      rl.advanceSerial || rl.avansSerial || rd.advanceSerial || rd.avansSerial || srcAdv?.advanceSerial || ''
    ).trim();
    const advanceNumber = String(
      rl.advanceNumber || rl.avansNumber || rd.advanceNumber || rd.avansNumber || srcAdv?.advanceNumber || ''
    ).trim();
    const rawAdvAmt = rl.advanceAmount ?? rl.avansAmount ?? rd.advanceAmount ?? rd.avansAmount ?? srcAdv?.advanceAmount;
    const advanceAmount = rawAdvAmt !== null && rawAdvAmt !== undefined && rawAdvAmt !== ''
      ? toNum(rawAdvAmt, null)
      : null;

    const cleanNum = (n) => (Number.isFinite(n) ? Math.round(n * 10000) / 10000 : 0);

    return {
      rowNo: idx + 1,
      voen,
      name,
      invType: fmtInvoiceTypeAz(typeCode),
      typeCode,
      statusCode,
      statusLabel: fmtInvoiceStatusAz(statusCode),
      invDate,
      fullSerial,
      serialPrefix,
      invoiceNumber,
      kindCode,
      kindLabel: fmtInvoiceKindAz(kindCode),
      mainNote,
      extraNote,
      excise: cleanNum(excise),
      costWithoutVat: cleanNum(costWithoutVat),
      vat: cleanNum(vat),
      vat18: cleanNum(vat18),
      withoutVat: cleanNum(withoutVat),
      vatFree: cleanNum(vatFree),
      zeroVat: cleanNum(zeroVat),
      roadTax: cleanNum(roadTax),
      amount: cleanNum(amount),
      reason,
      advanceSerial,
      advanceNumber,
      advanceAmount: advanceAmount !== null ? cleanNum(advanceAmount) : null,
      itemCount: items.length,
    };
  }

  function foldAzLowerShared(s) {
    return String(s ?? '').replace(/İ/g, 'i').toLowerCase().replace(/\u0307/g, '').trim();
  }

  function isUninsuredStatusText(val) {
    const st = foldAzLowerShared(val);
    if (!st) return false;
    return /sığortasız|sigortasiz|sığortalanmayıb|sigortalanmayib|sığortalanmamış|sigortalanmamis|sığorta\s*olunmayıb|sigorta\s*olunmayib|sığortası\s*yox|sigortasi\s*yox|sığorta\s*yox|sığorta\s*edilməyib/.test(st);
  }

  function isInsuredStatusText(val) {
    const st = foldAzLowerShared(val);
    if (!st || isUninsuredStatusText(st)) return false;
    return /sığortalı|sigortali|sığortalanıb|sigortalanib|icbari\s*sığorta\s*aktiv/.test(st);
  }

  function findFuzzyObjVal(obj, rx) {
    if (!obj || typeof obj !== 'object') return '';
    for (const [k, v] of Object.entries(obj)) {
      if (rx.test(foldAzLowerShared(k)) && v != null && String(v).trim() !== '') return String(v).trim();
    }
    return '';
  }

  function parsePayloadSafe(doc) {
    if (!doc) return {};
    if (doc.payload_json && typeof doc.payload_json === 'string') {
      try { return JSON.parse(doc.payload_json || '{}'); } catch (_) { return {}; }
    }
    return (doc.payload_json && typeof doc.payload_json === 'object') ? doc.payload_json : {};
  }

  function extractIsbEmployeeName(doc, pldInput = null) {
    const pld = pldInput || parsePayloadSafe(doc);
    const contEnt = pld.editForm?.EmasContractsEnt?.[0] || {};
    const iamas = pld.person?.iamasBean || {};
    const iamasFull = [iamas.surname, iamas.name, iamas.fatherName].filter(Boolean).join(' ').trim();
    const raw = pld['Tam adı'] || pld['Ad soyad ata adı'] || pld.fullName || iamasFull
      || findFuzzyObjVal(pld, /tam\s*ad|ad\s*soyad|işçi/) || pld.summary?.['İşçi'] || doc?.counterparty || '';
    return String(raw || '').replace(/\s+/g, ' ').trim();
  }

  function extractIsbEmployeePin(doc, pldInput = null) {
    const pld = pldInput || parsePayloadSafe(doc);
    const contEnt = pld.editForm?.EmasContractsEnt?.[0] || {};
    const iamas = pld.person?.iamasBean || {};
    const raw = pld['FİN'] || pld['Fin'] || pld.pin || pld.fin || contEnt.pin || iamas.pin
      || pld.person?.pin || pld.summary?.['FİN'] || findFuzzyObjVal(pld, /\bfin\b/)
      || (doc?.doc_no && /^[A-Z0-9]{5,10}$/i.test(String(doc.doc_no).trim()) ? doc.doc_no : '');
    return foldAzLowerShared(raw).replace(/[^a-z0-9]/g, '');
  }

  function extractIsbEmployeeContractNo(doc, pldInput = null) {
    const pld = pldInput || parsePayloadSafe(doc);
    const raw = pld['Ə/M müq. No'] || pld['Xid. Müq. No'] || pld['Müqavilə №'] || pld['Müqavilə nömrəsi']
      || pld.contractNo || pld.contractNumber
      || findFuzzyObjVal(pld, /^(?!.*xitam).*(müq\.?\s*n[oö]|müqavilə.*nömr)/) || doc?.doc_no || '';
    return foldAzLowerShared(raw).replace(/[^a-z0-9]/g, '');
  }

  function resolveIsbRawStatus(doc, pldInput = null) {
    const pld = pldInput || parsePayloadSafe(doc);
    const direct = String(
      doc?.status || pld?.Status || pld?.status || pld?.['Vəziyyət']
      || findFuzzyObjVal(pld, /sığorta.*status|status|vəziyyət/)
      || ''
    ).trim();
    if (isUninsuredStatusText(direct) || isInsuredStatusText(direct)) return direct;
    const scanVal = Object.values(pld).find((v) => isUninsuredStatusText(v) || isInsuredStatusText(v));
    return scanVal ? String(scanVal).trim() : direct;
  }

  function getIsbUninsuredSummary(isbDocs = [], emasDocs = []) {
    const uninsuredDocs = [];
    const seenKeys = new Set();
    let totalIsciler = 0;
    let insuredCount = 0;
    let uninsuredCount = 0;
    const uninsuredNames = [];
    const addKey = (k) => { if (k) seenKeys.add(k); };

    for (const d of (isbDocs || [])) {
      if (!d || d.portal !== 'isb' || d.doc_type !== 'isb_isciler') continue;
      totalIsciler++;
      const pld = parsePayloadSafe(d);
      const rawSt = resolveIsbRawStatus(d, pld);
      const unins = isUninsuredStatusText(rawSt);
      const ins = !unins && isInsuredStatusText(rawSt);
      const cNo = extractIsbEmployeeContractNo(d, pld);
      const pin = extractIsbEmployeePin(d, pld);
      const nm = foldAzLowerShared(extractIsbEmployeeName(d, pld)).replace(/[^a-z0-9əğöüşçı\s]/g, ' ').replace(/\s+/g, ' ').trim();
      addKey(cNo ? `c:${cNo}` : '');
      addKey(pin ? `p:${pin}` : '');
      addKey(nm ? `n:${nm}` : '');
      if (unins) {
        uninsuredCount++;
        uninsuredDocs.push(d);
        const empName = extractIsbEmployeeName(d, pld);
        if (empName) uninsuredNames.push(empName);
      } else if (ins) {
        insuredCount++;
      }
    }

    for (const d of (emasDocs || [])) {
      if (!d || d.portal !== 'emas' || d.doc_type === 'emas_xitam') continue;
      const stLow = foldAzLowerShared(d.status);
      if (/xitam|qüvvədən\s*sal|ləğv|terminat|passiv|canceled|deleted/.test(stLow)) continue;
      const pld = parsePayloadSafe(d);
      const explicitUnins = [
        d.status, pld.insuranceStatus, pld.isbStatus,
        pld['Sığorta statusu'], pld['İSB statusu'], pld['Sığorta'],
        pld.summary?.['İcbari sığorta'], pld.summary?.['Sığorta statusu'],
      ].some((v) => isUninsuredStatusText(v)) || pld.hasInsurance === false || pld.isInsured === false;
      if (!explicitUnins) continue;
      const cNo = extractIsbEmployeeContractNo(d, pld);
      const pin = extractIsbEmployeePin(d, pld);
      const nm = foldAzLowerShared(extractIsbEmployeeName(d, pld)).replace(/[^a-z0-9əğöüşçı\s]/g, ' ').replace(/\s+/g, ' ').trim();
      if ((cNo && seenKeys.has(`c:${cNo}`)) || (pin && seenKeys.has(`p:${pin}`)) || (nm && seenKeys.has(`n:${nm}`))) continue;
      addKey(cNo ? `c:${cNo}` : '');
      addKey(pin ? `p:${pin}` : '');
      addKey(nm ? `n:${nm}` : '');
      uninsuredCount++;
      uninsuredDocs.push(d);
      const empName = extractIsbEmployeeName(d, pld);
      if (empName) uninsuredNames.push(empName);
    }

    return {
      totalIsciler,
      insuredCount,
      uninsuredCount,
      uninsuredNames,
      uninsuredDocs,
    };
  }

  return {
    INVOICE_TYPE_LABELS,
    INVOICE_STATUS_LABELS,
    INVOICE_KIND_LABELS,
    FULL_INVOICE_COLUMNS,
    EVEZ_INVOICE_COLUMNS,
    toNum,
    fmtInvoiceDateDash,
    splitSerialNumber,
    fmtInvoiceStatusAz,
    fmtInvoiceTypeAz,
    fmtInvoiceKindAz,
    extractFullInvoiceRecord,
    normEvezInvoiceNo,
    buildEvezlesmeIndex,
    getInvoiceEvezlesmeState,
    isUninsuredStatusText,
    isInsuredStatusText,
    extractIsbEmployeeName,
    getIsbUninsuredSummary,
  };
}));
