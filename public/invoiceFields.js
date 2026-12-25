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

  return {
    INVOICE_TYPE_LABELS,
    INVOICE_STATUS_LABELS,
    INVOICE_KIND_LABELS,
    FULL_INVOICE_COLUMNS,
    toNum,
    fmtInvoiceDateDash,
    splitSerialNumber,
    fmtInvoiceStatusAz,
    fmtInvoiceTypeAz,
    fmtInvoiceKindAz,
    extractFullInvoiceRecord,
  };
}));
