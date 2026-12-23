const ExcelJS = require('exceljs');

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

const DOC_TYPE_LABELS = {
  gelen_qaime: 'Gələn qaimə (Alış)',
  geden_qaime: 'Göndərilən qaimə (Satış)',
  vergi_evezlesen: 'Əvəzləşən qaimə',
  edv_depozit: 'ƏDV depozit',
  vergi_ohdelik: 'Vergi öhdəliyi',
  emas_muqavile: 'Qüvvədə olan əmək müqaviləsi',
  emas_deyisiklik: 'Əmək müqaviləsinə dəyişiklik',
  emas_xitam: 'Etibarlı xitam əmri',
  emas_isciler: 'ƏMAS · İşçilər',
  isb_isciler: 'İSB · İşçilərin siyahısı / Üzləşmə',
  isb_muqavile: 'İSB · Sığorta müqaviləsi',
  isb_faktura: 'İSB · Hesab-faktura',
  gomruk_beyanname: 'Gömrük · Bəyannamə (YGB)',
  gomruk_idxal: 'Gömrük · İdxal',
  gomruk_ixrac: 'Gömrük · İxrac',
  gomruk_odenis: 'Gömrük · Rüsum və ödəniş',
};

function fmtStatusAz(s) {
  return STATUS_LABELS[s] || s || '—';
}

function fmtDocTypeAz(dt) {
  return DOC_TYPE_LABELS[dt] || dt || '—';
}

function fmtDateAz(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}:\d{2}))?/);
  if (m) return `${m[3]}.${m[2]}.${m[1]}${m[4] ? ` ${m[4]}` : ''}`;
  return s;
}

function num(v, fallback = 0) {
  if (v == null || v === '') return fallback;
  const n = Number(String(v).replace(/\s+/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : fallback;
}

function round2(v) {
  return Math.round(num(v, 0) * 100) / 100;
}

const KNOWN_ITEM_KEYS = new Set([
  'id', 'itemId', 'productName', 'name', 'productGroup', 'productCode', 'code',
  'unit', 'unitName', 'quantity', 'pricePerUnit', 'price', 'cost',
  'exciseRate', 'excise', 'vat18', 'vatFree', 'withoutVat', 'notTaxable',
  'vat0', 'vatAmount', 'vat', 'roadTax', 'total', 'totalAmount', 'amount',
  'rowNumber', 'order', 'orderNumber',
]);

function extractItemMetrics(it, pld) {
  if (!it) {
    const cost = round2(pld.costWithoutVat ?? 0);
    const excise = round2(pld.excise ?? 0);
    const roadTax = round2(pld.roadTax ?? 0);
    const vat = round2(pld.vat ?? 0);
    const total = round2(pld.amount ?? (cost + excise + roadTax + vat));
    return {
      productName: '',
      code: '',
      groupName: '',
      unit: '',
      quantity: null,
      pricePerUnit: null,
      cost,
      exciseRate: '',
      excise,
      vat18Base: round2(pld.vat18 ?? 0),
      vatFree: round2(pld.vatFree ?? 0),
      vat0: round2(pld.vat0 ?? 0),
      vat,
      roadTax,
      total,
      extras: {},
    };
  }

  const cost = round2(it.cost ?? (num(it.quantity, 0) * num(it.pricePerUnit ?? it.price, 0)));
  const excise = round2(it.excise ?? 0);
  const roadTax = round2(it.roadTax ?? 0);
  const vat18Base = round2(it.vat18 ?? 0);
  const vatFree = round2(it.vatFree ?? it.withoutVat ?? it.notTaxable ?? 0);
  const vat0 = round2(it.vat0 ?? 0);
  const vat = it.vatAmount != null
    ? round2(it.vatAmount)
    : (it.vat != null
      ? round2(it.vat)
      : (it.vat18 != null ? round2(num(it.vat18, 0) * 0.18) : 0));
  const total = it.totalAmount != null
    ? round2(it.totalAmount)
    : (it.total != null ? round2(it.total) : round2(cost + excise + roadTax + vat));

  const extras = {};
  for (const [k, v] of Object.entries(it)) {
    if (KNOWN_ITEM_KEYS.has(k) || v == null) continue;
    if (typeof v === 'object') {
      const lbl = v.name || v.title || v.code || '';
      if (lbl !== '') extras[k] = String(lbl).trim();
    } else {
      const s = String(v).trim();
      if (s !== '' && s !== 'null' && s !== 'undefined') extras[k] = s;
    }
  }

  return {
    productName: String(it.productName || it.name || '').trim(),
    code: String(it.productGroup?.code || it.productCode || it.code || '').trim(),
    groupName: String(it.productGroup?.name || '').trim(),
    unit: String(it.unit || it.unitName || '').trim(),
    quantity: num(it.quantity, 0),
    pricePerUnit: num(it.pricePerUnit ?? it.price, 0),
    cost,
    exciseRate: it.exciseRate != null && String(it.exciseRate).trim() !== '' ? String(it.exciseRate).trim() : '',
    excise,
    vat18Base,
    vatFree,
    vat0,
    vat,
    roadTax,
    total,
    extras,
  };
}

function collectExtraItemKeys(parsedDocs) {
  const keys = [];
  const seen = new Set();
  for (const { pld } of parsedDocs) {
    const items = Array.isArray(pld.items) ? pld.items : [];
    for (const it of items) {
      const m = extractItemMetrics(it, pld);
      for (const k of Object.keys(m.extras)) {
        if (!seen.has(k)) {
          seen.add(k);
          keys.push(k);
        }
      }
    }
  }
  return keys;
}

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FFD0D9E5' } },
  left: { style: 'thin', color: { argb: 'FFD0D9E5' } },
  bottom: { style: 'thin', color: { argb: 'FFD0D9E5' } },
  right: { style: 'thin', color: { argb: 'FFD0D9E5' } },
};

const GROUP_TOP_BORDER = {
  top: { style: 'medium', color: { argb: 'FF8FA8C8' } },
  left: { style: 'thin', color: { argb: 'FFD0D9E5' } },
  bottom: { style: 'thin', color: { argb: 'FFD0D9E5' } },
  right: { style: 'thin', color: { argb: 'FFD0D9E5' } },
};

const TOTAL_BORDER = {
  top: { style: 'medium', color: { argb: 'FF0F243E' } },
  left: { style: 'thin', color: { argb: 'FFB8C9DE' } },
  bottom: { style: 'double', color: { argb: 'FF0F243E' } },
  right: { style: 'thin', color: { argb: 'FFB8C9DE' } },
};

function styleHeaderRow(row) {
  row.height = 28;
  row.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F243E' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF0F243E' } },
      left: { style: 'thin', color: { argb: 'FF2A4568' } },
      bottom: { style: 'medium', color: { argb: 'FF0F243E' } },
      right: { style: 'thin', color: { argb: 'FF2A4568' } },
    };
  });
}

function autoFitColumns(ws, minW = 8, maxW = 46, startRow = 1) {
  ws.columns.forEach((col, idx) => {
    let best = minW;
    col.eachCell({ includeEmpty: false }, (cell, rowNum) => {
      if (rowNum < startRow) return;
      if (cell.isMerged && cell.master !== cell) return;
      const val = cell.value;
      let text = '';
      if (val && typeof val === 'object') {
        if (val.result != null) text = String(val.result);
        else if (val.richText) text = val.richText.map((r) => r.text).join('');
        else text = '';
      } else {
        text = String(val ?? '');
      }
      const longestLine = text.split(/\r?\n/).reduce((m, s) => Math.max(m, s.length), 0);
      if (longestLine + 3 > best) best = longestLine + 3;
    });
    col.width = Math.min(Math.max(best, col.width || minW), maxW);
  });
}

function colLetter(colIdx) {
  let n = colIdx;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function buildSingleInvoiceSheet(wb, doc, pld) {
  const serial = String(pld.serialNumber || doc.doc_no || `Qaime_${doc.id}`).trim();
  const safeSheet = serial.replace(/[*?:\\/[\]]/g, '_').slice(0, 31) || 'Qaime';
  const ws = wb.addWorksheet(safeSheet, {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  const extraKeys = collectExtraItemKeys([{ doc, pld }]);
  const baseHeaders = [
    '№',
    'Malın (işin, xidmətin) adı',
    'Malın kodu',
    'Mal qrupu',
    'Ölçü vahidi',
    'Miqdar',
    'Vahid qiymət (₼)',
    'Cəmi dəyər / ƏDV-siz (₼)',
    'Aksiz dərəcəsi',
    'Aksiz məbləği (₼)',
    'ƏDV 18% bazası (₼)',
    'ƏDV-dən azad (₼)',
    'ƏDV 0% (₼)',
    'ƏDV məbləği (₼)',
    'Yol vergisi (₼)',
    'Yekun məbləğ (₼)',
  ];
  const allHeaders = [...baseHeaders, ...extraKeys];
  const lastCol = colLetter(allHeaders.length);

  // Title banner
  ws.mergeCells(`A1:${lastCol}1`);
  const r1 = ws.getCell('A1');
  r1.value = `ELEKTRON QAİMƏ-FAKTURA · ${serial}`;
  r1.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  r1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F243E' } };
  r1.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 30;

  ws.mergeCells(`A2:${lastCol}2`);
  const r2 = ws.getCell('A2');
  const dirLabel = fmtDocTypeAz(doc.doc_type);
  const invDate = fmtDateAz(pld.createdAt || doc.doc_date);
  const stLabel = fmtStatusAz(pld.status || doc.status);
  r2.value = `${dirLabel}   |   Tarix: ${invDate || '—'}   |   Status: ${stLabel}${pld.type ? `   |   Növ: ${pld.type}` : ''}`;
  r2.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF1E3A5F' } };
  r2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F0FA' } };
  r2.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(2).height = 22;

  const sender = pld.sender || pld.rawDetail?.sender || {};
  const receiver = pld.receiver || pld.rawDetail?.receiver || {};
  const metaRows = [
    ['Göndərən (Satıcı) VÖEN:', sender.tin || '—', 'Alan (Alıcı) VÖEN:', receiver.tin || '—'],
    ['Göndərən (Satıcı) Adı:', sender.name || '—', 'Alan (Alıcı) Adı:', receiver.name || '—'],
  ];
  if (sender.objectCode || sender.objectName || receiver.objectCode || receiver.objectName) {
    metaRows.push([
      'Göndərən Obyekt:',
      [sender.objectCode, sender.objectName].filter(Boolean).join(' · ') || '—',
      'Alan Obyekt:',
      [receiver.objectCode, receiver.objectName].filter(Boolean).join(' · ') || '—',
    ]);
  }
  const notes1 = pld.invoiceComment || pld.rawDetail?.invoiceComment || '';
  const notes2 = pld.invoiceComment2 || pld.rawDetail?.invoiceComment2 || pld.extraNote || '';
  if (notes1 || notes2) {
    metaRows.push(['Əsas qeyd:', notes1 || '—', 'Əlavə qeyd:', notes2 || '—']);
  }
  const extraMetaLeft = [
    pld.contractNumber ? `Müqavilə: ${pld.contractNumber}${pld.contractDate ? ` (${fmtDateAz(pld.contractDate)})` : ''}` : '',
    pld.relatedSerialNumber ? `Əlaqəli qaimə: ${pld.relatedSerialNumber}` : '',
  ].filter(Boolean).join(' · ');
  const extraMetaRight = pld.approvedAt ? `Təsdiq tarixi: ${fmtDateAz(pld.approvedAt)}` : '';
  if (extraMetaLeft || extraMetaRight) {
    metaRows.push(['Əlaqəli sənəd:', extraMetaLeft || '—', 'Təsdiq məlumatı:', extraMetaRight || '—']);
  }

  let curRow = 4;
  for (const [k1, v1, k2, v2] of metaRows) {
    ws.mergeCells(`A${curRow}:B${curRow}`);
    ws.mergeCells(`C${curRow}:H${curRow}`);
    ws.mergeCells(`I${curRow}:J${curRow}`);
    ws.mergeCells(`K${curRow}:${lastCol}${curRow}`);

    const cK1 = ws.getCell(`A${curRow}`);
    const cV1 = ws.getCell(`C${curRow}`);
    const cK2 = ws.getCell(`I${curRow}`);
    const cV2 = ws.getCell(`K${curRow}`);
    cK1.value = k1; cV1.value = v1; cK2.value = k2; cV2.value = v2;
    [cK1, cK2].forEach((c) => {
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF334155' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F7FB' } };
      c.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    });
    [cV1, cV2].forEach((c) => {
      c.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      c.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    });
    for (let ci = 1; ci <= allHeaders.length; ci++) {
      ws.getRow(curRow).getCell(ci).border = THIN_BORDER;
    }
    ws.getRow(curRow).height = 20;
    curRow++;
  }

  curRow++; // blank separator row
  const headerRowIdx = curRow;
  const hdrRow = ws.getRow(headerRowIdx);
  allHeaders.forEach((h, i) => { hdrRow.getCell(i + 1).value = h; });
  styleHeaderRow(hdrRow);

  const items = Array.isArray(pld.items) && pld.items.length ? pld.items : [null];
  const firstDataRow = headerRowIdx + 1;
  let rowPtr = firstDataRow;

  items.forEach((it, idx) => {
    const m = extractItemMetrics(it, pld);
    const row = ws.getRow(rowPtr);
    const vals = [
      idx + 1,
      m.productName,
      m.code,
      m.groupName,
      m.unit,
      m.quantity,
      m.pricePerUnit,
      m.cost,
      m.exciseRate,
      m.excise,
      m.vat18Base,
      m.vatFree,
      m.vat0,
      m.vat,
      m.roadTax,
      m.total,
      ...extraKeys.map((k) => m.extras[k] || ''),
    ];
    vals.forEach((v, ci) => {
      const cell = row.getCell(ci + 1);
      cell.value = v;
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      cell.border = THIN_BORDER;
      if (idx % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFD' } };
      }
      if (ci === 0 || ci === 2 || ci === 4 || ci === 8) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else if (ci === 5) {
        cell.numFmt = '#,##0.####';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      } else if (ci === 6) {
        cell.numFmt = '#,##0.0000';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      } else if ([7, 9, 10, 11, 12, 13, 14, 15].includes(ci)) {
        cell.numFmt = '#,##0.00';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        if (ci === 15) cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F243E' } };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      }
    });
    row.height = 20;
    rowPtr++;
  });

  const lastDataRow = rowPtr - 1;
  // Totals Row with Excel SUM formulas
  const totRow = ws.getRow(rowPtr);
  totRow.getCell(2).value = `YEKUN (${items.length} sətir)`;
  const sumCols = [6, 8, 10, 11, 12, 13, 14, 15, 16];
  for (const colIdx of sumCols) {
    const colL = colLetter(colIdx);
    const c = totRow.getCell(colIdx);
    c.value = { formula: `SUM(${colL}${firstDataRow}:${colL}${lastDataRow})` };
    c.numFmt = colIdx === 6 ? '#,##0.####' : '#,##0.00';
    c.alignment = { vertical: 'middle', horizontal: 'right' };
  }
  for (let ci = 1; ci <= allHeaders.length; ci++) {
    const c = totRow.getCell(ci);
    c.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF0F243E' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2ECF8' } };
    c.border = TOTAL_BORDER;
  }
  totRow.height = 24;

  // Summary block below totals
  const sumStart = rowPtr + 2;
  const summaryPairs = [
    ['Əsas məbləğ (ƏDV-siz):', round2(pld.costWithoutVat ?? 0)],
    ['Aksiz məbləği:', round2(pld.excise ?? 0)],
    ['Yol vergisi:', round2(pld.roadTax ?? 0)],
    ['ƏDV məbləği:', round2(pld.vat ?? 0)],
    ['YEKUN ÖDƏNİLƏCƏK MƏBLƏĞ:', round2(pld.amount ?? 0)],
  ];
  summaryPairs.forEach(([lbl, val], i) => {
    const r = sumStart + i;
    const isFinal = i === summaryPairs.length - 1;
    ws.mergeCells(`L${r}:O${r}`);
    const cLbl = ws.getCell(`L${r}`);
    const cVal = ws.getCell(`P${r}`);
    cLbl.value = lbl;
    cVal.value = val;
    cVal.numFmt = '#,##0.00 "₼"';
    cLbl.alignment = { vertical: 'middle', horizontal: 'right' };
    cVal.alignment = { vertical: 'middle', horizontal: 'right' };
    const fg = isFinal ? 'FF0F243E' : 'FFF4F7FB';
    const fontColor = isFinal ? 'FFFFFFFF' : 'FF0F172A';
    for (let ci = 12; ci <= 16; ci++) {
      const cell = ws.getRow(r).getCell(ci);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fg } };
      cell.font = { name: 'Calibri', size: isFinal ? 11 : 10, bold: true, color: { argb: fontColor } };
      cell.border = THIN_BORDER;
    }
    ws.getRow(r).height = isFinal ? 24 : 20;
  });

  ws.views = [{ state: 'frozen', ySplit: headerRowIdx }];
  ws.autoFilter = { from: { row: headerRowIdx, column: 1 }, to: { row: lastDataRow, column: allHeaders.length } };
  autoFitColumns(ws, 9, 44, headerRowIdx);
  ws.getColumn(1).width = 6;
  ws.getColumn(2).width = Math.max(ws.getColumn(2).width || 30, 34);
}

function buildBulkInvoicesWorkbook(wb, parsedDocs) {
  // ---------------- SHEET 1: QAİMƏLƏR (XÜLASƏ) ----------------
  const wsSum = wb.addWorksheet('Qaimələr (Xülasə)', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const sumHeaders = [
    '№',
    'İstiqamət',
    'Seriya / Nömrə',
    'Tərtib tarixi',
    'Status',
    'Qaimə növü',
    'Göndərən VÖEN',
    'Göndərən Ad',
    'Alan VÖEN',
    'Alan Ad',
    'Sətir sayı',
    'Əsas məbləğ (₼)',
    'Aksiz (₼)',
    'Yol vergisi (₼)',
    'ƏDV 18% bazası (₼)',
    'ƏDV-dən azad (₼)',
    'ƏDV 0% (₼)',
    'ƏDV məbləği (₼)',
    'Yekun məbləğ (₼)',
    'Əsas qeyd',
    'Əlavə qeyd',
  ];
  const sHdr = wsSum.getRow(1);
  sumHeaders.forEach((h, i) => { sHdr.getCell(i + 1).value = h; });
  styleHeaderRow(sHdr);

  let sRowIdx = 2;
  parsedDocs.forEach(({ doc, pld }, idx) => {
    const items = Array.isArray(pld.items) ? pld.items : [];
    const sender = pld.sender || pld.rawDetail?.sender || {};
    const receiver = pld.receiver || pld.rawDetail?.receiver || {};
    const vat18Sum = round2(pld.vat18 ?? items.reduce((s, it) => s + num(it.vat18, 0), 0));
    const vatFreeSum = round2(pld.vatFree ?? items.reduce((s, it) => s + num(it.vatFree ?? it.withoutVat ?? it.notTaxable, 0), 0));
    const vat0Sum = round2(pld.vat0 ?? items.reduce((s, it) => s + num(it.vat0, 0), 0));
    const row = wsSum.getRow(sRowIdx);
    const vals = [
      idx + 1,
      fmtDocTypeAz(doc.doc_type),
      pld.serialNumber || doc.doc_no || '',
      fmtDateAz(pld.createdAt || doc.doc_date),
      fmtStatusAz(pld.status || doc.status),
      pld.type || pld.kind || '',
      sender.tin || '',
      sender.name || (!receiver.name ? (doc.counterparty || '') : ''),
      receiver.tin || '',
      receiver.name || '',
      items.length,
      round2(pld.costWithoutVat ?? 0),
      round2(pld.excise ?? 0),
      round2(pld.roadTax ?? 0),
      vat18Sum,
      vatFreeSum,
      vat0Sum,
      round2(pld.vat ?? 0),
      round2(pld.amount ?? 0),
      pld.invoiceComment || pld.rawDetail?.invoiceComment || '',
      pld.invoiceComment2 || pld.rawDetail?.invoiceComment2 || pld.extraNote || '',
    ];
    vals.forEach((v, ci) => {
      const c = row.getCell(ci + 1);
      c.value = v;
      c.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      c.border = THIN_BORDER;
      if (idx % 2 === 1) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF6F9FD' } };
      if ([0, 3, 6, 8, 10].includes(ci)) {
        c.alignment = { vertical: 'middle', horizontal: 'center' };
      } else if (ci >= 11 && ci <= 18) {
        c.numFmt = '#,##0.00';
        c.alignment = { vertical: 'middle', horizontal: 'right' };
        if (ci === 18) c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F243E' } };
      } else {
        c.alignment = { vertical: 'middle', horizontal: 'left' };
      }
    });
    row.height = 20;
    sRowIdx++;
  });

  if (parsedDocs.length > 0) {
    const lastSumData = sRowIdx - 1;
    const totRow = wsSum.getRow(sRowIdx);
    totRow.getCell(3).value = `CƏMİ (${parsedDocs.length} qaimə)`;
    for (let colIdx = 11; colIdx <= 19; colIdx++) {
      const colL = colLetter(colIdx);
      const c = totRow.getCell(colIdx);
      c.value = { formula: `SUM(${colL}2:${colL}${lastSumData})` };
      c.numFmt = colIdx === 11 ? '#,##0' : '#,##0.00';
      c.alignment = { vertical: 'middle', horizontal: 'right' };
    }
    for (let ci = 1; ci <= sumHeaders.length; ci++) {
      const c = totRow.getCell(ci);
      c.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF0F243E' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2ECF8' } };
      c.border = TOTAL_BORDER;
    }
    totRow.height = 24;
    wsSum.autoFilter = { from: { row: 1, column: 1 }, to: { row: lastSumData, column: sumHeaders.length } };
  }
  wsSum.views = [{ state: 'frozen', ySplit: 1 }];
  autoFitColumns(wsSum, 10, 42, 1);
  wsSum.getColumn(1).width = 6;

  // ---------------- SHEET 2: BÜTÜN SƏTİRLƏR (DETALLI) ----------------
  const wsDet = wb.addWorksheet('Bütün Sətirlər (Detallı)', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const extraKeys = collectExtraItemKeys(parsedDocs);
  const detHeaders = [
    '№',
    'İstiqamət',
    'Seriya / Nömrə',
    'Tarix',
    'Status',
    'Göndərən VÖEN',
    'Göndərən Ad',
    'Alan VÖEN',
    'Alan Ad',
    'Sətir №',
    'Malın (işin, xidmətin) adı',
    'Malın kodu',
    'Mal qrupu',
    'Ölçü vahidi',
    'Miqdar',
    'Vahid qiymət (₼)',
    'Cəmi dəyər / ƏDV-siz (₼)',
    'Aksiz dərəcəsi',
    'Aksiz (₼)',
    'ƏDV 18% bazası (₼)',
    'ƏDV-dən azad (₼)',
    'ƏDV 0% (₼)',
    'ƏDV məbləği (₼)',
    'Yol vergisi (₼)',
    'Yekun məbləğ (₼)',
    'Əsas qeyd',
    'Əlavə qeyd',
    ...extraKeys,
  ];
  const dHdr = wsDet.getRow(1);
  detHeaders.forEach((h, i) => { dHdr.getCell(i + 1).value = h; });
  styleHeaderRow(dHdr);

  let dRowIdx = 2;
  let globalRowNo = 1;
  parsedDocs.forEach(({ doc, pld }, invIdx) => {
    const items = Array.isArray(pld.items) && pld.items.length ? pld.items : [null];
    const sender = pld.sender || pld.rawDetail?.sender || {};
    const receiver = pld.receiver || pld.rawDetail?.receiver || {};
    const invShade = invIdx % 2 === 1 ? 'FFF2F7FD' : 'FFFFFFFF';
    const note1 = pld.invoiceComment || pld.rawDetail?.invoiceComment || '';
    const note2 = pld.invoiceComment2 || pld.rawDetail?.invoiceComment2 || pld.extraNote || '';

    items.forEach((it, itemIdx) => {
      const m = extractItemMetrics(it, pld);
      const row = wsDet.getRow(dRowIdx);
      const isNewInvStart = itemIdx === 0 && invIdx > 0;
      const vals = [
        globalRowNo++,
        fmtDocTypeAz(doc.doc_type),
        pld.serialNumber || doc.doc_no || '',
        fmtDateAz(pld.createdAt || doc.doc_date),
        fmtStatusAz(pld.status || doc.status),
        sender.tin || '',
        sender.name || (!receiver.name ? (doc.counterparty || '') : ''),
        receiver.tin || '',
        receiver.name || '',
        itemIdx + 1,
        m.productName,
        m.code,
        m.groupName,
        m.unit,
        m.quantity,
        m.pricePerUnit,
        m.cost,
        m.exciseRate,
        m.excise,
        m.vat18Base,
        m.vatFree,
        m.vat0,
        m.vat,
        m.roadTax,
        m.total,
        note1,
        note2,
        ...extraKeys.map((k) => m.extras[k] || ''),
      ];
      vals.forEach((v, ci) => {
        const c = row.getCell(ci + 1);
        c.value = v;
        c.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: invShade } };
        c.border = isNewInvStart ? GROUP_TOP_BORDER : THIN_BORDER;
        if ([0, 3, 5, 7, 9, 11, 13, 17].includes(ci)) {
          c.alignment = { vertical: 'middle', horizontal: 'center' };
        } else if (ci === 14) {
          c.numFmt = '#,##0.####';
          c.alignment = { vertical: 'middle', horizontal: 'right' };
        } else if (ci === 15) {
          c.numFmt = '#,##0.0000';
          c.alignment = { vertical: 'middle', horizontal: 'right' };
        } else if ([16, 18, 19, 20, 21, 22, 23, 24].includes(ci)) {
          c.numFmt = '#,##0.00';
          c.alignment = { vertical: 'middle', horizontal: 'right' };
          if (ci === 24) c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F243E' } };
        } else {
          c.alignment = { vertical: 'middle', horizontal: 'left' };
        }
      });
      row.height = 20;
      dRowIdx++;
    });
  });

  if (dRowIdx > 2) {
    const lastDetRow = dRowIdx - 1;
    const totRow = wsDet.getRow(dRowIdx);
    totRow.getCell(3).value = `CƏMİ (${lastDetRow - 1} sətir)`;
    for (const colIdx of [15, 17, 19, 20, 21, 22, 23, 24, 25]) {
      const colL = colLetter(colIdx);
      const c = totRow.getCell(colIdx);
      c.value = { formula: `SUM(${colL}2:${colL}${lastDetRow})` };
      c.numFmt = colIdx === 15 ? '#,##0.####' : '#,##0.00';
      c.alignment = { vertical: 'middle', horizontal: 'right' };
    }
    for (let ci = 1; ci <= detHeaders.length; ci++) {
      const c = totRow.getCell(ci);
      c.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF0F243E' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2ECF8' } };
      c.border = TOTAL_BORDER;
    }
    totRow.height = 24;
    wsDet.autoFilter = { from: { row: 1, column: 1 }, to: { row: lastDetRow, column: detHeaders.length } };
  }
  wsDet.views = [{ state: 'frozen', ySplit: 1 }];
  autoFitColumns(wsDet, 9, 42, 1);
  wsDet.getColumn(1).width = 6;
  wsDet.getColumn(10).width = 8;
  wsDet.getColumn(11).width = Math.max(wsDet.getColumn(11).width || 28, 32);
}

function normPinXlsx(v) {
  return String(v || '').trim().replace(/İ/g, 'I').replace(/ı/g, 'I').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function normDocXlsx(v) {
  return String(v || '').trim().replace(/İ/g, 'I').replace(/ı/g, 'I').toUpperCase().replace(/\s+/g, '');
}

function foldAzLowerXlsx(s) {
  return String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/\u0307/g, '').trim();
}

function normNameXlsx(v) {
  return foldAzLowerXlsx(v).replace(/[^a-z0-9əğöüşçı\s]/gi, ' ').replace(/\s+/g, ' ').trim();
}

function isUninsuredIsbText(raw) {
  const st = foldAzLowerXlsx(raw);
  if (!st) return false;
  return /sığortasız|sigortasiz|sığortalanmayıb|sigortalanmayib|sığortalanmamış|sigortalanmamis|sığorta\s*olunmayıb|sigorta\s*olunmayib|sığortası\s*yox|sigortasi\s*yox|sığorta\s*yox|sığorta\s*edilməyib/.test(st);
}

function isInsuredIsbText(raw) {
  const st = foldAzLowerXlsx(raw);
  if (!st || isUninsuredIsbText(st)) return false;
  return /sığortalı|sigortali|sığortalanıb|sigortalanib|icbari\s*sığorta\s*aktiv/.test(st);
}

function findFuzzyPldXlsx(pld, rx) {
  if (!pld || typeof pld !== 'object') return '';
  for (const [k, v] of Object.entries(pld)) {
    if (rx.test(foldAzLowerXlsx(k)) && v != null && String(v).trim() !== '') return String(v).trim();
  }
  return '';
}

function buildIsbIndexForExcel(isbDocs = []) {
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
      || findFuzzyPldXlsx(pld, /sığorta.*status|status|vəziyyət/)
      || Object.values(pld).find((v) => isUninsuredIsbText(v) || isInsuredIsbText(v))
      || ''
    ).trim();
    const uninsured = isUninsuredIsbText(rawSt);
    const insured = !uninsured && isInsuredIsbText(rawSt);
    if (!uninsured && !insured) continue;
    total++;
    const entry = { uninsured, insured };
    const cNo = normDocXlsx(pld['Ə/M müq. No'] || pld['Xid. Müq. No'] || pld['Müqavilə №'] || pld['Müqavilə nömrəsi'] || pld.contractNo || pld.contractNumber || findFuzzyPldXlsx(pld, /^(?!.*xitam).*(müq\.?\s*n[oö]|müqavilə.*nömr)/) || d.doc_no);
    const pin = normPinXlsx(pld['FİN'] || pld['Fin'] || pld.pin || pld.fin || findFuzzyPldXlsx(pld, /\bfin\b/) || (d.doc_no && /^[A-Z0-9]{5,10}$/i.test(d.doc_no) ? d.doc_no : ''));
    const nm = normNameXlsx(pld['Tam adı'] || pld['Ad soyad ata adı'] || pld.fullName || findFuzzyPldXlsx(pld, /tam\s*ad|işçi/) || d.counterparty);
    const merge = (m, k) => {
      if (!k) return;
      const cur = m.get(k);
      if (!cur || entry.insured || (!cur.insured && entry.uninsured)) m.set(k, entry);
    };
    merge(byContract, cNo);
    merge(byPin, pin);
    merge(byName, nm);
  }
  return { byContract, byPin, byName, total };
}

function getEmasInsuranceForExcel(doc, pld, isbIndex) {
  for (const c of [doc.status, pld.insuranceStatus, pld.isbStatus, pld['Sığorta statusu'], pld['İSB statusu'], pld['Sığorta']]) {
    if (isUninsuredIsbText(c)) return 'uninsured';
    if (isInsuredIsbText(c)) return 'insured';
  }
  if (pld.hasInsurance === false || pld.isInsured === false) return 'uninsured';
  if (pld.hasInsurance === true || pld.isInsured === true) return 'insured';
  const stLow = foldAzLowerXlsx(doc.status);
  if (doc.doc_type === 'emas_xitam' || /xitam|qüvvədən\s*sal|ləğv|terminat|passiv|canceled|deleted/.test(stLow)) return null;
  if (!isbIndex || !isbIndex.total) return null;
  const contEnt = pld.editForm?.EmasContractsEnt?.[0] || {};
  const iamas = pld.person?.iamasBean || {};
  const cNo = normDocXlsx(doc.doc_no);
  const pin = normPinXlsx(pld.pin || contEnt.pin || iamas.pin || pld.person?.pin || pld.summary?.['FİN'] || pld.summary?.['Fin'] || pld['FİN']);
  const nm = normNameXlsx(pld.fullName || [iamas.surname, iamas.name, iamas.fatherName].filter(Boolean).join(' ') || doc.counterparty);
  const matched = (cNo && isbIndex.byContract.get(cNo)) || (pin && isbIndex.byPin.get(pin)) || (nm && isbIndex.byName.get(nm)) || null;
  if (!matched) return null;
  return matched.uninsured ? 'uninsured' : (matched.insured ? 'insured' : null);
}

function buildEmasWorkbook(wb, parsedDocs, isbIndex = null) {
  const ws = wb.addWorksheet('ƏMAS Sənədləri', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const headers = [
    '№', 'Kateqoriya', 'Sənəd nömrəsi', 'Tarix', 'Status', 'İSB Sığorta', 'FİN', 'Tam adı',
    'Doğum tarixi', 'Vəsiqə', 'İşəgötürən', 'Vəzifə', 'Əmək haqqı',
    'Başlama tarixi', 'Bitmə / Xitam tarixi', 'Ünvan', 'Əmək funksiyası',
  ];
  const hdr = ws.getRow(1);
  headers.forEach((h, i) => { hdr.getCell(i + 1).value = h; });
  styleHeaderRow(hdr);

  let rIdx = 2;
  parsedDocs.forEach(({ doc, pld }, idx) => {
    const contEnt = pld.editForm?.EmasContractsEnt?.[0] || {};
    const contDet = pld.editForm?.EmasContractDetailsEnt?.[0] || {};
    const contTxt = pld.editForm?.EmasContractTextDetailsEnt?.[0] || {};
    const iamas = pld.person?.iamasBean || {};
    const addr = pld.person?.addressBean || {};
    const sum = pld.summary || pld;
    const findS = (rx) => {
      const e = Object.entries(sum || {}).find(([k, v]) => rx.test(String(k).replace(/İ/g, 'i').replace(/I/g, 'ı')) && v != null && String(v).trim() !== '');
      return e ? String(e[1]).trim() : '';
    };
    const insState = getEmasInsuranceForExcel(doc, pld, isbIndex);
    const isUnins = insState === 'uninsured';
    const isbLabel = isUnins ? 'Sığortasız' : (insState === 'insured' ? 'Sığortalı' : '—');
    const row = ws.getRow(rIdx);
    const vals = [
      idx + 1,
      fmtDocTypeAz(doc.doc_type),
      doc.doc_no || '',
      fmtDateAz(doc.doc_date),
      fmtStatusAz(doc.status),
      isbLabel,
      pld.pin || contEnt.pin || iamas.pin || findS(/^f[iİı]n$/i),
      pld.fullName || [iamas.surname, iamas.name, iamas.fatherName].filter(Boolean).join(' ') || findS(/tam ad/i),
      iamas.birthDate || findS(/doğum tarix/i),
      iamas.documentNumber || findS(/seriya nömr/i),
      pld.employer || contEnt.employerName || findS(/işəgötürən|struktur bölmə/i),
      pld.position || contDet.workPositionText || findS(/vəzifə/i),
      pld.salary || contDet.monthlySalary || contDet.salary || findS(/əmək haqqı/i),
      contDet.beginDate || findS(/başlama tarixi/i),
      contDet.endDate || findS(/bitmə tarixi|xitam tarixi/i),
      addr.address || '',
      contTxt.labourFunction || '',
    ];
    vals.forEach((v, ci) => {
      const c = row.getCell(ci + 1);
      c.value = v;
      if (isUnins) {
        const isHi = ci === 5 || ci === 7;
        c.font = { name: 'Calibri', size: 10, bold: isHi, color: { argb: isHi ? 'FF991B1B' : 'FF7F1D1D' } };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ci === 5 ? 'FFFECACA' : 'FFFEE2E2' } };
        c.border = THIN_BORDER;
      } else {
        c.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
        c.border = THIN_BORDER;
        if (idx % 2 === 1) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF6F9FD' } };
      }
      c.alignment = { vertical: 'middle', horizontal: [0, 3, 5, 6, 8].includes(ci) ? 'center' : 'left' };
    });
    row.height = 20;
    rIdx++;
  });

  if (parsedDocs.length > 0) {
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: rIdx - 1, column: headers.length } };
  }
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  autoFitColumns(ws, 9, 44, 1);
  ws.getColumn(1).width = 6;
}

function buildGenericWorkbook(wb, parsedDocs) {
  const ws = wb.addWorksheet('Sənədlər', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const SKIP_KEYS = new Set(['fullInvoice', 'fullEmas', 'items', 'rawDocType', 'rawDetail', 'rawListMeta', 'oid', 'doc_oid', 'docOid', 'source', '_raw']);
  const collectPairs = (obj, prefix = '', out = {}) => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
    for (const [k, v] of Object.entries(obj)) {
      if (v == null || SKIP_KEYS.has(k)) continue;
      const key = prefix ? `${prefix}.${k}` : k;
      if (typeof v !== 'object') {
        const s = String(v).trim();
        if (s !== '') out[key] = s;
      } else if (!prefix && !Array.isArray(v)) {
        collectPairs(v, k, out);
      }
    }
    return out;
  };

  const flatRows = parsedDocs.map(({ doc, pld }) => ({ doc, flat: collectPairs(pld) }));
  const extraKeys = [];
  const seenKeys = new Set();
  for (const { flat } of flatRows) {
    for (const k of Object.keys(flat)) {
      if (!seenKeys.has(k)) { seenKeys.add(k); extraKeys.push(k); }
    }
  }
  const headers = ['№', 'Portal', 'Növ', 'Sənəd nömrəsi', 'Tarix', 'Qarşı tərəf', 'Status', ...extraKeys];
  const hdr = ws.getRow(1);
  headers.forEach((h, i) => { hdr.getCell(i + 1).value = h; });
  styleHeaderRow(hdr);

  let rIdx = 2;
  flatRows.forEach(({ doc, flat }, idx) => {
    const row = ws.getRow(rIdx);
    const vals = [
      idx + 1,
      String(doc.portal || '').toUpperCase(),
      fmtDocTypeAz(doc.doc_type),
      doc.doc_no || '',
      fmtDateAz(doc.doc_date),
      doc.counterparty || '',
      fmtStatusAz(doc.status),
      ...extraKeys.map((k) => flat[k] || ''),
    ];
    vals.forEach((v, ci) => {
      const c = row.getCell(ci + 1);
      c.value = v;
      c.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      c.border = THIN_BORDER;
      if (idx % 2 === 1) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF6F9FD' } };
      c.alignment = { vertical: 'middle', horizontal: [0, 1, 4].includes(ci) ? 'center' : 'left' };
    });
    row.height = 20;
    rIdx++;
  });

  if (flatRows.length > 0) {
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: rIdx - 1, column: headers.length } };
  }
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  autoFitColumns(ws, 9, 44, 1);
  ws.getColumn(1).width = 6;
}

function isUninsuredIsbDoc(doc, pld) {
  const st = String(doc?.status || pld?.Status || pld?.status || pld?.['Vəziyyət'] || '')
    .replace(/İ/g, 'i')
    .toLowerCase()
    .replace(/\u0307/g, '')
    .trim();
  if (!st) return false;
  return /sığortasız|sigortasiz|sığortalanmayıb|sigortalanmayib|sığortalanmamış|sigortalanmamis|sığorta\s*olunmayıb|sigorta\s*olunmayib|sığortası\s*yox|sigortasi\s*yox|sığorta\s*yox|sığorta\s*edilməyib/.test(st);
}

function buildIsbIscilerWorkbook(wb, parsedDocs) {
  const ws = wb.addWorksheet('İSB İşçilər (Üzləşmə)', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const SKIP = new Set(['source', '_raw', 'fullInvoice', 'fullEmas']);
  const portalCols = [];
  const seenCols = new Set();
  for (const { pld } of parsedDocs) {
    if (!pld || typeof pld !== 'object') continue;
    for (const k of Object.keys(pld)) {
      if (SKIP.has(k) || /^#?$/i.test(String(k).trim()) || /^row_?index$/i.test(k)) continue;
      if (!seenCols.has(k)) {
        seenCols.add(k);
        portalCols.push(k);
      }
    }
  }
  const headers = ['№', ...portalCols];
  const hdr = ws.getRow(1);
  headers.forEach((h, i) => { hdr.getCell(i + 1).value = h; });
  styleHeaderRow(hdr);

  const salaryColIdx = portalCols.findIndex((k) => /əmək\s*haqq|maaş|salary/i.test(k.replace(/İ/g, 'i').replace(/I/g, 'ı')));
  const coefColIdx = portalCols.findIndex((k) => /əmsal|tarif/i.test(k.replace(/İ/g, 'i').replace(/I/g, 'ı')));
  const statusColIdx = portalCols.findIndex((k) => /^status$|^vəziyyət$/i.test(k.replace(/İ/g, 'i').replace(/I/g, 'ı').trim()));
  let rIdx = 2;

  parsedDocs.forEach(({ doc, pld }, idx) => {
    const row = ws.getRow(rIdx);
    const isUninsured = isUninsuredIsbDoc(doc, pld);
    const vals = [
      idx + 1,
      ...portalCols.map((k) => {
        const rawVal = pld?.[k];
        if (rawVal == null || rawVal === '') return '';
        if (k === portalCols[salaryColIdx] || k === portalCols[coefColIdx]) {
          const s = String(rawVal).replace(/[^\d.,\-]/g, '').replace(',', '.');
          const n = Number(s);
          if (s && Number.isFinite(n)) return Math.round(n * 10000) / 10000;
        }
        return String(rawVal).trim();
      }),
    ];
    vals.forEach((v, ci) => {
      const c = row.getCell(ci + 1);
      c.value = v;
      if (isUninsured) {
        const isStatusCell = statusColIdx >= 0 && (ci - 1 === statusColIdx);
        c.font = {
          name: 'Calibri',
          size: 10,
          bold: isStatusCell || ci === 2,
          color: { argb: isStatusCell ? 'FF991B1B' : 'FF7F1D1D' },
        };
        c.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: isStatusCell ? 'FFFECACA' : 'FFFEE2E2' },
        };
        c.border = THIN_BORDER;
      } else {
        c.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
        c.border = THIN_BORDER;
        if (idx % 2 === 1) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF6F9FD' } };
      }
      if (typeof v === 'number' && ci > 0) {
        c.numFmt = (ci - 1 === coefColIdx) ? '0.0000' : '#,##0.00';
        c.alignment = { vertical: 'middle', horizontal: 'right' };
      } else {
        c.alignment = { vertical: 'middle', horizontal: ci === 0 ? 'center' : 'left' };
      }
    });
    row.height = 20;
    rIdx++;
  });

  if (parsedDocs.length > 0 && salaryColIdx >= 0) {
    const lastRow = rIdx - 1;
    const totRow = ws.getRow(rIdx);
    totRow.getCell(2).value = `CƏMİ (${parsedDocs.length} işçi)`;
    const sCol = salaryColIdx + 2;
    const colL = colLetter(sCol);
    const sc = totRow.getCell(sCol);
    sc.value = { formula: `SUM(${colL}2:${colL}${lastRow})` };
    sc.numFmt = '#,##0.00';
    sc.alignment = { vertical: 'middle', horizontal: 'right' };
    for (let ci = 1; ci <= headers.length; ci++) {
      const c = totRow.getCell(ci);
      c.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF0F243E' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2ECF8' } };
      c.border = TOTAL_BORDER;
    }
    totRow.height = 24;
  }

  if (parsedDocs.length > 0) {
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: parsedDocs.length + 1, column: headers.length } };
  }
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  autoFitColumns(ws, 9, 44, 1);
  ws.getColumn(1).width = 6;
}

function buildVergiEvezlesenWorkbook(wb, parsedDocs) {
  const ws = wb.addWorksheet('ƏDV Əvəzləşmə (Əlavə 1)', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const SKIP = new Set(['source', '_raw', 'fullInvoice', 'fullEmas']);
  const portalCols = [];
  const seenCols = new Set();
  for (const { pld } of parsedDocs) {
    if (!pld || typeof pld !== 'object') continue;
    for (const k of Object.keys(pld)) {
      if (SKIP.has(k) || /^#?$/i.test(String(k).trim()) || /^row_?index$/i.test(k)) continue;
      if (!seenCols.has(k)) {
        seenCols.add(k);
        portalCols.push(k);
      }
    }
  }
  const headers = ['№', ...portalCols];
  const hdr = ws.getRow(1);
  headers.forEach((h, i) => { hdr.getCell(i + 1).value = h; });
  styleHeaderRow(hdr);

  const numericColIdxs = portalCols
    .map((k, i) => ({ k: k.replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase(), i }))
    .filter(({ k }) => /(məbləğ|ədv|əvəzləş.*məbl|yekun|cəm|bazası|dəyər|aksiz|yol\s*verg)/.test(k) && !/(vöen|voen|tarix|dövr|nömr|seriy|qaimə|status|ad|kodu|növ)/.test(k))
    .map(({ i }) => i);
  const numericSet = new Set(numericColIdxs);

  let rIdx = 2;
  parsedDocs.forEach(({ pld }, idx) => {
    const row = ws.getRow(rIdx);
    const vals = [
      idx + 1,
      ...portalCols.map((k, colI) => {
        const rawVal = pld?.[k];
        if (rawVal == null || rawVal === '') return '';
        if (numericSet.has(colI)) {
          const s = String(rawVal).replace(/[^\d.,\-]/g, '').replace(',', '.');
          const n = Number(s);
          if (s && Number.isFinite(n)) return Math.round(n * 100) / 100;
        }
        return String(rawVal).trim();
      }),
    ];
    vals.forEach((v, ci) => {
      const c = row.getCell(ci + 1);
      c.value = v;
      c.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      c.border = THIN_BORDER;
      if (idx % 2 === 1) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF6F9FD' } };
      if (typeof v === 'number' && ci > 0) {
        c.numFmt = '#,##0.00';
        c.alignment = { vertical: 'middle', horizontal: 'right' };
      } else {
        c.alignment = { vertical: 'middle', horizontal: ci === 0 ? 'center' : 'left' };
      }
    });
    row.height = 20;
    rIdx++;
  });

  if (parsedDocs.length > 0 && numericColIdxs.length > 0) {
    const lastRow = rIdx - 1;
    const totRow = ws.getRow(rIdx);
    totRow.getCell(2).value = `CƏMİ (${parsedDocs.length} qaimə)`;
    for (const ni of numericColIdxs) {
      const sCol = ni + 2;
      const colL = colLetter(sCol);
      const sc = totRow.getCell(sCol);
      sc.value = { formula: `SUM(${colL}2:${colL}${lastRow})` };
      sc.numFmt = '#,##0.00';
      sc.alignment = { vertical: 'middle', horizontal: 'right' };
    }
    for (let ci = 1; ci <= headers.length; ci++) {
      const c = totRow.getCell(ci);
      c.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF0F243E' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2ECF8' } };
      c.border = TOTAL_BORDER;
    }
    totRow.height = 24;
  }

  if (parsedDocs.length > 0) {
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: parsedDocs.length + 1, column: headers.length } };
  }
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  autoFitColumns(ws, 9, 44, 1);
  ws.getColumn(1).width = 6;
}

async function generateExcelBuffer({ docs = [], isbRefDocs = [], portal = null, singleDoc = false }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PortalMonitor';
  wb.created = new Date();

  const parsedDocs = docs.map((doc) => {
    let pld = {};
    try { pld = JSON.parse(doc.payload_json || '{}'); } catch (_) {}
    return { doc, pld };
  });

  const isbIndex = buildIsbIndexForExcel([...docs.filter((d) => d.portal === 'isb'), ...(isbRefDocs || [])]);
  const isEmasExport = portal === 'emas' || (parsedDocs.length > 0 && parsedDocs.every(({ doc }) => doc.portal === 'emas'));
  const isIsbIscilerExport = parsedDocs.length > 0 && parsedDocs.every(({ doc }) => doc.portal === 'isb' && doc.doc_type === 'isb_isciler');
  const isVergiEvezlesenExport = parsedDocs.length > 0 && parsedDocs.every(({ doc }) => doc.portal === 'vergi' && doc.doc_type === 'vergi_evezlesen');
  const hasFullInvoices = parsedDocs.some(({ pld }) => Boolean(pld.fullInvoice || (Array.isArray(pld.items) && pld.items.length)));

  if (singleDoc && parsedDocs.length === 1 && hasFullInvoices) {
    buildSingleInvoiceSheet(wb, parsedDocs[0].doc, parsedDocs[0].pld);
  } else if (isIsbIscilerExport) {
    buildIsbIscilerWorkbook(wb, parsedDocs);
  } else if (isVergiEvezlesenExport) {
    buildVergiEvezlesenWorkbook(wb, parsedDocs);
  } else if (isEmasExport) {
    buildEmasWorkbook(wb, parsedDocs, isbIndex);
  } else if (hasFullInvoices) {
    buildBulkInvoicesWorkbook(wb, parsedDocs);
  } else {
    buildGenericWorkbook(wb, parsedDocs);
  }

  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}

module.exports = { generateExcelBuffer };
