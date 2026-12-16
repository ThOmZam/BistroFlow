import { jsPDF } from 'jspdf';
import { sanitizeCsvCell, formatBsPlain, formatFixedDot } from './seniatExports';
import { getCaracasIsoDate } from './dateUtils';

export type CashFlowLedgerRowType =
  | 'Cobro CxC'
  | 'Pago CxP'
  | 'Impuesto SENIAT'
  | 'Movimiento Banco';

export interface CashFlowTableRow {
  id: string;
  dateIso: string;
  dateDisplay: string;
  concept: string;
  type: CashFlowLedgerRowType;
  accountId: string;
  accountName: string;
  inflowUsd: number;
  outflowUsd: number;
  projectedBalanceUsd: number;
  isProjected: boolean;
  statusLabel: string;
}

export interface CashFlowExportMeta {
  restaurantName: string;
  rif: string;
  currencyMode: 'USD' | 'VES';
  exchangeRate: number;
  dateRangeLabel: string;
  accountLabel: string;
  startingBalanceUsd: number;
}

function downloadFile(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportCashFlowCsv(rows: CashFlowTableRow[], meta: CashFlowExportMeta) {
  const mult = meta.currencyMode === 'VES' ? meta.exchangeRate : 1;
  const currLabel = meta.currencyMode === 'VES' ? 'Bs.' : 'USD';

  const lines: string[] = [
    [
      sanitizeCsvCell(`PROYECCION DE FLUJO DE CAJA (CASH FLOW) - ${meta.restaurantName}`),
      sanitizeCsvCell(`RIF: ${meta.rif}`),
      sanitizeCsvCell(`MONEDA: ${currLabel}`),
      sanitizeCsvCell(`TASA BCV: Bs. ${formatFixedDot(meta.exchangeRate)}`),
      sanitizeCsvCell(`CUENTA: ${meta.accountLabel}`),
      sanitizeCsvCell(`RANGO: ${meta.dateRangeLabel}`)
    ].join(';'),
    [
      'Fecha',
      'Concepto',
      'Tipo',
      'Cuenta / Banco',
      'Estado',
      `Entrada (+) ${currLabel}`,
      `Salida (-) ${currLabel}`,
      `Saldo Acumulado Proyectado (${currLabel})`
    ]
      .map(sanitizeCsvCell)
      .join(';')
  ];

  let totIn = 0;
  let totOut = 0;

  rows.forEach(r => {
    const inVal = r.inflowUsd * mult;
    const outVal = r.outflowUsd * mult;
    const balVal = r.projectedBalanceUsd * mult;
    totIn += inVal;
    totOut += outVal;

    lines.push(
      [
        r.dateDisplay,
        r.concept,
        r.type,
        r.accountName,
        r.statusLabel,
        formatFixedDot(inVal),
        formatFixedDot(outVal),
        formatFixedDot(balVal)
      ]
        .map(sanitizeCsvCell)
        .join(';')
    );
  });

  const finalBalance =
    rows.length > 0 ? rows[rows.length - 1].projectedBalanceUsd * mult : meta.startingBalanceUsd * mult;

  lines.push(
    [
      '',
      'TOTALES DEL FLUJO PROYECTADO',
      '',
      '',
      '',
      formatFixedDot(totIn),
      formatFixedDot(totOut),
      formatFixedDot(finalBalance)
    ]
      .map(sanitizeCsvCell)
      .join(';')
  );

  downloadFile(
    '\uFEFF' + lines.join('\r\n'),
    `FLUJO_DE_CAJA_${meta.currencyMode}_${getCaracasIsoDate()}.csv`,
    'text/csv;charset=utf-8;'
  );
}

export interface CashFlowPdfResult {
  filename: string;
  blobUrl: string;
  totIn: number;
  totOut: number;
  finalBalance: number;
}

export function exportCashFlowPdf(rows: CashFlowTableRow[], meta: CashFlowExportMeta): CashFlowPdfResult {
  const safeRate = Number(meta.exchangeRate) > 0 ? Number(meta.exchangeRate) : 1;
  const mult = meta.currencyMode === 'VES' ? safeRate : 1;
  const currPrefix = meta.currencyMode === 'VES' ? 'Bs. ' : '$';
  const restaurantNameSafe = String(meta.restaurantName || 'Restaurante');
  const rifSafe = String(meta.rif || 'N/A');
  const accountLabelSafe = String(meta.accountLabel || 'Todas las Cuentas');
  const dateRangeSafe = String(meta.dateRangeLabel || 'Período Actual');
  const startingBalanceSafe = Number(meta.startingBalanceUsd) || 0;

  const formatVal = (usd: number) => {
    const val = (Number(usd) || 0) * mult;
    return meta.currencyMode === 'VES'
      ? `Bs. ${formatBsPlain(val)}`
      : `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;

  const colWidths = [22, 84, 34, 42, 30, 30, 31];
  const headers = [
    'Fecha',
    'Concepto',
    'Tipo',
    'Cuenta / Banco',
    'Entrada (+)',
    'Salida (-)',
    'Saldo Proy.'
  ];

  const drawHeader = (pageNum: number) => {
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 26, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(`FLUJO DE CAJA PROYECTADO (CASH FLOW) - ${restaurantNameSafe}`, margin, 9.5);
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(
      `RIF: ${rifSafe}   |   Moneda: ${meta.currencyMode} (Tasa BCV: Bs. ${formatBsPlain(safeRate)})   |   Cuenta: ${accountLabelSafe}`,
      margin,
      16
    );
    doc.text(
      `Rango: ${dateRangeSafe}   |   Saldo Base: ${formatVal(startingBalanceSafe)}   |   Pag. ${pageNum}`,
      margin,
      21.5
    );

    doc.setFillColor(241, 245, 249);
    doc.rect(margin, 28, pageWidth - margin * 2, 7.5, 'F');
    doc.setTextColor(30, 41, 59);
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(7.5);

    let x = margin + 1.5;
    headers.forEach((h, idx) => {
      if (idx >= 4) {
        doc.text(h, x + colWidths[idx] - 2.5, 33, { align: 'right' });
      } else {
        doc.text(h, x, 33);
      }
      x += colWidths[idx];
    });
  };

  let pageNum = 1;
  drawHeader(pageNum);
  let y = 40;

  let totIn = 0;
  let totOut = 0;

  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(30, 41, 59);

  rows.forEach((r, idx) => {
    if (y > pageHeight - 22) {
      doc.addPage();
      pageNum += 1;
      drawHeader(pageNum);
      y = 40;
      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(30, 41, 59);
    }

    const inflow = Number(r.inflowUsd) || 0;
    const outflow = Number(r.outflowUsd) || 0;
    const projBal = Number(r.projectedBalanceUsd) || 0;
    totIn += inflow;
    totOut += outflow;

    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y - 3.8, pageWidth - margin * 2, 5.5, 'F');
    }

    const cells = [
      String(r.dateDisplay || ''),
      String(r.concept || '').slice(0, 48),
      String(r.type || ''),
      String(r.accountName || '').slice(0, 24),
      inflow > 0 ? `+${formatVal(inflow)}` : '-',
      outflow > 0 ? `-${formatVal(outflow)}` : '-',
      formatVal(projBal)
    ];

    let x = margin + 1.5;
    cells.forEach((cell, cIdx) => {
      if (cIdx >= 4) {
        doc.text(cell, x + colWidths[cIdx] - 2.5, y, { align: 'right' });
      } else {
        doc.text(cell, x, y);
      }
      x += colWidths[cIdx];
    });
    y += 5.5;
  });

  if (y > pageHeight - 20) {
    doc.addPage();
    pageNum += 1;
    drawHeader(pageNum);
    y = 40;
  }

  const finalBal = rows.length > 0 ? (Number(rows[rows.length - 1].projectedBalanceUsd) || 0) : startingBalanceSafe;

  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y + 1, pageWidth - margin * 2, 8.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.text(`TOTALES (${rows.length} movimientos) - Moneda ${currPrefix.trim()}`, margin + 3, y + 6.5);

  const summaryCols = [
    { col: 4, text: `+${formatVal(totIn)}` },
    { col: 5, text: `-${formatVal(totOut)}` },
    { col: 6, text: formatVal(finalBal) }
  ];
  summaryCols.forEach(({ col, text }) => {
    const startX = margin + 1.5 + colWidths.slice(0, col).reduce((a, b) => a + b, 0);
    doc.text(text, startX + colWidths[col] - 2.5, y + 6.5, { align: 'right' });
  });

  const filename = `FLUJO_DE_CAJA_${meta.currencyMode}_${getCaracasIsoDate()}.pdf`;
  const pdfBlob = doc.output('blob');
  const blobUrl = URL.createObjectURL(pdfBlob);
  try {
    doc.save(filename);
  } catch {
    const link = document.createElement('a');
    link.href = blobUrl;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
  return { filename, blobUrl, totIn, totOut, finalBalance: finalBal };
}
