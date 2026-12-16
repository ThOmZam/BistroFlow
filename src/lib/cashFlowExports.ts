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

export function exportCashFlowPdf(rows: CashFlowTableRow[], meta: CashFlowExportMeta) {
  const mult = meta.currencyMode === 'VES' ? meta.exchangeRate : 1;
  const currPrefix = meta.currencyMode === 'VES' ? 'Bs. ' : '$';
  const formatVal = (usd: number) => {
    const val = usd * mult;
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
    doc.text(`FLUJO DE CAJA PROYECTADO (CASH FLOW) — ${meta.restaurantName}`, margin, 9.5);
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(
      `RIF: ${meta.rif}   |   Moneda: ${meta.currencyMode} (Tasa BCV: Bs. ${formatBsPlain(meta.exchangeRate)})   |   Cuenta: ${meta.accountLabel}`,
      margin,
      16
    );
    doc.text(
      `Rango: ${meta.dateRangeLabel}   |   Saldo Base: ${formatVal(meta.startingBalanceUsd)}   |   Pág. ${pageNum}`,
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

    totIn += r.inflowUsd;
    totOut += r.outflowUsd;

    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y - 3.8, pageWidth - margin * 2, 5.5, 'F');
    }

    const cells = [
      r.dateDisplay,
      r.concept.slice(0, 48),
      r.type,
      r.accountName.slice(0, 24),
      r.inflowUsd > 0 ? `+${formatVal(r.inflowUsd)}` : '—',
      r.outflowUsd > 0 ? `-${formatVal(r.outflowUsd)}` : '—',
      formatVal(r.projectedBalanceUsd)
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

  const finalBal = rows.length > 0 ? rows[rows.length - 1].projectedBalanceUsd : meta.startingBalanceUsd;

  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y + 1, pageWidth - margin * 2, 8.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.text(`TOTALES (${rows.length} movimientos) — Moneda ${currPrefix.trim()}`, margin + 3, y + 6.5);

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
  try {
    const pdfBlob = doc.output('blob');
    const url = URL.createObjectURL(pdfBlob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  } catch {
    doc.save(filename);
  }
  return filename;
}
