import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  runTransaction,
  updateDoc
} from 'firebase/firestore';
import { getCaracasIsoDate } from '../lib/dateUtils';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Landmark,
  Printer,
  TrendingDown,
  TrendingUp,
  Wallet,
  X
} from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ComputedFinanceAccount,
  FinanceAccount,
  findAccountForEntry
} from '../lib/financeAccounts';
import {
  extractRifTerminalDigit,
  formatBsPlain,
  formatDateDdMmYyyy,
  formatRifDisplay,
  getPeriodLabelEs,
  getSeniatCalendarForPeriod,
  toIsoDate
} from '../lib/seniatExports';
import {
  CashFlowLedgerRowType,
  CashFlowTableRow,
  exportCashFlowCsv,
  exportCashFlowPdf
} from '../lib/cashFlowExports';
import NumericInput from './NumericInput';
import SafeChartContainer from './SafeChartContainer';

type CalendarFilterKind = 'all' | 'cxc' | 'cxp' | 'seniat';
type ProjectionHorizon = 15 | 30 | 60;

interface CalendarItem {
  id: string;
  dateIso: string;
  kind: 'cxc' | 'cxp' | 'seniat';
  direction: 'in' | 'out';
  title: string;
  subtitle: string;
  invoiceOrRef: string;
  amountUsd: number;
  status: 'overdue' | 'due_soon' | 'pending' | 'paid';
  diffDays: number;
  clientRecord?: any;
  billRecord?: any;
  payrollMeta?: { employeeCount: number; monthLabel: string };
  seniatMeta?: { quincena: string; description: string };
}

interface CashFlowCalendarModuleProps {
  treasurySummary: {
    computedAccounts: ComputedFinanceAccount[];
    totalLiquidBalance: number;
    unassignedNet: number;
  };
  financeAccounts: FinanceAccount[];
  clients: any[];
  sessions: any[];
  supplierBills: any[];
  allEntries: any[];
  settings: any;
  exchangeRate: number;
  formatPrice: (amount: number) => string;
  formatBs: (amountBs: number) => string;
  toBolivares: (amount: number) => number;
  onNavigateTab?: (tab: 'receivables' | 'payable' | 'accounts' | 'fiscal') => void;
}

function ddMmYyyyToIso(ddmmyyyy: string): string {
  const parts = ddmmyyyy.split('/');
  if (parts.length !== 3) return getCaracasIsoDate();
  return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
}

function addDaysIso(baseIso: string, days: number): string {
  const dt = new Date(`${baseIso}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return getCaracasIsoDate(dt);
}

function diffDaysBetween(targetIso: string, todayIso: string): number {
  const t1 = new Date(`${targetIso}T12:00:00`).getTime();
  const t2 = new Date(`${todayIso}T12:00:00`).getTime();
  return Math.round((t1 - t2) / (1000 * 60 * 60 * 24));
}

function resolvePaymentMethodForAccount(acc?: FinanceAccount): string {
  if (!acc) return 'cash';
  const linked = acc.linkedMethods || [];
  if (linked.length > 0) return linked[0];
  if (acc.type === 'bank_ves') return 'bank_transfer';
  if (acc.type === 'bank_foreign') return 'zelle';
  if (acc.type === 'pos') return 'punto';
  return 'cash';
}

export default function CashFlowCalendarModule({
  treasurySummary,
  financeAccounts,
  clients,
  sessions,
  supplierBills,
  allEntries,
  settings,
  exchangeRate,
  formatPrice,
  formatBs,
  toBolivares,
  onNavigateTab
}: CashFlowCalendarModuleProps) {
  const safeRate = exchangeRate > 0 ? exchangeRate : 1;
  const todayIso = useMemo(() => getCaracasIsoDate(), []);
  const currentMonth = todayIso.slice(0, 7);

  // Month & filter states
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonth);
  const [calendarFilter, setCalendarFilter] = useState<CalendarFilterKind>('all');
  const [selectedDateIso, setSelectedDateIso] = useState<string>(todayIso);

  // Projection states
  const [horizonDays, setHorizonDays] = useState<ProjectionHorizon>(30);
  const [currencyMode, setCurrencyMode] = useState<'USD' | 'VES'>('USD');
  const [tableAccountId, setTableAccountId] = useState<string>('all');
  const [tableDateStart, setTableDateStart] = useState<string>(() => addDaysIso(todayIso, -30));
  const [tableDateEnd, setTableDateEnd] = useState<string>(() => addDaysIso(todayIso, 30));

  // Sync table end date cleanly when horizon preset changes
  const handleSelectHorizon = (days: ProjectionHorizon) => {
    setHorizonDays(days);
    setTableDateEnd(addDaysIso(todayIso, days));
  };

  // Real-time read-only listeners for employees, payrolls, and fiscal settings
  const [employees, setEmployees] = useState<any[]>([]);
  const [payrolls, setPayrolls] = useState<any[]>([]);
  const [fiscalSettings, setFiscalSettings] = useState<any>({});
  const [seniatAdjustments, setSeniatAdjustments] = useState<any[]>([]);

  // Inline quick action state (NO floating modals)
  const [actionItemId, setActionItemId] = useState<string | null>(null);
  const [actionAccountId, setActionAccountId] = useState<string>('');
  const [actionAmountUsd, setActionAmountUsd] = useState<number>(0);
  const [isProcessingAction, setIsProcessingAction] = useState(false);
  const [editingClientDueId, setEditingClientDueId] = useState<string | null>(null);
  const [editingClientDueDate, setEditingClientDueDate] = useState<string>(todayIso);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);
  const [pdfPreview, setPdfPreview] = useState<{
    filename: string;
    blobUrl: string;
    rows: CashFlowTableRow[];
    meta: typeof exportMeta extends never ? any : any;
    totIn: number;
    totOut: number;
    finalBalance: number;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (pdfPreview?.blobUrl) {
        URL.revokeObjectURL(pdfPreview.blobUrl);
      }
    };
  }, [pdfPreview]);

  const closePdfPreview = () => {
    if (pdfPreview?.blobUrl) {
      URL.revokeObjectURL(pdfPreview.blobUrl);
    }
    setPdfPreview(null);
  };

  const notify = (type: 'success' | 'error', msg: string) => {
    setBanner({ type, msg });
    setTimeout(() => {
      setBanner(prev => (prev?.msg === msg ? null : prev));
    }, 5000);
  };

  useEffect(() => {
    const unsubEmp = onSnapshot(
      query(collection(db, 'employees')),
      snap => setEmployees(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
      err => handleFirestoreError(err, OperationType.LIST, 'employees')
    );
    const unsubPay = onSnapshot(
      query(collection(db, 'payrolls')),
      snap => setPayrolls(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
      err => handleFirestoreError(err, OperationType.LIST, 'payrolls')
    );
    const unsubFiscal = onSnapshot(
      doc(db, 'settings', 'fiscal'),
      snap => {
        if (snap.exists()) setFiscalSettings(snap.data());
      },
      err => handleFirestoreError(err, OperationType.GET, 'settings/fiscal')
    );
    const unsubAdj = onSnapshot(
      query(collection(db, 'seniat_adjustments')),
      snap => setSeniatAdjustments(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
      err => handleFirestoreError(err, OperationType.LIST, 'seniat_adjustments')
    );

    return () => {
      unsubEmp();
      unsubPay();
      unsubFiscal();
      unsubAdj();
    };
  }, []);

  useEffect(() => {
    if (!actionAccountId && financeAccounts.length > 0) {
      setActionAccountId(financeAccounts[0].id);
    }
  }, [financeAccounts, actionAccountId]);

  const companyRif = useMemo(() => {
    const raw =
      fiscalSettings?.rif || settings?.rif || settings?.pagoMovilId || 'J-50000000-0';
    return formatRifDisplay(raw);
  }, [fiscalSettings, settings]);

  const restaurantName =
    fiscalSettings?.razonSocial || settings?.restaurantName || 'Bocados SC';

  // =====================================================================
  // 1. ESTIMATE SENIAT TAXES FOR ANY MONTH YYYY-MM
  // =====================================================================
  const buildSeniatItemsForMonth = (monthYM: string): CalendarItem[] => {
    const calendar = getSeniatCalendarForPeriod(monthYM);
    const digit = extractRifTerminalDigit(companyRif) ?? 0;
    const row = calendar.find(c => c.terminalDigit === digit) || calendar[0];
    if (!row) return [];

    const firstQuincenaDate = ddMmYyyyToIso(row.special1raDueDate);
    const secondQuincenaDate = ddMmYyyyToIso(row.special2daDueDate);
    const ordinarioDate = ddMmYyyyToIso(row.ordinarioForma30DueDate);
    const taxpayerType = fiscalSettings?.taxpayerType || 'especial';

    // Compute real fiscal IVA + IGTF + Retenciones for this period (or recent period)
    let debitoUsd = 0;
    let igtfUsd = 0;
    let creditoUsd = 0;
    let retencionesProveedoresUsd = 0;
    let taxesAlreadyPaidUsd = 0;

    const recordedBillIds = new Set(
      allEntries
        .filter(e => e.type === 'expense' && e.supplierBillId)
        .map(e => e.supplierBillId)
    );

    const calcIgtfUsd = (e: any): number => {
      if (e.igtfAmount !== undefined && e.igtfAmount !== null) {
        return Math.max(0, Number(e.igtfAmount));
      }
      const m = (e.paymentMethod || '').toLowerCase();
      const isForeignCash = (m === 'cash' || m === 'divisa' || m === 'efectivo_usd' || m === 'efectivo_eur') && e.currency !== 'VES';
      return isForeignCash && Number(e.amount || 0) > 0 ? Number(e.amount || 0) * 0.03 : 0;
    };

    allEntries.forEach(e => {
      const eMonth = toIsoDate(e.timestamp).slice(0, 7);
      if (eMonth !== monthYM) return;

      const isSalesReversal = Boolean(
        e.type === 'expense' &&
        e.isFiscal &&
        e.fiscalDocType === '03' &&
        (e.reversedTransactionId || (e.reversedEntryId && e.reversedEntryId.startsWith('sale-')))
      );

      if (e.type === 'income' && e.isFiscal) {
        if (e.category === 'Abono / Saldo a Favor Cliente') return;
        if (e.isExpenseReversal || e.isWasteReversal) return;
        const rate = e.taxRate ?? 16;
        debitoUsd += Number(e.amount || 0) * (rate / (100 + rate));
        igtfUsd += calcIgtfUsd(e);
      } else if (isSalesReversal) {
        const rate = e.taxRate ?? 16;
        debitoUsd -= Number(e.amount || 0) * (rate / (100 + rate));
        igtfUsd -= calcIgtfUsd(e);
      } else if (e.type === 'expense') {
        if (e.isFiscal) {
          const rate = e.taxRate ?? 16;
          creditoUsd +=
            e.ivaCreditoBs !== undefined
              ? Number(e.ivaCreditoBs) / safeRate
              : Number(e.amount || 0) * (rate / (100 + rate));
          if (e.ivaRetenidoBs) retencionesProveedoresUsd += Number(e.ivaRetenidoBs) / safeRate;
          if (e.islrRetenidoBs) retencionesProveedoresUsd += Number(e.islrRetenidoBs) / safeRate;
          else if (e.withholdingAmount) retencionesProveedoresUsd += Number(e.withholdingAmount || 0);
        }
        if (e.category === 'Impuestos') {
          taxesAlreadyPaidUsd += Number(e.amount || 0);
        }
      }
    });

    // Include pending fiscal supplierBills matching SeniatFiscalModule Libro de Compras
    (supplierBills || [])
      .filter(b => b && b.isFiscal && b.status === 'pending' && Number(b.amount || 0) > 0 && !(b.id && recordedBillIds.has(b.id)))
      .forEach(b => {
        const bMonth = toIsoDate(b.timestamp || b.dueDate).slice(0, 7);
        if (bMonth !== monthYM) return;
        const rate = Number(b.taxRate ?? 16);
        if (rate > 0) {
          creditoUsd += Number(b.amount || 0) * (rate / (100 + rate));
        }
      });

    debitoUsd = Math.max(0, debitoUsd);
    igtfUsd = Math.max(0, igtfUsd);

    // Factor in manual NC/ND adjustments for the month
    seniatAdjustments.forEach(adj => {
      if ((adj.period || toIsoDate(adj.date).slice(0, 7)) !== monthYM) return;
      if (adj.kind === 'nota_credito') {
        debitoUsd -= Number(adj.ivaBs || 0) / safeRate;
        igtfUsd -= Number(adj.igtfBs || 0) / safeRate;
      } else if (adj.kind === 'nota_debito') {
        debitoUsd += Number(adj.ivaBs || 0) / safeRate;
        igtfUsd += Number(adj.igtfBs || 0) / safeRate;
      }
    });
    debitoUsd = Math.max(0, debitoUsd);
    igtfUsd = Math.max(0, igtfUsd);

    const excessPrevUsd = Number(fiscalSettings?.excessCreditByPeriod?.[monthYM] || 0) / safeRate;
    const ivaNetUsd = Math.max(0, debitoUsd - creditoUsd - excessPrevUsd);
    const totalMonthTaxUsd = Math.max(0, ivaNetUsd + igtfUsd + retencionesProveedoresUsd - taxesAlreadyPaidUsd);

    const statusFor = (dateIso: string, amt: number): CalendarItem['status'] => {
      if (amt <= 0.01) return 'paid';
      const diff = diffDaysBetween(dateIso, todayIso);
      if (diff < 0) return 'overdue';
      if (diff <= 3) return 'due_soon';
      return 'pending';
    };

    if (taxpayerType === 'ordinario') {
      const q1Amt = Number((retencionesProveedoresUsd).toFixed(2));
      const f30Amt = Number((ivaNetUsd + igtfUsd - taxesAlreadyPaidUsd).toFixed(2));
      const items: CalendarItem[] = [
        {
          id: `seniat-ord-${monthYM}`,
          dateIso: ordinarioDate,
          kind: 'seniat',
          direction: 'out',
          title: `Declaración Forma 30 IVA & IGTF (${getPeriodLabelEs(monthYM)})`,
          subtitle: `Terminal RIF ${digit} · Contribuyente Ordinario`,
          invoiceOrRef: `FORMA-30-${monthYM}`,
          amountUsd: Math.max(0, f30Amt),
          status: statusFor(ordinarioDate, Math.max(0, f30Amt)),
          diffDays: diffDaysBetween(ordinarioDate, todayIso),
          seniatMeta: {
            quincena: 'Mensual',
            description: `IVA Neto + IGTF 3% estimado (${companyRif})`
          }
        }
      ];
      if (q1Amt > 0) {
        items.push({
          id: `seniat-ret-${monthYM}`,
          dateIso: secondQuincenaDate,
          kind: 'seniat',
          direction: 'out',
          title: `Enteramiento Retenciones ISLR (${getPeriodLabelEs(monthYM)})`,
          subtitle: `Terminal RIF ${digit}`,
          invoiceOrRef: `ISLR-${monthYM}`,
          amountUsd: q1Amt,
          status: statusFor(secondQuincenaDate, q1Amt),
          diffDays: diffDaysBetween(secondQuincenaDate, todayIso),
          seniatMeta: { quincena: '2da Quincena', description: 'Retenciones practicadas' }
        });
      }
      return items;
    }

    // Contribuyente Especial: 1ra Quincena y 2da Quincena
    const halfTax = Number((totalMonthTaxUsd / 2).toFixed(2));
    return [
      {
        id: `seniat-1q-${monthYM}`,
        dateIso: firstQuincenaDate,
        kind: 'seniat',
        direction: 'out',
        title: `SENIAT 1ra Quinc. · IVA / IGTF`,
        subtitle: `Vencimiento Terminal RIF ${digit} (${companyRif})`,
        invoiceOrRef: `SENIAT-1Q-${monthYM}`,
        amountUsd: halfTax,
        status: statusFor(firstQuincenaDate, halfTax),
        diffDays: diffDaysBetween(firstQuincenaDate, todayIso),
        seniatMeta: {
          quincena: '1ra Quincena',
          description: 'Pago quincenal Sujeto Pasivo Especial'
        }
      },
      {
        id: `seniat-2q-${monthYM}`,
        dateIso: secondQuincenaDate,
        kind: 'seniat',
        direction: 'out',
        title: `SENIAT 2da Quinc. · IVA / IGTF`,
        subtitle: `Vencimiento Terminal RIF ${digit} (${companyRif})`,
        invoiceOrRef: `SENIAT-2Q-${monthYM}`,
        amountUsd: Math.max(0, Number((totalMonthTaxUsd - halfTax).toFixed(2))),
        status: statusFor(secondQuincenaDate, Math.max(0, totalMonthTaxUsd - halfTax)),
        diffDays: diffDaysBetween(secondQuincenaDate, todayIso),
        seniatMeta: {
          quincena: '2da Quincena',
          description: 'Pago quincenal Sujeto Pasivo Especial'
        }
      }
    ];
  };

  // =====================================================================
  // 2. BUILD UNIFIED OBLIGATIONS (CxC + CxP + NÓMINA + SENIAT)
  // =====================================================================
  const allScheduledItems: CalendarItem[] = useMemo(() => {
    const items: CalendarItem[] = [];

    // A) Cuentas por Cobrar (CxC) from clients with debt > 0
    clients
      .filter(c => Number(c.debt || 0) > 0.005)
      .forEach(client => {
        // Resolve due date: client.creditDueDate -> latest credit session dueDate/startTime+7d -> todayIso
        let dueIso = client.creditDueDate ? toIsoDate(client.creditDueDate) : '';
        if (!dueIso) {
          const clientSessions = sessions
            .filter(
              s =>
                (s.clientId === client.id ||
                  s.payment?.creditClient?.clientId === client.id ||
                  s.pendingPayment?.creditClient?.clientId === client.id) &&
                (s.paymentMethod === 'credito' || s.payment?.method === 'credito')
            )
            .sort((a, b) => new Date(b.startTime || 0).getTime() - new Date(a.startTime || 0).getTime());

          if (clientSessions[0]?.creditDueDate) {
            dueIso = toIsoDate(clientSessions[0].creditDueDate);
          } else if (clientSessions[0]?.startTime) {
            dueIso = addDaysIso(toIsoDate(clientSessions[0].startTime), 7);
          } else {
            dueIso = todayIso;
          }
        }

        const diff = diffDaysBetween(dueIso, todayIso);
        items.push({
          id: `cxc-${client.id}`,
          dateIso: dueIso,
          kind: 'cxc',
          direction: 'in',
          title: `Cobro CxC: ${client.name || 'Cliente'}`,
          subtitle: client.phone ? `Tel: ${client.phone}` : 'Cartera de Crédito CRM',
          invoiceOrRef: client.cedula ? `CI/RIF ${client.cedula}` : `CXC-${String(client.id).slice(0, 6)}`,
          amountUsd: Number(client.debt || 0),
          status: diff < 0 ? 'overdue' : diff <= 3 ? 'due_soon' : 'pending',
          diffDays: diff,
          clientRecord: client
        });
      });

    // B) Cuentas por Pagar (CxP) from supplierBills
    supplierBills.forEach(bill => {
      const dueIso = bill.dueDate ? toIsoDate(bill.dueDate) : todayIso;
      const diff = diffDaysBetween(dueIso, todayIso);
      const isPaid = bill.status === 'paid';
      items.push({
        id: `cxp-${bill.id}`,
        dateIso: dueIso,
        kind: 'cxp',
        direction: 'out',
        title: `CxP: ${bill.supplierName || 'Proveedor'}`,
        subtitle: bill.description || bill.category || 'Factura de Proveedor',
        invoiceOrRef: bill.fiscalInvoice ? `Fact. #${bill.fiscalInvoice}` : `CXP-${String(bill.id).slice(0, 6)}`,
        amountUsd: Number(bill.amount || 0),
        status: isPaid ? 'paid' : diff < 0 ? 'overdue' : diff <= 3 ? 'due_soon' : 'pending',
        diffDays: diff,
        billRecord: bill
      });
    });

    // C) Nómina Programada (unpaid employee salaries for selectedMonth and currentMonth)
    const payrollMonths = Array.from(new Set([currentMonth, selectedMonth]));
    payrollMonths.forEach(ym => {
      if (employees.length === 0) return;
      const [yNum, mNum] = ym.split('-').map(Number);
      const monthLabelRaw = new Date(yNum, (mNum || 1) - 1, 1).toLocaleDateString('es-ES', {
        month: 'long',
        year: 'numeric'
      });
      const monthLabel = monthLabelRaw.charAt(0).toUpperCase() + monthLabelRaw.slice(1);

      const totalMonthlySalaries = employees.reduce((sum, emp) => sum + Number(emp.salary || 0), 0);
      const paidInPayrolls = payrolls
        .filter(
          p =>
            p.type === 'salary' &&
            ((p.month || '').toLowerCase() === monthLabel.toLowerCase() ||
              toIsoDate(p.paidAt).slice(0, 7) === ym)
        )
        .reduce((sum, p) => sum + Number(p.amount || 0), 0);

      const paidInEntries = allEntries
        .filter(
          e =>
            e.type === 'expense' &&
            e.category === 'Nómina' &&
            toIsoDate(e.timestamp).slice(0, 7) === ym
        )
        .reduce((sum, e) => sum + Number(e.amount || 0), 0);

      const alreadyPaidPayroll = Math.max(paidInPayrolls, paidInEntries);
      const remainingPayroll = Math.max(0, Number((totalMonthlySalaries - alreadyPaidPayroll).toFixed(2)));
      if (remainingPayroll > 0.5) {
        const lastDay = new Date(yNum, mNum, 0).getDate();
        const duePayrollIso = `${ym}-${String(lastDay).padStart(2, '0')}`;
        const diff = diffDaysBetween(duePayrollIso, todayIso);
        items.push({
          id: `payroll-${ym}`,
          dateIso: duePayrollIso,
          kind: 'cxp',
          direction: 'out',
          title: `Nómina Programada (${monthLabel})`,
          subtitle: `${employees.length} colaboradores activos (pendiente por liquidar)`,
          invoiceOrRef: `NOM-${ym}`,
          amountUsd: remainingPayroll,
          status: diff < 0 ? 'overdue' : diff <= 3 ? 'due_soon' : 'pending',
          diffDays: diff,
          payrollMeta: { employeeCount: employees.length, monthLabel }
        });
      }
    });

    // D) SENIAT Taxes for selectedMonth, currentMonth, and nextMonth (for 60-day projection)
    const nextMonthDate = new Date(`${currentMonth}-15T12:00:00Z`);
    nextMonthDate.setUTCMonth(nextMonthDate.getUTCMonth() + 1);
    const nextMonth = getCaracasIsoDate(nextMonthDate).slice(0, 7);
    const monthsForSeniat = Array.from(new Set([selectedMonth, currentMonth, nextMonth]));

    monthsForSeniat.forEach(ym => {
      items.push(...buildSeniatItemsForMonth(ym));
    });

    return items.sort((a, b) => a.dateIso.localeCompare(b.dateIso));
  }, [
    clients,
    sessions,
    supplierBills,
    employees,
    payrolls,
    allEntries,
    seniatAdjustments,
    fiscalSettings,
    selectedMonth,
    currentMonth,
    todayIso,
    companyRif,
    safeRate
  ]);

  // =====================================================================
  // 3. TOP 4 KPI CARDS (FOR SELECTED MONTH)
  // =====================================================================
  const kpis = useMemo(() => {
    const availableTodayUsd = treasurySummary.totalLiquidBalance;

    const cxcPeriodUsd = allScheduledItems
      .filter(i => i.kind === 'cxc' && i.status !== 'paid' && i.dateIso.slice(0, 7) === selectedMonth)
      .reduce((sum, i) => sum + i.amountUsd, 0);

    const cxpPeriodUsd = allScheduledItems
      .filter(i => i.kind === 'cxp' && i.status !== 'paid' && i.dateIso.slice(0, 7) === selectedMonth)
      .reduce((sum, i) => sum + i.amountUsd, 0);

    const seniatPeriodUsd = allScheduledItems
      .filter(i => i.kind === 'seniat' && i.status !== 'paid' && i.dateIso.slice(0, 7) === selectedMonth)
      .reduce((sum, i) => sum + i.amountUsd, 0);

    const totalPayableAndTaxUsd = cxpPeriodUsd + seniatPeriodUsd;
    const netProjectedUsd = availableTodayUsd + cxcPeriodUsd - totalPayableAndTaxUsd;

    return {
      availableTodayUsd,
      cxcPeriodUsd,
      cxpPeriodUsd,
      seniatPeriodUsd,
      totalPayableAndTaxUsd,
      netProjectedUsd
    };
  }, [treasurySummary.totalLiquidBalance, allScheduledItems, selectedMonth]);

  // =====================================================================
  // 4. EXPIRATION ALERTS BANNER (OVERDUE & DUE IN <= 3 DAYS)
  // =====================================================================
  const urgentAlerts = useMemo(() => {
    return allScheduledItems.filter(
      i =>
        i.status !== 'paid' &&
        (i.kind === 'cxc' || i.kind === 'cxp') &&
        (i.status === 'overdue' || i.status === 'due_soon')
    );
  }, [allScheduledItems]);

  // =====================================================================
  // 5. CALENDAR GRID GENERATION (MON–SUN)
  // =====================================================================
  const filteredCalendarItems = useMemo(() => {
    if (calendarFilter === 'all') return allScheduledItems;
    return allScheduledItems.filter(i => i.kind === calendarFilter);
  }, [allScheduledItems, calendarFilter]);

  const calendarDays = useMemo(() => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const firstDayOfMonth = new Date(y, m - 1, 1);
    const daysInMonth = new Date(y, m, 0).getDate();
    // Convert JS Sun=0..Sat=6 to Mon=0..Sun=6
    const startOffset = (firstDayOfMonth.getDay() + 6) % 7;

    const cells: Array<{ dateIso: string | null; dayNum: number | null; items: CalendarItem[] }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ dateIso: null, dayNum: null, items: [] });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateIso = `${selectedMonth}-${String(d).padStart(2, '0')}`;
      const dayItems = filteredCalendarItems.filter(it => it.dateIso === dateIso);
      cells.push({ dateIso, dayNum: d, items: dayItems });
    }
    return cells;
  }, [selectedMonth, filteredCalendarItems]);

  const selectedDayItems = useMemo(() => {
    return filteredCalendarItems.filter(i => i.dateIso === selectedDateIso);
  }, [filteredCalendarItems, selectedDateIso]);

  const changeMonthBy = (delta: number) => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const dt = new Date(y, m - 1 + delta, 1);
    const nextYM = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    setSelectedMonth(nextYM);
    setSelectedDateIso(`${nextYM}-01`);
  };

  // =====================================================================
  // 6. QUICK ACTIONS INSIDE SIDE DETAIL PANEL (CxC Cobro / CxP Pago)
  // =====================================================================
  const handleQuickCollectCxC = async (item: CalendarItem) => {
    if (!item.clientRecord?.id || isProcessingAction) return;
    const requestedAmt = Math.max(0, Number(actionAmountUsd) || 0);
    if (requestedAmt <= 0) {
      notify('error', 'Ingresa un monto válido mayor a 0 para registrar el cobro.');
      return;
    }

    setIsProcessingAction(true);
    try {
      const targetAcc = financeAccounts.find(a => a.id === actionAccountId) || financeAccounts[0];
      const method = resolvePaymentMethodForAccount(targetAcc);
      const clientRef = doc(db, 'clients', item.clientRecord.id);
      const entryRef = doc(collection(db, 'finance_entries'));

      const collectedAmt = await runTransaction(db, async tx => {
        const clientSnap = await tx.get(clientRef);
        if (!clientSnap.exists()) {
          throw new Error('CLIENT_NOT_FOUND');
        }
        const liveData = clientSnap.data();
        const currentDebt = Number(liveData.debt || 0);
        if (!Number.isFinite(currentDebt) || currentDebt <= 0.005) {
          throw new Error('DEBT_ALREADY_SETTLED');
        }
        const payAmt = Number(Math.min(currentDebt, requestedAmt).toFixed(2));
        if (payAmt <= 0) {
          throw new Error('INVALID_AMOUNT');
        }

        tx.set(entryRef, {
          type: 'income',
          category: 'Cobro de Crédito',
          amount: payAmt,
          description: `Abono/Cobro CxC: ${liveData.name || item.clientRecord.name} (CI/RIF: ${liveData.cedula || item.clientRecord.cedula || 'N/A'})`,
          timestamp: new Date().toISOString(),
          isFiscal: false,
          paymentMethod: method,
          financeAccountId: targetAcc?.id || '',
          clientId: item.clientRecord.id,
          clientName: liveData.name || item.clientRecord.name
        });

        tx.update(clientRef, {
          debt: Math.max(0, Number((currentDebt - payAmt).toFixed(2)))
        });

        return payAmt;
      });

      setActionItemId(null);
      notify('success', `Cobro de ${formatPrice(collectedAmt)} registrado en ${targetAcc?.name || 'Bancos'}.`);
    } catch (err: any) {
      if (err?.message === 'DEBT_ALREADY_SETTLED') {
        setActionItemId(null);
        notify('error', 'Esta cuenta por cobrar ya fue saldada anteriormente.');
      } else if (err?.message === 'CLIENT_NOT_FOUND') {
        notify('error', 'No se encontró el cliente en la base de datos.');
      } else {
        handleFirestoreError(err, OperationType.WRITE, 'finance_entries/clients');
        notify('error', 'No se pudo registrar el cobro CxC.');
      }
    } finally {
      setIsProcessingAction(false);
    }
  };

  const handleQuickPayCxP = async (item: CalendarItem) => {
    if (!item.billRecord?.id || isProcessingAction) return;
    setIsProcessingAction(true);
    try {
      const targetAcc = financeAccounts.find(a => a.id === actionAccountId) || financeAccounts[0];
      const method = resolvePaymentMethodForAccount(targetAcc);
      const billRef = doc(db, 'supplier_bills', item.billRecord.id);
      const entryRef = doc(collection(db, 'finance_entries'));

      const paidSupplierName = await runTransaction(db, async tx => {
        const billSnap = await tx.get(billRef);
        if (!billSnap.exists()) {
          throw new Error('BILL_NOT_FOUND');
        }
        const liveBill = billSnap.data();
        if (liveBill.status === 'paid') {
          throw new Error('BILL_ALREADY_PAID');
        }

        const billAmount = Math.max(0, Number(liveBill.amount || 0));
        const isFiscal = Boolean(liveBill.isFiscal);
        const taxRateValue = isFiscal ? 16 : 0;
        const calculatedTaxAmount = isFiscal ? Number((billAmount * (16 / 116)).toFixed(2)) : 0;
        const nowIso = new Date().toISOString();

        tx.update(billRef, {
          status: 'paid',
          paymentMethod: method,
          financeAccountId: targetAcc?.id || '',
          paidAt: nowIso
        });

        tx.set(entryRef, {
          type: 'expense',
          category: liveBill.category || 'Insumos',
          amount: billAmount,
          description: `Pago a Proveedor: ${liveBill.supplierName || 'Proveedor'} - ${liveBill.description || ''}`,
          timestamp: nowIso,
          isFiscal,
          supplierBillId: item.billRecord.id,
          supplierName: liveBill.supplierName || 'Proveedor',
          fiscalInvoice: liveBill.fiscalInvoice || '',
          taxRate: taxRateValue,
          taxAmount: calculatedTaxAmount,
          withholdingRate: 0,
          withholdingAmount: 0,
          paymentMethod: method,
          financeAccountId: targetAcc?.id || ''
        });

        return liveBill.supplierName || item.billRecord.supplierName || 'Proveedor';
      });

      setActionItemId(null);
      notify('success', `Factura de ${paidSupplierName} pagada desde ${targetAcc?.name || 'Bancos'}.`);
    } catch (err: any) {
      if (err?.message === 'BILL_ALREADY_PAID') {
        setActionItemId(null);
        notify('error', 'Esta factura de proveedor ya figura como pagada.');
      } else if (err?.message === 'BILL_NOT_FOUND') {
        notify('error', 'No se encontró la factura de proveedor.');
      } else {
        handleFirestoreError(err, OperationType.WRITE, 'supplier_bills/finance_entries');
        notify('error', 'No se pudo procesar el pago de CxP.');
      }
    } finally {
      setIsProcessingAction(false);
    }
  };

  const handleQuickPaySeniatOrPayroll = async (item: CalendarItem) => {
    if (isProcessingAction) return;
    const payAmt = Math.max(0, Number(actionAmountUsd) || item.amountUsd);
    if (payAmt <= 0) {
      notify('error', 'El monto a registrar debe ser mayor a 0.');
      return;
    }
    setIsProcessingAction(true);
    try {
      const targetAcc = financeAccounts.find(a => a.id === actionAccountId) || financeAccounts[0];
      const method = resolvePaymentMethodForAccount(targetAcc);

      await addDoc(collection(db, 'finance_entries'), {
        type: 'expense',
        category: item.kind === 'seniat' ? 'Impuestos' : 'Nómina',
        amount: payAmt,
        description: `${item.title} (${item.invoiceOrRef})`,
        timestamp: new Date().toISOString(),
        isFiscal: false,
        paymentMethod: method,
        financeAccountId: targetAcc?.id || ''
      });

      setActionItemId(null);
      notify('success', `Egreso por ${formatPrice(payAmt)} registrado en ${targetAcc?.name || 'Bancos'}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'finance_entries');
      notify('error', 'Error registrando el pago.');
    } finally {
      setIsProcessingAction(false);
    }
  };

  const handleSaveClientDueDate = async (clientId: string) => {
    if (!editingClientDueDate) return;
    try {
      await updateDoc(doc(db, 'clients', clientId), {
        creditDueDate: editingClientDueDate
      });
      setEditingClientDueId(null);
      setSelectedDateIso(editingClientDueDate);
      notify('success', 'Fecha de vencimiento CxC actualizada.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `clients/${clientId}`);
      notify('error', 'No se pudo actualizar la fecha de cobro.');
    }
  };

  // =====================================================================
  // 7. CASH FLOW PROJECTION CHART DATA (15, 30, OR 60 DAYS)
  // =====================================================================
  const projectionChartData = useMemo(() => {
    const startBalance = treasurySummary.totalLiquidBalance;
    const endHorizonIso = addDaysIso(todayIso, horizonDays);
    const mult = currencyMode === 'VES' ? safeRate : 1;

    // Group projected items by dateIso between todayIso and endHorizonIso
    const dailyMap = new Map<string, { inflow: number; outflow: number }>();

    // Initialize every day or active days in horizon for smooth timeline
    for (let d = 0; d <= horizonDays; d++) {
      const iso = addDaysIso(todayIso, d);
      dailyMap.set(iso, { inflow: 0, outflow: 0 });
    }

    allScheduledItems.forEach(item => {
      if (item.status === 'paid') return;
      // Overdue items hit Day 0 (today) immediately as immediate liquidity impact
      const effectiveIso = item.dateIso < todayIso ? todayIso : item.dateIso;
      if (effectiveIso > endHorizonIso) return;
      const bucket = dailyMap.get(effectiveIso) || { inflow: 0, outflow: 0 };
      if (item.direction === 'in') {
        bucket.inflow += item.amountUsd;
      } else {
        bucket.outflow += item.amountUsd;
      }
      dailyMap.set(effectiveIso, bucket);
    });

    let runningBalance = startBalance;
    const series: Array<{
      dateIso: string;
      label: string;
      entradas: number;
      salidas: number;
      saldoAcumulado: number;
    }> = [];

    Array.from(dailyMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .forEach(([iso, vals]) => {
        runningBalance = runningBalance + vals.inflow - vals.outflow;
        const dt = new Date(`${iso}T12:00:00`);
        series.push({
          dateIso: iso,
          label: dt.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' }),
          entradas: Number((vals.inflow * mult).toFixed(2)),
          salidas: Number((vals.outflow * mult).toFixed(2)),
          saldoAcumulado: Number((runningBalance * mult).toFixed(2))
        });
      });

    return series;
  }, [allScheduledItems, treasurySummary.totalLiquidBalance, horizonDays, todayIso, currencyMode, safeRate]);

  // =====================================================================
  // 8. CHRONOLOGICAL CASH FLOW TABLE (BANK MOVEMENTS + PROJECTED ITEMS)
  // =====================================================================
  const cashFlowTableRows: CashFlowTableRow[] = useMemo(() => {
    const rawRows: Omit<CashFlowTableRow, 'projectedBalanceUsd'>[] = [];

    // 1. Real historical/current bank movements inside date range
    allEntries.forEach((entry, idx) => {
      const m = (entry.paymentMethod || '').toLowerCase();
      if (m === 'credito') return;
      const dateIso = toIsoDate(entry.timestamp);
      if (tableDateStart && dateIso < tableDateStart) return;
      if (tableDateEnd && dateIso > tableDateEnd) return;

      const matchedAcc = findAccountForEntry(financeAccounts, entry);
      const accountId = matchedAcc?.id || 'unassigned';
      if (tableAccountId !== 'all' && accountId !== tableAccountId) return;

      const amt = Number(entry.amount || 0);
      rawRows.push({
        id: `mov-${entry.id || idx}`,
        dateIso,
        dateDisplay: formatDateDdMmYyyy(dateIso),
        concept: entry.description || entry.category,
        type: 'Movimiento Banco',
        accountId,
        accountName: matchedAcc?.name || 'Cuenta General',
        inflowUsd: entry.type === 'income' ? amt : 0,
        outflowUsd: entry.type === 'expense' ? amt : 0,
        isProjected: false,
        statusLabel: 'Ejecutado'
      });
    });

    // 2. Projected CxC / CxP / SENIAT items inside date range
    const defaultCashAcc =
      financeAccounts.find(a => a.type === 'cash' || a.type === 'bank_ves') || financeAccounts[0];
    const defaultTaxAcc =
      financeAccounts.find(a => a.type === 'bank_ves') || defaultCashAcc;

    allScheduledItems.forEach(item => {
      if (item.status === 'paid') return;
      if (tableDateStart && item.dateIso < tableDateStart) return;
      if (tableDateEnd && item.dateIso > tableDateEnd) return;

      const targetAcc = item.kind === 'seniat' ? defaultTaxAcc : defaultCashAcc;
      const accountId = targetAcc?.id || 'unassigned';
      if (tableAccountId !== 'all' && accountId !== tableAccountId) return;

      const ledgerType: CashFlowLedgerRowType =
        item.kind === 'cxc'
          ? 'Cobro CxC'
          : item.kind === 'seniat'
            ? 'Impuesto SENIAT'
            : 'Pago CxP';

      rawRows.push({
        id: `proj-${item.id}`,
        dateIso: item.dateIso,
        dateDisplay: formatDateDdMmYyyy(item.dateIso),
        concept: `${item.title} (${item.invoiceOrRef})`,
        type: ledgerType,
        accountId,
        accountName: targetAcc?.name || 'Por asignar',
        inflowUsd: item.direction === 'in' ? item.amountUsd : 0,
        outflowUsd: item.direction === 'out' ? item.amountUsd : 0,
        isProjected: true,
        statusLabel:
          item.status === 'overdue'
            ? 'Vencido'
            : item.status === 'due_soon'
              ? 'Por vencer'
              : 'Programado'
      });
    });

    rawRows.sort((a, b) => a.dateIso.localeCompare(b.dateIso));

    // Compute starting balance for selected account or total liquid treasury
    const selectedAccObj =
      tableAccountId === 'all'
        ? null
        : treasurySummary.computedAccounts.find(a => a.id === tableAccountId);
    let runningBalance = selectedAccObj
      ? selectedAccObj.realBalance
      : treasurySummary.totalLiquidBalance;

    // For historical movements before today, we display their effect, while projected items advance from today's balance
    return rawRows.map(r => {
      if (r.isProjected) {
        runningBalance = runningBalance + r.inflowUsd - r.outflowUsd;
      }
      return {
        ...r,
        projectedBalanceUsd: Number(runningBalance.toFixed(2))
      };
    });
  }, [
    allEntries,
    allScheduledItems,
    financeAccounts,
    treasurySummary,
    tableDateStart,
    tableDateEnd,
    tableAccountId
  ]);

  const formatMoneyByMode = (usd: number) => {
    if (currencyMode === 'VES') {
      return `Bs. ${formatBsPlain(usd * safeRate)}`;
    }
    return formatPrice(usd);
  };

  const selectedAccountLabel =
    tableAccountId === 'all'
      ? 'Todas las Cuentas y Cajas'
      : financeAccounts.find(a => a.id === tableAccountId)?.name || 'Cuenta';

  const exportMeta = {
    restaurantName,
    rif: companyRif,
    currencyMode,
    exchangeRate: safeRate,
    dateRangeLabel: `${tableDateStart || 'Inicio'} al ${tableDateEnd || 'Fin'}`,
    accountLabel: selectedAccountLabel,
    startingBalanceUsd: treasurySummary.totalLiquidBalance
  };

  return (
    <div className="space-y-6">
      {/* Fixed floating notification toast (always visible regardless of scroll) */}
      {banner && (
        <div
          role="status"
          className={`fixed top-5 right-5 z-[120] max-w-md px-4 py-3 rounded-2xl text-xs font-bold flex items-center justify-between gap-3 border shadow-xl ${
            banner.type === 'success'
              ? 'bg-emerald-600 border-emerald-700 text-white'
              : 'bg-rose-600 border-rose-700 text-white'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'success' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
            <span>{banner.msg}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="opacity-80 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* =================================================================
          1. TARJETAS KPI SUPERIORES (USD + Bs. BCV)
         ================================================================= */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Saldo Disponible Hoy */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Saldo Disponible Hoy
            </span>
            <span className="p-1.5 rounded-lg bg-slate-100 text-slate-700">
              <Wallet size={14} />
            </span>
          </div>
          <div className="mt-2.5">
            <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900">
              {formatPrice(kpis.availableTodayUsd)}
            </div>
            <div className="text-xs font-mono font-bold text-slate-500 mt-0.5">
              {formatBs(toBolivares(kpis.availableTodayUsd))}
            </div>
          </div>
          <p className="text-[11px] text-slate-400 mt-3">
            Suma real de {financeAccounts.length} bancos y cajas activas.
          </p>
        </div>

        {/* Por Cobrar del Período (CxC) */}
        <div className="bg-emerald-50/70 p-5 rounded-2xl border border-emerald-200/80 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
              Por Cobrar del Período (CxC)
            </span>
            <span className="p-1.5 rounded-lg bg-emerald-100 text-emerald-700">
              <ArrowUpRight size={14} />
            </span>
          </div>
          <div className="mt-2.5">
            <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-800">
              {formatPrice(kpis.cxcPeriodUsd)}
            </div>
            <div className="text-xs font-mono font-bold text-emerald-600/90 mt-0.5">
              {formatBs(toBolivares(kpis.cxcPeriodUsd))}
            </div>
          </div>
          <p className="text-[11px] text-emerald-700/80 mt-3">
            Cuentas por cobrar previstas en {getPeriodLabelEs(selectedMonth)}.
          </p>
        </div>

        {/* Por Pagar del Período (CxP + Impuestos) */}
        <div className="bg-rose-50/70 p-5 rounded-2xl border border-rose-200/80 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700">
              Por Pagar del Período (CxP + Imp.)
            </span>
            <span className="p-1.5 rounded-lg bg-rose-100 text-rose-700">
              <ArrowDownRight size={14} />
            </span>
          </div>
          <div className="mt-2.5">
            <div className="text-2xl font-extrabold font-mono tabular-nums text-rose-800">
              {formatPrice(kpis.totalPayableAndTaxUsd)}
            </div>
            <div className="text-xs font-mono font-bold text-rose-600/90 mt-0.5">
              {formatBs(toBolivares(kpis.totalPayableAndTaxUsd))}
            </div>
          </div>
          <p className="text-[11px] text-rose-700/80 mt-3 font-mono">
            CxP/Nómina: {formatPrice(kpis.cxpPeriodUsd)} · SENIAT: {formatPrice(kpis.seniatPeriodUsd)}
          </p>
        </div>

        {/* Flujo Neto Proyectado */}
        <div
          className={`p-5 rounded-2xl border shadow-2xs flex flex-col justify-between ${
            kpis.netProjectedUsd >= 0
              ? 'bg-emerald-600 border-emerald-700 text-white'
              : 'bg-rose-600 border-rose-700 text-white'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider opacity-90">
              Flujo Neto Proyectado
            </span>
            <span className="px-2 py-0.5 rounded-md bg-white/20 text-[10px] font-extrabold uppercase">
              {kpis.netProjectedUsd >= 0 ? 'Positivo' : 'Déficit'}
            </span>
          </div>
          <div className="mt-2.5">
            <div className="text-2xl font-extrabold font-mono tabular-nums flex items-center gap-1.5">
              {kpis.netProjectedUsd >= 0 ? <TrendingUp size={20} /> : <TrendingDown size={20} />}
              <span>{formatPrice(kpis.netProjectedUsd)}</span>
            </div>
            <div className="text-xs font-mono font-bold opacity-90 mt-0.5">
              {formatBs(toBolivares(kpis.netProjectedUsd))}
            </div>
          </div>
          <p className="text-[11px] opacity-85 mt-3">
            (Saldo Hoy + CxC) − (CxP + Nómina + SENIAT)
          </p>
        </div>
      </div>

      {/* =================================================================
          BANNER SUPERIOR: ALERTAS DE VENCIMIENTO (ROJO VENCIDAS / ÁMBAR <=3D)
         ================================================================= */}
      {urgentAlerts.length > 0 && (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle size={16} className="text-rose-600" />
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                Alertas de Vencimiento ({urgentAlerts.length})
              </h3>
            </div>
            <span className="text-[11px] text-slate-500">
              Haz clic en cualquier alerta para abrir ese día en el panel lateral
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {urgentAlerts.map(alertItem => {
              const isOverdue = alertItem.status === 'overdue';
              return (
                <button
                  key={alertItem.id}
                  type="button"
                  onClick={() => {
                    setSelectedMonth(alertItem.dateIso.slice(0, 7));
                    setSelectedDateIso(alertItem.dateIso);
                  }}
                  className={`px-3 py-2 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                    isOverdue
                      ? 'bg-rose-50 border-rose-200 text-rose-900 hover:bg-rose-100'
                      : 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      isOverdue ? 'bg-rose-600' : 'bg-amber-500'
                    }`}
                  />
                  <div className="text-xs">
                    <div className="font-extrabold leading-tight">
                      {alertItem.title}{' '}
                      <span className="font-mono font-bold">({formatPrice(alertItem.amountUsd)})</span>
                    </div>
                    <div className="text-[10px] opacity-80 font-mono">
                      {isOverdue
                        ? `Vencida hace ${Math.abs(alertItem.diffDays)} día(s) · ${formatDateDdMmYyyy(alertItem.dateIso)}`
                        : alertItem.diffDays === 0
                          ? `Vence HOY · ${formatDateDdMmYyyy(alertItem.dateIso)}`
                          : `Vence en ${alertItem.diffDays} día(s) · ${formatDateDdMmYyyy(alertItem.dateIso)}`}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* =================================================================
          2. CALENDARIO INTERACTIVO + PANEL LATERAL DE DETALLE (SIN MODALS)
         ================================================================= */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Calendar Main Card (8 cols) */}
        <div className="xl:col-span-8 bg-white border border-slate-200/80 rounded-2xl shadow-2xs p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => changeMonthBy(-1)}
                className="p-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer"
                title="Mes anterior"
              >
                <ChevronLeft size={16} />
              </button>
              <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
                <CalendarIcon size={14} className="text-slate-500" />
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={e => {
                    const ym = e.target.value || currentMonth;
                    setSelectedMonth(ym);
                    setSelectedDateIso(`${ym}-01`);
                  }}
                  className="bg-transparent text-xs font-extrabold text-slate-900 outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => changeMonthBy(1)}
                className="p-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer"
                title="Mes siguiente"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            {/* Category Filters */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'cxc', label: 'Solo CxC' },
                  { id: 'cxp', label: 'Solo CxP' },
                  { id: 'seniat', label: 'Solo Impuestos SENIAT' }
                ] as { id: CalendarFilterKind; label: string }[]
              ).map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setCalendarFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    calendarFilter === f.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Color Legend */}
          <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-slate-500 px-1">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
              Entradas / Vencimientos CxC
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
              Salidas / Vencimientos CxP &amp; Nómina
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-violet-600" />
              Vencimientos Fiscales SENIAT (1ra / 2da Quincena)
            </span>
          </div>

          {/* 7-column Weekday Calendar Grid */}
          <div className="grid grid-cols-7 gap-1.5">
            {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map(day => (
              <div
                key={day}
                className="text-center text-[10px] font-extrabold uppercase tracking-wider text-slate-400 py-1.5"
              >
                {day}
              </div>
            ))}

            {calendarDays.map((cell, idx) => {
              if (!cell.dateIso || !cell.dayNum) {
                return (
                  <div
                    key={`empty-${idx}`}
                    className="min-h-[86px] rounded-xl bg-slate-50/50 border border-dashed border-slate-100"
                  />
                );
              }

              const cxcSum = cell.items
                .filter(i => i.kind === 'cxc' && i.status !== 'paid')
                .reduce((s, i) => s + i.amountUsd, 0);
              const cxpSum = cell.items
                .filter(i => i.kind === 'cxp' && i.status !== 'paid')
                .reduce((s, i) => s + i.amountUsd, 0);
              const seniatItems = cell.items.filter(i => i.kind === 'seniat');
              const seniatSum = seniatItems.reduce((s, i) => s + i.amountUsd, 0);

              const isToday = cell.dateIso === todayIso;
              const isSelected = cell.dateIso === selectedDateIso;

              return (
                <button
                  key={cell.dateIso}
                  type="button"
                  onClick={() => setSelectedDateIso(cell.dateIso!)}
                  className={`min-h-[86px] p-1.5 rounded-xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                    isSelected
                      ? 'border-slate-900 bg-slate-50 ring-2 ring-slate-900/10'
                      : isToday
                        ? 'border-indigo-300 bg-indigo-50/30 hover:bg-slate-50'
                        : 'border-slate-200/80 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span
                      className={`text-xs font-mono font-extrabold px-1.5 py-0.5 rounded-md ${
                        isToday
                          ? 'bg-indigo-600 text-white'
                          : isSelected
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-700'
                      }`}
                    >
                      {cell.dayNum}
                    </span>
                    {cell.items.length > 0 && (
                      <span className="text-[9px] font-bold text-slate-400 font-mono">
                        {cell.items.length}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1 mt-1 w-full">
                    {cxcSum > 0 && (
                      <div className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-extrabold font-mono truncate">
                        +{formatPrice(cxcSum)}
                      </div>
                    )}
                    {cxpSum > 0 && (
                      <div className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[9px] font-extrabold font-mono truncate">
                        -{formatPrice(cxpSum)}
                      </div>
                    )}
                    {seniatItems.length > 0 && (
                      <div className="px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 text-[9px] font-extrabold font-mono truncate">
                        SENIAT {seniatSum > 0 ? formatPrice(seniatSum) : '✓'}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Inline Side Detail Panel (4 cols — NO floating modal) */}
        <div className="xl:col-span-4 bg-white border border-slate-200/80 rounded-2xl shadow-2xs p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block">
                Detalle del Día Seleccionado
              </span>
              <h4 className="text-sm font-extrabold text-slate-900 mt-0.5">
                {formatDateDdMmYyyy(selectedDateIso)}
                {selectedDateIso === todayIso && (
                  <span className="ml-2 px-2 py-0.5 rounded bg-indigo-100 text-indigo-700 text-[10px] font-extrabold">
                    HOY
                  </span>
                )}
              </h4>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-mono text-xs font-extrabold">
              {selectedDayItems.length} mov(s)
            </span>
          </div>

          {selectedDayItems.length === 0 ? (
            <div className="text-center py-10 bg-slate-50 rounded-2xl border border-dashed border-slate-200 px-4">
              <Clock size={26} className="mx-auto text-slate-300 mb-2" />
              <p className="text-xs font-bold text-slate-600">
                Sin vencimientos ni compromisos para esta fecha
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                Selecciona otro día con etiquetas verdes, rojas o moradas en el calendario.
              </p>
            </div>
          ) : (
            <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
              {selectedDayItems.map(item => {
                const isActionOpen = actionItemId === item.id;
                const badgeClass =
                  item.status === 'paid'
                    ? 'bg-emerald-100 text-emerald-800'
                    : item.status === 'overdue'
                      ? 'bg-rose-100 text-rose-800'
                      : item.status === 'due_soon'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-slate-100 text-slate-700';
                const statusText =
                  item.status === 'paid'
                    ? 'Saldado'
                    : item.status === 'overdue'
                      ? 'Vencido'
                      : item.status === 'due_soon'
                        ? 'Por Vencer'
                        : 'Pendiente';

                return (
                  <div
                    key={item.id}
                    className={`p-3.5 rounded-2xl border space-y-2.5 ${
                      item.kind === 'cxc'
                        ? 'border-emerald-200/80 bg-emerald-50/30'
                        : item.kind === 'seniat'
                          ? 'border-violet-200/80 bg-violet-50/30'
                          : 'border-rose-200/80 bg-rose-50/30'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-slate-900 truncate">
                          {item.title}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{item.subtitle}</div>
                        <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                          Ref/Fact: <strong>{item.invoiceOrRef}</strong>
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold shrink-0 ${badgeClass}`}>
                        {statusText}
                      </span>
                    </div>

                    <div className="flex items-center justify-between pt-1 border-t border-slate-200/60">
                      <div>
                        <div
                          className={`text-sm font-extrabold font-mono ${
                            item.direction === 'in' ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {item.direction === 'in' ? '+' : '-'}
                          {formatPrice(item.amountUsd)}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500">
                          {formatBs(toBolivares(item.amountUsd))}
                        </div>
                      </div>

                      {item.status !== 'paid' && (
                        <div className="flex items-center gap-1.5">
                          {item.kind === 'cxc' && item.clientRecord && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingClientDueId(
                                  editingClientDueId === item.clientRecord.id
                                    ? null
                                    : item.clientRecord.id
                                );
                                setEditingClientDueDate(item.dateIso);
                              }}
                              className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-[10px] font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                              title="Reprogramar fecha CxC"
                            >
                              Fecha
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (isActionOpen) {
                                setActionItemId(null);
                              } else {
                                setActionItemId(item.id);
                                setActionAmountUsd(item.amountUsd);
                              }
                            }}
                            className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold text-white cursor-pointer ${
                              item.kind === 'cxc'
                                ? 'bg-emerald-600 hover:bg-emerald-700'
                                : item.kind === 'seniat'
                                  ? 'bg-violet-600 hover:bg-violet-700'
                                  : 'bg-rose-600 hover:bg-rose-700'
                            }`}
                          >
                            {item.kind === 'cxc'
                              ? 'Registrar Cobro'
                              : item.kind === 'seniat'
                                ? 'Registrar Pago'
                                : 'Pagar CxP'}
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Inline Reprogram Due Date for CxC */}
                    {item.kind === 'cxc' &&
                      item.clientRecord &&
                      editingClientDueId === item.clientRecord.id && (
                        <div className="p-2.5 bg-white border border-slate-200 rounded-xl flex items-center gap-2">
                          <input
                            type="date"
                            value={editingClientDueDate}
                            onChange={e => setEditingClientDueDate(e.target.value)}
                            className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveClientDueDate(item.clientRecord.id)}
                            className="px-2.5 py-1 bg-slate-900 text-white rounded-lg text-[10px] font-bold cursor-pointer"
                          >
                            Guardar
                          </button>
                        </div>
                      )}

                    {/* Inline Quick Collection / Payment Drawer */}
                    {isActionOpen && (
                      <div className="p-3 bg-white border border-slate-200 rounded-xl space-y-2.5">
                        <div>
                          <label className="text-[10px] font-bold text-slate-500 block mb-1">
                            Cuenta / Banco en Tesorería
                          </label>
                          <select
                            value={actionAccountId}
                            onChange={e => setActionAccountId(e.target.value)}
                            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-bold"
                          >
                            {financeAccounts.map(acc => (
                              <option key={acc.id} value={acc.id}>
                                {acc.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        {(item.kind === 'cxc' || item.kind === 'seniat' || item.payrollMeta) && (
                          <div>
                            <label className="text-[10px] font-bold text-slate-500 block mb-1">
                              Monto (USD)
                            </label>
                            <NumericInput
                              value={actionAmountUsd}
                              onChange={e => setActionAmountUsd(Number(e.target.value) || 0)}
                              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold"
                            />
                          </div>
                        )}

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isProcessingAction}
                            onClick={() => {
                              if (item.kind === 'cxc') handleQuickCollectCxC(item);
                              else if (item.billRecord) handleQuickPayCxP(item);
                              else handleQuickPaySeniatOrPayroll(item);
                            }}
                            className="flex-1 py-2 btn-brand rounded-xl text-xs font-bold disabled:opacity-50 cursor-pointer"
                          >
                            {isProcessingAction ? 'Procesando...' : 'Confirmar en Bancos & Libro'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setActionItemId(null)}
                            className="px-2.5 py-2 bg-slate-100 text-slate-600 rounded-xl text-xs font-bold cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>

                        {item.kind === 'seniat' && onNavigateTab && (
                          <button
                            type="button"
                            onClick={() => onNavigateTab('fiscal')}
                            className="w-full text-[11px] font-bold text-violet-700 hover:underline text-center cursor-pointer"
                          >
                            Ver detalle tributario en Impuestos SENIAT →
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* =================================================================
          3. PROYECCIÓN DE FLUJO DE CAJA (GRÁFICO + TABLA CRONOLÓGICA)
         ================================================================= */}
      <div className="bg-white border border-slate-200/80 rounded-2xl shadow-2xs p-5 sm:p-6 space-y-6">
        {/* Header & Horizon Controls */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              Proyección de Flujo de Caja (Cash Flow)
            </h3>
            <p className="text-xs text-slate-500">
              Entradas vs. Salidas y Saldo Acumulado proyectado con fechas de vencimiento de CxC, CxP y compromisos SENIAT.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Horizon 15 / 30 / 60 days */}
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
              {([15, 30, 60] as ProjectionHorizon[]).map(days => (
                <button
                  key={days}
                  type="button"
                  onClick={() => handleSelectHorizon(days)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    horizonDays === days
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {days} días
                </button>
              ))}
            </div>

            {/* Currency Toggle USD / Bs */}
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
              {(['USD', 'VES'] as const).map(curr => (
                <button
                  key={curr}
                  type="button"
                  onClick={() => setCurrencyMode(curr)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    currencyMode === curr
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {curr === 'USD' ? 'USD ($)' : 'Bs. (BCV)'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                try {
                  exportCashFlowCsv(cashFlowTableRows, exportMeta);
                  notify('success', 'CSV de Flujo de Caja descargado.');
                } catch (err) {
                  console.error('Error exporting Cash Flow CSV:', err);
                  notify('error', 'No se pudo generar el archivo CSV.');
                }
              }}
              className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download size={14} />
              <span>Exportar CSV</span>
            </button>
            <button
              type="button"
              onClick={() => {
                try {
                  if (pdfPreview?.blobUrl) {
                    URL.revokeObjectURL(pdfPreview.blobUrl);
                  }
                  const res = exportCashFlowPdf(cashFlowTableRows, exportMeta);
                  setPdfPreview({
                    filename: res.filename,
                    blobUrl: res.blobUrl,
                    rows: cashFlowTableRows,
                    meta: exportMeta,
                    totIn: res.totIn,
                    totOut: res.totOut,
                    finalBalance: res.finalBalance
                  });
                  notify('success', `PDF generado (${res.filename}). Descárgalo o imprímelo desde la vista previa.`);
                } catch (err) {
                  console.error('Error exporting Cash Flow PDF:', err);
                  notify('error', 'No se pudo generar el PDF de Flujo de Caja.');
                }
              }}
              className="px-3.5 py-2 btn-brand rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Printer size={14} />
              <span>Exportar PDF</span>
            </button>
          </div>
        </div>

        {/* Visual ComposedChart (Bars for Entradas vs Salidas + Line for Saldo Acumulado) */}
        <div className="bg-slate-50/70 border border-slate-200/70 rounded-2xl p-4">
          <SafeChartContainer className="h-[300px] w-full min-w-0">
            <ComposedChart data={projectionChartData} margin={{ top: 10, right: 20, left: 16, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} />
              <YAxis
                width={currencyMode === 'VES' ? 105 : 74}
                tick={{ fontSize: 10, fill: '#64748b' }}
                tickFormatter={val =>
                  currencyMode === 'VES'
                    ? `Bs.${Number(val).toLocaleString('es-VE', { maximumFractionDigits: 0 })}`
                    : `$${Number(val).toLocaleString('en-US', { maximumFractionDigits: 0 })}`
                }
              />
              <Tooltip
                formatter={(value: any, name: any) => {
                  const num = Number(value || 0);
                  const fmt =
                    currencyMode === 'VES'
                      ? `Bs. ${formatBsPlain(num)}`
                      : `$${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
                  return [fmt, name];
                }}
                contentStyle={{
                  borderRadius: '12px',
                  borderColor: '#e2e8f0',
                  fontSize: '12px'
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Bar dataKey="entradas" name="Entradas (+)" fill="#10b981" radius={[4, 4, 0, 0]} />
              <Bar dataKey="salidas" name="Salidas (-)" fill="#f43f5e" radius={[4, 4, 0, 0]} />
              <Line
                type="monotone"
                dataKey="saldoAcumulado"
                name="Saldo Acumulado"
                stroke="#4f46e5"
                strokeWidth={2.5}
                dot={false}
              />
            </ComposedChart>
          </SafeChartContainer>
        </div>

        {/* Chronological Table Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200/70">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-extrabold text-slate-600">Rango:</span>
            <input
              type="date"
              value={tableDateStart}
              onChange={e => setTableDateStart(e.target.value)}
              className="bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold"
            />
            <span className="text-slate-400">a</span>
            <input
              type="date"
              value={tableDateEnd}
              onChange={e => setTableDateEnd(e.target.value)}
              className="bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Landmark size={14} className="text-slate-400" />
            <span className="font-extrabold text-slate-600">Cuenta:</span>
            <select
              value={tableAccountId}
              onChange={e => setTableAccountId(e.target.value)}
              className="bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800"
            >
              <option value="all">Todas las Cuentas y Cajas</option>
              {financeAccounts.map(acc => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Chronological Cash Flow Table */}
        <div className="overflow-x-auto border border-slate-200 rounded-2xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                <th className="p-3.5">Fecha</th>
                <th className="p-3.5">Concepto</th>
                <th className="p-3.5">Tipo</th>
                <th className="p-3.5">Cuenta / Banco</th>
                <th className="p-3.5 text-right">Entrada (+)</th>
                <th className="p-3.5 text-right">Salida (-)</th>
                <th className="p-3.5 text-right">Saldo Acumulado Proyectado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cashFlowTableRows.map(row => {
                const typeBadge =
                  row.type === 'Cobro CxC'
                    ? 'bg-emerald-100 text-emerald-800'
                    : row.type === 'Pago CxP'
                      ? 'bg-rose-100 text-rose-800'
                      : row.type === 'Impuesto SENIAT'
                        ? 'bg-violet-100 text-violet-800'
                        : 'bg-sky-100 text-sky-800';

                return (
                  <tr
                    key={row.id}
                    className={`hover:bg-slate-50/80 transition-colors ${
                      row.isProjected ? 'bg-slate-50/30' : ''
                    }`}
                  >
                    <td className="p-3.5 font-mono whitespace-nowrap font-semibold text-slate-700">
                      {row.dateDisplay}
                    </td>
                    <td className="p-3.5 max-w-[260px]">
                      <div className="font-bold text-slate-900 truncate">{row.concept}</div>
                      <div className="text-[10px] text-slate-400">{row.statusLabel}</div>
                    </td>
                    <td className="p-3.5 whitespace-nowrap">
                      <span className={`px-2.5 py-0.5 rounded-md text-[10px] font-extrabold ${typeBadge}`}>
                        {row.type}
                      </span>
                    </td>
                    <td className="p-3.5 text-slate-600 font-semibold whitespace-nowrap">
                      {row.accountName}
                    </td>
                    <td className="p-3.5 text-right font-mono font-bold text-emerald-600 whitespace-nowrap">
                      {row.inflowUsd > 0 ? `+${formatMoneyByMode(row.inflowUsd)}` : '—'}
                    </td>
                    <td className="p-3.5 text-right font-mono font-bold text-rose-600 whitespace-nowrap">
                      {row.outflowUsd > 0 ? `-${formatMoneyByMode(row.outflowUsd)}` : '—'}
                    </td>
                    <td
                      className={`p-3.5 text-right font-mono font-extrabold whitespace-nowrap ${
                        row.projectedBalanceUsd >= 0 ? 'text-slate-900' : 'text-rose-700'
                      }`}
                    >
                      {formatMoneyByMode(row.projectedBalanceUsd)}
                    </td>
                  </tr>
                );
              })}

              {cashFlowTableRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-10 text-center text-slate-400 font-semibold">
                    No hay movimientos bancarios ni compromisos programados en el rango de fechas y cuenta seleccionados.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* PDF Export Preview, Download & Print Fallback Modal */}
      {pdfPreview && (
        <div
          className="fixed inset-0 z-[130] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={closePdfPreview}
        >
          <div
            className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-6xl w-full max-h-[90vh] flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-5 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-black uppercase tracking-wider">
                  Reporte PDF — Flujo de Caja Proyectado
                </h4>
                <p className="text-xs text-slate-300 font-mono mt-0.5">
                  {pdfPreview.filename} • {pdfPreview.rows.length} movimientos
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={pdfPreview.blobUrl}
                  download={pdfPreview.filename}
                  className="px-3.5 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors"
                >
                  <Download size={14} />
                  <span>Descargar PDF</span>
                </a>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Printer size={14} />
                  <span>Imprimir / Guardar PDF</span>
                </button>
                <button
                  type="button"
                  onClick={closePdfPreview}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                  title="Cerrar"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3">
                  <span className="text-[10px] font-bold uppercase text-emerald-700 block">Total Entradas</span>
                  <span className="text-base font-black font-mono text-emerald-800">
                    +{formatMoneyByMode(pdfPreview.totIn)}
                  </span>
                </div>
                <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3">
                  <span className="text-[10px] font-bold uppercase text-rose-700 block">Total Salidas</span>
                  <span className="text-base font-black font-mono text-rose-800">
                    -{formatMoneyByMode(pdfPreview.totOut)}
                  </span>
                </div>
                <div className="bg-slate-100 border border-slate-200 rounded-2xl p-3">
                  <span className="text-[10px] font-bold uppercase text-slate-600 block">Saldo Final Proyectado</span>
                  <span className="text-base font-black font-mono text-slate-900">
                    {formatMoneyByMode(pdfPreview.finalBalance)}
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                <table className="w-full min-w-[720px] text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                      <th className="p-3 whitespace-nowrap">Fecha</th>
                      <th className="p-3">Concepto</th>
                      <th className="p-3 whitespace-nowrap">Tipo</th>
                      <th className="p-3 whitespace-nowrap">Cuenta</th>
                      <th className="p-3 text-right whitespace-nowrap">Entrada (+)</th>
                      <th className="p-3 text-right whitespace-nowrap">Salida (-)</th>
                      <th className="p-3 text-right whitespace-nowrap">Saldo Proy.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pdfPreview.rows.map(r => (
                      <tr key={r.id}>
                        <td className="p-2.5 font-mono whitespace-nowrap">{r.dateDisplay}</td>
                        <td className="p-2.5 font-bold text-slate-900">{r.concept}</td>
                        <td className="p-2.5 whitespace-nowrap">{r.type}</td>
                        <td className="p-2.5 whitespace-nowrap text-slate-600">{r.accountName}</td>
                        <td className="p-2.5 text-right font-mono text-emerald-600 whitespace-nowrap">
                          {r.inflowUsd > 0 ? `+${formatMoneyByMode(r.inflowUsd)}` : '—'}
                        </td>
                        <td className="p-2.5 text-right font-mono text-rose-600 whitespace-nowrap">
                          {r.outflowUsd > 0 ? `-${formatMoneyByMode(r.outflowUsd)}` : '—'}
                        </td>
                        <td className="p-2.5 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                          {formatMoneyByMode(r.projectedBalanceUsd)}
                        </td>
                      </tr>
                    ))}
                    {pdfPreview.rows.length === 0 && (
                      <tr>
                        <td colSpan={7} className="p-6 text-center text-slate-400">
                          No hay movimientos en el rango seleccionado.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
