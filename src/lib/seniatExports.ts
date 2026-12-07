import { jsPDF } from 'jspdf';
import { ValeryAccount } from './valeryChartOfAccounts';

export type SeniatDocType = '01' | '02' | '03' | 'Z';

export interface SeniatSalesRow {
  rowNum: number;
  id: string;
  entryId?: string;
  adjustmentId?: string;
  dateIso: string; // YYYY-MM-DD
  dateDisplay: string; // DD/MM/YYYY
  rif: string;
  razonSocial: string;
  docType: SeniatDocType;
  invoiceNumber: string;
  controlNumber: string;
  affectedInvoice?: string;
  totalSalesBs: number;
  exemptBs: number;
  baseImponibleBs: number;
  aliquotPercent: number;
  ivaBs: number;
  igtfBs: number;
  ivaRetenidoClienteBs: number;
  totalUsd: number;
  isContribuyente: boolean;
  isGroupedSummary?: boolean;
  retentionVoucherNumber?: string;
  paymentMethod?: string;
  source: 'pos' | 'manual_entry' | 'nota_credito' | 'nota_debito' | 'reporte_z';
}

export interface SeniatPurchaseRow {
  rowNum: number;
  id: string;
  entryId?: string;
  dateIso: string; // YYYY-MM-DD
  dateDisplay: string; // DD/MM/YYYY
  supplierRif: string;
  supplierName: string;
  docType: '01' | '02' | '03';
  affectedDoc?: string;
  invoiceNumber: string;
  controlNumber: string;
  totalPurchaseBs: number;
  exemptBs: number;
  baseImponibleBs: number;
  aliquotPercent: number;
  ivaCreditoBs: number;
  ivaRetentionPercent: 0 | 75 | 100;
  ivaRetenidoBs: number;
  retentionVoucherNumber?: string;
  islrConceptCode?: string;
  islrPercent?: number;
  islrRetenidoBs?: number;
  totalUsd: number;
  category?: string;
}

export interface SeniatZReport {
  id?: string;
  date: string; // YYYY-MM-DD
  machineSerial: string;
  zNumber: string;
  firstInvoice: string;
  lastInvoice: string;
  exemptBs: number;
  base16Bs: number;
  iva16Bs: number;
  base8Bs: number;
  iva8Bs: number;
  igtfBs: number;
  totalBs: number;
  notes?: string;
  createdAt: string;
}

export interface SeniatVoidedForm {
  id?: string;
  date: string; // YYYY-MM-DD
  docType: '01' | '02' | '03' | 'Forma Libre';
  controlNumber: string;
  invoiceNumber?: string;
  reason: string;
  status: 'Dañada' | 'Anulada' | 'Extraviada';
  createdAt: string;
}

export interface SeniatAdjustment {
  id?: string;
  targetEntryId?: string;
  kind: 'sale_override' | 'nota_credito' | 'nota_debito' | 'purchase_override';
  date: string; // YYYY-MM-DD
  period: string; // YYYY-MM
  rif: string;
  razonSocial: string;
  docType: '01' | '02' | '03';
  invoiceNumber: string;
  controlNumber: string;
  affectedInvoice?: string;
  exemptBs: number;
  baseImponibleBs: number;
  aliquotPercent: number;
  ivaBs: number;
  igtfBs: number;
  ivaRetenidoBs: number;
  ivaRetentionPercent?: 0 | 75 | 100;
  retentionVoucherNumber?: string;
  islrConceptCode?: string;
  islrPercent?: number;
  islrRetenidoBs?: number;
  totalBs: number;
  notes?: string;
  updatedAt: string;
}

export interface SeniatRetentionItem {
  id: string;
  operationType: 'C' | 'V'; // C=Compra (retenido a proveedor), V=Venta (retenido por cliente)
  dateIso: string;
  dateDisplay: string;
  periodYYYYMM: string;
  quincena: '1ra' | '2da';
  docType: '01' | '02' | '03';
  subjectRif: string;
  subjectName: string;
  invoiceNumber: string;
  controlNumber: string;
  affectedDoc: string;
  voucherNumber: string; // AAAAMM + 8 digits = 14 chars
  totalDocBs: number;
  exemptBs: number;
  baseImponibleBs: number;
  aliquotPercent: number;
  ivaAmountBs: number;
  ivaRetentionPercent: number;
  ivaRetenidoBs: number;
  hasIvaRetention: boolean;
  hasIslrRetention: boolean;
  islrConceptCode: string;
  islrPercent: number;
  islrRetenidoBs: number;
}

export interface LibroDiarioRow {
  asientoNum: number;
  dateIso: string;
  dateDisplay: string;
  accountCode: string;
  accountName: string;
  description: string;
  reference: string;
  debeBs: number;
  haberBs: number;
}

export interface InventarioArt177Row {
  id: string;
  code: string;
  name: string;
  unit: string;
  initialUnits: number;
  inUnits: number;
  outConsumptionUnits: number;
  wasteUnits: number;
  finalUnits: number;
  unitCostBs: number;
  initialValueBs: number;
  inValueBs: number;
  outValueBs: number;
  wasteValueBs: number;
  finalValueBs: number;
}

export interface CompanyFiscalInfo {
  razonSocial: string;
  rif: string;
  periodYYYYMM: string;
  periodLabel: string;
}

export function sanitizeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function escapeXml(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function normalizeRifPortal(rif: string | undefined | null): string {
  const cleaned = (rif || 'J000000000').toUpperCase().replace(/[^VEJGPC0-9]/g, '');
  if (!cleaned) return 'J000000000';
  if (!/^[VEJGPC]/.test(cleaned)) return `V${cleaned}`;
  return cleaned;
}

export function formatRifDisplay(rif: string | undefined | null): string {
  const cleaned = (rif || '').toUpperCase().replace(/[^VEJGPC0-9]/g, '');
  if (!cleaned) return 'V-00000000-0';
  const letter = /^[VEJGPC]/.test(cleaned) ? cleaned[0] : 'V';
  const digits = /^[VEJGPC]/.test(cleaned) ? cleaned.slice(1) : cleaned;
  if (digits.length >= 9) {
    return `${letter}-${digits.slice(0, 8)}-${digits.slice(8, 9)}`;
  }
  return `${letter}-${digits}`;
}

export function isValidVenezuelanRif(rif: string): boolean {
  const cleaned = (rif || '').trim().toUpperCase().replace(/[^VEJGPC0-9]/g, '');
  return /^[VEJGPC]\d{6,9}$/.test(cleaned);
}

export function toIsoDate(ts?: any): string {
  if (!ts) return new Date().toISOString().slice(0, 10);
  if (typeof ts === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(ts)) return ts;
    const parsed = new Date(ts);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
    return new Date().toISOString().slice(0, 10);
  }
  if (typeof ts === 'object' && typeof ts.toDate === 'function') {
    const d = ts.toDate();
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  if (typeof ts === 'object' && typeof ts.seconds === 'number') {
    const d = new Date(ts.seconds * 1000);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  const parsed = new Date(ts);
  if (Number.isNaN(parsed.getTime())) return new Date().toISOString().slice(0, 10);
  return parsed.toISOString().slice(0, 10);
}

export function formatDateDdMmYyyy(isoOrTs?: string): string {
  const iso = toIsoDate(isoOrTs);
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export function getPeriodLabelEs(periodYYYYMM: string): string {
  if (!/^\d{4}-\d{2}$/.test(periodYYYYMM)) return periodYYYYMM;
  const [year, month] = periodYYYYMM.split('-').map(Number);
  const months = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];
  return `${months[(month - 1) % 12] || month} ${year}`;
}

export function getQuincenaFromDate(dateIso: string): '1ra' | '2da' {
  const day = Number((dateIso || '').slice(8, 10)) || 1;
  return day <= 15 ? '1ra' : '2da';
}

export function generateRetentionVoucherNumber(periodYYYYMM: string, sequence: number): string {
  const compactPeriod = periodYYYYMM.replace('-', '').slice(0, 6);
  const seqStr = String(Math.max(1, sequence)).padStart(8, '0');
  return `${compactPeriod}${seqStr}`;
}

export function formatBsPlain(val: number): string {
  const num = Number.isFinite(val) ? val : 0;
  return num.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatFixedDot(val: number): string {
  const num = Number.isFinite(val) ? val : 0;
  return num.toFixed(2);
}

function downloadBlob(content: string | Blob, filename: string, mimeType: string) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Art. 76 y 77 Reglamento IVA:
 * Contribuyentes (RIF J-, G-, o marcado contribuyente) detallados línea por línea.
 * No Contribuyentes (Consumidor Final / V- sin RIF jurídico) agrupados por día desde N° inicial hasta N° final.
 */
export function buildMixtoSalesRows(detailedRows: SeniatSalesRow[]): SeniatSalesRow[] {
  const contribuyentes: SeniatSalesRow[] = [];
  const noContribByDay = new Map<string, SeniatSalesRow[]>();

  for (const row of detailedRows) {
    if (row.isContribuyente || row.docType === '02' || row.docType === '03' || row.docType === 'Z') {
      contribuyentes.push({ ...row });
    } else {
      const list = noContribByDay.get(row.dateIso) || [];
      list.push(row);
      noContribByDay.set(row.dateIso, list);
    }
  }

  const groupedNoContrib: SeniatSalesRow[] = [];
  noContribByDay.forEach((rows, dateIso) => {
    const sorted = [...rows].sort((a, b) => a.invoiceNumber.localeCompare(b.invoiceNumber));
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const sum = (fn: (r: SeniatSalesRow) => number) => sorted.reduce((acc, r) => acc + fn(r), 0);

    groupedNoContrib.push({
      rowNum: 0,
      id: `mixto-${dateIso}`,
      dateIso,
      dateDisplay: first.dateDisplay,
      rif: 'NO CONTRIBUYENTES',
      razonSocial: `Resumen Diario No Contribuyentes (${sorted.length} ops.)`,
      docType: '01',
      invoiceNumber:
        sorted.length === 1
          ? first.invoiceNumber
          : `${first.invoiceNumber} al ${last.invoiceNumber}`,
      controlNumber:
        sorted.length === 1
          ? first.controlNumber
          : `${first.controlNumber} al ${last.controlNumber}`,
      totalSalesBs: sum(r => r.totalSalesBs),
      exemptBs: sum(r => r.exemptBs),
      baseImponibleBs: sum(r => r.baseImponibleBs),
      aliquotPercent: first.aliquotPercent,
      ivaBs: sum(r => r.ivaBs),
      igtfBs: sum(r => r.igtfBs),
      ivaRetenidoClienteBs: sum(r => r.ivaRetenidoClienteBs),
      totalUsd: sum(r => r.totalUsd),
      isContribuyente: false,
      isGroupedSummary: true,
      source: 'pos'
    });
  });

  const combined = [...contribuyentes, ...groupedNoContrib].sort((a, b) =>
    a.dateIso.localeCompare(b.dateIso)
  );
  return combined.map((r, idx) => ({ ...r, rowNum: idx + 1 }));
}

export interface AliquotSummaryRow {
  label: string;
  aliquot: number;
  count: number;
  totalSalesBs: number;
  exemptBs: number;
  baseImponibleBs: number;
  ivaBs: number;
  igtfBs: number;
  ivaRetenidoBs: number;
}

export function buildSalesAliquotSummary(rows: SeniatSalesRow[]): AliquotSummaryRow[] {
  const buckets = new Map<string, AliquotSummaryRow>();

  const getBucketKey = (r: SeniatSalesRow) => {
    if (r.docType === '03') return 'NC';
    if (r.aliquotPercent === 16) return '16';
    if (r.aliquotPercent === 8) return '8';
    return '0';
  };

  const labels: Record<string, { label: string; aliquot: number }> = {
    '16': { label: 'Ventas Internas Gravadas Alícuota General (16%)', aliquot: 16 },
    '8': { label: 'Ventas Internas Gravadas Alícuota Reducida (8%)', aliquot: 8 },
    '0': { label: 'Ventas Internas Exentas / No Gravadas (0%)', aliquot: 0 },
    NC: { label: 'Notas de Crédito / Devoluciones (Doc. 03)', aliquot: 16 }
  };

  for (const r of rows) {
    const key = getBucketKey(r);
    const sign = r.docType === '03' ? -1 : 1;
    const current = buckets.get(key) || {
      label: labels[key].label,
      aliquot: labels[key].aliquot,
      count: 0,
      totalSalesBs: 0,
      exemptBs: 0,
      baseImponibleBs: 0,
      ivaBs: 0,
      igtfBs: 0,
      ivaRetenidoBs: 0
    };
    current.count += 1;
    current.totalSalesBs += sign * Math.abs(r.totalSalesBs);
    current.exemptBs += sign * Math.abs(r.exemptBs);
    current.baseImponibleBs += sign * Math.abs(r.baseImponibleBs);
    current.ivaBs += sign * Math.abs(r.ivaBs);
    current.igtfBs += sign * Math.abs(r.igtfBs);
    current.ivaRetenidoBs += sign * Math.abs(r.ivaRetenidoClienteBs);
    buckets.set(key, current);
  }

  return ['16', '8', '0', 'NC']
    .map(k => buckets.get(k))
    .filter((v): v is AliquotSummaryRow => Boolean(v));
}

// =========================================================================
// EXPORTACIÓN LIBRO DE VENTAS SENIAT (CSV & PDF OFICIAL)
// =========================================================================
export function exportLibroVentasCsv(
  rows: SeniatSalesRow[],
  company: CompanyFiscalInfo,
  modeLabel: string
) {
  const lines: string[] = [
    [
      sanitizeCsvCell(`LIBRO DE VENTAS SENIAT - MODO ${modeLabel.toUpperCase()}`),
      sanitizeCsvCell(`RAZON SOCIAL: ${company.razonSocial}`),
      sanitizeCsvCell(`RIF: ${company.rif}`),
      sanitizeCsvCell(`PERIODO: ${company.periodLabel}`)
    ].join(';'),
    [
      '# Renglon',
      'Fecha',
      'RIF / C.I.',
      'Razon Social',
      'Tipo Doc',
      'N° Factura',
      'N° Control',
      'Factura Afectada',
      'Total Ventas (Bs)',
      'Exento (Bs)',
      'Base Imponible (Bs)',
      'Alicuota %',
      'IVA (Bs)',
      'IGTF 3% (Bs)',
      'IVA Retenido por Clientes (Bs)',
      'Referencia USD'
    ]
      .map(sanitizeCsvCell)
      .join(';')
  ];

  let totVentas = 0;
  let totExento = 0;
  let totBase = 0;
  let totIva = 0;
  let totIgtf = 0;
  let totRet = 0;

  rows.forEach((r, idx) => {
    const sign = r.docType === '03' ? -1 : 1;
    const v = sign * Math.abs(r.totalSalesBs);
    const ex = sign * Math.abs(r.exemptBs);
    const ba = sign * Math.abs(r.baseImponibleBs);
    const iv = sign * Math.abs(r.ivaBs);
    const ig = sign * Math.abs(r.igtfBs);
    const rt = sign * Math.abs(r.ivaRetenidoClienteBs);

    totVentas += v;
    totExento += ex;
    totBase += ba;
    totIva += iv;
    totIgtf += ig;
    totRet += rt;

    lines.push(
      [
        idx + 1,
        r.dateDisplay,
        r.rif,
        r.razonSocial,
        r.docType,
        r.invoiceNumber,
        r.controlNumber,
        r.affectedInvoice || '',
        formatFixedDot(v),
        formatFixedDot(ex),
        formatFixedDot(ba),
        `${r.aliquotPercent}%`,
        formatFixedDot(iv),
        formatFixedDot(ig),
        formatFixedDot(rt),
        formatFixedDot(sign * Math.abs(r.totalUsd))
      ]
        .map(sanitizeCsvCell)
        .join(';')
    );
  });

  lines.push(
    [
      '',
      '',
      '',
      'TOTALES DEL PERIODO',
      '',
      '',
      '',
      '',
      formatFixedDot(totVentas),
      formatFixedDot(totExento),
      formatFixedDot(totBase),
      '',
      formatFixedDot(totIva),
      formatFixedDot(totIgtf),
      formatFixedDot(totRet),
      ''
    ]
      .map(sanitizeCsvCell)
      .join(';')
  );

  downloadBlob(
    '\uFEFF' + lines.join('\r\n'),
    `LIBRO_VENTAS_SENIAT_${company.periodYYYYMM}_${modeLabel.replace(/\s+/g, '_')}.csv`,
    'text/csv;charset=utf-8;'
  );
}

export function exportLibroVentasPdf(
  rows: SeniatSalesRow[],
  company: CompanyFiscalInfo,
  modeLabel: string
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 10;

  const colWidths = [8, 17, 22, 42, 10, 22, 22, 24, 21, 24, 11, 21, 17, 18];
  const headers = [
    '#',
    'Fecha',
    'RIF/C.I.',
    'Razón Social',
    'Tipo',
    'N° Factura',
    'N° Control',
    'Total Bs.',
    'Exento Bs.',
    'Base Imp. Bs.',
    '%',
    'IVA Bs.',
    'IGTF 3%',
    'IVA Ret.'
  ];

  const drawHeader = (pageNum: number) => {
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 26, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(`LIBRO DE VENTAS SENIAT (${modeLabel.toUpperCase()})`, margin, 9);
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(`Razón Social: ${company.razonSocial}   |   RIF: ${company.rif}`, margin, 15.5);
    doc.text(
      `Período Impositivo: ${company.periodLabel} (${company.periodYYYYMM})   |   Art. 76-77 Regl. IVA   |   Pág. ${pageNum}`,
      margin,
      21
    );

    // Table header
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, 28, pageWidth - margin * 2, 7, 'F');
    doc.setTextColor(30, 41, 59);
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(6.8);

    let x = margin + 1;
    headers.forEach((h, idx) => {
      const isRight = idx >= 7 && idx !== 10;
      if (isRight) {
        doc.text(h, x + colWidths[idx] - 2, 32.8, { align: 'right' });
      } else {
        doc.text(h, x, 32.8);
      }
      x += colWidths[idx];
    });
  };

  let pageNum = 1;
  drawHeader(pageNum);
  let y = 39;

  let totVentas = 0;
  let totExento = 0;
  let totBase = 0;
  let totIva = 0;
  let totIgtf = 0;
  let totRet = 0;

  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(30, 41, 59);

  rows.forEach((r, idx) => {
    if (y > pageHeight - 24) {
      doc.addPage();
      pageNum += 1;
      drawHeader(pageNum);
      y = 39;
      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(6.6);
      doc.setTextColor(30, 41, 59);
    }

    const sign = r.docType === '03' ? -1 : 1;
    const v = sign * Math.abs(r.totalSalesBs);
    const ex = sign * Math.abs(r.exemptBs);
    const ba = sign * Math.abs(r.baseImponibleBs);
    const iv = sign * Math.abs(r.ivaBs);
    const ig = sign * Math.abs(r.igtfBs);
    const rt = sign * Math.abs(r.ivaRetenidoClienteBs);

    totVentas += v;
    totExento += ex;
    totBase += ba;
    totIva += iv;
    totIgtf += ig;
    totRet += rt;

    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y - 3.6, pageWidth - margin * 2, 5.2, 'F');
    }

    const cells = [
      String(idx + 1),
      r.dateDisplay,
      r.rif.slice(0, 14),
      r.razonSocial.slice(0, 26),
      r.docType,
      r.invoiceNumber.slice(0, 15),
      r.controlNumber.slice(0, 15),
      formatBsPlain(v),
      formatBsPlain(ex),
      formatBsPlain(ba),
      `${r.aliquotPercent}%`,
      formatBsPlain(iv),
      formatBsPlain(ig),
      formatBsPlain(rt)
    ];

    let x = margin + 1;
    cells.forEach((cell, cIdx) => {
      const isRight = cIdx >= 7 && cIdx !== 10;
      if (isRight) {
        doc.text(cell, x + colWidths[cIdx] - 2, y, { align: 'right' });
      } else {
        doc.text(cell, x, y);
      }
      x += colWidths[cIdx];
    });

    y += 5.2;
  });

  // Footer Totals
  if (y > pageHeight - 20) {
    doc.addPage();
    pageNum += 1;
    drawHeader(pageNum);
    y = 39;
  }

  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y, pageWidth - margin * 2, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(7.2);

  doc.text(`TOTALES (${rows.length} registros)`, margin + 3, y + 5.2);

  const totalPositions = [
    { col: 7, val: formatBsPlain(totVentas) },
    { col: 8, val: formatBsPlain(totExento) },
    { col: 9, val: formatBsPlain(totBase) },
    { col: 11, val: formatBsPlain(totIva) },
    { col: 12, val: formatBsPlain(totIgtf) },
    { col: 13, val: formatBsPlain(totRet) }
  ];

  totalPositions.forEach(({ col, val }) => {
    const startX = margin + 1 + colWidths.slice(0, col).reduce((a, b) => a + b, 0);
    doc.text(val, startX + colWidths[col] - 2, y + 5.2, { align: 'right' });
  });

  doc.save(`LIBRO_VENTAS_SENIAT_${company.periodYYYYMM}.pdf`);
}

// =========================================================================
// EXPORTACIÓN LIBRO DE COMPRAS FISCAL (Art. 75 Reglamento IVA)
// =========================================================================
export function exportLibroComprasCsv(rows: SeniatPurchaseRow[], company: CompanyFiscalInfo) {
  const lines: string[] = [
    [
      sanitizeCsvCell('LIBRO DE COMPRAS FISCAL SENIAT (ART. 75 REGLAMENTO IVA)'),
      sanitizeCsvCell(`RAZON SOCIAL: ${company.razonSocial}`),
      sanitizeCsvCell(`RIF: ${company.rif}`),
      sanitizeCsvCell(`PERIODO: ${company.periodLabel}`)
    ].join(';'),
    [
      '# Renglon',
      'Fecha',
      'RIF Proveedor',
      'Razon Social Proveedor',
      'Tipo Doc',
      'Doc Afectado',
      'N° Factura',
      'N° Control',
      'Total Compras (Bs)',
      'Exento / Sin Derecho Credito (Bs)',
      'Base Imponible (Bs)',
      'Alicuota %',
      'IVA Credito Fiscal (Bs)',
      '% Retencion IVA',
      'IVA Retenido (Bs)',
      'N° Comprobante Retencion'
    ]
      .map(sanitizeCsvCell)
      .join(';')
  ];

  let totCompras = 0;
  let totExento = 0;
  let totBase = 0;
  let totIva = 0;
  let totRet = 0;

  rows.forEach((r, idx) => {
    const sign = r.docType === '03' ? -1 : 1;
    const tc = sign * Math.abs(r.totalPurchaseBs);
    const ex = sign * Math.abs(r.exemptBs);
    const ba = sign * Math.abs(r.baseImponibleBs);
    const iv = sign * Math.abs(r.ivaCreditoBs);
    const rt = sign * Math.abs(r.ivaRetenidoBs);

    totCompras += tc;
    totExento += ex;
    totBase += ba;
    totIva += iv;
    totRet += rt;

    lines.push(
      [
        idx + 1,
        r.dateDisplay,
        r.supplierRif,
        r.supplierName,
        r.docType,
        r.affectedDoc || '',
        r.invoiceNumber,
        r.controlNumber,
        formatFixedDot(tc),
        formatFixedDot(ex),
        formatFixedDot(ba),
        `${r.aliquotPercent}%`,
        formatFixedDot(iv),
        `${r.ivaRetentionPercent}%`,
        formatFixedDot(rt),
        r.retentionVoucherNumber || ''
      ]
        .map(sanitizeCsvCell)
        .join(';')
    );
  });

  lines.push(
    [
      '',
      '',
      '',
      'TOTALES DEL PERIODO',
      '',
      '',
      '',
      '',
      formatFixedDot(totCompras),
      formatFixedDot(totExento),
      formatFixedDot(totBase),
      '',
      formatFixedDot(totIva),
      '',
      formatFixedDot(totRet),
      ''
    ]
      .map(sanitizeCsvCell)
      .join(';')
  );

  downloadBlob(
    '\uFEFF' + lines.join('\r\n'),
    `LIBRO_COMPRAS_SENIAT_${company.periodYYYYMM}.csv`,
    'text/csv;charset=utf-8;'
  );
}

export function exportLibroComprasPdf(rows: SeniatPurchaseRow[], company: CompanyFiscalInfo) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 10;

  const colWidths = [8, 17, 22, 42, 10, 21, 21, 24, 21, 24, 11, 21, 13, 22];
  const headers = [
    '#',
    'Fecha',
    'RIF Prov.',
    'Razón Social',
    'Tipo',
    'N° Factura',
    'N° Control',
    'Total Bs.',
    'Exento Bs.',
    'Base Imp. Bs.',
    '%',
    'IVA Créd.',
    '%Ret',
    'IVA Ret.'
  ];

  const drawHeader = (pageNum: number) => {
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 26, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('LIBRO DE COMPRAS FISCAL SENIAT (ART. 75 REGLAMENTO IVA)', margin, 9);
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(`Razón Social: ${company.razonSocial}   |   RIF: ${company.rif}`, margin, 15.5);
    doc.text(
      `Período Impositivo: ${company.periodLabel} (${company.periodYYYYMM})   |   Pág. ${pageNum}`,
      margin,
      21
    );

    doc.setFillColor(241, 245, 249);
    doc.rect(margin, 28, pageWidth - margin * 2, 7, 'F');
    doc.setTextColor(30, 41, 59);
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(6.8);

    let x = margin + 1;
    headers.forEach((h, idx) => {
      const isRight = idx >= 7 && idx !== 10 && idx !== 12;
      if (isRight) {
        doc.text(h, x + colWidths[idx] - 2, 32.8, { align: 'right' });
      } else {
        doc.text(h, x, 32.8);
      }
      x += colWidths[idx];
    });
  };

  let pageNum = 1;
  drawHeader(pageNum);
  let y = 39;

  let totCompras = 0;
  let totExento = 0;
  let totBase = 0;
  let totIva = 0;
  let totRet = 0;

  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(30, 41, 59);

  rows.forEach((r, idx) => {
    if (y > pageHeight - 24) {
      doc.addPage();
      pageNum += 1;
      drawHeader(pageNum);
      y = 39;
      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(6.6);
      doc.setTextColor(30, 41, 59);
    }

    const sign = r.docType === '03' ? -1 : 1;
    const tc = sign * Math.abs(r.totalPurchaseBs);
    const ex = sign * Math.abs(r.exemptBs);
    const ba = sign * Math.abs(r.baseImponibleBs);
    const iv = sign * Math.abs(r.ivaCreditoBs);
    const rt = sign * Math.abs(r.ivaRetenidoBs);

    totCompras += tc;
    totExento += ex;
    totBase += ba;
    totIva += iv;
    totRet += rt;

    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y - 3.6, pageWidth - margin * 2, 5.2, 'F');
    }

    const cells = [
      String(idx + 1),
      r.dateDisplay,
      r.supplierRif.slice(0, 14),
      r.supplierName.slice(0, 26),
      r.docType,
      r.invoiceNumber.slice(0, 15),
      r.controlNumber.slice(0, 15),
      formatBsPlain(tc),
      formatBsPlain(ex),
      formatBsPlain(ba),
      `${r.aliquotPercent}%`,
      formatBsPlain(iv),
      `${r.ivaRetentionPercent}%`,
      formatBsPlain(rt)
    ];

    let x = margin + 1;
    cells.forEach((cell, cIdx) => {
      const isRight = cIdx >= 7 && cIdx !== 10 && cIdx !== 12;
      if (isRight) {
        doc.text(cell, x + colWidths[cIdx] - 2, y, { align: 'right' });
      } else {
        doc.text(cell, x, y);
      }
      x += colWidths[cIdx];
    });

    y += 5.2;
  });

  if (y > pageHeight - 20) {
    doc.addPage();
    pageNum += 1;
    drawHeader(pageNum);
    y = 39;
  }

  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y, pageWidth - margin * 2, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text(`TOTALES (${rows.length} facturas)`, margin + 3, y + 5.2);

  const totalPositions = [
    { col: 7, val: formatBsPlain(totCompras) },
    { col: 8, val: formatBsPlain(totExento) },
    { col: 9, val: formatBsPlain(totBase) },
    { col: 11, val: formatBsPlain(totIva) },
    { col: 13, val: formatBsPlain(totRet) }
  ];

  totalPositions.forEach(({ col, val }) => {
    const startX = margin + 1 + colWidths.slice(0, col).reduce((a, b) => a + b, 0);
    doc.text(val, startX + colWidths[col] - 2, y + 5.2, { align: 'right' });
  });

  doc.save(`LIBRO_COMPRAS_SENIAT_${company.periodYYYYMM}.pdf`);
}

// =========================================================================
// EXPORTACIÓN TXT RETENCIONES IVA (16 COLUMNAS SENIAT SIN ENCABEZADO)
// =========================================================================
export function exportSeniatIvaRetentionsTxt(
  items: SeniatRetentionItem[],
  company: CompanyFiscalInfo,
  quincenaLabel: string
) {
  const rifAgente = normalizeRifPortal(company.rif);
  const ivaItems = items.filter(i => i.hasIvaRetention && i.ivaRetenidoBs > 0);

  const lines = ivaItems.map((item, idx) => {
    const voucher =
      item.voucherNumber && /^\d{14}$/.test(item.voucherNumber)
        ? item.voucherNumber
        : generateRetentionVoucherNumber(item.periodYYYYMM || company.periodYYYYMM, idx + 1);

    const cols = [
      rifAgente, // 1. RIF Agente Retención
      (item.periodYYYYMM || company.periodYYYYMM).replace('-', '').slice(0, 6), // 2. Período AAAAMM
      item.dateIso, // 3. Fecha Documento AAAA-MM-DD
      item.operationType, // 4. Tipo Operación (C / V)
      item.docType, // 5. Tipo Documento (01 / 02 / 03)
      normalizeRifPortal(item.subjectRif), // 6. RIF Sujeto Retenido
      (item.invoiceNumber || '0').replace(/\s+/g, ''), // 7. N° Documento
      (item.controlNumber || '00-000000').replace(/\s+/g, ''), // 8. N° Control
      formatFixedDot(item.totalDocBs), // 9. Monto Total Documento (Bs)
      formatFixedDot(item.baseImponibleBs), // 10. Base Imponible (Bs)
      formatFixedDot(item.ivaRetenidoBs), // 11. Monto IVA Retenido (Bs)
      item.docType === '01' ? '0' : (item.affectedDoc || '0').replace(/\s+/g, ''), // 12. Doc Afectado
      voucher, // 13. N° Comprobante (AAAAMM + 8 dígitos)
      formatFixedDot(item.exemptBs), // 14. Monto Exento IVA (Bs)
      formatFixedDot(item.aliquotPercent), // 15. Alícuota
      '0' // 16. N° Expediente
    ];

    return cols.join('\t');
  });

  const content = lines.join('\r\n');
  downloadBlob(
    content,
    `RETENCIONES_IVA_SENIAT_${company.periodYYYYMM.replace('-', '')}_${quincenaLabel}.txt`,
    'text/plain;charset=utf-8;'
  );
}

// =========================================================================
// EXPORTACIÓN XML RETENCIONES ISLR (DECRETO 1.808 SENIAT)
// =========================================================================
export function exportSeniatIslrRetentionsXml(
  items: SeniatRetentionItem[],
  company: CompanyFiscalInfo,
  quincenaLabel: string
) {
  const rifAgente = normalizeRifPortal(company.rif);
  const periodo = company.periodYYYYMM.replace('-', '').slice(0, 6);
  const islrItems = items.filter(i => i.hasIslrRetention && (i.islrRetenidoBs > 0 || i.islrPercent > 0));

  let xml = `<?xml version="1.0" encoding="ISO-8859-1"?>\n`;
  xml += `<RelacionRetencionesISLR RifAgente="${escapeXml(rifAgente)}" Periodo="${escapeXml(periodo)}">\n`;

  islrItems.forEach(item => {
    xml += `  <DetalleRetencion>\n`;
    xml += `    <RifRetenido>${escapeXml(normalizeRifPortal(item.subjectRif))}</RifRetenido>\n`;
    xml += `    <NumeroFactura>${escapeXml((item.invoiceNumber || '0').replace(/\s+/g, ''))}</NumeroFactura>\n`;
    xml += `    <NumeroControl>${escapeXml((item.controlNumber || '00-000000').replace(/\s+/g, ''))}</NumeroControl>\n`;
    xml += `    <FechaOperacion>${escapeXml(item.dateDisplay)}</FechaOperacion>\n`;
    xml += `    <CodigoConcepto>${escapeXml(item.islrConceptCode || '053')}</CodigoConcepto>\n`;
    xml += `    <MontoOperacion>${formatFixedDot(item.baseImponibleBs > 0 ? item.baseImponibleBs : item.totalDocBs)}</MontoOperacion>\n`;
    xml += `    <PorcentajeRetencion>${formatFixedDot(item.islrPercent)}</PorcentajeRetencion>\n`;
    xml += `  </DetalleRetencion>\n`;
  });

  xml += `</RelacionRetencionesISLR>\n`;

  downloadBlob(
    xml,
    `RETENCIONES_ISLR_SENIAT_${periodo}_${quincenaLabel}.xml`,
    'application/xml;charset=utf-8;'
  );
}

// =========================================================================
// EXPORTACIONES PLAN DE CUENTAS, LIBRO DIARIO E INVENTARIO ART. 177
// =========================================================================
export function exportValeryChartCsv(accounts: ValeryAccount[]) {
  const lines = [
    ['Codigo', 'Nombre de Cuenta Nominal', 'Clase', 'Grupo', 'Naturaleza', 'Categoria Libro Mayor']
      .map(sanitizeCsvCell)
      .join(';')
  ];
  accounts.forEach(a => {
    lines.push(
      [a.code, a.name, a.accountClass, a.groupLabel, a.nature, a.ledgerCategory || '']
        .map(sanitizeCsvCell)
        .join(';')
    );
  });
  downloadBlob(
    '\uFEFF' + lines.join('\r\n'),
    `PLAN_CUENTAS_NOMINALES_VALERY_${accounts.length}.csv`,
    'text/csv;charset=utf-8;'
  );
}

export function exportLibroDiarioCsv(rows: LibroDiarioRow[], company: CompanyFiscalInfo) {
  const lines = [
    [
      sanitizeCsvCell('LIBRO DIARIO CONTABLE (BS.)'),
      sanitizeCsvCell(`RAZON SOCIAL: ${company.razonSocial}`),
      sanitizeCsvCell(`RIF: ${company.rif}`),
      sanitizeCsvCell(`PERIODO: ${company.periodLabel}`)
    ].join(';'),
    ['Asiento #', 'Fecha', 'Codigo Cuenta', 'Cuenta Contable', 'Descripcion / Glosa', 'Referencia', 'Debe (Bs)', 'Haber (Bs)']
      .map(sanitizeCsvCell)
      .join(';')
  ];

  let totalDebe = 0;
  let totalHaber = 0;
  rows.forEach(r => {
    totalDebe += r.debeBs;
    totalHaber += r.haberBs;
    lines.push(
      [
        r.asientoNum,
        r.dateDisplay,
        r.accountCode,
        r.accountName,
        r.description,
        r.reference,
        formatFixedDot(r.debeBs),
        formatFixedDot(r.haberBs)
      ]
        .map(sanitizeCsvCell)
        .join(';')
    );
  });

  lines.push(
    ['', '', '', 'SUMAS IGUALES', '', '', formatFixedDot(totalDebe), formatFixedDot(totalHaber)]
      .map(sanitizeCsvCell)
      .join(';')
  );

  downloadBlob(
    '\uFEFF' + lines.join('\r\n'),
    `LIBRO_DIARIO_${company.periodYYYYMM}.csv`,
    'text/csv;charset=utf-8;'
  );
}

export function exportInventarioArt177Csv(rows: InventarioArt177Row[], company: CompanyFiscalInfo) {
  const lines = [
    [
      sanitizeCsvCell('REGISTRO DETALLADO DE INVENTARIO VALORIZADO - ART. 177 REGLAMENTO ISLR'),
      sanitizeCsvCell(`RAZON SOCIAL: ${company.razonSocial}`),
      sanitizeCsvCell(`RIF: ${company.rif}`),
      sanitizeCsvCell(`PERIODO: ${company.periodLabel}`)
    ].join(';'),
    [
      'Codigo',
      'Insumo / Articulo',
      'Unidad',
      'Saldo Inicial (Unid)',
      'Entradas / Compras (Unid)',
      'Salidas / Consumo Cocina (Unid)',
      'Mermas / Desperdicio (Unid)',
      'Saldo Final (Unid)',
      'Costo Unitario (Bs)',
      'Valor Inicial (Bs)',
      'Valor Entradas (Bs)',
      'Valor Salidas (Bs)',
      'Valor Mermas (Bs)',
      'Valor Final (Bs)'
    ]
      .map(sanitizeCsvCell)
      .join(';')
  ];

  rows.forEach(r => {
    lines.push(
      [
        r.code,
        r.name,
        r.unit,
        formatFixedDot(r.initialUnits),
        formatFixedDot(r.inUnits),
        formatFixedDot(r.outConsumptionUnits),
        formatFixedDot(r.wasteUnits),
        formatFixedDot(r.finalUnits),
        formatFixedDot(r.unitCostBs),
        formatFixedDot(r.initialValueBs),
        formatFixedDot(r.inValueBs),
        formatFixedDot(r.outValueBs),
        formatFixedDot(r.wasteValueBs),
        formatFixedDot(r.finalValueBs)
      ]
        .map(sanitizeCsvCell)
        .join(';')
    );
  });

  downloadBlob(
    '\uFEFF' + lines.join('\r\n'),
    `INVENTARIO_ART177_ISLR_${company.periodYYYYMM}.csv`,
    'text/csv;charset=utf-8;'
  );
}

export function exportInventarioArt177Pdf(rows: InventarioArt177Row[], company: CompanyFiscalInfo) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 10;

  const colWidths = [16, 48, 14, 18, 18, 22, 18, 18, 24, 24, 24, 33];
  const headers = [
    'Cód.',
    'Insumo / Descripción',
    'Und.',
    'Inicial',
    'Entradas',
    'Cons. Int.',
    'Mermas',
    'Final',
    'Costo U. Bs',
    'Val. Inicial',
    'Val. Sal/Mer',
    'Valor Final Bs.'
  ];

  const drawHeader = (pageNum: number) => {
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 26, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('CONTROL DE INVENTARIO VALORIZADO (ART. 177 REGLAMENTO ISLR)', margin, 9);
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(`Razón Social: ${company.razonSocial}   |   RIF: ${company.rif}`, margin, 15.5);
    doc.text(
      `Período: ${company.periodLabel} (${company.periodYYYYMM})   |   Método: Costo Promedio Ponderado   |   Pág. ${pageNum}`,
      margin,
      21
    );

    doc.setFillColor(241, 245, 249);
    doc.rect(margin, 28, pageWidth - margin * 2, 7, 'F');
    doc.setTextColor(30, 41, 59);
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(6.8);

    let x = margin + 1;
    headers.forEach((h, idx) => {
      if (idx >= 3) {
        doc.text(h, x + colWidths[idx] - 2, 32.8, { align: 'right' });
      } else {
        doc.text(h, x, 32.8);
      }
      x += colWidths[idx];
    });
  };

  let pageNum = 1;
  drawHeader(pageNum);
  let y = 39;

  let totInitVal = 0;
  let totOutVal = 0;
  let totFinalVal = 0;

  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(30, 41, 59);

  rows.forEach((r, idx) => {
    if (y > pageHeight - 22) {
      doc.addPage();
      pageNum += 1;
      drawHeader(pageNum);
      y = 39;
      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(30, 41, 59);
    }

    totInitVal += r.initialValueBs;
    totOutVal += r.outValueBs + r.wasteValueBs;
    totFinalVal += r.finalValueBs;

    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y - 3.6, pageWidth - margin * 2, 5.2, 'F');
    }

    const cells = [
      r.code,
      r.name.slice(0, 30),
      r.unit,
      formatBsPlain(r.initialUnits),
      formatBsPlain(r.inUnits),
      formatBsPlain(r.outConsumptionUnits),
      formatBsPlain(r.wasteUnits),
      formatBsPlain(r.finalUnits),
      formatBsPlain(r.unitCostBs),
      formatBsPlain(r.initialValueBs),
      formatBsPlain(r.outValueBs + r.wasteValueBs),
      formatBsPlain(r.finalValueBs)
    ];

    let x = margin + 1;
    cells.forEach((cell, cIdx) => {
      if (cIdx >= 3) {
        doc.text(cell, x + colWidths[cIdx] - 2, y, { align: 'right' });
      } else {
        doc.text(cell, x, y);
      }
      x += colWidths[cIdx];
    });
    y += 5.2;
  });

  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y + 1, pageWidth - margin * 2, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.text(`TOTALES INVENTARIO (${rows.length} artículos)`, margin + 3, y + 6.2);

  const totals = [
    { col: 9, val: formatBsPlain(totInitVal) },
    { col: 10, val: formatBsPlain(totOutVal) },
    { col: 11, val: formatBsPlain(totFinalVal) }
  ];
  totals.forEach(({ col, val }) => {
    const startX = margin + 1 + colWidths.slice(0, col).reduce((a, b) => a + b, 0);
    doc.text(val, startX + colWidths[col] - 2, y + 6.2, { align: 'right' });
  });

  doc.save(`INVENTARIO_ART177_ISLR_${company.periodYYYYMM}.pdf`);
}

// =========================================================================
// CALENDARIO DE CONTRIBUYENTES ESPECIALES & ORDINARIOS SENIAT (TERMINAL RIF 0-9)
// =========================================================================
export interface SeniatCalendarEntry {
  terminalDigit: number;
  special1raDueDate: string; // Para 2da quincena del mes anterior (vence días 1-15)
  special2daDueDate: string; // Para 1ra quincena del mes actual (vence días 16-fin)
  ordinarioForma30DueDate: string; // Hasta los primeros 15 días hábiles del mes siguiente
  obligations: string;
}

function nextBusinessDay(year: number, month1Based: number, day: number): string {
  const daysInMonth = new Date(year, month1Based, 0).getDate();
  const clampedDay = Math.min(Math.max(1, day), daysInMonth);
  const dt = new Date(year, month1Based - 1, clampedDay);
  while (dt.getDay() === 0 || dt.getDay() === 6) {
    dt.setDate(dt.getDate() + 1);
  }
  const d = String(dt.getDate()).padStart(2, '0');
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const y = dt.getFullYear();
  return `${d}/${m}/${y}`;
}

export function getSeniatCalendarForPeriod(periodYYYYMM: string): SeniatCalendarEntry[] {
  const [yStr, mStr] = (periodYYYYMM || new Date().toISOString().slice(0, 7)).split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const month = Number(mStr) || new Date().getMonth() + 1;

  // Next month for Forma 30 ordinary taxpayers
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextMonthYear = month === 12 ? year + 1 : year;

  // Distribución oficial típica de terminales RIF SENIAT en pares por día hábil de cada quincena
  const firstQuincenaBaseDayByDigit: Record<number, number> = {
    1: 3, 4: 3,
    2: 5, 8: 5,
    3: 7, 7: 7,
    5: 10, 9: 10,
    0: 13, 6: 13
  };
  const secondQuincenaBaseDayByDigit: Record<number, number> = {
    1: 17, 4: 17,
    2: 19, 8: 19,
    3: 21, 7: 21,
    5: 24, 9: 24,
    0: 27, 6: 27
  };

  const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  return digits.map(digit => ({
    terminalDigit: digit,
    special1raDueDate: nextBusinessDay(year, month, firstQuincenaBaseDayByDigit[digit]),
    special2daDueDate: nextBusinessDay(year, month, secondQuincenaBaseDayByDigit[digit]),
    ordinarioForma30DueDate: nextBusinessDay(nextMonthYear, nextMonth, 15),
    obligations: 'IVA Quincenal + Retenciones IVA/ISLR + IGTF 3% + Anticipo ISLR'
  }));
}

export function extractRifTerminalDigit(rif: string): number | null {
  const digits = (rif || '').replace(/\D/g, '');
  if (!digits) return null;
  const last = Number(digits[digits.length - 1]);
  return Number.isFinite(last) ? last : null;
}

export const ISLR_DECRETO_1808_CONCEPTS = [
  { code: '053', label: '053 - Compra de Bienes Muebles / Insumos PJ (2%)' },
  { code: '055', label: '055 - Servicios Prestados por Persona Jurídica (2%)' },
  { code: '054', label: '054 - Servicios Prestados por Persona Natural (1%)' },
  { code: '001', label: '001 - Honorarios Profesionales PN Residente (3%)' },
  { code: '003', label: '003 - Honorarios Profesionales PJ Domiciliada (5%)' },
  { code: '071', label: '071 - Fletes y Transporte PJ Domiciliada (3%)' },
  { code: '075', label: '075 - Arrendamiento Inmuebles PJ Domiciliada (5%)' },
  { code: '081', label: '081 - Publicidad y Propaganda PJ (5%)' },
  { code: '085', label: '085 - Mantenimiento y Reparación PJ (2%)' }
];
