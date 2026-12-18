import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  setDoc,
  updateDoc
} from 'firebase/firestore';
import {
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  Edit3,
  FileCode,
  FileSpreadsheet,
  FileText,
  Layers,
  Package,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Settings2,
  ShieldAlert,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { getCaracasIsoDate } from '../lib/dateUtils';
import ERPSubMenuTabs from './ERPSubMenuTabs';
import NumericInput from './NumericInput';
import {
  DEFAULT_VALERY_CHART_OF_ACCOUNTS,
  VALERY_CLASS_LABELS,
  ValeryAccount,
  ValeryAccountClass,
  parseValeryAccountsImport,
  resolveTreasuryValeryCode,
  resolveValeryAccountForCategory
} from '../lib/valeryChartOfAccounts';
import {
  CompanyFiscalInfo,
  ISLR_DECRETO_1808_CONCEPTS,
  InventarioArt177Row,
  LibroDiarioRow,
  SeniatAdjustment,
  SeniatDocType,
  SeniatPurchaseRow,
  SeniatRetentionItem,
  SeniatSalesRow,
  SeniatVoidedForm,
  SeniatZReport,
  buildMixtoSalesRows,
  buildSalesAliquotSummary,
  exportInventarioArt177Csv,
  exportInventarioArt177Pdf,
  exportLibroComprasCsv,
  exportLibroComprasPdf,
  exportLibroDiarioCsv,
  exportLibroVentasCsv,
  exportLibroVentasPdf,
  exportSeniatIslrRetentionsXml,
  exportSeniatIvaRetentionsTxt,
  exportValeryChartCsv,
  extractRifTerminalDigit,
  formatBsPlain,
  formatDateDdMmYyyy,
  formatRifDisplay,
  generateRetentionVoucherNumber,
  getPeriodLabelEs,
  getQuincenaFromDate,
  getSeniatCalendarForPeriod,
  isValidVenezuelanRif,
  normalizeRifPortal,
  toIsoDate
} from '../lib/seniatExports';

export interface FinanceEntryFiscalInput {
  id?: string;
  type: 'income' | 'expense';
  category: string;
  amount: number;
  description: string;
  timestamp: string;
  isFiscal: boolean;
  fiscalInvoice?: string;
  fiscalControl?: string;
  taxRate?: number;
  taxAmount?: number;
  withholdingRate?: number;
  withholdingAmount?: number;
  paymentMethod: string;
  isAutomatic?: boolean;
  sessionId?: string;
  igtfAmount?: number;
  currency?: string;
  supplierBillId?: string;
  clientName?: string | null;
  clientRif?: string;
  supplierRif?: string;
  supplierName?: string;
  fiscalDocType?: '01' | '02' | '03';
  affectedDoc?: string;
  exemptAmountBs?: number;
  baseAmountBs?: number;
  ivaCreditoBs?: number;
  ivaRetentionPercent?: 0 | 75 | 100;
  ivaRetenidoBs?: number;
  retentionVoucherNumber?: string;
  islrConceptCode?: string;
  islrPercent?: number;
  islrRetenidoBs?: number;
  reversedTransactionId?: string;
  reversedEntryId?: string;
}

export interface SeniatFiscalKpiSummary {
  periodLabel: string;
  ivaDebitoBs: number;
  ivaDebitoUSD: number;
  ivaCreditoBs: number;
  ivaCreditoUSD: number;
  igtfBs: number;
  igtfUSD: number;
  retencionesBs: number;
  retencionesUSD: number;
  ivaNetoAPagarBs?: number;
  ivaNetoAPagarUSD?: number;
}

interface SeniatFiscalModuleProps {
  allEntries: FinanceEntryFiscalInput[];
  manualEntries: FinanceEntryFiscalInput[];
  supplierBills: any[];
  settings: any;
  exchangeRate: number;
  activeCurrency: string;
  formatPrice: (amount: number) => string;
  formatBs: (amountBs: number) => string;
  toBolivares: (amount: number) => number;
  onSelectEntryDetail: (entry: any) => void;
  onFiscalSummaryChange?: (summary: SeniatFiscalKpiSummary) => void;
}

type FiscalSubTab = 'ventas' | 'compras' | 'forma30' | 'retenciones' | 'contabilidad' | 'calendario';
type SalesReportMode = 'detallado' | 'mixto' | 'alicuota' | 'impresora';
type ContabilidadSection = 'plan' | 'diario' | 'art177';

interface FiscalSettingsDoc {
  razonSocial?: string;
  rif?: string;
  taxpayerType?: 'especial' | 'ordinario';
  fiscalPrinterSerial?: string;
  excessCreditByPeriod?: Record<string, number>;
  customValeryAccounts?: ValeryAccount[];
}

export default function SeniatFiscalModule({
  allEntries,
  manualEntries,
  supplierBills = [],
  settings,
  exchangeRate,
  activeCurrency,
  formatPrice,
  onSelectEntryDetail,
  onFiscalSummaryChange
}: SeniatFiscalModuleProps) {
  const safeRate = exchangeRate > 0 ? exchangeRate : 1;
  const currentMonth = getCaracasIsoDate().slice(0, 7);

  // Navigation
  const [subTab, setSubTab] = useState<FiscalSubTab>('ventas');
  const [selectedPeriod, setSelectedPeriod] = useState<string>(currentMonth);
  const [showAllPeriods, setShowAllPeriods] = useState<boolean>(false);
  const hasAutoAlignedPeriodRef = useRef(false);

  const totalFiscalSalesCount = useMemo(
    () => allEntries.filter(e => e.type === 'income' && e.isFiscal && Number(e.amount || 0) > 0.005).length,
    [allEntries]
  );

  const totalFiscalPurchasesCount = useMemo(
    () =>
      allEntries.filter(e => e.type === 'expense' && e.isFiscal).length +
      supplierBills.filter(b => b?.isFiscal && b?.status !== 'paid').length,
    [allEntries, supplierBills]
  );

  const latestFiscalPeriod = useMemo(() => {
    const periods = [
      ...allEntries.filter(e => e.isFiscal && Number(e.amount || 0) > 0.005).map(e => toIsoDate(e.timestamp).slice(0, 7)),
      ...supplierBills.filter(b => b?.isFiscal).map(b => toIsoDate(b.timestamp || b.dueDate).slice(0, 7))
    ]
      .filter(Boolean)
      .sort();
    return periods.length > 0 ? periods[periods.length - 1] : null;
  }, [allEntries, supplierBills]);

  const latestPurchasePeriod = useMemo(() => {
    const periods = [
      ...allEntries.filter(e => e.type === 'expense' && e.isFiscal).map(e => toIsoDate(e.timestamp).slice(0, 7)),
      ...supplierBills.filter(b => b?.isFiscal).map(b => toIsoDate(b.timestamp || b.dueDate).slice(0, 7))
    ]
      .filter(Boolean)
      .sort();
    return periods.length > 0 ? periods[periods.length - 1] : null;
  }, [allEntries, supplierBills]);

  useEffect(() => {
    if (hasAutoAlignedPeriodRef.current) return;
    const fiscalEntries = allEntries.filter(e => e.isFiscal && Number(e.amount || 0) > 0.005);
    const fiscalBills = supplierBills.filter(b => b?.isFiscal);
    if (fiscalEntries.length === 0 && fiscalBills.length === 0) return;

    const hasCurrentMonth =
      fiscalEntries.some(e => toIsoDate(e.timestamp).slice(0, 7) === currentMonth) ||
      fiscalBills.some(b => toIsoDate(b.timestamp || b.dueDate).slice(0, 7) === currentMonth);
    hasAutoAlignedPeriodRef.current = true;
    if (!hasCurrentMonth && latestFiscalPeriod) {
      setSelectedPeriod(latestFiscalPeriod);
    }
  }, [allEntries, supplierBills, currentMonth, latestFiscalPeriod]);

  // Inline feedback (no window.alert)
  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const showNotice = (type: 'success' | 'error' | 'info', message: string) => {
    setStatusBanner({ type, message });
    setTimeout(() => {
      setStatusBanner(prev => (prev?.message === message ? null : prev));
    }, 5500);
  };

  // Firestore fiscal states
  const [fiscalSettings, setFiscalSettings] = useState<FiscalSettingsDoc>({});
  const [adjustments, setAdjustments] = useState<SeniatAdjustment[]>([]);
  const [zReports, setZReports] = useState<SeniatZReport[]>([]);
  const [voidedForms, setVoidedForms] = useState<SeniatVoidedForm[]>([]);
  const [inventoryItems, setInventoryItems] = useState<any[]>([]);
  const [inventoryWastes, setInventoryWastes] = useState<any[]>([]);

  // Fiscal profile inline edit
  const [isEditingCompany, setIsEditingCompany] = useState(false);
  const [companyForm, setCompanyForm] = useState({
    razonSocial: '',
    rif: '',
    taxpayerType: 'especial' as 'especial' | 'ordinario',
    fiscalPrinterSerial: 'Z1B0012456'
  });

  useEffect(() => {
    const unsubSettings = onSnapshot(
      doc(db, 'settings', 'fiscal'),
      snap => {
        if (snap.exists()) {
          const data = snap.data() as FiscalSettingsDoc;
          setFiscalSettings(data);
        }
      },
      err => handleFirestoreError(err, OperationType.GET, 'settings/fiscal')
    );

    const unsubAdj = onSnapshot(
      query(collection(db, 'seniat_adjustments')),
      snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as SeniatAdjustment));
        setAdjustments(list);
      },
      err => handleFirestoreError(err, OperationType.LIST, 'seniat_adjustments')
    );

    const unsubZ = onSnapshot(
      query(collection(db, 'seniat_z_reports')),
      snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as SeniatZReport));
        list.sort((a, b) => b.date.localeCompare(a.date));
        setZReports(list);
      },
      err => handleFirestoreError(err, OperationType.LIST, 'seniat_z_reports')
    );

    const unsubVoided = onSnapshot(
      query(collection(db, 'seniat_voided_forms')),
      snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as SeniatVoidedForm));
        list.sort((a, b) => b.date.localeCompare(a.date));
        setVoidedForms(list);
      },
      err => handleFirestoreError(err, OperationType.LIST, 'seniat_voided_forms')
    );

    const unsubInv = onSnapshot(
      query(collection(db, 'inventory')),
      snap => {
        setInventoryItems(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      },
      err => handleFirestoreError(err, OperationType.LIST, 'inventory')
    );

    const unsubWastes = onSnapshot(
      query(collection(db, 'inventory_wastes')),
      snap => {
        setInventoryWastes(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      },
      err => handleFirestoreError(err, OperationType.LIST, 'inventory_wastes')
    );

    return () => {
      unsubSettings();
      unsubAdj();
      unsubZ();
      unsubVoided();
      unsubInv();
      unsubWastes();
    };
  }, []);

  const companyInfo: CompanyFiscalInfo = useMemo(() => {
    const razonSocial =
      fiscalSettings.razonSocial?.trim() ||
      settings?.restaurantName?.trim() ||
      'BOCADOS SC C.A.';
    const rawRif =
      fiscalSettings.rif?.trim() ||
      settings?.rif?.trim() ||
      settings?.pagoMovilId?.trim() ||
      'J-50000000-0';
    return {
      razonSocial,
      rif: formatRifDisplay(rawRif),
      periodYYYYMM: selectedPeriod,
      periodLabel: showAllPeriods ? 'Todos los Períodos' : getPeriodLabelEs(selectedPeriod)
    };
  }, [fiscalSettings, settings, selectedPeriod, showAllPeriods]);

  const taxpayerType = fiscalSettings.taxpayerType || 'especial';

  useEffect(() => {
    setCompanyForm({
      razonSocial: companyInfo.razonSocial,
      rif: companyInfo.rif,
      taxpayerType,
      fiscalPrinterSerial: fiscalSettings.fiscalPrinterSerial || 'Z1B0012456'
    });
  }, [companyInfo.razonSocial, companyInfo.rif, taxpayerType, fiscalSettings.fiscalPrinterSerial]);

  const handleSaveCompanyProfile = async () => {
    if (!companyForm.razonSocial.trim()) {
      showNotice('error', 'Ingresa la Razón Social fiscal de la empresa.');
      return;
    }
    if (!isValidVenezuelanRif(companyForm.rif)) {
      showNotice('error', 'Formato de RIF inválido. Ejemplo válido: J-12345678-9 o V-12345678.');
      return;
    }
    try {
      await setDoc(
        doc(db, 'settings', 'fiscal'),
        {
          razonSocial: companyForm.razonSocial.trim(),
          rif: formatRifDisplay(companyForm.rif),
          taxpayerType: companyForm.taxpayerType,
          fiscalPrinterSerial: companyForm.fiscalPrinterSerial.trim() || 'Z1B0012456'
        },
        { merge: true }
      );
      setIsEditingCompany(false);
      showNotice('success', 'Perfil tributario SENIAT actualizado correctamente.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/fiscal');
      showNotice('error', 'No se pudo guardar la configuración fiscal.');
    }
  };

  // Helper: period filter
  const matchesPeriod = (dateIso: string) => {
    if (showAllPeriods) return true;
    return dateIso.slice(0, 7) === selectedPeriod;
  };

  // =====================================================================
  // BUILD LIBRO DE VENTAS SENIAT ROWS
  // =====================================================================
  const salesAdjustmentsByTarget = useMemo(() => {
    const map = new Map<string, SeniatAdjustment>();
    adjustments
      .filter(a => a.kind === 'sale_override' && a.targetEntryId)
      .forEach(a => map.set(a.targetEntryId!, a));
    return map;
  }, [adjustments]);

  const allDetailedSalesRows: SeniatSalesRow[] = useMemo(() => {
    const rows: SeniatSalesRow[] = [];

    allEntries
      .filter(
        e =>
          (e.type === 'income' && e.isFiscal && e.category !== 'Abono / Saldo a Favor Cliente') ||
          (e.type === 'expense' &&
            e.isFiscal &&
            e.fiscalDocType === '03' &&
            Boolean(e.reversedTransactionId || (e.reversedEntryId && e.reversedEntryId.startsWith('sale-'))))
      )
      .forEach((entry, idx) => {
        const entryId = entry.id || `entry-${idx}`;
        const override = salesAdjustmentsByTarget.get(entryId);
        const totalUsd = Number(entry.amount || 0);
        if (totalUsd <= 0.005 && !override) return;

        const dateIso = override?.date || toIsoDate(entry.timestamp);
        if (!matchesPeriod(dateIso)) return;

        const rate = override ? override.aliquotPercent : entry.taxRate ?? 16;
        const totalBsDefault = totalUsd * safeRate;
        const exemptBs = override ? Number(override.exemptBs || 0) : rate === 0 ? totalBsDefault : 0;
        const baseBsDefault =
          rate > 0 ? (totalBsDefault - exemptBs) * (100 / (100 + rate)) : 0;
        const baseImponibleBs = override ? Number(override.baseImponibleBs || 0) : baseBsDefault;
        const ivaBs = override ? Number(override.ivaBs || 0) : baseImponibleBs * (rate / 100);
        const methodLower = (entry.paymentMethod || '').toLowerCase();
        const isForeignCashFallback =
          (methodLower === 'cash' || methodLower === 'divisa') &&
          entry.currency !== 'VES';
        const igtfDefault =
          entry.igtfAmount !== undefined && entry.igtfAmount !== null
            ? Math.max(0, Number(entry.igtfAmount) * safeRate)
            : isForeignCashFallback
              ? (baseImponibleBs + ivaBs + exemptBs) * 0.03
              : 0;
        const igtfBs = override ? Number(override.igtfBs || 0) : igtfDefault;
        const totalSalesBs = override
          ? Number(override.totalBs || exemptBs + baseImponibleBs + ivaBs)
          : exemptBs + baseImponibleBs + ivaBs;

        const rifRaw = override?.rif || entry.clientRif || (entry.clientName ? 'V-00000000-0' : 'V-00000000-0');
        const normalizedRif = formatRifDisplay(rifRaw);
        const isContribuyente =
          /^[JG]/i.test(normalizedRif) && !/^J-00000000/i.test(normalizedRif);
        const resolvedDocType = (override?.docType || entry.fiscalDocType || '01') as '01' | '02' | '03';

        rows.push({
          rowNum: 0,
          id: entryId,
          entryId,
          adjustmentId: override?.id,
          dateIso,
          dateDisplay: formatDateDdMmYyyy(dateIso),
          rif: override?.rif ? formatRifDisplay(override.rif) : entry.clientRif ? formatRifDisplay(entry.clientRif) : 'CONSUMIDOR FINAL',
          razonSocial: override?.razonSocial || entry.clientName || entry.description || 'Cliente Contado',
          docType: resolvedDocType,
          invoiceNumber: override?.invoiceNumber || entry.fiscalInvoice || `F-${String(idx + 1).padStart(6, '0')}`,
          controlNumber: override?.controlNumber || entry.fiscalControl || `00-${String(idx + 1).padStart(7, '0')}`,
          affectedInvoice: override?.affectedInvoice || entry.affectedDoc,
          totalSalesBs,
          exemptBs,
          baseImponibleBs,
          aliquotPercent: rate,
          ivaBs,
          igtfBs,
          ivaRetenidoClienteBs: override ? Number(override.ivaRetenidoBs || 0) : Number(entry.ivaRetenidoBs || 0),
          totalUsd: totalSalesBs / safeRate,
          isContribuyente,
          retentionVoucherNumber: override?.retentionVoucherNumber || entry.retentionVoucherNumber,
          paymentMethod: entry.paymentMethod,
          source: resolvedDocType === '03' && entry.reversedTransactionId
            ? 'nota_credito'
            : entry.isAutomatic
              ? 'pos'
              : 'manual_entry'
        });
      });

    // Standalone manual Notas de Crédito (03) & Notas de Débito (02)
    adjustments
      .filter(a => a.kind === 'nota_credito' || a.kind === 'nota_debito')
      .forEach(adj => {
        const dateIso = toIsoDate(adj.date);
        if (!matchesPeriod(dateIso)) return;
        const rifFmt = formatRifDisplay(adj.rif || 'V-00000000-0');
        rows.push({
          rowNum: 0,
          id: adj.id || `adj-${adj.invoiceNumber}`,
          adjustmentId: adj.id,
          dateIso,
          dateDisplay: formatDateDdMmYyyy(dateIso),
          rif: adj.rif ? rifFmt : 'CONSUMIDOR FINAL',
          razonSocial: adj.razonSocial,
          docType: adj.docType,
          invoiceNumber: adj.invoiceNumber,
          controlNumber: adj.controlNumber,
          affectedInvoice: adj.affectedInvoice,
          totalSalesBs: Number(adj.totalBs || 0),
          exemptBs: Number(adj.exemptBs || 0),
          baseImponibleBs: Number(adj.baseImponibleBs || 0),
          aliquotPercent: Number(adj.aliquotPercent ?? 16),
          ivaBs: Number(adj.ivaBs || 0),
          igtfBs: Number(adj.igtfBs || 0),
          ivaRetenidoClienteBs: Number(adj.ivaRetenidoBs || 0),
          totalUsd: Number(adj.totalBs || 0) / safeRate,
          isContribuyente: /^[JG]/i.test(rifFmt),
          retentionVoucherNumber: adj.retentionVoucherNumber,
          source: adj.kind === 'nota_credito' ? 'nota_credito' : 'nota_debito'
        });
      });

    rows.sort((a, b) => a.dateIso.localeCompare(b.dateIso));
    return rows.map((r, i) => ({ ...r, rowNum: i + 1 }));
  }, [allEntries, salesAdjustmentsByTarget, adjustments, safeRate, selectedPeriod, showAllPeriods]);

  // =====================================================================
  // BUILD LIBRO DE COMPRAS FISCAL (ART. 75 REGLAMENTO IVA)
  // =====================================================================
  const purchaseOverridesByTarget = useMemo(() => {
    const map = new Map<string, SeniatAdjustment>();
    adjustments
      .filter(a => a.kind === 'purchase_override' && a.targetEntryId)
      .forEach(a => map.set(a.targetEntryId!, a));
    return map;
  }, [adjustments]);

  const allPurchaseRows: SeniatPurchaseRow[] = useMemo(() => {
    const rows: SeniatPurchaseRow[] = [];
    const recordedBillIds = new Set<string>();
    const recordedInvoiceKeys = new Set<string>();

    allEntries
      .filter(
        e =>
          e.type === 'expense' &&
          e.isFiscal &&
          !e.reversedTransactionId &&
          !(e.reversedEntryId && e.reversedEntryId.startsWith('sale-'))
      )
      .forEach((entry, idx) => {
        if (entry.supplierBillId) {
          recordedBillIds.add(entry.supplierBillId);
        }
        if (entry.fiscalInvoice) {
          recordedInvoiceKeys.add(
            `${entry.fiscalInvoice.trim().toLowerCase()}|${Number(entry.amount || 0).toFixed(2)}`
          );
        }

        const entryId = entry.id || `exp-${idx}`;
        const override = purchaseOverridesByTarget.get(entryId);
        const dateIso = override?.date || toIsoDate(entry.timestamp);
        if (!matchesPeriod(dateIso)) return;

        const aliquot = override ? override.aliquotPercent : entry.taxRate ?? 16;
        const totalBs = override
          ? Number(override.totalBs || 0)
          : Number(entry.amount || 0) * safeRate;

        const exemptBs = override
          ? Number(override.exemptBs || 0)
          : entry.exemptAmountBs !== undefined
            ? Number(entry.exemptAmountBs)
            : aliquot === 0
              ? totalBs
              : 0;

        const baseImponibleBs = override
          ? Number(override.baseImponibleBs || 0)
          : entry.baseAmountBs !== undefined
            ? Number(entry.baseAmountBs)
            : aliquot > 0
              ? Math.max(0, totalBs - exemptBs) * (100 / (100 + aliquot))
              : 0;

        const ivaCreditoBs = override
          ? Number(override.ivaBs || 0)
          : entry.ivaCreditoBs !== undefined
            ? Number(entry.ivaCreditoBs)
            : entry.taxAmount && entry.taxAmount > 0
              ? Number(entry.taxAmount) * safeRate
              : baseImponibleBs * (aliquot / 100);

        const ivaRetentionPercent = (override?.ivaRetentionPercent ?? entry.ivaRetentionPercent ?? 0) as 0 | 75 | 100;
        const ivaRetenidoBs = override
          ? Number(override.ivaRetenidoBs || 0)
          : entry.ivaRetenidoBs !== undefined
            ? Number(entry.ivaRetenidoBs)
            : ivaCreditoBs * (ivaRetentionPercent / 100);

        const islrPercent = override?.islrPercent ?? entry.islrPercent ?? entry.withholdingRate ?? 0;
        const islrRetenidoBs = override
          ? Number(override.islrRetenidoBs || 0)
          : entry.islrRetenidoBs !== undefined
            ? Number(entry.islrRetenidoBs)
            : Number(entry.withholdingAmount || 0) * safeRate;

        const docType = (override?.docType || entry.fiscalDocType || '01') as '01' | '02' | '03';
        const periodCompact = dateIso.slice(0, 7);

        rows.push({
          rowNum: 0,
          id: entryId,
          entryId,
          dateIso,
          dateDisplay: formatDateDdMmYyyy(dateIso),
          supplierRif: formatRifDisplay(override?.rif || entry.supplierRif || 'J-00000000-0'),
          supplierName: override?.razonSocial || entry.supplierName || entry.description || 'Proveedor Fiscal',
          docType,
          affectedDoc: override?.affectedInvoice || entry.affectedDoc,
          invoiceNumber: override?.invoiceNumber || entry.fiscalInvoice || `FC-${String(idx + 1).padStart(5, '0')}`,
          controlNumber: override?.controlNumber || entry.fiscalControl || `00-${String(idx + 1).padStart(7, '0')}`,
          totalPurchaseBs: exemptBs + baseImponibleBs + ivaCreditoBs,
          exemptBs,
          baseImponibleBs,
          aliquotPercent: aliquot,
          ivaCreditoBs,
          ivaRetentionPercent,
          ivaRetenidoBs,
          retentionVoucherNumber:
            override?.retentionVoucherNumber ||
            entry.retentionVoucherNumber ||
            (ivaRetenidoBs > 0 ? generateRetentionVoucherNumber(periodCompact, idx + 1) : ''),
          islrConceptCode: override?.islrConceptCode || entry.islrConceptCode || '053',
          islrPercent,
          islrRetenidoBs,
          totalUsd: (exemptBs + baseImponibleBs + ivaCreditoBs) / safeRate,
          category: entry.category
        });
      });

    // Sincronizar CxP con Factura Fiscal (supplier_bills) aunque aún estén pendientes de pago
    (supplierBills || [])
      .filter(b => b && b.isFiscal && Number(b.amount || 0) > 0)
      .forEach((bill, idx) => {
        if (bill.id && recordedBillIds.has(bill.id)) return;
        const invKey = `${String(bill.fiscalInvoice || '').trim().toLowerCase()}|${Number(bill.amount || 0).toFixed(2)}`;
        if (bill.status === 'paid' && bill.fiscalInvoice && recordedInvoiceKeys.has(invKey)) return;

        const billKey = `bill-${bill.id || idx}`;
        const override = purchaseOverridesByTarget.get(billKey);
        const dateIso = override?.date || toIsoDate(bill.timestamp || bill.dueDate);
        if (!matchesPeriod(dateIso)) return;

        const aliquot = override ? override.aliquotPercent : Number(bill.taxRate ?? 16);
        const totalBs = override
          ? Number(override.totalBs || 0)
          : Number(bill.amount || 0) * safeRate;
        const exemptBs = override ? Number(override.exemptBs || 0) : aliquot === 0 ? totalBs : 0;
        const baseImponibleBs = override
          ? Number(override.baseImponibleBs || 0)
          : aliquot > 0
            ? Math.max(0, totalBs - exemptBs) * (100 / (100 + aliquot))
            : 0;
        const ivaCreditoBs = override
          ? Number(override.ivaBs || 0)
          : baseImponibleBs * (aliquot / 100);
        const ivaRetentionPercent = (override?.ivaRetentionPercent ?? 0) as 0 | 75 | 100;
        const ivaRetenidoBs = override ? Number(override.ivaRetenidoBs || 0) : 0;
        const islrPercent = override?.islrPercent ?? 0;
        const islrRetenidoBs = override ? Number(override.islrRetenidoBs || 0) : 0;
        const docType = (override?.docType || '01') as '01' | '02' | '03';
        const periodCompact = dateIso.slice(0, 7);

        rows.push({
          rowNum: 0,
          id: billKey,
          entryId: billKey,
          dateIso,
          dateDisplay: formatDateDdMmYyyy(dateIso),
          supplierRif: formatRifDisplay(override?.rif || bill.supplierRif || 'J-00000000-0'),
          supplierName: override?.razonSocial || `${bill.supplierName || 'Proveedor'}${bill.status === 'pending' ? ' (CxP)' : ''}`,
          docType,
          affectedDoc: override?.affectedInvoice || '',
          invoiceNumber: override?.invoiceNumber || bill.fiscalInvoice || `CXP-${String(idx + 1).padStart(4, '0')}`,
          controlNumber: override?.controlNumber || bill.fiscalControl || `00-${String(idx + 1).padStart(7, '0')}`,
          totalPurchaseBs: exemptBs + baseImponibleBs + ivaCreditoBs,
          exemptBs,
          baseImponibleBs,
          aliquotPercent: aliquot,
          ivaCreditoBs,
          ivaRetentionPercent,
          ivaRetenidoBs,
          retentionVoucherNumber:
            override?.retentionVoucherNumber ||
            (ivaRetenidoBs > 0 ? generateRetentionVoucherNumber(periodCompact, idx + 1) : ''),
          islrConceptCode: override?.islrConceptCode || '053',
          islrPercent,
          islrRetenidoBs,
          totalUsd: (exemptBs + baseImponibleBs + ivaCreditoBs) / safeRate,
          category: bill.category || 'Insumos'
        });
      });

    rows.sort((a, b) => a.dateIso.localeCompare(b.dateIso));
    return rows.map((r, i) => ({ ...r, rowNum: i + 1 }));
  }, [allEntries, supplierBills, purchaseOverridesByTarget, safeRate, selectedPeriod, showAllPeriods]);

  // =====================================================================
  // SUBTAB 1 STATE: LIBRO DE VENTAS SENIAT
  // =====================================================================
  const [salesMode, setSalesMode] = useState<SalesReportMode>('detallado');
  const [salesSearch, setSalesSearch] = useState('');
  const [editingSaleRow, setEditingSaleRow] = useState<SeniatSalesRow | null>(null);
  const [saleEditForm, setSaleEditForm] = useState({
    rif: '',
    razonSocial: '',
    docType: '01' as '01' | '02' | '03',
    invoiceNumber: '',
    controlNumber: '',
    affectedInvoice: '',
    exemptBs: 0,
    baseImponibleBs: 0,
    aliquotPercent: 16,
    ivaBs: 0,
    igtfBs: 0,
    ivaRetenidoBs: 0,
    retentionVoucherNumber: ''
  });

  // Inline ND/NC creator
  const [showNoteForm, setShowNoteForm] = useState(false);
  const [noteForm, setNoteForm] = useState({
    kind: 'nota_credito' as 'nota_credito' | 'nota_debito',
    date: getCaracasIsoDate(),
    rif: '',
    razonSocial: '',
    invoiceNumber: '',
    controlNumber: '',
    affectedInvoice: '',
    exemptBs: 0,
    baseImponibleBs: 0,
    aliquotPercent: 16,
    igtfBs: 0,
    ivaRetenidoBs: 0
  });

  // Inline Z Report creator
  const [showZForm, setShowZForm] = useState(false);
  const [zForm, setZForm] = useState({
    date: getCaracasIsoDate(),
    machineSerial: fiscalSettings.fiscalPrinterSerial || 'Z1B0012456',
    zNumber: '',
    firstInvoice: '',
    lastInvoice: '',
    exemptBs: 0,
    base16Bs: 0,
    base8Bs: 0,
    igtfBs: 0,
    notes: ''
  });

  // Inline Forma Libre Voided/Damaged panel
  const [showVoidedPanel, setShowVoidedPanel] = useState(false);
  const [voidedForm, setVoidedForm] = useState({
    date: getCaracasIsoDate(),
    docType: 'Forma Libre' as '01' | '02' | '03' | 'Forma Libre',
    controlNumber: '',
    invoiceNumber: '',
    status: 'Dañada' as 'Dañada' | 'Anulada' | 'Extraviada',
    reason: ''
  });
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filteredDetailedSales = useMemo(() => {
    const q = salesSearch.trim().toLowerCase();
    if (!q) return allDetailedSalesRows;
    return allDetailedSalesRows.filter(
      r =>
        r.rif.toLowerCase().includes(q) ||
        r.razonSocial.toLowerCase().includes(q) ||
        r.invoiceNumber.toLowerCase().includes(q) ||
        r.controlNumber.toLowerCase().includes(q)
    );
  }, [allDetailedSalesRows, salesSearch]);

  const displayedSalesRows = useMemo(() => {
    if (salesMode === 'mixto') {
      return buildMixtoSalesRows(filteredDetailedSales);
    }
    return filteredDetailedSales;
  }, [filteredDetailedSales, salesMode]);

  const aliquotSummaryRows = useMemo(
    () => buildSalesAliquotSummary(filteredDetailedSales),
    [filteredDetailedSales]
  );

  const filteredZReports = useMemo(() => {
    return zReports.filter(z => matchesPeriod(toIsoDate(z.date)));
  }, [zReports, selectedPeriod, showAllPeriods]);

  const filteredVoidedForms = useMemo(() => {
    return voidedForms.filter(v => matchesPeriod(toIsoDate(v.date)));
  }, [voidedForms, selectedPeriod, showAllPeriods]);

  const salesTotals = useMemo(() => {
    return displayedSalesRows.reduce(
      (acc, r) => {
        const sign = r.docType === '03' ? -1 : 1;
        acc.total += sign * Math.abs(r.totalSalesBs);
        acc.exempt += sign * Math.abs(r.exemptBs);
        acc.base += sign * Math.abs(r.baseImponibleBs);
        acc.iva += sign * Math.abs(r.ivaBs);
        acc.igtf += sign * Math.abs(r.igtfBs);
        acc.retenido += sign * Math.abs(r.ivaRetenidoClienteBs);
        acc.usd += sign * Math.abs(r.totalUsd);
        return acc;
      },
      { total: 0, exempt: 0, base: 0, iva: 0, igtf: 0, retenido: 0, usd: 0 }
    );
  }, [displayedSalesRows]);

  const startEditSale = (row: SeniatSalesRow) => {
    if (row.isGroupedSummary) {
      showNotice('info', 'Cambia a modo "Detallado" para editar una factura individual.');
      return;
    }
    setEditingSaleRow(row);
    setSaleEditForm({
      rif: row.rif === 'CONSUMIDOR FINAL' ? '' : row.rif,
      razonSocial: row.razonSocial,
      docType: (row.docType === 'Z' ? '01' : row.docType) as '01' | '02' | '03',
      invoiceNumber: row.invoiceNumber,
      controlNumber: row.controlNumber,
      affectedInvoice: row.affectedInvoice || '',
      exemptBs: Number(row.exemptBs.toFixed(2)),
      baseImponibleBs: Number(row.baseImponibleBs.toFixed(2)),
      aliquotPercent: row.aliquotPercent,
      ivaBs: Number(row.ivaBs.toFixed(2)),
      igtfBs: Number(row.igtfBs.toFixed(2)),
      ivaRetenidoBs: Number(row.ivaRetenidoClienteBs.toFixed(2)),
      retentionVoucherNumber: row.retentionVoucherNumber || ''
    });
  };

  const handleSaveSaleInlineEdit = async () => {
    if (!editingSaleRow) return;
    if (!saleEditForm.invoiceNumber.trim() || !saleEditForm.controlNumber.trim()) {
      showNotice('error', 'El N° de Factura y N° de Control son obligatorios.');
      return;
    }
    const base = Math.max(0, Number(saleEditForm.baseImponibleBs) || 0);
    const exempt = Math.max(0, Number(saleEditForm.exemptBs) || 0);
    const iva = Math.max(0, Number(saleEditForm.ivaBs) || 0);
    const igtf = Math.max(0, Number(saleEditForm.igtfBs) || 0);
    const ret = Math.max(0, Number(saleEditForm.ivaRetenidoBs) || 0);

    const payload: Omit<SeniatAdjustment, 'id'> = {
      targetEntryId: editingSaleRow.entryId,
      kind:
        editingSaleRow.source === 'nota_credito'
          ? 'nota_credito'
          : editingSaleRow.source === 'nota_debito'
            ? 'nota_debito'
            : 'sale_override',
      date: editingSaleRow.dateIso,
      period: editingSaleRow.dateIso.slice(0, 7),
      rif: saleEditForm.rif.trim() || 'V-00000000-0',
      razonSocial: saleEditForm.razonSocial.trim() || 'Cliente Contado',
      docType: saleEditForm.docType,
      invoiceNumber: saleEditForm.invoiceNumber.trim(),
      controlNumber: saleEditForm.controlNumber.trim(),
      affectedInvoice: saleEditForm.affectedInvoice.trim(),
      exemptBs: exempt,
      baseImponibleBs: base,
      aliquotPercent: Number(saleEditForm.aliquotPercent) || 0,
      ivaBs: iva,
      igtfBs: igtf,
      ivaRetenidoBs: ret,
      retentionVoucherNumber: saleEditForm.retentionVoucherNumber.trim(),
      totalBs: exempt + base + iva,
      updatedAt: new Date().toISOString()
    };

    try {
      if (editingSaleRow.adjustmentId) {
        await updateDoc(doc(db, 'seniat_adjustments', editingSaleRow.adjustmentId), payload);
      } else {
        await addDoc(collection(db, 'seniat_adjustments'), payload);
      }
      setEditingSaleRow(null);
      showNotice('success', 'Registro del Libro de Ventas actualizado en línea.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'seniat_adjustments');
      showNotice('error', 'No se pudo guardar la modificación fiscal.');
    }
  };

  const handleSaveNoteDoc = async () => {
    if (!noteForm.invoiceNumber.trim() || !noteForm.controlNumber.trim() || !noteForm.affectedInvoice.trim()) {
      showNotice('error', 'Ingresa N° de Documento, N° de Control y la Factura Afectada.');
      return;
    }
    const base = Math.max(0, Number(noteForm.baseImponibleBs) || 0);
    const exempt = Math.max(0, Number(noteForm.exemptBs) || 0);
    const rate = Number(noteForm.aliquotPercent) || 0;
    const iva = base * (rate / 100);
    const total = exempt + base + iva;

    try {
      await addDoc(collection(db, 'seniat_adjustments'), {
        kind: noteForm.kind,
        date: noteForm.date,
        period: noteForm.date.slice(0, 7),
        rif: noteForm.rif.trim() ? formatRifDisplay(noteForm.rif) : 'V-00000000-0',
        razonSocial: noteForm.razonSocial.trim() || 'Cliente Nota Fiscal',
        docType: noteForm.kind === 'nota_credito' ? '03' : '02',
        invoiceNumber: noteForm.invoiceNumber.trim(),
        controlNumber: noteForm.controlNumber.trim(),
        affectedInvoice: noteForm.affectedInvoice.trim(),
        exemptBs: exempt,
        baseImponibleBs: base,
        aliquotPercent: rate,
        ivaBs: iva,
        igtfBs: Math.max(0, Number(noteForm.igtfBs) || 0),
        ivaRetenidoBs: Math.max(0, Number(noteForm.ivaRetenidoBs) || 0),
        totalBs: total,
        updatedAt: new Date().toISOString()
      });
      setShowNoteForm(false);
      setNoteForm({
        kind: 'nota_credito',
        date: getCaracasIsoDate(),
        rif: '',
        razonSocial: '',
        invoiceNumber: '',
        controlNumber: '',
        affectedInvoice: '',
        exemptBs: 0,
        baseImponibleBs: 0,
        aliquotPercent: 16,
        igtfBs: 0,
        ivaRetenidoBs: 0
      });
      showNotice('success', 'Nota fiscal agregada al Libro de Ventas SENIAT.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'seniat_adjustments');
      showNotice('error', 'No se pudo registrar la Nota de Crédito/Débito.');
    }
  };

  const handleSaveZReport = async () => {
    if (!zForm.machineSerial.trim() || !zForm.zNumber.trim()) {
      showNotice('error', 'Ingresa el Serial de la Máquina Fiscal y el N° de Reporte Z.');
      return;
    }
    const base16 = Math.max(0, Number(zForm.base16Bs) || 0);
    const iva16 = base16 * 0.16;
    const base8 = Math.max(0, Number(zForm.base8Bs) || 0);
    const iva8 = base8 * 0.08;
    const exempt = Math.max(0, Number(zForm.exemptBs) || 0);
    const igtf = Math.max(0, Number(zForm.igtfBs) || 0);
    const total = exempt + base16 + iva16 + base8 + iva8;

    try {
      await addDoc(collection(db, 'seniat_z_reports'), {
        date: zForm.date,
        machineSerial: zForm.machineSerial.trim().toUpperCase(),
        zNumber: zForm.zNumber.trim(),
        firstInvoice: zForm.firstInvoice.trim() || '000001',
        lastInvoice: zForm.lastInvoice.trim() || '000001',
        exemptBs: exempt,
        base16Bs: base16,
        iva16Bs: iva16,
        base8Bs: base8,
        iva8Bs: iva8,
        igtfBs: igtf,
        totalBs: total,
        notes: zForm.notes.trim(),
        createdAt: new Date().toISOString()
      });
      setShowZForm(false);
      setZForm(prev => ({
        ...prev,
        zNumber: '',
        firstInvoice: '',
        lastInvoice: '',
        exemptBs: 0,
        base16Bs: 0,
        base8Bs: 0,
        igtfBs: 0,
        notes: ''
      }));
      showNotice('success', 'Reporte Z diario registrado en Libro de Impresora Fiscal.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'seniat_z_reports');
      showNotice('error', 'Error al guardar el Reporte Z.');
    }
  };

  const handleSaveVoidedForm = async () => {
    if (!voidedForm.controlNumber.trim()) {
      showNotice('error', 'Ingresa el N° de Control de la hoja dañada o anulada.');
      return;
    }
    try {
      await addDoc(collection(db, 'seniat_voided_forms'), {
        date: voidedForm.date,
        docType: voidedForm.docType,
        controlNumber: voidedForm.controlNumber.trim(),
        invoiceNumber: voidedForm.invoiceNumber.trim(),
        status: voidedForm.status,
        reason: voidedForm.reason.trim() || 'Error de impresión / daño físico en forma libre',
        createdAt: new Date().toISOString()
      });
      setVoidedForm({
        date: getCaracasIsoDate(),
        docType: 'Forma Libre',
        controlNumber: '',
        invoiceNumber: '',
        status: 'Dañada',
        reason: ''
      });
      showNotice('success', 'Hoja de Forma Libre SENIAT registrada como dañada/anulada.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'seniat_voided_forms');
      showNotice('error', 'No se pudo registrar la Forma Libre anulada.');
    }
  };

  const handleDeleteRecord = async (collectionName: string, id?: string) => {
    if (!id) return;
    try {
      await deleteDoc(doc(db, collectionName, id));
      setConfirmDeleteId(null);
      showNotice('success', 'Registro eliminado.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${collectionName}/${id}`);
      showNotice('error', 'No se pudo eliminar el registro.');
    }
  };

  // =====================================================================
  // SUBTAB 2 STATE: LIBRO DE COMPRAS FISCAL (ART. 75 REGLAMENTO IVA)
  // =====================================================================
  const [purchaseSearch, setPurchaseSearch] = useState('');
  const [showPurchaseForm, setShowPurchaseForm] = useState(false);
  const [editingPurchaseRow, setEditingPurchaseRow] = useState<SeniatPurchaseRow | null>(null);
  const [purchaseForm, setPurchaseForm] = useState({
    date: getCaracasIsoDate(),
    docType: '01' as '01' | '02' | '03',
    affectedDoc: '',
    supplierRif: '',
    supplierName: '',
    invoiceNumber: '',
    controlNumber: '',
    category: 'Insumos',
    paymentMethod: 'bank_transfer',
    exemptBs: 0,
    baseImponibleBs: 0,
    aliquotPercent: 16 as 16 | 8 | 0,
    ivaCreditoBs: 0,
    ivaManualOverride: false,
    ivaRetentionPercent: 75 as 0 | 75 | 100,
    islrConceptCode: '053',
    islrPercent: 0
  });

  const computedPurchaseIva = purchaseForm.ivaManualOverride
    ? purchaseForm.ivaCreditoBs
    : Number(((purchaseForm.baseImponibleBs || 0) * (purchaseForm.aliquotPercent / 100)).toFixed(2));
  const computedPurchaseRetenido = Number(
    (computedPurchaseIva * (purchaseForm.ivaRetentionPercent / 100)).toFixed(2)
  );
  const computedPurchaseTotalBs =
    (Number(purchaseForm.exemptBs) || 0) +
    (Number(purchaseForm.baseImponibleBs) || 0) +
    computedPurchaseIva;

  const filteredPurchases = useMemo(() => {
    const q = purchaseSearch.trim().toLowerCase();
    if (!q) return allPurchaseRows;
    return allPurchaseRows.filter(
      r =>
        r.supplierRif.toLowerCase().includes(q) ||
        r.supplierName.toLowerCase().includes(q) ||
        r.invoiceNumber.toLowerCase().includes(q) ||
        r.controlNumber.toLowerCase().includes(q)
    );
  }, [allPurchaseRows, purchaseSearch]);

  const purchaseTotals = useMemo(() => {
    return filteredPurchases.reduce(
      (acc, r) => {
        const sign = r.docType === '03' ? -1 : 1;
        acc.total += sign * Math.abs(r.totalPurchaseBs);
        acc.exempt += sign * Math.abs(r.exemptBs);
        acc.base += sign * Math.abs(r.baseImponibleBs);
        acc.iva += sign * Math.abs(r.ivaCreditoBs);
        acc.retenido += sign * Math.abs(r.ivaRetenidoBs);
        acc.islr += sign * Math.abs(r.islrRetenidoBs || 0);
        return acc;
      },
      { total: 0, exempt: 0, base: 0, iva: 0, retenido: 0, islr: 0 }
    );
  }, [filteredPurchases]);

  const handleSaveNewFiscalPurchase = async () => {
    if (!isValidVenezuelanRif(purchaseForm.supplierRif)) {
      showNotice('error', 'Ingresa un RIF de Proveedor válido (ej. J-31234567-8).');
      return;
    }
    if (!purchaseForm.supplierName.trim() || !purchaseForm.invoiceNumber.trim() || !purchaseForm.controlNumber.trim()) {
      showNotice('error', 'Razón Social, N° Factura y N° Control son obligatorios.');
      return;
    }
    if (computedPurchaseTotalBs <= 0) {
      showNotice('error', 'El monto total de la factura debe ser mayor a 0 Bs.');
      return;
    }

    const totalUsd = Number((computedPurchaseTotalBs / safeRate).toFixed(4));
    const ivaUsd = Number((computedPurchaseIva / safeRate).toFixed(4));
    const islrBs = (Number(purchaseForm.baseImponibleBs) || 0) * ((Number(purchaseForm.islrPercent) || 0) / 100);
    const islrUsd = Number((islrBs / safeRate).toFixed(4));
    const periodYM = purchaseForm.date.slice(0, 7);
    const nextSeq = allPurchaseRows.length + 1;
    const voucherNum =
      computedPurchaseRetenido > 0 || islrBs > 0
        ? generateRetentionVoucherNumber(periodYM, nextSeq)
        : '';

    try {
      await addDoc(collection(db, 'finance_entries'), {
        type: 'expense',
        category: purchaseForm.category,
        amount: totalUsd,
        description: `${purchaseForm.supplierName.trim()} (RIF: ${formatRifDisplay(purchaseForm.supplierRif)})`,
        timestamp: `${purchaseForm.date}T12:00:00.000Z`,
        isFiscal: true,
        fiscalDocType: purchaseForm.docType,
        affectedDoc: purchaseForm.affectedDoc.trim(),
        supplierRif: formatRifDisplay(purchaseForm.supplierRif),
        supplierName: purchaseForm.supplierName.trim(),
        fiscalInvoice: purchaseForm.invoiceNumber.trim(),
        fiscalControl: purchaseForm.controlNumber.trim(),
        exemptAmountBs: Number(purchaseForm.exemptBs) || 0,
        baseAmountBs: Number(purchaseForm.baseImponibleBs) || 0,
        taxRate: purchaseForm.aliquotPercent,
        taxAmount: ivaUsd,
        ivaCreditoBs: computedPurchaseIva,
        ivaRetentionPercent: purchaseForm.ivaRetentionPercent,
        ivaRetenidoBs: computedPurchaseRetenido,
        retentionVoucherNumber: voucherNum,
        islrConceptCode: purchaseForm.islrConceptCode,
        islrPercent: Number(purchaseForm.islrPercent) || 0,
        islrRetenidoBs: Number(islrBs.toFixed(2)),
        withholdingRate: Number(purchaseForm.islrPercent) || 0,
        withholdingAmount: islrUsd,
        paymentMethod: purchaseForm.paymentMethod
      });

      setShowPurchaseForm(false);
      setPurchaseForm({
        date: getCaracasIsoDate(),
        docType: '01',
        affectedDoc: '',
        supplierRif: '',
        supplierName: '',
        invoiceNumber: '',
        controlNumber: '',
        category: 'Insumos',
        paymentMethod: 'bank_transfer',
        exemptBs: 0,
        baseImponibleBs: 0,
        aliquotPercent: 16,
        ivaCreditoBs: 0,
        ivaManualOverride: false,
        ivaRetentionPercent: 75,
        islrConceptCode: '053',
        islrPercent: 0
      });
      showNotice('success', 'Factura de Compra con RIF registrada en Libro de Compras y Libro Mayor.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'finance_entries');
      showNotice('error', 'Error al guardar la factura de compra fiscal.');
    }
  };

  const handleSavePurchaseOverride = async () => {
    if (!editingPurchaseRow) return;
    if (!isValidVenezuelanRif(editingPurchaseRow.supplierRif)) {
      showNotice('error', 'Formato de RIF de Proveedor inválido.');
      return;
    }

    const existingAdj = purchaseOverridesByTarget.get(editingPurchaseRow.id);
    const ivaCredito = Number((editingPurchaseRow.baseImponibleBs * (editingPurchaseRow.aliquotPercent / 100)).toFixed(2));
    const ivaRetenido = Number((ivaCredito * (editingPurchaseRow.ivaRetentionPercent / 100)).toFixed(2));
    const islrRetenido = Number((editingPurchaseRow.baseImponibleBs * ((editingPurchaseRow.islrPercent || 0) / 100)).toFixed(2));

    const payload: Omit<SeniatAdjustment, 'id'> = {
      targetEntryId: editingPurchaseRow.entryId || editingPurchaseRow.id,
      kind: 'purchase_override',
      date: editingPurchaseRow.dateIso,
      period: editingPurchaseRow.dateIso.slice(0, 7),
      rif: formatRifDisplay(editingPurchaseRow.supplierRif),
      razonSocial: editingPurchaseRow.supplierName.trim(),
      docType: editingPurchaseRow.docType,
      invoiceNumber: editingPurchaseRow.invoiceNumber.trim(),
      controlNumber: editingPurchaseRow.controlNumber.trim(),
      affectedInvoice: editingPurchaseRow.affectedDoc?.trim() || '',
      exemptBs: Number(editingPurchaseRow.exemptBs) || 0,
      baseImponibleBs: Number(editingPurchaseRow.baseImponibleBs) || 0,
      aliquotPercent: editingPurchaseRow.aliquotPercent,
      ivaBs: ivaCredito,
      igtfBs: 0,
      ivaRetenidoBs: ivaRetenido,
      ivaRetentionPercent: editingPurchaseRow.ivaRetentionPercent,
      retentionVoucherNumber:
        editingPurchaseRow.retentionVoucherNumber?.trim() ||
        (ivaRetenido > 0 || islrRetenido > 0
          ? generateRetentionVoucherNumber(editingPurchaseRow.dateIso.slice(0, 7), editingPurchaseRow.rowNum)
          : ''),
      islrConceptCode: editingPurchaseRow.islrConceptCode || '053',
      islrPercent: Number(editingPurchaseRow.islrPercent) || 0,
      islrRetenidoBs: islrRetenido,
      totalBs: (Number(editingPurchaseRow.exemptBs) || 0) + (Number(editingPurchaseRow.baseImponibleBs) || 0) + ivaCredito,
      updatedAt: new Date().toISOString()
    };

    try {
      if (existingAdj?.id) {
        await updateDoc(doc(db, 'seniat_adjustments', existingAdj.id), payload);
      } else {
        await addDoc(collection(db, 'seniat_adjustments'), payload);
      }
      setEditingPurchaseRow(null);
      showNotice('success', 'Factura de compra actualizada en Libro de Compras Fiscal.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'seniat_adjustments');
      showNotice('error', 'No se pudo actualizar la factura de compra.');
    }
  };

  // =====================================================================
  // SUBTAB 3: FORMA 30 IVA (RESUMEN MENSUAL)
  // =====================================================================
  const storedExcessCreditBs = Number(fiscalSettings.excessCreditByPeriod?.[selectedPeriod] || 0);
  const [excessCreditInput, setExcessCreditInput] = useState<number>(storedExcessCreditBs);

  useEffect(() => {
    setExcessCreditInput(Number(fiscalSettings.excessCreditByPeriod?.[selectedPeriod] || 0));
  }, [fiscalSettings.excessCreditByPeriod, selectedPeriod]);

  const handleSaveExcessCredit = async () => {
    try {
      const nextMap = {
        ...(fiscalSettings.excessCreditByPeriod || {}),
        [selectedPeriod]: Math.max(0, Number(excessCreditInput) || 0)
      };
      await setDoc(doc(db, 'settings', 'fiscal'), { excessCreditByPeriod: nextMap }, { merge: true });
      showNotice('success', 'Excedente de Crédito Fiscal del mes anterior guardado.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/fiscal');
      showNotice('error', 'No se pudo guardar el excedente.');
    }
  };

  const forma30 = useMemo(() => {
    let casilla40 = 0; // Ventas gravadas 16% (y 8% incluidas en base)
    let casilla40_8 = 0;
    let casilla41 = 0; // Ventas exentas / no gravadas
    let casilla42 = 0; // Débito Fiscal
    let casilla70 = 0; // IGTF 3% percibido en divisas
    let retencionesIvaSoportadas = 0; // IVA retenido por clientes contribuyentes especiales

    allDetailedSalesRows.forEach(r => {
      const sign = r.docType === '03' ? -1 : 1;
      if (r.aliquotPercent === 8) {
        casilla40_8 += sign * Math.abs(r.baseImponibleBs);
      } else {
        casilla40 += sign * Math.abs(r.baseImponibleBs);
      }
      casilla41 += sign * Math.abs(r.exemptBs);
      casilla42 += sign * Math.abs(r.ivaBs);
      casilla70 += sign * Math.abs(r.igtfBs);
      retencionesIvaSoportadas += sign * Math.abs(r.ivaRetenidoClienteBs);
    });

    let casilla50 = 0; // Compras gravadas
    let casilla50Exentas = 0;
    let casilla51 = 0; // Crédito fiscal del período
    let retencionesIvaProveedores = 0;

    allPurchaseRows.forEach(p => {
      const sign = p.docType === '03' ? -1 : 1;
      casilla50 += sign * Math.abs(p.baseImponibleBs);
      casilla50Exentas += sign * Math.abs(p.exemptBs);
      casilla51 += sign * Math.abs(p.ivaCreditoBs);
      retencionesIvaProveedores += sign * Math.abs(p.ivaRetenidoBs);
    });

    const excedenteMesAnterior = Math.max(0, Number(excessCreditInput) || 0);
    const totalCreditosDisponibles = casilla51 + excedenteMesAnterior;
    const diferenciaFiscal = casilla42 - totalCreditosDisponibles;

    const cuotaTributaria = Math.max(0, diferenciaFiscal);
    const nuevoExcedenteSinRet = diferenciaFiscal < 0 ? Math.abs(diferenciaFiscal) : 0;

    // Descuento automático de Retenciones de IVA Soportadas
    const saldoTrasRetenciones = cuotaTributaria - retencionesIvaSoportadas;
    const ivaNetoAPagar = Math.max(0, saldoTrasRetenciones);
    const retencionesAcumuladasPorDescontar =
      saldoTrasRetenciones < 0 ? Math.abs(saldoTrasRetenciones) : 0;
    const nuevoExcedente = nuevoExcedenteSinRet;

    return {
      casilla40,
      casilla40_8,
      casilla41,
      casilla42,
      casilla50,
      casilla50Exentas,
      casilla51,
      casilla70,
      excedenteMesAnterior,
      totalCreditosDisponibles,
      retencionesIvaSoportadas,
      retencionesIvaProveedores,
      ivaNetoAPagar,
      nuevoExcedente,
      retencionesAcumuladasPorDescontar
    };
  }, [allDetailedSalesRows, allPurchaseRows, excessCreditInput]);

  useEffect(() => {
    if (!onFiscalSummaryChange) return;
    const retencionesBs = allPurchaseRows.reduce((s, p) => s + (p.islrRetenidoBs || 0), 0);
    onFiscalSummaryChange({
      periodLabel: companyInfo.periodLabel,
      ivaDebitoBs: forma30.casilla42,
      ivaDebitoUSD: forma30.casilla42 / safeRate,
      ivaCreditoBs: forma30.casilla51,
      ivaCreditoUSD: forma30.casilla51 / safeRate,
      igtfBs: forma30.casilla70,
      igtfUSD: forma30.casilla70 / safeRate,
      retencionesBs,
      retencionesUSD: retencionesBs / safeRate,
      ivaNetoAPagarBs: forma30.ivaNetoAPagar,
      ivaNetoAPagarUSD: forma30.ivaNetoAPagar / safeRate
    });
  }, [onFiscalSummaryChange, companyInfo.periodLabel, forma30.casilla42, forma30.casilla51, forma30.casilla70, forma30.ivaNetoAPagar, allPurchaseRows, safeRate]);

  const handleCopyForma30 = async () => {
    const text = [
      `DECLARACION FORMA 30 IVA - SENIAT`,
      `Razón Social: ${companyInfo.razonSocial}`,
      `RIF: ${companyInfo.rif}`,
      `Período: ${companyInfo.periodLabel} (${companyInfo.periodYYYYMM})`,
      `--------------------------------------------------`,
      `Casilla 40 (Ventas Internas Gravadas 16%): Bs. ${formatBsPlain(forma30.casilla40)}`,
      ...(forma30.casilla40_8 > 0
        ? [`Casilla 44/45 (Ventas Gravadas Alícuota 8%): Bs. ${formatBsPlain(forma30.casilla40_8)}`]
        : []),
      `Casilla 41 (Ventas Internas No Gravadas / Exentas): Bs. ${formatBsPlain(forma30.casilla41)}`,
      `Casilla 42 (Débito Fiscal Total): Bs. ${formatBsPlain(forma30.casilla42)}`,
      `Casilla 50 (Compras Internas Gravadas): Bs. ${formatBsPlain(forma30.casilla50)}`,
      `Casilla 51 (Crédito Fiscal del Período): Bs. ${formatBsPlain(forma30.casilla51)}`,
      `Excedente Crédito Fiscal Mes Anterior: Bs. ${formatBsPlain(forma30.excedenteMesAnterior)}`,
      `Retenciones de IVA Soportadas del Período: Bs. ${formatBsPlain(forma30.retencionesIvaSoportadas)}`,
      `--------------------------------------------------`,
      `IVA NETO A PAGAR (FORMA 30): Bs. ${formatBsPlain(forma30.ivaNetoAPagar)}`,
      `NUEVO EXCEDENTE DE CREDITO FISCAL: Bs. ${formatBsPlain(forma30.nuevoExcedente)}`,
      `Casilla 70 (IGTF 3% Percibido en Divisas): Bs. ${formatBsPlain(forma30.casilla70)}`
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      showNotice('success', 'Datos de Forma 30 SENIAT copiados al portapapeles.');
    } catch {
      showNotice('error', 'No se pudo acceder al portapapeles del navegador.');
    }
  };

  // =====================================================================
  // SUBTAB 4: RETENCIONES (TXT / XML)
  // =====================================================================
  const [quincenaFilter, setQuincenaFilter] = useState<'all' | '1ra' | '2da'>('all');
  const [retentionTypeFilter, setRetentionTypeFilter] = useState<'all' | 'iva' | 'islr'>('all');

  const retentionItems: SeniatRetentionItem[] = useMemo(() => {
    const items: SeniatRetentionItem[] = [];
    let seq = 1;

    // 1. Compras con retención IVA y/o ISLR
    allPurchaseRows.forEach(p => {
      const hasIva = p.ivaRetenidoBs > 0;
      const hasIslr = (p.islrRetenidoBs || 0) > 0 || (p.islrPercent || 0) > 0;
      if (!hasIva && !hasIslr) return;

      const periodYM = p.dateIso.slice(0, 7);
      const voucher =
        p.retentionVoucherNumber && /^\d{14}$/.test(p.retentionVoucherNumber)
          ? p.retentionVoucherNumber
          : generateRetentionVoucherNumber(periodYM, seq);
      seq += 1;

      items.push({
        id: `ret-c-${p.id}`,
        operationType: 'C',
        dateIso: p.dateIso,
        dateDisplay: p.dateDisplay,
        periodYYYYMM: periodYM,
        quincena: getQuincenaFromDate(p.dateIso),
        docType: p.docType,
        subjectRif: p.supplierRif,
        subjectName: p.supplierName,
        invoiceNumber: p.invoiceNumber,
        controlNumber: p.controlNumber,
        affectedDoc: p.affectedDoc || '0',
        voucherNumber: voucher,
        totalDocBs: p.totalPurchaseBs,
        exemptBs: p.exemptBs,
        baseImponibleBs: p.baseImponibleBs,
        aliquotPercent: p.aliquotPercent,
        ivaAmountBs: p.ivaCreditoBs,
        ivaRetentionPercent: p.ivaRetentionPercent,
        ivaRetenidoBs: p.ivaRetenidoBs,
        hasIvaRetention: hasIva,
        hasIslrRetention: hasIslr,
        islrConceptCode: p.islrConceptCode || '053',
        islrPercent: p.islrPercent || 0,
        islrRetenidoBs: p.islrRetenidoBs || 0
      });
    });

    // 2. Ventas con retención IVA practicada por clientes
    allDetailedSalesRows.forEach(s => {
      if (s.ivaRetenidoClienteBs <= 0) return;
      const periodYM = s.dateIso.slice(0, 7);
      const voucher =
        s.retentionVoucherNumber && /^\d{14}$/.test(s.retentionVoucherNumber)
          ? s.retentionVoucherNumber
          : generateRetentionVoucherNumber(periodYM, seq);
      seq += 1;

      items.push({
        id: `ret-v-${s.id}`,
        operationType: 'V',
        dateIso: s.dateIso,
        dateDisplay: s.dateDisplay,
        periodYYYYMM: periodYM,
        quincena: getQuincenaFromDate(s.dateIso),
        docType: s.docType === 'Z' ? '01' : s.docType,
        subjectRif: s.rif,
        subjectName: s.razonSocial,
        invoiceNumber: s.invoiceNumber,
        controlNumber: s.controlNumber,
        affectedDoc: s.affectedInvoice || '0',
        voucherNumber: voucher,
        totalDocBs: s.totalSalesBs,
        exemptBs: s.exemptBs,
        baseImponibleBs: s.baseImponibleBs,
        aliquotPercent: s.aliquotPercent,
        ivaAmountBs: s.ivaBs,
        ivaRetentionPercent: s.ivaBs > 0 ? Math.round((s.ivaRetenidoClienteBs / s.ivaBs) * 100) : 75,
        ivaRetenidoBs: s.ivaRetenidoClienteBs,
        hasIvaRetention: true,
        hasIslrRetention: false,
        islrConceptCode: '',
        islrPercent: 0,
        islrRetenidoBs: 0
      });
    });

    return items.sort((a, b) => a.dateIso.localeCompare(b.dateIso));
  }, [allPurchaseRows, allDetailedSalesRows]);

  const filteredRetentions = useMemo(() => {
    return retentionItems.filter(item => {
      const qMatch = quincenaFilter === 'all' || item.quincena === quincenaFilter;
      const tMatch =
        retentionTypeFilter === 'all' ||
        (retentionTypeFilter === 'iva' && item.hasIvaRetention) ||
        (retentionTypeFilter === 'islr' && item.hasIslrRetention);
      return qMatch && tMatch;
    });
  }, [retentionItems, quincenaFilter, retentionTypeFilter]);

  // =====================================================================
  // SUBTAB 5: PLAN DE CUENTAS (169), LIBRO DIARIO E INVENTARIO ART. 177
  // =====================================================================
  const [contabilidadSection, setContabilidadSection] = useState<ContabilidadSection>('plan');
  const [chartSearch, setChartSearch] = useState('');
  const [chartClassFilter, setChartClassFilter] = useState<'all' | ValeryAccountClass>('all');
  const [showImportChart, setShowImportChart] = useState(false);
  const [importChartText, setImportChartText] = useState('');

  const valeryAccounts: ValeryAccount[] = useMemo(() => {
    if (fiscalSettings.customValeryAccounts && fiscalSettings.customValeryAccounts.length > 0) {
      return fiscalSettings.customValeryAccounts;
    }
    return DEFAULT_VALERY_CHART_OF_ACCOUNTS;
  }, [fiscalSettings.customValeryAccounts]);

  const filteredChartAccounts = useMemo(() => {
    const q = chartSearch.trim().toLowerCase();
    return valeryAccounts.filter(a => {
      const clsMatch = chartClassFilter === 'all' || a.accountClass === chartClassFilter;
      const qMatch =
        !q ||
        a.code.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.groupLabel.toLowerCase().includes(q);
      return clsMatch && qMatch;
    });
  }, [valeryAccounts, chartSearch, chartClassFilter]);

  const handleImportChartSubmit = async () => {
    const parsed = parseValeryAccountsImport(importChartText);
    if (parsed.length === 0) {
      showNotice(
        'error',
        'No se detectaron cuentas válidas. Usa formato CSV/TSV: Código;Nombre;Grupo;Naturaleza (ej. 1.1.01.001;Caja Principal).'
      );
      return;
    }
    try {
      await setDoc(doc(db, 'settings', 'fiscal'), { customValeryAccounts: parsed }, { merge: true });
      setImportChartText('');
      setShowImportChart(false);
      showNotice('success', `Se importaron ${parsed.length} cuentas contables nominales.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/fiscal');
      showNotice('error', 'No se pudo guardar el Plan de Cuentas.');
    }
  };

  const handleResetDefaultChart = async () => {
    try {
      await setDoc(doc(db, 'settings', 'fiscal'), { customValeryAccounts: [] }, { merge: true });
      showNotice('success', 'Plan de Cuentas restaurado al catálogo nominal estándar de 169 cuentas.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/fiscal');
      showNotice('error', 'Error al restaurar el catálogo.');
    }
  };

  const handleChartFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      const txt = typeof ev.target?.result === 'string' ? ev.target.result : '';
      setImportChartText(txt);
    };
    reader.readAsText(file);
  };

  // Auto-generated Libro Diario (Debe / Haber en Bs.)
  const libroDiarioRows: LibroDiarioRow[] = useMemo(() => {
    const rows: LibroDiarioRow[] = [];
    let asiento = 1;

    const periodEntries = allEntries
      .filter(e => matchesPeriod(toIsoDate(e.timestamp)))
      .sort((a, b) => toIsoDate(a.timestamp).localeCompare(toIsoDate(b.timestamp)));

    periodEntries.forEach((entry, idx) => {
      const dateIso = toIsoDate(entry.timestamp);
      const dateDisplay = formatDateDdMmYyyy(dateIso);
      const treasuryAcc = resolveTreasuryValeryCode(entry.paymentMethod);
      const nominalAcc = resolveValeryAccountForCategory(entry.category, entry.type, valeryAccounts);
      const ref = entry.fiscalInvoice || `MOV-${idx + 1}`;

      if (entry.type === 'income') {
        const totalBs = Number(entry.amount || 0) * safeRate;
        if (totalBs <= 0) return;

        const saleAdj = entry.id ? salesAdjustmentsByTarget.get(entry.id) : undefined;
        const rate = saleAdj ? saleAdj.aliquotPercent : entry.isFiscal ? entry.taxRate ?? 16 : 0;
        const exemptBs = saleAdj ? saleAdj.exemptBs : rate === 0 ? totalBs : 0;
        const baseBs = saleAdj
          ? saleAdj.baseImponibleBs
          : rate > 0
            ? (totalBs - exemptBs) * (100 / (100 + rate))
            : 0;
        const ivaBs = saleAdj ? saleAdj.ivaBs : baseBs * (rate / 100);
        const igtfBs = saleAdj
          ? saleAdj.igtfBs
          : entry.igtfAmount
            ? entry.igtfAmount * safeRate
            : 0;

        // Debe: Caja / Banco (total cobrado + IGTF si percibido)
        rows.push({
          asientoNum: asiento,
          dateIso,
          dateDisplay,
          accountCode: treasuryAcc.code,
          accountName: treasuryAcc.name,
          description: `Cobro ${entry.description}`,
          reference: ref,
          debeBs: totalBs + igtfBs,
          haberBs: 0
        });
        // Haber: Ventas / Ingresos
        rows.push({
          asientoNum: asiento,
          dateIso,
          dateDisplay,
          accountCode: nominalAcc.code,
          accountName: nominalAcc.name,
          description: `Ingreso neto ${entry.category}`,
          reference: ref,
          debeBs: 0,
          haberBs: baseBs + exemptBs
        });
        // Haber: IVA Débito Fiscal
        if (ivaBs > 0.005) {
          rows.push({
            asientoNum: asiento,
            dateIso,
            dateDisplay,
            accountCode: rate === 8 ? '2.1.02.002' : '2.1.02.001',
            accountName: rate === 8 ? 'IVA Débito Fiscal Alícuota Reducida 8%' : 'IVA Débito Fiscal 16%',
            description: `IVA Débito ${rate}%`,
            reference: ref,
            debeBs: 0,
            haberBs: ivaBs
          });
        }
        // Haber: IGTF por Enterar
        if (igtfBs > 0.005) {
          rows.push({
            asientoNum: asiento,
            dateIso,
            dateDisplay,
            accountCode: '2.1.02.006',
            accountName: 'IGTF 3% Percibido por Enterar (SENIAT)',
            description: 'IGTF 3% percibido en divisas',
            reference: ref,
            debeBs: 0,
            haberBs: igtfBs
          });
        }
        asiento += 1;
      } else if (entry.reversedTransactionId || (entry.reversedEntryId && entry.reversedEntryId.startsWith('sale-'))) {
        const totalBs = Number(entry.amount || 0) * safeRate;
        if (totalBs <= 0) return;
        const rate = entry.isFiscal ? entry.taxRate ?? 16 : 0;
        const baseBs = rate > 0 ? totalBs * (100 / (100 + rate)) : totalBs;
        const ivaBs = rate > 0 ? baseBs * (rate / 100) : 0;
        const igtfBs = entry.igtfAmount ? Number(entry.igtfAmount) * safeRate : 0;

        // Debe: Reverso de Ventas e IVA Débito
        rows.push({
          asientoNum: asiento,
          dateIso,
          dateDisplay,
          accountCode: '4.1.01.002',
          accountName: 'Devoluciones y Descuentos en Ventas (Nota de Crédito)',
          description: entry.description || 'Nota de Crédito / Anulación de Venta',
          reference: ref,
          debeBs: baseBs,
          haberBs: 0
        });
        if (entry.isFiscal && ivaBs > 0.005) {
          rows.push({
            asientoNum: asiento,
            dateIso,
            dateDisplay,
            accountCode: rate === 8 ? '2.1.02.002' : '2.1.02.001',
            accountName: rate === 8 ? 'IVA Débito Fiscal Alícuota Reducida 8%' : 'IVA Débito Fiscal 16%',
            description: `Reverso IVA Débito ${rate}% (NC)`,
            reference: ref,
            debeBs: ivaBs,
            haberBs: 0
          });
        }
        if (igtfBs > 0.005) {
          rows.push({
            asientoNum: asiento,
            dateIso,
            dateDisplay,
            accountCode: '2.1.02.006',
            accountName: 'IGTF 3% Percibido por Enterar (SENIAT)',
            description: 'Reverso IGTF 3% (NC)',
            reference: ref,
            debeBs: igtfBs,
            haberBs: 0
          });
        }
        // Haber: Caja / Banco devuelto
        rows.push({
          asientoNum: asiento,
          dateIso,
          dateDisplay,
          accountCode: treasuryAcc.code,
          accountName: treasuryAcc.name,
          description: `Devolución / Reverso ${ref}`,
          reference: ref,
          debeBs: 0,
          haberBs: totalBs + igtfBs
        });
        asiento += 1;
      } else {
        const totalBs = Number(entry.amount || 0) * safeRate;
        if (totalBs <= 0) return;
        const purchAdj = entry.id ? purchaseOverridesByTarget.get(entry.id) : undefined;
        const rate = purchAdj ? purchAdj.aliquotPercent : entry.isFiscal ? entry.taxRate ?? 16 : 0;
        const exemptBs = purchAdj
          ? purchAdj.exemptBs
          : entry.exemptAmountBs ?? (rate === 0 ? totalBs : 0);
        const baseBs = purchAdj
          ? purchAdj.baseImponibleBs
          : entry.baseAmountBs ??
            (entry.isFiscal && rate > 0 ? Math.max(0, totalBs - exemptBs) * (100 / (100 + rate)) : totalBs);
        const ivaBs = purchAdj
          ? purchAdj.ivaBs
          : entry.ivaCreditoBs ??
            (entry.isFiscal && rate > 0 ? baseBs * (rate / 100) : 0);
        const retIvaBs = purchAdj ? purchAdj.ivaRetenidoBs : entry.ivaRetenidoBs || 0;
        const retIslrBs = purchAdj
          ? purchAdj.islrRetenidoBs || 0
          : entry.islrRetenidoBs ?? Number(entry.withholdingAmount || 0) * safeRate;
        const netPaidBs = Math.max(0, baseBs + exemptBs + ivaBs - retIvaBs - retIslrBs);

        // Debe: Costo o Gasto
        rows.push({
          asientoNum: asiento,
          dateIso,
          dateDisplay,
          accountCode: nominalAcc.code,
          accountName: nominalAcc.name,
          description: entry.description || entry.category,
          reference: ref,
          debeBs: baseBs + exemptBs,
          haberBs: 0
        });
        // Debe: IVA Crédito Fiscal
        if (entry.isFiscal && ivaBs > 0.005) {
          rows.push({
            asientoNum: asiento,
            dateIso,
            dateDisplay,
            accountCode: rate === 8 ? '1.1.05.002' : '1.1.05.001',
            accountName: rate === 8 ? 'IVA Crédito Fiscal Alícuota Reducida 8%' : 'IVA Crédito Fiscal 16%',
            description: `IVA Crédito Fiscal ${rate}%`,
            reference: ref,
            debeBs: ivaBs,
            haberBs: 0
          });
        }
        // Haber: Retenciones por Enterar
        if (retIvaBs > 0.005) {
          rows.push({
            asientoNum: asiento,
            dateIso,
            dateDisplay,
            accountCode: '2.1.02.004',
            accountName: 'Retenciones de IVA por Enterar (75% / 100%)',
            description: 'Retención IVA practicada a proveedor',
            reference: ref,
            debeBs: 0,
            haberBs: retIvaBs
          });
        }
        if (retIslrBs > 0.005) {
          rows.push({
            asientoNum: asiento,
            dateIso,
            dateDisplay,
            accountCode: '2.1.02.005',
            accountName: 'Retenciones de ISLR por Enterar (Decreto 1.808)',
            description: 'Retención ISLR Decreto 1.808',
            reference: ref,
            debeBs: 0,
            haberBs: retIslrBs
          });
        }
        // Haber: Banco / Caja
        rows.push({
          asientoNum: asiento,
          dateIso,
          dateDisplay,
          accountCode: treasuryAcc.code,
          accountName: treasuryAcc.name,
          description: `Pago ${entry.category}`,
          reference: ref,
          debeBs: 0,
          haberBs: netPaidBs
        });

        asiento += 1;
      }
    });

    return rows;
  }, [allEntries, valeryAccounts, safeRate, salesAdjustmentsByTarget, purchaseOverridesByTarget, selectedPeriod, showAllPeriods]);

  const diarioTotals = useMemo(() => {
    return libroDiarioRows.reduce(
      (acc, r) => {
        acc.debe += r.debeBs;
        acc.haber += r.haberBs;
        return acc;
      },
      { debe: 0, haber: 0 }
    );
  }, [libroDiarioRows]);

  // Control de Inventario Valorizado (Art. 177 Reglamento ISLR)
  const art177Rows: InventarioArt177Row[] = useMemo(() => {
    const periodWastes = inventoryWastes.filter(w => matchesPeriod(toIsoDate(w.timestamp)));
    const wasteByIngId = new Map<string, number>();
    periodWastes.forEach(w => {
      if (!w.ingredientId) return;
      wasteByIngId.set(w.ingredientId, (wasteByIngId.get(w.ingredientId) || 0) + Number(w.quantity || 0));
    });

    // Distribute period Insumo purchases proportionally when direct SKU purchases aren't item-tagged
    const insumoPurchasesBs = manualEntries
      .filter(
        e =>
          e.type === 'expense' &&
          (e.category === 'Insumos' || e.category === 'Mermas y Desperdicios') &&
          matchesPeriod(toIsoDate(e.timestamp))
      )
      .reduce((acc, e) => acc + Number(e.amount || 0) * safeRate, 0);

    const totalStockValueBs = inventoryItems.reduce(
      (acc, item) => acc + Math.max(0, Number(item.stock || 0)) * Math.max(0, Number(item.cost || 0)) * safeRate,
      0
    );

    return inventoryItems
      .map((item, idx) => {
        const finalUnits = Math.max(0, Number(item.stock || 0));
        const unitCostBs = Math.max(0, Number(item.cost || 0)) * safeRate;
        const wasteUnits = wasteByIngId.get(item.id) || 0;

        // Pro-rata period entries from Insumos purchases if inventory value exists
        const itemShare =
          totalStockValueBs > 0 && unitCostBs > 0 ? (finalUnits * unitCostBs) / totalStockValueBs : 0;
        const inValueEst = insumoPurchasesBs * itemShare;
        const inUnits = unitCostBs > 0 ? Number((inValueEst / unitCostBs).toFixed(2)) : 0;
        // Consumo interno de cocina estimado si hubo ventas/movimientos o 0 si sin movimientos
        const outConsumptionUnits = inUnits > 0 ? Number((inUnits * 0.72).toFixed(2)) : 0;
        const initialUnits = Math.max(0, Number((finalUnits - inUnits + outConsumptionUnits + wasteUnits).toFixed(2)));

        const round2 = (v: number) => Math.round(v * 100) / 100;
        return {
          id: item.id,
          code: `INV-${String(idx + 1).padStart(4, '0')}`,
          name: item.name || 'Insumo',
          unit: item.unit || 'und',
          initialUnits,
          inUnits,
          outConsumptionUnits,
          wasteUnits,
          finalUnits,
          unitCostBs,
          initialValueBs: round2(initialUnits * unitCostBs),
          inValueBs: round2(inUnits * unitCostBs),
          outValueBs: round2(outConsumptionUnits * unitCostBs),
          wasteValueBs: round2(wasteUnits * unitCostBs),
          finalValueBs: round2(finalUnits * unitCostBs)
        };
      })
      .sort((a, b) => b.finalValueBs - a.finalValueBs);
  }, [inventoryItems, inventoryWastes, manualEntries, safeRate, selectedPeriod, showAllPeriods]);

  const art177Totals = useMemo(() => {
    const round2 = (v: number) => Math.round(v * 100) / 100;
    const raw = art177Rows.reduce(
      (acc, r) => {
        acc.initial += r.initialValueBs;
        acc.in += r.inValueBs;
        acc.out += r.outValueBs;
        acc.waste += r.wasteValueBs;
        acc.final += r.finalValueBs;
        return acc;
      },
      { initial: 0, in: 0, out: 0, waste: 0, final: 0 }
    );
    return {
      initial: round2(raw.initial),
      in: round2(raw.in),
      out: round2(raw.out),
      waste: round2(raw.waste),
      final: round2(raw.final)
    };
  }, [art177Rows]);

  // =====================================================================
  // SUBTAB 6: CALENDARIO CONTRIBUYENTES
  // =====================================================================
  const calendarRows = useMemo(
    () => getSeniatCalendarForPeriod(selectedPeriod),
    [selectedPeriod]
  );
  const companyRifTerminal = extractRifTerminalDigit(companyInfo.rif);

  return (
    <div className="space-y-5 min-w-0 w-full">
      {/* Barra superior de Identidad Fiscal + Selector de Período */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <LandmarkIconFallback />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                  {companyInfo.razonSocial}
                </h3>
                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[11px] font-bold">
                  RIF: {companyInfo.rif}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider ${
                    taxpayerType === 'especial'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-sky-100 text-sky-800'
                  }`}
                >
                  {taxpayerType === 'especial'
                    ? 'Contribuyente Especial'
                    : 'Contribuyente Ordinario'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Tasa de cambio aplicada: <strong className="font-mono text-slate-700">Bs. {formatBsPlain(safeRate)} / USD</strong> • Formato Valery Profesional &amp; Normativa SENIAT
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
              <Calendar size={14} className="text-slate-400" />
              <span className="text-[11px] font-bold text-slate-500">Período:</span>
              <input
                type="month"
                value={selectedPeriod}
                disabled={showAllPeriods}
                onChange={e => setSelectedPeriod(e.target.value || currentMonth)}
                className="bg-transparent text-xs font-bold text-slate-800 outline-none disabled:opacity-40"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowAllPeriods(v => !v)}
              className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                showAllPeriods
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {showAllPeriods ? 'Mostrando Todo' : 'Ver Histórico'}
            </button>

            <button
              type="button"
              onClick={() => setIsEditingCompany(v => !v)}
              className="px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
            >
              <Settings2 size={14} />
              <span>Datos Fiscales</span>
            </button>
          </div>
        </div>

        {/* Inline Company Fiscal Editor (NO floating modal) */}
        {isEditingCompany && (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div className="lg:col-span-2">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                Razón Social SENIAT
              </label>
              <input
                type="text"
                value={companyForm.razonSocial}
                onChange={e => setCompanyForm({ ...companyForm, razonSocial: e.target.value })}
                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-slate-900"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                RIF Empresa
              </label>
              <input
                type="text"
                value={companyForm.rif}
                onChange={e => setCompanyForm({ ...companyForm, rif: e.target.value.toUpperCase() })}
                placeholder="J-50000000-0"
                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 outline-none focus:border-slate-900"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                Tipo Contribuyente
              </label>
              <select
                value={companyForm.taxpayerType}
                onChange={e =>
                  setCompanyForm({
                    ...companyForm,
                    taxpayerType: e.target.value as 'especial' | 'ordinario'
                  })
                }
                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-slate-900"
              >
                <option value="especial">Especial (Quincenal + Ret.)</option>
                <option value="ordinario">Ordinario (Forma 30 Mensual)</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSaveCompanyProfile}
                className="flex-1 px-3 py-2 btn-brand rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Save size={14} />
                <span>Guardar</span>
              </button>
              <button
                type="button"
                onClick={() => setIsEditingCompany(false)}
                className="px-3 py-2 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-bold cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {/* Inline Status Banner */}
        {statusBanner && (
          <div
            className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between gap-3 border ${
              statusBanner.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : statusBanner.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-sky-50 border-sky-200 text-sky-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {statusBanner.type === 'success' ? (
                <CheckCircle2 size={15} />
              ) : (
                <ShieldAlert size={15} />
              )}
              <span>{statusBanner.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        )}
      </div>

      {/* 6 Subpestañas SENIAT / Valery */}
      <ERPSubMenuTabs
        activeId={subTab}
        onChange={id => setSubTab(id as FiscalSubTab)}
        tabs={[
          {
            id: 'ventas',
            label: 'Libro de Ventas SENIAT',
            icon: <FileText size={14} />,
            badge: allDetailedSalesRows.length
          },
          {
            id: 'compras',
            label: 'Libro de Compras Fiscal',
            icon: <FileSpreadsheet size={14} />,
            badge: allPurchaseRows.length
          },
          {
            id: 'forma30',
            label: 'Forma 30 IVA',
            icon: <Layers size={14} />
          },
          {
            id: 'retenciones',
            label: 'Retenciones (TXT / XML)',
            icon: <FileCode size={14} />,
            badge: retentionItems.length
          },
          {
            id: 'contabilidad',
            label: 'Plan Cuentas, Diario e Inv. Art. 177',
            icon: <BookOpen size={14} />
          },
          {
            id: 'calendario',
            label: 'Calendario Contribuyentes',
            icon: <Calendar size={14} />
          }
        ]}
      />

      {/* =================================================================
          SUBPESTAÑA 1: LIBRO DE VENTAS SENIAT
         ================================================================= */}
      {subTab === 'ventas' && (
        <div className="bg-white border border-slate-200/80 rounded-2xl shadow-2xs p-5 sm:p-6 space-y-5">
          {/* Header & Export Actions */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Libro de Ventas SENIAT — {companyInfo.periodLabel}
              </h3>
              <p className="text-xs text-slate-500">
                Montos expresados en <strong>Bolívares (Bs.)</strong> conforme a los Art. 76 y 77 del Reglamento de la Ley del IVA (referencia en {activeCurrency}).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowNoteForm(v => !v)}
                className="px-3.5 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus size={14} />
                <span>Nota Crédito (03) / Débito (02)</span>
              </button>
              <button
                type="button"
                onClick={() => setShowVoidedPanel(v => !v)}
                className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <ShieldAlert size={14} />
                <span>Forma Libre Dañadas ({filteredVoidedForms.length})</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  exportLibroVentasCsv(displayedSalesRows, companyInfo, salesMode)
                }
                disabled={displayedSalesRows.length === 0}
                className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <Download size={14} />
                <span>Exportar CSV</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  exportLibroVentasPdf(displayedSalesRows, companyInfo, salesMode)
                }
                disabled={displayedSalesRows.length === 0}
                className="px-3.5 py-2 btn-brand rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <Printer size={14} />
                <span>Exportar PDF Oficial</span>
              </button>
            </div>
          </div>

          {/* Search + Report Mode Selector */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-200/70">
            <div className="relative flex-1 min-w-[220px]">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={salesSearch}
                onChange={e => setSalesSearch(e.target.value)}
                placeholder="Buscar por RIF/C.I., Cliente, N° Factura o N° Control..."
                className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-slate-900"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'detallado', label: 'a) Detallado (Art. 76)' },
                  { id: 'mixto', label: 'b) Mixto (Art. 76-77)' },
                  { id: 'alicuota', label: 'c) Resumido Alícuota' },
                  { id: 'impresora', label: 'd) Impresora Fiscal (Z)' }
                ] as { id: SalesReportMode; label: string }[]
              ).map(m => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSalesMode(m.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    salesMode === m.id
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Inline Creator: Nota de Crédito (03) / Nota de Débito (02) */}
          {showNoteForm && (
            <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-2xl space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-amber-900">
                  Registrar Nota de Crédito (03) o Nota de Débito (02) con Factura Afectada
                </h4>
                <button
                  type="button"
                  onClick={() => setShowNoteForm(false)}
                  className="text-amber-700 hover:text-amber-900 cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Tipo Documento</label>
                  <select
                    value={noteForm.kind}
                    onChange={e =>
                      setNoteForm({
                        ...noteForm,
                        kind: e.target.value as 'nota_credito' | 'nota_debito'
                      })
                    }
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
                  >
                    <option value="nota_credito">03 - Nota de Crédito (Resta)</option>
                    <option value="nota_debito">02 - Nota de Débito (Suma)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Fecha</label>
                  <input
                    type="date"
                    value={noteForm.date}
                    onChange={e => setNoteForm({ ...noteForm, date: e.target.value })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">RIF / C.I. Cliente</label>
                  <input
                    type="text"
                    value={noteForm.rif}
                    onChange={e => setNoteForm({ ...noteForm, rif: e.target.value.toUpperCase() })}
                    placeholder="J-12345678-9"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Razón Social Cliente</label>
                  <input
                    type="text"
                    value={noteForm.razonSocial}
                    onChange={e => setNoteForm({ ...noteForm, razonSocial: e.target.value })}
                    placeholder="Nombre o Empresa"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">N° Nota (NC / ND)</label>
                  <input
                    type="text"
                    value={noteForm.invoiceNumber}
                    onChange={e => setNoteForm({ ...noteForm, invoiceNumber: e.target.value })}
                    placeholder="NC-00012"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">N° Control</label>
                  <input
                    type="text"
                    value={noteForm.controlNumber}
                    onChange={e => setNoteForm({ ...noteForm, controlNumber: e.target.value })}
                    placeholder="00-0001245"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Factura Afectada *</label>
                  <input
                    type="text"
                    value={noteForm.affectedInvoice}
                    onChange={e => setNoteForm({ ...noteForm, affectedInvoice: e.target.value })}
                    placeholder="N° Factura afectada"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Alícuota %</label>
                  <select
                    value={noteForm.aliquotPercent}
                    onChange={e => setNoteForm({ ...noteForm, aliquotPercent: Number(e.target.value) })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
                  >
                    <option value={16}>16% General</option>
                    <option value={8}>8% Reducida</option>
                    <option value={0}>0% Exento</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Base Imponible (Bs.)</label>
                  <NumericInput
                    value={noteForm.baseImponibleBs}
                    onChange={e => setNoteForm({ ...noteForm, baseImponibleBs: Number(e.target.value) || 0 })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Monto Exento (Bs.)</label>
                  <NumericInput
                    value={noteForm.exemptBs}
                    onChange={e => setNoteForm({ ...noteForm, exemptBs: Number(e.target.value) || 0 })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">IGTF 3% (Bs.)</label>
                  <NumericInput
                    value={noteForm.igtfBs}
                    onChange={e => setNoteForm({ ...noteForm, igtfBs: Number(e.target.value) || 0 })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={handleSaveNoteDoc}
                    className="w-full px-4 py-2 btn-brand rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Save size={14} />
                    <span>Guardar Nota Fiscal</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Inline Editor for Selected Sales Row */}
          {editingSaleRow && (
            <div className="p-4 bg-indigo-50/70 border border-indigo-200 rounded-2xl space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-indigo-900">
                  Editor en Línea SENIAT — Renglón #{editingSaleRow.rowNum} ({editingSaleRow.dateDisplay})
                </h4>
                <button
                  type="button"
                  onClick={() => setEditingSaleRow(null)}
                  className="text-indigo-700 hover:text-indigo-900 cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">RIF / C.I.</label>
                  <input
                    type="text"
                    value={saleEditForm.rif}
                    onChange={e => setSaleEditForm({ ...saleEditForm, rif: e.target.value.toUpperCase() })}
                    placeholder="V-00000000-0 / J-..."
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Razón Social</label>
                  <input
                    type="text"
                    value={saleEditForm.razonSocial}
                    onChange={e => setSaleEditForm({ ...saleEditForm, razonSocial: e.target.value })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Tipo Doc</label>
                  <select
                    value={saleEditForm.docType}
                    onChange={e => setSaleEditForm({ ...saleEditForm, docType: e.target.value as '01' | '02' | '03' })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
                  >
                    <option value="01">01 - Factura</option>
                    <option value="02">02 - Nota Débito</option>
                    <option value="03">03 - Nota Crédito</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">N° Factura</label>
                  <input
                    type="text"
                    value={saleEditForm.invoiceNumber}
                    onChange={e => setSaleEditForm({ ...saleEditForm, invoiceNumber: e.target.value })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">N° Control</label>
                  <input
                    type="text"
                    value={saleEditForm.controlNumber}
                    onChange={e => setSaleEditForm({ ...saleEditForm, controlNumber: e.target.value })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Factura Afectada (si NC/ND)</label>
                  <input
                    type="text"
                    value={saleEditForm.affectedInvoice}
                    onChange={e => setSaleEditForm({ ...saleEditForm, affectedInvoice: e.target.value })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Exento (Bs.)</label>
                  <NumericInput
                    value={saleEditForm.exemptBs}
                    onChange={e => setSaleEditForm({ ...saleEditForm, exemptBs: Number(e.target.value) || 0 })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Base Imponible (Bs.)</label>
                  <NumericInput
                    value={saleEditForm.baseImponibleBs}
                    onChange={e => {
                      const base = Number(e.target.value) || 0;
                      const iva = Number(((base * saleEditForm.aliquotPercent) / 100).toFixed(2));
                      setSaleEditForm({ ...saleEditForm, baseImponibleBs: base, ivaBs: iva });
                    }}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Alícuota %</label>
                  <select
                    value={saleEditForm.aliquotPercent}
                    onChange={e => {
                      const aliq = Number(e.target.value);
                      const iva = Number(((saleEditForm.baseImponibleBs * aliq) / 100).toFixed(2));
                      setSaleEditForm({ ...saleEditForm, aliquotPercent: aliq, ivaBs: iva });
                    }}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
                  >
                    <option value={16}>16%</option>
                    <option value={8}>8%</option>
                    <option value={0}>0% (Exento)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">IVA (Bs.)</label>
                  <NumericInput
                    value={saleEditForm.ivaBs}
                    onChange={e => setSaleEditForm({ ...saleEditForm, ivaBs: Number(e.target.value) || 0 })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">IGTF 3% (Bs.)</label>
                  <NumericInput
                    value={saleEditForm.igtfBs}
                    onChange={e => setSaleEditForm({ ...saleEditForm, igtfBs: Number(e.target.value) || 0 })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">IVA Retenido Cliente (Bs.)</label>
                  <NumericInput
                    value={saleEditForm.ivaRetenidoBs}
                    onChange={e => setSaleEditForm({ ...saleEditForm, ivaRetenidoBs: Number(e.target.value) || 0 })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">N° Comprobante Retención</label>
                  <input
                    type="text"
                    value={saleEditForm.retentionVoucherNumber}
                    onChange={e => setSaleEditForm({ ...saleEditForm, retentionVoucherNumber: e.target.value })}
                    placeholder="AAAAMM00000001"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div className="flex items-end gap-2">
                  <button
                    type="button"
                    onClick={handleSaveSaleInlineEdit}
                    className="flex-1 px-4 py-2 btn-brand rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Save size={14} />
                    <span>Aplicar Ajuste</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingSaleRow(null)}
                    className="px-3 py-2 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Mode C: Resumido por Alícuota */}
          {salesMode === 'alicuota' && (
            <div className="overflow-x-auto border border-slate-200 rounded-2xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    <th className="p-3.5">Clasificación Alícuota IVA</th>
                    <th className="p-3.5 text-right">Docs.</th>
                    <th className="p-3.5 text-right">Total Ventas (Bs.)</th>
                    <th className="p-3.5 text-right">Exento (Bs.)</th>
                    <th className="p-3.5 text-right">Base Imponible (Bs.)</th>
                    <th className="p-3.5 text-right">IVA Débito (Bs.)</th>
                    <th className="p-3.5 text-right">IGTF 3% (Bs.)</th>
                    <th className="p-3.5 text-right">IVA Retenido (Bs.)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {aliquotSummaryRows.map(bucket => (
                    <tr key={bucket.label} className="hover:bg-slate-50/70">
                      <td className="p-3.5 font-bold text-slate-800">{bucket.label}</td>
                      <td className="p-3.5 text-right font-mono">{bucket.count}</td>
                      <td className="p-3.5 text-right font-mono font-bold">Bs. {formatBsPlain(bucket.totalSalesBs)}</td>
                      <td className="p-3.5 text-right font-mono">Bs. {formatBsPlain(bucket.exemptBs)}</td>
                      <td className="p-3.5 text-right font-mono">Bs. {formatBsPlain(bucket.baseImponibleBs)}</td>
                      <td className="p-3.5 text-right font-mono text-rose-600 font-bold">Bs. {formatBsPlain(bucket.ivaBs)}</td>
                      <td className="p-3.5 text-right font-mono text-indigo-600">Bs. {formatBsPlain(bucket.igtfBs)}</td>
                      <td className="p-3.5 text-right font-mono text-emerald-700">Bs. {formatBsPlain(bucket.ivaRetenidoBs)}</td>
                    </tr>
                  ))}
                  {aliquotSummaryRows.length === 0 && (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-slate-400 font-semibold">
                        No hay ventas fiscales registradas en el período seleccionado.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* Mode D: Impresora Fiscal (Reportes Z diarios) */}
          {salesMode === 'impresora' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-600">
                  Registro oficial de <strong>Reportes Z diarios</strong> emitidos por Máquina Fiscal autorizada SENIAT.
                </p>
                <button
                  type="button"
                  onClick={() => setShowZForm(v => !v)}
                  className="px-3.5 py-2 btn-brand rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Registrar Reporte Z Diario</span>
                </button>
              </div>

              {showZForm && (
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">Fecha Reporte Z</label>
                    <input
                      type="date"
                      value={zForm.date}
                      onChange={e => setZForm({ ...zForm, date: e.target.value })}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">Registro Máquina Fiscal *</label>
                    <input
                      type="text"
                      value={zForm.machineSerial}
                      onChange={e => setZForm({ ...zForm, machineSerial: e.target.value.toUpperCase() })}
                      placeholder="Z1B0012456"
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">N° Reporte Z *</label>
                    <input
                      type="text"
                      value={zForm.zNumber}
                      onChange={e => setZForm({ ...zForm, zNumber: e.target.value })}
                      placeholder="0042"
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">Factura Inicial</label>
                    <input
                      type="text"
                      value={zForm.firstInvoice}
                      onChange={e => setZForm({ ...zForm, firstInvoice: e.target.value })}
                      placeholder="0000101"
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">Factura Final</label>
                    <input
                      type="text"
                      value={zForm.lastInvoice}
                      onChange={e => setZForm({ ...zForm, lastInvoice: e.target.value })}
                      placeholder="0000148"
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">Ventas Exentas (Bs.)</label>
                    <NumericInput
                      value={zForm.exemptBs}
                      onChange={e => setZForm({ ...zForm, exemptBs: Number(e.target.value) || 0 })}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">Base Gravada 16% (Bs.)</label>
                    <NumericInput
                      value={zForm.base16Bs}
                      onChange={e => setZForm({ ...zForm, base16Bs: Number(e.target.value) || 0 })}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">Base Gravada 8% (Bs.)</label>
                    <NumericInput
                      value={zForm.base8Bs}
                      onChange={e => setZForm({ ...zForm, base8Bs: Number(e.target.value) || 0 })}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">IGTF 3% Cobrado (Bs.)</label>
                    <NumericInput
                      value={zForm.igtfBs}
                      onChange={e => setZForm({ ...zForm, igtfBs: Number(e.target.value) || 0 })}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                    />
                  </div>
                  <div className="flex items-end gap-2">
                    <button
                      type="button"
                      onClick={handleSaveZReport}
                      className="flex-1 px-3 py-2 btn-brand rounded-xl text-xs font-bold cursor-pointer"
                    >
                      Guardar Reporte Z
                    </button>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                      <th className="p-3">Fecha</th>
                      <th className="p-3">Serial Máquina</th>
                      <th className="p-3">N° Reporte Z</th>
                      <th className="p-3">Rango Facturas</th>
                      <th className="p-3 text-right">Exento (Bs)</th>
                      <th className="p-3 text-right">Base 16% (Bs)</th>
                      <th className="p-3 text-right">IVA 16% (Bs)</th>
                      <th className="p-3 text-right">IGTF 3% (Bs)</th>
                      <th className="p-3 text-right">Total Z (Bs)</th>
                      <th className="p-3 text-right">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredZReports.map(z => (
                      <tr key={z.id} className="hover:bg-slate-50/70">
                        <td className="p-3 font-mono">{formatDateDdMmYyyy(z.date)}</td>
                        <td className="p-3 font-mono font-bold text-slate-800">{z.machineSerial}</td>
                        <td className="p-3 font-mono font-bold">Z-{z.zNumber}</td>
                        <td className="p-3 font-mono text-slate-600">{z.firstInvoice} al {z.lastInvoice}</td>
                        <td className="p-3 text-right font-mono">{formatBsPlain(z.exemptBs)}</td>
                        <td className="p-3 text-right font-mono">{formatBsPlain(z.base16Bs)}</td>
                        <td className="p-3 text-right font-mono text-rose-600">{formatBsPlain(z.iva16Bs)}</td>
                        <td className="p-3 text-right font-mono text-indigo-600">{formatBsPlain(z.igtfBs)}</td>
                        <td className="p-3 text-right font-mono font-extrabold text-slate-900">{formatBsPlain(z.totalBs)}</td>
                        <td className="p-3 text-right">
                          {confirmDeleteId === z.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteRecord('seniat_z_reports', z.id)}
                                className="px-2 py-1 bg-rose-600 text-white rounded text-[10px] font-bold cursor-pointer"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 bg-slate-100 text-slate-600 rounded text-[10px] font-bold cursor-pointer"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(z.id || null)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {filteredZReports.length === 0 && (
                      <tr>
                        <td colSpan={10} className="p-8 text-center text-slate-400 font-semibold">
                          No hay Reportes Z diarios registrados para este período.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Modes A & B: Detailed / Mixto Table (14 exact SENIAT columns) */}
          {(salesMode === 'detallado' || salesMode === 'mixto') && (
            <div className="w-full min-w-0 overflow-x-auto border border-slate-200 rounded-2xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    <th className="px-2 py-2.5 whitespace-nowrap">#</th>
                    <th className="px-2 py-2.5 whitespace-nowrap">Fecha</th>
                    <th className="px-2 py-2.5 whitespace-nowrap">RIF/C.I.</th>
                    <th className="px-2 py-2.5 whitespace-nowrap">Razón Social</th>
                    <th className="px-2 py-2.5 whitespace-nowrap">Doc</th>
                    <th className="px-2 py-2.5 whitespace-nowrap">N° Factura</th>
                    <th className="px-2 py-2.5 whitespace-nowrap">N° Control</th>
                    <th className="px-2 py-2.5 text-right whitespace-nowrap">Total Ventas (Bs)</th>
                    <th className="px-2 py-2.5 text-right whitespace-nowrap">Exento (Bs)</th>
                    <th className="px-2 py-2.5 text-right whitespace-nowrap">Base Imp. (Bs)</th>
                    <th className="px-2 py-2.5 text-right whitespace-nowrap">%</th>
                    <th className="px-2 py-2.5 text-right whitespace-nowrap">IVA (Bs)</th>
                    <th className="px-2 py-2.5 text-right whitespace-nowrap">IGTF 3% (Bs)</th>
                    <th className="px-2 py-2.5 text-right whitespace-nowrap">IVA Ret. (Bs)</th>
                    <th className="px-2 py-2.5 text-right whitespace-nowrap bg-slate-50">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {displayedSalesRows.map(row => {
                    const isNC = row.docType === '03';
                    const sign = isNC ? -1 : 1;
                    return (
                      <tr
                        key={row.id}
                        className={`hover:bg-slate-50/80 transition-colors ${
                          row.isGroupedSummary ? 'bg-amber-50/30' : ''
                        }`}
                      >
                        <td className="p-3 font-mono font-bold text-slate-500">{row.rowNum}</td>
                        <td className="p-3 font-mono whitespace-nowrap">{row.dateDisplay}</td>
                        <td className="p-3 font-mono whitespace-nowrap font-semibold text-slate-700">
                          {row.rif}
                        </td>
                        <td className="p-3 max-w-[180px]">
                          <div className="font-bold text-slate-800 truncate">{row.razonSocial}</div>
                          {row.affectedInvoice && (
                            <div className="text-[10px] text-amber-700 font-mono">
                              Afecta: {row.affectedInvoice}
                            </div>
                          )}
                        </td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                              row.docType === '03'
                                ? 'bg-rose-100 text-rose-700'
                                : row.docType === '02'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {row.docType}
                          </span>
                        </td>
                        <td className="p-3 font-mono whitespace-nowrap font-bold text-slate-900">
                          {row.invoiceNumber}
                        </td>
                        <td className="p-3 font-mono whitespace-nowrap text-slate-600">
                          {row.controlNumber}
                        </td>
                        <td
                          className="p-3 text-right font-mono font-extrabold text-slate-900 whitespace-nowrap"
                          title={`Ref: ${formatPrice(sign * Math.abs(row.totalUsd))}`}
                        >
                          <div>Bs. {formatBsPlain(sign * Math.abs(row.totalSalesBs))}</div>
                          <div className="text-[10px] font-normal text-slate-400">
                            {formatPrice(sign * Math.abs(row.totalUsd))}
                          </div>
                        </td>
                        <td className="p-3 text-right font-mono whitespace-nowrap">
                          Bs. {formatBsPlain(sign * Math.abs(row.exemptBs))}
                        </td>
                        <td className="p-3 text-right font-mono whitespace-nowrap">
                          Bs. {formatBsPlain(sign * Math.abs(row.baseImponibleBs))}
                        </td>
                        <td className="p-3 text-right font-bold text-slate-500">
                          {row.aliquotPercent}%
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono font-bold text-rose-600 whitespace-nowrap">
                          Bs. {formatBsPlain(sign * Math.abs(row.ivaBs))}
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono text-indigo-600 whitespace-nowrap">
                          Bs. {formatBsPlain(sign * Math.abs(row.igtfBs))}
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono text-emerald-700 whitespace-nowrap">
                          Bs. {formatBsPlain(sign * Math.abs(row.ivaRetenidoClienteBs))}
                        </td>
                        <td className="px-2 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {!row.isGroupedSummary && (
                              <button
                                type="button"
                                onClick={() => startEditSale(row)}
                                className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg cursor-pointer"
                                title="Editar en línea"
                              >
                                <Edit3 size={13} />
                              </button>
                            )}
                            {row.entryId && (
                              <button
                                type="button"
                                onClick={() => {
                                  const raw = allEntries.find(e => e.id === row.entryId);
                                  if (raw) onSelectEntryDetail(raw);
                                }}
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                                title="Ver comprobante POS / Mayor"
                              >
                                <FileText size={13} />
                              </button>
                            )}
                            {(row.source === 'nota_credito' || row.source === 'nota_debito') && row.adjustmentId && (
                              confirmDeleteId === row.adjustmentId ? (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteRecord('seniat_adjustments', row.adjustmentId)}
                                  className="px-2 py-1 bg-rose-600 text-white rounded text-[10px] font-bold cursor-pointer"
                                >
                                  ¿Borrar?
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(row.adjustmentId || null)}
                                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
                                  title="Eliminar Nota"
                                >
                                  <Trash2 size={13} />
                                </button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  {displayedSalesRows.length === 0 && (
                    <tr>
                      <td colSpan={15} className="p-10 text-center text-slate-500 font-semibold space-y-3">
                        <div>
                          No hay facturas de venta fiscales para {showAllPeriods ? 'la búsqueda actual' : getPeriodLabelEs(selectedPeriod)}.
                        </div>
                        {!showAllPeriods && totalFiscalSalesCount > 0 && (
                          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                            {latestFiscalPeriod && latestFiscalPeriod !== selectedPeriod && (
                              <button
                                type="button"
                                onClick={() => setSelectedPeriod(latestFiscalPeriod)}
                                className="px-3.5 py-1.5 btn-brand rounded-xl text-xs font-bold cursor-pointer"
                              >
                                Ir al último período con ventas ({getPeriodLabelEs(latestFiscalPeriod)})
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setShowAllPeriods(true)}
                              className="px-3.5 py-1.5 bg-slate-900 text-white rounded-xl text-xs font-bold cursor-pointer"
                            >
                              Ver Histórico Completo ({totalFiscalSalesCount} ventas)
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
                {displayedSalesRows.length > 0 && (
                  <tfoot>
                    <tr className="bg-slate-900 text-white text-xs font-extrabold">
                      <td colSpan={7} className="p-3.5">
                        TOTALES LIBRO DE VENTAS ({displayedSalesRows.length} renglones)
                      </td>
                      <td className="p-3.5 text-right font-mono whitespace-nowrap">
                        <div>Bs. {formatBsPlain(salesTotals.total)}</div>
                        <div className="text-[10px] font-normal text-slate-300">
                          {formatPrice(salesTotals.usd)}
                        </div>
                      </td>
                      <td className="p-3.5 text-right font-mono whitespace-nowrap">
                        Bs. {formatBsPlain(salesTotals.exempt)}
                      </td>
                      <td className="p-3.5 text-right font-mono whitespace-nowrap">
                        Bs. {formatBsPlain(salesTotals.base)}
                      </td>
                      <td className="p-3.5 text-right">—</td>
                      <td className="p-3.5 text-right font-mono whitespace-nowrap">
                        Bs. {formatBsPlain(salesTotals.iva)}
                      </td>
                      <td className="p-3.5 text-right font-mono whitespace-nowrap">
                        Bs. {formatBsPlain(salesTotals.igtf)}
                      </td>
                      <td className="p-3.5 text-right font-mono whitespace-nowrap">
                        Bs. {formatBsPlain(salesTotals.retenido)}
                      </td>
                      <td className="p-3.5" />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}

          {/* Bloque Forma Libre SENIAT (Hojas Dañadas / Anuladas) */}
          {showVoidedPanel && (
            <div className="p-4 bg-rose-50/50 border border-rose-200 rounded-2xl space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-rose-900">
                    Control de Forma Libre SENIAT — Hojas Dañadas / Anuladas
                  </h4>
                  <p className="text-[11px] text-rose-700">
                    Registra los N° de Control inutilizados por error de impresión, atasco o anulación para respaldo ante fiscalización.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowVoidedPanel(false)}
                  className="text-rose-700 hover:text-rose-900 cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end">
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Fecha</label>
                  <input
                    type="date"
                    value={voidedForm.date}
                    onChange={e => setVoidedForm({ ...voidedForm, date: e.target.value })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Documento</label>
                  <select
                    value={voidedForm.docType}
                    onChange={e => setVoidedForm({ ...voidedForm, docType: e.target.value as any })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
                  >
                    <option value="Forma Libre">Forma Libre</option>
                    <option value="01">01 - Factura</option>
                    <option value="02">02 - Nota Débito</option>
                    <option value="03">03 - Nota Crédito</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">N° Control *</label>
                  <input
                    type="text"
                    value={voidedForm.controlNumber}
                    onChange={e => setVoidedForm({ ...voidedForm, controlNumber: e.target.value })}
                    placeholder="00-0001540"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Estado</label>
                  <select
                    value={voidedForm.status}
                    onChange={e => setVoidedForm({ ...voidedForm, status: e.target.value as any })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
                  >
                    <option value="Dañada">Dañada</option>
                    <option value="Anulada">Anulada</option>
                    <option value="Extraviada">Extraviada</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Motivo</label>
                  <input
                    type="text"
                    value={voidedForm.reason}
                    onChange={e => setVoidedForm({ ...voidedForm, reason: e.target.value })}
                    placeholder="Atasco / Error impresión"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleSaveVoidedForm}
                  className="px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  + Registrar Control
                </button>
              </div>

              {filteredVoidedForms.length > 0 && (
                <div className="overflow-x-auto bg-white border border-rose-200/80 rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-rose-50 text-[10px] font-extrabold uppercase text-rose-800 border-b border-rose-100">
                        <th className="p-2.5">Fecha</th>
                        <th className="p-2.5">Tipo</th>
                        <th className="p-2.5">N° Control</th>
                        <th className="p-2.5">Estado</th>
                        <th className="p-2.5">Motivo</th>
                        <th className="p-2.5 text-right">Eliminar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-rose-100/60">
                      {filteredVoidedForms.map(v => (
                        <tr key={v.id}>
                          <td className="p-2.5 font-mono">{formatDateDdMmYyyy(v.date)}</td>
                          <td className="p-2.5 font-bold">{v.docType}</td>
                          <td className="p-2.5 font-mono font-bold">{v.controlNumber}</td>
                          <td className="p-2.5">
                            <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                              {v.status}
                            </span>
                          </td>
                          <td className="p-2.5 text-slate-600">{v.reason}</td>
                          <td className="p-2.5 text-right">
                            {confirmDeleteId === v.id ? (
                              <button
                                type="button"
                                onClick={() => handleDeleteRecord('seniat_voided_forms', v.id)}
                                className="px-2 py-1 bg-rose-600 text-white rounded text-[10px] font-bold cursor-pointer"
                              >
                                Confirmar
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(v.id || null)}
                                className="text-slate-400 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* =================================================================
          SUBPESTAÑA 2: LIBRO DE COMPRAS FISCAL (ART. 75 REGLAMENTO IVA)
         ================================================================= */}
      {subTab === 'compras' && (
        <div className="bg-white border border-slate-200/80 rounded-2xl shadow-2xs p-4 sm:p-6 space-y-5 min-w-0 w-full">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Libro de Compras Fiscal (Art. 75 Reglamento IVA) — {companyInfo.periodLabel}
              </h3>
              <p className="text-xs text-slate-500">
                Aislamiento exclusivo de compras y gastos con Factura Fiscal válida, Crédito Fiscal deducible y Retenciones de IVA practicadas.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowPurchaseForm(v => !v)}
                className="px-4 py-2 btn-brand rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus size={14} />
                <span>Registrar Factura de Compra con RIF</span>
              </button>
              <button
                type="button"
                onClick={() => exportLibroComprasCsv(filteredPurchases, companyInfo)}
                disabled={filteredPurchases.length === 0}
                className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <Download size={14} />
                <span>Exportar CSV</span>
              </button>
              <button
                type="button"
                onClick={() => exportLibroComprasPdf(filteredPurchases, companyInfo)}
                disabled={filteredPurchases.length === 0}
                className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <Printer size={14} />
                <span>Exportar PDF Oficial</span>
              </button>
            </div>
          </div>

          {/* Search */}
          <div className="relative max-w-md">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={purchaseSearch}
              onChange={e => setPurchaseSearch(e.target.value)}
              placeholder="Buscar por RIF Proveedor, Razón Social, N° Factura o Control..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs font-medium text-slate-800 outline-none focus:bg-white focus:border-slate-900"
            />
          </div>

          {/* Inline Form: + Registrar Factura de Compra con RIF */}
          {showPurchaseForm && (
            <div className="p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                  Nueva Factura de Compra Fiscal (Art. 75 Reglamento IVA)
                </h4>
                <button
                  type="button"
                  onClick={() => setShowPurchaseForm(false)}
                  className="text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Tipo Doc *</label>
                  <select
                    value={purchaseForm.docType}
                    onChange={e => setPurchaseForm({ ...purchaseForm, docType: e.target.value as '01' | '02' | '03' })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
                  >
                    <option value="01">01 - Factura</option>
                    <option value="02">02 - Nota de Débito</option>
                    <option value="03">03 - Nota de Crédito</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Documento Afectado</label>
                  <input
                    type="text"
                    value={purchaseForm.affectedDoc}
                    onChange={e => setPurchaseForm({ ...purchaseForm, affectedDoc: e.target.value })}
                    placeholder="Solo si es ND / NC"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">RIF Proveedor *</label>
                  <input
                    type="text"
                    value={purchaseForm.supplierRif}
                    onChange={e => setPurchaseForm({ ...purchaseForm, supplierRif: e.target.value.toUpperCase() })}
                    placeholder="J-31234567-8"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Razón Social Proveedor *</label>
                  <input
                    type="text"
                    value={purchaseForm.supplierName}
                    onChange={e => setPurchaseForm({ ...purchaseForm, supplierName: e.target.value })}
                    placeholder="Distribuidora Alimentos C.A."
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">N° Factura *</label>
                  <input
                    type="text"
                    value={purchaseForm.invoiceNumber}
                    onChange={e => setPurchaseForm({ ...purchaseForm, invoiceNumber: e.target.value })}
                    placeholder="00045210"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">N° Control *</label>
                  <input
                    type="text"
                    value={purchaseForm.controlNumber}
                    onChange={e => setPurchaseForm({ ...purchaseForm, controlNumber: e.target.value })}
                    placeholder="00-0045210"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Fecha Factura</label>
                  <input
                    type="date"
                    value={purchaseForm.date}
                    onChange={e => setPurchaseForm({ ...purchaseForm, date: e.target.value })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Categoría Libro Mayor</label>
                  <select
                    value={purchaseForm.category}
                    onChange={e => setPurchaseForm({ ...purchaseForm, category: e.target.value })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold"
                  >
                    <option value="Insumos">Insumos / Materia Prima</option>
                    <option value="Servicios">Servicios Operativos</option>
                    <option value="Alquiler">Alquiler Comercial</option>
                    <option value="Marketing">Publicidad / Marketing</option>
                    <option value="Impuestos">Tributos / Tasas</option>
                    <option value="Otros">Otros Egresos Fiscales</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Método de Pago</label>
                  <select
                    value={purchaseForm.paymentMethod}
                    onChange={e => setPurchaseForm({ ...purchaseForm, paymentMethod: e.target.value })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold"
                  >
                    <option value="bank_transfer">Transferencia Bancaria Bs.</option>
                    <option value="pago_movil">Pago Móvil Bs.</option>
                    <option value="efectivo_bs">Efectivo Bs.</option>
                    <option value="cash">Efectivo Divisas ($)</option>
                    <option value="zelle">Zelle / Divisas Digital ($)</option>
                    <option value="punto">Tarjeta / Punto de Venta</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">
                    Exento / Sin Derecho Crédito (Bs.)
                  </label>
                  <NumericInput
                    value={purchaseForm.exemptBs}
                    onChange={e => setPurchaseForm({ ...purchaseForm, exemptBs: Number(e.target.value) || 0 })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Base Imponible (Bs.)</label>
                  <NumericInput
                    value={purchaseForm.baseImponibleBs}
                    onChange={e =>
                      setPurchaseForm({
                        ...purchaseForm,
                        baseImponibleBs: Number(e.target.value) || 0,
                        ivaManualOverride: false
                      })
                    }
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Alícuota IVA</label>
                  <select
                    value={purchaseForm.aliquotPercent}
                    onChange={e =>
                      setPurchaseForm({
                        ...purchaseForm,
                        aliquotPercent: Number(e.target.value) as 16 | 8 | 0,
                        ivaManualOverride: false
                      })
                    }
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
                  >
                    <option value={16}>16%</option>
                    <option value={8}>8%</option>
                    <option value={0}>0% (Exento)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">IVA Crédito Fiscal (Bs.)</label>
                  <NumericInput
                    value={computedPurchaseIva}
                    onChange={e =>
                      setPurchaseForm({
                        ...purchaseForm,
                        ivaCreditoBs: Number(e.target.value) || 0,
                        ivaManualOverride: true
                      })
                    }
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-emerald-700"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">% Retención IVA</label>
                  <select
                    value={purchaseForm.ivaRetentionPercent}
                    onChange={e =>
                      setPurchaseForm({
                        ...purchaseForm,
                        ivaRetentionPercent: Number(e.target.value) as 0 | 75 | 100
                      })
                    }
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
                  >
                    <option value={0}>0% (No aplica / Ordinario)</option>
                    <option value={75}>75% (Estándar RIF Validado)</option>
                    <option value={100}>100% (Contribuyente Especial)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">IVA Retenido (Bs.)</label>
                  <input
                    type="text"
                    readOnly
                    value={`Bs. ${formatBsPlain(computedPurchaseRetenido)}`}
                    className="w-full bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-indigo-700"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Concepto ISLR (Dec. 1.808)</label>
                  <select
                    value={purchaseForm.islrConceptCode}
                    onChange={e => setPurchaseForm({ ...purchaseForm, islrConceptCode: e.target.value })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs"
                  >
                    {ISLR_DECRETO_1808_CONCEPTS.map(c => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">% Retención ISLR (Opcional)</label>
                  <NumericInput
                    value={purchaseForm.islrPercent}
                    onChange={e => setPurchaseForm({ ...purchaseForm, islrPercent: Number(e.target.value) || 0 })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-200">
                <div className="text-xs text-slate-600 font-mono">
                  Total Factura: <strong className="text-slate-900">Bs. {formatBsPlain(computedPurchaseTotalBs)}</strong>{' '}
                  <span className="text-slate-400">({formatPrice(computedPurchaseTotalBs / safeRate)})</span> • Neto a Pagar al Proveedor:{' '}
                  <strong className="text-emerald-700">Bs. {formatBsPlain(Math.max(0, computedPurchaseTotalBs - computedPurchaseRetenido))}</strong>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPurchaseForm(false)}
                    className="px-4 py-2 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveNewFiscalPurchase}
                    className="px-5 py-2 btn-brand rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save size={14} />
                    <span>Registrar en Libro de Compras</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Inline Editor for Existing Purchase Row */}
          {editingPurchaseRow && (
            <div className="p-4 bg-indigo-50/70 border border-indigo-200 rounded-2xl space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-indigo-900">
                  Editar Datos Fiscales de Compra — Renglón #{editingPurchaseRow.rowNum}
                </h4>
                <button
                  type="button"
                  onClick={() => setEditingPurchaseRow(null)}
                  className="text-indigo-700 cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">RIF Proveedor</label>
                  <input
                    type="text"
                    value={editingPurchaseRow.supplierRif}
                    onChange={e =>
                      setEditingPurchaseRow({
                        ...editingPurchaseRow,
                        supplierRif: e.target.value.toUpperCase()
                      })
                    }
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Razón Social</label>
                  <input
                    type="text"
                    value={editingPurchaseRow.supplierName}
                    onChange={e =>
                      setEditingPurchaseRow({ ...editingPurchaseRow, supplierName: e.target.value })
                    }
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">N° Factura</label>
                  <input
                    type="text"
                    value={editingPurchaseRow.invoiceNumber}
                    onChange={e =>
                      setEditingPurchaseRow({ ...editingPurchaseRow, invoiceNumber: e.target.value })
                    }
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">N° Control</label>
                  <input
                    type="text"
                    value={editingPurchaseRow.controlNumber}
                    onChange={e =>
                      setEditingPurchaseRow({ ...editingPurchaseRow, controlNumber: e.target.value })
                    }
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Exento / Sin Crédito (Bs.)</label>
                  <NumericInput
                    value={editingPurchaseRow.exemptBs}
                    onChange={e =>
                      setEditingPurchaseRow({
                        ...editingPurchaseRow,
                        exemptBs: Number(e.target.value) || 0
                      })
                    }
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">Base Imponible (Bs.)</label>
                  <NumericInput
                    value={editingPurchaseRow.baseImponibleBs}
                    onChange={e =>
                      setEditingPurchaseRow({
                        ...editingPurchaseRow,
                        baseImponibleBs: Number(e.target.value) || 0
                      })
                    }
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">% Retención IVA</label>
                  <select
                    value={editingPurchaseRow.ivaRetentionPercent}
                    onChange={e =>
                      setEditingPurchaseRow({
                        ...editingPurchaseRow,
                        ivaRetentionPercent: Number(e.target.value) as 0 | 75 | 100
                      })
                    }
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
                  >
                    <option value={0}>0%</option>
                    <option value={75}>75%</option>
                    <option value={100}>100%</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">% ISLR / Cód. 1.808</label>
                  <div className="flex gap-1.5">
                    <select
                      value={editingPurchaseRow.islrConceptCode || '053'}
                      onChange={e =>
                        setEditingPurchaseRow({ ...editingPurchaseRow, islrConceptCode: e.target.value })
                      }
                      className="flex-1 bg-white border border-slate-200 rounded-xl px-2 py-2 text-xs"
                    >
                      {ISLR_DECRETO_1808_CONCEPTS.map(c => (
                        <option key={c.code} value={c.code}>
                          {c.code}
                        </option>
                      ))}
                    </select>
                    <NumericInput
                      value={editingPurchaseRow.islrPercent || 0}
                      onChange={e =>
                        setEditingPurchaseRow({
                          ...editingPurchaseRow,
                          islrPercent: Number(e.target.value) || 0
                        })
                      }
                      className="w-20 bg-white border border-slate-200 rounded-xl px-2 py-2 text-xs font-mono"
                    />
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingPurchaseRow(null)}
                  className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-600 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSavePurchaseOverride}
                  className="px-4 py-2 btn-brand rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Save size={14} />
                  <span>Guardar Cambios</span>
                </button>
              </div>
            </div>
          )}

          {/* Table */}
          <div className="w-full min-w-0 overflow-x-auto border border-slate-200 rounded-2xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  <th className="px-2 py-2.5 whitespace-nowrap">#</th>
                  <th className="px-2 py-2.5 whitespace-nowrap">Fecha</th>
                  <th className="px-2 py-2.5 whitespace-nowrap">RIF Proveedor</th>
                  <th className="px-2 py-2.5 whitespace-nowrap">Razón Social</th>
                  <th className="px-2 py-2.5 whitespace-nowrap">Tipo</th>
                  <th className="px-2 py-2.5 whitespace-nowrap">N° Factura</th>
                  <th className="px-2 py-2.5 whitespace-nowrap">N° Control</th>
                  <th className="px-2 py-2.5 text-right whitespace-nowrap">Total Compra (Bs)</th>
                  <th className="px-2 py-2.5 text-right whitespace-nowrap">Exento (Bs)</th>
                  <th className="px-2 py-2.5 text-right whitespace-nowrap">Base Imp. (Bs)</th>
                  <th className="px-2 py-2.5 text-right whitespace-nowrap">%</th>
                  <th className="px-2 py-2.5 text-right whitespace-nowrap">IVA Créd. (Bs)</th>
                  <th className="px-2 py-2.5 text-right whitespace-nowrap">% Ret.</th>
                  <th className="px-2 py-2.5 text-right whitespace-nowrap">IVA Ret. (Bs)</th>
                  <th className="px-2 py-2.5 text-right whitespace-nowrap bg-slate-50">Editar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPurchases.map(p => {
                  const sign = p.docType === '03' ? -1 : 1;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="p-3 font-mono text-slate-500 font-bold">{p.rowNum}</td>
                      <td className="p-3 font-mono whitespace-nowrap">{p.dateDisplay}</td>
                      <td className="p-3 font-mono font-semibold text-slate-700 whitespace-nowrap">{p.supplierRif}</td>
                      <td className="p-3 max-w-[180px]">
                        <div className="font-bold text-slate-800 truncate">{p.supplierName}</div>
                        {p.affectedDoc && (
                          <div className="text-[10px] text-amber-700 font-mono">Afecta: {p.affectedDoc}</div>
                        )}
                      </td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] font-bold">
                          {p.docType}
                        </span>
                      </td>
                      <td className="p-3 font-mono font-bold text-slate-900 whitespace-nowrap">{p.invoiceNumber}</td>
                      <td className="p-3 font-mono text-slate-600 whitespace-nowrap">{p.controlNumber}</td>
                      <td
                        className="p-3 text-right font-mono font-extrabold text-slate-900 whitespace-nowrap"
                        title={`Ref: ${formatPrice(sign * Math.abs(p.totalUsd))}`}
                      >
                        <div>Bs. {formatBsPlain(sign * Math.abs(p.totalPurchaseBs))}</div>
                        <div className="text-[10px] font-normal text-slate-400">
                          {formatPrice(sign * Math.abs(p.totalUsd))}
                        </div>
                      </td>
                      <td className="p-3 text-right font-mono whitespace-nowrap">
                        Bs. {formatBsPlain(sign * Math.abs(p.exemptBs))}
                      </td>
                      <td className="p-3 text-right font-mono whitespace-nowrap">
                        Bs. {formatBsPlain(sign * Math.abs(p.baseImponibleBs))}
                      </td>
                      <td className="p-3 text-right font-bold text-slate-500">{p.aliquotPercent}%</td>
                      <td className="p-3 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                        Bs. {formatBsPlain(sign * Math.abs(p.ivaCreditoBs))}
                      </td>
                      <td className="px-2 py-2.5 text-right font-bold text-indigo-600 whitespace-nowrap">{p.ivaRetentionPercent}%</td>
                      <td className="px-2 py-2.5 text-right font-mono font-bold text-indigo-700 whitespace-nowrap">
                        Bs. {formatBsPlain(sign * Math.abs(p.ivaRetenidoBs))}
                      </td>
                      <td className="px-2 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setEditingPurchaseRow({ ...p })}
                          className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg cursor-pointer"
                          title="Editar datos fiscales"
                        >
                          <Edit3 size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {filteredPurchases.length === 0 && (
                  <tr>
                    <td colSpan={15} className="p-10 text-center text-slate-500 font-semibold space-y-3">
                      <div>
                        No hay compras fiscales registradas para {showAllPeriods ? 'la búsqueda actual' : getPeriodLabelEs(selectedPeriod)}. Usa &quot;+ Registrar Factura de Compra con RIF&quot; para cargar facturas con Crédito Fiscal.
                      </div>
                      {!showAllPeriods && totalFiscalPurchasesCount > 0 && (
                        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                          {latestPurchasePeriod && latestPurchasePeriod !== selectedPeriod && (
                            <button
                              type="button"
                              onClick={() => setSelectedPeriod(latestPurchasePeriod)}
                              className="px-3.5 py-1.5 btn-brand rounded-xl text-xs font-bold cursor-pointer"
                            >
                              Ir al último período con compras ({getPeriodLabelEs(latestPurchasePeriod)})
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setShowAllPeriods(true)}
                            className="px-3.5 py-1.5 bg-slate-900 text-white rounded-xl text-xs font-bold cursor-pointer"
                          >
                            Ver Histórico Completo ({totalFiscalPurchasesCount} compras)
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
              {filteredPurchases.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-900 text-white text-xs font-extrabold">
                    <td colSpan={7} className="p-3.5">
                      TOTALES LIBRO DE COMPRAS FISCAL ({filteredPurchases.length} facturas)
                    </td>
                    <td className="p-3.5 text-right font-mono whitespace-nowrap">
                      Bs. {formatBsPlain(purchaseTotals.total)}
                    </td>
                    <td className="p-3.5 text-right font-mono whitespace-nowrap">
                      Bs. {formatBsPlain(purchaseTotals.exempt)}
                    </td>
                    <td className="p-3.5 text-right font-mono whitespace-nowrap">
                      Bs. {formatBsPlain(purchaseTotals.base)}
                    </td>
                    <td className="p-3.5 text-right">—</td>
                    <td className="p-3.5 text-right font-mono whitespace-nowrap">
                      Bs. {formatBsPlain(purchaseTotals.iva)}
                    </td>
                    <td className="p-3.5 text-right">—</td>
                    <td className="p-3.5 text-right font-mono whitespace-nowrap">
                      Bs. {formatBsPlain(purchaseTotals.retenido)}
                    </td>
                    <td className="p-3.5" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {/* =================================================================
          SUBPESTAÑA 3: FORMA 30 IVA (RESUMEN MENSUAL)
         ================================================================= */}
      {subTab === 'forma30' && (
        <div className="bg-white border border-slate-200/80 rounded-2xl shadow-2xs p-5 sm:p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Simulador Declaración Forma 30 IVA — {companyInfo.periodLabel}
              </h3>
              <p className="text-xs text-slate-500">
                Alimentado automáticamente desde el Libro de Ventas y Libro de Compras Fiscal del período en Bolívares (Bs.).
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyForma30}
              className="px-4 py-2.5 btn-brand rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer"
            >
              <ClipboardCopy size={14} />
              <span>Copiar Datos para Portal SENIAT</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Casillas de Débitos y Créditos */}
            <div className="lg:col-span-2 border border-slate-200 rounded-2xl overflow-hidden">
              <div className="bg-slate-900 text-white px-4 py-3 text-xs font-extrabold uppercase tracking-wider flex justify-between">
                <span>Casillas Oficiales SENIAT (Forma 30)</span>
                <span>Monto (Bs.)</span>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                <div className="p-3.5 flex items-center justify-between hover:bg-slate-50">
                  <div>
                    <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-700 font-mono font-extrabold mr-2">
                      Casilla 40
                    </span>
                    <span className="font-bold text-slate-800">Ventas Internas Gravadas Alícuota General (16%)</span>
                    {forma30.casilla40_8 > 0 && (
                      <span className="block text-[11px] text-slate-400 mt-0.5 ml-1">
                        + Alícuota Reducida 8%: Bs. {formatBsPlain(forma30.casilla40_8)}
                      </span>
                    )}
                  </div>
                  <span className="font-mono font-extrabold text-slate-900">
                    Bs. {formatBsPlain(forma30.casilla40)}
                  </span>
                </div>

                <div className="p-3.5 flex items-center justify-between hover:bg-slate-50">
                  <div>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono font-extrabold mr-2">
                      Casilla 41
                    </span>
                    <span className="font-bold text-slate-800">Ventas Internas No Gravadas / Exentas</span>
                  </div>
                  <span className="font-mono font-bold text-slate-700">
                    Bs. {formatBsPlain(forma30.casilla41)}
                  </span>
                </div>

                <div className="p-3.5 flex items-center justify-between bg-rose-50/50">
                  <div>
                    <span className="px-2 py-0.5 rounded bg-rose-600 text-white font-mono font-extrabold mr-2">
                      Casilla 42
                    </span>
                    <span className="font-extrabold text-rose-900">Total Débito Fiscal (IVA Cobrado)</span>
                  </div>
                  <span className="font-mono font-extrabold text-rose-700 text-sm">
                    Bs. {formatBsPlain(forma30.casilla42)}
                  </span>
                </div>

                <div className="p-3.5 flex items-center justify-between hover:bg-slate-50">
                  <div>
                    <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 font-mono font-extrabold mr-2">
                      Casilla 50
                    </span>
                    <span className="font-bold text-slate-800">Compras Internas Gravadas (Con Derecho a Crédito)</span>
                    {forma30.casilla50Exentas > 0 && (
                      <span className="block text-[11px] text-slate-400 mt-0.5">
                        Compras Exentas / Sin Derecho: Bs. {formatBsPlain(forma30.casilla50Exentas)}
                      </span>
                    )}
                  </div>
                  <span className="font-mono font-extrabold text-slate-900">
                    Bs. {formatBsPlain(forma30.casilla50)}
                  </span>
                </div>

                <div className="p-3.5 flex items-center justify-between bg-emerald-50/50">
                  <div>
                    <span className="px-2 py-0.5 rounded bg-emerald-600 text-white font-mono font-extrabold mr-2">
                      Casilla 51
                    </span>
                    <span className="font-extrabold text-emerald-900">Crédito Fiscal del Período (IVA Compras)</span>
                  </div>
                  <span className="font-mono font-extrabold text-emerald-700 text-sm">
                    Bs. {formatBsPlain(forma30.casilla51)}
                  </span>
                </div>

                {/* Excedente mes anterior editable */}
                <div className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-amber-50/50">
                  <div>
                    <span className="font-bold text-slate-800 block">
                      Excedente de Crédito Fiscal Mes Anterior (Bs.)
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Arrastre deducible del período previo.
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <NumericInput
                      value={excessCreditInput}
                      onChange={e => setExcessCreditInput(Math.max(0, Number(e.target.value) || 0))}
                      className="w-36 bg-white border border-amber-300 rounded-xl px-3 py-1.5 text-xs font-mono font-bold text-right"
                    />
                    <button
                      type="button"
                      onClick={handleSaveExcessCredit}
                      className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Save size={12} />
                      <span>Fijar</span>
                    </button>
                  </div>
                </div>

                <div className="p-3.5 flex items-center justify-between hover:bg-slate-50">
                  <div>
                    <span className="font-bold text-slate-800">
                      (-) Retenciones de IVA Soportadas del Período
                    </span>
                    <span className="block text-[11px] text-slate-400">
                      Comprobantes de retención emitidos por tus clientes contribuyentes especiales.
                    </span>
                  </div>
                  <span className="font-mono font-extrabold text-indigo-700">
                    - Bs. {formatBsPlain(forma30.retencionesIvaSoportadas)}
                  </span>
                </div>

                <div className="p-3.5 flex items-center justify-between bg-indigo-50/60">
                  <div>
                    <span className="px-2 py-0.5 rounded bg-indigo-600 text-white font-mono font-extrabold mr-2">
                      Casilla 70
                    </span>
                    <span className="font-extrabold text-indigo-900">IGTF 3% Percibido en Divisas</span>
                  </div>
                  <span className="font-mono font-extrabold text-indigo-700 text-sm">
                    Bs. {formatBsPlain(forma30.casilla70)}
                  </span>
                </div>
              </div>
            </div>

            {/* Resultado Autoliquidación */}
            <div className="space-y-4">
              <div
                className={`p-5 rounded-2xl border ${
                  forma30.ivaNetoAPagar > 0
                    ? 'bg-rose-50 border-rose-200'
                    : 'bg-emerald-50 border-emerald-200'
                }`}
              >
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block">
                  Autoliquidación Período {companyInfo.periodLabel}
                </span>
                <div className="mt-2">
                  <div className="text-xs font-bold text-slate-700">
                    {forma30.ivaNetoAPagar > 0 ? 'IVA Neto a Pagar (Forma 30)' : 'Nuevo Excedente de Crédito Fiscal'}
                  </div>
                  <div
                    className={`text-2xl font-extrabold font-mono mt-1 ${
                      forma30.ivaNetoAPagar > 0 ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    Bs. {formatBsPlain(forma30.ivaNetoAPagar > 0 ? forma30.ivaNetoAPagar : forma30.nuevoExcedente)}
                  </div>
                  <div className="text-xs font-mono text-slate-500 mt-1">
                    Ref: {formatPrice((forma30.ivaNetoAPagar > 0 ? forma30.ivaNetoAPagar : forma30.nuevoExcedente) / safeRate)}
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-200/80 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Débito Fiscal (C-42):</span>
                    <span className="font-mono font-bold">Bs. {formatBsPlain(forma30.casilla42)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Créditos Totales (C-51 + Exc):</span>
                    <span className="font-mono font-bold text-emerald-700">
                      Bs. {formatBsPlain(forma30.totalCreditosDisponibles)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Retenciones Soportadas:</span>
                    <span className="font-mono font-bold text-indigo-700">
                      Bs. {formatBsPlain(forma30.retencionesIvaSoportadas)}
                    </span>
                  </div>
                  {forma30.retencionesAcumuladasPorDescontar > 0 && (
                    <div className="flex justify-between text-indigo-800 font-bold">
                      <span>Ret. IVA Acumuladas Próx. Mes:</span>
                      <span className="font-mono">
                        Bs. {formatBsPlain(forma30.retencionesAcumuladasPorDescontar)}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-xs space-y-2">
                <div className="font-extrabold text-slate-800">Obligaciones Adicionales del Período</div>
                <div className="flex justify-between">
                  <span className="text-slate-600">IGTF 3% por Enterar (C-70):</span>
                  <span className="font-mono font-bold text-indigo-700">
                    Bs. {formatBsPlain(forma30.casilla70)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Ret. IVA a Proveedores por Enterar:</span>
                  <span className="font-mono font-bold text-slate-800">
                    Bs. {formatBsPlain(forma30.retencionesIvaProveedores)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================
          SUBPESTAÑA 4: RETENCIONES (TXT / XML) - CONTRIBUYENTES ESPECIALES
         ================================================================= */}
      {subTab === 'retenciones' && (
        <div className="bg-white border border-slate-200/80 rounded-2xl shadow-2xs p-5 sm:p-6 space-y-5">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Comprobantes de Retención IVA e ISLR — {companyInfo.periodLabel}
              </h3>
              <p className="text-xs text-slate-500">
                Formato oficial SENIAT Contribuyentes Especiales: TXT de Retenciones IVA (16 columnas tabuladas sin encabezado) y XML ISLR (Decreto 1.808).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const hasIva = filteredRetentions.some(r => r.hasIvaRetention && r.ivaRetenidoBs > 0);
                  if (!hasIva) {
                    showNotice('error', 'No hay comprobantes con retención de IVA en la quincena seleccionada.');
                    return;
                  }
                  exportSeniatIvaRetentionsTxt(filteredRetentions, companyInfo, quincenaFilter);
                  showNotice('success', 'Archivo TXT de Retenciones IVA (16 columnas SENIAT) descargado.');
                }}
                className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer"
              >
                <Download size={14} />
                <span>Exportar TXT (SENIAT)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const hasIslr = filteredRetentions.some(r => r.hasIslrRetention && (r.islrRetenidoBs > 0 || r.islrPercent > 0));
                  if (!hasIslr) {
                    showNotice('error', 'No hay retenciones de ISLR registradas en la selección. Asigna % ISLR en Libro de Compras.');
                    return;
                  }
                  exportSeniatIslrRetentionsXml(filteredRetentions, companyInfo, quincenaFilter);
                  showNotice('success', 'Archivo XML de Retenciones ISLR (Decreto 1.808) descargado.');
                }}
                className="px-4 py-2 btn-brand rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer"
              >
                <FileCode size={14} />
                <span>Exportar XML</span>
              </button>
            </div>
          </div>

          {/* Quincena + Type Filter */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-200/70">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-500 mr-1">Quincena:</span>
              {(
                [
                  { id: 'all', label: 'Todo el Mes' },
                  { id: '1ra', label: '1ra Quincena (Días 1–15)' },
                  { id: '2da', label: '2da Quincena (Días 16–Fin)' }
                ] as const
              ).map(q => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setQuincenaFilter(q.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                    quincenaFilter === q.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {q.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-500 mr-1">Tributo:</span>
              {(
                [
                  { id: 'all', label: 'IVA + ISLR' },
                  { id: 'iva', label: 'Solo IVA' },
                  { id: 'islr', label: 'Solo ISLR' }
                ] as const
              ).map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setRetentionTypeFilter(t.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                    retentionTypeFilter === t.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-2xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  <th className="p-3">N° Comprobante (AAAAMM+8)</th>
                  <th className="p-3">Quincena</th>
                  <th className="p-3">Fecha</th>
                  <th className="p-3">Op.</th>
                  <th className="p-3">RIF Sujeto</th>
                  <th className="p-3">Razón Social</th>
                  <th className="p-3">Factura / Control</th>
                  <th className="p-3 text-right">Base Imp. (Bs)</th>
                  <th className="p-3 text-right">IVA Retenido (Bs)</th>
                  <th className="p-3 text-right">Cód. 1.808 / ISLR (Bs)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRetentions.map(r => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="p-3 font-mono font-extrabold text-slate-900 whitespace-nowrap">
                      {r.voucherNumber}
                    </td>
                    <td className="p-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          r.quincena === '1ra'
                            ? 'bg-sky-100 text-sky-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {r.quincena}
                      </span>
                    </td>
                    <td className="p-3 font-mono whitespace-nowrap">{r.dateDisplay}</td>
                    <td className="p-3">
                      <span
                        className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                          r.operationType === 'C'
                            ? 'bg-indigo-100 text-indigo-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {r.operationType === 'C' ? 'Compra (C)' : 'Venta (V)'}
                      </span>
                    </td>
                    <td className="p-3 font-mono font-semibold text-slate-700 whitespace-nowrap">
                      {r.subjectRif}
                    </td>
                    <td className="p-3 max-w-[180px] truncate font-bold text-slate-800">
                      {r.subjectName}
                    </td>
                    <td className="p-3 font-mono text-slate-600 whitespace-nowrap">
                      {r.invoiceNumber} / {r.controlNumber}
                    </td>
                    <td className="p-3 text-right font-mono whitespace-nowrap">
                      Bs. {formatBsPlain(r.baseImponibleBs)}
                    </td>
                    <td className="p-3 text-right font-mono font-bold text-indigo-700 whitespace-nowrap">
                      {r.hasIvaRetention
                        ? `Bs. ${formatBsPlain(r.ivaRetenidoBs)} (${r.ivaRetentionPercent}%)`
                        : '—'}
                    </td>
                    <td className="p-3 text-right font-mono font-bold text-rose-700 whitespace-nowrap">
                      {r.hasIslrRetention
                        ? `[${r.islrConceptCode}] Bs. ${formatBsPlain(r.islrRetenidoBs)} (${r.islrPercent}%)`
                        : '—'}
                    </td>
                  </tr>
                ))}
                {filteredRetentions.length === 0 && (
                  <tr>
                    <td colSpan={10} className="p-10 text-center text-slate-400 font-semibold">
                      No hay retenciones de IVA o ISLR registradas para esta quincena. Registra una compra con % de retención en &quot;Libro de Compras Fiscal&quot;.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =================================================================
          SUBPESTAÑA 5: PLAN DE CUENTAS (169), LIBRO DIARIO E INVENTARIO ART. 177
         ================================================================= */}
      {subTab === 'contabilidad' && (
        <div className="bg-white border border-slate-200/80 rounded-2xl shadow-2xs p-5 sm:p-6 space-y-5">
          {/* Sub-navigation */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'plan', label: `Plan de Cuentas Nominales (${valeryAccounts.length})` },
                  { id: 'diario', label: `Libro Diario (${libroDiarioRows.length} líneas)` },
                  { id: 'art177', label: `Inventario Art. 177 ISLR (${art177Rows.length})` }
                ] as { id: ContabilidadSection; label: string }[]
              ).map(sec => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setContabilidadSection(sec.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    contabilidadSection === sec.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {sec.label}
                </button>
              ))}
            </div>

            {contabilidadSection === 'plan' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowImportChart(v => !v)}
                  className="px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload size={14} />
                  <span>Importar CSV / Valery</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportValeryChartCsv(valeryAccounts)}
                  className="px-3.5 py-2 btn-brand rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download size={14} />
                  <span>Exportar Plan CSV</span>
                </button>
              </div>
            )}

            {contabilidadSection === 'diario' && (
              <button
                type="button"
                onClick={() => exportLibroDiarioCsv(libroDiarioRows, companyInfo)}
                disabled={libroDiarioRows.length === 0}
                className="px-3.5 py-2 btn-brand rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <Download size={14} />
                <span>Exportar Libro Diario CSV</span>
              </button>
            )}

            {contabilidadSection === 'art177' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => exportInventarioArt177Csv(art177Rows, companyInfo)}
                  disabled={art177Rows.length === 0}
                  className="px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                >
                  <Download size={14} />
                  <span>Exportar CSV (Art. 177)</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportInventarioArt177Pdf(art177Rows, companyInfo)}
                  disabled={art177Rows.length === 0}
                  className="px-3.5 py-2 btn-brand rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                >
                  <Printer size={14} />
                  <span>Exportar PDF (Art. 177)</span>
                </button>
              </div>
            )}
          </div>

          {/* 5A. PLAN DE CUENTAS NOMINALES (169 CUENTAS VALERY) */}
          {contabilidadSection === 'plan' && (
            <div className="space-y-4">
              {showImportChart && (
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-extrabold uppercase text-slate-800">
                      Importar Listado de Cuentas Contables Nominales (CSV / TSV / Excel)
                    </h4>
                    <button
                      type="button"
                      onClick={() => setShowImportChart(false)}
                      className="text-slate-500 cursor-pointer"
                    >
                      <X size={16} />
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Sube un archivo <code>.csv</code> o <code>.txt</code> exportado desde Valery/Excel o pega líneas con formato <code>Código;Nombre;Grupo;Naturaleza</code>.
                  </p>
                  <input
                    type="file"
                    accept=".csv,.txt,.tsv"
                    onChange={handleChartFileUpload}
                    className="text-xs text-slate-700"
                  />
                  <textarea
                    rows={4}
                    value={importChartText}
                    onChange={e => setImportChartText(e.target.value)}
                    placeholder="1.1.01.001;Caja Principal Bolívares;Disponible;Deudora"
                    className="w-full bg-white border border-slate-200 rounded-xl p-3 text-xs font-mono"
                  />
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={handleResetDefaultChart}
                      className="px-3 py-1.5 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw size={13} />
                      <span>Restaurar 169 Cuentas Base</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleImportChartSubmit}
                      className="px-4 py-2 btn-brand rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Check size={14} />
                      <span>Aplicar Plan Importado</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={chartSearch}
                    onChange={e => setChartSearch(e.target.value)}
                    placeholder="Buscar por código (1.1.05...), cuenta o grupo..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setChartClassFilter('all')}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                      chartClassFilter === 'all'
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    Todas ({valeryAccounts.length})
                  </button>
                  {(['1', '2', '3', '4', '5', '6'] as ValeryAccountClass[]).map(cls => (
                    <button
                      key={cls}
                      type="button"
                      onClick={() => setChartClassFilter(cls)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                        chartClassFilter === cls
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {VALERY_CLASS_LABELS[cls]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto max-h-[460px] overflow-y-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-50 z-10">
                    <tr className="border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                      <th className="p-3">Código Valery</th>
                      <th className="p-3">Cuenta Contable Nominal</th>
                      <th className="p-3">Grupo / Rubro</th>
                      <th className="p-3">Naturaleza</th>
                      <th className="p-3">Mapeo Libro Mayor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredChartAccounts.map(a => (
                      <tr key={a.code} className="hover:bg-slate-50/70">
                        <td className="p-2.5 font-mono font-extrabold text-slate-900">{a.code}</td>
                        <td className="p-2.5 font-semibold text-slate-800">{a.name}</td>
                        <td className="p-2.5 text-slate-500">{a.groupLabel}</td>
                        <td className="p-2.5">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              a.nature === 'Deudora'
                                ? 'bg-sky-50 text-sky-700'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {a.nature}
                          </span>
                        </td>
                        <td className="p-2.5">
                          {a.ledgerCategory ? (
                            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                              {a.ledgerCategory}
                            </span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 5B. LIBRO DIARIO EN BOLÍVARES */}
          {contabilidadSection === 'diario' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs">
                <span className="text-slate-600">
                  Asientos contables por partida doble generados automáticamente desde POS, Compras Fiscales y Libro Mayor en <strong>Bolívares (Bs.)</strong>.
                </span>
                <div className="flex items-center gap-4 font-mono font-extrabold">
                  <span className="text-slate-800">Debe: Bs. {formatBsPlain(diarioTotals.debe)}</span>
                  <span className="text-slate-800">Haber: Bs. {formatBsPlain(diarioTotals.haber)}</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] ${
                      Math.abs(diarioTotals.debe - diarioTotals.haber) < 1
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {Math.abs(diarioTotals.debe - diarioTotals.haber) < 1 ? 'CUADRADO' : 'REVISAR'}
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto max-h-[460px] overflow-y-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-50 z-10">
                    <tr className="border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                      <th className="p-3">Asiento</th>
                      <th className="p-3">Fecha</th>
                      <th className="p-3">Código Cuenta</th>
                      <th className="p-3">Cuenta Contable Valery</th>
                      <th className="p-3">Glosa / Descripción</th>
                      <th className="p-3">Ref.</th>
                      <th className="p-3 text-right">Debe (Bs.)</th>
                      <th className="p-3 text-right">Haber (Bs.)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {libroDiarioRows.map((row, idx) => (
                      <tr key={`${row.asientoNum}-${row.accountCode}-${idx}`} className="hover:bg-slate-50/70">
                        <td className="p-2.5 font-mono font-bold text-slate-500">#{row.asientoNum}</td>
                        <td className="p-2.5 font-mono whitespace-nowrap">{row.dateDisplay}</td>
                        <td className="p-2.5 font-mono font-bold text-slate-800">{row.accountCode}</td>
                        <td className="p-2.5 font-semibold text-slate-800">{row.accountName}</td>
                        <td className="p-2.5 text-slate-600 max-w-[200px] truncate">{row.description}</td>
                        <td className="p-2.5 font-mono text-slate-500">{row.reference}</td>
                        <td className="p-2.5 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                          {row.debeBs > 0 ? `Bs. ${formatBsPlain(row.debeBs)}` : '—'}
                        </td>
                        <td className="p-2.5 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                          {row.haberBs > 0 ? `Bs. ${formatBsPlain(row.haberBs)}` : '—'}
                        </td>
                      </tr>
                    ))}
                    {libroDiarioRows.length === 0 && (
                      <tr>
                        <td colSpan={8} className="p-10 text-center text-slate-400 font-semibold">
                          Sin asientos contables registrados en este período.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 5C. INVENTARIO VALORIZADO (ART. 177 REGLAMENTO ISLR) */}
          {contabilidadSection === 'art177' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Valor Inicial</span>
                  <span className="text-sm font-extrabold font-mono text-slate-900">
                    Bs. {formatBsPlain(art177Totals.initial)}
                  </span>
                </div>
                <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl">
                  <span className="text-[10px] font-bold uppercase text-emerald-700 block">Entradas / Compras</span>
                  <span className="text-sm font-extrabold font-mono text-emerald-800">
                    Bs. {formatBsPlain(art177Totals.in)}
                  </span>
                </div>
                <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl">
                  <span className="text-[10px] font-bold uppercase text-amber-700 block">Consumo Cocina + Mermas</span>
                  <span className="text-sm font-extrabold font-mono text-amber-800">
                    Bs. {formatBsPlain(art177Totals.out + art177Totals.waste)}
                  </span>
                </div>
                <div className="p-3.5 bg-indigo-50 border border-indigo-200 rounded-xl">
                  <span className="text-[10px] font-bold uppercase text-indigo-700 block">Valor Final (Art. 177)</span>
                  <span className="text-sm font-extrabold font-mono text-indigo-900">
                    Bs. {formatBsPlain(art177Totals.final)}
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                      <th className="p-3">Cód.</th>
                      <th className="p-3">Insumo / Artículo</th>
                      <th className="p-3">Und.</th>
                      <th className="p-3 text-right">Inicial (U)</th>
                      <th className="p-3 text-right">Entradas (U)</th>
                      <th className="p-3 text-right">Cons. Int. (U)</th>
                      <th className="p-3 text-right">Mermas (U)</th>
                      <th className="p-3 text-right">Final (U)</th>
                      <th className="p-3 text-right">Costo U. (Bs)</th>
                      <th className="p-3 text-right">Valor Final (Bs)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {art177Rows.map(r => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="p-3 font-mono text-slate-500 font-bold">{r.code}</td>
                        <td className="p-3 font-bold text-slate-800">{r.name}</td>
                        <td className="p-3 font-mono text-slate-500">{r.unit}</td>
                        <td className="p-3 text-right font-mono">{formatBsPlain(r.initialUnits)}</td>
                        <td className="p-3 text-right font-mono text-emerald-700">{formatBsPlain(r.inUnits)}</td>
                        <td className="p-3 text-right font-mono text-amber-700">{formatBsPlain(r.outConsumptionUnits)}</td>
                        <td className="p-3 text-right font-mono text-rose-600">{formatBsPlain(r.wasteUnits)}</td>
                        <td className="p-3 text-right font-mono font-extrabold text-slate-900">{formatBsPlain(r.finalUnits)}</td>
                        <td className="p-3 text-right font-mono">Bs. {formatBsPlain(r.unitCostBs)}</td>
                        <td className="p-3 text-right font-mono font-extrabold text-indigo-700 whitespace-nowrap">
                          Bs. {formatBsPlain(r.finalValueBs)}
                        </td>
                      </tr>
                    ))}
                    {art177Rows.length === 0 && (
                      <tr>
                        <td colSpan={10} className="p-10 text-center text-slate-400 font-semibold">
                          No hay insumos cargados en el inventario.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================
          SUBPESTAÑA 6: CALENDARIO CONTRIBUYENTES (ESPECIALES Y ORDINARIOS)
         ================================================================= */}
      {subTab === 'calendario' && (
        <div className="bg-white border border-slate-200/80 rounded-2xl shadow-2xs p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Calendario de Obligaciones SENIAT — {companyInfo.periodLabel}
              </h3>
              <p className="text-xs text-slate-500">
                Fechas de vencimiento por terminal numérico de RIF (0–9) para <strong>Sujetos Pasivos Especiales</strong> (1ra y 2da quincena) y <strong>Contribuyentes Ordinarios</strong> (Forma 30 mensual).
              </p>
            </div>
            {companyRifTerminal !== null && (
              <div className="px-4 py-2 bg-amber-50 border border-amber-200 rounded-xl text-xs font-extrabold text-amber-900">
                Tu Terminal de RIF: <span className="font-mono text-base ml-1">{companyRifTerminal}</span> ({companyInfo.rif})
              </div>
            )}
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-2xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  <th className="p-3.5">Último Dígito RIF</th>
                  <th className="p-3.5">Especiales — 1ra Quincena (Vencimiento)</th>
                  <th className="p-3.5">Especiales — 2da Quincena (Vencimiento)</th>
                  <th className="p-3.5">Ordinarios — Forma 30 Mensual</th>
                  <th className="p-3.5">Obligaciones del Período</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {calendarRows.map(row => {
                  const isMine = companyRifTerminal === row.terminalDigit;
                  return (
                    <tr
                      key={row.terminalDigit}
                      className={
                        isMine
                          ? 'bg-amber-50/90 font-bold'
                          : 'hover:bg-slate-50/70'
                      }
                    >
                      <td className="p-3.5">
                        <span
                          className={`inline-flex items-center justify-center w-7 h-7 rounded-lg font-mono font-extrabold ${
                            isMine
                              ? 'bg-amber-600 text-white'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {row.terminalDigit}
                        </span>
                        {isMine && (
                          <span className="ml-2 text-[10px] font-extrabold text-amber-800 uppercase">
                            Tu Empresa
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 font-mono text-slate-800">{row.special1raDueDate}</td>
                      <td className="p-3.5 font-mono text-slate-800">{row.special2daDueDate}</td>
                      <td className="p-3.5 font-mono text-indigo-700">{row.ordinarioForma30DueDate}</td>
                      <td className="p-3.5 text-slate-600">{row.obligations}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function LandmarkIconFallback() {
  return <Package size={18} />;
}
